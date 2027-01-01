# En cas de problème

Vigie n'agit sur aucune appli : une panne ici ne les touche pas. Elle prévient sur les canaux réglés ([Notifications](notifications.md)), mais dépend de Cloudflare : garder les alertes que chaque appli envoie elle-même pour ce qui ne peut pas attendre.

| Ce que tu vois                             | Ce qu'il faut faire                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| **« Plus de nouvelles »**                  | L'appli n'envoie plus. Regarder d'abord si son site répond, puis le script d'envoi sur son serveur.             |
| **« Pas revenu après le redémarrage »**    | Page **Redémarrage** du serveur, « Si ça se passe mal » : elle reste lisible quand il est éteint.               |
| **« Rapport refusé »**                     | Le motif cite le champ. Souvent un texte qui ressemble à une donnée personnelle.                                |
| **« Champs ignorés »**                     | L'appli est plus récente que Vigie. Le reste est suivi. Mettre Vigie à jour pour voir ces champs.               |
| **« Cette tâche ne passe plus »**          | L'appli répond mais une de ses tâches est bloquée. Voir ses journaux, puis la redémarrer.                       |
| **« Le contrôle externe ne passe plus »**  | Le déclenchement toutes les 5 minutes est arrêté côté Cloudflare.                                               |
| **« Notification non envoyée »** (journal) | Le motif suit le nom du canal. `401` ou `403` : jeton faux ou révoqué. Essayer depuis les Réglages.             |
| **« Ta session est terminée » en boucle**  | `ACCESS_TEAM`, `ACCESS_AUD` ou `OWNER_EMAILS` manque ou est faux.                                               |
| **Erreurs jusqu'au lendemain**             | Limite gratuite atteinte. Elle se remet à zéro à minuit, heure universelle. Chercher une appli qui envoie trop. |

## Une clé a fuité

Réglages, « Rapports et clé » de l'appli, « Remplacer la clé ». L'ancienne cesse de marcher aussitôt. Avec elle, on pouvait seulement déposer de faux rapports pour cette appli, pas lire Vigie.

## Couper l'accès tout de suite

- **Aux rapports d'une appli** : « Révoquer la clé ».
- **À l'écran** : dans Cloudflare Access, passer la politique de « Vigie » sur « Bloquer » et révoquer les sessions.
- **À tout** : retirer l'adresse du Worker dans Cloudflare.

## Revenir en arrière

- **Code** : `pnpm exec wrangler rollback` depuis `server`.
- **Données** : D1 sait revenir à un instant des 7 derniers jours (offre gratuite), avec `wrangler d1 time-travel`.
