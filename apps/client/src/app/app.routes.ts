import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home-page').then((m) => m.HomePage) },
  { path: 'r/:roomId', loadComponent: () => import('./pages/room-page').then((m) => m.RoomPage) },
  // Developer page: every UI building block in every state (not linked in the app).
  { path: 'ui', loadComponent: () => import('./pages/ui-gallery').then((m) => m.UiGallery) },
  { path: '**', redirectTo: '' },
];
