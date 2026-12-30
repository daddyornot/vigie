import { setting, type Provider } from './notifier.ts';

/** HEARTBEAT_URL : adresse à ouvrir à chaque passage réussi. Ce n'est pas un canal : il ne reçoit aucun message. */
export const heartbeat: Provider = {
  id: 'heartbeat',
  name: 'Signal de vie',
  help: 'Vigie ne peut pas annoncer sa propre panne. Crée une surveillance attendue toutes les 5 minutes sur un service extérieur, et colle son adresse : c’est lui qui te préviendra.',
  link: { url: 'https://healthchecks.io', label: 'Ouvrir healthchecks.io' },
  fields: [
    {
      name: 'HEARTBEAT_URL',
      label: 'Adresse à ouvrir',
      placeholder: 'https://hc-ping.com/…',
      valid: /^https:\/\/[^\s/]+\.[^\s]+$/,
      wrong: 'L’adresse doit commencer par https://',
    },
  ],
  channel(settings, net) {
    const url = setting(settings, 'HEARTBEAT_URL');
    return url ? { name: 'le signal de vie', send: () => net.get(url).then(() => undefined) } : null;
  },
};
