// the environmental layer (0.20.0): a layer from another server drawn with the Atlas's own layers, as the places site
// draws one under its map. a lazy module: the shell loads it when the link names a layer (`layer=`) or the Layers tool
// opens, and never on the first load. the files named below without a folder are its plain parts, in src/lib/datalayer/
// (no svelte import there: tests/state/invariants.test.ts).
//
// - the slot is `@oceanmetrics/map`'s: Copernicus Marine's WMTS tiles (`cmemsSlot`, the palette redrawn by its server)
//   or an ERDDAP grid's cells (`gridSlot` over the engine's slice, gridSource.ts, a lazy chunk of its own). it is
//   mounted on a recorder (recorder.ts), never on the map: its sources and layers reach the map in the composed style
//   (`fragment`, style.ts `dataLayer`), where its row of the stack puts it and at its row's opacity (`data-env`, 0.22.0).
// - an ERDDAP grid is sliced for the places drawn when there are any (the list's places, then the drawn boundaries'
//   in view: rules.ts `slicePlaces`), each masked by its own place; otherwise for the view, at a stride for the zoom,
//   sliced again when the view settles somewhere the last slice does not cover (`viewNeedsSlice`).
// - the menu (the gazetteer's ERDDAP grids, Copernicus Marine's products, a dataset added from a URL), the period, the
//   depth and the palette are the package's rules (`@oceanmetrics/map/layers`, `/cmems`), as on the places site.
// - the colour scale (0.23.0, `lscale=`), chosen in the legend's `<om-ramp>` with the palettes (map 0.10.0's one chooser):
//   scale.ts hands it its state and reads the ranges; a grid's held range is the slot's `domain` (`held`, `repaint()`),
//   a custom pair on Copernicus Marine's tiles is drawn by their server (`CmemsSlot.setRange`).
import { untrack } from "svelte";
import {
  defaultRampFor,
  gridSlot,
  parseLayerKey,
  RAMPS,
  type GridSlot,
  type LayerSlot,
  type LayerSpec,
  type LegendSpec,
} from "@oceanmetrics/map";
import {
  gridCredit,
  gridTitle,
  gridVia,
  levelAt,
  levelDepth,
  loadErddapLayer,
  loadErddapLayers,
  periodOf,
  problemText,
  stepDate,
  stepKind,
  unitLabel,
  variableLabel,
  withRetries,
  type ErddapLayer,
  type GridProgress,
  type GridStage,
  type StepPick,
} from "@oceanmetrics/map/layers";
import type { CmemsInfo, CmemsSlot } from "@oceanmetrics/map/cmems";
import type { Map as MapLibreMap } from "maplibre-gl";
import { gazetteerDataBase } from "../lib/gazetteer/config";
import type { DataLayerFragment } from "../lib/map/style";
import type { PlaceOverlaySpec } from "../lib/map/types";
import type { Sel } from "../lib/state/types";
import type { DataLayerKeys } from "../lib/datalayer/link";
import { createRecorder } from "../lib/datalayer/recorder";
import {
  slicePlaces,
  viewBox,
  viewNeedsSlice,
  type Box,
  type SliceCandidate,
  type Sliced,
} from "../lib/datalayer/rules";
import type { GridSource, Region, SlicePlace } from "../lib/datalayer/gridSource";
import {
  envOver,
  gridValueLines,
  tileValueLines,
  type ValueLines,
} from "../lib/datalayer/together";
import type { LayerStackEntry } from "../lib/map/layerStack";
import { scaleOf, scaleState, type ScaleState, type ScaleView } from "../lib/datalayer/scale";
import { parseScale } from "@oceanmetrics/map/scale";

/** the pause before a dropped request is asked again (grows with each try: `withRetries`) */
const RETRY_MS = 1500;
/** the view settles this long before a slice of it is asked for again */
const SETTLE_MS = 450;

export interface DataLayerDeps {
  sel: () => Sel;
  set: (patch: Partial<Sel>) => void;
  /** the Atlas's map (its view, and the events of the Copernicus Marine tiles) */
  map: () => MapLibreMap | null;
  /** the Place boundaries drawn (the overlays' composeStyle specs) */
  boundaries: () => readonly PlaceOverlaySpec[];
  /** the Atlas layer's own short name (its legend's title: the phone's tab), null with no legend (0.21.0) */
  atlasName?: () => string | null;
  /** a Places pick or draw session owns the map's clicks: no value popup then (0.21.0) */
  owned?: () => boolean;
  /** the layer stack drawn: its row above the Atlas layer's heads the legend and the popup's tabs (0.22.0) */
  stack?: () => readonly LayerStackEntry[];
}

/** the legend of the layer drawn: the slot's, its palettes, and a Copernicus Marine layer's own line */
export type DataLegend = LegendSpec & {
  palette?: string;
  defaultPalette?: string;
  palettes?: readonly string[] | null;
  /** the slot can draw another palette (`setRamp`): the bar opens the palettes (0.23.0) */
  choosable?: boolean;
  line?: string;
  level?: string;
};

const knownPal = (p: string | null | undefined) =>
  p && Object.hasOwn(RAMPS, p.replace(/_r$/, "")) ? p : null;
const isTiles = (key: string | null | undefined) => !!key?.startsWith("cmems:");
/** the source of a layer added from a URL: an ERDDAP server for a grid, a product for tiles */
const serverOf = (k: DataLayerKeys) =>
  k.layer?.startsWith("grid:") && k.src && /^https?:/.test(k.src) ? k.src : null;
const productOf = (k: DataLayerKeys) =>
  isTiles(k.layer) && k.src && !/^https?:/.test(k.src) ? k.src : null;

export class DataLayer {
  /** the slot drawn (null: none, or not made yet) */
  slot = $state.raw<LayerSlot | null>(null);
  /** what the slot says (null before it speaks) */
  legend = $state.raw<DataLegend | null>(null);
  /** the slice as it loads: what it does, the step it draws and the record's last day */
  progress = $state.raw<GridProgress | null>(null);
  /** what the last slice was cut to */
  sliced = $state.raw<Sliced | null>(null);
  /** the months and depths of a Copernicus Marine layer */
  tilesInfo = $state.raw<CmemsInfo | null>(null);
  /** the ERDDAP grid drawn (the gazetteer's, or one read from a URL) and its licence */
  grid = $state.raw<ErddapLayer | null>(null);
  licence = $state<string | null>(null);
  /** the gazetteer's ERDDAP grids, for the menu (read once) */
  catalog = $state.raw<ErddapLayer[]>([]);
  /** the variable's short name (a phone tab's words): an ERDDAP grid's variable, a Copernicus Marine layer's (0.21.0) */
  name = $state<string | null>(null);
  /** the depth an ERDDAP grid read from a URL is drawn at (metres down), null for one without a depth axis (0.21.0) */
  depth = $state<number | null>(null);
  /** the colour scale as the legend's chooser shows it (scale.ts; null: no scale for the layer drawn) (0.23.0) */
  scaleView = $state.raw<ScaleView | null>(null);
  /** the range a fixed colour scale holds a grid to (the slot's `domain`; null: each slice's own range) */
  private held: [number, number] | null = null;
  private scaleSt: ScaleState | null = null;
  /** the route a grid read from a URL answered on (its dataset range is asked on it too) */
  private gridFetch: typeof fetch | undefined = undefined;
  /** each change of the recorder, so the fragment is read again */
  private version = $state(0);
  readonly recorder = createRecorder(() => this.version++);
  private stop: () => void;
  private seq = 0;
  private mounted: LayerSlot | null = null;
  private region: { key: string; region: Region } | null = null;
  private lastView: { box: Box; stride: number } | null = null;
  private retrySlice: (() => void) | null = null;
  /** the view "Slice anyway" was pressed for (its region key): sliced once at any stride, until the view moves */
  private forced: string | null = null;

  constructor(private deps: DataLayerDeps) {
    this.stop = $effect.root(() => {
      // the menu's catalog: the gazetteer's ERDDAP grids (each variable a choice)
      loadErddapLayers(gazetteerDataBase(), fetch)
        .then((ls) => (this.catalog = ls))
        .catch(() => {});
      // a new layer, source or (for a grid read from a URL, which draws one level) depth makes a new slot
      $effect(() => {
        const k = deps.sel();
        const key = k.layer ?? null;
        const src = k.src ?? null;
        const lvl = serverOf(k) ? (k.lvl ?? null) : null;
        untrack(() => this.make(key, src, lvl));
      });
      // a new period: the same slot, another step
      let lastT: string | null | undefined;
      $effect(() => {
        const t = stepDate(deps.sel().lt ?? null);
        if (lastT !== undefined && t !== lastT) untrack(() => this.mounted?.update(t));
        lastT = t;
      });
      // a palette chosen on the scale: the slot redraws in it (none: the layer's own)
      let lastPal: string | null | undefined;
      $effect(() => {
        const p = deps.sel().lpal ?? null;
        if (lastPal !== undefined && p !== lastPal)
          untrack(() =>
            (this.mounted as Partial<Pick<GridSlot, "setRamp">> | null)?.setRamp?.(knownPal(p)),
          );
        lastPal = p;
      });
      // the colour scale (0.23.0): the state of the chooser for the layer drawn, told of every change; a custom pair on tiles
      // is drawn by their server
      $effect(() => {
        const props = this.scaleProps();
        untrack(() => {
          if (!props) {
            this.scaleSt?.destroy();
            this.scaleSt = null;
            this.scaleView = null;
            return;
          }
          if (this.scaleSt) this.scaleSt.update(props);
          else this.scaleSt = scaleState(props, (v) => (this.scaleView = v));
        });
      });
      $effect(() => {
        const k = deps.sel();
        const c = parseScale(scaleOf(k.layer, k.lscale) ?? null).custom;
        const s = this.slot as Partial<CmemsSlot> | null;
        if (s?.serverDrawn) untrack(() => s.setRange?.(c));
      });
      // the depth of a Copernicus Marine layer: the same slot at the listed level nearest it
      let lastDepth: number | null | undefined;
      $effect(() => {
        const d = deps.sel().lvl ?? null;
        const s = untrack(() => this.mounted) as Partial<CmemsSlot> | null;
        if (lastDepth !== undefined && d !== lastDepth && s?.serverDrawn)
          untrack(() => (s as CmemsSlot).update({ depth: d }));
        lastDepth = d;
      });
      // the Atlas's map: it hears the slot's events (the tiles' errors), and a settled view may ask for another slice
      $effect(() => {
        const m = deps.map();
        if (!m) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const onEnd = () => {
          clearTimeout(timer);
          timer = setTimeout(() => this.settled(), SETTLE_MS);
        };
        this.recorder.attach(m as never);
        m.on("moveend", onEnd);
        return () => {
          clearTimeout(timer);
          m.off("moveend", onEnd);
          this.recorder.detach(m as never);
        };
      });
      // the places drawn changed: slice again when the region is another
      $effect(() => {
        void deps.sel().pl;
        void deps
          .boundaries()
          .map((b) => `${b.slug}:${b.subset?.mode ?? ""}:${b.subset?.ids.join(",") ?? ""}`)
          .join("|");
        untrack(() => this.settled());
      });
    });
  }

  /** what the composed style takes: the slot's sources and layers (null: none); the stack places them */
  get fragment(): DataLayerFragment | null {
    void this.version;
    if (!this.slot || !this.recorder.layers.length) return null;
    return { sources: this.recorder.sources, layers: this.recorder.layers };
  }

  /** drawn over the Atlas layer (its row above the Atlas layer's) */
  get over(): boolean {
    return envOver(this.deps.stack?.() ?? []);
  }

  /** the ids of the data layer's own layers (the swipe's right side) */
  get layerIds(): string[] {
    void this.version;
    return this.recorder.layers.map((l) => l.id);
  }

  destroy(): void {
    this.seq++;
    this.unmount();
    this.scaleSt?.destroy();
    this.stop();
  }

  /** the scale chooser opened: the places' and the dataset's ranges are read (0.23.0) */
  openScale(): void {
    this.scaleSt?.open();
  }

  /** the places the grid is sliced over (none: the view), as the colour scale names them */
  get placesSliced(): { id: string; name: string }[] {
    void this.sliced;
    const r = this.region?.region;
    return r?.kind === "places" ? r.places.map((p) => ({ id: p.id, name: p.name })) : [];
  }

  /** what the colour scale's state is handed (null: no scale, no layer drawn or no range yet) */
  private scaleProps(): import("../lib/datalayer/scale").ScaleProps | null {
    const k = this.deps.sel();
    const lg = this.legend;
    const s = this.slot;
    if (!s || !lg?.ramp || lg.problem) return null;
    const value = scaleOf(k.layer, k.lscale);
    const units = lg.units ?? null;
    const base = {
      value,
      root: `${gazetteerDataBase().replace(/\/+$/, "")}/stats/`,
      units,
      ondomain: () => {},
    };
    const cm = s as LayerSlot & Partial<CmemsSlot>;
    if (cm.serverDrawn) {
      return {
        ...base,
        grid: null,
        tiles: {
          variable: parseLayerKey(k.layer ?? null)?.variable ?? "",
          range: cm.ownRange?.() ?? null,
        },
        placeIds: [],
        placeName: (id) => id,
        slice: null,
        outside: null,
      };
    }
    const g = this.grid;
    const spec = parseLayerKey(k.layer ?? null);
    const name = spec?.variable ?? g?.variables[0]?.name;
    const v = g?.variables.find((x) => x.name === name);
    if (!g || !name || !v) return null;
    const gs = s as LayerSlot & Partial<Pick<GridSlot, "cellRange" | "outside" | "repaint">>;
    const places = this.placesSliced;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a plain lookup of the names handed to the scale, never read reactively
    const names = new Map(places.map((p) => [p.id, p.name]));
    return {
      ...base,
      grid: {
        dataset: spec?.id ?? g.id,
        variable: name,
        baseUrl: g.baseUrl,
        unit: v.unit ?? null,
        grain: stepKind(g.step),
        fromUrl: !!serverOf(k),
        fetch: this.gridFetch,
      },
      placeIds: places.map((p) => p.id),
      placeName: (id) => names.get(id) ?? id,
      slice: gs.cellRange?.() ?? null,
      outside: gs.outside?.() ?? null,
      ondomain: (d) => {
        this.held = d;
        gs.repaint?.();
      },
    };
  }

  /** the view settled (or the places drawn changed): a grid is sliced again when its region is another */
  settled(): void {
    if (!this.retrySlice) return;
    void this.regionNow().then(({ key, region }) => {
      if (this.region && key === this.region.key) return;
      if (
        region.kind === "view" &&
        this.region?.region.kind === "view" &&
        this.sliced?.kind !== "held" &&
        !viewNeedsSlice(this.lastView, region.box)
      )
        return;
      this.retrySlice?.();
    });
  }

  /** "Slice anyway": slice the view held for its stride (rules.ts `viewHeld`), this view once */
  sliceAnyway(): void {
    if (this.sliced?.kind !== "held" || !this.region) return;
    this.forced = this.region.key;
    this.retrySlice?.();
  }

  /** ask the slot again (a slice or tiles that failed) */
  retry(): void {
    (this.mounted as Partial<Pick<GridSlot, "retry">> | null)?.retry?.();
  }

  /** the Atlas layer's short name (the phone's tab), from the shell */
  atlasName(): string | null {
    return this.deps.atlasName?.() ?? null;
  }

  /** a Places pick or draw session owns the map's clicks */
  owned(): boolean {
    return this.deps.owned?.() === true;
  }

  /**
   * the layer's value at a point, in the package's words (together.ts): an ERDDAP grid's cell of the slice drawn
   * (`GridSlot.cellAt`), or Copernicus Marine's value at the month and depth drawn (`CmemsSlot.valueAt`, asked of its
   * server); null with no layer drawn
   */
  async valueAt(lng: number, lat: number): Promise<ValueLines | null> {
    const s = this.mounted;
    const lg = this.legend;
    if (!s || !lg) return null;
    const cm = s as LayerSlot & Partial<CmemsSlot>;
    if (cm.serverDrawn && cm.valueAt) {
      const t = cm as CmemsSlot;
      const drawn = t.drawn();
      const o = {
        units: lg.units ?? null,
        month: drawn?.day ?? drawn?.month ?? null,
        level: t.level(),
      };
      try {
        return tileValueLines({ ...o, value: await t.valueAt(lng, lat) });
      } catch {
        return tileValueLines({ ...o, value: null, failed: true });
      }
    }
    const g = s as LayerSlot & Partial<Pick<GridSlot, "cellAt">>;
    return gridValueLines({
      cell: lg.problem && this.sliced?.kind !== "held" ? null : (g.cellAt?.(lng, lat) ?? null),
      units: lg.units ?? null,
      step: this.progress?.step ?? null,
      kind: stepKind(this.grid?.step),
      depth: this.depth,
      sliced: this.sliced,
      loading: !!this.progress?.stage,
    });
  }

  // ---- the slot ----

  private unmount() {
    this.mounted?.unmount(this.recorder as never);
    this.mounted = null;
    this.retrySlice = null;
  }

  private make(key: string | null, src: string | null, lvl: number | null) {
    const seq = ++this.seq;
    this.unmount();
    this.slot = null;
    this.legend = null;
    this.progress = null;
    this.sliced = null;
    this.tilesInfo = null;
    this.grid = null;
    this.licence = null;
    this.name = null;
    this.depth = null;
    this.region = null;
    this.lastView = null;
    this.forced = null;
    this.held = null;
    this.gridFetch = undefined;
    const spec = parseLayerKey(key);
    if (!spec || (spec.kind !== "grid" && spec.kind !== "cmems")) return;
    const k = untrack(() => this.deps.sel());
    const made =
      spec.kind === "cmems" ? this.tilesSlot(spec, k, seq) : this.gridSlotOf(spec, src, lvl, seq);
    made
      .then((s) => {
        if (seq !== this.seq) return;
        const r = s as LayerSlot & Partial<Pick<GridSlot, "ramp" | "setRamp">>;
        const own = r.ramp?.() ?? null;
        const p = knownPal(untrack(() => this.deps.sel().lpal));
        if (p) r.setRamp?.(p);
        this.mounted = s;
        s.mount(this.recorder as never, null, stepDate(untrack(() => this.deps.sel().lt ?? null)));
        this.slot = s;
        this.speak(own);
      })
      .catch((e: unknown) => {
        if (seq !== this.seq) return;
        this.progress = null;
        this.legend = {
          title: spec.id + (spec.variable ? ` (${spec.variable})` : ""),
          t: stepDate(untrack(() => this.deps.sel().lt ?? null)),
          via: spec.kind === "cmems" ? "Copernicus Marine tiles" : "grid slice",
          problem: `not drawn: ${(e as Error)?.message ?? e}`,
        };
      });
  }

  /** the slot's legend, with its palettes and (Copernicus Marine) its own line */
  private ownPalette: string | null = null;
  private speak(own?: string | null) {
    if (own !== undefined) this.ownPalette = own;
    const s = this.mounted;
    const lg = s?.legend() ?? null;
    if (!s || !lg) return void (this.legend = lg);
    const r = s as LayerSlot &
      Partial<Pick<GridSlot, "ramp" | "setRamp">> &
      Partial<Pick<CmemsSlot, "palettes">>;
    const pal = r.ramp
      ? {
          palette: r.ramp(),
          defaultPalette: this.ownPalette ?? r.ramp(),
          palettes: r.palettes ?? null,
          choosable: typeof r.setRamp === "function",
        }
      : {};
    const cm = s as Partial<CmemsSlot>;
    const t = untrack(() => this.deps.sel().lt ?? null);
    this.legend = cm.serverDrawn
      ? { ...lg, ...pal, line: (s as CmemsSlot).legendLine(t), level: (s as CmemsSlot).level() }
      : { ...lg, ...pal };
  }

  /** Copernicus Marine's tiles: the product read first when the link names one the catalog does not hold */
  private async tilesSlot(spec: LayerSpec, k: DataLayerKeys, seq: number): Promise<LayerSlot> {
    const cm = await import("@oceanmetrics/map/cmems");
    const product = productOf(k);
    if (product && !cm.cmemsLayerOf({ id: spec.id, variable: spec.variable ?? null }))
      await cm.ensureCmemsProduct(product, cm.pageCapsFetch);
    cm.cmemsInfo(`cmems:${spec.id}:${spec.variable}`, undefined, product)
      .then((i) => {
        if (seq !== this.seq) return;
        this.tilesInfo = i;
        this.licence = i?.product.licence?.title ?? null;
        // the slot's title is the variable's name, then its product's: the name alone
        this.name = i?.title.split(", ")[0] || null;
        this.speak();
      })
      .catch(() => {});
    // the tiles' errors are heard on the live maps (the recorder forwards `on`/`off`)
    return cm.cmemsSlot(spec, {
      fetch: cm.pageCapsFetch,
      depth: k.lvl ?? null,
      range: parseScale(scaleOf(k.layer, k.lscale) ?? null).custom,
      onchange: () => {
        if (seq === this.seq) this.speak();
      },
    });
  }

  /** an ERDDAP grid: the gazetteer's entry, or the dataset read from its own server (`src=`) at the level of `lvl=` */
  private async gridSlotOf(
    spec: LayerSpec,
    src: string | null,
    lvl: number | null,
    seq: number,
  ): Promise<LayerSlot> {
    const server = src && /^https?:/.test(src) ? src : null;
    const url = server
      ? await import("../lib/datalayer/urlLayer").then(async (m) => {
          const u = await m.loadUrl(server, spec.id);
          return { u, raw: m.atLevel(u, lvl) };
        })
      : null;
    const layer = url ? url.u.layer : await loadErddapLayer(gazetteerDataBase(), spec.id, fetch);
    if (layer.protocol !== "griddap")
      throw new Error(`${spec.id} is not a grid (${layer.protocol})`);
    const name = spec.variable ?? layer.variables[0]?.name;
    const v = layer.variables.find((x) => x.name === name);
    if (!name || !v) throw new Error(`${spec.id} has no variable ${spec.variable ?? "to draw"}`);
    if (seq !== this.seq) throw new Error("superseded");
    this.grid = layer;
    this.licence = url ? url.u.licence : licenceOf(layer.raw);
    this.name = variableLabel(layer, v);
    const z = url?.u.z;
    this.depth = z ? levelDepth(z, levelAt(z, lvl)) : null;
    const raw = url ? url.raw : layer.raw;
    const fetchFn = url?.u.fetch;
    this.gridFetch = fetchFn;
    const kind = stepKind(layer.step);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a plain cache of the slot's prepared regions, never read reactively
    const prepared = new Map<string, Promise<GridSource>>();
    const prepare = (r: { key: string; region: Region }) => {
      const force = r.key === this.forced;
      const key = force ? `${r.key}|anyway` : r.key;
      let p = prepared.get(key);
      if (!p) {
        p = import("../lib/datalayer/gridSource").then((m) =>
          m.prepareGridSource(raw, name, r.region, fetchFn, force),
        );
        prepared.set(key, p);
        p.catch(() => prepared.delete(key));
      }
      return p;
    };
    let run = 0;
    const title = gridTitle(layer.title, v);
    const slot = gridSlot(
      { ...spec, variable: name },
      {
        slice: async (t, signal) => {
          const mine = ++run;
          let step: StepPick | null = null;
          let latest: string | null = null;
          const say = (s: GridStage | null) => {
            if (mine === run && seq === this.seq)
              this.progress = { stage: s, step, latest, kind, host: layer.host };
          };
          say("grid");
          try {
            const r = await this.regionNow();
            let g: GridSource;
            try {
              g = await withRetries(() => prepare(r), 4, RETRY_MS);
            } catch (e) {
              throw new Error(problemText(e), { cause: e });
            }
            const source = g.source;
            if (!source) {
              // held: the view is too coarse to slice on its own; nothing is asked of the server, the legend says why
              if (mine === run && seq === this.seq) {
                this.region = r;
                this.sliced = g.sliced;
                if (r.region.kind === "view")
                  this.lastView = {
                    box: r.region.box,
                    stride: g.sliced.kind === "held" ? g.sliced.stride : 1,
                  };
              }
              return [];
            }
            const m = await import("../lib/datalayer/gridSource");
            ({ step, latest } = await m
              .stepFor(raw, periodOf(t, kind), fetchFn)
              .catch(() => ({ step: null, latest: null })));
            say("slice");
            const at = t && step ? step.at : t;
            const s0 = performance.now();
            const rows = await withRetries(
              () => source.slice(at, signal),
              3,
              RETRY_MS,
              signal,
            ).catch((e) => {
              throw signal?.aborted ? e : new Error(problemText(e));
            });
            const ms = Math.round(performance.now() - s0);
            console.info(
              `[atlas] data layer slice ${spec.id}:${name} at ${at ?? "latest"}: ${rows.length} cells, ${g.lobes} lobes, ${ms} ms`,
            );
            if (mine === run && seq === this.seq) {
              this.region = r;
              this.sliced = g.sliced;
              if (r.region.kind === "view" && g.sliced.kind === "view")
                this.lastView = { box: r.region.box, stride: g.sliced.stride };
            }
            return rows;
          } finally {
            say(null);
          }
        },
      },
      {
        title,
        credit: gridCredit(title, layer.producers, layer.host),
        units: unitLabel(v.unit),
        via: gridVia(layer.host),
        ramp: defaultRampFor(name, { units: v.unit ?? undefined }),
        // the colour scale's held range (0.23.0, `lscale=`): null is each slice's own
        domain: () => this.held,
        onchange: () => {
          if (seq === this.seq) this.speak();
        },
      },
    );
    this.retrySlice = () => slot.retry();
    return slot;
  }

  // ---- what a grid is sliced over ----

  /** the region now: the places drawn when there are any (and any in view), else the view */
  private async regionNow(): Promise<{ key: string; region: Region }> {
    const m = this.deps.map();
    const b = m?.getBounds();
    const view = viewBox(
      b
        ? { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }
        : { west: -180, south: -85, east: 180, north: 85 },
    );
    const { candidates, geometryOf } = await this.candidates();
    if (candidates.length) {
      const { chosen, inView } = slicePlaces(candidates, view);
      if (chosen.length) {
        const places = (
          await Promise.all(chosen.map((c) => geometryOf(c).catch(() => null)))
        ).filter((p): p is SlicePlace => !!p);
        if (places.length)
          return {
            key: `p:${places.map((p) => p.id).join(",")}|${inView}`,
            region: { kind: "places", places, inView },
          };
      }
    }
    return {
      key: `v:${view.map((x) => x.toFixed(2)).join(",")}`,
      region: { kind: "view", box: view },
    };
  }

  /** the places drawn: the list's (gazetteer and drawn places), then every place of the polygon boundaries drawn */
  private async candidates(): Promise<{
    candidates: SliceCandidate[];
    geometryOf: (c: SliceCandidate) => Promise<SlicePlace | null>;
  }> {
    const [{ placesFromHash }, gz] = await Promise.all([
      import("../places/model"),
      import("../lib/gazetteer/resolve"),
    ]);
    const k = this.deps.sel();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this call
    const own = new Map<string, SlicePlace>();
    const out: SliceCandidate[] = [];
    placesFromHash(k.pl).forEach((p, i) => {
      if (p.kind === "gaz") out.push({ id: p.id, name: p.name || p.id, bbox: null, listed: true });
      else if (p.kind === "geom") {
        const id = `drawn:${i}`;
        own.set(id, { id, name: p.name || "the drawn place", geometry: p.geometry });
        out.push({ id, name: p.name || "the drawn place", bbox: null, listed: true });
      }
    });
    for (const b of this.deps.boundaries()) {
      if (b.kind !== "polygon") continue;
      const rows = await gz.listCollectionPlaces(b.slug).catch(() => []);
      for (const r of rows) {
        if (b.subset && (b.subset.mode === "only") !== b.subset.ids.includes(r.id)) continue;
        out.push({ id: r.id, name: r.name || r.id, slug: b.slug, bbox: r.bbox as Box | null });
      }
    }
    const client = gz.gazetteerClient();
    const geometryOf = async (c: SliceCandidate): Promise<SlicePlace | null> => {
      const mine = own.get(c.id);
      if (mine) return mine;
      const f = await client.getPlace(c.id, c.slug ? { slug: c.slug } : {});
      return f?.geometry && /Polygon$/.test(f.geometry.type)
        ? { id: c.id, name: c.name, geometry: f.geometry as SlicePlace["geometry"] }
        : null;
    };
    return { candidates: out, geometryOf };
  }
}

/** a STAC collection's licence, as it states it */
function licenceOf(raw: unknown): string | null {
  const l = (raw as { license?: unknown } | null)?.license;
  return typeof l === "string" && l && l !== "other" && l !== "proprietary" ? l : null;
}

export function createDataLayer(deps: DataLayerDeps): DataLayer {
  return new DataLayer(deps);
}

export { SETTLE_MS };
