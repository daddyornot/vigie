# Notifications

Vigie prévient quand un problème apparaît, puis quand il est réglé. Jamais de répétition entre les deux.

- Un problème doit être vu à **deux passages de suite** : le message arrive 5 à 10 minutes après le début. Un redémarrage ne réveille personne.
- Appli qui ne répond plus : urgent. Tâche en échec ou en retard, sauvegarde en retard, plus de nouvelles : normal. Problème réglé : discret.
- Un point mineur (à surveiller) reste dans Vigie, sans message.
- Un seul message par appli et par passage, même avec plusieurs problèmes.

## Régler un canal

Dans Cloudflare : **Workers et Pages**, le Worker de Vigie, **Paramètres**, **Variables et secrets**, ajouter chaque réglage avec le type **Secret**, puis déployer. Ou, dans `server` : `pnpm exec wrangler secret put <NOM>`.

| Canal    | Réglages                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------ |
| ntfy     | `NTFY_URL` (`https://serveur/sujet`), et `NTFY_TOKEN` si le sujet est protégé                    |
| Telegram | `TELEGRAM_BOT_TOKEN` (donné par `@BotFather`) et `TELEGRAM_CHAT_ID` (la conversation qui reçoit) |

Les deux peuvent servir en même temps. Puis, dans Vigie, **Réglages, Envoyer un essai**.

Pour Telegram :

1. Écrire `/newbot` à `@BotFather` : il donne le jeton du robot.
2. Ouvrir la conversation avec ce robot et lui écrire un mot, sinon il n'a pas le droit de répondre.
3. Ouvrir `https://api.telegram.org/bot<JETON>/getUpdates` : le numéro après `"chat":{"id":` est `TELEGRAM_CHAT_ID`.

Les messages contiennent le nom de l'appli et du problème, parfois celui d'un client. Sur le serveur public `ntfy.sh`, un sujet sans jeton est lisible par qui en devine le nom : préférer un serveur à soi ou un sujet protégé.

## Si Vigie elle-même s'arrête

Elle ne peut pas l'annoncer. Créer une surveillance « signal de vie » (healthchecks.io ou équivalent) attendue toutes les 5 minutes, et mettre son adresse dans `HEARTBEAT_URL`. Le signal ne part que si le passage s'est terminé et que les messages sont partis. La faire prévenir sur un canal **différent** de ceux de Vigie, un e-mail par exemple.

## Ajouter un fournisseur

1. Un fichier dans `server/src/notify`, sur le modèle de `telegram.ts` : lire ses réglages, traduire le message, appeler `post`.
2. Son nom dans la liste `PROVIDERS` de `channels.ts`.

Le reste (quand prévenir, délais, échecs, essai à l'écran) est commun.
