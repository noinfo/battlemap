import { ChangeDetectionStrategy, Component, input, ViewEncapsulation } from '@angular/core';

/**
 * A bar of controls across the top. `main` = header row, `tools` = tool row below it,
 * `options` = the quieter row with options of the chosen tool.
 * Theme hooks: `.ui-toolbar`, `.ui-toolbar--main/--tools/--options`.
 */
@Component({
  selector: 'app-toolbar',
  template: '<ng-content />',
  styleUrl: './toolbar.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': "'ui-toolbar ui-toolbar--' + variant()" },
})
export class UiToolbar {
  readonly variant = input<'main' | 'tools' | 'options'>('main');
}
