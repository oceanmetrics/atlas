// `?ovs=`: the boundaries' styles in the link (0.11.0, `lib/gazetteer/overlayStyleUrl.ts`). One test per rule.
import { describe, expect, it } from "vitest";
import {
  MAX_PLACE_COLORS,
  OV_RAMPS,
  cleanStyle,
  formatOvStyles,
  parseOvStyles,
} from "../../src/lib/gazetteer/overlayStyleUrl";
import { MAX_OVERLAYS } from "../../src/lib/gazetteer/overlayUrl";
import { formatSel, parseSel } from "../../src/lib/state/codec";

const loc = (search: string) => ({ search, hash: "" });

describe("?ovs= grammar", () => {
  it("absent key = every collection in its default style", () => {
    expect(parseOvStyles(null)).toBeUndefined();
    expect(formatOvStyles(undefined)).toBeNull();
    expect(formatOvStyles({})).toBeNull();
  });

  it("reads the two documented examples exactly", () => {
    expect(parseOvStyles("fx_other:c56b4e9,w3;fx_picker:rviridis,pd55e00FXP:GULF")).toEqual({
      fx_other: { color: "#56b4e9", width: 3 },
      fx_picker: { ramp: "viridis", places: { "FXP:GULF": "#d55e00" } },
    });
    expect(parseOvStyles("noaa_sanctuaries:f0,w2")).toEqual({
      noaa_sanctuaries: { width: 2, fill: 0 },
    });
  });

  it("writes entries sorted by slug and tokens in a fixed order (ramp or colour, width, fill, places by id)", () => {
    expect(
      formatOvStyles({
        zz: { places: { B: "#000000", A: "#ffffff" }, fill: 2, width: 3, color: "#ABCDEF" },
        aa: { ramp: "okabe" },
      }),
    ).toBe("aa:rokabe;zz:cabcdef,w3,f2,pffffffA,p000000B");
  });

  it("round-trips every ramp, both widths and both fills", () => {
    for (const ramp of OV_RAMPS) {
      for (const width of [2, 3] as const) {
        for (const fill of [0, 2] as const) {
          const styles = { x: { ramp, width, fill } };
          expect(parseOvStyles(formatOvStyles(styles))).toEqual(styles);
        }
      }
    }
  });

  it("a ramp wins over a colour: the colour is not written", () => {
    expect(formatOvStyles({ x: { ramp: "magma", color: "#112233" } })).toBe("x:rmagma");
    expect(parseOvStyles("x:c112233,rmagma")).toEqual({ x: { ramp: "magma" } });
  });

  it("defaults are never written: thin outline, faint fill, a style with nothing left", () => {
    expect(formatOvStyles({ x: { width: 1, fill: 1 } })).toBeNull();
    expect(parseOvStyles("x:w1,f1")).toBeUndefined();
  });

  it("escapes a place id's %, comma and semicolon, and reads them back", () => {
    const styles = { x: { places: { "a,b;c%d": "#010203" } } };
    const v = formatOvStyles(styles);
    expect(v).toBe("x:p010203a%2Cb%3Bc%25d");
    expect(parseOvStyles(v)).toEqual(styles);
  });

  it("an id needs no separator: the colour before it is always six digits (an id may start with hex)", () => {
    expect(parseOvStyles("x:pabcdefabc:1")).toEqual({ x: { places: { "abc:1": "#abcdef" } } });
  });

  it("v1 is the version an unprefixed value reads as; another version is ignored whole", () => {
    expect(parseOvStyles("v1;x:c010203")).toEqual({ x: { color: "#010203" } });
    expect(parseOvStyles("v2;x:c010203")).toBeUndefined();
  });

  it("malformed and unknown parts are dropped, never thrown on", () => {
    expect(parseOvStyles("")).toBeUndefined();
    expect(parseOvStyles(";;:;BAD SLUG:c010203;x")).toBeUndefined();
    expect(parseOvStyles("x:cXYZXYZ,rrainbow,w9,f7,p12,q1,c01020")).toBeUndefined();
    expect(parseOvStyles("x:zz,c010203,later")).toEqual({ x: { color: "#010203" } });
  });

  it("a slug named twice is read from its first entry; a place named twice keeps its first colour", () => {
    expect(parseOvStyles("x:c010203;x:c040506")).toEqual({ x: { color: "#010203" } });
    expect(parseOvStyles("x:p010203A,p040506A")).toEqual({ x: { places: { A: "#010203" } } });
  });

  it(`at most ${MAX_PLACE_COLORS} places a collection: later ones are dropped on read and on write`, () => {
    const many = Array.from({ length: MAX_PLACE_COLORS + 5 }, (_, i) => `p000000P${100 + i}`);
    const read = parseOvStyles(`x:${many.join(",")}`);
    expect(Object.keys(read?.x.places ?? {})).toHaveLength(MAX_PLACE_COLORS);
    expect(Object.keys(read?.x.places ?? {})[MAX_PLACE_COLORS - 1]).toBe(
      `P${100 + MAX_PLACE_COLORS - 1}`,
    );
    const places = Object.fromEntries(
      Array.from({ length: MAX_PLACE_COLORS + 5 }, (_, i) => [`P${100 + i}`, "#000000"]),
    );
    expect(formatOvStyles({ x: { places } })?.split(",")).toHaveLength(MAX_PLACE_COLORS);
  });

  it(`at most ${MAX_OVERLAYS} collections`, () => {
    const v = Array.from({ length: MAX_OVERLAYS + 3 }, (_, i) => `c${i}:w2`).join(";");
    expect(Object.keys(parseOvStyles(v) ?? {})).toHaveLength(MAX_OVERLAYS);
  });
});

describe("style helpers", () => {
  it("cleanStyle drops the defaults and returns null when nothing is left", () => {
    expect(cleanStyle({ width: 1, fill: 1, places: {} })).toBeNull();
    expect(cleanStyle({ color: "bogus", width: 2 })).toEqual({ width: 2 });
  });
});

describe("?ovs= in the link (codec): carried as written, read by the lazy grammar", () => {
  it("round-trips through parseSel / formatSel, after ovx, and the grammar reads what the codec carries", () => {
    const search =
      "?ov=fx_picker,fx_other&ovp=fx_picker:FXP:KEYS&ovs=fx_other:c56b4e9,w3;fx_picker:rviridis";
    const sel = parseSel(loc(search));
    expect(sel.ovStyle).toBe("fx_other:c56b4e9,w3;fx_picker:rviridis");
    expect(parseOvStyles(sel.ovStyle ?? null)).toEqual({
      fx_other: { color: "#56b4e9", width: 3 },
      fx_picker: { ramp: "viridis" },
    });
    expect(formatSel(sel).search).toBe(search);
  });
  it("a place id's escapes survive the link (%25, %2C, %3B as written)", () => {
    const v = formatOvStyles({ x: { places: { "a,b;c%d": "#010203" } } });
    const sel = parseSel(loc(`?${new URLSearchParams({ ovs: v ?? "" })}`));
    expect(parseOvStyles(sel.ovStyle ?? null)).toEqual({ x: { places: { "a,b;c%d": "#010203" } } });
    expect(parseSel(loc(formatSel(sel).search)).ovStyle).toBe(v);
  });
  it("an old link (no ovs) carries no style and writes none", () => {
    const sel = parseSel(loc("?ov=fx_picker,fx_other"));
    expect(sel.ovStyle).toBeUndefined();
    expect(formatSel(sel).search).toBe("?ov=fx_picker,fx_other");
  });
  it("a malformed ovs never throws: carried as written, drawn as the default (the grammar reads nothing)", () => {
    const sel = parseSel(loc("?ov=fx_picker&ovs=%25%25;fx_picker:qq"));
    expect(sel.ovStyle).toBe("%%;fx_picker:qq");
    expect(parseOvStyles(sel.ovStyle ?? null)).toBeUndefined();
  });
  it("an empty or over-long ovs is dropped", () => {
    expect(parseSel(loc("?ovs=")).ovStyle).toBeUndefined();
    expect(parseSel(loc(`?ovs=${"x".repeat(4001)}`)).ovStyle).toBeUndefined();
  });
  it("the Sel field `ovs` (the subsets) and the key `ovs` (the styles) do not mix", () => {
    const sel = parseSel(loc("?ovs=fx_picker:w2"));
    expect(sel.ovs).toBeUndefined();
    expect(sel.ovStyle).toBe("fx_picker:w2");
  });
});
