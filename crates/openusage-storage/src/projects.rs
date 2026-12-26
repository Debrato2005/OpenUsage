//! Project names, consent and links (OU-PROJ-001 to OU-PROJ-004, SC-060). A token count never changes here.
//! Raw names from before consent stay in the older columns until the person keeps or deletes them.

use crate::backup_validation::canonical_uuid;
use crate::local_logs::valid_model;
use crate::{BackupValidationError, LocalLogError, Storage, activity};
use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params};
use std::collections::{BTreeMap, BTreeSet, HashMap};

type Result<T> = std::result::Result<T, LocalLogError>;

const MAX_COUNT: u64 = 1_000_000_000_000_000;
const MAX_ROWS: usize = 200_000;
const DAY_COUNTS: &str = "input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,total_tokens,estimated_value_usd_micros";

pub(crate) const CONSENTS: (&str, &str) = ("project_consents", "tool,grant_id,granted_at_utc");
/// In copy order. Restore deletes them in reverse.
pub(crate) const TABLES: &[(&str, &str)] = &[
    ("projects", "id,tool,alias,group_id"),
    (
        "project_sessions",
        "tool,log_source_id,session_key,project_id,by_day",
    ),
    (
        "project_days",
        "log_source_id,project_id,local_date,model,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,total_tokens,estimated_value_usd_micros",
    ),
];

/// One project of one tool. The ID comes from the tool and its own evidence, never from the alias.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectName {
    pub id: String,
    pub alias: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectDay {
    pub project_id: String,
    pub local_date: String,
    pub model: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub total_tokens: u64,
    pub estimated_value_usd_micros: Option<u64>,
}

/// The project fields of one scan. The store drops them all when the choice changed since the scan began.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectScan {
    pub grant_id: String,
    pub names: Vec<ProjectName>,
    /// None as a project means that the evidence is unclear.
    pub sessions: Vec<(String, Option<String>)>,
    /// None when the tool gives no counts for each day and project.
    pub days: Option<Vec<ProjectDay>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SavedNames {
    Keep,
    Delete,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SavedProject {
    pub id: String,
    pub tool: String,
    pub alias: String,
    pub group_id: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SavedProjectDay {
    pub log_source_id: String,
    pub day: ProjectDay,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SavedProjectSession {
    pub tool: String,
    /// None when one scan reads the folders of the tool together.
    pub log_source_id: Option<String>,
    pub session_key: String,
    pub project_id: String,
    pub by_day: bool,
    pub start_utc: Option<String>,
    pub end_utc: Option<String>,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cache_write_tokens: Option<u64>,
    pub cache_read_tokens: Option<u64>,
    pub total_tokens: u64,
    pub estimated_value_usd_micros: Option<u64>,
    /// Empty when the saved session names no model.
    pub models: Vec<(String, Option<u64>)>,
}

/// Saved project fields of the tools whose switch is on.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SavedProjects {
    pub projects: Vec<SavedProject>,
    pub days: Vec<SavedProjectDay>,
    pub sessions: Vec<SavedProjectSession>,
}

fn project_id(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn valid_project_alias(value: &str) -> bool {
    (1..=512).contains(&value.len())
        && value.trim() == value
        && !value.chars().any(char::is_control)
}

fn valid_tool(value: &str) -> bool {
    openusage_locallogs::tool(value).is_some()
}

fn valid_session_key(value: &str) -> bool {
    (1..=256).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_./:".contains(&b))
}

fn valid_day(day: &ProjectDay) -> bool {
    let sum = [
        day.output_tokens,
        day.cache_write_tokens,
        day.cache_read_tokens,
    ]
    .into_iter()
    .try_fold(day.input_tokens, u64::checked_add);
    project_id(&day.project_id)
        && activity::activity_date(&day.local_date)
        && valid_model(&day.model)
        && sum == Some(day.total_tokens)
        && day.total_tokens <= MAX_COUNT
        && day
            .estimated_value_usd_micros
            .is_none_or(|v| v <= MAX_COUNT)
}

fn read(_: rusqlite::Error) -> LocalLogError {
    LocalLogError::ReadFailed
}
fn write(_: rusqlite::Error) -> LocalLogError {
    LocalLogError::WriteFailed
}

fn count(row: &Row<'_>, index: usize) -> rusqlite::Result<Option<u64>> {
    let text: Option<String> = row.get(index)?;
    text.map(|text| {
        activity::activity_decimal(&text)
            .then(|| text.parse().ok())
            .flatten()
            .filter(|v| *v <= MAX_COUNT)
            .ok_or(rusqlite::Error::InvalidQuery)
    })
    .transpose()
}

fn required(row: &Row<'_>, index: usize) -> rusqlite::Result<u64> {
    count(row, index)?.ok_or(rusqlite::Error::InvalidQuery)
}

fn rows<T>(
    connection: &Connection,
    sql: &str,
    values: impl rusqlite::Params,
    map: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>> {
    let mut statement = connection.prepare(sql).map_err(read)?;
    statement
        .query_map(values, map)
        .map_err(read)?
        .collect::<rusqlite::Result<_>>()
        .map_err(read)
}

fn day_row(row: &Row<'_>) -> rusqlite::Result<SavedProjectDay> {
    Ok(SavedProjectDay {
        log_source_id: row.get(0)?,
        day: ProjectDay {
            project_id: row.get(1)?,
            local_date: row.get(2)?,
            model: row.get(3)?,
            input_tokens: required(row, 4)?,
            output_tokens: required(row, 5)?,
            cache_write_tokens: required(row, 6)?,
            cache_read_tokens: required(row, 7)?,
            total_tokens: required(row, 8)?,
            estimated_value_usd_micros: count(row, 9)?,
        },
    })
}

fn grant(connection: &Connection, tool: &str) -> Result<Option<String>> {
    connection
        .query_row(
            "SELECT grant_id FROM project_consents WHERE tool=?1",
            [tool],
            |r| r.get(0),
        )
        .optional()
        .map_err(read)
}

/// Removes every name and mapping that `remove` selects. The older columns lose their raw names too.
fn delete_names(connection: &Connection, schema: &str, remove: &str) -> rusqlite::Result<()> {
    connection.execute_batch(&format!(
        "DELETE FROM {schema}.project_days WHERE project_id IN (SELECT id FROM {schema}.projects WHERE {remove});
         DELETE FROM {schema}.project_sessions WHERE {remove};
         DELETE FROM {schema}.projects WHERE {remove};
         CREATE TEMP TABLE new_leads AS SELECT group_id AS old,min(id) AS new FROM {schema}.projects
          WHERE group_id NOT IN (SELECT id FROM {schema}.projects) GROUP BY group_id;
         UPDATE {schema}.projects SET group_id=(SELECT new FROM temp.new_leads WHERE old=group_id)
          WHERE group_id IN (SELECT old FROM temp.new_leads);
         DROP TABLE temp.new_leads;
         UPDATE {schema}.local_usage_sessions SET project_name=NULL WHERE project_name IS NOT NULL AND {remove};
         UPDATE {schema}.local_usage_records SET project=NULL WHERE project IS NOT NULL AND {remove};"
    ))
}

/// The project names of a copy.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum CopiedNames {
    AsSaved,
    /// Only the names of the tools whose switch is on.
    Consented,
    None,
}

impl CopiedNames {
    pub(crate) fn chosen(include: bool) -> Self {
        if include { Self::Consented } else { Self::None }
    }
}

/// Prepares the project fields of a copy. No copy carries a choice.
pub(crate) fn strip_copy(
    connection: &Connection,
    schema: &str,
    names: CopiedNames,
) -> rusqlite::Result<()> {
    match names {
        CopiedNames::AsSaved => Ok(()),
        CopiedNames::Consented => delete_names(
            connection,
            schema,
            &format!("tool NOT IN (SELECT tool FROM {schema}.project_consents)"),
        ),
        CopiedNames::None => delete_names(connection, schema, "1=1"),
    }?;
    connection.execute_batch(&format!("DELETE FROM {schema}.project_consents;"))
}

/// A full export without project names has none of these tables.
pub(crate) fn is_project_table(table: &str) -> bool {
    TABLES
        .iter()
        .chain([&CONSENTS])
        .any(|(name, _)| *name == table)
}

/// The rows of one table that a full export holds. A name of a tool that is off never leaves.
pub(crate) fn exported_rows(table: &str) -> &'static str {
    match table {
        "projects" | "project_sessions" => " WHERE tool IN (SELECT tool FROM project_consents)",
        "project_days" => {
            " WHERE project_id IN (SELECT id FROM projects WHERE tool IN (SELECT tool FROM project_consents))"
        }
        _ => "",
    }
}

/// The older columns that only hold names from before consent, so no export shows them.
pub(crate) fn raw_name(table: &str, column: &str) -> bool {
    matches!(
        (table, column),
        ("local_usage_sessions", "project_name") | ("local_usage_records", "project")
    )
}

/// True when any table still names a project, also in a raw name from before consent.
pub(crate) fn holds_names(connection: &Connection) -> rusqlite::Result<bool> {
    connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM projects)
         OR EXISTS(SELECT 1 FROM local_usage_sessions WHERE project_name IS NOT NULL)
         OR EXISTS(SELECT 1 FROM local_usage_records WHERE project IS NOT NULL)",
        [],
        |r| r.get(0),
    )
}

/// Saves the project fields of one scan after its totals. `totals` holds what the scan read.
/// A scan below the saved total keeps the saved split, because that total stays too (OU-LOG-011).
pub(crate) fn save_scan(
    tx: &Connection,
    tool: &str,
    source: Option<&str>,
    totals: &BTreeMap<(&str, &str), u64>,
    scan: &ProjectScan,
) -> Result<()> {
    if grant(tx, tool)?.as_deref() != Some(scan.grant_id.as_str()) {
        return Ok(());
    }
    let names: BTreeSet<&str> = scan.names.iter().map(|n| n.id.as_str()).collect();
    let days = scan.days.as_deref().unwrap_or_default();
    let mut split = BTreeMap::<(&str, &str), Vec<&ProjectDay>>::new();
    let mut keys = BTreeSet::new();
    for day in days {
        if !valid_day(day)
            || !names.contains(day.project_id.as_str())
            || !keys.insert((&day.local_date, &day.model, &day.project_id))
        {
            return Err(LocalLogError::InvalidInput);
        }
        split
            .entry((&day.local_date, &day.model))
            .or_default()
            .push(day);
    }
    if scan
        .names
        .iter()
        .any(|n| !project_id(&n.id) || !valid_project_alias(&n.alias))
        || names.len() != scan.names.len()
        || scan.sessions.len() > MAX_ROWS
        || days.len() > MAX_ROWS
        || (source.is_none() && scan.days.is_some())
        || scan.sessions.iter().any(|(key, project)| {
            !valid_session_key(key)
                || project
                    .as_ref()
                    .is_some_and(|p| !names.contains(p.as_str()))
        })
    {
        return Err(LocalLogError::InvalidInput);
    }
    for name in &scan.names {
        // A saved alias can hold a name that the person chose.
        tx.execute(
            "INSERT INTO projects VALUES(?1,?2,?3,?1) ON CONFLICT(id) DO NOTHING",
            params![name.id, tool, name.alias],
        )
        .map_err(write)?;
    }
    for (key, project) in &scan.sessions {
        match project {
            Some(project) => tx.execute(
                "INSERT INTO project_sessions VALUES(?1,?2,?3,?4,?5) ON CONFLICT(tool,log_source_id,session_key)
                 DO UPDATE SET project_id=excluded.project_id,by_day=excluded.by_day",
                params![tool, source.unwrap_or(""), key, project, scan.days.is_some()],
            ),
            None => tx.execute(
                "DELETE FROM project_sessions WHERE tool=?1 AND log_source_id=?2 AND session_key=?3",
                params![tool, source.unwrap_or(""), key],
            ),
        }
        .map_err(write)?;
    }
    let Some(source) = source else { return Ok(()) };
    // The saved total of each day and model that already has a split.
    let saved: BTreeMap<(String, String), u64> = rows(
        tx,
        "SELECT local_date,model,total_tokens FROM local_usage_days d WHERE log_source_id=?1 AND EXISTS
          (SELECT 1 FROM project_days p WHERE p.log_source_id=d.log_source_id AND p.local_date=d.local_date AND p.model=d.model)",
        [source],
        |r| Ok(((r.get(0)?, r.get(1)?), required(r, 2)?)),
    )?
    .into_iter()
    .collect();
    for (&(date, model), &total) in totals {
        let incoming = split.remove(&(date, model)).unwrap_or_default();
        let sum: u64 = incoming.iter().map(|d| d.total_tokens).sum();
        let before = saved
            .get(&(date.to_owned(), model.to_owned()))
            .copied()
            .unwrap_or(0);
        if total < before || sum > total {
            continue;
        }
        tx.execute(
            "DELETE FROM project_days WHERE log_source_id=?1 AND local_date=?2 AND model=?3",
            params![source, date, model],
        )
        .map_err(write)?;
        for day in incoming.into_iter().filter(|d| d.total_tokens > 0) {
            tx.execute(
                "INSERT INTO project_days VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                params![
                    source,
                    day.project_id,
                    day.local_date,
                    day.model,
                    day.input_tokens.to_string(),
                    day.output_tokens.to_string(),
                    day.cache_write_tokens.to_string(),
                    day.cache_read_tokens.to_string(),
                    day.total_tokens.to_string(),
                    day.estimated_value_usd_micros.map(|v| v.to_string())
                ],
            )
            .map_err(write)?;
        }
    }
    Ok(())
}

fn keep_raw_names(
    tx: &Connection,
    tool: &str,
    name: &dyn Fn(&str) -> Option<ProjectName>,
) -> Result<()> {
    let raw: Vec<(String, String, String)> = rows(
        tx,
        "SELECT log_source_id,session_key,project_name FROM local_usage_sessions WHERE tool=?1 AND project_name IS NOT NULL
         UNION ALL SELECT '',period_key,project FROM local_usage_records WHERE tool=?1 AND kind='session' AND project IS NOT NULL",
        [tool],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    for (source, key, raw) in raw {
        let Some(name) = name(&raw) else { continue };
        if !project_id(&name.id) || !valid_project_alias(&name.alias) {
            return Err(LocalLogError::InvalidInput);
        }
        tx.execute(
            "INSERT INTO projects VALUES(?1,?2,?3,?1) ON CONFLICT(id) DO NOTHING",
            params![name.id, tool, name.alias],
        )
        .map_err(write)?;
        tx.execute(
            "INSERT INTO project_sessions VALUES(?1,?2,?3,?4,0) ON CONFLICT(tool,log_source_id,session_key) DO NOTHING",
            params![tool, source, key, name.id],
        )
        .map_err(write)?;
    }
    tx.execute_batch(&format!(
        "UPDATE local_usage_sessions SET project_name=NULL WHERE tool='{tool}' AND project_name IS NOT NULL;
         UPDATE local_usage_records SET project=NULL WHERE tool='{tool}' AND project IS NOT NULL;"
    ))
    .map_err(write)
}

impl Storage {
    /// The tools whose switch is on, each with the ID of that choice.
    pub fn project_consents(&self) -> Result<BTreeMap<String, String>> {
        Ok(rows(
            &self.connection,
            "SELECT tool,grant_id FROM project_consents",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?
        .into_iter()
        .collect())
    }

    /// The tools with saved names, also when their switch is off.
    pub fn saved_project_tools(&self) -> Result<BTreeSet<String>> {
        Ok(rows(
            &self.connection,
            "SELECT tool FROM projects UNION SELECT tool FROM local_usage_sessions WHERE project_name IS NOT NULL
             UNION SELECT tool FROM local_usage_records WHERE project IS NOT NULL",
            [],
            |r| r.get(0),
        )?
        .into_iter()
        .collect())
    }

    /// Turns the switch of one tool on. Names from before need an answer first (OU-PROJ-001).
    /// `name` gives a raw name its ID and first alias, or None for a value that names no project.
    pub fn grant_projects(
        &mut self,
        tool: &str,
        saved: Option<SavedNames>,
        name: &dyn Fn(&str) -> Option<ProjectName>,
        now_utc: &str,
    ) -> Result<()> {
        if !valid_tool(tool) || !activity::activity_utc_timestamp(now_utc) {
            return Err(LocalLogError::InvalidInput);
        }
        if saved.is_none() && self.saved_project_tools()?.contains(tool) {
            return Err(LocalLogError::NotConsented);
        }
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write)?;
        match saved {
            Some(SavedNames::Keep) => keep_raw_names(&tx, tool, name)?,
            Some(SavedNames::Delete) => {
                delete_names(&tx, "main", &format!("tool='{tool}'")).map_err(write)?
            }
            None => {}
        }
        let id = activity::new_uuid().map_err(|_| LocalLogError::WriteFailed)?;
        tx.execute(
            "INSERT INTO project_consents VALUES(?1,?2,?3) ON CONFLICT(tool) DO UPDATE SET grant_id=excluded.grant_id,granted_at_utc=excluded.granted_at_utc",
            params![tool, id, now_utc],
        )
        .map_err(write)?;
        tx.commit().map_err(write)
    }

    /// Turns the switch off. Saved names stay, unseen, until the person deletes them (OU-PROJ-003).
    pub fn revoke_projects(&mut self, tool: &str) -> Result<()> {
        self.connection
            .execute("DELETE FROM project_consents WHERE tool=?1", [tool])
            .map(|_| ())
            .map_err(write)
    }

    /// Deletes the names of a tool that is off. Token totals stay (OU-PROJ-003).
    pub fn delete_project_names(&mut self, tool: &str) -> Result<()> {
        if !valid_tool(tool) || grant(&self.connection, tool)?.is_some() {
            return Err(LocalLogError::InvalidInput);
        }
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write)?;
        delete_names(&tx, "main", &format!("tool='{tool}'")).map_err(write)?;
        tx.commit().map_err(write)
    }

    pub fn rename_project(&mut self, id: &str, alias: &str) -> Result<()> {
        if !valid_project_alias(alias) {
            return Err(LocalLogError::InvalidInput);
        }
        self.change_project(
            "UPDATE projects SET alias=?2 WHERE id=?1 AND tool IN (SELECT tool FROM project_consents)",
            params![id, alias],
        )
    }

    /// Joins the group of `other` to the group of `id`, which keeps its alias (OU-PROJ-002).
    pub fn link_projects(&mut self, id: &str, other: &str) -> Result<()> {
        if id == other {
            return Err(LocalLogError::InvalidInput);
        }
        self.change_project(
            "UPDATE projects SET group_id=(SELECT group_id FROM projects WHERE id=?1)
             WHERE group_id=(SELECT group_id FROM projects WHERE id=?2)
             AND 2=(SELECT count(*) FROM projects WHERE id IN (?1,?2) AND tool IN (SELECT tool FROM project_consents))",
            params![id, other],
        )
    }

    pub fn unlink_project(&mut self, id: &str) -> Result<()> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write)?;
        let changed = tx
            .execute(
                "UPDATE projects SET group_id=id WHERE id=?1 AND tool IN (SELECT tool FROM project_consents)",
                [id],
            )
            .map_err(write)?;
        if changed != 1 {
            return Err(LocalLogError::InvalidInput);
        }
        // The rest of the group needs a new name when its first project leaves.
        tx.execute(
            "UPDATE projects SET group_id=(SELECT min(m.id) FROM projects m WHERE m.group_id=?1 AND m.id<>?1)
             WHERE group_id=?1 AND id<>?1",
            [id],
        )
        .map_err(write)?;
        tx.commit().map_err(write)
    }

    fn change_project(&mut self, sql: &str, values: impl rusqlite::Params) -> Result<()> {
        match self.connection.execute(sql, values).map_err(write)? {
            0 => Err(LocalLogError::InvalidInput),
            _ => Ok(()),
        }
    }

    /// The project fields of the local dates `from` to `to` and of every session that touches the
    /// time from `since_utc` to `until_utc`. A tool that is off gives nothing.
    pub fn saved_projects(
        &self,
        (from, to): (&str, &str),
        (since_utc, until_utc): (&str, &str),
    ) -> Result<SavedProjects> {
        const ON: &str = "tool IN (SELECT tool FROM project_consents)";
        let tx = self.connection.unchecked_transaction().map_err(read)?;
        let enabled: bool = tx
            .query_row("SELECT EXISTS(SELECT 1 FROM project_consents)", [], |r| {
                r.get(0)
            })
            .map_err(read)?;
        if !enabled {
            tx.commit().map_err(read)?;
            return Ok(SavedProjects::default());
        }
        let projects = rows(
            &tx,
            &format!("SELECT id,tool,alias,group_id FROM projects WHERE {ON} ORDER BY id"),
            [],
            |r| {
                Ok(SavedProject {
                    id: r.get(0)?,
                    tool: r.get(1)?,
                    alias: r.get(2)?,
                    group_id: r.get(3)?,
                })
            },
        )?;
        let days = rows(
            &tx,
            &format!(
                "SELECT log_source_id,project_id,local_date,model,{DAY_COUNTS} FROM project_days
                 WHERE local_date BETWEEN ?1 AND ?2 AND project_id IN (SELECT id FROM projects WHERE {ON})
                 ORDER BY local_date,model,project_id"
            ),
            [from, to],
            day_row,
        )?;
        let session = |r: &Row<'_>| {
            let source: String = r.get(1)?;
            Ok((
                SavedProjectSession {
                    tool: r.get(0)?,
                    log_source_id: (!source.is_empty()).then_some(source),
                    session_key: r.get(2)?,
                    project_id: r.get(3)?,
                    by_day: r.get(4)?,
                    start_utc: r.get(5)?,
                    end_utc: r.get(6)?,
                    input_tokens: count(r, 7)?,
                    output_tokens: count(r, 8)?,
                    cache_write_tokens: count(r, 9)?,
                    cache_read_tokens: count(r, 10)?,
                    total_tokens: required(r, 11)?,
                    estimated_value_usd_micros: count(r, 12)?,
                    models: Vec::new(),
                },
                r.get::<_, Option<String>>(13)?,
            ))
        };
        let mut sessions = Vec::new();
        for (table, first, last, value, record, join) in [
            (
                "local_usage_sessions",
                "s.start_utc",
                "s.end_utc",
                "s.estimated_value_usd_micros",
                "NULL",
                "s.log_source_id=p.log_source_id AND s.session_key=p.session_key",
            ),
            (
                "local_usage_records",
                "s.first_activity_utc",
                "s.last_activity_utc",
                "s.estimated_value_micros",
                "s.id",
                "p.log_source_id='' AND s.tool=p.tool AND s.kind='session' AND s.period_key=p.session_key",
            ),
        ] {
            sessions.extend(rows(
                &tx,
                &format!(
                    "SELECT p.tool,p.log_source_id,p.session_key,p.project_id,p.by_day,{first},{last},
                     s.input_tokens,s.output_tokens,s.cache_write_tokens,s.cache_read_tokens,s.total_tokens,{value},{record}
                     FROM project_sessions p JOIN {table} s ON {join}
                     WHERE p.{ON} AND ({last} IS NULL OR {last}>=?1) AND coalesce({first},'')<?2
                     ORDER BY {last} DESC,p.tool,p.session_key"
                ),
                [since_utc, until_utc],
                session,
            )?);
        }
        let mut models_by_record: HashMap<String, Vec<(String, Option<u64>)>> = HashMap::new();
        if sessions.iter().any(|(_, record)| record.is_some()) {
            let model_rows = rows(
                &tx,
                &format!(
                    "SELECT m.record_id,m.model,m.total_tokens
                     FROM project_sessions p
                     CROSS JOIN local_usage_records s ON s.tool=p.tool AND s.kind='session' AND s.period_key=p.session_key
                     CROSS JOIN local_usage_record_models m ON m.record_id=s.id
                     WHERE p.log_source_id='' AND p.{ON} AND (s.last_activity_utc IS NULL OR s.last_activity_utc>=?1) AND coalesce(s.first_activity_utc,'')<?2
                     ORDER BY m.record_id,m.model"
                ),
                [since_utc, until_utc],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, count(r, 2)?)),
            )?;
            for (record_id, model, total_tokens) in model_rows {
                models_by_record
                    .entry(record_id)
                    .or_default()
                    .push((model, total_tokens));
            }
        }
        let sessions = sessions
            .into_iter()
            .map(|(mut session, record)| {
                if let Some(record) = record {
                    session.models = models_by_record.remove(&record).unwrap_or_default();
                }
                session
            })
            .collect();
        tx.commit().map_err(read)?;
        Ok(SavedProjects {
            projects,
            days,
            sessions,
        })
    }
}

/// Backup and checkpoint contents follow the rules of a write.
pub(crate) fn validate(
    connection: &Connection,
    schema: &str,
) -> std::result::Result<(), BackupValidationError> {
    let check = || -> Result<bool> {
        let consents = rows(
            connection,
            &format!("SELECT {} FROM {schema}.project_consents", CONSENTS.1),
            [],
            |r| {
                Ok(valid_tool(&r.get::<_, String>(0)?)
                    && canonical_uuid(&r.get::<_, String>(1)?)
                    && activity::activity_utc_timestamp(&r.get::<_, String>(2)?))
            },
        )?;
        let projects = rows(
            connection,
            &format!("SELECT {} FROM {schema}.projects", TABLES[0].1),
            [],
            |r| {
                Ok(project_id(&r.get::<_, String>(0)?)
                    && valid_tool(&r.get::<_, String>(1)?)
                    && valid_project_alias(&r.get::<_, String>(2)?))
            },
        )?;
        let sessions = rows(
            connection,
            &format!("SELECT session_key,log_source_id FROM {schema}.project_sessions"),
            [],
            |r| {
                let source: String = r.get(1)?;
                Ok(valid_session_key(&r.get::<_, String>(0)?)
                    && (source.is_empty() || canonical_uuid(&source)))
            },
        )?;
        let days = rows(
            connection,
            &format!("SELECT {} FROM {schema}.project_days", TABLES[2].1),
            [],
            day_row,
        )?;
        let broken: bool = connection
            .query_row(
                &format!(
                    "SELECT EXISTS(SELECT 1 FROM {schema}.projects p LEFT JOIN {schema}.projects g ON g.id=p.group_id AND g.group_id=g.id WHERE g.id IS NULL)
                     OR EXISTS(SELECT 1 FROM {schema}.project_sessions s JOIN {schema}.projects p ON p.id=s.project_id WHERE p.tool<>s.tool)
                     OR EXISTS(SELECT 1 FROM {schema}.project_days d JOIN {schema}.projects p ON p.id=d.project_id JOIN {schema}.log_sources l ON l.id=d.log_source_id WHERE p.tool<>l.tool)"
                ),
                [],
                |r| r.get(0),
            )
            .map_err(read)?;
        Ok(!broken
            && consents
                .into_iter()
                .chain(projects)
                .chain(sessions)
                .all(|ok| ok)
            && days.iter().all(|d| valid_day(&d.day)))
    };
    match check() {
        Ok(true) if matches!(schema, "main" | "openusage_checkpoint") => Ok(()),
        _ => Err(BackupValidationError::InvalidDatabase),
    }
}
