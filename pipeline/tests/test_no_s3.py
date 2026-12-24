"""no executed pipeline code names the S3 host or the bucket: the package, build.py, publish.sh, scripts/ and the
project file are scanned line by line. tests, fixtures, the README and docs are not executed and are not scanned.
ALLOW lists the only lines that may, each with its reason."""

import re
from pathlib import Path

PIPE = Path(__file__).resolve().parent.parent

_AWS = "amazon" + "aws"
_BUCKET = "oceanmetrics.io" + "-public"
S3_RE = re.compile(rf"s3[.-](?:[a-z0-9-]+\.)?{_AWS}\.com|\bs3://|\baws\s+s3(?:api)?\b|{re.escape(_BUCKET)}", re.I)

#: path (relative to pipeline/) -> (a regex a line must match to be allowed, why)
ALLOW = {
  "atlas_pipeline/storage.py": (
    rf'^  "https://(s3\.us-east-1\.{_AWS}\.com/{re.escape(_BUCKET)}|{re.escape(_BUCKET)}\.s3\.{_AWS}\.com)",$'
    rf"|^# with a storage host's name \(`\.\.\.{re.escape(_BUCKET)}-x/`\)",
    "LEGACY_HOSTS: the two addresses rows written before the freeze still carry, the FROM side of on_storage(); "
    "never read. (RESTRICTED_HOST reuses the first: the one address still written, see storage.py)"),
  "atlas_pipeline/thumbs.py": (
    rf'^NE_URL\s+= "https://naturalearth\.s3\.{_AWS}\.com/',
    "Natural Earth's own public bucket (the land polygons of a thumbnail): a third party's host, not the Ocean "
    "Metrics bucket, and not going away"),
}


def executed_files(pipe: Path = PIPE) -> list[Path]:
  files = list((pipe / "atlas_pipeline").rglob("*.py")) + list((pipe / "scripts").rglob("*.py"))
  files += [p for p in pipe.iterdir() if p.is_file() and p.suffix in {".py", ".sh", ".toml"}]
  return sorted(p for p in files if "__pycache__" not in p.parts)


def find_s3(pipe: Path, files: list[Path], allow: dict = ALLOW) -> list[str]:
  hits = []
  for p in files:
    rel = p.relative_to(pipe).as_posix()
    ok = re.compile(allow[rel][0]) if rel in allow else None
    for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
      if S3_RE.search(line) and not (ok and ok.search(line)):
        hits.append(f"{rel}:{i}: {line.strip()[:120]}")
  return hits


def test_the_pattern_matches_every_form_of_the_bucket_address_and_the_aws_cli():
  for s in (f"https://s3.us-east-1.{_AWS}.com/{_BUCKET}/a", f"https://{_BUCKET}.s3.{_AWS}.com/a", "s3" + "://b/k",
            "aws s3 ls x", "aws  s3api head-object", f"bucket={_BUCKET}"):
    assert S3_RE.search(s), s
  for s in ("https://storage.oceanmetrics.io/atlas/catalog.json", "oceanmetrics-io-public-enam", "the laws s3x", "css3://"):
    assert not S3_RE.search(s), s


def test_the_scan_finds_a_reader_and_allows_only_the_matching_lines(tmp_path):
  (tmp_path / "atlas_pipeline").mkdir()
  f = tmp_path / "atlas_pipeline" / "storage.py"
  f.write_text(f'  "https://s3.us-east-1.{_AWS}.com/{_BUCKET}",\nBASE = "https://s3.us-east-1.{_AWS}.com/{_BUCKET}/atlas/"\n')
  g = tmp_path / "atlas_pipeline" / "reader.py"
  g.write_text(f'  "https://s3.us-east-1.{_AWS}.com/{_BUCKET}",\n')
  assert find_s3(tmp_path, [f, g]) == [
    f'atlas_pipeline/storage.py:2: BASE = "https://s3.us-east-1.{_AWS}.com/{_BUCKET}/atlas/"',
    f'atlas_pipeline/reader.py:1: "https://s3.us-east-1.{_AWS}.com/{_BUCKET}",']


def test_no_executed_pipeline_code_names_the_s3_host_or_bucket():
  files = executed_files()
  names = {p.relative_to(PIPE).as_posix() for p in files}
  assert {"atlas_pipeline/storage.py", "atlas_pipeline/cog3857.py", "publish.sh", "build.py", "pyproject.toml"} <= names
  assert find_s3(PIPE, files) == []


def test_every_allowed_file_still_needs_its_entry_and_has_a_reason():
  for rel, (pattern, why) in ALLOW.items():
    assert len(why) > 40
    lines = (PIPE / rel).read_text().splitlines()
    assert any(S3_RE.search(l) and re.search(pattern, l) for l in lines), f"{rel}: nothing matches, drop it from ALLOW"
