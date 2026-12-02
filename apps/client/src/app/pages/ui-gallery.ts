import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { PEN_COLORS } from '@battlemap/shared';
import { ThemePicker } from '../theme/theme-picker';
import { ThemeService } from '../theme/theme.service';
import { UI } from '../ui';

/**
 * Developer page (`/ui`, not linked in the app): every shared UI building block in every state,
 * to review themes by eye. The theme screenshot script photographs it in every theme (T6.2b).
 */
@Component({
  selector: 'app-ui-gallery',
  imports: [UI, ThemePicker],
  template: `
    <main class="gallery">
      <h1>UI building blocks</h1>
      <p class="hint">
        Theme: <strong>{{ theme.info(theme.current())?.name }}</strong> ({{ theme.current() }}).
        Everything here comes from <code>app/ui</code> and is styled with theme tokens only.
      </p>

      <section>
        <h2>Toolbars</h2>
        <div class="frame">
          <app-toolbar variant="main">
            <button type="button" appButton>
              <app-icon name="leave" /><span class="ui-button__label"> Leave room</span>
            </button>
            <span class="title">warren</span>
            <span class="spacer"></span>
            <app-badge tone="highlight"><app-icon name="crown" /> GM</app-badge>
            <app-badge tone="success">Connected</app-badge>
          </app-toolbar>
          <app-toolbar variant="tools">
            <app-button-group label="Tool">
              <button type="button" appButton [pressed]="true">
                <app-icon name="move" /> Move
              </button>
              <button type="button" appButton [pressed]="false">
                <app-icon name="draw" /> Draw
              </button>
              <button type="button" appButton [pressed]="false">
                <app-icon name="erase" /> Erase
              </button>
            </app-button-group>
            <app-button-group label="Undo">
              <button type="button" appButton disabled><app-icon name="undo" /> Undo</button>
              <button type="button" appButton><app-icon name="redo" /> Redo</button>
            </app-button-group>
            <button type="button" appButton><app-icon name="plus" /> Add token</button>
          </app-toolbar>
          <app-toolbar variant="options">
            <app-button-group label="Shape" choice>
              <button type="button" appButton [pressed]="true">
                <app-icon name="free" /> Freehand
              </button>
              <button type="button" appButton [pressed]="false">
                <app-icon name="line" /> Line
              </button>
              <button type="button" appButton [pressed]="false">
                <app-icon name="rect" /> Rectangle
              </button>
            </app-button-group>
            <button type="button" appButton [pressed]="true">
              <app-icon name="grid" /> Snap on
            </button>
            <app-color-picker
              label="Colour"
              [colors]="colors"
              [value]="color()"
              (valueChange)="color.set($event)"
            />
          </app-toolbar>
        </div>
      </section>

      <section>
        <h2>Buttons</h2>
        <div class="row">
          <button type="button" appButton>Default</button>
          <button type="button" appButton variant="primary">Primary</button>
          <button type="button" appButton variant="danger">Danger</button>
          <button type="button" appButton variant="quiet">Quiet</button>
          <button type="button" appButton variant="link">Link</button>
          <button type="button" appButton [pressed]="true">Pressed</button>
          <button type="button" appButton iconOnly aria-label="Close">✕</button>
        </div>
        <div class="row">
          <button type="button" appButton disabled>Default</button>
          <button type="button" appButton variant="primary" disabled>Primary</button>
          <button type="button" appButton variant="danger" disabled>Danger</button>
          <button type="button" appButton [pressed]="true" disabled>Pressed</button>
          <app-file-button accept="image/*">Choose picture…</app-file-button>
        </div>
        <h3>Pick one</h3>
        <app-button-group label="Size" choice spaced>
          <button type="button" appButton [pressed]="true">1×1</button>
          <button type="button" appButton [pressed]="false">2×2</button>
          <button type="button" appButton [pressed]="false">3×3</button>
        </app-button-group>
      </section>

      <section>
        <h2>Fields</h2>
        <div class="fields">
          <label for="g-name">Name</label>
          <input appField id="g-name" value="Brakka" />
          <label for="g-empty">Empty</label>
          <input appField id="g-empty" placeholder="e.g. Lair action" />
          <label for="g-select">Select</label>
          <select appField id="g-select">
            <option>Choose a token…</option>
            <option>Goblin 1</option>
          </select>
          <label for="g-number">Number</label>
          <input appField id="g-number" type="number" value="22" />
          <label for="g-disabled">Disabled</label>
          <input appField id="g-disabled" value="Can't change" disabled />
          <span>Check</span>
          <label class="check"><input type="checkbox" checked /> Show name under the token</label>
          <span>Slider</span>
          <input type="range" min="0" max="100" value="60" aria-label="Slider" />
        </div>
      </section>

      <section>
        <h2>Badges and notices</h2>
        <div class="row">
          <app-badge>Neutral</app-badge>
          <app-badge tone="highlight">Round 2</app-badge>
          <app-badge tone="success">Live</app-badge>
          <app-badge tone="info">Open here</app-badge>
          <app-badge tone="danger">Danger</app-badge>
        </div>
        <app-notice>2 tokens are outside the new size and will be moved to the edge.</app-notice>
        <app-notice tone="info">New scenes open here first.</app-notice>
        <p>
          Body text with <a href="javascript:void(0)">a link</a> and
          <span class="muted">muted text</span>.
        </p>
        <p class="error">An error message.</p>
      </section>

      <section>
        <h2>Card</h2>
        <app-card>
          <h2>Join a table</h2>
          <p class="hint">Got a link? Just open it.</p>
          <div class="row">
            <input appField placeholder="e.g. brave-owlbear-4821" aria-label="Room" />
            <button type="button" appButton>Join</button>
          </div>
        </app-card>
      </section>

      <section>
        <h2>Panel</h2>
        <div class="frame panel-frame">
          <app-panel heading="Initiative" (closed)="(0)">
            <app-badge panelHeader tone="highlight">Round 2</app-badge>
            <p class="hint">A side panel next to the map; a bottom sheet on phones.</p>
            <button type="button" appButton variant="primary">Next turn</button>
          </app-panel>
        </div>
      </section>

      <section>
        <h2>Hint bar, toast, dialog</h2>
        <div class="frame">
          <app-hint-bar>
            <p class="ui-hint-bar__text">Drag a token to move it, tap it to edit</p>
            <button type="button" appButton iconOnly aria-label="Zoom in">
              <app-icon name="plus" />
            </button>
          </app-hint-bar>
        </div>
        <div class="row">
          <button type="button" appButton (click)="toast.set(!toast())">Show toast</button>
          <button type="button" appButton (click)="dialog.set(true)">Open dialog</button>
        </div>
        @if (toast()) {
          <!-- The frame keeps the (normally fixed) toast inside this section. -->
          <div class="frame toast-frame">
            <app-toast
              message="All drawings cleared."
              actionLabel="Undo"
              (action)="toast.set(false)"
            />
          </div>
        }
        @if (dialog()) {
          <app-dialog heading="Game master" (closed)="dialog.set(false)">
            <p>Enter this room’s GM password.</p>
            <input appField type="password" aria-label="GM password" />
            <div class="ui-dialog__actions">
              <button type="button" appButton (click)="dialog.set(false)">Cancel</button>
              <button type="button" appButton variant="primary" (click)="dialog.set(false)">
                Log in
              </button>
            </div>
          </app-dialog>
        }
      </section>

      <section>
        <h2>Look</h2>
        <app-theme-picker />
      </section>
    </main>
  `,
  styles: `
    .gallery {
      max-width: 60rem;
      margin: 0 auto;
      padding: 1.5rem 1rem 3rem;
      display: grid;
      gap: 1.5rem;
    }
    h1 {
      margin: 0;
    }
    section {
      display: grid;
      gap: 0.6rem;
    }
    h2,
    h3 {
      margin: 0;
    }
    .hint,
    .muted {
      color: var(--text-muted);
    }
    .error {
      color: var(--danger);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .fields {
      display: grid;
      grid-template-columns: 7rem minmax(0, 20rem);
      align-items: center;
      gap: 0.5rem 0.75rem;
    }
    .check {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .frame {
      position: relative;
      border: 1px dashed var(--control-border);
      overflow: hidden;
    }
    .toast-frame {
      height: 4.5rem;
      transform: translateZ(0);
    }
    .panel-frame {
      height: 14rem;
      background: var(--app-bg);
    }
    .title {
      font-family: var(--font-heading);
      font-weight: var(--heading-weight);
      text-transform: var(--heading-case);
      font-variant-caps: var(--heading-variant);
    }
    .spacer {
      flex: 1;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UiGallery {
  protected readonly theme = inject(ThemeService);
  readonly colors = PEN_COLORS;
  readonly color = signal<string>(PEN_COLORS[0] ?? '');
  readonly toast = signal(true);
  readonly dialog = signal(false);
}
