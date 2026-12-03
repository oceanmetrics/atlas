// The reactive Sel <-> URL binding. This is the ONLY file under src/lib allowed to import svelte
// (plan atlas-2 Step 2 Gate: "no module in src/lib imports svelte except state/") — every rule
// (parsing, clamping, formatting, legacy-key rewriting) lives in the plain, Node-testable modules
// beside it (codec.ts, legacy.ts, types.ts), so those stay unit-testable without a DOM. This file is
// wiring only: a Svelte 5 `$state` object kept in sync with the URL via `history.replaceState`, except
// a change of collection or of place (`historyMode`), which pushes an entry so Back returns to the
// previous one (CLAUDE.md "URL-is-the-view": a link reproduces its exact view, and the back-button
// stack holds those steps only, never every filter tweak). Back/Forward (`popstate`) and a hand-edited
// hash (`hashchange`) re-read the URL into the store.
//
// No lens/panel component consumes this yet (no UI in this phase, per the subplan) — this exists so
// later phases have one place to mount into, matching the module's documented contract.
import { formatSel, parseSel, searchWithCollection, type UrlLike } from "./codec";
import { historyMode } from "./historyMode";
import { DEFAULT_SEL, type Sel } from "./types";
import type { AliasLookup } from "./legacy";

export interface SelStore {
  /** the live, reactive `Sel` — read this from a component; mutate it only through `set`/`replace`. */
  readonly sel: Sel;
  /** patch one or more fields and write the resulting URL (a new history entry for a collection or place change, else replaced). */
  set(patch: Partial<Sel>): void;
  /** replace the whole `Sel` (defaults filled for any field `next` omits) and write the URL. */
  replace(next: Partial<Sel>): void;
}

/**
 * Create a `Sel` bound to the current URL, initialized by parsing `loc` once. Call this ONCE per
 * page (index.html / report.html); later phases' components read `.sel` and call `.set()`, which
 * mutates the reactive object and pushes the new URL via `history.replaceState` in the same tick, so
 * the URL and the in-memory `Sel` can never observably disagree.
 */
export function createSelStore(loc: UrlLike & { pathname: string }, alias?: AliasLookup): SelStore {
  const state = $state<Sel>(parseSel(loc, alias));

  // an old share link (`?collection=` naming the retired S3 bucket) was read as its storage-host form:
  // say so in the address bar now, touching nothing else of the url, so a link copied before the first
  // state change is already the one that keeps working
  const moved = searchWithCollection(loc.search, state.collection);
  if (moved !== null && typeof history !== "undefined") {
    history.replaceState(history.state, "", `${loc.pathname}${moved}${loc.hash}`);
  }

  function sync(mode: "push" | "replace" = "replace") {
    const { search, hash } = formatSel(state);
    const url = `${loc.pathname}${search}${hash}`;
    if (mode === "push") history.pushState(history.state, "", url);
    else history.replaceState(history.state, "", url);
  }

  // Back/Forward and a hand-edited hash: the URL is already the new view, so read it into the store
  // and write nothing back.
  function readUrl() {
    const next: Sel = { ...DEFAULT_SEL, ...parseSel(loc, alias) };
    for (const k of Object.keys(state) as (keyof Sel)[]) if (!(k in next)) delete state[k];
    Object.assign(state, next);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("popstate", readUrl);
    window.addEventListener("hashchange", readUrl);
  }

  return {
    get sel() {
      return state;
    },
    set(patch: Partial<Sel>) {
      const mode = historyMode(state, patch);
      Object.assign(state, patch);
      sync(mode);
    },
    replace(next: Partial<Sel>) {
      Object.assign(state, DEFAULT_SEL, next);
      sync();
    },
  };
}
