-- Qui peut annoncer un déploiement sur un serveur : un jeton, dont seule l'empreinte est gardée, et les clés SSH concernées.
-- prints : les empreintes SHA256 de ces clés, en tableau JSON.
CREATE TABLE deploy_access (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_at INTEGER NOT NULL,
  prints TEXT NOT NULL
);

-- Une fenêtre par déploiement. ref : le numéro donné par la CI. until_at : la fin au plus tard. closed_at : la fin annoncée.
-- Le nom de l'accès est recopié : la trace reste lisible après son retrait. hits : les connexions couvertes, comptées par le script.
CREATE TABLE deploy_window (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  access_id INTEGER NOT NULL,
  access_name TEXT NOT NULL,
  ref TEXT NOT NULL,
  label TEXT NOT NULL,
  link TEXT,
  from_at INTEGER NOT NULL,
  until_at INTEGER NOT NULL,
  closed_at INTEGER,
  hits INTEGER,
  first_at INTEGER,
  last_at INTEGER
);
CREATE INDEX deploy_window_app ON deploy_window (app_id, from_at);

-- Ce qu'une alerte d'accès a déjà dit : une nouvelle connexion suspecte la fait repartir.
ALTER TABLE alert ADD COLUMN told TEXT;
