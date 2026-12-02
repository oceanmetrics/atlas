// The key column of a keyed table (src/lib/sdm/spatialKey.ts): `sdm:spatial_key.column` (stac-sdm 1.1) is
// preferred; the older `atlas:key_column` is still read, with ONE console note per page naming its replacement
// (src/lib/catalog/deprecated.ts); with neither, the caller's default stands (so a catalog that states no key
// column reads exactly as it did).
import { beforeEach, describe, expect, it } from "vitest";
import { valuesAssetOf } from "../../../src/lib/catalog/assets";
import {
  DEPRECATED_FIELDS,
  noteDeprecated,
  resetDeprecationNotes,
} from "../../../src/lib/catalog/deprecated";
import type { StacItem } from "../../../src/lib/catalog/types";
import { keyColumnOf, spatialKeyOf } from "../../../src/lib/sdm/spatialKey";
import { demoCollection } from "./demo";

beforeEach(() => resetDeprecationNotes());

describe("spatialKeyOf: the sdm:spatial_key of an asset", () => {
  it("reads column, scheme, resolution and href", () => {
    expect(
      spatialKeyOf({
        href: "x",
        "sdm:spatial_key": { column: "h3", scheme: "h3", resolution: 5, href: "./g.parquet" },
      }),
    ).toEqual({ column: "h3", scheme: "h3", resolution: 5, href: "./g.parquet" });
  });

  it("FIXTURE: the demo's seasonal table is keyed by the cell of a reference raster", () => {
    expect(spatialKeyOf(demoCollection().assets!.seasonal)).toEqual({
      column: "cell",
      scheme: "grid",
      href: "./cogs/suitability_present.tif",
    });
  });

  it("null without a column, or when it is not an object", () => {
    for (const bad of [undefined, null, "cell", [], {}, { column: "" }, { scheme: "h3" }]) {
      expect(spatialKeyOf({ href: "x", "sdm:spatial_key": bad } as never)).toBeNull();
    }
    expect(spatialKeyOf(null)).toBeNull();
  });
});

describe("keyColumnOf: the new name, else the old one with a note, else the default", () => {
  it("sdm:spatial_key.column wins, silently, even when the old field is also written", () => {
    const notes: string[] = [];
    const asset = {
      href: "x",
      "sdm:spatial_key": { column: "cell_id" },
      "atlas:key_column": "FID",
    };
    expect(keyColumnOf(asset, "FID", (m) => notes.push(m))).toBe("cell_id");
    expect(notes).toEqual([]);
  });

  it("OLD NAME: atlas:key_column is still read, and noted once", () => {
    const notes: string[] = [];
    const asset = { href: "x", "atlas:key_column": "hex_id" };
    expect(keyColumnOf(asset, "FID", (m) => notes.push(m))).toBe("hex_id");
    expect(keyColumnOf(asset, "FID", (m) => notes.push(m))).toBe("hex_id");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('"atlas:key_column" is deprecated');
    expect(notes[0]).toContain("sdm:spatial_key.column");
    expect(notes[0]).toContain(DEPRECATED_FIELDS["atlas:key_column"].until);
  });

  it("ADDITIVE: neither field gives the default, with no note", () => {
    const notes: string[] = [];
    expect(keyColumnOf({ href: "x" }, "FID", (m) => notes.push(m))).toBe("FID");
    expect(keyColumnOf(null, "FID", (m) => notes.push(m))).toBe("FID");
    expect(notes).toEqual([]);
  });

  it("the values asset of an Item is read through it (atlas:value_column stays an atlas: field)", () => {
    const item = (extra: Record<string, unknown>): StacItem =>
      ({
        type: "Feature",
        id: "i",
        properties: {},
        links: [],
        "atlas:url": "https://data.test/c/items/i.json",
        assets: { values: { href: "./v.parquet", "atlas:value_column": "richness", ...extra } },
      }) as unknown as StacItem;
    const url = "https://data.test/c/items/v.parquet";
    expect(valuesAssetOf(item({}))).toEqual({ url, keyColumn: "FID", valueColumn: "richness" });
    expect(
      valuesAssetOf(item({ "sdm:spatial_key": { column: "cell", scheme: "h3", resolution: 4 } })),
    ).toEqual({
      url,
      keyColumn: "cell",
      valueColumn: "richness",
    });
  });
});

describe("noteDeprecated: one console note per old name", () => {
  it("says the replacement and until when; an unlisted name is noted plainly", () => {
    const notes: string[] = [];
    const log = (m: string) => notes.push(m);
    expect(noteDeprecated("atlas:key_column", log)).toBe(true);
    expect(noteDeprecated("atlas:key_column", log)).toBe(false);
    expect(noteDeprecated("atlas:something_old", log)).toBe(true);
    expect(notes).toEqual([
      '[atlas] "atlas:key_column" is deprecated: write "sdm:spatial_key.column" (still read until atlas 0.10).',
      '[atlas] "atlas:something_old" is deprecated.',
    ]);
  });
});
