import { Component, computed, input, OnInit, output, signal } from '@angular/core';
import { clampGridSize, columnLabel, GRID_LIMITS, type GridSize } from '@battlemap/shared';
import type { RoomConnection } from '../core/room-connection';

/** GM: set how many squares the map has across (columns) and down (rows). */
@Component({
  selector: 'app-map-size-dialog',
  template: `
    <div class="backdrop" (click)="closed.emit()"></div>
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="map-size-title">
      <h2 id="map-size-title">Map size</h2>
      <p>How many squares should the map have?</p>

      <form (submit)="$event.preventDefault(); apply()">
        <div class="stepper-grid">
          <label for="map-cols">Across</label>
          <div class="stepper">
            <button type="button" (click)="change('cols', -1)" aria-label="One column less">
              −
            </button>
            <input
              id="map-cols"
              type="number"
              inputmode="numeric"
              [min]="limits.min"
              [max]="limits.max"
              [value]="cols()"
              (input)="cols.set(+$any($event.target).value)"
            />
            <button type="button" (click)="change('cols', 1)" aria-label="One column more">
              +
            </button>
          </div>

          <label for="map-rows">Down</label>
          <div class="stepper">
            <button type="button" (click)="change('rows', -1)" aria-label="One row less">−</button>
            <input
              id="map-rows"
              type="number"
              inputmode="numeric"
              [min]="limits.min"
              [max]="limits.max"
              [value]="rows()"
              (input)="rows.set(+$any($event.target).value)"
            />
            <button type="button" (click)="change('rows', 1)" aria-label="One row more">+</button>
          </div>
        </div>

        <p class="note">
          {{ size().cols }} × {{ size().rows }} squares: columns A–{{ lastColumn() }}, rows 1–{{
            size().rows
          }}. Between {{ limits.min }} and {{ limits.max }} each way.
        </p>
        @if (outside() > 0) {
          <p class="warning" role="status">
            {{ outside() }} {{ outside() === 1 ? 'token is' : 'tokens are' }} outside the new size
            and will be moved to the edge. Drawings outside stay where they are.
          </p>
        }

        <div class="actions">
          <button type="button" (click)="closed.emit()">Cancel</button>
          <button type="submit" class="primary" [disabled]="unchanged()">Apply</button>
        </div>
      </form>
    </section>
  `,
  styleUrl: './dialog.scss',
})
export class MapSizeDialog implements OnInit {
  readonly connection = input.required<RoomConnection>();
  readonly closed = output<void>();
  readonly applied = output<GridSize>();

  readonly limits = GRID_LIMITS;
  readonly cols = signal(0);
  readonly rows = signal(0);

  /** The values as they will be applied (rounded and within limits). */
  readonly size = computed(() => clampGridSize({ cols: this.cols(), rows: this.rows() }));
  readonly lastColumn = computed(() => columnLabel(this.size().cols - 1));
  readonly outside = computed(() => this.connection().tokensOutside(this.size()).length);
  readonly unchanged = computed(() => {
    const current = this.connection().grid();
    return current.cols === this.size().cols && current.rows === this.size().rows;
  });

  ngOnInit(): void {
    const grid = this.connection().grid();
    this.cols.set(grid.cols);
    this.rows.set(grid.rows);
  }

  change(axis: 'cols' | 'rows', delta: number): void {
    const target = axis === 'cols' ? this.cols : this.rows;
    target.set(clampGridSize({ ...this.size(), [axis]: this.size()[axis] + delta })[axis]);
  }

  apply(): void {
    if (this.unchanged()) return;
    this.connection().setGridSize(this.size());
    this.applied.emit(this.size());
    this.closed.emit();
  }
}
