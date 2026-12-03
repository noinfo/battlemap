import { afterEach, describe, expect, it, vi } from 'vitest';
import { lockPageScroll } from './page-lock';

describe('lockPageScroll', () => {
  let unlock: (() => void) | undefined;
  afterEach(() => {
    unlock?.();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  function scrolledBy(y: number) {
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(y);
    return vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  }

  it('locks the page and removes a leftover scroll offset', () => {
    const scrollTo = scrolledBy(300);
    unlock = lockPageScroll(document);
    expect(document.documentElement.classList).toContain('page-locked');
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('leaves the page alone while someone is typing, and fixes it once they stop', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    const scrollTo = scrolledBy(250);
    unlock = lockPageScroll(document);
    expect(scrollTo).not.toHaveBeenCalled();
    input.blur(); // keyboard closes
    document.dispatchEvent(new FocusEvent('focusout'));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('does nothing when the page is at the top, and unlocks again', () => {
    const scrollTo = scrolledBy(0);
    unlock = lockPageScroll(document);
    expect(scrollTo).not.toHaveBeenCalled();
    unlock();
    unlock = undefined;
    expect(document.documentElement.classList).not.toContain('page-locked');
  });
});
