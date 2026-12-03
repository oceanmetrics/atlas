// The share links of the unlisted collections after the S3 freeze. A reviewer's link carries the url of a
// `collection.json` under `atlas-restricted/<ULID>/<name>/`; the links emailed before the freeze name the S3
// bucket (path-style, some virtual-hosted), and the Items of a raster collection name their COG there too.
// The same keys are served by the storage host, so:
//   (a) an old link is moved onto the build's storage host before any fetch (`validateCollectionUrl`, and the
//       loader again for a caller that did not validate);
//   (b) every url a loaded document names on the S3 host is moved the same way (`docOnStorage` in the loader):
//       the COG href titiler and the point read fetch, an absolute item link, the item index;
//   (c) the address bar, and so Share and every link built from the page url, carries the storage-host form
//       (`formatSel`, and `searchWithCollection` once at start);
//   (d) the view is restricted exactly as before: nothing of the link reaches analytics, a feedback issue or
//       the zero-backend issue link (also tests/feedback/restrictedCollection.test.ts).
// The folder ids below are made up (26 characters of Crockford base32, like a ULID); no real link is here.
import { describe, expect, it } from "vitest";
import { validateCollectionUrl } from "../../src/lib/catalog/base";
import { searchForAccess, viewAccess } from "../../src/lib/catalog/access";
import { rasterAssetOf } from "../../src/lib/catalog/assets";
import {
  assetUrl,
  loadCatalog,
  loadItems,
  unlistedEntryId,
  type CatalogCache,
} from "../../src/lib/catalog/load";
import { docOnStorage, STORAGE } from "../../src/lib/catalog/storage";
import { buildPageLocation, buildPagePath } from "../../src/lib/analytics/pageLocation";
import { buildFeedbackPayload } from "../../src/lib/feedback/payload";
import { githubIssueUrl } from "../../src/lib/feedback/githubIssue";
import { cogItemOf } from "../../src/lib/raster/cog";
import { titilerTileUrl } from "../../src/lib/raster/tiles";
import { formatSel, parseSel, searchWithCollection } from "../../src/lib/state/codec";
import { FIXTURE_BASE, fakeFetch, jsonResponse } from "./support";

const S3 = "https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public";
const S3_VIRTUAL = "https://oceanmetrics.io-public.s3.amazonaws.com";
const HOST = "https://storage.oceanmetrics.io";
const FOLDER = "atlas-restricted/0123456789ABCDEFGHJKMNPQRS/demo_raster";
const KEY = `${FOLDER}/collection.json`;
const OLD = `${S3}/${KEY}`;
const OLD_VIRTUAL = `${S3_VIRTUAL}/${KEY}`;
const NEW = `${HOST}/${KEY}`;
const DOI = "https://doi.org/10.25923/3znq-yx13";
const COG_TYPE = "image/tiff; application=geotiff; profile=cloud-optimized";
const loc = (search: string) => ({ search, hash: "" });
const names = (s: string) => /amazonaws|oceanmetrics\.io-public/.test(s);

// a raster collection as the pipeline published it before the freeze: relative links, and in each Item the
// COG by an absolute url on the S3 host (titiler fetches it by that url)
const collection = {
  type: "Collection",
  stac_version: "1.1.0",
  id: "demo_raster",
  title: "Demo raster (under review)",
  description: "x",
  license: "other",
  extent: { spatial: { bbox: [[-131, 30, -117, 49]] }, temporal: { interval: [[null, null]] } },
  assets: { thumbnail: { href: "./thumbnail.png" } },
  links: [
    { rel: "self", href: OLD },
    { rel: "item", href: "./items/a_density.json" },
    { rel: "item", href: `${S3_VIRTUAL}/${FOLDER}/items/b_density.json` },
    { rel: "cite-as", href: DOI },
  ],
};
const item = (id: string, cogHost: string) => ({
  type: "Feature",
  stac_version: "1.1.0",
  id,
  geometry: null,
  properties: { datetime: null, title: id },
  assets: {
    cog: { href: `${cogHost}/${FOLDER}/cog/${id}.tif`, type: COG_TYPE, roles: ["data"] },
    models: { href: "../models.csv" },
  },
  links: [{ rel: "collection", href: "../collection.json" }],
});
/** the storage host's files: what R2 serves, byte for byte what was on S3 (the S3 hrefs still inside) */
const FILES: Record<string, unknown> = {
  [NEW]: collection,
  [`${HOST}/${FOLDER}/items/a_density.json`]: item("a_density", S3),
  [`${HOST}/${FOLDER}/items/b_density.json`]: item("b_density", S3_VIRTUAL),
};
const serve = (files: Record<string, unknown>) => (url: string) =>
  url in files ? jsonResponse(files[url]) : undefined;

async function open(link: string, files = FILES) {
  const f = fakeFetch(serve(files));
  const cache: CatalogCache = new Map();
  const opts = { base: FIXTURE_BASE, fetchImpl: f.fetch, cache };
  const res = await loadCatalog({ ...opts, extraCollections: [link] });
  if (!res.ok) throw new Error("catalog failed");
  const entry = res.value.entries.find((e) => e.group === "unlisted")!;
  const items = entry.status === "ok" ? await loadItems(entry, opts) : null;
  if (items && !items.ok) throw new Error("items failed");
  return { f, entry, entries: res.value.entries, items: items?.value.items ?? [] };
}

describe("(a) an old share link is read from the build's storage host", () => {
  it("the default build reads storage.oceanmetrics.io", () => {
    expect(STORAGE).toBe(HOST);
  });

  it("validateCollectionUrl moves the S3 host, path-style and virtual-hosted, and keeps the key and the query", () => {
    expect(validateCollectionUrl(OLD)).toBe(NEW);
    expect(validateCollectionUrl(OLD_VIRTUAL)).toBe(NEW);
    expect(validateCollectionUrl(`${OLD}?v=2`)).toBe(`${NEW}?v=2`);
    expect(validateCollectionUrl(`  ${OLD}  `)).toBe(NEW);
    // a host and scheme in capitals are the same host
    expect(validateCollectionUrl(OLD.replace("https://s3.us-east-1", "HTTPS://S3.US-EAST-1"))).toBe(
      NEW,
    );
  });

  it("a link already on the storage host, and a link on any other host, are returned as given", () => {
    expect(validateCollectionUrl(NEW)).toBe(NEW);
    for (const other of [
      "https://private.example/biotrack/species/collection.json",
      `${S3}-x/${KEY}`, // another bucket whose name only begins like ours
      `https://s3.us-east-1.amazonaws.com/another-bucket/${KEY}`,
      `${HOST}.example.org/${KEY}`,
    ])
      expect(validateCollectionUrl(other)).toBe(other);
  });

  it("the strict rules still hold for an S3 link: http, credentials, a fragment and a non-json path are refused", () => {
    for (const bad of [
      OLD.replace("https://", "http://"),
      OLD.replace("https://", "https://user:pw@"),
      `${OLD}#frag`,
      `${S3}/${FOLDER}/`,
      `${S3}/${FOLDER}/values.parquet`,
    ])
      expect(validateCollectionUrl(bad)).toBeNull();
  });

  it("the link's state: parseSel reads an old link as the storage-host url", () => {
    for (const old of [OLD, OLD_VIRTUAL]) {
      expect(parseSel(loc(`?collection=${encodeURIComponent(old)}`)).collection).toBe(NEW);
      expect(parseSel(loc(`?c=demo_raster&collection=${old}&map=3/-120/35`)).collection).toBe(NEW);
    }
  });

  it("REGRESSION (the S3 freeze): opening an old link sends no request to S3, the collection and its items load from the storage host", async () => {
    for (const old of [OLD, OLD_VIRTUAL]) {
      const sel = parseSel(loc(`?collection=${encodeURIComponent(old)}`));
      const { f, entry, entries, items } = await open(sel.collection!);
      expect(entry).toMatchObject({
        id: "demo_raster",
        group: "unlisted",
        status: "ok",
        href: NEW,
      });
      expect(unlistedEntryId(entries)).toBe("demo_raster");
      expect(items.map((i) => i.id)).toEqual(["a_density", "b_density"]);
      expect(f.calls.filter(names)).toEqual([]);
      expect(f.calls).toContain(NEW);
      expect(f.calls).toContain(`${HOST}/${FOLDER}/items/a_density.json`);
      expect(f.calls).toContain(`${HOST}/${FOLDER}/items/b_density.json`);
    }
  });

  it("the loader moves the link itself too: a caller that passes the S3 url unvalidated still never asks S3", async () => {
    const { f, entry } = await open(OLD);
    expect(entry.href).toBe(NEW);
    expect(entry.status).toBe("ok");
    expect(f.calls.filter(names)).toEqual([]);
  });

  it("with only the S3 copy answering (the storage host refusing), the collection is unavailable: S3 is never the fallback", async () => {
    const { f, entry } = await open(OLD, { [OLD]: collection });
    expect(entry).toMatchObject({ group: "unlisted", status: "unavailable", href: NEW });
    expect(f.calls.filter(names)).toEqual([]);
  });
});

describe("(b) hrefs inside an unlisted collection that name the S3 host are moved the same way", () => {
  it("docOnStorage moves every string of a document that names the bucket, leaves other hosts and the input alone", () => {
    const doc = item("a_density", S3);
    const before = JSON.stringify(doc);
    const out = docOnStorage({ ...doc, links: [...doc.links, { rel: "cite-as", href: DOI }] });
    expect(out.assets.cog.href).toBe(`${HOST}/${FOLDER}/cog/a_density.tif`);
    expect(out.assets.models.href).toBe("../models.csv");
    expect(out.links.at(-1)).toEqual({ rel: "cite-as", href: DOI });
    expect(names(JSON.stringify(out))).toBe(false);
    expect(JSON.stringify(doc)).toBe(before);
    // numbers, nulls and nesting pass through
    expect(docOnStorage({ a: [1, null, { b: `see ${OLD_VIRTUAL} and ${DOI}` }] })).toEqual({
      a: [1, null, { b: `see ${NEW} and ${DOI}` }],
    });
  });

  it("the Item's COG, by an absolute S3 href, is the storage-host url everywhere the app reads it", async () => {
    const { items, entry } = await open(NEW);
    const [a, b] = items;
    const want = (id: string) => `${HOST}/${FOLDER}/cog/${id}.tif`;
    // the asset href, the raster the lens draws and reads values from, the COG renderer's own view
    expect(assetUrl(a, a.assets.cog)).toBe(want("a_density"));
    expect(assetUrl(b, b.assets.cog)).toBe(want("b_density")); // the virtual-hosted form
    expect(rasterAssetOf(a)?.url).toBe(want("a_density"));
    expect(cogItemOf(b).assets.cog.href).toBe(want("b_density"));
    // a relative href still resolves against the document on the storage host
    expect(assetUrl(a, a.assets.models)).toBe(`${HOST}/${FOLDER}/models.csv`);
    expect(assetUrl(entry.collection!, entry.collection!.assets!.thumbnail)).toBe(
      `${HOST}/${FOLDER}/thumbnail.png`,
    );
    for (const doc of [entry.collection, a, b]) expect(names(JSON.stringify(doc))).toBe(false);
  });

  it("the tile server is asked for the storage-host COG: the titiler tile url names no S3 host", async () => {
    const { items } = await open(OLD);
    const url = titilerTileUrl({ host: "https://titiler.test" }, "{z}", "{x}", "{y}", {
      url: rasterAssetOf(items[0])!.url,
      colormapName: "viridis",
      rescaleMin: 0,
      rescaleMax: 1,
    });
    expect(url).toContain(
      `?url=${encodeURIComponent(`${HOST}/${FOLDER}/cog/a_density.tif`)}&colormap_name=viridis`,
    );
    expect(names(decodeURIComponent(url))).toBe(false);
  });

  it("links are moved too: the absolute item link of the collection, its self link; a DOI is not", async () => {
    const { entry } = await open(NEW);
    const links = entry.collection!.links;
    expect(links.find((l) => l.rel === "self")?.href).toBe(NEW);
    expect(links.filter((l) => l.rel === "item").map((l) => l.href)).toEqual([
      "./items/a_density.json",
      `${HOST}/${FOLDER}/items/b_density.json`,
    ]);
    expect(links.find((l) => l.rel === "cite-as")?.href).toBe(DOI);
  });

  it("an item index (rel items) with S3 hrefs in its features is moved as the item files are", async () => {
    const indexUrl = `${HOST}/${FOLDER}/items.json`;
    const files = {
      [NEW]: {
        ...collection,
        links: [
          { rel: "items", href: "./items.json" },
          { rel: "item", href: "./items/a_density.json" },
          { rel: "item", href: "./items/b_density.json" },
        ],
      },
      [indexUrl]: {
        type: "FeatureCollection",
        features: [item("a_density", S3), item("b_density", S3_VIRTUAL)],
      },
    };
    const { f, items } = await open(OLD, files);
    expect(f.calls.filter((u) => u.startsWith(HOST))).toEqual([NEW, indexUrl]);
    expect(items.map((i) => rasterAssetOf(i)?.url)).toEqual([
      `${HOST}/${FOLDER}/cog/a_density.tif`,
      `${HOST}/${FOLDER}/cog/b_density.tif`,
    ]);
    expect(f.calls.filter(names)).toEqual([]);
  });
});

describe("(c) the address bar, Share and every page link carry the storage-host form", () => {
  it("formatSel writes the storage-host link for a view opened from an old one, and it round-trips", () => {
    const sel = parseSel(loc(`?collection=${encodeURIComponent(OLD)}&c=demo_raster`));
    const { search } = formatSel(sel);
    expect(search).toContain(`collection=${NEW}`);
    expect(names(search)).toBe(false);
    expect(parseSel(loc(search)).collection).toBe(NEW);
    expect(formatSel(parseSel(loc(search))).search).toBe(search);
  });

  it("searchWithCollection: the page's own query with the old link replaced, every other pair byte for byte", () => {
    const ui = "ui=t.layers~d.r~s.360";
    const search = `?lens=collection&collection=${encodeURIComponent(OLD)}&map=3/-120/35&${ui}&tool=report`;
    const sel = parseSel(loc(search));
    expect(searchWithCollection(search, sel.collection)).toBe(
      `?lens=collection&collection=${NEW}&map=3/-120/35&${ui}&tool=report`,
    );
    // the unescaped and the virtual-hosted forms too
    expect(searchWithCollection(`?collection=${OLD_VIRTUAL}&c=x`, NEW)).toBe(
      `?collection=${NEW}&c=x`,
    );
    // a repeated key keeps only the one that was read
    expect(searchWithCollection(`?collection=${OLD}&collection=${OLD_VIRTUAL}&c=x`, NEW)).toBe(
      `?collection=${NEW}&c=x`,
    );
  });

  it("searchWithCollection: nothing to write for a link already in the storage-host form, however it is escaped, or without a link", () => {
    expect(searchWithCollection(`?collection=${NEW}&c=x`, NEW)).toBeNull();
    expect(searchWithCollection(`?collection=${encodeURIComponent(NEW)}&c=x`, NEW)).toBeNull();
    expect(searchWithCollection("?c=x&map=3/-120/35", undefined)).toBeNull();
    expect(searchWithCollection("", undefined)).toBeNull();
    // an invalid link was dropped by parseSel: nothing is written for it
    const bad = "?collection=http%3A%2F%2Fx.example%2Fc.json";
    expect(searchWithCollection(bad, parseSel(loc(bad)).collection)).toBeNull();
    // the key is absent from the query although a link is in the state: left alone
    expect(searchWithCollection("?c=x", NEW)).toBeNull();
  });

  it("what the address bar gets at start is what formatSel writes for the collection", () => {
    const search = `?collection=${encodeURIComponent(OLD)}`;
    const sel = parseSel(loc(search));
    expect(searchWithCollection(search, sel.collection)).toBe(formatSel(sel).search);
  });
});

describe("(d) a view opened from a share link is restricted, on the storage host as on S3", () => {
  const LINKS = {
    "the storage host": NEW,
    "the old S3 host": OLD,
    "the old virtual host": OLD_VIRTUAL,
  };
  for (const [name, link] of Object.entries(LINKS)) {
    const search = `?c=demo_raster&collection=${encodeURIComponent(link)}&cov=sightings_vessel`;

    it(`${name}: the view is restricted in either lens, and the loaded entry is unlisted`, async () => {
      const sel = parseSel(loc(search));
      expect(viewAccess({ lens: "collection", collectionParam: sel.collection })).toBe(
        "restricted",
      );
      expect(viewAccess({ lens: "species", collectionParam: sel.collection })).toBe("restricted");
      const { entry } = await open(sel.collection!);
      expect(entry.group).toBe("unlisted");
      expect(viewAccess({ lens: "collection", entry })).toBe("restricted");
    });

    it(`${name}: analytics gets no part of the link (page location and page path)`, () => {
      const written = formatSel(parseSel(loc(search))).search;
      for (const s of [search, written]) {
        const at = { origin: "https://oceanmetrics.io", pathname: "/atlas/", search: s };
        for (const out of [buildPageLocation(at), buildPagePath(at)]) {
          expect(out).toContain("c=demo_raster");
          for (const leak of [
            "collection=",
            "atlas-restricted",
            "storage.oceanmetrics",
            "amazonaws",
            "0123456789",
          ])
            expect(out).not.toContain(leak);
        }
      }
    });

    it(`${name}: the feedback page link, the posted payload and the zero-backend issue link never carry it`, () => {
      const sel = parseSel(loc(search));
      const access = viewAccess({ lens: sel.lens, collectionParam: sel.collection });
      // as Shell.svelte builds it: searchForAccess(formatSel(sel).search, feedbackAccess)
      const pageSearch = searchForAccess(formatSel(sel).search, access);
      const payload = buildFeedbackPayload({
        kind: "data",
        title: "",
        text: "looks off",
        email: "",
        includeUrl: true,
        pageUrl: `https://oceanmetrics.io/atlas/${pageSearch}`,
        hash: "",
        ver: null,
        appVersion: "test",
        appSha: "test",
        lens: "collection",
        viewport: "1280x800",
        theme: "light",
        userAgent: "test",
        image: "data:image/png;base64,AAAA",
        access,
      });
      expect(payload.restricted).toBe(true);
      for (const out of [
        pageSearch,
        JSON.stringify(payload),
        decodeURIComponent(githubIssueUrl(payload)),
      ])
        for (const leak of [
          "collection=",
          "atlas-restricted",
          "storage.oceanmetrics",
          "amazonaws",
          "0123456789",
        ])
          expect(out).not.toContain(leak);
      expect(new URLSearchParams(pageSearch).get("c")).toBe("demo_raster");
      expect(new URLSearchParams(pageSearch).get("cov")).toBe("sightings_vessel");
    });
  }

  it("the storage host's public catalog is not the restricted prefix: a share link's collection is never grouped as listed", async () => {
    // the catalog base of the instance is <storage>/atlas/; atlas-restricted/ only begins like it
    const f = fakeFetch(serve(FILES));
    const res = await loadCatalog({
      base: `${HOST}/atlas/`,
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === `${HOST}/atlas/catalog.json`)
          return jsonResponse({ type: "Catalog", id: "atlas", links: [] });
        return f.fetch(input);
      }) as typeof fetch,
      cache: new Map(),
      extraCollections: [NEW],
    });
    if (!res.ok) throw new Error("catalog failed");
    expect(res.value.entries).toHaveLength(1);
    expect(res.value.entries[0]).toMatchObject({ group: "unlisted", external: true, status: "ok" });
  });
});
