import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  ViewEncapsulation,
} from '@angular/core';

let nextId = 0;

/**
 * Modal dialog with a dimmed backdrop (click outside = close). Buttons at the bottom go in a
 * `<div class="ui-dialog__actions">`.
 *
 * Theme hooks: `.ui-dialog`, `.ui-dialog__backdrop`, `.ui-dialog__title`, `.ui-dialog__actions`.
 */
@Component({
  selector: 'app-dialog',
  template: `
    <div class="ui-dialog__backdrop" (click)="closed.emit()"></div>
    <section
      class="ui-dialog__box"
      role="dialog"
      aria-modal="true"
      [attr.aria-labelledby]="titleId"
    >
      <h2 class="ui-dialog__title" [id]="titleId">{{ heading() }}</h2>
      <ng-content />
    </section>
  `,
  styleUrl: './dialog.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ui-dialog', '(document:keydown.escape)': 'closed.emit()' },
})
export class UiDialog {
  readonly heading = input.required<string>();
  readonly closed = output<void>();
  protected readonly titleId = `ui-dialog-title-${nextId++}`;
}
