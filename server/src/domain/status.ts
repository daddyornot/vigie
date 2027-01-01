import { dueAt } from './reminder.ts';
import { needOf } from './reboot.ts';
import { STARTING } from './server.ts';
import { endings } from './support.ts';
import type { Forecast } from './forecast.ts';
import type { AppStatus, AppView, Backup, Job, Point } from '../../../shared/contract.ts';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Trois rapports manqués de suite. */
export const SILENT_AFTER = 15 * MIN;
/** Une tâche peut durer et le rapport ne passe que toutes les 5 minutes. */
export const LATE_AFTER = 15 * MIN;
/** Au-delà, c'est le contrôle externe lui-même qui ne passe plus. */
export const PROBE_STALE_AFTER = 20 * MIN;

type Facts = Pick<
  AppView,
  | 'id'
  | 'name'
  | 'healthUrl'
  | 'report'
  | 'reportAt'
  | 'refusal'
  | 'ignored'
  | 'probe'
  | 'scripts'
  | 'places'
  | 'reminders'
  | 'certificate'
  | 'restarts'
  | 'server'
>;

/** Assez pour ne pas confondre avec une ou deux relances à la main. */
export const MANY_RESTARTS = 3;

/** Plein d'ici là : à régler vite, puis seulement à surveiller. */
const FULL_SOON = 7;
const FULL_LATER = 21;

const age = (now: number, iso: string) => now - Date.parse(iso);

export function since(ms: number): string {
  const min = Math.floor(ms / MIN);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} jours`;
}

const days = (ms: number) => {
  const n = Math.floor(ms / (24 * 60 * MIN));
  return n > 1 ? `${n} jours` : 'hier';
};

export const backupIsLate = (b: Backup, now: number): boolean => !b.lastAt || age(now, b.lastAt) > b.maxAgeHours * 60 * MIN;

/** Un certificat se renouvelle seul bien avant. À ce stade, le renouvellement est en panne. Les plus courts durent 6 jours. */
const expiresSoon = (c: { from: string; to: string }, now: number) =>
  Date.parse(c.to) - now < Math.min(10 * DAY, (Date.parse(c.to) - Date.parse(c.from)) / 5);

/** Trois fois plus long que d'habitude, et d'au moins 10 minutes : une tâche de 2 secondes qui en prend 7 n'intéresse personne. */
const MUCH_LONGER = 3;
const LONGER_BY = 10 * MIN;
/** Plus longtemps, une maintenance a sans doute été oubliée. */
const MAINTENANCE_FOR = 60 * MIN;
const MIN_RUNS = 3;

/** Une tâche bien plus longue que d'habitude, ou `null`. `at` : l'heure à laquelle on sait où elle en est. */
export function tooLong(j: Job, at: number): string | null {
  const [last, ...before] = j.runs ?? [];
  const usual = before.flatMap((r) => (r.state === 'ok' && r.durationMs !== undefined ? r.durationMs : [])).sort((a, b) => a - b);
  if (!last || usual.length < MIN_RUNS || (j.state !== 'running' && j.state !== 'ok')) return null;
  const middle = usual[Math.floor(usual.length / 2)] ?? 0;
  const took = j.state === 'running' ? at - Date.parse(last.at) : (last.durationMs ?? 0);
  if (took < middle * MUCH_LONGER || took < middle + LONGER_BY) return null;
  const normal = middle < MIN ? 'moins d’une minute' : since(middle);
  return j.state === 'running'
    ? `En cours depuis ${since(took)}, contre ${normal} d’habitude.`
    : `Le dernier passage a duré ${since(took)}, contre ${normal} d’habitude.`;
}

/** Tout ce qui demande une action, du plus grave au moins grave. */
export function pointsOf(a: Facts, now: number, forecasts: Forecast[] = []): Point[] {
  const out: Point[] = [];
  const add = (weight: Point['weight'], rubric: Point['rubric'], key: string, title: string, why: string) =>
    out.push({ appId: a.id, weight, rubric, key, title, why });

  if (a.healthUrl && a.probe) {
    if (age(now, a.probe.at) > PROBE_STALE_AFTER)
      add(
        2,
        'health',
        'probe',
        'Le contrôle externe ne passe plus',
        `Dernier contrôle il y a ${since(age(now, a.probe.at))}. L’état affiché n’est plus sûr.`,
      );
    else if (!a.probe.ok) add(3, 'health', 'probe', `${a.name} ne répond plus`, 'Le site n’a pas répondu au dernier contrôle externe.');
  }

  // Une adresse secondaire en panne n'arrête pas l'appli : à régler vite, sans la dire en panne.
  for (const { id, name, watched, probe } of a.places) {
    if (!watched || !probe) continue;
    const late = age(now, probe.at);
    if (late > PROBE_STALE_AFTER) {
      // Le contrôle s'arrête pour toutes les adresses à la fois : un seul point le dit.
      if (!out.some((p) => p.key === 'probe'))
        add(
          2,
          'health',
          'probe',
          'Le contrôle externe ne passe plus',
          `Dernier contrôle il y a ${since(late)}. L’état affiché n’est plus sûr.`,
        );
    } else if (!probe.ok)
      add(2, 'health', `place:${id}`, `${name} ne répond plus`, 'Cette adresse n’a pas répondu au dernier contrôle externe.');
  }

  if (a.healthUrl && a.certificate && expiresSoon(a.certificate, now)) {
    const left = Date.parse(a.certificate.to) - now;
    add(
      2,
      'health',
      'certificate',
      left > 0 ? 'Le certificat expire bientôt' : 'Le certificat a expiré',
      left > 0
        ? `Il reste ${since(left)}. Ensuite, les navigateurs bloqueront le site. Son renouvellement automatique ne passe plus.`
        : 'Les navigateurs bloquent le site. Il faut renouveler le certificat.',
    );
  }

  const refused = a.refusal && (!a.reportAt || a.refusal.at > a.reportAt) ? a.refusal : null;
  if (refused) add(2, 'link', 'report', 'Rapport refusé', refused.why);
  else if (a.reportAt && age(now, a.reportAt) > SILENT_AFTER)
    add(
      2,
      'link',
      'report',
      'Plus de nouvelles',
      `Dernier rapport il y a ${since(age(now, a.reportAt))}. Les détails affichés datent de ce moment.`,
    );

  if (a.ignored.length)
    add(
      1,
      'link',
      'ignored',
      'Champs ignorés',
      `Cette version de Vigie ne les connaît pas : ${a.ignored.join(', ')}. Le reste est bien suivi.`,
    );

  /** Encore en cours, elle est peut-être bloquée. Terminée, c'est seulement à surveiller. */
  const long = (j: Job, at: number) => {
    const why = out.some((p) => p.rubric === 'jobs' && p.key === j.id) ? null : tooLong(j, at);
    if (why) add(j.state === 'running' ? 2 : 1, 'jobs', j.id, j.label, why);
  };

  const r = a.report;
  if (r) {
    if (a.restarts >= MANY_RESTARTS)
      add(2, 'health', 'restarts', 'Redémarre souvent', `${a.restarts} redémarrages en 6 h${a.server ? '' : ', sans nouvelle version'}.`);
    const update = a.server?.update;
    if (update)
      add(
        update.security ? 2 : 1,
        'health',
        'script',
        update.security ? 'Correctif de sécurité pour le script' : 'Script à mettre à jour',
        `${a.server?.script ? `Version ${a.server.script}` : 'Version sans numéro, donc ancienne'}. La ${update.version} est sortie.`,
      );
    for (const e of endings(r.runtime, now)) add(e.over ? 2 : 1, 'health', e.key, e.title, e.why);
    const b = r.backup;
    if (b) {
      if (!b.lastAt) add(2, 'health', 'backup', 'Aucune sauvegarde', 'L’appli n’a signalé aucune sauvegarde réussie.');
      else if (backupIsLate(b, now))
        add(
          2,
          'health',
          'backup',
          'Sauvegarde en retard',
          `La dernière date d’il y a ${since(age(now, b.lastAt))}, pour ${b.maxAgeHours} h prévues.`,
        );
      if (b.lastAt && !b.remoteOk)
        add(2, 'health', 'backup', 'Pas de copie hors du serveur', 'La sauvegarde n’existe que sur le serveur de l’appli.');
      if (b.restoreOk === false)
        add(2, 'health', 'backup', 'Test de restauration raté', 'La dernière sauvegarde testée n’a pas pu être restaurée.');
    }
    for (const c of r.checks ?? []) {
      const key = `check:${c.id}`;
      // Juste après un redémarrage, ce qui n'est pas encore reparti n'est pas une panne.
      const starting = a.server?.boot && !a.server.boot.over && STARTING.includes(key);
      const pressing = (c.level === 'bad' && !starting) || (c.id === 'reboot' && needOf(r, now)?.priority.level === 'soon');
      if (c.level !== 'ok') add(pressing ? 2 : 1, 'health', key, c.label, c.value);
    }
    const { maintenance } = r.server ?? {};
    if (maintenance?.active && maintenance.since && age(now, maintenance.since) >= MAINTENANCE_FOR)
      add(2, 'health', 'maintenance', 'Maintenance encore active', `Depuis ${since(age(now, maintenance.since))}. Pense à la couper.`);
    for (const f of forecasts) {
      // Déjà presque plein : le contrôle le dit, une prévision n'apprendrait rien.
      if (f.days > FULL_LATER || r.checks?.some((c) => c.id === f.id && c.level === 'bad')) continue;
      const when = f.days < 1 ? 'd’ici demain' : f.days === 1 ? 'dans 1 jour' : `dans ${f.days} jours`;
      add(
        f.days <= FULL_SOON ? 2 : 1,
        'metrics',
        `forecast:${f.id}`,
        `${f.label} : bientôt plus de place`,
        `Au rythme des derniers jours, il n’y en aura plus ${when}.`,
      );
    }
    for (const j of r.jobs ?? []) {
      if (j.state === 'failed') {
        const why = j.failedStep ? `Arrêt à l’étape « ${j.failedStep} ».` : 'La dernière exécution a échoué.';
        add(2, 'jobs', j.id, j.label, j.detail ?? why);
      } else if (j.nextAt && a.reportAt && (j.state === 'ok' || j.state === 'never' || j.state === 'unknown')) {
        // Comparé à l'heure du rapport : une appli muette n'a pas forcément des tâches en retard.
        const late = age(Date.parse(a.reportAt), j.nextAt);
        if (late > LATE_AFTER) add(2, 'jobs', j.id, j.label, `Cette tâche ne passe plus. Son passage est attendu depuis ${since(late)}.`);
      }
      long(j, Date.parse(a.reportAt ?? ''));
    }
    for (const c of r.clients?.items ?? [])
      if (c.status.level !== 'ok')
        add(c.status.level === 'bad' ? 2 : 1, 'clients', c.id, `${c.name} : ${c.status.label.toLowerCase()}`, c.note ?? '');
  }
  for (const s of a.scripts) {
    if (s.state === 'failed') add(2, 'jobs', s.id, s.label, s.detail ?? 'Le dernier passage a échoué.');
    else if (s.nextAt && s.lastAt) {
      const every = Date.parse(s.nextAt) - Date.parse(s.lastAt);
      // La nouvelle n'arrive qu'à la fin du passage. Les 5 % couvrent aussi le changement d'heure pour un script quotidien.
      const late = age(now, s.nextAt);
      if (late > LATE_AFTER + (s.durationMs ?? 0) + every / 20)
        add(2, 'jobs', s.id, s.label, `Ce script ne passe plus. Son passage est attendu depuis ${since(late)}.`);
    }
    long(s, now);
  }
  for (const r of a.reminders) {
    const late = now - dueAt(r.dueOn);
    if (late >= 0)
      add(2, 'reminders', `reminder:${r.id}`, r.title, late < 24 * 60 * MIN ? 'À faire aujourd’hui.' : `À faire depuis ${days(late)}.`);
  }
  return out.sort((x, y) => y.weight - x.weight);
}

/**
 * « ok » exige des nouvelles récentes : sans elles, on ne sait pas, et on le dit. Une appli sans rapport n'est suivie que
 * de l'extérieur : l'écran dit alors « Le site répond », pas plus.
 */
export function statusOf(a: Facts, points: Point[], now: number): AppStatus {
  if (points.some((p) => p.key === 'probe' && p.weight === 3)) return 'down';
  if (!a.reportAt) return points.length ? 'attention' : a.healthUrl && a.probe?.ok ? 'ok' : 'waiting';
  if (age(now, a.reportAt) > SILENT_AFTER) return 'silent';
  return points.length ? 'attention' : 'ok';
}
