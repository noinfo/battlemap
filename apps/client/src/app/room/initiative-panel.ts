import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { Component, computed, input, output, signal } from '@angular/core';
import type { InitiativeRow, RoomConnection } from '../core/room-connection';
import { cleanStatuses } from '@battlemap/shared';
import { UI } from '../ui';

/**
 * Initiative order: a shared list everyone can reorder by drag & drop (no initiative values).
 * Tap a name to give them the turn; "Next turn" walks down the list and counts rounds.
 */
@Component({
  selector: 'app-initiative-panel',
  imports: [CdkDropList, CdkDrag, CdkDragHandle, UI],
  template: `
    <app-panel
      heading="Initiative"
      side="left"
      width="19rem"
      sheetHeight="60%"
      (closed)="closed.emit()"
    >
      @if (connection().round() > 0) {
        <app-badge panelHeader tone="highlight" class="round" title="Combat round">
          Round {{ connection().round() }}
        </app-badge>
      }

      @if (connection().initiative().length === 0) {
        <p class="hint">
          Nobody in the list yet. Add everyone on the map, then drag them into order – or add them
          one by one below.
        </p>
      } @else {
        <p class="hint small">
          Drag <app-icon name="grip" /> to reorder · tap a name to give them the turn
        </p>
        <ol
          class="list"
          cdkDropList
          [cdkDropListData]="connection().initiative()"
          (cdkDropListDropped)="drop($event)"
        >
          @for (row of connection().initiative(); track row.entry.id; let i = $index) {
            <li
              cdkDrag
              cdkDragLockAxis="y"
              [class.current]="row.entry.id === connection().currentTurnId()"
              [attr.aria-current]="row.entry.id === connection().currentTurnId() ? 'step' : null"
            >
              <span class="grip" cdkDragHandle title="Drag to move" aria-label="Drag to move">
                <app-icon name="grip" />
              </span>
              <button
                type="button"
                class="who"
                (click)="connection().setCurrentTurn(row.entry.id)"
                [title]="'Give ' + row.name + ' the turn'"
              >
                <span class="pos">{{ i + 1 }}</span>
                @if (row.image) {
                  <img class="avatar" [src]="row.image" alt="" />
                } @else {
                  <span
                    class="avatar"
                    [class.no-colour]="row.color === 'transparent'"
                    [style.background]="row.color === 'transparent' ? null : row.color"
                  ></span>
                }
                <span class="name">{{ row.name }}</span>
                @if (statusText(row); as statuses) {
                  <span class="statuses" [title]="'Status: ' + statuses">{{ statuses }}</span>
                }
                @if (row.entry.id === connection().currentTurnId()) {
                  <app-badge tone="highlight" class="turn-badge">Turn</app-badge>
                }
              </button>
              <button
                type="button"
                appButton
                variant="quiet"
                iconOnly
                class="remove"
                (click)="connection().removeInitiativeEntry(row.entry.id)"
                [attr.aria-label]="'Remove ' + row.name + ' from the list'"
                title="Remove from the list (the token stays on the map)"
              >
                ✕
              </button>
            </li>
          }
        </ol>

        <div class="turn-buttons">
          <button
            type="button"
            appButton
            (click)="connection().previousTurn()"
            title="Back to the previous one"
          >
            <app-icon name="leave" /> Previous
          </button>
          <button
            type="button"
            appButton
            variant="primary"
            (click)="connection().nextTurn()"
            [title]="
              connection().currentTurnId()
                ? 'Pass the turn to the next one'
                : 'Start with the first one'
            "
          >
            {{ connection().currentTurnId() ? 'Next turn' : 'Start' }} <app-icon name="next" />
          </button>
        </div>
      }

      <section class="add">
        <h3>Add</h3>
        @if (choosable().length > 0) {
          <button type="button" appButton [disabled]="!addAllIds().length" (click)="addAll()">
            <app-icon name="plus" /> Add all tokens on the map ({{ addAllIds().length }})
          </button>
          @if (connection().isGm() && hiddenCount() > 0) {
            <label class="check">
              <input
                type="checkbox"
                [checked]="includeHidden()"
                (change)="includeHidden.set($any($event.target).checked)"
              />
              Also add tokens under the fog ({{ hiddenCount() }})
            </label>
          }
          <div class="row">
            <select
              #tokenSelect
              appField
              aria-label="Token to add"
              (change)="selectedToken.set(tokenSelect.value)"
            >
              <option value="">Choose a token…</option>
              @for (t of choosable(); track t.id) {
                <option [value]="t.id">
                  {{ t.name || t.label }}{{ hidden().has(t.id) ? ' (under the fog)' : '' }}
                </option>
              }
            </select>
            <button
              type="button"
              appButton
              [disabled]="!selectedToken()"
              (click)="addToken(tokenSelect)"
            >
              Add
            </button>
          </div>
        } @else if (connection().tokens().length > 0) {
          <p class="hint small">All tokens on the map are in the list.</p>
        }
        <form class="row" (submit)="$event.preventDefault(); addLabel(labelInput)">
          <input
            #labelInput
            appField
            placeholder="Other, e.g. Lair action"
            aria-label="Other entry"
            maxlength="40"
          />
          <button type="submit" appButton>Add</button>
        </form>
        @if (connection().initiative().length > 0) {
          <button type="button" appButton variant="link" (click)="clear()">Clear the list</button>
        }
      </section>
    </app-panel>
  `,
  styleUrl: './initiative-panel.scss',
})
export class InitiativePanel {
  readonly connection = input.required<RoomConnection>();
  readonly closed = output<void>();
  readonly cleared = output<void>();

  readonly selectedToken = signal('');
  /** GM choice: "Add all" also takes tokens the players can't see. Off by default. */
  readonly includeHidden = signal(false);

  readonly hidden = computed(() => this.connection().tokensUnderFog());
  /** Players only get tokens they can see; the GM gets all, those under the fog marked. */
  readonly choosable = computed(() => {
    const all = this.connection().tokensNotInInitiative();
    return this.connection().isGm() ? all : all.filter((t) => !this.hidden().has(t.id));
  });
  readonly hiddenCount = computed(
    () => this.choosable().filter((t) => this.hidden().has(t.id)).length,
  );
  readonly addAllIds = computed(() =>
    this.choosable()
      .filter((t) => this.includeHidden() || !this.hidden().has(t.id))
      .map((t) => t.id),
  );

  addAll(): void {
    this.connection().addTokensToInitiative(this.addAllIds());
  }

  /** A token's statuses next to its name (D21). */
  statusText(row: InitiativeRow): string {
    return cleanStatuses(row.token?.statuses).join(', ');
  }

  drop(event: CdkDragDrop<InitiativeRow[]>): void {
    this.connection().moveInitiativeEntry(event.previousIndex, event.currentIndex);
  }

  addToken(select: HTMLSelectElement): void {
    if (!select.value) return;
    this.connection().addTokensToInitiative([select.value]);
    select.value = '';
    this.selectedToken.set('');
  }

  addLabel(input: HTMLInputElement): void {
    this.connection().addInitiativeLabel(input.value);
    input.value = '';
  }

  clear(): void {
    this.connection().clearInitiative();
    this.cleared.emit();
  }
}
