# Le suivi, les preuves et le bilan du mois

## Avec une simple adresse

**Ajouter une appli**, coller l'adresse. Vigie l'ouvre, trouve son nom et la contrôle aussitôt, puis toutes les 5 minutes :

- **Disponibilité** : la page doit répondre `200`, directement.
- **Certificat** : sa date de fin, relue chaque jour. Vigie prévient quand son renouvellement automatique semble en panne : moins de 10 jours restants, ou moins d'un cinquième de sa durée s'il est très court.

Sans rapport, Vigie dit « Le site répond », jamais « Tout va bien » : elle ne voit pas l'intérieur.

La date du certificat reste inconnue, et n'est alors pas affichée, dans deux cas :

- le site est derrière Cloudflare, qui interdit à Vigie de lire son propre réseau (et renouvelle lui-même le certificat) ;
- le serveur n'accepte que TLS 1.3, où le certificat ne circule plus en clair.

## Comprendre et régler un problème

Sur la fiche d'un problème, **Comprendre et régler** ouvre un guide fait avec tes données :

- **Ce qui se passe**, depuis quand, et ce qui a changé juste avant : nouvelle version, redémarrage, fonction coupée, autre appli touchée au même moment. Ce sont des indices, pas des preuves.
- **Trouver la cause** : une question à la fois. Vigie répond elle-même quand elle le sait, et tu peux la corriger.
- **C'est réglé ?** : Vigie redemande des nouvelles et te le dit.
- **Ce qui a marché** : ta note revient la prochaine fois, avec les 5 dernières pour ce problème. Aucune donnée personnelle ni mot de passe dedans.

Vigie montre des commandes à copier. Elle n'en lance jamais aucune.

## Garder une preuve

Dans **Rappels**, **C'est fait** demande une précision facultative : « 4 minutes, rien de perdu ». La date et la note restent dans **Déjà fait**, même si le rappel est retiré. Utile pour montrer qu'on s'en occupe, par exemple lors d'un contrôle. Aucune donnée personnelle dans une note : Vigie refuse les adresses e-mail et les numéros de téléphone.

Les preuves partent avec l'appli si on la retire de Vigie. Garder alors une copie des bilans.

## Le bilan du mois

Sur la page d'une appli, **Bilan du mois** : disponibilité, coupures, sauvegardes, vérifications faites, mises à jour, fréquentation. À imprimer en PDF, ou à copier dans un message. Les cinq premiers jours du mois, il s'ouvre sur le mois précédent.

- Seul ce qui a été relevé est écrit. Une rubrique sans donnée n'apparaît pas.
- Le mois est compté en temps universel : une ou deux heures de décalage avec la France.
- Les coupures et le suivi des sauvegardes sont gardés 3 ans. Avant cette version, les coupures ne l'étaient que 90 jours, et les sauvegardes n'étaient pas suivies dans le temps.
