-- Les autres adresses d'une appli : espace d'exploitation, administration… L'adresse principale reste app.health_url.
-- ops : les points à régler y mènent. gated : la dernière réponse était une page de connexion ou un renvoi.
-- at, ok, gated, ms : dernier contrôle, vides tant qu'il n'a pas eu lieu. Les pannes sont dans item_state, sous « place: ».
CREATE TABLE place (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  watched INTEGER NOT NULL,
  ops INTEGER NOT NULL,
  at INTEGER,
  ok INTEGER,
  gated INTEGER,
  ms INTEGER,
  PRIMARY KEY (app_id, id)
) WITHOUT ROWID;

-- Ce qui est à refaire de temps en temps. due_at : prochaine échéance. done_at : dernière fois que c'était fait.
CREATE TABLE reminder (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  every_months INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  done_at INTEGER
);
CREATE INDEX reminder_app ON reminder (app_id);
