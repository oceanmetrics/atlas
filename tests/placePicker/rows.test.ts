// the table half of the place picker: one test per rule. The rules were the Atlas's own (`src/lib/placePicker/rows.ts`
// until 0.13.0) and are `@oceanmetrics/places-ui`'s since 0.14.0; these tests hold the package to them.
import { describe, expect, it } from "vitest";
import {
  MIN_ROW_SPAN,
  PICK_PAGE_SIZE,
  areaWords,
  bulkWords,
  filterPickRows,
  fold,
  pageHolding,
  pageOf,
  pageWords,
  rowBounds,
  sortPickRows,
  unionBounds,
  type PickRow,
} from "@oceanmetrics/places-ui";

const row = (id: string, name: string, over: Partial<PickRow> = {}): PickRow => ({
  id,
  name,
  areaKm2: null,
  bbox: null,
  ...over,
});

const ROWS = [
  row("ONMS:FKNMS", "Florida Keys National Marine Sanctuary"),
  row("ONMS:CINMS", "Channel Islands National Marine Sanctuary"),
  row("ONMS:NMSAS", "American Samoa National Marine Sanctuary"),
  row("ONMS:PMNM", "Papahānaumokuākea National Marine Sanctuary"),
];

describe("fold", () => {
  it("lower-cases and drops accents, so a plain spelling finds an accented name", () => {
    expect(fold("Papahānaumokuākea")).toBe("papahanaumokuakea");
    expect(fold("ÉCRINS")).toBe("ecrins");
  });
});

describe("sortPickRows", () => {
  it("orders by name, case and accents ignored, and leaves the input as it was", () => {
    const before = ROWS.map((r) => r.id);
    expect(sortPickRows(ROWS).map((r) => r.id)).toEqual([
      "ONMS:NMSAS",
      "ONMS:CINMS",
      "ONMS:FKNMS",
      "ONMS:PMNM",
    ]);
    expect(ROWS.map((r) => r.id)).toEqual(before);
  });

  it("a nameless place sorts by its id, and equal names by id", () => {
    const out = sortPickRows([
      row("B:2", "Same"),
      row("z:9", ""),
      row("A:1", "Same"),
      row("a:0", ""),
    ]);
    expect(out.map((r) => r.id)).toEqual(["a:0", "A:1", "B:2", "z:9"]);
  });
});

describe("filterPickRows", () => {
  it("an empty box keeps every row, in order", () => {
    expect(filterPickRows(ROWS, "  ").map((r) => r.id)).toEqual(ROWS.map((r) => r.id));
  });

  it("every word must occur, in the name or in the id, in any order and any case", () => {
    expect(filterPickRows(ROWS, "keys florida").map((r) => r.id)).toEqual(["ONMS:FKNMS"]);
    expect(filterPickRows(ROWS, "cinms").map((r) => r.id)).toEqual(["ONMS:CINMS"]);
    expect(filterPickRows(ROWS, "islands onms:ci").map((r) => r.id)).toEqual(["ONMS:CINMS"]);
    expect(filterPickRows(ROWS, "florida samoa")).toEqual([]);
  });

  it("accents are ignored both ways", () => {
    expect(filterPickRows(ROWS, "papahanaumokuakea").map((r) => r.id)).toEqual(["ONMS:PMNM"]);
    expect(filterPickRows([row("X:1", "Reunion")], "réunion").map((r) => r.id)).toEqual(["X:1"]);
  });

  it("'chosen only' keeps the rows of the given ids, and the words still apply", () => {
    const only = new Set(["ONMS:FKNMS", "ONMS:NMSAS"]);
    expect(filterPickRows(ROWS, "", only).map((r) => r.id)).toEqual(["ONMS:FKNMS", "ONMS:NMSAS"]);
    expect(filterPickRows(ROWS, "samoa", only).map((r) => r.id)).toEqual(["ONMS:NMSAS"]);
    expect(filterPickRows(ROWS, "channel", only)).toEqual([]);
  });
});

describe("pageOf", () => {
  const many = Array.from({ length: 13_061 }, (_, i) => i);

  it("a large collection is shown a page at a time", () => {
    expect(PICK_PAGE_SIZE).toBe(100);
    const p = pageOf(many, 0);
    expect(p.rows).toHaveLength(100);
    expect(p).toMatchObject({ page: 0, pages: 131, from: 1, to: 100, total: 13_061 });
  });

  it("the last page holds the remainder", () => {
    const p = pageOf(many, 130);
    expect(p.rows).toHaveLength(61);
    expect(p).toMatchObject({ page: 130, from: 13_001, to: 13_061 });
  });

  it("a page beyond the end, below zero or not a number is clamped", () => {
    expect(pageOf(many, 999).page).toBe(130);
    expect(pageOf(many, -3).page).toBe(0);
    expect(pageOf(many, Number.NaN).page).toBe(0);
  });

  it("an empty list is one empty page", () => {
    expect(pageOf([], 4)).toEqual({ rows: [], page: 0, pages: 1, from: 0, to: 0, total: 0 });
  });
});

describe("pageWords", () => {
  it("says the range of a paged list, the count of a short one, and when nothing matches", () => {
    expect(pageWords(pageOf(Array.from({ length: 13_061 }), 1))).toBe("101 to 200 of 13,061");
    expect(pageWords(pageOf(Array.from({ length: 18 }), 0))).toBe("18 places");
    expect(pageWords(pageOf([1], 0))).toBe("1 place");
    expect(pageWords(pageOf([], 0))).toBe("No places match");
  });
});

describe("pageHolding", () => {
  it("finds the page of a row, and -1 for a row the list does not hold", () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ id: `P:${i}` }));
    expect(pageHolding(rows, "P:0")).toBe(0);
    expect(pageHolding(rows, "P:99")).toBe(0);
    expect(pageHolding(rows, "P:100")).toBe(1);
    expect(pageHolding(rows, "P:249")).toBe(2);
    expect(pageHolding(rows, "P:250")).toBe(-1);
  });
});

describe("unionBounds", () => {
  it("is the box of every bbox", () => {
    expect(
      unionBounds([{ bbox: [-121, 33, -119, 35] }, { bbox: [-83, 24, -80, 26] }, { bbox: null }]),
    ).toEqual([
      [-121, 24],
      [-80, 35],
    ]);
  });

  it("is null when no row has a bbox", () => {
    expect(unionBounds([{ bbox: null }])).toBeNull();
    expect(unionBounds([])).toBeNull();
  });

  it("frames places either side of the antimeridian together, east beyond 180", () => {
    // a monument indexed unwrapped (177..199) and a sanctuary east of it at -160
    expect(unionBounds([{ bbox: [177, 20, 199, 30] }, { bbox: [-160, 19, -155, 22] }])).toEqual([
      [177, 19],
      [205, 30],
    ]);
  });

  it("keeps the plain frame when it is the narrower one", () => {
    expect(unionBounds([{ bbox: [-10, 40, -5, 45] }, { bbox: [5, 41, 10, 46] }])).toEqual([
      [-10, 40],
      [10, 46],
    ]);
  });

  it("the narrower frame may start east of Greenwich and run past 180", () => {
    expect(
      unionBounds([
        { bbox: [-170, -80, -100, 10] },
        { bbox: [0, 0, 20, 20] },
        { bbox: [150, 5, 190, 88] },
      ]),
    ).toEqual([
      [0, -80],
      [260, 88],
    ]);
  });

  it("a box that wraps the globe is the whole world, never wider than 360 degrees", () => {
    expect(unionBounds([{ bbox: [-180, -89, 180, 89] }, { bbox: [10, 0, 20, 5] }])).toEqual([
      [-180, -85],
      [180, 85],
    ]);
  });

  it("regression: one place west of Greenwich stays in the plain frame (a float's last bit chose the other)", () => {
    expect(unionBounds([{ bbox: [-80.001, 25, -80, 25.001] }])).toEqual([
      [-80.001, 25],
      [-80, 25.001],
    ]);
  });

  it("a bbox with a value that is not a number is skipped", () => {
    expect(unionBounds([{ bbox: [0, 0, Number.NaN, 1] }, { bbox: [1, 1, 2, 2] }])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });
});

describe("rowBounds", () => {
  it("is the row's own box", () => {
    expect(rowBounds({ bbox: [-83, 24, -80, 26] })).toEqual([
      [-83, 24],
      [-80, 26],
    ]);
    expect(rowBounds({ bbox: null })).toBeNull();
  });

  it("a point-sized place is framed with its surroundings", () => {
    const b = rowBounds({ bbox: [-80.001, 25, -80, 25.001] })!;
    expect(b[1][0] - b[0][0]).toBeCloseTo(MIN_ROW_SPAN, 10);
    expect(b[1][1] - b[0][1]).toBeCloseTo(MIN_ROW_SPAN, 10);
    expect((b[0][0] + b[1][0]) / 2).toBeCloseTo(-80.0005, 10);
  });
});

describe("areaWords", () => {
  it("rounds a large area to a whole number, keeps a decimal for a small one, and says nothing without one", () => {
    expect(areaWords(11_764.4)).toBe("11,764 km²");
    expect(areaWords(57.23)).toBe("57.2 km²");
    expect(areaWords(null)).toBe("");
    expect(areaWords(Number.NaN)).toBe("");
  });

  it("a place too small to round to a tenth is '< 0.1 km²', never '0 km²'", () => {
    expect(areaWords(0.004)).toBe("< 0.1 km²");
    expect(areaWords(0.049)).toBe("< 0.1 km²");
    expect(areaWords(0.05)).toBe("0.1 km²");
    expect(areaWords(0)).toBe("0 km²"); // the index says zero
    expect(areaWords(-1)).toBe("");
  });
});

describe("bulkWords", () => {
  it("speaks of every place without a filter, and of the rows shown with one", () => {
    expect(bulkWords(18, 18)).toEqual({ all: "Choose all", none: "Choose none" });
    expect(bulkWords(1_204, 13_061)).toEqual({
      all: "Choose the 1,204 shown",
      none: "Drop the 1,204 shown",
    });
  });
});
