import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';

import type { CropRect } from '../core/api';
import { UiButton } from '../ui/button';

type DragMode = 'move' | 'resize';

/**
 * Lets you choose which square part of a picture becomes the token:
 * drag the frame to move it, drag its corner (or use the slider) to resize. Works with touch.
 */
@Component({
  selector: 'app-image-cropper',
  imports: [UiButton],
  template: `
    <p class="hint">
      Drag the frame to choose what’s shown on the token. Drag its corner to resize.
    </p>
    <div class="frame" #frame>
      <img #img [src]="url()" alt="Picture to crop" draggable="false" (load)="onLoad()" />
      @if (scale() > 0) {
        <div
          class="selection"
          [style.left.px]="crop().x * scale()"
          [style.top.px]="crop().y * scale()"
          [style.width.px]="crop().size * scale()"
          [style.height.px]="crop().size * scale()"
          (pointerdown)="start($event, 'move')"
          title="Drag to move"
        >
          <span
            class="handle"
            (pointerdown)="start($event, 'resize'); $event.stopPropagation()"
            title="Drag to resize"
            aria-hidden="true"
          ></span>
        </div>
      }
    </div>

    @if (natural(); as n) {
      <label class="slider">
        Size
        <input
          type="range"
          [min]="minSize()"
          [max]="maxSize()"
          [value]="crop().size"
          (input)="resizeAroundCentre(+$any($event.target).value)"
          aria-label="Size of the shown part"
        />
      </label>
    }

    <div class="actions">
      <button type="button" appButton (click)="cancelled.emit()">Cancel</button>
      <button
        type="button"
        appButton
        variant="primary"
        [disabled]="!natural()"
        (click)="confirmed.emit(crop())"
      >
        Use this part
      </button>
    </div>
  `,
  styleUrl: './image-cropper.scss',
})
export class ImageCropper implements OnInit {
  readonly file = input.required<Blob>();
  readonly confirmed = output<CropRect>();
  readonly cancelled = output<void>();

  private readonly frame = viewChild.required<ElementRef<HTMLDivElement>>('frame');
  private readonly img = viewChild.required<ElementRef<HTMLImageElement>>('img');
  private readonly destroyRef = inject(DestroyRef);

  readonly url = signal('');
  readonly natural = signal<{ width: number; height: number } | undefined>(undefined);
  /** Displayed pixels per picture pixel. */
  readonly scale = signal(0);
  readonly crop = signal<CropRect>({ x: 0, y: 0, size: 0 });
  readonly maxSize = computed(() => {
    const n = this.natural();
    return n ? Math.min(n.width, n.height) : 0;
  });
  readonly minSize = computed(() => Math.max(16, Math.round(this.maxSize() * 0.1)));

  private drag:
    | { mode: DragMode; pointerId: number; startX: number; startY: number; startCrop: CropRect }
    | undefined;

  ngOnInit(): void {
    const url = URL.createObjectURL(this.file());
    this.url.set(url);
    const resize = new ResizeObserver(() => this.updateScale());
    resize.observe(this.frame().nativeElement);
    this.destroyRef.onDestroy(() => {
      resize.disconnect();
      URL.revokeObjectURL(url);
    });
  }

  onLoad(): void {
    const img = this.img().nativeElement;
    const n = { width: img.naturalWidth, height: img.naturalHeight };
    this.natural.set(n);
    const size = Math.min(n.width, n.height);
    // Start with the largest centred square.
    this.crop.set({ x: (n.width - size) / 2, y: (n.height - size) / 2, size });
    this.updateScale();
  }

  private updateScale(): void {
    const n = this.natural();
    const width = this.img().nativeElement.clientWidth;
    if (n && width > 0) this.scale.set(width / n.width);
  }

  start(event: PointerEvent, mode: DragMode): void {
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    this.drag = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startCrop: this.crop(),
    };
    const move = (e: PointerEvent) => this.onMove(e);
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.drag?.pointerId) return;
      this.drag = undefined;
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  private onMove(event: PointerEvent): void {
    const drag = this.drag;
    const n = this.natural();
    const scale = this.scale();
    if (!drag || !n || scale <= 0 || event.pointerId !== drag.pointerId) return;
    const dx = (event.clientX - drag.startX) / scale;
    const dy = (event.clientY - drag.startY) / scale;
    const c = drag.startCrop;
    if (drag.mode === 'move') {
      this.crop.set({
        size: c.size,
        x: clamp(c.x + dx, 0, n.width - c.size),
        y: clamp(c.y + dy, 0, n.height - c.size),
      });
    } else {
      // Top-left corner stays put; the frame stays square and inside the picture.
      const wanted = c.size + Math.max(dx, dy);
      const size = clamp(wanted, this.minSize(), Math.min(n.width - c.x, n.height - c.y));
      this.crop.set({ x: c.x, y: c.y, size });
    }
  }

  /** Slider: resize while keeping the frame centred on the same spot. */
  resizeAroundCentre(size: number): void {
    const n = this.natural();
    if (!n) return;
    const c = this.crop();
    const cx = c.x + c.size / 2;
    const cy = c.y + c.size / 2;
    this.crop.set({
      size,
      x: clamp(cx - size / 2, 0, n.width - size),
      y: clamp(cy - size / 2, 0, n.height - size),
    });
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
