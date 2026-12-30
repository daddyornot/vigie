/**
 * Lit les dates du certificat d'un site. Ni `fetch` ni Cloudflare ne les donnent : on ouvre une connexion TLS 1.2, où le
 * serveur montre son certificat en clair, et on s'arrête là. Rien n'est vérifié ni envoyé d'autre que le nom du site.
 */
export interface Validity {
  from: number;
  to: number;
}

/** Une connexion simple, sans chiffrement : c'est ce module qui parle TLS. */
export interface Wire {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close: () => Promise<void>;
}
export type Dial = (host: string) => Wire;
/** `null` si le certificat n'a pas pu être lu. */
export type ReadCertificate = (host: string) => Promise<Validity | null>;

const TIMEOUT = 5_000;
/** Une chaîne de certificats pèse quelques Ko. Au-delà, on n'écoute plus. */
const MAX_BYTES = 64 * 1024;

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const sized = (bytes: number[]) => [...u16(bytes.length), ...bytes];

/** Les suites courantes de TLS 1.2, ECDSA et RSA. */
const SUITES = [0xc02b, 0xc02f, 0xc02c, 0xc030, 0xcca9, 0xcca8, 0xc009, 0xc013, 0xc00a, 0xc014, 0x009c, 0x009d, 0x002f, 0x0035];
const CURVES = [0x001d, 0x0017, 0x0018];
const SIGNATURES = [0x0403, 0x0503, 0x0603, 0x0804, 0x0805, 0x0806, 0x0401, 0x0501, 0x0601, 0x0201];

export function clientHello(host: string): Uint8Array<ArrayBuffer> {
  const name = [...new TextEncoder().encode(host)];
  const extension = (type: number, body: number[]) => [...u16(type), ...sized(body)];
  const body = [
    ...[3, 3],
    ...crypto.getRandomValues(new Uint8Array(32)),
    0,
    ...sized(SUITES.flatMap(u16)),
    ...[1, 0],
    ...sized([
      ...extension(0, sized([0, ...sized(name)])),
      ...extension(10, sized(CURVES.flatMap(u16))),
      ...extension(11, [1, 0]),
      ...extension(13, sized(SIGNATURES.flatMap(u16))),
    ]),
  ];
  return new Uint8Array([22, 3, 1, ...sized([1, 0, ...sized(body)])]);
}

interface Der {
  tag: number;
  start: number;
  end: number;
}

function der(bytes: Uint8Array, at: number): Der {
  const tag = bytes[at];
  let size = bytes[at + 1];
  let start = at + 2;
  if (tag === undefined || size === undefined) throw new Error('Certificat coupé');
  if (size & 0x80) {
    const count = size & 0x7f;
    if (count > 3) throw new Error('Certificat illisible');
    size = 0;
    for (let i = 0; i < count; i++) size = size * 256 + (bytes[start++] ?? 0);
  }
  const end = start + size;
  if (end > bytes.length) throw new Error('Certificat coupé');
  return { tag, start, end };
}

/** « 261224120000Z », ou avec quatre chiffres d'année après 2049. */
function date(bytes: Uint8Array, { tag, start, end }: Der): number {
  const text = new TextDecoder().decode(bytes.subarray(start, end));
  const full = tag === 0x18 ? text : `${Number(text.slice(0, 2)) < 50 ? '20' : '19'}${text}`;
  const at = Date.parse(full.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
  if (Number.isNaN(at)) throw new Error('Date de certificat illisible');
  return at;
}

/** Les deux dates d'un certificat X.509 : version, numéro, algorithme, émetteur, puis validité. */
export function validityOf(bytes: Uint8Array): Validity {
  let field = der(bytes, der(bytes, der(bytes, 0).start).start);
  if (field.tag === 0xa0) field = der(bytes, field.end);
  for (let i = 0; i < 3; i++) field = der(bytes, field.end);
  const from = der(bytes, field.start);
  return { from: date(bytes, from), to: date(bytes, der(bytes, from.end)) };
}

/** Le premier certificat reçu, celui du site. `undefined` : il faut lire la suite. `null` : il ne viendra pas. */
export function certificateIn(bytes: Uint8Array): Uint8Array | null | undefined {
  const shake: number[] = [];
  for (let at = 0; at + 5 <= bytes.length;) {
    const size = ((bytes[at + 3] ?? 0) << 8) | (bytes[at + 4] ?? 0);
    // Autre chose qu'une poignée de main : une alerte, ou un serveur qui ne parle pas TLS.
    if (bytes[at] !== 22) return null;
    if (at + 5 + size > bytes.length) break;
    for (const b of bytes.subarray(at + 5, at + 5 + size)) shake.push(b);
    at += 5 + size;
  }
  const u24 = (at: number) => ((shake[at] ?? 0) << 16) | ((shake[at + 1] ?? 0) << 8) | (shake[at + 2] ?? 0);
  for (let at = 0; at + 4 <= shake.length;) {
    const size = u24(at + 1);
    if (at + 4 + size > shake.length) return undefined;
    if (shake[at] === 11) return size < 6 ? null : new Uint8Array(shake.slice(at + 10, at + 10 + u24(at + 7)));
    at += 4 + size;
  }
  return undefined;
}

export const certificateReader =
  (dial: Dial): ReadCertificate =>
  async (host) => {
    let wire: Wire | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      wire = dial(host);
      const { readable, writable } = wire;
      const read = async (): Promise<Validity | null> => {
        await writable.getWriter().write(clientHello(host));
        const reader = readable.getReader();
        let bytes = new Uint8Array();
        while (bytes.length < MAX_BYTES) {
          const { value } = await reader.read();
          if (!value) return null;
          const next = new Uint8Array(bytes.length + value.length);
          next.set(bytes);
          next.set(value, bytes.length);
          bytes = next;
          const found = certificateIn(bytes);
          if (found !== undefined) return found && validityOf(found);
        }
        return null;
      };
      const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), TIMEOUT)));
      const reading = read();
      // Après le délai, la fermeture fait échouer la lecture en cours : ce n'est plus une erreur.
      reading.catch(() => null);
      return await Promise.race([reading, late]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      await wire?.close().catch(() => undefined);
    }
  };
