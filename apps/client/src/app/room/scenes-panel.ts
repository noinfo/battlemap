import { Component, inject, input, output, signal } from '@angular/core';
import { SCENE_NAME_MAX, type Scene } from '@battlemap/shared';
import { ApiService } from '../core/api';
import { initialBackground } from '../core/map-fit';
import type { RoomConnection } from '../core/room-connection';
import { UI } from '../ui';

/**
 * GM: the room's scenes (maps). Players always see the "live" scene; the GM can open another
 * one to prepare it in private and then show it to everyone.
 */
@Component({
  selector: 'app-scenes-panel',
  imports: [UI],
  template: `
    <app-panel heading="Scenes" (closed)="closed.emit()">
      <p class="hint">
        Everyone sees the <strong>live</strong> scene. Open another one to prepare it in private,
        then show it to everyone.
      </p>

      <ul class="scenes">
        @for (scene of connection().scenes(); track scene.id) {
          <li
            [class.live]="scene.id === connection().activeSceneId()"
            [class.open]="scene.id === connection().viewSceneId()"
          >
            <div class="thumb" [class.empty]="!scene.background">
              @if (scene.background; as bg) {
                <img [src]="bg.url" alt="" />
              } @else {
                <app-icon name="grid" />
              }
            </div>
            <div class="info">
              @if (renamingId() === scene.id) {
                <form (submit)="$event.preventDefault(); finishRename(scene, nameInput.value)">
                  <input
                    #nameInput
                    appField
                    [value]="scene.name"
                    [attr.maxlength]="maxName"
                    aria-label="Scene name"
                    (blur)="finishRename(scene, nameInput.value)"
                    (keydown.escape)="renamingId.set(null)"
                  />
                </form>
              } @else {
                <span class="name">{{ scene.name }}</span>
              }
              <span class="meta">
                {{ scene.grid.cols }} × {{ scene.grid.rows }}
                @if (scene.id === connection().activeSceneId()) {
                  <app-badge tone="success">Live</app-badge>
                }
                @if (scene.id === connection().viewSceneId() && connection().isPreviewing()) {
                  <app-badge tone="info">Open here</app-badge>
                }
              </span>
              <div class="actions">
                @if (scene.id !== connection().viewSceneId()) {
                  <button
                    type="button"
                    appButton
                    (click)="connection().previewScene(scene.id)"
                    [title]="
                      scene.id === connection().activeSceneId()
                        ? 'Back to the live scene'
                        : 'Open it here to prepare it – players don’t see it yet'
                    "
                  >
                    {{ scene.id === connection().activeSceneId() ? 'Back to live' : 'Open' }}
                  </button>
                }
                @if (scene.id !== connection().activeSceneId()) {
                  <button
                    type="button"
                    appButton
                    variant="primary"
                    (click)="showToEveryone(scene)"
                    title="Everyone switches to this scene"
                  >
                    Show to everyone
                  </button>
                }
                <button
                  type="button"
                  appButton
                  (click)="renamingId.set(scene.id)"
                  [attr.aria-label]="'Rename ' + scene.name"
                  title="Rename"
                >
                  ✎
                </button>
                <button
                  type="button"
                  appButton
                  variant="danger"
                  [disabled]="connection().scenes().length <= 1"
                  (click)="remove(scene)"
                  [attr.aria-label]="'Delete ' + scene.name"
                  [title]="
                    connection().scenes().length <= 1
                      ? 'The last scene can’t be deleted'
                      : 'Delete this scene with its tokens and drawings (can be undone)'
                  "
                >
                  <app-icon name="trash" />
                </button>
              </div>
            </div>
          </li>
        }
      </ul>

      <section class="new">
        <h3>New scene</h3>
        <button type="button" appButton (click)="createEmpty()">
          <app-icon name="plus" /> Empty grid
        </button>
        <app-file-button accept="image/*" [busy]="uploading()" (chosen)="createFromPicture($event)">
          <app-icon name="plus" />
          {{ uploading() ? 'Uploading…' : 'From a map picture…' }}
        </app-file-button>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <p class="hint small">New scenes open here first, so you can set them up in private.</p>
      </section>
    </app-panel>
  `,
  styleUrl: './side-panel.scss',
})
export class ScenesPanel {
  readonly connection = input.required<RoomConnection>();
  readonly closed = output<void>();
  /** A new scene was created and opened – the page opens map setup for it. */
  readonly created = output<{ withPicture: boolean }>();
  readonly deleted = output<string>();
  readonly shown = output<string>();

  private readonly api = inject(ApiService);
  readonly maxName = SCENE_NAME_MAX;
  readonly renamingId = signal<string | null>(null);
  readonly uploading = signal(false);
  readonly error = signal('');

  finishRename(scene: Scene, value: string): void {
    if (this.renamingId() !== scene.id) return;
    this.renamingId.set(null);
    const name = value.trim().slice(0, SCENE_NAME_MAX);
    if (name && name !== scene.name) this.connection().updateScene(scene.id, { name });
  }

  showToEveryone(scene: Scene): void {
    this.connection().setActiveScene(scene.id);
    this.shown.emit(scene.name);
  }

  remove(scene: Scene): void {
    this.connection().deleteScene(scene.id);
    this.deleted.emit(scene.name);
  }

  createEmpty(): void {
    const conn = this.connection();
    const id = conn.createScene();
    conn.previewScene(id);
    this.created.emit({ withPicture: false });
  }

  async createFromPicture(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) {
      this.error.set('Please choose a picture (JPG, PNG or WebP).');
      return;
    }
    this.error.set('');
    this.uploading.set(true);
    try {
      const conn = this.connection();
      const map = await this.api.uploadMapImage(conn.roomId, file);
      const grid = conn.grid();
      const background = initialBackground(map.url, map.width, map.height, grid);
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, SCENE_NAME_MAX) || undefined;
      const id = conn.createScene({ name, background, grid });
      conn.previewScene(id);
      this.created.emit({ withPicture: true });
    } catch {
      this.error.set('That picture could not be used. Try a JPG or PNG.');
    } finally {
      this.uploading.set(false);
    }
  }
}
