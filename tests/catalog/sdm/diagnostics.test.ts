// The diagnostics a collection or Item carries (src/lib/sdm/diagnostics.ts, stac-sdm 1.1): `sdm:predictors`,
// `sdm:evaluation`, and the assets with role `diagnostic` grouped by `sdm:diagnostic`. The panel is shown by
// these data shapes alone (`hasDiagnostics`), never by a hint or a collection id.
import { describe, expect, it } from "vitest";
import type { StacCollection, StacItem } from "../../../src/lib/catalog/types";
import {
  diagnosticAssetsOf,
  evaluationOf,
  hasDiagnostics,
  metricLabel,
  parsePredictor,
  partitionLabel,
  predictorsOf,
  sdmField,
} from "../../../src/lib/sdm/diagnostics";
import { DEMO_BASE, demoCollection, demoItem } from "./demo";

const coll = (extra: Record<string, unknown>): StacCollection =>
  ({
    type: "Collection",
    id: "c",
    "atlas:url": "https://data.test/c/collection.json",
    ...extra,
  }) as unknown as StacCollection;
const item = (
  properties: Record<string, unknown>,
  assets: Record<string, unknown> = {},
): StacItem =>
  ({
    type: "Feature",
    id: "i",
    properties,
    assets,
    links: [],
    "atlas:url": "https://data.test/c/items/i.json",
  }) as unknown as StacItem;

describe("sdmField: the Item's own value, else the collection's", () => {
  it("prefers the Item", () => {
    const c = coll({ "sdm:method": "gam" });
    expect(sdmField(item({ "sdm:method": "brt" }), c, "sdm:method")).toBe("brt");
    expect(sdmField(item({}), c, "sdm:method")).toBe("gam");
    expect(sdmField(null, c, "sdm:method")).toBe("gam");
    expect(sdmField(null, null, "sdm:method")).toBeUndefined();
  });
});

describe("predictors: a name, or an object", () => {
  it("a string is a predictor by name alone (the 1.0.0 form)", () => {
    expect(parsePredictor(" depth ")).toEqual({ name: "depth", title: "depth" });
    expect(
      predictorsOf(null, coll({ "sdm:predictors": ["depth", "sst"] })).map((p) => p.name),
    ).toEqual(["depth", "sst"]);
  });

  it("an object carries what the panel shows; unknown or malformed members are dropped", () => {
    expect(
      parsePredictor({
        name: "sst",
        title: "Sea surface temperature",
        unit: "degC",
        temporal: "climatology",
        depth: 0,
        importance: { value: 0.38, metric: "permutation" },
        asset: "predictor_sst",
        future: { anything: true },
      }),
    ).toEqual({
      name: "sst",
      title: "Sea surface temperature",
      unit: "degC",
      temporal: "climatology",
      depth: 0,
      importance: { value: 0.38, metric: "permutation" },
      asset: "predictor_sst",
    });
    expect(parsePredictor({ name: "x", temporal: "hourly", importance: { value: "big" } })).toEqual(
      {
        name: "x",
        title: "x",
      },
    );
  });

  it("no name, no predictor; a name given twice keeps the first", () => {
    for (const bad of [null, 3, "", {}, { title: "Depth" }, []])
      expect(parsePredictor(bad)).toBeNull();
    const c = coll({ "sdm:predictors": ["depth", { name: "depth", title: "Again" }, {}, "sst"] });
    expect(predictorsOf(null, c)).toEqual([
      { name: "depth", title: "depth" },
      { name: "sst", title: "sst" },
    ]);
    expect(predictorsOf(null, coll({ "sdm:predictors": "depth" }))).toEqual([]);
  });

  it("FIXTURE: the demo collection's four, inherited by its Items", () => {
    const got = predictorsOf(demoItem("present_m01"), demoCollection());
    expect(got.map((p) => [p.name, p.temporal, p.asset ?? p.href ?? null])).toEqual([
      ["depth", "static", "predictor_depth"],
      ["sst", "climatology", "predictor_sst"],
      ["salinity", "dynamic", expect.any(String)],
      ["substrate", "static", null],
    ]);
  });
});

describe("evaluation: the metrics table", () => {
  it("keeps the metrics that have a name and a number", () => {
    const c = coll({
      "sdm:evaluation": {
        metrics: [
          { name: "auc", value: 0.88, partition: "cv" },
          { name: "tss", value: 0.61, partition: "cv", threshold: 0.35 },
          { name: "kappa" },
          { value: 1 },
          "x",
        ],
        notes: " spatial blocks ",
      },
    });
    expect(evaluationOf(null, c)).toEqual({
      metrics: [
        { name: "auc", value: 0.88, partition: "cv" },
        { name: "tss", value: 0.61, partition: "cv", threshold: 0.35 },
      ],
      notes: "spatial blocks",
    });
  });

  it("nothing usable is null; notes alone are kept", () => {
    expect(evaluationOf(null, coll({}))).toBeNull();
    expect(evaluationOf(null, coll({ "sdm:evaluation": { metrics: [] } }))).toBeNull();
    expect(evaluationOf(null, coll({ "sdm:evaluation": { notes: "n" } }))).toEqual({
      metrics: [],
      notes: "n",
    });
  });

  it("known names and partitions are spelled out; an unknown one is shown as written", () => {
    expect(metricLabel("auc")).toBe("AUC");
    expect(metricLabel("TSS")).toBe("TSS");
    expect(metricLabel("brier")).toBe("brier");
    expect(partitionLabel("cv")).toBe("Cross-validation");
    expect(partitionLabel("holdout-2019")).toBe("holdout-2019");
    expect(partitionLabel(undefined)).toBe("Not stated");
  });
});

describe("diagnosticAssetsOf: figures grouped by sdm:diagnostic, the bundle set apart", () => {
  it("FIXTURE: the demo collection has a bundle and two figure groups", () => {
    const d = diagnosticAssetsOf(demoItem("present_m01"), demoCollection(), ["depth", "sst"]);
    expect(d.bundleUrl).toBe(`${DEMO_BASE}diagnostics.json`);
    expect(d.groups.map((g) => [g.kind, g.label, g.figures.map((f) => f.key)])).toEqual([
      ["response_curve", "Response curves", ["response_depth"]],
      ["roc", "ROC curve", ["roc"]],
    ]);
    expect(d.groups[0].figures[0]).toMatchObject({
      predictor: "depth",
      display: "image",
      url: `${DEMO_BASE}figures/response_depth.png`,
    });
  });

  it("only role diagnostic counts; a group's per-predictor figures follow the predictors' order", () => {
    const c = coll({
      assets: {
        thumb: {
          href: "./t.png",
          type: "image/png",
          roles: ["thumbnail"],
          "sdm:diagnostic": "roc",
        },
        rc_sst: {
          href: "./sst.png",
          type: "image/png",
          roles: ["diagnostic"],
          "sdm:diagnostic": "response_curve",
          "sdm:predictor": "sst",
        },
        rc_all: {
          href: "./all.pdf",
          type: "application/pdf",
          roles: ["diagnostic"],
          "sdm:diagnostic": "response_curve",
        },
        rc_depth: {
          href: "./depth.png",
          type: "image/png",
          roles: ["diagnostic"],
          "sdm:diagnostic": "response_curve",
          "sdm:predictor": "depth",
        },
      },
    });
    const d = diagnosticAssetsOf(null, c, ["depth", "sst"]);
    expect(d.groups).toHaveLength(1);
    expect(d.groups[0].figures.map((f) => [f.key, f.display])).toEqual([
      ["rc_depth", "image"],
      ["rc_sst", "image"],
      ["rc_all", "link"],
    ]);
    expect(d.bundleUrl).toBeNull();
  });

  it("known kinds come first in the spec's order; an open-vocabulary kind follows, its name made readable", () => {
    const fig = (kind?: string) => ({
      href: `./${kind}.png`,
      type: "image/png",
      roles: ["diagnostic"],
      ...(kind ? { "sdm:diagnostic": kind } : {}),
    });
    const c = coll({
      assets: { a: fig("partial_dependence_2d"), b: fig("calibration"), c: fig("roc"), d: fig() },
    });
    expect(diagnosticAssetsOf(null, c).groups.map((g) => [g.kind, g.label])).toEqual([
      ["roc", "ROC curve"],
      ["calibration", "Calibration"],
      ["other", "Other"],
      ["partial_dependence_2d", "Partial dependence 2d"],
    ]);
  });

  it("the Item's asset wins over the collection's of the same key; the first bundle is the bundle", () => {
    const c = coll({
      assets: {
        roc: {
          href: "./coll_roc.png",
          type: "image/png",
          roles: ["diagnostic"],
          "sdm:diagnostic": "roc",
        },
        bundle: { href: "./coll.json", roles: ["diagnostic"], "sdm:diagnostic": "bundle" },
      },
    });
    const it0 = item(
      {},
      {
        roc: {
          href: "./own_roc.png",
          type: "image/png",
          roles: ["diagnostic"],
          "sdm:diagnostic": "roc",
        },
        diag: { href: "./own.json", roles: ["diagnostic"], "sdm:diagnostic": "bundle" },
      },
    );
    const d = diagnosticAssetsOf(it0, c);
    expect(d.groups[0].figures.map((f) => f.url)).toEqual([
      "https://data.test/c/items/own_roc.png",
    ]);
    expect(d.bundleUrl).toBe("https://data.test/c/items/own.json");
  });
});

describe("hasDiagnostics: the panel is chosen by the data's shape", () => {
  it("ADDITIVE: a 1.0.0 collection without these fields has no panel", () => {
    expect(
      hasDiagnostics(item({ "sdm:method": "gam" }), coll({ "sdm:response_type": "probability" })),
    ).toBe(false);
    expect(hasDiagnostics(null, null)).toBe(false);
  });

  it("any one of predictors, evaluation, a figure or a bundle is enough", () => {
    expect(hasDiagnostics(null, coll({ "sdm:predictors": ["depth"] }))).toBe(true);
    expect(
      hasDiagnostics(item({ "sdm:evaluation": { metrics: [{ name: "auc", value: 0.9 }] } }), null),
    ).toBe(true);
    const fig = { href: "./r.png", roles: ["diagnostic"], "sdm:diagnostic": "roc" };
    expect(hasDiagnostics(null, coll({ assets: { r: fig } }))).toBe(true);
    const b = { href: "./b.json", roles: ["diagnostic"], "sdm:diagnostic": "bundle" };
    expect(hasDiagnostics(item({}, { b }), null)).toBe(true);
    expect(hasDiagnostics(demoItem("ssp245_m05"), demoCollection())).toBe(true);
  });
});
