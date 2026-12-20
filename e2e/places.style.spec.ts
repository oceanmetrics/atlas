// The Boundaries' style control (0.11.0, `src/places/OverlayStyleEditor.svelte`, rules in `overlayStyle.ts`,
// `overlayLook.ts`, `overlayStyleEdit.ts`) end to end. HERMETIC: the gazetteer is the picker's synthetic tree
// (tests/fixtures/picker/: two collections, real PMTiles, an index with the live columns) under the gazetteer's own
// URLs; the catalog, every map origin and the GEBCO / land basemap tiers are routed, and a last-resort route
// records and aborts anything else, which the tests assert is nothing. Proves what the unit tests cannot: two
// collections drawn by an old link differ on the map, the swatch button opens the popover from the keyboard and
// Escape gives focus back, one colour / a ramp / a single place / the outline and fill each write `ovs=` by
// replaceState and reach the map's paint, the row's swatch and its name follow, Back to the default clears the key,
// a malformed `ovs=` draws the defaults, and the popover fits a 390 px screen.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { gazetteerPath, routeBucket, waitForHydration } from "./hermetic";
import { ZONES_PMTILES_PATH, blockWasm, fulfillRanged } from "./map-hermetic";
import { safeRoute } from "./routeSafety";

test.skip(({ browserName }) => browserName !== "chromium", "WebGL gate: chromium only (S2)");
test.use({ viewport: { width: 1280, height: 900 } });

const FIX = fileURLToPath(new URL("../tests/fixtures/picker/", import.meta.url));
const STORAGE_ORIGIN = "https://storage.oceanmetrics.io";
const S3_BUCKET = "https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public";
const BASEMAP_PMTILES = readFileSync(ZONES_PMTILES_PATH);

type MapLike = {
  getLayer(id: string): unknown;
  getPaintProperty(id: string, prop: string): unknown;
};
type Seams = { __atlasMap?: { handle: { map: MapLike } }; __pushes: () => number };

/** every request that reached no fixture: must stay empty */
async function boot(page: Page, query = ""): Promise<string[]> {
  const leaks: string[] = [];
  await page.addInitScript(() => {
    let pushes = 0;
    const orig = history.pushState.bind(history);
    history.pushState = (...a) => {
      pushes++;
      return orig(...a);
    };
    (window as unknown as { __pushes: () => number }).__pushes = () => pushes;
  });
  // the last resort (registered first, so every other route runs before it): record and abort
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    safeRoute((route) => {
      leaks.push(route.request().url());
      return route.abort();
    }),
  );
  await blockWasm(page);
  await routeBucket(page);
  await page.route(
    (url) => url.href.startsWith(`${S3_BUCKET}/basemap/`) && url.pathname.endsWith(".pmtiles"),
    safeRoute((route) => fulfillRanged(route, BASEMAP_PMTILES)),
  );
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
  await page.route(
    (url) => url.origin === STORAGE_ORIGIN,
    safeRoute((route) => {
      const u = new URL(route.request().url());
      return route.fallback({ url: `${S3_BUCKET}${u.pathname}${u.search}` });
    }),
  );
  await page.goto(`./?tour=off${query}`);
  await waitForHydration(page);
  return leaks;
}

const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const rowOf = (page: Page, slug: string) =>
  page.locator(`[data-testid="boundary-row"][data-slug="${slug}"]`);
const trigger = (page: Page, slug: string) =>
  rowOf(page, slug).getByTestId("boundary-style").locator("button.style-trigger");
const editor = (page: Page) => page.getByTestId("boundary-style-editor");
/** a paint property of a layer of the main map, once the layer is there */
const paint = (page: Page, id: string, prop: string) =>
  page.evaluate(
    ([id, prop]) => {
      const map = (window as unknown as Seams).__atlasMap?.handle.map;
      return map?.getLayer(id) ? map.getPaintProperty(id, prop) : "(no layer)";
    },
    [id, prop],
  );

async function openStyle(page: Page, slug: string) {
  const t = trigger(page, slug);
  await t.scrollIntoViewIfNeeded();
  await t.focus();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeVisible();
  return t;
}

test("two collections from an old link differ; one colour from the keyboard, Escape gives focus back", async ({
  page,
}) => {
  const leaks = await boot(page, "&ov=fx_picker,fx_other");
  await expect(rowOf(page, "fx_other")).toBeVisible();
  // the first keeps its published colours (as before 0.11.0), the second takes the palette's first colour
  await expect.poll(() => paint(page, "ov-fx_picker-line", "line-color")).toBe("#a85f00");
  await expect.poll(() => paint(page, "ov-fx_other-line", "line-color")).toBe("#56b4e9");
  expect(param(page, "ovs")).toBeNull();
  await expect(trigger(page, "fx_other")).toHaveAccessibleName(
    "Style of Fixture leases: one colour. Change style",
  );

  const t = await openStyle(page, "fx_other");
  await expect(t).toHaveAttribute("aria-expanded", "true");
  await expect(editor(page)).toContainText("Style of Fixture leases");
  const pushes = await page.evaluate(() => (window as unknown as Seams).__pushes());
  // the swatches are radios (named, the chip is their label): arrow keys walk them, as in any radio group
  await editor(page).getByRole("radio", { name: "Default" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(editor(page).getByRole("radio", { name: "sky blue" })).toBeChecked();
  await expect.poll(() => param(page, "ovs")).toBe("fx_other:c56b4e9");
  await editor(page).locator('label[title="vermillion"]').click();
  await expect(editor(page).getByRole("radio", { name: "vermillion" })).toBeChecked();
  await expect.poll(() => param(page, "ovs")).toBe("fx_other:cd55e00");
  await expect.poll(() => paint(page, "ov-fx_other-line", "line-color")).toBe("#d55e00");
  await expect(rowOf(page, "fx_other").locator(".swatch")).toHaveCSS(
    "background-color",
    "rgb(213, 94, 0)",
  );
  // an own colour through the native input
  await editor(page).getByTestId("boundary-style-color").fill("#123456");
  await expect.poll(() => param(page, "ovs")).toBe("fx_other:c123456");
  await expect.poll(() => paint(page, "ov-fx_other-fill", "fill-color")).toBe("#123456");
  // replaceState only
  expect(await page.evaluate(() => (window as unknown as Seams).__pushes())).toBe(pushes);

  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
  await expect(t).toBeFocused();
  expect(leaks).toEqual([]);
});

test("a ramp colours each place, a single place takes its own colour, outline and fill, then back to the default", async ({
  page,
}) => {
  const leaks = await boot(page, "&ov=fx_picker,fx_other");
  await expect(rowOf(page, "fx_picker")).toBeVisible();
  await openStyle(page, "fx_picker");

  await editor(page).getByRole("radio", { name: "From a ramp" }).check();
  await expect.poll(() => param(page, "ovs")).toBe("fx_picker:rokabe");
  // the place list is read, then each of the five places has its colour (A to Z: Bay, Channel, Gulf, Isle, Keys)
  await expect
    .poll(() => paint(page, "ov-fx_picker-line", "line-color"))
    .toEqual([
      "match",
      ["get", "place_id"],
      "FXP:BAY",
      "#56b4e9",
      "FXP:CHAN",
      "#009e73",
      "FXP:GULF",
      "#cc79a7",
      "FXP:ISLE",
      "#f0e442",
      "FXP:KEYS",
      "#d55e00",
      "#a85f00",
    ]);
  await editor(page).getByRole("radio", { name: "Viridis" }).check();
  await expect.poll(() => param(page, "ovs")).toBe("fx_picker:rviridis");
  await expect(rowOf(page, "fx_picker").locator(".swatch")).toHaveCSS(
    "background-image",
    /linear-gradient/,
  );

  // a single place in its own colour, on top of the ramp
  await editor(page).getByTestId("boundary-style-search").fill("gulf");
  await editor(page).getByRole("button", { name: "Gulf Banks Area" }).click();
  await expect.poll(() => param(page, "ovs")).toBe("fx_picker:rviridis,p56b4e9FXP:GULF");
  await expect(editor(page).getByTestId("boundary-style-places")).toContainText("Gulf Banks Area");
  await expect(editor(page).getByTestId("boundary-style-cap")).toHaveText(
    "1 of 20 places have their own colour.",
  );
  await expect(rowOf(page, "fx_picker").getByTestId("boundary-style-mark")).toBeVisible();
  await expect
    .poll(async () => JSON.stringify(await paint(page, "ov-fx_picker-line", "line-color")))
    .toContain('"FXP:GULF","#56b4e9"');

  await editor(page).getByRole("radio", { name: "Thick" }).check();
  await editor(page).getByRole("radio", { name: "None" }).check();
  await expect.poll(() => param(page, "ovs")).toBe("fx_picker:rviridis,w3,f0,p56b4e9FXP:GULF");
  await expect.poll(() => paint(page, "ov-fx_picker-line", "line-width")).toBe(4);
  await expect.poll(() => paint(page, "ov-fx_picker-fill", "fill-opacity")).toBe(0);
  await expect(trigger(page, "fx_picker")).toHaveAccessibleName(
    "Style of Fixture sanctuaries: from Viridis, 1 place in their own colour, thick outline, fill none. Change style",
  );

  await editor(page).getByTestId("boundary-style-reset").click();
  await expect.poll(() => param(page, "ovs")).toBeNull();
  await expect.poll(() => paint(page, "ov-fx_picker-line", "line-color")).toBe("#a85f00");
  expect(leaks).toEqual([]);
});

test("a link's styles draw at start; a malformed ovs draws the defaults and throws nothing", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await boot(page, "&ov=fx_picker,fx_other&ovs=fx_other:c123456,w2;fx_picker:pd55e00FXP:KEYS");
  await expect.poll(() => paint(page, "ov-fx_other-line", "line-color")).toBe("#123456");
  await expect.poll(() => paint(page, "ov-fx_other-line", "line-width")).toBe(2.5);
  await expect
    .poll(() => paint(page, "ov-fx_picker-fill", "fill-color"))
    .toEqual(["match", ["get", "place_id"], "FXP:KEYS", "#d55e00", "#e08a1e"]);

  await page.goto("./?tour=off&ov=fx_picker,fx_other&ovs=v9;fx_other:c123456;%%;bogus");
  await waitForHydration(page);
  await expect.poll(() => paint(page, "ov-fx_other-line", "line-color")).toBe("#56b4e9");
  expect(errors).toEqual([]);
});

test.describe("at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the popover fits the screen and every control is in reach", async ({ page }) => {
    await boot(page, "&ov=fx_picker,fx_other&tool=layers");
    await openStyle(page, "fx_other");
    const box = await editor(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    const reset = editor(page).getByTestId("boundary-style-reset");
    await reset.scrollIntoViewIfNeeded();
    await expect(reset).toBeInViewport();
  });
});
