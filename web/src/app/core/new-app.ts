import { COLORS, ICONS, type AppView, type Color, type Env, type IconName } from '@contract';

/** Une couleur et une icône libres, pour ne rien avoir à choisir. */
export function lookFor(apps: AppView[]): { color: Color; icon: IconName } {
  return {
    color: COLORS.find((c) => !apps.some((a) => a.color === c)) ?? COLORS[0],
    icon: ICONS.find((i) => !apps.some((a) => a.icon === i)) ?? ICONS[0],
  };
}

/** L'adresse telle qu'on la dicte : « monsite.fr » suffit. `null` si ce n'est pas une adresse sûre. */
export function addressOf(typed: string): string | null {
  const text = typed.trim();
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  if (/\s/.test(text) || !URL.canParse(full)) return null;
  const url = new URL(full);
  return url.protocol === 'https:' && url.hostname.includes('.') && !url.username ? url.href : null;
}

/** Une adresse de staging se reconnaît le plus souvent à son nom. */
export const envOf = (url: string): Env =>
  /(?:^|[.-])(?:staging|preprod|recette)(?:[.-]|$)/.test(new URL(url).hostname) ? 'staging' : 'production';
