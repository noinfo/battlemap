import { Component, input, output, signal, type OnInit } from '@angular/core';
import { PLAYER_COLORS } from '../core/identity.service';
import type { RoomConnection } from '../core/room-connection';
import { UI } from '../ui';

/** Change your own name and colour in this room; everyone (and your other devices) sees it. */
@Component({
  selector: 'app-identity-dialog',
  imports: [UI],
  template: `
    <app-dialog heading="Your name and colour" (closed)="closed.emit()">
      <form (submit)="$event.preventDefault(); save()">
        <label for="my-name">Your name</label>
        <input
          id="my-name"
          appField
          [value]="name()"
          (input)="name.set($any($event.target).value)"
          autocomplete="nickname"
          maxlength="30"
          required
        />
        <fieldset>
          <legend>Your colour</legend>
          <app-color-picker
            label="Your colour"
            [colors]="colors"
            [value]="color()"
            (valueChange)="color.set($event)"
          />
        </fieldset>
        <div class="ui-dialog__actions">
          <button type="button" appButton (click)="closed.emit()">Cancel</button>
          <button type="submit" appButton variant="primary" [disabled]="!name().trim()">
            Save
          </button>
        </div>
      </form>
    </app-dialog>
  `,
  styles: `
    form {
      display: grid;
      gap: 0.4rem;
    }
    label,
    legend {
      font-weight: 600;
    }
    fieldset {
      border: 0;
      padding: 0;
      margin: 0.4rem 0 0;
    }
    legend {
      padding: 0;
      margin-bottom: 0.35rem;
    }
  `,
})
export class IdentityDialog implements OnInit {
  readonly connection = input.required<RoomConnection>();
  readonly closed = output<void>();

  readonly colors = PLAYER_COLORS;
  readonly name = signal('');
  readonly color = signal('');

  ngOnInit(): void {
    this.name.set(this.connection().me.name);
    this.color.set(this.connection().me.color);
  }

  save(): void {
    const name = this.name().trim();
    if (!name) return;
    this.connection().setMyIdentity(name, this.color());
    this.closed.emit();
  }
}
