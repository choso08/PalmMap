/**
 * Rows that scroll sideways — a place card's buttons, the category chips,
 * street view's dates — on a computer (author's report, December 2026: "on
 * the PC I cannot drag sideways to see more options"). A phone's finger drags
 * them; a mouse does not, and a plain wheel scrolls up and down. Here, for
 * every such row on the page:
 *
 * - the mouse wheel scrolls it sideways when it cannot scroll up and down;
 * - pressing and dragging with the mouse scrolls it, and the click that ends
 *   a drag does not press the button under it.
 *
 * Touch and pen are left to the browser.
 */

import { uiScale } from './uiScale';

/** The nearest element from `start` up that scrolls sideways and has more to show. */
function sideScroller(start: EventTarget | null): HTMLElement | null {
  let el = start instanceof Element ? (start as HTMLElement) : null;
  while (el && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') {
        return el;
      }
    }
    el = el.parentElement;
  }
  return null;
}

/** How far the mouse must move before a press becomes a drag (px). */
const DRAG_START_PX = 5;

export function installSideScroll(): void {
  if (typeof document === 'undefined') {
    return;
  }

  document.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        return; // a pinch, or a trackpad already scrolling sideways
      }
      const row = sideScroller(e.target);
      if (!row) {
        return;
      }
      // A list that scrolls up and down inside the row keeps its wheel.
      const vertical = row.scrollHeight > row.clientHeight + 1 && getComputedStyle(row).overflowY !== 'hidden';
      if (vertical) {
        return;
      }
      const before = row.scrollLeft;
      // In the page's units, as the drag below (`uiScale`).
      row.scrollLeft += (e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) / uiScale();
      if (row.scrollLeft !== before) {
        e.preventDefault();
      }
    },
    { passive: false },
  );

  let pressed: { row: HTMLElement; x: number; left: number; dragging: boolean } | null = null;
  let swallowClick = false;

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) {
      return;
    }
    const row = sideScroller(e.target);
    pressed = row ? { row, x: e.clientX, left: row.scrollLeft, dragging: false } : null;
  });

  document.addEventListener('pointermove', (e) => {
    if (!pressed || e.pointerType !== 'mouse') {
      return;
    }
    const dx = e.clientX - pressed.x;
    if (!pressed.dragging && Math.abs(dx) < DRAG_START_PX) {
      return;
    }
    pressed.dragging = true;
    // The mouse moves in the screen's pixels; the row scrolls in the page's
    // (zoomed by `uiScale`).
    pressed.row.scrollLeft = pressed.left - dx / uiScale();
    pressed.row.style.cursor = 'grabbing';
    e.preventDefault();
  });

  const release = () => {
    if (pressed?.dragging) {
      swallowClick = true;
      pressed.row.style.cursor = '';
      // The click comes right after; nothing else should be swallowed later.
      setTimeout(() => {
        swallowClick = false;
      }, 0);
    }
    pressed = null;
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);

  // Capture: before the button's own handler sees the click that ended a drag.
  document.addEventListener(
    'click',
    (e) => {
      if (swallowClick) {
        e.stopPropagation();
        e.preventDefault();
        swallowClick = false;
      }
    },
    true,
  );
}
