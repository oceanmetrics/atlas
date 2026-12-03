// The geometry of a row of rating stars (src/lib/ui/starGeometry.ts), drawn by hand for the Expert review
// block: the value is in the SHAPE (a solid star, a part of one, an outline), so the shape is what is asserted.
import { describe, expect, it } from "vitest";
import { starFills } from "../../src/lib/sdm/reviews";
import { starCells, starPath } from "../../src/lib/ui/starGeometry";

const points = (d: string): [number, number][] =>
  d
    .replace(/^M|Z$/g, "")
    .split("L")
    .map((p) => p.split(",").map(Number) as [number, number]);

describe("a star", () => {
  it("is a closed path of ten points, five out and five in, that stays inside its cell", () => {
    const d = starPath(14);
    expect(d).toMatch(/^M[^M]+Z$/);
    const pts = points(d);
    expect(pts).toHaveLength(10);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(14);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(14);
    }
    const r = (p: [number, number]) =>
      Math.hypot(p[0] - 7, p[1] - pts.reduce((a, q) => a + q[1], 0) / 10);
    // the outer points are further from the middle than the inner ones
    expect(Math.min(r(pts[0]), r(pts[2]), r(pts[4]))).toBeGreaterThan(
      Math.max(r(pts[1]), r(pts[3])),
    );
  });

  it("points straight up and is symmetric about its vertical axis", () => {
    const pts = points(starPath(20));
    expect(pts[0][0]).toBe(10);
    expect(pts[0][1]).toBeLessThan(pts[5][1]);
    expect(pts[1][0] + pts[9][0]).toBeCloseTo(20, 1);
    expect(pts[2][1]).toBeCloseTo(pts[8][1], 1);
  });
});

describe("a row of stars", () => {
  it("is one cell per star, left to right, each solid for the share of it the value fills", () => {
    expect(starCells(starFills(3.5), 14)).toEqual([
      { x: 0, solid: 14 },
      { x: 14, solid: 14 },
      { x: 28, solid: 14 },
      { x: 42, solid: 7 },
      { x: 56, solid: 0 },
    ]);
  });

  it("a whole value has no part star; no value is five outlines", () => {
    expect(starCells(starFills(4), 10).map((c) => c.solid)).toEqual([10, 10, 10, 10, 0]);
    expect(starCells(starFills(null), 10).map((c) => c.solid)).toEqual([0, 0, 0, 0, 0]);
  });

  it("a share outside 0 to 1 is clamped", () => {
    expect(starCells([2, -1, NaN], 10).map((c) => c.solid)).toEqual([10, 0, 0]);
  });
});
