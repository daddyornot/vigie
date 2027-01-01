import { DOCUMENT, inject, Service, signal } from '@angular/core';

/** L'identifiant d'un appareil tel que le serveur le rend : l'adresse d'envoi, elle, est un secret. */
export async function idOf(endpoint: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Cet appareil reçoit-il déjà les notifications ? Retenu le temps de la visite : revenir dans Réglages ne fait rien bouger. */
@Service()
export class ThisDevice {
  private readonly window = inject(DOCUMENT).defaultView;
  /** Ce navigateur sait-il recevoir des notifications ? */
  readonly able = !!this.window && 'PushManager' in this.window && 'serviceWorker' in this.window.navigator;
  /** `undefined` : pas encore lu. */
  readonly here = signal<string | null | undefined>(undefined);
  readonly permission = signal<NotificationPermission>('default');

  async read(): Promise<void> {
    if (!this.able) return;
    this.permission.set(Notification.permission);
    try {
      const registration = await this.window?.navigator.serviceWorker.getRegistration();
      const found = await registration?.pushManager.getSubscription();
      this.here.set(found ? await idOf(found.endpoint) : null);
    } catch {
      this.here.set(null);
    }
  }
}
