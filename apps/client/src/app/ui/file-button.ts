import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  ViewEncapsulation,
} from '@angular/core';

/**
 * A button that opens the file chooser ("Choose picture…"). Looks like `appButton`; emits the
 * chosen file. Content is the button text (icon allowed).
 *
 *   <app-file-button accept="image/*" [busy]="uploading()" (chosen)="upload($event)">
 *     Choose picture…
 *   </app-file-button>
 */
@Component({
  selector: 'app-file-button',
  template: `
    <label
      class="ui-button"
      [class.ui-button--busy]="busy()"
      [class.ui-button--disabled]="disabled() || busy()"
    >
      <ng-content />
      <input
        type="file"
        class="ui-file-button__input"
        [accept]="accept()"
        [disabled]="disabled() || busy()"
        (change)="pick($any($event.target))"
      />
    </label>
  `,
  styles: `
    .ui-file-button__input {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
      pointer-events: none;
    }
    .ui-button--disabled {
      opacity: var(--disabled-opacity);
      cursor: not-allowed;
    }
    .ui-button--busy {
      cursor: wait;
    }
    .ui-button:focus-within {
      outline: 3px solid var(--focus-ring);
      outline-offset: 2px;
    }
  `,
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ui-file-button' },
})
export class UiFileButton {
  readonly accept = input('');
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Shows a busy cursor and blocks choosing (e.g. while uploading). */
  readonly busy = input(false, { transform: booleanAttribute });
  readonly chosen = output<File>();

  pick(field: HTMLInputElement): void {
    const file = field.files?.[0];
    field.value = ''; // choosing the same file again still fires
    if (file) this.chosen.emit(file);
  }
}
