import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * The bar along the bottom: what the current tool does, plus room for controls (zoom).
 * Put the text in `<p class="ui-hint-bar__text">`. Theme hooks: `.ui-hint-bar`, `__text`.
 */
@Component({
  selector: 'app-hint-bar',
  template: '<ng-content />',
  styleUrl: './hint-bar.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ui-hint-bar' },
})
export class UiHintBar {}
