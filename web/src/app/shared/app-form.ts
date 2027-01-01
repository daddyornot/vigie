import { HttpErrorResponse } from '@angular/common/http';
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
import {
  COLORS,
  ENVS,
  ICONS,
  REBOOT_COMMANDS,
  type AppInput,
  type AppView,
  type Color,
  type Env,
  type PlaceInput,
  type RebootCommand,
  type RebootPlan,
} from '@contract';
import { Action, seen } from '../core/state/action';
import { DashboardStore } from '../core/state/dashboard-store';
import { ENV_NAME, labelOf } from '../core/reading/env';
import { lookFor } from '../core/state/new-app';
import { ActionButton } from './action-button';
import { AppDisc } from './app-disc';
import { EnvTag } from './env-tag';
import { Icon } from './icon';
import { StatusLine } from './status-line';

/** Tout ce que l'écran sait d'une appli, sauf sa clé. */
type Draft = Omit<AppInput, 'rebootSteps' | 'bootMinutes' | 'returnMinutes' | 'rebootPlan'> & {
  healthUrl: string;
  env: Env;
  places: PlaceInput[];
  rebootSteps: string;
  bootMinutes: string;
  returnMinutes: string;
  /** Le plan de redémarrage, avec des champs vides à la place de `null`. */
  plan: Pick<RebootPlan, 'hosts' | 'backups' | 'self'> & { commands: Record<RebootCommand, string>; expected: string; console: string };
};

const draftOf = (app?: AppView): Draft['plan'] => {
  const plan = app?.rebootPlan;
  const commands = Object.fromEntries(REBOOT_COMMANDS.map((c) => [c, plan?.commands[c] ?? ''])) as Record<RebootCommand, string>;
  // Jamais réglé : seule cette commande-là est la même partout. Elle reste à valider, et s'efface.
  const blank = !!plan && !plan.hosts.length && !plan.backups.length && REBOOT_COMMANDS.every((c) => !commands[c]);
  return {
    hosts: plan?.hosts ?? [],
    backups: plan?.backups ?? [],
    self: plan?.self ?? false,
    commands: blank ? { ...commands, reboot: 'sudo reboot' } : commands,
    expected: plan?.expected ?? '',
    console: plan?.console ?? '',
  };
};

/** Comme le serveur. */
const MAX_PLACES = 10;
const MAX_STEPS = 500;
const BOOT_MINUTES = [5, 10, 15, 20, 30, 60];
const RETURN_MINUTES = [10, 15, 30, 60];
const MAX_COMMAND = 300;
/** Les tâches qui ressemblent à une sauvegarde. Un script suivi est toujours proposé. */
const BACKUP = /sauv|backup|dump/i;
const NO_MAIL = /^(?![^]*\S@\S+\.\S)/;
const MAIL = { message: 'Pas d’adresse e-mail ni de « compte@serveur ».' };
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
    pattern(app.rebootSteps, NO_MAIL, MAIL);
    for (const c of REBOOT_COMMANDS) {
      maxLength(app.plan.commands[c], MAX_COMMAND, { message: `${MAX_COMMAND} caractères au plus.` });
      pattern(app.plan.commands[c], NO_MAIL, MAIL);
    }
    maxLength(app.plan.expected, 200, { message: '200 caractères au plus.' });
    pattern(app.plan.console, HTTPS, NOT_HTTPS);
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
          returnMinutes: String(app.returnMinutes),
          plan: draftOf(app),
        }
      : {
          name: '',
          ...lookFor(this.store.apps()),
          healthUrl: '',
          env: 'production',
          places: [],
          rebootSteps: '',
          bootMinutes: '10',
          returnMinutes: '15',
          plan: draftOf(),
        };
  }

  /** Les choix proposés, plus celui déjà réglé s'il est autre. */
  protected readonly delays = computed(() =>
    [...new Set([...BOOT_MINUTES, this.app()?.bootMinutes ?? 10])].sort((a, b) => a - b).map(String),
  );
  protected readonly returns = computed(() =>
    [...new Set([...RETURN_MINUTES, this.app()?.returnMinutes ?? 15])].sort((a, b) => a - b).map(String),
  );
  protected readonly commands: { id: RebootCommand; label: string; example: string }[] = [
    { id: 'backup', label: 'Sauvegarder', example: '/opt/monappli/sauver.sh' },
    { id: 'maintenanceOn', label: 'Activer la maintenance', example: 'sudo touch /srv/maintenance' },
    { id: 'reboot', label: 'Redémarrer', example: 'sudo reboot' },
    { id: 'check', label: 'Contrôler', example: 'docker ps -a' },
    { id: 'maintenanceOff', label: 'Couper la maintenance', example: 'sudo rm /srv/maintenance' },
    { id: 'restore', label: 'Restaurer la sauvegarde', example: '/opt/monappli/restaurer.sh' },
  ];
  protected readonly others = computed(() =>
    this.store
      .apps()
      .filter((a) => a.id !== this.app()?.id && !a.server)
      .map((a) => ({ id: a.id, label: labelOf(a) })),
  );
  /** Tout ce qui ressemble à une sauvegarde, plus ce qui est déjà choisi : on doit pouvoir le décocher. */
  protected readonly backups = computed(() => {
    const found = this.store
      .apps()
      .flatMap((a) => [
        ...(a.report?.backup ? [{ id: a.id, label: `${labelOf(a)}, sauvegarde` }] : []),
        ...a.scripts.map((j) => ({ id: `${a.id}/${j.id}`, label: `${labelOf(a)}, ${j.label}` })),
        ...(a.report?.jobs ?? [])
          .filter((j) => BACKUP.test(j.id + j.label))
          .map((j) => ({ id: `${a.id}/${j.id}`, label: `${labelOf(a)}, ${j.label}` })),
      ]);
    const gone = (this.app()?.rebootPlan.backups ?? []).filter((id) => !found.some((f) => f.id === id));
    return [...found, ...gone.map((id) => ({ id, label: `${id} (n’existe plus)` }))];
  });

  protected toggle(list: 'hosts' | 'backups', id: string, on: boolean): void {
    this.model.update((m) => {
      const rest = m.plan[list].filter((x) => x !== id);
      return { ...m, plan: { ...m.plan, [list]: on ? [...rest, id] : rest } };
    });
  }

  private planOf({ commands, expected, console, ...rest }: Draft['plan']): RebootPlan {
    return {
      ...rest,
      commands: Object.fromEntries(REBOOT_COMMANDS.map((c) => [c, commands[c].trim() || null])) as RebootPlan['commands'],
      expected: expected.trim() || null,
      console: console.trim() || null,
    };
  }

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
        const { rebootSteps, bootMinutes, returnMinutes, plan, ...m } = this.model();
        try {
          await this.save()({
            ...m,
            name: m.name.trim(),
            healthUrl: m.healthUrl.trim() || null,
            places: m.places.map((p) => ({ ...p, name: p.name.trim(), url: p.url.trim() })),
            ...(this.app()?.server
              ? {
                  rebootSteps: rebootSteps.trim() || null,
                  bootMinutes: Number(bootMinutes),
                  returnMinutes: Number(returnMinutes),
                  rebootPlan: this.planOf(plan),
                }
              : {}),
          });
          this.refusal.set('');
        } catch (e) {
          this.refusal.set('Échec');
          const why = e instanceof HttpErrorResponse && e.status === 400 ? (e.error as { error?: string } | null)?.error : undefined;
          this.failure.set(why ?? this.failed());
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
