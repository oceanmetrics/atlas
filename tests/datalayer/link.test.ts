// the data layer's link keys (0.20.0, src/lib/datalayer/link.ts): Places' names where the Atlas grammar has them free
// (`layer`, `src`, `lvl`), `lt` and `lpal` where it does not (`t` is the report title, `pal` the Atlas's own palette),
// and the controls of the addendum (`lop`, `lpos`, `lcmp`, `swipe`). each key is read only with a layer, and written
// only when it reads back the same
import { describe, expect, it } from "vitest";
import {
  DATA_LAYER_KEYS,
  NO_DATA_LAYER,
  opacityOf,
  parseDataLayerKeys,
  parseOpacity,
  parseSwipe,
  writeDataLayerKeys,
  type DataLayerKeys,
} from "../../src/lib/datalayer/link";
import { formatSel, parseSel } from "../../src/lib/state/codec";
import { DEFAULT_SEL } from "../../src/lib/state/types";

const GLORYS = "cmems:cmems_mod_glo_phy_my_0.083deg_P1M-m:thetao";
const MUR = "grid:jplMURSST41:analysed_sst";
const read = (q: string) => parseDataLayerKeys(new URLSearchParams(q));
const write = (k: DataLayerKeys) => {
  const p = new URLSearchParams();
  writeDataLayerKeys(p, k);
  return p.toString();
};

describe("parseOpacity", () => {
  it("a whole percent from 0 to 100", () => {
    expect(parseOpacity("0")).toBe(0);
    expect(parseOpacity("40")).toBe(40);
    expect(parseOpacity("100")).toBe(100);
  });
  it("the default (80) reads as no key, so the link stays short", () => {
    expect(parseOpacity("80")).toBeUndefined();
  });
  it("anything else is no key", () => {
    for (const v of ["101", "-5", "40.5", "4e1", "", " ", "abc", null, undefined])
      expect(parseOpacity(v as string | null | undefined)).toBeUndefined();
  });
});

describe("parseSwipe", () => {
  it("a fraction of the width, to two decimals", () => {
    expect(parseSwipe("0.35")).toBe(0.35);
    expect(parseSwipe("0.3333")).toBe(0.33);
    expect(parseSwipe("0")).toBe(0);
    expect(parseSwipe("1")).toBe(1);
  });
  it("the middle (0.5) reads as no key", () => {
    expect(parseSwipe("0.5")).toBeUndefined();
    expect(parseSwipe("0.50")).toBeUndefined();
  });
  it("outside 0..1 or not a number is no key", () => {
    for (const v of ["1.2", "-0.1", "2", ".5", "x", ""]) expect(parseSwipe(v)).toBeUndefined();
  });
});

describe("parseDataLayerKeys", () => {
  it("a Copernicus Marine layer with its period, depth, palette and the three controls", () => {
    expect(
      read(`layer=${GLORYS}&lt=2020-07&lvl=47&lpal=haline&lop=40&lpos=over&lcmp=swipe&swipe=0.35`),
    ).toEqual({
      layer: GLORYS,
      lt: "2020-07",
      lvl: 47,
      lpal: "haline",
      lop: 40,
      lpos: "over",
      lcmp: "swipe",
      swipe: 0.35,
    });
  });
  it("a grid from an address keeps its server", () => {
    expect(read(`layer=${MUR}&src=https://coastwatch.pfeg.noaa.gov/erddap`)).toEqual({
      layer: MUR,
      src: "https://coastwatch.pfeg.noaa.gov/erddap",
    });
  });
  it("no layer: every other key is ignored", () => {
    expect(read("lt=2020-07&lop=40&lpos=over&lcmp=side&swipe=0.3")).toEqual({});
  });
  it("only the grid and cmems kinds are a data layer (no WMS kind); an old erddap: link reads as grid:", () => {
    expect(read("layer=wms:foo:bar")).toEqual({});
    expect(read("layer=erddap:jplMURSST41:analysed_sst")).toEqual({ layer: MUR });
  });
  it("unknown values of lpos and lcmp are no key", () => {
    expect(read(`layer=${GLORYS}&lpos=under&lcmp=split`)).toEqual({ layer: GLORYS });
  });
});

describe("writeDataLayerKeys", () => {
  it("writes the keys in the order of DATA_LAYER_KEYS", () => {
    const q = write({
      layer: GLORYS,
      lt: "2020-07",
      lvl: 47,
      lpal: "haline",
      lop: 40,
      lpos: "over",
      lcmp: "side",
      swipe: 0.6,
    });
    expect([...new URLSearchParams(q).keys()]).toEqual(DATA_LAYER_KEYS.filter((k) => k !== "src"));
  });
  it("defaults are left out", () => {
    expect(write({ layer: GLORYS, lop: 80, swipe: 0.5 })).toBe(
      `layer=${encodeURIComponent(GLORYS)}`,
    );
  });
  it("nothing without a layer", () => {
    expect(write({ lt: "2020-07", lop: 40 })).toBe("");
  });
  it("a value that would not read back the same is not written", () => {
    expect(write({ layer: GLORYS, lop: 40.5, swipe: 2 })).toBe(
      `layer=${encodeURIComponent(GLORYS)}`,
    );
  });
  it("round trip: write then read gives the keys back", () => {
    const k: DataLayerKeys = {
      layer: MUR,
      src: "https://coastwatch.pfeg.noaa.gov/erddap",
      lt: "2024-07-01",
      lpal: "thermal",
      lop: 0,
      lcmp: "swipe",
      swipe: 0.25,
    };
    expect(read(write(k))).toEqual(k);
  });
});

describe("opacityOf and NO_DATA_LAYER", () => {
  it("80 % when no key, else the key", () => {
    expect(opacityOf({})).toBe(0.8);
    expect(opacityOf({ lop: 40 })).toBe(0.4);
    expect(opacityOf({ lop: 0 })).toBe(0);
  });
  it("NO_DATA_LAYER clears every key", () => {
    expect(Object.keys(NO_DATA_LAYER).sort()).toEqual([...DATA_LAYER_KEYS].sort());
    expect(Object.values(NO_DATA_LAYER).every((v) => v === undefined)).toBe(true);
  });
});

describe("the Atlas's codec carries the data layer", () => {
  it("parseSel reads the keys, formatSel writes them back", () => {
    const q = `?layer=${encodeURIComponent(GLORYS)}&lvl=47&lt=2020-07&lpal=haline&lop=40&lpos=over&lcmp=swipe&swipe=0.35`;
    const sel = { ...DEFAULT_SEL, ...parseSel({ search: q, hash: "" }) };
    expect(sel).toMatchObject({
      layer: GLORYS,
      lvl: 47,
      lt: "2020-07",
      lpal: "haline",
      lop: 40,
      lpos: "over",
      lcmp: "swipe",
      swipe: 0.35,
    });
    const out = formatSel(sel);
    const again = { ...DEFAULT_SEL, ...parseSel({ search: out.search, hash: out.hash }) };
    expect(again).toMatchObject({
      layer: GLORYS,
      lvl: 47,
      lt: "2020-07",
      lpal: "haline",
      lop: 40,
      lpos: "over",
      lcmp: "swipe",
      swipe: 0.35,
    });
  });
  it("the Atlas's own pal= is not the data layer's palette", () => {
    const sel = parseSel({ search: `?pal=viridis&layer=${encodeURIComponent(GLORYS)}`, hash: "" });
    expect(sel.lpal).toBeUndefined();
  });
});
