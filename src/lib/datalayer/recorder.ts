// the data layer's recorder (0.20.0): the map a slot of `@oceanmetrics/map` (gridSlot, cmemsSlot) is mounted on, so
// what it adds reaches the real map only through the one composed style (src/lib/map/style.ts `dataLayer`), as the
// collection's COG and the OBIS hexagons do (src/lib/raster/cog.ts, src/lens/collection/h3/layer.svelte.ts). it keeps
// the slot's sources and layers, its paint changes and its tiles; a grid's cells (`setData`) are kept here and served
// to MapLibre's worker by a protocol of their own (`omslice://<n>`), so the composed style carries a short url and not
// the GeoJSON itself, which the style queue would copy and compare on every recompose. `on`/`off` go to the live maps
// (the Copernicus Marine slot hears its tile errors there). every change calls `onchange` once.
import { addProtocol } from "maplibre-gl";
import type { LayerSpecification, SourceSpecification } from "maplibre-gl";

export const SLICE_PROTOCOL = "omslice";
/** the slices kept for the protocol: the newest few (a slice superseded while MapLibre still reads it is not gone) */
const KEEP = 4;
const slices = new Map<string, unknown>();
let sliceSeq = 0;
let wired = false;

/** keep a slice's GeoJSON and return the url MapLibre reads it from */
export function sliceUrl(data: unknown): string {
  if (!wired) {
    wired = true;
    addProtocol(SLICE_PROTOCOL, async (params: { url: string }) => {
      const data = slices.get(params.url.slice(SLICE_PROTOCOL.length + 3));
      if (data === undefined) throw new Error(`${params.url}: no such slice`);
      return { data: data as object };
    });
  }
  const key = String(++sliceSeq);
  slices.set(key, data);
  for (const k of slices.keys()) {
    if (slices.size <= KEEP) break;
    slices.delete(k);
  }
  return `${SLICE_PROTOCOL}://${key}`;
}

type Listener = (...args: unknown[]) => void;
/** the part of a live map the recorder forwards events to */
export interface EventMap {
  on(type: string, fn: Listener): unknown;
  off(type: string, fn: Listener): unknown;
}

export interface Recorder {
  /** what the slot made, for composeStyle (new arrays on every change) */
  readonly sources: Record<string, SourceSpecification>;
  readonly layers: LayerSpecification[];
  /** the live maps that hear the slot's events (the Atlas's map, and the second one while side by side is on) */
  attach(m: EventMap): void;
  detach(m: EventMap): void;
  // the slice of MapLibre's map a slot uses
  addSource(id: string, spec: SourceSpecification): void;
  addLayer(layer: LayerSpecification, before?: string): void;
  getSource(id: string): { setData(d: unknown): void; setTiles(t: string[]): void } | undefined;
  getLayer(id: string): LayerSpecification | undefined;
  removeLayer(id: string): void;
  removeSource(id: string): void;
  setPaintProperty(id: string, key: string, value: unknown): void;
  on(type: string, fn: Listener): void;
  off(type: string, fn: Listener): void;
  triggerRepaint(): void;
}

/** a recorder; `onchange` is called after each change the composed style must show */
export function createRecorder(onchange: () => void): Recorder {
  let sources: Record<string, SourceSpecification> = {};
  let layers: LayerSpecification[] = [];
  const maps = new Set<EventMap>();
  const listeners: [string, Listener][] = [];
  const changed = () => onchange();
  const setSource = (id: string, next: SourceSpecification) => {
    sources = { ...sources, [id]: next };
    changed();
  };
  return {
    get sources() {
      return sources;
    },
    get layers() {
      return layers;
    },
    attach(m) {
      if (maps.has(m)) return;
      maps.add(m);
      for (const [t, fn] of listeners) m.on(t, fn);
    },
    detach(m) {
      if (!maps.delete(m)) return;
      for (const [t, fn] of listeners) m.off(t, fn);
    },
    addSource(id, spec) {
      const s = spec as SourceSpecification & { data?: unknown };
      // a GeoJSON source's data goes through the protocol, so the style holds a url
      setSource(
        id,
        s.type === "geojson" && typeof s.data === "object"
          ? ({ ...s, data: sliceUrl(s.data) } as SourceSpecification)
          : spec,
      );
    },
    addLayer(layer, before) {
      const at = before ? layers.findIndex((l) => l.id === before) : -1;
      layers = at < 0 ? [...layers, layer] : [...layers.slice(0, at), layer, ...layers.slice(at)];
      changed();
    },
    getSource(id) {
      if (!sources[id]) return undefined;
      return {
        setData(d: unknown) {
          const s = sources[id];
          if (s?.type === "geojson")
            setSource(id, { ...s, data: sliceUrl(d) } as SourceSpecification);
        },
        setTiles(t: string[]) {
          const s = sources[id] as SourceSpecification & { tiles?: string[] };
          if (s) setSource(id, { ...s, tiles: [...t] } as SourceSpecification);
        },
      };
    },
    getLayer(id) {
      return layers.find((l) => l.id === id);
    },
    removeLayer(id) {
      layers = layers.filter((l) => l.id !== id);
      changed();
    },
    removeSource(id) {
      const rest = { ...sources };
      delete rest[id];
      sources = rest;
      changed();
    },
    setPaintProperty(id, key, value) {
      layers = layers.map((l) => {
        if (l.id !== id) return l;
        const paint = { ...((l as { paint?: Record<string, unknown> }).paint ?? {}) };
        if (value === undefined) delete paint[key];
        else paint[key] = value;
        return { ...l, paint } as LayerSpecification;
      });
      changed();
    },
    on(type, fn) {
      listeners.push([type, fn]);
      for (const m of maps) m.on(type, fn);
    },
    off(type, fn) {
      const i = listeners.findIndex(([t, f]) => t === type && f === fn);
      if (i >= 0) listeners.splice(i, 1);
      for (const m of maps) m.off(type, fn);
    },
    triggerRepaint() {},
  };
}
