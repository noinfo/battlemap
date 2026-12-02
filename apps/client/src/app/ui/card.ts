import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/** A raised box on the page background (start page, join form). Theme hook: `.ui-card`. */
@Component({
  selector: 'app-card',
  template: '<ng-content />',
  styleUrl: './card.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ui-card' },
})
export class UiCard {}
