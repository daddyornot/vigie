-- Points à régler suivis par les notifications. announced_at est NULL tant que le point n'est pas confirmé.
CREATE TABLE alert (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  title TEXT NOT NULL,
  since INTEGER NOT NULL,
  announced_at INTEGER,
  PRIMARY KEY (app_id, key)
) WITHOUT ROWID;
