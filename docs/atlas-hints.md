# `atlas:` hints and stac-sdm 1.1

A catalog the atlas reads carries three layers of metadata, and the atlas keeps them apart:

| Layer              | Where                                                                                         | What it answers                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Semantics          | `sdm:` (the [stac-sdm](https://github.com/oceanmetrics/stac-sdm) extension)                   | what a surface means: response, method, predictors, evaluation, uncertainty, spatial key |
| Structure          | existing STAC extensions (`cube:`, `raster:`, `proj:`, `table:`), asset roles and media types | where the values are and how they are laid out                                           |
| Presentation hints | `atlas:`                                                                                      | how this viewer draws it                                                                 |

Rules the code holds to:

- A hint never carries meaning another client needs. Remove every `atlas:` field and the data still say what they are.
- Every hint has a generic fallback. A hint that is absent, malformed or from a newer catalog is never an error:
  the collection is drawn without it (`src/lib/catalog/hooks.ts`, `unknownHooks`).
- A view is chosen by the shape of the data (a field, a role, an asset type), never by a collection id.
- The hints are declared in the platform profile `atlas-collection`
  (`platform/packages/catalog/schemas/atlas-collection.schema.json`, profile 1.1 for `atlas:profile`), which the
  pipeline validates what it writes against (`pipeline/atlas_pipeline/profiles.py`: `$OM_SCHEMAS_DIR`, else the
  installed `@oceanmetrics/catalog`, else a sibling platform checkout).
- Everything here is additive. A collection that declares stac-sdm 1.0.0 and none of the fields below is drawn
  exactly as before.

## Which `atlas:` fields are hints

| Field                                                             | On               | Says                                                               | Without it                                                         |
| ----------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `atlas:profile`                                                   | Collection       | the profile views of a clicked place (below)                       | no profile view                                                    |
| `atlas:flower`                                                    | Collection       | the same view with `layout: "flower"`; kept as an alias            | no profile view                                                    |
| `atlas:colormap`, `atlas:rescale`                                 | asset            | the ramp and its display range                                     | the default ramp over the declared range                           |
| `atlas:value_range`                                               | Item             | the display range; a value outside it is drawn and read as no data | `sdm:value_range` of the Item, then of the Collection, then 0 to 1 |
| `atlas:labels`                                                    | cube dimension   | the label of each value                                            | the value itself                                                   |
| `atlas:overlays`, `atlas:overlay_filters`, `atlas:overlay_filter` | Collection, Item | the collection's own vector layers and their filters               | the Item alone                                                     |
| `atlas:note`, `atlas:funders`, `atlas:acknowledgement`            | Collection       | credit lines                                                       | the STAC `providers` and `license`                                 |
| `atlas:absent`, `atlas:absent_note`                               | Item             | an Item that is empty by construction, and why                     | a read that finds no data                                          |

These are not semantics either, but the viewer's own wiring to a file (structure the STAC extensions do not name
yet): `atlas:dims` (an Item's place in the cube), `atlas:bidx` (its band), `atlas:value_column` (its column, see
the gaps below), `atlas:id_field`, `atlas:cell_species`, `atlas:taxa_registry`, `atlas:item_template`,
`atlas:taxon_dim`.

## `atlas:` fields that were semantics and now have an `sdm:` equivalent

Both are read; `sdm:` wins. An old name stays readable for two releases and logs one console note per page
(`src/lib/catalog/deprecated.ts`).

| Old                                                 | stac-sdm 1.1                                                                           | The atlas                                                                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `atlas:key_column` (asset)                          | `sdm:spatial_key.column`                                                               | prefers `sdm:spatial_key`; reads `atlas:key_column` until 0.10 with a deprecation note; neither = `FID` (`src/lib/sdm/spatialKey.ts`) |
| `atlas:uncertainty` (Collection)                    | an asset with role `uncertainty`, `sdm:uncertainty_type` and `sdm:of` on the same Item | never read `atlas:uncertainty` (it was planned, not built); reads the `sdm:` pairing (`src/lib/sdm/uncertainty.ts`)                   |
| `atlas:value_range` as the declared range           | `sdm:value_range`                                                                      | reads both; `atlas:value_range` stays the display hint, `sdm:value_range` is the fallback                                             |
| `sdm:h3_resolution` (asset, deprecated in the spec) | `sdm:spatial_key.resolution`                                                           | reads neither: the H3 layer takes its resolutions from the `h3` profile                                                               |

## What the atlas reads from stac-sdm 1.1

| Field                                                            | View                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| assets with role `uncertainty`, `sdm:uncertainty_type`, `sdm:of` | a "Surface" toggle (Prediction, SD, ...) in the Layers pane; the choice is `unc=<asset key>` in the URL. Pairing rule of the spec: same Item; `sdm:of`; else the sole `data` asset; else the same `sdm:month` or `sdm:season`                                                                                                                                                                                                                                                                           |
| `sdm:predictors`                                                 | the predictor list of the diagnostics panel; with a clicked point, each predictor whose `asset` or `href` is a cloud-optimized GeoTIFF is read at that pixel and marked on its response curve                                                                                                                                                                                                                                                                                                           |
| `sdm:evaluation`                                                 | the metrics table of the diagnostics panel                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| assets with role `diagnostic`, `sdm:diagnostic`, `sdm:predictor` | figures grouped by kind; `sdm:diagnostic: "bundle"` is the JSON the panel draws response curves, variable importance and the ROC curve from                                                                                                                                                                                                                                                                                                                                                             |
| `sdm:reviews`                                                    | "Expert review" in the Details pane: the mean rating of the reviews of this version as stars with their number ("4.5 of 5, 2 reviews"), then each review (stars, the reviewer linked to `id`, affiliation, day, comment). A review whose `version` is not the Item's is marked "review of version X" and is not in the mean. No contact detail is ever shown: a name or affiliation holding an `@` or a telephone number is replaced by "Reviewer" or dropped, an `id` is linked only as an http(s) URL |
| `sdm:areas`                                                      | "Limiting areas" in the Details pane, one row per area: role chips (Background, Mask; any other role as written), the title (else the `scheme`, written out), description, citation, a link to `href` or to the asset's file, and `gazetteer` with its `ids` as text. A mask carries a note that no value outside it is not the same as unsuitable. An area whose `asset` is a PMTiles archive that names its layer (`pmtiles:layers`) offers "Show on map": its outline, `lim=<asset key>` in the URL  |
| `sdm:spatial_key`                                                | the key column of a values table and of the table of an `atlas:profile` source: a clicked hexagon is looked up by its FID, a clicked point (`scheme: "grid"`) by its cell number, see the gaps below                                                                                                                                                                                                                                                                                                    |

Predictor inspection reads a `static` predictor (band 1) and a `climatology` at the Item's `sdm:month` (12
bands) or `sdm:season` (4 bands: winter, spring, summer, fall). A `dynamic` predictor, a data-cube `variable`, a
surface that is not a GeoTIFF and an `href` to a STAC document are not read: the curve is shown without a marker
and the panel says why. A value beyond the curve's range is marked at the end of the curve with no response (the
model extrapolates there; the viewer does not).

Reviews and areas are read from the Item, else from its Collection, like the other fields; the version a review
is compared with is the Item's `version`, else the Collection's (a review that names no version, or any review
when neither states one, counts). An entry that is malformed (no `reviewer` object or no usable `date`; no usable
role) is skipped, and each block is absent when its field is. Three things the atlas does not do yet:

- **`gazetteer` + `ids` are not resolved to polygons.** They are shown as a link and text; "Show on map" is
  offered for an `asset` only. A resolver would plug in at `src/lib/sdm/areas.ts` (the header says where).
- **Only a PMTiles asset is drawn**, the one vector type the atlas draws as an overlay (`atlas:overlays`, the
  place layers). A GeoJSON or GeoParquet asset is linked as "Geometry file". The archive must name its vector
  layer in `pmtiles:layers`; the atlas does not open it to find out.
- **The stars are a mean of what the document states.** The atlas does not weigh reviewers or dates.

## `atlas:profile`

One entry, or a list drawn in order, on the Collection:

```json
"atlas:profile": [
  { "dimension": "month", "layout": "line", "title": "Seasonal cycle", "source": { "asset": "seasonal" } },
  { "dimension": "scenario", "layout": "bars" },
  { "dimension": "eov", "layout": "flower", "composite": "all" }
]
```

| Key         | Meaning                                                                                                                          |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `dimension` | the `cube:dimensions` key the profile runs across (required)                                                                     |
| `layout`    | `flower`, `line` or `bars`. Absent, or a layout this build does not know: bars, with a line saying what was asked                |
| `composite` | the value of the dimension that is the whole: a flower's centre, a reference line; never a point                                 |
| `title`     | the heading; absent = the dimension's label                                                                                      |
| `source`    | `{asset, dimension_column?, value_column?}`: one long Parquet table (key, dimension, value) that answers the profile in one read |

The values come from structure, not from the hint: the sibling Items across the dimension for the current
values of every other dimension, each read at the clicked place (its band of a COG, one range read per file; or
its column of a values table for a hex cell). With `source`, the table answers instead when it can be read and the
place has a key in it; otherwise the siblings do. A sibling that cannot be read is shown as no data. A flower over a declared range other than 0 to 100 is drawn as
percent of the range's top. `atlas:flower {dimension, composite}` is read as `{dimension, composite, layout:
"flower"}` and draws exactly what it drew.

## Gaps this leaves in the spec

Two things a keyed table needs are not in stac-sdm 1.1.0. Until the spec says, the atlas assumes what follows.
Both are conventions of this viewer, not `sdm:` semantics: another reader may assume otherwise, and a catalog
that depends on them should say so in its own description.

### No field names the value column of a keyed table

`sdm:spatial_key.column` names the key column. Nothing in the spec names the column that holds the value, and
`table:columns` lists the columns without saying which one it is. The atlas assumes:

- **The values table of an Item** (a hexagon layer): the asset's `atlas:value_column`. It stays an `atlas:`
  field for this reason alone, and an Item whose `values` asset does not name it has no values to draw.
- **The long table of an `atlas:profile` source**: `source.value_column`, else the table asset's
  `atlas:value_column`, else a column named `value`. The dimension column is `source.dimension_column`, else a
  column named after the dimension. Every other dimension of the cube is matched by a column of its own name
  with the dimension's values as text; a dimension the table has no column for is not filtered on.

### `sdm:spatial_key.scheme: "grid"` defines no cell numbering

The spec says the key identifies a cell of a reference raster (`href`) and leaves open how cells are counted.
The atlas assumes:

- **The key of a clicked point is the 1-based, row-major cell number of the Item's data asset**:
  `row * columns + column + 1`, rows counted from the north edge and columns from the west edge, both from 0,
  on the grid given by the asset's `proj:shape` (`[rows, columns]`) and `proj:transform`. This is the numbering
  of `atlas:cell_species.grid` and of terra's `cellFromXY`. Cell 1 is the north-west corner.
- **The reference raster the key's `href` names is not opened.** The table must therefore be keyed on the grid
  of the data asset it accompanies. An Item whose data asset states no `proj:shape` and `proj:transform`, a
  rotated grid, or a click outside the grid has no key: the sibling Items answer the profile instead.
- **A hexagon layer needs no numbering.** The key of a clicked hexagon is its FID (the feature id of the
  PMTiles layer, `atlas:id_field`), looked up in the key column as it is, whatever `scheme` says.

## Try it

`npm run dev`, then open
`http://localhost:5173/?collection=http://localhost:5173/__fixtures/sdm_demo/collection.json` (the dev server
alone serves `tests/fixtures/` there; a build has no such door). The collection is synthetic
(`tests/fixtures/sdm_demo/build.py` rebuilds it with GDAL). Click the map for the three profiles and the
predictor markers; the Details pane holds the expert reviews, the limiting areas ("Show on map" outlines the
model domain) and the diagnostics; "Surface" in the Layers pane switches to the standard deviation.
