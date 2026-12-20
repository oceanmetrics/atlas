// GATE (place picker): what keeps the picker a lazy, movable part.
//   1. Its rule modules (`src/lib/placePicker/*.ts`) import nothing but each other and, as types only,
//      `maplibre-gl`: they can move to a shared package as they are.
//   2. The dialog and this app's host rules are one lazy load (`places/pickerKit.ts`): no file under src/
//      imports `PlacePicker.svelte` or `places/pickerHost` statically, so the first load never pays for them.
//   3. The dialog reads neither the URL nor the gazetteer (its hosts do), builds its map only through
//      `createMap`, and never calls `fitBounds` (the camera goes through `flyToBounds`, as everywhere).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";

const srcDir = fileURLToPath(new URL("../../src/", import.meta.url));
const pickerDir = join(srcDir, "lib", "placePicker") + sep;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith(".ts") || p.endsWith(".svelte")) out.push(p);
  }
  return out;
}

/** `import ... from "x"`, `export ... from "x"`, `import "x"`: not `import type` and not `import("x")`. */
const staticImportsOf = (src: string): string[] =>
  [
    ...src.matchAll(
      /(?:^|\n)\s*(?:import|export)\s(?!type\s)(?:[^;'"]*?\sfrom\s)?["']([^"']+)["']/g,
    ),
  ].map((m) => m[1]);
const typeImportsOf = (src: string): string[] =>
  [...src.matchAll(/(?:^|\n)\s*import\stype\s[^;'"]*?\sfrom\s["']([^"']+)["']/g)].map((m) => m[1]);
const dynamicImportsOf = (src: string): string[] =>
  [...src.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);

const files = walk(srcDir).map((p) => [p, readFileSync(p, "utf8")] as const);
const LAZY = (spec: string) =>
  /placePicker\/PlacePicker\.svelte$/.test(spec) || /(^|\/)pickerHost$/.test(spec);

describe("the picker's rule modules can move to a package as they are", () => {
  const rules = files.filter(([f]) => f.startsWith(pickerDir) && f.endsWith(".ts"));

  it("finds them (an empty walk must not pass vacuously)", () => {
    expect(rules.map(([f]) => f.slice(pickerDir.length)).sort()).toEqual([
      "chooser.ts",
      "mapStyle.ts",
      "rows.ts",
      "selection.ts",
      "types.ts",
    ]);
  });

  for (const [file, src] of rules) {
    it(`${file.slice(pickerDir.length)} imports only its own folder, and maplibre-gl as types`, () => {
      expect(staticImportsOf(src).filter((s) => !s.startsWith("./"))).toEqual([]);
      expect(typeImportsOf(src).filter((s) => !s.startsWith("./") && s !== "maplibre-gl")).toEqual(
        [],
      );
      expect(dynamicImportsOf(src)).toEqual([]);
    });
  }
});

describe("the dialog and the host rules are a lazy load", () => {
  it("walks real source", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  for (const [file, src] of files) {
    it(`${file.slice(srcDir.length)} has no static import of the picker dialog or its host rules`, () => {
      expect(staticImportsOf(src).filter(LAZY)).toEqual([]);
    });
  }

  it("pickerKit.ts reaches both, and the gazetteer's list of places, dynamically", () => {
    const dyn = dynamicImportsOf(readFileSync(join(srcDir, "places", "pickerKit.ts"), "utf8"));
    expect([...new Set(dyn)].sort()).toEqual([
      "../lib/gazetteer/resolve",
      "../lib/placePicker/PlacePicker.svelte",
      "./pickerHost",
    ]);
  });

  it("both hosts open the picker through pickerKit.ts", () => {
    for (const rel of ["places/PlaceLayerList.svelte", "places/Places.svelte"]) {
      const src = readFileSync(join(srcDir, rel), "utf8");
      expect(staticImportsOf(src), rel).toContain("./pickerKit");
      expect(src, rel).toContain("loadPickerKit()");
    }
  });

  it("SEEDED FAULT: the same scan flags a static import of either", () => {
    expect(
      staticImportsOf('import PlacePicker from "../lib/placePicker/PlacePicker.svelte";\n').filter(
        LAZY,
      ),
    ).toHaveLength(1);
    expect(
      staticImportsOf('import { layerChoice } from "./pickerHost";\n').filter(LAZY),
    ).toHaveLength(1);
    // a type import and a dynamic import are not static
    expect(
      staticImportsOf('import type { PickerKit } from "./pickerHost";\n').filter(LAZY),
    ).toEqual([]);
    expect(staticImportsOf('const m = await import("./pickerHost");\n').filter(LAZY)).toEqual([]);
  });
});

describe("the dialog only wires", () => {
  const src = readFileSync(join(pickerDir, "PlacePicker.svelte"), "utf8");
  const imports = [...staticImportsOf(src), ...dynamicImportsOf(src)];

  it("reads neither the URL nor the gazetteer: its hosts load the rows and take the result", () => {
    expect(
      imports.filter((s) =>
        /gazetteer\/|state\/(codec|sel)|@oceanmetrics\/places|hyparquet/.test(s),
      ),
    ).toEqual([]);
    expect(src).not.toMatch(/\b(location|history)\.(search|hash|replaceState|pushState)\b/);
  });

  it("builds its map through createMap and one composed style, and never calls fitBounds or addLayer", () => {
    expect(imports).toContain("../map/map");
    expect(src).toContain("createMap(");
    expect(src).toContain("h.applyStyle(");
    expect(src).not.toMatch(/\bfitBounds\s*\(/);
    expect(src).not.toMatch(/\.(addLayer|addSource|setStyle)\s*\(/);
    expect(imports.filter((s) => s === "maplibre-gl")).toEqual([]);
  });

  it("a hit test passes an array (a plain {x, y} is read as the whole viewport): hitQueries()' own, or a literal", () => {
    const queries = [...src.matchAll(/queryRenderedFeatures\(\s*(\[|[\w$]+)/g)].map((m) => m[1]);
    expect(queries.length).toBeGreaterThan(0);
    // `query` is one of hitQueries(), whose rule tests say every one is an array
    for (const first of queries) expect(["[", "query"]).toContain(first);
    expect(src).toMatch(/for \(const query of hitQueries\(/);
  });
});
