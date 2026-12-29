-- Dates en millisecondes depuis 1970 (UTC). SQL limité à ce que SQLite et D1 partagent.
CREATE TABLE app (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  icon TEXT NOT NULL,
  health_url TEXT,
  created_at INTEGER NOT NULL,
  key_hash TEXT UNIQUE,
  key_at INTEGER
);

-- Un seul rapport par appli : le dernier accepté. Un refus ne l'efface pas.
CREATE TABLE report (
  app_id TEXT PRIMARY KEY REFERENCES app(id) ON DELETE CASCADE,
  body TEXT,
  received_at INTEGER,
  refused_at INTEGER,
  refused_why TEXT
);

CREATE TABLE probe (
  app_id TEXT PRIMARY KEY REFERENCES app(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  ms INTEGER NOT NULL
);

CREATE TABLE probe_day (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  total INTEGER NOT NULL,
  good INTEGER NOT NULL,
  PRIMARY KEY (app_id, day)
) WITHOUT ROWID;

CREATE TABLE outage (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  from_at INTEGER NOT NULL,
  to_at INTEGER,
  PRIMARY KEY (app_id, from_at)
) WITHOUT ROWID;

CREATE TABLE activity (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  hour INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (app_id, hour)
) WITHOUT ROWID;

CREATE TABLE version (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  since INTEGER NOT NULL,
  version TEXT NOT NULL,
  PRIMARY KEY (app_id, since)
) WITHOUT ROWID;

-- Le nom est recopié : le journal reste lisible après le retrait d'une appli.
CREATE TABLE log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  app_id TEXT,
  app_name TEXT,
  text TEXT NOT NULL
);
