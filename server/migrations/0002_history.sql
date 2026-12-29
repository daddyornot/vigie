-- Un relevé par appli et par jour (UTC). Ce qui n'est pas noté ici ne se retrouve pas plus tard.
-- metrics : objet JSON { identifiant : { label, unit, value } }, dernière valeur connue du jour.
-- activity : total du jour, NULL si l'appli n'en envoie pas.
CREATE TABLE history (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  metrics TEXT NOT NULL,
  activity INTEGER,
  PRIMARY KEY (app_id, day)
) WITHOUT ROWID;

-- Champs du dernier rapport que cette version ne connaît pas : leur nom seulement, en tableau JSON.
ALTER TABLE report ADD COLUMN ignored TEXT;
