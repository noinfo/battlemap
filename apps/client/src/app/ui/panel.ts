import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  ViewEncapsulation,
} from '@angular/core';
import { UiButton } from './button';

/**
 * Side panel next to the map (right by default, left for the initiative); a bottom sheet on
 * phones. Title and close button are built in; extra header content goes in `[panelHeader]`:
 *
 *   <app-panel heading="Initiative" side="left" (closed)="…">
 *     <app-badge panelHeader tone="highlight">Round 2</app-badge>
 *     …body…
 *   </app-panel>
 *
 * Theme hooks: `.ui-panel`, `.ui-panel__header`, `.ui-panel__title`, `.ui-panel__close`.
 */
@Component({
  selector: 'app-panel',
  imports: [UiButton],
  template: `
    <aside class="ui-panel__body" [attr.aria-label]="label() || heading()">
      <header class="ui-panel__header">
        <h2 class="ui-panel__title">{{ heading() }}</h2>
        <ng-content select="[panelHeader]" />
        <button
          type="button"
          appButton
          iconOnly
          class="ui-panel__close"
          (click)="closed.emit()"
          title="Close"
          aria-label="Close"
        >
          ✕
        </button>
      </header>
      <ng-content />
    </aside>
  `,
  styleUrl: './panel.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': "'ui-panel ui-panel--' + side()",
    '[style.--panel-width]': 'width()',
    '[style.--sheet-height]': 'sheetHeight()',
  },
})
export class UiPanel {
  readonly heading = input.required<string>();
  /** Accessible name when it should differ from the heading. */
  readonly label = input('');
  /** Right: over the map (GM tools, token). Left: a column next to the map (initiative). */
  readonly side = input<'left' | 'right'>('right');
  readonly width = input('22rem');
  /** Maximum height as a bottom sheet on phones. */
  readonly sheetHeight = input('70%');
  readonly closed = output<void>();
}
