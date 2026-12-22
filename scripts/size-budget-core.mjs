// core budget logic, kept dependency-free and disk-free so it is unit-testable (tests/size-budget.test.ts)
// with a synthetic manifest and in-memory files, and reused as-is by the CLI wrapper (size-budget.mjs)
// against a real `vite build` (green) and the committed red fixtures (red).
//
// plan atlas-0 Deliverable 4: fail when the critical path — everything index.html loads before first
// interaction — exceeds the static budget (452 KB gzip, plan D13 and 0.20.0 — see below), OR when any chunk that
// is supposed to be lazy (duckdb*, terra-draw*, docx*, shp*, the treemap) appears in the entry's
// STATIC import graph. `dynamicImports` are deliberately never walked: that is exactly the escape
// hatch that keeps those libraries lazy.
//
// atlas-0 review fix round 1, F3: a runtime worker (maplibre-gl's, wired per S2.md's `?worker&url` +
// setWorkerUrl) downloads at `new Map()` construction — before first interaction, same as anything else
// on the critical path — but it is not a static `import` and is not reliably present in the manifest's
// `assets` array either (that depends on chunk-splitting specifics this repo does not control). So the
// worker is found the same way `findForbiddenMarkers` finds a forbidden library: by reading the compiled
// bytes of every file already known to be on the static path, not by trusting manifest bookkeeping. It
// gets counted, but in its OWN budget (`RUNTIME_WORKER_BUDGET_BYTES`), not folded into the static
// critical-path number — see `evaluateBudget`.
import { gzipSync } from "node:zlib";
import { posix } from "node:path";

// plan D13, relaxed 2026-09-21 ("We don't need to be so tight on the 350 KB budget"): 350 -> 450 KB
// gzip for the static critical path. The arithmetic that motivated the relax: MapLibre 6.10 +
// pmtiles + its own CSS measures 288,149 B gzip on its own (S2.md), and atlas-3 step 3's shell
// (Svelte runtime + Shell.svelte + the self-hosted Jost/Carlito brand fonts, kept as wired) already
// measures ~108 KB gzip once index.html actually hydrates something — 288 + 108 = ~396 KB, which
// left under 54 KB for atlas-4/5's own lens code under the OLD 350 KB cap. 450 KB leaves ~54 KB
// more than that (~50 KB free), the room the owner decided the lenses need. Runtime workers keep
// their own, separate 150 KB gzip budget (F3, unchanged), so the two together ("before first
// interaction") total 600 KB (602 since 0.20.0).
//
// 0.20.0 (2026-12-22, the coordinator's decision): 450 -> 452 KB. The data layer (Layers -> Data layer) and nav's
// stale-chunk reload put 3.2 KB on the static path, 446.3 -> 449.5 KB on a laptop, which CI's gzip reads about 0.4 % higher
// (main at 0.19.1: 446.3 here, 448.2 in CI), so about 451.4. Of it: the shell's wiring, the style's placement, the stage's
// split and `reloadOnStaleChunks` (static in every entry, so a stale page can always reload) about 1.5 KB; the link keys'
// codec 1.06 KB (src/lib/datalayer/link.ts and the map package's layersLink, two shared chunks: Rolldown splits a module
// out of the entry when lazy chunks reach it too); and about 0.5 KB of the map package's lazy-only exports
// (`defaultRampFor`, `parseLayerKey`) that land in its modules already on the static path. Neither cut was taken: copying
// the two rules would break the no-copies rule, and a light-read codec frees 0.8 KB, not enough to stay under 450.
export const CRITICAL_BUDGET_BYTES = 452 * 1024; // 452 KB gzip (plan D13, relaxed 2026-09-21; 0.20.0)
export const RUNTIME_WORKER_BUDGET_BYTES = 150 * 1024; // 150 KB gzip (F3) — a separate budget for every
// runtime worker referenced from the static graph (measured: maplibre-gl's own worker is 143.9 KB gzip,
// S2.md Consequences #10); pending the project owner's confirmation of the exact numbers.

// substrings, matched case-insensitively against the bundled text of every file reachable through
// static imports. Matching on content (not just on chunk file names) catches the case where Rollup
// inlines the forbidden module into the entry chunk instead of giving it its own file.
//
// NOTE (atlas-3 step 2b): this content-only scan CANNOT catch every forbidden static import.
// Measured against d3-hierarchy imported the way Treemap.svelte uses it (only `hierarchy()` and
// `.sum()`): once tree-shaken, the compiled code contains neither "d3-hierarchy" nor "treemap" as
// literal text, AND a static import of a module this small is inlined directly into the entry
// chunk by Rollup with no separate manifest entry at all (confirmed: `INEFFECTIVE_DYNAMIC_IMPORT`
// warning, no distinguishing manifest key either) -- so no build-OUTPUT signal reliably identifies
// it. `tests/treemap-lazy-import.wiring.test.ts` is the real gate for that one dependency: a
// SOURCE-level scan for a static `import ... from "d3-hierarchy"` declaration, the same pattern
// `tests/raster/ramps.wiring.test.ts` uses for "no second ramp defined outside ramps.ts". Keep
// that in mind before adding a dependency to this list and assuming it is now covered.
// "driver" (U6, round 2): the guided tour's driver.js -- reached ONLY through
// src/shell/tourRuntime.ts's dynamic import(), never the static critical path.
// "html-to-image" (U3, round 2): the feedback screenshot capture (src/lib/feedback/capture.ts) --
// reached ONLY through FeedbackDialog.svelte's own dynamic import(), same story as driver.js above
// (tests/feedback/lazy.test.ts is this pair's own source-level wiring gate, matching
// tests/report-lazy-import-duckdb.wiring.test.ts's technique).
export const FORBIDDEN_LAZY_MARKERS = [
  "duckdb",
  "terra-draw",
  "docx",
  "shp",
  "treemap",
  "driver",
  "html-to-image",
  "hyparquet",
];

/**
 * Walk a Vite manifest from `entryKey`, following only STATIC `imports` (never `dynamicImports`),
 * collecting every JS/CSS/asset file reachable that way.
 * @param {Record<string, any>} manifest
 * @param {string} entryKey
 */
export function collectStaticGraph(manifest, entryKey) {
  const visitedKeys = new Set();
  const files = new Set();
  const stack = [entryKey];

  while (stack.length) {
    const key = stack.pop();
    if (visitedKeys.has(key)) continue;
    visitedKeys.add(key);

    const rec = manifest[key];
    if (!rec) continue;

    if (rec.file) files.add(rec.file);
    for (const c of rec.css ?? []) files.add(c);
    for (const a of rec.assets ?? []) files.add(a);
    for (const imp of rec.imports ?? []) stack.push(imp); // static only — dynamicImports excluded on purpose
  }

  return { visitedKeys, files };
}

// A marker must start a TOKEN, not merely appear inside one (atlas-map, 2026-09-22). Found the
// moment maplibre-gl first entered the static graph: minified maplibre contains `dashPositions`,
// whose lowercased form is `da-shp-ositions`, so the three-letter `shp` marker matched it and the
// budget FAILED on a dependency that has nothing to do with shpjs. The lookbehind keeps every real
// case (`shpjs`, `shp.js`, `"shp"`, `@duckdb/duckdb-wasm`, `Treemap-abc.js`) and drops the
// substring-inside-a-word class of false positive. Regression test:
// tests/size-budget.test.ts, "dashPositions does not trip the shp marker".
const markerRe = (marker) =>
  new RegExp(`(?<![a-z0-9])${marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);

/**
 * @param {Map<string, string>} fileContents relative path -> utf8 text
 * @param {Iterable<string>} [markers] defaults to {@link FORBIDDEN_LAZY_MARKERS}. atlas-7: report.html's
 *   provenance section legitimately NAMES the (still dynamically-imported) `@duckdb/duckdb-wasm`
 *   engine's version as PROSE ("DuckDB-WASM 1.32.0") and `buildReport()`'s own `duckdbWasm` field
 *   (src/lib/report/{model,provenance}.ts, atlas-7 step 1) is a plain object property, not a bundled
 *   package -- text this checker cannot tell apart from an actually-inlined dependency by a substring
 *   scan alone. `size-budget.mjs`'s `--allow-marker` lets ONE entry's invocation drop specific
 *   markers from this scan; the entry-specific wiring test
 *   (`tests/report-lazy-import-duckdb.wiring.test.ts`) is what still proves the REAL package/chunk
 *   never enters report.html's static graph, so dropping the marker here does not remove the
 *   invariant, only the blunt heuristic for it.
 */
export function findForbiddenMarkers(fileContents, markers = FORBIDDEN_LAZY_MARKERS) {
  const hits = [];
  for (const [path, content] of fileContents) {
    const lower = content.toLowerCase();
    for (const marker of markers) {
      if (markerRe(marker).test(lower)) hits.push({ path, marker });
    }
  }
  return hits;
}

export function gzipSize(buf) {
  return gzipSync(buf, { level: 9 }).length;
}

// the compiled form of a Vite/Rolldown `?worker&url` import (also what a hand-written
// `new Worker(new URL("./w.ts", import.meta.url))` compiles to): `new URL("<file>.js", import.meta.url)`
// with the file name as a sibling of the referencing chunk. Confirmed against a real
// `maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url` build (backticked in Rolldown's output, e.g.
// `` new URL(`maplibre-gl-worker-CNLXcz58.js`,import.meta.url) ``) and against
// tests/fixtures/size-budget-worker/. Requiring the `.js`/`.mjs` extension keeps this from matching an
// unrelated `new URL(...)` (a sourcemap comment, a non-JS asset URL, ...). Group 1 is the quote
// character (used to tell a template literal from a plain string, below); group 2 is the raw text
// between the quotes.
export const WORKER_URL_REF =
  /new\s+URL\(\s*([`'"])([^`'"()]+\.m?js)\1\s*,\s*import\.meta\.url\s*\)/g;

function tryReadFile(readFile, path) {
  try {
    return readFile(path) || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Find every worker JS asset referenced — directly, or transitively (a worker referencing a worker of
 * its own) — from `fileContents`' text. This does NOT consult the manifest's `assets`/`imports` fields
 * at all — see the file header (F3) for why.
 *
 * atlas-0 review round 2, N1: a matched reference is never silently dropped. Resolution is three
 * tiers, in order: (1) sibling-relative to the referencing file, as the compiled output normally is;
 * (2) if that can't be read, a basename lookup among `emittedFiles` (a full listing of what the build
 * actually produced) — covers a Vite bump that prefixes the base path or nests output differently;
 * (3) if basename lookup finds zero or more-than-one candidate, or the reference isn't a literal
 * string at all (a template literal with an unresolved `${...}`), that is a hard FAIL with a reason
 * naming the reference and the file that made it — never a guess, never a silent skip.
 * @param {Map<string, string>} fileContents relPath -> utf8 text; the seed set to scan (typically the
 *   static-critical-path files already collected by `collectStaticGraph`)
 * @param {(relPath: string) => Buffer} readFile reads a dist-relative file as a Buffer; may throw or
 *   return a falsy value for a path that does not exist
 * @param {string[]} [emittedFiles] every dist-relative file path the build actually emitted (e.g. a
 *   recursive listing of `dist`), used only as the basename-lookup fallback above
 * @returns {{workers: Map<string, Buffer>, reasons: string[]}} workerRelPath -> raw bytes (deduped),
 *   plus any reasons a matched reference could not be resolved (empty means every match resolved)
 */
export function findWorkerAssets(fileContents, readFile, emittedFiles = []) {
  const workers = new Map();
  const reasons = [];
  const scanned = new Set(fileContents.keys()); // guards the BFS below against re-scanning the same
  // file's text twice — it does NOT prevent a file already in `fileContents` from also being classified
  // as a worker (a file can be both statically imported AND worker-referenced; worker classification
  // wins so its bytes count against the worker budget, not the static one — see `evaluateBudget`).
  const queue = [...fileContents.entries()];

  while (queue.length) {
    const [path, content] = queue.shift();
    for (const m of content.matchAll(WORKER_URL_REF)) {
      const quote = m[1];
      const spec = m[2];

      // a backtick literal with an unresolved `${...}` isn't a filename at all — `?worker&url`'s own
      // output is always a fully-resolved literal, so this only happens for hand-written, non-static
      // worker construction. Flag it distinctly rather than trying (and failing) to resolve it as text.
      if (quote === "`" && spec.includes("${")) {
        reasons.push(
          `unanalysable worker reference: \`${spec}\` in "${path}" is not a literal string (template ` +
            `interpolation) — this checker cannot resolve a non-literal worker URL; rewrite it as a ` +
            `plain string built entirely at build time`,
        );
        continue;
      }

      const naive = posix.normalize(posix.join(posix.dirname(path), spec));
      let resolved = naive;
      let buf = tryReadFile(readFile, naive);

      if (!buf) {
        // fallback: the reference's own text didn't resolve as a plain sibling of the referencing
        // file — look its basename up among everything the build actually emitted instead of giving
        // up (a Vite bump prefixing the base path, or nesting output differently, is exactly this).
        const basename = posix.basename(spec);
        const candidates = emittedFiles.filter((f) => posix.basename(f) === basename);
        if (candidates.length === 1) {
          resolved = candidates[0];
          buf = tryReadFile(readFile, resolved);
        } else if (candidates.length > 1) {
          reasons.push(
            `ambiguous worker reference: "${spec}" in "${path}" — ${candidates.length} emitted files ` +
              `share the basename "${basename}" (${candidates.join(", ")}); refusing to guess which one`,
          );
          continue;
        }
      }

      if (!buf) {
        reasons.push(
          `unresolvable worker reference: "${spec}" in "${path}" — no emitted dist file at "${naive}", ` +
            `and no emitted file is named "${posix.basename(spec)}" either`,
        );
        continue;
      }

      if (!workers.has(resolved)) workers.set(resolved, buf);
      if (!scanned.has(resolved)) {
        scanned.add(resolved);
        queue.push([resolved, buf.toString("utf8")]);
      }
    }
  }

  return { workers, reasons };
}

/**
 * @param {object} opts
 * @param {Record<string, any>} opts.manifest
 * @param {string} opts.entryKey
 * @param {(relPath: string) => Buffer} opts.readFile reads a dist-relative file as a Buffer
 * @param {number} [opts.budgetBytes] static critical-path budget, gzip bytes
 * @param {number} [opts.workerBudgetBytes] runtime-worker budget, gzip bytes (F3)
 * @param {string[]} [opts.emittedFiles] every dist-relative file the build emitted (N1's
 *   basename-lookup fallback for a worker reference that doesn't resolve where its own text says it
 *   should); defaults to empty, in which case a reference that doesn't resolve directly is a FAIL, not
 *   a silent skip — see `findWorkerAssets`.
 * @param {string[]} [opts.forbiddenMarkers] defaults to {@link FORBIDDEN_LAZY_MARKERS}; see
 *   `findForbiddenMarkers`'s own doc comment (atlas-7's `--allow-marker`).
 */
export function evaluateBudget({
  manifest,
  entryKey,
  readFile,
  budgetBytes = CRITICAL_BUDGET_BYTES,
  workerBudgetBytes = RUNTIME_WORKER_BUDGET_BYTES,
  emittedFiles = [],
  // atlas-7: see findForbiddenMarkers's own doc comment. Defaults to every marker (index.html's
  // invocation never passes this) -- an entry that legitimately narrates a lazy dependency's name
  // (report.html's provenance text) passes the specific marker(s) it needs dropped.
  forbiddenMarkers = FORBIDDEN_LAZY_MARKERS,
}) {
  const emptyResult = (reason) => ({
    ok: false,
    totalGzipBytes: 0,
    workerGzipBytes: 0,
    files: [],
    workerFiles: [],
    reasons: [reason],
  });

  // F3 vacuous-pass hole: a manifest with no entry key, or an entry with no "file" (vite build did not
  // actually emit an output for it — e.g. the entry key name drifted from what `--entry` was given, or
  // a build failed to produce it), must FAIL loudly, not silently walk zero files and report success.
  if (!manifest[entryKey]) return emptyResult(`no entry "${entryKey}" in manifest`);
  if (!manifest[entryKey].file) {
    return emptyResult(
      `entry "${entryKey}" in manifest has no "file" — vite build did not emit it`,
    );
  }

  const { files } = collectStaticGraph(manifest, entryKey);
  const raw = new Map(); // relPath -> Buffer
  const contents = new Map(); // relPath -> utf8 text

  for (const f of files) {
    const buf = readFile(f);
    raw.set(f, buf);
    contents.set(f, buf.toString("utf8"));
  }

  const { workers: workerRaw, reasons: workerReasons } = findWorkerAssets(
    contents,
    readFile,
    emittedFiles,
  );
  const workerFiles = new Set(workerRaw.keys());

  let totalGzipBytes = 0;
  for (const [f, buf] of raw) {
    if (workerFiles.has(f)) continue; // reclassified as a worker — budgeted separately, below
    totalGzipBytes += gzipSize(buf);
  }

  let workerGzipBytes = 0;
  for (const buf of workerRaw.values()) workerGzipBytes += gzipSize(buf);

  // the forbidden-lazy-marker scan covers the worker files too (F3): a worker is just as reachable
  // before first interaction as anything else on the static path, so an accidentally-inlined duckdb/etc.
  // chunk inside a worker is exactly the same fault as one inside the main bundle.
  const allContents = new Map(contents);
  for (const [f, buf] of workerRaw) allContents.set(f, buf.toString("utf8"));

  // N1: a worker reference that couldn't be resolved (or wasn't a literal at all) is a hard FAIL — it
  // is exactly the case where a real ~144 KB download could silently leave the budget unnoticed.
  const reasons = [...workerReasons];
  for (const hit of findForbiddenMarkers(allContents, forbiddenMarkers)) {
    reasons.push(
      `forbidden lazy-chunk marker "${hit.marker}" found in a file reachable by STATIC import (or referenced ` +
        `from one as a runtime worker): "${hit.path}" — it must be dynamically imported instead`,
    );
  }
  if (totalGzipBytes > budgetBytes) {
    const staticFiles = [...raw.keys()].filter((f) => !workerFiles.has(f));
    reasons.push(
      `critical-path gzip size ${totalGzipBytes} B exceeds the ${budgetBytes} B budget (${staticFiles.join(", ")})`,
    );
  }
  if (workerGzipBytes > workerBudgetBytes) {
    reasons.push(
      `runtime-worker gzip size ${workerGzipBytes} B exceeds the ${workerBudgetBytes} B budget (${[...workerFiles].join(", ")})`,
    );
  }

  return {
    ok: reasons.length === 0,
    totalGzipBytes,
    workerGzipBytes,
    files: [...raw.keys()].filter((f) => !workerFiles.has(f)),
    workerFiles: [...workerFiles],
    reasons,
  };
}
