// The stac-sdm 1.1 views end to end, on the synthetic demo collection of tests/fixtures/sdm_demo/ (tiny real
// COGs made with GDAL, a long Parquet table, a diagnostics bundle, two figures), opened the way a reviewer opens
// an unlisted collection: `?collection=<url of its collection.json>`. HERMETIC: the fixture is served under a
// made-up https origin (Range answered as S3 would), the catalog and every map origin are routed.
// Proves what the unit tests cannot: a click on the map draws the three profiles (`atlas:profile`: line, bars,
// flower) from real range reads, the diagnostics panel draws the bundle and marks the clicked pixel's own
// predictor values on the response curves, and the Surface switch puts the paired uncertainty on the map and in
// the URL by replaceState.
//
// `SDM_SHOTS_DIR=<dir>` also saves a screenshot of each view there (the review record of 0.8.0).
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { collectConsoleErrors, routeBucket, waitForHydration } from "./hermetic";
import { blockWasm, fulfillRanged } from "./map-hermetic";
import { safeRoute } from "./routeSafety";

test.skip(({ browserName }) => browserName !== "chromium", "WebGL gate: chromium only (S2)");
test.use({ viewport: { width: 1400, height: 1000 } });

const ORIGIN = "https://fixture.oceanmetrics.test/sdm_demo/";
const COLLECTION = `${ORIGIN}collection.json`;
const FIXTURE = new URL("../tests/fixtures/sdm_demo/", import.meta.url);
/** a pixel on the bank: depth 170 m, 3.8 degC in January, suitability 0.589 in January (see build.py) */
const PIXEL: [number, number] = [-67.6, 42.4];
const SHOTS = process.env.SDM_SHOTS_DIR;

type MapLike = {
  project(ll: [number, number]): { x: number; y: number };
  getCanvas(): HTMLCanvasElement;
};

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, name) });
}

async function boot(page: Page, query = "") {
  const requested: string[] = [];
  page.on("request", (r) => {
    if (r.url().startsWith(ORIGIN)) requested.push(r.url().slice(ORIGIN.length));
  });
  await blockWasm(page);
  await routeBucket(page);
  await page.route(
    (url) => url.href.startsWith(ORIGIN),
    safeRoute((route) => {
      const rel = route.request().url().slice(ORIGIN.length).split("?")[0];
      let body: Buffer;
      try {
        body = readFileSync(fileURLToPath(new URL(rel, FIXTURE)));
      } catch {
        return route.fulfill({ status: 404, body: "" });
      }
      if (rel.endsWith(".json") || rel.endsWith(".png")) {
        return route.fulfill({
          status: 200,
          contentType: rel.endsWith(".png") ? "image/png" : "application/json",
          headers: { "access-control-allow-origin": "*" },
          body,
        });
      }
      return fulfillRanged(route, body);
    }),
  );
  await page.addInitScript(() => {
    let pushes = 0;
    const orig = history.pushState.bind(history);
    history.pushState = (...a) => {
      pushes++;
      return orig(...a);
    };
    (window as unknown as { __pushes: () => number }).__pushes = () => pushes;
  });
  // `map=`: the URL is the view, so the camera does not move under the click (no fit to the layer)
  await page.goto(
    `./?tour=off&collection=${encodeURIComponent(COLLECTION)}&map=-68,42,6.5${query}`,
  );
  await waitForHydration(page);
  await page.waitForFunction(() => !!(window as unknown as { __atlasMap?: unknown }).__atlasMap, {
    timeout: 15_000,
  });
  await expect(page.getByTestId("collection-uncertainty")).toBeVisible();
  return requested;
}

/** click the map at a lon/lat and wait for the value card. */
async function clickPixel(page: Page, ll: [number, number] = PIXEL) {
  const pt = await page.evaluate((lngLat) => {
    const map = (window as unknown as { __atlasMap: { handle: { map: MapLike } } }).__atlasMap
      .handle.map;
    const p = map.project(lngLat);
    const r = map.getCanvas().getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  }, ll);
  await page.mouse.click(pt.x, pt.y);
  await expect(page.getByTestId("collection-details")).toBeVisible();
}

test("a click draws the three profiles: a line from the long table, bars from the sibling files, the flower", async ({
  page,
}) => {
  const errors = collectConsoleErrors(page);
  const requested = await boot(page);
  await clickPixel(page);
  const details = page.getByTestId("collection-details");
  await expect(details).toContainText("0.589");

  // the seasonal cycle: 12 months, read from the Parquet table at the cell of the click
  const line = details.locator('[data-testid="profile-chart"][data-layout="line"]');
  await expect(line).toContainText("Seasonal cycle");
  await expect(line).toContainText("Present (2000-2020)");
  await expect(line.getByTestId("profile-line")).toHaveAttribute("d", /^M[^M]+$/);
  await expect(line.locator("circle.dot")).toHaveCount(12);
  await line.locator("summary").click();
  const rows = line.locator("tbody tr");
  await expect(rows).toHaveCount(12);
  await expect(rows.first()).toContainText("Jan");
  await expect(rows.first()).toContainText("0.589");
  await expect(line.locator("tbody tr.current")).toHaveCount(1);
  expect(requested.some((r) => r.startsWith("seasonal.parquet"))).toBe(true);

  // the scenarios: 3 bars, the other two scenario files read by range at the same pixel
  const bars = details.locator('[data-testid="profile-chart"][data-layout="bars"]');
  await expect(bars).toContainText("Scenarios");
  await expect(bars.getByTestId("profile-bar")).toHaveCount(3);
  expect(requested.some((r) => r.startsWith("cogs/suitability_ssp245.tif"))).toBe(true);
  expect(requested.some((r) => r.startsWith("cogs/suitability_ssp585.tif"))).toBe(true);
  await line.locator("summary").click();
  await line.scrollIntoViewIfNeeded();
  await shot(page, "01_profile_line_and_bars.png");

  // the rose: the same component the flower hook draws, here over the months as percent of the range's top
  const flower = details.getByTestId("collection-flower");
  await expect(flower.locator("path.petal")).toHaveCount(12);
  await expect(flower.getByTestId("profile-rescaled")).toContainText("percent of 1");
  await expect(flower.locator('path.petal[aria-label^="Jan"]')).toHaveAttribute(
    "aria-label",
    "Jan: 58.9",
  );
  await flower.scrollIntoViewIfNeeded();
  await shot(page, "02_profile_flower.png");
  expect(errors).toEqual([]);
});

test("the diagnostics panel draws the bundle and marks the clicked pixel on each readable response curve", async ({
  page,
}) => {
  const errors = collectConsoleErrors(page);
  const requested = await boot(page);

  // before a click: the panel is in the Details pane, the curves are drawn, nothing is marked
  await page.locator('#rail-region button.railitem[aria-label="Details"]').click();
  const panel = page.getByTestId("diagnostics-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("response-curve")).toHaveCount(4);
  await expect(panel.getByTestId("curve-marker")).toHaveCount(0);
  await expect(panel.getByTestId("diagnostics-evaluation").locator("tbody tr")).toHaveCount(3);
  await expect(panel.getByTestId("diagnostics-importance").locator("li")).toHaveCount(4);
  await expect(panel.getByTestId("diagnostics-roc")).toContainText("AUC 0.88");
  // the authors' figures, grouped by kind, each really loaded
  const groups = panel.getByTestId("diagnostics-group");
  await expect(groups).toHaveCount(2);
  await expect(groups.first()).toHaveAttribute("data-kind", "response_curve");
  await expect(groups.first()).toContainText("Seafloor depth");
  for (const img of await panel.getByTestId("diagnostics-figures").locator("img").all()) {
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
  await panel.getByTestId("diagnostics-importance").scrollIntoViewIfNeeded();
  await shot(page, "03_diagnostics_panel.png");

  await clickPixel(page);
  // depth (static) and sea surface temperature (the January layer of the climatology) are read at the pixel
  const depth = panel.locator('[data-testid="predictor"][data-predictor="depth"]');
  const sst = panel.locator('[data-testid="predictor"][data-predictor="sst"]');
  await expect(depth.getByTestId("curve-marker")).toHaveAttribute("data-position", "inside");
  await expect(depth.getByTestId("curve-marker")).toHaveAttribute("data-x", /^170\.4/);
  await expect(depth.getByTestId("predictor-reading")).toContainText("170 m");
  await expect(depth.getByTestId("predictor-reading")).toContainText("response of");
  await expect(sst.getByTestId("curve-marker")).toHaveAttribute("data-position", "inside");
  await expect(sst.getByTestId("predictor-reading")).toContainText("the layer of January");
  expect(requested.some((r) => r.startsWith("cogs/depth.tif"))).toBe(true);
  expect(requested.some((r) => r.startsWith("cogs/sst_clim.tif"))).toBe(true);
  // the other two keep their curve and say why they are not marked
  const salinity = panel.locator('[data-testid="predictor"][data-predictor="salinity"]');
  const substrate = panel.locator('[data-testid="predictor"][data-predictor="substrate"]');
  await expect(salinity.getByTestId("response-curve")).toBeVisible();
  await expect(salinity.getByTestId("curve-marker")).toHaveCount(0);
  await expect(salinity.getByTestId("predictor-reading")).toContainText("changes through time");
  await expect(substrate.getByTestId("predictor-reading")).toContainText("No surface is linked");
  await depth.scrollIntoViewIfNeeded();
  await shot(page, "04_predictor_marker.png");

  // another month: the climatology is read again at ITS layer (July), the static predictor stays
  await page.locator('#rail-region button.railitem[aria-label="Layers"]').click();
  await page.getByLabel("Month").selectOption({ label: "Jul" });
  await page.locator('#rail-region button.railitem[aria-label="Details"]').click();
  await expect(sst.getByTestId("predictor-reading")).toContainText("the layer of July");
  await expect(depth.getByTestId("curve-marker")).toHaveAttribute("data-x", /^170\.4/);
  expect(errors).toEqual([]);
});

test("the Surface switch puts the paired uncertainty on the map, in the legend and in the URL", async ({
  page,
}) => {
  const errors = collectConsoleErrors(page);
  const requested = await boot(page);
  const surface = page.getByTestId("collection-uncertainty");
  await expect(surface.getByRole("button", { name: "Prediction" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const legend = page.getByTestId("collection-legend");
  await expect(legend).toContainText("Probability of occurrence");
  expect(new URL(page.url()).searchParams.has("unc")).toBe(false);

  await surface.getByRole("button", { name: "SD" }).click();
  await expect(surface.getByRole("button", { name: "SD" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => new URL(page.url()).searchParams.get("unc")).toBe("uncertainty");
  await expect(legend).toContainText(/standard deviation/i);
  await expect
    .poll(() => requested.some((r) => r.startsWith("cogs/suitability_present_sd_3857.tif")))
    .toBe(true);
  await shot(page, "05_uncertainty_surface.png");

  // a click now reads the uncertainty file, and its profiles are of the uncertainty
  await clickPixel(page);
  await expect
    .poll(() => requested.some((r) => r.startsWith("cogs/suitability_present_sd.tif")))
    .toBe(true);
  await expect(
    page.getByTestId("collection-details").locator('[data-testid="profile-chart"]').first(),
  ).toBeVisible();

  // back to the prediction: the key leaves the URL; the view never pushed a history entry
  await page.locator('#rail-region button.railitem[aria-label="Layers"]').click();
  await surface.getByRole("button", { name: "Prediction" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.has("unc")).toBe(false);
  expect(
    await page.evaluate(() => (window as unknown as { __pushes: () => number }).__pushes()),
  ).toBe(0);
  expect(errors).toEqual([]);
});

test("a link with unc= opens on the uncertainty surface", async ({ page }) => {
  await boot(page, "&unc=uncertainty");
  await expect(
    page.getByTestId("collection-uncertainty").getByRole("button", { name: "SD" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("collection-legend")).toContainText(/standard deviation/i);
});
