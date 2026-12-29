import { z } from 'zod';
import { duration, text, whyOf } from './report.ts';

const DAY = 24 * 60;

const label = text(80);
const runSchema = z.object({
  v: z.literal(1),
  label,
  everyMinutes: z
    .number()
    .int()
    .min(5)
    .max(100 * DAY),
  ok: z.boolean(),
  durationMs: duration,
  detail: text(200).optional(),
});
const forgetSchema = z.object({ v: z.literal(1), label, forget: z.literal(true) });

export type ScriptRun = z.infer<typeof runSchema>;
export type ScriptMessage = { ok: true; message: ScriptRun | z.infer<typeof forgetSchema> } | { ok: false; why: string };

/** Ce qu'envoie `clients/script/vigie` : la fin d'un passage, ou la demande de ne plus suivre un script. */
export function parseScript(raw: string): ScriptMessage {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, why: 'Le message n’est pas du JSON valide.' };
  }
  const forget = typeof json === 'object' && json !== null && 'forget' in json;
  const r = (forget ? forgetSchema : runSchema).safeParse(json);
  return r.success ? { ok: true, message: r.data } : { ok: false, why: whyOf(r.error.issues[0], 'message') };
}
