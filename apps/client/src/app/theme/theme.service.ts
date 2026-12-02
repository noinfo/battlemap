import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';
import type { ThemeInfo } from './theme-info';
import { DEFAULT_THEME_ID, THEMES } from './themes.generated';

/** Same key as the start script in index.html, which applies the look before the first paint. */
export const THEME_KEY = 'battlemap:theme';
const LINK_ID = 'theme-css';

/** Nothing chosen on this device: Paper, light or dark like the device (also in index.html). */
export const AUTO = 'auto';
export const AUTO_DARK_THEME_ID = 'paper-dark';
const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * The look of the app on this device (D18). Until someone picks a look, Paper follows the
 * device's light/dark setting (and switches along when it changes); a picked look is remembered
 * on this device. The default theme's tokens are part of the global styles; any other theme is
 * one stylesheet (`/themes/<id>/theme.css`) scoped to `:root[data-theme="<id>"]`, loaded only
 * when needed.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  readonly themes: readonly ThemeInfo[] = THEMES;
  /** The look in use right now. */
  readonly current = signal(DEFAULT_THEME_ID);
  /** What was chosen on this device: a theme id, or `auto` (follow the device). */
  readonly choice = signal<string>(AUTO);
  private readonly darkQuery = this.document.defaultView?.matchMedia?.(DARK_QUERY);

  constructor() {
    // index.html already applied the look; adopt it (a saved theme that no longer exists → auto).
    const saved = this.read();
    if (saved && this.info(saved)) this.choice.set(saved);
    this.apply(this.effective());
    this.darkQuery?.addEventListener?.('change', () => {
      if (this.choice() === AUTO) this.apply(this.effective());
    });
  }

  info(id: string): ThemeInfo | undefined {
    return this.themes.find((t) => t.id === id);
  }

  /** Pick a look for this device, or `auto` to follow the device's light/dark setting again. */
  select(id: string): void {
    if (id !== AUTO && !this.info(id)) return;
    this.choice.set(id);
    this.write(id);
    this.apply(this.effective());
  }

  private effective(): string {
    const choice = this.choice();
    if (choice !== AUTO) return choice;
    return this.darkQuery?.matches && this.info(AUTO_DARK_THEME_ID)
      ? AUTO_DARK_THEME_ID
      : DEFAULT_THEME_ID;
  }

  private apply(id: string): void {
    this.current.set(id);
    const root = this.document.documentElement;
    const old = this.document.getElementById(LINK_ID);
    if (id === DEFAULT_THEME_ID) {
      root.removeAttribute('data-theme');
      old?.remove();
      return;
    }
    const href = `themes/${id}/theme.css?v=${this.info(id)?.version ?? ''}`;
    if (old?.getAttribute('href') === href) {
      root.setAttribute('data-theme', id);
      return;
    }
    // Switch only once the new stylesheet is there, so nothing flashes half-styled.
    const link = this.document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = link.onerror = () => {
      if (this.current() !== id) return link.remove();
      old?.remove();
      link.id = LINK_ID;
      root.setAttribute('data-theme', id);
    };
    this.document.head.appendChild(link);
  }

  private read(): string | null {
    try {
      return localStorage.getItem(THEME_KEY);
    } catch {
      return null;
    }
  }

  private write(id: string): void {
    try {
      if (id === AUTO) localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, id);
    } catch {
      /* private mode: the look just isn't remembered */
    }
  }
}
