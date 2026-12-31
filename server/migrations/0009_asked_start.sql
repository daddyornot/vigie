-- Quand de nouvelles données ont été demandées. L'appli vient le lire : Vigie ne l'appelle jamais.
ALTER TABLE app ADD COLUMN asked_at INTEGER;

-- Les démarrages de chaque appli. started_at vient de l'appli, at est l'heure de Vigie. deploy : avec une nouvelle version.
CREATE TABLE start (
  app_id TEXT NOT NULL REFERENCES app(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  at INTEGER NOT NULL,
  deploy INTEGER NOT NULL,
  PRIMARY KEY (app_id, started_at)
);
