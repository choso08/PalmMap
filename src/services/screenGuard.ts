import { requireOptionalNativeModule } from 'expo';
import { useEffect } from 'react';

/**
 * Keeps private screens out of screenshots, screen recordings and the
 * recent-apps thumbnail (Android's FLAG_SECURE, `ScreenGuardModule.kt`).
 * Counted: two private parts open at once keep it on until both are gone.
 * Without the native module (an older build) nothing happens.
 */
const guard = requireOptionalNativeModule<{ setSecure(on: boolean): boolean }>(
  'PalmMapScreenGuard',
);

let holders = 0;

function hold(): () => void {
  holders += 1;
  if (holders === 1) {
    try {
      guard?.setSecure(true);
    } catch {
      // Not protected, but the screen still works.
    }
  }
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders === 0) {
      try {
        guard?.setSecure(false);
      } catch {
        // Nothing to undo.
      }
    }
  };
}

/** While `active`, this screen cannot be captured. */
export function useSecureScreen(active: boolean): void {
  useEffect(() => (active ? hold() : undefined), [active]);
}
