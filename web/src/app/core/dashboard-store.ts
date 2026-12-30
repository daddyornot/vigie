import { HttpClient, httpResource } from '@angular/common/http';
import { computed, inject, linkedSignal, Service, signal } from '@angular/core';
import type { AppInput, AppView, Look, Point, ReminderInput, State } from '@contract';
import { firstValueFrom, tap } from 'rxjs';
import { formatAgo, formatWhen } from './format';

export interface NewKey {
  id: string;
  key: string;
}

/** L'état de toutes les applis. Une actualisation ratée garde les dernières données et le signale. */
@Service()
export class DashboardStore {
  private readonly http = inject(HttpClient);
  private readonly resource = httpResource<State>(() => '/api/state');

  private readonly state = linkedSignal<State | undefined, State | undefined>({
    source: () => (this.resource.hasValue() ? this.resource.value() : undefined),
    computation: (fresh, previous) => fresh ?? previous?.value,
  });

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
