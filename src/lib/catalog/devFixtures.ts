// `npm run dev` only: the dev server mounts the repository's `tests/fixtures/` at `/__fixtures/`
// (vite.config.ts, `fixturesPlugin`), so a fixture collection opens the way a reviewer opens an unlisted one:
//
//   http://localhost:5173/?collection=http://localhost:5173/__fixtures/sdm_demo/collection.json
//
// `validateCollectionUrl` (base.ts) stays https-only for every link: this is a second, much narrower door that
// exists in a development server alone. It admits a URL only when the page itself is served by `vite dev`
// (`mode === "development"`; a production build and the tests are other modes), the URL is on the PAGE'S OWN
// loopback origin, and its path is a `.json` under `/__fixtures/`. Anything else is null.

/** the path the dev server serves `tests/fixtures/` under. */
export const DEV_FIXTURES_PATH = "/__fixtures/";

export function devFixtureCollectionUrl(
  value: unknown,
  env: { mode: string; origin: string | null } = {
    mode: import.meta.env.MODE,
    origin: typeof location === "undefined" ? null : location.origin,
  },
): string | null {
  if (env.mode !== "development" || !env.origin || typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const loopback =
    url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "http:" || !loopback || url.origin !== env.origin) return null;
  if (url.username || url.password || url.hash || url.search) return null;
  if (!url.pathname.startsWith(DEV_FIXTURES_PATH) || url.pathname.includes("..")) return null;
  if (!url.pathname.toLowerCase().endsWith(".json")) return null;
  return url.href;
}
