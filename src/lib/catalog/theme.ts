// lib/catalog/theme.ts -- the catalog grouped by theme (0.13.0, ATL-09 / audit ATL-17): what a collection shows, read from
// its own `sdm:response_type`, never from which catalog or instance it came from (the groups "OceanMetrics",
// "MarineSensitivity v7" named publishers, not subjects). One rule for the catalog page (`catalog/model.ts` groupCards) and
// the Collections lens' picker. No collection id is named here: a new collection finds its theme from its own metadata.
import type { CollectionEntry } from "./load";

export type CatalogTheme =
  "summaries" | "suitability" | "ranges" | "density" | "other" | "unlisted";

/** the themes in the order they are listed; a theme with no collection is dropped by the caller. */
export const THEME_ORDER: readonly CatalogTheme[] = [
  "summaries",
  "suitability",
  "ranges",
  "density",
  "other",
  "unlisted",
];

export const THEME_LABEL: Record<CatalogTheme, string> = {
  summaries: "Biodiversity summaries",
  suitability: "Habitat suitability",
  ranges: "Ranges and critical habitat",
  density: "Density",
  other: "Other",
  unlisted: "Unlisted (shared by link)",
};

/** `sdm:response_type` -> theme: `mixed` (several layers per item: richness, shares, merged scores) and `none` (a count
 * of records, not a model) are summaries, and so is a collection without one that names its metric (`atlas:metric`);
 * anything unknown, or a collection that could not be read, is "Other". */
const BY_RESPONSE: Record<string, CatalogTheme> = {
  mixed: "summaries",
  none: "summaries",
  suitability: "suitability",
  probability: "suitability",
  range: "ranges",
  density: "density",
  abundance: "density",
};

/** the theme a catalog entry is listed under; an unlisted collection (shared by link) keeps its own group. */
export function themeOf(entry: Pick<CollectionEntry, "group" | "collection">): CatalogTheme {
  if (entry.group === "unlisted") return "unlisted";
  const c = entry.collection;
  const rt = c?.["sdm:response_type"];
  if (typeof rt === "string") return BY_RESPONSE[rt.toLowerCase()] ?? "other";
  // no model response: a collection that names its metric (`atlas:metric`, the OBIS H3 indicators) is a summary
  return c && typeof (c as Record<string, unknown>)["atlas:metric"] === "string"
    ? "summaries"
    : "other";
}

export interface ThemeGroup<T> {
  theme: CatalogTheme;
  label: string;
  items: T[];
}

/** `entries` by theme, in {@link THEME_ORDER}, each in the catalog's own order, empty themes dropped. */
export function groupByTheme<E extends Pick<CollectionEntry, "group" | "collection">>(
  entries: readonly E[],
): ThemeGroup<E>[] {
  return THEME_ORDER.map((theme) => ({
    theme,
    label: THEME_LABEL[theme],
    items: entries.filter((e) => themeOf(e) === theme),
  })).filter((g) => g.items.length > 0);
}
