import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { GM_PASSWORD_MIN_LENGTH } from '@battlemap/shared';
import { ApiService, type GmResult } from '../core/api';

type Mode = 'loading' | 'claim' | 'login' | 'logged-in' | 'offline';

/**
 * GM login. A room's first GM chooses the password ("claim"); afterwards everyone who
 * knows it can log in as GM, e.g. on a second device or when the GM role is handed over.
 */
@Component({
  selector: 'app-gm-dialog',
  template: `
    <div class="backdrop" (click)="closed.emit()"></div>
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="gm-title">
      <h2 id="gm-title">Game master</h2>

      @switch (mode()) {
        @case ('loading') {
          <p>Checking this room…</p>
        }
        @case ('offline') {
          <p>The server can’t be reached right now. Please try again in a moment.</p>
          <div class="actions">
            <button type="button" (click)="closed.emit()">Close</button>
          </div>
        }
        @case ('logged-in') {
          <p>
            You are the GM in this room. You can edit and delete every token, decide who a token
            belongs to, and clear all drawings.
          </p>
          <div class="actions">
            <button type="button" (click)="logout()">Stop being GM on this device</button>
            <button type="button" class="primary" (click)="closed.emit()">Done</button>
          </div>
        }
        @default {
          <form (submit)="$event.preventDefault(); submit()">
            @if (mode() === 'claim') {
              <p>
                This room has no GM yet. Choose a <strong>GM password</strong>. You need it to log
                in as GM on another device – or to hand the GM role to someone else.
              </p>
            } @else {
              <p>Enter this room’s GM password.</p>
            }
            <label for="gm-password">GM password</label>
            <div class="row">
              <input
                id="gm-password"
                [type]="showPassword() ? 'text' : 'password'"
                [value]="password()"
                (input)="password.set($any($event.target).value)"
                [attr.autocomplete]="mode() === 'claim' ? 'new-password' : 'current-password'"
                required
              />
              <button
                type="button"
                (click)="showPassword.set(!showPassword())"
                [attr.aria-pressed]="showPassword()"
                title="Show or hide the password"
              >
                {{ showPassword() ? 'Hide' : 'Show' }}
              </button>
            </div>
            @if (mode() === 'claim') {
              <p class="hint">At least {{ minLength }} characters. Write it down somewhere.</p>
            }
            @if (error()) {
              <p class="error" role="alert">{{ error() }}</p>
            }
            <div class="actions">
              <button type="button" (click)="closed.emit()">Cancel</button>
              <button type="submit" class="primary" [disabled]="busy()">
                {{ mode() === 'claim' ? 'Set password & become GM' : 'Log in as GM' }}
              </button>
            </div>
          </form>
        }
      }
    </section>
  `,
  styleUrl: './gm-dialog.scss',
})
export class GmDialog implements OnInit {
  readonly roomId = input.required<string>();
  readonly isGm = input(false);
  readonly closed = output<void>();
  readonly gmChanged = output<boolean>();

  private readonly api = inject(ApiService);
  readonly minLength = GM_PASSWORD_MIN_LENGTH;
  readonly mode = signal<Mode>('loading');
  readonly password = signal('');
  readonly showPassword = signal(false);
  readonly error = signal('');
  readonly busy = signal(false);

  async ngOnInit(): Promise<void> {
    if (this.isGm()) {
      this.mode.set('logged-in');
      return;
    }
    try {
      const status = await this.api.gmStatus(this.roomId());
      this.mode.set(status.hasPassword ? 'login' : 'claim');
    } catch {
      this.mode.set('offline');
    }
  }

  async submit(): Promise<void> {
    const mode = this.mode();
    if (mode !== 'claim' && mode !== 'login') return;
    if (mode === 'claim' && this.password().length < this.minLength) {
      this.error.set(`Please use at least ${this.minLength} characters.`);
      return;
    }
    this.busy.set(true);
    this.error.set('');
    const result = await this.api.gm(this.roomId(), { action: mode, password: this.password() });
    this.busy.set(false);
    if (result.ok) {
      this.gmChanged.emit(true);
      this.closed.emit();
      return;
    }
    this.handleError(result);
  }

  private handleError(result: Extract<GmResult, { ok: false }>): void {
    switch (result.error) {
      case 'wrong-password':
        this.error.set('That’s not the right password.');
        break;
      case 'already-set':
        // Someone else claimed the GM role a moment ago.
        this.mode.set('login');
        this.error.set('Someone just set a GM password. Please enter it to log in.');
        break;
      case 'too-short':
        this.error.set(`Please use at least ${this.minLength} characters.`);
        break;
      case 'too-many-attempts':
        this.error.set('Too many wrong passwords. Please wait a few minutes.');
        break;
      default:
        this.error.set('The server can’t be reached right now. Please try again.');
    }
  }

  logout(): void {
    this.api.forgetGm(this.roomId());
    this.gmChanged.emit(false);
    this.closed.emit();
  }
}
