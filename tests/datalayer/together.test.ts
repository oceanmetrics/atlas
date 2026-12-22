// the Atlas layer and the environmental layer together (0.21.0): src/lib/datalayer/together.ts
import { describe, expect, it } from "vitest";
import { cellWords, tileCellLines } from "@oceanmetrics/map/layers";
import {
  ATLAS_LAYER,
  clearShift,
  ENV_LAYER,
  gridValueLines,
  isClickPopup,
  OWN_POPUP,
  partHeading,
  partsInOrder,
  tabLabel,
  tileValueLines,
  valuePlace,
} from "../../src/lib/datalayer/together";
import { LAYER_GROUP_LABEL } from "../../src/lib/map/layerStack";

describe("the two names", () => {
  it("the Atlas's own row is the Atlas layer, the other server's the environmental layer (0.20.0: Data, Data layer)", () => {
    expect(ATLAS_LAYER).toBe("Atlas layer");
    expect(ENV_LAYER).toBe("Environmental layer");
    expect(LAYER_GROUP_LABEL["data-raster"]).toBe(ATLAS_LAYER);
  });
});

describe("partsInOrder: the one legend lists the layer drawn on top first", () => {
  it("under (the default): the Atlas layer, then the environmental layer", () => {
    expect(partsInOrder(false)).toEqual(["atlas", "env"]);
  });
  it("over: the environmental layer first", () => {
    expect(partsInOrder(true)).toEqual(["env", "atlas"]);
  });
  it("no lens legend: the environmental layer alone", () => {
    expect(partsInOrder(true, false)).toEqual(["env"]);
    expect(partsInOrder(false, false)).toEqual(["env"]);
  });
});

describe("partHeading", () => {
  it("the name alone", () => {
    expect(partHeading("atlas", false)).toBe("Atlas layer");
    expect(partHeading("env", false)).toBe("Environmental layer");
  });
  it("side by side names the map of each", () => {
    expect(partHeading("atlas", true)).toBe("Atlas layer · left map");
    expect(partHeading("env", true)).toBe("Environmental layer · right map");
  });
});

describe("tabLabel: a phone tab's accessible name holds the words it shows", () => {
  it("the part's name, then the short name", () => {
    expect(tabLabel("atlas", "Leatherback Turtle")).toBe("Atlas layer: Leatherback Turtle");
    expect(tabLabel("env", "Temperature")).toBe("Environmental layer: Temperature");
  });
  it("no short name: the part's name", () => {
    expect(tabLabel("env", null)).toBe("Environmental layer");
  });
});

describe("isClickPopup: the Atlas popups a value joins", () => {
  const el = (classes: string[], close: boolean) => ({
    classList: { contains: (c: string) => classes.includes(c) },
    querySelector: (s: string) => (close && s === ".maplibregl-popup-close-button" ? {} : null),
  });
  it("an Atlas popup with its close button (a click's)", () => {
    expect(isClickPopup(el(["maplibregl-popup", "atlas-popup"], true))).toBe(true);
  });
  it("not a hover popup (no close button)", () => {
    expect(isClickPopup(el(["maplibregl-popup", "atlas-popup"], false))).toBe(false);
  });
  it("not the value popup's own", () => {
    expect(isClickPopup(el(["maplibregl-popup", "atlas-popup", OWN_POPUP], true))).toBe(false);
  });
  it("not another library's popup", () => {
    expect(isClickPopup(el(["maplibregl-popup"], true))).toBe(false);
  });
});

describe("valuePlace: one popup per click", () => {
  it("an Atlas popup of the click: the value joins it, whatever the value", () => {
    expect(valuePlace({ host: true, known: false, has: false, own: false })).toBe("join");
    expect(valuePlace({ host: true, known: true, has: true, own: true })).toBe("join");
  });
  it("no Atlas popup and a value: a popup of its own", () => {
    expect(valuePlace({ host: false, known: true, has: true, own: false })).toBe("own");
  });
  it("no Atlas popup and no value (outside the slice, held, land): nothing opens", () => {
    expect(valuePlace({ host: false, known: true, has: false, own: false })).toBe("wait");
  });
  it("the value still asked: nothing yet; its own popup open: not a second", () => {
    expect(valuePlace({ host: false, known: false, has: false, own: false })).toBe("wait");
    expect(valuePlace({ host: false, known: true, has: true, own: true })).toBe("wait");
  });
});

describe("clearShift: the popup kept clear of the legend panel (and on a phone the sheet and the chip)", () => {
  const box = (left: number, top: number, right: number, bottom: number) => ({
    left,
    top,
    right,
    bottom,
  });
  // 01b of the 0.21.0 check, 1440 x 900: a click right of the swipe; the legend panel covered the popup's last lines
  const legend = box(1084, 532, 1428, 862);
  const wide = box(480, 104, 1432, 892);
  it("a popup clear of the legend does not move", () => {
    expect(clearShift(box(600, 200, 880, 450), [legend], wide)).toEqual([0, 0]);
  });
  it("a popup over the legend's top moves up, the shortest way out (regression: 01b, 0.21.0)", () => {
    expect(clearShift(box(996, 358, 1274, 606), [legend], wide)).toEqual([0, 532 - 8 - 606]);
  });
  it("no room above (a short window): it moves left of the legend instead", () => {
    const short = box(480, 104, 1432, 900);
    expect(clearShift(box(996, 150, 1274, 606), [legend], short)).toEqual([1084 - 8 - 1274, 0]);
  });
  it("no room anywhere (a tall popup in a short window): null, and the popup goes above the legend", () => {
    expect(clearShift(box(700, 110, 1274, 700), [legend], box(680, 104, 1432, 720))).toBeNull();
  });
  it("a move that clears one cover but lands on another is not taken", () => {
    const below = box(700, 380, 1428, 470);
    const moved = clearShift(box(996, 358, 1274, 606), [legend, below], wide);
    expect(moved).toEqual([0, 380 - 8 - 606]);
  });
  it("on a phone, up or down only: above the Legend chip and the sheet (390 x 844)", () => {
    const chip = box(33, 324, 357, 368);
    const sheet = box(0, 376, 390, 764);
    const phone = box(8, 104, 382, 836);
    expect(clearShift(box(50, 205, 373, 417), [chip, sheet], phone, { vertical: true })).toEqual([
      0,
      324 - 8 - 417,
    ]);
  });
});

describe("gridValueLines: an ERDDAP cell in the package's words", () => {
  const base = {
    units: "°C",
    step: { day: "2024-07-16" },
    kind: "month" as const,
    depth: null,
    sliced: { kind: "view" as const, stride: 3, cells: 30000 },
    loading: false,
  };
  const cell = { lon: -120.25, lat: 34.125, weight: 1, value: 18.234 };
  it("the value with its unit, the month, the centre (cellWords)", () => {
    const w = cellWords({ cell, units: "°C", when: "Jul 2024" });
    expect(gridValueLines({ ...base, cell })).toEqual({
      lines: [w.value, "in Jul 2024", w.where],
      has: true,
    });
    expect(w.value).toBe("18.23 °C");
  });
  it("a daily layer says the day; a level of a depth axis, the depth", () => {
    const r = gridValueLines({ ...base, cell, kind: "day", depth: 47 });
    expect(r.lines[1]).toBe("on 16 Jul 2024 · at 47 m depth");
  });
  it("a slice per place adds the share of the cell inside it; a slice of the view does not", () => {
    const places = { kind: "places" as const, names: ["Channel Islands"], inView: 1, skipped: 0 };
    const r = gridValueLines({ ...base, cell: { ...cell, weight: 0.62 }, sliced: places });
    expect(r.lines.at(-1)).toBe("62 % of this cell is inside the place");
    expect(gridValueLines({ ...base, cell }).lines.join(" ")).not.toMatch(/inside the place/);
  });
  it("a cell with no value at this step: the package's words, and no value", () => {
    const r = gridValueLines({ ...base, cell: { ...cell, value: null } });
    expect(r).toMatchObject({ has: false });
    expect(r.lines[0]).toBe("no data at this step");
  });
  it("outside what was sliced: one short phrase", () => {
    expect(gridValueLines({ ...base, cell: null })).toEqual({
      lines: ["Outside the cells sliced"],
      has: false,
    });
  });
  it("while the slice loads: says so", () => {
    expect(gridValueLines({ ...base, cell: null, loading: true }).lines).toEqual([
      "The slice is still loading",
    ]);
  });
  it("the view held for its stride: not drawn at this zoom, whatever cell", () => {
    expect(gridValueLines({ ...base, cell, sliced: { kind: "held", stride: 59 } })).toEqual({
      lines: ["Not drawn at this zoom"],
      has: false,
    });
  });
});

describe("tileValueLines: Copernicus Marine's value in tileCellLines' words", () => {
  const o = { units: "°C", month: "2020-07", level: "at 47.37 m depth" };
  const value = { value: 15.6123, units: "degrees_C", lat: 34.083, lon: -120.417 };
  it("the value, the month and depth, the centre, the source", () => {
    expect(tileValueLines({ ...o, value })).toEqual({
      lines: tileCellLines({ ...o, value }),
      has: true,
    });
    expect(tileValueLines({ ...o, value }).lines[1]).toBe("in Jul 2020 · at 47.37 m depth");
  });
  it("no value there (land): no value", () => {
    expect(tileValueLines({ ...o, value: null })).toMatchObject({ has: false });
  });
  it("the server did not answer: no value, and it says so", () => {
    const r = tileValueLines({ ...o, value, failed: true });
    expect(r.has).toBe(false);
    expect(r.lines[0]).toBe("Copernicus Marine did not answer");
  });
});
