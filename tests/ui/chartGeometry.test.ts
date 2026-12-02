// The pure geometry under the hand-drawn charts (src/lib/ui/chartGeometry.ts: the profile line and bars;
// src/lib/ui/curveGeometry.ts: the response curve with its interval band and training-density strip, the ROC
// curve and the importance bars, drawn only by the lazy diagnostics panel). One
// rule per test: "no data is a gap, never a zero" is the one that must not regress.
import { describe, expect, it } from "vitest";
import {
  bandCenters,
  bandPath,
  linePath,
  linearScale,
  niceTicks,
  ordinalChartGeometry,
  plotBottom,
  plotLeft,
  plotRight,
  plotTop,
  type ChartBox,
} from "../../src/lib/ui/chartGeometry";
import {
  curveGeometry,
  curveYDomain,
  importanceRows,
  rocGeometry,
} from "../../src/lib/ui/curveGeometry";

const BOX: ChartBox = { width: 120, height: 110, left: 20, right: 0, top: 10, bottom: 0 };

describe("scales and ticks", () => {
  it("the plot area is the box minus its margins", () => {
    expect([plotLeft(BOX), plotRight(BOX), plotTop(BOX), plotBottom(BOX)]).toEqual([
      20, 120, 10, 110,
    ]);
  });

  it("linearScale maps the domain onto the range; a flat domain maps to the middle", () => {
    const s = linearScale([0, 10], [100, 200]);
    expect([s(0), s(5), s(10)]).toEqual([100, 150, 200]);
    expect(linearScale([3, 3], [0, 10])(3)).toBe(5);
  });

  it("niceTicks steps by 1, 2 or 5 times a power of ten, inside the range", () => {
    expect(niceTicks(0, 1)).toEqual([0, 0.5, 1]);
    expect(niceTicks(0, 100)).toEqual([0, 50, 100]);
    expect(niceTicks(0, 0.3, 3)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(niceTicks(47, 310)).toEqual([100, 200, 300]);
    expect(niceTicks(5, 5)).toEqual([5]);
    expect(niceTicks(10, 0)).toEqual(niceTicks(0, 10));
    expect(niceTicks(NaN, 1)).toEqual([]);
  });

  it("bandCenters splits a span into equal bands", () => {
    expect(bandCenters(4, 20, 120)).toEqual({ centers: [32.5, 57.5, 82.5, 107.5], band: 25 });
    expect(bandCenters(0, 0, 10)).toEqual({ centers: [], band: 0 });
  });
});

describe("paths", () => {
  it("linePath joins the points and BREAKS at a missing one (a gap, not a line through zero)", () => {
    expect(linePath([[0, 0], [10, 5], null, [30, 5], [40, 0]])).toBe("M0,0L10,5M30,5L40,0");
    expect(linePath([null, [1, 2]])).toBe("M1,2");
    expect(linePath([])).toBe("");
  });

  it("bandPath closes each run of points that have both bounds", () => {
    expect(bandPath([0, 10, 20], [8, 8, 8], [2, 2, 2])).toBe("M0,2L10,2L20,2L20,8L10,8L0,8Z");
    // the middle point has no interval: two runs of one point each, nothing to fill
    expect(bandPath([0, 10, 20], [8, null, 8], [2, 2, 2])).toBe("");
    expect(bandPath([0, 10, 20, 30], [8, 8, null, 8], [2, 2, 2, 2])).toBe("M0,2L10,2L10,8L0,8Z");
  });
});

describe("ordinalChartGeometry: the profile's line and bars", () => {
  const g = ordinalChartGeometry([0, 0.5, null, 1], [0, 1], BOX, 0.25);

  it("one mark per value at its band's centre, the value on the y scale", () => {
    expect(g.marks).toEqual([
      { x: 32.5, y: 110 },
      { x: 57.5, y: 60 },
      { x: 82.5, y: null },
      { x: 107.5, y: 10 },
    ]);
    expect(g.band).toBe(25);
    expect(g.baseline).toBe(110);
    expect(g.reference).toBe(85);
  });

  it("NO DATA IS NOT ZERO: the line breaks and the bar is missing", () => {
    expect(g.path).toBe("M32.5,110L57.5,60M107.5,10");
    expect(g.bars[2]).toBeNull();
    expect(g.bars[0]).toMatchObject({ height: 0 });
    expect(g.bars[1]).toEqual({ x: 57.5 - 8.75, y: 60, width: 17.5, height: 50 });
  });

  it("a domain that spans zero hangs negative bars below the zero line", () => {
    const n = ordinalChartGeometry([-1, 1], [-1, 1], BOX);
    expect(n.baseline).toBe(60);
    expect(n.bars[0]).toMatchObject({ y: 60, height: 50 });
    expect(n.bars[1]).toMatchObject({ y: 10, height: 50 });
    expect(n.reference).toBeNull();
  });
});

describe("curveGeometry: a response curve", () => {
  const numeric = {
    categorical: false,
    x: [0, 50, 100],
    y: [0.2, 0.8, null],
    lower: [0.1, 0.6, null],
    upper: [0.3, 1, null],
    density: [1, 4, 0],
  };

  it("a response within 0-1 is drawn on a 0-1 axis; anything else on round bounds that hold it", () => {
    expect(curveYDomain(numeric)).toEqual([0, 1]);
    expect(curveYDomain({ categorical: false, x: [0, 1], y: [-0.4, 2.3] })).toEqual([-1, 3]);
    expect(curveYDomain({ categorical: false, x: [0], y: [null] })).toEqual([0, 1]);
  });

  it("x is linear over the curve's own range; the line stops where the response is missing", () => {
    const g = curveGeometry(numeric, BOX);
    expect([g.xOf(0), g.xOf(50), g.xOf(100)]).toEqual([20, 70, 120]);
    expect(g.yOf(1)).toBe(10);
    expect(g.path).toBe("M20,90L70,30");
    expect(g.band).toBe("M20,80L70,10L70,50L20,100Z");
    expect(g.points).toEqual([]);
  });

  it("the density strip covers the axis, each cell as strong as its share of the densest", () => {
    const g = curveGeometry(numeric, BOX);
    expect(g.strip).toEqual([
      { x: 20, width: 25, opacity: 0.25 },
      { x: 45, width: 50, opacity: 1 },
      { x: 95, width: 25, opacity: 0 },
    ]);
    expect(curveGeometry({ ...numeric, density: undefined }, BOX).strip).toEqual([]);
  });

  it("a categorical curve is points with whiskers, one band per label, and no line", () => {
    const g = curveGeometry(
      {
        categorical: true,
        x: ["mud", "rock"],
        y: [0.5, null],
        lower: [0.25, null],
        upper: [0.75, null],
      },
      BOX,
    );
    expect(g.path).toBe("");
    expect(g.xTicks).toEqual([
      { label: "mud", x: 45 },
      { label: "rock", x: 95 },
    ]);
    expect(g.points).toEqual([{ x: 45, y: 60, lower: 85, upper: 35 }]);
    expect(g.xOf(1)).toBe(95);
  });
});

describe("rocGeometry and importanceRows", () => {
  it("the ROC curve runs from the bottom-left to the top-right, whatever order it is given in", () => {
    const g = rocGeometry({ fpr: [1, 0, 0.5], tpr: [1, 0, 0.8] }, BOX);
    expect(g.path).toBe("M20,110L70,30L120,10");
    expect(g.diagonal).toBe("M20,110L120,10");
  });

  it("importance bars are sorted, as a share of the largest value plus its spread", () => {
    const rows = importanceRows([
      { predictor: "sst", value: 0.2 },
      { predictor: "depth", value: 0.4, sd: 0.1 },
      { predictor: "sal", value: 0.2 },
    ]);
    expect(rows.map((r) => r.predictor)).toEqual(["depth", "sst", "sal"]);
    expect(rows[0].share).toBeCloseTo(0.8, 12);
    expect(rows[0].whisker!.from).toBeCloseTo(0.6, 12);
    expect(rows[0].whisker!.to).toBeCloseTo(1, 12);
    expect(rows[1]).toMatchObject({ share: 0.4, whisker: null });
    expect(importanceRows([])).toEqual([]);
    expect(importanceRows([{ predictor: "x", value: 0 }])[0].share).toBe(0);
  });
});
