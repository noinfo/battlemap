import { Component, computed, input, output } from '@angular/core';
import { isHexColor, TRANSPARENT } from './colors';

/**
 * Colour swatches plus (optionally) "no colour" and a custom colour picker.
 * The custom swatch shows a rainbow until a custom colour is chosen, then that colour.
 */
@Component({
  selector: 'app-color-picker',
  template: `
    <div class="swatches" role="group" [attr.aria-label]="label()">
      @for (c of colors(); track c) {
        <button
          type="button"
          class="swatch"
          [class.light]="c.toLowerCase() === '#ffffff'"
          [style.background]="c"
          [class.selected]="c === value()"
          [attr.aria-pressed]="c === value()"
          [attr.aria-label]="c.toLowerCase() === '#ffffff' ? 'White' : 'Colour ' + c"
          [title]="c.toLowerCase() === '#ffffff' ? 'White' : 'Colour'"
          (click)="valueChange.emit(c)"
        ></button>
      }
      @if (allowTransparent()) {
        <button
          type="button"
          class="swatch transparent"
          [class.selected]="value() === transparent"
          [attr.aria-pressed]="value() === transparent"
          aria-label="No colour (transparent)"
          title="No colour (transparent) – good for pictures with a transparent background"
          (click)="valueChange.emit(transparent)"
        ></button>
      }
      <label
        class="swatch custom"
        [class.selected]="isCustom()"
        [style.background]="isCustom() ? value() : null"
        title="Pick any colour"
      >
        <input
          type="color"
          [value]="isCustom() ? value() : '#888888'"
          (input)="valueChange.emit($any($event.target).value)"
          aria-label="Pick any colour"
        />
      </label>
    </div>
  `,
  styles: `
    .swatches {
      display: flex;
      flex-wrap: wrap;
      gap: var(--swatch-gap, 0.4rem);
    }
    .swatch {
      position: relative;
      width: var(--swatch-size, 2.2rem);
      height: var(--swatch-size, 2.2rem);
      min-height: 0;
      padding: 0;
      border-radius: 50%;
      border: 3px solid transparent;
      cursor: pointer;
      box-sizing: border-box;
    }
    .swatch.light {
      border-color: var(--control-border);
    }
    .swatch.selected {
      border-color: var(--text);
      box-shadow: 0 0 0 2px var(--swatch-inner-ring) inset;
    }
    .transparent {
      background-color: var(--checker-light);
      background-image:
        linear-gradient(45deg, var(--checker-dark) 25%, transparent 25%),
        linear-gradient(-45deg, var(--checker-dark) 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, var(--checker-dark) 75%),
        linear-gradient(-45deg, transparent 75%, var(--checker-dark) 75%);
      background-size: 10px 10px;
      background-position:
        0 0,
        0 5px,
        5px -5px,
        -5px 0;
      border-color: var(--control-border);
    }
    .custom {
      display: inline-block;
      background: var(--rainbow);
    }
    .custom input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      opacity: 0;
      cursor: pointer;
      border: 0;
      padding: 0;
    }
  `,
})
export class ColorPicker {
  readonly colors = input.required<readonly string[]>();
  readonly value = input.required<string>();
  readonly allowTransparent = input(false);
  readonly label = input('Colour');
  readonly valueChange = output<string>();

  readonly transparent = TRANSPARENT;
  readonly isCustom = computed(() => {
    const v = this.value();
    return isHexColor(v) && !this.colors().some((c) => c.toLowerCase() === v.toLowerCase());
  });
}
