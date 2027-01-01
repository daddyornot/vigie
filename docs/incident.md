# En cas de problème

Vigie n'agit sur aucune appli : une panne ici ne les touche pas. Elle prévient sur les canaux réglés ([Notifications](notifications.md)), mais dépend de Cloudflare : garder les alertes que chaque appli envoie elle-même pour ce qui ne peut pas attendre.

| Ce que tu vois                             | Ce qu'il faut faire                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| **« Plus de nouvelles »**                  | L'appli n'envoie plus. Regarder d'abord si son site répond, puis le script d'envoi sur son serveur.             |
| **« Rapport refusé »**                     | Le motif cite le champ. Souvent un texte qui ressemble à une donnée personnelle.                                |
| **« Champs ignorés »**                     | L'appli est plus récente que Vigie. Le reste est suivi. Mettre Vigie à jour pour voir ces champs.               |
| **« Cette tâche ne passe plus »**          | L'appli répond mais une de ses tâches est bloquée. Voir ses journaux, puis la redémarrer.                       |
| **« Le contrôle externe ne passe plus »**  | Le déclenchement toutes les 5 minutes est arrêté côté Cloudflare.                                               |
| **« Notification non envoyée »** (journal) | Le motif suit le nom du canal. `401` ou `403` : jeton faux ou révoqué. Essayer depuis les Réglages.             |
| **« Ta session est terminée » en boucle**  | `ACCESS_TEAM`, `ACCESS_AUD` ou `OWNER_EMAILS` manque ou est faux.                                               |
| **Erreurs jusqu'au lendemain**             | Limite gratuite atteinte. Elle se remet à zéro à minuit, heure universelle. Chercher une appli qui envoie trop. |

## Une connexion SSH ou une clé inconnue

D'abord, `sudo vigie access` sur le serveur : il montre quelle clé, quand et d'où. Une CI qui a changé d'adresse ? Voir [Déploiements](deploiements.md). Si personne ne la reconnaît, agir tout de suite, dans cet ordre :

1. **Fermer la porte** : retirer la ligne de cette clé dans `~/.ssh/authorized_keys` du compte indiqué, et tout administrateur en trop.
2. **Sortir l'intrus** : `who` montre les sessions ouvertes, `sudo pkill -KILL -u <compte>` ferme celles d'un compte. Garde ta propre session ouverte.
3. **Changer ce que le serveur connaissait** : mots de passe, clés et jetons des applis, des sauvegardes et de la CI.
4. **Si la clé était celle d'un déploiement** : en créer une autre, et **Remplacer le jeton** dans Vigie.
5. **Dans le doute, réinstaller** : avec les droits d'administrateur, un intrus peut se cacher.

Si des données de personnes ont pu être lues, la CNIL doit être prévenue sous 72 heures.

## Une clé a fuité

Réglages, « Rapports et clé » de l'appli, « Remplacer la clé ». L'ancienne cesse de marcher aussitôt. Avec elle, on pouvait seulement déposer de faux rapports pour cette appli, pas lire Vigie.

## Couper l'accès tout de suite

- **Aux rapports d'une appli** : « Révoquer la clé ».
- **À l'écran** : dans Cloudflare Access, passer la politique de « Vigie » sur « Bloquer » et révoquer les sessions.
- **À tout** : retirer l'adresse du Worker dans Cloudflare.

## Revenir en arrière

- **Code** : `pnpm exec wrangler rollback` depuis `server`.
- **Données** : D1 sait revenir à un instant des 7 derniers jours (offre gratuite), avec `wrangler d1 time-travel`.
