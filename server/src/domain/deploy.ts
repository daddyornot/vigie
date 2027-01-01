import { z } from 'zod';
import type { DeployInput } from '../../../shared/contract.ts';
import { text, whyOf } from './report.ts';

/** Les fenêtres de déploiement : la CI prévient, et le script du serveur lit ce qui a été annoncé. */

const MIN = 60_000;
export const DEFAULT_MINUTES = 30;
export const MAX_MINUTES = 60;
/** Au-delà, le script n'a plus de connexion à juger. */
export const READ_BACK = 31 * 24 * 60 * MIN;

export interface Opening {
  ref: string;
  label: string;
  link: string | null;
  minutes: number;
}

export interface DeployWindow {
  id: number;
  accessId: number;
  label: string;
  link: string | null;
  from: number;
  to: number;
}

/** Le numéro du déploiement, choisi par la CI : le même à l'ouverture et à la fermeture. */
const ref = z.string().regex(/^[\w.:/-]{1,80}$/, 'identifiant invalide');

// Un champ de trop n'empêche pas l'ouverture : une CI ne se corrige pas aussi vite que Vigie change.
const opening = z.object({
  id: ref,
  label: text(60),
  link: z
    .url({ protocol: /^https$/, error: 'adresse invalide' })
    .max(300, 'texte de plus de 300 caractères')
    .regex(/^[^\s|"<>\\]+$/, 'adresse invalide')
    .nullish(),
  minutes: z.number().int().min(1).nullish(),
});
const closing = z.object({ id: ref });

function read<T>(schema: z.ZodType<T>, raw: string): { ok: true; value: T } | { ok: false; why: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, why: 'Le message n’est pas du JSON valide.' };
  }
  const r = schema.safeParse(json);
  return r.success ? { ok: true, value: r.data } : { ok: false, why: whyOf(r.error.issues[0], 'message') };
}

export function parseOpening(raw: string): { ok: true; value: Opening } | { ok: false; why: string } {
  const r = read(opening, raw);
  if (!r.ok) return r;
  const { id, label, link, minutes } = r.value;
  // Une durée trop longue est ramenée au plafond : refuser priverait tout le déploiement de sa fenêtre.
  return {
    ok: true,
    value: { ref: id, label: line(label), link: link ?? null, minutes: Math.min(minutes ?? DEFAULT_MINUTES, MAX_MINUTES) },
  };
}

export const parseClosing = (raw: string) => read(closing, raw);

/** Sur une seule ligne, sans le séparateur lu par le script. */
// eslint-disable-next-line no-control-regex
const line = (t: string) => t.replace(/[\x00-\x1f\x7f|]+/g, ' ');

const print = z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/);
export const deployInput: z.ZodType<DeployInput> = z.strictObject({
  // Il est recopié dans la commande à coller dans la CI : ni guillemet, ni signe que le terminal comprendrait.
  name: text(40).regex(/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u),
  prints: z
    .array(print)
    .min(1)
    .max(5)
    .refine((l) => new Set(l).size === l.length),
});

const seconds = (ms: number) => (ms / 1000).toFixed(3);

/**
 * La réponse lue par le script, une ligne par clé et par fenêtre. Le numéro de la première ligne change si le sens change ;
 * un nouveau genre de ligne, lui, est ignoré par les anciens scripts. La dernière ligne prouve que rien n'a été coupé.
 */
export function deployLines(accesses: { id: number; prints: string[] }[], windows: DeployWindow[], now: number): string {
  return [
    `vigie-deploy|1|${seconds(now)}`,
    ...accesses.flatMap((a) => a.prints.map((p) => `cle|${a.id}|${p}`)),
    ...windows.map((w) => `fenetre|${w.accessId}|${w.id}|${seconds(w.from)}|${seconds(w.to)}|${w.label}|${w.link ?? ''}`),
    'fin',
    '',
  ].join('\n');
}
