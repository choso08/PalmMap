/**
 * The web version's size on a computer's screen follows the screen (author,
 * 3 December 2026: on a 1440p monitor at 100 % the whole app was small, "it
 * has to adapt by itself to the machine's resolution"). The browser already
 * follows the system's own scaling (Windows at 150 % gives a 1707 px wide
 * page); on top of that, a big window gets a bigger app: the page is zoomed by
 * `uiScale()` — 1 up to `BASE_W` × `BASE_H`, growing with the smaller of the
 * two ratios up to `MAX_SCALE`. Phones and tablets keep 1.
 *
 * How: CSS `zoom` on the root element. React Native for Web measures the
 * window from `visualViewport`, which zoom does not change, so it is shown a
 * viewport divided by the zoom (the page's own units); every layout, the
 * column on the left included, is then worked out in those units. MapLibre
 * reads its container's scale itself (`DOM.getScale`); its canvas is drawn at
 * `devicePixelRatio × uiScale()` so the map stays sharp (`maplibre.tsx`).
 */

/** At or under this window (CSS px), nothing is zoomed. */
const BASE_W = 1600;
const BASE_H = 960;
const MAX_SCALE = 1.5;

let scale = 1;
const listeners = new Set<(s: number) => void>();

export function uiScale(): number {
  return scale;
}

export function onUiScale(listener: (s: number) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A computer: the main pointer is a mouse and the browser does not say phone. */
function isComputer(): boolean {
  if (/Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent ?? '')) {
    return false;
  }
  try {
    return !matchMedia('(pointer: coarse)').matches;
  } catch {
    return true;
  }
}

function wanted(width: number, height: number): number {
  const s = Math.min(width / BASE_W, height / BASE_H);
  // Steps of 0.05: a window dragged wider does not re-lay out every pixel.
  return Math.round(Math.min(MAX_SCALE, Math.max(1, s)) * 20) / 20;
}

export function installUiScale(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !isComputer()) {
    return;
  }
  const real = window.visualViewport;
  if (!real) {
    return;
  }
  // What React Native for Web reads: the real viewport in the zoomed page's units.
  const shown = {
    get width() {
      return real.width / scale;
    },
    get height() {
      return real.height / scale;
    },
    get scale() {
      return real.scale;
    },
    addEventListener: real.addEventListener.bind(real),
    removeEventListener: real.removeEventListener.bind(real),
  };
  try {
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => shown });
  } catch {
    return;
  }
  const apply = () => {
    // A pinch zooms the visual viewport and shrinks its width; times its
    // scale it is the window again (as React Native for Web measures it), so
    // a pinch does not re-scale the app under the fingers.
    const next = wanted(real.width * real.scale, real.height * real.scale);
    if (next === scale) {
      return;
    }
    scale = next;
    document.documentElement.style.setProperty('zoom', String(next));
    // React Native for Web re-measures on the viewport's resize event.
    real.dispatchEvent(new Event('resize'));
    listeners.forEach((l) => l(next));
  };
  real.addEventListener('resize', apply);
  apply();
}
