import { describe, expect, it } from "vitest";
import { historyMode } from "../../src/lib/state/historyMode";
import { DEFAULT_SEL } from "../../src/lib/state/types";

describe("historyMode (ATL-07): Back returns to the previous collection or place", () => {
  it("a new collection pushes", () => {
    expect(historyMode({ ...DEFAULT_SEL, c: "a" }, { c: "b" })).toBe("push");
    expect(historyMode(DEFAULT_SEL, { collection: "x" })).toBe("push");
  });
  it("adding, removing or selecting a place pushes", () => {
    expect(historyMode(DEFAULT_SEL, { pl: "g1.abc" })).toBe("push");
    expect(historyMode({ ...DEFAULT_SEL, pl: "g1.abc" }, { pl: undefined })).toBe("push");
    expect(historyMode(DEFAULT_SEL, { sel: "place:0" })).toBe("push");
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
