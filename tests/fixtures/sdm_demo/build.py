"""Rebuilds the tiny stac-sdm 1.1 demo collection (tests/fixtures/sdm_demo/): a SYNTHETIC model of a cold-water
fish on a 24 x 16 grid of 0.25 degree cells (71W-65W, 40N-44N), written the way the atlas pipeline publishes a
raster collection, so the app's views for stac-sdm 1.1 have something real to read:

  cogs/suitability_<scenario>.tif        12 bands (months), the probability of occurrence, + the EPSG:3857 copy
  cogs/suitability_<scenario>_sd.tif     its standard deviation (role `uncertainty`, `sdm:of: data`), + the copy
  cogs/depth.tif, cogs/sst_clim.tif      the predictors: static (1 band) and a monthly climatology (12 bands)
  seasonal.parquet                       the same values as one long table (cell, scenario, month, value)
  diagnostics.json                       the diagnostics bundle: response curves, importance, ROC, metrics
  figures/response_depth.png, roc.png    two diagnostic figures
  areas/domain.geojson, domain.pmtiles   the model domain (the grid cells at sea) as a polygon: the asset of an
                                         `sdm:areas` entry, drawn by "Show on map" (tippecanoe writes the archive)
  collection.json, items/*.json, items.json   3 scenarios x 12 months = 36 Items and their one-file index

The collection also carries `sdm:areas` (the domain by `asset`, a set of realms by `gazetteer` + `ids`) and
`sdm:reviews` (two reviews of version 2, the version every Item states, and one of version 1). The reviewer is
fictional (ORCID's own example record) and every URL is example.org: never a real person or a contact detail.

The model is a formula, so every number can be checked: suitability = 0.9 * g_depth(depth) * g_sst(sst + warming),
g(x) = exp(-((x - optimum) / width)^2). The response curves in the bundle are the partial dependence of that same
formula over the present-day grid, so a clicked pixel's marker sits where the model says it should.

The outputs are committed; run this only to change the fixture. Needs GDAL (gdalwarp) and tippecanoe on the PATH:

  cd pipeline && uv run python ../tests/fixtures/sdm_demo/build.py
"""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "pipeline"))
from atlas_pipeline import cog  # noqa: E402  (the publish-time COG rules: the 3857 copy, the band summaries)

COG_T = "image/tiff; application=geotiff; profile=cloud-optimized"
SDM = "https://oceanmetrics.io/stac-sdm/v1.1.0/schema.json"
HINTS = "https://oceanmetrics.io/schemas/atlas-collection/v1.1.0/schema.json"
VERSION_EXT = "https://stac-extensions.github.io/version/v1.2.0/schema.json"
VERSION = "2"                   # the run of the model every Item is of; one review below is of version 1
PMTILES_T = "application/vnd.pmtiles"
LAND_COLS, LAND_ROWS = 4, 5     # the north-west corner of the grid is land: no data
NCOL, NROW, RES, X0, Y0 = 24, 16, 0.25, -71.0, 44.0
MONTHS = list(range(1, 13))
MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
SCENARIOS = {"present": ("Present (2000-2020)", 0.0), "ssp245": ("SSP2-4.5 (2050)", 1.5),
             "ssp585": ("SSP5-8.5 (2050)", 3.5)}
DEPTH_OPT, DEPTH_W, SST_OPT, SST_W, PEAK = 130.0, 70.0, 5.0, 4.0, 0.9


def g(x, opt, w):
  return np.exp(-(((x - opt) / w) ** 2))


def grids():
  """depth (m, NaN on land), sst[month] (degC) on the grid, row 0 the north edge."""
  col, row = np.meshgrid(np.arange(NCOL), np.arange(NROW))
  lat = Y0 - (row + 0.5) * RES
  offshore = (col + (row * 0.6)) / (NCOL - 1 + (NROW - 1) * 0.6)   # 0 at the north-west corner, 1 at the south-east
  depth = (20.0 + 290.0 * offshore).astype("float32")
  land = (col < LAND_COLS) & (row < LAND_ROWS)                       # the north-west corner is land: no data
  depth[land] = np.nan
  sst = np.stack([
    (9.0 + 0.9 * (44.0 - lat) + 6.5 * np.cos(2 * math.pi * (m - 8) / 12) - 2.0 * offshore).astype("float32")
    for m in MONTHS
  ])
  sst[:, land] = np.nan
  return depth, sst


def suitability(depth, sst, warming):
  return (PEAK * g(depth, DEPTH_OPT, DEPTH_W) * g(sst + warming, SST_OPT, SST_W)).astype("float32")


def write_cog(path: Path, bands: np.ndarray):
  """a float32 COG in EPSG:4326, nodata NaN, nearest overviews (the grid is far under one block: none are made)."""
  a = bands if bands.ndim == 3 else bands[None, ...]
  profile = dict(driver="COG", width=NCOL, height=NROW, count=a.shape[0], dtype="float32", nodata=float("nan"),
                 crs="EPSG:4326", transform=from_origin(X0, Y0, RES, RES), blocksize=256, compress="deflate",
                 overview_resampling="nearest")
  path.parent.mkdir(parents=True, exist_ok=True)
  with rasterio.open(path, "w", **profile) as ds:
    ds.write(a)


def band_entries(path: Path, own: int | None, unit: str | None = None, buckets: int = 8) -> list[dict]:
  """`raster:bands` of a COG: data_type and nodata for every band; statistics and a histogram for band `own` (the
  band this Item draws) or, with own None, for every band. From the full-resolution 4326 file, as the pipeline does."""
  out = cog.file_bands(path)
  for i, b in enumerate(out):
    if unit:
      b["unit"] = unit
    if own is None or own == i + 1:
      b.update(cog.band_summary(path, i + 1, buckets))
  return out


def cog_asset(href: str, roles: list[str], bands: list[dict], proj: str, **extra) -> dict:
  return {"href": href, "type": COG_T, "roles": roles, "proj:code": proj, **extra, "raster:bands": bands}


def write_domain(out: Path):
  """the model domain as one polygon (the grid minus its land corner): GeoJSON, and the PMTiles archive (vector
  layer `area`) the app draws. tippecanoe keeps the six corners exactly at every zoom of so simple a shape."""
  w, e, s, n = X0, X0 + NCOL * RES, Y0 - NROW * RES, Y0
  lx, ly = X0 + LAND_COLS * RES, Y0 - LAND_ROWS * RES
  ring = [[w, s], [e, s], [e, n], [lx, n], [lx, ly], [w, ly], [w, s]]
  fc = {"type": "FeatureCollection", "features": [
    {"type": "Feature", "properties": {"name": "Model domain (synthetic)"},
     "geometry": {"type": "Polygon", "coordinates": [ring]}}]}
  (out / "areas/domain.geojson").write_text(json.dumps(fc) + "\n")
  # run inside the folder with relative names: tippecanoe writes its command line and the output's path into
  # the archive's metadata, and a committed fixture must not carry the path of whoever built it
  subprocess.run(["tippecanoe", "-q", "--force", "-o", "domain.pmtiles", "-l", "area", "-n", "sdm_demo domain",
                  "-N", "The model domain of the synthetic demo collection", "-Z0", "-z6",
                  "--no-tile-compression", "domain.geojson"], check=True, cwd=out / "areas")


def main():
  out = HERE
  for d in ("cogs", "items", "figures", "areas"):
    shutil.rmtree(out / d, ignore_errors=True)
    (out / d).mkdir()
  depth, sst = grids()
  write_domain(out)

  # ---- the surfaces ----
  write_cog(out / "cogs/depth.tif", depth)
  write_cog(out / "cogs/sst_clim.tif", sst)
  zooms = {}
  for sc, (_, warming) in SCENARIOS.items():
    p = suitability(depth[None, ...], sst, warming)
    sd = (0.04 + 0.25 * np.sqrt(p * (1 - p))).astype("float32")
    for stem, arr in ((f"suitability_{sc}", p), (f"suitability_{sc}_sd", sd)):
      write_cog(out / f"cogs/{stem}.tif", arr)
      _, zooms[stem] = cog.web_mercator_copy(out / f"cogs/{stem}.tif", out / f"cogs/{stem}_3857.tif")

  # ---- the long table: one row per valid cell, scenario and month; cell = 1-based, row-major from the north-west ----
  import pyarrow as pa
  import pyarrow.parquet as pq
  cells, scs, months, values = [], [], [], []
  for sc, (_, warming) in SCENARIOS.items():
    p = suitability(depth[None, ...], sst, warming)
    for mi, m in enumerate(MONTHS):
      for r in range(NROW):
        for c in range(NCOL):
          if np.isnan(p[mi, r, c]):
            continue
          cells.append(r * NCOL + c + 1); scs.append(sc); months.append(m); values.append(float(p[mi, r, c]))
  table = pa.table({"cell": pa.array(cells, pa.int32()), "scenario": pa.array(scs, pa.string()),
                    "month": pa.array(months, pa.int32()), "value": pa.array(values, pa.float32())})
  pq.write_table(table, out / "seasonal.parquet", compression="zstd", row_group_size=4096)

  # ---- the diagnostics bundle: the partial dependence of the formula over the present-day grid ----
  ok = ~np.isnan(depth)
  d_valid, s_valid = depth[ok], sst[:, ok].ravel()
  def curve(xs, opt, w, other, se_scale, sample):
    y = [float(PEAK * g(x, opt, w) * other) for x in xs]
    se = [se_scale * (0.6 + abs(i - len(xs) / 2) / len(xs)) for i in range(len(xs))]
    step = xs[1] - xs[0]
    dens = [float(((sample >= x - step / 2) & (sample < x + step / 2)).mean()) for x in xs]
    r = lambda v: round(v, 4)
    return {"x": xs, "y": [r(v) for v in y], "lower": [r(max(0.0, v - 1.96 * e)) for v, e in zip(y, se)],
            "upper": [r(min(1.0, v + 1.96 * e)) for v, e in zip(y, se)], "density": [r(v) for v in dens]}
  depth_x = list(range(20, 321, 20))
  sst_x = list(range(0, 23, 2))
  bundle = {
    "$schema": "https://oceanmetrics.io/stac-sdm/v1.1.0/diagnostics.json",
    "title": "Diagnostics of the synthetic demo model",
    "description": "The numbers behind the diagnostics of tests/fixtures/sdm_demo. Synthetic: the response curves "
                   "are the partial dependence of the formula the surfaces were written with.",
    "response_curves": [
      {"predictor": "depth", "unit": "m", "type": "partial",
       **curve(depth_x, DEPTH_OPT, DEPTH_W, float(g(s_valid, SST_OPT, SST_W).mean()), 0.012, d_valid)},
      {"predictor": "sst", "unit": "degC", "type": "partial",
       **curve(sst_x, SST_OPT, SST_W, float(g(d_valid, DEPTH_OPT, DEPTH_W).mean()), 0.02, s_valid)},
      {"predictor": "salinity", "unit": "psu", "type": "partial", "x": [31, 32, 33, 34, 35],
       "y": [0.21, 0.27, 0.31, 0.29, 0.24], "density": [0.08, 0.27, 0.38, 0.21, 0.06]},
      {"predictor": "substrate", "type": "marginal", "x": ["mud", "sand", "gravel", "rock"],
       "y": [0.12, 0.22, 0.34, 0.29], "lower": [0.08, 0.17, 0.27, 0.2], "upper": [0.17, 0.28, 0.42, 0.39],
       "density": [0.22, 0.41, 0.25, 0.12]},
    ],
    "variable_importance": [
      {"predictor": "depth", "value": 0.46, "sd": 0.03, "metric": "permutation"},
      {"predictor": "sst", "value": 0.38, "sd": 0.04, "metric": "permutation"},
      {"predictor": "salinity", "value": 0.1, "sd": 0.02, "metric": "permutation"},
      {"predictor": "substrate", "value": 0.06, "sd": 0.02, "metric": "permutation"},
    ],
    "evaluation": {
      "metrics": [{"name": "auc", "value": 0.88, "partition": "cv"},
                  {"name": "tss", "value": 0.61, "partition": "cv", "threshold": 0.35}],
      "roc": {"fpr": [0, 0.02, 0.07, 0.15, 0.27, 0.45, 0.7, 1], "tpr": [0, 0.31, 0.58, 0.76, 0.88, 0.95, 0.99, 1],
              "thresholds": [None, 0.8, 0.6, 0.45, 0.35, 0.2, 0.1, 0], "auc": 0.88, "partition": "cv"},
    },
  }
  (out / "diagnostics.json").write_text(json.dumps(bundle, indent=2) + "\n")

  # ---- two figures (what a producer without a bundle would attach) ----
  import matplotlib
  matplotlib.use("Agg")
  import matplotlib.pyplot as plt
  rc = bundle["response_curves"][0]
  fig, ax = plt.subplots(figsize=(4.8, 3.0), dpi=80)
  ax.fill_between(rc["x"], rc["lower"], rc["upper"], alpha=0.25, linewidth=0)
  ax.plot(rc["x"], rc["y"])
  ax.set_xlabel("Seafloor depth (m)"); ax.set_ylabel("Probability of occurrence"); ax.set_title("Response to depth")
  fig.tight_layout(); fig.savefig(out / "figures/response_depth.png"); plt.close(fig)
  roc = bundle["evaluation"]["roc"]
  fig, ax = plt.subplots(figsize=(3.2, 3.0), dpi=80)
  ax.plot([0, 1], [0, 1], linestyle="--", linewidth=1); ax.plot(roc["fpr"], roc["tpr"])
  ax.set_xlabel("False positive rate"); ax.set_ylabel("True positive rate"); ax.set_title("ROC (AUC 0.88)")
  fig.tight_layout(); fig.savefig(out / "figures/roc.png"); plt.close(fig)

  # ---- STAC ----
  bbox = [X0, Y0 - NROW * RES, X0 + NCOL * RES, Y0]
  w, s, e, n = bbox
  geometry = {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}
  shape, transform = [NROW, NCOL], [RES, 0, X0, 0, -RES, Y0]
  sdm_common = {
    "sdm:response_type": "probability", "sdm:value_unit": "unitless", "sdm:value_range": [0, 1],
    "sdm:method": "gam", "sdm:method_detail": "A formula standing in for a fitted model (see build.py).",
    "sdm:source_authority": "OceanMetrics (synthetic demo)", "sdm:temporal_interval": "monthly",
    "sdm:climatological": True,
  }
  items = []
  for sc, (sc_label, _) in SCENARIOS.items():
    for m in MONTHS:
      data, unc = f"suitability_{sc}", f"suitability_{sc}_sd"
      def pair(stem, roles, colormap, **extra):
        bands = band_entries(out / f"cogs/{stem}.tif", m)
        hints = {"atlas:bidx": m, "atlas:colormap": colormap, **extra}
        orig = cog_asset(f"../cogs/{stem}.tif", roles, bands, "EPSG:4326",
                         **{"proj:shape": shape, "proj:transform": transform}, **hints)
        copy = cog_asset(f"../cogs/{stem}_3857.tif", cog.copy_roles(roles), bands, "EPSG:3857",
                         **{"atlas:zoom": list(zooms[stem])}, **hints)
        return orig, copy
      d0, d1 = pair(data, ["data"], "viridis", title=f"Probability of occurrence, {MONTH_LABELS[m - 1]}")
      u0, u1 = pair(unc, ["uncertainty"], "amp", title="Standard deviation of the probability",
                    **{"sdm:uncertainty_type": "sd", "sdm:of": "data"})
      items.append({
        "type": "Feature", "stac_version": "1.1.0",
        "stac_extensions": ["https://stac-extensions.github.io/raster/v1.1.0/schema.json",
                            "https://stac-extensions.github.io/projection/v2.0.0/schema.json", VERSION_EXT, SDM],
        "id": f"{sc}_m{m:02d}", "collection": "sdm_demo", "geometry": geometry, "bbox": bbox,
        "properties": {
          "datetime": None, "start_datetime": "2000-01-01T00:00:00Z", "end_datetime": "2020-12-31T23:59:59Z",
          "title": f"Probability of occurrence, {MONTH_LABELS[m - 1]}, {sc_label}", "version": VERSION,
          **sdm_common, "sdm:month": m, "proj:code": "EPSG:4326", "atlas:dims": {"scenario": sc, "month": str(m)},
        },
        "links": [{"rel": "collection", "href": "../collection.json", "type": "application/json"}],
        "assets": {"data": d0, "cog_3857": d1, "uncertainty": u0, "uncertainty_3857": u1},
      })
  for it in items:
    (out / f"items/{it['id']}.json").write_text(json.dumps(it) + "\n")
  (out / "items.json").write_text(
    '{"type": "FeatureCollection", "features": [\n' + ",\n".join(json.dumps(it) for it in items) + "\n]}\n")

  png = lambda href, title, kind, **extra: {"href": href, "type": "image/png", "roles": ["diagnostic"],
                                             "title": title, "sdm:diagnostic": kind, **extra}
  collection = {
    "type": "Collection", "stac_version": "1.1.0",
    "stac_extensions": [
      "https://stac-extensions.github.io/datacube/v2.2.0/schema.json",
      "https://stac-extensions.github.io/raster/v1.1.0/schema.json",
      "https://stac-extensions.github.io/projection/v2.0.0/schema.json",
      "https://stac-extensions.github.io/table/v1.2.0/schema.json", VERSION_EXT, SDM, HINTS],
    "id": "sdm_demo", "version": VERSION,
    "title": "SDM views demo (synthetic)",
    "description": "A synthetic model of a cold-water fish in the Gulf of Maine, by month and climate scenario, "
                   "written to exercise the atlas's views for stac-sdm 1.1: the profile across a dimension, the "
                   "paired uncertainty, the diagnostics and the predictors. Every number comes from a formula.",
    "license": "CC0-1.0",
    "providers": [{"name": "OceanMetrics", "roles": ["producer", "host"], "url": "https://oceanmetrics.io"}],
    "extent": {"spatial": {"bbox": [bbox]},
               "temporal": {"interval": [["2000-01-01T00:00:00Z", "2020-12-31T23:59:59Z"]]}},
    **sdm_common,
    "sdm:taxon": {"scientific_name": "Gadus exemplaris", "common_name": "Demo cod (synthetic)", "group": "fish"},
    "sdm:predictors": [
      {"name": "depth", "title": "Seafloor depth", "unit": "m", "temporal": "static",
       "importance": {"value": 0.46, "metric": "permutation"}, "asset": "predictor_depth"},
      {"name": "sst", "title": "Sea surface temperature", "unit": "degC", "temporal": "climatology",
       "depth": "surface", "description": "Monthly mean of the present-day period, one layer per month.",
       "importance": {"value": 0.38, "metric": "permutation"}, "asset": "predictor_sst"},
      {"name": "salinity", "title": "Salinity at 50 m", "unit": "psu", "temporal": "dynamic", "depth": 50,
       "importance": {"value": 0.1, "metric": "permutation"},
       "href": "https://example.org/stac/ocean-reanalysis/collection.json", "variable": "so"},
      {"name": "substrate", "title": "Seabed substrate", "temporal": "static",
       "importance": {"value": 0.06, "metric": "permutation"}},
    ],
    "sdm:evaluation": {
      "metrics": [{"name": "auc", "value": 0.93, "partition": "train"},
                  {"name": "auc", "value": 0.88, "partition": "cv"},
                  {"name": "tss", "value": 0.61, "partition": "cv", "threshold": 0.35}],
      "notes": "Synthetic numbers. Cross-validation folds would be 50 km spatial blocks.",
    },
    # the areas that limited the model: its domain as an asset the viewer can draw, and a set of realms named by
    # a gazetteer and ids (shown as text: the viewer resolves no gazetteer). No title on the second: the viewer
    # names it from its scheme
    "sdm:areas": [
      {"roles": ["background", "mask"], "title": "Model domain (synthetic)",
       "description": "The grid cells at sea: background points were drawn here and the surface is kept here. "
                      "The north-west corner of the grid is land.",
       "asset": "area_domain"},
      {"roles": ["background"], "scheme": "marine_realms",
       "description": "The realms that hold at least one record (synthetic).",
       "gazetteer": "https://example.org/places", "ids": ["marine_realms:3", "marine_realms:11"],
       "citation": "Synthetic citation of the demo. https://example.org/marine-realms"},
    ],
    # expert reviews: two of this version (mean 4.5), one of version 1 (shown as such, not in the mean). A
    # fictional reviewer (ORCID's example record) and one named by a publisher-issued identifier alone
    "sdm:reviews": [
      {"reviewer": {"name": "Josiah Carberry", "id": "https://orcid.org/0000-0002-1825-0097",
                    "affiliation": "Example University"},
       "date": "2026-11-20", "rating": 4, "version": VERSION,
       "comment": "The core of the range on the bank is right. Suitability along the southern edge of the grid "
                  "is higher than the records support."},
      {"reviewer": {"id": "https://example.org/reviewers/r-017"},
       "date": "2026-11-25", "rating": 5, "version": VERSION,
       "comment": "Matches the seasonal movement off the shelf in winter."},
      {"reviewer": {"name": "Josiah Carberry", "id": "https://orcid.org/0000-0002-1825-0097",
                    "affiliation": "Example University"},
       "date": "2026-06-02", "rating": 2, "version": "1",
       "comment": "Version 1 put the summer range too far inshore."},
    ],
    "cube:dimensions": {
      "x": {"type": "spatial", "axis": "x", "extent": [w, e]},
      "y": {"type": "spatial", "axis": "y", "extent": [s, n]},
      "scenario": {"type": "other", "title": "Scenario", "description": "Climate scenario of the prediction",
                   "values": list(SCENARIOS), "atlas:labels": {k: v[0] for k, v in SCENARIOS.items()}},
      "month": {"type": "other", "title": "Month", "description": "Month of the year (a climatological month)",
                "values": [str(m) for m in MONTHS],
                "atlas:labels": {str(m): MONTH_LABELS[m - 1] for m in MONTHS}},
    },
    # presentation hints: how THIS viewer draws the profile of a clicked place. Remove them and every Item still
    # opens; `source` names the one table that answers the monthly profile in a single read
    "atlas:profile": [
      {"dimension": "month", "layout": "line", "title": "Seasonal cycle", "source": {"asset": "seasonal"}},
      {"dimension": "scenario", "layout": "bars", "title": "Scenarios"},
      {"dimension": "month", "layout": "flower", "title": "Seasonal rose"},
    ],
    "links": [
      {"rel": "items", "href": "./items.json", "type": "application/geo+json"},
      *[{"rel": "item", "href": f"./items/{it['id']}.json", "type": "application/geo+json",
         "title": it["properties"]["title"]} for it in items],
    ],
    "assets": {
      "seasonal": {
        "href": "./seasonal.parquet", "type": "application/vnd.apache.parquet", "roles": ["data"],
        "title": "Probability of occurrence per grid cell, scenario and month (long table)",
        "sdm:spatial_key": {"column": "cell", "scheme": "grid", "href": "./cogs/suitability_present.tif"},
        "atlas:value_column": "value", "table:row_count": table.num_rows,
        "table:columns": [
          {"name": "cell", "type": "int32", "description": "cell of the reference raster: row-major from the "
                                                           "north-west corner, 1-based"},
          {"name": "scenario", "type": "string", "description": "value of the scenario dimension"},
          {"name": "month", "type": "int32", "description": "value of the month dimension"},
          {"name": "value", "type": "float", "description": "probability of occurrence"}],
      },
      "predictor_depth": cog_asset("./cogs/depth.tif", ["predictor"], band_entries(out / "cogs/depth.tif", None, "m"),
                                   "EPSG:4326", title="Seafloor depth on the prediction grid",
                                   **{"sdm:predictor": "depth"}),
      "predictor_sst": cog_asset("./cogs/sst_clim.tif", ["predictor"],
                                 band_entries(out / "cogs/sst_clim.tif", None, "degC"), "EPSG:4326",
                                 title="Sea surface temperature, monthly climatology (band = month)",
                                 **{"sdm:predictor": "sst"}),
      "diagnostics": {"href": "./diagnostics.json", "type": "application/json", "roles": ["diagnostic"],
                      "title": "Diagnostics bundle: response curves, variable importance and ROC as data",
                      "sdm:diagnostic": "bundle"},
      "response_depth": png("./figures/response_depth.png", "Response curve: depth", "response_curve",
                            **{"sdm:predictor": "depth"}),
      "roc": png("./figures/roc.png", "ROC curve, cross-validated", "roc"),
      "area_domain": {"href": "./areas/domain.pmtiles", "type": PMTILES_T, "roles": ["area"],
                      "title": "Model domain (synthetic): the grid cells at sea", "pmtiles:layers": ["area"]},
    },
  }
  (out / "collection.json").write_text(json.dumps(collection, indent=1) + "\n")
  for f in sorted(p for p in out.rglob("*") if p.is_file()):
    print(f"{f.stat().st_size:>8}  {f.relative_to(out)}")


if __name__ == "__main__":
  main()
