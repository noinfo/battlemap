import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  input,
  ViewEncapsulation,
} from '@angular/core';

export type ButtonVariant = 'default' | 'primary' | 'danger' | 'quiet' | 'link';

/**
 * The app's button. Put it on a native `<button>` (or `<a>`), so keyboard use, forms, `disabled`
 * and screen readers work as usual:
 *
 *   <button type="button" appButton variant="primary">Save</button>
 *   <button type="button" appButton [pressed]="snap()">…</button>   ← toggle (aria-pressed)
 *
 * A `<span class="ui-button__label">` inside is hidden on phones (icon only; keep a title or
 * aria-label). Styled only with theme tokens; themes may hook into `.ui-button` (D18).
 */
@Component({
  selector: 'button[appButton], a[appButton]',
  template: '<ng-content />',
  styleUrl: './button.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'ui-button',
    '[class.ui-button--primary]': "variant() === 'primary'",
    '[class.ui-button--danger]': "variant() === 'danger'",
    '[class.ui-button--quiet]': "variant() === 'quiet'",
    '[class.ui-button--link]': "variant() === 'link'",
    '[class.ui-button--pressed]': 'pressed() === true',
    '[class.ui-button--icon]': 'iconOnly()',
    '[attr.aria-pressed]': 'pressed() ?? null',
  },
})
export class UiButton {
  readonly variant = input<ButtonVariant>('default');
  /** Toggle state; leave unset for ordinary buttons. */
  readonly pressed = input<boolean | undefined>(undefined);
  /** Square button for a single icon (give it an aria-label). */
  readonly iconOnly = input(false, { transform: booleanAttribute });
}
