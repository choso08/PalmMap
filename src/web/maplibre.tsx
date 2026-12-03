/**
 * `@maplibre/maplibre-react-native` for the browser.
 *
 * The phone app draws its map with MapLibre's native library through React
 * Native components (`Map`, `Camera`, `GeoJSONSource`, `Layer`…). There is no
 * web build of that package, so on web the bundler is pointed here instead
 * (`metro.config.js`): the same components, with the same props the app uses,
 * on top of MapLibre GL JS — the same engine family, so the style and the
 * layers' paint and layout carry over unchanged.
 *
 * Only what `MapView.tsx` and `tiles.ts` use is here. Sources are added in
 * layout effects and layers in passive effects, so a source always exists
 * before its layers, and layers are added in the order they are rendered —
 * as on the phone, where a layer mounted later lands on top. When the style
 * changes every source and layer is added again (`styleGen`).
 *
 * TypeScript checks the app against the real package's types; this file is
 * only what runs in the browser.
 */
import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibregl from 'maplibre-gl';
import { Asset } from 'expo-asset';
import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { onUiScale, uiScale } from './uiScale';
import { event as perfEvent } from '../services/perfLog';
import { View } from 'react-native';

/* eslint-disable @typescript-eslint/no-explicit-any */

// MapLibre draws in a Web Worker, its own file: metro does not bundle it, so
// `scripts/build-web.sh` puts it beside the page.
if (typeof document !== 'undefined') {
  maplibregl.setWorkerUrl(new URL('maplibre-gl-worker.mjs', document.baseURI).href);
}

type MapCtx = { map: maplibregl.Map | null; styleGen: number };
const MapContext = createContext<MapCtx>({ map: null, styleGen: 0 });
const SourceContext = createContext<string | null>(null);

/** Sources with an `onPress`, by id: a tap asks them first, top layer first. */
type PressHandler = (event: any) => void;
const pressBySource = new globalThis.Map<string, PressHandler>();

const USER_SOURCE = 'mlrn-user-location';
const EMPTY = { type: 'FeatureCollection', features: [] } as const;

function nativeEvent<T>(value: T) {
  let stopped = false;
  return {
    nativeEvent: value,
    stopPropagation: () => {
      stopped = true;
    },
    get stopped() {
      return stopped;
    },
  };
}

function viewState(map: maplibregl.Map, userInteraction: boolean) {
  const b = map.getBounds();
  const c = map.getCenter();
  return {
    center: [c.lng, c.lat],
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
    animated: false,
    userInteraction,
  };
}

// --- Map -------------------------------------------------------------------

/**
 * The credits as a small "i" that opens only when tapped. MapLibre GL JS's own
 * compact control opens itself on a phone-width screen whenever its text goes
 * from empty to something — at start, on each map type change — and a long
 * block of credits covered the bottom of the map (author's photo, December
 * 2026). The tap still opens and closes it.
 */
function quietAttribution(): maplibregl.AttributionControl {
  const control = new maplibregl.AttributionControl({ compact: true });
  const inner = control as unknown as { _updateCompact: () => void; _container?: HTMLElement };
  const update = inner._updateCompact;
  inner._updateCompact = () => {
    const box = inner._container;
    const wasCompact = box?.classList.contains('maplibregl-compact') ?? false;
    update();
    // Collapsed is "open" without the show class, as its own toggle leaves it.
    if (box && !wasCompact && box.classList.contains('maplibregl-compact-show')) {
      box.classList.remove('maplibregl-compact-show');
      box.setAttribute('open', '');
    }
  };
  return control;
}

export const Map = forwardRef<any, any>(function Map(props, ref) {
  const holder = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [styleGen, setStyleGen] = useState(0);
  /**
   * Bumped to make the map again. A phone's browser drops a page's WebGL
   * context when it goes to another app, and does not always give it back: the
   * map came back as a dark empty square (author's photo, December 2026).
   */
  const [generation, setGeneration] = useState(0);
  /** Where the map was, so a remade one opens there. */
  const lastView = useRef<{ center: [number, number]; zoom: number; bearing: number; padding?: maplibregl.PaddingOptions } | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const lastStyle = useRef(props.mapStyle);

  useImperativeHandle(ref, () => ({
    queryRenderedFeatures: async (box: any, options?: { layers?: string[]; filter?: any }) => {
      if (!map) {
        return [];
      }
      // A map being remade (lost context) may already be removed: no answer.
      try {
      const layers = options?.layers?.filter((id) => map.getLayer(id));
      if (options?.layers && !layers?.length) {
        return [];
      }
      const geometry =
        Array.isArray(box[0])
          ? [box[0] as [number, number], box[1] as [number, number]]
          : box.length === 4
            ? [[box[0], box[1]], [box[2], box[3]]]
            : box;
      return map.queryRenderedFeatures(geometry as any, { layers, filter: options?.filter });
      } catch {
        return [];
      }
    },
    getCenter: async () => {
      try {
        const c = map?.getCenter();
        return c ? [c.lng, c.lat] : [0, 0];
      } catch {
        return [0, 0];
      }
    },
    getZoom: async () => {
      try {
        return map?.getZoom() ?? 0;
      } catch {
        return 0;
      }
    },
  }));

  useEffect(() => {
    if (!holder.current) {
      return;
    }
    const created = new maplibregl.Map({
      container: holder.current,
      style: propsRef.current.mapStyle,
      attributionControl: false,
      center: lastView.current?.center ?? [-9.14, 38.72],
      zoom: lastView.current?.zoom ?? 12,
      bearing: lastView.current?.bearing ?? 0,
      dragRotate: true,
      pitchWithRotate: false,
      // The page is zoomed on a big screen (`uiScale`): the canvas gets as
      // many pixels as it covers, so the map stays sharp.
      pixelRatio: (window.devicePixelRatio || 1) * uiScale(),
    });
    // Given a pixel ratio, MapLibre stops following the screen's own: browser
    // zoom (Ctrl +/-) and a window moved to another monitor change
    // `devicePixelRatio` without the UI scale moving, so both are watched.
    const sharpen = () => {
      const wanted = (window.devicePixelRatio || 1) * uiScale();
      if (Math.abs(created.getPixelRatio() - wanted) > 1e-3) {
        created.setPixelRatio(wanted);
      }
    };
    let ratioQuery: MediaQueryList | null = null;
    const watchRatio = () => {
      ratioQuery?.removeEventListener('change', onRatio);
      try {
        ratioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
        ratioQuery.addEventListener('change', onRatio);
      } catch {
        ratioQuery = null;
      }
    };
    function onRatio() {
      sharpen();
      watchRatio();
    }
    watchRatio();
    window.addEventListener('resize', sharpen);
    const stopUiScale = onUiScale(sharpen);
    const stopScale = () => {
      stopUiScale();
      window.removeEventListener('resize', sharpen);
      ratioQuery?.removeEventListener('change', onRatio);
    };
    if (props.attribution !== false) {
      created.addControl(quietAttribution(), 'bottom-right');
    }
    // A tile that will not load says why in Settings, About (`PerfCard`):
    // the author's iPad stopped drawing every image tile (3 December 2026)
    // while the same page in WebKit elsewhere drew them all. Once a minute
    // per source at most.
    const tileErrorAt: Record<string, number> = {};
    created.on('error', (e: any) => {
      const source: string | undefined = e?.sourceId ?? e?.source?.id;
      if (!source) {
        return;
      }
      const now = Date.now();
      if (now - (tileErrorAt[source] ?? 0) < 60000) {
        return;
      }
      tileErrorAt[source] = now;
      const error = e?.error;
      const why = error?.status ? `HTTP ${error.status}` : String(error?.message ?? error ?? '?').slice(0, 80);
      perfEvent(`map tile ${source}: ${why}`);
    });
    // The centre was kept inside the camera's padding (a panel open below):
    // the remade map takes the same padding, so the view does not shift.
    if (lastView.current?.padding) {
      created.jumpTo({ center: lastView.current.center, padding: lastView.current.padding });
    }
    let interacting = false;
    created.on('movestart', (e: any) => {
      interacting = !!e.originalEvent;
    });
    created.on('move', () => {
      propsRef.current.onRegionIsChanging?.(nativeEvent(viewState(created, interacting)));
    });
    created.on('moveend', () => {
      const c = created.getCenter();
      lastView.current = {
        center: [c.lng, c.lat],
        zoom: created.getZoom(),
        bearing: created.getBearing(),
        padding: created.getPadding(),
      };
      propsRef.current.onRegionDidChange?.(nativeEvent(viewState(created, interacting)));
    });
    // A lost drawing context: if the browser has not given it back a moment
    // after the page is seen again, the map is made again where it was.
    let lost = false;
    let remake: ReturnType<typeof setTimeout> | null = null;
    const checkLost = () => {
      if (!lost || document.visibilityState !== 'visible' || remake) {
        return;
      }
      remake = setTimeout(() => {
        remake = null;
        if (lost) {
          setGeneration((n) => n + 1);
        }
      }, 1500);
    };
    created.on('webglcontextlost', () => {
      lost = true;
      checkLost();
    });
    created.on('webglcontextrestored', () => {
      lost = false;
      created.triggerRepaint();
    });
    document.addEventListener('visibilitychange', checkLost);
    created.on('load', () => {
      propsRef.current.onDidFinishLoadingMap?.();
    });
    created.on('style.load', () => setStyleGen((n) => n + 1));
    created.on('click', (e) => {
      if (skipClick) {
        skipClick = false;
        return;
      }
      const point: [number, number] = [e.point.x, e.point.y];
      const lngLat: [number, number] = [e.lngLat.lng, e.lngLat.lat];
      // Topmost layer of a source that listens wins, as a native tap does.
      if (pressBySource.size) {
        const hit = created.queryRenderedFeatures(e.point).find((f) => pressBySource.has(f.source));
        if (hit) {
          const features = created
            .queryRenderedFeatures(e.point)
            .filter((f) => f.source === hit.source);
          const event = nativeEvent({ lngLat, point, features });
          pressBySource.get(hit.source)?.(event);
          if (event.stopped) {
            return;
          }
        }
      }
      propsRef.current.onPress?.(nativeEvent({ lngLat, point }));
    });
    // A long press: the browser's context menu with a mouse, a held finger on
    // a touch screen (iOS Safari sends no contextmenu for a touch).
    const longPress = (x: number, y: number) => {
      const ll = created.unproject([x, y]);
      propsRef.current.onLongPress?.(nativeEvent({ lngLat: [ll.lng, ll.lat], point: [x, y] }));
    };
    // With a mouse, a right click opens the page's own menu when it gives one
    // (`onContextMenu`, as Google Maps on a computer); else it is a long press.
    created.on('contextmenu', (e) => {
      const handler = propsRef.current.onContextMenu;
      if (handler) {
        e.originalEvent.preventDefault();
        handler(nativeEvent({ lngLat: [e.lngLat.lng, e.lngLat.lat], point: [e.point.x, e.point.y] }));
        return;
      }
      longPress(e.point.x, e.point.y);
    });
    let hold: ReturnType<typeof setTimeout> | null = null;
    /** A mouse long press just dropped a pin: its closing click is not a tap. */
    let skipClick = false;
    created.on('touchstart', (e) => {
      if (e.originalEvent.touches.length !== 1) {
        return;
      }
      const { x, y } = e.point;
      hold = setTimeout(() => longPress(x, y), 550);
    });
    const cancel = () => {
      if (hold) {
        clearTimeout(hold);
        hold = null;
      }
    };
    created.on('touchend', cancel);
    created.on('touchmove', cancel);
    created.on('movestart', cancel);
    // A mouse held still on the map does the same as a finger (a right click
    // opens the menu instead).
    let mouseAt: { x: number; y: number } | null = null;
    created.on('mousedown', (e) => {
      // A hold that ended in a drag sent no click to swallow: the flag goes
      // with the next press, so that press's click counts.
      skipClick = false;
      if (e.originalEvent.button !== 0) {
        return;
      }
      const { x, y } = e.point;
      mouseAt = { x, y };
      hold = setTimeout(() => {
        hold = null;
        // The click that ends this press must not close the pin just dropped.
        skipClick = true;
        longPress(x, y);
      }, 550);
    });
    created.on('mousemove', (e) => {
      if (mouseAt && Math.hypot(e.point.x - mouseAt.x, e.point.y - mouseAt.y) > 6) {
        mouseAt = null;
        cancel();
      }
    });
    // Released anywhere, or the pointer gone off the map: no pin later.
    const mouseDone = () => {
      mouseAt = null;
      cancel();
    };
    created.on('mouseout', mouseDone);
    document.addEventListener('mouseup', mouseDone);
    setMap(created);
    lastStyle.current = propsRef.current.mapStyle;
    return () => {
      stopScale();
      document.removeEventListener('mouseup', mouseDone);
      document.removeEventListener('visibilitychange', checkLost);
      if (remake) {
        clearTimeout(remake);
      }
      const c = created.getCenter();
      lastView.current = {
        center: [c.lng, c.lat],
        zoom: created.getZoom(),
        bearing: created.getBearing(),
        padding: created.getPadding(),
      };
      created.remove();
    };
    // Made once, and again only after a lost drawing context; the style
    // changes below.
  }, [generation]);

  useEffect(() => {
    if (map && props.mapStyle !== lastStyle.current) {
      lastStyle.current = props.mapStyle;
      map.setStyle(props.mapStyle, { diff: false });
    }
  }, [map, props.mapStyle]);

  return (
    <View style={props.style}>
      <div ref={holder} style={{ position: 'absolute', inset: 0 }} />
      {map ? (
        <MapContext.Provider value={{ map, styleGen }}>{props.children}</MapContext.Provider>
      ) : null}
    </View>
  );
});

// --- Camera ----------------------------------------------------------------

function paddingOf(p: any) {
  if (!p) {
    return undefined;
  }
  return {
    top: p.top ?? p.paddingTop ?? 0,
    right: p.right ?? p.paddingRight ?? 0,
    bottom: p.bottom ?? p.paddingBottom ?? 0,
    left: p.left ?? p.paddingLeft ?? 0,
  };
}

let lastUserPosition: [number, number] | null = null;
const userListeners = new Set<(p: [number, number], heading: number | null) => void>();
let watchId: number | null = null;

function watchUser() {
  if (watchId !== null || typeof navigator === 'undefined' || !navigator.geolocation) {
    return;
  }
  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      lastUserPosition = [pos.coords.longitude, pos.coords.latitude];
      userListeners.forEach((l) => l(lastUserPosition!, pos.coords.heading));
    },
    () => undefined,
    { enableHighAccuracy: true, maximumAge: 5000 },
  );
}

export const Camera = forwardRef<any, any>(function Camera(props, ref) {
  const { map } = useContext(MapContext);
  const propsRef = useRef(props);
  propsRef.current = props;

  useImperativeHandle(ref, () => ({
    flyTo: (o: any) =>
      map?.flyTo({
        center: o.center,
        zoom: o.zoom,
        bearing: o.bearing,
        pitch: o.pitch,
        duration: o.duration ?? 800,
        padding: paddingOf(o.padding),
      }),
    easeTo: (o: any) =>
      map?.easeTo({ center: o.center, zoom: o.zoom, duration: o.duration ?? 500, padding: paddingOf(o.padding) }),
    jumpTo: (o: any) => map?.jumpTo({ center: o.center, zoom: o.zoom }),
    fitBounds: (b: [number, number, number, number], o: any = {}) =>
      map?.fitBounds(
        [
          [b[0], b[1]],
          [b[2], b[3]],
        ],
        { padding: paddingOf(o.padding) ?? 40, duration: o.duration ?? 700 },
      ),
    zoomTo: (zoom: number, o: any = {}) => map?.zoomTo(zoom, { duration: o.duration ?? 500 }),
    setStop: (o: any) => map?.easeTo({ center: o.center, zoom: o.zoom, duration: o.duration ?? 500 }),
  }));

  // The view the camera is born with, once.
  const born = useRef(false);
  useEffect(() => {
    if (!map || born.current) {
      return;
    }
    born.current = true;
    const v = props.initialViewState;
    if (v?.center) {
      map.jumpTo({ center: v.center, zoom: v.zoom ?? map.getZoom() });
    } else if (v?.bounds) {
      map.fitBounds(
        [
          [v.bounds[0], v.bounds[1]],
          [v.bounds[2], v.bounds[3]],
        ],
        { duration: 0 },
      );
    }
  }, [map]);

  useEffect(() => {
    if (map && props.padding) {
      map.setPadding(paddingOf(props.padding)!);
    }
  }, [map, JSON.stringify(props.padding)]);

  // Following the person: the camera goes where the browser's position goes,
  // and lets go when the map is dragged — reported as on the phone.
  const tracking = props.trackUserLocation;
  useEffect(() => {
    if (!map || !tracking) {
      return;
    }
    watchUser();
    const follow = (p: [number, number], heading: number | null) => {
      map.easeTo({
        center: p,
        bearing: tracking === 'course' && heading !== null && !Number.isNaN(heading) ? heading : map.getBearing(),
        duration: 600,
      });
    };
    if (lastUserPosition) {
      follow(lastUserPosition, null);
    }
    userListeners.add(follow);
    const drop = (e: any) => {
      if (e.originalEvent) {
        propsRef.current.onTrackUserLocationChange?.(nativeEvent({ trackUserLocation: null }));
      }
    };
    map.on('dragstart', drop);
    return () => {
      userListeners.delete(follow);
      map.off('dragstart', drop);
    };
  }, [map, tracking]);

  return null;
});

// --- Sources ---------------------------------------------------------------

function useSource(id: string, spec: () => any, update: ((s: any) => void) | null, deps: unknown[], onPress?: PressHandler) {
  const { map, styleGen } = useContext(MapContext);
  const [ready, setReady] = useState(0);
  useLayoutEffect(() => {
    if (!map) {
      return;
    }
    try {
      if (!map.getSource(id)) {
        map.addSource(id, spec());
      }
      setReady((n) => n + 1);
    } catch {
      // The style is between loads: added again on `style.load`.
    }
    return () => {
      try {
        const style = map.getStyle();
        for (const layer of style?.layers ?? []) {
          if ((layer as any).source === id) {
            map.removeLayer(layer.id);
          }
        }
        if (map.getSource(id)) {
          map.removeSource(id);
        }
      } catch {
        // The map went first.
      }
    };
  }, [map, styleGen, id]);
  useLayoutEffect(() => {
    if (!map || !update) {
      return;
    }
    const source = map.getSource(id);
    if (source) {
      update(source);
    }
  }, [map, ...deps]);
  useEffect(() => {
    if (!onPress) {
      return;
    }
    pressBySource.set(id, onPress);
    return () => {
      pressBySource.delete(id);
    };
  }, [id, onPress]);
  return ready;
}

function parseData(data: any) {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data);
    } catch {
      return EMPTY;
    }
  }
  return data ?? EMPTY;
}

export function GeoJSONSource(props: any) {
  const ready = useSource(
    props.id,
    () => ({ type: 'geojson', data: parseData(props.data), ...(props.cluster ? { cluster: true } : {}) }),
    (s) => s.setData?.(parseData(props.data)),
    [props.data],
    props.onPress,
  );
  return ready ? <SourceContext.Provider value={props.id}>{props.children}</SourceContext.Provider> : null;
}

export function VectorSource(props: any) {
  const ready = useSource(
    props.id,
    () =>
      props.url
        ? { type: 'vector', url: props.url, attribution: props.attribution }
        : {
            type: 'vector',
            tiles: props.tiles,
            minzoom: props.minzoom ?? 0,
            maxzoom: props.maxzoom ?? 14,
            attribution: props.attribution,
          },
    null,
    [],
    props.onPress,
  );
  return ready ? <SourceContext.Provider value={props.id}>{props.children}</SourceContext.Provider> : null;
}

export function RasterSource(props: any) {
  const ready = useSource(
    props.id,
    () => ({
      type: 'raster',
      tiles: props.tiles,
      tileSize: props.tileSize ?? 256,
      minzoom: props.minzoom ?? 0,
      maxzoom: props.maxzoom ?? 22,
      attribution: props.attribution,
    }),
    null,
    [],
  );
  return ready ? <SourceContext.Provider value={props.id}>{props.children}</SourceContext.Provider> : null;
}

// --- Layer -----------------------------------------------------------------

function applyProps(map: maplibregl.Map, id: string, kind: 'paint' | 'layout', next: any, prev: any) {
  const keys = new Set([...Object.keys(prev ?? {}), ...Object.keys(next ?? {})]);
  for (const key of keys) {
    const a = prev?.[key];
    const b = next?.[key];
    if (JSON.stringify(a) === JSON.stringify(b)) {
      continue;
    }
    try {
      if (kind === 'paint') {
        map.setPaintProperty(id, key as any, b);
      } else {
        map.setLayoutProperty(id, key as any, b);
      }
    } catch {
      // A property this engine does not take: left as it is.
    }
  }
}

export function Layer(props: any) {
  const { map, styleGen } = useContext(MapContext);
  const contextSource = useContext(SourceContext);
  const source = props.source ?? contextSource;
  const prev = useRef<any>(null);

  useEffect(() => {
    if (!map) {
      return;
    }
    const spec: any = { id: props.id, type: props.type };
    if (props.type !== 'background') {
      spec.source = source;
    }
    if (props['source-layer']) {
      spec['source-layer'] = props['source-layer'];
    }
    if (props.paint) {
      spec.paint = props.paint;
    }
    if (props.layout) {
      spec.layout = props.layout;
    }
    if (props.filter) {
      spec.filter = props.filter;
    }
    if (props.minzoom !== undefined) {
      spec.minzoom = props.minzoom;
    }
    if (props.maxzoom !== undefined) {
      spec.maxzoom = props.maxzoom;
    }
    try {
      if (map.getLayer(props.id)) {
        map.removeLayer(props.id);
      }
      const before = props.beforeId && map.getLayer(props.beforeId) ? props.beforeId : undefined;
      map.addLayer(spec, before);
      prev.current = { paint: props.paint, layout: props.layout, filter: props.filter };
    } catch {
      // A source not there (yet): it comes back with the next style load.
    }
    return () => {
      try {
        if (map.getLayer(props.id)) {
          map.removeLayer(props.id);
        }
      } catch {
        // The map went first.
      }
      prev.current = null;
    };
  }, [map, styleGen, props.id, source]);

  useEffect(() => {
    if (!map || !prev.current || !map.getLayer(props.id)) {
      return;
    }
    applyProps(map, props.id, 'paint', props.paint, prev.current.paint);
    applyProps(map, props.id, 'layout', props.layout, prev.current.layout);
    if (JSON.stringify(props.filter) !== JSON.stringify(prev.current.filter)) {
      try {
        map.setFilter(props.id, props.filter ?? null);
      } catch {
        // Left as it was.
      }
    }
    if (props.minzoom !== undefined || props.maxzoom !== undefined) {
      try {
        map.setLayerZoomRange(props.id, props.minzoom ?? 0, props.maxzoom ?? 24);
      } catch {
        // Left as it was.
      }
    }
    prev.current = { paint: props.paint, layout: props.layout, filter: props.filter };
  });

  return null;
}

// --- Images ----------------------------------------------------------------

const loadedImages: Record<string, { image: HTMLImageElement; pixelRatio: number; sdf: boolean }> = {};

export function Images({ images }: { images: Record<string, any> }) {
  const { map, styleGen } = useContext(MapContext);
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    let alive = true;
    for (const [name, value] of Object.entries(images)) {
      if (loadedImages[name]) {
        continue;
      }
      const module = value?.source ?? value;
      const sdf = !!value?.sdf;
      try {
        const asset = Asset.fromModule(module);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          const ratio = asset.width ? Math.max(1, img.naturalWidth / asset.width) : 1;
          loadedImages[name] = { image: img, pixelRatio: ratio, sdf };
          if (alive) {
            setLoaded((n) => n + 1);
          }
        };
        // The @3x drawing beside the 1x one (the export ships every scale
        // under the same hashed name): the 1x one, stretched on a phone's
        // screen, drew pixelated icons (author's photo, December 2026).
        // expo-asset may already have picked a scale (`@2x`), which is dropped
        // first. One fallback to the URI as given, and no more: comparing
        // `img.src` (absolute) with the URI (relative) looped forever offline.
        const sharp = asset.uri.replace(/(@\dx)?\.png(\?.*)?$/, '@3x.png$2');
        let fellBack = sharp === asset.uri;
        img.onerror = () => {
          if (!fellBack) {
            fellBack = true;
            img.src = asset.uri;
          }
        };
        img.src = sharp;
      } catch {
        // An image that does not load: its layer draws without it.
      }
    }
    return () => {
      alive = false;
    };
  }, [images]);
  useEffect(() => {
    if (!map) {
      return;
    }
    for (const [name, entry] of Object.entries(loadedImages)) {
      try {
        if (!map.hasImage(name)) {
          map.addImage(name, entry.image, { pixelRatio: entry.pixelRatio, sdf: entry.sdf });
        }
      } catch {
        // Style between loads.
      }
    }
  }, [map, styleGen, loaded]);
  return null;
}

// --- Marker ----------------------------------------------------------------

export function Marker(props: { lngLat: [number, number]; anchor?: string; children?: ReactNode }) {
  const { map } = useContext(MapContext);
  const [element] = useState(() => {
    const div = document.createElement('div');
    div.style.display = 'flex';
    return div;
  });
  const marker = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    if (!map) {
      return;
    }
    const m = new maplibregl.Marker({ element, anchor: (props.anchor as any) ?? 'center' })
      .setLngLat(props.lngLat)
      .addTo(map);
    marker.current = m;
    return () => {
      m.remove();
      marker.current = null;
    };
  }, [map, props.anchor]);
  useEffect(() => {
    marker.current?.setLngLat(props.lngLat);
  }, [props.lngLat[0], props.lngLat[1]]);
  return createPortal(<View pointerEvents="box-none">{props.children}</View>, element);
}

// --- UserLocation ----------------------------------------------------------

/**
 * The browser's position as the `mlrn-user-location` source the app's own dot
 * and cone layers draw from, as the native library provides it on the phone.
 */
export function UserLocation(props: { children?: ReactNode }) {
  const { map } = useContext(MapContext);
  const [position, setPosition] = useState<[number, number] | null>(lastUserPosition);
  useEffect(() => {
    watchUser();
    const listen = (p: [number, number]) => setPosition(p);
    userListeners.add(listen);
    return () => {
      userListeners.delete(listen);
    };
  }, []);
  const data = JSON.stringify(
    position
      ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: position } }] }
      : EMPTY,
  );
  if (!map) {
    return null;
  }
  return (
    <GeoJSONSource id={USER_SOURCE} data={data}>
      {props.children ?? (
        <Layer id="mlrn-user-dot" type="circle" paint={{ 'circle-radius': 6.5, 'circle-color': '#1A73E8', 'circle-stroke-width': 2.5, 'circle-stroke-color': '#FFFFFF' }} />
      )}
    </GeoJSONSource>
  );
}

// --- Modules ---------------------------------------------------------------

/** No ambient cache to size on web: the browser keeps its own HTTP cache. */
export const OfflineManager = {
  setMaximumAmbientCacheSize: async () => undefined,
  clearAmbientCache: async () => undefined,
  resetDatabase: async () => undefined,
};

/** A browser sets its own User-Agent; the Referer names the site instead. */
export const TransformRequestManager = {
  addHeader: () => undefined,
  removeHeader: () => undefined,
};

export const LogManager = { setLogLevel: () => undefined };
export const NetworkManager = { setConnected: () => undefined };
