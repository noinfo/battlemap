import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  ViewEncapsulation,
} from '@angular/core';

/**
 * Short message at the bottom, optionally with one action ("Undo").
 * Theme hooks: `.ui-toast`, `.ui-toast__action`.
 */
@Component({
  selector: 'app-toast',
  template: `
    {{ message() }}
    @if (actionLabel()) {
      <button type="button" class="ui-toast__action" (click)="action.emit()">
        {{ actionLabel() }}
      </button>
    }
  `,
  styleUrl: './toast.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ui-toast', role: 'status' },
})
export class UiToast {
  readonly message = input.required<string>();
  readonly actionLabel = input<string | undefined>(undefined);
  readonly action = output<void>();
}
