import type { ChannelField, ChannelSetup } from '../../../shared/contract.ts';

export interface Message {
  title: string;
  body: string;
  /** `high` doit réveiller, `low` n'a pas à sonner. */
  priority: 'high' | 'normal' | 'low';
}

/** Un canal prêt à l'emploi. `send` échoue par une exception, dont le texte ne contient jamais de secret. */
export interface Notifier {
  readonly name: string;
  send(message: Message): Promise<void>;
}

/** Des réglages, tels quels : chaque fournisseur y lit les siens. */
export type Settings = Readonly<Record<string, unknown>>;

/** Les appels vers l'extérieur. Leurs erreurs ne citent jamais l'adresse, qui peut contenir un jeton. */
export interface Net {
  /** En JSON, sauf des octets, envoyés tels quels. */
  post(url: string, body: unknown, headers?: Record<string, string>): Promise<void>;
  /** Rend le texte de la réponse. */
  get(url: string): Promise<string>;
}

/** Le service a répondu non. */
export class Refused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`réponse ${status}`);
    this.status = status;
  }
}

/** Un fournisseur dit ce qu'il faut saisir et comment envoyer. L'écran et l'enregistrement sont communs. */
export interface Provider extends Pick<ChannelSetup, 'id' | 'name' | 'help' | 'link'> {
  fields: readonly (ChannelField & { valid: RegExp; wrong: string })[];
  /** Fabrique le canal, ou rend `null` si aucun de ses réglages n'est présent. */
  channel(settings: Settings, net: Net): Notifier | null;
  /** Trouve tout seul le reste des réglages, ou rend l'adresse à ouvrir pour finir. */
  pair?(settings: Settings, net: Net): Promise<{ found: Record<string, string> } | { open: string }>;
}

export function setting(settings: Settings, name: string): string {
  const value = settings[name];
  return typeof value === 'string' ? value.trim() : '';
}

/** Un réglage oublié se voit à l'envoi d'essai, au lieu de faire disparaître le canal sans rien dire. */
export function required(settings: Settings, name: string): string {
  const value = setting(settings, name);
  if (!value) throw new Error(`réglage ${name} manquant`);
  return value;
}
