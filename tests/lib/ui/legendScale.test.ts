import { describe, expect, it } from "vitest";
import { tickCount, tickUnit } from "../../../src/lib/ui/legendScale";

describe("the legend's colour scale (<om-ramp>)", () => {
  it("the high tick carries a unit of measure, never 'score' or 'value'", () => {
    expect(
      ["°C", "%", "× national avg", "score", "value", " ", null, undefined].map(tickUnit),
    ).toEqual(["°C", "%", "× national avg", "", "", "", "", ""]);
  });
  it("two ticks, or three for a caller asking for three or more", () => {
    expect([undefined, null, 1, 2, 3, 5].map(tickCount)).toEqual([2, 2, 2, 2, 3, 3]);
  });
});
