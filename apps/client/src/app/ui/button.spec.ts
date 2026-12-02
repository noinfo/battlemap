import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { UiButton, type ButtonVariant } from './button';
import { UiButtonGroup } from './button-group';

@Component({
  imports: [UiButton, UiButtonGroup],
  template: `
    <app-button-group label="Shape" choice>
      <button type="button" appButton [variant]="variant()" [pressed]="pressed()">Line</button>
    </app-button-group>
    <button type="button" appButton class="plain">Plain</button>
  `,
})
class Host {
  readonly variant = signal<ButtonVariant>('default');
  readonly pressed = signal<boolean | undefined>(undefined);
}

function setup() {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return {
    fixture,
    button: el.querySelector('app-button-group button') as HTMLButtonElement,
    plain: el.querySelector('button.plain') as HTMLButtonElement,
    group: el.querySelector('app-button-group') as HTMLElement,
  };
}

describe('UiButton', () => {
  it('stays a native button with the theme hook class', () => {
    const { plain } = setup();
    expect(plain.tagName).toBe('BUTTON');
    expect(plain.classList).toContain('ui-button');
    expect(plain.hasAttribute('aria-pressed')).toBe(false);
  });

  it('shows variants as modifier classes', () => {
    const { fixture, button } = setup();
    fixture.componentInstance.variant.set('primary');
    fixture.detectChanges();
    expect(button.classList).toContain('ui-button--primary');
    fixture.componentInstance.variant.set('danger');
    fixture.detectChanges();
    expect(button.classList).not.toContain('ui-button--primary');
    expect(button.classList).toContain('ui-button--danger');
  });

  it('is a toggle with aria-pressed once pressed is set', () => {
    const { fixture, button } = setup();
    fixture.componentInstance.pressed.set(false);
    fixture.detectChanges();
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.classList).not.toContain('ui-button--pressed');
    fixture.componentInstance.pressed.set(true);
    fixture.detectChanges();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.classList).toContain('ui-button--pressed');
  });

  it('groups buttons as a labelled group', () => {
    const { group } = setup();
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe('Shape');
    expect(group.classList).toContain('ui-button-group--choice');
  });
});
