/** Clé d'une appli : 256 bits aléatoires. Seule son empreinte est gardée, la clé n'est montrée qu'une fois. */
const PREFIX = 'vigie_';
const SHAPE = /^vigie_[0-9a-f]{64}$/;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export const newKey = (): string => PREFIX + hex(crypto.getRandomValues(new Uint8Array(32)));

export const hashKey = async (key: string): Promise<string> =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))));

/** Écarte sans lire la base tout ce qui n'a pas la forme d'une clé. */
export function keyFrom(authorization: string | null | undefined): string | null {
  const key = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  return SHAPE.test(key) ? key : null;
}
