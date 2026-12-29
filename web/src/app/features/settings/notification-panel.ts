import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { Delivery, Notifications } from '@contract';
import { firstValueFrom } from 'rxjs';
import { Action } from '../../core/action';
import { ActionButton } from '../../shared/action-button';
import { StatusLine } from '../../shared/status-line';

/** Les canaux réglés sur le serveur, et de quoi les essayer avant d'en avoir besoin. */
@Component({
  selector: 'app-notification-panel',
  imports: [ActionButton, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (settings.hasValue()) {
      <section class="settings" aria-labelledby="notifications-title">
        <h2 id="notifications-title">Notifications</h2>
        <div class="panel notifications">
          @if (names()) {
            <p>Vigie te prévient sur {{ names() }} quand un problème apparaît, puis quand il est réglé.</p>
            <app-action-button
              label="Envoyer un essai"
              busy="Envoi…"
              done="Essai envoyé"
              icon="send"
              [state]="sending.step()"
              (click)="test()"
            />
          } @else {
            <p>Aucun canal n’est réglé : Vigie ne te préviendra de rien.</p>
          }
          <div role="status">
            @for (d of results(); track d.channel) {
              <app-status-line [tone]="d.error ? 'bad' : 'good'" [text]="d.channel + ' : ' + (d.error ?? 'envoyé')" />
            }
          </div>
        </div>
      </section>
    }
  `,
})
export class NotificationPanel {
  private readonly http = inject(HttpClient);
  protected readonly settings = httpResource<Notifications>(() => '/api/notifications');
  protected readonly names = computed(() =>
    this.settings.hasValue() ? new Intl.ListFormat('fr').format(this.settings.value().channels) : '',
  );
  protected readonly sending = new Action();
  protected readonly results = signal<Delivery[]>([]);

  protected async test(): Promise<void> {
    await this.sending.run(async () => {
      this.results.set([]);
      const results = await firstValueFrom(this.http.post<Delivery[]>('/api/notifications/test', null)).catch((): Delivery[] => [
        { channel: 'Vigie', error: 'l’essai n’a pas abouti' },
      ]);
      this.results.set(results);
      if (results.some((d) => d.error)) throw new Error('Un canal n’a pas marché');
    });
  }
}
