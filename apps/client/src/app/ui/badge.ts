import { ChangeDetectionStrategy, Component, input, ViewEncapsulation } from '@angular/core';

export type BadgeTone = 'neutral' | 'highlight' | 'success' | 'info' | 'danger';

/**
 * Small pill: "GM", "Round 2", "Live", "Connected" …
 * Theme hooks: `.ui-badge` and `.ui-badge--<tone>`.
 */
@Component({
  selector: 'app-badge',
  template: '<ng-content />',
  styleUrl: './badge.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': "'ui-badge ui-badge--' + tone()" },
})
export class UiBadge {
  readonly tone = input<BadgeTone>('neutral');
}
