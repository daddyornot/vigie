# Déployer sans fausse alerte SSH

Une CI se connecte au serveur avec une adresse qui change souvent : Vigie y voit une intrusion. Ici, la CI prévient Vigie avant de déployer, et cette clé n'alerte pas pendant ce temps. Partout ailleurs, l'alerte reste.

**Vigie te guide** : page du serveur, rubrique **Déploiements**. Elle montre ce qui est fait et ce qu'il reste à faire.

## Le réglage, une fois par appli

1. **Mettre à jour** Vigie, puis [le script du serveur](serveur.md#mettre-le-script-à-jour) (1.1.0 ou plus).
2. **Trouver l'empreinte de la clé** du déploiement. Sur le serveur :

   ```bash
   sudo vigie access
   ```

   Copier la ligne `SHA256:…` de la bonne clé. Il faut une clé qui ne sert qu'au déploiement : tout autre usage alertera.

3. **Ajouter un déploiement** dans Vigie : un nom et l'empreinte.
4. **Ranger le jeton** affiché dans un secret de la CI, nommé `VIGIE_DEPLOY_TOKEN`. Il ne s'affiche qu'une fois. Jamais sur le serveur surveillé.
5. **Coller les deux commandes** données par Vigie, déjà remplies : l'une juste avant la première connexion SSH, l'autre à la fin, même en cas d'échec.
6. **Vérifier** : déployer, attendre 5 minutes, puis rouvrir la rubrique. Elle doit dire « connexions reconnues ».

## Les deux appels

N'importe quelle CI convient, si elle sait lancer `curl`.

Ouvrir :

```bash
curl -fsS -m 10 --retry 2 --retry-max-time 20 -X POST "https://<adresse de Vigie>/ingest/report?type=deploy" \
  -H "Authorization: Bearer $VIGIE_DEPLOY_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"id\":\"$DEPLOY_ID\",\"label\":\"Ma boutique\",\"minutes\":15}" \
  || echo "Vigie non prévenue : une alerte SSH peut arriver."
```

Fermer :

```bash
curl -fsS -m 10 --retry 2 --retry-max-time 20 -X DELETE "https://<adresse de Vigie>/ingest/report?type=deploy" \
  -H "Authorization: Bearer $VIGIE_DEPLOY_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"id\":\"$DEPLOY_ID\"}" \
  || echo "Fenêtre non fermée : elle expire seule."
```

| Champ     |             |                                                                                                      |
| --------- | ----------- | ---------------------------------------------------------------------------------------------------- |
| `id`      | obligatoire | Le numéro du déploiement, différent à chaque fois. Le même pour ouvrir et fermer.                    |
| `label`   | obligatoire | Ce que Vigie affiche. 60 caractères, aucune donnée personnelle.                                      |
| `link`    | facultatif  | L'adresse du déploiement chez la CI, en `https`.                                                     |
| `minutes` | facultatif  | 30 par défaut, 60 au plus. Court, c'est mieux : si la fermeture manque, la fenêtre expire plus vite. |

Répéter l'ouverture ne prolonge rien. Deux déploiements à la fois ont chacun leur fenêtre.

## Ce qui alerte, ce qui n'alerte pas

| Connexion                                                  |                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------ |
| Clé déclarée, pendant une fenêtre ouverte avec son jeton   | Pas d'alerte, mais une trace                           |
| Clé déclarée, hors fenêtre, même depuis une adresse connue | **Alerte**                                             |
| Clé d'une autre appli, ou clé inconnue, pendant la fenêtre | **Alerte**, selon les règles habituelles               |
| Vigie ne dit pas clairement si une fenêtre était ouverte   | **Alerte**, puis le script rejuge au passage suivant   |
| Vigie injoignable pendant le déploiement                   | Le déploiement continue, une fausse alerte peut partir |

C'est l'heure réelle de la connexion qui compte, pas celle du contrôle. Une adresse vue pendant une fenêtre ne devient jamais une adresse connue.

La trace est à deux endroits : Vigie garde le libellé, le lien, le nombre et les heures ; `sudo vigie access` y ajoute les adresses, pendant 90 jours.

## Ce que cela ne couvre pas

- **Une clé volée et utilisée pendant une fenêtre** n'alerte pas. Sa connexion reste dans la trace, avec son adresse.
- **Les secrets de la CI volés** : le voleur a la clé et le jeton. Remplacer les deux.

## En cas de souci

| Ce que tu vois                                | Ce qu'il faut faire                                                                                         |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| « Aucune connexion reconnue »                 | Vérifier l'empreinte déclarée, et que l'ouverture est **avant** la première connexion SSH.                  |
| « Vigie non prévenue » dans la CI, avec `401` | Le secret est vide, faux, ou le jeton a été remplacé. **Remplacer le jeton** et refaire l'étape 4.          |
| « Vigie non prévenue », avec `422`            | Un champ est refusé. Voir le tableau plus haut.                                                             |
| « Vigie non prévenue », avec `429`            | Plus de 30 déploiements annoncés en une heure pour ce serveur.                                              |
| Une alerte à la fin d'un long déploiement     | La fenêtre a expiré. Augmenter `minutes`, 60 au plus, ou l'ouvrir plus tard.                                |
| Le jeton a pu fuiter                          | **Remplacer le jeton** : l'ancien et ses fenêtres s'arrêtent tout de suite. Le Journal montre ses annonces. |
