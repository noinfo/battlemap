import {
  Component,
  computed,
  ElementRef,
  inject,
  type OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { normalizeRoomName, randomRoomName, roomNameProblem } from '@battlemap/shared';
import { ApiService, reloadIfAccessEnded } from '../core/api';
import { IdentityService, type RecentRoom } from '../core/identity.service';
import { ThemePicker } from '../theme/theme-picker';
import { UI } from '../ui';

/** Result of the "is this room name still free?" check while creating a room. */
type NameStatus = 'idle' | 'checking' | 'free' | 'taken' | 'unknown';

const CHECK_DELAY_MS = 300;

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, ThemePicker, UI],
  template: `
    <main class="home">
      <h1>Battlemap</h1>
      <p class="lead">A shared battle mat for your online table.</p>
      @if (personName(); as person) {
        <p class="who">
          Playing as <strong>{{ person }}</strong>
        </p>
      }

      @if (recentRooms().length > 0) {
        <app-card>
          <h2>Your rooms</h2>
          <p class="hint">
            @if (personName()) {
              Rooms you joined, on any of your devices. You come back as the same player.
            } @else {
              Rooms you joined on this device. You come back as the same player.
            }
          </p>
          <ul class="recent">
            @for (room of recentRooms(); track room.roomId) {
              <li>
                <a class="open" [routerLink]="['/r', room.roomId]" [title]="'Open ' + room.roomId">
                  <strong>{{ room.roomId }}</strong>
                  @if (room.name) {
                    <span class="as">as {{ room.name }}</span>
                  }
                </a>
                <button
                  type="button"
                  appButton
                  variant="quiet"
                  iconOnly
                  class="remove"
                  (click)="removeRoom(room.roomId)"
                  [attr.aria-label]="'Remove ' + room.roomId + ' from this list'"
                  [title]="
                    'Remove from this list' +
                    (personName() ? ' on all your devices' : '') +
                    '. The room itself is not deleted, and its link still works.'
                  "
                >
                  ✕
                </button>
              </li>
            }
          </ul>
        </app-card>
      }

      <app-card>
        <h2>Start a new table</h2>
        <p class="hint">Creates a new room. Share its link with your players.</p>
        @if (!creating()) {
          <button type="button" appButton variant="primary" (click)="startCreate()">
            Create a room
          </button>
        } @else {
          <form (submit)="$event.preventDefault(); createRoom()">
            <label for="new-room-name">Room name</label>
            <div class="row">
              <input
                #newRoomInput
                appField
                id="new-room-name"
                [value]="newName()"
                (input)="onNewNameInput($any($event.target).value)"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                maxlength="64"
                aria-describedby="new-room-status"
              />
              <button
                type="button"
                appButton
                class="suggest"
                (click)="suggestName()"
                title="Suggest another random name"
                aria-label="Suggest another random name"
              >
                🎲 <span class="label">Other name</span>
              </button>
            </div>
            <p class="hint small">
              Keep the suggestion or type your own. Letters, numbers and dashes; spaces become
              dashes.
            </p>
            <div id="new-room-status" aria-live="polite">
              @if (newNameProblem(); as problem) {
                <p class="status bad">{{ problem }}</p>
              } @else {
                <p class="link">
                  Link:
                  <span
                    >{{ host }}/r/<strong>{{ newRoomId() }}</strong></span
                  >
                </p>
                @switch (nameStatus()) {
                  @case ('checking') {
                    <p class="status">Checking whether the name is free…</p>
                  }
                  @case ('free') {
                    <p class="status good">✓ This name is free.</p>
                  }
                  @case ('taken') {
                    <p class="status bad">
                      ✗ This name is already taken. Please choose another one.
                    </p>
                  }
                  @case ('unknown') {
                    <p class="status">
                      Couldn't check the name right now. You can still create the room.
                    </p>
                  }
                }
              }
            </div>
            <div class="actions">
              <button type="button" appButton (click)="cancelCreate()">Cancel</button>
              <button type="submit" appButton variant="primary" [disabled]="!canCreate()">
                Create room
              </button>
            </div>
          </form>
        }
      </app-card>

      <app-card>
        <h2>Join a table</h2>
        <p class="hint">Got a link? Just open it. Or type the room name here.</p>
        <form (submit)="$event.preventDefault(); joinRoom()">
          <label for="room-id">Room name</label>
          <div class="row">
            <input
              appField
              id="room-id"
              [value]="roomId()"
              (input)="roomId.set($any($event.target).value)"
              placeholder="e.g. brave-owlbear-4821"
              autocomplete="off"
              autocapitalize="off"
            />
            <button type="submit" appButton>Join</button>
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </form>
      </app-card>

      <app-card>
        <h2>Look</h2>
        <p class="hint">How the app looks on this device. Everyone can choose their own.</p>
        <app-theme-picker />
      </app-card>
    </main>
  `,
  styles: `
    .home {
      max-width: 28rem;
      margin: 0 auto;
      padding: 2rem 1rem;
    }
    h1 {
      margin-bottom: 0.25rem;
    }
    .lead {
      margin-top: 0;
      color: var(--text-muted);
    }
    .who {
      margin: 0;
    }
    app-card {
      margin-top: 1rem;
    }
    h2 {
      font-size: 1.1rem;
      margin: 0 0 0.25rem;
    }
    .hint {
      margin: 0 0 0.75rem;
      color: var(--text-muted);
    }
    label {
      display: block;
      font-weight: 600;
      margin-bottom: 0.25rem;
    }
    .row {
      display: flex;
      gap: 0.5rem;
    }
    .row input {
      flex: 1;
      min-width: 0;
    }
    .recent {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.5rem;
    }
    .recent li {
      display: flex;
      gap: 0.5rem;
      align-items: stretch;
    }
    .open {
      flex: 1;
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 0.5rem;
      padding: 0.6rem 0.8rem;
      border: var(--control-border-width) solid var(--control-border);
      border-radius: var(--radius-control);
      background: var(--surface);
      color: inherit;
      text-decoration: none;
    }
    .open:hover {
      background: var(--selected-bg);
      border-color: var(--selected-border);
      color: var(--selected-text);
    }
    .open:hover .as {
      color: inherit;
    }
    .as {
      color: var(--text-muted);
      font-size: 0.9rem;
    }
    .remove {
      min-width: 2.75rem;
    }
    .error {
      color: var(--danger);
      margin: 0.5rem 0 0;
    }
    .hint.small {
      font-size: 0.85rem;
      margin: 0.35rem 0 0;
    }
    .link {
      margin: 0.6rem 0 0;
      font-size: 0.9rem;
      color: var(--text-muted);
      overflow-wrap: anywhere;
    }
    .link strong {
      color: var(--text);
    }
    .status {
      margin: 0.25rem 0 0;
      font-size: 0.9rem;
      color: var(--text-muted);
    }
    .status.good {
      color: var(--success-text);
    }
    .status.bad {
      color: var(--danger);
    }
    .suggest {
      white-space: nowrap;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      margin-top: 0.9rem;
    }
    @media (max-width: 400px) {
      .suggest .label {
        display: none;
      }
    }
  `,
})
export class HomePage implements OnDestroy {
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly identities = inject(IdentityService);
  readonly recentRooms = signal(this.identities.recentRooms());
  readonly roomId = signal('');
  readonly error = signal('');
  /** The invited person this browser belongs to (D20); empty without the invite gate. */
  readonly personName = signal('');

  constructor() {
    void reloadIfAccessEnded().then(async (me) => {
      if (me === 'unknown' || !me.person) return;
      this.personName.set(me.person.name);
      const rooms = await this.api.myRooms();
      if (!rooms) return;
      this.myRooms = rooms.map((r) => r.roomId);
      // Rooms this person removed on another device: gone from this device's list too.
      for (const { roomId } of this.identities.recentRooms()) {
        const joinedAsMe = this.identities.get(roomId)?.id === me.person.id;
        if (joinedAsMe && !this.myRooms.includes(roomId)) this.identities.removeRecentRoom(roomId);
      }
      this.recentRooms.set(this.allRooms());
    });
  }

  /** The person's rooms from the server (D20), empty without the invite gate. */
  private myRooms: string[] = [];

  /** The person's rooms first (most recent first), then rooms only this device knows. */
  private allRooms(): RecentRoom[] {
    const local = this.identities.recentRooms();
    const nameOf = (roomId: string) => local.find((r) => r.roomId === roomId)?.name;
    const mine = this.myRooms.map((roomId) => ({ roomId, name: nameOf(roomId) }));
    return [...mine, ...local.filter((r) => !this.myRooms.includes(r.roomId))];
  }

  /* ---------- Create a room ---------- */

  readonly host = location.host;
  readonly creating = signal(false);
  readonly newName = signal('');
  readonly newRoomId = computed(() => normalizeRoomName(this.newName()));
  readonly newNameProblem = computed(() => roomNameProblem(this.newName()));
  readonly nameStatus = signal<NameStatus>('idle');
  private readonly submitting = signal(false);
  readonly canCreate = computed(
    () => !this.newNameProblem() && this.nameStatus() !== 'taken' && !this.submitting(),
  );
  private readonly newRoomInput = viewChild<ElementRef<HTMLInputElement>>('newRoomInput');
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  private checkAbort: AbortController | undefined;

  ngOnDestroy(): void {
    this.cancelCheck();
  }

  removeRoom(roomId: string): void {
    this.identities.removeRecentRoom(roomId);
    if (this.myRooms.includes(roomId)) void this.api.forgetMyRoom(roomId);
    this.myRooms = this.myRooms.filter((id) => id !== roomId);
    this.recentRooms.set(this.allRooms());
  }

  startCreate(): void {
    this.creating.set(true);
    void this.suggestName();
    // Focus the field so your own name can be typed straight away (desktop; iPads keep the
    // keyboard closed until the field is tapped).
    setTimeout(() => {
      const input = this.newRoomInput()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  cancelCreate(): void {
    this.cancelCheck();
    this.creating.set(false);
    this.nameStatus.set('idle');
  }

  /** Fills in a random name that isn't taken yet (tries a few times; clashes are very rare). */
  async suggestName(): Promise<void> {
    this.cancelCheck();
    for (let attempt = 0; attempt < 5; attempt++) {
      const name = randomRoomName();
      this.newName.set(name);
      if (await this.check(name, 0)) return;
      if (this.newName() !== name) return; // the user started typing meanwhile
    }
  }

  onNewNameInput(value: string): void {
    this.newName.set(value);
    void this.check(value, CHECK_DELAY_MS);
  }

  async createRoom(): Promise<void> {
    if (!this.canCreate()) return;
    const id = this.newRoomId();
    this.submitting.set(true);
    try {
      // Check once more right before creating: someone else may have taken it meanwhile.
      const free = await this.check(this.newName(), 0);
      if (!free && this.nameStatus() === 'taken') return;
      void this.router.navigate(['/r', id]);
    } finally {
      this.submitting.set(false);
    }
  }

  /**
   * Checks after a short pause whether the typed name is free and updates nameStatus.
   * Resolves true if it is free; false if taken, invalid, superseded by newer typing, or
   * the server couldn't be asked ('unknown', which still allows creating).
   */
  private async check(name: string, delayMs: number): Promise<boolean> {
    this.cancelCheck();
    if (roomNameProblem(name)) {
      this.nameStatus.set('idle');
      return false;
    }
    const id = normalizeRoomName(name);
    this.nameStatus.set('checking');
    const abort = new AbortController();
    this.checkAbort = abort;
    if (delayMs > 0) {
      await new Promise<void>((resolve) => {
        this.checkTimer = setTimeout(resolve, delayMs);
        abort.signal.addEventListener('abort', () => resolve(), { once: true });
      });
      if (abort.signal.aborted) return false;
    }
    try {
      const exists = await this.api.roomExists(id, abort.signal);
      if (abort.signal.aborted) return false;
      this.nameStatus.set(exists ? 'taken' : 'free');
      return !exists;
    } catch {
      if (abort.signal.aborted) return false;
      this.nameStatus.set('unknown');
      return false;
    }
  }

  private cancelCheck(): void {
    clearTimeout(this.checkTimer);
    this.checkAbort?.abort();
    this.checkAbort = undefined;
  }

  /* ---------- Join a room ---------- */

  joinRoom(): void {
    const problem = roomNameProblem(this.roomId());
    if (problem) {
      this.error.set(`${problem} For example: brave-owlbear-4821.`);
      return;
    }
    this.error.set('');
    void this.router.navigate(['/r', normalizeRoomName(this.roomId())]);
  }
}
