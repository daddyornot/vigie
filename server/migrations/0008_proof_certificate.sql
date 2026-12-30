-- Ce qui a été fait, et quand. Le titre est recopié : une preuve reste après le retrait du rappel.
CREATE TABLE proof (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  at INTEGER NOT NULL,
  note TEXT
);
CREATE INDEX proof_app ON proof (app_id, at);

-- Le certificat de l'adresse principale. from_at et to_at sont NULL tant qu'il n'a pas pu être lu.
-- next_at : prochaine lecture. Un échec garde la dernière date connue.
CREATE TABLE certificate (
  app_id TEXT PRIMARY KEY REFERENCES app(id) ON DELETE CASCADE,
  from_at INTEGER,
  to_at INTEGER,
  next_at INTEGER NOT NULL
);
