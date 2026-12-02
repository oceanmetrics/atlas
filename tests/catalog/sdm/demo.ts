// The stac-sdm 1.1 demo collection (tests/fixtures/sdm_demo/, written by its build.py) as the loader hands it to
// the lens: each document carries the URL it was read from, here under a made-up origin.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { StacCollection, StacItem } from "../../../src/lib/catalog/types";

export const DEMO_DIR = join(__dirname, "../../fixtures/sdm_demo");
export const DEMO_BASE = "https://demo.test/sdm_demo/";

const read = (rel: string): unknown => JSON.parse(readFileSync(join(DEMO_DIR, rel), "utf8"));

export function demoCollection(extra: Record<string, unknown> = {}): StacCollection {
  return {
    ...(read("collection.json") as object),
    "atlas:url": `${DEMO_BASE}collection.json`,
    ...extra,
  } as unknown as StacCollection;
}

export function demoItems(): StacItem[] {
  const index = read("items.json") as { features: { id: string }[] };
  return index.features.map(
    (f) => ({ ...f, "atlas:url": `${DEMO_BASE}items/${f.id}.json` }) as unknown as StacItem,
  );
}

export const demoItem = (id: string): StacItem => demoItems().find((i) => i.id === id)!;
