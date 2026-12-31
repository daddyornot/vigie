import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { applyEach, form, FormField, maxLength, pattern, required, submit, validate } from '@angular/forms/signals';
import { COLORS, ENVS, ICONS, type AppInput, type AppView, type Color, type Env, type PlaceInput } from '@contract';
import { Action, seen } from '../core/state/action';
import { DashboardStore } from '../core/state/dashboard-store';
import { ENV_NAME } from '../core/reading/env';
import { lookFor } from '../core/state/new-app';
import { ActionButton } from './action-button';
import { AppDisc } from './app-disc';
import { EnvTag } from './env-tag';
import { Icon } from './icon';
import { StatusLine } from './status-line';

/** Tout ce que l'écran sait d'une appli, sauf sa clé. */
type Draft = Omit<AppInput, 'rebootSteps' | 'bootMinutes'> & {
  healthUrl: string;
  env: Env;
  places: PlaceInput[];
  rebootSteps: string;
  bootMinutes: string;
};

/** Comme le serveur. */
const MAX_PLACES = 10;
const MAX_STEPS = 500;
const BOOT_MINUTES = [5, 10, 15, 20, 30, 60];
const HTTPS = /^https:\/\/[^\s/]+\.[^\s]+$/;
const NOT_HTTPS = { message: 'L’adresse doit commencer par https://' };

/** Nom, environnement, couleur, icône et adresse d'une appli, avec leur aperçu. Sert à l'ajout comme à la modification. */
@Component({
  selector: 'app-app-form',
  imports: [ActionButton, AppDisc, EnvTag, FormField, Icon, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app-form.html',
})
export class AppForm {
  private readonly store = inject(DashboardStore);
  /** Appli à modifier. Absente pour un ajout. */
  readonly app = input<AppView>();
  readonly action = input.required<string>();
  readonly done = input.required<string>();
  readonly failed = input.required<string>();
  readonly save = input.required<(value: AppInput) => Promise<void>>();
  /** C'est enregistré, et la personne a pu le voir. */
  readonly saved = output();

  protected readonly colors = COLORS;
  protected readonly icons = ICONS;
  protected readonly envs = ENVS;
  protected readonly envName = ENV_NAME;

  /** Rempli une fois par appli : une actualisation ne doit pas effacer la saisie en cours. */
  protected readonly model = linkedSignal<string | undefined, Draft>({
    source: () => this.app()?.id,
    computation: (id, previous) => (previous && previous.source === id ? previous.value : untracked(() => this.initial())),
  });
  protected readonly fields = form(this.model, (app) => {
    required(app.name, { message: 'Donne un nom à l’appli.' });
    pattern(app.name, /\S/, { message: 'Donne un nom à l’appli.' });
    maxLength(app.name, 40, { message: '40 caractères au plus.' });
    pattern(app.healthUrl, HTTPS, NOT_HTTPS);
    maxLength(app.rebootSteps, MAX_STEPS, { message: `${MAX_STEPS} caractères au plus.` });
    pattern(app.rebootSteps, /^(?![^]*\S@\S+\.\S)/, { message: 'Pas d’adresse e-mail ni de « compte@serveur ».' });
    applyEach(app.places, (place) => {
      required(place.name, { message: 'Donne un nom à cette adresse.' });
      pattern(place.name, /\S/, { message: 'Donne un nom à cette adresse.' });
      maxLength(place.name, 40, { message: '40 caractères au plus.' });
      required(place.url, { message: 'Indique l’adresse, ou retire-la.' });
      pattern(place.url, HTTPS, NOT_HTTPS);
      validate(place.url, ({ value, valueOf }) =>
        value() && valueOf(app.places).filter((p) => p.url.trim() === value().trim()).length > 1
          ? { kind: 'double', message: 'Cette adresse est déjà dans la liste.' }
          : undefined,
      );
    });
  });
  protected readonly name = computed(() => this.model().name.trim() || 'Sans nom');
  protected readonly sending = new Action();
  protected readonly refusal = signal('');
  private readonly destroyed = inject(DestroyRef);
  private kept = false;
  protected readonly failure = signal('');

  private initial(): Draft {
    const app = this.app();
    return app
      ? {
          name: app.name,
          color: app.color,
          icon: app.icon,
          healthUrl: app.healthUrl ?? '',
          env: app.env,
          places: app.places.map(({ name, url, watched, ops }) => ({ name, url, watched, ops })),
          rebootSteps: app.rebootSteps ?? '',
          bootMinutes: String(app.bootMinutes),
        }
      : { name: '', ...lookFor(this.store.apps()), healthUrl: '', env: 'production', places: [], rebootSteps: '', bootMinutes: '10' };
  }

  /** Les choix proposés, plus celui déjà réglé s'il est autre. */
  protected readonly delays = computed(() =>
    [...new Set([...BOOT_MINUTES, this.app()?.bootMinutes ?? 10])].sort((a, b) => a - b).map(String),
  );
  protected readonly canAdd = computed(() => this.model().places.length < MAX_PLACES);

  /** La première est le plus souvent l'espace d'exploitation : elle est déjà remplie comme telle. */
  protected addPlace(): void {
    this.model.update((m) => {
      const ops = !m.places.some((p) => p.ops);
      return { ...m, places: [...m.places, { name: ops ? 'Espace d’exploitation' : '', url: '', watched: true, ops }] };
    });
  }

  protected removePlace(index: number): void {
    this.model.update((m) => ({ ...m, places: m.places.filter((_, i) => i !== index) }));
  }

  /** Un seul espace d'exploitation par appli : en choisir un libère l'autre. */
  protected chooseOps(index: number, on: boolean): void {
    this.model.update((m) => ({ ...m, places: m.places.map((p, i) => ({ ...p, ops: on && i === index })) }));
  }

  protected taken(color: Color): boolean {
    return this.store.apps().some((a) => a.color === color && a.id !== this.app()?.id);
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.kept) return;
    this.failure.set('');
    this.refusal.set('À corriger');
    this.kept = await this.sending.run(async () => {
      await submit(this.fields, async () => {
        const { rebootSteps, bootMinutes, ...m } = this.model();
        try {
          await this.save()({
            ...m,
            name: m.name.trim(),
            healthUrl: m.healthUrl.trim() || null,
            places: m.places.map((p) => ({ ...p, name: p.name.trim(), url: p.url.trim() })),
            ...(this.app()?.server ? { rebootSteps: rebootSteps.trim() || null, bootMinutes: Number(bootMinutes) } : {}),
          });
          this.refusal.set('');
        } catch {
          this.refusal.set('Échec');
          this.failure.set(this.failed());
        }
      });
      if (this.refusal()) throw new Error('Rien n’est enregistré');
    });
    if (!this.kept) {
      this.fields().errorSummary()[0]?.fieldTree().focusBoundControl();
      return;
    }
    await seen();
    if (!this.destroyed.destroyed) this.saved.emit();
  }
}
