// the selection half of the place picker: one test per rule. Two homes since 0.14.0: the picker's own rules (toggle,
// Choose all under a cap, the footer's words) are `@oceanmetrics/places-ui`'s, held here to what the Atlas's
// `src/lib/placePicker/selection.ts` said; the rules of a boundary's subset in a link (`ovp=` / `ovx=`) are this
// app's, `src/places/pickerSubset.ts`.
import { describe, expect, it } from "vitest";
import { canChoose, chosenWords, setMany, toggleId } from "@oceanmetrics/places-ui";
import {
  chosenOf,
  countWords,
  selectedFrom,
  subsetCount,
  subsetFor,
  subsetOfKnown,
  tooManyWords,
} from "../../src/places/pickerSubset";

const ALL = ["A", "B", "C", "D", "E"];

describe("toggleId", () => {
  it("adds a place that is not chosen and drops one that is, without touching the input", () => {
    const before = new Set(["A"]);
    expect([...toggleId(before, "B")]).toEqual(["A", "B"]);
    expect([...toggleId(before, "A")]).toEqual([]);
    expect([...before]).toEqual(["A"]);
  });
});

describe("setMany", () => {
  it("chooses or drops every one of the ids given", () => {
    expect([...setMany(new Set(["A"]), ["B", "C"], true).next]).toEqual(["A", "B", "C"]);
    expect([...setMany(new Set(["A", "B", "C"]), ["A", "C", "Z"], false).next]).toEqual(["B"]);
  });

  it("with a cap, adds in the order given until the selection is full, and counts what did not fit", () => {
    expect(setMany(new Set(["A"]), ["B", "C", "D"], true, 3)).toEqual({
      next: new Set(["A", "B", "C"]),
      notFit: 1,
    });
    // a place already chosen does not use room twice
    expect([...setMany(new Set(["A", "B"]), ["A", "B", "C"], true, 3).next]).toEqual([
      "A",
      "B",
      "C",
    ]);
    expect(setMany(new Set(["A", "B"]), ["C"], true, 2)).toEqual({
      next: new Set(["A", "B"]),
      notFit: 1,
    });
  });
});

describe("canChoose", () => {
  it("a chosen place can always be dropped; another needs room under the cap", () => {
    const sel = new Set(["A", "B"]);
    expect(canChoose(sel, "A", 2)).toBe(true);
    expect(canChoose(sel, "C", 2)).toBe(false);
    expect(canChoose(sel, "C", 3)).toBe(true);
    expect(canChoose(sel, "C")).toBe(true);
  });
});

describe("subsetFor", () => {
  it("every place is 'all' and no place is 'none'", () => {
    expect(subsetFor(new Set(ALL), ALL)).toEqual({ mode: "all" });
    expect(subsetFor(new Set(), ALL)).toEqual({ mode: "none" });
  });

  it("a few of many is 'only these', sorted", () => {
    expect(subsetFor(new Set(["D", "B"]), ALL)).toEqual({ mode: "only", ids: ["B", "D"] });
  });

  it("most of many is 'all but these': the shorter list is the one written", () => {
    expect(subsetFor(new Set(["A", "B", "C", "E"]), ALL)).toEqual({ mode: "except", ids: ["D"] });
  });

  it("a tie is 'only'", () => {
    expect(subsetFor(new Set(["A", "B"]), ["A", "B", "C", "D"])).toEqual({
      mode: "only",
      ids: ["A", "B"],
    });
  });

  it("an id the collection does not hold is ignored", () => {
    expect(subsetFor(new Set(["A", "ZZ"]), ALL)).toEqual({ mode: "only", ids: ["A"] });
    expect(subsetFor(new Set(["ZZ"]), ALL)).toEqual({ mode: "none" });
  });

  it("is 'too-many' when even the shorter list is longer than a link carries", () => {
    const all = Array.from({ length: 1000 }, (_, i) => `P:${i}`);
    expect(subsetFor(new Set(all.slice(0, 300)), all, 100)).toEqual({ mode: "too-many", n: 300 });
    expect(subsetFor(new Set(all.slice(0, 950)), all, 100)).toEqual({
      mode: "except",
      ids: all.slice(950).sort(),
    });
    expect(subsetFor(new Set(all.slice(0, 100)), all, 100).mode).toBe("only");
  });
});

describe("subsetOfKnown", () => {
  it("without the collection's list a choice can only be 'only these'", () => {
    expect(subsetOfKnown(new Set())).toEqual({ mode: "none" });
    expect(subsetOfKnown(new Set(["B", "A"]))).toEqual({ mode: "only", ids: ["A", "B"] });
    expect(subsetOfKnown(new Set(["A", "B", "C"]), 2)).toEqual({ mode: "too-many", n: 3 });
  });
});

describe("chosenOf: a listed collection's places the selection chooses", () => {
  it("the places held by id, in the list's order; an id of another collection is not one of them", () => {
    expect([...chosenOf(ALL, new Set(["C", "A", "ZZ"]), false)]).toEqual(["A", "C"]);
    expect([...chosenOf(ALL, new Set(), false)]).toEqual([]);
  });

  it("a collection chosen whole (`coll:<slug>`) is every one of its places, so Draw draws all of it", () => {
    const whole = chosenOf(ALL, new Set(["coll:s"]), true);
    expect([...whole]).toEqual(ALL);
    expect(subsetFor(whole, ALL)).toEqual({ mode: "all" });
  });
});

describe("selectedFrom", () => {
  it("no subset is every place", () => {
    expect([...selectedFrom(null, ALL)]).toEqual(ALL);
    expect([...selectedFrom(undefined, ALL)]).toEqual(ALL);
  });

  it("'only' is those of the collection, 'except' is the rest", () => {
    expect([...selectedFrom({ mode: "only", ids: ["B", "ZZ"] }, ALL)]).toEqual(["B"]);
    expect([...selectedFrom({ mode: "except", ids: ["B", "ZZ"] }, ALL)]).toEqual([
      "A",
      "C",
      "D",
      "E",
    ]);
  });

  it("subsetFor and selectedFrom undo each other", () => {
    for (const chosen of [["A"], ["A", "B", "C", "D"], ["B", "E"]]) {
      const s = subsetFor(new Set(chosen), ALL);
      if (s.mode !== "only" && s.mode !== "except") throw new Error("expected a subset");
      expect([...selectedFrom(s, ALL)].sort()).toEqual(chosen);
    }
  });
});

describe("subsetCount and countWords: what a layer's row says", () => {
  it("without a subset the row says the collection's number of places", () => {
    expect(subsetCount(null, 18)).toBe(18);
    expect(countWords(null, 18)).toBe("18");
    expect(countWords(null, 13_061)).toBe("13,061");
    expect(countWords(undefined, null)).toBe("");
  });

  it("'only these' says n of N", () => {
    const s = { mode: "only" as const, ids: ["A", "B", "C"] };
    expect(subsetCount(s, 18)).toBe(3);
    expect(countWords(s, 18)).toBe("3 of 18");
  });

  it("'all but these' says N less those, of N", () => {
    const s = { mode: "except" as const, ids: ["A", "B"] };
    expect(subsetCount(s, 13_061)).toBe(13_059);
    expect(countWords(s, 13_061)).toBe("13,059 of 13,061");
  });

  it("the count never leaves 0..N (a link naming more places than the collection holds)", () => {
    expect(subsetCount({ mode: "only", ids: ["A", "B", "C"] }, 2)).toBe(2);
    expect(subsetCount({ mode: "except", ids: ["A", "B", "C"] }, 2)).toBe(0);
  });

  it("without a total the row says what it can", () => {
    expect(countWords({ mode: "only", ids: ["A"] }, null)).toBe("1 place");
    expect(countWords({ mode: "only", ids: ["A", "B"] }, null)).toBe("2 places");
    expect(countWords({ mode: "except", ids: ["A", "B"] }, null)).toBe("all but 2");
  });
});

describe("chosenWords: the picker's footer", () => {
  it("says how many of the collection are chosen", () => {
    expect(chosenWords(3, 18)).toBe("3 of 18 places chosen");
    expect(chosenWords(0, 18)).toBe("No place chosen of 18");
    expect(chosenWords(18, 18)).toBe("All 18 places chosen");
    expect(chosenWords(1, 1)).toBe("The 1 place chosen");
  });

  it("without the collection's size it only counts", () => {
    expect(chosenWords(0, null)).toBe("No place chosen");
    expect(chosenWords(1, null)).toBe("1 place chosen");
    expect(chosenWords(2, null)).toBe("2 places chosen");
  });
});

describe("tooManyWords", () => {
  it("names the limit", () => {
    expect(tooManyWords(100)).toContain("at most 100 single places");
  });
});
