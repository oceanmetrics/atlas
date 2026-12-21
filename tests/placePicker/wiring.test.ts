// GATE (place picker): what keeps the picker a lazy part, and the package's.
//   1. The picker is `@oceanmetrics/places-ui` (0.14.0): this app keeps no copy of it (no `src/lib/placePicker/`, no
//      file that defines a custom element of its own for it), and its own rules for the picker are the host's
//      (`places/pickerHost.ts`, `pickerSubset.ts`, `pickerMap.ts`).
//   2. The element, the dialog around it and this app's host rules are one lazy load (`places/pickerKit.ts`): no file
//      under src/ imports `@oceanmetrics/places-ui/define`, `PlacePickerDialog.svelte` or `places/pickerHost`
//      statically, so the first load never pays for them.
//   3. The dialog reads neither the URL nor the gazetteer (its hosts do), builds its map only through `createMap` and
//      one composed style, and never calls `fitBounds` or `addLayer`. The package's `bindPickerMap` keeps the map and
//      the element in step only on these terms, `addLayers: false` (its source and layers go into the composed style)
//      and `fit: false` (the camera goes through `flyToBounds`, as everywhere): places-ui 0.2.0, Atlas 0.15.0.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const srcDir = fileURLToPath(new URL("../../src/", import.meta.url));
const dialogPath = join(srcDir, "places", "PlacePickerDialog.svelte");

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
const dynamicImportsOf = (src: string): string[] =>
  [...src.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);

const files = walk(srcDir).map((p) => [p, readFileSync(p, "utf8")] as const);

/** each `bindPickerMap(...)` call with its arguments (up to the matching parenthesis). */
function bindCalls(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/\bbindPickerMap\s*\(/g)) {
    let depth = 0;
    for (let i = m.index! + m[0].length - 1; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) {
        out.push(src.slice(m.index!, i + 1));
        break;
      }
    }
  }
  return out;
}
/** the calls that do not keep the binding off the live map: `addLayers: false` and `fit: false`, both. */
const unboundTerms = (src: string): string[] =>
  bindCalls(src).filter((c) => !/\baddLayers:\s*false\b/.test(c) || !/\bfit:\s*false\b/.test(c));
const LAZY = (spec: string) =>
  /(^|\/)PlacePickerDialog\.svelte$/.test(spec) ||
  /(^|\/)pickerHost$/.test(spec) ||
  spec === "@oceanmetrics/places-ui/define";

describe("the picker is the package's", () => {
  it("this app keeps no copy of it", () => {
    expect(existsSync(join(srcDir, "lib", "placePicker"))).toBe(false);
    expect(existsSync(join(srcDir, "places", "hitWords.ts"))).toBe(false);
    for (const [file, src] of files) {
      expect(src, file.slice(srcDir.length)).not.toMatch(
        /customElements\.define\(\s*["']om-place-picker/,
      );
    }
  });

  it("the dialog is the element, in this app's Modal", () => {
    const src = readFileSync(dialogPath, "utf8");
    expect(src).toContain("<om-place-picker");
    expect(src).toContain('slot="map"');
    expect(src).toContain('slot="actions"');
    expect(src).toContain("<Modal");
  });
});

describe("the element, the dialog and the host rules are a lazy load", () => {
  it("walks real source", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  for (const [file, src] of files) {
    it(`${file.slice(srcDir.length)} has no static import of the picker element, its dialog or its host rules`, () => {
      expect(staticImportsOf(src).filter(LAZY)).toEqual([]);
    });
  }

  it("pickerKit.ts reaches all three, and the gazetteer's client and list of places, dynamically", () => {
    const dyn = dynamicImportsOf(readFileSync(join(srcDir, "places", "pickerKit.ts"), "utf8"));
    expect([...new Set(dyn)].sort()).toEqual([
      "../lib/gazetteer/resolve",
      "./PlacePickerDialog.svelte",
      "./pickerHost",
      "@oceanmetrics/places-ui/define",
    ]);
  });

  it("both hosts open the picker through pickerKit.ts", () => {
    for (const rel of ["places/PlaceLayerList.svelte", "places/Places.svelte"]) {
      const src = readFileSync(join(srcDir, rel), "utf8");
      expect(staticImportsOf(src), rel).toContain("./pickerKit");
      expect(src, rel).toContain("loadPickerKit()");
    }
  });

  it("SEEDED FAULT: the same scan flags a static import of any of them", () => {
    expect(
      staticImportsOf('import PlacePickerDialog from "./PlacePickerDialog.svelte";\n').filter(LAZY),
    ).toHaveLength(1);
    expect(staticImportsOf('import "@oceanmetrics/places-ui/define";\n').filter(LAZY)).toHaveLength(
      1,
    );
    expect(
      staticImportsOf('import { layerChoice } from "./pickerHost";\n').filter(LAZY),
    ).toHaveLength(1);
    // a type import and a dynamic import are not static; the package's plain rules are not the element
    expect(
      staticImportsOf('import type { PickerKit } from "./pickerHost";\n').filter(LAZY),
    ).toEqual([]);
    expect(staticImportsOf('const m = await import("./pickerHost");\n').filter(LAZY)).toEqual([]);
    expect(
      staticImportsOf('import { sortPickRows } from "@oceanmetrics/places-ui";\n').filter(LAZY),
    ).toEqual([]);
  });
});

describe("the dialog only wires", () => {
  const src = readFileSync(dialogPath, "utf8");
  const imports = [...staticImportsOf(src), ...dynamicImportsOf(src)];

  it("reads neither the URL nor the gazetteer: its hosts load the rows and take the result", () => {
    expect(
      imports.filter((s) =>
        /gazetteer\/|state\/(codec|sel)|@oceanmetrics\/places($|\/)|hyparquet/.test(s),
      ),
    ).toEqual([]);
    expect(src).not.toMatch(/\b(location|history)\.(search|hash|replaceState|pushState)\b/);
  });

  it("builds its map through createMap and one composed style, and never calls fitBounds or addLayer", () => {
    expect(imports).toContain("../lib/map/map");
    expect(src).toContain("createMap(");
    expect(src).toContain("h.applyStyle(");
    expect(src).not.toMatch(/\bfitBounds\s*\(/);
    expect(src).not.toMatch(/\.(addLayer|addSource|setStyle)\s*\(/);
    expect(imports.filter((s) => s === "maplibre-gl")).toEqual([]);
  });

  it("binds the map with the package's bindPickerMap only with addLayers: false and fit: false", () => {
    expect(bindCalls(src)).toHaveLength(1);
    expect(unboundTerms(src)).toEqual([]);
  });

  it("makes no hit test and sets no feature state of its own: the binding does (the package tests its rules)", () => {
    expect(src).not.toMatch(/\b(queryRenderedFeatures|setFeatureState)\s*\(/);
  });

  it("SEEDED FAULT: the same scan flags a binding that adds layers or moves the map", () => {
    expect(unboundTerms("bindPickerMap(el, map, { addLayers: false, fit: false });")).toEqual([]);
    expect(unboundTerms("bindPickerMap(el, map, { fit: false });")).toHaveLength(1);
    expect(unboundTerms("bindPickerMap(el, map, { addLayers: false });")).toHaveLength(1);
    expect(unboundTerms("bindPickerMap(el, map);")).toHaveLength(1);
    expect(
      unboundTerms("bindPickerMap(el, map, {\n  addLayers: false,\n  fit: true,\n});"),
    ).toHaveLength(1);
  });
});
