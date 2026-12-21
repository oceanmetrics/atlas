// The Layers panel's Boundaries section (WP4; short since 0.10.0: only the collections that are drawn, then "Add
// boundaries"). Hermetic: the gazetteer manifest is a three-row fixture answered on both of its hosts (the storage
// host the app reads, and the bucket's path-style url), the catalog and every tile are stubbed. Proves what the
// unit tests cannot: nothing is drawn by default and the section says so in one sentence, a link's `?ov=` shows its
// rows and credits, Add boundaries draws a collection by replaceState (never a history entry), and each row's
// info dialog reads the collection.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { gazetteerPath, routeMapTileOrigins, safeRoute } from "./hermetic";
const row = (slug: string, title: string, place_type: string, attribution: string, n: number) => ({
  slug,
  title,
  collection: slug,
  pmtiles: `https://storage.oceanmetrics.io/gazetteer/${slug}/places.pmtiles`,
  source_layer: slug,
  geom_type: "MultiPolygon",
  n,
  paint: {
    fill: { "fill-color": "#e08a1e", "fill-opacity": 0.45 },
    line: { "line-color": "#a85f00", "line-width": 1 },
  },
  place_type,
  attribution,
  license: "CC-PDDC",
});
const MANIFEST = {
  layers: [
    row(
      "noaa_sanctuaries",
      "NOAA national marine sanctuaries",
      "protected_area",
      "ONMS credit. Processed by Ocean Metrics.",
      47,
    ),
    row(
      "boem_wind_leases",
      "BOEM offshore wind leases",
      "lease",
      "BOEM credit. Processed by Ocean Metrics.",
      52,
    ),
    row(
      "mpa_inventory",
      "Marine protected areas inventory",
      "mpa",
      "MPA credit. Processed by Ocean Metrics.",
      981,
    ),
  ],
};

test.use({ viewport: { width: 1280, height: 900 } });

test.beforeEach(async ({ page }) => {
  await routeMapTileOrigins(page);
  // the gazetteer on either host: the manifest, and nothing else unless a test routes a file (a collection's
  // info dialog asks the canonical host first); registered first, so a test's own route wins
  await page.route(
    (url) => gazetteerPath(url.href) !== null,
    safeRoute((route) =>
      gazetteerPath(route.request().url()) === "index/layers.json"
        ? route.fulfill({ status: 200, json: MANIFEST })
        : route.fulfill({ status: 404, body: "" }),
    ),
  );
  await page.route(
    (url) =>
      url.href.includes("/oceanmetrics.io-public/atlas/") ||
      url.href.startsWith("https://storage.oceanmetrics.io/atlas/"),
    safeRoute((route) => route.fulfill({ status: 404, body: "" })),
  );
});

test("Boundaries: none drawn by default, one sentence and a button; Add boundaries draws by replaceState, credits follow", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let pushes = 0;
    const orig = history.pushState.bind(history);
    history.pushState = (...a) => {
      pushes++;
      return orig(...a);
    };
    (window as unknown as { __pushes: () => number }).__pushes = () => pushes;
  });
  await page.goto("./?tour=off");
  const section = page.getByTestId("place-layers");
  await expect(section.getByTestId("boundaries-none")).toBeVisible();
  await expect(section.getByTestId("boundary-row")).toHaveCount(0);
  await expect(section.getByRole("checkbox")).toHaveCount(0); // no list of switches
  // the stack row that holds the section is "Place boundaries" (0.18.0), open at first, with one line on what they are
  await expect(
    page.getByRole("checkbox", { name: "Place boundaries visible on the map" }),
  ).toBeVisible();
  await expect(page.getByTestId("place-layers-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(section.getByTestId("boundaries-what")).toContainText(
    "Boundaries of named places, such as EEZs, sanctuaries and protected areas",
  );
  // closed, the row says how many are drawn; open again, the list is back
  await page.getByTestId("place-layers-toggle").click();
  await expect(page.getByTestId("place-layers-count")).toHaveText("— none drawn");
  await expect(section).toHaveCount(0);
  await page.getByTestId("place-layers-toggle").click();
  await expect(section.getByTestId("boundaries-none")).toBeVisible();
  expect(new URL(page.url()).searchParams.has("ov")).toBe(false);
  await expect(page.getByTestId("place-layer-credits")).toHaveCount(0);

  // the chooser lists the manifest's three collections; with no places index Draw still draws every place
  await section.getByTestId("boundaries-add").click();
  // the chooser's entries are inside `<om-place-picker>`'s (open) shadow root, which locators pierce
  await expect(page.locator("om-place-picker [data-r=chooser] .entry")).toHaveCount(3);
  await page.locator('om-place-picker [data-r=chooser] .entry[data-slug="mpa_inventory"]').click();
  await expect(page.getByTestId("place-picker-draw")).toHaveText("Draw all 981");
  await page.getByTestId("place-picker-draw").click();
  await expect.poll(() => new URL(page.url()).searchParams.get("ov")).toBe("mpa_inventory");
  await expect(section.getByTestId("boundary-row")).toHaveCount(1);
  await expect(section.getByTestId("boundary-row")).toContainText("all 981");
  const credits = page.getByTestId("place-layer-credits");
  await expect(credits).toContainText("MPA credit");
  await expect(credits).not.toContainText("ONMS credit");

  await section.getByRole("button", { name: /^Remove Marine protected areas inventory/ }).click();
  await expect.poll(() => new URL(page.url()).searchParams.has("ov")).toBe(false); // none on: left out
  await expect(page.getByTestId("place-layer-credits")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { __pushes: () => number }).__pushes()),
  ).toBe(0);
});

test("a ?ov= link reproduces its boundaries", async ({ page }) => {
  await page.goto("./?tour=off&ov=mpa_inventory,noaa_sanctuaries");
  const rowsOn = page.getByTestId("place-layers").getByTestId("boundary-row");
  await expect(rowsOn).toHaveCount(2);
  await expect(rowsOn.nth(0)).toContainText("Marine protected areas inventory");
  await expect(rowsOn.nth(1)).toContainText("NOAA national marine sanctuaries");
  await expect(page.getByTestId("map-attribution-gazetteer")).toContainText("MPA credit");
});

test("the Species lens shows the same Boundaries, and ?ov= works there too (WP11)", async ({
  page,
}) => {
  await page.goto("./?tour=off&lens=species&ov=mpa_inventory");
  const section = page.getByTestId("place-layers");
  await expect(section.getByTestId("boundary-row")).toHaveCount(1);
  await expect(section.getByTestId("boundary-row")).toContainText(
    "Marine protected areas inventory",
  );
  await expect(page.getByTestId("map-attribution-gazetteer")).toContainText("MPA credit");
  await section.getByTestId("boundaries-add").click();
  await page
    .locator('om-place-picker [data-r=chooser] .entry[data-slug="noaa_sanctuaries"]')
    .click();
  await page.getByTestId("place-picker-draw").click();
  await expect
    .poll(() => new URL(page.url()).searchParams.get("ov"))
    .toBe("mpa_inventory,noaa_sanctuaries");
});

// WP11 item 10: the info dialog of a place layer (the "i" button of each row)
const CANONICAL = "https://storage.oceanmetrics.io/gazetteer/";
const GEBCO = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL("../tests/fixtures/gazetteer/gebco_undersea.collection.json", import.meta.url),
    ),
    "utf8",
  ),
);

test("a boundary's info dialog reads its collection.json: facts, license, README on demand", async ({
  page,
}) => {
  await page.route(
    `${CANONICAL}noaa_sanctuaries/collection.json`,
    safeRoute((route) => route.fulfill({ status: 200, json: GEBCO })),
  );
  await page.route(
    `${CANONICAL}noaa_sanctuaries/README.md`,
    safeRoute((route) =>
      route.fulfill({
        status: 200,
        contentType: "text/markdown",
        body: "# Layer notes\n\n- one\n",
      }),
    ),
  );
  await page.goto("./?tour=off&ov=noaa_sanctuaries");
  const row = page
    .getByTestId("place-layers")
    .getByRole("listitem")
    .filter({ hasText: "national marine sanctuaries" });
  await row.getByTestId("place-layer-info").click();

  const dialog = page.getByRole("dialog", { name: "GEBCO Gazetteer of Undersea Feature Names" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Names, generic feature types and geometries/)).toBeVisible();
  await expect(dialog.getByRole("definition").filter({ hasText: /^5,412$/ })).toBeVisible(); // geoparquet:feature_count
  await expect(dialog.getByRole("term").filter({ hasText: "Place type" })).toBeVisible();
  await expect(
    dialog.getByRole("definition").filter({ hasText: /^undersea feature$/ }),
  ).toBeVisible(); // gazetteer:place_type
  await expect(dialog.getByText("CC-BY-4.0").first()).toBeVisible();
  await expect(dialog.getByText("Upstream publisher page")).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: /Layer page on oceanmetrics.io\/places/ }),
  ).toHaveAttribute("href", "https://oceanmetrics.io/places/l/noaa_sanctuaries");
  await expect(dialog.getByRole("link", { name: "places.parquet" })).toBeVisible();
  // the README is collapsed until asked for, then rendered
  await expect(dialog.getByRole("heading", { name: "Layer notes" })).toHaveCount(0);
  await dialog.getByText("Read more").click();
  await expect(dialog.getByRole("heading", { name: "Layer notes" })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Open raw" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("a collection that cannot be read: the dialog says so and shows the manifest's own fields", async ({
  page,
}) => {
  // both the canonical host and the bucket URL answer 404 (the catch-all gazetteer route above)
  await page.goto("./?tour=off&ov=boem_wind_leases");
  const row = page
    .getByTestId("place-layers")
    .getByRole("listitem")
    .filter({ hasText: "wind leases" });
  await row.getByTestId("place-layer-info").click();
  const dialog = page.getByRole("dialog", { name: "BOEM offshore wind leases" });
  await expect(dialog.getByTestId("layer-info-partial")).toBeVisible();
  await expect(dialog.getByRole("definition").filter({ hasText: /^52$/ })).toBeVisible(); // n from the manifest
  await expect(dialog.getByText(/BOEM credit/)).toBeVisible();
  await expect(dialog.getByRole("definition").filter({ hasText: /^lease$/ })).toBeVisible(); // place_type from the manifest
});
