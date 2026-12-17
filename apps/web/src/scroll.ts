/**
 * Scroll `el` into view within the panes that scroll it, the least needed (like `scrollIntoView`
 * with `block` and `inline` 'nearest'), but never the page itself. The native one also scrolls
 * the document, and on iOS pans the visual viewport, which makes the whole layout (the board
 * with it) jump up and down while stepping through moves.
 */
export function revealInScroller(el: HTMLElement) {
  const root = document.scrollingElement;
  for (let box = el.parentElement; box && box !== root && box !== document.body;) {
    const style = getComputedStyle(box);
    const scrollsY = /auto|scroll/.test(style.overflowY) && box.scrollHeight > box.clientHeight;
    const scrollsX = /auto|scroll/.test(style.overflowX) && box.scrollWidth > box.clientWidth;
    if (scrollsY || scrollsX) {
      const e = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const top = b.top + box.clientTop;
      const left = b.left + box.clientLeft;
      const dy = scrollsY ? nearest(e.top, e.bottom, top, top + box.clientHeight) : 0;
      const dx = scrollsX ? nearest(e.left, e.right, left, left + box.clientWidth) : 0;
      if (dx || dy) box.scrollBy({ left: dx, top: dy, behavior: 'instant' });
    }
    box = box.parentElement;
  }
}

/** How far to scroll so [start, end] is inside [min, max], aligning its start if it's larger. */
function nearest(start: number, end: number, min: number, max: number) {
  if (start < min) return start - min;
  if (end > max) return Math.min(end - max, start - min);
  return 0;
}
