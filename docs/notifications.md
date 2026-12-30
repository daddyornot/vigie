# Notifications

Vigie prévient quand un problème apparaît, puis quand il est réglé. Jamais de répétition entre les deux.

- Un problème doit être vu à **deux passages de suite** : le message arrive 5 à 10 minutes après le début. Un redémarrage ne réveille personne.
- Appli qui ne répond plus : urgent. Autre adresse qui ne répond plus, tâche en échec ou en retard, sauvegarde en retard, rappel à faire, plus de nouvelles : normal. Problème réglé : discret.
- Un point mineur (à surveiller) reste dans Vigie, sans message.
- Un rappel repoussé, changé ou retiré ne fait pas partir « réglé » : seul **C'est fait** le dit.
- Un seul message par appli et par passage, même avec plusieurs problèmes.

Une alerte de staging commence par « [Staging] » et n'est jamais urgente. L'environnement se choisit dans la fiche de l'appli, **Modifier**.

## Régler un canal

Dans Vigie : **Réglages, Notifications**, puis **Régler** en face du canal. Rien n'est enregistré tant qu'un message d'essai n'est pas arrivé.

- **Telegram** : écrire `/newbot` à BotFather, coller le jeton qu'il donne, puis appuyer sur « Démarrer » dans la conversation que Vigie propose d'ouvrir.
- **ntfy** : coller l'adresse du sujet, et son jeton s'il est protégé.

Les deux peuvent servir en même temps. **Envoyer un essai** vérifie tous les canaux.

Les messages contiennent le nom de l'appli et du problème, parfois celui d'un client. Sur le serveur public `ntfy.sh`, un sujet sans jeton est lisible par qui en devine le nom : préférer un serveur à soi, un sujet protégé ou Telegram.

### Où sont gardés les jetons

Dans la base, chiffrés avec `SETTINGS_KEY`. Cette clé est créée par la mise en ligne et gardée comme secret par Cloudflare. Un jeton enregistré ne revient jamais à l'écran. Si la clé change, Vigie le signale : il suffit de refaire les réglages.

Les secrets Cloudflare `TELEGRAM_BOT_TOKEN` et `TELEGRAM_CHAT_ID`, `NTFY_URL` et `NTFY_TOKEN`, `HEARTBEAT_URL` marchent toujours. Un réglage fait dans Vigie passe avant.

## Si Vigie elle-même s'arrête

Elle ne peut pas l'annoncer. Créer une surveillance « signal de vie » (healthchecks.io ou équivalent) attendue toutes les 5 minutes, et coller son adresse dans **Réglages, Notifications, Signal de vie**. Le signal ne part que si le passage s'est terminé et que les messages sont partis. La faire prévenir sur un canal **différent** de ceux de Vigie, un e-mail par exemple.

## Ajouter un fournisseur

1. Un fichier dans `server/src/notify`, sur le modèle de `ntfy.ts` : les champs à saisir, et comment envoyer un message.
2. Son nom dans la liste `PROVIDERS` de `channels.ts`.

Le reste (formulaire, enregistrement, quand prévenir, délais, échecs, essai) est commun.
