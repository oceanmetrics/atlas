// Wiring gate: the diagnostics panel (response curves, importance bars, ROC, the bundle reader) is a LAZY chunk.
// A collection without `sdm:predictors`, `sdm:evaluation` or a `diagnostic` asset (every stac-sdm 1.0.0
// collection) never loads it, so nothing outside the panel's own folder may bind to it statically. A SOURCE scan
// (the pattern of tests/treemap-lazy-import.wiring.test.ts): a module this small is inlined by the bundler
// without a trace when someone imports it statically, so the build output cannot be the gate.
// The same holds for the expert reviews and limiting areas (`sdm:reviews`, `sdm:areas`): their block
// (`ModelContext.svelte`), their rules (`lib/sdm/reviews.ts`, `lib/sdm/areas.ts`) and the areas' map layers
// (`lib/map/layers/areaOverlays.ts`, reached through the lens' `areaRuntime.ts`) load only for an Item or
// collection that carries either field.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../../src", import.meta.url));
const PANEL_DIR = join(SRC, "lens/collection/diagnostics");
/** the modules only the panel may bind to statically. */
const LAZY_ONLY = [
  /\/diagnostics\/DiagnosticsPanel\.svelte$/,
  /\/diagnostics\/ResponseCurveChart\.svelte$/,
  /\/sdm\/bundle$/,
  /\/sdm\/predictorRead$/,
  /\/ui\/curveGeometry$/,
  /\/diagnostics\/ModelContext\.svelte$/,
  /\/diagnostics\/Stars\.svelte$/,
  /\/sdm\/reviews$/,
  /\/sdm\/areas$/,
  /\/ui\/starGeometry$/,
  /\/layers\/areaOverlays$/,
  /\/areaRuntime$/,
];
const STATIC_FROM = /^\s*(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']/gm;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const p = join(dir, entry);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** every static binding to a lazy-only module from outside the panel's folder (a type-only import is erased). */
export function staticBindings(files: { path: string; content: string }[]): string[] {
  const hits: string[] = [];
  for (const { path, content } of files) {
    for (const m of content.matchAll(STATIC_FROM)) {
      if (/^\s*(?:import|export)\s+type\b/.test(m[0])) continue;
      if (LAZY_ONLY.some((re) => re.test(m[1]))) hits.push(`${path} -> ${m[1]}`);
    }
  }
  return hits;
}

describe("the diagnostics panel stays a lazy chunk", () => {
  const files = walk(SRC)
    .filter((f) => /\.(ts|svelte)$/.test(f) && !f.startsWith(PANEL_DIR))
    // the lazy modules may bind to each other
    .filter(
      (f) =>
        !/\/sdm\/(bundle|predictorRead|reviews|areas)\.ts$/.test(f) &&
        !/\/ui\/(curveGeometry|starGeometry)\.ts$/.test(f) &&
        !/\/layers\/areaOverlays\.ts$/.test(f) &&
        !/\/collection\/areaRuntime\.ts$/.test(f),
    )
    .map((f) => ({ path: relative(SRC, f), content: readFileSync(f, "utf8") }));

  it("nothing outside the panel binds to it, its bundle reader or its chart geometry statically", () => {
    expect(staticBindings(files)).toEqual([]);
  });

  it("the lens loads it with a dynamic import, only for a collection that carries diagnostics", () => {
    const lens = readFileSync(join(SRC, "lens/collection/CollectionLens.svelte"), "utf8");
    expect(lens).toMatch(/import\(\s*["']\.\/diagnostics\/DiagnosticsPanel\.svelte["']\s*\)/);
    expect(lens).toMatch(/showDiagnostics\s*&&[^\n]*\n?[^\n]*import\(/);
  });

  it("the lens loads the reviews and areas block with a dynamic import, only for a collection that carries either", () => {
    const lens = readFileSync(join(SRC, "lens/collection/CollectionLens.svelte"), "utf8");
    expect(lens).toMatch(/import\(\s*["']\.\/diagnostics\/ModelContext\.svelte["']\s*\)/);
    expect(lens).toMatch(/showContext\s*&&[^\n]*\n?[^\n]*import\(/);
  });

  it("the lens state loads the areas' map layers with a dynamic import, only when the field is declared", () => {
    const state = readFileSync(join(SRC, "lens/collection/state.svelte.ts"), "utf8");
    expect(state).toMatch(/import\(\s*["']\.\/areaRuntime["']\s*\)/);
    expect(state).toMatch(/if \(!declaresAreas \|\|[^\n]*\n(?:[^\n]*\n){0,3}?[^\n]*import\(/);
  });

  // the scan must be able to fail: a static import is found, a type-only one and a dynamic one are not
  it("the scan catches a static import and lets a type import and a dynamic import through", () => {
    const fake = (content: string) => staticBindings([{ path: "x.ts", content }]);
    expect(fake('import { parseBundle } from "../../lib/sdm/bundle";')).toHaveLength(1);
    expect(fake('import Panel from "./diagnostics/DiagnosticsPanel.svelte";')).toHaveLength(1);
    expect(fake('import {\n  curveGeometry,\n} from "../ui/curveGeometry";')).toHaveLength(1);
    expect(fake('import type { ResponseCurve } from "../../lib/sdm/bundle";')).toEqual([]);
    expect(fake('void import("./diagnostics/DiagnosticsPanel.svelte");')).toEqual([]);
    expect(fake('import { chartBox } from "../ui/chartGeometry";')).toEqual([]);
    expect(fake('import { reviewsOf } from "../../lib/sdm/reviews";')).toHaveLength(1);
    expect(fake('import { areasOf } from "../../lib/sdm/areas";')).toHaveLength(1);
    expect(fake('import { runtime } from "./areaRuntime";')).toHaveLength(1);
    expect(fake('import type { AreaRuntime } from "./areaRuntime";')).toEqual([]);
    expect(fake('void import("./diagnostics/ModelContext.svelte");')).toEqual([]);
  });
});
