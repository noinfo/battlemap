import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO, AUTO_DARK_THEME_ID, THEME_KEY, ThemeService } from './theme.service';
import { DEFAULT_THEME_ID, THEMES } from './themes.generated';

const root = () => document.documentElement;
const themeLinks = () =>
  [...document.head.querySelectorAll('link[rel="stylesheet"]')] as HTMLLinkElement[];

/** The browser would fire this once the stylesheet arrived. */
function finishLoading(): void {
  for (const link of themeLinks()) link.onload?.(new Event('load'));
}

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    root().removeAttribute('data-theme');
    themeLinks().forEach((l) => l.remove());
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  /** Pretend the device is set to dark (or light); returns a way to flip it. */
  function deviceDark(dark: boolean) {
    const listeners: (() => void)[] = [];
    const query = {
      matches: dark,
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    };
    vi.stubGlobal('matchMedia', () => query);
    return (next: boolean) => {
      query.matches = next;
      listeners.forEach((fn) => fn());
    };
  }

  const other = THEMES.find((t) => t.id !== DEFAULT_THEME_ID)!;

  it('lists every theme folder, the default first', () => {
    expect(THEMES[0]?.id).toBe(DEFAULT_THEME_ID);
    expect(THEMES.length).toBeGreaterThanOrEqual(2);
  });

  it('starts with the default look and loads no extra stylesheet', () => {
    const theme = TestBed.inject(ThemeService);
    expect(theme.choice()).toBe(AUTO);
    expect(theme.current()).toBe(DEFAULT_THEME_ID);
    expect(themeLinks()).toHaveLength(0);
    expect(root().hasAttribute('data-theme')).toBe(false);
  });

  it('loads a chosen theme, switches once it arrived, and remembers it', () => {
    const theme = TestBed.inject(ThemeService);
    theme.select(other.id);
    expect(localStorage.getItem(THEME_KEY)).toBe(other.id);
    const [link] = themeLinks();
    expect(link?.getAttribute('href')).toBe(`themes/${other.id}/theme.css?v=${other.version}`);
    expect(root().hasAttribute('data-theme')).toBe(false); // not before the stylesheet is there
    finishLoading();
    expect(root().getAttribute('data-theme')).toBe(other.id);
  });

  it('goes back to the default look without a stylesheet, and remembers that choice', () => {
    const theme = TestBed.inject(ThemeService);
    theme.select(other.id);
    finishLoading();
    theme.select(DEFAULT_THEME_ID);
    expect(root().hasAttribute('data-theme')).toBe(false);
    expect(themeLinks()).toHaveLength(0);
    expect(localStorage.getItem(THEME_KEY)).toBe(DEFAULT_THEME_ID);
  });

  it('follows the device: dark Paper on a dark device, switching along', () => {
    const setDark = deviceDark(true);
    const theme = TestBed.inject(ThemeService);
    expect(theme.current()).toBe(AUTO_DARK_THEME_ID);
    setDark(false);
    expect(theme.current()).toBe(DEFAULT_THEME_ID);
    expect(localStorage.getItem(THEME_KEY)).toBeNull(); // following the device isn't a choice
  });

  it('keeps a picked look when the device setting changes; Automatic follows it again', () => {
    const setDark = deviceDark(false);
    const theme = TestBed.inject(ThemeService);
    theme.select(DEFAULT_THEME_ID);
    setDark(true);
    expect(theme.current()).toBe(DEFAULT_THEME_ID);
    theme.select(AUTO);
    expect(theme.current()).toBe(AUTO_DARK_THEME_ID);
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it('ignores unknown themes and drops a saved one that no longer exists', () => {
    localStorage.setItem(THEME_KEY, 'gone-theme');
    const theme = TestBed.inject(ThemeService);
    expect(theme.choice()).toBe(AUTO);
    expect(theme.current()).toBe(DEFAULT_THEME_ID);
    theme.select('nope');
    expect(theme.current()).toBe(DEFAULT_THEME_ID);
  });

  it('keeps the saved theme on the next visit', () => {
    localStorage.setItem(THEME_KEY, other.id);
    const theme = TestBed.inject(ThemeService);
    expect(theme.current()).toBe(other.id);
    finishLoading();
    expect(root().getAttribute('data-theme')).toBe(other.id);
  });
});
