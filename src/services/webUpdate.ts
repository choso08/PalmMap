import { RELEASES_API_URL, besidePage } from './config';

const RELEASES_PAGE_URL = 'https://github.com/choso08/PalmMap/releases';

/**
 * The web version's own version (author, December 2026: "the web can show its
 * version; only an app on the iPhone's home screen needs to update").
 *
 * The number is the APK's built from the same `main`: `web.yml` reads the
 * last `build-apk.yml` run and builds with `EXPO_PUBLIC_WEB_VERSION`
 * (`7.0.<n>`), and `build-web.sh` writes it beside the page as
 * `version.json`. A browser tab gets the newest page on each opening (the
 * service worker asks the network first); a home-screen app on an iPhone can
 * stay open for days, so it compares its own number with the published one.
 */
export function webVersion(): string {
  return process.env.EXPO_PUBLIC_WEB_VERSION || '—';
}

/** The build number of a "7.0.81" version, 0 when unknown. */
function buildOf(version: string): number {
  const last = Number(version.split('.').pop());
  return Number.isFinite(last) ? last : 0;
}

/** The published version when it is newer than this page's, else null. */
export async function newerWebVersion(): Promise<string | null> {
  const response = await fetch(`${besidePage('version.json')}?t=${Date.now()}`, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(String(response.status));
  }
  const data = (await response.json()) as { version?: unknown };
  const published = typeof data.version === 'string' ? data.version : '';
  return buildOf(published) > buildOf(webVersion()) ? published : null;
}

const APK_PREFIX = 'https://github.com/choso08/PalmMap/releases/download/apk-';

/**
 * Where the newest Android app (`PalmMap.apk`) is, for About on an Android
 * browser. GitHub's API answers browsers (CORS); the highest `apk-<n>` Release
 * with the file wins, as in the app's own updater (`checkForUpdate`). If the
 * API cannot be asked, this page's own build, then the Releases page.
 */
export async function latestApkUrl(): Promise<string> {
  try {
    const response = await fetch(RELEASES_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (response.ok) {
      const list = (await response.json()) as {
        tag_name?: string;
        draft?: boolean;
        prerelease?: boolean;
        assets?: { name?: string; browser_download_url?: string }[];
      }[];
      let best = 0;
      let url = '';
      for (const entry of Array.isArray(list) ? list : []) {
        const tag = String(entry?.tag_name ?? '');
        if (entry?.draft || entry?.prerelease || !/^apk-\d+$/.test(tag)) {
          continue;
        }
        const build = Number(tag.slice(4));
        const apk = (entry.assets ?? []).find((a) => a?.name?.endsWith('.apk'));
        if (build > best && apk?.browser_download_url?.startsWith(APK_PREFIX)) {
          best = build;
          url = apk.browser_download_url;
        }
      }
      if (url) {
        return url;
      }
    }
  } catch {
    // The fallbacks below.
  }
  const build = buildOf(webVersion());
  return build > 0 ? `${APK_PREFIX}${build}/PalmMap.apk` : RELEASES_PAGE_URL;
}

/** Takes the new version: the service worker checks its file, the page loads again from the network. */
export async function takeWebUpdate(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update();
  } catch {
    // Without a service worker the reload alone is enough.
  }
  window.location.reload();
}
