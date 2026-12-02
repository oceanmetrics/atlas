// The diagnostics bundle (stac-sdm 1.1, `json-schema/diagnostics.json`): one JSON file with the numbers behind
// a model's diagnostic figures, so a viewer draws them itself: the response curve of each predictor (with its
// interval and the density of the training data), the importance of each predictor, and the evaluation curves.
//
// `parseBundle` is the reader the schema asks for: it makes the checks JSON Schema cannot (the arrays of one
// curve have equal length) and never throws. What cannot be used is left out and named in `warnings`; other
// keys of the file pass through unread. Pure.
import { parseMetrics, type EvaluationMetric } from "./diagnostics";

export interface ResponseCurve {
  predictor: string;
  unit?: string;
  /** `marginal`, `partial`, `ale` or `smooth`, when the bundle says. */
  type?: string;
  /** true when `x` holds category labels: drawn as points per category, never interpolated. */
  categorical: boolean;
  /** numbers in ascending order (a numeric curve), or the labels in file order (a categorical one). */
  x: (number | string)[];
  y: (number | null)[];
  lower?: (number | null)[];
  upper?: (number | null)[];
  /** the share of the training records at each x. */
  density?: (number | null)[];
}

export interface Importance {
  predictor: string;
  value: number;
  sd?: number;
  metric?: string;
}

export interface RocCurve {
  fpr: number[];
  tpr: number[];
  thresholds?: (number | null)[];
  auc?: number;
  partition?: string;
}

export interface DiagnosticsBundle {
  title?: string;
  description?: string;
  responseCurves: ResponseCurve[];
  /** in the bundle's order. */
  importance: Importance[];
  metrics: EvaluationMetric[];
  roc: RocCurve | null;
  /** what was left out and why, one sentence each. */
  warnings: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** an array of numbers and nulls of length `n`, or undefined (absent, not an array, another length, or holding
 * anything else). */
function nullable(v: unknown, n: number): (number | null)[] | undefined {
  if (!Array.isArray(v) || v.length !== n) return undefined;
  if (!v.every((x) => x === null || finite(x))) return undefined;
  return v as (number | null)[];
}

function parseCurve(raw: unknown, warnings: string[]): ResponseCurve | null {
  if (!isRecord(raw)) return null;
  const predictor = str(raw.predictor);
  if (!predictor) {
    warnings.push("A response curve names no predictor and was left out.");
    return null;
  }
  const xs = raw.x;
  if (!Array.isArray(xs) || xs.length === 0) {
    warnings.push(`The response curve of ${predictor} has no x values and was left out.`);
    return null;
  }
  const numeric = xs.every(finite);
  if (!numeric && !xs.every((x) => typeof x === "string" || finite(x))) {
    warnings.push(
      `The response curve of ${predictor} has x values that are neither numbers nor labels.`,
    );
    return null;
  }
  const y = nullable(raw.y, xs.length);
  if (!y) {
    warnings.push(
      `The response curve of ${predictor} has ${xs.length} x values but not as many y values, and was left out.`,
    );
    return null;
  }
  const optional: Partial<Record<"lower" | "upper" | "density", (number | null)[]>> = {};
  for (const k of ["lower", "upper", "density"] as const) {
    if (raw[k] === undefined) continue;
    const arr = nullable(raw[k], xs.length);
    if (arr) optional[k] = arr;
    else
      warnings.push(
        `The ${k} values of the ${predictor} response curve do not match its x values and are not drawn.`,
      );
  }
  // an interval needs both bounds
  if ((optional.lower === undefined) !== (optional.upper === undefined)) {
    delete optional.lower;
    delete optional.upper;
    warnings.push(
      `The ${predictor} response curve gives only one bound of its interval, which is not drawn.`,
    );
  }
  // a numeric curve is read in ascending x (interpolation and the marker rely on it)
  const order = xs.map((_, i) => i);
  if (numeric) order.sort((a, b) => (xs[a] as number) - (xs[b] as number) || a - b);
  const pick = <T>(arr: readonly T[]): T[] => order.map((i) => arr[i]);
  const unit = str(raw.unit);
  const type = str(raw.type);
  return {
    predictor,
    ...(unit ? { unit } : {}),
    ...(type ? { type } : {}),
    categorical: !numeric,
    x: numeric ? pick(xs as number[]) : (xs as (number | string)[]).map(String),
    y: pick(y),
    ...(optional.lower ? { lower: pick(optional.lower) } : {}),
    ...(optional.upper ? { upper: pick(optional.upper) } : {}),
    ...(optional.density ? { density: pick(optional.density) } : {}),
  };
}

function parseRoc(raw: unknown, warnings: string[]): RocCurve | null {
  if (raw === undefined || raw === null) return null;
  const numbers = (v: unknown): number[] | null =>
    Array.isArray(v) && v.length > 0 && v.every(finite) ? (v as number[]) : null;
  const fpr = isRecord(raw) ? numbers(raw.fpr) : null;
  const tpr = isRecord(raw) ? numbers(raw.tpr) : null;
  if (!isRecord(raw) || !fpr || !tpr || fpr.length !== tpr.length) {
    warnings.push(
      "The ROC curve's false and true positive rates do not match, so it is not drawn.",
    );
    return null;
  }
  const thresholds = nullable(raw.thresholds, fpr.length);
  const partition = str(raw.partition);
  return {
    fpr,
    tpr,
    ...(thresholds ? { thresholds } : {}),
    ...(finite(raw.auc) ? { auc: raw.auc } : {}),
    ...(partition ? { partition } : {}),
  };
}

/**
 * A fetched bundle as the panel draws it, or null when the document is not a bundle at all (not an object, or
 * none of `response_curves`, `variable_importance`, `evaluation`). A response curve repeated for one predictor
 * keeps its first.
 */
export function parseBundle(raw: unknown): DiagnosticsBundle | null {
  if (!isRecord(raw)) return null;
  const has = ["response_curves", "variable_importance", "evaluation"].some(
    (k) => raw[k] !== undefined,
  );
  if (!has) return null;
  const warnings: string[] = [];
  const responseCurves: ResponseCurve[] = [];
  for (const c of Array.isArray(raw.response_curves) ? raw.response_curves : []) {
    const curve = parseCurve(c, warnings);
    if (curve && !responseCurves.some((x) => x.predictor === curve.predictor))
      responseCurves.push(curve);
  }
  const importance: Importance[] = [];
  for (const r of Array.isArray(raw.variable_importance) ? raw.variable_importance : []) {
    if (!isRecord(r)) continue;
    const predictor = str(r.predictor);
    if (!predictor || !finite(r.value)) {
      warnings.push("A variable importance entry has no predictor or no value and was left out.");
      continue;
    }
    const metric = str(r.metric);
    importance.push({
      predictor,
      value: r.value,
      ...(finite(r.sd) && r.sd >= 0 ? { sd: r.sd } : {}),
      ...(metric ? { metric } : {}),
    });
  }
  const evaluation = isRecord(raw.evaluation) ? raw.evaluation : {};
  const title = str(raw.title);
  const description = str(raw.description);
  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    responseCurves,
    importance,
    metrics: parseMetrics(evaluation.metrics),
    roc: parseRoc(evaluation.roc, warnings),
    warnings,
  };
}

/** the area under a ROC curve by the trapezoid rule over its points in ascending false positive rate (for a
 * bundle that gives the curve without `auc`). */
export function rocAuc(roc: Pick<RocCurve, "fpr" | "tpr">): number {
  const pts = roc.fpr
    .map((f, i) => [f, roc.tpr[i]] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let area = 0;
  for (let i = 1; i < pts.length; i++) {
    area += ((pts[i][0] - pts[i - 1][0]) * (pts[i][1] + pts[i - 1][1])) / 2;
  }
  return area;
}
