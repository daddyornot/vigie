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
- `web/tools/sw.js` : l'appli installée (mises à jour, notifications). `pnpm build` y met la liste des fichiers. Absent de `pnpm dev`.
- `server/src/cloudflare` : **tout ce qui est propre à Cloudflare**.
- `server/src/node` et `server/src/demo` : version locale avec données inventées.
- `server/scripts/en-ligne.ts` : installation et mise à jour.
- `web` : écran Angular. Ses [composants vivants](composants.md) sont à réutiliser avant d'en créer.
- `clients/spring-boot` : starter Spring Boot. Java 21 ou plus et Maven ; `mvn verify` dans ce dossier.
- `clients/script/vigie` : script du serveur, en `sh` sans dépendance. `server/test/script.test.ts` le fait parler au vrai serveur.
- `server/src/domain/reboot.ts` : avant et après un redémarrage (priorité, feu vert, comparaison). `server/src/domain/secret.ts` : refuse un secret dans les fiches.
- `server/src/domain/server.ts` : démarrages vus et délai pour repartir. `server/src/domain/release.ts` : dernière version du script, et la commande à coller.

Dans `web/src/app/core` : `state` (les données et leurs actions), `reading` (traduire un rapport en mots), `guide` (le guide de dépannage) et `device` (thème, défilement, installation).

- Une question du guide s'ajoute dans `guide/playbooks.ts`, le seul endroit où son texte est écrit d'avance. Lui donner `known` quand les données ont la réponse.
- Les dates de fin de support de Java et de Spring Boot sont dans `server/src/domain/support.ts`. En ajouter une à chaque nouvelle version : une version absente ne dit rien.

## Écrire les changements

Trois fichiers, pour qui met à jour, personne ou agent : [Vigie](../CHANGELOG.md), [le script](../clients/script/CHANGELOG.md) et [le starter](../clients/spring-boot/CHANGELOG.md). Chaque version a une partie « ### À faire » : ce qui casse, les étapes dans l'ordre, comment vérifier. Rien à faire ? L'écrire. Sans elle, la publication du script ou du starter est refusée.

## Publier le script du serveur

Aucun geste sur ton poste, aucun secret.

1. Changer `VERSION` dans `clients/script/vigie`, et décrire la version en tête de `clients/script/CHANGELOG.md`. Une partie « ### Sécurité » en fait un correctif urgent.
2. Une fois dans `main` et Vigie à jour : **Actions, Publier le script du serveur, Run workflow**.

La version et sa somme sha256 vont dans les **Releases**, puis dans la branche `publications`, que Vigie lit une fois par jour. Ne rien écrire à la main dans cette branche.

À régler une fois : une clé d'accès (passkey) ou la double authentification sur le compte GitHub, et **Settings, General, Releases, Enable release immutability**, pour qu'une version publiée ne puisse plus changer.

## Publier le starter

Le nombre de publications par mois est limité : regrouper les changements dans la prochaine version, déjà ouverte dans `pom.xml` et `CHANGELOG.md`.

1. Relire la section de la version dans `clients/spring-boot/CHANGELOG.md`, et la mettre dans `docs/spring-boot.md`.
2. Une fois dans `main` : **Actions, Publier le starter Spring Boot, Run workflow**.
3. Relire et valider sur <https://central.sonatype.com/publishing/deployments>. **C'est définitif** : une version publiée ne se remplace ni ne se retire.
4. Publier le brouillon préparé dans les **Releases** du dépôt : Dependabot y lit ce qui change.

Secrets GitHub nécessaires : `CENTRAL_USERNAME` et `CENTRAL_PASSWORD` (jeton créé sur ce site), `GPG_PRIVATE_KEY` et `GPG_PASSPHRASE` (clé de signature, dont la partie publique est déposée sur `keys.openpgp.org`).

Le nom `io.github.daddyornot` dépend du compte GitHub, pas d'un domaine : **ne pas renommer ce compte**. Si le nom doit changer un jour, publier sous le nouveau, puis une dernière version sous l'ancien, réduite à un `pom.xml` avec une [redirection](https://maven.apache.org/guides/mini/guide-relocation.html).
