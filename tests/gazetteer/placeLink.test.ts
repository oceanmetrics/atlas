// PLC-10 (Atlas side): `?place=<id>`, another app's link to a gazetteer place (src/lib/gazetteer/placeLink.ts)
import { describe, expect, it } from "vitest";
import { linkPlaces, linkedPlaceIds, gazToken } from "../../src/lib/gazetteer/placeLink";
import { formatSel, parseSel } from "../../src/lib/state/codec";
import { decodePlaces } from "../../src/lib/geo/placeCodec";
import { INSTANCE } from "../../src/lib/brand/instance";

describe("linkPlaces", () => {
  it("adds the place by reference (no name) and selects it", () => {
    expect(linkPlaces(undefined, ["ONMS:FKNMS"])).toEqual({
      pl: "p.ONMS%3AFKNMS.",
      sel: "place:0",
    });
    expect(gazToken("MRGID:8371")).toBe("p.MRGID%3A8371.");
  });
  it("appends after the places already listed", () => {
    expect(linkPlaces("z.pa.GAA", ["MRGID:8371"])).toEqual({
      pl: "z.pa.GAA~p.MRGID%3A8371.",
      sel: "place:1",
    });
  });
  it("a place already in the list is selected, not added again (its name kept)", () => {
    expect(linkPlaces("z.pa.GAA~p.ONMS%3AFKNMS.Florida%20Keys", ["ONMS:FKNMS"])).toEqual({
      pl: "z.pa.GAA~p.ONMS%3AFKNMS.Florida%20Keys",
      sel: "place:1",
    });
  });
  it("a legacy id is made canonical; the key may repeat, the last is selected", () => {
    expect(linkPlaces(undefined, ["NMS:CINMS", "MRGID:8371"])).toEqual({
      pl: "p.ONMS%3ACINMS.~p.MRGID%3A8371.",
      sel: "place:1",
    });
  });
  it("an empty or too-long id is ignored; nothing usable is null", () => {
    expect(linkPlaces("z.pa.GAA", ["", "  ", `X:${"a".repeat(130)}`])).toBeNull();
  });
  it("a full list selects a place it already holds but adds none", () => {
    const full = Array.from({ length: 3 }, (_, i) => `p.X%3A${i}.`).join("~");
    expect(linkPlaces(full, ["X:9"], 3)).toBeNull();
    expect(linkPlaces(full, ["X:1"], 3)).toEqual({ pl: full, sel: "place:1" });
  });
});

describe("linkedPlaceIds", () => {
  it("the ids a link names, canonical, blanks dropped", () => {
    expect(linkedPlaceIds("?place=NMS:FKNMS&place=&place=MRGID%3A8371&c=x")).toEqual([
      "ONMS:FKNMS",
      "MRGID:8371",
    ]);
    expect(linkedPlaceIds("?c=x")).toEqual([]);
  });
});

describe("the URL parse (an instance with the place search reads ?place=; another ignores it)", () => {
  // Summarize on the rail and `places.search` not false (`__PLACE_SEARCH__`; MarineSensitivity has Summarize, no search)
  const withPlaces = INSTANCE.tools.includes("places") && INSTANCE.places.search !== false;
  it("?place=ONMS:FKNMS puts the place in #pl= and selects it; the key is never written back", () => {
    const sel = parseSel({ search: "?place=ONMS:FKNMS", hash: "" });
    if (!withPlaces) {
      expect(sel.pl).toBeUndefined();
      return;
    }
    expect(decodePlaces(sel.pl!)).toEqual([{ kind: "gaz", id: "ONMS:FKNMS", name: "" }]);
    expect(sel.sel).toBe("place:0");
    const { search, hash } = formatSel(sel);
    expect(search).not.toContain("place=");
    expect(search).toContain("sel=place:0");
    expect(hash).toContain("pl=p.ONMS");
  });
});
