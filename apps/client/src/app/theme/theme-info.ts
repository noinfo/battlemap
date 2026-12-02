/** One look of the app, read from its folder's theme.json (D18). */
export interface ThemeInfo {
  /** Folder name, e.g. "fantasy-dark". */
  id: string;
  /** Hash of theme.css – part of the stylesheet's address, so updates aren't cached away. */
  version: string;
  name: string;
  description: string;
  scheme: 'light' | 'dark';
  /** Colours for the little preview in the picker. */
  preview: { background: string; surface: string; accent: string; text: string };
}
