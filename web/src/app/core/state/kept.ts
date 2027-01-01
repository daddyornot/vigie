import { HttpClient } from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import type { DayView, LogEntry, Notifications } from '@contract';

/**
 * Le journal, les réglages et les mesures déjà reçus, le temps de la visite : revenir sur un écran le montre tout de suite, et il se met
 * à jour ensuite. Rien ici ne dit si une appli va bien.
 */
@Service()
export class Kept {
  private readonly http = inject(HttpClient);
  /** Par filtre : identifiant d'appli, ou vide pour toutes. */
  readonly journal = signal<Readonly<Record<string, LogEntry[]>>>({});
  /** Les réglages des notifications, tels que reçus la dernière fois. */
  readonly notifications = signal<Notifications | undefined>(undefined);
  private readonly days = new Map<string, DayView[]>();

  keepJournal(appli: string, entries: LogEntry[]): void {
    this.journal.update((j) => ({ ...j, [appli]: entries }));
  }

  history(id: string, range: number): DayView[] | undefined {
    return this.days.get(`${id} ${range}`);
  }

  keepHistory(id: string, range: number, days: DayView[]): void {
    this.days.set(`${id} ${range}`, days);
  }

  /** Demandés un peu avant d'en avoir besoin. Un échec ne se dit pas : l'écran refera la demande. */
  fetchJournal(): void {
    if (this.journal()['']) return;
    this.http.get<LogEntry[]>('/api/journal').subscribe({ next: (entries) => this.keepJournal('', entries), error: () => undefined });
  }

  fetchNotifications(): void {
    if (this.notifications()) return;
    this.http.get<Notifications>('/api/notifications').subscribe({
      // Arrivée tard, cette réponse ne remplace pas ce que l'écran Réglages a lu depuis.
      next: (n) => {
        this.notifications.update((known) => known ?? n);
      },
      error: () => undefined,
    });
  }

  fetchHistory(id: string, range: number): void {
    if (this.history(id, range)) return;
    this.http
      .get<DayView[]>(`/api/apps/${id}/history?days=${range}`)
      .subscribe({ next: (days) => this.keepHistory(id, range, days), error: () => undefined });
  }
}
