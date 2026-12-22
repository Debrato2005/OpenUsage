use rusqlite::Connection;

fn tables(db: &Connection) -> Vec<String> {
    db.prepare("SELECT name FROM main.sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
        .unwrap().query_map([], |row| row.get(0)).unwrap()
        .collect::<rusqlite::Result<_>>().unwrap()
}

// Keep the encrypted file and its salt. Only fixture rows with columns from the
// requested era cross into the catalog built by the original migrations.
pub fn rebuild(db: &Connection, migrations: &[&str]) {
    db.execute_batch("PRAGMA foreign_keys=OFF; PRAGMA temp_store=MEMORY; BEGIN IMMEDIATE")
        .unwrap();
    for table in tables(db) {
        db.execute_batch(&format!(
            "CREATE TEMP TABLE saved_{table} AS SELECT * FROM main.{table}; DROP TABLE main.{table}"
        ))
        .unwrap();
    }
    for sql in migrations {
        db.execute_batch(sql).unwrap();
    }
    db.execute_batch("DELETE FROM settings").unwrap();
    for table in tables(db) {
        let columns = db
            .prepare(&format!("SELECT * FROM main.{table}"))
            .unwrap()
            .column_names()
            .join(",");
        db.execute_batch(&format!(
            "INSERT INTO main.{table} SELECT {columns} FROM temp.saved_{table}"
        ))
        .unwrap();
    }
    db.pragma_update(None, "user_version", migrations.len() as i64)
        .unwrap();
    db.execute_batch("COMMIT; PRAGMA foreign_keys=ON; PRAGMA temp_store=DEFAULT")
        .unwrap();
    assert!(
        !db.prepare("PRAGMA foreign_key_check")
            .unwrap()
            .exists([])
            .unwrap()
    );
}
