use super::history::{self, DAY, MINUTE, Sample};
use crate::{
    ActivityError, Storage,
    activity::{read_error, require, require_uuid},
};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub(super) type Result<T> = std::result::Result<T, ActivityError>;
pub(super) fn millis(value: &str) -> Result<i64> {
    value
        .parse::<jiff::Timestamp>()
        .map(|t| t.as_millisecond())
        .map_err(|_| ActivityError::InvalidInput)
}

#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Window {
    pub limit_id: String,
    pub role: String,
    pub minutes: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowReport {
    pub window: Window,
    pub current: Option<Sample>,
    pub available: bool,
    pub reserve: Option<u8>,
    pub alerts: bool,
    pub margin: Option<i16>,
    pub watched: bool,
    pub ghost: Option<history::Comparison>,
    pub weekly: history::Review,
    pub history: history::HistoryFit,
    pub changes: Vec<Sample>,
    pub movement: Option<history::Movement>,
    pub prediction: Option<history::Prediction>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: String,
    pub start: i64,
    pub end: Option<i64>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub kind: String,
    pub observed_at: String,
    pub state: String,
    pub limit_id: Option<String>,
    pub role: Option<String>,
    pub reserve: Option<u8>,
    pub deadline: Option<String>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub profile_id: String,
    pub binding_id: Option<String>,
    pub run_id: Option<String>,
    pub windows: Vec<WindowReport>,
    pub blocks: Vec<Bookmark>,
    pub events: Vec<Event>,
    pub visited_at: Option<i64>,
    pub ghost: bool,
    pub renewal: bool,
    /// Community Weather opt-in for this account.
    pub weather: bool,
    pub truncated: bool,
}

/// One opted-in live window for Community Weather (SC-041). `unusual` is the
/// answer: is the Unusual badge on? None without a Ghost comparison: no vote.
#[derive(Debug, PartialEq, Eq)]
pub struct WeatherVote {
    pub plan: String,
    pub minutes: u32,
    pub unusual: Option<bool>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Query {
    pub profile_id: String,
    pub from: i64,
    pub to: i64,
    pub minutes: u16,
}

#[derive(Default)]
pub(super) struct Series {
    pub samples: Vec<Sample>,
    pub pace_eligible: Vec<bool>,
    pub reserve: Option<u8>,
    pub alerts: bool,
    pub watched: bool,
}

pub(super) struct Source {
    pub binding: Option<String>,
    pub run: Option<String>,
    pub known_plan: bool,
    pub windows: BTreeMap<Window, Series>,
    pub truncated: bool,
}

const HISTORY:&str="
WITH recent AS (
 SELECT r.id,r.provider_version,r.source_kind,r.observed_at_utc,r.completed_at_utc,
        e.adapter_revision,e.projection_version,e.reading_status
 FROM collection_runs r
 LEFT JOIN reading_evidence e ON e.collection_run_id=r.id
 WHERE r.profile_id=?1 AND r.binding_id=?2 AND r.source_method='account/rateLimits/read'
 AND r.outcome='accepted'
 ORDER BY r.observed_at_utc DESC,r.id DESC LIMIT 24001
)
SELECT r.id,r.observed_at_utc,r.completed_at_utc,a.limit_id,a.window_role,
 CASE a.window_role WHEN 'primary' THEN l.primary_duration_mins ELSE l.secondary_duration_mins END,
 CASE a.window_role WHEN 'primary' THEN l.primary_used_percent ELSE l.secondary_used_percent END,
 CASE a.window_role WHEN 'primary' THEN l.primary_resets_at_utc ELSE l.secondary_resets_at_utc END,
 a.generation_run_id,a.state,a.pending_reset_at_utc,
 coalesce(r.provider_version=latest.provider_version AND r.source_kind=latest.source_kind
 AND r.adapter_revision=current_e.adapter_revision AND r.projection_version=current_e.projection_version
 AND r.reading_status IN ('official','unofficial'),0)
 FROM recent r JOIN quota_limits l ON r.id=l.collection_run_id
 JOIN quota_reset_assessments a ON a.collection_run_id=r.id AND a.limit_id=l.limit_id
 JOIN collection_runs latest ON latest.id=?3 LEFT JOIN reading_evidence current_e ON current_e.collection_run_id=latest.id
 ORDER BY r.observed_at_utc DESC, r.id DESC LIMIT 96001";

pub(super) fn read(db: &Connection, id: &str) -> Result<Source> {
    require_uuid(id)?;
    let (binding, run, known_plan): (Option<String>, Option<String>, bool) = db
        .query_row(
            "SELECT b.binding_id,q.collection_run_id,coalesce(length(trim(e.returned_plan))>0,0)
        FROM profiles p LEFT JOIN profile_bindings b ON p.id=b.profile_id
        LEFT JOIN profile_identity_events e ON e.id=b.binding_id
        LEFT JOIN current_quota_readings q ON q.profile_id=p.id AND q.binding_id=b.binding_id
        WHERE p.id=?1 AND p.archived=0",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(read_error)?
        .ok_or(ActivityError::ProfileUnavailable)?;
    let mut source = Source {
        binding,
        run,
        known_plan,
        windows: BTreeMap::new(),
        truncated: false,
    };
    let (Some(binding), Some(run)) = (&source.binding, &source.run) else {
        return Ok(source);
    };
    let mut stmt = db.prepare(HISTORY).map_err(read_error)?;
    let mut rows = stmt.query(params![id, binding, run]).map_err(read_error)?;
    let mut seen = 0;
    let mut count = 0;
    let mut previous = String::new();
    while let Some(row) = rows.next().map_err(read_error)? {
        let run_id: String = row.get(0).map_err(read_error)?;
        if previous != run_id {
            seen += 1;
            previous.clone_from(&run_id);
        }
        count += 1;
        if seen > 24000 || count > 96000 {
            source.truncated = true;
            break;
        }
        let Some(minutes) = row.get::<_, Option<i64>>(5).map_err(read_error)? else {
            continue;
        };
        let key = Window {
            limit_id: row.get(3).map_err(read_error)?,
            role: row.get(4).map_err(read_error)?,
            minutes,
        };
        if &run_id != run && !source.windows.contains_key(&key) {
            continue;
        }
        let when: String = row.get(1).map_err(read_error)?;
        let completed: String = row.get(2).map_err(read_error)?;
        let at = millis(&when)?;
        let reset = row
            .get::<_, Option<String>>(7)
            .map_err(read_error)?
            .as_deref()
            .map(millis)
            .transpose()?;
        let generation: Option<String> = row.get(8).map_err(read_error)?;
        let pending = row
            .get::<_, Option<String>>(10)
            .map_err(read_error)?
            .as_deref()
            .map(millis)
            .transpose()?;
        let pace_eligible = row.get::<_, bool>(11).map_err(read_error)?
            && crate::threshold_alerts::fresh(&when, &completed, &completed)
            && reset.is_none_or(|end| end > at && end - at <= minutes.saturating_mul(MINUTE));
        let eligible = pace_eligible
            && row.get::<_, String>(9).map_err(read_error)? == "confirmed"
            && pending.is_none_or(|end| end > at);
        let used: u8 = row.get(6).map_err(read_error)?;
        let series = source.windows.entry(key).or_default();
        series.samples.push(Sample {
            at,
            remaining: 100u8.checked_sub(used).ok_or(ActivityError::InvalidInput)?,
            reset,
            confirmed_reset: eligible && generation.as_ref() == Some(&run_id),
            run: run_id,
            generation,
            eligible,
        });
        series.pace_eligible.push(pace_eligible);
    }
    for (key, series) in &mut source.windows {
        series.samples.reverse();
        series.pace_eligible.reverse();
        let rule:Option<(u8,bool,bool)>=db.query_row(
          "SELECT v.reserve,v.alerts,EXISTS(SELECT 1 FROM recovery_watches w WHERE w.profile_id=v.profile_id AND w.limit_id=v.limit_id AND w.role=v.role)
           FROM reserves v JOIN collection_runs b ON b.id=v.baseline JOIN collection_runs r ON r.id=?6
           WHERE v.profile_id=?1 AND v.binding_id=?2 AND v.limit_id=?3 AND v.role=?4 AND v.duration=?5 AND v.enabled=1
           AND b.source_kind=r.source_kind AND b.provider_version=r.provider_version",
          params![id,binding,key.limit_id,key.role,key.minutes,run],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(read_error)?;
        if let Some((reserve, alerts, watched)) = rule {
            series.reserve = Some(reserve);
            series.alerts = alerts;
            series.watched = watched;
        }
    }
    Ok(source)
}

/// The one prediction of a window. Left shows it and Compare takes its warning from it.
fn prediction(
    db: &Connection,
    id: &str,
    key: &Window,
    series: &Series,
    now: i64,
) -> Option<history::Prediction> {
    let role = match key.role.as_str() {
        "primary" => crate::QuotaWindowRole::Primary,
        "secondary" => crate::QuotaWindowRole::Secondary,
        _ => return None,
    };
    history::predict(
        &series.samples,
        &series.pace_eligible,
        now,
        key.minutes,
        |sample| {
            crate::quota::pace_points_for_run(db, id, &sample.run, &key.limit_id, role, None)
                .ok()
                .flatten()
        },
    )
}

fn events(db: &Connection, id: &str) -> Result<Vec<Event>> {
    db.prepare("SELECT id,kind,observed_at,state,limit_id,role,reserve,deadline FROM workbench_events WHERE profile_id=?1 ORDER BY observed_at DESC,id DESC LIMIT 100")
        .map_err(read_error)?.query_map([id],|r|Ok(Event{id:r.get(0)?,kind:r.get(1)?,observed_at:r.get(2)?,state:r.get(3)?,limit_id:r.get(4)?,role:r.get(5)?,reserve:r.get(6)?,deadline:r.get(7)?}))
        .map_err(read_error)?.collect::<rusqlite::Result<_>>().map_err(read_error)
}

fn bookmarks(db: &Connection, id: &str, binding: &Option<String>) -> Result<Vec<Bookmark>> {
    let mut stmt=db.prepare("SELECT id,started_at,ended_at FROM work_blocks WHERE profile_id=?1 AND binding_id=?2 ORDER BY started_at DESC,id DESC LIMIT 100").map_err(read_error)?;
    let mut rows = stmt.query(params![id, binding]).map_err(read_error)?;
    let mut list = Vec::new();
    while let Some(r) = rows.next().map_err(read_error)? {
        list.push(Bookmark {
            id: r.get(0).map_err(read_error)?,
            start: millis(&r.get::<_, String>(1).map_err(read_error)?)?,
            end: r
                .get::<_, Option<String>>(2)
                .map_err(read_error)?
                .as_deref()
                .map(millis)
                .transpose()?,
        });
    }
    Ok(list)
}

impl Storage {
    /// The limits of `current` that past windows warn about, for a measured pace that lasts
    /// (SC-058). None for an archived account or when a newer reading exists. It reads the whole
    /// history, but the runs before `current` never change, so the answer can be kept with its run.
    pub fn past_window_warnings(
        &self,
        current: &crate::StoredQuota,
    ) -> Result<Option<BTreeSet<Window>>> {
        let id = &current.binding.profile_id;
        let source = match read(&self.connection, id) {
            Err(ActivityError::ProfileUnavailable) => return Ok(None),
            source => source?,
        };
        if source.run.as_ref() != Some(&current.commit.collection_run_id) {
            return Ok(None);
        }
        Ok(Some(
            source
                .windows
                .into_iter()
                .filter(|(key, series)| {
                    series.samples.last().is_some_and(|last| {
                        matches!(
                            prediction(&self.connection, id, key, series, last.at),
                            Some(history::Prediction::Range { .. })
                        )
                    })
                })
                .map(|(key, _)| key)
                .collect(),
        ))
    }

    /// Lists non-archived profiles that opted in to Community Weather without reading history.
    pub fn weather_opt_in_profiles(&self) -> Result<Vec<(String, crate::ProfileProvider)>> {
        let mut stmt = self
            .connection
            .prepare(
                "SELECT w.profile_id, p.provider FROM workbench_preferences w \
                 JOIN profiles p ON p.id = w.profile_id \
                 WHERE w.weather = 1 AND p.archived = 0 \
                 ORDER BY w.profile_id",
            )
            .map_err(read_error)?;
        let mut rows = stmt.query([]).map_err(read_error)?;
        let mut out = Vec::new();
        while let Some(row) = rows.next().map_err(read_error)? {
            let id: String = row.get(0).map_err(read_error)?;
            let raw_provider: String = row.get(1).map_err(read_error)?;
            if let Some(provider) = crate::ProfileProvider::parse(&raw_provider) {
                out.push((id, provider));
            }
        }
        Ok(out)
    }

    pub fn workbench(&mut self, query: &Query, now: &str, live: bool) -> Result<Report> {
        self.workbench_inner(query, now, live, false, true)
    }

    fn workbench_inner(
        &mut self,
        query: &Query,
        now: &str,
        live: bool,
        force_ghost: bool,
        need_prediction: bool,
    ) -> Result<Report> {
        let id = &query.profile_id;
        let now = millis(now)?;
        require(
            query.from >= 0
                && query.from < query.to
                && query.to <= now + DAY
                && query.to - query.from <= 366 * DAY
                && (1..=1440).contains(&query.minutes),
        )?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Deferred)
            .map_err(read_error)?;
        let source = read(&tx, id)?;
        let blocks = bookmarks(&tx, id, &source.binding)?;
        let pairs: Vec<_> = blocks
            .iter()
            .filter_map(|b| Some((b.start, b.end?)))
            .collect();
        let (visited, ghost, renewal, weather): (Option<String>, bool, bool, bool) = tx
            .query_row(
                "SELECT visited_at,ghost,renewal,weather FROM workbench_preferences WHERE profile_id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(read_error)?
            .unwrap_or((None, true, false, false));
        let mut windows = Vec::new();
        let mut truncated = source.truncated;
        for (key, series) in source.windows {
            let samples = &series.samples;
            let current = samples.last().cloned();
            let eligible = current.as_ref().filter(|s| live && s.current(now));
            let pace_eligible = current
                .as_ref()
                .zip(series.pace_eligible.last().copied())
                .filter(|(s, ok)| live && history::pace_current(s, *ok, now));
            let margin = eligible
                .zip(series.reserve)
                .map(|(s, r)| i16::from(s.remaining) - i16::from(r));
            let reserve = series.reserve.unwrap_or(0);
            let end = query.to.min(now);
            let range = &samples[samples.partition_point(|s| s.at < query.from)
                ..samples.partition_point(|s| s.at < query.to)];
            truncated |= range.len() > 2048;
            let changes = range[range.len().saturating_sub(2048)..].to_vec();
            let reference = ((ghost || force_ghost) && eligible.is_some())
                .then(|| history::ghost(samples, now, source.known_plan));
            let prediction = (need_prediction && pace_eligible.is_some())
                .then(|| prediction(&tx, id, &key, &series, now))
                .flatten();
            windows.push(WindowReport {
                window: key,
                available: eligible.is_some(),
                current,
                reserve: series.reserve,
                alerts: series.alerts,
                watched: series.watched,
                margin,
                ghost: reference,
                prediction,
                changes,
                weekly: history::review(samples, now - 7 * DAY, now + 1, reserve),
                history: history::fit(
                    samples,
                    &pairs,
                    i64::from(query.minutes),
                    reserve,
                    source.known_plan,
                ),
                movement: history::movement(samples, query.from, end),
            });
        }
        let report = Report {
            profile_id: id.clone(),
            binding_id: source.binding,
            run_id: source.run,
            windows,
            blocks,
            events: events(&tx, id)?,
            visited_at: visited.as_deref().map(millis).transpose()?,
            ghost,
            renewal,
            weather,
            truncated,
        };
        tx.commit().map_err(read_error)?;
        Ok(report)
    }
}

impl Storage {
    /// Community Weather windows for one account: only with its opt-in, a known
    /// plan and a live reading. A window with fewer than ten matched windows has no answer.
    pub fn weather_votes(
        &mut self,
        profile_id: &str,
        now: &str,
        live: bool,
    ) -> Result<Vec<WeatherVote>> {
        let at = millis(now)?;
        let report = self.workbench_inner(
            &Query {
                profile_id: profile_id.into(),
                from: at - DAY,
                to: at + 1,
                minutes: 60,
            },
            now,
            live,
            true,
            false,
        )?;
        if !report.weather {
            return Ok(Vec::new());
        }
        let plan: Option<String> = self
            .connection
            .query_row(
                "SELECT trim(e.returned_plan) FROM profile_bindings b JOIN profile_identity_events e ON e.id=b.binding_id WHERE b.profile_id=?1",
                [profile_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(read_error)?
            .flatten()
            .filter(|p: &String| !p.is_empty());
        let Some(plan) = plan else {
            return Ok(Vec::new());
        };
        Ok(report
            .windows
            .iter()
            .filter(|w| w.available)
            .filter_map(|w| {
                let answer = w
                    .ghost
                    .as_ref()
                    .filter(|g| g.matches.len() >= history::RANGE_WINDOWS)
                    // Less left than usual is unusual drain. More left is not a complaint.
                    .map(|g| g.unusual == Some("below"));
                Some(WeatherVote {
                    plan: plan.clone(),
                    minutes: u32::try_from(w.window.minutes).ok()?,
                    unusual: answer,
                })
            })
            .collect())
    }
}
