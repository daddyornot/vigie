-- Scripts planifiés suivis par « vigie run ». Une ligne par script : son dernier passage.
-- every : écart attendu entre deux passages. runs : les 10 derniers passages, en tableau JSON.
CREATE TABLE script (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  label TEXT NOT NULL,
  every INTEGER NOT NULL,
  detail TEXT,
  runs TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  PRIMARY KEY (app_id, id)
) WITHOUT ROWID;
