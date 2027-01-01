import type { AppView } from '@contract';

export const NOW = '2026-12-24T12:00:00.000Z';

/** Une appli en ordre, à modifier selon le cas testé. */
export const appView = (over: Partial<AppView> = {}): AppView => ({
  id: 'phare',
  name: 'Phare',
  color: 'ciel',
  icon: 'route',
  healthUrl: 'https://phare.example/health',
  env: 'production',
  places: [],
  reminders: [],
  proofs: [],
  notes: [],
  certificate: null,
  status: 'ok',
  points: [],
  report: { v: 1, version: '1.0.0' },
  scripts: [],
  reportAt: NOW,
  refusal: null,
  ignored: [],
  hasKey: true,
  keyAt: NOW,
  probe: { at: NOW, ok: true, ms: 80 },
  uptime: 1,
  restarts: 0,
  rebootSteps: null,
  bootMinutes: 10,
  server: null,
  deploys: { accesses: [], windows: [] },
  outages: [],
  activity: null,
  versions: [{ version: '1.0.0', since: NOW }],
  changes: [],
  ...over,
});
