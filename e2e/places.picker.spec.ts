// The place picker (`<om-place-picker>` of @oceanmetrics/places-ui in `src/places/PlacePickerDialog.svelte`, since
// 0.14.0; its own DOM is an open shadow root, which Playwright's locators pierce) end to end, opened from its places:
// the Layers panel's Boundaries
// section ("Add boundaries" opens its chooser; a boundary's count reopens it on that collection) and Summarize's
// "Pick from gazetteer" (its chooser, Summarize these the primary action). HERMETIC: the gazetteer is the small synthetic tree of tests/fixtures/picker/ (two
// collections, real PMTiles made with tippecanoe, an index with the live columns), served under the gazetteer's
// own URLs with Range answered as S3 does; the catalog and every map origin are routed (`e2e/hermetic.ts`).
// Proves what the unit tests cannot: the chooser lists the collections and goes to one and back, the table and
// the map choose the same places and light the same place under the pointer, Draw writes `ov` + `ovp` by
// replaceState and the main map then draws only the chosen places, the row says "2 of 5", Summarize these adds
// the ticked places and says what did not fit, Escape and Cancel change nothing, focus stays in the dialog and
// goes back to the opener, and the dialog fits a 390 px screen.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { gazetteerPath, routeBucket, waitForHydration } from "./hermetic";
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
    (url) => gazetteerPath(url.href) !== null,
    safeRoute((route) => {
      const rel = decodeURIComponent(gazetteerPath(route.request().url()) ?? "");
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
/** a part of the element (its shadow root: `data-r` regions, `data-a` controls) */
const part = (page: Page, sel: string) => page.locator(`om-place-picker ${sel}`);
const rows = (page: Page) => part(page, "[data-r=scroll] tbody tr");
const rowOf = (page: Page, id: string) => part(page, `[data-r=scroll] tbody tr[data-id="${id}"]`);
/** the shown collection's line: "Fixture sanctuaries · 5 places · 2 chosen" */
const count = (page: Page) => part(page, "[data-r=coll]");
const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
/** the `#pl=` tokens as written: a `p.` token carries its place id percent-encoded (`FXP%3AKEYS`) */
const plHash = (page: Page) => decodeURIComponent(new URL(page.url()).hash);

const addButton = (page: Page) => page.getByTestId("boundaries-add");
const entry = (page: Page, slug: string) =>
  part(page, `[data-r=chooser] .entry[data-slug="${slug}"]`);
const entries = (page: Page) => part(page, "[data-r=chooser] .entry");
const search = (page: Page) => part(page, "#q");
const filter = (page: Page) => part(page, "#filter");
const chooseAll = (page: Page) => part(page, "[data-a=bulk-on]");
const chooseNone = (page: Page) => part(page, "[data-a=bulk-off]");
const back = (page: Page) => part(page, "[data-a=back]");
const rowChip = (page: Page, slug = "fx_picker") =>
  page.locator(`[data-testid="place-layer-pick"][data-slug="${slug}"]`);

/** "Add boundaries", then the chooser's entry of `slug`: its places are shown. */
async function addFromLayers(page: Page, slug = "fx_picker") {
  const add = addButton(page);
  await add.scrollIntoViewIfNeeded();
  await add.click();
  await expect(part(page, "[data-r=chooser]")).toBeVisible();
  await entry(page, slug).click();
  await expect(rows(page).first()).toBeVisible();
  return add;
}

/** a drawn boundary's count button: the picker opens on its places, no chooser. */
async function openFromRow(page: Page, slug = "fx_picker") {
  const chip = rowChip(page, slug);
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
            !!map.getLayer("om-picker-fill") &&
            !map.isMoving() &&
            map.queryRenderedFeatures(undefined, { layers: ["om-picker-fill"] }).length > 0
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

test("Layers: none on is one sentence and a button; Add boundaries opens the chooser, Draw draws the ticked places", async ({
  page,
}) => {
  await boot(page);
  const section = page.getByTestId("place-layers");
  await expect(section.getByTestId("boundaries-none")).toHaveText(
    "No boundaries on the map. Add some to outline places such as sanctuaries or wind leases.",
  );
  await expect(section.getByRole("checkbox")).toHaveCount(0); // no list of switches
  await expect(section.getByTestId("boundary-row")).toHaveCount(0);

  const add = addButton(page);
  await add.click();
  const dialog = page.getByRole("dialog", { name: "Add boundaries" });
  await expect(dialog).toBeVisible();
  // the chooser: a search box and the collections under their authority, each with its count; none drawn
  await expect(part(page, "[data-r=say]")).toHaveText("2 collections");
  await expect(dialog.getByRole("heading", { name: "FX_" })).toBeVisible();
  await expect(entry(page, "fx_picker")).toContainText("Fixture sanctuaries");
  await expect(entry(page, "fx_picker")).toContainText("5 places · protected area");
  await expect(entry(page, "fx_other")).toContainText("2 places · lease");
  await expect(dialog.getByText("drawn", { exact: true })).toHaveCount(0);
  // focus is in the chooser, on the collection it opens on (none used yet, no instance default here: the first)
  await expect(entry(page, "fx_other")).toBeFocused();
  // one search: the collections by title, agency or kind of place, and the places by name (one hit per place)
  await search(page).fill("lease");
  await expect(part(page, "[data-r=fcolls] .entry")).toHaveCount(1);
  await expect(part(page, "[data-r=fcolls] .entry")).toHaveAttribute("data-slug", "fx_other");
  await expect(part(page, "[data-r=hits] .hbtn")).toHaveCount(2);
  await expect(part(page, "[data-r=say]")).toHaveText("2 places · 1 collection");
  await search(page).fill("");

  await entry(page, "fx_picker").click();
  await expect(rows(page)).toHaveCount(5);
  await expect(count(page)).toContainText("Fixture sanctuaries");
  await expect(back(page)).toBeFocused();
  // nothing ticked: Draw draws every place; Summarize these waits for a tick
  await expect(count(page)).toContainText("5 places · 0 chosen");
  await expect(page.getByTestId("place-picker-draw")).toHaveText("Draw all 5");
  await expect(page.getByTestId("place-picker-summarize")).toBeDisabled();

  // the filter narrows by name or id; the bulk buttons then speak of the rows shown
  await filter(page).fill("keys");
  await expect(rows(page)).toHaveCount(1);
  await expect(chooseAll(page)).toHaveText("Choose the 1 shown");
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).check();
  await filter(page).fill("fxp:chan");
  await chooseAll(page).click();
  await filter(page).fill("");
  await expect(rows(page)).toHaveCount(5);
  await expect(count(page)).toContainText("5 places · 2 chosen");
  await expect(page.getByTestId("place-picker-draw")).toHaveText("Draw 2 of 5");

  // nothing is written until Draw
  expect(param(page, "ov")).toBeNull();
  await page.getByTestId("place-picker-draw").click();
  await expect(picker(page)).toHaveCount(0);
  await expect.poll(() => param(page, "ov")).toBe("fx_picker");
  expect(param(page, "ovp")).toBe("fx_picker:FXP:CHAN,FXP:KEYS");
  expect(page.url()).toContain("ovp=fx_picker:FXP:CHAN,FXP:KEYS"); // readable, not percent-encoded
  expect(await page.evaluate(() => (window as unknown as Seams).__pushes())).toBe(0);
  await expect(add).toBeFocused();

  // one row: swatch, title, "2 of 5", about, remove
  const row = section.getByTestId("boundary-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Fixture sanctuaries");
  await expect(rowChip(page)).toHaveText("2 of 5");
  await expect(
    row.getByRole("button", { name: "Remove Fixture sanctuaries from the map" }),
  ).toBeVisible();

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

  // the row's count reopens on the places, no chooser; "Choose all" then Draw is every place again. Choose all takes
  // the collection whole, one entry and one chip (`choose-all="collection"`, 0.16.0)
  await openFromRow(page);
  await expect(page.getByRole("dialog", { name: "Places to draw" })).toBeVisible();
  await expect(count(page)).toContainText("5 places · 2 chosen");
  await chooseAll(page).click();
  await expect(count(page)).toContainText("5 places · all chosen");
  await expect(part(page, "[data-r=chips] .chip > span")).toHaveText([
    "All 5 of Fixture sanctuaries",
  ]);
  await expect(page.getByTestId("place-picker-draw")).toHaveText("Draw all 5");
  await page.getByTestId("place-picker-draw").click();
  await expect.poll(() => param(page, "ovp")).toBeNull();
  expect(param(page, "ov")).toBe("fx_picker");
  await expect(rowChip(page)).toHaveText("all 5");
  await expect(rowChip(page)).toBeFocused();

  // the chooser marks what is drawn, and opens on the collection used last
  await add.click();
  await expect(entry(page, "fx_picker")).toContainText("drawn");
  await expect(entry(page, "fx_picker")).toBeFocused();
  await page.keyboard.press("Escape");
});

test("Layers: a subset link reproduces; Remove keeps the choice for when it is added again", async ({
  page,
}) => {
  await boot(page, "&ov=fx_picker&ovx=fx_picker:FXP:ISLE");
  await expect(rowChip(page)).toHaveText("4 of 5");
  await page.getByTestId("boundary-remove").click();
  await expect.poll(() => param(page, "ov")).toBeNull(); // none on: the key is left out
  expect(param(page, "ovx")).toBe("fx_picker:FXP:ISLE");
  await expect(page.getByTestId("boundary-row")).toHaveCount(0);
  await expect(page.getByTestId("boundaries-none")).toBeVisible();

  // added again from the chooser, it opens with every place but the one left out
  await addFromLayers(page);
  await expect(count(page)).toContainText("5 places · 4 chosen");
  await expect(page.getByRole("checkbox", { name: "Isle Shoal Area" })).not.toBeChecked();
  await expect(page.getByTestId("place-picker-draw")).toHaveText("Draw 4 of 5");
});

test("two boundaries on: two rows in draw order, Remove all", async ({ page }) => {
  await boot(page, "&ov=fx_other,fx_picker&ovp=fx_picker:FXP:KEYS");
  const rowsOn = page.getByTestId("boundary-row");
  await expect(rowsOn).toHaveCount(2);
  await expect(rowsOn.nth(0)).toContainText("Fixture leases");
  await expect(rowsOn.nth(0)).toContainText("all 2");
  await expect(rowsOn.nth(1)).toContainText("1 of 5");
  await page.getByRole("button", { name: "Remove all" }).click();
  await expect.poll(() => param(page, "ov")).toBeNull(); // none on: the key is left out
  await expect(rowsOn).toHaveCount(0);
});

test("the map and the table are one selection: a click on a place ticks its row, hover lights both", async ({
  page,
}) => {
  await boot(page, "&ov=fx_picker");
  await openFromRow(page);
  const state = (id: string) =>
    page.evaluate(
      (placeId) =>
        (window as unknown as Seams).__atlasPickerMap!.handle.map.getFeatureState({
          source: "om-picker",
          sourceLayer: "fx_picker",
          id: placeId,
        }),
      id,
    );
  // a boundary drawn whole opens as its whole collection (one entry, 0.16.0), every row ticked and every place lit on
  // the map (places-ui 0.3.0 lights a whole collection, here where the binding adds no layer)
  await expect(count(page)).toContainText("5 places · all chosen");
  await expect(page.getByRole("checkbox", { name: "Gulf Banks Area" })).toBeChecked();
  await pickerPoint(page, KEYS);
  await expect.poll(async () => (await state("FXP:KEYS")).on).toBe(true);
  await expect.poll(async () => (await state("FXP:GULF")).on).toBe(true);
  // none, to start this test from nothing: the places go dark
  await chooseNone(page).click();
  await expect(count(page)).toContainText("5 places · 0 chosen");
  await expect.poll(async () => (await state("FXP:KEYS")).on).toBe(false);

  // a click on a polygon of the picker's map chooses it
  const keys = await pickerPoint(page, KEYS);
  await page.mouse.click(keys.x, keys.y);
  await expect(page.getByRole("checkbox", { name: "Keys Reef Area" })).toBeChecked();
  await expect(count(page)).toContainText("5 places · 1 chosen");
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
  await expect(rowOf(page, "FXP:GULF")).toHaveClass(/\bhov\b/);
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
  const add = addButton(page);
  await add.click();
  const dialog = page.getByRole("dialog", { name: "Add boundaries" });
  // the chooser: arrow keys move along the entries, Enter opens one, "All collections" goes back
  await expect(entry(page, "fx_other")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(entry(page, "fx_picker")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(entry(page, "fx_other")).toBeFocused();
  await page.keyboard.press("End");
  await expect(entry(page, "fx_picker")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows(page).first()).toBeVisible();
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).check();
  await back(page).click();
  await expect(entry(page, "fx_picker")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(picker(page)).toHaveCount(0);
  expect(param(page, "ov")).toBeNull();
  await expect(add).toBeFocused();

  // the choice of a cancelled dialog is not remembered
  await addFromLayers(page);
  await expect(count(page)).toContainText("5 places · 0 chosen");
  // one place chosen: its chip (after the host's buttons, inside the element) is in the Tab order too
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).check();
  await expect(part(page, "[data-a=drop]")).toHaveCount(1);
  let chipReached = false;

  // Tab never leaves the dialog
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => !!document.activeElement?.closest("dialog")),
      `Tab ${i + 1} left the dialog`,
    ).toBe(true);
    chipReached ||= await page.evaluate(
      () =>
        document
          .querySelector("om-place-picker")
          ?.shadowRoot?.activeElement?.getAttribute("data-a") === "drop",
    );
  }
  expect(chipReached, "Tab reaches the chosen place's chip").toBe(true);
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(picker(page)).toHaveCount(0);
  expect(param(page, "ov")).toBeNull();
  await expect(add).toBeFocused();
});

test("Layers: Summarize these adds the ticked places to Summarize, says so, and opens Summarize", async ({
  page,
}) => {
  await boot(page);
  await addFromLayers(page);
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).check();
  await page.getByRole("checkbox", { name: "Gulf Banks Area" }).check();
  await page.getByTestId("place-picker-summarize").click();
  await expect(picker(page)).toHaveCount(0);
  await expect.poll(() => plHash(page)).toContain("p.FXP%3AKEYS.");
  expect(plHash(page)).toContain("p.FXP%3AGULF.");
  expect(param(page, "ov")).toBeNull(); // summarized, not drawn
  await expect(page.locator('#rail-region button[aria-label="Summarize"]')).toHaveAttribute(
    "aria-current",
    "true",
  );
  // said in a toast (and the one live region)
  await expect(
    page.locator(".toast").filter({ hasText: "Added 2 places to Summarize." }),
  ).toBeVisible();
});

test("Layers: what does not fit Summarize's 50 places is counted, in the dialog and after", async ({
  page,
}) => {
  const held = Array.from({ length: 48 }, (_, i) => `p.H${i}.Held${i}`).join("~");
  await boot(page, `#pl=${held}`);
  await addFromLayers(page);
  await chooseAll(page).click();
  await expect(page.getByTestId("place-picker-note")).toContainText(
    "2 will be added to Summarize; 3 will not fit (at most 50 places).",
  );
  await page.getByTestId("place-picker-summarize").click();
  await expect(
    page.locator(".toast").filter({ hasText: "3 did not fit: Summarize takes at most 50 places." }),
  ).toBeVisible();
  await expect.poll(() => plHash(page).split("~").length).toBe(50);
});

test("Summarize: Pick from gazetteer opens the chooser of areas; Summarize these adds and drops by reference", async ({
  page,
}) => {
  await boot(page, "&tool=places&ov=fx_other");
  const open = page
    .getByRole("region", { name: "Pick from gazetteer" })
    .getByRole("button", { name: "Pick from gazetteer" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Pick places" });
  await expect(dialog).toBeVisible();
  await expect(entries(page)).toHaveCount(2);
  await expect(entry(page, "fx_other")).toContainText("drawn");

  // one place from each of two collections, in one go
  await entry(page, "fx_picker").click();
  await expect(rows(page)).toHaveCount(5);
  // from Summarize, Summarize these comes first
  const actions = page.locator(".actions [data-action]");
  await expect(actions).toHaveText(["Summarize these", "Draw all 5"]);
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).check();
  await back(page).click();
  await entry(page, "fx_other").click();
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole("checkbox", { name: "First Lease Block" }).check();

  expect(page.url()).not.toContain("pl=");
  await page.getByTestId("place-picker-summarize").click();
  await expect(picker(page)).toHaveCount(0);
  await expect.poll(() => plHash(page)).toContain("p.FXP%3AKEYS.");
  expect(plHash(page)).toContain("p.FXO%3AONE.");
  const list = page.locator(".place-row");
  await expect(list).toHaveCount(2);
  await expect(list.nth(0)).toContainText("Keys Reef Area");
  await expect(list.nth(1)).toContainText("First Lease Block");
  await expect(open).toBeFocused();
  // the places added are one history entry (ATL-07: Back returns to the list before them)
  expect(await page.evaluate(() => (window as unknown as Seams).__pushes())).toBe(1);

  // reopened, the places of the list are ticked; unticking one takes it out of the list
  await open.click();
  await expect(entry(page, "fx_other")).toBeFocused(); // the collection used last
  await entry(page, "fx_picker").click();
  await expect(count(page)).toContainText("5 places · 1 chosen");
  await page.getByRole("checkbox", { name: "Keys Reef Area" }).uncheck();
  await page.getByRole("checkbox", { name: "Bay Canyon Area" }).check();
  await page.getByTestId("place-picker-summarize").click();
  await expect(picker(page)).toHaveCount(0);
  await expect(list).toHaveCount(2);
  await expect(list.nth(0)).toContainText("First Lease Block");
  await expect(list.nth(1)).toContainText("Bay Canyon Area");
  expect(plHash(page)).not.toContain("KEYS");

  // Draw from Summarize: the ticked places become the collection's boundary
  await open.click();
  await entry(page, "fx_picker").click();
  await page.getByTestId("place-picker-draw").click();
  await expect.poll(() => param(page, "ov")).toBe("fx_other,fx_picker");
  expect(param(page, "ovp")).toBe("fx_picker:FXP:BAY");
});

test.describe("at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  const locate = (page: Page, what: string) =>
    what.startsWith("place-picker-") ? page.getByTestId(what) : part(page, what);
  const inView = async (page: Page, testId: string) => {
    const box = await locate(page, testId).first().boundingBox();
    expect(box, testId).not.toBeNull();
    expect(box!.x, `${testId} left`).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width, `${testId} right`).toBeLessThanOrEqual(390);
    expect(box!.y, `${testId} top`).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height, `${testId} bottom`).toBeLessThanOrEqual(844);
    return box!;
  };
  const noSideways = (page: Page) =>
    page.evaluate(() => {
      const d = document.querySelector("dialog[open]")!;
      return d.scrollWidth <= d.clientWidth + 1;
    });

  test("the chooser and the dialog fit the screen, with the map, the table and both buttons in reach", async ({
    page,
  }) => {
    await boot(page, "&ov=fx_picker&ovp=fx_picker:FXP:KEYS&tool=layers");
    await expect(rowChip(page)).toHaveText("1 of 5");
    const add = addButton(page);
    await add.scrollIntoViewIfNeeded();
    await add.click();
    await inView(page, "#q");
    await inView(page, "[data-r=chooser] .entry");
    expect(await noSideways(page)).toBe(true);
    await entry(page, "fx_picker").click();
    await expect(rows(page).first()).toBeVisible();
    await expect(count(page)).toContainText("5 places · 1 chosen");

    // on a phone the map is a band above the table, 8rem to 12rem (places-ui 0.3.1, `--om-place-picker-map-band`), and
    // the pane scrolls: the filter is in view, the table and its pager after the pane is scrolled to them
    const band = (await inView(page, "place-picker-map")).height;
    expect(band).toBeGreaterThanOrEqual(128);
    expect(band).toBeLessThanOrEqual(192);
    await inView(page, "#filter");
    await part(page, "[data-r=scroll]").scrollIntoViewIfNeeded();
    const listBox = await inView(page, "[data-r=scroll]");
    expect(listBox.width).toBeGreaterThan(280);
    expect(listBox.height).toBeGreaterThan(150);
    await inView(page, "place-picker-draw");
    await inView(page, "place-picker-summarize");
    expect(await noSideways(page)).toBe(true);

    await page.getByRole("checkbox", { name: "Gulf Banks Area" }).check();
    await page.getByTestId("place-picker-draw").click();
    await expect.poll(() => param(page, "ovp")).toBe("fx_picker:FXP:GULF,FXP:KEYS");
  });
});
