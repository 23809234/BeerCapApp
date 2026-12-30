// The tables are made on first use, so there is no separate setup step.
const TABLES = [
  'CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, apps TEXT NOT NULL, created INTEGER, seen INTEGER, off INTEGER DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS facts (k TEXT PRIMARY KEY, v TEXT)',
  'CREATE TABLE IF NOT EXISTS tries (at INTEGER, ip TEXT)',
  // Saved changes. "n" counts up per app, so a device can ask for everything after the last one it saw. rec is null once removed.
  'CREATE TABLE IF NOT EXISTS counts (app TEXT PRIMARY KEY, n INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS recs (app TEXT, id TEXT, rec TEXT, n INTEGER NOT NULL, who TEXT, at INTEGER, PRIMARY KEY (app, id))',
  'CREATE INDEX IF NOT EXISTS recs_n ON recs (app, n)',
  'CREATE TABLE IF NOT EXISTS photos (app TEXT, id TEXT, type TEXT, data TEXT, who TEXT, at INTEGER, PRIMARY KEY (app, id))',
  // Notes from the red tab, what Claude proposes for them, and the runs that do the work
  'CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, app TEXT, who TEXT, name TEXT, kind TEXT, text TEXT, state TEXT, plan TEXT, screen TEXT, version TEXT, device TEXT, secs INTEGER, tries INTEGER DEFAULT 0, at INTEGER)',
  'CREATE TABLE IF NOT EXISTS sounds (note TEXT, part INTEGER, type TEXT, data TEXT, PRIMARY KEY (note, part))',
  'CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, app TEXT, title TEXT, summary TEXT, steps TEXT, caution TEXT, state TEXT, result TEXT, commits TEXT, at INTEGER, changed INTEGER)',
  'CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, key TEXT, kind TEXT, app TEXT, plan TEXT, notes TEXT, remark TEXT, state TEXT, said TEXT, url TEXT, tries INTEGER DEFAULT 0, at INTEGER)',
];
let made = null;
export const ready = env => (made ||= env.DB.batch(TABLES.map(t => env.DB.prepare(t))).catch(e => { made = null; throw e; }));
