/**
 * While a room is shown, the page itself never scrolls (D19).
 *
 * The room is a fixed layer over the whole screen. iOS Safari draws it in place but, if the page
 * underneath is still scrolled (e.g. it came from the scrolled start page, or the keyboard of the
 * join form or the Text tool pushed the page up), it takes touches as if the layer were shifted by
 * that amount until the next scroll gesture: pings land too low and buttons don't react. So the
 * page is kept at the top: no document scrolling at all, and any leftover offset is removed as
 * soon as nobody is typing (the keyboard moves the page on purpose while it's open).
 *
 * Returns a function that undoes it.
 */
export function lockPageScroll(doc: Document): () => void {
  const win = doc.defaultView;
  if (!win) return () => undefined;
  const root = doc.documentElement;
  root.classList.add('page-locked');

  const typing = () => {
    const el = doc.activeElement as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  };
  const reset = () => {
    if (typing()) return;
    const vv = win.visualViewport;
    if (vv && vv.scale > 1.01) return; // the page is zoomed in on purpose – leave it
    if (
      win.scrollX ||
      win.scrollY ||
      root.scrollTop ||
      doc.body.scrollTop ||
      (vv && vv.offsetTop)
    ) {
      win.scrollTo(0, 0);
      root.scrollTop = 0;
      doc.body.scrollTop = 0;
    }
  };
  // After the keyboard closed, Safari settles the viewport a moment later.
  const resetSoon = () => {
    reset();
    win.setTimeout(reset, 100);
    win.setTimeout(reset, 400);
  };

  resetSoon();
  win.requestAnimationFrame(reset);
  const vv = win.visualViewport;
  vv?.addEventListener('resize', resetSoon);
  vv?.addEventListener('scroll', reset);
  win.addEventListener('scroll', reset, { passive: true });
  win.addEventListener('orientationchange', resetSoon);
  doc.addEventListener('focusout', resetSoon);

  return () => {
    root.classList.remove('page-locked');
    vv?.removeEventListener('resize', resetSoon);
    vv?.removeEventListener('scroll', reset);
    win.removeEventListener('scroll', reset);
    win.removeEventListener('orientationchange', resetSoon);
    doc.removeEventListener('focusout', resetSoon);
  };
}
