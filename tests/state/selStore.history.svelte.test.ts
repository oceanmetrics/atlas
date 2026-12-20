// The store's history behaviour (ATL-07): a change of collection or of the places list pushes an entry,
// everything else replaces, and Back (`popstate`) reads the URL into the store without writing it back.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSelStore } from "../../src/lib/state/sel.svelte";

const listeners = new Map<string, () => void>();
let pushed: string[];
let replaced: string[];
let loc: { search: string; hash: string; pathname: string };

beforeEach(() => {
  pushed = [];
  replaced = [];
  listeners.clear();
  loc = { search: "?c=a", hash: "", pathname: "/" };
  vi.stubGlobal("history", {
    state: null,
    pushState: (_s: unknown, _t: string, url: string) => pushed.push(url),
    replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url),
  });
  vi.stubGlobal("window", {
    addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("createSelStore history (ATL-07)", () => {
  it("a new collection pushes one entry; a camera move replaces", () => {
    const store = createSelStore(loc);
    store.set({ c: "b" });
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toContain("c=b");
    expect(replaced).toHaveLength(0);
    store.set({ map: { lon: 1, lat: 2, zoom: 3 } });
    expect(pushed).toHaveLength(1);
    expect(replaced).toHaveLength(1);
  });
  it("selecting a feature replaces; adding a place pushes", () => {
    const store = createSelStore(loc);
    store.set({ sel: "place:0" });
    expect([pushed.length, replaced.length]).toEqual([0, 1]);
    store.set({ pl: "g1.abc" });
    expect([pushed.length, replaced.length]).toEqual([1, 1]);
  });
  it("popstate reads the URL into the store and writes nothing back", () => {
    const store = createSelStore(loc);
    store.set({ c: "b" });
    const writes = pushed.length + replaced.length;
    loc.search = "?c=a";
    listeners.get("popstate")!();
    expect(store.sel.c).toBe("a");
    expect(pushed.length + replaced.length).toBe(writes);
  });
});
