# Suivre un serveur et ses sauvegardes

Un petit script, `vigie`, à poser sur le serveur. Il ne lui faut que `curl`, et tes propres scripts ne changent pas.

```bash
sudo curl -fsSL https://raw.githubusercontent.com/daddyornot/vigie/main/clients/script/vigie -o /usr/local/bin/vigie
```

```bash
sudo chmod 755 /usr/local/bin/vigie
```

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
3. Avec `sudo crontab -e`, ajouter :

```
*/5 * * * * /usr/local/bin/vigie server
```

| Suivi                    | À surveiller                                 | À régler                                                                       |
| ------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------ |
| Disque                   | 80 %                                         | 90 %                                                                           |
| Mémoire                  | 90 %                                         | 95 %                                                                           |
| Charge                   | deux fois les processeurs                    |                                                                                |
| Conteneurs               | Docker illisible, oubliés                    | en panne, ou qui redémarre sans arrêt                                          |
| Redémarrage              | attendu par le système                       |                                                                                |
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

Pour mettre le script à jour, relancer la commande `curl` du début.

Seul ce qui est « à régler » envoie une notification. Un conteneur arrêté exprès n'est pas une panne. Un serveur éteint n'envoie plus rien : Vigie le signale après 15 minutes.

## Vérifier

```bash
sudo vigie server
```

Aucun message : c'est bon, et le serveur apparaît dans Vigie. Sinon, la raison s'affiche.
