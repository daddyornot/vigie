import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DOCUMENT, inject, input, isDevMode, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Action } from '../../core/state/action';
import { Installed } from '../../core/device/installed';
import { ActionButton } from '../../shared/action-button';
import { Icon } from '../../shared/icon';
import { StatusLine } from '../../shared/status-line';

type Push = 'looking' | 'on' | 'off' | 'blocked' | 'install' | 'demo' | 'none';

const HELP: Record<Exclude<Push, 'on' | 'off' | 'looking'>, string> = {
  blocked: 'Les notifications de Vigie sont bloquées sur cet appareil. Autorise-les dans les réglages du navigateur, puis reviens ici.',
  install: 'Sur iPhone et iPad, installe d’abord Vigie, puis ouvre-la depuis son icône pour activer les notifications.',
  demo: 'En démonstration, les notifications sur l’appareil ne marchent pas. Elles s’activent une fois Vigie en ligne.',
  none: 'Ce navigateur ne sait pas recevoir les notifications de Vigie. Choisis un autre canal.',
};

/** L'identifiant d'un appareil tel que le serveur le rend : l'adresse d'envoi, elle, est un secret. */
async function idOf(endpoint: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Installer Vigie sur cet appareil, et y recevoir ses notifications. */
@Component({
  selector: 'app-device-panel',
  imports: [ActionButton, Icon, StatusLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="settings" aria-labelledby="device-title">
      <h2 id="device-title">Sur cet appareil</h2>
      <div class="panel notifications">
        @if (installed.standalone()) {
          <app-status-line tone="good" text="Vigie est installée, et se met à jour toute seule" />
        } @else if (installed.canInstall()) {
          <p>Installe Vigie : elle s’ouvre d’un geste, dans sa propre fenêtre, et se met à jour toute seule.</p>
          <button type="button" class="button start" (click)="installed.install()"><app-icon name="plus" />Installer Vigie</button>
        } @else if (apple) {
          <p>Pour installer Vigie : bouton Partager, puis « Sur l’écran d’accueil ».</p>
        } @else {
          <p>Pour installer Vigie : menu du navigateur, puis « Installer » ou « Ajouter à l’écran d’accueil ».</p>
        }
        @switch (push()) {
          @case ('looking') {}
          @case ('on') {
            <app-status-line tone="good" text="Cet appareil reçoit les notifications" />
            <button type="button" class="button start" (click)="stop()">Ne plus les recevoir ici</button>
          }
          @case ('off') {
            <p>Reçois les alertes directement sur cet appareil, même quand Vigie est fermée.</p>
            <app-action-button
              label="Activer les notifications"
              busy="Activation…"
              done="Activées"
              icon="reminders"
              [primary]="true"
              [state]="working.step()"
              (click)="activate()"
            />
          }
          @default {
            <p>{{ help() }}</p>
          }
        }
        @if (problem()) {
          <p class="error" role="alert">{{ problem() }}</p>
        }
      </div>
    </section>
  `,
})
export class DevicePanel {
  private readonly http = inject(HttpClient);
  private readonly window = inject(DOCUMENT).defaultView;
  protected readonly installed = inject(Installed);
  /** Les appareils connus du serveur. */
  readonly devices = input.required<string[]>();
  readonly changed = output();

  protected readonly working = new Action();
  protected readonly problem = signal('');
  /** `undefined` : pas encore lu. */
  private readonly here = signal<string | null | undefined>(undefined);
  private readonly permission = signal<NotificationPermission>('default');
  /** iPadOS se présente comme un Mac, mais avec un écran tactile. */
  protected readonly apple =
    /iPhone|iPad/.test(this.window?.navigator.userAgent ?? '') ||
    (/Macintosh/.test(this.window?.navigator.userAgent ?? '') && (this.window?.navigator.maxTouchPoints ?? 0) > 1);
  private readonly able = !!this.window && 'PushManager' in this.window && 'serviceWorker' in this.window.navigator;
  protected readonly push = computed<Push>(() => {
    if (isDevMode()) return 'demo';
    if (!this.able) return this.apple && !this.installed.standalone() ? 'install' : 'none';
    if (this.permission() === 'denied') return 'blocked';
    const here = this.here();
    if (here === undefined) return 'looking';
    // Le serveur a pu retirer l'appareil : seul ce qu'il sait compte.
    return here && this.devices().includes(here) ? 'on' : 'off';
  });
  protected readonly help = computed(() => {
    const push = this.push();
    return push === 'on' || push === 'off' || push === 'looking' ? '' : HELP[push];
  });

  constructor() {
    if (this.able) void this.read();
  }

  private async read(): Promise<void> {
    this.permission.set(Notification.permission);
    try {
      const registration = await this.window?.navigator.serviceWorker.getRegistration();
      const found = await registration?.pushManager.getSubscription();
      this.here.set(found ? await idOf(found.endpoint) : null);
    } catch {
      this.here.set(null);
    }
  }

  protected async activate(): Promise<void> {
    this.problem.set('');
    await this.working.run(async () => {
      try {
        // Demandé dès le geste : certains navigateurs refusent après une attente.
        this.permission.set(await Notification.requestPermission());
        if (this.permission() !== 'granted') throw new Error('refusé');
        const worker = await this.window?.navigator.serviceWorker.getRegistration();
        if (!worker) throw new Error('pas encore installé');
        const { key } = await firstValueFrom(this.http.post<{ key: string }>('/api/devices/key', null));
        // Un ancien abonnement est lié à l'ancienne clé : on repart de zéro.
        await (await worker.pushManager.getSubscription())?.unsubscribe();
        const made = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const { keys } = made.toJSON();
        await firstValueFrom(this.http.post('/api/devices', { endpoint: made.endpoint, p256dh: keys?.['p256dh'], auth: keys?.['auth'] }));
        this.here.set(await idOf(made.endpoint));
        this.changed.emit();
      } catch (e) {
        const why = e instanceof HttpErrorResponse ? (e.error as { error?: string } | null)?.error : undefined;
        if (this.permission() === 'granted')
          this.problem.set(why ?? 'Les notifications n’ont pas pu être activées. Recharge Vigie, puis réessaie.');
        throw e;
      }
    });
  }

  protected async stop(): Promise<void> {
    this.problem.set('');
    try {
      await firstValueFrom(this.http.delete(`/api/devices/${this.here() ?? ''}`));
      const worker = await this.window?.navigator.serviceWorker.getRegistration();
      await (await worker?.pushManager.getSubscription())?.unsubscribe();
      this.here.set(null);
      this.changed.emit();
    } catch {
      this.problem.set('L’appareil n’a pas pu être retiré. Réessaie.');
    }
  }
}
