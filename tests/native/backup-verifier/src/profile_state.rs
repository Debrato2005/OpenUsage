use rusqlite::Connection;
use serde_json::{Value, json};

pub fn profiles(database: &Connection) -> rusqlite::Result<Vec<Value>> {
    let mut statement = database.prepare(
        "SELECT id, name, archived, environment, connection_state, provider, auth_mode
         FROM profiles ORDER BY id",
    )?;
    statement
        .query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "label": row.get::<_, String>(1)?,
                "archived": row.get::<_, bool>(2)?,
                "environment": row.get::<_, String>(3)?,
                "connectionState": row.get::<_, String>(4)?,
                "provider": row.get::<_, String>(5)?,
                "authMode": row.get::<_, String>(6)?,
            }))
        })?
        .collect()
}
