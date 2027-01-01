import type {
  AppInput,
  AppView,
  DayView,
  DeployInput,
  DeployView,
  Env,
  Feature,
  Job,
  JobRun,
  LogEntry,
  MonthView,
  PlaceInput,
  PlaceView,
  ProofView,
  ReminderInput,
  Report,
  State,
  StateChange,
} from '../../../shared/contract.ts';
import type { Validity } from '../domain/certificate.ts';
import type { DeployWindow, Opening } from '../domain/deploy.ts';
import { settleEarly } from '../domain/early.ts';
import type { Known, Release } from '../domain/release.ts';
import { BOOT_MINUTES, bootOf, isServer, serverOf } from '../domain/server.ts';
import { dayOf, dueAt, nextDue, nextWeek } from '../domain/reminder.ts';
import type { ScriptRun } from '../domain/script.ts';
import { daysToFull, FILLS, FORECAST_DAYS, type Forecast } from '../domain/forecast.ts';
import { backupIsLate, MANY_RESTARTS, pointsOf, statusOf } from '../domain/status.ts';
import { USUAL_DAYS, usualOf } from '../domain/usual.ts';
import type { Db, Statement } from './db.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Fenêtre de la disponibilité affichée. */
const UPTIME_DAYS = 30;
/** Fenêtre où l'on compte les redémarrages. */
const RESTARTS_WITHIN = 6 * HOUR;
const KEEP_HISTORY_DAYS = 3 * 365;
const KEEP_LOG_DAYS = 365;
const KEEP_RUNS = 10;
const MAX_SCRIPTS = 20;
const MAX_REMINDERS = 30;
/** Changements d'état montrés pour chaque fonction ou contrôle. */
const SHOWN_CHANGES = 6;
const SHOWN_PROOFS = 10;
/** Notes gardées par problème : au-delà, la plus ancienne n'apprend plus rien. */
const KEEP_NOTES = 5;
const MAX_NOTES = 200;
const MAX_DEPLOYS = 20;
const SHOWN_WINDOWS = 10;
/** Un jeton volé ne doit pas pouvoir remplir la base. */
const MAX_WINDOWS_AN_HOUR = 30;
/** L'heure du serveur peut différer un peu de celle de Vigie. */
const CLOCK_GAP = HOUR;
const SWITCHED: Record<Feature['state'], string> = { on: 'Fonction activée', pilot: 'Fonction en pilote', off: 'Fonction coupée' };

interface AppRow {
  id: string;
  name: string;
  color: AppInput['color'];
  icon: AppInput['icon'];
  health_url: string | null;
  env: Env;
  key_hash: string | null;
  key_at: number | null;
  body: string | null;
  received_at: number | null;
  refused_at: number | null;
  refused_why: string | null;
  ignored: string | null;
  probe_at: number | null;
  probe_ok: number | null;
  probe_ms: number | null;
  cert_from: number | null;
  cert_to: number | null;
  reboot_steps: string | null;
  boot_minutes: number;
}

interface ScriptRow {
  app_id: string;
  id: string;
  label: string;
  every: number;
  detail: string | null;
  runs: string;
}

interface PlaceRow {
  app_id: string;
  id: string;
  name: string;
  url: string;
  watched: number;
  ops: number;
  at: number | null;
  ok: number | null;
  gated: number | null;
  ms: number | null;
}

interface ReminderRow {
  app_id: string;
  id: number;
  title: string;
  every_months: number;
  due_at: number;
  done_at: number | null;
}

interface ProofRow {
  app_id: string;
  id: number;
  title: string;
  at: number;
  note: string | null;
}

/** `gated` : une page de connexion ou un renvoi, pas la page demandée. */
export type Answer = 'ok' | 'gated' | 'none';

export interface Target {
  id: string;
  name: string;
  url: string;
  down: boolean;
  /** Absent pour l'adresse principale. */
  place?: { id: string; name: string };
}

export interface Sender {
  id: string;
  name: string;
  /** Dernier envoi, accepté ou non. */
  lastAt: number;
  refused: boolean;
  /** Dernière demande de nouvelles, 0 s'il n'y en a pas eu. */
  askedAt: number;
}

/** Celui qui annonce un déploiement, avec le serveur où il a lieu. */
export interface Deployer {
  id: number;
  name: string;
  app: { id: string; name: string };
}

interface AccessRow {
  app_id: string;
  id: number;
  name: string;
  token_at: number;
  prints: string;
}

interface WindowRow {
  app_id: string;
  id: number;
  access_id: number;
  access_name: string;
  label: string;
  link: string | null;
  from_at: number;
  until_at: number;
  closed_at: number | null;
  hits: number | null;
  first_at: number | null;
  last_at: number | null;
}

/** Un point à régler, vu par les notifications. */
export interface Alert {
  appId: string;
  key: string;
  title: string;
  since: number;
  /** Dernière notification partie, `null` si rien n'a encore été dit. */
  announcedAt: number | null;
  /** Pour un accès au serveur : ce qui a déjà été dit. */
  told: string | null;
}

const iso = (ms: number) => new Date(ms).toISOString();
const isoOr = (ms: number | null) => (ms === null ? null : iso(ms));

const slug = (text: string, fallback: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-|-$/g, '') || fallback;

const placeView = (p: PlaceRow): PlaceView => ({
  id: p.id,
  name: p.name,
  url: p.url,
  watched: p.watched === 1,
  ops: p.ops === 1,
  probe: p.watched === 1 && p.at !== null ? { at: iso(p.at), ok: p.ok === 1, gated: p.gated === 1, ms: p.ms ?? 0 } : null,
});

const deployView = (accesses: AccessRow[], windows: WindowRow[]): DeployView => ({
  accesses: accesses.map((a) => ({ id: a.id, name: a.name, prints: JSON.parse(a.prints) as string[], tokenAt: iso(a.token_at) })),
  windows: windows.map((w) => ({
    id: w.id,
    accessId: w.access_id,
    access: w.access_name,
    label: w.label,
    link: w.link,
    from: iso(w.from_at),
    to: iso(w.closed_at ?? w.until_at),
    closed: w.closed_at !== null,
    seen: w.hits && w.first_at !== null && w.last_at !== null ? { count: w.hits, firstAt: iso(w.first_at), lastAt: iso(w.last_at) } : null,
  })),
});

const proofView = ({ id, title, at, note }: ProofRow): ProofView => ({ id, title, at: iso(at), note });

/** Un script suivi se montre comme une tâche de l'appli. */
function scriptJob(row: ScriptRow): Job {
  const runs = JSON.parse(row.runs) as JobRun[];
  const last = runs[0];
  const job: Job = { id: `script:${row.id}`, label: row.label, state: last?.state ?? 'never', runs };
  if (row.detail) job.detail = row.detail;
  if (last) {
    job.lastAt = last.at;
    job.nextAt = iso(Date.parse(last.at) + row.every);
    if (last.durationMs !== undefined) job.durationMs = last.durationMs;
  }
  return job;
}

function group<T extends { app_id: string }>(rows: T[]): (id: string) => T[] {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(r.app_id, [...(m.get(r.app_id) ?? []), r]);
  return (id) => m.get(id) ?? [];
}

interface FillRow {
  app_id: string;
  id: string;
  day: number;
  label: string;
  value: number;
}

const forecastsOf = (rows: FillRow[], now: number): Forecast[] =>
  FILLS.flatMap((id) => {
    const fills = rows.filter((r) => r.id === id);
    const days = daysToFull(fills, Math.floor(now / DAY));
    return days === null ? [] : [{ id, label: fills.at(-1)?.label ?? id, days }];
  });

export class Store {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  private log(at: number, app: { id: string; name: string }, text: string): Statement {
    return ['INSERT INTO log (at, app_id, app_name, text) VALUES (?, ?, ?, ?)', at, app.id, app.name, text];
  }

  async state(now: number): Promise<State> {
    const [
      apps,
      days,
      outages,
      activity,
      versions,
      scripts,
      changes,
      places,
      reminders,
      proofs,
      fills,
      totals,
      restarts,
      notes,
      boots,
      known,
      accesses,
      windows,
    ] = await Promise.all([
      this.db.all<AppRow>(
        `SELECT a.*, r.body, r.received_at, r.refused_at, r.refused_why, r.ignored, p.at AS probe_at, p.ok AS probe_ok, p.ms AS probe_ms, c.from_at AS cert_from, c.to_at AS cert_to
         FROM app a LEFT JOIN report r ON r.app_id = a.id LEFT JOIN probe p ON p.app_id = a.id
         LEFT JOIN certificate c ON c.app_id = a.id ORDER BY a.created_at, a.id`,
      ),
      this.db.all<{ app_id: string; total: number; good: number }>(
        'SELECT app_id, SUM(total) AS total, SUM(good) AS good FROM probe_day WHERE day > ? GROUP BY app_id',
        Math.floor(now / DAY) - UPTIME_DAYS,
      ),
      this.db.all<{ app_id: string; from_at: number; to_at: number | null }>(
        // Par appli : une appli bavarde ne doit pas effacer l'historique des autres.
        `SELECT app_id, from_at, to_at FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY app_id ORDER BY from_at DESC) AS n FROM outage)
         WHERE n <= 5 ORDER BY from_at DESC`,
      ),
      this.db.all<{ app_id: string; hour: number; count: number }>('SELECT * FROM activity WHERE hour > ?', Math.floor(now / HOUR) - 24),
      this.db.all<{ app_id: string; since: number; version: string }>(
        `SELECT app_id, since, version FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY app_id ORDER BY since DESC) AS n FROM version)
         WHERE n <= 10 ORDER BY since DESC`,
      ),
      this.db.all<ScriptRow>('SELECT app_id, id, label, every, detail, runs FROM script ORDER BY label'),
      this.db.all<{ app_id: string; item: string; at: number; state: StateChange['state'] }>(
        `SELECT app_id, item, at, state FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY app_id, item ORDER BY at DESC) AS n FROM item_state)
         WHERE n <= ? ORDER BY at DESC, item`,
        SHOWN_CHANGES,
      ),
      this.db.all<PlaceRow>('SELECT * FROM place ORDER BY position'),
      this.db.all<ReminderRow>('SELECT * FROM reminder ORDER BY due_at, id'),
      this.db.all<ProofRow>(
        `SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY app_id ORDER BY at DESC, id DESC) AS n FROM proof)
         WHERE n <= ? ORDER BY at DESC, id DESC`,
        SHOWN_PROOFS,
      ),
      this.db.all<FillRow>(
        FILLS.map(
          (id) =>
            `SELECT app_id, '${id}' AS id, day, json_extract(metrics, '$.${id}.label') AS label, json_extract(metrics, '$.${id}.value') AS value
             FROM history WHERE day > ?1 AND json_extract(metrics, '$.${id}.unit') = 'percent'`,
        ).join(' UNION ALL ') + ' ORDER BY day',
        Math.floor(now / DAY) - FORECAST_DAYS,
      ),
      this.db.all<{ app_id: string; activity: number }>(
        // Aujourd'hui n'est pas fini : il ferait baisser l'habitude.
        'SELECT app_id, activity FROM history WHERE day >= ? AND day < ? AND activity IS NOT NULL',
        Math.floor(now / DAY) - USUAL_DAYS,
        Math.floor(now / DAY),
      ),
      this.db.all<{ app_id: string; n: number }>(
        'SELECT app_id, COUNT(*) AS n FROM start WHERE deploy = 0 AND at > ? GROUP BY app_id',
        now - RESTARTS_WITHIN,
      ),
      this.db.all<{ app_id: string; id: number; item: string; at: number; text: string }>('SELECT * FROM note ORDER BY at DESC, id DESC'),
      // Au-delà d'un jour, l'annoncer n'apprendrait plus rien : aucun canal n'était réglé.
      this.db.all<{ app_id: string; at: number }>(
        'SELECT app_id, at FROM start WHERE deploy = 0 AND told_at IS NULL AND at > ? ORDER BY at DESC',
        now - DAY,
      ),
      this.release(),
      this.db.all<AccessRow>('SELECT app_id, id, name, token_at, prints FROM deploy_access ORDER BY name, id'),
      this.db.all<WindowRow>(
        `SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY app_id ORDER BY from_at DESC, id DESC) AS n FROM deploy_window)
         WHERE n <= ? ORDER BY from_at DESC, id DESC`,
        SHOWN_WINDOWS,
      ),
    ]);
    const daysOf = group(days),
      outagesOf = group(outages),
      activityOf = group(activity),
      versionsOf = group(versions),
      scriptsOf = group(scripts),
      changesOf = group(changes),
      placesOf = group(places),
      remindersOf = group(reminders),
      proofsOf = group(proofs),
      fillsOf = group(fills),
      totalsOf = group(totals),
      restartsOf = group(restarts),
      notesOf = group(notes),
      bootsOf = group(boots),
      accessesOf = group(accesses),
      windowsOf = group(windows);

    return {
      now: iso(now),
      apps: apps.map((a): AppView => {
        const report = a.body ? (JSON.parse(a.body) as Report) : null;
        if (report?.jobs) report.jobs = report.jobs.map(settleEarly);
        const d = daysOf(a.id)[0];
        const hours = Array<number>(24).fill(0);
        for (const h of activityOf(a.id)) {
          const i = h.hour - Math.floor(now / HOUR) + 23;
          if (i >= 0 && i < 24) hours[i] = h.count;
        }
        const facts = {
          id: a.id,
          name: a.name,
          color: a.color,
          icon: a.icon,
          healthUrl: a.health_url,
          env: a.env,
          places: placesOf(a.id).map(placeView),
          reminders: remindersOf(a.id).map((r) => ({
            id: r.id,
            title: r.title,
            everyMonths: r.every_months,
            dueOn: dayOf(r.due_at),
            doneAt: isoOr(r.done_at),
          })),
          proofs: proofsOf(a.id).map(proofView),
          notes: notesOf(a.id).map(({ id, item, at, text }) => ({ id, item, at: iso(at), text })),
          certificate: a.cert_from !== null && a.cert_to !== null ? { from: iso(a.cert_from), to: iso(a.cert_to) } : null,
          report,
          restarts: restartsOf(a.id)[0]?.n ?? 0,
          rebootSteps: a.reboot_steps,
          bootMinutes: a.boot_minutes,
          server: serverOf(
            report,
            bootOf(
              bootsOf(a.id).map((b) => b.at),
              a.boot_minutes,
              a.received_at,
            ),
            known,
            now,
          ),
          deploys: deployView(accessesOf(a.id), windowsOf(a.id)),
          scripts: scriptsOf(a.id).map(scriptJob),
          reportAt: isoOr(a.received_at),
          refusal: a.refused_at === null ? null : { at: iso(a.refused_at), why: a.refused_why ?? '' },
          ignored: a.ignored ? (JSON.parse(a.ignored) as string[]) : [],
          probe: a.health_url && a.probe_at !== null ? { at: iso(a.probe_at), ok: a.probe_ok === 1, ms: a.probe_ms ?? 0 } : null,
        };
        const points = pointsOf(facts, now, forecastsOf(fillsOf(a.id), now));
        return {
          ...facts,
          points,
          status: statusOf(facts, points, now),
          hasKey: a.key_hash !== null,
          keyAt: isoOr(a.key_at),
          uptime: d?.total ? d.good / d.total : null,
          outages: outagesOf(a.id).map((o) => ({ from: iso(o.from_at), to: isoOr(o.to_at) })),
          activity: report?.activity
            ? { label: report.activity.label, hours, usual: usualOf(totalsOf(a.id).map((t) => t.activity)) }
            : null,
          versions: versionsOf(a.id).map((v) => ({ version: v.version, since: iso(v.since) })),
          changes: changesOf(a.id).map(({ item, state, at }) => ({ item, state, at: iso(at) })),
        };
      }),
    };
  }

  /** Les relevés des derniers jours, aujourd'hui compris, du plus ancien au plus récent. */
  async history(appId: string, days: number, now: number): Promise<DayView[]> {
    const after = Math.floor(now / DAY) - days;
    const [measures, probes] = await Promise.all([
      this.db.all<{ day: number; metrics: string; activity: number | null }>(
        'SELECT day, metrics, activity FROM history WHERE app_id = ? AND day > ?',
        appId,
        after,
      ),
      this.db.all<{ day: number; total: number; good: number }>(
        'SELECT day, total, good FROM probe_day WHERE app_id = ? AND day > ?',
        appId,
        after,
      ),
    ]);
    const byDay = new Map<number, DayView>();
    const at = (day: number) => {
      const view = byDay.get(day) ?? { day: iso(day * DAY).slice(0, 10), metrics: {}, activity: null, probes: null };
      byDay.set(day, view);
      return view;
    };
    for (const m of measures) Object.assign(at(m.day), { metrics: JSON.parse(m.metrics) as DayView['metrics'], activity: m.activity });
    for (const p of probes) at(p.day).probes = { total: p.total, good: p.good };
    return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  }

  /** Les 100 dernières lignes, toutes applis confondues ou pour une seule. */
  async journal(appId?: string): Promise<LogEntry[]> {
    const rows = await this.db.all<{ id: number; at: number; app_id: string | null; app_name: string | null; text: string }>(
      `SELECT * FROM log ${appId === undefined ? '' : 'WHERE app_id = ?'} ORDER BY at DESC, id DESC LIMIT 100`,
      ...(appId === undefined ? [] : [appId]),
    );
    return rows.map((r) => ({ id: r.id, at: iso(r.at), appId: r.app_id, appName: r.app_name, text: r.text }));
  }

  async find(id: string): Promise<{ id: string; name: string; healthUrl: string | null } | null> {
    const sql = 'SELECT id, name, health_url AS healthUrl FROM app WHERE id = ?';
    return (await this.db.all<{ id: string; name: string; healthUrl: string | null }>(sql, id))[0] ?? null;
  }

  // ---------- Applis ----------

  async addApp(input: AppInput, keyHash: string, now: number): Promise<string> {
    const base = slug(input.name, 'appli');
    const taken = new Set((await this.db.all<{ id: string }>('SELECT id FROM app')).map((r) => r.id));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    await this.db.write(
      [
        'INSERT INTO app (id, name, color, icon, health_url, env, created_at, key_hash, key_at, reboot_steps, boot_minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id,
        input.name,
        input.color,
        input.icon,
        input.healthUrl,
        input.env ?? 'production',
        now,
        keyHash,
        now,
        input.rebootSteps ?? null,
        input.bootMinutes ?? BOOT_MINUTES,
      ],
      ...this.replacePlaces(id, [], input.places ?? []),
      this.log(now, { id, name: input.name }, 'Appli ajoutée'),
    );
    return id;
  }

  /** L'identifiant ne change pas, même si le nom change : l'historique et les liens restent valables. */
  async updateApp(app: { id: string; name: string; healthUrl: string | null }, input: AppInput, now: number): Promise<void> {
    const writes: Statement[] = [
      [
        'UPDATE app SET name = ?, color = ?, icon = ?, health_url = ?, env = COALESCE(?, env), boot_minutes = COALESCE(?, boot_minutes) WHERE id = ?',
        input.name,
        input.color,
        input.icon,
        input.healthUrl,
        input.env ?? null,
        input.bootMinutes ?? null,
        app.id,
      ],
      this.log(now, { id: app.id, name: input.name }, input.name === app.name ? 'Appli modifiée' : `Appli renommée, avant : ${app.name}`),
    ];
    // Le dernier contrôle portait sur l'ancienne adresse : il ne dit rien de la nouvelle.
    if (input.healthUrl !== app.healthUrl)
      writes.push(
        ['DELETE FROM probe WHERE app_id = ?', app.id],
        ['DELETE FROM certificate WHERE app_id = ?', app.id],
        ['UPDATE outage SET to_at = ? WHERE app_id = ? AND to_at IS NULL', now, app.id],
      );
    if (input.rebootSteps !== undefined) writes.push(['UPDATE app SET reboot_steps = ? WHERE id = ?', input.rebootSteps, app.id]);
    if (input.places) {
      const known = await this.db.all<PlaceRow>('SELECT * FROM place WHERE app_id = ?', app.id);
      writes.push(...this.replacePlaces(app.id, known, input.places));
    }
    await this.db.write(...writes);
  }

  /**
   * Une même adresse garde son identifiant, son dernier contrôle et ses pannes, même renommée. Une adresse nouvelle ou
   * changée repart de zéro : l'ancien contrôle ne dit rien d'elle.
   */
  private replacePlaces(appId: string, known: PlaceRow[], places: PlaceInput[]): Statement[] {
    const kept = new Map(known.filter((k) => places.some((p) => p.url === k.url)).map((k) => [k.url, k]));
    // Les identifiants quittés à l'instant ne resservent pas : leur alerte peut être encore en cours.
    const taken = new Set(known.map((k) => k.id));
    const rows = places.map((p, position): Statement => {
      const old = kept.get(p.url);
      let id = old?.id;
      if (id === undefined) {
        const base = slug(p.name, 'adresse');
        id = base;
        for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        taken.add(id);
      }
      // Un contrôle arrêté puis repris n'a rien vu entre les deux.
      const last = p.watched && old?.watched ? old : undefined;
      return [
        'INSERT INTO place (app_id, id, position, name, url, watched, ops, at, ok, gated, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        appId,
        id,
        position,
        p.name,
        p.url,
        Number(p.watched),
        Number(p.ops),
        last?.at ?? null,
        last?.ok ?? null,
        last?.gated ?? null,
        last?.ms ?? null,
      ];
    });
    const gone = known.filter((k) => !places.some((p) => p.url === k.url && p.watched));
    return [
      ['DELETE FROM place WHERE app_id = ?', appId],
      ...gone.map((k): Statement => ['DELETE FROM item_state WHERE app_id = ? AND item = ?', appId, `place:${k.id}`]),
      ...rows,
    ];
  }

  async setKey(app: { id: string; name: string }, keyHash: string | null, now: number): Promise<void> {
    await this.db.write(
      ['UPDATE app SET key_hash = ?, key_at = ? WHERE id = ?', keyHash, keyHash && now, app.id],
      this.log(now, app, keyHash ? 'Clé remplacée' : 'Clé révoquée'),
    );
  }

  async removeApp(app: { id: string; name: string }, now: number): Promise<void> {
    // Écrit table par table : la suppression en cascade dépend d'un réglage de SQLite.
    const children = [
      'report',
      'probe',
      'probe_day',
      'outage',
      'activity',
      'history',
      'version',
      'alert',
      'script',
      'item_state',
      'start',
      'place',
      'reminder',
      'proof',
      'note',
      'certificate',
      'deploy_window',
      'deploy_access',
    ];
    await this.db.write(
      ...children.map((t): Statement => [`DELETE FROM ${t} WHERE app_id = ?`, app.id]),
      ['DELETE FROM app WHERE id = ?', app.id],
      this.log(now, app, 'Appli retirée'),
    );
  }

  // ---------- Rapports ----------

  async sender(keyHash: string): Promise<Sender | null> {
    const [r] = await this.db.all<{
      id: string;
      name: string;
      received_at: number | null;
      refused_at: number | null;
      asked_at: number | null;
    }>(
      'SELECT a.id, a.name, a.asked_at, r.received_at, r.refused_at FROM app a LEFT JOIN report r ON r.app_id = a.id WHERE a.key_hash = ?',
      keyHash,
    );
    if (!r) return null;
    const got = r.received_at ?? 0,
      no = r.refused_at ?? 0;
    return { id: r.id, name: r.name, lastAt: Math.max(got, no), refused: no > got, askedAt: r.asked_at ?? 0 };
  }

  /** Demande des nouvelles à toutes les applis. Rien ne part vers elles : chacune vient lire la demande. */
  async ask(now: number): Promise<void> {
    await this.db.write(['UPDATE app SET asked_at = ? WHERE key_hash IS NOT NULL', now]);
  }

  async accept(app: Sender, report: Report, now: number, ignored: string[] = []): Promise<void> {
    const [last] = await this.db.all<{ version: string }>(
      'SELECT version FROM version WHERE app_id = ? ORDER BY since DESC LIMIT 1',
      app.id,
    );
    const writes: Statement[] = [
      [
        'INSERT INTO report (app_id, body, received_at, ignored) VALUES (?, ?, ?, ?) ON CONFLICT (app_id) DO UPDATE SET body = excluded.body, received_at = excluded.received_at, ignored = excluded.ignored',
        app.id,
        JSON.stringify(report),
        now,
        ignored.length ? JSON.stringify(ignored) : null,
      ],
    ];
    if (last?.version !== report.version)
      writes.push(
        ['INSERT INTO version (app_id, since, version) VALUES (?, ?, ?)', app.id, now, report.version],
        this.log(now, app, `Version ${report.version} en ligne`),
      );
    if (report.activity)
      writes.push([
        'INSERT INTO activity (app_id, hour, count) VALUES (?, ?, ?) ON CONFLICT (app_id, hour) DO UPDATE SET count = count + excluded.count',
        app.id,
        Math.floor(now / HOUR),
        report.activity.count,
      ]);
    if (report.activity || report.metrics?.length)
      writes.push([
        // json_patch : une mesure absente d'un rapport garde sa valeur du matin.
        `INSERT INTO history (app_id, day, metrics, activity) VALUES (?, ?, ?, ?) ON CONFLICT (app_id, day) DO UPDATE SET
           metrics = json_patch(metrics, excluded.metrics),
           activity = COALESCE(activity + excluded.activity, activity, excluded.activity)`,
        app.id,
        Math.floor(now / DAY),
        JSON.stringify(Object.fromEntries((report.metrics ?? []).map(({ id, ...m }) => [id, m]))),
        report.activity?.count ?? null,
      ]);
    if (report.startedAt)
      // Un serveur change souvent de noyau en redémarrant : c'est quand même un redémarrage.
      writes.push(
        ...(await this.started(
          app,
          Date.parse(report.startedAt),
          !isServer(report) && last !== undefined && last.version !== report.version,
          isServer(report),
          now,
        )),
      );
    writes.push(...this.seen(app.id, report.server?.deploys ?? []));
    writes.push(...(await this.changed(app, report, now)));
    if (app.refused) writes.push(this.log(now, app, 'Rapports de nouveau acceptés'));
    await this.db.write(...writes);
  }

  /** Un démarrage se reconnaît à son heure : deux copies de la même appli ne comptent qu'une fois chacune. */
  private async started(app: Sender, startedAt: number, deploy: boolean, server: boolean, now: number): Promise<Statement[]> {
    const known = await this.db.all<{ started_at: number; deploy: number }>(
      'SELECT started_at, deploy FROM start WHERE app_id = ? ORDER BY at DESC LIMIT 20',
      app.id,
    );
    // L'heure d'un serveur se recalcule si le script a perdu sa mémoire, à quelques secondes près.
    const same = server ? 3 * 60_000 : 0;
    if (known.some((k) => Math.abs(k.started_at - startedAt) <= same)) return [];
    // Le tout premier ne dit rien : Vigie ne sait pas ce qu'il y avait avant.
    const restart = known.length > 0 && !deploy;
    const [recent] = await this.db.all<{ n: number }>(
      'SELECT COUNT(*) AS n FROM start WHERE app_id = ? AND deploy = 0 AND at > ?',
      app.id,
      now - RESTARTS_WITHIN,
    );
    return [
      [
        'INSERT INTO start (app_id, started_at, at, deploy) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
        app.id,
        startedAt,
        now,
        Number(!restart),
      ],
      // Une appli qui redémarre sans arrêt ne doit pas noyer le journal.
      ...(restart && (recent?.n ?? 0) < MANY_RESTARTS ? [this.log(now, app, server ? 'Serveur redémarré' : 'Appli redémarrée')] : []),
    ];
  }

  /** Retient depuis quand chaque fonction et chaque contrôle est dans son état. Rien à écrire tant que rien ne change. */
  private async changed(app: Sender, report: Report, now: number): Promise<Statement[]> {
    const items = [
      ...(report.features ?? []).map((f) => ({ item: `feature:${f.id}`, state: f.state, text: `${SWITCHED[f.state]} : ${f.label}` })),
      ...(report.checks ?? []).map((c) => ({ item: `check:${c.id}`, state: c.level, text: '' })),
      // Pour le bilan du mois : la sauvegarde n'est sinon connue qu'à l'instant.
      ...(report.backup ? [{ item: 'backup', state: backupIsLate(report.backup, now) ? 'bad' : 'ok', text: '' }] : []),
    ];
    if (!items.length) return [];
    const rows = await this.db.all<{ item: string; state: string }>(
      `SELECT item, state FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY item ORDER BY at DESC) AS n FROM item_state WHERE app_id = ?)
       WHERE n = 1`,
      app.id,
    );
    const known = new Map(rows.map((r) => [r.item, r.state]));
    return items.flatMap(({ item, state, text }): Statement[] => {
      const before = known.get(item);
      if (before === state) return [];
      const change: Statement = ['INSERT INTO item_state (app_id, item, at, state) VALUES (?, ?, ?, ?)', app.id, item, now, state];
      return before && text ? [change, this.log(now, app, text)] : [change];
    });
  }

  async refuse(app: Sender, why: string, now: number): Promise<void> {
    const writes: Statement[] = [
      [
        'INSERT INTO report (app_id, refused_at, refused_why) VALUES (?, ?, ?) ON CONFLICT (app_id) DO UPDATE SET refused_at = excluded.refused_at, refused_why = excluded.refused_why',
        app.id,
        now,
        why,
      ],
    ];
    // Une ligne au premier refus, pas une toutes les 5 minutes.
    if (!app.refused) writes.push(this.log(now, app, `Rapport refusé. ${why}`));
    await this.db.write(...writes);
  }

  // ---------- Déploiements ----------

  /** Le script renvoie les mêmes totaux pendant un jour : rien ne s'écrit s'ils n'ont pas changé. */
  private seen(appId: string, deploys: { id: number; count: number; firstAt: string; lastAt: string }[]): Statement[] {
    return deploys.map((d) => [
      'UPDATE deploy_window SET hits = ?, first_at = ?, last_at = ? WHERE id = ? AND app_id = ? AND (hits IS NULL OR hits <> ?)',
      d.count,
      Date.parse(d.firstAt),
      Date.parse(d.lastAt),
      d.id,
      appId,
      d.count,
    ]);
  }

  async covered(appId: string, deploys: { id: number; count: number; firstAt: string; lastAt: string }[]): Promise<void> {
    await this.writeAll(this.seen(appId, deploys));
  }

  async addDeploy(app: { id: string; name: string }, input: DeployInput, tokenHash: string, now: number): Promise<number | null> {
    const rows = await this.db.all<{ id: number }>('SELECT id FROM deploy_access WHERE app_id = ?', app.id);
    if (rows.length >= MAX_DEPLOYS) return null;
    await this.db.write(
      [
        'INSERT INTO deploy_access (app_id, name, token_hash, token_at, prints) VALUES (?, ?, ?, ?, ?)',
        app.id,
        input.name,
        tokenHash,
        now,
        JSON.stringify(input.prints),
      ],
      this.log(now, app, `Accès de déploiement ajouté : ${input.name}`),
    );
    return (await this.deployer(tokenHash))?.id ?? null;
  }

  async deploy(appId: string, id: number): Promise<{ id: number; name: string } | null> {
    return (
      (await this.db.all<{ id: number; name: string }>('SELECT id, name FROM deploy_access WHERE app_id = ? AND id = ?', appId, id))[0] ??
      null
    );
  }

  async updateDeploy(app: { id: string; name: string }, id: number, input: DeployInput, now: number): Promise<void> {
    await this.db.write(
      ['UPDATE deploy_access SET name = ?, prints = ? WHERE id = ?', input.name, JSON.stringify(input.prints), id],
      this.log(now, app, `Accès de déploiement modifié : ${input.name}`),
    );
  }

  /** L'ancien jeton a peut-être été volé : ce qu'il a ouvert se ferme avec lui. */
  async renewDeploy(
    app: { id: string; name: string },
    access: { id: number; name: string },
    tokenHash: string,
    now: number,
  ): Promise<void> {
    await this.db.write(
      ['UPDATE deploy_access SET token_hash = ?, token_at = ? WHERE id = ?', tokenHash, now, access.id],
      ['UPDATE deploy_window SET closed_at = ? WHERE access_id = ? AND closed_at IS NULL AND until_at > ?', now, access.id, now],
      this.log(now, app, `Jeton de déploiement remplacé : ${access.name}`),
    );
  }

  async removeDeploy(app: { id: string; name: string }, access: { id: number; name: string }, now: number): Promise<void> {
    await this.db.write(
      ['UPDATE deploy_window SET closed_at = ? WHERE access_id = ? AND closed_at IS NULL AND until_at > ?', now, access.id, now],
      ['DELETE FROM deploy_access WHERE id = ?', access.id],
      this.log(now, app, `Accès de déploiement retiré : ${access.name}`),
    );
  }

  async deployer(tokenHash: string): Promise<Deployer | null> {
    const [r] = await this.db.all<{ id: number; name: string; app_id: string; app_name: string }>(
      'SELECT d.id, d.name, a.id AS app_id, a.name AS app_name FROM deploy_access d JOIN app a ON a.id = d.app_id WHERE d.token_hash = ?',
      tokenHash,
    );
    return r ? { id: r.id, name: r.name, app: { id: r.app_id, name: r.app_name } } : null;
  }

  /** Rend la fin au plus tard, ou `null` s'il y en a eu trop. Redemander la même fenêtre ne la prolonge pas. */
  async openWindow(by: Deployer, o: Opening, now: number): Promise<number | null> {
    const [same] = await this.db.all<{ until_at: number }>(
      'SELECT until_at FROM deploy_window WHERE access_id = ? AND ref = ? AND closed_at IS NULL AND until_at > ? LIMIT 1',
      by.id,
      o.ref,
      now,
    );
    if (same) return same.until_at;
    const [recent] = await this.db.all<{ n: number }>(
      'SELECT COUNT(*) AS n FROM deploy_window WHERE app_id = ? AND from_at > ?',
      by.app.id,
      now - HOUR,
    );
    if ((recent?.n ?? 0) >= MAX_WINDOWS_AN_HOUR) return null;
    const until = now + o.minutes * 60_000;
    await this.db.write(
      [
        'INSERT INTO deploy_window (app_id, access_id, access_name, ref, label, link, from_at, until_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        by.app.id,
        by.id,
        by.name,
        o.ref,
        o.label,
        o.link,
        now,
        until,
      ],
      // Dans le journal : un jeton volé se verrait là.
      this.log(now, by.app, `Déploiement annoncé : ${o.label} (${by.name})`),
    );
    return until;
  }

  async closeWindow(by: Deployer, ref: string, now: number): Promise<boolean> {
    const open = await this.db.all<{ id: number }>(
      'SELECT id FROM deploy_window WHERE access_id = ? AND ref = ? AND closed_at IS NULL AND until_at > ?',
      by.id,
      ref,
      now,
    );
    await this.writeAll(open.map(({ id }) => ['UPDATE deploy_window SET closed_at = ? WHERE id = ?', now, id]));
    return open.length > 0;
  }

  /** Les clés déclarées et les fenêtres encore ouvertes à `since`, ou depuis. */
  async deployRules(appId: string, since: number): Promise<{ accesses: { id: number; prints: string[] }[]; windows: DeployWindow[] }> {
    const [accesses, windows] = await Promise.all([
      this.db.all<{ id: number; prints: string }>('SELECT id, prints FROM deploy_access WHERE app_id = ? ORDER BY id', appId),
      this.db.all<WindowRow>(
        'SELECT * FROM deploy_window WHERE app_id = ? AND from_at > ? AND COALESCE(closed_at, until_at) >= ? ORDER BY from_at',
        appId,
        // Une fenêtre dure une heure au plus : l'index suffit à écarter les anciennes.
        since - CLOCK_GAP - HOUR,
        since - CLOCK_GAP,
      ),
    ]);
    return {
      accesses: accesses.map((a) => ({ id: a.id, prints: JSON.parse(a.prints) as string[] })),
      windows: windows.map((w) => ({
        id: w.id,
        accessId: w.access_id,
        label: w.label,
        link: w.link,
        from: w.from_at,
        to: w.closed_at ?? w.until_at,
      })),
    };
  }

  // ---------- Scripts planifiés ----------

  async lastScriptAt(appId: string): Promise<number> {
    const [r] = await this.db.all<{ at: number | null }>('SELECT MAX(received_at) AS at FROM script WHERE app_id = ?', appId);
    return r?.at ?? 0;
  }

  /** Rend `false` si l'appli suit déjà trop de scripts. L'heure est celle de Vigie : l'horloge du serveur peut être fausse. */
  async ran(appId: string, run: ScriptRun, now: number): Promise<boolean> {
    const id = slug(run.label, 'script');
    const rows = await this.db.all<{ id: string; runs: string }>('SELECT id, runs FROM script WHERE app_id = ?', appId);
    const known = rows.find((r) => r.id === id);
    if (!known && rows.length >= MAX_SCRIPTS) return false;
    const last: JobRun = { at: iso(now - run.durationMs), state: run.ok ? 'ok' : 'failed', durationMs: run.durationMs };
    const runs = [last, ...(known ? (JSON.parse(known.runs) as JobRun[]) : [])].slice(0, KEEP_RUNS);
    await this.db.write([
      `INSERT INTO script (app_id, id, label, every, detail, runs, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (app_id, id) DO UPDATE SET label = excluded.label, every = excluded.every, detail = excluded.detail,
         runs = excluded.runs, received_at = excluded.received_at`,
      appId,
      id,
      run.label,
      run.everyMinutes * 60_000,
      run.detail ?? null,
      JSON.stringify(runs),
      now,
    ]);
    return true;
  }

  async forgetScript(appId: string, label: string): Promise<void> {
    await this.db.write(['DELETE FROM script WHERE app_id = ? AND id = ?', appId, slug(label, 'script')]);
  }

  // ---------- Contrôle externe ----------

  async targets(): Promise<Target[]> {
    const [rows, places] = await Promise.all([
      this.db.all<{ id: string; name: string; url: string; down: number }>(
        `SELECT id, name, health_url AS url, EXISTS (SELECT 1 FROM outage o WHERE o.app_id = app.id AND o.to_at IS NULL) AS down
       FROM app WHERE health_url IS NOT NULL`,
      ),
      this.db.all<PlaceRow & { app_name: string }>(
        'SELECT p.*, a.name AS app_name FROM place p JOIN app a ON a.id = p.app_id WHERE p.watched = 1 ORDER BY p.app_id, p.position',
      ),
    ]);
    return [
      ...rows.map((r) => ({ ...r, down: r.down === 1 })),
      ...places.map((p) => ({ id: p.app_id, name: p.app_name, url: p.url, down: p.ok === 0, place: { id: p.id, name: p.name } })),
    ];
  }

  async placeProbed(t: Target & { place: { id: string; name: string } }, answer: Answer, ms: number, now: number): Promise<void> {
    const ok = answer !== 'none';
    const item = `place:${t.place.id}`;
    const state = ok ? 'ok' : 'bad';
    // Retirée ou changée pendant le contrôle : la réponse ne la concerne plus.
    const still = 'EXISTS (SELECT 1 FROM place WHERE app_id = ? AND id = ? AND url = ? AND watched = 1)';
    const [last] = await this.db.all<{ state: string }>(
      'SELECT state FROM item_state WHERE app_id = ? AND item = ? ORDER BY at DESC LIMIT 1',
      t.id,
      item,
    );
    const writes: Statement[] = [
      [
        'UPDATE place SET at = ?, ok = ?, gated = ?, ms = ? WHERE app_id = ? AND id = ? AND url = ? AND watched = 1',
        now,
        Number(ok),
        Number(answer === 'gated'),
        ms,
        t.id,
        t.place.id,
        t.url,
      ],
    ];
    if (last?.state !== state)
      writes.push([
        `INSERT INTO item_state (app_id, item, at, state) SELECT ?, ?, ?, ? WHERE ${still}`,
        t.id,
        item,
        now,
        state,
        t.id,
        t.place.id,
        t.url,
      ]);
    if (ok === t.down)
      writes.push([
        `INSERT INTO log (at, app_id, app_name, text) SELECT ?, ?, ?, ? WHERE ${still}`,
        now,
        t.id,
        t.name,
        `${t.place.name} : ${ok ? 'répond de nouveau' : 'ne répond plus'}`,
        t.id,
        t.place.id,
        t.url,
      ]);
    await this.db.write(...writes);
  }

  async probed(app: { id: string; name: string; down: boolean }, ok: boolean, ms: number, now: number): Promise<void> {
    const good = ok ? 1 : 0;
    const writes: Statement[] = [
      [
        'INSERT INTO probe (app_id, at, ok, ms) VALUES (?, ?, ?, ?) ON CONFLICT (app_id) DO UPDATE SET at = excluded.at, ok = excluded.ok, ms = excluded.ms',
        app.id,
        now,
        good,
        ms,
      ],
      [
        'INSERT INTO probe_day (app_id, day, total, good) VALUES (?, ?, 1, ?) ON CONFLICT (app_id, day) DO UPDATE SET total = total + 1, good = good + excluded.good',
        app.id,
        Math.floor(now / DAY),
        good,
      ],
    ];
    if (!ok && !app.down)
      writes.push(['INSERT INTO outage (app_id, from_at) VALUES (?, ?)', app.id, now], this.log(now, app, 'Ne répond plus'));
    if (ok && app.down)
      writes.push(['UPDATE outage SET to_at = ? WHERE app_id = ? AND to_at IS NULL', now, app.id], this.log(now, app, 'Répond de nouveau'));
    await this.db.write(...writes);
  }

  /** Les certificats à relire, les plus en retard d'abord. */
  certificateTargets(now: number, max: number, only?: string): Promise<{ id: string; url: string }[]> {
    return this.db.all<{ id: string; url: string }>(
      `SELECT a.id, a.health_url AS url FROM app a LEFT JOIN certificate c ON c.app_id = a.id
       WHERE a.health_url IS NOT NULL AND COALESCE(c.next_at, 0) <= ? AND a.id = COALESCE(?, a.id) ORDER BY COALESCE(c.next_at, 0) LIMIT ?`,
      now,
      only ?? null,
      max,
    );
  }

  /** Une lecture ratée garde les dates connues. L'adresse a pu changer pendant la lecture : on ne note alors rien. */
  async certified(t: { id: string; url: string }, dates: Validity | null, next: number): Promise<void> {
    await this.db.write([
      `INSERT INTO certificate (app_id, from_at, to_at, next_at) SELECT id, ?, ?, ? FROM app WHERE id = ? AND health_url = ?
       ON CONFLICT (app_id) DO UPDATE SET from_at = COALESCE(excluded.from_at, from_at), to_at = COALESCE(excluded.to_at, to_at),
         next_at = excluded.next_at`,
      dates?.from ?? null,
      dates?.to ?? null,
      next,
      t.id,
      t.url,
    ]);
  }

  // ---------- Rappels ----------

  /** Rend `false` si l'appli en a déjà trop. */
  async addReminder(app: { id: string; name: string }, input: ReminderInput, now: number): Promise<boolean> {
    const [count] = await this.db.all<{ n: number }>('SELECT COUNT(*) AS n FROM reminder WHERE app_id = ?', app.id);
    if ((count?.n ?? 0) >= MAX_REMINDERS) return false;
    await this.db.write(
      [
        'INSERT INTO reminder (app_id, title, every_months, due_at) VALUES (?, ?, ?, ?)',
        app.id,
        input.title,
        input.everyMonths,
        dueAt(input.dueOn),
      ],
      this.log(now, app, `Rappel ajouté : ${input.title}`),
    );
    return true;
  }

  async reminder(appId: string, id: number): Promise<{ id: number; title: string; everyMonths: number; dueAt: number } | null> {
    const sql = 'SELECT id, title, every_months AS everyMonths, due_at AS dueAt FROM reminder WHERE app_id = ? AND id = ?';
    return (await this.db.all<{ id: number; title: string; everyMonths: number; dueAt: number }>(sql, appId, id))[0] ?? null;
  }

  async updateReminder(app: { id: string; name: string }, id: number, input: ReminderInput, now: number): Promise<void> {
    await this.db.write(
      ['UPDATE reminder SET title = ?, every_months = ?, due_at = ? WHERE id = ?', input.title, input.everyMonths, dueAt(input.dueOn), id],
      this.unalarm(app.id, id),
      this.log(now, app, `Rappel modifié : ${input.title}`),
    );
  }

  /**
   * La prochaine échéance part d'aujourd'hui, pas de l'ancienne : fait en retard, il ne revient pas trop tôt.
   * La preuve reste, avec la note.
   */
  async remindedDone(
    app: { id: string; name: string },
    r: { id: number; title: string; everyMonths: number },
    note: string | null,
    now: number,
  ): Promise<void> {
    await this.db.write(
      ['INSERT INTO proof (app_id, title, at, note) VALUES (?, ?, ?, ?)', app.id, r.title, now, note],
      ['UPDATE reminder SET done_at = ?, due_at = ? WHERE id = ?', now, nextDue(now, r.everyMonths), r.id],
      this.log(now, app, `Fait : ${r.title}`),
    );
  }

  /** Sans effet avant l'échéance : deux clics ne repoussent pas de deux semaines. */
  async remindedLater(app: { id: string; name: string }, r: { id: number; title: string; dueAt: number }, now: number): Promise<void> {
    if (r.dueAt > now) return;
    await this.db.write(
      ['UPDATE reminder SET due_at = ? WHERE id = ?', nextWeek(now), r.id],
      this.unalarm(app.id, r.id),
      this.log(now, app, `Repoussé d’une semaine : ${r.title}`),
    );
  }

  /** Repoussé, changé ou retiré n'est pas fait : sans cet oubli, Vigie annoncerait « réglé ». */
  private unalarm(appId: string, id: number): Statement {
    const start = `reminders:reminder:${id}:`;
    return ['DELETE FROM alert WHERE app_id = ? AND substr(key, 1, ?) = ?', appId, start.length, start];
  }

  async removeReminder(app: { id: string; name: string }, r: { id: number; title: string }, now: number): Promise<void> {
    await this.db.write(
      ['DELETE FROM reminder WHERE id = ?', r.id],
      this.unalarm(app.id, r.id),
      this.log(now, app, `Rappel retiré : ${r.title}`),
    );
  }

  /** Coché par erreur : une fausse preuve ne doit pas finir dans un bilan. */
  async removeProof(app: { id: string; name: string }, id: number, now: number): Promise<boolean> {
    const [proof] = await this.db.all<{ title: string }>('SELECT title FROM proof WHERE app_id = ? AND id = ?', app.id, id);
    if (!proof) return false;
    await this.db.write(['DELETE FROM proof WHERE id = ?', id], this.log(now, app, `Preuve retirée : ${proof.title}`));
    return true;
  }

  // ---------- Bilan ----------

  /** Les faits du mois qui commence à `start` et finit avant `end`. */
  /** Le texte ne passe pas dans le journal : il peut décrire une faille. */
  async addNote(app: { id: string; name: string }, item: string, text: string, now: number): Promise<void> {
    await this.db.write(
      ['INSERT INTO note (app_id, item, at, text) VALUES (?, ?, ?, ?)', app.id, item, now, text],
      [
        'DELETE FROM note WHERE app_id = ?1 AND item = ?2 AND id NOT IN (SELECT id FROM note WHERE app_id = ?1 AND item = ?2 ORDER BY id DESC LIMIT ?3)',
        app.id,
        item,
        KEEP_NOTES,
      ],
      [
        'DELETE FROM note WHERE app_id = ?1 AND id NOT IN (SELECT id FROM note WHERE app_id = ?1 ORDER BY id DESC LIMIT ?2)',
        app.id,
        MAX_NOTES,
      ],
    );
  }

  async removeNote(appId: string, id: number): Promise<boolean> {
    const [found] = await this.db.all<{ id: number }>('SELECT id FROM note WHERE app_id = ? AND id = ?', appId, id);
    if (found) await this.db.write(['DELETE FROM note WHERE id = ?', id]);
    return found !== undefined;
  }

  async month(appId: string, start: number, end: number): Promise<MonthView> {
    const [probes, outages, states, places, proofs, versions, activity, report] = await Promise.all([
      this.db.all<{ total: number | null; good: number; days: number; first: number }>(
        'SELECT SUM(total) AS total, SUM(good) AS good, COUNT(*) AS days, MIN(day) AS first FROM probe_day WHERE app_id = ? AND day >= ? AND day < ?',
        appId,
        start / DAY,
        end / DAY,
      ),
      this.db.all<{ from_at: number; to_at: number | null }>(
        'SELECT from_at, to_at FROM outage WHERE app_id = ? AND from_at < ? AND (to_at IS NULL OR to_at >= ?) ORDER BY from_at',
        appId,
        end,
        start,
      ),
      this.db.all<{ item: string; at: number; state: string }>(
        "SELECT item, at, state FROM item_state WHERE app_id = ? AND at < ? AND (item = 'backup' OR substr(item, 1, 6) = 'place:') ORDER BY at",
        appId,
        end,
      ),
      this.db.all<{ id: string; name: string }>('SELECT id, name FROM place WHERE app_id = ?', appId),
      this.db.all<ProofRow>('SELECT * FROM proof WHERE app_id = ? AND at >= ? AND at < ? ORDER BY at, id', appId, start, end),
      this.db.all<{ version: string; since: number }>(
        'SELECT version, since FROM version WHERE app_id = ? AND since >= ? AND since < ? ORDER BY since',
        appId,
        start,
        end,
      ),
      this.db.all<{ count: number | null }>(
        'SELECT SUM(activity) AS count FROM history WHERE app_id = ? AND day >= ? AND day < ?',
        appId,
        start / DAY,
        end / DAY,
      ),
      this.db.all<{ body: string | null }>('SELECT body FROM report WHERE app_id = ?', appId),
    ]);
    /** Les moments en panne qui touchent ce mois, même commencés avant. */
    const troubles = (item: string) => {
      const list = states.filter((s) => s.item === item);
      return list.flatMap((s, i) => {
        const to = list[i + 1]?.at ?? null;
        return s.state !== 'bad' || (to !== null && to < start) ? [] : [{ from: iso(s.at), to: isoOr(to) }];
      });
    };
    const [p] = probes;
    const backup = states.find((s) => s.item === 'backup');
    const body = report[0]?.body ? (JSON.parse(report[0].body) as Report) : null;
    const count = activity[0]?.count ?? null;
    return {
      month: iso(start).slice(0, 7),
      probes: p?.total ? { total: p.total, good: p.good, days: p.days, since: iso(p.first * DAY).slice(0, 10) } : null,
      outages: [
        ...outages.map((o) => ({ name: null, from: iso(o.from_at), to: isoOr(o.to_at) })),
        ...places.flatMap(({ id, name }) => troubles(`place:${id}`).map((t) => ({ name, ...t }))),
      ],
      backup: backup ? { since: backup.at >= start ? iso(backup.at) : null, troubles: troubles('backup') } : null,
      proofs: proofs.map(proofView),
      versions: versions.map((v) => ({ version: v.version, since: iso(v.since) })),
      activity: count === null ? null : { label: body?.activity?.label ?? 'visites', count },
    };
  }

  // ---------- Notifications ----------

  async alerts(): Promise<Alert[]> {
    const rows = await this.db.all<{
      app_id: string;
      key: string;
      title: string;
      since: number;
      announced_at: number | null;
      told: string | null;
    }>('SELECT * FROM alert ORDER BY since, key');
    return rows.map((r) => ({ appId: r.app_id, key: r.key, title: r.title, since: r.since, announcedAt: r.announced_at, told: r.told }));
  }

  async watch(appId: string, points: { key: string; title: string }[], now: number): Promise<void> {
    await this.writeAll(
      points.map((p) => ['INSERT INTO alert (app_id, key, title, since) VALUES (?, ?, ?, ?)', appId, p.key, p.title, now]),
    );
  }

  /** `told` : ce que dit cette annonce, pour reconnaître la suivante. */
  async announced(appId: string, keys: string[], now: number, told: string | null = null): Promise<void> {
    await this.writeAll(
      keys.map((key) => ['UPDATE alert SET announced_at = ?, told = ? WHERE app_id = ? AND key = ?', now, told, appId, key]),
    );
  }

  async forget(appId: string, keys: string[]): Promise<void> {
    await this.writeAll(keys.map((key) => ['DELETE FROM alert WHERE app_id = ? AND key = ?', appId, key]));
  }

  /** Le redémarrage reçu à `at` est annoncé, avec ceux d'avant qui attendaient encore. Un plus récent reste à dire. */
  async bootTold(appId: string, at: number, now: number): Promise<void> {
    await this.db.write(['UPDATE start SET told_at = ? WHERE app_id = ? AND told_at IS NULL AND at <= ?', now, appId, at]);
  }

  // ---------- Version du script ----------

  async release(): Promise<Known | null> {
    const [r] = await this.db.all<{ version: string | null; sha256: string; security: string | null; failing_since: number | null }>(
      'SELECT version, sha256, security, failing_since FROM script_release',
    );
    if (!r) return null;
    const { version, sha256, security } = r;
    return { release: version === null ? null : { version, sha256, security }, failingSince: r.failing_since };
  }

  /** Vrai s'il est temps de la relire. Sans serveur suivi, Vigie ne demande rien à personne. */
  async releaseDue(readBefore: number, failedBefore: number): Promise<boolean> {
    const [r] = await this.db.all<{ due: number }>(
      `SELECT 1 AS due WHERE NOT EXISTS (SELECT 1 FROM script_release WHERE tried_at > CASE WHEN failing_since IS NULL THEN ? ELSE ? END)
       AND EXISTS (SELECT 1 FROM report WHERE body LIKE '%"id":"uptime"%')`,
      readBefore,
      failedBefore,
    );
    return r !== undefined;
  }

  /** Une lecture ratée (`null`) garde la version connue. */
  async released(r: Release | null, now: number): Promise<void> {
    await this.db.write([
      `INSERT INTO script_release (id, version, sha256, security, tried_at, failing_since) VALUES (1, ?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (id) DO UPDATE SET version = COALESCE(?1, version), sha256 = COALESCE(?2, sha256),
         security = CASE WHEN ?1 IS NULL THEN security ELSE ?3 END, tried_at = ?4,
         failing_since = CASE WHEN ?1 IS NULL THEN COALESCE(failing_since, ?5) END`,
      r?.version ?? null,
      r?.sha256 ?? null,
      r?.security ?? null,
      now,
      r ? null : now,
    ]);
  }

  async releaseTold(version: string): Promise<boolean> {
    const [r] = await this.db.all<{ told: string | null }>('SELECT told FROM script_release');
    return r?.told === version;
  }

  async tellRelease(version: string): Promise<void> {
    await this.db.write(['UPDATE script_release SET told = ?', version]);
  }

  /** Une ligne par jour et par motif, pas une toutes les 5 minutes. */
  async undelivered(channel: string, why: string, now: number): Promise<void> {
    const text = `Notification non envoyée par ${channel} : ${why}`;
    await this.db.write([
      'INSERT INTO log (at, text) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM log WHERE text = ? AND at > ?)',
      now,
      text,
      text,
      now - DAY,
    ]);
  }

  /** D1 refuse un lot vide. */
  private async writeAll(statements: Statement[]): Promise<void> {
    if (statements.length) await this.db.write(...statements);
  }

  /** Réglages chiffrés, par identifiant. */
  async settings(): Promise<Map<string, string>> {
    const rows = await this.db.all<{ id: string; sealed: string }>('SELECT id, sealed FROM setting');
    return new Map(rows.map((r) => [r.id, r.sealed]));
  }

  /** `text` : ce qu'en dit le journal, s'il y a quelque chose à en dire. */
  async saveSetting(id: string, sealed: string, text: string | null, now: number): Promise<void> {
    await this.db.write(
      ['INSERT INTO setting (id, sealed) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET sealed = excluded.sealed', id, sealed],
      ...(text === null ? [] : [['INSERT INTO log (at, text) VALUES (?, ?)', now, text] satisfies Statement]),
    );
  }

  async dropSetting(id: string, text: string, now: number): Promise<void> {
    await this.db.write(
      ['INSERT INTO log (at, text) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM setting WHERE id = ?)', now, text, id],
      ['DELETE FROM setting WHERE id = ?', id],
    );
  }

  /** Garde la base petite. Les versions restent : il y en a peu et leur date sert longtemps. */
  async tidy(now: number): Promise<void> {
    await this.db.write(
      ['DELETE FROM probe_day WHERE day <= ?', Math.floor(now / DAY) - KEEP_HISTORY_DAYS],
      ['DELETE FROM history WHERE day <= ?', Math.floor(now / DAY) - KEEP_HISTORY_DAYS],
      ['DELETE FROM activity WHERE hour <= ?', Math.floor(now / HOUR) - 48],
      ['DELETE FROM outage WHERE to_at IS NOT NULL AND to_at < ?', now - KEEP_HISTORY_DAYS * DAY],
      ['DELETE FROM log WHERE at < ?', now - KEEP_LOG_DAYS * DAY],
      ['DELETE FROM deploy_window WHERE from_at < ?', now - KEEP_LOG_DAYS * DAY],
      // Le dernier reste : sans lui, le redémarrage suivant passerait pour le premier.
      ['DELETE FROM start WHERE at < ? AND at < (SELECT MAX(s.at) FROM start s WHERE s.app_id = start.app_id)', now - UPTIME_DAYS * DAY],
      // Le dernier changement reste, même ancien : c'est lui qui dit depuis quand.
      [
        `DELETE FROM item_state WHERE at < ? AND at <
           (SELECT MAX(n.at) FROM item_state n WHERE n.app_id = item_state.app_id AND n.item = item_state.item)`,
        now - KEEP_LOG_DAYS * DAY,
      ],
    );
  }
}
