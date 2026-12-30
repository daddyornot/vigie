import { Refused, type Message, type Net, type Notifier } from './notifier.ts';

/**
 * Les notifications des navigateurs (Web Push, RFC 8030, 8291 et 8292). Le message est chiffré pour l'appareil : le service
 * de Google, d'Apple ou de Mozilla qui le transporte ne peut pas le lire.
 */
export interface Device {
  /** Adresse d'envoi. Qui la connaît sait joindre l'appareil : elle reste chiffrée dans la base. */
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Identifie Vigie auprès des services d'envoi : une paire de clés par installation. */
export interface Identity {
  publicKey: string;
  privateKey: string;
}

/** Contact demandé par les services d'envoi : le logiciel, jamais la personne ni l'adresse de son installation. */
const CONTACT = 'https://github.com/daddyornot/vigie';
/** Un jour : au-delà, une alerte n'apprend plus rien. */
const TTL = '86400';
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' } as const;

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
export const encode = (bytes: ArrayBuffer | Bytes): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
export const decode = (text: string): Bytes =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

function join(...parts: Bytes[]): Bytes {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

/** Une clé publique non compressée : 4, puis x et y. */
function jwk(publicKey: string, privateKey?: string): JsonWebKey {
  const point = decode(publicKey);
  return {
    kty: 'EC',
    crv: 'P-256',
    x: encode(point.slice(1, 33)),
    y: encode(point.slice(33, 65)),
    ...(privateKey ? { d: privateKey } : {}),
  };
}

export async function newIdentity(): Promise<Identity> {
  const pair = (await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify'])) as CryptoKeyPair;
  const publicKey = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  const { d } = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  if (!d) throw new Error('clé illisible');
  return { publicKey: encode(publicKey), privateKey: d };
}

async function derive(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** `own` et `salt` ne sont donnés que par le test, qui rejoue l'exemple de la norme. */
export async function encrypt(
  device: Device,
  text: string,
  own?: Identity,
  salt = crypto.getRandomValues(new Uint8Array(16)),
): Promise<Bytes> {
  const { publicKey, privateKey } = own ?? (await newIdentity());
  const [mine, theirs] = await Promise.all([
    crypto.subtle.importKey('jwk', jwk(publicKey, privateKey), EC, false, ['deriveBits']),
    crypto.subtle.importKey('jwk', jwk(device.p256dh), EC, false, []),
  ]);
  // Les types de Cloudflare écrivent « $public » ; le nom réel est bien « public ».
  const agreement = { name: 'ECDH', public: theirs } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0];
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agreement, mine, 256));
  const sender = decode(publicKey);
  const secret = await derive(shared, decode(device.auth), join(utf8('WebPush: info\0'), decode(device.p256dh), sender), 32);
  const [key, iv] = await Promise.all([
    derive(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16),
    derive(secret, salt, utf8('Content-Encoding: nonce\0'), 12),
  ]);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  // 2 marque la fin du dernier morceau : il n'y en a qu'un.
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, join(utf8(text), new Uint8Array([2])));
  return join(salt, new Uint8Array([0, 0, 16, 0, sender.length]), sender, new Uint8Array(body));
}

/** Prouve au service d'envoi que le message vient de l'installation à laquelle l'appareil s'est abonné. */
export async function authorization(identity: Identity, endpoint: string, now: number): Promise<string> {
  const part = (value: unknown) => encode(utf8(JSON.stringify(value)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: CONTACT };
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const key = await crypto.subtle.importKey('jwk', jwk(identity.publicKey, identity.privateKey), SIGN, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(text));
  return `vapid t=${text}.${encode(signature)}, k=${identity.publicKey}`;
}

export async function sendTo(device: Device, identity: Identity, message: Message, net: Net, now: number): Promise<void> {
  await net.post(device.endpoint, await encrypt(device, JSON.stringify(message)), {
    Authorization: await authorization(identity, device.endpoint, now),
    'Content-Type': 'application/octet-stream',
    'Content-Encoding': 'aes128gcm',
    TTL,
    Urgency: message.priority,
  });
}

/** L'appareil s'est désabonné, ou Vigie y a été retirée. */
const isGone = (e: unknown) => e instanceof Refused && (e.status === 404 || e.status === 410);

/** Tous les appareils ne font qu'un canal : il a réussi si l'un d'eux a reçu le message. */
export const pushChannel = (
  devices: readonly Device[],
  identity: Identity,
  net: Net,
  now: () => number,
  forget: (gone: Device[]) => Promise<void>,
): Notifier => ({
  name: 'les appareils installés',
  async send(message) {
    const results = await Promise.allSettled(devices.map((d) => sendTo(d, identity, message, net, now())));
    const gone = devices.filter((_, i) => {
      const r = results[i];
      return r?.status === 'rejected' && isGone(r.reason);
    });
    if (gone.length) await forget(gone);
    if (results.some((r) => r.status === 'fulfilled')) return;
    if (gone.length === devices.length) throw new Error('plus aucun appareil abonné, à réactiver dans Réglages');
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected' && !isGone(r.reason));
    throw failed?.reason instanceof Error ? failed.reason : new Error('erreur inconnue');
  },
});
