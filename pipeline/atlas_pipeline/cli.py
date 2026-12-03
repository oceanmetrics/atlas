"""command line: `build --collection <slug>`, `check`, `cog-assets <item.json>... <tif>`, `sdm-conform <json>...`,
`cog-3857-batch --release <ver> --out <dir>` and `storage-rebase <in.parquet> <out.parquet>` (see pipeline/build.py)."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import secrets
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from . import biotrack as bt
from . import aquamaps, cog, cog3857, docs, grid, profiles, sdm, sefsc_gm, stac, storage, swfsc_cce, taxa, thumbs

PIPE_DIR   = Path(__file__).resolve().parent.parent
REPO_DIR   = PIPE_DIR.parent
RAW_DIR    = Path("~/My Drive/projects/oceanmetrics/data/raw/couto.thiagoba@gmail.com_indicators").expanduser()
STAGING    = REPO_DIR / "catalog" / "staging"
COLLECTIONS = ["biotrack_indicators", "biotrack_species", "aquamaps_native", "catalog"]
# built on their own (`--collection swfsc_cce_becker2020b`, `--collection sefsc_gm`), never by `all`: their input is
# another repo's notebook output
EXTRA_COLLECTIONS = [stac.CCE_ID, stac.SEFSC_ID]
# the --src default of each
SRC_DEFAULTS = {stac.CCE_ID: swfsc_cce.SRC_DEFAULT, stac.SEFSC_ID: sefsc_gm.SRC_DEFAULT}
# said after every build of a restricted collection: its Items are the one thing the pipeline still writes with the
# old host (atlas_pipeline/storage.py RESTRICTED_HOST says why and what has to happen first)
RESTRICTED_NOTE = (f"NOTE: the Items of this restricted collection name their files on {storage.RESTRICTED_HOST}, the "
                   f"frozen bucket: {storage.STORAGE} serves atlas-restricted/ only with ?key=, which no reader passes "
                   "yet. They stop working when that bucket is deleted (atlas_pipeline/storage.py).")
CROCKFORD  = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
H3_DECIMALS = 4


# ---- helpers ----

def ulid(now_ms: int | None = None) -> str:
  """26-char ULID (48-bit ms timestamp + 80 random bits), Crockford base32."""
  t = int(time.time() * 1000) if now_ms is None else now_ms
  n = (t << 80) | secrets.randbits(80)
  return "".join(CROCKFORD[(n >> (5 * i)) & 31] for i in reversed(range(26)))


def restricted_prefix(path: Path = PIPE_DIR / "restricted_prefix.txt") -> str:
  """random unlisted prefix for the restricted collection, created once and kept (git-ignored)."""
  if not path.exists():
    path.write_text(ulid() + "\n")
  return path.read_text().strip()


def write_parquet(df: pd.DataFrame, path: Path, row_group_size: int = 50_000) -> None:
  path.parent.mkdir(parents=True, exist_ok=True)
  pq.write_table(pa.Table.from_pandas(df, preserve_index=False), path, compression="zstd", row_group_size=row_group_size)


def pa_types(path: Path) -> dict[str, str]:
  s = pq.read_schema(path)
  return {f.name: str(f.type) for f in s}


def log(msg: str) -> None:
  print(f"[{dt.datetime.now():%H:%M:%S}] {msg}", flush=True)


def raw_paths(raw: Path) -> dict[str, Path]:
  base = raw / bt.RAW_SUBDIR
  return {"shp": base / "Shapefiles", "sp": base / "spList", "xlsx": base / bt.XLSX_NAME, "fid": raw / "fid.geojson"}


# ---- biotrack_indicators ----

PUBLIC_SPECIES_COLUMNS = ["aphia_id", "scientific_name", "abbreviation", "iucn_code", "redlisted", "group1", "group2", "common_name"]
CELL_SPECIES_COLUMNS   = ["FID", "season", "aphia_id", "prob", "class"]


def public_species_tables(raw: Path = RAW_DIR, session=None) -> tuple[pd.DataFrame, pd.DataFrame]:
  """the public species list: (cell_species long table, species lookup with English common names).
  Neil Hammerschlag asked for "click a cell, see the list of species" as a public feature; the per-species MAP
  surfaces (prob_*/class_*) stay restricted, so only these two small tables go into biotrack_indicators."""
  rp = raw_paths(raw)
  sp = bt.read_species_sheet(rp["xlsx"])
  worms = taxa.fetch_worms(sp["name"].tolist(), PIPE_DIR / "cache" / "worms.json", session=session)
  taxa_df = taxa.resolve_taxa(sp, worms)
  taxa.check_taxa(taxa_df)
  vern = taxa.fetch_vernaculars(taxa_df["aphia_id"].astype(int).tolist(), PIPE_DIR / "cache" / "vernaculars.json", session=session)
  species = taxa.add_common_names(taxa_df, vern)
  species = species.assign(aphia_id=species["aphia_id"].astype("int32"))[PUBLIC_SPECIES_COLUMNS]
  longs = []
  for season in bt.SEASONS:
    prob = bt.read_sppresence(rp["sp"] / f"Indicator_SpPresence_Prob_{season}.csv")
    cls  = bt.read_sppresence(rp["sp"] / f"Indicator_SpPresence_Class_{season}.csv")
    p, c = species_tables(prob, cls, taxa_df)
    longs.append(cell_species_long(p, c, season))
  return pd.concat(longs, ignore_index=True)[CELL_SPECIES_COLUMNS], species.reset_index(drop=True)


def provenance_sources(raw: Path, paths: list[Path]) -> list[dict]:
  return [{"path": str(p.relative_to(raw)), "bytes": p.stat().st_size, "sha256": bt.sha256_file(p)} for p in paths]


def build_indicators(raw: Path = RAW_DIR, out: Path = STAGING, skip_tiles: bool = False) -> dict:
  rp = raw_paths(raw)
  dest = out / "biotrack_indicators"
  dest.mkdir(parents=True, exist_ok=True)

  log("reading hex grid and 36 shapefiles")
  hexg = grid.read_hex(rp["fid"])
  values = bt.read_values(rp["shp"])
  if set(hexg["FID"]) != set(values["FID"]):
    raise ValueError("FID sets differ between fid.geojson and the shapefiles")
  vcols = [c for c in values.columns if c != "FID"]
  write_parquet(values, dest / "values.parquet")
  log(f"values.parquet: {len(values)} rows x {len(vcols)} columns")

  hex_info = {}
  if skip_tiles and (dest / "hex.pmtiles").exists():
    hex_info = {"bytes": (dest / "hex.pmtiles").stat().st_size, "cmd": None}
  else:
    log("tippecanoe -> hex.pmtiles")
    hex_info = grid.build_pmtiles(hexg, dest / "hex.pmtiles")
  hex_info["tile_stats"] = grid.tile_size_stats(dest / "hex.pmtiles").to_dict("records")

  write_parquet(grid.hex_centroids(hexg), dest / "hex_centroids.parquet")
  log("hex_centroids.parquet")

  log("h3 crosswalk")
  xw = grid.build_crosswalk(hexg)
  write_parquet(xw, dest / "hex_h3.parquet")
  num_cols = [c for c in vcols if not c.endswith(tuple(bt.CLASS_SUFFIXES))]
  vh3 = grid.aggregate_to_h3(values, xw, num_cols)
  vh3[num_cols] = vh3[num_cols].round(H3_DECIMALS)   # 4 dp: 166 MB -> ~70 MB, far below the models' precision
  write_parquet(vh3, dest / "values_h3.parquet")
  log(f"hex_h3.parquet {len(xw)} rows; values_h3.parquet {len(vh3)} cells")

  log("public species list (cell_species.parquet, species.parquet)")
  cell_sp, species = public_species_tables(raw)
  write_parquet(cell_sp, dest / "cell_species.parquet")
  write_parquet(species, dest / "species.parquet")
  log(f"cell_species.parquet: {len(cell_sp):,} rows; species.parquet: {len(species)} species, "
      f"{int((species['common_name'] != '').sum())} with an English common name")

  png, small = thumbs.indicators_thumbnail(hexg, values, dest / "thumbnail.png")
  log(f"thumbnails: {png.name} {png.stat().st_size:,} B, {small.name} {small.stat().st_size:,} B")

  # stac
  bbox = [round(float(x), 6) for x in hexg.total_bounds]
  dtypes = {k: ("string" if v == "string" or v.startswith("large_string") else "double") for k, v in pa_types(dest / "values.parquet").items()}
  stac.write_json(dest / "styles" / "default.json", docs.style_default())
  fcache: dict = {}
  coll = stac.indicators_collection(bbox, vcols, dtypes, num_cols, len(values), len(vh3), hex_info,
                                    species_rows={"cell_species": len(cell_sp), "species": len(species)})
  stac.write_json(dest / "collection.json", stac.add_file_info(coll, dest, fcache))
  ranges = {c: (float(values[c].min()), float(values[c].max())) for c in num_cols}
  items = stac.indicator_items(bbox, ranges)
  for iid, item in items.items():
    stac.write_json(dest / "items" / f"{iid}.json", stac.add_file_info(item, dest / "items", fcache))

  fields = bt.read_fields_sheet(rp["xlsx"])
  counts = {"n_hex": len(values), "n_values_cols": len(vcols),
            "n_null_richness": int(values["all_summer_richness"].isna().sum())}
  counts |= {"n_cell_species": len(cell_sp), "n_species": len(species)}
  (dest / "README.md").write_text(docs.indicators_readme(fields, counts))
  (dest / "AGENTS.md").write_text(docs.indicators_agents(counts))

  log("provenance (checksums)")
  srcs = sorted(rp["shp"].glob("Ind_*.shp")) + sorted(rp["shp"].glob("Ind_*.dbf")) + sorted(rp["sp"].glob("*.csv")) + [rp["xlsx"], rp["fid"]]
  prov = {
    "collection": "biotrack_indicators",
    "retrieved": dt.date.today().isoformat(),
    "built": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
    "source_dir": "Google Drive: projects/oceanmetrics/data/raw/couto.thiagoba@gmail.com_indicators",
    "sources": provenance_sources(raw, srcs),
    "record_counts": {"hexes": len(values), "shapefiles": len(list(rp["shp"].glob("Ind_*.shp"))),
                      "value_columns": len(vcols), "cell_species_rows": len(cell_sp), "species": len(species), "h3_crosswalk_rows": len(xw), "h3_cells": len(vh3),
                      "items": len(items)},
    "tippecanoe": {"version": grid.tippecanoe_version(), "cmd": hex_info.get("cmd")},
    "hex_pmtiles_bytes": hex_info["bytes"],
    "tile_size_by_zoom": hex_info["tile_stats"],
  }
  stac.write_json(dest / "provenance.json", prov)
  return {"dest": dest, "counts": prov["record_counts"], "hex_info": hex_info}


# ---- biotrack_species (restricted) ----

def species_tables(prob: pd.DataFrame, cls: pd.DataFrame, taxa_df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
  """abbreviation-keyed tables -> aphia-keyed (aphia_<id>) tables."""
  rename = {r.abbreviation: taxa.species_column(r.aphia_id) for r in taxa_df.itertuples()}
  keep = ["FID"] + list(rename)
  return prob[keep].rename(columns=rename), cls[keep].rename(columns=rename)


def cell_species_long(prob: pd.DataFrame, cls: pd.DataFrame, season: str) -> pd.DataFrame:
  """wide prob/class -> long rows FID, season, aphia_id, prob, class, only Likely and Very likely."""
  p = prob.melt(id_vars="FID", var_name="col", value_name="prob")
  c = cls.melt(id_vars="FID", var_name="col", value_name="class")
  d = p.merge(c, on=["FID", "col"])
  d = d[d["class"].isin(["Likely", "Very likely"])].copy()
  d["aphia_id"] = d["col"].str.removeprefix("aphia_").astype("int32")
  d["season"] = season
  d["FID"] = d["FID"].astype("int32")
  d["prob"] = d["prob"].astype("float32")
  return d[["FID", "season", "aphia_id", "prob", "class"]].sort_values(["FID", "aphia_id"]).reset_index(drop=True)


def build_species(raw: Path = RAW_DIR, out: Path = STAGING) -> dict:
  rp = raw_paths(raw)
  dest = out / "biotrack_species"
  dest.mkdir(parents=True, exist_ok=True)
  sp = bt.read_species_sheet(rp["xlsx"])
  worms = taxa.fetch_worms(sp["name"].tolist(), PIPE_DIR / "cache" / "worms.json")
  taxa_df = taxa.resolve_taxa(sp, worms)
  taxa.check_taxa(taxa_df)
  write_parquet(taxa_df.assign(aphia_id=taxa_df["aphia_id"].astype("int64"), matched_aphia_id=taxa_df["matched_aphia_id"].astype("int64")),
                dest / "species.parquet")

  tables, longs, ranges, mismatches = {}, [], {}, 0
  for season in bt.SEASONS:
    prob = bt.read_sppresence(rp["sp"] / f"Indicator_SpPresence_Prob_{season}.csv")
    cls  = bt.read_sppresence(rp["sp"] / f"Indicator_SpPresence_Class_{season}.csv")
    p, c = species_tables(prob, cls, taxa_df)
    write_parquet(p, dest / f"prob_{season}.parquet")
    write_parquet(c, dest / f"class_{season}.parquet")
    for k, df, ty, title in (("prob", p, "double", f"probability of occurrence, {season}"),
                             ("class", c, "string", f"probability class, {season}")):
      tables[f"{k}_{season}"] = {"title": f"{title}, one column per species (aphia_<id>)",
                                 "columns": [{"name": "FID", "type": "int64"}] +
                                            [{"name": n, "type": ty} for n in df.columns if n != "FID"]}
    for r in taxa_df.itertuples():
      col = taxa.species_column(r.aphia_id)
      ranges[(int(r.aphia_id), season)] = (float(p[col].min()), float(p[col].max()))
    longs.append(cell_species_long(p, c, season))
  cell = pd.concat(longs, ignore_index=True)
  write_parquet(cell, dest / "cell_species.parquet")

  hexg = grid.read_hex(rp["fid"])
  panel = thumbs.species_panel_columns(taxa_df)
  png, small = thumbs.species_thumbnail(hexg, pd.read_parquet(dest / "prob_summer.parquet"), panel, dest / "thumbnail.png")
  log(f"thumbnails: {png.name} {png.stat().st_size:,} B, {small.name} {small.stat().st_size:,} B ({', '.join(panel)})")
  hexg_bbox = [round(float(x), 6) for x in hexg.total_bounds]
  rows = taxa_df.assign(aphia_id=taxa_df["aphia_id"].astype(int)).to_dict("records")
  nhex = len(prob)
  coll = stac.species_collection(hexg_bbox, rows, nhex, len(cell), tables)
  fcache: dict = {}
  stac.write_json(dest / "collection.json", stac.add_file_info(coll, dest, fcache))
  items = stac.species_items(hexg_bbox, rows, ranges)
  for iid, item in items.items():
    stac.write_json(dest / "items" / f"{iid}.json", stac.add_file_info(item, dest / "items", fcache))
  (dest / "README.md").write_text(docs.species_readme({"n_hex": nhex, "cell_rows": len(cell)}))
  (dest / "AGENTS.md").write_text(docs.species_agents())
  restricted_prefix()   # create the unlisted prefix once (pipeline/restricted_prefix.txt, git-ignored)
  return {"dest": dest, "items": len(items), "species": len(taxa_df), "cell_rows": len(cell),
          "cell_bytes": (dest / "cell_species.parquet").stat().st_size, "taxa": taxa_df}


# ---- catalog ----

def fetch_external_titles(children: list[dict]) -> list[dict]:
  """keep the configured titles, refreshing the two v8 ones from their live collection.json when reachable."""
  import requests
  out = []
  for c in children:
    title = c["title"]
    if "/v8/" in c["href"]:
      try:
        title = requests.get(c["href"], timeout=20).json().get("title", title)
      except Exception:
        pass
    out.append({"href": c["href"], "title": title})
  return out


def read_published_catalog(src: str = stac.PUBLISHED_CATALOG, reader=None) -> tuple[dict | None, str]:
  """the root catalog as it is published now (a URL or a path), and a sentence saying how the read went: None when
  none is published there, and None when it cannot be read (offline), which the sentence says in capitals."""
  try:
    raw = (reader or cog3857.read_bytes)(src)
    cat = json.loads(raw) if raw else None
  except Exception as e:   # no network, a server error, or not JSON: the build goes on without it
    return None, (f"OFFLINE: the published catalog {src} could not be read ({type(e).__name__}: {str(e)[:120]}); "
                  "child links other writers added to it are carried over only from the staged catalog")
  if not isinstance(cat, dict):
    return None, f"no catalog is published at {src}: no link to carry over"
  return cat, f"read the published catalog {src}"


def build_catalog(out: Path = STAGING, fetch_titles: bool = True, published: str | dict | None = stac.PUBLISHED_CATALOG,
                  say=log) -> Path:
  """write the root catalog. A rebuild never drops a child link another writer added to the published catalog: that
  catalog is read first (`published`: a URL or path, a catalog, or None not to) and the child links this pipeline
  did not write are kept (`stac.root_catalog`). Offline it says so and keeps those of the catalog already staged at
  `out`, if there is one: a catalog built offline may lack a link the published one has. The community catalog
  (the publish Worker's, in a store of its own) is linked by this pipeline itself, with one child link, only when
  the setting `ATLAS_COMMUNITY_CATALOG` holds its address (`stac.community_catalog`); unset, no link is written."""
  children = fetch_external_titles(stac.EXTERNAL_CHILDREN) if fetch_titles else stac.EXTERNAL_CHILDREN
  community = stac.community_catalog()
  path = out / "catalog.json"
  if isinstance(published, str):
    published, note = read_published_catalog(published)
    if published is None and note.startswith("OFFLINE") and path.exists():
      published = load_json(path)
    say(note)
  cat = stac.root_catalog(children, published, community)
  say(f"community catalog: linked {community} ({stac.COMMUNITY_ENV})" if community
      else f"community catalog: not linked ({stac.COMMUNITY_ENV} is unset)")
  kept = [l["href"] for l in cat["links"] if stac.is_foreign_child(l)]
  say(f"kept {len(kept)} child link(s) of other writers: {', '.join(kept)}" if kept
      else "no child link of another writer to keep")
  stac.write_json(path, cat)
  (out / "README.md").write_text(docs.catalog_readme())
  (out / "AGENTS.md").write_text(docs.catalog_agents())
  return path


# ---- check ----

def load_json(p: Path) -> dict:
  return json.loads(p.read_text())


def check_staging(out: Path = STAGING) -> list[str]:
  """offline structural checks of everything staged; returns the list of problems (empty = ok)."""
  bad: list[str] = []
  cat = out / "catalog.json"
  if not cat.exists():
    return [f"{cat} missing"]
  c = load_json(cat)
  bad += [f"catalog: {m}" for m in stac.check_stac_required({**c, "type": "Catalog"}) if m.startswith("missing") and "extent" not in m]
  if any(k in json.dumps(c) for k in ("biotrack_species", stac.CCE_ID, stac.SEFSC_ID, "atlas-restricted")):
    bad.append("catalog.json links the restricted collection")
  # the atlas' AquaMaps entry is aquamaps_native: neither the v7 parent (it lists am_0.05) nor an MST AquaMaps child
  for l in c.get("links", []):
    h = l.get("href", "")
    if l.get("rel") == "child" and (h.endswith("/stac/v7/collection.json") or "am_0.05" in h or "/stac/v8/am/" in h):
      bad.append(f"catalog links {h}: AquaMaps is the aquamaps_native collection (list the v7 children one by one)")
  for coll_dir in sorted(p for p in out.iterdir() if p.is_dir()):
    cj = coll_dir / "collection.json"
    if not cj.exists():
      continue
    coll = load_json(cj)
    bad += [f"{coll_dir.name}: {m}" for m in stac.check_stac_required(coll)]
    for k, a in coll.get("assets", {}).items():
      if coll_dir.name != "biotrack_indicators" or a["href"].startswith("http"):
        continue
      f = (coll_dir / a["href"]).resolve()
      if not f.exists():
        bad.append(f"{coll_dir.name}: collection asset {k} -> {a['href']} not found")
      elif f.suffix == ".parquet" and "table:columns" in a:
        have = pq.read_schema(f).names
        want = [c["name"] for c in a["table:columns"]]
        if k in ("cell_species", "species") and have != want:
          bad.append(f"{coll_dir.name}: asset {k} columns {have} differ from table:columns {want}")
    staged_items = []
    for item_link in [l for l in coll["links"] if l["rel"] == "item"]:
      ip = coll_dir / item_link["href"]
      if not ip.exists():
        bad.append(f"{coll_dir.name}: missing item {item_link['href']}")
        continue
      item = load_json(ip)
      staged_items.append(item)
      bad += [f"{ip.name}: {m}" for m in stac.check_stac_required(item)]
      for k, a in item["assets"].items():
        if a["href"].startswith("http"):
          continue
        if not (ip.parent / a["href"]).resolve().exists():
          bad.append(f"{ip.name}: asset {k} -> {a['href']} not found")
        elif "atlas:value_column" in a:
          cols = pq.read_schema((ip.parent / a["href"]).resolve()).names
          if a["atlas:value_column"] not in cols:
            bad.append(f"{ip.name}: {a['atlas:value_column']} not a column of {a['href']}")
    # the platform profiles (atlas-collection, atlas-item, sdm-dossier, cog): a profile error fails the build
    bad += [f"{coll_dir.name}: {m}" for m in profiles.check_profiles(coll, staged_items)]
    if coll_dir.name == "aquamaps_native":
      bad += [f"aquamaps_native: {m}" for m in aquamaps.check_collection(coll_dir, coll)]
    if coll_dir.name == stac.CCE_ID:
      pf = swfsc_cce.PREFIX_FILE
      prefix = pf.read_text().strip() if pf.exists() else None
      bad += [f"{stac.CCE_ID}: {m}" for m in swfsc_cce.check_collection(coll_dir, coll, prefix)]
    if coll_dir.name == stac.SEFSC_ID:
      pf = sefsc_gm.PREFIX_FILE
      prefix = pf.read_text().strip() if pf.exists() else None
      bad += [f"{stac.SEFSC_ID}: {m}" for m in sefsc_gm.check_collection(coll_dir, coll, prefix)]
    if coll_dir.name == "biotrack_indicators":
      hx = coll_dir / "hex.pmtiles"
      if hx.exists() and grid.pmtiles_attribute_names(hx) != ["FID"]:
        bad.append(f"hex.pmtiles attributes are {grid.pmtiles_attribute_names(hx)}, expected ['FID']")
      xw = coll_dir / "hex_h3.parquet"
      if xw.exists():
        s = pq.read_table(xw).to_pandas().groupby("FID")["weight"].sum()
        if not np.allclose(s, 1.0):
          bad.append("hex_h3 weights do not sum to 1 per FID")
  return bad


def stac_problems(doc: dict, network: bool = True, core: bool = True, unchecked: bool = True) -> list[str]:
  """the problems of one STAC document, judged by `stacsdm4py.validate`: the stac-sdm schema of the identifier the
  document names (bundled with the package, so this part never needs the network and is never skipped), then, with
  `core`, STAC core and the other declared extensions (the schemas pystac bundles; `network` fetches the rest). A
  check that could not be run is reported as a problem ("not checked"), not dropped, unless the caller asked for
  fewer checks and says so (`unchecked=False`)."""
  from stacsdm4py import validate
  res = validate(doc, core=core, network=network, advice=False)
  stage = {"schema": "sdm schema", "core": "stac core", "extension": "extension schema"}
  bad = [f"{stage.get(e.stage, e.stage)}{f' ({e.schema})' if e.schema else ''}: {e.pointer or '(document)'}: "
         f"{e.message[:200]}" for e in res.errors]
  return bad + [f"not checked: {s[:300]}" for s in res.skipped if unchecked and not s.startswith("stac-sdm:")]


def validate_stac(out: Path = STAGING, network: bool = True) -> list[str]:
  """every STAC document under `out`, judged by `stac_problems` (stacsdm4py): the stac-sdm schema, STAC core and the
  other declared extensions. A check that could not be run is reported as a failure, not dropped."""
  bad = []
  for p in sorted(out.rglob("*.json")):
    if p.parent.name == "styles" or p.name in ("provenance.json", "registry_index.json"):
      continue
    doc = load_json(p)
    if p.name == "items.json" and isinstance(doc, dict) and doc.get("type") == "FeatureCollection":
      continue   # the item index (rel=items): the same objects as items/*.json, each validated there
    bad += [f"{p.relative_to(out)}: {m}" for m in stac_problems(doc, network)]
  return bad


# ---- sdm-conform: STAC documents another repo writes (workflows/R/eov_share.R), brought to stac-sdm 1.1.0 ----

def sdm_conform(paths: list[Path], network: bool = True) -> dict[str, list[str]]:
  """rewrite each STAC Item or Collection JSON in place as `sdm.conform` leaves it (the stac-sdm 1.1.0 identifier,
  `sdm:env_datetime` as [start, end], no datacube declaration without `cube:dimensions`). All or nothing: every
  document must then pass `stac_problems` (offline, `network=False`, only the bundled schemas are required: stac-sdm
  and STAC core), or none is written and ValueError lists the problems. Returns {path: the changes made} (an empty
  list: the file already conformed and is left untouched)."""
  docs_, report, bad = {}, {}, []
  for p in map(Path, paths):
    doc = load_json(p)
    if not isinstance(doc, dict) or doc.get("type") not in ("Feature", "Collection"):
      raise ValueError(f"{p}: not a STAC Item or Collection")
    report[str(p)] = sdm.conform(doc)
    docs_[p] = doc
    bad += [f"{p.name}: {m}" for m in stac_problems(doc, network, unchecked=network)]
  if bad:
    raise ValueError("after sdm-conform: " + "; ".join(bad))
  for p, doc in docs_.items():
    if report[str(p)]:
      stac.write_json(p, doc)
  return report


# ---- cog-assets: the browser COG assets of Items another repo writes (workflows/R/eov_share.R) ----

def cog_assets(item_paths: list[Path], tif: Path, staging_dir: Path | None = None, key: str | None = None,
               resampling: str = "nearest", copy_key: str | None = None) -> dict:
  """rewrite each Item JSON in place with the two data assets of `tif` (`cog.publish_cog_item`): the original's
  overviews rebuilt, its `<stem>_3857.tif` written beside it (or in `staging_dir`) once, the band statistics and
  histograms read once and shared by every Item; each Item must pass the `cog` profile. An Item is also written as
  stac-sdm 1.1.0 asks (`sdm.conform`: the Items of workflows/R/eov_share.R name 1.0.0, write `sdm:env_datetime` as
  one date and declare the datacube extension without `cube:dimensions`) and must pass the stac-sdm schema it names.
  Returns the report."""
  t0 = time.perf_counter()
  summaries, rep, first = None, None, None
  bad = []
  for p in item_paths:
    item = load_json(Path(p))
    item, rep = cog.publish_cog_item(item, Path(tif), staging_dir, key=key, resampling=resampling,
                                     summaries=summaries, log=log, copy_key=copy_key)
    first = first or rep   # the first Item's run did the work (the rebuild, the warp, the summaries)
    summaries = rep["summaries"]
    sdm.conform(item)
    bad += [f"{Path(p).name}: {m}" for m in profiles.check_cog_assets(item)]
    # the stac-sdm schema alone (bundled, offline); STAC core and the other extensions are `check --validate`'s
    bad += [f"{Path(p).name}: {m}" for m in stac_problems(item, network=False, core=False, unchecked=False)]
    stac.write_json(Path(p), item)
  if bad:
    raise ValueError("cog profile or stac-sdm schema: " + "; ".join(bad))
  return {**(first or {}), "items": len(item_paths), "total_seconds": round(time.perf_counter() - t0, 1)}


# ---- main ----

def main(argv=None) -> int:
  ap = argparse.ArgumentParser(prog="build.py", description=__doc__)
  sub = ap.add_subparsers(dest="cmd", required=True)
  b = sub.add_parser("build", help="build one collection into catalog/staging/")
  b.add_argument("--collection", choices=COLLECTIONS + EXTRA_COLLECTIONS + ["all"], required=True)
  b.add_argument("--src", type=Path, default=None,
                 help="the notebook output of swfsc_cce_becker2020b (ATLAS_CCE_SRC) or sefsc_gm (ATLAS_SEFSC_SRC)")
  b.add_argument("--raw", type=Path, default=RAW_DIR)
  b.add_argument("--out", type=Path, default=STAGING)
  b.add_argument("--skip-tiles", action="store_true", help="reuse an existing hex.pmtiles")
  c = sub.add_parser("check", help="check the staged catalog (offline)")
  c.add_argument("--out", type=Path, default=STAGING)
  c.add_argument("--validate", action="store_true", help="also validate every STAC document with stacsdm4py (stac-sdm bundled; core and extensions, network)")
  g = sub.add_parser("cog-assets", help="add the browser COG assets (EPSG:3857 copy, statistics, histogram) to Items over one COG")
  g.add_argument("items", type=Path, nargs="+", help="Item JSON file(s), rewritten in place")
  g.add_argument("tif", type=Path, help="the EPSG:4326 COG the Items' data asset names (its overviews are rebuilt in place)")
  g.add_argument("--staging-dir", type=Path, default=None, help="where <stem>_3857.tif goes (default: beside the COG)")
  g.add_argument("--key", default=None, help="the data asset key (default: the one whose href names the COG)")
  g.add_argument("--resampling", choices=sorted(cog.RESAMPLING), default="nearest", help="overviews: nearest, or mode for classes")
  g.add_argument("--copy-key", default=None, help="the copy's asset key (default: cog_3857 for a data asset, <key>_3857 otherwise)")
  s = sub.add_parser("sdm-conform", help="rewrite STAC Items/Collections written elsewhere (workflows/R/eov_share.R) in place as "
                     "stac-sdm 1.1.0 asks: its identifier, sdm:env_datetime as [start, end], no datacube declaration without "
                     "cube:dimensions; every document must then validate (stacsdm4py) or none is written")
  s.add_argument("docs", type=Path, nargs="+", help="Item or Collection JSON file(s), rewritten in place")
  s.add_argument("--offline", action="store_true", help="validate with the bundled schemas only (stac-sdm, STAC core); "
                 "the other declared extensions are then not checked")
  m = sub.add_parser("cog-3857-batch", help="the EPSG:3857 copies + side table (cog_3857.parquet) of a MST release's COGs")
  m.add_argument("--release", action="append", default=[], help="the MST release label (v7, v7b, ...); with --pool, repeatable")
  m.add_argument("--pool", action="store_true", help="the shared pool marine-atlas/cog_3857/<hash>_3857.tif + tables/cog_3857.parquet: "
                 "every hash the --release and --registry name minus those a --pointer side table (or the pool) has")
  m.add_argument("--registry", action="append", default=[], help="with --pool: an OM registry (aquamaps_native) whose cog_url and "
                 "cog_url_005 join the pool and whose next version gets cog_3857_url and cog_3857_url_005")
  m.add_argument("--pointer", action="append", default=None, help="with --pool: a release whose side table rows join the shared "
                 "table as they are, never copied again (default: v7)")
  m.add_argument("--registry-version", default=cog3857.REGISTRY_VERSION, help="with --pool: the registry version written")
  m.add_argument("--om-base", default=cog3857.OM_BASE, help="with --pool: the OM atlas/ root the registries are read from")
  m.add_argument("--out", type=Path, required=True, help="work dir: src/ (cached originals), <ver>/cog_3857/, <ver>/tables/")
  m.add_argument("--base", default=cog3857.BASE, help="the marine-atlas/ root the release tables are read from")
  m.add_argument("--workers", type=int, default=4, help="COGs at a time (downloads included)")
  m.add_argument("--limit", type=int, default=None, help="only the first N not yet done (to time a run)")
  m.add_argument("--flush-every", type=int, default=1000, help="rewrite the Parquet side table every N rows")
  v = sub.add_parser("aquamaps-registry", help="the aquamaps_native collection.json repointed at a registry version file "
                     "(additive: written to catalog/staging/aquamaps_native/collection.json, published by publish.sh --only aquamaps_native)")
  v.add_argument("registry", type=Path, help="the registry version's Parquet (cog-3857-batch --pool writes <out>/om/aquamaps_native/registry/v2/registry.parquet)")
  v.add_argument("--version", default="v2", help="the registry version (its folder under registry/)")
  v.add_argument("--live", default=aquamaps.COLLECTION_URL, help="the collection.json to repoint: its URL or a file (default: the published one)")
  v.add_argument("--out", type=Path, default=STAGING)
  x = sub.add_parser("storage-rebase", help="a published Parquet rewritten with no S3 URL in it: every string column's URLs on the "
                     "S3 bucket moved to the storage host (a 3857 side table keeps its lookup layout); writes <out>, uploads nothing")
  x.add_argument("src", type=Path, help="the Parquet as it is published (downloaded)")
  x.add_argument("dest", type=Path, help="where the repaired copy goes (never the same file)")
  a = ap.parse_args(argv)

  if a.cmd == "storage-rebase":
    if a.src.resolve() == a.dest.resolve():
      ap.error("storage-rebase: <dest> is <src>")
    r = cog3857.rebase_table(a.src, a.dest)
    log(f"{a.dest}: {r['kind']}, {r['rows']:,} rows, {r['moved']:,} URL(s) moved to {storage.STORAGE}")
    return 0

  if a.cmd == "aquamaps-registry":
    live = json.loads(urllib.request.urlopen(storage.on_storage(a.live)).read() if a.live.startswith("http")
                      else Path(a.live).read_text())
    coll = aquamaps.registry_version_collection(live, a.registry, a.version)
    dest = a.out / aquamaps.COLLECTION_ID / "collection.json"
    stac.write_json(dest, coll)
    r = coll["assets"]["registry"]
    log(f"{dest}: version {live['version']} -> {coll['version']}, registry {r['href']} {r['file:size']:,} B {r['file:checksum']}")
    return 0

  if a.cmd == "cog-3857-batch":
    if a.pool:
      if not (a.release or a.registry):
        ap.error("--pool needs a --release or a --registry")
      r = cog3857.run_pool(a.release, a.registry, a.out, a.base, a.om_base, a.pointer or ["v7"], a.workers, a.limit,
                           a.flush_every, a.registry_version, log=log)
      ver = cog3857.SHARED
    else:
      if len(a.release) != 1 or a.registry:
        ap.error("without --pool: exactly one --release and no --registry")
      ver = a.release[0]
      r = cog3857.run_batch(ver, a.out, a.base, a.workers, a.limit, a.flush_every, log=log)
    log(f"done: {r}")
    log(f"side table: {cog3857.table_path(a.out, ver)} ({r['rows']:,} rows)")
    return 1 if r["failed"] else 0

  if a.cmd == "sdm-conform":
    try:
      rep = sdm_conform(a.docs, network=not a.offline)
    except ValueError as e:
      print("PROBLEM:", e)
      return 1
    for path, changes in rep.items():
      for c in changes:
        log(f"{Path(path).name}: {c}")
    n = sum(1 for c in rep.values() if c)
    log(f"done: {n} of {len(rep)} document(s) rewritten, all valid"
        + (" (offline: stac-sdm and STAC core only)" if a.offline else ""))
    return 0

  if a.cmd == "cog-assets":
    r = cog_assets(a.items, a.tif, a.staging_dir, a.key, a.resampling, a.copy_key)
    o = r["overviews"]
    log(f"{a.tif.name}: overviews {'rebuilt' if o['rebuilt'] else 'kept'} ({o['resampling']}) {o['levels']}"
        f" (before: {o['before']['resampling']} {o['before']['levels']})")
    if r.get("copy"):
      log(f"{r['copy']}: {r['bytes']:,} B, zoom {r['zoom'][0]}-{r['zoom'][1]}")
    log(f"done: {r['items']} item(s) in {r['total_seconds']} s (first item: {r['seconds']})")
    return 0

  if a.cmd == "build":
    todo = COLLECTIONS if a.collection == "all" else [a.collection]
    for slug in todo:
      log(f"== {slug}")
      if slug == "biotrack_indicators":
        r = build_indicators(a.raw, a.out, a.skip_tiles)
        log(f"done: {r['counts']}")
      elif slug == "aquamaps_native":
        r = aquamaps.build(a.out, log=log)
        log(f"done: {r['stats']['n_taxa']:,} taxa, registry {r['registry_bytes']:,} B")
      elif slug == stac.CCE_ID:
        r = swfsc_cce.build(a.src or SRC_DEFAULTS[slug], a.out, log=log)
        log(f"done: {r['species']} species, {r['items']} items, bbox {r['bbox']}; prefix in {r['prefix_file'].name}")
        log(RESTRICTED_NOTE)
      elif slug == stac.SEFSC_ID:
        r = sefsc_gm.build(a.src or SRC_DEFAULTS[slug], a.out, log=log)
        log(f"done: {r['models']} models, {r['items']} items ({r['columns']} values columns), bbox {r['bbox']}; "
            f"prefix in {r['prefix_file'].name}")
        log(RESTRICTED_NOTE)
      elif slug == "biotrack_species":
        r = build_species(a.raw, a.out)
        log(f"done: {r['species']} species, {r['items']} items, cell_species {r['cell_rows']:,} rows, {r['cell_bytes']/1e6:.1f} MB")
      else:
        log(f"wrote {build_catalog(a.out)}")
    return 0
  bad = check_staging(a.out)
  if a.validate:
    bad += validate_stac(a.out)
  for m in bad:
    print("PROBLEM:", m)
  print("check: ok" if not bad else f"check: {len(bad)} problem(s)")
  return 1 if bad else 0
