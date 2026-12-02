import { Directive } from '@angular/core';

/**
 * Text fields, number fields and selects: `<input appField>`, `<select appField>`,
 * `<textarea appField>`. A directive rather than a component, because inputs can't host a
 * template; its styles (`field.scss`) are part of the global styles. Theme hook: `.ui-field`.
 */
@Directive({
  selector: 'input[appField], select[appField], textarea[appField]',
  host: { class: 'ui-field' },
})
export class UiField {}
