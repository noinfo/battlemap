import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  input,
  ViewEncapsulation,
} from '@angular/core';

/**
 * Buttons joined into one row, e.g. tools or Undo/Redo. With `choice`, it's a pick-one group
 * (shapes, sizes …): the pressed button gets the solid accent fill.
 *
 *   <app-button-group label="Shape" choice>
 *     <button type="button" appButton [pressed]="shape() === 'line'">Line</button> …
 */
@Component({
  selector: 'app-button-group',
  template: '<ng-content />',
  styleUrl: './button-group.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'group',
    class: 'ui-button-group',
    '[class.ui-button-group--choice]': 'choice()',
    '[class.ui-button-group--spaced]': 'spaced()',
    '[attr.aria-label]': 'label() || null',
  },
})
export class UiButtonGroup {
  readonly label = input('');
  /** Pick-one group: the chosen option is shown in the accent colour. */
  readonly choice = input(false, { transform: booleanAttribute });
  /** Separate buttons with a small gap instead of joining them. */
  readonly spaced = input(false, { transform: booleanAttribute });
}
