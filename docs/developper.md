# Modifier Vigie

`pnpm dev` lance Vigie sur <http://localhost:4200>, avec des données inventées et sans connexion.

## Vérifier

| Commande     | Rôle                                                        |
| ------------ | ----------------------------------------------------------- |
| `pnpm lint`  | ESLint et Prettier (`pnpm format` corrige la mise en forme) |
| `pnpm check` | Types                                                       |
| `pnpm test`  | Tests du serveur (sur SQLite et sur D1) et de l'écran       |
| `pnpm e2e`   | Parcours dans un vrai navigateur, ordinateur et téléphone   |
| `pnpm build` | Construit ce qui part en ligne, sans rien envoyer           |

## Où est quoi

- `shared/contract.ts` : forme des rapports et des réponses.
- `server/src/domain` : règles (rapport accepté ou refusé, points à régler, clés, contrôle externe, quand prévenir).
- `server/src/store` : lecture et écriture, en SQL commun à SQLite et D1.
- `server/src/notify` : canaux de notification, un fichier par fournisseur.
- `server/src/http` : adresses du serveur.
- `server/src/cloudflare` : **tout ce qui est propre à Cloudflare**.
- `server/src/node` et `server/src/demo` : version locale avec données inventées.
- `server/scripts/en-ligne.ts` : installation et mise à jour.
- `web` : écran Angular. Ses [composants vivants](composants.md) sont à réutiliser avant d'en créer.
- `clients/spring-boot` : starter Spring Boot. Java 21 ou plus et Maven ; `mvn verify` dans ce dossier.
- `clients/script/vigie` : script du serveur, en `sh` sans dépendance. `server/test/script.test.ts` le fait parler au vrai serveur.

## Publier le starter

1. Monter la version dans `clients/spring-boot/pom.xml` et dans `docs/spring-boot.md`, et la décrire dans `clients/spring-boot/CHANGELOG.md`.
2. Une fois dans `main` : **Actions, Publier le starter Spring Boot, Run workflow**.
3. Relire et valider sur <https://central.sonatype.com/publishing/deployments>. **C'est définitif** : une version publiée ne se remplace ni ne se retire.
4. Publier le brouillon préparé dans les **Releases** du dépôt : Dependabot y lit ce qui change.

Secrets GitHub nécessaires : `CENTRAL_USERNAME` et `CENTRAL_PASSWORD` (jeton créé sur ce site), `GPG_PRIVATE_KEY` et `GPG_PASSPHRASE` (clé de signature, dont la partie publique est déposée sur `keys.openpgp.org`).

### Changer de nom de domaine

`xyz.daddyornot` n'est qu'un nom : le starter ne contacte jamais ce domaine, et les versions déjà publiées restent disponibles. Pour passer à un autre nom, **avant de laisser expirer l'ancien domaine** :

1. Faire valider le nouveau nom sur Maven Central, changer le `groupId` et publier. Les paquets Java gardent leur nom : les applis ne changent que leur dépendance.
2. Publier une dernière version sous l'ancien nom, réduite à un `pom.xml` avec une [redirection](https://maven.apache.org/guides/mini/guide-relocation.html) vers le nouveau.
