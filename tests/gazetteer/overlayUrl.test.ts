import { describe, expect, it } from "vitest";
import {
  DEFAULT_OVERLAYS,
  MAX_SUBSET_IDS,
  chosenOv,
  effectiveOv,
  formatOv,
  formatOvSubsets,
  parseFilter,
  parseOv,
  parseOvSubsets,
  toggledOv,
  withOvSubset,
} from "../../src/lib/gazetteer/overlayUrl";
import { formatSel, parseSel } from "../../src/lib/state/codec";

const loc = (search: string) => ({ search, hash: "" });

describe("?ov= (overlay set) grammar", () => {
  it("the default set is empty (2026-10-15: no overlay on by default)", () => {
    expect([...DEFAULT_OVERLAYS]).toEqual([]);
  });
  it("absent key = default (undefined) = none; the default set is never written", () => {
    expect(parseOv(null)).toBeUndefined();
    expect(effectiveOv(undefined)).toEqual(DEFAULT_OVERLAYS);
    expect(formatOv(undefined)).toBeNull();
    expect(formatOv([])).toBeNull(); // none IS the default now, so it is not written either
  });
  it("present and empty (`ov=`) reads as none and collapses to the default on write", () => {
    expect(parseOv("")).toEqual([]);
    expect(formatOv(parseOv(""))).toBeNull();
  });
  it("a list round-trips in order; duplicates and malformed slugs are dropped", () => {
    expect(parseOv("a_b,c-d")).toEqual(["a_b", "c-d"]);
    expect(parseOv("a,a, b ,Bad Slug,../x,,UPPER")).toEqual(["a", "b"]);
    expect(formatOv(["x", "y"])).toBe("x,y");
  });
  it("toggling: on adds, off removes, and returning to the (empty) default collapses to undefined", () => {
    expect(toggledOv(undefined, "mpa_inventory", true)).toEqual(["mpa_inventory"]);
    expect(toggledOv(["noaa_sanctuaries", "mpa_inventory"], "noaa_sanctuaries", false)).toEqual([
      "mpa_inventory",
    ]);
    expect(toggledOv(["a"], "a", true)).toEqual(["a"]); // already on: no change
    expect(toggledOv(["a"], "a", false)).toBeUndefined(); // back to the default set
    expect(toggledOv(undefined, "a", false)).toBeUndefined(); // off when already off
  });
  it("?filter=places is the only filter value", () => {
    expect(parseFilter("places")).toBe("places");
    expect(parseFilter("everything")).toBeUndefined();
    expect(parseFilter(null)).toBeUndefined();
  });
});

describe("URL round trip through the Sel codec", () => {
  it("the default view writes neither ov nor filter", () => {
    const sel = parseSel(loc(""));
    expect(sel.ov).toBeUndefined();
    expect(sel.filter).toBeUndefined();
    expect(formatSel(sel).search).toBe("");
  });
  it("?ov=a,b round-trips verbatim (commas stay readable)", () => {
    const sel = parseSel(loc("?ov=noaa_sanctuaries,mpa_inventory"));
    expect(sel.ov).toEqual(["noaa_sanctuaries", "mpa_inventory"]);
    expect(formatSel(sel).search).toBe("?ov=noaa_sanctuaries,mpa_inventory");
  });
  it("?ov= (none) reads as none and writes nothing, because none is the default", () => {
    const sel = parseSel(loc("?ov="));
    expect(sel.ov).toEqual([]);
    expect(formatSel(sel).search).toBe("");
  });
  it("an old link with the former default pair stays an explicit pair (it is no longer the default)", () => {
    const sel = parseSel(loc("?ov=boem_wind_leases,noaa_sanctuaries"));
    expect(formatSel(sel).search).toBe("?ov=boem_wind_leases,noaa_sanctuaries");
  });
  it("?filter=places round-trips; any other value is ignored", () => {
    const sel = parseSel(loc("?filter=places&ov=x"));
    expect(sel.filter).toBe("places");
    expect(formatSel(sel).search).toBe("?ov=x&filter=places");
    expect(parseSel(loc("?filter=nope")).filter).toBeUndefined();
  });
});

// the place picker's per-collection subsets: `ovp=` (only these places) and `ovx=` (all but these)
describe("?ovp= / ?ovx= (single places of a place layer) grammar", () => {
  it("absent keys are no subset: every place of every collection, as before the picker", () => {
    expect(parseOvSubsets(null, null)).toBeUndefined();
    expect(formatOvSubsets(undefined)).toEqual({ ovp: null, ovx: null });
    expect(formatOvSubsets({})).toEqual({ ovp: null, ovx: null });
  });

  it("ovp lists the only places drawn of each collection; the slug ends at the first colon", () => {
    expect(
      parseOvSubsets("noaa_sanctuaries:ONMS:FKNMS,ONMS:CINMS;mpa_inventory:MPA:12", null),
    ).toEqual({
      noaa_sanctuaries: { mode: "only", ids: ["ONMS:FKNMS", "ONMS:CINMS"] },
      mpa_inventory: { mode: "only", ids: ["MPA:12"] },
    });
  });

  it("ovx lists the places left out", () => {
    expect(parseOvSubsets(null, "protectedseas_mpa:PSGID:1,PSGID:2")).toEqual({
      protectedseas_mpa: { mode: "except", ids: ["PSGID:1", "PSGID:2"] },
    });
  });

  it("both keys together; a collection named in both is read from ovp", () => {
    expect(parseOvSubsets("a:X:1", "b:Y:1;a:X:2")).toEqual({
      a: { mode: "only", ids: ["X:1"] },
      b: { mode: "except", ids: ["Y:1"] },
    });
  });

  it("writes pairs sorted by slug, ids in the order given, each key only when it has something to say", () => {
    expect(
      formatOvSubsets({
        zeta: { mode: "only", ids: ["Z:2", "Z:1"] },
        alpha: { mode: "only", ids: ["A:1"] },
        mid: { mode: "except", ids: ["M:9"] },
      }),
    ).toEqual({ ovp: "alpha:A:1;zeta:Z:2,Z:1", ovx: "mid:M:9" });
    expect(formatOvSubsets({ a: { mode: "except", ids: ["X"] } })).toEqual({
      ovp: null,
      ovx: "a:X",
    });
  });

  it("an id with a comma, a semicolon or a percent sign survives the round trip", () => {
    const subsets = {
      odd: { mode: "only" as const, ids: ["A,B", "C;D", "50%", "E:F G", "%2C", "Kūkiʻo"] },
    };
    const { ovp, ovx } = formatOvSubsets(subsets);
    expect(ovp).toBe("odd:A%2CB,C%3BD,50%25,E:F G,%252C,Kūkiʻo");
    expect(parseOvSubsets(ovp, ovx)).toEqual(subsets);
  });

  it("malformed pairs are dropped, never thrown on", () => {
    expect(parseOvSubsets("", "")).toBeUndefined();
    expect(parseOvSubsets("no-colon;:noslug;Bad Slug:X;../x:Y;ok:", null)).toBeUndefined();
    expect(parseOvSubsets("ok:A,,  ,B;;", null)).toEqual({ ok: { mode: "only", ids: ["A", "B"] } });
  });

  it("duplicate ids are written once, and a collection named twice in one key is read once", () => {
    expect(parseOvSubsets("a:X,X,Y;a:Z", null)).toEqual({ a: { mode: "only", ids: ["X", "Y"] } });
  });

  it("a link carries at most MAX_SUBSET_IDS places of a collection: the rest are dropped on read and on write", () => {
    expect(MAX_SUBSET_IDS).toBe(100);
    const ids = Array.from({ length: 150 }, (_, i) => `P:${i}`);
    const read = parseOvSubsets(`big:${ids.join(",")}`, null)!;
    expect(read.big.ids).toEqual(ids.slice(0, 100));
    const written = formatOvSubsets({ big: { mode: "only", ids } }).ovp!;
    expect(written.split(":").slice(1).join(":").split(",")).toHaveLength(100);
  });

  it("an id longer than 200 characters is dropped", () => {
    expect(parseOvSubsets(`a:${"x".repeat(201)},ok`, null)).toEqual({
      a: { mode: "only", ids: ["ok"] },
    });
  });

  it("withOvSubset sets, replaces and clears one collection's subset", () => {
    const one = withOvSubset(undefined, "a", { mode: "only", ids: ["X"] });
    expect(one).toEqual({ a: { mode: "only", ids: ["X"] } });
    const two = withOvSubset(one, "b", { mode: "except", ids: ["Y"] });
    expect(two).toEqual({ a: { mode: "only", ids: ["X"] }, b: { mode: "except", ids: ["Y"] } });
    expect(withOvSubset(two, "a", { mode: "except", ids: ["Z"] })?.a).toEqual({
      mode: "except",
      ids: ["Z"],
    });
    expect(withOvSubset(two, "a", null)).toEqual({ b: { mode: "except", ids: ["Y"] } });
    // nothing left is no key at all; a subset with no id is no subset
    expect(withOvSubset(one, "a", null)).toBeUndefined();
    expect(withOvSubset(one, "a", { mode: "only", ids: [] })).toBeUndefined();
    // the input is not changed
    expect(one).toEqual({ a: { mode: "only", ids: ["X"] } });
  });
});

describe("chosenOv: the picker's answer for one collection, as one URL write", () => {
  const subset = { mode: "only" as const, ids: ["ONMS:FKNMS"] };

  it("a subset switches the collection on and stores the subset", () => {
    expect(chosenOv(undefined, undefined, "noaa_sanctuaries", subset)).toEqual({
      ov: ["noaa_sanctuaries"],
      ovs: { noaa_sanctuaries: subset },
    });
  });

  it("'all' switches it on and drops its subset: every place again", () => {
    expect(
      chosenOv(["mpa_inventory"], { noaa_sanctuaries: subset }, "noaa_sanctuaries", "all"),
    ).toEqual({
      ov: ["mpa_inventory", "noaa_sanctuaries"],
      ovs: undefined,
    });
  });

  it("'none' switches it off and drops its subset", () => {
    expect(
      chosenOv(
        ["noaa_sanctuaries", "mpa_inventory"],
        { noaa_sanctuaries: subset },
        "noaa_sanctuaries",
        "none",
      ),
    ).toEqual({ ov: ["mpa_inventory"], ovs: undefined });
  });

  it("the other collections keep their order and their subsets", () => {
    const others = { mpa_inventory: { mode: "except" as const, ids: ["MPA:1"] } };
    expect(
      chosenOv(["mpa_inventory", "noaa_sanctuaries"], others, "noaa_sanctuaries", subset),
    ).toEqual({
      ov: ["mpa_inventory", "noaa_sanctuaries"],
      ovs: { ...others, noaa_sanctuaries: subset },
    });
  });
});

describe("the subset keys through the Sel codec", () => {
  it("an old link (ov= alone) reads as before: no subset, and is written back unchanged", () => {
    const sel = parseSel(loc("?ov=noaa_sanctuaries,mpa_inventory"));
    expect(sel.ov).toEqual(["noaa_sanctuaries", "mpa_inventory"]);
    expect(sel.ovs).toBeUndefined();
    expect(formatSel(sel).search).toBe("?ov=noaa_sanctuaries,mpa_inventory");
  });

  it("a subset link round-trips with its colons, commas and semicolons readable", () => {
    const search =
      "?ov=noaa_sanctuaries,mpa_inventory&ovp=noaa_sanctuaries:ONMS:CINMS,ONMS:FKNMS&ovx=mpa_inventory:MPA:1;zz:Q:2";
    const sel = parseSel(loc(search));
    expect(sel.ovs).toEqual({
      noaa_sanctuaries: { mode: "only", ids: ["ONMS:CINMS", "ONMS:FKNMS"] },
      mpa_inventory: { mode: "except", ids: ["MPA:1"] },
      zz: { mode: "except", ids: ["Q:2"] },
    });
    expect(formatSel(sel).search).toBe(search);
  });

  it("a subset is kept for a collection that is off, so switching it on again brings its places back", () => {
    const sel = parseSel(loc("?ovp=noaa_sanctuaries:ONMS:FKNMS"));
    expect(sel.ov).toBeUndefined();
    expect(sel.ovs).toEqual({ noaa_sanctuaries: { mode: "only", ids: ["ONMS:FKNMS"] } });
    expect(formatSel(sel).search).toBe("?ovp=noaa_sanctuaries:ONMS:FKNMS");
  });

  it("an id with reserved characters survives the whole URL", () => {
    const ovs = {
      odd: { mode: "only" as const, ids: ["A,B", "C;D", "50%", "x&y=z", "sp ace", "#h"] },
    };
    const { search } = formatSel({ ...parseSel(loc("")), ovs });
    expect(parseSel(loc(search)).ovs).toEqual(ovs);
  });

  it("a malformed value is ignored and not written back", () => {
    const sel = parseSel(loc("?ovp=;;:&ovx=nope"));
    expect(sel.ovs).toBeUndefined();
    expect(formatSel(sel).search).toBe("");
  });
});
