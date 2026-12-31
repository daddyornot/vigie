-- Ce qui a réglé un problème, pour le retrouver s'il revient. item : la rubrique puis la clé du point, « jobs/factures ».
CREATE TABLE note (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  at INTEGER NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX note_app ON note (app_id, item, at);
