// the lazy half of the `p.` token: fetch a place by id from collection parquet (the REAL
// @oceanmetrics/places client against committed fixtures over local HTTP), and what happens when the gazetteer is
// unreachable. Fixture places (see tests/fixtures/gazetteer): FX:A-1 (a plain polygon at -124..-123),
// FX:PM (a MultiPolygon cut at +/-180: 170..180, -180..-170 and a detached -165..-164 part),
// AOA:N1 (a different collection, found through layers.json).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GazetteerError,
  creditsForPlaces,
  loadPickLayers,
  pickerClient,
  resolveGazPlace,
  type GazetteerClient,
} from "../../src/lib/gazetteer/resolve";
import { createClient } from "@oceanmetrics/places";
import { analysisGeometry } from "../../src/lib/geo/analysisGeometry";
import { isUnwrapped } from "../../src/lib/geo/unwrap";
import { bboxOf, type AreaGeometry } from "../../src/lib/geo/types";
import { PICKER_FIXTURES, serveFixtures } from "./server";

let srv: Awaited<ReturnType<typeof serveFixtures>>;
let client: GazetteerClient;
beforeAll(async () => {
  srv = await serveFixtures();
  client = createClient({ base: srv.base });
});
afterAll(() => srv.close());

describe("resolveGazPlace", () => {
  it("fetches a place by id and returns its analysis geometry and name", async () => {
    const r = await resolveGazPlace("FX:A-1", client);
    expect(r.id).toBe("FX:A-1");
    expect(r.name).toBe("Alpha lease");
    expect(bboxOf(r.geometry)).toEqual([-124, 33, -123, 34]);
  });

  it("finds a place in a collection other than the first through layers.json", async () => {
    const r = await resolveGazPlace("AOA:N1", client);
    expect(r.name).toBe("Northern aquaculture area");
    expect(bboxOf(r.geometry)).toEqual([-123, 36, -122, 37]);
  });

  it("UNWRAPS an antimeridian-split place: contiguous longitudes past 180, no wrapped ring", async () => {
    const r = await resolveGazPlace("FX:PM", client);
    const [x0, , x1] = bboxOf(r.geometry);
    // 170..180 stays, -180..-170 becomes 180..190, and the detached -165..-164 part 195..196
    expect(x0).toBe(170);
    expect(x1).toBe(196);
    expect(isUnwrapped(r.geometry)).toBe(true);
  });

  it("regression BOEM:PA:ALB: a place cut short of 180 (at +/-179.9998) is framed as one place", async () => {
    // the client's unwrap tests the cut to 1e-6 and returns ALB as stored: parts at both ends of the map
    const stub: GazetteerClient = {
      ...client,
      getPlace: async (id) => ({
        type: "Feature",
        id,
        properties: { name: "Aleutian Basin" },
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [173.5, 56],
                [179.9998, 56],
                [179.9998, 59],
                [173.5, 59],
                [173.5, 56],
              ],
            ],
            [
              [
                [-179.9998, 56.5],
                [-174, 56.5],
                [-174, 58],
                [-179.9998, 58],
                [-179.9998, 56.5],
              ],
            ],
          ],
        } as AreaGeometry,
      }),
    };
    const r = await resolveGazPlace("BOEM:PA:ALB", stub);
    expect(bboxOf(r.geometry)).toEqual([173.5, 56, 186, 59]); // was -179.9998..179.9998: the globe
    expect(isUnwrapped(r.geometry)).toBe(true);
    expect(analysisGeometry(r.geometry)).toEqual(r.geometry);
  });

  it("is already the geometry analyses run on: analysisGeometry() of it is a fixed point", async () => {
    const r = await resolveGazPlace("FX:PM", client);
    expect(analysisGeometry(r.geometry)).toEqual(r.geometry);
  });

  it("an id nobody has is a not-found error naming the id", async () => {
    const err = await resolveGazPlace("FX:NOPE", client).catch((e) => e);
    expect(err).toBeInstanceOf(GazetteerError);
    expect(err.code).toBe("not-found");
    expect(err.message).toContain("FX:NOPE");
  });

  it("an unreachable gazetteer is an 'unreachable' error with a sentence for the user", async () => {
    const down = createClient({ base: "http://127.0.0.1:1/" });
    const err = await resolveGazPlace("FX:A-1", down).catch((e) => e);
    expect(err).toBeInstanceOf(GazetteerError);
    expect(err.code).toBe("unreachable");
    expect(err.message).toMatch(/Couldn't reach the places gazetteer/);
  });

  it("a non-area feature is refused rather than analysed", async () => {
    const stub: GazetteerClient = {
      ...client,
      getPlace: async (id) => ({
        type: "Feature",
        id,
        properties: { name: "A point" },
        geometry: { type: "Point", coordinates: [1, 2] },
      }),
    };
    const err = await resolveGazPlace("X:1", stub).catch((e) => e);
    expect(err.code).toBe("not-area");
  });

  it("falls back to the id as the name when the collection carries none", async () => {
    const stub: GazetteerClient = {
      ...client,
      getPlace: async (id) => ({
        type: "Feature",
        id,
        properties: {},
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 0],
            ],
          ],
        } as AreaGeometry,
      }),
    };
    expect((await resolveGazPlace("X:2", stub)).name).toBe("X:2");
  });
});

describe("the built-in sanctuary collection's ids do not need layers.json", () => {
  it("ONMS: (and a legacy NMS:) ids are read from `noaa_sanctuaries` directly (slug hint); MRGID:/PSGID: no longer are", async () => {
    const calls: unknown[] = [];
    const stub: GazetteerClient = {
      ...client,
      getPlace: async (id, opts) => {
        calls.push(opts);
        return {
          type: "Feature",
          id,
          properties: { name: "Sanctuary" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-120, 33],
                [-119, 33],
                [-119, 34],
                [-120, 33],
              ],
            ],
          },
        };
      },
    };
    await resolveGazPlace("ONMS:CINMS", stub);
    expect(calls).toEqual([{ unwrap: true, slug: "noaa_sanctuaries" }]);
    calls.length = 0;
    await resolveGazPlace("NMS:CINMS", stub);
    expect(calls).toEqual([{ unwrap: true, slug: "noaa_sanctuaries" }]);
    calls.length = 0;
    await resolveGazPlace("MRGID:8439", stub);
    expect(calls).toEqual([{ unwrap: true }]);
    calls.length = 0;
    await resolveGazPlace("BOEM:OCS-P 0562", stub);
    expect(calls).toEqual([{ unwrap: true }]); // everything else goes through the manifest
  });

  it("falls back to the manifest lookup when the hinted collection does not hold the id", async () => {
    const calls: unknown[] = [];
    const stub: GazetteerClient = {
      ...client,
      getPlace: async (_id, opts) => {
        calls.push(opts);
        return opts?.slug ? null : await client.getPlace("FX:A-1", opts); // second call finds it
      },
    };
    const r = await resolveGazPlace("ONMS:MOVED", stub);
    expect(r.name).toBe("Alpha lease");
    expect(calls).toEqual([{ unwrap: true, slug: "noaa_sanctuaries" }, { unwrap: true }]);
  });
});

describe("loadPickLayers (layers.json)", () => {
  it("lists polygon layers with their credit", async () => {
    const layers = await loadPickLayers(client);
    expect(layers?.map((l) => l.slug)).toEqual(expect.arrayContaining(["fx_leases", "fx_aoa"]));
    const leases = layers!.find((l) => l.slug === "fx_leases")!;
    expect(leases.sourceLayer).toBe("fx_leases");
    expect(leases.attribution).toBe(
      "Fixture Agency, via MarineCadastre. Processed by Ocean Metrics.",
    );
  });

  it("re-bases the published storage.oceanmetrics.io PMTiles URL onto the data base", async () => {
    const layers = await loadPickLayers(client);
    const leases = layers!.find((l) => l.slug === "fx_leases")!;
    // the manifest says https://storage.oceanmetrics.io/gazetteer/...; the data base is the storage host itself
    // since catalog 0.6.0 (path-style S3 before the cutover of 2026-10-23)
    expect(leases.pmtiles).toBe(
      "https://storage.oceanmetrics.io/gazetteer/fx_leases/places.pmtiles",
    );
  });

  it("an unpublished manifest (403/404) degrades to null, never a throw", async () => {
    const missing = createClient({ base: srv.base + "missing/" });
    expect(await loadPickLayers(missing)).toBeNull();
  });

  it("client 0.5.1: an unlisted layer and a raster layer (no PMTiles of ours) are not offered", async () => {
    const manifest = {
      layers: [
        {
          slug: "fx_pub",
          title: "Public",
          geom_type: "MultiPolygon",
          pmtiles: "https://storage.oceanmetrics.io/gazetteer/fx_pub/places.pmtiles",
          source_layer: "fx_pub",
          attribution: "Pub.",
          access: "public",
        },
        {
          slug: "fx_hidden",
          title: "Hidden",
          geom_type: "MultiPolygon",
          pmtiles: "https://storage.oceanmetrics.io/gazetteer/fx_hidden/places.pmtiles",
          source_layer: "fx_hidden",
          attribution: "Hidden.",
          access: "unlisted",
        },
        {
          slug: "fx_raster",
          title: "Raster",
          kind: "raster",
          geom_type: "Polygon",
          pmtiles: null,
          source_layer: null,
          attribution: "",
          access: "public",
        },
      ],
    };
    const fetchStub = (async () =>
      new Response(JSON.stringify(manifest), {
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    const stubbed = createClient({ base: srv.base, fetch: fetchStub });
    expect((await loadPickLayers(stubbed))?.map((l) => l.slug)).toEqual(["fx_pub"]);
  });
});

describe("pickerClient: the client the place picker reads", () => {
  it("re-bases a row's PMTiles url onto the data base, as the Layers panel's, and passes the rest through", async () => {
    const rows = [
      { slug: "a", pmtiles: "https://storage.oceanmetrics.io/gazetteer/a/places.pmtiles" },
      { slug: "b", pmtiles: "https://elsewhere.example/b.pmtiles" },
      { slug: "c", kind: "raster", pmtiles: null },
    ];
    const seen: unknown[] = [];
    const stub = {
      listLayers: (opts?: unknown) => (seen.push(opts), Promise.resolve(rows)),
      loadIndex: () => Promise.resolve([{ place_id: "A:1" }]),
      search: (q: string) => Promise.resolve([{ place_id: q }]),
    } as unknown as GazetteerClient;
    const c = pickerClient(stub, "https://data.example/g/");
    const layers = await c.listLayers({ refresh: true });
    expect(layers.map((l) => l.pmtiles)).toEqual([
      "https://data.example/g/a/places.pmtiles",
      "https://elsewhere.example/b.pmtiles",
      null,
    ]);
    expect(seen).toEqual([{ refresh: true }]);
    // the manifest's own rows are not changed (the app's other readers share them)
    expect(rows[0].pmtiles).toBe("https://storage.oceanmetrics.io/gazetteer/a/places.pmtiles");
    expect(await c.loadIndex()).toEqual([{ place_id: "A:1" }]);
    expect(await c.search("Q")).toEqual([{ place_id: "Q" }]);
  });

  // places 0.7.0 / places-ui 0.3.0 (Atlas 0.16.0): the picker's search says "8 of 250 places" only through this
  it("passes the search's total on when the client has it, with the query and options as given", async () => {
    const asked: unknown[] = [];
    const stub = {
      listLayers: () => Promise.resolve([]),
      loadIndex: () => Promise.resolve([]),
      search: () => Promise.resolve([]),
      searchWithTotal: (q: string, opts?: unknown) => (
        asked.push([q, opts]),
        Promise.resolve({ hits: [{ place_id: "A:1" }], total: 250 })
      ),
    } as unknown as GazetteerClient;
    const c = pickerClient(stub, "https://data.example/g/");
    expect(typeof c.searchWithTotal).toBe("function");
    expect(await c.searchWithTotal!("bay", { limit: 8 })).toEqual({
      hits: [{ place_id: "A:1" }],
      total: 250,
    });
    expect(asked).toEqual([["bay", { limit: 8 }]]);
  });

  it("leaves the total out when the client has none, so the picker says '8 places' as before", () => {
    const stub = {
      listLayers: () => Promise.resolve([]),
      loadIndex: () => Promise.resolve([]),
      search: () => Promise.resolve([]),
    } as unknown as GazetteerClient;
    expect("searchWithTotal" in pickerClient(stub, "https://data.example/g/")).toBe(false);
  });

  it("the real client's total counts every match, not only the hits shown", async () => {
    const out = await pickerClient(client, srv.base).searchWithTotal!("lease", { limit: 2 });
    expect(out.hits).toHaveLength(2);
    expect(out.total).toBe(4); // Alpha, Bravo, Charlie and Zulu lease (the fixture index)
  });
});

describe("searchGazetteer: the client's one place search (places 0.7.0)", () => {
  it("REGRESSION: a misspelt word finds its place (one typo forgiven; 0.6.0 found nothing)", async () => {
    const { searchGazetteer } = await import("../../src/lib/gazetteer/resolve");
    const out = await searchGazetteer(
      "northen aquaculture",
      {},
      client as unknown as Parameters<typeof searchGazetteer>[2],
    );
    expect(out.map((h) => h.id)).toEqual(["AOA:N1"]);
  });
});

describe("creditsForPlaces", () => {
  it("uses each place's own credit from the index, deduplicated, 'Processed by' once", async () => {
    const line = await creditsForPlaces(["FX:A-1", "AOA:N1", "FX:B-2"], client);
    expect(line).toBe(
      "Fixture Agency, via MarineCadastre; NOAA AOA program. Processed by Ocean Metrics.",
    );
  });

  it("falls back to the built-in credit when the index cannot be read", async () => {
    const down = createClient({ base: srv.base + "missing/" });
    const line = await creditsForPlaces(["NMS:CINMS"], down);
    expect(line).toContain("National Marine Sanctuaries");
    expect(line).toContain("Processed by Ocean Metrics.");
  });

  it("no ids, no credit", async () => {
    expect(await creditsForPlaces([], client)).toBe("");
  });
});

// WP4: searching the places index (`search()` of the @oceanmetrics/places client) for areas to add by reference
describe("searchGazetteer: areas from the index, one per place_id", () => {
  const hit = (over: Record<string, unknown>) => ({
    place_id: "A:1",
    name: "Alpha",
    authority: "A",
    place_type: "lease",
    geom_type: "MultiPolygon",
    collection: "wind",
    bbox: [0, 0, 1, 1],
    centroid: [0.5, 0.5],
    area_km2: 12,
    license: null,
    attribution: "Credit.",
    version: null,
    updated: null,
    ...over,
  });
  const searcher = (rows: ReturnType<typeof hit>[]) => ({
    search: async () => rows as never,
  });

  it("points and lines are left out (a place is an area); an id in two collections is listed once", async () => {
    const { searchGazetteer } = await import("../../src/lib/gazetteer/resolve");
    const out = await searchGazetteer(
      "alpha",
      {},
      searcher([
        hit({}),
        hit({ place_id: "P:1", geom_type: "Point", name: "Pt" }),
        hit({ place_id: "L:1", geom_type: "MultiLineString", name: "Ln" }),
        hit({ collection: "pacific" }), // the same A:1, another collection
        hit({ place_id: "B:2", name: "Beta", geom_type: "Polygon" }),
        hit({ place_id: "N:1", name: "No type", geom_type: null }),
      ]),
    );
    expect(out.map((h) => [h.id, h.collection])).toEqual([
      ["A:1", "wind"],
      ["B:2", "wind"],
      ["N:1", "wind"],
    ]);
    expect(out[0]).toMatchObject({ name: "Alpha", areaKm2: 12, attribution: "Credit." });
  });

  it("an id too long for a p. token is dropped, and the limit applies after the filtering", async () => {
    const { searchGazetteer } = await import("../../src/lib/gazetteer/resolve");
    const rows = [
      hit({ place_id: `X:${"y".repeat(130)}` }),
      ...Array.from({ length: 5 }, (_, i) => hit({ place_id: `Z:${i}`, name: `Z${i}` })),
    ];
    const out = await searchGazetteer("z", { limit: 3 }, searcher(rows));
    expect(out.map((h) => h.id)).toEqual(["Z:0", "Z:1", "Z:2"]);
  });
});

// ATL-03: "Florida Keys" was eight hits, seven of them the same sanctuary (its copies in seven collections share a
// `group_id`); the rows below are the live index's, trimmed
describe("foldHits: one hit per place, its other collections in `also`", () => {
  const G = "mpa_inventory/MPAINV:NMS4";
  const row = (over: Record<string, unknown>) =>
    ({
      place_id: "X:1",
      name: "Florida Keys National Marine Sanctuary",
      authority: "X",
      place_type: "sanctuary",
      geom_type: "MultiPolygon",
      collection: "x",
      bbox: [-83, 24, -80, 26],
      centroid: [-81.5, 25],
      area_km2: 9900,
      attribution: "",
      group_id: G,
      ...over,
    }) as never;
  const keys = [
    row({ place_id: "MPAINV:NMS4", collection: "mpa_inventory" }),
    row({ place_id: "NMS:FKNMS", collection: "places", authority: "NMS" }),
    row({ place_id: "PSGID:NMS4", collection: "protectedseas" }),
    row({
      place_id: "ONMS:FKNMS",
      collection: "noaa_sanctuaries",
      authority: "ONMS",
      area_km2: 11764,
    }),
    row({ place_id: "NMFS:HAPC:20", collection: "nmfs_efh_hapc", name: "Florida Keys NMS HAPC" }),
    row({
      place_id: "NMFS:HAPC:181",
      collection: "nmfs_efh_hapc",
      name: "Florida Keys NMS HAPC 2",
    }),
    row({ place_id: "BOEM:FK", collection: "boem_x", name: "Florida Keys lease", group_id: null }),
  ];

  it("the seven copies are one hit: the sanctuary collection's, the other collections listed once each", async () => {
    const { foldHits } = await import("../../src/lib/gazetteer/resolve");
    const out = foldHits(keys, 8);
    expect(out.map((h) => [h.id, h.collection])).toEqual([
      ["ONMS:FKNMS", "noaa_sanctuaries"],
      ["BOEM:FK", "boem_x"],
    ]);
    expect(out[0].areaKm2).toBe(11764);
    // the legacy `places` copy is the hit itself under its old id: not listed as another collection
    expect(out[0].also).toEqual([
      { id: "MPAINV:NMS4", collection: "mpa_inventory" },
      { id: "PSGID:NMS4", collection: "protectedseas" },
      { id: "NMFS:HAPC:20", collection: "nmfs_efh_hapc" },
      { id: "NMFS:HAPC:181", collection: "nmfs_efh_hapc" },
    ]);
    expect(out[1].also).toEqual([]);
  });

  it("a legacy `places` row with no canonical row beside it is offered under its canonical id", async () => {
    const { foldHits } = await import("../../src/lib/gazetteer/resolve");
    const out = foldHits([row({ place_id: "NMS:CINMS", collection: "places", group_id: null })], 8);
    expect(out.map((h) => [h.id, h.collection])).toEqual([["ONMS:CINMS", "noaa_sanctuaries"]]);
  });

  it("the limit counts folded hits", async () => {
    const { foldHits } = await import("../../src/lib/gazetteer/resolve");
    expect(foldHits(keys, 1).map((h) => h.id)).toEqual(["ONMS:FKNMS"]);
  });

  it("searchGazetteer over-fetches so a folded group does not starve the list", async () => {
    const { searchGazetteer } = await import("../../src/lib/gazetteer/resolve");
    const asked: unknown[] = [];
    const out = await searchGazetteer(
      "florida keys",
      { limit: 2 },
      {
        search: async (_q: string, o: unknown) => {
          asked.push(o);
          return keys as never;
        },
      },
    );
    expect(asked).toEqual([{ limit: 2 * 8 + 40 }]);
    expect(out).toHaveLength(2);
  });
});

// the place picker's table: every place of one collection, from the places index
describe("listCollectionPlaces: the places of one collection, by name", () => {
  const hit = (over: Record<string, unknown>) => ({
    place_id: "A:1",
    name: "Alpha",
    authority: "A",
    place_type: "lease",
    geom_type: "MultiPolygon",
    collection: "wind",
    bbox: [0, 0, 1, 1],
    centroid: [0.5, 0.5],
    area_km2: 12,
    ...over,
  });

  it("asks the index for the collection with an empty query, and returns id, name, area and bbox sorted by name", async () => {
    const { listCollectionPlaces, MAX_PICK_ROWS } = await import("../../src/lib/gazetteer/resolve");
    const calls: unknown[] = [];
    const out = await listCollectionPlaces(
      "wind",
      {},
      {
        search: async (q, opts) => {
          calls.push([q, opts]);
          return [
            hit({ place_id: "Z:9", name: "zulu", area_km2: 900 }),
            hit({}),
            hit({ place_id: "B:2", name: "Bravo", bbox: [177, 1, 199, 2], area_km2: null }),
          ] as never;
        },
      },
    );
    expect(calls).toEqual([["", { collection: "wind", limit: MAX_PICK_ROWS }]]);
    expect(out).toEqual([
      { id: "A:1", name: "Alpha", areaKm2: 12, bbox: [0, 0, 1, 1] },
      { id: "B:2", name: "Bravo", areaKm2: null, bbox: [177, 1, 199, 2] },
      { id: "Z:9", name: "zulu", areaKm2: 900, bbox: [0, 0, 1, 1] },
    ]);
  });

  it("a row of another collection or a repeated id is left out; a bbox that is not numbers is none", async () => {
    const { listCollectionPlaces } = await import("../../src/lib/gazetteer/resolve");
    const out = await listCollectionPlaces(
      "wind",
      {},
      {
        search: async () =>
          [
            hit({}),
            hit({ name: "Alpha again" }),
            hit({ place_id: "X:1", collection: "pacific" }),
            hit({ place_id: "N:1", name: "No box", bbox: [0, 0, Number.NaN, 1] }),
            hit({ place_id: "N:2", name: "Null box", bbox: null }),
          ] as never,
      },
    );
    expect(out.map((r) => [r.id, r.bbox])).toEqual([
      ["A:1", [0, 0, 1, 1]],
      ["N:1", null],
      ["N:2", null],
    ]);
  });

  it("areasOnly keeps what can be a place of the list: areas whose id fits a p. token", async () => {
    const { listCollectionPlaces } = await import("../../src/lib/gazetteer/resolve");
    const rows = [
      hit({}),
      hit({ place_id: "P:1", name: "Pt", geom_type: "Point" }),
      hit({ place_id: "L:1", name: "Ln", geom_type: "MultiLineString" }),
      hit({ place_id: "N:1", name: "No type", geom_type: null }),
      hit({ place_id: `X:${"y".repeat(130)}`, name: "Too long" }),
    ];
    const searcher = { search: async () => rows as never };
    expect(
      (await listCollectionPlaces("wind", { areasOnly: true }, searcher)).map((r) => r.id),
    ).toEqual(["A:1", "N:1"]);
    // the Layers panel lists every place the map draws: points, lines and long ids too
    expect(await listCollectionPlaces("wind", {}, searcher)).toHaveLength(5);
  });

  it("reads the real index (the picker's fixture tree): one collection's places, by name, nothing of another", async () => {
    const { listCollectionPlaces } = await import("../../src/lib/gazetteer/resolve");
    const picker = await serveFixtures(PICKER_FIXTURES);
    try {
      const real = createClient({ base: picker.base });
      const rows = await listCollectionPlaces("fx_picker", { areasOnly: true }, real as never);
      expect(rows.map((r) => [r.id, r.name])).toEqual([
        ["FXP:BAY", "Bay Canyon Area"],
        ["FXP:CHAN", "Channel Shelf Area"],
        ["FXP:GULF", "Gulf Banks Area"],
        ["FXP:ISLE", "Isle Shoal Area"],
        ["FXP:KEYS", "Keys Reef Area"],
      ]);
      expect(rows[4]).toEqual({
        id: "FXP:KEYS",
        name: "Keys Reef Area",
        areaKm2: 66467,
        bbox: [-83, 24, -80, 26],
      });
      expect((await listCollectionPlaces("fx_other", {}, real as never)).map((r) => r.id)).toEqual([
        "FXO:ONE",
        "FXO:TWO",
      ]);
      expect(await listCollectionPlaces("no_such_collection", {}, real as never)).toEqual([]);
      // the index is one GET, read once for every collection
      expect(picker.requests.filter((r) => r.includes("places_index.parquet"))).toHaveLength(1);
    } finally {
      await picker.close();
    }
  });

  it("an unreachable index rejects, so the picker can offer a retry", async () => {
    const { listCollectionPlaces } = await import("../../src/lib/gazetteer/resolve");
    const down = createClient({ base: "http://127.0.0.1:9/" });
    await expect(listCollectionPlaces("fx_picker", {}, down as never)).rejects.toBeTruthy();
  });
});
