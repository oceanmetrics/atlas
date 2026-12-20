// places/placeSearch.svelte.ts -- one place search, shared by the Places panel's "Add a place" field and the top bar's
// search (`TopPlaceSearch.svelte`; in the Species lens, the places part of the species search). The places index
// (`places_index.parquet`) is read once by the gazetteer client and searched locally; the lazy chunk and the file are
// fetched only when a field is first focused or typed in. Hits are folded by place (`resolve.ts#foldHits`): one row per
// place, the collections it is also in counted. The words of a hit are `hitWords` (plain, tested).
import type { GazHit } from "../lib/gazetteer/resolve";

export interface PlaceSearch {
  readonly query: string;
  readonly hits: GazHit[];
  readonly searching: boolean;
  /** a search has answered for the current query (so "no match" can be said). */
  readonly searched: boolean;
  readonly error: string | null;
  /** set the query; the search runs 200 ms after the last keystroke, an empty query clears. */
  set(value: string): void;
  /** read the index ahead of the first keystroke (on focus). */
  warm(): void;
  clear(): void;
}

export function createPlaceSearch(opts: { limit?: number; delayMs?: number } = {}): PlaceSearch {
  const limit = opts.limit ?? 8;
  const delay = opts.delayMs ?? 200;
  let query = $state("");
  let hits = $state.raw<GazHit[]>([]);
  let searching = $state(false);
  let searched = $state(false);
  let error = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let token = 0;
  let warm = false;

  async function run(value: string) {
    const mine = ++token;
    searching = true;
    try {
      const { searchGazetteer } = await import("../lib/gazetteer/resolve");
      const found = await searchGazetteer(value, { limit });
      if (mine !== token) return;
      hits = found;
      searched = true;
      error = null;
    } catch (e) {
      if (mine !== token) return;
      hits = [];
      error = (e as Error)?.message ?? "the gazetteer could not be reached";
    } finally {
      if (mine === token) searching = false;
    }
  }

  function set(value: string) {
    query = value;
    clearTimeout(timer);
    token++;
    if (!value.trim()) {
      hits = [];
      searched = false;
      searching = false;
      error = null;
      return;
    }
    timer = setTimeout(() => void run(value), delay);
  }

  return {
    get query() {
      return query;
    },
    get hits() {
      return hits;
    },
    get searching() {
      return searching;
    },
    get searched() {
      return searched;
    },
    get error() {
      return error;
    },
    set,
    warm() {
      if (warm) return;
      warm = true;
      void import("../lib/gazetteer/resolve")
        .then((m) => m.searchGazetteer("", { limit: 1 }))
        .catch(() => {
          warm = false; // unreachable: the next focus tries again
        });
    },
    clear() {
      set("");
    },
  };
}
