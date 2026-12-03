// The areas that limited a model (src/lib/sdm/areas.ts, stac-sdm 1.1 `sdm:areas`): the row a panel shows per
// area, which areas the app can draw ("Show on map": a PMTiles asset that names its layer, nothing else), and
// which are on (`lim=`). One rule per test; a malformed entry is skipped without an error.
import { describe, expect, it } from "vitest";
import type { StacCollection, StacItem } from "../../../src/lib/catalog/types";
import {
  MASK_NOTE,
  MAX_IDS_SHOWN,
  UNTITLED_AREA,
  areaOverlayOf,
  areaOverlaysOf,
  areaRoles,
  areasOf,
  declaresAreas,
  gazetteerIdsText,
  linkParts,
  parseArea,
  readableScheme,
  shownAreaKeys,
  toggledLim,
} from "../../../src/lib/sdm/areas";
import { hasModelContext } from "../../../src/lib/sdm/diagnostics";
import { DEMO_BASE, demoCollection, demoItem } from "./demo";

const PMTILES = "application/vnd.pmtiles";
const coll = (extra: Record<string, unknown>): StacCollection =>
  ({
    type: "Collection",
    id: "c",
    "atlas:url": "https://data.test/c/collection.json",
    ...extra,
  }) as unknown as StacCollection;
const item = (
  properties: Record<string, unknown>,
  assets: Record<string, unknown> = {},
): StacItem =>
  ({
    type: "Feature",
    id: "i",
    properties,
    assets,
    links: [],
    "atlas:url": "https://data.test/c/items/i.json",
  }) as unknown as StacItem;
const tiles = (over: Record<string, unknown> = {}) => ({
  href: "./areas/mask.pmtiles",
  type: PMTILES,
  roles: ["area"],
  "pmtiles:layers": ["area"],
  ...over,
});

describe("the role chips", () => {
  it("Background and Mask by name, with what each means; any other role as it is written", () => {
    expect(areaRoles(["background", "mask", "calibration"])).toEqual([
      {
        role: "background",
        label: "Background",
        meaning: "Background or pseudo-absence points were drawn inside this area.",
      },
      {
        role: "mask",
        label: "Mask",
        meaning: "The predicted surface is kept only inside this area.",
      },
      { role: "calibration", label: "calibration" },
    ]);
  });

  it("a role is listed once, whatever its case; a value that is not a role is dropped", () => {
    expect(areaRoles(["Mask", "mask", "", 3, null, " background "]).map((r) => r.label)).toEqual([
      "Mask",
      "Background",
    ]);
    expect(areaRoles("mask")).toEqual([]);
    expect(areaRoles(undefined)).toEqual([]);
  });
});

describe("the title", () => {
  it("is the area's own title", () => {
    expect(
      parseArea({ roles: ["mask"], title: "Realms with a record", scheme: "marine_realms" })?.title,
    ).toBe("Realms with a record");
  });

  it("else a readable form of the scheme: the recommended ones by name, any other written out", () => {
    expect(parseArea({ roles: ["mask"], scheme: "marine_realms" })?.title).toBe("Marine realms");
    expect(readableScheme("fao_areas")).toBe("FAO major fishing areas");
    expect(readableScheme("iucn_range")).toBe("IUCN Red List range");
    expect(readableScheme("worms_distribution")).toBe("WoRMS distribution");
    expect(readableScheme("EEZ")).toBe("Exclusive economic zones");
    expect(readableScheme("longhurst_provinces")).toBe("Longhurst provinces");
    expect(readableScheme("my-own-set")).toBe("My own set");
  });

  it("else 'Limiting area'", () => {
    expect(parseArea({ roles: ["background"] })?.title).toBe(UNTITLED_AREA);
  });
});

describe("one row", () => {
  it("carries the description, the citation and the mask note's flag", () => {
    const row = parseArea({
      roles: ["background", "mask"],
      title: "Domain",
      description: " The cells at sea. ",
      citation: "A citation.",
    });
    expect(row).toEqual({
      roles: areaRoles(["background", "mask"]),
      title: "Domain",
      description: "The cells at sea.",
      citation: "A citation.",
      mask: true,
    });
    expect(parseArea({ roles: ["background"] })?.mask).toBe(false);
    expect(parseArea({ roles: ["MASK"] })?.mask).toBe(true);
    expect(MASK_NOTE).toContain("not the same as unsuitable");
  });

  it("DEGRADE: an entry that is not an area, or has no usable role, is skipped, never an error", () => {
    for (const bad of [
      null,
      "mask",
      3,
      [],
      {},
      { title: "No roles" },
      { roles: [] },
      { roles: [""] },
      { roles: "mask" },
    ])
      expect(parseArea(bad)).toBeNull();
  });
});

describe("the link to the geometry", () => {
  it("is the href, resolved against the document that wrote it", () => {
    const c = coll({});
    expect(
      parseArea({ roles: ["mask"], href: "https://example.org/realms.gpkg" }, [c])?.source,
    ).toEqual({
      url: "https://example.org/realms.gpkg",
      label: "Source of the geometry",
    });
    expect(parseArea({ roles: ["mask"], href: "./areas/realms.geojson" }, [c])?.source?.url).toBe(
      "https://data.test/c/areas/realms.geojson",
    );
  });

  it("else the file of its asset; an href wins over the asset's file", () => {
    const c = coll({
      assets: { area_mask: { href: "./mask.geojson", type: "application/geo+json" } },
    });
    expect(parseArea({ roles: ["mask"], asset: "area_mask" }, [c])?.source).toEqual({
      url: "https://data.test/c/mask.geojson",
      label: "Geometry file",
    });
    expect(
      parseArea({ roles: ["mask"], asset: "area_mask", href: "https://example.org/x" }, [c])?.source
        ?.url,
    ).toBe("https://example.org/x");
  });

  it("a link that is not http(s) is no link", () => {
    for (const href of [
      "javascript:alert(1)",
      "data:text/html,x",
      "mailto:someone",
      "ftp://example.org/x",
    ])
      expect(parseArea({ roles: ["mask"], href }, [coll({})])?.source).toBeUndefined();
    // a relative href with no document to resolve it against
    expect(parseArea({ roles: ["mask"], href: "./x.geojson" })?.source).toBeUndefined();
  });
});

describe("gazetteer and ids: shown as text and a link, not resolved", () => {
  it("names the gazetteer without its scheme, links it, and lists the ids as text", () => {
    const row = parseArea({
      roles: ["background"],
      scheme: "marine_realms",
      gazetteer: "https://example.org/places/",
      ids: ["marine_realms:3", 11, " x "],
    });
    expect(row?.gazetteer).toEqual({
      url: "https://example.org/places/",
      name: "example.org/places",
      ids: ["marine_realms:3", "11", "x"],
      more: 0,
    });
    expect(gazetteerIdsText(row!.gazetteer!)).toBe("ids marine_realms:3, 11, x");
    // no geometry comes of it: nothing to draw, no link to a file
    expect(row?.overlay).toBeUndefined();
    expect(row?.source).toBeUndefined();
  });

  it("a gazetteer that is not a URL is text alone; ids that are not strings or integers are dropped", () => {
    const row = parseArea({
      roles: ["mask"],
      gazetteer: "Marine Regions",
      ids: [8364, 1.5, null, {}, ""],
    });
    expect(row?.gazetteer).toEqual({ name: "Marine Regions", ids: ["8364"], more: 0 });
    expect(gazetteerIdsText(row!.gazetteer!)).toBe("id 8364");
  });

  it("a long list of ids is cut, and says how many more there are", () => {
    const ids = Array.from({ length: MAX_IDS_SHOWN + 3 }, (_, i) => i + 1);
    const g = parseArea({
      roles: ["mask"],
      gazetteer: "https://example.org/places",
      ids,
    })!.gazetteer!;
    expect(g.ids).toHaveLength(MAX_IDS_SHOWN);
    expect(g.more).toBe(3);
    expect(gazetteerIdsText(g)).toMatch(/^ids 1, 2, .*12 and 3 more$/);
    expect(gazetteerIdsText({ ids: [], more: 0 })).toBe("");
  });
});

describe("a citation's links", () => {
  it("a URL in the text is a link, the rest stays text, and the sentence's full stop is not part of the URL", () => {
    expect(
      linkParts(
        "Costello (2017). https://doi.org/10.1038/x. See also http://example.org/a, there.",
      ),
    ).toEqual([
      { text: "Costello (2017). " },
      { text: "https://doi.org/10.1038/x", url: "https://doi.org/10.1038/x" },
      { text: ". See also " },
      { text: "http://example.org/a", url: "http://example.org/a" },
      { text: ", there." },
    ]);
    expect(linkParts("No link here.")).toEqual([{ text: "No link here." }]);
    expect(linkParts("")).toEqual([]);
  });
});

describe("Show on map: only what the app can already draw", () => {
  it("a PMTILES asset that names its vector layer can be drawn", () => {
    expect(
      areaOverlayOf("area_mask", tiles() as never, "https://data.test/c/areas/mask.pmtiles"),
    ).toEqual({
      key: "area_mask",
      url: "https://data.test/c/areas/mask.pmtiles",
      sourceLayer: "area",
    });
    const c = coll({ assets: { area_mask: tiles() } });
    expect(parseArea({ roles: ["mask"], asset: "area_mask" }, [c])?.overlay).toEqual({
      key: "area_mask",
      url: "https://data.test/c/areas/mask.pmtiles",
      sourceLayer: "area",
    });
  });

  it("an asset of any other type (GeoJSON, GeoParquet, untyped) is NOT a PMTILES overlay: no toggle, a link", () => {
    for (const type of ["application/geo+json", "application/vnd.apache.parquet", undefined]) {
      const c = coll({ assets: { area_mask: tiles({ type }) } });
      const row = parseArea({ roles: ["mask"], asset: "area_mask" }, [c]);
      expect(row?.overlay).toBeUndefined();
      expect(row?.source?.label).toBe("Geometry file");
    }
  });

  it("no toggle without a layer name, for a key that cannot be a URL token, or a missing asset", () => {
    const row = (assets: Record<string, unknown>, asset: string) =>
      parseArea({ roles: ["mask"], asset }, [coll({ assets })]);
    expect(
      row({ area_mask: tiles({ "pmtiles:layers": undefined }) }, "area_mask")?.overlay,
    ).toBeUndefined();
    expect(
      row({ area_mask: tiles({ "pmtiles:layers": [] }) }, "area_mask")?.overlay,
    ).toBeUndefined();
    expect(row({ "area mask": tiles() }, "area mask")?.overlay).toBeUndefined();
    const missing = row({}, "area_mask");
    expect(missing?.overlay).toBeUndefined();
    expect(missing?.source).toBeUndefined();
    // the row itself stays
    expect(missing?.title).toBe(UNTITLED_AREA);
  });

  it("the asset is looked up in the document that carries the areas, then in the other one", () => {
    const c = coll({ assets: { area_mask: tiles({ href: "./from-collection.pmtiles" }) } });
    const own = item(
      { "sdm:areas": [{ roles: ["mask"], asset: "area_mask" }] },
      { area_mask: tiles({ href: "./from-item.pmtiles" }) },
    );
    expect(areasOf(own, c)[0].overlay?.url).toBe("https://data.test/c/items/from-item.pmtiles");
    // the Item lists the area, the Collection holds the file
    const borrowed = item({ "sdm:areas": [{ roles: ["mask"], asset: "area_mask" }] });
    expect(areasOf(borrowed, c)[0].overlay?.url).toBe(
      "https://data.test/c/from-collection.pmtiles",
    );
  });
});

describe("areasOf: the rows a panel shows", () => {
  it("is empty without the field, with an empty list, or when no entry is usable", () => {
    expect(areasOf(item({}), coll({}))).toEqual([]);
    expect(areasOf(null, null)).toEqual([]);
    expect(areasOf(item({}), coll({ "sdm:areas": "everywhere" }))).toEqual([]);
    expect(areasOf(item({}), coll({ "sdm:areas": [null, { title: "no roles" }] }))).toEqual([]);
    expect(declaresAreas(item({}), coll({}))).toBe(false);
    expect(declaresAreas(item({}), coll({ "sdm:areas": [] }))).toBe(false);
    expect(declaresAreas(item({}), coll({ "sdm:areas": [{ roles: ["mask"] }] }))).toBe(true);
  });

  it("skips the malformed entries and keeps the rest, in the document's order", () => {
    const rows = areasOf(
      item({}),
      coll({
        "sdm:areas": [{ roles: ["mask"], title: "A" }, 7, { roles: ["background"], title: "B" }],
      }),
    );
    expect(rows.map((r) => r.title)).toEqual(["A", "B"]);
  });

  it("the Item's own areas win over the Collection's", () => {
    const rows = areasOf(
      item({ "sdm:areas": [{ roles: ["mask"], title: "Item's" }] }),
      coll({ "sdm:areas": [{ roles: ["mask"], title: "Collection's" }] }),
    );
    expect(rows.map((r) => r.title)).toEqual(["Item's"]);
  });

  it("the demo collection: its domain by asset (drawable, a mask), its realms by gazetteer and ids", () => {
    const rows = areasOf(demoItem("present_m01"), demoCollection());
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      title: "Model domain (synthetic)",
      mask: true,
      overlay: { key: "area_domain", url: `${DEMO_BASE}areas/domain.pmtiles`, sourceLayer: "area" },
      source: { url: `${DEMO_BASE}areas/domain.pmtiles`, label: "Geometry file" },
    });
    expect(rows[0].roles.map((r) => r.label)).toEqual(["Background", "Mask"]);
    expect(rows[1]).toMatchObject({
      title: "Marine realms",
      mask: false,
      gazetteer: {
        url: "https://example.org/places",
        name: "example.org/places",
        ids: ["marine_realms:3", "marine_realms:11"],
      },
    });
    expect(rows[1].overlay).toBeUndefined();
    expect(areaOverlaysOf(rows).map((o) => o.key)).toEqual(["area_domain"]);
  });
});

describe("the trigger of the lazy chunk", () => {
  it("is a list of reviews or of areas on the Item or its Collection, nothing else", () => {
    expect(hasModelContext(item({}), coll({}))).toBe(false);
    expect(hasModelContext(null, null)).toBe(false);
    expect(hasModelContext(item({}), coll({ "sdm:areas": [] }))).toBe(false);
    expect(hasModelContext(item({}), coll({ "sdm:reviews": {} }))).toBe(false);
    expect(hasModelContext(item({}), coll({ "sdm:areas": [{ roles: ["mask"] }] }))).toBe(true);
    expect(hasModelContext(item({ "sdm:reviews": [{}] }), coll({}))).toBe(true);
    expect(hasModelContext(demoItem("present_m01"), demoCollection())).toBe(true);
    // a 1.0.0 collection has neither
    expect(hasModelContext(item({}), coll({ "sdm:predictors": ["depth"] }))).toBe(false);
  });
});

describe("which areas are on the map (lim=)", () => {
  const overlays = [
    { key: "a", url: "https://data.test/a.pmtiles", sourceLayer: "area" },
    { key: "b", url: "https://data.test/b.pmtiles", sourceLayer: "area" },
  ];

  it("none by default; the keys of lim= that this Item can draw, in the rows' order", () => {
    expect(shownAreaKeys(overlays, undefined)).toEqual([]);
    expect(shownAreaKeys(overlays, ["b", "gone", "a"])).toEqual(["a", "b"]);
    expect(shownAreaKeys([], ["a"])).toEqual([]);
  });

  it("a toggle adds or removes one key, drops the unknown ones, and none on is absent", () => {
    expect(toggledLim(overlays, undefined, "a", true)).toEqual(["a"]);
    expect(toggledLim(overlays, ["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggledLim(overlays, ["a", "b", "gone"], "a", false)).toEqual(["b"]);
    expect(toggledLim(overlays, ["a"], "a", false)).toBeUndefined();
    expect(toggledLim(overlays, undefined, "gone", true)).toBeUndefined();
  });

  it("two areas of one asset are one overlay", () => {
    const o = overlays[0];
    expect(
      areaOverlaysOf([
        { roles: [], title: "x", mask: false, overlay: o },
        { roles: [], title: "y", mask: true, overlay: o },
        { roles: [], title: "z", mask: false },
      ]),
    ).toEqual([o]);
  });
});
