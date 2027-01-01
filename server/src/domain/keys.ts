/** Clé d'une appli : 256 bits aléatoires. Seule son empreinte est gardée, la clé n'est montrée qu'une fois. */
const PREFIX = 'vigie_';
const SHAPE = /^vigie_[0-9a-f]{64}$/;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export const newKey = (): string => PREFIX + hex(crypto.getRandomValues(new Uint8Array(32)));

export const hashKey = async (key: string): Promise<string> =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))));

/** Le jeton d'un déploiement. Sa forme diffère : il ne peut servir ni à envoyer un rapport, ni l'inverse. */
const TOKEN = /^vigie_deploy_[0-9a-f]{64}$/;
export const newToken = (): string => newKey().replace(PREFIX, `${PREFIX}deploy_`);

const bearer = (authorization: string | null | undefined) => (authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '');

/** Écarte sans lire la base tout ce qui n'a pas la forme d'une clé. */
export function keyFrom(authorization: string | null | undefined): string | null {
  const key = bearer(authorization);
  return SHAPE.test(key) ? key : null;
}

export function tokenFrom(authorization: string | null | undefined): string | null {
  const token = bearer(authorization);
  return TOKEN.test(token) ? token : null;
}
