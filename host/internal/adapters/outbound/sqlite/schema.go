// The tables of babavoss.db, and the triggers that keep the search index in step with the sessions.
package sqlite

// searchableState is the text of a new state as FTS5 indexes it: its keys and values, decoded. The raw JSON would hide the
// first word of each line in a text, because the "n" of an escaped newline would run into it.
const searchableState = `CASE WHEN json_valid(new.state) THEN (
    SELECT coalesce(group_concat(iif(typeof(key) = 'text', key || ' ', '') || coalesce(atom, ''), ' '), '')
    FROM json_tree(new.state)
  ) ELSE new.state END`

// laterColumns are the columns of sessions that came after the first release. A table made before them gets them added.
var laterColumns = []string{"deleted_at", "deleted_name", "closed_at"}

// schema makes what is missing and leaves what exists.
const schema = `
CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  title      TEXT NOT NULL DEFAULT '',
  skill      TEXT NOT NULL,
  source     TEXT NOT NULL DEFAULT '',
  schema     TEXT NOT NULL DEFAULT '',
  hash       TEXT NOT NULL DEFAULT '',
  gen        INTEGER NOT NULL DEFAULT 0,
  route      TEXT NOT NULL DEFAULT '/',
  workdir    TEXT NOT NULL DEFAULT '',
  error      TEXT NOT NULL DEFAULT '',
  state      TEXT NOT NULL DEFAULT 'null',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at   TEXT NOT NULL DEFAULT '',
  deleted_name TEXT NOT NULL DEFAULT '',
  closed_at    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sessions_by_updated ON sessions (updated_at DESC);
CREATE INDEX IF NOT EXISTS sessions_by_skill   ON sessions (skill);
CREATE INDEX IF NOT EXISTS sessions_by_workdir ON sessions (workdir);

CREATE TABLE IF NOT EXISTS snapshots (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES sessions (session_id) ON DELETE CASCADE,
  gen        INTEGER NOT NULL,
  schema     TEXT NOT NULL,
  hash       TEXT NOT NULL,
  reason     TEXT NOT NULL,
  state      TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS snapshots_by_session ON snapshots (session_id, gen DESC, id DESC);

CREATE TABLE IF NOT EXISTS events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ts           TEXT NOT NULL,
  kind         TEXT NOT NULL,
  session_id   TEXT NOT NULL DEFAULT '',
  session_name TEXT NOT NULL DEFAULT '',
  skill        TEXT NOT NULL DEFAULT '',
  workdir      TEXT NOT NULL DEFAULT '',
  actor        TEXT NOT NULL DEFAULT '',
  gen          INTEGER NOT NULL DEFAULT 0,
  gen_before   INTEGER NOT NULL DEFAULT 0,
  gen_after    INTEGER NOT NULL DEFAULT 0,
  route        TEXT NOT NULL DEFAULT '',
  action       TEXT NOT NULL DEFAULT '',
  status       INTEGER NOT NULL DEFAULT 0,
  summary      TEXT NOT NULL DEFAULT '',
  reason       TEXT NOT NULL DEFAULT '',
  call_name    TEXT NOT NULL DEFAULT '',
  label        TEXT NOT NULL DEFAULT '',
  unnamed      INTEGER NOT NULL DEFAULT 0,
  target       TEXT NOT NULL DEFAULT '',
  cause_actor  TEXT NOT NULL DEFAULT '',
  cause_op     TEXT NOT NULL DEFAULT '',
  outcome      TEXT NOT NULL DEFAULT '',
  from_status  TEXT NOT NULL DEFAULT '',
  to_status    TEXT NOT NULL DEFAULT '',
  prng_seed    TEXT NOT NULL DEFAULT '',
  view_bytes   INTEGER NOT NULL DEFAULT 0,
  diff_bytes   INTEGER NOT NULL DEFAULT 0,
  latency_ms   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_by_session ON events (session_id, id DESC);
CREATE INDEX IF NOT EXISTS events_by_skill   ON events (skill, id DESC);
CREATE INDEX IF NOT EXISTS events_by_workdir ON events (workdir, id DESC);
CREATE INDEX IF NOT EXISTS events_by_kind    ON events (kind, id DESC);
CREATE INDEX IF NOT EXISTS events_by_unnamed ON events (unnamed, id DESC);

CREATE TABLE IF NOT EXISTS journals (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  ts             TEXT NOT NULL,
  skill          TEXT NOT NULL,
  workdir        TEXT NOT NULL DEFAULT '',
  session_id     TEXT NOT NULL DEFAULT '',
  gen            INTEGER NOT NULL DEFAULT 0,
  hash           TEXT NOT NULL DEFAULT '',
  after_event_id INTEGER NOT NULL DEFAULT 0,
  text           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS journals_by_skill   ON journals (skill, id DESC);
CREATE INDEX IF NOT EXISTS journals_by_workdir ON journals (workdir, id DESC);
CREATE INDEX IF NOT EXISTS journals_by_session ON journals (session_id, id DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS sessions_fts USING fts5 (session_id UNINDEXED, name, title, skill, workdir, state);

-- The index is joined by session_id: a VACUUM may renumber the rowids of sessions.
CREATE TRIGGER IF NOT EXISTS sessions_fts_insert AFTER INSERT ON sessions BEGIN
  INSERT INTO sessions_fts (session_id, name, title, skill, workdir, state)
  VALUES (new.session_id, new.name, new.title, new.skill, new.workdir, ` + searchableState + `);
END;
CREATE TRIGGER IF NOT EXISTS sessions_fts_update AFTER UPDATE ON sessions
WHEN old.name IS NOT new.name COLLATE BINARY
  OR (old.title, old.skill, old.workdir, old.state) IS NOT (new.title, new.skill, new.workdir, new.state)
BEGIN
  UPDATE sessions_fts
  SET name = new.name, title = new.title, skill = new.skill, workdir = new.workdir,
      state = ` + searchableState + `
  WHERE session_id = old.session_id;
END;
CREATE TRIGGER IF NOT EXISTS sessions_fts_delete AFTER DELETE ON sessions BEGIN
  DELETE FROM sessions_fts WHERE session_id = old.session_id;
END;
`
