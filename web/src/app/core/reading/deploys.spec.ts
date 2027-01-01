import { appView, NOW } from '../../testing';
import { ciGuide, deploySteps, printsIn, windowLines } from './deploys';

const now = Date.parse(NOW);
const at = (min: number) => new Date(now + min * 60_000).toISOString();
const PRINT = `SHA256:${'a'.repeat(43)}`;
const server = (script: string | null) => ({ script, update: null, unsure: false, boot: null });
const access = { id: 1, name: 'Smash', prints: [PRINT], tokenAt: NOW };
const window = { id: 1, accessId: 1, access: 'Smash', label: 'Smash 42', link: null, from: at(-40), to: at(-30), closed: true, seen: null };
const seen = { count: 3, firstAt: at(-39), lastAt: at(-35) };
const done = (app: Parameters<typeof appView>[0]) => deploySteps(appView(app), now).map((s) => s.done);

describe('déploiements', () => {
  it('dit ce qui est fait et ce qui reste à faire', () => {
    const none = { accesses: [], windows: [] };
    expect(done({ server: server('1.0.0'), deploys: none })).toEqual([false, false, false, false]);
    expect(done({ server: server(null), deploys: none })[0]).toBe(false);
    expect(done({ server: server('1.10.0'), deploys: { accesses: [access], windows: [] } })).toEqual([true, true, false, false]);
    expect(done({ server: server('1.1.0'), deploys: { accesses: [access], windows: [{ ...window, seen }] } })).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it('prévient si le dernier déploiement n’a pas été reconnu, une fois le script passé', () => {
    const steps = (to: number) =>
      deploySteps(
        appView({
          server: server('1.1.0'),
          deploys: {
            accesses: [access],
            windows: [
              { ...window, to: at(to) },
              { ...window, seen },
            ],
          },
        }),
        now,
      );
    expect(steps(-30)[3]).toMatchObject({ done: false, text: expect.stringContaining('Aucune connexion reconnue') as string });
    expect(steps(-2)[3]?.done).toBe(true);
  });

  it('dit si une fenêtre est ouverte, fermée ou expirée', () => {
    const when = (over: object) => windowLines(appView({ deploys: { accesses: [], windows: [{ ...window, ...over }] } }), now)[0]?.when;
    expect(when({ to: at(5), closed: false })).toContain('ouverte jusqu’à');
    expect(when({})).toContain('fermée à');
    expect(when({ closed: false })).toContain('expirée à');
  });

  it('retrouve les empreintes dans un texte collé', () => {
    expect(printsIn(`256 ${PRINT} ci (ED25519)\n${PRINT}`)).toEqual([PRINT]);
    expect(printsIn('SHA256:court ssh-ed25519 AAAA')).toEqual([]);
  });

  it('donne des commandes sans jeton écrit, à l’endroit prévu par chaque CI', () => {
    const github = ciGuide('github', 'https://vigie.example', 'Smash');
    expect(github.open).toContain('${{ secrets.VIGIE_DEPLOY_TOKEN }}');
    expect(github.open).toContain('https://vigie.example/ingest/report?type=deploy');
    expect(github.close).toContain('if: always()');
    expect(ciGuide('gitlab', 'https://vigie.example', 'Smash').open).toContain('$CI_JOB_URL');
  });
});
