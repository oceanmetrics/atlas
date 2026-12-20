// the one sanctuary collection (noaa_sanctuaries, ONMS:<CODE>): an old link (the legacy `places`, NMS:<CODE>) is read as
// the place it always meant, key by key (src/lib/gazetteer/alias.ts), and the URL parse applies it (state/codec.ts)
import { describe, expect, it } from "vitest";
import {
  canonicalFilter,
  canonicalOv,
  canonicalOvStyle,
  canonicalOvs,
  canonicalPl,
  hideLegacyTwin,
} from "../../src/lib/gazetteer/alias";
import { formatSel, parseSel } from "../../src/lib/state/codec";
import { decodePlaces } from "../../src/lib/geo/placeCodec";

describe("canonicalPl: #pl= tokens", () => {
  it("a legacy sanctuary token gets the canonical id, its name kept", () => {
    expect(canonicalPl("p.NMS%3AFKNMS.Florida%20Keys")).toBe("p.ONMS%3AFKNMS.Florida%20Keys");
    expect(decodePlaces(canonicalPl("p.NMS%3ACINMS.")!)).toEqual([
      { kind: "gaz", id: "ONMS:CINMS", name: "" },
    ]);
  });
  it("every other token is kept byte for byte (a drawn place, a canonical id, another authority)", () => {
    const pl = "z.pa.GAA~p.ONMS%3AMBNMS.~p.MRGID%3A8371.~p.XNMS%3AA.~u.My%20area.0123abcd";
    expect(canonicalPl(pl)).toBe(pl);
  });
  it("mixed lists: only the legacy tokens change, in place", () => {
    expect(canonicalPl("p.MRGID%3A8371.~p.NMS%3APMNM.~z.pa.GAA")).toBe(
      "p.MRGID%3A8371.~p.ONMS%3APMNM.~z.pa.GAA",
    );
  });
  it("absent stays absent", () => {
    expect(canonicalPl(undefined)).toBeUndefined();
  });
});

describe("the overlay keys", () => {
  it("?ov=: the legacy slug becomes the canonical one, once", () => {
    expect(canonicalOv(["places", "mr_eez"])).toEqual(["noaa_sanctuaries", "mr_eez"]);
    expect(canonicalOv(["places", "noaa_sanctuaries"])).toEqual(["noaa_sanctuaries"]);
    expect(canonicalOv([])).toEqual([]);
    expect(canonicalOv(undefined)).toBeUndefined();
  });
  it("?ovp=/?ovx=: keyed by the canonical slug, ids canonical; the canonical collection's own entry wins", () => {
    expect(canonicalOvs({ places: { mode: "only", ids: ["NMS:FKNMS", "NMS:CINMS"] } })).toEqual({
      noaa_sanctuaries: { mode: "only", ids: ["ONMS:FKNMS", "ONMS:CINMS"] },
    });
    expect(
      canonicalOvs({
        places: { mode: "only", ids: ["NMS:FKNMS"] },
        noaa_sanctuaries: { mode: "except", ids: ["ONMS:PMNM"] },
        mr_eez: { mode: "only", ids: ["MRGID:8371"] },
      }),
    ).toEqual({
      noaa_sanctuaries: { mode: "except", ids: ["ONMS:PMNM"] },
      mr_eez: { mode: "only", ids: ["MRGID:8371"] },
    });
  });
  it("?ovs=: the legacy entry's slug and its single places' ids; other entries untouched", () => {
    expect(canonicalOvStyle("v1;places:c56b4e9,pd55e00NMS:CINMS,w3;mr_eez:rviridis")).toBe(
      "v1;noaa_sanctuaries:c56b4e9,pd55e00ONMS:CINMS,w3;mr_eez:rviridis",
    );
    expect(canonicalOvStyle("fx_places:c56b4e9")).toBe("fx_places:c56b4e9");
    expect(canonicalOvStyle(undefined)).toBeUndefined();
  });
  it("?filter=coll:places becomes coll:noaa_sanctuaries; `places` (inside the list) is another filter", () => {
    expect(canonicalFilter("coll:places")).toBe("coll:noaa_sanctuaries");
    expect(canonicalFilter("coll:mr_eez")).toBe("coll:mr_eez");
    expect(canonicalFilter("places")).toBe("places");
  });
});

describe("hideLegacyTwin: the manifest offers the 18 sanctuaries once", () => {
  const rows = [
    { slug: "places", access: "public" },
    { slug: "noaa_sanctuaries", access: "public" },
    { slug: "mr_eez" },
  ];
  it("the legacy collection is unlisted while the canonical one is published", () => {
    expect(hideLegacyTwin(rows).map((r) => [r.slug, r.access])).toEqual([
      ["places", "unlisted"],
      ["noaa_sanctuaries", "public"],
      ["mr_eez", undefined],
    ]);
  });
  it("a manifest with only the legacy collection keeps it listed", () => {
    expect(hideLegacyTwin([rows[0], rows[2]])).toEqual([rows[0], rows[2]]);
  });
});

describe("the URL parse reads an old link as the canonical place (and writes it back canonical)", () => {
  it("#pl= and ?ov=/?ovp= of a link from before the move", () => {
    const sel = parseSel({
      search: "?ov=places&ovp=places:NMS:FKNMS&filter=coll:places",
      hash: "#pl=p.NMS%253AFKNMS.Florida%2520Keys",
    });
    expect(decodePlaces(sel.pl!)).toEqual([
      { kind: "gaz", id: "ONMS:FKNMS", name: "Florida Keys" },
    ]);
    expect(sel.ov).toEqual(["noaa_sanctuaries"]);
    expect(sel.ovs).toEqual({ noaa_sanctuaries: { mode: "only", ids: ["ONMS:FKNMS"] } });
    expect(sel.filter).toBe("coll:noaa_sanctuaries");
    const { search, hash } = formatSel(sel);
    expect(search).toContain("ov=noaa_sanctuaries");
    expect(search).toContain("ovp=noaa_sanctuaries:ONMS:FKNMS");
    expect(search).not.toMatch(/(^|[?&=,;])places\b/);
    expect(hash).toContain("ONMS");
    expect(hash).not.toMatch(/p\.NMS/);
  });
});
