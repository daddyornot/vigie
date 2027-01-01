import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, effect, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AppView, LogEntry } from '@contract';
import { Reload } from '../../core/state/action';
import { DashboardStore } from '../../core/state/dashboard-store';
import { labelOf } from '../../core/reading/env';
import { Kept } from '../../core/state/kept';
import { formatDayName, formatTime } from '../../core/reading/format';
import { ActionButton } from '../../shared/action-button';
import { AppDisc } from '../../shared/app-disc';
import { Icon } from '../../shared/icon';

/** Ce qui a mal tourné se repère sans tout lire. Ces mots viennent du serveur (store.ts). */
const TROUBLE = /^(?:Ne répond plus|Rapport refusé)/;

@Component({
  selector: 'app-journal',
  imports: [ActionButton, AppDisc, Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Journal</h1>
      @if (store.apps().length > 1) {
        <nav class="tabs glide" aria-label="Filtrer par appli">
          <a class="tab" routerLink="/journal" [class.on]="!appli()" [attr.aria-current]="appli() ? null : 'true'">Toutes</a>
          @for (a of store.apps(); track a.id) {
            <a
              class="tab"
              routerLink="/journal"
              [queryParams]="{ appli: a.id }"
              [class.on]="a.id === appli()"
              [attr.aria-current]="a.id === appli() ? 'true' : null"
              >{{ label(a) }}</a
            >
          }
        </nav>
      }
      <p class="muted">Pannes, versions et changements, du plus récent au plus ancien.</p>
      <div class="pane">
        @if (entries.error()) {
          <p role="alert">Le journal n’a pas pu être chargé.</p>
          <app-action-button
            label="Réessayer"
            busy="Nouvel essai…"
            done="Rechargé"
            icon="refresh"
            [state]="retry.step()"
            (click)="retry.ask()"
          />
        } @else {
          @for (d of days(); track d.name) {
            <section class="day">
              <h2>{{ d.name }}</h2>
              <ul class="panel log">
                @for (e of d.entries; track e.id) {
                  <li>
                    @if (e.app; as app) {
                      <app-disc [app]="app" />
                    }
                    <span class="stack">
                      <strong>{{ e.text }}</strong>
                      @if (e.app) {
                        <small
                          ><a [routerLink]="['/applis', e.appId]">{{ e.appName }}</a>
                          @if (e.app.env === 'staging') {
                            (staging)
                          }
                        </small>
                      } @else {
                        <small>{{ e.appName }}</small>
                      }
                    </span>
                    @if (e.bad) {
                      <app-icon class="bad" name="alert" />
                    }
                    <time [attr.datetime]="e.at">{{ e.time }}</time>
                  </li>
                }
              </ul>
            </section>
          } @empty {
            @if (shown()) {
              <p>Rien pour l’instant.</p>
            } @else {
              <p class="sr-only" role="status">Chargement…</p>
              <div class="panel log day ghost" aria-hidden="true"></div>
            }
          }
        }
      </div>
    </div>
  `,
})
export class Journal {
  /** Lue dans l'adresse : /journal?appli=identifiant. */
  readonly appli = input<string>();
  protected readonly store = inject(DashboardStore);
  protected readonly entries = httpResource<LogEntry[]>(() => {
    const appli = this.appli();
    return appli ? `/api/journal?appli=${encodeURIComponent(appli)}` : '/api/journal';
  });
  protected readonly label = labelOf;
  protected readonly retry = new Reload(this.entries);
  private readonly kept = inject(Kept);
  /** `undefined` : on ne sait pas encore. Un filtre qui ne trouve rien dans « Toutes » attend la réponse du serveur. */
  protected readonly shown = computed(() => {
    const appli = this.appli() ?? '';
    const known = this.kept.journal()[appli];
    if (known) return known;
    const some = this.kept.journal()['']?.filter((e) => e.appId === appli);
    return some?.length ? some : undefined;
  });
  protected readonly days = computed(() => {
    const days: { name: string; entries: (LogEntry & { time: string; bad: boolean; app: AppView | undefined })[] }[] = [];
    for (const e of this.shown() ?? []) {
      const name = formatDayName(e.at, this.store.now());
      if (days.at(-1)?.name !== name) days.push({ name, entries: [] });
      days
        .at(-1)
        ?.entries.push({ ...e, time: formatTime(e.at), bad: TROUBLE.test(e.text), app: e.appId ? this.store.app(e.appId) : undefined });
    }
    return days;
  });

  constructor() {
    effect(() => {
      if (!this.entries.hasValue()) return;
      this.kept.keepJournal(untracked(this.appli) ?? '', this.entries.value());
    });
  }
}
