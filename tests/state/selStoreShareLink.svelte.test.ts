// The address bar of an old share link, through the REAL sel store (the "runes" project): a `?collection=` that
// names the retired S3 bucket is read as its storage-host form, and the store writes that form back ONCE at
// start, with `history.replaceState`, changing nothing else of the url (`ui=` and `tool=`, which `Sel` does not
// hold, and the fragment keep their bytes). So Share, which copies the page url, hands out a link that keeps
// working after the bucket is gone, before any state change. A link already in that form, and a page without
// a share link, are not written at start. tests/catalog/shareLinkStorage.test.ts holds the pure rules.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

const { createSelStore } = await import("../../src/lib/state/sel.svelte");

const KEY = "atlas-restricted/0123456789ABCDEFGHJKMNPQRS/demo_raster/collection.json"; // a made-up folder
const OLD = `https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/${KEY}`;
const OLD_VIRTUAL = `https://oceanmetrics.io-public.s3.amazonaws.com/${KEY}`;
const NEW = `https://storage.oceanmetrics.io/${KEY}`;

let replaceState: Mock;
let pushState: Mock;
beforeEach(() => {
  replaceState = vi.fn();
  pushState = vi.fn();
  vi.stubGlobal("history", { state: { kept: 1 }, replaceState, pushState });
});
afterEach(() => vi.unstubAllGlobals());

const at = (search: string, hash = "") => ({ pathname: "/atlas/", search, hash });

describe("createSelStore: an old share link is rewritten in the address bar at start", () => {
  it("the S3 link becomes the storage-host link; the other pairs, the fragment and history.state are kept", () => {
    for (const old of [OLD, OLD_VIRTUAL, encodeURIComponent(OLD)]) {
      replaceState.mockClear();
      const store = createSelStore(
        at(`?c=demo_raster&collection=${old}&ui=t.layers~d.r&tool=report`, "#t=My%20report"),
      );
      expect(store.sel.collection).toBe(NEW);
      expect(replaceState).toHaveBeenCalledTimes(1);
      expect(replaceState).toHaveBeenCalledWith(
        { kept: 1 },
        "",
        `/atlas/?c=demo_raster&collection=${NEW}&ui=t.layers~d.r&tool=report#t=My%20report`,
      );
    }
  });

  it("a link already on the storage host, another host's link and no link at all write nothing at start", () => {
    for (const search of [
      `?collection=${NEW}`,
      `?collection=${encodeURIComponent(NEW)}&c=demo_raster`,
      "?collection=https://private.example/x/collection.json",
      "?c=biotrack_indicators",
      "?collection=http%3A%2F%2Fx.example%2Fc.json", // refused: not a link the app follows
      "",
    ]) {
      createSelStore(at(search));
    }
    expect(replaceState).not.toHaveBeenCalled();
    expect(pushState).not.toHaveBeenCalled();
  });

  it("the first state change writes the same link (formatSel), so the two never disagree", () => {
    const store = createSelStore(at(`?collection=${encodeURIComponent(OLD)}`));
    store.set({ c: "demo_raster" });
    // the rewrite at start replaces the entry; a change of collection is a step of its own (historyMode)
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(pushState).toHaveBeenCalledTimes(1);
    const written = [...replaceState.mock.calls, ...pushState.mock.calls].map((c) => String(c[2]));
    expect(written[0]).toBe(`/atlas/?collection=${NEW}`);
    expect(written[1]).toContain(`collection=${NEW}`);
    for (const url of written) expect(url).not.toMatch(/amazonaws|oceanmetrics\.io-public/);
  });
});
