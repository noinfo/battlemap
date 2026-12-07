import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { pictureChoices, TOKEN_SIZES, type Token } from '@battlemap/shared';
import { ApiService } from '../core/api';
import { PLAYER_COLORS } from '../core/identity.service';
import { initials, type RoomConnection } from '../core/room-connection';
import { UI } from '../ui';
import { ImageCropper } from './image-cropper';
import { TokenStatuses } from './token-statuses';
import { textColorOn } from '../ui/colors';
import type { CropRect } from '../core/api';

const NOBODY = '';

/**
 * Side panel (bottom sheet on phones) to add a token or edit/delete the selected one.
 * Players edit their own tokens; the GM edits all and can assign owners.
 */
@Component({
  selector: 'app-token-panel',
  imports: [UI, ImageCropper, TokenStatuses],
  template: `
    <app-panel
      [heading]="isNew() ? 'Add a token' : readOnly() ? 'Token' : 'Edit token'"
      width="21rem"
      (closed)="closed.emit()"
    >
      @if (readOnly()) {
        <p class="hint">
          This is <strong>{{ ownerName() ?? 'the GM' }}</strong>’s token{{
            token()?.name ? ' “' + token()?.name + '”' : ''
          }}. Only {{ ownerName() ?? 'the GM' }} or the GM can change it – but you can still move it
          on the map and change its status.
        </p>
      }
      <!-- Statuses apply right away for everyone (D21): outside the form, which waits for Save. -->
      @if (token(); as t) {
        <app-token-statuses class="statuses" [connection]="connection()" [token]="t" />
      }
      @if (!readOnly()) {
        <form (submit)="$event.preventDefault(); save()">
          <div
            class="preview"
            [class.no-colour]="color() === 'transparent'"
            [style.background]="color() === 'transparent' ? null : color()"
            [style.color]="textColor()"
          >
            @if (image(); as src) {
              <img [src]="src" alt="" />
            } @else {
              <span>{{ label() || '?' }}</span>
            }
          </div>

          <label for="token-name">Name</label>
          <input
            appField
            id="token-name"
            [value]="name()"
            (input)="setName($any($event.target).value)"
            placeholder="e.g. Brakka, Wolf, Goblin 2"
            maxlength="40"
          />
          <label class="check">
            <input
              type="checkbox"
              [checked]="showNamePlate()"
              (change)="showNamePlate.set($any($event.target).checked)"
            />
            Show name under the token
          </label>

          <fieldset>
            <legend>Picture</legend>
            @if (pendingFile(); as file) {
              <app-image-cropper
                [file]="file"
                (confirmed)="uploadCropped(file, $event)"
                (cancelled)="pendingFile.set(undefined)"
              />
            } @else {
              <p class="hint small">
                A picture replaces the initials. You choose which square part is shown.
              </p>
              <div class="row">
                <app-file-button accept="image/*" [busy]="uploading()" (chosen)="choose($event)">
                  {{ uploading() ? 'Uploading…' : image() ? 'Change picture…' : 'Choose picture…' }}
                </app-file-button>
                @if (hasEarlier()) {
                  <button type="button" appButton (click)="pickingEarlier.set(true)">
                    Earlier pictures…
                  </button>
                }
                @if (image()) {
                  <button type="button" appButton (click)="image.set(undefined)">
                    Remove picture
                  </button>
                }
              </div>
            }
            @if (uploadError()) {
              <p class="error" role="alert">{{ uploadError() }}</p>
            }
          </fieldset>
          @if (pickingEarlier()) {
            <app-dialog heading="Earlier pictures" (closed)="pickingEarlier.set(false)">
              <p class="hint small">Pictures used in this room before. Tap one to use it.</p>
              @for (group of earlierGroups(); track group.title) {
                <h3 class="group">{{ group.title }}</h3>
                <div class="pictures">
                  @for (url of group.urls; track url) {
                    <button
                      type="button"
                      class="picture"
                      [attr.aria-pressed]="url === image()"
                      title="Use this picture"
                      (click)="image.set(url); pickingEarlier.set(false)"
                    >
                      <img [src]="url" alt="" loading="lazy" />
                      @if (url === image()) {
                        <app-icon name="check" class="chosen" />
                      }
                    </button>
                  }
                </div>
              }
              <div class="ui-dialog__actions">
                <button type="button" appButton (click)="pickingEarlier.set(false)">Close</button>
              </div>
            </app-dialog>
          }

          @if (!image()) {
            <label for="token-label">Initials</label>
            <input
              appField
              id="token-label"
              class="short"
              [value]="label()"
              (input)="label.set($any($event.target).value.slice(0, 3))"
              maxlength="3"
            />
          }

          <fieldset>
            <legend>Colour</legend>
            <app-color-picker
              label="Token colour"
              [colors]="colors"
              [value]="color()"
              [allowTransparent]="true"
              (valueChange)="color.set($event)"
            />
          </fieldset>

          <fieldset>
            <legend>Size</legend>
            <app-button-group label="Size" choice spaced>
              @for (s of sizes; track s) {
                <button
                  type="button"
                  appButton
                  [pressed]="s === size()"
                  (click)="size.set(s)"
                  [title]="s + ' × ' + s + ' squares'"
                >
                  {{ s }}×{{ s }}
                </button>
              }
            </app-button-group>
          </fieldset>

          @if (connection().isGm()) {
            <label for="token-owner">Belongs to</label>
            <select
              appField
              id="token-owner"
              [value]="ownerId()"
              (change)="ownerId.set($any($event.target).value)"
            >
              <option [value]="nobody">Nobody (GM / enemy)</option>
              @for (p of connection().players(); track p.id) {
                <option [value]="p.id">{{ p.name }}</option>
              }
            </select>
          }

          <div class="actions">
            <button
              type="submit"
              appButton
              variant="primary"
              [disabled]="uploading() || pendingFile()"
            >
              {{ isNew() ? 'Put on the map' : 'Save changes' }}
            </button>
            @if (!isNew()) {
              <button
                type="button"
                appButton
                (click)="duplicate()"
                [disabled]="uploading()"
                title="Put a copy next to it with the next number, e.g. Rat → Rat 1 → Rat 2. Press again for more."
              >
                <app-icon name="copy" /> Duplicate
              </button>
              <button type="button" appButton variant="danger" (click)="remove()">
                Delete token
              </button>
            }
          </div>
        </form>
      }
    </app-panel>
  `,
  styleUrl: './token-panel.scss',
})
export class TokenPanel {
  readonly connection = input.required<RoomConnection>();
  /** The token to edit; undefined = add a new one. */
  readonly token = input<Token | undefined>(undefined);
  readonly closed = output<void>();
  readonly deleted = output<Token>();
  /** A copy was created; the page selects it so pressing Duplicate again continues the series. */
  readonly duplicated = output<Token>();

  private readonly api = inject(ApiService);
  /** Player colours plus white; transparent and custom colours come from the picker. */
  readonly colors = [...PLAYER_COLORS, '#ffffff'];
  readonly sizes = TOKEN_SIZES;
  readonly nobody = NOBODY;

  readonly isNew = computed(() => this.token() === undefined);
  readonly readOnly = computed(() => {
    const token = this.token();
    return token !== undefined && !this.connection().canEdit(token);
  });
  readonly ownerName = computed(() => this.connection().playerName(this.token()?.ownerId));

  /** Reset the form only when a different token is opened, not on every remote change. */
  private readonly formKey = computed(() => this.token()?.id ?? 'new');
  private initial<T>(pick: (token: Token | undefined, conn: RoomConnection) => T) {
    return linkedSignal({
      source: this.formKey,
      computation: () => untracked(() => pick(this.token(), this.connection())),
    });
  }

  readonly name = this.initial((t, c) => t?.name ?? (c.isGm() ? '' : c.me.name));
  readonly label = this.initial((t, c) => t?.label ?? (c.isGm() ? '' : initials(c.me.name)));
  readonly color = this.initial((t, c) => t?.color ?? c.me.color);
  readonly size = this.initial((t) => t?.size ?? 1);
  readonly image = this.initial((t) => t?.image);
  readonly showNamePlate = this.initial((t) => t?.showNamePlate ?? true);
  readonly ownerId = this.initial((t, c) =>
    t ? (t.ownerId ?? NOBODY) : c.isGm() ? NOBODY : c.me.id,
  );
  /** Initials follow the name until edited by hand. */
  private readonly labelEdited = this.initial((t) => t !== undefined);

  readonly textColor = computed(() => textColorOn(this.color()));
  readonly uploading = signal(false);
  /** Picture waiting for the user to choose the visible part. */
  readonly pendingFile = signal<Blob | undefined>(undefined);
  readonly uploadError = signal('');
  /** The "Earlier pictures" dialog is open (D22). */
  readonly pickingEarlier = signal(false);
  readonly earlierGroups = computed(() => {
    const conn = this.connection();
    const { mine, others } = pictureChoices(
      conn.pictures(),
      conn.allTokens(),
      conn.me.id,
      conn.isGm(),
    );
    return [
      { title: 'Yours', urls: mine },
      { title: conn.isGm() ? 'From everyone else' : 'From other players', urls: others },
    ].filter((g) => g.urls.length);
  });
  readonly hasEarlier = computed(() => this.earlierGroups().length > 0);

  setName(value: string): void {
    this.name.set(value);
    if (!this.labelEdited()) this.label.set(value.trim() ? initials(value) : '');
  }

  /** A picture was chosen: show the cropper first. */
  choose(file: File): void {
    if (!file.type.startsWith('image/')) {
      this.uploadError.set('Please choose a picture (JPG, PNG or WebP).');
      return;
    }
    this.uploadError.set('');
    this.pendingFile.set(file);
  }

  async uploadCropped(file: Blob, crop: CropRect): Promise<void> {
    this.pendingFile.set(undefined);
    this.uploading.set(true);
    try {
      const url = await this.api.uploadTokenImage(this.connection().roomId, file, crop);
      this.image.set(url);
      this.connection().rememberPicture(url);
    } catch {
      this.uploadError.set('That picture could not be used. Try a JPG or PNG photo.');
    } finally {
      this.uploading.set(false);
    }
  }

  /** Writes the form to the token (edit) or creates a new token. */
  private apply(): Token | undefined {
    const conn = this.connection();
    const name = this.name().trim();
    const fields = {
      name: name || undefined,
      label: (this.label().trim() || initials(name)).toUpperCase(),
      color: this.color(),
      size: this.size(),
      image: this.image(),
      showNamePlate: this.showNamePlate(),
      ownerId: conn.isGm() ? this.ownerId() || undefined : (this.token()?.ownerId ?? conn.me.id),
    };
    const token = this.token();
    if (token) {
      conn.updateToken(token.id, fields);
      return token;
    }
    return conn.createToken(fields);
  }

  save(): void {
    this.apply();
    this.closed.emit();
  }

  duplicate(): void {
    const token = this.apply(); // include edits made in the panel
    if (!token) return;
    const copy = this.connection().cloneToken(token.id);
    if (copy) this.duplicated.emit(copy);
  }

  remove(): void {
    const token = this.token();
    if (!token) return;
    this.connection().deleteToken(token.id);
    this.deleted.emit(token);
    this.closed.emit();
  }
}
