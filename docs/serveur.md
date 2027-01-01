# Suivre un serveur et ses sauvegardes

Un petit script, `vigie`, à poser sur le serveur. Il ne lui faut que `curl`, et tes propres scripts ne changent pas.

**[Prends ici la commande d'installation](https://github.com/daddyornot/vigie/blob/publications/README.md)**. Elle vise une version précise et vérifie le fichier reçu : rien ne s'installe s'il a été modifié.

## Une sauvegarde, ou tout autre script planifié

Dans la ligne cron qui existe déjà, ajouter `vigie run`, un nom et l'écart prévu entre deux passages :

```
15 3 * * * cd /opt/monappli && /usr/local/bin/vigie run "Sauvegarde" 24h ./scripts/backup-db.sh
```

**Garder le chemin complet** : cron ne cherche pas dans `/usr/local/bin`, et la sauvegarde ne se lancerait pas.

Le script apparaît dans les **Tâches** de l'appli. Tu es prévenu s'il échoue, et aussi s'il ne passe plus du tout.

`VIGIE_URL` et `VIGIE_KEY` sont lues dans le `.env` du dossier courant : ce sont les deux lignes données à l'ajout de l'appli. Écart : `30m`, `24h` ou `7d`, 5 minutes au moins.

- La réussite, c'est le code de sortie 0. **Un script qui échoue sans le dire paraît réussi** : dans un script shell, mettre `set -e` au début.
- Si Vigie est injoignable ou mal réglée, ton script tourne quand même et son code de sortie est gardé. L'envoi peut être retenté pendant 2 minutes.
- Rien de ce que le script affiche n'est envoyé : seulement son nom, sa durée et son code de sortie.
- Renommer un script en crée un nouveau. Pour ne plus suivre l'ancien : `vigie forget "Sauvegarde"`, depuis le même dossier.

## Le serveur lui-même

Le serveur est une appli comme une autre :

1. Dans Vigie, **Ajouter une appli**, puis **Tout choisir moi-même** : « Mon serveur » par exemple, sans adresse de contrôle.
2. Mettre les deux lignes données dans `/etc/vigie.env`, puis `sudo chmod 600 /etc/vigie.env`.
3. Le lancer toutes les 5 minutes. Avec cron, `sudo crontab -e`, puis :

```
*/5 * * * * /usr/local/bin/vigie server
```

Pas de cron, ou pas envie de root ? [Un minuteur systemd](#sans-cron-et-sans-root) fait pareil.

| Suivi                    | À surveiller                                 | À régler                                                                       |
| ------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------ |
| Disque                   | 80 %                                         | 90 %                                                                           |
| Mémoire                  | 90 %                                         | 95 %                                                                           |
| Charge                   | deux fois les processeurs                    |                                                                                |
| Conteneurs               | Docker illisible, oubliés                    | en panne, qui redémarre sans arrêt, ou pas reparti après un redémarrage        |
| Adresses internes        |                                              | ne répond pas, ou refuse                                                       |
| Redémarrage              | attendu par le système, avec notification    | 3 redémarrages en 6 heures                                                     |
| Script `vigie`           | une version plus récente                     | un correctif de sécurité                                                       |
| Mises à jour de sécurité | en attente depuis 7 jours, ou plus cherchées | en attente depuis 14 jours                                                     |
| Ports ouverts            |                                              | un nouveau port                                                                |
| Accès au serveur         |                                              | connexion SSH depuis un endroit jamais vu, nouvelle clé, nouvel administrateur |
| Données envoyées         |                                              | 1 Go en une heure, et 3 fois plus que d'habitude                               |
| Mot de passe SSH         | permis                                       |                                                                                |
| Prévision                | disque ou mémoire pleins d'ici 21 jours      | d'ici 7 jours                                                                  |

La fiche de chaque ligne donne le détail : place libre, programmes qui occupent la mémoire, état de chaque conteneur, temps depuis le dernier redémarrage. Seuls des noms de programmes et de conteneurs sont envoyés, jamais leurs réglages.

- **Conteneurs oubliés** : encore en marche, mais Docker ne les connaît plus, souvent après sa mise à jour. Ils occupent la mémoire sans se voir. Redémarrer le serveur.
- **La mémoire a débordé** : le système a dû arrêter un programme depuis moins de 24 heures. Son nom est dans la fiche.

- **Prévision** : calculée par Vigie dès 5 jours de relevés, seulement si la hausse est régulière. Un nettoyage ou un redémarrage la remet à zéro.
- **Mises à jour** : avec `apt` (Debian, Ubuntu). Rien n'est installé ni téléchargé.
- **Ports ouverts** : le premier passage retient ceux qui le sont déjà. Ensuite, un nouveau port reste signalé jusqu'à ce qu'il se ferme, ou que tu l'acceptes avec `sudo vigie ports`. Les ports visibles du serveur seul ne comptent pas. Un port signalé peut être bloqué par ton pare-feu.

## Redémarrer le serveur

Vigie ne redémarre jamais un serveur et n'y lance aucune commande. Elle te dit quand le faire, comment, puis si tout est revenu. Tout est dans la page **Redémarrage** de la fiche du serveur.

1. **Il faut redémarrer** : une notification, puis une par semaine tant que ce n'est pas fait. Elle donne la priorité, les paquets et le noyau. Jamais tes commandes ni ta note.
2. **Le feu vert** : sauvegarde, services, disque, noyau de secours, déploiement. Ce que Vigie ne sait pas est « à vérifier à la main ».
3. **Je vais redémarrer** : ce bouton ne redémarre rien. Vigie attend, et prévient si le serveur n'est pas revenu dans le délai réglé. Sans ce bouton, l'alerte habituelle part après 15 minutes sans nouvelles.
4. **Il a redémarré** : Vigie attend que tout reparte, 10 minutes par défaut. Pendant ce temps, aucune alerte sur les conteneurs.
5. **Un seul message** : « tout est reparti », ou ce qui bloque, et la maintenance à couper si elle est encore active.

| Priorité                   | Quand                                                                     |
| -------------------------- | ------------------------------------------------------------------------- |
| Vite                       | attendu depuis 14 jours, ou 7 jours avec un correctif de sécurité vérifié |
| Cette semaine              | un nouveau noyau, ou un correctif de sécurité vérifié                     |
| À la prochaine heure calme | le reste, comme une bibliothèque du système                               |

### Ce qui se règle pour chaque serveur

Dans Vigie, **Modifier** :

- les applis qui tournent dessus, et les sauvegardes à vérifier ;
- les commandes : sauvegarder, activer la maintenance, redémarrer, contrôler, couper la maintenance, restaurer. Une commande absente est dite « non réglée » ;
- le lien vers la console de l'hébergeur, et une note ;
- les deux délais : pour revenir, puis pour tout relancer ;
- si Vigie tourne sur ce même serveur. La page s'éteindra avec lui : garder une copie, avec le bouton prévu.

**Aucun mot de passe ni jeton** dans ces champs. Vigie refuse ce qui y ressemble, mais ne peut pas tout reconnaître. Mettre le secret dans un fichier du serveur, lu par ta commande.

Sur le serveur, deux lignes facultatives dans `/etc/vigie.env` :

```
VIGIE_DEPLOY_FILE=/run/lock/deploiement
VIGIE_MAINTENANCE_FILE=/srv/maintenance
```

Chaque fichier doit exister pendant le déploiement, ou pendant la maintenance, et disparaître ensuite. C'est à ton script de déploiement de le créer et de le retirer, même s'il échoue :

```sh
touch /run/lock/deploiement
trap 'rm -f /run/lock/deploiement' EXIT
```

### Ce que Vigie regarde au retour

Les conteneurs attendus sont ceux qui tournaient depuis plus d'une heure avant. Si l'un d'eux a disparu, ou si Vigie ne savait pas encore lesquels attendre, elle dit « à vérifier » et jamais « tout est reparti ». Pour un arrêt ou une disparition voulus :

```bash
sudo vigie containers
```

Sans conteneur ni adresse interne, Vigie dit seulement que le serveur a redémarré : elle ne sait rien de plus.

Le besoin de redémarrer est lu dans `/var/run/reboot-required` (Debian, Ubuntu). Ailleurs, `VIGIE_REBOOT_FILE` désigne un autre fichier : il suffit qu'il existe, et une liste de paquets peut le suivre sous le même nom avec `.pkgs`.

## Les adresses internes

Pour vérifier depuis le serveur ce que Vigie ne peut pas ouvrir de l'extérieur. Une ligne dans `/etc/vigie.env` : un nom, le code attendu, l'adresse. Un point-virgule entre chaque, 10 au plus.

```
VIGIE_INTERNAL="Site 200 http://127.0.0.1:8080/health; Administration 302 http://127.0.0.1:8081/"
```

- Le code reçu doit être exactement celui attendu, de 200 à 399. Un refus (401, 403, 429) n'est **jamais** une réussite : souvent, c'est Cloudflare ou un pare-feu qui répond à la place de l'appli.
- Un renvoi n'est pas suivi.
- L'adresse ne quitte pas le serveur : Vigie reçoit le nom et le code. Elle ne peut pas en ajouter.

## Sans cron et sans root

Un minuteur systemd, avec un compte qui n'a aucun droit particulier :

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin vigie
```

```bash
sudo chown vigie /etc/vigie.env
```

`/etc/systemd/system/vigie.service` :

```ini
[Unit]
Description=Envoie l'état du serveur à Vigie
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
User=vigie
SupplementaryGroups=systemd-journal
StateDirectory=vigie
NoNewPrivileges=true
ExecStart=/usr/local/bin/vigie server
```

`/etc/systemd/system/vigie.timer` :

```ini
[Unit]
Description=Vigie, toutes les 5 minutes

[Timer]
OnCalendar=*:0/5

[Install]
WantedBy=timers.target
```

```bash
sudo systemctl daemon-reload
```

```bash
sudo systemctl enable --now vigie.timer
```

Vérifier, sans attendre 5 minutes. Aucune ligne ne doit dire « refusé », « injoignable » ou « manque » :

```bash
sudo systemctl start vigie; sudo journalctl -u vigie -n 5 --no-pager
```

Si le script tournait déjà avec root, retirer la ligne cron, puis lui rendre ce qu'il avait retenu : `sudo chown -R vigie /var/lib/vigie`.

Ce que le script ne voit plus sans root, et comment il le dit :

- **Docker** : il faut le groupe `docker`, **qui donne en pratique tous les droits de root**. Deux choix : l'ajouter (`SupplementaryGroups=systemd-journal docker`) en le sachant, ou s'en passer avec `VIGIE_DOCKER=non` dans `/etc/vigie.env`, et suivre plutôt des adresses internes.
- **Clés SSH des autres comptes** : illisibles. « Accès au serveur » l'écrit. Les connexions restent suivies.
- **Mot de passe SSH** : non vérifié.
- **Ports ouverts** : suivis, mais le nom du programme manque souvent.

Les commandes `sudo vigie ports`, `access` et `containers` reprennent d'elles-mêmes ce compte. `sudo vigie server`, lui, refuse : il n'aurait pas les mêmes droits que le service. Pour envoyer un rapport tout de suite, `sudo systemctl start vigie`.

## Une attaque ?

- **Accès au serveur** : le premier passage apprend les clés, les administrateurs et les connexions SSH du dernier mois. Ensuite, tout ajout est signalé jusqu'à ce que tu l'acceptes. Vigie reçoit seulement un nombre : qui et d'où, cela reste sur le serveur.
- **Données envoyées** : le script apprend pendant 7 jours. Une sauvegarde lourde chaque nuit fait partie des habitudes.
- Une clé déjà venue de 5 réseaux différents, comme celle d'un déploiement automatique, n'est plus signalée quand elle change d'endroit.

Voir ce qui est nouveau :

```bash
sudo vigie access
```

Si tout est voulu :

```bash
sudo vigie access ok
```

Sinon : retirer la clé de `~/.ssh/authorized_keys` ou l'administrateur en trop, changer les secrets, et lire [incident.md](incident.md).

**Ce n'est pas un antivirus.** Quelqu'un qui a déjà tous les droits sur le serveur peut effacer ses traces. Mais ce que Vigie a reçu est hors de sa portée : un accès nouveau est annoncé dès le premier passage, sa disparition aussi, et un script arrêté se voit. Reste le cas d'un intrus qui efface tout en moins de 5 minutes, entre deux passages.

Le script retient tout cela dans `/var/lib/vigie`.

## Mettre le script à jour

Rien ne se met à jour tout seul. Quand une version sort, Vigie envoie une notification pour tous tes serveurs à la fois, plus visible si elle corrige une faille. La commande à coller est dans la fiche du serveur, **Santé**, **Script vigie**, avec un lien vers [ce qui change et ce qu'il faut faire](../clients/script/CHANGELOG.md).

Le contrôle sha256 garantit que le fichier est celui publié sur GitHub. Il ne protège pas d'un compte GitHub volé : relire le script avant de l'installer, et le lancer sans root, limitent ce risque.

## Ce qui envoie une notification

Ce qui est « à régler », plus un redémarrage nécessaire et une nouvelle version du script. Un conteneur arrêté exprès n'est pas une panne. Un serveur éteint n'envoie plus rien : Vigie le signale après 15 minutes.

## Vérifier

```bash
sudo vigie server
```

Aucun message : c'est bon, et le serveur apparaît dans Vigie. Sinon, la raison s'affiche. Avec le minuteur sans root, utiliser plutôt la commande donnée [dans sa partie](#sans-cron-et-sans-root).
