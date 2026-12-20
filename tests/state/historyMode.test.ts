import { describe, expect, it } from "vitest";
import { historyMode } from "../../src/lib/state/historyMode";
import { DEFAULT_SEL } from "../../src/lib/state/types";

describe("historyMode (ATL-07): Back returns to the previous collection or place", () => {
  it("a new collection pushes", () => {
    expect(historyMode({ ...DEFAULT_SEL, c: "a" }, { c: "b" })).toBe("push");
    expect(historyMode(DEFAULT_SEL, { collection: "x" })).toBe("push");
  });
  it("adding or removing a place pushes", () => {
    expect(historyMode(DEFAULT_SEL, { pl: "g1.abc" })).toBe("push");
    expect(historyMode({ ...DEFAULT_SEL, pl: "g1.abc" }, { pl: undefined })).toBe("push");
  });
  it("selecting a feature (sel: a place row, a cell, a zone) replaces: a click is not a step", () => {
    expect(historyMode(DEFAULT_SEL, { sel: "place:0" })).toBe("replace");
    expect(historyMode(DEFAULT_SEL, { sel: "cell:abc" })).toBe("replace");
    expect(historyMode({ ...DEFAULT_SEL, sel: "place:0" }, { sel: undefined })).toBe("replace");
  });
  it("adding a boundary collection (ov) or styling it (ovStyle) replaces", () => {
    expect(historyMode(DEFAULT_SEL, { ov: ["eez"] })).toBe("replace");
    expect(historyMode(DEFAULT_SEL, { ovStyle: "eez:c56b4e9" })).toBe("replace");
  });
  it("a patch that repeats the current value replaces", () => {
    expect(historyMode({ ...DEFAULT_SEL, c: "a" }, { c: "a" })).toBe("replace");
    expect(historyMode(DEFAULT_SEL, { pl: undefined })).toBe("replace");
  });
  it("continuous changes replace", () => {
    expect(historyMode(DEFAULT_SEL, { map: { lon: 1, lat: 2, zoom: 3 } })).toBe("replace");
    expect(historyMode(DEFAULT_SEL, { t: "2020", theme: "dark" })).toBe("replace");
  });
  it("one patch that changes a collection and a camera pushes once", () => {
    expect(historyMode(DEFAULT_SEL, { c: "b", map: { lon: 1, lat: 2, zoom: 3 } })).toBe("push");
  });
});
