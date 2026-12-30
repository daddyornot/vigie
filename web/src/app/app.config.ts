import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import localeFr from '@angular/common/locales/fr';
import { ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  provideRouter,
  withComponentInputBinding,
  PreloadAllModules,
  withInMemoryScrolling,
  withPreloading,
  withViewTransitions,
} from '@angular/router';
import { routes } from './app.routes';
import { onNavigation } from './core/transitions';
import { askForPlainRefusal } from './core/session';

registerLocaleData(localeFr);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useValue: 'fr' },
    provideHttpClient(withInterceptors([askForPlainRefusal])),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
      // Les autres écrans arrivent en silence après le premier : y aller ne fait plus attendre.
      withPreloading(PreloadAllModules),
      withViewTransitions({ skipInitialTransition: true, onViewTransitionCreated: onNavigation }),
    ),
  ],
};
