// PalmMap for Linux (author, 7 December 2026: "do it for Linux too, AppImage").
//
// A window of its own around the published web version
// (https://choso08.github.io/PalmMap/), not a copy of it: the page and its
// service worker update themselves as the web version does, so this AppImage
// rarely needs rebuilding, and after the first opening it starts with no
// network (the service worker keeps the page). Everything the web version
// cannot do, this cannot do either (see WebNotice.tsx).
//
// Links to other sites open in the system's browser; the window never leaves
// PalmMap's own address.

const { app, BrowserWindow, shell, session } = require('electron');

const HOME = 'https://choso08.github.io/PalmMap/';
const ORIGIN = new URL(HOME).origin;

/** Our own pages only; anything else goes to the system's browser. */
function ours(url) {
  try {
    const u = new URL(url);
    return u.origin === ORIGIN && u.pathname.startsWith('/PalmMap');
  } catch {
    return false;
  }
}

function openOutside(url) {
  // Only web addresses: anyone edits OpenStreetMap's links (safeLink.ts).
  if (/^https?:\/\//i.test(url)) {
    void shell.openExternal(url);
  }
}

const OFFLINE_PAGE = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<meta name="viewport" content="width=device-width">
<style>body{font:16px system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#fff;color:#111}
@media(prefers-color-scheme:dark){body{background:#111;color:#eee}}button{font:inherit;padding:8px 16px;margin-top:12px}</style>
<div style="text-align:center"><p>O PalmMap precisa de Internet na primeira abertura.<br>PalmMap needs the Internet the first time it opens.</p>
<button onclick="location.href='${HOME}'">Tentar de novo / Try again</button></div>`)}`;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 360,
    minHeight: 500,
    title: 'PalmMap',
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (ours(url)) {
      return { action: 'allow' };
    }
    openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!ours(url) && !url.startsWith('data:')) {
      event.preventDefault();
      openOutside(url);
    }
  });
  // The very first opening with no network: say so instead of a blank window.
  win.webContents.on('did-fail-load', (_event, code, _desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && ours(url)) {
      void win.loadURL(OFFLINE_PAGE);
    }
  });

  void win.loadURL(HOME);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    // Only what the web version asks for: the position (blue dot) and
    // copying text (coordinates, the key transfer). Nothing else.
    const allowed = new Set(['geolocation', 'clipboard-sanitized-write', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      callback(allowed.has(permission) && ours(wc.getURL()));
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission) =>
      allowed.has(permission) && !!wc && ours(wc.getURL()),
    );
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());
}
