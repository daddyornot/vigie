# Changements de Vigie

Pour qui met à jour son installation, personne ou agent. Du plus récent au plus ancien. « À faire » dit ce qui casse et ce qu'il faut faire, dans l'ordre ; s'il n'y a rien, c'est écrit.

Les deux compagnons ont leurs propres notes : [le script du serveur](clients/script/CHANGELOG.md) et [le starter Spring Boot](clients/spring-boot/CHANGELOG.md).

## Janvier 2027 : déploiements sans fausse alerte SSH

### À faire

1. Mettre Vigie à jour **avant** le script (`pnpm en-ligne`, ou la mise en ligne de GitHub). La base se met à jour seule.
2. Sur chaque serveur suivi, installer le script 1.1.0 avec la commande donnée par Vigie : fiche du serveur, **Santé**, **Script vigie**.
3. Si une CI se connecte en SSH au serveur, ouvrir la nouvelle rubrique **Déploiements** de ce serveur : elle dit quoi faire, étape par étape. Facultatif : sans cela, les alertes restent comme avant.
4. Vérifier : après un déploiement, la rubrique affiche « connexions reconnues », et aucune alerte n'est partie.

Rien ne casse : les anciens scripts restent acceptés. Rien à changer dans Cloudflare Access.

### Ce qui change

- [Déploiements](docs/deploiements.md) : la CI prévient Vigie, et la clé déclarée n'alerte pas pendant ce temps. La même clé hors d'un déploiement annoncé alerte toujours.
- Une alerte d'accès dit quelle clé, combien de fois et quand, puis quoi faire.
- Une alerte d'accès restée ouverte n'en cache plus une autre (avec le script 1.1.0).

## Janvier 2027 : écrans plus calmes et plus lisibles

### À faire

Rien. Mettre Vigie à jour suffit. Pour vérifier : passer du Journal aux Réglages, rien ne se superpose ni ne saute.

### Ce qui change

- D'un écran à l'autre, le nouveau remplace l'ancien d'un coup. Les deux ne se voient plus en double.
- Réglages : les notifications sont là dès l'ouverture, sans repousser la suite. Si elles ne se chargent pas, l'écran le dit.
- Accueil : le plus urgent au-dessus, l'état de chaque appli en gras, ses adresses en retrait.
- Page d'une appli : son état en haut, puis ses adresses à gauche et les raccourcis à droite.
- Longues listes, comme les tâches : chaque groupe a un bandeau et se replie. L'appareil retient ce choix. « À régler » reste ouvert.
- Journal : la date à gauche de chaque jour, et une alerte sur les pannes et les rapports refusés.

## Décembre 2026 : redémarrages et version du script

### À faire

1. Mettre Vigie à jour (`pnpm en-ligne`, ou la mise en ligne de GitHub). La base se met à jour seule.
2. Ensuite seulement, mettre à jour les scripts et les applis : une Vigie plus ancienne signalerait des champs qu'elle ne connaît pas.
3. Sur chaque serveur suivi, installer le script avec la commande donnée par Vigie : fiche du serveur, **Santé**, **Script vigie**. Elle n'apparaît qu'une fois la version publiée et lue, dans la journée.
4. Dans **Modifier**, écrire la marche à suivre avant un redémarrage. Facultatif.

Rien ne casse : les rapports des scripts et des applis déjà installés restent acceptés. À savoir :

- Un serveur qui attend un redémarrage envoie maintenant une notification, puis une par semaine. Avant, il ne le disait qu'à l'écran. Cela vaut aussi avec l'ancien script.
- Un ancien script, sans numéro, est dit « à mettre à jour » dès la première version publiée.
- Vigie lit une fois par jour la dernière version du script sur GitHub, seulement si un serveur est suivi. Rien n'y est envoyé.

### Ce qui change

- Redémarrage nécessaire : notification avec les paquets et ta marche à suivre, puis rappel chaque semaine.
- Redémarrage fait : Vigie attend que tout reparte (10 minutes, réglable), puis envoie un seul message : tout est reparti, ou ce qui bloque.
- Adresses internes, contrôlées depuis le serveur.
- Version du script : retard affiché, une notification par version, commande prête à coller.
