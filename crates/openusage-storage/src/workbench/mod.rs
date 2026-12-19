//! Local, binding-scoped planning. No derived values are provider observations.
use crate::{
    BackupValidationError,
    backup_validation::{require, sql_error},
};
use rusqlite::Connection;

pub(crate) const TABLES: &[(&str, &str)] = &[
    (
        "reserves",
        "profile_id,binding_id,limit_id,role,duration,reserve,alerts,enabled,baseline",
    ),
    (
        "work_blocks",
        "id,profile_id,binding_id,started_at,ended_at",
    ),
    (
        "workbench_preferences",
        "profile_id,visited_at,ghost,renewal,weather",
    ),
    (
        "workbench_events",
        "id,profile_id,kind,reference,observed_at,run_id,limit_id,role,reserve,deadline,state",
    ),
    (
        "recovery_watches",
        "profile_id,watch_id,limit_id,role,armed_run,armed_at",
    ),
];

pub(crate) fn remove(
    db: &Connection,
    profile: Option<&str>,
    archive: bool,
) -> rusqlite::Result<()> {
    if archive {
        for sql in [
            "DELETE FROM recovery_watches WHERE (?1 IS NULL OR profile_id=?1)",
            "UPDATE reserves SET enabled=0 WHERE (?1 IS NULL OR profile_id=?1)",
            "UPDATE workbench_preferences SET renewal=0 WHERE (?1 IS NULL OR profile_id=?1)",
            "UPDATE workbench_events SET state='suppressed' WHERE state='queued' AND (?1 IS NULL OR profile_id=?1)",
        ] {
            db.execute(sql, [profile])?;
        }
    } else {
        for (table, _) in TABLES.iter().rev() {
            db.execute(
                &format!("DELETE FROM {table} WHERE (?1 IS NULL OR profile_id=?1)"),
                [profile],
            )?;
        }
    }
    Ok(())
}

pub(crate) fn validate(db: &Connection, schema: &str) -> Result<(), BackupValidationError> {
    // Caller has checked schema identity, integrity and foreign keys. Check
    // cross-record ownership before admitting a backup to the restore path.
    let wrong:bool=db.query_row(&format!("SELECT EXISTS(
        SELECT 1 FROM {schema}.reserves r JOIN {schema}.quota_limits l
          ON l.collection_run_id=r.baseline AND l.limit_id=r.limit_id
          WHERE r.duration IS NOT CASE r.role WHEN 'primary' THEN l.primary_duration_mins ELSE l.secondary_duration_mins END
        UNION ALL SELECT 1 FROM {schema}.recovery_watches w
          JOIN {schema}.reserves r USING(profile_id,limit_id,role)
          JOIN {schema}.collection_runs c ON c.id=w.armed_run
          WHERE c.binding_id!=r.binding_id OR c.profile_id!=w.profile_id OR r.enabled=0
        UNION ALL SELECT 1 FROM {schema}.workbench_events e
          LEFT JOIN {schema}.collection_runs c ON c.id=e.run_id
          WHERE e.run_id IS NOT NULL AND (c.profile_id IS NOT e.profile_id OR c.observed_at_utc IS NOT e.observed_at)
        UNION ALL SELECT 1 FROM {schema}.workbench_events e
          JOIN {schema}.quota_reset_assessments a ON a.collection_run_id=e.run_id AND a.limit_id=e.limit_id AND a.window_role=e.role
          WHERE e.kind='reserve' AND (a.generation_run_id IS NOT e.reference OR a.state!='confirmed')
        UNION ALL SELECT 1 FROM {schema}.workbench_events e WHERE e.kind='recovered' AND e.state='queued'
        UNION ALL SELECT 1 FROM {schema}.recovery_watches GROUP BY profile_id
          HAVING count(DISTINCT watch_id)>1 OR count(DISTINCT armed_run)>1 OR count(DISTINCT armed_at)>1
    )"),[],|r|r.get(0)).map_err(sql_error)?;
    require(!wrong)?;
    for (label, select) in [
        (
            "id",
            "SELECT id FROM @.work_blocks UNION ALL SELECT watch_id FROM @.recovery_watches UNION ALL SELECT id FROM @.workbench_events UNION ALL SELECT reference FROM @.workbench_events",
        ),
        (
            "instant",
            "SELECT started_at FROM @.work_blocks UNION ALL SELECT ended_at FROM @.work_blocks WHERE ended_at IS NOT NULL UNION ALL SELECT armed_at FROM @.recovery_watches UNION ALL SELECT observed_at FROM @.workbench_events UNION ALL SELECT visited_at FROM @.workbench_preferences WHERE visited_at IS NOT NULL",
        ),
        (
            "day",
            "SELECT deadline FROM @.workbench_events WHERE deadline IS NOT NULL",
        ),
    ] {
        let mut stmt = db
            .prepare(&select.replace("@.", &format!("{schema}.")))
            .map_err(sql_error)?;
        let mut rows = stmt.query([]).map_err(sql_error)?;
        while let Some(row) = rows.next().map_err(sql_error)? {
            let value: String = row.get(0).map_err(sql_error)?;
            require(match label {
                "id" => crate::activity::require_uuid(&value).is_ok(),
                "day" => value
                    .parse::<jiff::civil::Date>()
                    .is_ok_and(|v| v.to_string() == value),
                _ => crate::threshold_alerts::validate_now(&value).is_ok(),
            })?;
        }
    }
    Ok(())
}

mod history;
#[cfg(test)]
pub(crate) fn drop_tables_for_legacy_fixture(db: &Connection, schema: &str) {
    for (table, _) in TABLES.iter().rev() {
        db.execute_batch(&format!("DROP TABLE {schema}.{table}"))
            .unwrap();
    }
    // Schema v19 adds provider/auth_mode to profiles; legacy fixtures downgrade below v19.
    let has_v19: bool = db
        .query_row(
            &format!("SELECT EXISTS(SELECT 1 FROM {schema}.pragma_table_info('profiles') WHERE name = 'provider')"),
            [],
            |row| row.get(0),
        )
        .unwrap();
    if has_v19 {
        db.execute_batch(&format!(
            "ALTER TABLE {schema}.profiles DROP COLUMN provider; ALTER TABLE {schema}.profiles DROP COLUMN auth_mode;"
        ))
        .unwrap();
    }
}

mod read;
pub use read::{Query, Report, WeatherVote, Window};
mod actions;
pub use actions::Action;
pub use history::Coverage;
mod delivery;
pub use delivery::Delivery;
pub(crate) use delivery::record;
