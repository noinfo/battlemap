import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { Icon } from '../ui/icon';
import { AUTO, AUTO_DARK_THEME_ID, ThemeService } from './theme.service';
import { DEFAULT_THEME_ID } from './themes.generated';

/**
 * List of looks to choose from, each with a small preview in its own colours. Used on the start
 * page and in the room's "Look" menu. Theme hooks: `.ui-theme-option` (D18).
 */
@Component({
  selector: 'app-theme-picker',
  imports: [Icon],
  template: `
    <div class="options" role="radiogroup" aria-label="Look">
      <button
        type="button"
        role="radio"
        class="ui-theme-option"
        [class.ui-theme-option--current]="theme.choice() === auto"
        [attr.aria-checked]="theme.choice() === auto"
        title="Paper, light or dark like this device's setting – switches along when that changes"
        (click)="choose(auto)"
      >
        <span class="preview split" aria-hidden="true">
          @for (t of autoPreviews; track t.id) {
            <span class="half" [style.background]="t.preview.background">
              <span class="dot" [style.background]="t.preview.accent"></span>
            </span>
          }
        </span>
        <span class="name">Automatic</span>
        <span class="scheme">Like the device</span>
        @if (theme.choice() === auto) {
          <app-icon name="check" class="check" />
        }
      </button>
      @for (t of theme.themes; track t.id) {
        <button
          type="button"
          role="radio"
          class="ui-theme-option"
          [class.ui-theme-option--current]="theme.choice() === t.id"
          [attr.aria-checked]="theme.choice() === t.id"
          [title]="t.description"
          (click)="choose(t.id)"
        >
          <span
            class="preview"
            aria-hidden="true"
            [style.background]="t.preview.background"
            [style.border-color]="t.preview.text"
          >
            <span class="sheet" [style.background]="t.preview.surface">
              <span class="line" [style.background]="t.preview.text"></span>
              <span class="dot" [style.background]="t.preview.accent"></span>
            </span>
          </span>
          <span class="name">{{ t.name }}</span>
          <span class="scheme">{{ t.scheme === 'dark' ? 'Dark' : 'Light' }}</span>
          @if (theme.choice() === t.id) {
            <app-icon name="check" class="check" />
          }
        </button>
      }
    </div>
  `,
  styles: `
    .options {
      display: grid;
      gap: 0.35rem;
    }
    .ui-theme-option {
      display: grid;
      grid-template-columns: auto 1fr auto 1.2rem;
      align-items: center;
      gap: 0.6rem;
      min-height: 2.75rem;
      padding: 0.35rem 0.6rem;
      border: var(--control-border-width) solid var(--border-subtle);
      border-radius: var(--radius-control);
      background: var(--surface);
      color: var(--text);
      text-align: left;
    }
    .ui-theme-option:hover {
      background: var(--control-hover-bg);
    }
    .ui-theme-option--current,
    .ui-theme-option--current:hover {
      border-color: var(--selected-border);
      box-shadow: inset 0 0 0 1px var(--selected-border);
      background: var(--selected-bg);
      color: var(--selected-text);
      font-weight: 600;
    }
    .preview {
      display: grid;
      place-items: center;
      width: 2.6rem;
      height: 1.9rem;
      border: 1px solid;
      border-radius: 6px;
    }
    .split {
      display: flex;
      overflow: hidden;
      padding: 0;
    }
    .half {
      flex: 1;
      height: 100%;
      display: grid;
      place-items: center;
    }
    .sheet {
      display: flex;
      align-items: center;
      gap: 0.2rem;
      width: 1.8rem;
      height: 1.1rem;
      padding: 0 0.2rem;
      border-radius: 3px;
    }
    .line {
      flex: 1;
      height: 0.18rem;
      border-radius: 1px;
    }
    .dot {
      width: 0.45rem;
      height: 0.45rem;
      border-radius: 50%;
    }
    .scheme {
      font-size: 0.8rem;
      font-weight: 400;
      color: var(--text-muted);
    }
    .ui-theme-option--current .scheme {
      color: inherit;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThemePicker {
  protected readonly theme = inject(ThemeService);
  protected readonly auto = AUTO;
  /** Light and dark Paper, for the preview of "Automatic". */
  protected readonly autoPreviews = [DEFAULT_THEME_ID, AUTO_DARK_THEME_ID]
    .map((id) => this.theme.info(id))
    .filter((t) => t !== undefined);
  readonly chosen = output<string>();

  choose(id: string): void {
    this.theme.select(id);
    this.chosen.emit(id);
  }
}
