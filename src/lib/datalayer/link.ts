// the environmental layer's link keys (0.20.0): the layer drawn from another server with the Atlas's own layers, as
// the places site draws one under its map. the values are the ones `@oceanmetrics/map/layers` reads for both apps
// (`parseLayerParam`, `parseSrc`, `parseDepth`, `parsePeriod`, `parsePal`); the names follow Places' where the Atlas's
// link has them free (`layer=`, `src=`, `lvl=`), and take an `l` where it has not: `lt=` for the period (`#t` is the
// report title here) and `lpal=` for the palette (`pal=` is the Atlas's own). the rest are the Atlas's: `lcmp=swipe|side`
// (absent: off) and `swipe=` (the divider, 0-1 from the left). its place, whether it shows and its opacity are its row
// of the stack (`layers=`, `data-env`; 0.22.0), and 0.20's `lop=` and `lpos=` are read into that row
// (layerStack.ts `legacyEnvStack`), never written. on the first load (the codec reads them), so this module imports only the link rules,
// which have no imports of their own. 0.23.0: `lscale=` beside `lpal=`, what the layer's colours stretch over (Places' and the
// Dashboards' `scale=`, the same values): a grid's `place`, `dataset` or `<min>:<max>` (absent or `day`: this day's own range), a
// Copernicus Marine layer's custom pair only (absent: its server's range). the codec carries it as written (a short token, no
// more is checked here: the package's `parseScale` would put 0.6 KB on the first load, 452 KB budget); the data layer's chunk
// reads it with the package's rule (scale.ts `scaleOf`) and writes back the normal form, or none.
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
  /** what the colours stretch over (0.23.0): `place`, `dataset`, `<min>:<max>`; absent = this day's own range */
  lscale?: string;
  lcmp?: DataLayerCompare;
  swipe?: number;
}

/** the query keys, in the order they are written */
export const DATA_LAYER_KEYS = [
  "layer",
  "src",
  "lvl",
  "lt",
  "lpal",
  "lscale",
  "lcmp",
  "swipe",
] as const;

/** `lscale=` as the codec carries it (0.23.0): a short token of a mode's letters or two numbers, else nothing; its meaning is
 * the data layer's (scale.ts `scaleOf`, the package's `parseScale`) */
export function scaleToken(v: string | null | undefined): string | undefined {
  const s = (v ?? "").trim();
  return s.length > 0 && s.length <= 48 && /^[\w.:+\-\u2212]+$/.test(s) ? s : undefined;
}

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
  const lscale = scaleToken(params.get("lscale"));
  if (lscale) out.lscale = lscale;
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
  const lscale = scaleToken(k.lscale);
  if (lscale) params.set("lscale", lscale);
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
  lscale: undefined,
  lcmp: undefined,
  swipe: undefined,
};
