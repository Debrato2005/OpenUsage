use super::{
    history::{self, DAY},
    read::{Result, Window, millis, read},
};
use crate::{
    ActivityError, Storage,
    activity::{new_uuid, read_error, require, require_uuid, write_error},
};
use rusqlite::{Connection, TransactionBehavior, params};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Reserve {
        run_id: String,
        window: Window,
        reserve: Option<u8>,
        alerts: bool,
    },
    Watch {
        run_id: String,
        windows: Vec<Window>,
    },
    CancelWatch,
    Start {
        binding_id: String,
    },
    End {
        id: String,
    },
    Delete {
        id: String,
    },
    Dismiss {
        id: String,
    },
    Ghost {
        enabled: bool,
    },
    Renewal {
        enabled: bool,
    },
    /// Community Weather opt-in for this account (SC-041). Off by default.
    Weather {
        enabled: bool,
    },
    Visit,
}

pub(super) fn cancel(db: &Connection, id: &str) -> Result<()> {
    db.execute("DELETE FROM recovery_watches WHERE profile_id=?1", [id])
        .map_err(write_error)?;
    Ok(())
}

impl Storage {
    pub fn change_workbench(
        &mut self,
        id: &str,
        action: Action,
        now: &str,
        live: bool,
    ) -> Result<()> {
        require_uuid(id)?;
        crate::threshold_alerts::validate_now(now)?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write_error)?;
        require(
            tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM profiles WHERE id=?1 AND archived=0)",
                [id],
                |r| r.get(0),
            )
            .map_err(read_error)?,
        )?;
        match action {
            Action::Reserve {
                run_id,
                window,
                reserve,
                alerts,
            } => {
                let source = read(&tx, id)?;
                require(source.run.as_ref() == Some(&run_id))?;
                let scope = params![id, window.limit_id, window.role];
                cancel(&tx, id)?;
                tx.execute("UPDATE workbench_events SET state='suppressed' WHERE profile_id=?1 AND limit_id=?2 AND role=?3 AND kind='reserve' AND state='queued'",scope).map_err(write_error)?;
                tx.execute(
                    "DELETE FROM reserves WHERE profile_id=?1 AND limit_id=?2 AND role=?3",
                    scope,
                )
                .map_err(write_error)?;
                if let Some(value) = reserve {
                    let point = source
                        .windows
                        .get(&window)
                        .and_then(|w| w.samples.last())
                        .ok_or(ActivityError::InvalidInput)?;
                    require(
                        value <= 99 && live && point.run == run_id && point.current(millis(now)?),
                    )?;
                    tx.execute(
                        "INSERT INTO reserves VALUES(?1,?2,?3,?4,?5,?6,?7,1,?8)",
                        params![
                            id,
                            source.binding,
                            window.limit_id,
                            window.role,
                            window.minutes,
                            value,
                            alerts,
                            run_id
                        ],
                    )
                    .map_err(write_error)?;
                }
            }
            Action::Watch { run_id, windows } => {
                require(live && !windows.is_empty() && windows.len() <= 32)?;
                let source = read(&tx, id)?;
                require(source.run.as_ref() == Some(&run_id))?;
                cancel(&tx, id)?;
                let watch = new_uuid()?;
                let mut reached = false;
                for window in windows {
                    let series = source
                        .windows
                        .get(&window)
                        .ok_or(ActivityError::InvalidInput)?;
                    let current = series.samples.last().ok_or(ActivityError::InvalidInput)?;
                    require(current.run == run_id && current.current(millis(now)?))?;
                    reached |=
                        current.remaining <= series.reserve.ok_or(ActivityError::InvalidInput)?;
                    tx.execute(
                        "INSERT INTO recovery_watches VALUES(?1,?2,?3,?4,?5,?6)",
                        params![id, watch, window.limit_id, window.role, run_id, now],
                    )
                    .map_err(write_error)?;
                }
                require(reached)?;
            }
            Action::CancelWatch => cancel(&tx, id)?,
            Action::Start { binding_id } => {
                require_uuid(&binding_id)?;
                require(tx.execute("INSERT INTO work_blocks SELECT ?1,profile_id,binding_id,?2,NULL FROM profile_bindings
                    WHERE profile_id=?3 AND binding_id=?4 AND NOT EXISTS(SELECT 1 FROM work_blocks WHERE profile_id=?3 AND ended_at IS NULL)",
                    params![new_uuid()?,now,id,binding_id]).map_err(write_error)?==1)?;
            }
            Action::End { id: block } => {
                require(tx.execute("UPDATE work_blocks SET ended_at=?1 WHERE id=?2 AND profile_id=?3 AND ended_at IS NULL AND started_at<=?1",params![now,block,id]).map_err(write_error)?==1)?;
            }
            Action::Delete { id: block } => {
                require(
                    tx.execute(
                        "DELETE FROM work_blocks WHERE id=?1 AND profile_id=?2",
                        params![block, id],
                    )
                    .map_err(write_error)?
                        == 1,
                )?;
            }
            Action::Dismiss { id: event } => {
                require(tx.execute("UPDATE workbench_events SET state='dismissed' WHERE id=?1 AND profile_id=?2 AND state='queued'",params![event,id]).map_err(write_error)?==1)?;
            }
            setting => {
                tx.execute(
                    "INSERT OR IGNORE INTO workbench_preferences(profile_id) VALUES(?1)",
                    [id],
                )
                .map_err(write_error)?;
                match setting {
                    Action::Ghost { enabled } => {
                        tx.execute(
                            "UPDATE workbench_preferences SET ghost=?1 WHERE profile_id=?2",
                            params![enabled, id],
                        )
                        .map_err(write_error)?;
                    }
                    Action::Renewal { enabled } => {
                        tx.execute(
                            "UPDATE workbench_preferences SET renewal=?1 WHERE profile_id=?2",
                            params![enabled, id],
                        )
                        .map_err(write_error)?;
                        if !enabled {
                            tx.execute("UPDATE workbench_events SET state='suppressed' WHERE profile_id=?1 AND kind='renewal' AND state='queued'",[id]).map_err(write_error)?;
                        }
                    }
                    Action::Weather { enabled } => {
                        tx.execute(
                            "UPDATE workbench_preferences SET weather=?1 WHERE profile_id=?2",
                            params![enabled, id],
                        )
                        .map_err(write_error)?;
                    }
                    Action::Visit => {
                        tx.execute(
                            "UPDATE workbench_preferences SET visited_at=?1 WHERE profile_id=?2",
                            params![now, id],
                        )
                        .map_err(write_error)?;
                    }
                    _ => return Err(ActivityError::InvalidInput),
                }
            }
        }
        tx.commit().map_err(write_error)
    }

    /// Turns off Community Weather opt-in on every local profile without deleting local data.
    pub fn disable_all_weather(&mut self) -> Result<()> {
        self.connection
            .execute(
                "UPDATE workbench_preferences SET weather=0 WHERE weather!=0",
                [],
            )
            .map_err(write_error)?;
        Ok(())
    }

    /// Coverage requires two explicitly selected, distinct user-confirmed records.
    /// Never merge profiles or infer their relationship from provider labels.
    pub fn subscription_coverage(
        &mut self,
        a: &str,
        b: &str,
        from: i64,
        to: i64,
        now: &str,
    ) -> Result<history::Coverage> {
        require(a != b && from >= 0 && to > from && to <= millis(now)? && to - from <= 31 * DAY)?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Deferred)
            .map_err(read_error)?;
        let plan = |id: &str| -> Result<_> {
            require_uuid(id)?;
            let (profile,start,until):(String,String,Option<String>)=tx.query_row(
                "SELECT profile_id,confirmed_at_utc,end_date FROM subscriptions WHERE id=?1 AND archived=0",
                [id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).map_err(read_error)?;
            let current = read(&tx, &profile)?;
            let start = millis(&start)?;
            let clear = move |time: i64| -> Option<bool> {
                if time < start
                    || current.windows.is_empty()
                    || !current.known_plan
                    || until.as_ref().is_some_and(|day| {
                        jiff::Timestamp::from_millisecond(time)
                            .is_ok_and(|t| t.to_string()[..10] >= day[..])
                    })
                {
                    return None;
                }
                let mut yes = true;
                for series in current.windows.values() {
                    yes &=
                        history::at(&series.samples, time)?.remaining > series.reserve.unwrap_or(0);
                }
                Some(yes)
            };
            Ok((profile, clear))
        };
        let (first, one) = plan(a)?;
        let (second, two) = plan(b)?;
        require(first != second)?;
        let coverage = history::coverage((from..to).step_by(300_000).map(|t| (t, one(t), two(t))));
        tx.commit().map_err(read_error)?;
        Ok(coverage)
    }
}
