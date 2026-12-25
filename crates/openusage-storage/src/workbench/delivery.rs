use super::{actions::cancel, read::Result};
use crate::{
    ActivityError, Storage, StoredQuota,
    activity::{new_uuid, read_error, require, write_error},
    reset_notifications, threshold_alerts,
};
use jiff::{Timestamp, tz::TimeZone};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};

// Bind crossing evidence to the pair that was actually committed together.
// Both sources must still use the semantics accepted when the rule was saved.
pub(crate) fn record(
    db: &Connection,
    packet: &StoredQuota,
    completed: &str,
    now: &str,
) -> Result<()> {
    let id = &packet.binding.profile_id;
    if !db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM reserves WHERE profile_id=?1 AND enabled=1)",
            [id],
            |r| r.get::<_, bool>(0),
        )
        .map_err(read_error)?
    {
        return Ok(());
    }
    let run = &packet.commit.collection_run_id;
    let suspended=db.execute("UPDATE reserves AS v SET enabled=0 WHERE profile_id=?1 AND enabled=1
      AND NOT EXISTS (SELECT 1 FROM current_quota c
        JOIN collection_runs n ON n.id=c.collection_run_id JOIN collection_runs b ON b.id=v.baseline
        JOIN reading_evidence en ON en.collection_run_id=n.id JOIN reading_evidence eb ON eb.collection_run_id=b.id
        WHERE c.collection_run_id=?2 AND c.binding_id=v.binding_id AND c.limit_id=v.limit_id
          AND c.window_role=v.role AND c.window_duration_mins=v.duration
          AND n.provider_version=b.provider_version AND n.source_kind=b.source_kind
          AND en.adapter_revision=eb.adapter_revision AND en.projection_version=eb.projection_version)",
        params![id,run]).map_err(write_error)?;
    if suspended > 0 {
        cancel(db, id)?;
    }
    if !threshold_alerts::fresh(&packet.commit.observed_at_utc, completed, now)
        || !reset_notifications::source_eligible(packet.source_kind.as_str())
    {
        return Ok(());
    }
    let mut stmt=db.prepare("SELECT v.limit_id,v.role,v.reserve,v.alerts,a.generation_run_id,
        EXISTS(SELECT 1 FROM threshold_alert_events t JOIN alert_events e ON e.id=t.event_id
          JOIN reset_notification_outbox o ON o.event_id=t.event_id
          WHERE t.evidence_run_id=?2 AND e.limit_id=v.limit_id AND e.window_role=v.role AND o.state='queued')
        FROM reserves v JOIN current_quota c ON c.profile_id=v.profile_id AND c.limit_id=v.limit_id AND c.window_role=v.role
        JOIN quota_snapshots q ON q.id=c.collection_run_id
        JOIN quota_reset_assessments a ON a.collection_run_id=q.id AND a.limit_id=v.limit_id AND a.window_role=v.role
        JOIN quota_reset_assessments prior ON prior.collection_run_id=q.previous_quota_run_id AND prior.limit_id=v.limit_id AND prior.window_role=v.role
        JOIN quota_limits p ON p.collection_run_id=prior.collection_run_id AND p.limit_id=v.limit_id
        JOIN reading_evidence evidence ON evidence.collection_run_id=prior.collection_run_id
        WHERE v.profile_id=?1 AND v.enabled=1 AND q.id=?2 AND a.state='confirmed' AND prior.state='confirmed'
          AND a.generation_run_id=prior.generation_run_id AND a.pending_reset_at_utc>?3 AND c.resets_at_utc>?3
          AND c.used_percent>=100-v.reserve AND
          (CASE v.role WHEN 'primary' THEN p.primary_used_percent ELSE p.secondary_used_percent END)<100-v.reserve").map_err(read_error)?;
    let mut rows = stmt.query(params![id, run, now]).map_err(read_error)?;
    while let Some(row) = rows.next().map_err(read_error)? {
        let limit: String = row.get(0).map_err(read_error)?;
        let role: String = row.get(1).map_err(read_error)?;
        let reserve: u8 = row.get(2).map_err(read_error)?;
        let alerts: bool = row.get(3).map_err(read_error)?;
        let generation: String = row.get(4).map_err(read_error)?;
        let combined: bool = row.get(5).map_err(read_error)?;
        let state = if !alerts {
            "suppressed"
        } else if combined {
            "combined"
        } else {
            "queued"
        };
        db.execute("INSERT INTO workbench_events VALUES(?1,?2,'reserve',?3,?4,?5,?6,?7,?8,NULL,?9) ON CONFLICT DO NOTHING",
            params![new_uuid()?,id,generation,packet.commit.observed_at_utc,run,limit,role,reserve,state]).map_err(write_error)?;
    }
    Ok(())
}

pub struct Delivery {
    pub id: String,
    pub profile_id: String,
    pub label: String,
    pub observed_at: String,
    pub kind: String,
    pub reserve: Option<u8>,
    pub deadline: Option<String>,
}

fn renewal(db: &Connection, now: &str, today: &str, tomorrow: &str) -> Result<()> {
    // A reminder becomes due one civil day ahead. Do not notify for an
    // already expired period or a subscription entered after that period.
    let mut statement=db.prepare("WITH deadlines AS (
        SELECT id,profile_id,renewal_date AS day FROM subscriptions WHERE archived=0 AND (end_date IS NULL OR renewal_date<=end_date)
        UNION SELECT id,profile_id,end_date FROM subscriptions WHERE archived=0)
        SELECT d.id,d.profile_id,d.day FROM deadlines d JOIN workbench_preferences v USING(profile_id)
        JOIN profiles p ON p.id=d.profile_id WHERE v.renewal=1 AND p.archived=0 AND d.day BETWEEN ?1 AND ?2
        AND NOT EXISTS(SELECT 1 FROM workbench_events e WHERE e.reference=d.id AND e.deadline=d.day)
        ORDER BY d.day,d.id LIMIT 20").map_err(read_error)?;
    let mut rows = statement.query([today, tomorrow]).map_err(read_error)?;
    while let Some(r) = rows.next().map_err(read_error)? {
        let plan: String = r.get(0).map_err(read_error)?;
        let id: String = r.get(1).map_err(read_error)?;
        let date: String = r.get(2).map_err(read_error)?;
        db.execute("INSERT INTO workbench_events VALUES(?1,?2,'renewal',?3,?4,NULL,NULL,NULL,NULL,?5,'queued')",
            params![new_uuid()?,id,plan,now,date]).map_err(write_error)?;
    }
    Ok(())
}

fn recovered(db: &Connection, id: &str, now: &str) -> Result<bool> {
    // A packet is atomic across limits. An absent window fails the NOT EXISTS
    // condition. Every selected window must have later, eligible evidence.
    let ready:Option<(String,String,String,String)>=db.query_row(
      "SELECT w.watch_id,r.id,r.observed_at_utc,r.completed_at_utc FROM recovery_watches w
      JOIN current_quota_readings c ON c.profile_id=w.profile_id
      JOIN profile_bindings pb ON pb.profile_id=c.profile_id AND pb.binding_id=c.binding_id
      JOIN collection_runs r ON r.id=c.collection_run_id
      JOIN reading_evidence evidence ON evidence.collection_run_id=r.id
      WHERE w.profile_id=?1 AND r.observed_at_utc>w.armed_at
      AND NOT EXISTS(SELECT 1 FROM recovery_watches m WHERE m.profile_id=w.profile_id AND
        NOT EXISTS(SELECT 1 FROM current_quota q
          JOIN reserves v ON v.profile_id=q.profile_id AND v.limit_id=q.limit_id AND v.role=q.window_role
          JOIN quota_reset_assessments a ON a.collection_run_id=q.collection_run_id AND a.limit_id=q.limit_id AND a.window_role=q.window_role
          JOIN quota_limits initial ON initial.collection_run_id=m.armed_run AND initial.limit_id=m.limit_id
          JOIN quota_reset_assessments prior ON prior.collection_run_id=m.armed_run AND prior.limit_id=m.limit_id AND prior.window_role=m.role
          WHERE q.collection_run_id=r.id AND q.limit_id=m.limit_id AND q.window_role=m.role AND m.watch_id=w.watch_id
           AND v.enabled=1 AND v.binding_id=q.binding_id AND v.duration=q.window_duration_mins
           AND q.used_percent<100-v.reserve AND a.state='confirmed' AND a.pending_reset_at_utc>?2 AND q.resets_at_utc>?2
           AND (a.generation_run_id!=prior.generation_run_id OR
             (CASE m.role WHEN 'primary' THEN initial.primary_used_percent ELSE initial.secondary_used_percent END)<100-v.reserve)))
      LIMIT 1",params![id,now],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).optional().map_err(read_error)?;
    if let Some((watch, run, observed, completed)) = ready
        && threshold_alerts::fresh(&observed, &completed, now)
    {
        let inserted=db.execute("INSERT INTO workbench_events VALUES(?1,?2,'recovered',?3,?4,?5,NULL,NULL,NULL,NULL,'queued') ON CONFLICT DO NOTHING",
          params![new_uuid()?,id,watch,observed,run]).map_err(write_error)?;
        return Ok(inserted == 1);
    }
    Ok(false)
}

impl Storage {
    /// Durable claim before the OS call. A lost receipt stays uncertain.
    pub fn claim_workbench(&mut self, now: &str, live: &[String]) -> Result<Option<Delivery>> {
        self.claim_workbench_since(now, live, None)
    }
    pub fn claim_workbench_since(
        &mut self,
        now: &str,
        live: &[String],
        not_before: Option<&str>,
    ) -> Result<Option<Delivery>> {
        threshold_alerts::validate_now(now)?;
        if !self.connection.query_row("SELECT EXISTS(SELECT 1 FROM workbench_preferences WHERE renewal=1)
            OR EXISTS(SELECT 1 FROM recovery_watches) OR EXISTS(SELECT 1 FROM workbench_events WHERE state='queued')",
            [],|r|r.get::<_,bool>(0)).map_err(read_error)? {return Ok(None);}
        let instant = now
            .parse::<Timestamp>()
            .map_err(|_| ActivityError::InvalidInput)?;
        let zone = TimeZone::get(&self.time_zone().map_err(|_| ActivityError::ReadFailed)?)
            .map_err(|_| ActivityError::InvalidInput)?;
        let today = instant.to_zoned(zone).date();
        let tomorrow = today.tomorrow().map_err(|_| ActivityError::InvalidInput)?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write_error)?;
        renewal(&tx, now, &today.to_string(), &tomorrow.to_string())?;
        let prefs = reset_notifications::load(&tx).map_err(|_| ActivityError::ReadFailed)?;
        if reset_notifications::quiet(&prefs, instant).map_err(|_| ActivityError::ReadFailed)? {
            tx.commit().map_err(write_error)?;
            return Ok(None);
        }
        for id in live {
            // Create at most one recovery and claim it in this transaction.
            if recovered(&tx, id, now)? {
                break;
            }
        }
        let mut stmt=tx.prepare("SELECT e.id,e.profile_id,p.name,e.observed_at,e.kind,e.reserve,e.deadline,
            CASE e.kind WHEN 'renewal' THEN EXISTS(SELECT 1 FROM subscriptions s JOIN workbench_preferences v USING(profile_id)
               WHERE s.id=e.reference AND s.profile_id=e.profile_id AND s.archived=0 AND v.renewal=1 AND
                e.deadline IN(s.end_date,s.renewal_date) AND e.deadline>=?1)
            WHEN 'reserve' THEN EXISTS(SELECT 1 FROM current_quota q JOIN reserves v
               ON q.profile_id=v.profile_id AND v.limit_id=q.limit_id AND v.role=q.window_role
               JOIN quota_reset_assessments a ON a.collection_run_id=q.collection_run_id AND a.limit_id=q.limit_id AND a.window_role=q.window_role
               JOIN collection_runs r ON r.id=q.collection_run_id
               WHERE v.profile_id=e.profile_id AND v.limit_id=e.limit_id AND v.role=e.role AND v.reserve=e.reserve
               AND v.binding_id=q.binding_id AND v.alerts=1 AND v.enabled=1 AND a.state='confirmed'
               AND a.generation_run_id=e.reference AND a.pending_reset_at_utc>?2 AND q.used_percent>=100-v.reserve
               AND r.observed_at_utc>?3 AND r.observed_at_utc<=?2)
            ELSE EXISTS(SELECT 1 FROM recovery_watches w WHERE w.watch_id=e.reference AND w.profile_id=e.profile_id) END
            FROM workbench_events e JOIN profiles p ON p.id=e.profile_id WHERE e.state='queued' AND p.archived=0
            ORDER BY e.kind='recovered' DESC,e.observed_at,e.id LIMIT 100").map_err(read_error)?;
        let cutoff = instant
            .checked_sub(jiff::Span::new().minutes(10))
            .map_err(|_| ActivityError::InvalidInput)?;
        let mut rows = stmt
            .query(params![today.to_string(), now, format!("{cutoff:.3}")])
            .map_err(read_error)?;
        let mut claim = None;
        while let Some(r) = rows.next().map_err(read_error)? {
            let event = Delivery {
                id: r.get(0).map_err(read_error)?,
                profile_id: r.get(1).map_err(read_error)?,
                label: r.get(2).map_err(read_error)?,
                observed_at: r.get(3).map_err(read_error)?,
                kind: r.get(4).map_err(read_error)?,
                reserve: r.get(5).map_err(read_error)?,
                deadline: r.get(6).map_err(read_error)?,
            };
            if not_before.is_some_and(|until| event.observed_at.as_str() < until) {
                continue;
            }
            if event.kind != "renewal" && !live.contains(&event.profile_id) {
                continue;
            }
            let valid: bool = r.get(7).map_err(read_error)?;
            if !valid {
                tx.execute(
                    "UPDATE workbench_events SET state='suppressed' WHERE id=?1",
                    [&event.id],
                )
                .map_err(write_error)?;
                continue;
            }
            if event.kind == "recovered" {
                cancel(&tx, &event.profile_id)?;
            }
            tx.execute(
                "UPDATE workbench_events SET state='uncertain' WHERE id=?1",
                [&event.id],
            )
            .map_err(write_error)?;
            claim = Some(event);
            break;
        }
        drop(rows);
        drop(stmt);
        tx.commit().map_err(write_error)?;
        Ok(claim)
    }
    /// Records each alert from before `until` as suppressed, so it is never sent (SC-067). While
    /// the snooze lasts, reminders and recoveries become due as usual and are suppressed too.
    pub fn suppress_snoozed(&mut self, now: &str, until: &str, live: &[String]) -> Result<()> {
        threshold_alerts::validate_now(now)?;
        threshold_alerts::validate_now(until)?;
        let instant = now
            .parse::<Timestamp>()
            .map_err(|_| ActivityError::InvalidInput)?;
        let zone = TimeZone::get(&self.time_zone().map_err(|_| ActivityError::ReadFailed)?)
            .map_err(|_| ActivityError::InvalidInput)?;
        let today = instant.to_zoned(zone).date();
        let tomorrow = today.tomorrow().map_err(|_| ActivityError::InvalidInput)?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write_error)?;
        if now < until {
            renewal(&tx, now, &today.to_string(), &tomorrow.to_string())?;
        }
        for id in live {
            recovered(&tx, id, now)?;
        }
        // A sent recovery ends its watch, so a suppressed one ends it too.
        tx.execute(
            "DELETE FROM recovery_watches WHERE watch_id IN(SELECT reference FROM workbench_events
              WHERE kind='recovered' AND state='queued' AND observed_at<?1)",
            [until],
        )
        .map_err(write_error)?;
        tx.execute(
            "UPDATE workbench_events SET state='suppressed' WHERE state='queued' AND observed_at<?1",
            [until],
        )
        .map_err(write_error)?;
        tx.execute(
            "UPDATE reset_notification_outbox SET state='suppressed' WHERE state='queued' AND event_id IN(
              SELECT id FROM alert_events WHERE evidence_at_utc<?1
              UNION ALL SELECT id FROM operational_alert_events WHERE evidence_at_utc<?1)",
            [until],
        )
        .map_err(write_error)?;
        tx.commit().map_err(write_error)
    }
    pub fn finish_workbench(&mut self, id: &str, submitted: bool) -> Result<()> {
        require(
            self.connection
                .execute(
                    "UPDATE workbench_events SET state=?1 WHERE id=?2 AND state='uncertain'",
                    params![if submitted { "submitted" } else { "failed" }, id],
                )
                .map_err(write_error)?
                == 1,
        )
    }
}
