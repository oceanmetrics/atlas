// The diagnostics bundle reader (src/lib/sdm/bundle.ts): the JSON document an asset with
// `sdm:diagnostic: "bundle"` points at (stac-sdm 1.1 `json-schema/diagnostics.json`). The schema cannot say
// "these arrays have the same length", so the reader checks it and leaves out what does not match, with a
// sentence saying so, rather than drawing a curve against the wrong x values.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseBundle, rocAuc } from "../../../src/lib/sdm/bundle";
import { DEMO_DIR } from "./demo";

const curve = (extra: Record<string, unknown> = {}) => ({
  predictor: "depth",
  x: [0, 100, 200],
  y: [0.1, 0.8, 0.3],
  ...extra,
});
const bundle = (extra: Record<string, unknown>) => parseBundle({ response_curves: [], ...extra })!;

describe("parseBundle: what is a bundle", () => {
  it("null for anything that is not an object with one of the three sections", () => {
    for (const bad of [null, undefined, 7, "x", [], {}, { title: "only a title" }]) {
      expect(parseBundle(bad)).toBeNull();
    }
  });

  it("FIXTURE: the demo bundle parses whole, with nothing left out", () => {
    const raw = JSON.parse(readFileSync(join(DEMO_DIR, "diagnostics.json"), "utf8"));
    const b = parseBundle(raw)!;
    expect(b.warnings).toEqual([]);
    expect(b.responseCurves.map((c) => c.predictor)).toEqual([
      "depth",
      "sst",
      "salinity",
      "substrate",
    ]);
    expect(b.responseCurves.map((c) => c.categorical)).toEqual([false, false, false, true]);
    expect(b.responseCurves[0].lower).toHaveLength(b.responseCurves[0].x.length);
    expect(b.responseCurves[2].lower).toBeUndefined();
    expect(b.importance.map((i) => i.predictor)).toEqual(["depth", "sst", "salinity", "substrate"]);
    expect(b.roc!.auc).toBe(0.88);
    expect(b.metrics.length).toBeGreaterThan(0);
  });
});

describe("parseBundle: response curves", () => {
  it("a numeric curve keeps its arrays, in ascending x", () => {
    const b = bundle({
      response_curves: [
        {
          predictor: "sst",
          unit: "degC",
          type: "partial",
          x: [20, 0, 10],
          y: [3, 1, 2],
          lower: [2.5, 0.5, 1.5],
          upper: [3.5, 1.5, 2.5],
          density: [0.2, 0.5, 0.3],
        },
      ],
    });
    expect(b.responseCurves).toEqual([
      {
        predictor: "sst",
        unit: "degC",
        type: "partial",
        categorical: false,
        x: [0, 10, 20],
        y: [1, 2, 3],
        lower: [0.5, 1.5, 2.5],
        upper: [1.5, 2.5, 3.5],
        density: [0.5, 0.3, 0.2],
      },
    ]);
    expect(b.warnings).toEqual([]);
  });

  it("labels on x make a categorical curve, kept in file order", () => {
    const b = bundle({
      response_curves: [{ predictor: "substrate", x: ["rock", "mud"], y: [0.4, null] }],
    });
    expect(b.responseCurves[0]).toEqual({
      predictor: "substrate",
      categorical: true,
      x: ["rock", "mud"],
      y: [0.4, null],
    });
  });

  it("MISMATCH: y of another length drops the curve, with a sentence", () => {
    const b = bundle({ response_curves: [curve({ y: [0.1, 0.8] }), curve({ predictor: "sst" })] });
    expect(b.responseCurves.map((c) => c.predictor)).toEqual(["sst"]);
    expect(b.warnings).toHaveLength(1);
    expect(b.warnings[0]).toContain("depth");
  });

  it("MISMATCH: an interval or density of another length is not drawn; the curve is", () => {
    const b = bundle({
      response_curves: [curve({ lower: [0, 0.5], upper: [0.2, 0.9, 0.4], density: [1, 2, 3, 4] })],
    });
    const c = b.responseCurves[0];
    expect(c.y).toEqual([0.1, 0.8, 0.3]);
    expect(c.lower).toBeUndefined();
    expect(c.upper).toBeUndefined();
    expect(c.density).toBeUndefined();
    // lower, density, and the now one-sided interval
    expect(b.warnings).toHaveLength(3);
  });

  it("an interval needs both bounds", () => {
    const b = bundle({ response_curves: [curve({ upper: [0.2, 0.9, 0.4] })] });
    expect(b.responseCurves[0].upper).toBeUndefined();
    expect(b.warnings).toHaveLength(1);
  });

  it("no predictor, no x, or x that is neither numbers nor labels drops the curve", () => {
    const b = bundle({
      response_curves: [
        { x: [1], y: [1] },
        { predictor: "a", x: [], y: [] },
        { predictor: "b", x: [1, {}], y: [1, 2] },
        { predictor: "c", x: [1, 2], y: [1, "2"] },
        "not a curve",
      ],
    });
    expect(b.responseCurves).toEqual([]);
    expect(b.warnings).toHaveLength(4);
  });

  it("a predictor given twice keeps its first curve", () => {
    const b = bundle({ response_curves: [curve(), curve({ y: [9, 9, 9] })] });
    expect(b.responseCurves).toHaveLength(1);
    expect(b.responseCurves[0].y).toEqual([0.1, 0.8, 0.3]);
  });
});

describe("parseBundle: importance, metrics and the ROC curve", () => {
  it("importance keeps the bundle's order; an entry without a predictor or value is left out", () => {
    const b = bundle({
      variable_importance: [
        { predictor: "sst", value: 0.2, sd: 0.05, metric: "permutation" },
        { predictor: "depth", value: 0.6, sd: -1 },
        { predictor: "x" },
        { value: 0.1 },
      ],
    });
    expect(b.importance).toEqual([
      { predictor: "sst", value: 0.2, sd: 0.05, metric: "permutation" },
      { predictor: "depth", value: 0.6 },
    ]);
    expect(b.warnings).toHaveLength(2);
  });

  it("metrics and the ROC curve come from evaluation", () => {
    const b = bundle({
      evaluation: {
        metrics: [{ name: "auc", value: 0.9, partition: "cv" }, { name: "tss" }],
        roc: {
          fpr: [0, 0.5, 1],
          tpr: [0, 0.8, 1],
          thresholds: [1, 0.5, 0],
          auc: 0.81,
          partition: "cv",
        },
      },
    });
    expect(b.metrics).toEqual([{ name: "auc", value: 0.9, partition: "cv" }]);
    expect(b.roc).toEqual({
      fpr: [0, 0.5, 1],
      tpr: [0, 0.8, 1],
      thresholds: [1, 0.5, 0],
      auc: 0.81,
      partition: "cv",
    });
  });

  it("MISMATCH: a ROC curve whose rates differ in length is not drawn", () => {
    const b = bundle({ evaluation: { roc: { fpr: [0, 1], tpr: [0, 0.5, 1] } } });
    expect(b.roc).toBeNull();
    expect(b.warnings).toHaveLength(1);
    expect(bundle({ evaluation: {} }).roc).toBeNull();
    expect(bundle({ evaluation: {} }).warnings).toEqual([]);
  });

  it("thresholds of another length are dropped, the curve kept", () => {
    const b = bundle({ evaluation: { roc: { fpr: [0, 1], tpr: [0, 1], thresholds: [1] } } });
    expect(b.roc).toEqual({ fpr: [0, 1], tpr: [0, 1] });
  });

  it("rocAuc is the trapezoid area, whatever order the points are in", () => {
    expect(rocAuc({ fpr: [0, 1], tpr: [0, 1] })).toBeCloseTo(0.5, 12);
    expect(rocAuc({ fpr: [0, 0, 1], tpr: [0, 1, 1] })).toBeCloseTo(1, 12);
    expect(rocAuc({ fpr: [1, 0, 0.5], tpr: [1, 0, 0.8] })).toBeCloseTo(0.65, 12);
  });
});
