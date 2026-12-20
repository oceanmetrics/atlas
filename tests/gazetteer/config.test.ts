import { describe, expect, it } from "vitest";
import {
  GAZETTEER_BUCKET_BASE,
  GAZETTEER_ROOT,
  GENERIC_ATTRIBUTION,
  PLACES_ATTRIBUTION,
  authorityOf,
  fallbackAttribution,
  gazetteerDataBase,
  joinCredits,
  layersManifestUrl,
  PLACES_SLUG,
  PLACES_SOURCE_LAYER,
  placePageUrl,
  placesTilesUrl,
  toDataUrl,
} from "../../src/lib/gazetteer/config";
import { SANCTUARIES_COLL } from "@oceanmetrics/places/alias";

describe("bases", () => {
  it("the published root is storage.oceanmetrics.io/gazetteer/", () => {
    expect(GAZETTEER_ROOT).toBe("https://storage.oceanmetrics.io/gazetteer/");
  });
  it("data is read from the bucket (the canonical host 302s the Range preflight), same tree", () => {
    expect(gazetteerDataBase()).toBe(GAZETTEER_BUCKET_BASE);
    expect(placesTilesUrl()).toBe(`${GAZETTEER_BUCKET_BASE}noaa_sanctuaries/places.pmtiles`);
    expect(layersManifestUrl()).toBe(`${GAZETTEER_BUCKET_BASE}index/layers.json`);
  });
  it("an override gets a trailing slash", () => {
    expect(gazetteerDataBase("https://staging.example/gaz")).toBe("https://staging.example/gaz/");
  });
  it("toDataUrl re-bases only URLs under the canonical root", () => {
    expect(toDataUrl(`${GAZETTEER_ROOT}boem/places.pmtiles`)).toBe(
      `${GAZETTEER_BUCKET_BASE}boem/places.pmtiles`,
    );
    expect(toDataUrl("https://elsewhere.example/x.pmtiles")).toBe(
      "https://elsewhere.example/x.pmtiles",
    );
  });
});

describe("credits", () => {
  it("authorityOf reads the prefix before the first colon", () => {
    expect(authorityOf("BOEM:OCS-P 0562")).toBe("BOEM");
    expect(authorityOf("NMS:CINMS")).toBe("NMS");
  });
  it("built-in credit: the sanctuary collection's for ONMS (and a legacy NMS) ids, generic otherwise", () => {
    for (const id of ["ONMS:CINMS", "NMS:CINMS"]) {
      expect(fallbackAttribution(id)).toBe(PLACES_ATTRIBUTION);
    }
    // the legacy `places` collection held Marine Regions and ProtectedSeas places until its 2.0.0; no longer
    for (const id of ["MRGID:8439", "PSGID:939", "BOEM:OCS-P 0562"]) {
      expect(fallbackAttribution(id)).toBe(GENERIC_ATTRIBUTION);
    }
  });
  it("joinCredits dedupes, keeps order, says 'Processed by Ocean Metrics.' once at the end", () => {
    expect(
      joinCredits([
        "BOEM, via MarineCadastre. Processed by Ocean Metrics.",
        "NOAA AOA program. Processed by Ocean Metrics.",
        "BOEM, via MarineCadastre. Processed by Ocean Metrics.",
        "",
        undefined,
      ]),
    ).toBe("BOEM, via MarineCadastre; NOAA AOA program. Processed by Ocean Metrics.");
  });
  it("joinCredits: nothing in, nothing out; a credit without the suffix gets none", () => {
    expect(joinCredits([])).toBe("");
    expect(joinCredits(["Someone."])).toBe("Someone.");
    expect(joinCredits(["Processed by Ocean Metrics."])).toBe("Processed by Ocean Metrics.");
  });
});

describe("the built-in collection is the one sanctuary collection (noaa_sanctuaries, ONMS:<CODE>)", () => {
  it("is the alias package's canonical slug, its tiles in `<slug>/places.pmtiles`, layer named by the slug", () => {
    expect(PLACES_SLUG).toBe(SANCTUARIES_COLL);
    expect(PLACES_SOURCE_LAYER).toBe("noaa_sanctuaries");
    expect(placesTilesUrl("https://b.example/g/")).toBe(
      "https://b.example/g/noaa_sanctuaries/places.pmtiles",
    );
  });
});

describe("PLC-10: a place's page in the Places app", () => {
  it("is <site>p/<id>/, the id escaped as Places writes it (`:` kept)", () => {
    expect(placePageUrl("ONMS:FKNMS", "https://oceanmetrics.io/places/")).toBe(
      "https://oceanmetrics.io/places/p/ONMS:FKNMS/",
    );
    expect(placePageUrl("BOEM:OCS-P 0562", "https://oceanmetrics.io/places")).toBe(
      "https://oceanmetrics.io/places/p/BOEM:OCS-P%200562/",
    );
    expect(placePageUrl("MR:8439/a", "https://x.example/places/")).toBe(
      "https://x.example/places/p/MR:8439%2Fa/",
    );
  });
});
