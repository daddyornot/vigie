import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import type { Delivery, Notifications } from '@contract';
import { firstValueFrom } from 'rxjs';
import { Action, Reload } from '../../core/state/action';
import { Kept } from '../../core/state/kept';
import { ActionButton } from '../../shared/action-button';
import { StatusLine } from '../../shared/status-line';
import { DevicePanel } from './device-panel';
import { ChannelForm } from './channel-form';

/** Où Vigie prévient : régler chaque canal, et l'essayer avant d'en avoir besoin. */
@Component({
  selector: 'app-notification-panel',
  imports: [ActionButton, ChannelForm, DevicePanel, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (known(); as now) {
      <app-device-panel [devices]="now.devices" (changed)="settings.reload()" />
      <section class="settings" aria-labelledby="notifications-title">
        <h2 id="notifications-title" class="part">Notifications</h2>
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
            <p>Aucun canal n’est réglé : Vigie ne te préviendra de rien. Le plus simple : les activer sur cet appareil, juste au-dessus.</p>
          }
          <div role="status">
            @for (d of results(); track d.channel) {
              <app-status-line [tone]="d.error ? 'bad' : 'good'" [text]="d.channel + ' : ' + (d.error ?? 'envoyé')" />
            }
          </div>
          @if (now.canSave) {
            <ul class="channels">
              @for (s of now.setups; track s.id) {
                <li><app-channel-form [setup]="s" (changed)="settings.reload()" /></li>
              }
            </ul>
          } @else {
            <p>Pour les régler ici, relance une fois la mise en ligne de Vigie : elle crée la clé qui les protège.</p>
          }
        </div>
      </section>
    }
    @if (settings.error()) {
      <div class="settings">
        <p role="alert">
          @if (known()) {
            Les réglages des notifications n’ont pas pu être actualisés : ils ont peut-être changé depuis.
          } @else {
            Les réglages des notifications n’ont pas pu être chargés.
          }
        </p>
        <app-action-button
          class="start"
          label="Réessayer"
          busy="Nouvel essai…"
          done="Rechargé"
          icon="refresh"
          [state]="retry.step()"
          (click)="retry.ask()"
        />
      </div>
    }
  `,
})
export class NotificationPanel {
  private readonly http = inject(HttpClient);
  protected readonly settings = httpResource<Notifications>(() => '/api/notifications');
  private readonly kept = inject(Kept);
  /** Ce qui a déjà été reçu se montre tout de suite : arrivé après coup, ce bloc pousserait la suite de la page. */
  protected readonly known = computed(() => (this.settings.hasValue() ? this.settings.value() : this.kept.notifications()));
  protected readonly retry = new Reload(this.settings);
  protected readonly names = computed(() => new Intl.ListFormat('fr').format(this.known()?.channels ?? []));
  protected readonly sending = new Action();
  protected readonly results = signal<Delivery[]>([]);

  constructor() {
    effect(() => {
      if (this.settings.hasValue()) this.kept.notifications.set(this.settings.value());
    });
  }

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
