# Vigie

Dépôt public. Tableau de bord personnel, en lecture seule sur les applis. Vue d'ensemble et commandes : [README.md](README.md) et [docs/developper.md](docs/developper.md).

## Règles

- **Aucune donnée personnelle** dans un rapport, la base, les journaux ou les données de démonstration.
- **Aucun réglage d'une installation** dans le dépôt : adresse, identifiant Cloudflare, e-mail, nom d'une vraie appli. Ils viennent de `pnpm en-ligne` ou des réglages GitHub.
- README court et sans jargon : le détail va dans `docs`.
- Jamais « Tout va bien » sans rapport récent : en cas de doute, l'écran dit qu'il ne sait pas.
- Ce qui est propre à Cloudflare reste dans `server/src/cloudflare`. Le SQL marche sur SQLite et D1 ; `server/test/app.test.ts` rejoue les mêmes tests sur les deux.
- Le contrôle d'accès refuse par défaut. `server/src/node` n'en a pas : ne jamais l'importer depuis `server/src/cloudflare`.
- Un fournisseur de notification = un fichier dans `server/src/notify` et son nom dans `PROVIDERS`. Il ne décide jamais quand prévenir : c'est `domain/alerts.ts`. Aucune adresse ni aucun jeton dans une erreur.
- Format des rapports, API et base : évolutions additives, compatibles avec la version précédente.
- Une migration déjà appliquée en ligne ne se modifie plus : en ajouter une.
- Tout changement visible par qui met à jour va dans le bon changelog (`CHANGELOG.md`, `clients/script`, `clients/spring-boot`), avec « ### À faire » : ce qui casse, les étapes, comment vérifier.
- Vigie ne redémarre jamais un serveur, n'y lance rien et n'y met rien à jour : elle donne une commande à coller.

- `clients/spring-boot` n'impose rien à l'appli : dépendances `provided` ou facultatives, et aucune erreur ne remonte. Un changement du format passe par `server/test/rapport-spring-boot.json`, vérifié des deux côtés.

## Angular

- Composants autonomes, `OnPush`, signaux, `@if` et `@for`, formulaires par signaux, `httpResource` pour lire.
- Noms sans suffixe (`app-card.ts`, classe `AppCard`).
- Styles dans `web/src/styles` avec les variables de `tokens.css`, jamais dans un composant : la politique de sécurité interdit les styles en ligne.
- TypeScript de `web` suit la version imposée par Angular ; `server` prend la dernière.
- Textes en français, simples, au tutoiement. Un état a toujours une icône et des mots, jamais la couleur seule.

## Avant de pousser

`pnpm lint && pnpm check && pnpm test && pnpm build`, et `pnpm e2e` si l'écran change. `mvn verify` dans `clients/spring-boot` si le starter ou le format change.
