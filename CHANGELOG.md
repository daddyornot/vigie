# Changements de Vigie

Pour qui met à jour son installation, personne ou agent. Du plus récent au plus ancien. « À faire » dit ce qui casse et ce qu'il faut faire, dans l'ordre ; s'il n'y a rien, c'est écrit.

Les deux compagnons ont leurs propres notes : [le script du serveur](clients/script/CHANGELOG.md) et [le starter Spring Boot](clients/spring-boot/CHANGELOG.md).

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
