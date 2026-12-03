"""the stac-sdm side of the writers (https://oceanmetrics.io/stac-sdm/, package stacsdm4py): the identifier every
document names, `sdm:areas` and `sdm:reviews` as a collection's config declares them (`declare`), and the repair of
STAC documents another repository writes (`conform`: oceanmetrics/workflows R/eov_share.R writes the `aquamaps_eov`
Items this pipeline rewrites with `build.py cog-assets` and publishes with `publish.sh --only aquamaps_eov`)."""

from __future__ import annotations

import calendar
import datetime
import re
from collections.abc import Mapping

from stacsdm4py import SDM_1_0_0, SDM_1_0_0_ALIAS, SDM_1_1_0, add_area, add_review, area, review

# the identifier every Item and Collection of this pipeline names (stac-sdm 1.1.0, released 2026-12-03)
IDENTIFIER = SDM_1_1_0
# the 1.0.0 identifier and the place its schema can also be downloaded from: what `conform` replaces
OLD_IDENTIFIERS = (SDM_1_0_0, SDM_1_0_0_ALIAS)
DATACUBE = "https://stac-extensions.github.io/datacube/"
CUBE_KEYS = ("cube:dimensions", "cube:variables")

# ---- sdm:areas and sdm:reviews, as a collection's config declares them ----
# a collection's entry (stac.SDM_DECLARED[<collection id>]) is {"areas": [...], "reviews": [...]}, both optional:
#   an area    the arguments of stacsdm4py.area():   roles, title, description, scheme, gazetteer, ids, asset, href, citation
#   a review   the arguments of stacsdm4py.review(): reviewer, date (required here), rating, comment, version
# either may add "items": [<item id>, ...]: then it is written to those Items only (not to the Collection, nor to the
# other Items); without it, to the Collection and to every Item.
AREA_KEYS = ("roles", "title", "description", "scheme", "gazetteer", "ids", "asset", "href", "citation")
REVIEW_KEYS = ("reviewer", "date", "rating", "comment", "version")
ENTRY_KEYS = ("areas", "reviews")


def _applies(doc: dict, only) -> bool:
  if only is None:
    return True
  if isinstance(only, str) or not all(isinstance(i, str) for i in only):
    raise ValueError(f"items {only!r}: a list of Item ids")
  return doc.get("type") == "Feature" and doc.get("id") in only


def _arguments(what: str, obj, keys: tuple[str, ...]) -> tuple[dict, object]:
  if not isinstance(obj, Mapping):
    raise ValueError(f"{what}: an object with {', '.join(keys)}, not {obj!r}")
  kw = dict(obj)
  only = kw.pop("items", None)
  unknown = [k for k in kw if k not in keys]
  if unknown:
    raise ValueError(f"{what}: unknown key {', '.join(map(str, unknown))} (known: {', '.join(keys)}, items)")
  return kw, only


def declare(doc: dict, entry: Mapping | None) -> dict:
  """write the `sdm:areas` and `sdm:reviews` a collection's config declares (`entry`, see above) into `doc`, a
  Collection or one of its Items, in place; returns it. Each object is built by `stacsdm4py.area()` or
  `stacsdm4py.review()` and appended by `add_area()` / `add_review()`, which check it against the stac-sdm 1.1.0
  schema. An asset an area names (`asset`) must be an asset of the document, and is given the role `area`. Whatever
  the document held under either field is replaced. No entry, or an empty one: the document is left as it is.

  Raises:
    ValueError: an unknown key, an area whose asset the document does not hold, a review without a date, or a value
      stacsdm4py refuses (its DescribeError names the field)."""
  if not entry:
    return doc
  who = f"{doc.get('type')} {doc.get('id')}"
  unknown = [k for k in entry if k not in ENTRY_KEYS]
  if unknown:
    raise ValueError(f"{who}: unknown key {', '.join(map(str, unknown))} (a collection declares {' and '.join(ENTRY_KEYS)})")
  holder = doc.setdefault("properties", {}) if doc.get("type") == "Feature" else doc
  for field in ("sdm:areas", "sdm:reviews"):
    holder.pop(field, None)
  for i, a in enumerate(entry.get("areas") or []):
    kw, only = _arguments(f"{who}: areas[{i}]", a, AREA_KEYS)
    if not _applies(doc, only):
      continue
    obj = area(**kw)
    key = obj.get("asset")
    if key is not None:
      asset = (doc.get("assets") or {}).get(key)
      if asset is None:
        raise ValueError(f"{who}: areas[{i}] names the asset {key!r}, which the document does not hold")
      if "area" not in asset.setdefault("roles", []):
        asset["roles"] = [*asset["roles"], "area"]
    add_area(doc, obj)
  for i, r in enumerate(entry.get("reviews") or []):
    kw, only = _arguments(f"{who}: reviews[{i}]", r, REVIEW_KEYS)
    if not _applies(doc, only):
      continue
    if "reviewer" not in kw or kw.get("date") is None:
      raise ValueError(f"{who}: reviews[{i}] needs a reviewer and the date of the review (a build never dates one today)")
    add_review(doc, review(kw.pop("reviewer"), kw.pop("date"), **kw))
  return doc


# ---- documents another repository writes ----

_DAY_RE = re.compile(r"^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$")
_DATETIME_RE = re.compile(r"^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$")


def env_interval(value: str) -> list[str]:
  """the `[start, end]` of the period a date names, as `sdm:env_datetime` wants it (RFC 3339, UTC): a year
  (`2019`), a month (`2019-10` gives 2019-10-01T00:00:00Z to 2019-10-31T23:59:59Z) or a day; an RFC 3339 date-time
  is an instant, start and end alike. Anything else is refused, never guessed."""
  v = value.strip() if isinstance(value, str) else ""
  if _DATETIME_RE.match(v):
    return [v, v]
  m = _DAY_RE.match(v)
  if not m:
    raise ValueError(f"sdm:env_datetime {value!r}: not a year, a month (YYYY-MM), a day or an RFC 3339 date-time")
  y, mo, d = int(m[1]), m[2], m[3]
  first = datetime.date(y, int(mo or 1), int(d or 1))   # raises ValueError on a month 13 or a day 32
  last = first if d else datetime.date(y, int(mo or 12), calendar.monthrange(y, int(mo or 12))[1])
  return [f"{first.isoformat()}T00:00:00Z", f"{last.isoformat()}T23:59:59Z"]


def _holders(doc: dict) -> list[tuple[str, dict]]:
  """(JSON Pointer, dict) of every place of a document that holds extension fields: the properties of an Item or
  the top level of a Collection, then each asset and item asset."""
  top = ("/properties", doc.get("properties")) if doc.get("type") == "Feature" else ("", doc)
  out = [top] + [(f"/{k}/{name}", a) for k in ("assets", "item_assets") for name, a in (doc.get(k) or {}).items()]
  return [(p, d) for p, d in out if isinstance(d, dict)]


def conform(doc: dict) -> list[str]:
  """bring a STAC Item or Collection written elsewhere to what stac-sdm 1.1.0 and the extensions it declares ask,
  in place; returns one sentence per change (none: the document already conforms, so a second call changes
  nothing). Three repairs, each a defect the harvest of 2026-12-03 found in the published `aquamaps_eov` Items:

  - the stac-sdm 1.0.0 identifier becomes the 1.1.0 one (1.1.0 is additive: a valid 1.0.0 document stays valid);
  - an `sdm:env_datetime` written as one date (`"2019-10"`) becomes the `[start, end]` of that period
    (`env_interval`);
  - the datacube extension declared by a document that has no `cube:dimensions` (nor `cube:variables`) anywhere is
    no longer declared: an Item is one cell of its Collection's cube (`atlas:dims`), not a cube.

  Any other document type is left alone. Raises ValueError on an `sdm:env_datetime` it cannot read."""
  if not isinstance(doc, dict) or doc.get("type") not in ("Feature", "Collection"):
    return []
  changes = []
  ext = doc.get("stac_extensions")
  ext = ext if isinstance(ext, list) else []
  if any(u in OLD_IDENTIFIERS for u in ext):
    new = []
    for u in ext:
      u = IDENTIFIER if u in OLD_IDENTIFIERS else u
      if u not in new:
        new.append(u)
    ext = doc["stac_extensions"] = new
    changes.append("stac_extensions: the stac-sdm 1.0.0 identifier replaced by the 1.1.0 one")
  holders = _holders(doc)
  for where, d in holders:
    v = d.get("sdm:env_datetime")
    if isinstance(v, str):
      d["sdm:env_datetime"] = env_interval(v)
      changes.append(f"{where}/sdm:env_datetime: {v!r} written as {d['sdm:env_datetime']}")
  cube = [u for u in ext if isinstance(u, str) and u.startswith(DATACUBE)]
  if cube and not any(k in d for _, d in holders for k in CUBE_KEYS):
    doc["stac_extensions"] = [u for u in ext if u not in cube]
    changes.append("stac_extensions: the datacube extension no longer declared (the document has no cube:dimensions)")
  return changes
