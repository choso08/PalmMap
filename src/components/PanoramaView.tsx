import { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { PANORAMA_HTML } from './panoramaHtml';

/** What the viewer says back (see `panoramaHtml.ts`). */
export type PanoramaEvent =
  | { type: 'ready' }
  | { type: 'thumb' }
  | { type: 'loaded' }
  | { type: 'error'; reason: string }
  | { type: 'look'; deg: number }
  | { type: 'turned' }
  | { type: 'swipe'; dir: 'next' | 'prev' };

export interface PanoramaShow {
  uri: string;
  thumb: string | null;
  sphere: boolean;
  /** Where to face, degrees from the picture's middle. */
  yaw: number;
}

export interface PanoramaHandle {
  show(picture: PanoramaShow): void;
  warm(uris: string[]): void;
}

interface Props {
  onEvent: (event: PanoramaEvent) => void;
}

/**
 * The WebGL picture viewer in Android's WebView. The page is given an
 * https origin (`baseUrl`) so the pictures, sent with
 * `Access-Control-Allow-Origin: *`, can be drawn in WebGL.
 */
export const PanoramaView = forwardRef<PanoramaHandle, Props>(function PanoramaView({ onEvent }, ref) {
  const web = useRef<WebView>(null);
  const ready = useRef(false);
  const pending = useRef<PanoramaShow | null>(null);
  const run = (code: string) => web.current?.injectJavaScript(`${code};true;`);
  useImperativeHandle(ref, () => ({
    show(picture) {
      if (!ready.current) {
        pending.current = picture;
        return;
      }
      run(`window.pano&&window.pano.show(${JSON.stringify(picture)})`);
    },
    warm(uris) {
      if (ready.current) {
        run(`window.pano&&window.pano.warm(${JSON.stringify(uris)})`);
      }
    },
  }));
  const onMessage = (e: WebViewMessageEvent) => {
    let event: PanoramaEvent;
    try {
      event = JSON.parse(e.nativeEvent.data) as PanoramaEvent;
    } catch {
      return;
    }
    if (event.type === 'ready') {
      ready.current = true;
      if (pending.current) {
        run(`window.pano.show(${JSON.stringify(pending.current)})`);
        pending.current = null;
      }
    }
    onEvent(event);
  };
  return (
    <WebView
      ref={web}
      style={styles.web}
      source={{ html: PANORAMA_HTML, baseUrl: 'https://choso08.github.io/PalmMap/' }}
      originWhitelist={['https://*']}
      onMessage={onMessage}
      // Nothing but the pictures: no links followed, no zoom of the page itself.
      onShouldStartLoadWithRequest={(req) => req.url.startsWith('https://choso08.github.io/PalmMap/') || req.url === 'about:blank'}
      setSupportMultipleWindows={false}
      javaScriptEnabled
      domStorageEnabled={false}
      scrollEnabled={false}
      overScrollMode="never"
      bounces={false}
      androidLayerType="hardware"
      mixedContentMode="never"
      allowFileAccess={false}
      cacheEnabled
      // A crashed renderer (low memory) reloads the page instead of a blank screen.
      onRenderProcessGone={() => {
        ready.current = false;
        web.current?.reload();
      }}
    />
  );
});

const styles = StyleSheet.create({
  web: { flex: 1, backgroundColor: 'transparent' },
});
