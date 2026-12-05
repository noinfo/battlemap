import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import {
  clampGridSize,
  columnLabel,
  DEFAULT_GRID_STYLE,
  GRID_LIMITS,
  gridStyleOf,
  type GridSize,
  type SceneBackground,
} from '@battlemap/shared';
import { ApiService } from '../core/api';
import { detectGrid } from '../core/grid-detect';
import {
  alignedToGrid,
  gridCovering,
  initialBackground,
  squaresAcross,
  withSquaresAcross,
} from '../core/map-fit';
import type { RoomConnection } from '../core/room-connection';
import { UI } from '../ui';

const NUDGE_PX = 2;

/**
 * GM: set up the shown scene – map size, background picture, lining the picture up with the
 * grid, and how visible the grid is. While this panel is open the picture can be dragged on
 * the map. Every change is live for everyone and can be undone.
 */
@Component({
  selector: 'app-map-setup-panel',
  imports: [UI],
  template: `
    <app-panel
      [heading]="'Map setup · ' + connection().scene().name"
      label="Map setup"
      (closed)="closed.emit()"
    >
      <!-- Map size -->
      <section aria-labelledby="size-title">
        <h3 id="size-title">Map size</h3>
        <div class="stepper-grid">
          <label for="setup-cols">Across</label>
          <div class="stepper">
            <button type="button" appButton (click)="step('cols', -1)" aria-label="One column less">
              −
            </button>
            <input
              appField
              id="setup-cols"
              type="number"
              inputmode="numeric"
              [min]="limits.min"
              [max]="limits.max"
              [value]="cols()"
              (input)="cols.set(+$any($event.target).value)"
            />
            <button type="button" appButton (click)="step('cols', 1)" aria-label="One column more">
              +
            </button>
          </div>
          <label for="setup-rows">Down</label>
          <div class="stepper">
            <button type="button" appButton (click)="step('rows', -1)" aria-label="One row less">
              −
            </button>
            <input
              appField
              id="setup-rows"
              type="number"
              inputmode="numeric"
              [min]="limits.min"
              [max]="limits.max"
              [value]="rows()"
              (input)="rows.set(+$any($event.target).value)"
            />
            <button type="button" appButton (click)="step('rows', 1)" aria-label="One row more">
              +
            </button>
          </div>
        </div>
        <p class="hint small">
          {{ size().cols }} × {{ size().rows }} squares (A–{{ lastColumn() }}, 1–{{ size().rows }}),
          {{ limits.min }}–{{ limits.max }} each way.
        </p>
        @if (outside() > 0 && !sizeUnchanged()) {
          <app-notice role="status">
            {{ outside() }} {{ outside() === 1 ? 'token is' : 'tokens are' }} outside the new size
            and will be moved to the edge.
          </app-notice>
        }
        <div class="row">
          <button
            type="button"
            appButton
            variant="primary"
            [disabled]="sizeUnchanged()"
            (click)="applySize()"
          >
            Apply size
          </button>
        </div>
      </section>

      <!-- Background picture -->
      <section aria-labelledby="picture-title">
        <h3 id="picture-title">Map picture</h3>
        @if (background(); as bg) {
          <img class="picture" [src]="bg.url" alt="Current map picture" />
        } @else {
          <p class="hint small">
            Optional. Without a picture the map is plain paper with a grid, like a wet-erase mat.
          </p>
        }
        <div class="row">
          <app-file-button accept="image/*" [busy]="uploading()" (chosen)="choosePicture($event)">
            {{ uploading() ? 'Uploading…' : background() ? 'Replace picture…' : 'Choose picture…' }}
          </app-file-button>
          @if (background()) {
            <button type="button" appButton variant="danger" (click)="removePicture()">
              Remove picture
            </button>
          }
        </div>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
      </section>

      @if (background(); as bg) {
        <!-- Line the picture up with the grid -->
        <section aria-labelledby="align-title">
          <h3 id="align-title">Line the picture up with the grid</h3>
          <p class="hint small">
            If the picture has its own squares, let Battlemap find them, then fine-tune below.
            <strong>Drag the picture on the map</strong> to move it.
          </p>
          <div class="row">
            <button
              type="button"
              appButton
              variant="primary"
              [disabled]="detecting()"
              (click)="lineUpAutomatically()"
              title="Finds the squares drawn in the picture and moves and scales the picture so they sit on the map grid. Undo puts it back."
            >
              <app-icon name="grid" />
              {{ detecting() ? 'Looking for squares…' : 'Line up automatically' }}
            </button>
          </div>
          @if (detectHint()) {
            <p class="hint small" role="status">{{ detectHint() }}</p>
          }
          <form class="row" (submit)="$event.preventDefault(); applySquaresAcross()">
            <label for="squares-across">Squares across in the picture</label>
            <input
              appField
              id="squares-across"
              class="short"
              type="number"
              inputmode="decimal"
              min="1"
              max="200"
              step="0.5"
              [value]="squaresInput()"
              (input)="squaresInput.set(+$any($event.target).value)"
            />
            <button type="submit" appButton>Apply</button>
          </form>

          <div class="row" role="group" aria-label="Picture size">
            <span>Size</span>
            <button type="button" appButton (click)="scaleBy(1 / 1.05)" title="5 % smaller">
              −5%
            </button>
            <button type="button" appButton (click)="scaleBy(1 / 1.005)" title="0.5 % smaller">
              −
            </button>
            <button type="button" appButton (click)="scaleBy(1.005)" title="0.5 % bigger">+</button>
            <button type="button" appButton (click)="scaleBy(1.05)" title="5 % bigger">+5%</button>
          </div>

          <div class="row">
            <span>Position</span>
            <div class="nudge" role="group" aria-label="Move the picture a little">
              <button
                type="button"
                appButton
                class="up"
                (click)="nudge(0, -1)"
                aria-label="Move up"
              >
                ↑
              </button>
              <button
                type="button"
                appButton
                class="left"
                (click)="nudge(-1, 0)"
                aria-label="Move left"
              >
                ←
              </button>
              <button
                type="button"
                appButton
                class="down"
                (click)="nudge(0, 1)"
                aria-label="Move down"
              >
                ↓
              </button>
              <button
                type="button"
                appButton
                class="right"
                (click)="nudge(1, 0)"
                aria-label="Move right"
              >
                →
              </button>
            </div>
          </div>

          <div class="row">
            <button
              type="button"
              appButton
              (click)="resetPosition()"
              title="Put the picture in the top-left corner"
            >
              Top-left corner
            </button>
            <button
              type="button"
              appButton
              (click)="fitSizeToPicture()"
              [title]="
                'Set the map size to cover the whole picture (' +
                covering().cols +
                ' × ' +
                covering().rows +
                ')'
              "
            >
              Map size to picture ({{ covering().cols }} × {{ covering().rows }})
            </button>
          </div>
        </section>
      }

      <!-- Grid look -->
      <section aria-labelledby="grid-title">
        <h3 id="grid-title">Grid lines</h3>
        <app-color-picker
          label="Grid colour"
          [colors]="gridColors"
          [value]="gridStyle().color"
          (valueChange)="setGridColor($event)"
        />
        <label class="slider">
          Visible
          <input
            type="range"
            min="0"
            max="100"
            step="5"
            [value]="gridOpacityPercent()"
            (input)="setGridOpacity(+$any($event.target).value)"
            aria-label="How visible the grid lines are"
          />
          <output>{{ gridOpacityPercent() }}%</output>
        </label>
        <p class="hint small">0% hides the grid, e.g. when the picture has its own squares.</p>
      </section>
    </app-panel>
  `,
  styleUrl: './side-panel.scss',
})
export class MapSetupPanel {
  readonly connection = input.required<RoomConnection>();
  readonly closed = output<void>();
  readonly notify = output<string>();

  private readonly api = inject(ApiService);
  readonly limits = GRID_LIMITS;
  readonly gridColors = [DEFAULT_GRID_STYLE.color, '#000000', '#ffffff'];

  readonly background = computed(() => this.connection().scene().background);
  readonly gridStyle = computed(() => gridStyleOf(this.connection().scene()));
  readonly gridOpacityPercent = computed(() => Math.round(this.gridStyle().opacity * 100));
  readonly covering = computed(() => {
    const bg = this.background();
    return bg ? gridCovering(bg) : this.connection().grid();
  });

  /* ---- map size (edited locally, applied with a button because tokens may move) ---- */
  readonly cols = linkedSignal(() => this.connection().grid().cols);
  readonly rows = linkedSignal(() => this.connection().grid().rows);
  readonly size = computed(() => clampGridSize({ cols: this.cols(), rows: this.rows() }));
  readonly lastColumn = computed(() => columnLabel(this.size().cols - 1));
  readonly outside = computed(() => this.connection().tokensOutside(this.size()).length);
  readonly sizeUnchanged = computed(() => {
    const g = this.connection().grid();
    return g.cols === this.size().cols && g.rows === this.size().rows;
  });

  readonly squaresInput = linkedSignal(() => {
    const bg = this.background();
    return bg ? squaresAcross(bg) : 0;
  });
  readonly uploading = signal(false);
  readonly detecting = signal(false);
  /** Why the automatic line-up did nothing (not undoable, so not a toast). */
  readonly detectHint = signal('');
  readonly error = signal('');

  step(axis: 'cols' | 'rows', delta: number): void {
    const target = axis === 'cols' ? this.cols : this.rows;
    target.set(clampGridSize({ ...this.size(), [axis]: this.size()[axis] + delta })[axis]);
  }

  applySize(size: GridSize = this.size()): void {
    this.connection().setGridSize(size);
    this.notify.emit(`Map is now ${size.cols} × ${size.rows} squares.`);
  }

  private setBackground(bg: SceneBackground | undefined): void {
    const conn = this.connection();
    conn.updateScene(conn.viewSceneId(), { background: bg });
  }

  async choosePicture(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) {
      this.error.set('Please choose a picture (JPG, PNG or WebP).');
      return;
    }
    this.error.set('');
    this.uploading.set(true);
    try {
      const conn = this.connection();
      const map = await this.api.uploadMapImage(conn.roomId, file);
      const previous = this.background();
      // Replacing keeps the alignment if the new picture has the same proportions.
      const sameShape =
        previous && Math.abs(previous.width / previous.height - map.width / map.height) < 0.01;
      this.setBackground(
        sameShape
          ? {
              ...previous,
              url: map.url,
              width: map.width,
              height: map.height,
              scale: (previous.scale * previous.width) / map.width,
            }
          : initialBackground(map.url, map.width, map.height, conn.grid()),
      );
      // A new picture: try to line up its own squares right away (quietly if it has none).
      if (!sameShape) await this.lineUpAutomatically(true);
    } catch {
      this.error.set('That picture could not be used. Try a JPG or PNG.');
    } finally {
      this.uploading.set(false);
    }
  }

  removePicture(): void {
    this.setBackground(undefined);
    this.notify.emit('Picture removed.');
  }

  /** Finds the picture's own squares and puts them on the grid; `quiet`: no message if none. */
  async lineUpAutomatically(quiet = false): Promise<void> {
    const bg = this.background();
    if (!bg || this.detecting()) return;
    this.detecting.set(true);
    this.detectHint.set('');
    try {
      const found = await detectGrid(bg.url);
      // The GM may have replaced or removed the picture meanwhile.
      if (this.background()?.url !== bg.url) return;
      if (!found) {
        if (!quiet) {
          this.detectHint.set(
            'No squares found in the picture. Count them across and enter the number below.',
          );
        }
        return;
      }
      const placed = alignedToGrid(this.background()!, found);
      this.setBackground(placed);
      this.notify.emit(
        `Lined up: ${squaresAcross(placed)} squares across. Check the lines and fine-tune if needed.`,
      );
    } catch {
      if (!quiet)
        this.detectHint.set('The picture could not be checked. Line it up by hand below.');
    } finally {
      this.detecting.set(false);
    }
  }

  applySquaresAcross(): void {
    const bg = this.background();
    const squares = this.squaresInput();
    if (!bg || !(squares > 0)) return;
    this.setBackground(withSquaresAcross(bg, squares));
  }

  scaleBy(factor: number): void {
    const bg = this.background();
    if (bg) this.setBackground({ ...bg, scale: bg.scale * factor });
  }

  nudge(dx: number, dy: number): void {
    const bg = this.background();
    if (bg) this.setBackground({ ...bg, x: bg.x + dx * NUDGE_PX, y: bg.y + dy * NUDGE_PX });
  }

  resetPosition(): void {
    const bg = this.background();
    if (bg) this.setBackground({ ...bg, x: 0, y: 0 });
  }

  fitSizeToPicture(): void {
    this.applySize(this.covering());
  }

  setGridColor(color: string): void {
    const conn = this.connection();
    conn.updateScene(conn.viewSceneId(), { gridStyle: { ...this.gridStyle(), color } });
  }

  setGridOpacity(percent: number): void {
    const conn = this.connection();
    conn.updateScene(conn.viewSceneId(), {
      gridStyle: { ...this.gridStyle(), opacity: percent / 100 },
    });
  }
}
