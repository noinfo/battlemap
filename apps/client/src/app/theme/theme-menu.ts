import { ChangeDetectionStrategy, Component, ElementRef, inject, signal } from '@angular/core';
import { UiButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { ThemePicker } from './theme-picker';

/** "Look" button in the room's toolbar with a small menu of themes. Theme hook: `.ui-menu`. */
@Component({
  selector: 'app-theme-menu',
  imports: [UiButton, Icon, ThemePicker],
  template: `
    <button
      type="button"
      appButton
      [pressed]="open()"
      aria-label="Look"
      aria-haspopup="true"
      [attr.aria-expanded]="open()"
      title="Change how the app looks on this device (colours and fonts). Only you see it."
      (click)="open.set(!open())"
    >
      <app-icon name="palette" /><span class="ui-button__label"> Look</span>
    </button>
    @if (open()) {
      <div class="ui-menu" role="dialog" aria-label="Look">
        <p class="note">Only changes this device.</p>
        <app-theme-picker />
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
    }
    .ui-menu {
      position: absolute;
      top: calc(100% + 0.4rem);
      right: 0;
      z-index: 30;
      width: min(17rem, calc(100vw - 1rem));
      padding: 0.6rem;
      border-radius: var(--radius-card);
      background: var(--surface);
      color: var(--text);
      box-shadow: var(--shadow-dialog);
    }
    /* Phones: the button sits on the left, so use the screen's width instead. */
    @media (max-width: 640px) {
      .ui-menu {
        position: fixed;
        top: 5.5rem;
        left: 0.5rem;
        right: 0.5rem;
        width: auto;
      }
    }
    .note {
      margin: 0 0 0.45rem;
      font-size: 0.85rem;
      color: var(--text-muted);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'closeIfOutside($event)',
    '(document:keydown.escape)': 'open.set(false)',
  },
})
export class ThemeMenu {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly open = signal(false);

  closeIfOutside(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node))
      this.open.set(false);
  }
}
