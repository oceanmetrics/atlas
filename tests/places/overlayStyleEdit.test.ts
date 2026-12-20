// What each gesture of the boundary style control does to a style (0.11.0, `places/overlayStyleEdit.ts`).
import { describe, expect, it } from "vitest";
import {
  FIRST_RAMP,
  PLACE_MATCHES,
  nextPlaceColor,
  normalizeHex,
  placeMatches,
  withColor,
  withFill,
  withMode,
  withPlaceColor,
  withRamp,
  withWidth,
} from "../../src/places/overlayStyleEdit";

describe("style gestures", () => {
  it("normalizeHex: #rgb and #rrggbb (any case) to lowercase #rrggbb, else null", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("D55E00")).toBe("#d55e00");
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex(undefined)).toBeNull();
  });
  it("withColor sets one colour and drops a ramp; null goes back to the default colour", () => {
    expect(withColor({ ramp: "viridis", width: 2 }, "#ABC")).toEqual({
      color: "#aabbcc",
      width: 2,
    });
    expect(withColor({ color: "#aabbcc", width: 2 }, null)).toEqual({ width: 2 });
    expect(withColor({ color: "#aabbcc" }, null)).toBeNull();
  });
  it("withRamp sets a ramp and drops the one colour; places stay", () => {
    expect(withRamp({ color: "#aabbcc", places: { A: "#000000" } }, "magma")).toEqual({
      ramp: "magma",
      places: { A: "#000000" },
    });
  });
  it("withMode: 'ramp' starts on the distinct colours unless a ramp is set; 'one' drops the ramp", () => {
    expect(FIRST_RAMP).toBe("okabe");
    expect(withMode(undefined, "ramp")).toEqual({ ramp: "okabe" });
    expect(withMode({ ramp: "cividis" }, "ramp")).toEqual({ ramp: "cividis" });
    expect(withMode({ ramp: "cividis", fill: 0 }, "one")).toEqual({ fill: 0 });
    expect(withMode({ color: "#010203" }, "one")).toEqual({ color: "#010203" });
  });
  it("withWidth / withFill: the default step leaves nothing to write", () => {
    expect(withWidth(undefined, 3)).toEqual({ width: 3 });
    expect(withWidth({ width: 3 }, 1)).toBeNull();
    expect(withFill(undefined, 0)).toEqual({ fill: 0 });
    expect(withFill({ fill: 0, width: 2 }, 1)).toEqual({ width: 2 });
  });
});

describe("single places", () => {
  it("adds, recolours and removes a place's own colour", () => {
    const a = withPlaceColor(undefined, "A", "#FF0000");
    expect(a).toEqual({ style: { places: { A: "#ff0000" } }, refused: null });
    const b = withPlaceColor(a.style ?? undefined, "A", "#00ff00");
    expect(b.style).toEqual({ places: { A: "#00ff00" } });
    expect(withPlaceColor(b.style ?? undefined, "A", null)).toEqual({ style: null, refused: null });
  });
  it("past the cap a new place is refused with the reason; a place already coloured may change", () => {
    const full = { places: { A: "#000000", B: "#000000" } };
    expect(withPlaceColor(full, "C", "#ffffff", 2)).toEqual({
      style: full,
      refused: "At most 2 places can have their own colour. Remove one to colour another.",
    });
    expect(withPlaceColor(full, "B", "#ffffff", 2).style).toEqual({
      places: { A: "#000000", B: "#ffffff" },
    });
  });
  it("nextPlaceColor: the first palette colour the style's places do not use", () => {
    expect(nextPlaceColor(undefined)).toBe("#56b4e9");
    expect(nextPlaceColor({ places: { A: "#56b4e9" } })).toBe("#009e73");
  });
  it("placeMatches: every word in the name or id, less the places coloured already, at most six", () => {
    const rows = [
      { id: "X:1", name: "Keys Reef" },
      { id: "X:2", name: "Gulf Banks" },
      { id: "X:3", name: "Reef Shoal" },
    ];
    expect(placeMatches(rows, "", undefined)).toEqual([]);
    expect(placeMatches(rows, "reef", undefined).map((r) => r.id)).toEqual(["X:1", "X:3"]);
    expect(placeMatches(rows, "reef", { places: { "X:1": "#000000" } }).map((r) => r.id)).toEqual([
      "X:3",
    ]);
    expect(placeMatches(rows, "x:2", undefined).map((r) => r.name)).toEqual(["Gulf Banks"]);
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `${i}`, name: "Reef" }));
    expect(placeMatches(many, "reef", undefined)).toHaveLength(PLACE_MATCHES);
  });
});
