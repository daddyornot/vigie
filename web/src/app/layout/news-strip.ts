import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AppView } from '@contract';
import { DashboardStore } from '../core/state/dashboard-store';
import { labelOf } from '../core/reading/env';
import { newsBetween, type News } from '../core/reading/news';
import { AppDisc } from '../shared/app-disc';
import { Icon } from '../shared/icon';

const SHOWN = 3;
const STAYS = 12_000;

/** Annonce ce qui vient de changer, sans interrompre. Reste tant qu'on le lit (souris ou clavier dessus). */
@Component({
  selector: 'app-news-strip',
  imports: [AppDisc, Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'news',
    role: 'status',
    '(pointerenter)': 'hold()',
    '(focusin)': 'hold()',
    '(pointerleave)': 'release()',
    '(focusout)': 'release()',
  },
  template: `
    @for (n of news(); track n.kind + n.app.id + n.point.rubric + n.point.key + n.point.title) {
      <a
        class="news-item"
        [routerLink]="['/applis', n.app.id, n.point.rubric]"
        [queryParams]="n.kind === 'gone' || n.point.rubric === 'link' ? {} : { voir: n.point.key }"
        (click)="news.set([])"
      >
        <app-disc [app]="n.app" />
        <span class="stack">
          <small>{{ n.kind === 'new' ? 'Nouveau point' : 'N’est plus signalé' }}, {{ label(n.app) }}</small>
          <strong>{{ n.point.title }}</strong>
        </span>
        <app-icon [class.bad]="n.kind === 'new'" [class.good]="n.kind === 'gone'" [name]="n.kind === 'new' ? 'alert' : 'check'" />
      </a>
    }
    @if (more()) {
      <a class="button start" routerLink="/points" (click)="news.set([])">Et {{ more() }} de plus</a>
    }
  `,
})
export class NewsStrip {
  protected readonly news = signal<News[]>([]);
  protected readonly more = signal(0);
  protected readonly label = labelOf;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const store = inject(DashboardStore);
    let before: AppView[] | undefined;
    effect(() => {
      if (!store.ready()) return;
      const apps = store.apps();
      const all = before ? newsBetween(before, apps) : [];
      before = apps;
      if (!all.length) return;
      untracked(() => {
        this.news.set(all.slice(0, SHOWN));
        this.more.set(Math.max(0, all.length - SHOWN));
        this.release();
      });
    });
    inject(DestroyRef).onDestroy(() => this.hold());
  }

  protected hold(): void {
    clearTimeout(this.timer);
  }

  protected release(): void {
    this.hold();
    this.timer = setTimeout(() => {
      this.news.set([]);
      this.more.set(0);
    }, STAYS);
  }
}
