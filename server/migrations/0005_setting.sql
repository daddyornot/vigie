-- Réglages faits dans Vigie, un ensemble par ligne (Telegram, ntfy, signal de vie).
-- sealed : chiffré avec SETTINGS_KEY, qui n'est pas dans la base. Une copie de la base ne donne donc aucun jeton.
CREATE TABLE setting (
  id TEXT PRIMARY KEY,
  sealed TEXT NOT NULL
) WITHOUT ROWID;
