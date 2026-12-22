// "Add a layer from a URL" (0.20.0): the readers of `@oceanmetrics/map/layers` bound to the engine's ERDDAP reads (the
// patient fetch, JSONP for a server without CORS), as the places site binds them (its web/src/lib/map/urlLayer.ts). a lazy
// chunk: the data layer section loads it when its form opens or the link names a source (`src=`), the slot when it draws
// a grid read from a URL. no DuckDB here (the engine's slice is gridSource.ts).
import { jsonpFetch, patientFetch, readErddapDataset } from "@oceanmetrics/engine";
import {
  erddapReader,
  LAYER_RULES,
  loadUrlLayer,
  readingLine,
  readPaste,
  type Pasted,
  type UrlLayer,
} from "@oceanmetrics/map/layers";

const reader = erddapReader({ readErddapDataset, jsonpFetch, patientFetch });

/** an ERDDAP dataset read from its own server (once a page) */
export const loadUrl = (base: string, id: string): Promise<UrlLayer> =>
  loadUrlLayer(base, id, LAYER_RULES, reader);

/** read a pasted address: an ERDDAP griddap dataset or a Copernicus Marine product; rejects with a sentence */
export const read = (text: string): Promise<Pasted> =>
  readPaste(text, LAYER_RULES, () => import("@oceanmetrics/map/cmems"), reader);

/** what the form says while it reads a pasted address (null: nothing particular) */
export const reading = (text: string): string | null => readingLine(text, LAYER_RULES);

export {
  atLevel,
  depthChoices,
  LAYER_URL_HINT,
  levelChoices,
  levelValue,
  urlChoices,
  urlNote,
} from "@oceanmetrics/map/layers";
export type { Pasted, UrlLayer };
