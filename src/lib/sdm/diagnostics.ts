// What a model says about itself, from `sdm:` alone (stac-sdm 1.1): the predictors (`sdm:predictors`), the
// evaluation summary (`sdm:evaluation`), and the diagnostics attached as assets with role `diagnostic`: figures
// (any image, PDF or HTML page, its kind in `sdm:diagnostic`, a per-predictor one named by `sdm:predictor`) and
// at most one bundle of the numbers behind them (`sdm:diagnostic: "bundle"`, JSON; `./bundle.ts`).
//
// Each is read from the Item first and the Collection second (a model's diagnostics are usually the same for
// every Item of its collection), and a 1.0.0 document, which has none of them, answers "nothing": no panel.
// Pure lookups; hrefs are resolved against the document that lists the asset.
import { assetUrl } from "../catalog/load";
import type { StacAsset, StacCollection, StacItem } from "../catalog/types";

type Owner = StacItem | StacCollection;

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const finite = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** an `sdm:` field of the Item (its `properties`), else of the Collection (top level). */
export function sdmField(
  item: StacItem | null,
  collection: StacCollection | null,
  name: string,
): unknown {
  const own = item?.properties?.[name];
  return own !== undefined && own !== null ? own : collection?.[name];
}

// ---- predictors --------------------------------------------------------------------------------------

export type PredictorTemporal = "static" | "climatology" | "dynamic";

export interface Predictor {
  name: string;
  /** the name a viewer shows: `title`, else the name. */
  title: string;
  description?: string;
  unit?: string;
  temporal?: PredictorTemporal;
  depth?: number | string;
  importance?: { value: number; metric?: string };
  /** the key of an asset (of the Item, else the Collection) holding the surface. */
  asset?: string;
  /** a link to a file, or to a STAC Item or Collection, holding the surface (as written). */
  href?: string;
  variable?: string;
}

/** one `sdm:predictors` entry: a Predictor Object, or the 1.0.0 plain string (an object with only `name`). */
export function parsePredictor(raw: unknown): Predictor | null {
  if (typeof raw === "string") return raw.trim() ? { name: raw.trim(), title: raw.trim() } : null;
  if (!isRecord(raw)) return null;
  const name = str(raw.name);
  if (!name) return null;
  const temporal = str(raw.temporal);
  const imp = isRecord(raw.importance) ? finite(raw.importance.value) : undefined;
  const metric = isRecord(raw.importance) ? str(raw.importance.metric) : undefined;
  const depth = finite(raw.depth) ?? str(raw.depth);
  const description = str(raw.description);
  const unit = str(raw.unit);
  const asset = str(raw.asset);
  const href = str(raw.href);
  const variable = str(raw.variable);
  return {
    name,
    title: str(raw.title) ?? name,
    ...(description ? { description } : {}),
    ...(unit ? { unit } : {}),
    ...(temporal === "static" || temporal === "climatology" || temporal === "dynamic"
      ? { temporal }
      : {}),
    ...(depth !== undefined ? { depth } : {}),
    ...(imp !== undefined ? { importance: { value: imp, ...(metric ? { metric } : {}) } } : {}),
    ...(asset ? { asset } : {}),
    ...(href ? { href } : {}),
    ...(variable ? { variable } : {}),
  };
}

/** the model's predictors (Item, else Collection), in their own order; a repeated name keeps its first. */
export function predictorsOf(
  item: StacItem | null,
  collection: StacCollection | null,
): Predictor[] {
  const raw = sdmField(item, collection, "sdm:predictors");
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Predictor[] = [];
  for (const r of raw) {
    const p = parsePredictor(r);
    if (!p || seen.has(p.name)) continue;
    seen.add(p.name);
    out.push(p);
  }
  return out;
}

// ---- evaluation --------------------------------------------------------------------------------------

export interface EvaluationMetric {
  name: string;
  value: number;
  partition?: string;
  threshold?: number;
}

export interface Evaluation {
  metrics: EvaluationMetric[];
  notes: string | null;
}

/** the metrics of an `sdm:evaluation.metrics` list (or a bundle's `evaluation.metrics`); a malformed one is dropped. */
export function parseMetrics(raw: unknown): EvaluationMetric[] {
  if (!Array.isArray(raw)) return [];
  const out: EvaluationMetric[] = [];
  for (const m of raw) {
    if (!isRecord(m)) continue;
    const name = str(m.name);
    const value = finite(m.value);
    if (!name || value === undefined) continue;
    const partition = str(m.partition);
    const threshold = finite(m.threshold);
    out.push({
      name,
      value,
      ...(partition ? { partition } : {}),
      ...(threshold !== undefined ? { threshold } : {}),
    });
  }
  return out;
}

/** `sdm:evaluation` (Item, else Collection), or null when there is neither a metric nor a note. */
export function evaluationOf(
  item: StacItem | null,
  collection: StacCollection | null,
): Evaluation | null {
  const raw = sdmField(item, collection, "sdm:evaluation");
  if (!isRecord(raw)) return null;
  const metrics = parseMetrics(raw.metrics);
  const notes = str(raw.notes) ?? null;
  return metrics.length > 0 || notes ? { metrics, notes } : null;
}

/** the recommended metric names as a viewer writes them; any other name is shown as written. */
const METRIC_LABELS: Readonly<Record<string, string>> = {
  auc: "AUC",
  tss: "TSS",
  boyce: "Boyce index",
  kappa: "Kappa",
  sensitivity: "Sensitivity",
  specificity: "Specificity",
  rmse: "RMSE",
  deviance_explained: "Deviance explained",
};
const PARTITION_LABELS: Readonly<Record<string, string>> = {
  train: "Training",
  validation: "Validation",
  test: "Test",
  cv: "Cross-validation",
};
export const metricLabel = (name: string): string => METRIC_LABELS[name.toLowerCase()] ?? name;
export const partitionLabel = (p: string | undefined): string =>
  p ? (PARTITION_LABELS[p.toLowerCase()] ?? p) : "Not stated";

// ---- the diagnostic assets ---------------------------------------------------------------------------

/** the kind of a bundle of diagnostics as data. */
export const BUNDLE_KIND = "bundle";

/** the recommended `sdm:diagnostic` kinds, in the order a gallery lists them, with their headings. The
 * vocabulary is open: any other kind follows, headed by its own name. */
export const DIAGNOSTIC_KINDS: readonly { kind: string; label: string }[] = [
  { kind: "response_curve", label: "Response curves" },
  { kind: "variable_importance", label: "Variable importance" },
  { kind: "roc", label: "ROC curve" },
  { kind: "precision_recall", label: "Precision and recall" },
  { kind: "calibration", label: "Calibration" },
  { kind: "residuals", label: "Residuals" },
  { kind: "spatial_cv", label: "Spatial cross-validation" },
];

export interface DiagnosticFigure {
  /** the asset key. */
  key: string;
  kind: string;
  /** the asset's title, else its key. */
  title: string;
  description?: string;
  /** the absolute URL. */
  url: string;
  /** the media type, as written. */
  type: string | null;
  /** how a gallery shows it: inline (`image/png`, `image/svg+xml`, ...) or as a link (PDF, HTML, anything else). */
  display: "image" | "link";
  /** `sdm:predictor`: the predictor a per-predictor figure belongs to. */
  predictor?: string;
}

export interface DiagnosticGroup {
  kind: string;
  label: string;
  figures: DiagnosticFigure[];
}

export interface DiagnosticAssets {
  /** the figures, grouped by kind: the recommended kinds first in their order, then any other by name. */
  groups: DiagnosticGroup[];
  /** the bundle's absolute URL (the first `bundle` asset), or null. */
  bundleUrl: string | null;
}

const prettify = (s: string): string => {
  const t = s.replace(/[_-]+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : s;
};

function diagnosticEntries(owner: Owner | null): { key: string; asset: StacAsset; url: string }[] {
  if (!owner) return [];
  const out: { key: string; asset: StacAsset; url: string }[] = [];
  for (const [key, asset] of Object.entries(owner.assets ?? {})) {
    if (!Array.isArray(asset.roles) || !asset.roles.includes("diagnostic")) continue;
    const url = assetUrl(owner, asset);
    if (url) out.push({ key, asset, url });
  }
  return out;
}

/**
 * The diagnostics attached to the Item, then those of the Collection whose key the Item does not also use. A
 * figure with no `sdm:diagnostic` is grouped as `other`; within a group, per-predictor figures follow
 * `predictorOrder` (the order of `sdm:predictors`), the rest keep their asset order.
 */
export function diagnosticAssetsOf(
  item: StacItem | null,
  collection: StacCollection | null,
  predictorOrder: readonly string[] = [],
): DiagnosticAssets {
  const own = diagnosticEntries(item);
  const taken = new Set(own.map((e) => e.key));
  const entries = [...own, ...diagnosticEntries(collection).filter((e) => !taken.has(e.key))];
  let bundleUrl: string | null = null;
  const byKind = new Map<string, DiagnosticFigure[]>();
  for (const { key, asset, url } of entries) {
    const kind = str(asset["sdm:diagnostic"]) ?? "other";
    if (kind === BUNDLE_KIND) {
      bundleUrl ??= url;
      continue;
    }
    const type = str(asset.type) ?? null;
    const predictor = str(asset["sdm:predictor"]);
    const description = str(asset.description);
    const list = byKind.get(kind) ?? [];
    list.push({
      key,
      kind,
      title: str(asset.title) ?? key,
      ...(description ? { description } : {}),
      url,
      type,
      display: type !== null && /^image\//i.test(type) ? "image" : "link",
      ...(predictor ? { predictor } : {}),
    });
    byKind.set(kind, list);
  }
  const rank = (f: DiagnosticFigure): number => {
    const i = f.predictor ? predictorOrder.indexOf(f.predictor) : -1;
    return i < 0 ? predictorOrder.length : i;
  };
  const known = DIAGNOSTIC_KINDS.map((k) => k.kind);
  const kinds = [
    ...known.filter((k) => byKind.has(k)),
    ...[...byKind.keys()].filter((k) => !known.includes(k)).sort(),
  ];
  const groups = kinds.map((kind) => {
    const figures = byKind.get(kind)!;
    return {
      kind,
      label: DIAGNOSTIC_KINDS.find((k) => k.kind === kind)?.label ?? prettify(kind),
      // a stable sort: figures of the same rank keep their asset order
      figures: figures
        .map((f, i) => ({ f, i }))
        .sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i)
        .map((x) => x.f),
    };
  });
  return { groups, bundleUrl };
}

/** true when the Item or its Collection carries anything the diagnostics panel shows: the trigger of the panel
 * (a data shape, never a hint or a collection id). */
export function hasDiagnostics(item: StacItem | null, collection: StacCollection | null): boolean {
  if (predictorsOf(item, collection).length > 0) return true;
  if (evaluationOf(item, collection)) return true;
  const d = diagnosticAssetsOf(item, collection);
  return d.groups.length > 0 || d.bundleUrl !== null;
}

/** true when the Item or its Collection carries a list of expert reviews (`sdm:reviews`) or of limiting areas
 * (`sdm:areas`): the trigger of the lazy chunk that shows them (`lens/collection/diagnostics/ModelContext.svelte`;
 * the rules are `./reviews.ts` and `./areas.ts`, which only that chunk loads). A cheap look at the shape: a list
 * whose every entry turns out to be malformed loads the chunk, which then draws nothing. */
export function hasModelContext(item: StacItem | null, collection: StacCollection | null): boolean {
  return ["sdm:reviews", "sdm:areas"].some((name) => {
    const v = sdmField(item, collection, name);
    return Array.isArray(v) && v.length > 0;
  });
}
