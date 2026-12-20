// The place picker (`src/lib/placePicker/`) end to end, opened from its two places: a "Place layers" row of the
// Layers panel (which places of one collection are drawn) and the Places panel's "Pick from gazetteer" (which
// places are in the list). HERMETIC: the gazetteer is the small synthetic tree of tests/fixtures/picker/ (two
// collections, real PMTiles made with tippecanoe, an index with the live columns), served under the gazetteer's
// own URLs with Range answered as S3 does; the catalog and every map origin are routed (`e2e/hermetic.ts`).
// Proves what the unit tests cannot: the dialog opens on the collection, the table and the map choose the same
// places and light the same place under the pointer, Apply writes `ov` + `ovp` by replaceState and the main map
// then draws only the chosen places, the row says "2 of 5", Escape and Cancel change nothing, focus stays in the
// dialog and goes back to the opener, the Places list takes and drops places by reference, and the dialog fits
// a 390 px screen.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { GAZETTEER_BASE, routeBucket, waitForHydration } from "./hermetic";
import { blockWasm, fulfillRanged } from "./map-hermetic";
import { safeRoute } from "./routeSafety";

test.skip(({ browserName }) => browserName !== "chromium", "WebGL gate: chromium only (S2)");
test.use({ viewport: { width: 1280, height: 900 } });

const FIX = fileURLToPath(new URL("../tests/fixtures/picker/", import.meta.url));
const STORAGE_ORIGIN = "https://storage.oceanmetrics.io";
const S3_BUCKET = "https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public";
/** the centres of two fixture places (tests/fixtures/picker/fx_picker/places.geojson) */
const KEYS: [number, number] = [-81.5, 25];
const GULF: [number, number] = [-93, 28];

type MapLike = {
  project(ll: [number, number]): { x: number; y: number };
  getCanvas(): HTMLCanvasElement;
  getLayer(id: string): unknown;
  getFilter(id: string): unknown;
  isMoving(): boolean;
  queryRenderedFeatures(
    o?: unknown,
    p?: { layers: string[] },
  ): { properties: Record<string, unknown> }[];
  getFeatureState(f: { source: string; sourceLayer: string; id: string }): Record<string, unknown>;
};
type Seams = {
  __atlasMap: { handle: { map: MapLike } };
  __atlasPickerMap?: { handle: { map: MapLike } };
  __pushes: () => number;
};

async function boot(page: Page, query = "") {
  await page.addInitScript(() => {
    let pushes = 0;
    const orig = history.pushState.bind(history);
    history.pushState = (...a) => {
      pushes++;
      return orig(...a);
    };
    (window as unknown as { __pushes: () => number }).__pushes = () => pushes;
  });
  await blockWasm(page);
  await routeBucket(page);
  // the gazetteer: the picker's fixture tree, whole (manifest, index, tiles); anything else of it is a 404
  await page.route(
    (url) => url.href.startsWith(GAZETTEER_BASE),
    safeRoute((route) => {
      const rel = decodeURIComponent(
        route.request().url().slice(GAZETTEER_BASE.length).split("?")[0],
      );
      const path = `${FIX}${rel}`;
      if (rel.includes("..") || !existsSync(path)) return route.fulfill({ status: 404, body: "" });
      if (rel.endsWith(".json")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: readFileSync(path),
        });
      }
      return fulfillRanged(route, readFileSync(path));
    }),
  );
  // the app reads the storage host; the routes answer the path-style urls the fixtures were written with
  // (registered last, so it runs first and hands the request on: e2e/obis.spec.ts `routeStorageToBucket`)
  await page.route(
    (url) => url.origin === STORAGE_ORIGIN,
    safeRoute((route) => {
      const u = new URL(route.request().url());
      return route.fallback({ url: `${S3_BUCKET}${u.pathname}${u.search}` });
    }),
  );
  await page.goto(`./?tour=off${query}`);
  await waitForHydration(page);
}

const picker = (page: Page) => page.getByTestId("place-picker");
const rows = (page: Page) => page.getByTestId("place-picker-table").locator("tbody tr");
const rowOf = (page: Page, id: string) =>
  page.getByTestId("place-picker-table").locator(`tbody tr[data-id="${id}"]`);
const count = (page: Page) => page.getByTestId("place-picker-count");
const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
/** the `#pl=` tokens as written: a `p.` token carries its place id percent-encoded (`FXP%3AKEYS`) */
const plHash = (page: Page) => decodeURIComponent(new URL(page.url()).hash);

async function openFromLayers(page: Page, slug = "fx_picker") {
  const chip = page.locator(`[data-testid="place-layer-pick"][data-slug="${slug}"]`);
  await chip.scrollIntoViewIfNeeded();
  await chip.click();
  await expect(picker(page)).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
  return chip;
}

/** the page coordinates of a lon/lat on the picker's own map, once its places have drawn and it is still. */
async function pickerPoint(page: Page, ll: [number, number]) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const map = (window as unknown as Seams).__atlasPickerMap?.handle.map;
          return (
            !!map &&
            !!map.getLayer("picker-fill") &&
            !map.isMoving() &&
            map.queryRenderedFeatures(undefined, { layers: ["picker-fill"] }).length > 0
          );
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
  return page.evaluate((lonLat) => {
    const map = (window as unknown as Seams).__atlasPickerMap!.handle.map;
    const p = map.project(lonLat);
    const r = map.getCanvas().getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  }, ll);
}

test("Layers: a row opens the picker on its collection; the table chooses, Apply draws only those places", async ({
  page,
}) => {
  await boot(page);
  const chip = page.locator('[data-testid="place-layer-pick"][data-slug="fx_picker"]');
  await expect(chip).toHaveText("5");
  await openFromLayers(page);

  const dialog = page.getByRole("dialog", { name: "Places to draw" });
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId("place-picker-collection")).toContainText("Fixture sanctuaries");
  // the collection is off: nothing is ticked yet; its five places are listed by name
  await expect(rows(page)).toHaveCount(5);
  await expect(rows(page).first()).toContainText("Bay Canyon Area");
  await expect(count(page)).toHaveText("No place chosen of 5");

  // the filter narrows by name or id; the bulk buttons then speak of the rows shown
  await page.getByTestId("place-picker-filter").fill("keys");
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByTestId("place-picker-all")).toHaveText("Choose the 1 shown");
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).check();
  await page.getByTestId("place-picker-filter").fill("fxp:chan");
  await expect(rows(page)).toHaveCount(1);
  await page.getByTestId("place-picker-all").click();
  await page.getByTestId("place-picker-filter").fill("");
  await expect(rows(page)).toHaveCount(5);
  await expect(count(page)).toHaveText("2 of 5 places chosen");

  // "chosen only" keeps the two
  await page.getByTestId("place-picker-only").check();
  await expect(rows(page)).toHaveCount(2);
  await page.getByTestId("place-picker-only").uncheck();

  // nothing is written until Apply
  expect(param(page, "ov")).toBeNull();
  expect(param(page, "ovp")).toBeNull();
  await page.getByTestId("place-picker-apply").click();
  await expect(picker(page)).toHaveCount(0);

  await expect.poll(() => param(page, "ov")).toBe("fx_picker");
  expect(param(page, "ovp")).toBe("fx_picker:FXP:CHAN,FXP:KEYS");
  expect(page.url()).toContain("ovp=fx_picker:FXP:CHAN,FXP:KEYS"); // readable, not percent-encoded
  await expect(chip).toHaveText("2 of 5");
  await expect(chip).toBeFocused();
  await expect(
    page.getByTestId("place-layers").getByRole("checkbox", { name: /Fixture sanctuaries/ }),
  ).toBeChecked();
  expect(await page.evaluate(() => (window as unknown as Seams).__pushes())).toBe(0);

  // the main map draws the chosen places only
  await expect
    .poll(() =>
      page.evaluate(() => {
        const map = (window as unknown as Seams).__atlasMap.handle.map;
        if (!map.getLayer("ov-fx_picker-fill")) return null;
        const ids = map
          .queryRenderedFeatures(undefined, { layers: ["ov-fx_picker-fill"] })
          .map((f) => String(f.properties.place_id));
        return [...new Set(ids)].sort();
      }),
    )
    .toEqual(["FXP:CHAN", "FXP:KEYS"]);
  expect(
    await page.evaluate(() =>
      (window as unknown as Seams).__atlasMap.handle.map.getFilter("ov-fx_picker-line"),
    ),
  ).toEqual(["in", ["get", "place_id"], ["literal", ["FXP:CHAN", "FXP:KEYS"]]]);

  // reopened, the picker shows what the map draws; "Choose all" then Apply is every place again
  await openFromLayers(page);
  await expect(count(page)).toHaveText("2 of 5 places chosen");
  await expect(page.getByRole("checkbox", { name: "Keys Reef Area" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Gulf Banks Area" })).not.toBeChecked();
  await page.getByTestId("place-picker-all").click();
  await expect(count(page)).toHaveText("All 5 places chosen");
  await page.getByTestId("place-picker-apply").click();
  await expect.poll(() => param(page, "ovp")).toBeNull();
  expect(param(page, "ov")).toBe("fx_picker");
  await expect(chip).toHaveText("5");
});

test("Layers: a subset link reproduces; unticking the row keeps the choice for when it is ticked again", async ({
  page,
}) => {
  await boot(page, "&ov=fx_picker&ovx=fx_picker:FXP:ISLE");
  const chip = page.locator('[data-testid="place-layer-pick"][data-slug="fx_picker"]');
  await expect(chip).toHaveText("4 of 5");
  const box = page
    .getByTestId("place-layers")
    .getByRole("checkbox", { name: /Fixture sanctuaries/ });
  await box.uncheck();
  await expect.poll(() => param(page, "ov")).toBeNull();
  expect(param(page, "ovx")).toBe("fx_picker:FXP:ISLE");
  await expect(chip).toHaveText("4 of 5");
  await box.check();
  await expect.poll(() => param(page, "ov")).toBe("fx_picker");

  // the picker opens with every place but the one left out
  await openFromLayers(page);
  await expect(count(page)).toHaveText("4 of 5 places chosen");
  await expect(page.getByRole("checkbox", { name: "Isle Shoal Area" })).not.toBeChecked();
});

test("the map and the table are one selection: a click on a place ticks its row, hover lights both", async ({
  page,
}) => {
  await boot(page);
  await openFromLayers(page);

  // a click on a polygon of the picker's map chooses it
  const keys = await pickerPoint(page, KEYS);
  await page.mouse.click(keys.x, keys.y);
  await expect(page.getByRole("checkbox", { name: "Keys Reef Area" })).toBeChecked();
  await expect(count(page)).toHaveText("1 of 5 places chosen");
  const state = (id: string) =>
    page.evaluate(
      (placeId) =>
        (window as unknown as Seams).__atlasPickerMap!.handle.map.getFeatureState({
          source: "picker",
          sourceLayer: "fx_picker",
          id: placeId,
        }),
      id,
    );
  await expect.poll(async () => (await state("FXP:KEYS")).on).toBe(true);

  // a tick in the table paints the place on the map
  await page.getByRole("checkbox", { name: "Gulf Banks Area" }).check();
  await expect.poll(async () => (await state("FXP:GULF")).on).toBe(true);

  // a second click on the polygon drops it again
  await page.mouse.click(keys.x, keys.y);
  await expect(page.getByRole("checkbox", { name: "Keys Reef Area" })).not.toBeChecked();
  await expect.poll(async () => (await state("FXP:KEYS")).on).toBe(false);

  // the pointer over a polygon lights its row and names it
  const gulf = await pickerPoint(page, GULF);
  await page.mouse.move(gulf.x - 3, gulf.y - 3);
  await page.mouse.move(gulf.x, gulf.y);
  await expect(rowOf(page, "FXP:GULF")).toHaveClass(/hovered/);
  await expect(page.getByTestId("place-picker-tip")).toContainText("Gulf Banks Area");
  await expect(page.getByTestId("place-picker-tip")).toContainText("chosen");
  await expect.poll(async () => (await state("FXP:GULF")).hover).toBe(true);

  // the pointer over a row lights its polygon, and only that one
  await rowOf(page, "FXP:BAY").hover();
  await expect.poll(async () => (await state("FXP:BAY")).hover).toBe(true);
  await expect.poll(async () => (await state("FXP:GULF")).hover).toBe(false);
  await expect(page.getByTestId("place-picker-tip")).toHaveCount(0);
});

test("the dialog: Escape and Cancel change nothing, Tab stays inside, focus goes back to the opener", async ({
  page,
}) => {
  await boot(page);
  const chip = await openFromLayers(page);
  const dialog = page.getByRole("dialog", { name: "Places to draw" });

  await page.getByRole("checkbox", { name: "Keys Reef Area" }).check();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(picker(page)).toHaveCount(0);
  expect(param(page, "ov")).toBeNull();
  expect(param(page, "ovp")).toBeNull();
  await expect(chip).toBeFocused();

  // the choice of a cancelled dialog is not remembered
  await chip.press("Enter");
  await expect(rows(page).first()).toBeVisible();
  await expect(count(page)).toHaveText("No place chosen of 5");

  // Tab never leaves the dialog
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => !!document.activeElement?.closest("dialog")),
      `Tab ${i + 1} left the dialog`,
    ).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(picker(page)).toHaveCount(0);
  expect(param(page, "ov")).toBeNull();
  await expect(chip).toBeFocused();
});

test("Places: the chooser lists the collections as the Layers panel groups them; Apply adds and drops by reference", async ({
  page,
}) => {
  await boot(page, "&tool=places");
  const open = page
    .getByRole("region", { name: "Pick from gazetteer" })
    .getByRole("button", { name: "Pick from gazetteer" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Pick places" });
  await expect(dialog).toBeVisible();

  const chooser = dialog.getByRole("combobox", { name: "Collection" });
  await expect(chooser.locator("optgroup")).toHaveCount(2);
  expect(
    await chooser.locator("optgroup").evaluateAll((els) => els.map((e) => e.getAttribute("label"))),
  ).toEqual(["Protection", "Energy"]);
  await expect(chooser.locator("option")).toHaveText([
    "Fixture sanctuaries (5)",
    "Fixture leases (2)",
  ]);
  await expect(chooser).toHaveValue("fx_picker");
  await expect(rows(page)).toHaveCount(5);

  // one place from each of two collections, in one Apply
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).check();
  await chooser.selectOption("fx_other");
  await expect(rows(page)).toHaveCount(2);
  await expect(count(page)).toHaveText("No place chosen of 2");
  await page.getByRole("checkbox", { name: "First Lease Block" }).check();
  // back on the first collection its choice is still there
  await chooser.selectOption("fx_picker");
  await expect(page.getByRole("checkbox", { name: "Keys Reef Area" })).toBeChecked();

  expect(page.url()).not.toContain("pl=");
  await page.getByTestId("place-picker-apply").click();
  await expect(picker(page)).toHaveCount(0);
  await expect.poll(() => plHash(page)).toContain("p.FXP%3AKEYS.");
  expect(plHash(page)).toContain("p.FXO%3AONE.");
  const list = page.locator(".place-row");
  await expect(list).toHaveCount(2);
  await expect(list.nth(0)).toContainText("Keys Reef Area");
  await expect(list.nth(1)).toContainText("First Lease Block");
  await expect(open).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as Seams).__pushes())).toBe(0);

  // reopened, the places of the list are ticked; unticking one takes it out of the list
  await open.click();
  await expect(rows(page).first()).toBeVisible();
  await expect(count(page)).toHaveText("1 of 5 places chosen");
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).uncheck();
  await page.getByRole("checkbox", { name: "Bay Canyon Area" }).check();
  await page.getByTestId("place-picker-apply").click();
  await expect(picker(page)).toHaveCount(0);
  await expect(list).toHaveCount(2);
  await expect(list.nth(0)).toContainText("First Lease Block");
  await expect(list.nth(1)).toContainText("Bay Canyon Area");
  expect(plHash(page)).not.toContain("KEYS");
  expect(plHash(page)).toContain("p.FXP%3ABAY.");
});

test.describe("at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the dialog fits the screen, with its map, its table and its buttons in reach", async ({
    page,
  }) => {
    await boot(page, "&ov=fx_picker&ovp=fx_picker:FXP:KEYS&tool=layers");
    const chip = page.locator('[data-testid="place-layer-pick"][data-slug="fx_picker"]');
    await expect(chip).toHaveText("1 of 5");
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
    await expect(rows(page).first()).toBeVisible();
    await expect(count(page)).toHaveText("1 of 5 places chosen");

    const inView = async (testId: string) => {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box, testId).not.toBeNull();
      expect(box!.x, `${testId} left`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${testId} right`).toBeLessThanOrEqual(390);
      expect(box!.y, `${testId} top`).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height, `${testId} bottom`).toBeLessThanOrEqual(844);
      return box!;
    };
    expect((await inView("place-picker-map")).height).toBeGreaterThan(100);
    const listBox = await inView("place-picker-list");
    expect(listBox.width).toBeGreaterThan(280);
    expect(listBox.height).toBeGreaterThan(150);
    await inView("place-picker-filter");
    await inView("place-picker-apply");
    // no sideways scroll of the page behind or of the dialog
    expect(
      await page.evaluate(() => {
        const d = document.querySelector("dialog[open]")!;
        return d.scrollWidth <= d.clientWidth + 1;
      }),
    ).toBe(true);

    await page.getByRole("checkbox", { name: "Gulf Banks Area" }).check();
    await page.getByTestId("place-picker-apply").click();
    await expect.poll(() => param(page, "ovp")).toBe("fx_picker:FXP:GULF,FXP:KEYS");
  });
});
