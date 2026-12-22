// the environmental layer is a row of the stack (0.22.0, `data-env`, src/lib/map/layerStack.ts and style.ts): just under
// the Atlas layer at 80 % by default, moved, hidden and faded like any row, and drawn where its row says. a 0.20 or 0.21
// link's `lpos` and `lop` are read into the row (`legacyEnvStack`) and never written again. (0.20's own placement,
// dataLayerPlace.ts, with the basemap's boundaries and labels lifted over it, is gone: the order is the user's.)
import { describe, expect, it } from "vitest";
import type { LayerSpecification } from "maplibre-gl";
import {
  DEFAULT_LAYER_STACK,
  ENV_GROUP,
  LAYER_GROUP_IN_PANEL,
  LAYER_GROUP_LABEL,
  defaultLayerStackEntries,
  formatLayerStack,
  legacyEnvStack,
  moveLayerStackEntryVisible,
  parseLayerStack,
  type LayerStackEntry,
} from "../../src/lib/map/layerStack";
import { composeStyle, dataGroupIdsOf } from "../../src/lib/map/style";
import { envOver } from "../../src/lib/datalayer/together";
import { formatSel, parseSel } from "../../src/lib/state/codec";
import { DEFAULT_SEL } from "../../src/lib/state/types";

const ids = (s: readonly { id: string }[] | null | undefined) => (s ?? []).map((e) => e.id);
const env = (s: readonly LayerStackEntry[] | null | undefined) =>
  s?.find((e) => e.id === ENV_GROUP);
/** the stack with the environmental row moved, as the panel's ↑ ↓ do */
const move = (s: readonly LayerStackEntry[], dir: "up" | "down") =>
  moveLayerStackEntryVisible(s, ENV_GROUP, dir, LAYER_GROUP_IN_PANEL);

describe("the environmental layer's row", () => {
  it("is a row of the panel, named Environmental layer, just under the Atlas layer at 80 %", () => {
    expect(LAYER_GROUP_LABEL[ENV_GROUP]).toBe("Environmental layer");
    expect(LAYER_GROUP_IN_PANEL[ENV_GROUP]).toBe(true);
    expect(DEFAULT_LAYER_STACK.indexOf(ENV_GROUP)).toBe(
      DEFAULT_LAYER_STACK.indexOf("data-raster") - 1,
    );
    expect(env(defaultLayerStackEntries())).toEqual({ id: ENV_GROUP, visible: true, opacity: 0.8 });
  });
  it("↑ moves it over the Atlas layer and ↓ back under it; Selection stays on top", () => {
    const up = move(defaultLayerStackEntries(), "up");
    expect(ids(up).indexOf(ENV_GROUP)).toBe(ids(up).indexOf("data-raster") + 1);
    expect(envOver(up)).toBe(true);
    expect(ids(up).at(-1)).toBe("data-places");
    const back = move(up, "down");
    expect(ids(back)).toEqual(ids(defaultLayerStackEntries()));
    expect(envOver(back)).toBe(false);
  });
  it("its opacity is written in layers= like any row, and 100 % is the row with no flag", () => {
    const s = defaultLayerStackEntries().map((e) =>
      e.id === ENV_GROUP ? { ...e, opacity: 0.4 } : e,
    );
    const token = formatLayerStack(s)!;
    expect(token).toContain(`${ENV_GROUP}:o40`);
    expect(env(parseLayerStack(token))?.opacity).toBe(0.4);
    const full = s.map((e) => (e.id === ENV_GROUP ? { ...e, opacity: 1 } : e));
    expect(formatLayerStack(full)!.split(",")).toContain(ENV_GROUP);
    expect(env(parseLayerStack(formatLayerStack(full)))?.opacity).toBe(1);
  });
  it("the default stack is still no key (80 % is its default, not a deviation)", () => {
    expect(formatLayerStack(defaultLayerStackEntries())).toBeNull();
  });
  it("a 0.21 layers= token, which has no such row, gets it just under the Atlas layer at 80 %", () => {
    const s = parseLayerStack(
      "basemap-land,basemap-bathymetry,basemap-boundaries,basemap-roads,data-raster,basemap-labels,data-overlays,data-places",
    );
    expect(ids(s).indexOf(ENV_GROUP)).toBe(ids(s).indexOf("data-raster") - 1);
    expect(env(s)?.opacity).toBe(0.8);
  });
});

describe("legacyEnvStack: a 0.20 or 0.21 link's lpos and lop", () => {
  it("lpos=over&lop=40: the row just over the Atlas layer at 40 %", () => {
    const s = legacyEnvStack(null, "over", "40")!;
    expect(ids(s).indexOf(ENV_GROUP)).toBe(ids(s).indexOf("data-raster") + 1);
    expect(env(s)?.opacity).toBe(0.4);
  });
  it("lpos=under, lop=80 or neither: the default, so no layers= at all", () => {
    expect(legacyEnvStack(null, "under", null)).toBeNull();
    expect(legacyEnvStack(null, null, "80")).toBeNull();
    expect(legacyEnvStack(null, null, null)).toBeNull();
  });
  it("lop alone keeps the row under the Atlas layer; 0 is the least opacity a row has, not none", () => {
    const s = legacyEnvStack(null, null, "25")!;
    expect(envOver(s)).toBe(false);
    expect(env(s)?.opacity).toBe(0.25);
    expect(env(legacyEnvStack(null, null, "0"))?.opacity).toBe(0.01);
  });
  it("applies to the link's own layers= (its other rows kept)", () => {
    const own = parseLayerStack("basemap-labels:h", { keepDefault: true })!;
    const s = legacyEnvStack(own, "over", null)!;
    expect(envOver(s)).toBe(true);
    expect(s.find((e) => e.id === "basemap-labels")?.visible).toBe(false);
  });
  it("a value it does not know is ignored", () => {
    expect(legacyEnvStack(null, "middle", "140")).toBeNull();
  });
});

describe("the codec: a 0.21 link reopened", () => {
  const GLORYS = "cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao";
  const q = `?layer=${encodeURIComponent(GLORYS)}&lpos=over&lop=40`;
  it("lpos=over&lop=40 is the row over the Atlas layer at 40 %, written as layers= from then on", () => {
    const sel = { ...DEFAULT_SEL, ...parseSel({ search: q, hash: "" }) };
    expect(envOver(sel.layers!)).toBe(true);
    expect(env(sel.layers)?.opacity).toBe(0.4);
    const out = new URLSearchParams(formatSel(sel).search);
    expect(out.get("lop")).toBeNull();
    expect(out.get("lpos")).toBeNull();
    expect(out.get("layers")).toContain(`${ENV_GROUP}:o40`);
    const again = { ...DEFAULT_SEL, ...parseSel({ search: `?${out}`, hash: "" }) };
    expect(again.layers).toEqual(sel.layers);
  });
  it("without a layer they are ignored, as before", () => {
    expect(parseSel({ search: "?lpos=over&lop=40", hash: "" }).layers).toBeUndefined();
  });
});

describe("composeStyle draws the environmental layer where its row is", () => {
  const raster = { id: "r_lyr", tiles: ["https://t.example/{z}/{x}/{y}.png"], opacity: 1 };
  const frag = {
    sources: {
      "slot:cmems": {
        type: "raster" as const,
        tiles: ["https://w.example/{z}/{x}/{y}"],
        tileSize: 256,
      },
    },
    // the slot's own opacity (the map package draws both kinds at 0.8): the row's opacity replaces it, never scales it
    layers: [
      {
        id: "slot:cmems",
        type: "raster",
        source: "slot:cmems",
        paint: { "raster-opacity": 0.8 },
      } as LayerSpecification,
    ],
  };
  const draw = (layerStack?: readonly LayerStackEntry[]) =>
    composeStyle({ theme: "navy", basemap: null, raster, dataLayer: frag, layerStack });
  const slot = (s: ReturnType<typeof draw>) =>
    s.layers.find((l) => l.id === "slot:cmems") as unknown as {
      paint?: Record<string, unknown>;
      layout?: Record<string, unknown>;
    };
  it("by default under the Atlas layer, at 80 % (not the slot's 0.8 times the row's 0.8), its source in the style", () => {
    const s = draw();
    expect(ids(s.layers).indexOf("slot:cmems")).toBeLessThan(ids(s.layers).indexOf("r_lyr"));
    expect(slot(s).paint?.["raster-opacity"]).toBe(0.8);
    expect(s.sources["slot:cmems"]).toBeDefined();
  });
  it("at 100 % the layer is opaque: the row's opacity is the one drawn", () => {
    const full = defaultLayerStackEntries().map((e) =>
      e.id === ENV_GROUP ? { ...e, opacity: 1 } : e,
    );
    expect(slot(draw(full)).paint?.["raster-opacity"]).toBe(1);
  });
  it("over the Atlas layer when its row is; hidden and faded as its row says", () => {
    const up = move(defaultLayerStackEntries(), "up").map((e) =>
      e.id === ENV_GROUP ? { ...e, opacity: 0.4 } : e,
    );
    const s = draw(up);
    expect(ids(s.layers).indexOf("slot:cmems")).toBeGreaterThan(ids(s.layers).indexOf("r_lyr"));
    expect(slot(s).paint?.["raster-opacity"]).toBe(0.4);
    const hidden = draw(up.map((e) => (e.id === ENV_GROUP ? { ...e, visible: false } : e)));
    expect(slot(hidden).layout?.visibility).toBe("none");
  });
  it("dataGroupIdsOf names the Atlas's own data layers (the swipe's left side), never the slot's", () => {
    const s = draw(move(defaultLayerStackEntries(), "up"));
    expect(dataGroupIdsOf(s)).toContain("r_lyr");
    expect(dataGroupIdsOf(s)).not.toContain("slot:cmems");
  });
  it("no environmental layer: the style as before", () => {
    const a = composeStyle({ theme: "navy", basemap: null, raster });
    const b = composeStyle({ theme: "navy", basemap: null, raster, dataLayer: null });
    expect(ids(b.layers)).toEqual(ids(a.layers));
  });
});
