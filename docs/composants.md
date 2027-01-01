# Composants vivants

Un mouvement répond à un geste ou montre un changement réel. Rien ne bouge pour décorer, et le mouvement ne dit jamais plus que les mots à côté.

| Composant           | Ce qu'il montre                                                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app-eye`           | L'état général. Ouvert : il veille. Baissé : des points à régler. Grand ouvert : une panne. Fermé : Vigie ne sait pas.                                           |
| `app-disc` + `live` | L'âge du dernier rapport : l'anneau se vide en 15 minutes et se remplit à chaque nouveau. En pointillés : aucune nouvelle fiable.                                |
| `app-live-text`     | Un texte ou un nombre qui vient de changer. Rien ne bouge au premier affichage.                                                                                  |
| `app-fold`          | Un contenu qui se déplie. Fermé, il est hors de portée du clavier.                                                                                               |
| `app-action-button` | Une action, du clic au résultat : cercle qui tourne, coche verte ou croix rouge, avec les mots. L'état vient d'une `Action` ou d'un `Reload` (`core/action.ts`). |
| `app-env-tag`       | L'environnement, avec une icône et le mot. Le staging se reconnaît partout pareil : contour en pointillés, fond à peine teinté, pastille en creux.               |
| `app-news-strip`    | Ce qui a changé depuis la dernière actualisation. Il dit « n'est plus signalé », jamais « réglé ». Une seule fois, dans `app.html`.                              |
| Classe `glide`      | Sur un groupe d'onglets : le fond glisse vers l'élément `.on`.                                                                                                   |

## Règles

- Styles dans `web/src/styles/motion.css`. Durées : `--fast` pour un geste, `--calm` pour un changement.
- Toute action qui prend du temps passe par `app-action-button`. L'écran garde aussi son message en cas d'échec : le bouton, lui, redevient prêt.
- Si l'appareil demande moins de mouvement, tout s'arrête et rien ne manque.

## D'un écran à l'autre

Un élément se transforme en un autre : la carte devient la page de l'appli. `core/transitions.ts` dit qui devient quoi, `styles/transitions.css` dit comment.

- Pour un nouveau trajet : un cas dans `moveOf`, puis les éléments de départ et d'arrivée dans `onNavigation`.
- Entre écrans du menu, onglets et fiches : le nouveau contenu remplace l'ancien d'un coup et glisse de quelques pixels, sans `::view-transition`. Deux écrans différents fondus l'un dans l'autre se voient en double, comme un éclair.
- Pour remplacer des données : `morph(document, 'swap', …)`, en gardant les anciennes affichées jusqu'à l'arrivée des nouvelles. Jamais d'écran vide entre les deux.
- Ce qui a déjà été reçu reste dans `core/kept.ts` : revenir sur un écran ne le recharge pas sous les yeux.
- La position de la page est retrouvée par `core/scroll.ts`, avant la première image du passage.

## Ce qui se lit d'abord

Quatre niveaux de texte, du plus grand au plus petit. Un titre n'est jamais plus petit que ce qu'il coiffe.

| Niveau        | Style                                                        |
| ------------- | ------------------------------------------------------------ |
| L'écran       | `h1`                                                         |
| Une partie    | classe `part`                                                |
| Une ligne     | `strong`                                                     |
| Une précision | `small`, et la classe `group` pour nommer un groupe de liste |

- Le gras dit l'état ou le nom, pas les boutons. Un raccourci qui accompagne des données prend la classe `quiet`.
- Le plus urgent se place au-dessus, jamais à côté.

## Couleurs sombres

Chaque teinte donne sa couleur (`--h`, `--tone`) dans `tokens.css`, et les surfaces s'en déduisent. Plus une surface est au premier plan, plus elle est claire : fond, `--quiet`, `--surface`, `--button`, `--selected`. Prends la suivante plutôt qu'une nouvelle couleur.
