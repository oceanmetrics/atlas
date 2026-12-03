# atlas pipeline

The Python (uv) build of the atlas catalog: raw inputs to GeoParquet, PMTiles, COGs and STAC, staged under
`catalog/staging/<collection>/` (git-ignored) and published by `publish.sh`. The commands and the catalog contract
are in the repo's [`CLAUDE.md`](../CLAUDE.md); the profiles are in the repo [README](../README.md#profiles).

```sh
cd pipeline && uv run --group dev pytest -q                       # one test per rule; needs GDAL on the PATH
uv run pipeline/build.py build --collection swfsc_cce_becker2020b   # from the repo root
uv run pipeline/build.py build --collection sefsc_gm                # from the repo root; input = workflows ingest_sefsc_gm-surveys.qmd
uv run pipeline/build.py check
uv run pipeline/build.py cog-assets <item.json>... <tif>          # the browser COG assets of Items written elsewhere
uv run pipeline/build.py cog-3857-batch --release v7 --out <dir>  # the 3857 copies + side table of a MST release
uv run --project pipeline pipeline/scripts/sweep_3857.py          # the gate counter: COGs referenced without a copy
pipeline/publish.sh [--only <collection>] [--really]              # dry run unless --really
```

`publish.sh` writes through the one publisher, `oceanmetrics/platform` `scripts/om-publish.sh` (`$OM_PUBLISH`, else a platform checkout beside
this repo): both stores, R2 then S3, never a delete; dry run is `--dry-run`, a real run `--really`. `catalog.json` goes `no-cache` with
`--keep-history`; `registry_index.json` goes gzip-encoded (`--content-encoding gzip`); a restricted collection goes to
`atlas-restricted/<ULID>/<name>` behind the ULID guard, `collection.json` last. `atlas/<collection>/**/v<N>/**` is edge-immutable (the
storage Worker caches it for a year): re-publishing `atlas/aquamaps_native/registry/v<N>/` with other bytes exits 3 by design (a dry run too);
publish a new `registry/v<N+1>/` and repoint `collection.json` with `--only aquamaps_native`.

## `sefsc_gm` version 2 (restricted): Gulf surveys and density models on one hexagon grid

Input: `ATLAS_SEFSC_SRC` (default `~/_big/msens/derived/preview/sefsc_gm/`), written by MarineSensitivity/workflows
`ingest_sefsc_gm-surveys.qmd` from Lance Garrison's 2026-11-12 SEFSC delivery (vessel 2003-2024 and aerial 2011-2018
effort + sightings, the 40 km2 hexagons) and the 19 NCEI 0256800 v2.2 density shapefiles. `sefsc_gm.build` refuses to
stage while the notebook's `DONE` is missing, older than a file, or lists a file whose md5 differs, then:

- gates `values.parquet` (`values_problems`: the `{layer}__{month}__{variable}` names against `layers.csv`, no `-9999`
  or negative value left in, every annual density equal to the day-weighted mean of its months with an unmodelled
  month as 0, no surveyed hexagon with a NULL count) and restages it keyed `FID` (= `HEXID`, int64) in one row group;
- writes `hex.pmtiles` (layer `hex`, `FID` only, `grid.TIPPECANOE_FLAGS`) and one overlay PMTiles per vector layer
  from its FlatGeobuf with every attribute (`overlay_tippecanoe_cmd`: z0-z12, `-r1`, no feature or tile-size limit;
  booleans stay MVT booleans), and refuses a PMTiles that lost a field;
- writes `atlas:overlays` (`OVERLAYS` + `overlays_block`, the contract the app implements: array order = panel and draw
  order, first on top; `fields` = popup order; `filter_field` = the `|token|` property a density-model Item's
  `atlas:overlay_filter` matches), one Item per values column (`stac.sefsc_items`), the collection (`stac.sefsc_collection`,
  `version: "2"`, a `predecessor-version` link to v1 `?c=msens-v8-gm` and no successor link anywhere public), the
  GeoParquet downloads, the tables, `README.md` (`docs.sefsc_readme`) and a thumbnail.

`check` runs `sefsc_gm.check_collection` (restricted, ULID prefix, no email, every href staged, every overlay field in
its tiles, every Item's dims in the cube, each density-model Item filtering on its own model). Publish with
`pipeline/publish.sh --only sefsc_gm [--really]` (prefix in `restricted_prefix_sefsc_gm.txt`, git-ignored; never linked
from `catalog.json`). The share link is
`https://oceanmetrics.io/atlas/?collection=<url-encoded URL of collection.json on the storage host>`
(`storage.share_link()`; `publish.sh --only <name>` prints it). The ULID folder is the whole secret of that link: the
storage Worker serves a file under `atlas-restricted/<ULID>/` by its exact path without a key and lists nothing there
without one, so the link goes to the reviewers only. A link emailed before the S3 freeze names the S3 bucket; the app
reads it from the storage host.

## COGs for the browser renderer (build week 2)

From build week 2 the atlas draws COGs in the browser with `@oceanmetrics/map` `cogSlot` (the
`@geomatico/maplibre-cog-protocol`) instead of titiler. Platform spike 3 (2026-10-22) fixed what publish must write;
`atlas_pipeline/cog.py` writes it:

| what                                                     | function                             | rule                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| an EPSG:3857 copy `<stem>_3857.tif` beside each 4326 COG | `web_mercator_copy`                  | `gdalwarp -r near`, clipped to ±85.0511°, COG with `TILING_SCHEME=GoogleMapsCompatible`, `ZOOM_LEVEL_STRATEGY=UPPER` (a 0.5° file stays at zoom 2), 256 px blocks, DEFLATE, nearest overviews. The protocol draws only 3857; a 4326 file draws silently in the wrong place.                                                                                                          |
| the original's overviews                                 | `ensure_overviews`                   | rebuilt in place down to about 256 px with `nearest` (`mode` for classes), never averaging (the EOV files' averaged overviews put the smallest overview's mean +29% off). Compression, predictor and block size kept; a file that already has them is left alone.                                                                                                                    |
| per band `statistics` and a 32-bucket `histogram`        | `band_summary`                       | from the full-resolution 4326 original, nodata masked: never the 3857 copy (Mercator repeats high-latitude pixels: -23% on the EOV mean), never an overview.                                                                                                                                                                                                                         |
| two data assets per Item                                 | `add_cog_assets`, `publish_cog_item` | the original (`proj:code` EPSG:4326, roles `["data"]`) and `cog_3857` (`proj:code` EPSG:3857, roles `["data", "visual"]`), with the same draw hints (`atlas:bidx`, `atlas:rescale`, `atlas:colormap`) and the same bands. `pickCogAssets` draws the data asset whose `proj:code` is EPSG:3857 and reads numbers from the other; `visual` marks the copy as the one made for display. |

`profiles.check_profiles` checks each of the two data assets against the `cog` profile on its own (`[cog <key>]`), and
each must carry its own `proj:code`. A band with no valid pixel (AquaMaps models no seabirds or seagrasses) gets
`statistics` {minimum, maximum} = the asset's display range (`atlas:rescale`, else `atlas:value_range`) and
`valid_percent` 0, and no histogram, because the `cog` profile requires a minimum and a maximum.

`swfsc_cce.build` does all of this for the CCE COGs; `publish.sh --only swfsc_cce_becker2020b` publishes the staged folder (the originals, the `_3857.tif` copies beside them
(`image/tiff`), the Items, the README and `models.csv`) without `collection.json`, then `collection.json` alone, `no-cache`, last.

### The next `aquamaps_eov` publish (oceanmetrics/workflows)

`workflows/R/eov_share.R` writes its own STAC, so `aquamaps_eov.qmd` calls the pipeline once per score COG, with the
Items over it, after the Items are written and BEFORE `collection.json` is built: the call rewrites `score_<metric>.tif`
in place (nearest overviews), so the collection's `score_*` asset `file:size` and `file:checksum` must be read after
it. From the `stac` chunk, with the atlas checkout beside workflows:

```r
atlas <- normalizePath("../atlas")
for (m in c("risk", "share")) {
  items <- f(file.path("items", paste0(eov_levels(), "_", m, ".json")))
  rc <- system2("uv", c("run", "--project", file.path(atlas, "pipeline"), file.path(atlas, "pipeline/build.py"),
                        "cog-assets", shQuote(items), shQuote(f(glue("score_{m}.tif")))))
  stopifnot(rc == 0)
}
```

It writes `score_<metric>_3857.tif` beside each COG and rewrites each Item in place with the `cog_3857` asset (href
`../score_<metric>_3857.tif`), `proj:code` on both assets and the Item, and per band statistics and histograms; it
refuses an Item that then fails the `cog` profile. The upload chunk (through `om-publish.sh`) carries the `_3857.tif` files with
the rest (`image/tiff`, from the extension). The `density` assets (roles `["reference"]`) take the same call with `--key density`: the copy goes under
`density_3857` (roles `["reference", "visual"]`, so `pickCogAssets` never draws it in place of `cog_3857`), and an empty
band of a reference asset gets only `valid_percent` 0. Done for the published `density_risk.tif` and `density_share.tif`
on 2026-10-23 (below).

Measured on the published `score_risk.tif` (7200 × 3600, 9 bands uint8, nodata 255) on the laptop, 2026-10-23, with
the 8 risk Items: overviews rebuilt nearest (3600 × 1800 down to 225 × 113; the published ones went to 450 × 225 with
no recorded resampling) in 2.2 s, the nine band summaries in 2.2 s, the 3857 copy (8192 × 8192, zoom 0 to 5,
11,121,693 B) in 25.3 s; 30 s for the whole call. Band 1 (`all`): minimum 0, maximum 88, mean 2.95722, stddev 9.2489,
valid_percent 62.69, the spike's GDAL reference; the smallest overview's mean is now 2.932 (-0.9%), not +29%.

Same call on the published `score_share.tif` (laptop, 2026-10-23, the 8 share Items): overviews rebuilt nearest down to
225 × 112 (the published ones were averaged, 450 × 225 at the smallest), 8192 × 8192 3857 copy of 15,508,152 B, 25.8 s;
`score_share.tif` 10,055,670 B to 10,064,899 B. Band 1 mean 6.03525, stddev 10.9548, valid_percent 62.69.

### Re-publishing an `aquamaps_eov` COG without the full workflow

After `build.py cog-assets` on a downloaded COG and its Items, stage them as `<stage>/aquamaps_eov/` (`score_*.tif`,
`score_*_3857.tif`, `items/*.json`, and `collection.json` read from the bucket with the new `score_*` `file:size` and
`file:checksum`), then:

```sh
ATLAS_STAGE=<stage> pipeline/publish.sh --only aquamaps_eov [--really]
```

It publishes the score and density COGs, then their `_3857` copies, then the Items, then `collection.json` last (om-publish's `--last` chain), under
`atlas/aquamaps_eov/` only, with the same keys and `image/tiff` / `application/json` content types; it never deletes, and `--size-only` skips a
key whose size did not change (the risk COG and Items published on 2026-10-23 are not touched).

### The density COGs (2026-10-23, the mini)

`build.py cog-assets items/*_<m>.json density_<m>.tif --key density` over the 8 Items of each metric: overviews rebuilt
nearest (4 levels, unrecorded resampling, to 5 down to 225 x 113), 3857 copies of 481,467,696 B (risk) and
674,782,732 B (share), zoom 0 to 5 (8 float32 bands), 82 s and 95 s. `collection.json` got the new `file:size` and
`file:checksum` of both originals, `proj:code`, and two collection assets `density_<m>_3857`; then
`ATLAS_STAGE=<stage> pipeline/publish.sh --only aquamaps_eov --really` (the originals and copies, the 16 Items,
`collection.json`; the score files were not staged, so not touched). The published originals before the rewrite are
kept at `/Volumes/msens_big/_big/oceanmetrics/cog3857/om_stage/aquamaps_eov_published/`.

## The 3857 copies of a MarineSensitivity release (`cog-3857-batch`, week 6 step 5, D8)

MST's published releases are immutable (D7), so the copies of their COGs go beside the release, never into it
(`atlas_pipeline/cog3857.py`):

- the release's COG list: the distinct `.tif` of `<ver>/tables/model_asset.parquet` (`cog_url`), `score_cog.parquet`
  (`cog_url`) and `native_asset.parquet` (`asset_url` where `asset_type = cog`); a table a release lacks is skipped.
  Each row's `content_hash` must be its file's stem (the store key);
- each original downloaded path-style to `<out>/src/<path under marine-atlas/>` (cached, shared by releases), its md5
  checked against the store catalog `marine-atlas/assets.parquet`, never rewritten (no `ensure_overviews`: it is a
  published file);
- the copy (`cog.web_mercator_copy`) at `<out>/<ver>/cog_3857/<path>_3857.tif`, published as
  `marine-atlas/<ver>/cog_3857/<path>_3857.tif`;
- one side-table row per COG in `<out>/<ver>/tables/cog_3857.parquet` (`cog3857.SCHEMA`): `content_hash` (the
  original's, the join key), `url` (the original as the release names it), `cog_3857_key`, `proj:code` (EPSG:3857),
  `src_proj:code`, `zoom_min`, `zoom_max`, `bands`, `data_type` and `nodata` (per band), `statistics` and `histogram` (per band, from the full-resolution
  4326 original, null for an empty band), `bytes` and `md5` of the copy, `src_bytes`, `src_md5`, `created`.

Resumable: each finished COG is a line of `<out>/<ver>/cog_3857.jsonl` (the journal); the Parquet is rewritten from it
every 1,000 rows and at the end, sorted by `content_hash` in row groups of 8,192 with 128-row data pages and the page index (a reader looking up one
hash skips the other groups by their statistics and the other pages by the column index: about 47 KB per first lookup, footer included); a rerun skips every `content_hash` in either. Failures go to
`<out>/<ver>/cog_3857_errors.jsonl` and are retried by the next run (exit 1 while any remain). Publish, additive:

```sh
# platform's scripts/om-publish.sh: a dry run unless --really, never deletes, the store(s) by its own $OM_STORE
om-publish.sh --really <out>/<ver>/cog_3857 marine-atlas/<ver>/cog_3857
om-publish.sh --really <out>/<ver>/tables/cog_3857.parquet marine-atlas/<ver>/tables
```

### The shared pool (`cog-3857-batch --pool`)

The copies are content addressed (the original's `content_hash` is its file stem, shared across releases), so one
pool serves every release and registry after v7: `marine-atlas/cog_3857/<content_hash>_3857.tif` and one shared
table `marine-atlas/tables/cog_3857.parquet` (the same `SCHEMA`, sorted by hash, row groups of 8,192, 128-row pages with the page index).

```sh
uv run pipeline/build.py cog-3857-batch --pool --release v7b --release v7c --registry aquamaps_native --out <dir>
```

- input: the union, by hash, of the COGs the `--release` tables and the `--registry` files name (a registry's
  `cog_url` and `cog_url_005`), minus every hash a `--pointer` release's side table has (default v7: local
  `<dir>/v7/tables/` first, else the bucket's) or the pool already has;
- the copies at `<dir>/shared/cog_3857/<hash>_3857.tif`, the journal and errors in `<dir>/shared/`, resumable as above;
- the shared table `<dir>/shared/tables/cog_3857.parquet`: the union of the pointer release's rows, as they are (their
  `cog_3857_key` stays `marine-atlas/v7/cog_3857/...`: v7's copies are not uploaded again), and the pool's own;
- each registry's next version, additive: `<dir>/om/<registry>/registry/v2/registry.parquet`, the current
  `registry.parquet`'s rows and columns as they are plus `cog_3857_url` and `cog_3857_url_005` (on the storage host, like every URL column of the new version; null where
  there is no copy). The collection's `registry` asset names `./registry.parquet` until the collection is repointed
  (next section).

Publish, additive (never `--delete`, never an original):

```sh
om-publish.sh --really <dir>/shared/cog_3857 marine-atlas/cog_3857
om-publish.sh --really <dir>/shared/tables/cog_3857.parquet marine-atlas/tables
om-publish.sh --really <dir>/om/aquamaps_native/registry/v2/registry.parquet atlas/aquamaps_native/registry/v2
```

A table published before the S3 freeze names the S3 bucket in its URL columns (the registry's `cog_url` and
`cog_url_005`, a side table's `url`). Every reader moves them onto the storage host at read (`storage.on_storage` here,
`onStorage()` in the app), so nothing breaks; `build.py storage-rebase <in.parquet> <out.parquet>` writes the repaired
copy (same rows, columns and layout, no S3 URL) for a republish under a NEW version folder (a versioned `.parquet` is
immutable on the storage host: `om-publish.sh` refuses to overwrite it with different bytes):

```sh
curl -fsS https://storage.oceanmetrics.io/atlas/aquamaps_native/registry/v2/registry.parquet -o /tmp/registry_v2.parquet
uv run pipeline/build.py storage-rebase /tmp/registry_v2.parquet <dir>/registry/v3/registry.parquet
om-publish.sh --really <dir>/registry/v3/registry.parquet atlas/aquamaps_native/registry/v3
uv run pipeline/build.py aquamaps-registry <dir>/registry/v3/registry.parquet --version v3 && pipeline/publish.sh --only aquamaps_native --really
```

### The collection points at registry v2 (`aquamaps-registry`, `publish.sh --only aquamaps_native`)

```sh
uv run pipeline/build.py aquamaps-registry <dir>/om/aquamaps_native/registry/v2/registry.parquet   # -> catalog/staging/aquamaps_native/collection.json
pipeline/publish.sh --only aquamaps_native            # dry run: one `s3 cp` of collection.json, after `head-object` of the registry file it names
pipeline/publish.sh --only aquamaps_native --really
```

`aquamaps-registry` reads the published `collection.json` (or `--live <file>`) and writes it back with the `registry`
asset's `href` (`./registry/v2/registry.parquet`), `file:size`, `file:checksum` and `table:columns` following the new
file, `version` bumped (`2019.10` -> `2019.10.1`), `updated`, and the two copy assets in `atlas:item_template`;
nothing else changes. The publish uploads that one file (no sync, no `--delete`, the registry file and the old
unversioned `registry.parquet` untouched), and refuses when the registry file is not on the bucket.

The restricted releases' copies sit in the public pool because their originals do: v7b's and v7c's tables name only
`marine-atlas/cog/usa05/` and `marine-atlas/native/am/` files, the same public prefixes as v7's (`versions.json`
`access: restricted` gates the app and the STAC trees, D10, not the store's files).

`scripts/sweep_3857.py` prints the gate's one line, `COGs referenced without a 3857 copy = N of M (...)`, over the
MST releases v7, v7b and v7c (each against its own side table and the shared table), the OM `aquamaps_native`
registry (its newest version, `registry/v2/` before `registry.parquet`, by D8's `cog_3857_url` and
`cog_3857_url_005`) and the OM Items (a `*_3857` asset beside each COG asset); exit 0 at 0. `--side-dir` reads the
local `<dir>/<ver>/tables/`, `<dir>/shared/tables/` and `<dir>/om/` before the bucket's.
