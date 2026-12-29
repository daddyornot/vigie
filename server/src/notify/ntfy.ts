import { required, setting, type Provider } from './notifier.ts';

const PRIORITY = { high: 5, normal: 3, low: 2 } as const;

/** NTFY_URL : adresse du sujet, par exemple https://ntfy.exemple.fr/vigie. NTFY_TOKEN : si le sujet est protégé. */
export const ntfy: Provider = (settings, post) => {
  if (!setting(settings, 'NTFY_URL') && !setting(settings, 'NTFY_TOKEN')) return null;
  return {
    name: 'ntfy',
    async send({ title, body, priority }) {
      const [, server, topic] = /^(https:\/\/.+)\/([\w-]+)\/?$/.exec(required(settings, 'NTFY_URL')) ?? [];
      if (!server) throw new Error('NTFY_URL doit être de la forme https://serveur/sujet');
      const token = setting(settings, 'NTFY_TOKEN');
      // En JSON à la racine : les en-têtes de l'autre forme n'acceptent pas les accents.
      await post(server, { topic, title, message: body, priority: PRIORITY[priority] }, token ? { Authorization: `Bearer ${token}` } : {});
    },
  };
};
