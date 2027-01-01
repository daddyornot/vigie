import { HttpClient, httpResource } from '@angular/common/http';
import { computed, DestroyRef, inject, linkedSignal, Service, signal } from '@angular/core';
import type { AppInput, AppView, DeployInput, Look, Point, ReminderInput, State } from '@contract';
import { firstValueFrom, tap } from 'rxjs';
import { formatAgo, formatWhen } from '../reading/format';

/** Une appli vient voir toutes les 30 secondes si on lui demande des nouvelles. */
const ANSWER_WITHIN = 45_000;
const LOOK_EVERY = 5_000;
/** Un rapport aussi récent est déjà frais : Vigie n'en accepterait pas un de plus. */
const FRESH = 30_000;
/** Le temps de lire combien d'applis ont répondu. */
const TOLD_FOR = 12_000;

/** Une demande de nouvelles : combien d'applis sont à jour, et si on attend encore. */
export interface Asked {
  step: 'waiting' | 'told' | 'failed';
  answered: number;
  total: number;
}

export interface NewKey {
  id: string;
  key: string;
}

/** Le jeton d'un accès de déploiement, montré une seule fois. */
export interface NewToken {
  id: number;
  token: string;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** L'état de toutes les applis. Une actualisation ratée garde les dernières données et le signale. */
@Service()
export class DashboardStore {
  private readonly http = inject(HttpClient);
  private over = false;
  private readonly resource = httpResource<State>(() => '/api/state');

  private readonly state = linkedSignal<State | undefined, State | undefined>({
    source: () => (this.resource.hasValue() ? this.resource.value() : undefined),
    computation: (fresh, previous) => fresh ?? previous?.value,
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.over = true));
  }

  readonly error = this.resource.error;
  readonly ready = computed(() => this.state() !== undefined);
  readonly now = computed(() => Date.parse(this.state()?.now ?? '') || Date.now());
  /** Avance entre deux actualisations, à l'heure du serveur : un âge affiché ne se fige pas. */
  private readonly tick = signal(Date.now());
  private readonly offset = computed(() => this.now() - Date.now());
  readonly clock = computed(() => Math.max(this.now(), this.tick() + this.offset()));
  readonly isLoading = this.resource.isLoading;
  readonly apps = computed<AppView[]>(() => this.state()?.apps ?? []);
  /** Du plus grave au moins grave ; à égalité, la production d'abord. */
  readonly points = computed<Point[]>(() =>
    this.apps()
      .toSorted((a, b) => Number(a.env === 'staging') - Number(b.env === 'staging'))
      .flatMap((a) => a.points)
      .sort((a, b) => b.weight - a.weight),
  );

  /** L'âge d'une donnée n'est sûr que si l'état est frais : après un échec, on donne l'heure. */
  since(iso: string): string {
    return this.error() ? formatWhen(iso, Date.now()).toLowerCase() : formatAgo(iso, this.clock());
  }

  advance(): void {
    this.tick.set(Date.now());
  }

  reload(): void {
    this.resource.reload();
  }

  private readonly asking = signal<{ step: Asked['step']; at: number } | null>(null);
  readonly asked = computed<Asked | null>(() => {
    const asking = this.asking();
    if (!asking) return null;
    const apps = this.apps().filter((a) => a.hasKey && a.reportAt);
    return {
      step: asking.step,
      answered: apps.filter((a) => Date.parse(a.reportAt ?? '') >= asking.at - FRESH).length,
      total: apps.length,
    };
  });

  /**
   * Demande un rapport tout de suite à chaque appli, et contrôle les adresses. Vigie ne joint pas les applis : elles viennent
   * voir. L'écran se met à jour au fil des réponses. Rend faux si la demande n'est pas partie.
   */
  async askNews(): Promise<boolean> {
    if (this.asking()?.step === 'waiting') return true;
    const mine = { step: 'waiting' as const, at: this.clock() };
    this.asking.set(mine);
    const end = (step: 'told' | 'failed') => {
      this.asking.set({ ...mine, step });
      void pause(TOLD_FOR).then(() => {
        // Une nouvelle demande a pu partir entre-temps : son message reste.
        if (this.asking()?.at === mine.at) this.asking.set(null);
      });
      return step === 'told';
    };
    try {
      await firstValueFrom(this.http.post('/api/refresh', null));
    } catch {
      return end('failed');
    }
    // Un contrôle raté ne change rien à l'attente : le passage régulier le refera.
    for (const a of this.apps())
      if (a.healthUrl || a.places.some((p) => p.watched)) this.http.post(`/api/apps/${a.id}/check`, null).subscribe({ error: () => {} });
    const all = () => {
      const { answered, total } = this.asked() ?? { answered: 0, total: 0 };
      return answered === total;
    };
    for (let waited = 0; waited < ANSWER_WITHIN && !this.over; waited += LOOK_EVERY) {
      if (all()) break;
      await pause(LOOK_EVERY);
      this.reload();
    }
    return end('told');
  }

  app(id: string): AppView | undefined {
    return this.apps().find((a) => a.id === id);
  }

  add(input: AppInput): Promise<NewKey> {
    return this.send(this.http.post<NewKey>('/api/apps', input));
  }

  /** Ce que Vigie voit d'une adresse, sans rien enregistrer. */
  look(url: string): Promise<Look> {
    return firstValueFrom(this.http.post<Look>('/api/look', { url }));
  }

  /** Contrôle une appli tout de suite, sans attendre le prochain passage. */
  async check(id: string): Promise<void> {
    await this.send(this.http.post(`/api/apps/${id}/check`, null));
  }

  async update(id: string, input: AppInput): Promise<void> {
    await this.send(this.http.put(`/api/apps/${id}`, input));
  }

  renewKey(id: string): Promise<NewKey> {
    return this.send(this.http.post<NewKey>(`/api/apps/${id}/key`, null));
  }

  async revokeKey(id: string): Promise<void> {
    await this.send(this.http.delete(`/api/apps/${id}/key`));
  }

  async remove(id: string): Promise<void> {
    await this.send(this.http.delete(`/api/apps/${id}`));
  }

  addDeploy(id: string, input: DeployInput): Promise<NewToken> {
    return this.send(this.http.post<NewToken>(`/api/apps/${id}/deploys`, input));
  }

  async updateDeploy(id: string, deploy: number, input: DeployInput): Promise<void> {
    await this.send(this.http.put(`/api/apps/${id}/deploys/${deploy}`, input));
  }

  renewDeploy(id: string, deploy: number): Promise<NewToken> {
    return this.send(this.http.post<NewToken>(`/api/apps/${id}/deploys/${deploy}/token`, null));
  }

  async removeDeploy(id: string, deploy: number): Promise<void> {
    await this.send(this.http.delete(`/api/apps/${id}/deploys/${deploy}`));
  }

  async addReminder(id: string, input: ReminderInput): Promise<void> {
    await this.send(this.http.post(`/api/apps/${id}/reminders`, input));
  }

  async updateReminder(id: string, reminder: number, input: ReminderInput): Promise<void> {
    await this.send(this.http.put(`/api/apps/${id}/reminders/${reminder}`, input));
  }

  async reminderDone(id: string, reminder: number, note: string | null): Promise<void> {
    await this.send(this.http.post(`/api/apps/${id}/reminders/${reminder}/done`, { note }));
  }

  async removeProof(id: string, proof: number): Promise<void> {
    await this.send(this.http.delete(`/api/apps/${id}/proofs/${proof}`));
  }

  async addNote(id: string, item: string, text: string): Promise<void> {
    await this.send(this.http.post(`/api/apps/${id}/notes`, { item, text }));
  }

  async removeNote(id: string, note: number): Promise<void> {
    await this.send(this.http.delete(`/api/apps/${id}/notes/${note}`));
  }

  async reminderLater(id: string, reminder: number): Promise<void> {
    await this.send(this.http.post(`/api/apps/${id}/reminders/${reminder}/later`, null));
  }

  async removeReminder(id: string, reminder: number): Promise<void> {
    await this.send(this.http.delete(`/api/apps/${id}/reminders/${reminder}`));
  }

  private send<T>(request: ReturnType<typeof this.http.get<T>>): Promise<T> {
    return firstValueFrom(request.pipe(tap(() => this.reload())));
  }
}
