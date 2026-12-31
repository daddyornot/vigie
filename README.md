# Installer le script « vigie »

Dernière version : **1.0.0**. [Ce qui change](https://github.com/daddyornot/vigie/releases/tag/vigie-script-1.0.0), et [le guide](https://github.com/daddyornot/vigie/blob/main/docs/serveur.md).

La même commande sert à installer et à mettre à jour. Rien ne s'installe si le contrôle échoue.

```bash
curl -fsSL https://github.com/daddyornot/vigie/releases/download/vigie-script-1.0.0/vigie -o vigie-1.0.0 && echo "73777d897ed0a425d03fdec6e07348a3436cade1a840c0a5ccd1915ef9e86678  vigie-1.0.0" | sha256sum -c - && sudo install -m 755 vigie-1.0.0 /usr/local/bin/vigie && rm vigie-1.0.0
```

Cette page est écrite par la publication du script.
