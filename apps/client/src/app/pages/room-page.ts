import {
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { isValidRoomId, type PlayerIdentity } from '@battlemap/shared';
import { Board } from '../board/board';
import { IdentityService, PLAYER_COLORS } from '../core/identity.service';
import { RoomConnection } from '../core/room-connection';

@Component({
  selector: 'app-room-page',
  imports: [Board, RouterLink],
  template: `
    @if (!validRoom()) {
      <main class="center">
        <p>This room link doesn't look right.</p>
        <a routerLink="/">Back to start</a>
      </main>
    } @else if (connection(); as conn) {
      <div class="room">
        <header class="toolbar">
          <button
            type="button"
            class="leave"
            (click)="leave()"
            title="Back to the start page, e.g. to switch rooms. Your tokens stay on the map and you can come back any time."
          >
            <span aria-hidden="true">←</span> Leave room
          </button>

          <span class="room-name" title="Room name – share the link from your address bar">
            {{ roomId() }}
          </span>

          <button
            type="button"
            (click)="addToken(conn)"
            title="Puts a token with your initials on the map. Drag it to move."
          >
            <span aria-hidden="true">＋</span> Add my token
          </button>

          <span class="spacer"></span>

          <ul class="players" aria-label="Players online">
            @for (player of conn.onlinePlayers(); track player.user.id) {
              <li
                [style.--player-color]="player.user.color"
                [title]="player.user.name + ' is online'"
              >
                {{ player.user.name }}
                @if (player.user.id === conn.me.id) {
                  (you)
                }
              </li>
            }
          </ul>

          <span
            class="status"
            [class]="'status ' + conn.status()"
            role="status"
            [title]="statusHint(conn)"
          >
            {{ statusLabel(conn) }}
          </span>
        </header>

        <app-board
          class="board"
          [connection]="conn"
          (movedOthersToken)="
            showToast(
              $event.ownerName
                ? 'You moved ' + $event.ownerName + '’s token. That’s fine – just letting you know.'
                : 'You moved someone else’s token.'
            )
          "
        />

        <p class="hint-bar">
          Drag a token to move it – while you hold it, the outline shows
          <span class="legend mine">yours</span> or
          <span class="legend others">someone else's</span> · drag empty space to pan · scroll to
          zoom
        </p>

        @if (toast(); as message) {
          <div class="toast" role="status">{{ message }}</div>
        }
      </div>
    } @else {
      <main class="center">
        <form class="card join" (submit)="$event.preventDefault(); join()">
          <h1>Join the table</h1>
          <p class="hint">
            Room <strong>{{ roomId() }}</strong>
          </p>

          <label for="player-name">Your name</label>
          <input
            id="player-name"
            [value]="name()"
            (input)="name.set($any($event.target).value)"
            placeholder="e.g. Anna"
            autocomplete="nickname"
            maxlength="30"
            required
          />

          <fieldset>
            <legend>Your colour</legend>
            <div class="swatches">
              @for (c of colors; track c) {
                <button
                  type="button"
                  class="swatch"
                  [style.background]="c"
                  [class.selected]="c === color()"
                  [attr.aria-pressed]="c === color()"
                  [attr.aria-label]="'Colour ' + c"
                  (click)="color.set(c)"
                ></button>
              }
            </div>
          </fieldset>

          <button type="submit" class="primary" [disabled]="!name().trim()">Join</button>
        </form>
      </main>
    }
  `,
  styleUrl: './room-page.scss',
})
export class RoomPage implements OnDestroy {
  /** Bound from the route `r/:roomId`. */
  readonly roomId = input.required<string>();

  private readonly identities = inject(IdentityService);
  private readonly router = inject(Router);

  readonly colors = PLAYER_COLORS;
  readonly validRoom = computed(() => isValidRoomId(this.roomId()));
  readonly connection = signal<RoomConnection | undefined>(undefined);
  readonly name = signal(this.identities.lastName());
  readonly color = signal<string>(PLAYER_COLORS[0]);
  readonly toast = signal<string | undefined>(undefined);
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // Rejoin automatically if this browser has been in the room before (D3).
    effect(() => {
      const roomId = this.roomId();
      if (!isValidRoomId(roomId)) return;
      const known = this.identities.get(roomId);
      if (known) untracked(() => this.connect(roomId, known));
    });
  }

  join(): void {
    const name = this.name().trim();
    if (!name) return;
    const identity = this.identities.save(this.roomId(), name, this.color());
    this.connect(this.roomId(), identity);
  }

  addToken(conn: RoomConnection): void {
    conn.addOwnToken();
  }

  statusLabel(conn: RoomConnection): string {
    switch (conn.status()) {
      case 'connected':
        return conn.synced() ? 'Connected' : 'Loading…';
      case 'connecting':
        return 'Connecting…';
      case 'disconnected':
        return 'Reconnecting…';
    }
  }

  statusHint(conn: RoomConnection): string {
    return conn.status() === 'connected'
      ? 'Everything you do is shared live.'
      : 'Connection lost. Keep going – your changes are sent as soon as we are back.';
  }

  showToast(message: string): void {
    this.toast.set(message);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(undefined), 4000);
  }

  leave(): void {
    // Destroying the connection happens in ngOnDestroy when the route changes.
    void this.router.navigate(['/']);
  }

  private connect(roomId: string, identity: PlayerIdentity): void {
    this.identities.touchRoom(roomId);
    this.connection()?.destroy();
    this.connection.set(new RoomConnection(roomId, identity));
  }

  ngOnDestroy(): void {
    clearTimeout(this.toastTimer);
    this.connection()?.destroy();
  }
}
