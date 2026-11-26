import { DatabaseSync } from 'node:sqlite';

export function sqliteFixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const storage = {
    sql: {
      // Cloudflare accepts ArrayBuffer for BLOBs. The Node binding expects a view.
      exec: (statement, ...bindings) => db.prepare(statement).all(...bindings.map(value =>
        value instanceof ArrayBuffer ? new Uint8Array(value) : value)),
    },
    transactionSync(callback) {
      db.exec('BEGIN');
      try {
        const result = callback();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async deleteAll() {
      storage.transactionSync(() => {
        for (const table of db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY rowid DESC").all()) {
          db.exec(`DROP TABLE "${table.name.replaceAll('"', '""')}"`);
        }
      });
    },
  };
  // The SQLite fixture models storage calls. It does not model hosted event scheduling.
  return { db, state: { storage, blockConcurrencyWhile: callback => callback() } };
}
