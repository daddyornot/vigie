# Versions du starter Spring Boot

La section d'une version devient sa note sur GitHub : Dependabot la montre dans sa proposition de mise à jour. Dire ce que l'appli y gagne, et ce qu'il faut y changer s'il y a lieu.

## 0.4.0

Rien à écrire pour en profiter : tout est trouvé dans l'appli.

- Actualiser : le bouton de Vigie demande un rapport tout de suite. L'appli vient voir toutes les 30 secondes ; Vigie ne l'appelle jamais, rien n'est à ouvrir sur le serveur.
- Réponses du site : pages en erreur et temps de réponse. Une alerte part à partir de 5 erreurs et 5 % des requêtes en 15 minutes.
- Connexions à la base : une alerte quand elles sont toutes prises et que des pages attendent.
- Mémoire de l'appli : ce que Java ne peut pas libérer, avec une alerte à 95 %. Vigie prévoit aussi quand elle sera pleine.
- Tâche ou batch qui échoue : le rapport part dans les 30 secondes, sans attendre les 5 minutes.
- Services externes : les appels ratés ou lents vus par l'appli. `vigie.services` donne un nom à ceux qui comptent.
- Où ça casse : la page telle qu'elle est écrite dans le code (`/clubs/{id}`) et le type de l'erreur, jamais son message. Pareil pour une tâche ou un batch.
- Activité suspecte : connexions refusées en série (mot de passe, code, clé, avec ou sans Spring Security), robot qui cherche une faille, affluence soudaine. Des nombres seulement.
- Tâches : un passage parti juste avant l'heure, à 09:59:59 pour 10:00, compte pour celui de 10:00. Il n'est plus annoncé en retard à tort.
- Travail en arrière-plan qui n'avance plus.
- Versions de Java et de Spring Boot : Vigie prévient avant la fin de leurs mises à jour de sécurité.
- Erreurs dans les journaux : leur nombre par jour, jamais leur texte.
- Démarrages : Vigie signale une appli qui redémarre 3 fois en 6 heures sans nouvelle version.
- `vigie.limits` change à partir de combien prévenir, et `vigie.logins` désigne une route de connexion au nom inhabituel.
- `vigie.hidden` accepte aussi les mesures. Un identifiant déjà caché, comme `disk`, cache maintenant aussi sa mesure.

Mettre Vigie à jour avant l'appli, sinon elle signale un champ qu'elle ne connaît pas (`startedAt`). Rien d'autre à changer.

## 0.3.0

- Pages : `vigie.pages.jobs: /exploitation/taches` (et `clients`, `features`, `health`) dit où régler chaque rubrique. Depuis un point à régler, Vigie mène alors directement à la bonne page. Ou `r.page(Page.JOBS, "…")` dans une classe `VigieReporter`.
- Descriptions : jusqu'à 600 caractères, au lieu d'être coupées à 200.

**Mettre Vigie à jour avant l'appli** : une Vigie plus ancienne refuse un rapport dont une description dépasse 200 caractères. Rien d'autre à changer.

## 0.2.0

- Santé : chaque contrôle envoie son temps de réponse, et le disque la place qui reste. Rien à écrire.
- Fonctions et contrôles : `description` dans `@VigieFeature` et `@VigieCheck`, et `group` pour ranger les fonctions par famille.
- Dans une classe `VigieReporter` : `r.feature("…").description("…").group("…").since(date)`, `r.check("…").description("…").fact("…", "…")` et `r.job("…").description("…")`.

Mettre Vigie à jour avant l'appli, sinon elle signale des champs qu'elle ne connaît pas. Rien d'autre à changer.

## 0.1.1

- Base de données injoignable : les batchs ne sont plus annoncés en retard à tort. Leur état est « inconnu » et Vigie dit que le rapport est incomplet.

Rien à changer dans l'appli.

## 0.1.0

Première version.

- Version de l'appli, contrôles de santé, disque et nombre de requêtes envoyés toutes les 5 minutes.
- Batchs Spring Batch et méthodes `@Scheduled` trouvés tout seuls.
- Données métier par annotation : `@VigieMetric`, `@VigieFeature`, `@VigieCheck`, `@VigieJob`.
- Listes et sauvegardes par une classe `VigieReporter`.
- Spring Boot 4.1 ou plus récent, Java 21 ou plus récent.
