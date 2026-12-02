import { createElement, forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

import { PANORAMA_HTML } from './panoramaHtml';
import type { PanoramaEvent, PanoramaHandle, PanoramaShow } from './PanoramaView';

export type { PanoramaEvent, PanoramaHandle, PanoramaShow } from './PanoramaView';

interface Props {
  onEvent: (event: PanoramaEvent) => void;
}

/**
 * The web version's viewer: the same page in an iframe (`srcdoc`, so it has
 * this page's origin), talking by `postMessage`.
 */
export const PanoramaView = forwardRef<PanoramaHandle, Props>(function PanoramaView({ onEvent }, ref) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const ready = useRef(false);
  const pending = useRef<PanoramaShow | null>(null);
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const pano = () =>
    (frame.current?.contentWindow as (Window & { pano?: { show(p: PanoramaShow): void; warm(u: string[]): void } }) | null)
      ?.pano;
  useImperativeHandle(ref, () => ({
    show(picture) {
      if (!ready.current) {
        pending.current = picture;
        return;
      }
      pano()?.show(picture);
    },
    warm(uris) {
      pano()?.warm(uris);
    },
  }));
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) {
        return;
      }
      const data = (e.data as { palmmapPano?: string } | null)?.palmmapPano;
      if (typeof data !== 'string') {
        return;
      }
      let event: PanoramaEvent;
      try {
        event = JSON.parse(data) as PanoramaEvent;
      } catch {
        return;
      }
      if (event.type === 'ready') {
        ready.current = true;
        if (pending.current) {
          pano()?.show(pending.current);
          pending.current = null;
        }
      }
      handler.current(event);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  return createElement('iframe', {
    ref: frame,
    srcDoc: PANORAMA_HTML,
    title: 'Street view',
    style: { flex: 1, width: '100%', height: '100%', border: 0, background: '#000' },
  });
});
