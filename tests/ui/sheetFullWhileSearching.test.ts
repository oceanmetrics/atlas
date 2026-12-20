// ATL-08 (audit ATL-09): on a phone the Places search showed about one hit in the half-height sheet. While the field has
// focus or text, its section carries `data-sheet-full`; the sheet then stands full height and the footer steps aside.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(`../../src/${rel}`, import.meta.url), "utf8");

describe("the phone sheet stands full height while a search is in use", () => {
  it("Sheet.svelte: a body holding [data-sheet-full] gets the full detent's height", () => {
    const sheet = read("lib/ui/Sheet.svelte");
    expect(sheet).toMatch(
      /\.sheet\.detent-full,\s*\.sheet:has\(\.sheet-body :global\(\[data-sheet-full\]\)\)\s*\{/,
    );
  });
  it("Places.svelte: the search section is marked while focused or holding text, and the footer hides on a phone", () => {
    const places = read("places/Places.svelte");
    expect(places).toMatch(/data-sheet-full=\{searchActive \|\| search\.query \? "" : undefined\}/);
    expect(places).toMatch(
      /@media \(max-width: 899px\)\s*\{\s*\.places:has\(\[data-sheet-full\]\) \.places-footer\s*\{\s*display: none;/,
    );
  });
});
