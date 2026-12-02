// The dev-only door for fixture collections (src/lib/catalog/devFixtures.ts): under `npm run dev` the server
// mounts tests/fixtures/ at /__fixtures/, and `?collection=` may then name a .json there on the page's own
// loopback origin. A build never opens it: `validateCollectionUrl` stays https-only for every link.
import { describe, expect, it } from "vitest";
import { validateCollectionUrl } from "../../src/lib/catalog/base";
import { DEV_FIXTURES_PATH, devFixtureCollectionUrl } from "../../src/lib/catalog/devFixtures";
import { parseSel } from "../../src/lib/state/codec";

const DEV = { mode: "development", origin: "http://localhost:5173" };
const URL_OK = "http://localhost:5173/__fixtures/sdm_demo/collection.json";

describe("devFixtureCollectionUrl", () => {
  it("under the dev server, a fixture .json on the page's own origin is accepted", () => {
    expect(DEV_FIXTURES_PATH).toBe("/__fixtures/");
    expect(devFixtureCollectionUrl(URL_OK, DEV)).toBe(URL_OK);
    const ip = { mode: "development", origin: "http://127.0.0.1:5199" };
    expect(devFixtureCollectionUrl("http://127.0.0.1:5199/__fixtures/a/collection.json", ip)).toBe(
      "http://127.0.0.1:5199/__fixtures/a/collection.json",
    );
  });

  // the gate: a production build, a preview and the tests are not the dev server
  it("NEVER IN A BUILD: any other mode refuses the same URL", () => {
    for (const mode of ["production", "test", "staging", ""]) {
      expect(devFixtureCollectionUrl(URL_OK, { mode, origin: DEV.origin })).toBeNull();
    }
    // this test run itself is not the dev server, so the default environment refuses too
    expect(devFixtureCollectionUrl(URL_OK)).toBeNull();
    expect(
      parseSel({ search: `?collection=${encodeURIComponent(URL_OK)}`, hash: "" }).collection,
    ).toBeUndefined();
  });

  it("only the page's own loopback origin, only under /__fixtures/, only a .json", () => {
    for (const bad of [
      "http://localhost:9999/__fixtures/sdm_demo/collection.json",
      "http://127.0.0.1:5173/__fixtures/sdm_demo/collection.json",
      "http://example.com/__fixtures/sdm_demo/collection.json",
      "https://localhost:5173/__fixtures/sdm_demo/collection.json",
      "http://localhost:5173/src/main.ts",
      "http://localhost:5173/other/collection.json",
      "http://localhost:5173/__fixtures/sdm_demo/seasonal.parquet",
      "http://localhost:5173/__fixtures/%2e%2e/package.json",
      "http://localhost:5173/__fixtures/a/collection.json?x=1",
      "http://localhost:5173/__fixtures/a/collection.json#x",
      "http://user:pw@localhost:5173/__fixtures/a/collection.json",
      "/__fixtures/sdm_demo/collection.json",
      "",
      null,
      7,
    ]) {
      expect(devFixtureCollectionUrl(bad, DEV)).toBeNull();
    }
    expect(
      devFixtureCollectionUrl(URL_OK, { mode: "development", origin: "http://example.com" }),
    ).toBeNull();
    expect(devFixtureCollectionUrl(URL_OK, { mode: "development", origin: null })).toBeNull();
  });

  it("the public rule is untouched: plain http is refused whatever the host", () => {
    expect(validateCollectionUrl(URL_OK)).toBeNull();
    expect(validateCollectionUrl("http://example.com/c/collection.json")).toBeNull();
  });
});
