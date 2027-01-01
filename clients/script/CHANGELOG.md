# Versions du script « vigie »

La section d'une version devient sa note sur GitHub, et Vigie y mène depuis la fiche du serveur. « À faire » dit ce qui casse et ce qu'il faut changer, dans l'ordre. S'il n'y a rien, l'écrire : la personne ou l'agent qui met à jour n'a pas à le deviner.

Une partie « ### Sécurité » fait de la version un correctif urgent : Vigie le dit plus fort, même à un serveur qui saute ensuite cette version.

## 1.1.0

Les déploiements annoncés ne déclenchent plus de fausse alerte, et chaque connexion SSH est jugée à son heure réelle.

### À faire

1. Mettre Vigie à jour **avant** le script, sinon elle signale des champs qu'elle ne connaît pas (`alarmAt`, `deploys`).
2. Installer avec la commande donnée par Vigie dans la fiche du serveur, ligne « Script vigie ».
3. Vérifier : `vigie version` affiche `1.1.0`, puis `sudo vigie access` liste les clés utilisées, avec l'heure et le fuseau.
4. Facultatif : si une CI se connecte à ce serveur, ouvrir sa rubrique **Déploiements** dans Vigie, qui dit quoi faire. Guide : [docs/deploiements.md](../../docs/deploiements.md).

Les lignes cron, les minuteurs, `/etc/vigie.env` et ce que le script a retenu restent valables. À savoir :

- Une alerte d'accès encore ouverte sera annoncée une fois de plus.
- Un journal SSH illisible devient « à surveiller » : « Connexions non vérifiées ». Avant, le script disait à tort « Rien de nouveau ». Sans root, il faut le groupe `systemd-journal`. Sur un serveur sans `journalctl`, ce message reste.
- Une clé déclarée comme clé de déploiement alerte toujours hors d'une fenêtre, même depuis une adresse connue.

### Ce qui change

- Clés de déploiement et fenêtres, lues dans Vigie à chaque nouvelle connexion. Si Vigie ne répond pas clairement, le script alerte, puis rejuge au passage suivant.
- L'heure affichée est celle de la connexion, avec son fuseau. C'était celle du contrôle.
- Toutes les connexions suspectes sont comptées, avec le nom de la clé. L'adresse et le compte ne quittent toujours pas le serveur.
- Une nouvelle connexion suspecte prévient même si une alerte est déjà ouverte.
- `sudo vigie access` montre aussi les derniers déploiements, avec leurs adresses, et les clés utilisées depuis 30 jours.

## 1.0.0

Première version numérotée. Elle remplace tout script installé avant.

### À faire

1. Mettre Vigie à jour **avant** le script, sinon elle signale des champs qu'elle ne connaît pas (`startedAt`, `server`).
2. Installer avec la commande donnée par Vigie dans la fiche du serveur, ligne « Script vigie ».
3. Vérifier : `vigie version` affiche `1.0.0`, puis `sudo vigie server` n'affiche rien. Si un service systemd le lance sous un autre compte, le relancer plutôt : `sudo systemctl start vigie` (ou le nom de ton service).
4. Le script tourne sans root et ne lit pas Docker ? Ajouter `VIGIE_DOCKER=non` à ses réglages, sinon chaque redémarrage est dit « à vérifier ».
5. Facultatif : ajouter les adresses internes du serveur (`VIGIE_INTERNAL`), et écrire la marche à suivre dans Vigie, **Modifier**.

Les lignes cron, les minuteurs, `/etc/vigie.env` et ce que le script a retenu restent valables. Trois comportements changent :

- `sudo vigie server` refuse de partir si le dossier `/var/lib/vigie` appartient à un autre compte que root. Pour un cron de root dans ce cas : `sudo chown -R root /var/lib/vigie`.
- Docker illisible devient « à régler » s'il était lisible avant. C'était seulement « à surveiller ».
- Dans l'heure qui suit un redémarrage, un conteneur qui tournait avant et reste arrêté est signalé, même arrêté sans erreur ou supprimé. Si c'est voulu : `sudo vigie containers`.

### Ce qui change

- Redémarrage nécessaire : depuis quand, et pour quels paquets.
- Redémarrage fait : le script le voit, et sait quels conteneurs doivent revenir.
- `VIGIE_INTERNAL` : des adresses contrôlées depuis le serveur, avec le code attendu. Un refus n'est jamais une réussite.
- Le numéro de version part avec chaque rapport, et `vigie version` l'affiche.
- Sans root, « Accès au serveur » dit qu'il ne voit pas toutes les clés SSH, au lieu de laisser croire le contraire.
- `sudo vigie ports`, `access` et `containers` marchent aussi quand le script tourne sous un autre compte.
