import { z } from 'zod';
import type { Report } from '../../../shared/contract.ts';

/**
 * Le tableau de bord ne doit recevoir aucune donnée personnelle. Deux garde-fous :
 * les champs inconnus sont retirés avant tout enregistrement, et un texte qui ressemble à une adresse e-mail ou à un
 * téléphone fait refuser le rapport.
 * Ils rattrapent une étourderie, pas une fuite volontaire : c'est à l'appli de ne rien envoyer de personnel.
 */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(?:\+33|\b0)\s?[1-9](?:[\s.-]?\d{2}){4}\b/;

export const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1, 'texte vide')
    .max(max, `texte de plus de ${max} caractères`)
    .refine((t) => !EMAIL.test(t), 'ressemble à une adresse e-mail')
    .refine((t) => !PHONE.test(t), 'ressemble à un numéro de téléphone');
const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,79}$/, 'identifiant invalide');
const packageName = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9.+:~_-]{0,78}$/, 'nom de paquet invalide');
const date = z.iso.datetime({ offset: true, error: 'date attendue avec son fuseau, par exemple 2026-12-24T08:00:00Z' });
/** Un chemin, jamais un site : « //ailleurs » en serait un. */
const page = z.string().regex(/^\/(?!\/)[\w\-.~/?=&#]{0,199}$/, 'chemin invalide');
const level = z.enum(['ok', 'warn', 'bad']);
const version = z.string().regex(/^\d{1,4}(\.[\w-]{1,20}){0,4}$/, 'version invalide');
const count = z.number().int().min(0).max(1_000_000_000);
export const duration = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const signal = z.strictObject({ active: z.boolean(), since: date.optional() });
const facts = z.array(z.strictObject({ label: text(40), value: text(80) })).max(12);

/** Deux éléments d'une même liste ne peuvent pas porter le même identifiant : l'écran les confondrait. */
const listOf = <T extends z.ZodType<{ id: string }>>(item: T, max: number) =>
  z
    .array(item)
    .max(max)
    .refine((l) => new Set(l.map((x) => x.id)).size === l.length, 'identifiant en double');

const reportSchema = z.strictObject({
  v: z.literal(1),
  version: text(40),
  startedAt: date.optional(),
  runtime: z.strictObject({ java: version, springBoot: version, starter: version }).partial().optional(),
  server: z
    .strictObject({
      script: version,
      expected: count,
      kernel: z.strictObject({ running: text(80), next: text(80).nullable().optional(), spare: text(80).nullable().optional() }),
      bootDisk: z.number().min(0).max(100),
      deploy: signal,
      maintenance: signal,
      installing: z.boolean(),
      needs: z.strictObject({
        since: date.optional(),
        packages: z.array(packageName).max(20).optional(),
        security: z.boolean().optional(),
      }),
    })
    .partial()
    .optional(),
  checks: listOf(
    z.strictObject({
      id,
      label: text(60),
      level,
      value: text(120),
      description: text(600).optional(),
      ms: duration.optional(),
      facts: facts.optional(),
    }),
    40,
  ).optional(),
  backup: z
    .strictObject({
      lastAt: date.nullable(),
      maxAgeHours: z
        .number()
        .positive()
        .max(24 * 31),
      remoteOk: z.boolean(),
      sizeBytes: z.number().int().min(0).optional(),
      restoreTestedAt: date.optional(),
      restoreOk: z.boolean().optional(),
    })
    .optional(),
  jobs: listOf(
    z.strictObject({
      id,
      label: text(80),
      state: z.enum(['ok', 'failed', 'running', 'never', 'suspended', 'unknown']),
      detail: text(200).optional(),
      description: text(600).optional(),
      lastAt: date.optional(),
      nextAt: date.optional(),
      durationMs: duration.optional(),
      counts: z.strictObject({ read: count, written: count, skipped: count }).optional(),
      failedStep: text(100).optional(),
      runs: z
        .array(z.strictObject({ at: date, state: z.enum(['ok', 'failed', 'running']), durationMs: duration.optional() }))
        .max(10)
        .optional(),
    }),
    100,
  ).optional(),
  features: listOf(
    z.strictObject({
      id,
      label: text(80),
      state: z.enum(['on', 'pilot', 'off']),
      detail: text(200).optional(),
      description: text(600).optional(),
      group: text(40).optional(),
      since: date.optional(),
    }),
    100,
  ).optional(),
  clients: z
    .strictObject({
      label: text(30),
      items: listOf(
        z.strictObject({
          id,
          name: text(80),
          status: z.strictObject({ label: text(40), level }),
          note: text(240).optional(),
          gauges: z
            .array(z.strictObject({ label: text(40), used: count, max: count }))
            .max(6)
            .optional(),
          facts: facts.optional(),
        }),
        300,
      ),
    })
    .optional(),
  metrics: listOf(
    z.strictObject({
      id,
      label: text(60),
      value: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
      unit: z.enum(['count', 'percent', 'bytes']),
    }),
    40,
  ).optional(),
  activity: z.strictObject({ label: text(30), count }).optional(),
  pages: z.strictObject({ clients: page, jobs: page, features: page, health: page }).partial().optional(),
}) satisfies z.ZodType<Report>;

export type Parsed = { ok: true; report: Report; ignored: string[] } | { ok: false; why: string };

/**
 * Retire les champs non prévus, pour qu'une appli mise à jour avant Vigie continue d'être suivie. Rend leur nom, sans la
 * position dans les listes ni la valeur. Un nom qui n'a pas la forme d'un champ n'est pas recopié : il pourrait être une donnée.
 */
function dropUnknown(json: unknown, issues: z.core.$ZodIssue[]): string[] {
  const names = new Set<string>();
  for (const issue of issues) {
    if (issue.code !== 'unrecognized_keys') continue;
    const parent = issue.path.reduce<unknown>((o, k) => (o as Record<PropertyKey, unknown>)[k], json) as Record<string, unknown>;
    const where = issue.path.filter((k) => typeof k === 'string');
    for (const key of issue.keys) {
      Reflect.deleteProperty(parent, key);
      names.add([...where, /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) ? key : 'champ sans nom valide'].join('.'));
    }
  }
  return [...names].slice(0, 20);
}

/** Le motif du refus cite le champ fautif, jamais sa valeur : elle pourrait être la donnée à ne pas garder. */
export function whyOf(issue: z.core.$ZodIssue | undefined, whole: string): string {
  const where = issue?.path.map(String).join('.').slice(0, 80) || whole;
  const clear = issue && (issue.code === 'custom' || /attendue|invalide|vide|plus de/.test(issue.message));
  return `${where} : ${clear ? issue.message : 'valeur manquante ou invalide'}`;
}

export function parseReport(raw: string): Parsed {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, why: 'Le rapport n’est pas du JSON valide.' };
  }
  let r = reportSchema.safeParse(json);
  let ignored: string[] = [];
  if (!r.success) {
    ignored = dropUnknown(json, r.error.issues);
    if (ignored.length) r = reportSchema.safeParse(json);
  }
  if (r.success) return { ok: true, report: r.data, ignored };
  return { ok: false, why: whyOf(r.error.issues[0], 'rapport') };
}
