-- Ce que la page « Redémarrage » a besoin de savoir d'un serveur, en JSON : applis hébergées, sauvegardes, commandes, console.
ALTER TABLE app ADD COLUMN reboot_plan TEXT;
-- Minutes sans nouvelles avant de dire qu'un serveur n'est pas revenu d'un redémarrage annoncé.
ALTER TABLE app ADD COLUMN return_minutes INTEGER NOT NULL DEFAULT 15;
-- Le redémarrage annoncé par la personne, et quand « pas revenu » est parti.
ALTER TABLE app ADD COLUMN reboot_asked_at INTEGER;
ALTER TABLE app ADD COLUMN reboot_lost_at INTEGER;

-- L'état connu juste avant ce démarrage, en JSON, pour ne pas lui reprocher ce qui était déjà en panne.
ALTER TABLE start ADD COLUMN before TEXT;
