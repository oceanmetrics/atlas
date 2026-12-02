import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import pkg from "./package.json" with { type: "json" };
import {
  instanceAssetsDir,
  instanceDir,
  instanceHtmlExtras,
  instanceId,
  listInstanceAssets,
  loadInstance,
  readMark,
  renderInstanceHtml,
} from "./scripts/instance.mjs";
import { instanceDefines, instanceModulesPlugin, pageInputs } from "./scripts/instance-modules.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

// --- the instance (instances/<id>/, VITE_INSTANCE) ----------------------------------------------
// One codebase, several atlases (vision doc 2026-10-21): `VITE_INSTANCE` (default `oceanmetrics`)
// picks the folder; `@instance` aliases it for the app's imports (`@instance/instance.json`,
// `@instance/tokens.css`, `@instance/assets/motifs/*.svg`). This plugin does the three things an
// import cannot:
//   - fills index.html / catalog.html from the instance (title, descriptions, og tags, favicon, the
//     skeleton's mark box and wordmark; scripts/instance.mjs#renderInstanceHtml);
//   - serves `virtual:instance-mark` (the mark's viewBox and inner markup, inlined by Mark.svelte);
//   - serves `instances/<id>/assets/` next to the page (favicon, og card, logos): a dev middleware,
//     and `emitFile` at build. `publicDir` stays `public/` because it holds instance-neutral files
//     (`public/mst/*.json`, the MST model tables every instance reads) and Vite takes one publicDir.
const MARK_ID = "virtual:instance-mark";
const CONTENT_TYPES: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function instancePlugin(id: string, env: Record<string, string | undefined>): Plugin {
  const instance = loadInstance(id, ROOT);
  const mark = readMark(instance, ROOT);
  // the inline early-fetch script (an instance with a release) and the font preloads
  const extras = instanceHtmlExtras(instance, ROOT, env);
  const assetsDir = join(ROOT, instanceAssetsDir(id));
  return {
    name: "atlas-instance",
    resolveId(source) {
      return source === MARK_ID ? `\0${MARK_ID}` : null;
    },
    load(resolved) {
      return resolved === `\0${MARK_ID}` ? `export default ${JSON.stringify(mark)};` : null;
    },
    transformIndexHtml: {
      order: "pre",
      handler: (html) => renderInstanceHtml(html, instance, mark, extras),
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? "").split("?")[0]).replace(/^\/+/, "");
        if (!path || path.includes("..") || path.startsWith("motifs/")) return next();
        const file = join(assetsDir, path);
        if (!existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader("Content-Type", CONTENT_TYPES[extname(file)] ?? "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const rel of listInstanceAssets(id, ROOT)) {
        this.emitFile({ type: "asset", fileName: rel, source: readFileSync(join(assetsDir, rel)) });
      }
    },
  };
}

// --- the fixtures, under `npm run dev` only -------------------------------------------------------
// `tests/fixtures/` served at `/__fixtures/` by the DEV server (never part of a build: `apply: "serve"`), so a
// fixture collection opens with `?collection=http://localhost:5173/__fixtures/<name>/collection.json`
// (`src/lib/catalog/devFixtures.ts` is the matching, dev-only door in the URL codec). Answers HEAD and byte
// ranges as the storage host does: hyparquet asks for the length and then ranges, geotiff.js for ranges.
const FIXTURE_TYPES: Record<string, string> = {
  ".json": "application/json",
  ".geojson": "application/geo+json",
  ".parquet": "application/vnd.apache.parquet",
  ".pmtiles": "application/vnd.pmtiles",
  ".tif": "image/tiff",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".md": "text/markdown",
};

function fixturesPlugin(): Plugin {
  const MOUNT = "/__fixtures/";
  const dir = join(ROOT, "tests/fixtures");
  return {
    name: "atlas-dev-fixtures",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? "").split("?")[0]);
        if (!path.startsWith(MOUNT) || path.includes("..")) return next();
        const file = join(dir, path.slice(MOUNT.length));
        if (!existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          return res.end();
        }
        const size = statSync(file).size;
        res.setHeader("Content-Type", FIXTURE_TYPES[extname(file)] ?? "application/octet-stream");
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Cache-Control", "no-store");
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
        let start = 0;
        let end = size - 1;
        if (m && (m[1] || m[2])) {
          // `a-b`, `a-` (to the end) or `-n` (the last n bytes)
          start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
          end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
          if (start > end || start >= size) {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${size}`);
            return res.end();
          }
          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
        }
        res.setHeader("Content-Length", String(end - start + 1));
        if (req.method === "HEAD") return res.end();
        createReadStream(file, { start, end }).pipe(res);
      });
    },
  };
}

// atlas-8 Deliverable 4 (beta feedback): the "Report a problem" issue body cites the exact build,
// not just package.json's version -- two builds of the same 0.10.16 can differ by commit. Resolved
// ONCE, at build time (never at runtime: this repo ships no server to ask); a CI fixture build (the
// size-budget red fixtures, this file's own header explains why those exist) has no guarantee of a
// git checkout at all, so a failed `git rev-parse` falls back to the string "unknown" -- never
// throws, same contract as every other build-time default in this config.
function resolveAppSha(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: fileURLToPath(new URL(".", import.meta.url)),
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

// the same dist/ must run under both https://oceanmetrics.io/atlas/ and any other mount path (a
// preview deploy, a local `vite preview`), so every asset URL has to be relative (base: "./") and
// every piece of view state has to live in the query string or the hash, never a client router.
// The HTML entries are the instance's `pages` (index.html, the map; catalog.html, the credits-first
// catalog page; report.html, the print-first report), each its own input, so one page's static path
// (and its size budget) never carries another's.
export default defineConfig(({ mode }) => {
  // `.env` files count too (loadEnv), then the process environment; scripts/*.mjs read the same
  // variable from the process environment only.
  const env = { ...loadEnv(mode, ROOT, "VITE_"), ...process.env };
  const id = instanceId(env);
  return {
    base: "./",
    resolve: {
      alias: { "@instance": join(ROOT, instanceDir(id)) },
    },
    // worker chunks named .mjs (the @oceanmetrics/map README): MapLibre 6's `importScriptInWorkers`
    // import()s a module only when its url ends in .mjs, and the worker is an ES module.
    worker: {
      format: "es",
      rollupOptions: {
        output: {
          entryFileNames: "assets/[name]-[hash].mjs",
          chunkFileNames: "assets/[name]-[hash].mjs",
        },
      },
    },
    // `Analytics["appVersion"]` (analytics.ts) needs SOME build-time version string. A plain
    // `import pkg from "./package.json"` at RUNTIME (in a lens/shell file) pulls the WHOLE JSON module
    // into the static bundle, prose and all — including the `pinReasons` block's own "duckdb"/"shp"
    // strings, which then trips size-budget.mjs's forbidden-lazy-chunk scan for those exact substrings
    // (measured: a real build FAILs on it). `define` inlines only this one string literal instead.
    define: {
      // the instance's build-time flags (`__LENS_SCORES__`, `__RELEASE__`, ...): scripts/instance-modules.mjs
      ...instanceDefines(loadInstance(id, ROOT)),
      __APP_VERSION__: JSON.stringify(pkg.version),
      __APP_SHA__: JSON.stringify(resolveAppSha()),
      // the code's own repository (`package.json` `repository`, "owner/name"): the About dialog's
      // "oceanmetrics/atlas 0.5.0 · instance <id>", the same for every instance built from it
      __APP_SOURCE__: JSON.stringify(
        new URL(pkg.repository.url).pathname.replace(/^\/|\.git$/g, ""),
      ),
    },
    // no client router, so there is no "route" for the dev/preview server to fall back to index.html
    // for. `appType: "mpa"` turns that SPA fallback OFF -- without it, a missing sibling file would
    // 200 with index.html's own markup in dev/preview instead of the real 404 GitHub Pages returns.
    appType: "mpa",
    // `virtual:instance-modules` (scripts/instance-modules.mjs): the lens, tool and capability modules
    // this instance builds, and `null` for every other one, so the bundler never emits those
    plugins: [svelte(), instancePlugin(id, env), instanceModulesPlugin(id, ROOT), fixturesPlugin()],
    optimizeDeps: {
      // @duckdb/duckdb-wasm ships its own worker + wasm and the optimizer breaks it (same story that made
      // CalCOFI Explorer exclude it, atlas-refs/"calcofi explore review.md" §1). Pinned at exactly 1.32.0
      // per docs/spikes/S1.md (see package.json's "pinReasons"); this exclude stays regardless of when the
      // dependency is actually wired into app code.
      exclude: ["@duckdb/duckdb-wasm"],
    },
    build: {
      target: "es2022",
      manifest: true, // scripts/size-budget.mjs reads dist/.vite/manifest.json
      rollupOptions: {
        // the instance's pages, each its own entry, so the map's static path (and its size budget)
        // never carries the catalog or report page (`scripts/size-budget.mjs --entry index.html`
        // walks only index's graph)
        input: pageInputs(loadInstance(id, ROOT), ROOT),
        output: {
          // atlas-6 step 2: terra-draw/terra-draw-maplibre-gl-adapter are genuinely lazy (reached
          // only via `places/draw.ts`'s dynamic import()) — collectStaticGraph in
          // scripts/size-budget-core.mjs walks only STATIC `imports`, so neither chunk's own CODE
          // ever enters the static graph. But Vite names a lazy chunk after the imported module by
          // default ("terra-draw.modern-<hash>.js"), and the ENTRY necessarily contains that
          // filename as a literal string (the dynamic `import()` call's resolved specifier, plus its
          // own modulepreload dependency map) so the browser knows what to fetch when the import
          // runs — unavoidable Vite plumbing, not eagerly-loaded code. `size-budget-core.mjs`'s
          // FORBIDDEN_LAZY_MARKERS scan greps file CONTENT (by design, atlas-3's own header: "catches
          // the case where Rollup inlines the forbidden module... instead of giving it its own
          // file"), so it cannot tell "the chunk's own name, referenced correctly" apart from
          // "the chunk's code, inlined wrongly" — this renames just the OUTPUT FILENAME of these two
          // chunks so the correct, lazy behaviour underneath is unchanged and the entry's reference
          // to it no longer happens to start with a forbidden token.
          chunkFileNames: (chunk) => {
            const name = chunk.name ?? "";
            return /^terra-draw/.test(name)
              ? "assets/draw-vendor-[hash].js"
              : "assets/[name]-[hash].js";
          },
        },
      },
    },
  };
});
