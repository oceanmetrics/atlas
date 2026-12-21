// GATE (place picker): what keeps the picker a lazy part, and the package's.
//   1. The picker is `@oceanmetrics/places-ui` (0.14.0): this app keeps no copy of it (no `src/lib/placePicker/`, no
//      file that defines a custom element of its own for it), and its own rules for the picker are the host's
//      (`places/pickerHost.ts`, `pickerSubset.ts`, `pickerMap.ts`).
//   2. The element, the dialog around it and this app's host rules are one lazy load (`places/pickerKit.ts`): no file
//      under src/ imports `@oceanmetrics/places-ui/define`, `PlacePickerDialog.svelte` or `places/pickerHost`
//      statically, so the first load never pays for them.
//   4. Every "Pick from gazetteer" opens that dialog (0.18.0): the button is `places/GazetteerPick.svelte` alone, which
//      both Places views mount (Summarize's `Places.svelte` and the Report instance's `ReportPlaces.svelte`, whose
//      collection `<select>` and map-click pick mode on the gazetteer's tiles, `gazPick.ts`, are deleted), and it opens
//      the picker through `pickerKit.ts`.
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
    for (const rel of ["places/PlaceLayerList.svelte", "places/GazetteerPick.svelte"]) {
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

// the source without its comments (HTML, block and line comments; a line comment not after a colon, so a URL stays),
// so a comment naming the button is not a button
const codeOf = (src: string): string =>
  src
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
const PICK_HOST = "places/GazetteerPick.svelte";
/** each "Pick from gazetteer" that is not the shared dialog: the words in any file but GazetteerPick.svelte, or that
 * file without the picker kit, or with a collection select of its own. */
function oldPickPaths(sources: readonly (readonly [string, string])[]): string[] {
  const out: string[] = [];
  for (const [rel, src] of sources) {
    const code = codeOf(src);
    if (!code.includes("Pick from gazetteer")) continue;
    if (rel !== PICK_HOST) out.push(`${rel}: a "Pick from gazetteer" of its own`);
    else if (!code.includes("loadPickerKit()")) out.push(`${rel}: does not open the picker kit`);
    else if (/<select\b|<Select\b|\bgazPick\b/.test(code)) out.push(`${rel}: a collection select`);
  }
  return out;
}
const OLD_PICK_NAMES =
  /\b(gazPick|installGazPick|gazPickAtPoint|setGazetteer|loadPickLayers|GazPickLayer)\b/;

describe('every "Pick from gazetteer" opens the shared dialog (0.18.0)', () => {
  const rel = (p: string) => p.slice(srcDir.length);
  const sources = files.map(([p, src]) => [rel(p), src] as const);

  it("the button is GazetteerPick.svelte's alone, and it opens the picker kit", () => {
    expect(oldPickPaths(sources)).toEqual([]);
    expect(codeOf(readFileSync(join(srcDir, PICK_HOST), "utf8"))).toContain("Pick from gazetteer");
  });

  it("both Places views mount it: Summarize's and the Report instance's (its Places view in Summarize)", () => {
    for (const host of ["places/Places.svelte", "places/ReportPlaces.svelte"]) {
      const src = readFileSync(join(srcDir, host), "utf8");
      expect(staticImportsOf(src), host).toContain("./GazetteerPick.svelte");
      expect(codeOf(src), host).toMatch(/<GazetteerPick\b/);
    }
  });

  it("the old select path is gone: its modules, its map layer and every name it exported", () => {
    expect(existsSync(join(srcDir, "places", "gazPick.ts"))).toBe(false);
    expect(existsSync(join(srcDir, "lib", "map", "layers", "gazetteer.ts"))).toBe(false);
    for (const [file, src] of sources) expect(codeOf(src), file).not.toMatch(OLD_PICK_NAMES);
  });

  it("SEEDED FAULT: the scan flags a select of collections, wherever it is", () => {
    const old =
      '<Pill label="Pick from gazetteer" onclick={toggleGazPick} />\n<Select options={gazLayers} />';
    expect(oldPickPaths([["places/ReportPlaces.svelte", old]])).toHaveLength(1);
    expect(oldPickPaths([[PICK_HOST, old]])).toHaveLength(1);
    expect(oldPickPaths([[PICK_HOST, `${old}\nconst kit = await loadPickerKit();`]])).toHaveLength(
      1,
    );
    // the shared dialog's host, and a comment naming the button, are not
    expect(
      oldPickPaths([
        [PICK_HOST, '<Pill label="Pick from gazetteer" onclick={openPicker} />\nloadPickerKit()'],
        ["places/Places.svelte", '<!-- "Pick from gazetteer" -->\n// Pick from gazetteer\n'],
      ]),
    ).toEqual([]);
    expect(codeOf("import { installGazPick } from './gazPick';")).toMatch(OLD_PICK_NAMES);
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
