import { DOCUMENT, inject, Injectable, isDevMode, signal } from '@angular/core';
import { Router } from '@angular/router';

/** Proposé par Chrome, Edge et Android. Absent des types du navigateur. */
interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Des écrans qu'on ne fait que lire : recharger n'y perd rien. */
const QUIET = /^\/(?:points|journal)?(?:[?#]|$)/;
const LOOK_EVERY = 10 * 60_000;

/** Vigie comme appli de l'appareil : l'installer, et la garder à jour. */
@Injectable({ providedIn: 'root' })
export class Installed {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly window = this.document.defaultView;
  private readonly offer = signal<InstallPrompt | null>(null);
  private registration: ServiceWorkerRegistration | undefined;
  private looked = 0;
  private asked = false;
  /** Cette page est déjà à jour : le changement de version ne la concerne pas. */
  private settled = false;

  /** L'installation se fait d'un bouton. Sinon, elle passe par le menu du navigateur. */
  readonly canInstall = this.offer.asReadonly();
  readonly standalone = signal(false);
  /** Une version plus récente est téléchargée et attend. */
  readonly ready = signal(false);

  start(): void {
    const { window } = this;
    if (!window || !('matchMedia' in window)) return;
    this.standalone.set(window.matchMedia('(display-mode: standalone)').matches);
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.offer.set(event as InstallPrompt);
    });
    window.addEventListener('appinstalled', () => {
      this.offer.set(null);
      this.standalone.set(true);
    });
    if (isDevMode() || !('serviceWorker' in window.navigator)) return;
    this.register(window.navigator.serviceWorker).catch(() => {
      console.error('Vigie marche, mais ne peut pas être gardée sur cet appareil');
    });
  }

  private async register(worker: ServiceWorkerContainer): Promise<void> {
    worker.addEventListener('controllerchange', () => {
      if (this.settled) return;
      // Un autre onglet a pu lancer la mise à jour : ici, on ne coupe pas une saisie.
      if (this.asked || this.quiet()) this.window?.location.reload();
      else this.ready.set(true);
    });
    const registration = await worker.register('/sw.js', { updateViaCache: 'none' });
    this.registration = registration;
    this.looked = Date.now();
    const follow = (next: ServiceWorker | null) => {
      next?.addEventListener('statechange', () => {
        void this.see(worker);
      });
    };
    follow(registration.installing);
    registration.addEventListener('updatefound', () => {
      follow(registration.installing);
    });
    this.document.addEventListener('visibilitychange', () => {
      if (this.document.hidden && this.registration?.waiting && this.quiet()) this.update();
    });
    void this.see(worker);
  }

  /** Une première installation n'est pas une mise à jour : personne n'utilise encore l'ancienne version. */
  private async see(worker: ServiceWorkerContainer): Promise<void> {
    if (!this.registration?.waiting || !worker.controller) return;
    // Ouverte juste après une mise en ligne, la page est déjà la nouvelle : il ne reste qu'à ranger l'ancienne.
    if (await this.current()) {
      this.settled = true;
      this.registration.waiting.postMessage('apply');
    } else this.ready.set(true);
  }

  /** Les fichiers de cette page sont-ils ceux de la version en ligne ? Dans le doute, non. */
  private async current(): Promise<boolean> {
    try {
      const online = await (await fetch('/', { cache: 'no-store' })).text();
      const files = [...this.document.querySelectorAll('script[src], link[rel="stylesheet"]')].map(
        (e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '',
      );
      return files.length > 0 && files.every((f) => online.includes(`"${f}"`));
    } catch {
      return false;
    }
  }

  private quiet(): boolean {
    return QUIET.test(this.router.url);
  }

  /** Regarde s'il y a une nouvelle version. Appelé à chaque actualisation, sans insister. */
  look(): void {
    if (!this.registration || Date.now() - this.looked < LOOK_EVERY) return;
    this.looked = Date.now();
    this.registration.update().catch(() => undefined);
  }

  update(): void {
    this.asked = true;
    const waiting = this.registration?.waiting;
    if (waiting) waiting.postMessage('apply');
    else this.window?.location.reload();
  }

  async install(): Promise<void> {
    const offer = this.offer();
    // Une proposition ne sert qu'une fois.
    this.offer.set(null);
    await offer?.prompt();
  }
}
