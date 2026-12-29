import type { Report } from '../../shared/contract.ts';
import { sqlite } from '../src/node/sqlite.ts';
import { seed } from '../src/demo/data.ts';
import { Store } from '../src/store/store.ts';

export const NOW = Date.parse('2026-12-24T12:00:00Z');
export const MIN = 60_000;

const demo = new Store(sqlite());
await seed(demo, NOW);
const state = await demo.state(NOW);

export const seedReports = (): Report[] => state.apps.flatMap((a) => (a.report ? [a.report] : []));
