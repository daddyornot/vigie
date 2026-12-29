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

/** Les réglages du serveur, tels quels : chaque fournisseur y lit les siens. */
export type Settings = Readonly<Record<string, unknown>>;

export type Post = (url: string, body: unknown, headers?: Record<string, string>) => Promise<void>;

/** Fabrique un canal, ou rend `null` si aucun de ses réglages n'est présent. */
export type Provider = (settings: Settings, post: Post) => Notifier | null;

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
