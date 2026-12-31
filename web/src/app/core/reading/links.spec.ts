import { appView } from '../../testing';
import { fixLinkOf, linksOf } from './links';

describe('liens', () => {
  const place = { id: 'ops', name: 'Exploitation', url: 'https://ops.example/accueil', watched: false, ops: true, probe: null };
  const report = (jobs: string) => ({ v: 1 as const, version: '1', pages: { jobs } });

  it('mène au site et aux autres adresses', () => {
    expect(linksOf(appView({ places: [place] }))).toEqual([
      { name: 'Site', url: 'https://phare.example' },
      { name: 'Exploitation', url: 'https://ops.example/accueil' },
    ]);
    expect(linksOf(appView({ healthUrl: null }))).toEqual([]);
  });

  it('mène à la bonne page, et jamais sur un autre site', () => {
    const url = (jobs: string) => fixLinkOf(appView({ places: [place], report: report(jobs) }), 'jobs')?.url;
    expect(url('/taches?tri=date')).toBe('https://ops.example/taches?tri=date');
    expect(url('//ailleurs.example/x')).toBe(place.url);
    expect(url('https://ailleurs.example')).toBe(place.url);
  });

  it('mène à l’accueil de l’espace sans page connue, et nulle part sans espace', () => {
    expect(fixLinkOf(appView({ places: [place], report: report('/taches') }), 'health')?.url).toBe(place.url);
    expect(fixLinkOf(appView({ places: [place] }), 'reminders')).toBeNull();
    expect(fixLinkOf(appView({ places: [{ ...place, ops: false }] }), 'jobs')).toBeNull();
  });
});
