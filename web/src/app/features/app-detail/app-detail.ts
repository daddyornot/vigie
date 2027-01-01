import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, untracked } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { DashboardStore } from '../../core/state/dashboard-store';
import { ENV_NAME, labelOf, twinOf } from '../../core/reading/env';
import { fold } from '../../core/reading/format';
import { Kept } from '../../core/state/kept';
import { itemsOf, newsLine, rubricsOf, sectionsOf, statusLine, statusTone, summaryOf, type Section } from '../../core/reading/rubrics';
import { fixLinkOf } from '../../core/reading/links';
import { AppDisc } from '../../shared/app-disc';
import { AppLinks } from '../../shared/app-links';
import { EnvTag } from '../../shared/env-tag';
import { Fold } from '../../shared/fold';
import { Icon } from '../../shared/icon';
import { StatusLine } from '../../shared/status-line';
import { DeployPanel } from './deploy-panel';
import { FoldedGroups } from './folded-groups';
import { ItemSheet } from './item-sheet';
import { LinkPanel } from './link-panel';
import { ReminderPanel } from './reminder-panel';
import { TrendsPanel } from './trends-panel';

/** À partir de là, chercher va plus vite que parcourir. */
const FILTER_FROM = 10;

@Component({
  selector: 'app-detail',
  imports: [AppDisc, AppLinks, DeployPanel, EnvTag, Fold, Icon, ItemSheet, LinkPanel, ReminderPanel, RouterLink, StatusLine, TrendsPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'tint()' },
  templateUrl: './app-detail.html',
})
export class AppDetail {
  protected readonly store = inject(DashboardStore);
  /** Lus dans l'adresse : /applis/:id/:rubric?voir=clé. Le bouton retour du navigateur marche donc partout. */
  readonly id = input.required<string>();
  readonly rubric = input<string>();
  readonly voir = input<string>();

  protected readonly app = computed(() => this.store.app(this.id()));
  protected readonly tint = computed(() => {
    const app = this.app();
    return app ? `tinted tint-${app.color} ${app.env}` : '';
  });
  protected readonly status = computed(() => {
    const app = this.app();
    return app ? statusLine(app) : '';
  });
  protected readonly tone = computed(() => {
    const app = this.app();
    return app ? statusTone(app) : 'none';
  });
  protected readonly age = computed(() => {
    const app = this.app();
    return app ? newsLine(app, (at) => this.store.since(at)) : '';
  });
  protected readonly rubrics = computed(() => {
    const app = this.app();
    return app ? rubricsOf(app, this.store.now()) : [];
  });
  protected readonly current = computed(() => this.rubrics().find((r) => r.id === this.rubric()) ?? this.rubrics()[0]);
  protected readonly fix = computed(() => {
    const app = this.app();
    const current = this.current();
    return app && current ? fixLinkOf(app, current.id) : null;
  });
  protected readonly items = computed(() => {
    const app = this.app();
    const current = this.current();
    return app && current ? itemsOf(app, current.id, this.store.now()) : [];
  });
  protected readonly summary = computed(() => {
    const app = this.app();
    const current = this.current();
    return app && current ? summaryOf(app, current.id, this.store.now()) : '';
  });
  /** Un filtre ne suit pas d'une rubrique à l'autre. */
  protected readonly filter = linkedSignal({ source: () => `${this.id()} ${this.current()?.id ?? ''}`, computation: () => '' });
  protected readonly long = computed(() => this.items().length > FILTER_FROM);
  protected readonly sections = computed(() => {
    const words = fold(this.filter()).split(/\s+/).filter(Boolean);
    return sectionsOf(
      this.items().filter((i) => {
        const text = fold(`${i.title} ${i.sub} ${i.group ?? ''}`);
        return words.every((w) => text.includes(w));
      }),
    );
  });
  /** La même appli dans l'autre environnement, pour passer de l'une à l'autre sur la même rubrique. */
  protected readonly twin = computed(() => {
    const app = this.app();
    const twin = app && twinOf(app, this.store.apps());
    return twin && { id: twin.id, env: twin.env, name: ENV_NAME[twin.env] };
  });
  protected readonly item = computed(() => this.items().find((i) => i.key === this.voir()));

  private readonly groups = inject(FoldedGroups);
  private readonly list = computed(() => `${this.id()} ${this.current()?.id ?? ''}`);
  /** Ce qui est à régler ne se replie pas, et un filtre montre tout ce qu'il trouve. */
  protected isOpen(s: Section): boolean {
    return !s.title || s.bad || !!this.filter() || !this.groups.isFolded(this.list(), s.title);
  }
  protected toggle(s: Section): void {
    this.groups.fold(this.list(), s.title, this.isOpen(s));
  }

  constructor() {
    // Arriver sur un élément ouvre son groupe. Ensuite, tu peux le replier.
    effect(() => {
      const key = this.voir();
      const list = this.list();
      if (!key) return;
      untracked(() => {
        const group = this.sections().find((s) => s.items.some((i) => i.key === key));
        if (group?.title) this.groups.fold(list, group.title, false);
      });
    });
    const kept = inject(Kept);
    const id = computed(() => this.app()?.id);
    effect((onCleanup) => {
      const app = id();
      const timer = setTimeout(() => {
        if (app) kept.fetchHistory(app, 30);
      }, 150);
      onCleanup(() => {
        clearTimeout(timer);
      });
    });
    const title = inject(Title);
    effect(() => {
      const app = this.app();
      title.setTitle(`${app ? labelOf(app) : 'Appli introuvable'}, Vigie`);
    });
  }
}
