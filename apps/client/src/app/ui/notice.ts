import { ChangeDetectionStrategy, Component, input, ViewEncapsulation } from '@angular/core';

/**
 * A short boxed message inside a panel or dialog ("Tokens outside the map are moved …").
 * Theme hooks: `.ui-notice`, `.ui-notice--<tone>`.
 */
@Component({
  selector: 'app-notice',
  template: '<ng-content />',
  styleUrl: './notice.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': "'ui-notice ui-notice--' + tone()" },
})
export class UiNotice {
  readonly tone = input<'warning' | 'info'>('warning');
}
