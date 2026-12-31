# Vigie

**Toutes tes applis, sur un seul écran.** Vigie te dit ce qui va, ce qui ne va pas, et te prévient quand il faut agir.

![L'accueil de Vigie : les points à régler, puis une carte par appli](docs/accueil.png)

- **Commencer tout de suite** : colle l'adresse de ton site, Vigie le surveille, certificat compris.
- **Voir** : pannes, sauvegardes, tâches planifiées, versions, chiffres clés.
- **Être prévenu** : sur ton téléphone, par Telegram ou ntfy, un message quand ça casse, un quand c'est réglé.
- **Aller au bon endroit** : un lien vers chaque site et son espace d'exploitation, et des rappels pour ce qui revient de temps en temps.
- **Rendre des comptes** : ce qui est fait garde sa date et ta note, et le bilan du mois est prêt à envoyer.
- **Rester tranquille** : Vigie n'entre jamais dans tes serveurs. Tes applis lui envoient, si tu veux, un petit rapport sans donnée personnelle.

Chacun installe la sienne, gratuitement, sur son compte Cloudflare.

## Essayer

Sans compte, avec des applis inventées. Il faut Node 26 ou plus récent, et [pnpm](https://pnpm.io/fr/installation).

```bash
git clone https://github.com/daddyornot/vigie.git
cd vigie
pnpm install
pnpm dev
```

Puis ouvre <http://localhost:4200>.

## Installer

```bash
pnpm en-ligne
```

Elle pose quelques questions et fait le reste. La même commande sert aux mises à jour. [Le détail](docs/installer.md)

## Brancher une appli

Dans Vigie, **Ajouter une appli**, puis colle son adresse. C'est tout : elle est surveillée de l'extérieur.

Pour suivre aussi l'intérieur (tâches, sauvegardes, versions), Vigie te donne deux lignes à mettre sur le serveur de l'appli :

```
VIGIE_URL=https://vigie.mondomaine.fr
VIGIE_KEY=vigie_…
```

- **Spring Boot** : ajoute [une dépendance](docs/spring-boot.md), et c'est tout. Santé, tâches, batchs et version partent seuls.
- **Serveur et sauvegardes** : [un petit script](docs/serveur.md), lancé toutes les 5 minutes. Vigie dit quand redémarrer, puis si tout est reparti.
- **Autre chose** : [un simple envoi](docs/rapport.md), toutes les 5 minutes.

## En savoir plus

- [Ce que Vigie voit avec une simple adresse, et le bilan du mois](docs/suivi.md)
- [Installer Vigie sur ton téléphone](docs/installer-appli.md)
- [Recevoir des notifications](docs/notifications.md)
- [En cas de problème](docs/incident.md)
- [Ce qui change, et quoi faire en mettant à jour](CHANGELOG.md)
- [Modifier le code de Vigie](docs/developper.md)

Licence [MIT](LICENSE).
