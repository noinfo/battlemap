import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { isValidRoomId } from '@battlemap/shared';
import { randomRoomId } from '../core/ids';

@Component({
  selector: 'app-home-page',
  template: `
    <main class="home">
      <h1>Battlemap</h1>
      <p class="lead">A shared battle mat for your online table.</p>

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
    .error {
      color: var(--danger);
      margin: 0.5rem 0 0;
    }
  `,
})
export class HomePage {
  private readonly router = inject(Router);
  readonly roomId = signal('');
  readonly error = signal('');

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
