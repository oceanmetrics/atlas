import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// regression `legend-chip-every-lens` (2026-12-22): the phone shows a lens's legend in LegendChip's dialog, and each
// lens's legend is positioned absolutely for the desktop map. the dialog resets that for every lens; it missed the
// Collections lens (the default), whose dialog was empty.
const chip = readFileSync("src/lib/ui/LegendChip.svelte", "utf8");
const legends = readdirSync("src/lens").flatMap((lens) =>
  readdirSync(`src/lens/${lens}`)
    .filter((f) => /Legend\.svelte$/.test(f))
    .map((f) => `src/lens/${lens}/${f}`),
);

describe("the phone's legend dialog (LegendChip.svelte)", () => {
  it("finds the three lens legends", () => {
    expect(legends.sort()).toEqual([
      "src/lens/collection/CollectionLegend.svelte",
      "src/lens/scores/ScoresLegend.svelte",
      "src/lens/species/SpeciesLegend.svelte",
    ]);
  });
  it.each(legends)("puts %s back in the dialog's flow", (file) => {
    const css = readFileSync(file, "utf8");
    const root = /\n {2}\.([a-z-]+-legend) \{\n {4}position: absolute;/.exec(css)?.[1];
    expect(root, `${file}: its root rule`).toBeTruthy();
    expect(chip).toContain(`.legend-modal-body :global(.${root})`);
  });
});
