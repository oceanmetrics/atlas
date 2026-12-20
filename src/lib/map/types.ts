// map/ — the shapes the three lenses (atlas-4 scores, atlas-5 species, atlas-6 places) hand to
// `composeStyle()`. Every type here is plain data: no MapLibre instance, no DOM. The only
// MapLibre things this file touches are `import type` style-spec types, which erase at compile
// time — that is what keeps `style.ts` and `layers/*` unit-testable under vitest's node
// environment (CLAUDE.md "Testing pyramid": the test asserts the function, the component calls it).
import type { FeatureCollection } from "geojson";
import type {
  ExpressionSpecification,
  LayerSpecification,
  SourceSpecification,
  StyleSpecification,
} from "maplibre-gl";
import type { MapView, Projection, ResolvedTheme } from "../state/types";

export type { LayerSpecification, SourceSpecification, StyleSpecification };
export type { MapView, Projection, ResolvedTheme };

/** the theme's CARTO vector basemap: a style.json URL `composeStyle()` fetches (via
 * `layers/basemap.ts#loadBasemapStyle()`, cached per theme) and merges whole — never a raster tile
 * template (CARTO's raster endpoint now requires a key; see `layers/basemap.ts`'s header). */
export interface BasemapSpec {
  /** absolute https URL of CARTO's GL style.json — always absolute (plan D2: never resolve
   * against the mount point). */
  url: string;
  /** shown by the on-map About card (spec.md §9), never by MapLibre's own control. */
  attribution: string;
}

/** one zone unit's choropleth, built by the lens from `boot.zones[unit]` values (atlas-4 §6.4).
 * Zones are a release capability (an instance with `release`); `layers/zones.ts`, reached only through
 * the instance module table, turns them into style layers. */
export interface ZoneFillSpec {
  /** the tile property a stop's `key` is matched against, e.g. `programarea_key`. */
  keyProperty: string;
  /** one `{key, color}` per zone; a key absent here paints `defaultColor`. */
  stops: ReadonlyArray<{ key: string; color: string }>;
  /** `lightgrey` in the Shiny app (`app.R:2318`) — a zone with no value is drawn, not dropped. */
  defaultColor: string;
  opacity: number;
  outlineColor: string;
}

/** label points for one unit — `boot.zones[unit][*].label_pt` (atlas-4 §6.2 step 3). */
export interface ZoneLabelSpec {
  /** GeoJSON FeatureCollection of points carrying `key` and `name` properties. */
  points: FeatureCollection;
  /** which property the symbol layer renders; `"key"` matches the Shiny app's `text_field`. */
  textProperty: string;
}

/** one drawable zone unit — a `boot.units[]` row plus whatever the lens adds on top. */
export interface ZoneUnitSpec {
  /** the unit *type*: `programarea`, `ecoregion`, `subregion`, `planarea`, … (`fld` minus `_key`). */
  unit: string;
  /** absolute https URL of the PMTiles archive (`boot.units[].pmtiles`). */
  pmtiles: string;
  /** the vector layer inside the archive (`boot.units[].source_layer`). */
  sourceLayer: string;
  /** human label (`boot.units[].label`), for the layers control; never used in a URL. */
  label?: string;
  /** omit for an outline-only unit (the default: atlas-4 draws a fill only for the selected unit). */
  fill?: ZoneFillSpec;
  /** omit for no labels; `layers/zones.ts` already refuses labels for `subregion` (zone_style). */
  labels?: ZoneLabelSpec;
  /** `false` hides the line layer without removing it (the layers control's switch). */
  lineVisible?: boolean;
  /** the key of ONE zone to outline in the selection colour (atlas-4 §6.6: a clicked zone's
   * highlight, `colors.ts`'s `SELECTION_COLOR`, 4 px) — filtered against the SAME vector
   * source/layer, so no separate geometry fetch is needed. `layers/zones.ts`'s
   * `zoneHighlightLayer()` builds it. */
  highlightKey?: string;
}

/** a release's zone units as style parts (`layers/zones.ts#composeZoneStyle`): the sources and the
 * roled layers `style.ts#composeStyle` places by role, and whether a zone label needs glyphs. */
export interface ZoneStyleParts {
  sources: Record<string, SourceSpecification>;
  layers: ReadonlyArray<{
    role: "choropleth" | "zone-fill" | "zone-line" | "zone-label" | "selection-line";
    layer: LayerSpecification;
  }>;
  glyphs: boolean;
}

/** a collection's `atlas:overlays` that are on, already turned into sources and roled layers by
 * `layers/collectionOverlays.ts#collectionOverlayStyle` (reached only from the Collections lens, so an
 * instance without that lens carries none of that module). The layers are in draw order, bottom first. */
export interface CollectionOverlayParts {
  sources: Record<string, SourceSpecification>;
  layers: ReadonlyArray<{ role: "collection-overlay"; layer: LayerSpecification }>;
}

/** a raster: the score COG, or an overlay such as `_outside_pra` (atlas-4 §6.2), drawn from titiler tiles or,
 * for an item with an EPSG:3857 COG asset, from `cog://` tiles (`raster/cog.ts`). */
export interface RasterLayerSpec {
  /** style source AND layer id (they share the id, as in `msens::add_cell_tiles`). */
  id: string;
  /** tile URL templates carrying literal `{z}/{x}/{y}` — build them with `layers/titiler.ts` or
   * `raster/cog.ts#cogRasterSource` (`template`). */
  tiles: string[];
  opacity: number;
  tileSize?: number;
  /** `false` → `visibility: "none"`; the overlay ships off by default (atlas-4 §6.2 step 5). */
  visible?: boolean;
  /** `[west, south, east, north]` — restricts which tiles MapLibre ever REQUESTS to the COG's own
   * footprint (0.10.21 fix 2: titiler 404s a WebMercatorQuad tile outside the COG's extent, and
   * MapLibre otherwise asks for every tile covering the current viewport regardless). Build it
   * with `layers/raster.ts`'s `rasterBoundsForGrid()`, never a literal — see that function's own
   * header for why a grid whose longitude wraps the antimeridian (`usa05`) gets the full
   * [-180,180] range here instead of a narrower but WRONG one. */
  bounds?: [number, number, number, number];
  /** the source's maxzoom: MapLibre overzooms above it (a browser-drawn COG's full-resolution zoom,
   * `atlas:zoom[1]`, so the protocol is never asked for tiles finer than the file). Absent = MapLibre's 22. */
  maxzoom?: number;
}

/** an `h3` collection's hexagons as style parts: the vector source of the map package's release slot (`h3r://`
 * tiles read in MapLibre's worker, `promoteId: "h3"`), its fill, and the selected hexagon's outline (or none).
 * Built by the lazy H3 layer (`lens/collection/h3/`); plain data, so `style.ts` stays Node-testable. */
export interface H3LayerSpec {
  sourceId: string;
  source: SourceSpecification;
  fill: LayerSpecification;
  selected: LayerSpecification | null;
}

/**
 * A gazetteer collection's PMTiles polygons, shown while "Pick from gazetteer" is on (places/
 * gazPick.ts) so a click can read a feature's `place_id`. Distinct from `RangeLayerSpec` (a per-species
 * filter): this is the Ocean Metrics gazetteer's own tile source, absolute-URL and
 * release-independent.
 */
export interface GazetteerLayerSpec {
  /** collection slug, e.g. `places`, `boem_wind_leases` -- also the source id suffix. */
  slug: string;
  /** absolute https PMTiles URL (the map module registers `pmtiles://` -- map.ts). */
  pmtiles: string;
  /** the vector layer inside the archive. */
  sourceLayer: string;
  /** the credit shown in the map attribution while this source is on the map (MapLibre's own
   * `attribution` source field, so it also reaches any control that reads it). */
  attribution: string;
}

/**
 * One gazetteer collection toggled on in the Layers panel's "Place layers" group (WP4): its PMTiles
 * drawn as a line plus a faint fill (polygons), a line (lines) or circles (points). Plain data like
 * every other spec here; `places/overlays.ts` builds it from a `layers.json` row.
 */
export interface PlaceOverlaySpec {
  /** collection slug, e.g. `noaa_sanctuaries` -- the source id suffix and the vector layer name. */
  slug: string;
  title: string;
  /** absolute https PMTiles URL (the map module registers `pmtiles://` -- map.ts). */
  pmtiles: string;
  /** the vector layer inside the archive (equals the slug). */
  sourceLayer: string;
  kind: "polygon" | "line" | "point";
  /** CSS colours from the collection's published paint (any CSS colour string). */
  fillColor: string;
  lineColor: string;
  lineWidth: number;
  /** the collection's credit; also MapLibre's own `attribution` source field. */
  attribution: string;
  /** single places chosen in the place picker (`?ovp=` / `?ovx=`): only these, or all but these, by the tiles'
   * `place_id`. Absent: every place of the collection. */
  subset?: { mode: "only" | "except"; ids: readonly string[] };
  /** 0.11.0, the boundary's style (`places/overlayStyle.ts`): a per-place colour paint (a MapLibre `match` on
   * `place_id`) for the fill and the outline, in place of `fillColor` / `lineColor`; absent = those colours. */
  fillPaint?: ExpressionSpecification;
  linePaint?: ExpressionSpecification;
  /** the fill's opacity (0 hides it but keeps it for hover and click); absent = `OVERLAY_FILL_OPACITY`. */
  fillOpacity?: number;
}

/** the selection highlight (atlas-4 §6.6 / §7: a cell ring or a zone outline, in
 * `colors.ts`'s `SELECTION_COLOR`). */
export interface SelectionSpec {
  /** whatever the lens computed: a cell square, a zone boundary, a drawn place. */
  features: FeatureCollection;
  /** overridden only by a test; the lens uses the shipped constant. */
  color?: string;
  /**
   * atlas-6 Deliverable 2's "show analysis cells" toggle: when true, `fill-opacity` reads each
   * feature's own `opacity` property (0-1, `pct / 100` — `places/cellSquares.ts` sets it) instead
   * of the flat 0.15 an ordinary selection highlight uses, so a lightly-covered cell paints
   * fainter than a fully-covered one.
   */
  cellOpacity?: boolean;
}

/**
 * The clicked raster position, kept on the map after the popup closes (Collections lens): a ring at the
 * point and, where the grid is known, the square of the cell the point falls in. Drawn above the data.
 */
export interface HighlightSpec {
  /** [lon, lat], longitude wrapped to [-180, 180) (MapLibre repeats the world, so one copy draws on all). */
  lngLat: [number, number];
  /** the cell's closed ring (5 positions, [lon, lat]); `null` = no grid known, the ring alone. */
  cell: [number, number][] | null;
}

/**
 * A PMTiles vector "presence" fill — atlas-5's ranges branch (an IUCN/BirdLife/critical-habitat
 * range polygon, `atlas-refs/"parity species app.md"` §6.2's PMTiles branch). A range is per-SPECIES-input, filtered to one `mdl_key`, and carries no outline/label.
 */
export interface RangeLayerSpec {
  /** style source AND layer id. */
  id: string;
  /** absolute https PMTiles URL (`asset.url`; the map module registers `pmtiles://` — map.ts). */
  pmtiles: string;
  /** the vector layer inside the archive (`asset.sourceLayer`). */
  sourceLayer: string;
  /** the property every feature carries the model id under (`"mdl_key"`, §6.2). */
  keyProperty: string;
  /** the value to filter to — `["==", ["get", keyProperty], key]`. */
  key: string;
  fillColor: string;
  opacity: number;
}
