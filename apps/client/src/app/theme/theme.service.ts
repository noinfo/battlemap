import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';
import type { ThemeInfo } from './theme-info';
import { DEFAULT_THEME_ID, THEMES } from './themes.generated';

/** Same key as the start script in index.html, which applies the look before the first paint. */
export const THEME_KEY = 'battlemap:theme';
const LINK_ID = 'theme-css';

/**
 * The look of the app on this device (D18). The default theme's tokens are part of the global
 * styles; any other theme is one stylesheet (`/themes/<id>/theme.css`) scoped to
 * `:root[data-theme="<id>"]`, loaded only when chosen.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  readonly themes: readonly ThemeInfo[] = THEMES;
  readonly current = signal(DEFAULT_THEME_ID);

  constructor() {
    // index.html already applied the saved look; adopt it (or fall back if it no longer exists).
    const saved = this.read();
    this.apply(this.themes.some((t) => t.id === saved) ? saved! : DEFAULT_THEME_ID, false);
  }

  info(id: string): ThemeInfo | undefined {
    return this.themes.find((t) => t.id === id);
  }

  select(id: string): void {
    if (!this.info(id)) return;
    this.apply(id, true);
  }

  private apply(id: string, save: boolean): void {
    this.current.set(id);
    if (save) this.write(id);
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
      if (id === DEFAULT_THEME_ID) localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, id);
    } catch {
      /* private mode: the look just isn't remembered */
    }
  }
}
