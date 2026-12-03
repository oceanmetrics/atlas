"""where the public bucket is read: the pipeline's one storage rule (the Python side of `src/lib/catalog/storage.ts`
and `@oceanmetrics/catalog/storage`).

Every object is read at `https://storage.oceanmetrics.io/<key>` (the om-gazetteer Worker over R2). The S3 bucket is
frozen and then deleted, so nothing the pipeline runs reads it: every URL the pipeline forms comes from `store()`,
and every URL it reads out of a published file (a release table, a registry row, a side table) goes through
`on_storage()` first, which moves an old S3 URL onto the storage host and leaves any other host alone.

THIS FILE IS THE ONLY ONE THAT NAMES THE OLD HOSTS (`tests/test_no_s3.py` fails on any other): `LEGACY_HOSTS` is what
`on_storage()` recognises in rows written before the cutover. The pipeline WRITES no old host: restricted collections
(`atlas-restricted/<ULID>/<name>/`) name the storage host too (`store()`), and their review link is `share_link()`.

Standard library only: `publish.sh` reads `STORAGE` from here with the system python.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import quote

#: the public host: the om-gazetteer Worker over R2
STORAGE = "https://storage.oceanmetrics.io"

#: the hosts the bucket answered on before the freeze (path-style, virtual-hosted): rows written then still name
#: them, and `on_storage()` moves them. Never read, never written
LEGACY_HOSTS = (
  "https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public",
  "https://oceanmetrics.io-public.s3.amazonaws.com",
)

#: the app a review link opens in: `<ATLAS_APP>?collection=<url of collection.json>` (`share_link()`)
ATLAS_APP = "https://oceanmetrics.io/atlas/"

# a host ends at a path, a query, a fragment, a quote, a bracket, whitespace or the end, so a host that only begins
# with a storage host's name (`...oceanmetrics.io-public-x/`) is another host and stays
_END = r"(?=[/?#\"'\s)<>\]\\]|$)"
_LEGACY = re.compile("(?:" + "|".join(re.escape(h) for h in sorted(LEGACY_HOSTS, key=len, reverse=True)) + ")" + _END)


def store(key: str) -> str:
  """the URL of `key` (an object key or a prefix such as `marine-atlas/`) on the storage host; leading slashes are
  dropped, the key is used as given."""
  return f"{STORAGE}/{key.lstrip('/')}"


def on_storage(url: Any) -> Any:
  """`url` moved onto the storage host when it names an old S3 host, the path, query and fragment kept; a URL on any
  other host (titiler, file.marinesensitivity.org, a local path) and a value that is not a string are returned as
  they are. Idempotent."""
  return _LEGACY.sub(STORAGE, url) if isinstance(url, str) else url


def names_legacy(text: Any) -> bool:
  """True when `text` names an old S3 host."""
  return isinstance(text, str) and _LEGACY.search(text) is not None


def share_link(collection_key: str) -> str:
  """the review link of an unlisted collection, from the key of its `collection.json`
  (`atlas-restricted/<ULID>/<name>/collection.json`): the Atlas app with `?collection=` set to that file's URL on the
  storage host, percent-encoded. The unguessable ULID folder is the whole secret of the link (the storage Worker
  serves a file under it by its exact path without a key and never lists the folder), so the link is for the
  reviewers only: never in a commit, a log that is shared, or a public page."""
  if not collection_key.endswith(".json"):
    raise ValueError(f"not the key of a collection.json: {collection_key!r}")
  return f"{ATLAS_APP}?collection={quote(store(collection_key), safe='')}"
