import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { isValidRoomId } from '@battlemap/shared';
import { IdentityService } from '../core/identity.service';
import { randomRoomId } from '../core/ids';

@Component({
  selector: 'app-home-page',
  imports: [RouterLink],
  template: `
    <main class="home">
      <h1>Battlemap</h1>
      <p class="lead">A shared battle mat for your online table.</p>

      @if (recentRooms().length > 0) {
        <section class="card">
          <h2>Your rooms</h2>
          <p class="hint">Rooms you joined on this device. You come back as the same player.</p>
          <ul class="recent">
            @for (room of recentRooms(); track room.roomId) {
              <li>
                <a class="open" [routerLink]="['/r', room.roomId]" [title]="'Open ' + room.roomId">
                  <strong>{{ room.roomId }}</strong>
                  <span class="as">as {{ room.name }}</span>
                </a>
                <button
                  type="button"
                  class="remove"
                  (click)="removeRoom(room.roomId)"
                  [attr.aria-label]="'Remove ' + room.roomId + ' from this list'"
                  title="Remove from this list. The room itself is not deleted, and its link still works."
                >
                  ✕
                </button>
              </li>
            }
          </ul>
        </section>
      }

      <section class="card">
        <h2>Start a new table</h2>
        <p class="hint">Creates a new room. Share its link with your players.</p>
        <button type="button" class="primary" (click)="createRoom()">Create a room</button>
      </section>

      <section class="card">
        <h2>Join a table</h2>
        <p class="hint">Got a link? Just open it. Or type the room name here.</p>
        <form (submit)="$event.preventDefault(); joinRoom()">
          <label for="room-id">Room name</label>
          <div class="row">
            <input
              id="room-id"
              [value]="roomId()"
              (input)="roomId.set($any($event.target).value)"
              placeholder="e.g. brave-otter-4821"
              autocomplete="off"
              autocapitalize="off"
            />
            <button type="submit">Join</button>
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </form>
      </section>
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
      color: var(--muted);
    }
    .card {
      background: var(--surface);
      border-radius: 12px;
      padding: 1rem 1.25rem 1.25rem;
      margin-top: 1rem;
      box-shadow: var(--shadow);
    }
    h2 {
      font-size: 1.1rem;
      margin: 0 0 0.25rem;
    }
    .hint {
      margin: 0 0 0.75rem;
      color: var(--muted);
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
      border: 1px solid #b9b9b9;
      border-radius: 8px;
      color: inherit;
      text-decoration: none;
    }
    .open:hover {
      background: #f2f6ff;
      border-color: var(--primary);
    }
    .as {
      color: var(--muted);
      font-size: 0.9rem;
    }
    .remove {
      min-width: 2.75rem;
      color: var(--muted);
    }
    .error {
      color: var(--danger);
      margin: 0.5rem 0 0;
    }
  `,
})
export class HomePage {
  private readonly router = inject(Router);
  private readonly identities = inject(IdentityService);
  readonly recentRooms = signal(this.identities.recentRooms());
  readonly roomId = signal('');
  readonly error = signal('');

  removeRoom(roomId: string): void {
    this.identities.removeRecentRoom(roomId);
    this.recentRooms.set(this.identities.recentRooms());
  }

  createRoom(): void {
    void this.router.navigate(['/r', randomRoomId()]);
  }

  joinRoom(): void {
    const id = this.roomId().trim().toLowerCase();
    if (!isValidRoomId(id)) {
      this.error.set('Room names use only letters, numbers and dashes, e.g. brave-otter-4821.');
      return;
    }
    this.error.set('');
    void this.router.navigate(['/r', id]);
  }
}
