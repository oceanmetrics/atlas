// the environmental layer's pickers (0.22.0, src/lib/datalayer/picker.ts): the choices grouped by dataset as
// `layerChoices` gives them, filtered and stepped by the place picker's rules (`@oceanmetrics/places-ui`)
import { describe, expect, it } from "vitest";
import {
  filterPick,
  PICK_ACTION,
  pickGroups,
  pickOrder,
  stepPick,
} from "../../src/lib/datalayer/picker";

// as `layerChoices` gives them: none, then each dataset's variables under its title
const CHOICES = [
  { value: "", label: "None" },
  {
    value: "grid:erdMH1chla8day:chlorophyll",
    label: "Chlorophyll-a concentration",
    group: "Chlorophyll-a, Aqua MODIS — 8-day",
    code: "erdMH1chla8day:chlorophyll",
  },
  {
    value: "grid:jplMURSST41:analysed_sst",
    label: "Analysed sea surface temperature",
    group: "JPL MUR SST v4.1 — daily",
    code: "jplMURSST41:analysed_sst",
  },
  {
    value: "grid:jplMURSST41:sea_ice_fraction",
    label: "Sea ice area fraction",
    group: "JPL MUR SST v4.1 — daily",
    code: "jplMURSST41:sea_ice_fraction",
  },
  {
    value: "cmems:cmems_obs-oc_glo_bgc-plankton_my_l4-multi-4km_P1M:CHL",
    label: "Mass concentration of chlorophyll a",
    group: "Copernicus Marine — ocean colour",
    code: "CHL",
  },
];
const GROUPS = pickGroups(CHOICES);
const values = (gs: ReturnType<typeof filterPick>) =>
  gs.flatMap((g) => g.choices.map((c) => c.value));

describe("pickGroups", () => {
  it("one group per dataset in the order they come, none under no heading", () => {
    expect(GROUPS.map((g) => [g.label, g.choices.length])).toEqual([
      ["", 1],
      ["Chlorophyll-a, Aqua MODIS — 8-day", 1],
      ["JPL MUR SST v4.1 — daily", 2],
      ["Copernicus Marine — ocean colour", 1],
    ]);
  });
});

describe("filterPick", () => {
  it('"chlor" keeps the chlorophyll layers, by their words or their code, and drops the empty groups', () => {
    const left = filterPick(GROUPS, "chlor");
    expect(values(left)).toEqual([
      "grid:erdMH1chla8day:chlorophyll",
      "cmems:cmems_obs-oc_glo_bgc-plankton_my_l4-multi-4km_P1M:CHL",
    ]);
    expect(left.map((g) => g.label)).toEqual([
      "Chlorophyll-a, Aqua MODIS — 8-day",
      "Copernicus Marine — ocean colour",
    ]);
  });
  it("every word must match, in the words, the code or the dataset's heading; case is ignored", () => {
    expect(values(filterPick(GROUPS, "MUR ice"))).toEqual(["grid:jplMURSST41:sea_ice_fraction"]);
    expect(values(filterPick(GROUPS, "analysed_sst"))).toEqual(["grid:jplMURSST41:analysed_sst"]);
  });
  it("an empty filter keeps everything; a filter nothing matches leaves no group", () => {
    expect(values(filterPick(GROUPS, " "))).toEqual(CHOICES.map((c) => c.value));
    expect(filterPick(GROUPS, "salinity")).toEqual([]);
  });
});

describe("pickOrder and stepPick (the keyboard)", () => {
  const order = pickOrder(filterPick(GROUPS, "chlor"), true);
  it("the order is the list's, then the action", () => {
    expect(order).toEqual([
      "grid:erdMH1chla8day:chlorophyll",
      "cmems:cmems_obs-oc_glo_bgc-plankton_my_l4-multi-4km_P1M:CHL",
      PICK_ACTION,
    ]);
    expect(pickOrder(GROUPS, false)).not.toContain(PICK_ACTION);
  });
  it("ArrowDown and ArrowUp move one entry and stop at the ends", () => {
    expect(stepPick(order, order[0], "ArrowDown")).toBe(order[1]);
    expect(stepPick(order, order[1], "ArrowDown")).toBe(PICK_ACTION);
    expect(stepPick(order, PICK_ACTION, "ArrowDown")).toBe(PICK_ACTION);
    expect(stepPick(order, order[1], "ArrowUp")).toBe(order[0]);
    expect(stepPick(order, order[0], "ArrowUp")).toBe(order[0]);
  });
  it("from an entry the filter left out, the first; other keys (Home, End, letters) stay in the field", () => {
    expect(stepPick(order, "grid:jplMURSST41:analysed_sst", "ArrowDown")).toBe(order[0]);
    for (const k of ["Home", "End", "a", "Enter"]) expect(stepPick(order, order[0], k)).toBeNull();
  });
});
