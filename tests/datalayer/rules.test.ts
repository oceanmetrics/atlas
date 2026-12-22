// the data layer's pure rules (0.20.0, src/lib/datalayer/rules.ts and split.ts): which places a grid is sliced for,
// the view's box and its stride, the sliced line, the host note, the compare choices by width, when the view slices
// again, the swipe's range, and the side-by-side split
import { describe, expect, it } from "vitest";
import {
  boxesMeet,
  compareChoices,
  compareDrawn,
  hostNote,
  MAX_SLICE_PLACES,
  MAX_VIEW_STRIDE,
  viewHeld,
  sideBySideNote,
  slicedLine,
  slicePlaces,
  strided,
  strideUrl,
  swipeIn,
  swipeRange,
  viewBox,
  viewNeedsSlice,
  viewPolygons,
  viewStride,
  type Box,
  type SliceCandidate,
} from "../../src/lib/datalayer/rules";
import { splitStage } from "../../src/lib/datalayer/split";
import { griddapUrl } from "@oceanmetrics/engine";

const cand = (id: string, bbox: Box | null, listed = false): SliceCandidate => ({
  id,
  name: id,
  bbox,
  listed,
});
const CALIFORNIA: Box = [-125, 30, -115, 40];

describe("boxesMeet", () => {
  it("overlap, touch and apart", () => {
    expect(boxesMeet([-120, 33, -119, 34], CALIFORNIA)).toBe(true);
    expect(boxesMeet([-115, 40, -110, 45], CALIFORNIA)).toBe(true);
    expect(boxesMeet([0, 0, 10, 10], CALIFORNIA)).toBe(false);
  });
  it("across the antimeridian, a box east of 180 meets one written west of -180", () => {
    expect(boxesMeet([175, -20, 185, -10], [-178, -15, -170, -12])).toBe(true);
  });
});

describe("slicePlaces", () => {
  it("places listed in the link come first, then the boundaries' places in view; a place out of view is left", () => {
    const r = slicePlaces(
      [
        cand("a", [-120, 33, -119, 34]),
        cand("far", [10, 10, 11, 11]),
        cand("pin", [100, 0, 101, 1], true),
      ],
      CALIFORNIA,
    );
    expect(r.chosen.map((c) => c.id)).toEqual(["pin", "a"]);
    expect(r.inView).toBe(2);
  });
  it("a place twice is sliced once; a place without a box only when listed", () => {
    const r = slicePlaces(
      [
        cand("a", CALIFORNIA),
        cand("a", CALIFORNIA),
        cand("nobox", null),
        cand("nobox2", null, true),
      ],
      CALIFORNIA,
    );
    expect(r.chosen.map((c) => c.id)).toEqual(["nobox2", "a"]);
  });
  it(`at most ${MAX_SLICE_PLACES}, and the count says how many were in view`, () => {
    const many = Array.from({ length: 20 }, (_, i) => cand(`p${i}`, CALIFORNIA));
    const r = slicePlaces(many, CALIFORNIA);
    expect(r.chosen).toHaveLength(MAX_SLICE_PLACES);
    expect(r.inView).toBe(20);
  });
});

describe("viewBox and viewPolygons", () => {
  it("latitudes held to ±85, a longitude west of -180 brought back", () => {
    expect(viewBox({ west: -200, south: -89, east: -160, north: 89 })).toEqual([160, -85, 200, 85]);
  });
  it("a view 360° wide or more is the world", () => {
    expect(viewBox({ west: -300, south: -10, east: 300, north: 10 })).toEqual([-180, -10, 180, 10]);
  });
  it("a box across 180 is two polygons, one on each side", () => {
    expect(viewPolygons([160, -10, 200, 10])).toEqual([
      [160, -10, 180, 10],
      [-180, -10, -160, 10],
    ]);
    expect(viewPolygons(CALIFORNIA)).toEqual([CALIFORNIA]);
  });
});

describe("viewStride, strided and strideUrl", () => {
  it("no stride under the cap; above it, the square root of the excess, rounded up", () => {
    expect(viewStride(40_000)).toBe(1);
    expect(viewStride(40_001)).toBe(2);
    expect(viewStride(360_000)).toBe(3);
    expect(viewStride(1_000_000, 10_000)).toBe(10);
  });
  it("strided keeps every kth value from the first, as ERDDAP's start:k:stop does", () => {
    expect(strided([0, 1, 2, 3, 4, 5, 6], 3)).toEqual([0, 3, 6]);
    expect(strided([0, 1, 2], 1)).toEqual([0, 1, 2]);
  });
  it("strideUrl rewrites the lat and lon constraints of the engine's own URL, never the time, and nothing at stride 1", () => {
    // regression (0.20.0 browser check): the rule once looked for `%3A1%3A`, the engine writes `:1:`, so a zoomed-out
    // view of MUR asked ERDDAP for 46 million cells and hung the page
    const u = griddapUrl({
      base: "https://e.example/erddap",
      datasetId: "x",
      variable: "sst",
      time: ["last", "last"],
      lat: [30, 40.5],
      lon: [-125, -115],
      format: "csvp",
    } as never);
    expect(strideUrl(u, 4)).toBe(
      u.replace("(40.5):1:(30)", "(40.5):4:(30)").replace("(-125):1:(-115)", "(-125):4:(-115)"),
    );
    expect(strideUrl(u, 4)).toContain("%5B(last):1:(last)%5D");
    expect(strideUrl(u, 1)).toBe(u);
  });
  it("strideUrl reads an encoded colon too", () => {
    expect(strideUrl("q?v%5B(1)%3A1%3A(2)%5D", 3)).toBe("q?v%5B(1)%3A3%3A(2)%5D");
  });
});

describe("slicedLine", () => {
  it("one place, by name", () => {
    expect(slicedLine({ kind: "places", names: ["Channel Islands"], inView: 1, skipped: 0 })).toBe(
      "Sliced for Channel Islands, each cut to its own boundary.",
    );
  });
  it("some of the places in view, and some too large", () => {
    expect(slicedLine({ kind: "places", names: ["a", "b"], inView: 5, skipped: 1 })).toBe(
      "Sliced for 2 places, each cut to its own boundary (2 of the 5 drawn here; zoom in for the rest). One place is too large to slice at this grid.",
    );
    expect(slicedLine({ kind: "places", names: ["a", "b"], inView: 2, skipped: 3 })).toBe(
      "Sliced for 2 places, each cut to its own boundary. 3 places are too large to slice at this grid.",
    );
  });
  it("the view, strided or not", () => {
    expect(slicedLine({ kind: "view", stride: 3, cells: 35991 })).toBe(
      "Sliced for the view: every 3rd cell of the grid, 35,991 cells. Zoom in for the full grid.",
    );
    expect(slicedLine({ kind: "view", stride: 12, cells: 100 })).toContain("every 12th cell");
    expect(slicedLine({ kind: "view", stride: 1, cells: 1200 })).toBe(
      "Sliced for the view at the grid's own resolution, 1,200 cells.",
    );
  });
});

describe("hostNote", () => {
  it("another host: Ocean Metrics does not host it, and its licence follows", () => {
    expect(hostNote("coastwatch.pfeg.noaa.gov", "  Public\n domain ")).toBe(
      "Read in your browser from coastwatch.pfeg.noaa.gov. Ocean Metrics does not host this data; its terms are its provider's. Licence: Public domain",
    );
  });
  it("our own host says nothing of hosting", () => {
    expect(hostNote("erddap.oceanmetrics.io")).toBe(
      "Read in your browser from erddap.oceanmetrics.io.",
    );
  });
  it("a long licence is cut at 280 characters", () => {
    const note = hostNote("x.example", "a".repeat(400));
    expect(note.endsWith(`${"a".repeat(279)}…`)).toBe(true);
  });
});

describe("compare by width", () => {
  it("side by side is offered from 900 px; below it, only Off and Swipe, and a note says why", () => {
    expect(compareChoices(1440).map((c) => c.value)).toEqual(["", "swipe", "side"]);
    expect(compareChoices(899).map((c) => c.value)).toEqual(["", "swipe"]);
    expect(sideBySideNote(1440)).toBeNull();
    expect(sideBySideNote(390)).toBe(
      "Side by side needs a window at least 900 px wide; the swipe works at any width.",
    );
  });
  it("a link asking side by side on a narrow window draws the swipe", () => {
    expect(compareDrawn("side", 390)).toBe("swipe");
    expect(compareDrawn("side", 1440)).toBe("side");
    expect(compareDrawn(undefined, 1440)).toBe("");
  });
});

describe("viewNeedsSlice", () => {
  it("the first view, and a view that leaves the sliced box", () => {
    expect(viewNeedsSlice(null, CALIFORNIA)).toBe(true);
    expect(viewNeedsSlice({ box: CALIFORNIA, stride: 1 }, [-126, 31, -116, 39])).toBe(true);
  });
  it("inside the box: again only when it was strided and the view is under half its area", () => {
    const inner: Box = [-121, 34, -118, 37];
    expect(viewNeedsSlice({ box: CALIFORNIA, stride: 1 }, inner)).toBe(false);
    expect(viewNeedsSlice({ box: CALIFORNIA, stride: 3 }, inner)).toBe(true);
    expect(viewNeedsSlice({ box: CALIFORNIA, stride: 3 }, [-124, 31, -116, 39])).toBe(false);
  });
});

describe("swipeRange and swipeIn", () => {
  it("the open part of the map, 2 % in from each edge", () => {
    expect(swipeRange({ left: 0, right: 0 }, 1000)).toEqual([0.02, 0.98]);
    const [lo, hi] = swipeRange({ left: 400, right: 0 }, 1000);
    expect(lo).toBeCloseTo(0.42);
    expect(hi).toBeCloseTo(0.98);
  });
  it("a panel wider than the map still leaves a strip", () => {
    const [lo, hi] = swipeRange({ left: 2000, right: 0 }, 1000);
    expect(lo).toBeCloseTo(0.92);
    expect(hi).toBeCloseTo(0.98);
  });
  it("no width yet: the whole map", () => {
    expect(swipeRange({ left: 400, right: 0 }, 0)).toEqual([0.02, 0.98]);
  });
  it("no swipe asked: the middle of the range; one asked: held inside it", () => {
    expect(swipeIn(undefined, [0.4, 1])).toBeCloseTo(0.7);
    expect(swipeIn(0.1, [0.4, 1])).toBe(0.4);
    expect(swipeIn(0.6, [0.4, 1])).toBe(0.6);
  });
});

describe("splitStage", () => {
  it("the open part halved; the Atlas's map pads the panel on its side, the data layer's map the chrome on its own", () => {
    expect(splitStage({ top: 0, right: 0, bottom: 0, left: 472 }, 1440)).toEqual({
      split: 956,
      main: { top: 0, right: 0, bottom: 0, left: 472 },
      side: { top: 0, right: 0, bottom: 0, left: 0 },
    });
  });
  it("a right-docked panel: the data layer's map pads it", () => {
    const r = splitStage({ top: 10, right: 400, bottom: 0, left: 0 }, 1400);
    expect(r.split).toBe(500);
    expect(r.main).toEqual({ top: 10, right: 0, bottom: 0, left: 0 });
    expect(r.side).toEqual({ top: 10, right: 400, bottom: 0, left: 0 });
  });
  it("no open part: the split at the panel's edge", () => {
    expect(splitStage({ top: 0, right: 0, bottom: 0, left: 900 }, 800).split).toBe(900);
  });
});

describe("viewHeld: the view is not sliced on its own past the measured stride", () => {
  it("35 is the line (MUR monthly: every 35th cell in 4.1 s, every 38th in 5.1 to 5.3 s)", () => {
    expect(MAX_VIEW_STRIDE).toBe(35);
    expect(viewHeld(35)).toBe(false);
    expect(viewHeld(36)).toBe(true);
    expect(viewHeld(1)).toBe(false);
  });
  it("Slice anyway slices it at any stride", () => {
    expect(viewHeld(107, true)).toBe(false);
  });
  it("the legend says why in one sentence and what to do", () => {
    expect(slicedLine({ kind: "held", stride: 51 })).toBe(
      "This grid is too fine to slice for the whole view in a few seconds (it would take every 51st cell). Zoom in or draw places to see it.",
    );
  });
});
