import { required, setting, type Provider } from './notifier.ts';

const PRIORITY = { high: 5, normal: 3, low: 2 } as const;
const ADDRESS = /^(https:\/\/.+)\/([\w-]+)\/?$/;

/** NTFY_URL : adresse du sujet, par exemple https://ntfy.exemple.fr/vigie. NTFY_TOKEN : si le sujet est protégé. */
export const ntfy: Provider = {
  id: 'ntfy',
  name: 'ntfy',
  help: 'Dans l’application ntfy, abonne-toi à un sujet, puis colle son adresse ici. Sans jeton, choisis un nom impossible à deviner : qui le connaît lit tes messages.',
  link: { url: 'https://ntfy.sh', label: 'Découvrir ntfy' },
  fields: [
    {
      name: 'NTFY_URL',
      label: 'Adresse du sujet',
      placeholder: 'https://ntfy.sh/mon-sujet',
      valid: ADDRESS,
      wrong: 'L’adresse doit ressembler à https://serveur/sujet',
    },
    {
      name: 'NTFY_TOKEN',
      label: 'Jeton (facultatif)',
      placeholder: 'tk_…',
      optional: true,
      valid: /^[\w-]+$/,
      wrong: 'Ce jeton est mal copié.',
    },
  ],
  channel(settings, net) {
    if (!setting(settings, 'NTFY_URL') && !setting(settings, 'NTFY_TOKEN')) return null;
    return {
      name: 'ntfy',
      async send({ title, body, priority }) {
        const [, server, topic] = ADDRESS.exec(required(settings, 'NTFY_URL')) ?? [];
        if (!server) throw new Error('NTFY_URL doit être de la forme https://serveur/sujet');
        const token = setting(settings, 'NTFY_TOKEN');
        // En JSON à la racine : les en-têtes de l'autre forme n'acceptent pas les accents.
        await net.post(
          server,
          { topic, title, message: body, priority: PRIORITY[priority] },
          token ? { Authorization: `Bearer ${token}` } : {},
        );
      },
    };
  },
};
