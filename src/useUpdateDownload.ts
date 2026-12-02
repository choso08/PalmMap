import type { File } from 'expo-file-system';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { t } from './i18n';
import { useSettings } from './settings';
import { downloadUpdate, installUpdate, type UpdateInfo } from './services/update';
import { notifyUpdateReady, prepareUpdateNotice } from './services/updateNotice';

/**
 * Download the new version and open the installer.
 *
 * It lives here, and not inside one of the screens, because **two places do
 * this**: the notice that appears when the app opens and the settings section.
 * Two copies of the same code would drift apart — and the part that would
 * drift is the error handling, which is exactly the part nobody tries.
 *
 * It sits at the level of `src/`, next to `settings.tsx`, where the hooks used
 * by more than one component already live.
 */
export function useUpdateDownload() {
  // "New version downloaded" can be switched off (Settings → Notifications).
  const { settings } = useSettings();
  const noticesOn = useRef(settings.notifyUpdates);
  noticesOn.current = settings.notifyUpdates;
  const [progress, setProgress] = useState<number | null>(null);
  /** The APK already downloaded, waiting to be installed. */
  const [ready, setReady] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * Whether someone gave up while this was downloading.
   *
   * It exists because of the automatic download: someone who opens the app and
   * finds an update running on its own must be able to say "not now" **before**
   * the installer jumps in front of them. In a `ref` and not in state because
   * the reader is the function already running, which kept the value it
   * started with.
   */
  const gaveUp = useRef(false);
  /** What is being installed, for the "did not finish" note. */
  const target = useRef<UpdateInfo | null>(null);

  const start = useCallback(async (info: UpdateInfo) => {
    gaveUp.current = false;
    target.current = info;
    setProgress(0);
    setError(null);
    // Asked now, while the person is tapping: the notice at the end needs it.
    if (noticesOn.current) {
      void prepareUpdateNotice();
    }
    try {
      const file = await downloadUpdate(info, setProgress, noticesOn.current);
      setReady(file);
      // The notice with its Install button: the way back to the installer
      // when the app went to the background meanwhile, or the installer was
      // closed (`updateNotice.ts`).
      if (noticesOn.current) {
        void notifyUpdateReady(info);
      }
      // The installer opens right after: whoever pressed "update" does not
      // want to press another button. If they close the installer without
      // installing, the button stays there to open it again. Not from the
      // background — Android does not allow it; the notice does it then.
      if (!gaveUp.current && AppState.currentState === 'active') {
        await installUpdate(file, info);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t().common.failed);
    } finally {
      setProgress(null);
    }
  }, []);

  /**
   * Give up: what is already downloading finishes, but the installer does not
   * open.
   *
   * The download is deliberately not cancelled halfway — the file stays in the
   * cache and, if the person changes their mind shortly, it is already here.
   */
  const cancel = useCallback(() => {
    gaveUp.current = true;
  }, []);

  const install = useCallback(async () => {
    if (!ready || !target.current) {
      return;
    }
    setError(null);
    try {
      await installUpdate(ready, target.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : t().common.failed);
    }
  }, [ready]);

  return {
    /** How far it has got, from 0 to 1. `null` when not downloading. */
    progress,
    downloading: progress !== null,
    ready: ready !== null,
    error,
    start,
    cancel,
    install,
  };
}
