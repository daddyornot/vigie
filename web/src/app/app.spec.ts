import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import type { AppView, MonthView } from '@contract';
import { App } from './app';
import { routes } from './app.routes';
import { DashboardStore } from './core/state/dashboard-store';
import { formatTime } from './core/reading/format';
import { Kept } from './core/state/kept';
import { askForPlainRefusal } from './core/state/session';
import { appView, NOW } from './testing';

describe('Vigie', () => {
  let http: HttpTestingController;
  let page: ComponentFixture<App>;
  const text = () => (page.nativeElement as HTMLElement).textContent.replace(/\s+/g, ' ');
  const element = (selector: string) => (page.nativeElement as HTMLElement).querySelector<HTMLElement>(selector)!;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([askForPlainRefusal])),
        provideHttpClientTesting(),
        provideRouter(routes, withComponentInputBinding()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    page = TestBed.createComponent(App);
    page.detectChanges();
  });

  async function show(apps: AppView[], url = '/') {
    await TestBed.inject(Router).navigateByUrl(url);
    http.expectOne('/api/state').flush({ now: NOW, apps });
    await page.whenStable();
  }

  it('demande un refus lisible quand la session est finie, et le dit', async () => {
    const request = http.expectOne('/api/state');
    expect(request.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
    await page.whenStable();
    expect(text()).toContain('Ta session est terminée');
  });

  it('garde les dernières données quand une actualisation échoue, sans le cacher', async () => {
    await show([appView()]);
    expect(element('h1').textContent).toBe('Tout va bien');
    expect(text()).toContain('Rapport à l’instant');
    TestBed.inject(DashboardStore).reload();
    await Promise.resolve();
    page.detectChanges();
    http.expectOne('/api/state').flush(null, { status: 500, statusText: 'Erreur' });
    await page.whenStable();
    expect(text()).toContain('L’actualisation a échoué');
    // L'âge ne serait plus vrai : on donne l'heure.
    expect(text()).toContain(`, ${formatTime(NOW)}`);
    expect(text()).toContain('Phare');
  });

  it('essaie les notifications et dit quel canal ne marche pas', async () => {
    await TestBed.inject(Router).navigateByUrl('/reglages');
    const requests = async () => {
      page.detectChanges();
      await new Promise((done) => setTimeout(done));
    };
    await requests();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView()] });
    await requests();
    await requests();
    http.expectOne('/api/notifications').flush({ channels: ['ntfy', 'Telegram'], canSave: true, devices: [], setups: [] });
    await page.whenStable();
    expect(text()).toContain('ntfy et Telegram');
    element('.notifications button').click();
    http.expectOne('/api/notifications/test').flush([
      { channel: 'ntfy', error: null },
      { channel: 'Telegram', error: 'réponse 401' },
    ]);
    await page.whenStable();
    expect(text()).toContain('ntfy : envoyé');
    expect(text()).toContain('Telegram : réponse 401');
  });

  it('montre les réglages déjà connus, sans cacher qu’ils n’ont pas pu être actualisés', async () => {
    const kept = TestBed.inject(Kept);
    kept.fetchNotifications();
    const early = http.expectOne('/api/notifications');
    kept.notifications.set({ channels: ['ntfy'], canSave: true, devices: [], setups: [] });
    // Une réponse demandée avant n'efface pas ce qui a été lu depuis.
    early.flush({ channels: ['Telegram'], canSave: true, devices: [], setups: [] });
    await TestBed.inject(Router).navigateByUrl('/reglages');
    const requests = async () => {
      page.detectChanges();
      await new Promise((done) => setTimeout(done));
    };
    await requests();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView()] });
    await requests();
    await requests();
    expect(text()).toContain('Vigie te prévient sur ntfy');
    http.expectOne('/api/notifications').flush(null, { status: 500, statusText: 'Erreur' });
    await page.whenStable();
    expect(text()).toContain('Vigie te prévient sur ntfy');
    expect(text()).toContain('n’ont pas pu être actualisés');
  });

  it('branche un canal, et garde la saisie si le serveur la refuse', async () => {
    await TestBed.inject(Router).navigateByUrl('/reglages');
    const requests = async () => {
      page.detectChanges();
      await new Promise((done) => setTimeout(done));
    };
    const setup = {
      id: 'telegram',
      name: 'Telegram',
      help: 'Colle le jeton.',
      set: null,
      fields: [{ name: 'JETON', label: 'Jeton', placeholder: '' }],
    };
    await requests();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView()] });
    await requests();
    await requests();
    http.expectOne('/api/notifications').flush({ channels: [], canSave: true, devices: [], setups: [setup] });
    await page.whenStable();
    expect(text()).toContain('Pas réglé');
    element('.channel-head button').click();
    const input = element('#JETON') as HTMLInputElement;
    input.value = '123:abc';
    input.dispatchEvent(new Event('input'));
    const submit = () => element('.channel form').dispatchEvent(new Event('submit', { cancelable: true }));
    submit();
    const refused = http.expectOne('/api/notifications/telegram');
    expect(refused.request.body).toEqual({ JETON: '123:abc' });
    refused.flush({ error: 'Jeton refusé.' }, { status: 422, statusText: 'Refus' });
    await page.whenStable();
    expect(element('.channel [role=alert]').textContent).toContain('Jeton refusé.');
    expect(input.value).toBe('123:abc');
    submit();
    http.expectOne('/api/notifications/telegram').flush({ done: true });
    await requests();
    await requests();
    http.expectOne('/api/notifications').flush({ channels: ['Telegram'], canSave: true, devices: [], setups: [{ ...setup, set: 'here' }] });
    await page.whenStable();
    expect(text()).toContain('Vigie te prévient sur Telegram');
    expect(input.value).toBe('');
  });

  it('mène d’un point urgent à son détail', async () => {
    const app = appView({
      status: 'attention',
      report: { v: 1, version: '1', jobs: [{ id: 'relance', label: 'Relances', state: 'failed', detail: 'Messagerie muette' }] },
      points: [{ appId: 'phare', rubric: 'jobs', key: 'relance', title: 'Relances', why: 'Messagerie muette', weight: 2 }],
    });
    await show([app]);
    element('a.point').click();
    await page.whenStable();
    expect(TestBed.inject(Router).url).toBe('/applis/phare/jobs?voir=relance');
    expect(element('#sheet-title').textContent).toBe('Relances');
    expect(element('.sheet').textContent).toContain('En échec');
  });

  it('trouve une ligne sans les accents', async () => {
    await show([appView({ report: { v: 1, version: '1', features: [{ id: 'f', label: 'Événements', state: 'off' }] } })]);
    const search = element('#search') as HTMLInputElement;
    search.value = 'evenements phare';
    search.dispatchEvent(new Event('input'));
    await page.whenStable();
    expect(element('.hits a').textContent).toContain('Événements');
  });

  it('ferme toutes les cartes au départ, et retient celles qu’on ouvre', async () => {
    await show([appView()]);
    expect(element('.card').classList).not.toContain('open');
    element('.card-head').click();
    await page.whenStable();
    expect(element('.card').classList).toContain('open');
    expect(localStorage.getItem('vigie.cards')).toBe('{"phare":true}');
  });

  it('ajoute une appli à partir de sa seule adresse', async () => {
    const sent = () => new Promise((done) => setTimeout(done));
    await show([], '/ajouter');
    const type = (value: string) => {
      (element('#address') as HTMLInputElement).value = value;
      element('form').dispatchEvent(new Event('submit', { cancelable: true }));
      return sent();
    };
    await type('phare');
    await page.whenStable();
    expect(element('#address-error').textContent).toContain('Colle l’adresse');

    await type('phare.example');
    http.expectOne({ method: 'POST', url: '/api/look' }).flush({ ok: false, why: 'Cette adresse ne répond pas.' });
    await sent();
    await page.whenStable();
    expect(element('#address-error').textContent).toContain('ne répond pas');

    await type('phare.example');
    const url = 'https://phare.example/';
    const look = http.expectOne('/api/look');
    expect(look.request.body).toEqual({ url });
    look.flush({ ok: true, url, name: 'Phare', ms: 80, certificateTo: '2027-02-20T08:00:00.000Z' });
    await sent();
    const add = http.expectOne('/api/apps');
    expect(add.request.body).toEqual({ name: 'Phare', color: 'terre', icon: 'lune', healthUrl: url, env: 'production', places: [] });
    add.flush({ id: 'phare', key: 'vigie_abc' });
    await sent();
    http.expectOne('/api/apps/phare/check').flush(null);
    await sent();
    for (const r of http.match('/api/state')) if (!r.cancelled) r.flush({ now: NOW, apps: [appView({ reportAt: null, report: null })] });
    await vi.waitFor(() => {
      expect(element('h1').textContent).toBe('Phare est surveillée');
    }, 2000);
    expect(text()).toContain('Certificat valable jusqu’au 20 févr.');
  });

  it('montre le bilan du mois demandé, et le copie en texte', async () => {
    const copied = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText: copied } });
    await TestBed.inject(Router).navigateByUrl('/applis/phare/bilan?mois=2026-11');
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView()] });
    await new Promise((done) => setTimeout(done));
    page.detectChanges();
    http.expectOne('/api/apps/phare/month/2026-11').flush({
      month: '2026-11',
      probes: { total: 8640, good: 8640, days: 30, since: '2026-11-01' },
      outages: [],
      backup: null,
      proofs: [{ id: 1, title: 'Tester une restauration', at: '2026-11-12T09:00:00.000Z', note: '4 minutes' }],
      versions: [],
      activity: null,
    } satisfies MonthView);
    await page.whenStable();
    expect(element('h1').textContent).toBe('Phare, bilan de novembre 2026');
    expect(text()).toContain('Le site a répondu à chaque contrôle.');
    [...(page.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent.includes('Copier le texte'))!.click();
    await page.whenStable();
    expect(copied).toHaveBeenCalledWith(expect.stringContaining('- 12 nov. : Tester une restauration : 4 minutes'));
    vi.unstubAllGlobals();
  });

  it('ajoute une appli et montre sa clé une fois', async () => {
    await show([], '/ajouter/details');
    const sent = () => new Promise((done) => setTimeout(done));
    const submit = () => element('form').dispatchEvent(new Event('submit', { cancelable: true }));
    submit();
    await page.whenStable();
    expect(text()).toContain('Donne un nom à l’appli.');

    const name = element('#name') as HTMLInputElement;
    name.value = ' Phare ';
    name.dispatchEvent(new Event('input'));
    submit();
    // La page n'est « stable » qu'une fois la réponse reçue : on laisse seulement partir la requête.
    await sent();
    const request = http.expectOne('/api/apps');
    expect(request.request.body).toEqual({ name: 'Phare', color: 'terre', icon: 'lune', healthUrl: null, env: 'production', places: [] });
    request.flush({ id: 'phare', key: 'vigie_abc' });
    await sent();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView()] });
    // La clé vient une fois la réussite montrée sur le bouton.
    await vi.waitFor(() => {
      expect(element('.secret').textContent).toContain('VIGIE_KEY=vigie_abc');
    }, 2000);
  });

  it('modifie une appli sans perdre la saisie pendant une actualisation', async () => {
    const sent = () => new Promise((done) => setTimeout(done));
    await show([appView()], '/applis/phare/modifier');
    const name = element('#name') as HTMLInputElement;
    expect(name.value).toBe('Phare');
    expect((element('#health') as HTMLInputElement).value).toBe('https://phare.example/health');
    name.value = 'Grand phare';
    name.dispatchEvent(new Event('input'));

    TestBed.inject(DashboardStore).reload();
    page.detectChanges();
    await sent();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView()] });
    await page.whenStable();
    expect(name.value).toBe('Grand phare');

    element('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await sent();
    const request = http.expectOne('/api/apps/phare');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      name: 'Grand phare',
      color: 'ciel',
      icon: 'route',
      healthUrl: 'https://phare.example/health',
      env: 'production',
      places: [],
    });
    request.flush(null);
    await sent();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView({ name: 'Grand phare' })] });
    await page.whenStable();
    await vi.waitFor(() => {
      expect(TestBed.inject(Router).url).toBe('/applis/phare/link');
    }, 2000);
  });

  it('mène du détail d’un point à la bonne page de l’espace d’exploitation', async () => {
    const app = appView({
      status: 'attention',
      places: [{ id: 'ops', name: 'Exploitation', url: 'https://ops.example', watched: false, ops: true, probe: null }],
      report: { v: 1, version: '1', pages: { jobs: '/taches' }, jobs: [{ id: 'relance', label: 'Relances', state: 'failed' }] },
      points: [{ appId: 'phare', rubric: 'jobs', key: 'relance', title: 'Relances', why: 'Échec', weight: 2 }],
    });
    await show([app], '/applis/phare/jobs?voir=relance');
    expect(element('.sheet a[target=_blank]').getAttribute('href')).toBe('https://ops.example/taches');
    expect([...(page.nativeElement as HTMLElement).querySelectorAll('.tools app-links a')].map((a) => a.getAttribute('href'))).toEqual([
      'https://phare.example',
      'https://ops.example',
    ]);
  });

  it('coche un rappel, et en ajoute un depuis une idée', async () => {
    const sent = () => new Promise((done) => setTimeout(done));
    const reminder = { id: 7, title: 'Relire les accès', everyMonths: 6, dueOn: '2026-12-20', doneAt: null };
    const app = appView({
      status: 'attention',
      reminders: [reminder],
      points: [
        { appId: 'phare', rubric: 'reminders', key: 'reminder:7', title: 'Relire les accès', why: 'À faire depuis 4 jours.', weight: 2 },
      ],
    });
    await show([app], '/applis/phare/reminders');
    expect(element('.reminder').textContent).toContain('À faire depuis 4 jours.');
    [...(page.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent.includes('Dans une semaine'))!.click();
    await sent();
    http.expectOne({ method: 'POST', url: '/api/apps/phare/reminders/7/later' }).flush(null, { status: 500, statusText: 'Panne' });
    await sent();
    await page.whenStable();
    expect(element('.reminder [role=alert]').textContent).toContain('n’a pas abouti');
    // jsdom ne connaît pas l'ouverture des dialogues.
    Object.assign(HTMLDialogElement.prototype, { showModal: () => undefined, close: () => undefined });
    element('.reminder app-action-button button').click();
    (element('app-proof-dialog input') as HTMLInputElement).value = ' 4 minutes ';
    element('app-proof-dialog form').dispatchEvent(new Event('submit', { cancelable: true }));
    await sent();
    const done = http.expectOne({ method: 'POST', url: '/api/apps/phare/reminders/7/done' });
    expect(done.request.body).toEqual({ note: '4 minutes' });
    done.flush(null);
    await sent();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView({ reminders: [{ ...reminder, dueOn: '2027-06-24', doneAt: NOW }] })] });
    await page.whenStable();
    expect(element('.reminder').textContent).not.toContain('À faire');

    element('[aria-label="Idées"] button').click();
    await page.whenStable();
    element('.sheet form').dispatchEvent(new Event('submit', { cancelable: true }));
    await sent();
    const request = http.expectOne('/api/apps/phare/reminders');
    expect(request.request.body).toEqual({ title: 'Relire le registre des traitements', everyMonths: 12, dueOn: '2027-01-23' });
    request.flush(null);
    await sent();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView()] });
    await page.whenStable();
    expect((element('#reminder-what') as HTMLInputElement).value).toBe('');
  });

  it('garde la nouvelle clé à l’écran quand l’état se rafraîchit', async () => {
    const sent = () => new Promise((done) => setTimeout(done));
    await show([appView({ hasKey: false })], '/applis/phare/link');
    [...(page.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent.includes('Créer une clé'))!.click();
    await sent();
    http.expectOne('/api/apps/phare/key').flush({ id: 'phare', key: 'vigie_abc' });
    await sent();
    http.expectOne('/api/state').flush({ now: NOW, apps: [appView()] });
    await page.whenStable();
    expect(element('.secret').textContent).toContain('VIGIE_KEY=vigie_abc');
  });

  it('montre une tâche qui ne passe plus', async () => {
    const app = appView({
      status: 'attention',
      report: { v: 1, version: '1', jobs: [{ id: 'relance', label: 'Relances', state: 'ok', nextAt: '2026-12-24T08:00:00.000Z' }] },
      points: [{ appId: 'phare', rubric: 'jobs', key: 'relance', title: 'Relances', why: 'Attendue depuis 4 h.', weight: 2 }],
    });
    await show([app], '/applis/phare/jobs?voir=relance');
    expect(text()).toContain('En retard');
    expect(element('.sheet').textContent).toContain('Attendue depuis 4 h.');
  });

  it('recharge les mesures au rapport suivant, et montre un jour entier de panne', async () => {
    // Le nombre de tours avant l'envoi dépend du chargement de l'écran : on attend la requête elle-même.
    const answer = async (url: string, body: object) => {
      for (let i = 0; i < 50; i++) {
        page.detectChanges();
        const [request] = http.match(url);
        if (request) {
          request.flush(body);
          return;
        }
        await new Promise((done) => setTimeout(done, 5));
      }
      throw new Error(`Jamais demandé : ${url}`);
    };
    const history = '/api/apps/phare/history?days=30';
    const days = [{ day: '2026-12-24', metrics: {}, activity: null, probes: { total: 288, good: 0 } }];
    await TestBed.inject(Router).navigateByUrl('/applis/phare/metrics');
    await answer('/api/state', { now: NOW, apps: [appView()] });
    await answer(history, days);
    await page.whenStable();
    expect(element('.plot i.bad').style.height).toBe('100%');

    TestBed.inject(DashboardStore).reload();
    await answer('/api/state', { now: NOW, apps: [appView({ reportAt: '2026-12-24T12:05:00.000Z' })] });
    await answer(history, days);
    await page.whenStable();
  });

  it('mène à la recherche avec « / », même tapé avec Maj', async () => {
    await show([appView()]);
    document.body.append(page.nativeElement as HTMLElement);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', shiftKey: true, bubbles: true }));
    expect(document.activeElement?.id).toBe('search');
  });

  it('dit clairement qu’une appli n’existe pas', async () => {
    await show([appView()], '/applis/inconnue');
    expect(text()).toContain('Appli introuvable');
  });
});
