import { describe, expect, it } from "vitest";
import { tickCount, tickUnit } from "../../../src/lib/ui/legendScale";

describe("the legend's colour scale (<om-ramp>)", () => {
  it("the high tick carries a unit of measure, never 'score' or 'value'", () => {
    expect(
      ["°C", "%", "× national avg", "score", "value", " ", null, undefined].map(tickUnit),
    ).toEqual(["°C", "%", "× national avg", "", "", "", "", ""]);
  });
  it("the element's own count when none is asked (three on a phone, five on a larger screen), else 2, 3 or 5", () => {
    expect([undefined, null, 1, 2, 3, 4, 5, 11].map(tickCount)).toEqual([
      "auto",
      "auto",
      2,
      2,
      3,
      3,
      5,
      5,
    ]);
  });
});
