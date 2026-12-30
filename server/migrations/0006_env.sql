-- Production ou staging. Une appli déjà nommée « … staging … » est rangée du bon côté ; le reste se change dans Vigie.
ALTER TABLE app ADD COLUMN env TEXT NOT NULL DEFAULT 'production';
UPDATE app SET env = 'staging' WHERE lower(name) LIKE '%staging%';

-- Une ligne à chaque changement d'état d'une fonction ou d'un contrôle, et une au premier relevé.
-- item : « feature: » ou « check: », puis l'identifiant du rapport.
CREATE TABLE item_state (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  at INTEGER NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY (app_id, item, at)
) WITHOUT ROWID;
