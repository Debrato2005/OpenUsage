// The storage crate owns the schema. Read its migration list so a new migration needs no journey edit.
// Keep historical input schemas explicit in each journey.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const storage = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'crates/openusage-storage/src');
const list = /const MIGRATIONS: &\[&str\] = &\[([\s\S]*?)\];/.exec(readFileSync(join(storage, 'lib.rs'), 'utf8'));
if (!list) throw new Error('The storage crate has no MIGRATIONS list.');
const migrations = [...list[1].matchAll(/include_str!\("(schema[^"]*\.sql)"\)/g)].map(match => match[1]);

export const EXPECTED_SCHEMA_VERSION = migrations.length;

// Apply each migration's table statements in order. The native record oracles omit the private sync state table.
const tables = new Set();
for (const file of migrations) {
  const sql = readFileSync(join(storage, file), 'utf8').replace(/--[^\n]*/g, '');
  for (const [, create, drop, from, to] of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)|DROP TABLE (?:IF EXISTS )?(\w+)|ALTER TABLE (\w+) RENAME TO (\w+)/gi)) {
    if (create) tables.add(create);
    else if (drop) tables.delete(drop);
    else { tables.delete(from); tables.add(to); }
  }
}
tables.delete('private_sync_state');
// The named list also omits the project tables. An export without project names leaves them out, and projects.mjs reads every table.
for (const name of tables) if (/^projects?(_|$)/.test(name)) tables.delete(name);
export const EXPECTED_TABLE_COUNT = tables.size;
