// The Summarize tool: the rail's old Places and Table entries in one panel -- a sentence, then Places | Table
// tabs (`src/places/SummarizePanel.svelte`). Hermetic like e2e/shell.panel.spec.ts.
import { expect, test, type Page } from "@playwright/test";
import { routeBucket, waitForHydration } from "./hermetic";
import { blockWasm, routeBasemapStyle, routeGlyphs } from "./map-hermetic";

test.use({ viewport: { width: 1280, height: 800 } });

async function gotoApp(page: Page, path = "/") {
  await blockWasm(page);
  await routeBucket(page);
  await routeBasemapStyle(page);
  await routeGlyphs(page);
  await page.goto(path);
  await waitForHydration(page);
}

test("Summarize opens on its Places view; the sentence says what it does", async ({ page }) => {
  await gotoApp(page);
  await page.locator('#rail-region button[aria-label="Summarize"]').click();
  await expect(page.getByTestId("summarize-what")).toContainText(
    /^Summarize .* over the places you choose\.$/,
  );
  const places = page.getByRole("tab", { name: "Places" });
  await expect(places).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("places-heading")).toBeVisible();
});

test("the Table view says so when no place is chosen, and points back to Places", async ({
  page,
}) => {
  await gotoApp(page);
  await page.locator('#rail-region button[aria-label="Summarize"]').click();
  await page.getByRole("tab", { name: "Table" }).click();
  await expect(page.getByTestId("summarize-table-note")).toContainText("No places chosen yet.");
  await page.getByRole("button", { name: "Choose places in the Places view" }).click();
  await expect(page.getByRole("tab", { name: "Places" })).toHaveAttribute("aria-selected", "true");
});

test("arrow keys move between the two tabs", async ({ page }) => {
  await gotoApp(page);
  await page.locator('#rail-region button[aria-label="Summarize"]').click();
  await page.getByRole("tab", { name: "Places" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Table" })).toBeFocused();
});

test("an old ?tool=table link opens Summarize on its Table view", async ({ page }) => {
  await gotoApp(page, "/?tool=table");
  await expect(page.locator('#rail-region button[aria-label="Summarize"]')).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(page.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-selected", "true");
});

test("an old ui= token naming the Table tool (v4, t) opens Summarize on its Table view", async ({
  page,
}) => {
  await gotoApp(page, "/?ui=4.t.l.420.f.d");
  await expect(page.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-selected", "true");
});

test("the Layers panel's Place boundaries line names Summarize and opens it", async ({ page }) => {
  await gotoApp(page);
  const help = page.getByTestId("boundaries-help");
  await expect(help).toContainText(
    "They are drawn to look at. To compute over places, use Summarize.",
  );
  await help.getByRole("button", { name: "Summarize" }).click();
  await expect(page.locator('#rail-region button[aria-label="Summarize"]')).toHaveAttribute(
    "aria-current",
    "true",
  );
});

// regression (2026-12-20): at 11px "Summarize" needed 58px idle and 63px pressed against the item's 56px and was
// drawn as "Summa…". a long label takes the item's full width a pixel smaller (RailButton.svelte `.is-long`)
test("the rail shows the whole word Summarize, idle and pressed", async ({ page }) => {
  await gotoApp(page, "/?tour=off");
  const label = page.locator(".railitem", { hasText: "Summarize" }).locator(".railitem-label");
  const cut = () => label.evaluate((el) => el.scrollWidth > el.clientWidth);
  await expect(label).toBeVisible();
  expect(await cut()).toBe(false);
  await page.locator(".railitem", { hasText: "Summarize" }).click();
  expect(await cut()).toBe(false);
});
