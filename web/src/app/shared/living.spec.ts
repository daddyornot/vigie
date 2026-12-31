import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Action } from '../core/state/action';
import { DashboardStore } from '../core/state/dashboard-store';
import { appView, NOW } from '../testing';
import { ActionButton } from './action-button';
import { AppDisc } from './app-disc';
import { Fold } from './fold';
import { LiveText } from './live-text';

describe('composants vivants', () => {
  it('le texte ne bouge que lorsqu’il change', async () => {
    const page = TestBed.createComponent(LiveText);
    const host = page.nativeElement as HTMLElement;
    page.componentRef.setInput('text', 'Tout va bien');
    await page.whenStable();
    expect(host.textContent).toBe('Tout va bien');
    expect(host.querySelector('.changed')).toBeNull();
    page.componentRef.setInput('text', '1 point à régler');
    await page.whenStable();
    expect(host.textContent).toBe('1 point à régler');
    expect(host.querySelector('.changed')).not.toBeNull();
  });

  it('un pli fermé est hors de portée', async () => {
    const page = TestBed.createComponent(Fold);
    page.componentRef.setInput('open', false);
    await page.whenStable();
    expect((page.nativeElement as HTMLElement).inert).toBe(true);
    page.componentRef.setInput('open', true);
    await page.whenStable();
    expect((page.nativeElement as HTMLElement).inert).toBe(false);
  });

  it('un bouton dit où en est l’action, sans la lancer deux fois', async () => {
    const page = TestBed.createComponent(ActionButton);
    const action = new Action();
    const shown = async () => {
      page.componentRef.setInput('state', action.step());
      await page.whenStable();
      return (page.nativeElement as HTMLElement).querySelector('.shown')?.textContent;
    };
    page.componentRef.setInput('label', 'Copier');
    page.componentRef.setInput('icon', 'copy');
    expect(await shown()).toBe('Copier');
    let finish = (): void => undefined;
    const first = action.run(() => new Promise<void>((done) => (finish = done)));
    expect(await shown()).toBe('En cours…');
    expect(await action.run(() => Promise.reject(new Error('ne doit pas partir')))).toBe(false);
    finish();
    expect(await first).toBe(true);
    expect(await shown()).toBe('C’est fait');
    expect(await action.run(() => Promise.reject(new Error('non')))).toBe(false);
    expect(await shown()).toBe('Échec');
  });

  it('l’anneau se vide avec l’âge du rapport, et ne prétend rien quand l’actualisation échoue', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(DashboardStore);
    const at = (min: number) => new Date(Date.parse(NOW) - min * 60_000).toISOString();
    const page = TestBed.createComponent(AppDisc);
    const host = page.nativeElement as HTMLElement;
    const show = async (min: number) => {
      const app = appView({ reportAt: at(min) });
      page.componentRef.setInput('app', app);
      page.componentRef.setInput('live', app);
      await page.whenStable();
    };
    const pending = show(7.5);
    TestBed.tick();
    http.expectOne('/api/state').flush({ now: NOW, apps: [] });
    await pending;
    const offset = () => Number((host.querySelector('.left') as SVGElement).style.strokeDashoffset);
    expect(offset()).toBeCloseTo(50, 0);
    expect(host.querySelector('.ripple')).toBeNull();
    await show(0);
    expect(offset()).toBeCloseTo(0, 0);
    expect(host.querySelector('.ripple')).not.toBeNull();
    await show(40);
    expect(offset()).toBe(100);

    store.reload();
    TestBed.tick();
    http.expectOne('/api/state').flush(null, { status: 500, statusText: 'Erreur' });
    await page.whenStable();
    expect(host.querySelector('.ring.unknown')).not.toBeNull();
  });
});
