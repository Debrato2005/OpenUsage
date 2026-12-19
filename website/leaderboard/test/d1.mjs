import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export const baseSchema = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');
export const profileMigration = readFileSync(new URL('../migrations/0002_public_profiles.sql', import.meta.url), 'utf8');
export const typesMigration = readFileSync(new URL('../migrations/0003_optional_token_types.sql', import.meta.url), 'utf8');
export const leaguesMigration = readFileSync(new URL('../migrations/0004_leagues.sql', import.meta.url), 'utf8');
export const weatherMigration = readFileSync(new URL('../migrations/0005_capacity_weather.sql', import.meta.url), 'utf8');
export const monthlyDaysMigration = readFileSync(new URL('../migrations/0006_monthly_days.sql', import.meta.url), 'utf8');

/** The part of the D1 binding that the Worker uses: prepare, bind, first, all, run and batch. */
export function d1({ beforeRun, afterRun, beforeRead, beforeBatch, afterBatch } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  // Fresh installations apply every migration. Upgrade tests still use the named historical exports.
  const migrations = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  const execute = (sql, params) => {
    const before = db.prepare('SELECT total_changes() AS n').get().n;
    const results = db.prepare(sql).all(...params);
    return { success: true, results, meta: { changes: db.prepare('SELECT total_changes() AS n').get().n - before } };
  };
  const statement = (sql, params = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => { await beforeRead?.(sql, params); return db.prepare(sql).get(...params) ?? null; },
    all: async () => { await beforeRead?.(sql, params); return execute(sql, params); },
    run: async () => {
      await beforeRun?.(sql, params);
      const result = execute(sql, params);
      return afterRun ? afterRun(sql, result) : result;
    },
    // A batch runs read statements too, so it fires both hooks.
    beforeRun: async () => { await beforeRead?.(sql, params); await beforeRun?.(sql, params); },
    runSync: () => {
      const result = execute(sql, params);
      return afterRun ? afterRun(sql, result) : result;
    },
  });
  return {
    raw: db,
    prepare: sql => statement(sql),
    async batch(statements) {
      await beforeBatch?.();
      // Async hooks run before the transaction. Its statements cannot interleave.
      for (const statement of statements) await statement.beforeRun();
      db.exec('BEGIN');
      let results;
      try { results = statements.map(s => s.runSync()); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; }
      return afterBatch ? afterBatch(results) : results;
    },
  };
}
