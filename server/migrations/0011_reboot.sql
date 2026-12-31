-- La marche à suivre avant de redémarrer un serveur, et le temps laissé à ses conteneurs pour repartir.
ALTER TABLE app ADD COLUMN reboot_steps TEXT;
ALTER TABLE app ADD COLUMN boot_minutes INTEGER NOT NULL DEFAULT 10;

-- Quand la notification « tout est reparti », ou « problème », est partie.
ALTER TABLE start ADD COLUMN told_at INTEGER;

-- La dernière version publiée du script « vigie », relue une fois par jour. Une seule ligne.
CREATE TABLE script_release (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version TEXT,
  sha256 TEXT,
  security TEXT,
  tried_at INTEGER NOT NULL,
  failing_since INTEGER,
  told TEXT
);
