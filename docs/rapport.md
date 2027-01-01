# Envoyer un rapport

Appli Spring Boot : [le starter](spring-boot.md) fait tout ce qui suit.

```
POST https://<adresse de Vigie>/ingest/report
Authorization: Bearer <clé de l'appli>
```

La clé est donnée une seule fois, à l'ajout de l'appli. Elle ne permet que de déposer le rapport de cette appli. Un envoi toutes les 5 minutes ; moins de 30 secondes après le précédent, il est refusé.

## Aucune donnée personnelle

Ni client, ni joueur, ni adresse e-mail. Un champ non prévu est retiré avant tout enregistrement, et signalé. Un texte qui ressemble à une adresse e-mail ou à un téléphone fait refuser le rapport. **Ce filtre ne reconnaît pas un nom de personne** : c'est à l'appli de n'envoyer que des libellés fixes et des nombres, jamais un message d'erreur brut.

## Contenu

Seuls `v` et `version` sont obligatoires. Une rubrique absente ne s'affiche pas. Le détail est dans [`shared/contract.ts`](../shared/contract.ts) et les limites dans [`server/src/domain/report.ts`](../server/src/domain/report.ts).

```json
{
  "v": 1,
  "version": "1.9.0",
  "backup": { "lastAt": "2026-12-24T03:15:00Z", "maxAgeHours": 26, "remoteOk": true, "sizeBytes": 90177536 },
  "checks": [{ "id": "db", "label": "Base de données", "level": "ok", "value": "12 % du disque" }],
  "jobs": [{ "id": "access", "label": "Nettoyage des accès expirés", "state": "ok", "lastAt": "2026-12-24T01:30:00Z", "durationMs": 1200 }],
  "features": [{ "id": "push", "label": "Notifications", "state": "on" }],
  "clients": { "label": "Clubs", "items": [{ "id": "lac", "name": "Club du Lac", "status": { "label": "Actif", "level": "ok" } }] },
  "metrics": [{ "id": "disk", "label": "Disque", "value": 12, "unit": "percent" }],
  "activity": { "label": "pages vues", "count": 12 },
  "pages": { "jobs": "/exploitation/taches" }
}
```

- Les dates portent leur fuseau (`Z` ou `+01:00`).
- `startedAt`, facultatif : quand l'appli a démarré. Vigie signale 3 redémarrages en 6 heures sans nouvelle version.
- `runtime`, facultatif : `java` et `springBoot`, par exemple `"25"` et `"4.1.2"`. Vigie prévient avant la fin de leurs mises à jour de sécurité. `starter` : la version du starter.
- `server`, réservé à [`vigie server`](serveur.md) : `script`, sa version, et `expected`, le nombre de conteneurs et d'adresses internes attendus. Avec `startedAt`, Vigie suit les redémarrages du serveur. Facultatifs : `kernel`, `bootDisk`, `deploy`, `maintenance`, `installing` et `needs`, pour sa page « Redémarrage ». Un champ absent veut dire « inconnu ».
- `activity.count` compte depuis le rapport précédent, pas depuis le démarrage.
- `metrics` : affichées dans la rubrique « Mesures ». Vigie garde la dernière valeur de chaque jour pendant 3 ans, rangée sous `id`. **Un `id` ne change plus**, sinon l'historique repart de zéro. Unités : `count`, `percent`, `bytes`. Avec les `id` `disk` et `memory` en `percent`, Vigie prévient aussi quand ce sera bientôt plein.
- `nextAt` : prochain passage prévu. Dépassé de plus de 15 minutes, la tâche est signalée comme arrêtée (états `ok`, `never` et `unknown` seulement). Le calculer depuis le dernier passage, pas depuis maintenant, sinon un passage manqué ne se voit jamais.
- `state: "unknown"` : l'appli ne sait pas, par exemple après un redémarrage. `never` veut dire que la tâche n'est vraiment jamais passée.
- `description`, facultatif, sur une tâche, une fonction ou un contrôle : un texte fixe qui dit à quoi il sert, 600 caractères au plus. Au-delà de 200, mettre d'abord Vigie à jour : une version plus ancienne refuserait le rapport.
- Contrôles, facultatif : `ms` (temps de réponse) et `facts`, des paires `label` et `value`. Une mesure en `percent` de même `id` s'affiche en jauge.
- Fonctions, facultatif : `group` (famille), `since` (dernier changement) et `detail` (ce qui explique l'état du moment). Sans `since`, Vigie se fie à ses relevés et l'écrit : « Au moins depuis ».
- Tâches, facultatif : `durationMs`, `counts` (`read`, `written`, `skipped`), `failedStep`, et `runs`, les 10 derniers passages au plus.
- `pages`, facultatif : où régler chaque rubrique (`clients`, `jobs`, `features`, `health`) dans l'espace d'exploitation. Le chemin seul, qui commence par `/` : l'adresse du site se règle dans Vigie, pour qu'une clé volée ne puisse mener nulle part ailleurs.
- `level` et `state: "failed"` créent un point à régler. Une fonction coupée ou une tâche suspendue n'en crée pas.

## Réponses

| Code | Sens                                                                 |
| ---- | -------------------------------------------------------------------- |
| 204  | Accepté                                                              |
| 401  | Clé inconnue ou révoquée                                             |
| 411  | En-tête `Content-Length` manquant                                    |
| 422  | Refusé, avec le champ en cause. Le dernier bon rapport reste affiché |
| 429  | Trop rapproché                                                       |

## Répondre à « Actualiser »

Facultatif. Le bouton de Vigie ne joint pas l'appli : c'est elle qui vient demander, par exemple toutes les 30 secondes.

```
GET https://<adresse de Vigie>/ingest/report
Authorization: Bearer <clé de l'appli>
```

La réponse est `{"send":true}` s'il faut envoyer un rapport tout de suite, `{"send":false}` sinon. Rien d'autre ne passe par là : Vigie ne peut donner aucun ordre.

## Côté appli

- Un échec d'envoi ne doit **jamais** gêner l'appli : délai court, erreur ignorée, pas de nouvelle tentative.
- Une variable d'environnement doit couper l'envoi.
- La clé vit dans les secrets du serveur.
- Les évolutions du format sont additives, et l'ordre de mise en ligne est libre : Vigie ignore un champ qu'elle ne connaît pas et le signale. Une nouvelle **valeur** d'un champ existant (état, unité) est refusée : là, commencer par Vigie.
