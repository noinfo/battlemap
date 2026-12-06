import { Component, computed, input, linkedSignal } from '@angular/core';
import {
  cleanStatuses,
  MAX_STATUSES,
  STATUS_MAX_LENGTH,
  statusSuggestions,
  type Token,
} from '@battlemap/shared';
import type { RoomConnection } from '../core/room-connection';
import { UI } from '../ui';

/**
 * A token's statuses (D21): chips with ×, a free-text field and one-tap suggestions. Changes
 * apply right away (no Save) and anyone may make them; Undo takes them back.
 */
@Component({
  selector: 'app-token-statuses',
  imports: [UI],
  template: `
    <fieldset>
      <legend>Status</legend>
      @if (statuses().length) {
        <ul class="chips" aria-label="Current statuses">
          @for (status of statuses(); track status) {
            <li class="chip">
              {{ status }}
              <button
                type="button"
                class="chip__remove"
                (click)="remove(status)"
                [attr.aria-label]="'Remove status ' + status"
                [title]="'Remove “' + status + '”'"
              >
                <app-icon name="close" />
              </button>
            </li>
          }
        </ul>
      } @else {
        <p class="hint">
          A reminder on the token, e.g. prone, sleeping or flying. Everyone sees it.
        </p>
      }
      @if (statuses().length < max) {
        <form class="add" (submit)="$event.preventDefault(); add(draft())">
          <input
            appField
            aria-label="New status"
            placeholder="Add status, e.g. Prone"
            [attr.maxlength]="maxLength"
            [value]="draft()"
            (input)="draft.set($any($event.target).value)"
          />
          <button type="submit" appButton title="Add this status">
            <app-icon name="plus" /> Add
          </button>
        </form>
        <div class="suggestions" aria-label="Suggestions">
          @for (status of suggestions(); track status) {
            <button
              type="button"
              appButton
              variant="quiet"
              (click)="add(status)"
              [title]="'Add “' + status + '”'"
            >
              <app-icon name="plus" /> {{ status }}
            </button>
          }
        </div>
      } @else {
        <p class="hint">At most {{ max }} statuses – remove one to add another.</p>
      }
    </fieldset>
  `,
  styleUrl: './token-statuses.scss',
})
export class TokenStatuses {
  readonly connection = input.required<RoomConnection>();
  readonly token = input.required<Token>();

  readonly max = MAX_STATUSES;
  readonly maxLength = STATUS_MAX_LENGTH;
  /** Cleared when the panel switches to another token, so text never lands on the wrong one. */
  readonly draft = linkedSignal({ source: () => this.token().id, computation: () => '' });
  readonly statuses = computed(() => cleanStatuses(this.token().statuses));
  /** The room's statuses first, then common ones; few enough to fit in two rows. */
  readonly suggestions = computed(() =>
    statusSuggestions(
      this.connection()
        .allTokens()
        .map((t) => t.statuses),
      this.statuses(),
    ).slice(0, 6),
  );

  add(status: string): void {
    if (!status.trim()) return;
    this.set([...this.statuses(), status]);
    this.draft.set('');
  }

  remove(status: string): void {
    this.set(this.statuses().filter((s) => s !== status));
  }

  private set(statuses: string[]): void {
    this.connection().setTokenStatuses(this.token().id, statuses);
  }
}
