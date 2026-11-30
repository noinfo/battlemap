import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home-page').then((m) => m.HomePage) },
  { path: 'r/:roomId', loadComponent: () => import('./pages/room-page').then((m) => m.RoomPage) },
  { path: '**', redirectTo: '' },
];
