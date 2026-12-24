//! Spaces the starts of reads from one provider (OU-MON-002).
//!
//! A read holds its provider from its turn until its contact is certain. The spacing runs from
//! that moment, so a delay after the turn cannot bring two contacts closer together.
//! A read that never contacts its provider leaves no start.
//! The gate holds no other lock, so a waiting read never blocks the workspace or the coordinator.

use crate::clock;
use std::{
    collections::{BTreeMap, VecDeque},
    sync::{Arc, Condvar, Mutex, MutexGuard},
    time::{Duration, Instant},
};

const SPACING: Duration = Duration::from_secs(2);
const CANCEL_POLL: Duration = Duration::from_millis(100);
pub(crate) const CODEX_GROUP: &str = "codex";

#[derive(Default)]
struct Group {
    last: Option<Instant>,
    waiting: VecDeque<String>,
}

#[derive(Clone, Copy)]
enum Step {
    Waiting,
    Granted,
    Dispatched(Instant),
    Started(Instant),
    Withdrawn,
}

struct Ticket {
    group: String,
    step: Step,
    /// The instant that a virtual clock or the scheduler used for the turn.
    turn_at: Option<Instant>,
    /// The read that owns the ticket has ended. Only its start stays.
    ended: bool,
}

impl Ticket {
    fn holds(&self) -> bool {
        matches!(self.step, Step::Granted | Step::Dispatched(_))
    }
}

pub(crate) enum StartState {
    Pending,
    Started(Instant),
    None,
}

#[derive(Default)]
struct Starts {
    groups: BTreeMap<String, Group>,
    tickets: BTreeMap<String, Ticket>,
    virtual_now: Option<Instant>,
}

impl Starts {
    fn now(&self) -> Instant {
        self.virtual_now.unwrap_or_else(clock::now)
    }

    fn held(&self, group: &str) -> bool {
        self.tickets.values().any(|t| t.group == group && t.holds())
    }

    /// The next start for the scheduler and the virtual clock. They can use later instants than
    /// real time, so a read that waits in real time must not use this.
    fn due(&self, group: &str) -> Option<Instant> {
        self.tickets
            .values()
            .filter(|t| t.group == group && !matches!(t.step, Step::Withdrawn))
            .filter_map(|t| t.turn_at)
            .chain(self.groups.get(group)?.last)
            .max()
            .map(|last| last + SPACING)
    }

    /// A virtual clock moves only between steps, so a turn and its contact are one instant.
    fn grant_due_virtually(&mut self, signal: &Condvar) {
        let Some(now) = self.virtual_now else {
            return;
        };
        let groups: Vec<_> = self.groups.keys().cloned().collect();
        for name in groups {
            if self.held(&name) || self.due(&name).is_some_and(|due| now < due) {
                continue;
            }
            if let Some(id) = self
                .groups
                .get_mut(&name)
                .and_then(|group| group.waiting.pop_front())
                && let Some(ticket) = self.tickets.get_mut(&id)
            {
                ticket.step = Step::Granted;
                ticket.turn_at = Some(now);
                signal.notify_all();
            }
        }
    }

    fn leave(&mut self, id: &str) {
        for group in self.groups.values_mut() {
            group.waiting.retain(|waiting| waiting != id);
        }
    }

    /// Refuses a profile whose last read has not ended. That read finds its ticket by profile, so
    /// it would end the turn of the new one.
    fn insert(&mut self, group: &str, id: &str, step: Step, turn_at: Option<Instant>) -> bool {
        if self.tickets.get(id).is_some_and(|ticket| !ticket.ended) {
            return false;
        }
        self.groups.entry(group.into()).or_default();
        self.tickets.insert(
            id.into(),
            Ticket {
                group: group.into(),
                step,
                turn_at,
                ended: false,
            },
        );
        true
    }
}

/// A profile has one ticket until the read that owns it ends, so its ID identifies the ticket.
#[derive(Clone, Default)]
pub struct StartGate(Arc<(Mutex<Starts>, Condvar)>);

impl StartGate {
    fn lock(&self) -> MutexGuard<'_, Starts> {
        self.0.0.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub(crate) fn now(&self) -> Instant {
        self.lock().now()
    }

    /// Moves a virtual clock. A gate that never gets a step uses real time.
    pub(crate) fn step(&self, now: Instant) {
        let mut starts = self.lock();
        starts.virtual_now = Some(now);
        starts.grant_due_virtually(&self.0.1);
    }

    /// Puts a read behind the earlier reads of its group. Its owner then calls `wait`.
    /// Returns false if the last read of the profile has not ended.
    #[must_use]
    pub(crate) fn request(&self, group: &str, id: &str) -> bool {
        let mut starts = self.lock();
        if !starts.insert(group, id, Step::Waiting, None) {
            return false;
        }
        let group = starts.groups.entry(group.into()).or_default();
        group.waiting.push_back(id.into());
        starts.grant_due_virtually(&self.0.1);
        true
    }

    /// Gives a scheduled read its turn at once. `ready_at` told the scheduler that it is due.
    /// Returns false if the last read of the profile has not ended.
    #[must_use]
    pub(crate) fn grant(&self, group: &str, id: &str, turn_at: Option<Instant>) -> bool {
        self.lock().insert(group, id, Step::Granted, turn_at)
    }

    pub(crate) fn has_ticket(&self, id: &str) -> bool {
        self.lock().tickets.contains_key(id)
    }

    /// Returns false if the read must not go on.
    pub(crate) fn wait(&self, id: &str, cancelled: impl Fn() -> bool) -> bool {
        let mut starts = self.lock();
        loop {
            let group = match starts.tickets.get(id) {
                Some(ticket) => match ticket.step {
                    Step::Waiting => ticket.group.clone(),
                    Step::Withdrawn => return false,
                    Step::Granted | Step::Dispatched(_) | Step::Started(_) => return true,
                },
                None => return false,
            };
            if cancelled() {
                return false;
            }
            let mut pause = CANCEL_POLL;
            if starts.virtual_now.is_none() && !starts.held(&group) {
                let Group { last, waiting } = starts.groups.entry(group).or_default();
                let left = last.map_or(Duration::ZERO, |last| {
                    (last + SPACING).saturating_duration_since(clock::now())
                });
                if !left.is_zero() {
                    pause = pause.min(left);
                } else if waiting.front().is_some_and(|first| first == id) {
                    waiting.pop_front();
                    if let Some(ticket) = starts.tickets.get_mut(id) {
                        ticket.step = Step::Granted;
                    }
                    return true;
                }
            }
            starts = self
                .0
                .1
                .wait_timeout(starts, pause)
                .unwrap_or_else(|p| p.into_inner())
                .0;
        }
    }

    /// Allows the contact and returns the start for the schedule. `None` refuses the read.
    /// The read holds its provider until `contacted`.
    pub(crate) fn dispatch(&self, id: &str) -> Option<Instant> {
        let mut starts = self.lock();
        let now = starts.now();
        let virtual_time = starts.virtual_now.is_some();
        let ticket = starts.tickets.get_mut(id)?;
        match ticket.step {
            Step::Granted => {
                let at = match ticket.turn_at {
                    Some(turn_at) if virtual_time => turn_at,
                    turn_at => turn_at.map_or(now, |turn_at| turn_at.max(now)),
                };
                ticket.step = Step::Dispatched(at);
                Some(at)
            }
            Step::Dispatched(at) | Step::Started(at) => Some(at),
            Step::Waiting | Step::Withdrawn => None,
        }
    }

    /// The contact has happened. The spacing to the next read runs from now, and `state` returns
    /// this same instant, so the schedule and the gate agree.
    pub(crate) fn contacted(&self, id: &str) {
        let mut starts = self.lock();
        let virtual_time = starts.virtual_now.is_some();
        let Some(ticket) = starts.tickets.get_mut(id) else {
            return;
        };
        let Step::Dispatched(at) = ticket.step else {
            return;
        };
        let contact = if virtual_time { at } else { clock::now() };
        ticket.step = Step::Started(contact.max(at));
        let group = ticket.group.clone();
        let group = starts.groups.entry(group).or_default();
        group.last = group.last.max(Some(contact));
        starts.grant_due_virtually(&self.0.1);
        self.0.1.notify_all();
    }

    /// Ends a read. Without a contact, its turn goes back and no start stays.
    pub(crate) fn finish(&self, id: &str) {
        let mut starts = self.lock();
        let Some(ticket) = starts.tickets.get_mut(id) else {
            return;
        };
        ticket.ended = true;
        if !matches!(ticket.step, Step::Started(_)) {
            starts.leave(id);
            starts.tickets.remove(id);
            starts.grant_due_virtually(&self.0.1);
            self.0.1.notify_all();
        }
    }

    pub(crate) fn state(&self, id: &str) -> StartState {
        match self.lock().tickets.get(id).map(|ticket| ticket.step) {
            Some(Step::Waiting | Step::Granted | Step::Dispatched(_)) => StartState::Pending,
            Some(Step::Started(at)) => StartState::Started(at),
            None | Some(Step::Withdrawn) => StartState::None,
        }
    }

    pub(crate) fn waiting(&self, id: &str) -> bool {
        self.lock()
            .tickets
            .get(id)
            .is_some_and(|ticket| matches!(ticket.step, Step::Waiting))
    }

    /// Records a start that has no ticket.
    pub(crate) fn record(&self, group: &str, at: Instant) {
        self.lock().groups.entry(group.into()).or_default().last = Some(at);
    }

    /// The last start of each group.
    pub(crate) fn starts(&self) -> Vec<(String, Instant)> {
        self.lock()
            .groups
            .iter()
            .filter_map(|(name, group)| Some((name.clone(), group.last?)))
            .collect()
    }

    /// Moves the turn of a scheduled read to the later instant that the scheduler used.
    pub(crate) fn not_before(&self, id: &str, at: Instant) {
        if let Some(ticket) = self.lock().tickets.get_mut(id) {
            ticket.turn_at = ticket.turn_at.max(Some(at));
            if let Step::Dispatched(start) | Step::Started(start) = &mut ticket.step {
                *start = at.max(*start);
            }
        }
    }

    /// The earliest scheduled start, after every read that waits or holds the provider.
    pub(crate) fn ready_at(&self, group: &str) -> Option<Instant> {
        let mut starts = self.lock();
        starts.grant_due_virtually(&self.0.1);
        let due = starts.due(group);
        let waiting = starts.groups.get(group)?.waiting.len() as u32;
        if waiting == 0 && !starts.held(group) {
            return due;
        }
        let next = due.max(Some(starts.now() + CANCEL_POLL))?;
        Some(next + SPACING * waiting)
    }

    /// When the first waiting read can start. A held provider has no such time yet.
    pub(crate) fn next_waiting(&self) -> Option<Instant> {
        let starts = self.lock();
        starts
            .groups
            .iter()
            .filter(|(name, group)| !group.waiting.is_empty() && !starts.held(name))
            .filter_map(|(name, _)| starts.due(name))
            .min()
    }

    /// Refuses a read that has not been dispatched.
    pub(crate) fn withdraw(&self, id: &str) {
        let mut starts = self.lock();
        if let Some(ticket) = starts.tickets.get_mut(id)
            && matches!(ticket.step, Step::Waiting | Step::Granted)
        {
            ticket.step = Step::Withdrawn;
            starts.leave(id);
            starts.grant_due_virtually(&self.0.1);
            self.0.1.notify_all();
        }
    }

    pub(crate) fn withdraw_all(&self) {
        let mut starts = self.lock();
        for ticket in starts.tickets.values_mut() {
            if matches!(ticket.step, Step::Waiting | Step::Granted) {
                ticket.step = Step::Withdrawn;
            }
        }
        for group in starts.groups.values_mut() {
            group.waiting.clear();
        }
        self.0.1.notify_all();
    }

    /// Restarts the clock of a virtual scenario.
    pub(crate) fn clear(&self) {
        self.withdraw_all();
        self.lock().groups.clear();
    }

    pub(crate) fn turn(&self, id: &str) -> Turn {
        Turn {
            gate: self.clone(),
            id: id.into(),
        }
    }
}

/// The turn of a read that the app makes itself. It holds the provider until the read ends, because
/// only then is its contact certain. Drop it before the read slot.
pub(crate) struct Turn {
    gate: StartGate,
    id: String,
}

impl Turn {
    pub(crate) fn wait(&self) -> bool {
        self.gate.wait(&self.id, || false)
    }

    pub(crate) fn dispatch(&self) -> Option<Instant> {
        self.gate.dispatch(&self.id)
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.gate.contacted(&self.id);
        self.gate.finish(&self.id);
    }
}
