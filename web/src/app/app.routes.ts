import { inject } from '@angular/core';
import { Router, Routes, type ActivatedRouteSnapshot } from '@angular/router';
import { Home } from './features/home/home';

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: Home, title: 'Vigie' },
  {
    path: 'points',
    loadComponent: () => import('./features/points/points').then((m) => m.Points),
    title: 'Points à régler, Vigie',
  },
  {
    path: 'journal',
    loadComponent: () => import('./features/journal/journal').then((m) => m.Journal),
    title: 'Journal, Vigie',
  },
  {
    path: 'reglages',
    loadComponent: () => import('./features/settings/settings').then((m) => m.Settings),
    title: 'Réglages, Vigie',
  },
  {
    path: 'ajouter',
    loadComponent: () => import('./features/add-app/quick-add').then((m) => m.QuickAdd),
    title: 'Ajouter une appli, Vigie',
  },
  {
    path: 'ajouter/details',
    loadComponent: () => import('./features/add-app/add-app').then((m) => m.AddApp),
    title: 'Ajouter une appli, Vigie',
  },
  {
    path: 'applis/:id/modifier',
    loadComponent: () => import('./features/edit-app/edit-app').then((m) => m.EditApp),
    title: 'Modifier une appli, Vigie',
  },
  {
    path: 'applis/:id/bilan',
    loadComponent: () => import('./features/month/month').then((m) => m.Month),
  },
  {
    path: 'applis/:id/redemarrage',
    loadComponent: () => import('./features/reboot/reboot').then((m) => m.Reboot),
  },
  {
    path: 'applis/:id',
    loadComponent: () => import('./features/app-detail/app-detail').then((m) => m.AppDetail),
  },
  {
    path: 'applis/:id/:rubric',
    loadComponent: () => import('./features/app-detail/app-detail').then((m) => m.AppDetail),
  },
  {
    path: 'applis/:id/:rubric/regler',
    // Un redémarrage a sa propre page, plus complète. Les anciens liens y mènent.
    canActivate: [
      (route: ActivatedRouteSnapshot) =>
        route.queryParamMap.get('voir') !== 'check:reboot' ||
        inject(Router).createUrlTree(['/applis', route.paramMap.get('id'), 'redemarrage']),
    ],
    loadComponent: () => import('./features/guide/guide').then((m) => m.Guide),
  },
  { path: '**', redirectTo: '' },
];
