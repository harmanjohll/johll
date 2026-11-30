// The portal's tables. The Worker looks after them itself: when it starts it checks a
// version marker and creates whatever is missing. Nothing outside the Worker ever needs
// access to the database to deploy a change.
//
// Times are UTC, written as ISO strings; the zone is Asia/Singapore.
// To change the tables: add statements here (never edit what an existing table already
// has in place; add a new table or an ALTER), and raise VERSION by one.

export const VERSION = 1;

export const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('adult', 'child')),
  formal TEXT NOT NULL DEFAULT '',
  family TEXT NOT NULL DEFAULT '',
  has_device INTEGER NOT NULL DEFAULT 1
)`,
  `CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  created_by TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
)`,
  `CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  push TEXT,
  created_at TEXT NOT NULL,
  last_seen TEXT,
  revoked_at TEXT
)`,
  `CREATE TABLE IF NOT EXISTS commitments (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  place TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  owner_id TEXT NOT NULL REFERENCES members(id),
  created_by TEXT NOT NULL REFERENCES members(id),
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  kind TEXT NOT NULL DEFAULT 'notice' CHECK (kind IN ('notice', 'event'))
)`,
  `CREATE TABLE IF NOT EXISTS commitment_people (
  commitment_id TEXT NOT NULL REFERENCES commitments(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  PRIMARY KEY (commitment_id, member_id)
)`,
  `CREATE TABLE IF NOT EXISTS needs (
  id TEXT PRIMARY KEY,
  commitment_id TEXT NOT NULL REFERENCES commitments(id),
  label TEXT NOT NULL,
  done_by TEXT,
  done_at TEXT
)`,
  `CREATE TABLE IF NOT EXISTS acks (
  commitment_id TEXT NOT NULL REFERENCES commitments(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  at TEXT NOT NULL,
  PRIMARY KEY (commitment_id, member_id)
)`,
  `CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  commitment_id TEXT NOT NULL REFERENCES commitments(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  kind TEXT NOT NULL,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'skipped', 'failed')),
  send_key TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT
)`,
  `CREATE INDEX IF NOT EXISTS reminders_due ON reminders (status, due_at)`,
  `CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  who TEXT,
  what TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
)`,
  `CREATE TABLE IF NOT EXISTS docs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('trip', 'quest', 'place', 'favourites')),
  body TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL,
  date TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  small BLOB NOT NULL,
  large BLOB NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE INDEX IF NOT EXISTS photos_trip ON photos (trip_id, removed, date)`,
];

const META = 'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)';
let checked = null; // The database this start has already brought up to date.

// Bring the tables up to date, once per start. Every statement is safe to repeat, so two
// starts doing this at the same moment cannot harm each other.
export async function ensureSchema(db) {
  if (checked === db) return false;
  let have = 0;
  try { have = Number((await db.prepare("SELECT value FROM meta WHERE key = 'schema'").first())?.value) || 0; } catch (e) { have = 0; }
  if (have < VERSION) {
    await db.batch([db.prepare(META), ...STATEMENTS.map((s) => db.prepare(s))]);
    await db.prepare("INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(VERSION)).run();
  }
  checked = db;
  return have < VERSION;
}
