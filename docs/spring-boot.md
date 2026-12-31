# Brancher une appli Spring Boot

Le starter envoie le rapport toutes les 5 minutes. Il demande Spring Boot 4.1 ou plus récent et Java 21 ou plus récent.

## 1. La dépendance

```xml
<dependency>
    <groupId>io.github.daddyornot</groupId>
    <artifactId>vigie-spring-boot-starter</artifactId>
    <version>0.4.0</version>
</dependency>
```

## 2. La clé

Dans Vigie, **Ajouter une appli** donne deux lignes. Les mettre dans les variables d'environnement du serveur de l'appli :

```
VIGIE_URL=https://vigie.mondomaine.fr
VIGIE_KEY=vigie_…
```

Sans `VIGIE_KEY`, rien n'est envoyé : l'appli tourne normalement sur ton poste. Avec Docker Compose, ne pas oublier de les transmettre au conteneur (`environment`).

**C'est fini.** Partent tout seuls :

- la version de l'appli ;
- les contrôles de santé d'Actuator avec leur temps de réponse, et le disque suivi dans le temps ;
- le nombre de requêtes reçues ;
- depuis la version 0.4.0 : les pages en erreur et le temps de réponse, les connexions à la base, la mémoire de l'appli, le nombre d'erreurs dans les journaux et l'heure du démarrage ;
- chaque batch Spring Batch : dernier passage, durée, éléments lus, écrits et ignorés, étape en échec, 5 derniers passages ;
- chaque méthode `@Scheduled` qui passe au plus une fois par minute.

Une méthode `@Scheduled` qui porte le nom d'un batch (`scheduleOrderCleanupJob` pour `orderCleanupJob`) lui donne ses horaires : Vigie sait alors signaler un batch qui ne passe plus.

| Alerte               | Quand                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------- |
| Réponses du site     | au moins 5 erreurs et 5 % des requêtes en 15 minutes                                      |
| Connexions à la base | toutes prises et des pages qui attendent, ou des demandes abandonnées                     |
| Mémoire de l'appli   | 85 % à surveiller, 95 % à régler, après un grand nettoyage de Java                        |
| Redémarrages         | 3 en 6 heures, sans nouvelle version                                                      |
| Services externes    | au moins 3 échecs et 20 % des appels en 15 minutes ; 5 secondes en moyenne : à surveiller |
| Connexions refusées  | 30 en 15 minutes : mot de passe, code ou clé                                              |
| Robot                | 300 demandes refusées en 15 minutes, et la moitié des requêtes : à surveiller             |
| Affluence soudaine   | 1000 requêtes en 15 minutes, et 5 fois plus que le maximum de la veille : à surveiller    |
| Arrière-plan         | tout est occupé et rien ne se termine depuis 15 minutes                                   |
| Java et Spring Boot  | 90 jours avant la fin des mises à jour : à surveiller. Ensuite, à régler                  |

Une erreur est située par la page telle qu'elle est écrite dans le code (`/clubs/{id}`) et par son type (`IllegalStateException`). Son message n'est jamais envoyé : il peut citer une personne. De même, une attaque est comptée, sans nom ni adresse.

Le nombre prévu ne convient pas ? Il se change dans les [réglages](#réglages-facultatifs), sans attendre une nouvelle version.

Les erreurs du jour repartent de zéro quand l'appli redémarre. La mémoire n'apparaît qu'après le premier grand nettoyage : cela peut prendre des heures. Requêtes, connexions et journaux demandent Actuator.

**Actualiser** dans Vigie demande un rapport tout de suite. L'appli vient voir toutes les 30 secondes si on le lui demande : Vigie ne l'appelle jamais, et ne peut rien lui demander d'autre.

## 3. Les données métier : une annotation

Sur une méthode sans paramètre de n'importe quel composant Spring, repository compris :

```java
interface ClubJpaRepository extends JpaRepository<ClubEntity, UUID> {

    @Override
    @VigieMetric("Clubs")
    long count();
}
```

| Annotation                  | La méthode rend | Dans Vigie                                                          |
| --------------------------- | --------------- | ------------------------------------------------------------------- |
| `@VigieMetric("Clubs")`     | un nombre       | un chiffre suivi dans le temps                                      |
| `@VigieFeature("Tournois")` | vrai ou faux    | une fonction active ou coupée                                       |
| `@VigieCheck("Paiements")`  | vrai ou faux    | un contrôle ; une exception vaut non                                |
| `@VigieJob("Nettoyage")`    | peu importe     | le nom d'une tâche, à côté de `@Scheduled` ou d'un `@Bean` de batch |

Sans `@VigieJob`, le nom est tiré du code : `ExpiredAccessPurgeJob.run` devient « Expired access purge ».

`@VigieFeature` et `@VigieCheck` acceptent une phrase affichée dans Vigie, et les fonctions une famille :

```java
@VigieFeature(value = "Codes promo", description = "Le champ « code » dans le panier.", group = "Paiements")
```

L'historique est rangé sous « Classe.methode ». Avant de renommer une méthode, fixer l'ancien nom : `@VigieMetric(value = "Clubs", id = "ClubJpaRepository.count")`.

## 4. Les listes : une classe, si besoin

Pour ce qui se parcourt (fonctions en base, clients) ou pour les sauvegardes :

```java
@Component
class MonVigie implements VigieReporter {

    @Override
    public void report(VigieReport r) {
        flags.list().forEach(f -> r.feature(f.key(), f.label(), f.enabled()));
        r.backup(lastBackup, Duration.ofHours(26), true);
    }
}
```

Une fonction ou un contrôle donné par cette classe se complète ensuite : `r.feature(f.key()).description("…").group("…").since(f.updatedAt())`, ou `r.check("colis").description("…").fact("Expédiés aujourd'hui", "12")`.

`r.job("orderCleanupJob")` complète un batch déjà trouvé : `.label("...")`, `.description("...")`, `.cron("...")`, ou `.suspended("...")`. **Un batch suspendu à la main doit être dit suspendu**, sinon Vigie le signale en retard.

Ce que dit cette classe l'emporte sur les annotations, qui l'emportent sur ce qui est deviné.

Sauvegarde lancée par le cron du serveur : [une ligne suffit](serveur.md), sans code.

## Réglages facultatifs

Dans `application.yaml` :

```yaml
vigie:
  hidden: [mail, ExpiredAccessPurgeJob.run] # tâches, contrôles ou mesures à ne pas envoyer
  checks:
    stripe: Paiements # renomme un contrôle Actuator
  jobs:
    orderCleanupJob: Nettoyage des commandes # renomme une tâche sans toucher au code
  services: # services externes à nommer, par nom de domaine
    api.stripe.com: Paiements
  limits: # à partir de combien prévenir, sur 15 minutes. Voici les nombres prévus
    errors: 5 # pages en erreur
    service-errors: 3 # appels ratés vers un service externe
    logins: 30 # connexions refusées
    refused: 300 # demandes refusées
    crowd: 1000 # requêtes, pour une affluence soudaine
  logins: [/api/entree] # une route de connexion au nom inhabituel
  pages: # où régler chaque rubrique : clients, jobs, features, health
    jobs: /exploitation/taches
```

`services`, à partir de la version 0.4.0 : les domaines qui n'y sont pas sont comptés ensemble, sans être nommés, car un domaine peut désigner une personne. Seuls les appels faits par le `RestClient` ou le `WebClient` de Spring sont vus, pas ceux d'une bibliothèque qui a son propre client.

`logins`, à partir de la version 0.4.0 : à remplir seulement si la route ne contient ni `auth`, ni `login`, ni `signin`, ni `connexion`, ni `passkey`. Vigie y compte les refus (401, 403, 429…), jamais qui ni d'où. Si la connexion répond « 200 » même quand le code est faux, l'appli peut les compter elle-même :

```java
Metrics.counter("vigie.logins.refused").increment();
```

`pages` : le chemin seul. L'adresse de l'espace d'exploitation se règle dans Vigie, à **Modifier**, « Autres adresses ». Disponible à partir de la version 0.3.0.

## Ce qu'il faut savoir

- **Aucune donnée personnelle.** Le starter n'envoie ni message d'erreur, ni détail d'Actuator, ni paramètre de batch. Un texte qui ressemble à un e-mail ou à un téléphone est bloqué, **mais pas un nom de personne**.
- Si une classe ou une annotation échoue, le reste part quand même et Vigie affiche « Rapport incomplet ». Le nom de la partie en cause est donné ; l'erreur est dans les journaux de l'appli.
- Spring oublie le dernier passage d'une méthode `@Scheduled` au redémarrage : elle s'affiche « Sans nouvelles » jusqu'au passage suivant. Si la méthode attrape elle-même ses erreurs, elle paraît réussie. Les batchs n'ont aucun de ces deux défauts.
- Un batch encore « en cours » mais commencé avant le démarrage de l'appli est donné en échec : un arrêt l'a interrompu.
- L'envoi a son propre fil et des délais courts. Un problème est écrit une seule fois dans les journaux, à la recherche de « Vigie ».
