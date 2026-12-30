# Installer Vigie

Il faut :

- un compte [Cloudflare](https://dash.cloudflare.com/sign-up) (l'offre gratuite suffit) avec un domaine dedans ;
- Node 26 ou plus récent, et [pnpm](https://pnpm.io/fr/installation).

```bash
git clone https://github.com/daddyornot/vigie.git
cd vigie
pnpm install
pnpm en-ligne
```

La commande demande l'adresse voulue, crée la base, met Vigie en ligne, puis t'explique la page de connexion.

## La page de connexion

C'est la seule étape à faire à la main, dans [Cloudflare Zero Trust](https://one.dash.cloudflare.com) : **Access, Applications**, puis deux applications « Self-hosted ». Les noms des menus peuvent changer.

| Nom             | Adresse                           | Politique                             |
| --------------- | --------------------------------- | ------------------------------------- |
| Vigie           | ton adresse, sans chemin          | « Allow », limitée à ton adresse mail |
| Vigie, rapports | ton adresse, avec `ingest/report` | « Bypass », pour tout le monde        |

La deuxième laisse passer les applis : elles n'ont pas de navigateur pour se connecter, c'est leur clé qui les identifie.

La commande demande ensuite trois réglages, gardés comme secrets par Cloudflare :

- `ACCESS_TEAM` : l'adresse de ton équipe, `mon-equipe.cloudflareaccess.com` ;
- `ACCESS_AUD` : l'identifiant **AUD** de la première application ;
- `OWNER_EMAILS` : ton adresse e-mail.

Un quatrième, `SETTINGS_KEY`, se crée tout seul : il chiffre les réglages que tu fais dans Vigie.

Tant qu'un des trois manque, Vigie refuse toute visite. Commande interrompue ? Relance-la, elle reprend.

## Vérifier

- En navigation privée, ton adresse affiche la page de connexion.
- Une fois connecté, Vigie propose d'ajouter une appli.
- `curl -i -X POST https://<ton adresse>/ingest/report` répond `401`. Une redirection signifie que la deuxième application manque.

## Mettre à jour

```bash
git pull
pnpm install
pnpm en-ligne
```

Elle ne redemande rien. L'adresse est gardée dans `server/wrangler.local.json`, qui n'entre jamais dans Git.

### Depuis GitHub

Dans ta copie du dépôt, **Actions, Mise en ligne, Run workflow** fait la même chose. À régler une fois, dans **Settings, Secrets and variables, Actions** :

| Où      | Nom                     | Valeur                                                                                                               |
| ------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Secrets | `VIGIE_DOMAIN`          | l'adresse de Vigie                                                                                                   |
| Secrets | `CLOUDFLARE_ACCOUNT_ID` | l'identifiant de ton compte Cloudflare                                                                               |
| Secrets | `CLOUDFLARE_API_TOKEN`  | un jeton limité à ce compte et à ce domaine : D1, Workers Scripts et Workers Routes en modification, Zone en lecture |

Mets bien les trois dans **Secrets**, pas dans **Variables** : les journaux d'un dépôt public sont publics, et GitHub n'y masque que les secrets.

## Changer d'adresse

1. Dans Cloudflare Access, ajouter la nouvelle adresse aux **deux** applications, à côté de l'ancienne.
2. Mettre la nouvelle adresse dans `server/wrangler.local.json`, ou dans `VIGIE_DOMAIN` sur GitHub, puis relancer la mise en ligne.
3. Changer `VIGIE_URL` sur chaque serveur et relancer les applis. Les clés et l'historique ne changent pas.

L'ancienne adresse peut cesser de répondre dès l'étape 2 : les applis apparaissent « Plus de nouvelles » jusqu'à l'étape 3. Le nouveau domaine doit être dans le même compte Cloudflare, et le jeton de GitHub doit y donner accès.

## Quitter Cloudflare

`pnpm exec wrangler d1 export vigie --remote --output vigie.sql`, depuis `server`, donne toute la base en SQL. Il reste à fournir l'équivalent de `server/src/cloudflare` : l'accès à la base, la connexion et le déclenchement toutes les 5 minutes.
