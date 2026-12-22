// the environmental layer's link keys (0.20.0): the layer drawn from another server with the Atlas's own layers, as
// the places site draws one under its map. the values are the ones `@oceanmetrics/map/layers` reads for both apps
// (`parseLayerParam`, `parseSrc`, `parseDepth`, `parsePeriod`, `parsePal`); the names follow Places' where the Atlas's
// link has them free (`layer=`, `src=`, `lvl=`), and take an `l` where it has not: `lt=` for the period (`#t` is the
// report title here) and `lpal=` for the palette (`pal=` is the Atlas's own). the rest are the Atlas's: `lcmp=swipe|side`
// (absent: off) and `swipe=` (the divider, 0-1 from the left). its place, whether it shows and its opacity are its row
// of the stack (`layers=`, `data-env`; 0.22.0), and 0.20's `lop=` and `lpos=` are read into that row
// (layerStack.ts `legacyEnvStack`), never written. on the first load (the codec reads them), so this module imports only the link rules,
// which have no imports of their own.
import {
  parseDepth,
  parseLayerParam,
  parsePal,
  parsePeriod,
  parseSrc,
} from "@oceanmetrics/map/layers";

export type DataLayerCompare = "swipe" | "side";

/** the keys as the Sel carries them; every one absent is no data layer */
export interface DataLayerKeys {
  layer?: string;
  src?: string;
  lvl?: number;
  lt?: string;
  lpal?: string;
  lcmp?: DataLayerCompare;
  swipe?: number;
}

/** the query keys, in the order they are written */
export const DATA_LAYER_KEYS = ["layer", "src", "lvl", "lt", "lpal", "lcmp", "swipe"] as const;

/** `swipe=`: the divider's place, 0-1 from the left, two decimals; anything else (or the middle) is the default */
export function parseSwipe(v: string | null | undefined): number | undefined {
  const s = (v ?? "").trim();
  if (!/^(0(\.\d{1,4})?|1(\.0{1,4})?)$/.test(s)) return undefined;
  const n = Math.round(Number(s) * 100) / 100;
  return n === 0.5 ? undefined : n;
}

/** the data layer's keys from a query; the ones that ride with a layer are read only when there is one */
export function parseDataLayerKeys(params: URLSearchParams): DataLayerKeys {
  const layer = parseLayerParam(params.get("layer"));
  // a layer kind the Atlas does not draw here (cog:, h3: are its own layers' business) is no data layer
  if (!layer || !/^(grid|cmems):/.test(layer)) return {};
  const out: DataLayerKeys = { layer };
  const src = parseSrc(params.get("src"));
  if (src) out.src = src;
  const lvl = parseDepth(params.get("lvl"));
  if (lvl !== null) out.lvl = lvl;
  const lt = parsePeriod(params.get("lt"));
  if (lt) out.lt = lt;
  const lpal = parsePal(params.get("lpal"));
  if (lpal) out.lpal = lpal;
  const lcmp = params.get("lcmp");
  if (lcmp === "swipe" || lcmp === "side") out.lcmp = lcmp;
  const swipe = parseSwipe(params.get("swipe"));
  if (swipe !== undefined) out.swipe = swipe;
  return out;
}

/** write the data layer's keys (only those that read back the same; nothing without a layer) */
export function writeDataLayerKeys(params: URLSearchParams, k: DataLayerKeys): void {
  const layer = parseLayerParam(k.layer);
  if (!layer || !/^(grid|cmems):/.test(layer)) return;
  params.set("layer", layer);
  if (k.src && parseSrc(k.src) === k.src) params.set("src", k.src);
  if (k.lvl !== undefined && parseDepth(String(k.lvl)) === k.lvl) params.set("lvl", String(k.lvl));
  if (k.lt && parsePeriod(k.lt) === k.lt) params.set("lt", k.lt);
  if (k.lpal && parsePal(k.lpal) === k.lpal) params.set("lpal", k.lpal);
  if (k.lcmp === "swipe" || k.lcmp === "side") params.set("lcmp", k.lcmp);
  if (k.swipe !== undefined && parseSwipe(String(k.swipe)) === k.swipe)
    params.set("swipe", String(k.swipe));
}

/** the keys with no data layer: what "None" writes */
export const NO_DATA_LAYER: { [K in keyof Required<DataLayerKeys>]: undefined } = {
  layer: undefined,
  src: undefined,
  lvl: undefined,
  lt: undefined,
  lpal: undefined,
  lcmp: undefined,
  swipe: undefined,
};
