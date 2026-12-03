// The S3 freeze: nothing the app, its build scripts or its workflows run names the retired S3 bucket. Every bucket
// url is formed on the storage host (src/lib/catalog/storage.ts over @oceanmetrics/catalog/storage, which holds the
// two S3 addresses as the `from` hosts of onStorage(): release tables and registry rows written before the freeze
// still carry them and are moved at read). Scanned: the tracked files of src/, scripts/, instances/, public/, the
// workflows and the root html and configs. Not scanned: tests/, e2e/ (hermetic fixtures that mock old urls), spikes/,
// docs and the changelog (not executed); pipeline/ has its own guard (pipeline/tests/test_no_s3.py).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const AWS = ["amazon", "aws"].join("");
const BUCKET = ["oceanmetrics.io", "public"].join("-");
const S3_RE = new RegExp(
  `s3[.-](?:[a-z0-9-]+\\.)?${AWS}\\.com|\\bs3://|\\baws\\s+s3(?:api)?\\b|${BUCKET.replaceAll(".", "\\.")}`,
  "i",
);

const SCANNED = /^(src|scripts|instances|public|\.github)\/|^[^/]+\.(html|ts|js|mjs|cjs|json)$/;
const TEXT = /\.(ts|js|mjs|cjs|svelte|json|html|css|ya?ml|sh|sql|txt|svg|webmanifest)$/;
const NOT_CODE = /^package-lock\.json$/;

/** files that may name S3 although they run: path -> [a pattern an allowed line matches, why]. Empty: the two S3
 * addresses live in the @oceanmetrics/catalog package, not in this repository. */
const ALLOW: Record<string, [RegExp, string]> = {};

function findS3(files: string[], read: (f: string) => string, allow = ALLOW): string[] {
  const hits: string[] = [];
  for (const f of files) {
    if (!SCANNED.test(f) || !TEXT.test(f) || NOT_CODE.test(f)) continue;
    read(f)
      .split("\n")
      .forEach((line, i) => {
        if (S3_RE.test(line) && !allow[f]?.[0].test(line))
          hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
  }
  return hits;
}

describe("no executed code names the S3 host or the bucket", () => {
  const s3 = `https://s3.us-east-1.${AWS}.com/${BUCKET}`;

  it("the pattern: every form of the bucket address, s3:// and the aws cli; not the storage host", () => {
    for (const s of [
      `${s3}/atlas/`,
      `https://${BUCKET}.s3.${AWS}.com/a`,
      "s3" + "://b/k",
      "aws s3 ls",
      BUCKET,
    ])
      expect(S3_RE.test(s), s).toBe(true);
    for (const s of [
      "https://storage.oceanmetrics.io/atlas/catalog.json",
      "oceanmetrics-io-public-enam",
      "css3",
    ])
      expect(S3_RE.test(s), s).toBe(false);
  });

  it("the scan finds a reader in a scanned folder and skips tests, e2e and docs", () => {
    const files = [
      "src/lib/x.ts",
      "instances/a/instance.json",
      "tests/x.test.ts",
      "e2e/hermetic.ts",
      "README.md",
    ];
    expect(findS3(files, () => `const a = 1;\nfetch("${s3}/atlas/catalog.json");`)).toEqual([
      `src/lib/x.ts:2: fetch("${s3}/atlas/catalog.json");`,
      `instances/a/instance.json:2: fetch("${s3}/atlas/catalog.json");`,
    ]);
    expect(findS3(["src/a.ts"], () => `x("${s3}")`, { "src/a.ts": [/^x\(/, "why"] })).toEqual([]);
  });

  it("the tracked files of the app, its scripts, instances, public files and workflows", () => {
    const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
    expect(files.filter((f) => SCANNED.test(f)).length).toBeGreaterThan(200);
    expect(findS3(files, (f) => readFileSync(join(ROOT, f), "utf8"))).toEqual([]);
    for (const [, why] of Object.values(ALLOW)) expect(why.length).toBeGreaterThan(20);
  });
});
