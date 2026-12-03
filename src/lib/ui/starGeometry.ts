// The geometry of a row of rating stars (the Expert review block of `sdm:reviews`), drawn by hand as SVG like
// the app's other small charts. Pure: numbers in, a path and boxes out, so a test can assert the drawing.
//
// A row is `count` square cells of side `size`, left to right. Each star is drawn twice by the component: its
// outline (empty), and its solid shape clipped to the left `fill` share of its cell (full, part or none), so a
// mean of 3.5 is three solid stars, a half one and an empty one, and the shape, not a colour, carries the value.

const round = (v: number): number => Math.round(v * 100) / 100;

/** a five-pointed star centred in a square of side `size`, its first point straight up; `inset` keeps the
 * outline's stroke inside the cell. */
export function starPath(size: number, inset = 1): string {
  const c = size / 2;
  const outer = Math.max(0, c - inset);
  // the inner radius of a regular pentagram, as a share of the outer one
  const inner = outer * 0.382;
  // the star's own box is not centred on its circle (the points reach further up than down): shift it down
  const cy = c + (outer - outer * Math.cos(Math.PI / 5)) / 2;
  const pts = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${round(c + r * Math.cos(a))},${round(cy + r * Math.sin(a))}`;
  });
  return `M${pts.join("L")}Z`;
}

export interface StarCell {
  /** the left edge of the star's cell. */
  x: number;
  /** the width of the solid part, from the cell's left edge: 0 (empty) to `size` (full). */
  solid: number;
}

/** the cells of a row of stars: one per entry of `fills` (each 0 to 1; anything else is clamped). */
export function starCells(fills: readonly number[], size: number): StarCell[] {
  return fills.map((f, i) => ({
    x: i * size,
    solid: round(size * (Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0)),
  }));
}
