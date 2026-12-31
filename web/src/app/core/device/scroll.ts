import { DOCUMENT } from '@angular/common';
import { afterNextRender, inject, Injector, Service } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { moveOf, placeOf } from './transitions';

/**
 * Où en était la page, retrouvé au retour arrière. Le routeur sait le faire, mais après le début du passage animé :
 * tout sautait. Ici, la page est à sa place avant la première image.
 */
@Service()
export class ScrollMemory {
  private readonly doc = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly seen = new Map<number, number>();
  private last = 0;
  private from = placeOf(this.router.routerState.snapshot.root);
  /** Position à retrouver. `null` : on avance. */
  private target: number | null = null;

  constructor() {
    const view = this.doc.defaultView;
    if (!view) return;
    view.history.scrollRestoration = 'manual';
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationStart) {
        this.seen.set(this.last, view.scrollY);
        this.last = e.id;
        this.from = placeOf(this.router.routerState.snapshot.root);
        this.target = e.restoredState ? (this.seen.get(e.restoredState.navigationId) ?? 0) : null;
      }
      if (e instanceof NavigationEnd) afterNextRender({ write: () => this.place(view) }, { injector: this.injector });
    });
  }

  private place(view: Window): void {
    const move = moveOf(this.from, placeOf(this.router.routerState.snapshot.root));
    // Dans un même écran, on reste où l'on est. Une fiche ouverte plus haut doit quand même se voir.
    const above = move === 'open' && (this.doc.querySelector('.sheet')?.getBoundingClientRect().top ?? 0) < 0;
    const stays = !above && (move === null || move === 'tab' || move === 'open' || move === 'close');
    const top = this.target ?? (stays ? view.scrollY : 0);
    if (top !== view.scrollY) view.scrollTo({ top, behavior: 'instant' });
  }
}
