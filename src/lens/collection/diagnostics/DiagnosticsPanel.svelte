<script lang="ts" module>
  import { parseBundle, type DiagnosticsBundle } from "../../../lib/sdm/bundle";

  // a bundle is read once per url for the page (its Items usually share it)
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a plain cache of fetches, never read by a template
  const bundles = new Map<string, Promise<DiagnosticsBundle | null>>();
  function loadBundle(url: string): Promise<DiagnosticsBundle | null> {
    let hit = bundles.get(url);
    if (!hit) {
      hit = fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .then(parseBundle)
        .catch(() => null);
      bundles.set(url, hit);
    }
    return hit;
  }
</script>

<script lang="ts">
  // The model's diagnostics (stac-sdm 1.1), for an Item or collection that carries any: the evaluation metrics
  // (`sdm:evaluation`), the predictors (`sdm:predictors`) each with its response curve, the variable importance
  // and the ROC curve when a diagnostics bundle is attached (drawn here, from its numbers), and a gallery of the
  // figure assets with role `diagnostic`, grouped by `sdm:diagnostic`.
  //
  // PREDICTOR INSPECTION: with a clicked raster point, each predictor whose surface is a cloud-optimized GeoTIFF
  // this build can step (static, or a climatology at the Item's month or season) is read at that pixel with the
  // app's own COG point reader (one range read per file) and marked on its response curve. A predictor that
  // cannot be read keeps its curve and says why.
  //
  // A lazy chunk (`CollectionLens.svelte` imports it only when `hasDiagnostics`): none of this is on the static
  // path, and a collection without these fields never loads it. Every rule is in `lib/sdm/*`.
  import type { StacCollection, StacItem } from "../../../lib/catalog/types";
  import {
    diagnosticAssetsOf,
    evaluationOf,
    metricLabel,
    partitionLabel,
    predictorsOf,
    type Predictor,
  } from "../../../lib/sdm/diagnostics";
  import { rocAuc } from "../../../lib/sdm/bundle";
  import {
    markerOnCurve,
    predictorReadOf,
    predictorValue,
    type PredictorRead,
  } from "../../../lib/sdm/predictorRead";
  import { createCogValueSource } from "../../../lib/raster/cogPoint";
  import type { ValueSource } from "../../../lib/raster/point";
  import { unitLabel, wrapLon } from "../../../lib/raster/pointRead";
  import { plotBottom, plotLeft, plotRight, plotTop } from "../../../lib/ui/chartGeometry";
  import { importanceRows, rocGeometry } from "../../../lib/ui/curveGeometry";
  import { formatCollectionValue } from "../mapInputs";
  import ResponseCurveChart from "./ResponseCurveChart.svelte";

  interface Props {
    item: StacItem | null;
    collection: StacCollection | null;
    /** the clicked raster position; null for none (or a hex collection). */
    lngLat?: [number, number] | null;
    /** the pixel reader; injected only by a test. */
    valueSource?: ValueSource;
  }

  let { item, collection, lngLat = null, valueSource = createCogValueSource() }: Props = $props();

  const MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const fmt = formatCollectionValue;
  /** a unit as it reads beside a number: `degC` -> "°C", else the app's own rule (`km2` -> "km²"). */
  const unitText = (u: string | undefined): string => (u === "degC" ? "°C" : unitLabel(u ?? ""));
  const withUnit = (v: number, u: string | undefined): string => {
    const t = unitText(u);
    return t ? `${fmt(v)} ${t}` : fmt(v);
  };

  const predictors = $derived(predictorsOf(item, collection));
  const evaluation = $derived(evaluationOf(item, collection));
  const assets = $derived(
    diagnosticAssetsOf(
      item,
      collection,
      predictors.map((p) => p.name),
    ),
  );
  const titleOf = (name: string): string => predictors.find((p) => p.name === name)?.title ?? name;

  // ---- the bundle ----
  const bundleUrl = $derived(assets.bundleUrl);
  let bundle = $state.raw<{ url: string; value: DiagnosticsBundle | null } | null>(null);
  $effect(() => {
    const url = bundleUrl;
    if (!url) return;
    let cancelled = false;
    void loadBundle(url).then((value) => {
      if (!cancelled) bundle = { url, value };
    });
    return () => {
      cancelled = true;
    };
  });
  const data = $derived(bundle && bundle.url === bundleUrl ? bundle.value : null);
  const bundleFailed = $derived(bundleUrl !== null && bundle?.url === bundleUrl && !bundle.value);

  // ---- the predictors at the clicked pixel ----
  const plans = $derived(
    predictors.map((p) => ({ p, read: predictorReadOf(p, item, collection) })),
  );
  const readUrls = $derived([
    ...new Set(plans.flatMap(({ read }) => (read.kind === "read" ? [read.url] : []))),
  ]);
  const at = $derived(lngLat ? `${lngLat[0]},${lngLat[1]}` : "");
  let pixel = $state.raw<{ at: string; byUrl: Record<string, (number | null)[] | null> }>({
    at: "",
    byUrl: {},
  });
  const readKey = $derived(at ? JSON.stringify([at, readUrls]) : "");
  $effect(() => {
    if (!readKey || !lngLat) return;
    const here = at;
    const [lon, lat] = lngLat;
    const ctrl = new AbortController();
    for (const url of readUrls) {
      void valueSource
        .pointValues({
          domain: "collection",
          lon: Math.round(wrapLon(lon) * 1e5) / 1e5,
          lat: Math.round(lat * 1e5) / 1e5,
          cogUrl: url,
          signal: ctrl.signal,
        })
        .then((pv) => {
          if (ctrl.signal.aborted) return;
          pixel = {
            at: here,
            byUrl: { ...(pixel.at === here ? pixel.byUrl : {}), [url]: pv?.values ?? null },
          };
        });
    }
    return () => ctrl.abort();
  });

  /** the value read for a predictor at the click: a number, null (no data), or undefined (not read yet). */
  function valueAt(read: PredictorRead): number | null | undefined {
    if (read.kind !== "read" || !at) return undefined;
    const bands = pixel.at === at ? pixel.byUrl[read.url] : undefined;
    return bands === undefined ? undefined : predictorValue(read, bands);
  }
  const stepText = (read: PredictorRead): string =>
    read.kind !== "read"
      ? ""
      : read.step.by === "month"
        ? ` (the layer of ${MONTHS[read.step.month - 1]})`
        : read.step.by === "season"
          ? ` (the layer of ${read.step.season})`
          : "";

  interface Row {
    p: Predictor;
    read: PredictorRead;
    curve: DiagnosticsBundle["responseCurves"][number] | null;
    value: number | null | undefined;
    marker: ReturnType<typeof markerOnCurve>;
    /** what is said under the curve about the clicked place. */
    reading: string;
  }
  const rows = $derived.by((): Row[] =>
    plans.map(({ p, read }) => {
      const curve = data?.responseCurves.find((c) => c.predictor === p.name) ?? null;
      const value = valueAt(read);
      const marker = curve && typeof value === "number" ? markerOnCurve(curve, value) : null;
      let reading: string;
      if (read.kind === "none") reading = `Not marked for a clicked place. ${read.reason}`;
      else if (!at) reading = "Click the map to mark that place on the curve.";
      else if (value === undefined) reading = "Reading the value at the clicked place…";
      else if (value === null) reading = "No value at the clicked place.";
      else {
        const here = `At the clicked place: ${withUnit(value, p.unit)}${stepText(read)}`;
        if (!marker) reading = `${here}.`;
        else if (marker.position !== "inside")
          reading = `${here}, ${marker.position} the range the curve covers: the model extrapolates here.`;
        else if (marker.y === null) reading = `${here}.`;
        else reading = `${here}; the curve gives a response of ${fmt(marker.y)} there.`;
      }
      return { p, read, curve, value, marker, reading };
    }),
  );
  // curves of the bundle that no `sdm:predictors` entry names are still drawn, after the listed ones
  const extraCurves = $derived(
    (data?.responseCurves ?? []).filter((c) => !predictors.some((p) => p.name === c.predictor)),
  );

  // ---- the summaries ----
  const metrics = $derived(evaluation?.metrics.length ? evaluation.metrics : (data?.metrics ?? []));
  const importance = $derived.by(() => {
    const own = data?.importance.length
      ? data.importance
      : predictors.flatMap((p) => (p.importance ? [{ predictor: p.name, ...p.importance }] : []));
    return {
      rows: importanceRows(own),
      metrics: [...new Set(own.map((r) => r.metric).filter(Boolean))],
    };
  });
  const ROC_BOX = { width: 200, height: 190, left: 30, right: 8, top: 8, bottom: 30 };
  const roc = $derived(data?.roc ? { curve: data.roc, g: rocGeometry(data.roc, ROC_BOX) } : null);
  const curveSummary = (title: string, curve: Row["curve"], reading: string): string =>
    curve
      ? `Response curve of ${title}: ${curve.x.length} points${curve.lower ? " with an interval" : ""}. ${reading}`
      : reading;
</script>

<section class="diag" data-testid="diagnostics-panel" aria-label="Model diagnostics">
  <h4 class="head">Model diagnostics</h4>

  {#if metrics.length > 0 || evaluation?.notes}
    <div class="block" data-testid="diagnostics-evaluation">
      <h5>Evaluation</h5>
      {#if metrics.length > 0}
        <table>
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">Data</th>
              <th scope="col" class="num">Value</th>
            </tr>
          </thead>
          <tbody>
            {#each metrics as m, i (i)}
              <tr>
                <th scope="row">{metricLabel(m.name)}</th>
                <td>{partitionLabel(m.partition)}</td>
                <td class="num"
                  >{fmt(m.value)}{#if m.threshold !== undefined}
                    <span class="sub">at threshold {fmt(m.threshold)}</span>{/if}</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
      {#if evaluation?.notes}<p class="note">{evaluation.notes}</p>{/if}
    </div>
  {/if}

  {#if rows.length > 0 || extraCurves.length > 0}
    <div class="block" data-testid="diagnostics-predictors">
      <h5>Predictors and response curves</h5>
      {#if bundleUrl && !data && !bundleFailed}
        <p class="note" role="status">Loading the response curves…</p>
      {:else if bundleFailed}
        <p class="note">The diagnostics file could not be read, so the curves are not drawn.</p>
      {/if}
      {#each rows as r (r.p.name)}
        <div class="predictor" data-testid="predictor" data-predictor={r.p.name}>
          <p class="predictor-head">
            <b>{r.p.title}</b>{#if r.p.unit}<span class="sub"> ({unitText(r.p.unit)})</span>{/if}
            {#if r.p.temporal}<span class="chip">{r.p.temporal}</span>{/if}
            {#if r.p.importance}
              <span class="sub">importance {fmt(r.p.importance.value)}</span>
            {/if}
          </p>
          {#if r.p.description}<p class="note">{r.p.description}</p>{/if}
          {#if r.curve}
            <ResponseCurveChart
              curve={r.curve}
              xLabel={r.p.unit ? `${r.p.title} (${unitText(r.p.unit)})` : r.p.title}
              marker={r.marker}
              markerLabel={typeof r.value === "number" ? withUnit(r.value, r.p.unit) : ""}
              format={fmt}
              summary={curveSummary(r.p.title, r.curve, r.reading)}
            />
          {/if}
          <p class="note" data-testid="predictor-reading">{r.reading}</p>
        </div>
      {/each}
      {#each extraCurves as c (c.predictor)}
        <div class="predictor" data-testid="predictor" data-predictor={c.predictor}>
          <p class="predictor-head"><b>{c.predictor}</b></p>
          <ResponseCurveChart
            curve={c}
            xLabel={c.unit ? `${c.predictor} (${unitText(c.unit)})` : c.predictor}
            format={fmt}
            summary={`Response curve of ${c.predictor}: ${c.x.length} points.`}
          />
        </div>
      {/each}
      {#if data?.responseCurves.some((c) => c.density)}
        <p class="note">
          The strip under each curve shows where the training data lie along the predictor: the
          stronger the shade, the more records.
        </p>
      {/if}
    </div>
  {/if}

  {#if importance.rows.length > 0}
    <div class="block" data-testid="diagnostics-importance">
      <h5>
        Variable importance
        {#if importance.metrics.length === 1}<span class="sub">({importance.metrics[0]})</span>{/if}
      </h5>
      <ul class="bars">
        {#each importance.rows as row (row.predictor)}
          <li>
            <span class="bar-label">{titleOf(row.predictor)}</span>
            <span class="bar-track" aria-hidden="true">
              <span class="bar-fill" style:width={`${row.share * 100}%`}></span>
              {#if row.whisker}
                <span
                  class="bar-whisker"
                  style:left={`${row.whisker.from * 100}%`}
                  style:width={`${(row.whisker.to - row.whisker.from) * 100}%`}
                ></span>
              {/if}
            </span>
            <span class="num">{fmt(row.value)}</span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if roc}
    <div class="block" data-testid="diagnostics-roc">
      <h5>
        ROC curve
        {#if roc.curve.partition}
          <span class="sub">({partitionLabel(roc.curve.partition).toLowerCase()})</span>
        {/if}
      </h5>
      <svg
        class="roc"
        viewBox={`0 0 ${ROC_BOX.width} ${ROC_BOX.height}`}
        role="img"
        aria-label={`ROC curve, area under the curve ${fmt(roc.curve.auc ?? rocAuc(roc.curve))}`}
      >
        <rect
          class="frame"
          x={plotLeft(ROC_BOX)}
          y={plotTop(ROC_BOX)}
          width={plotRight(ROC_BOX) - plotLeft(ROC_BOX)}
          height={plotBottom(ROC_BOX) - plotTop(ROC_BOX)}
        />
        <path class="diagonal" d={roc.g.diagonal} />
        <path class="line" d={roc.g.path} />
        {#each [0, 0.5, 1] as t (t)}
          <text class="tick" x={roc.g.xOf(t)} y={plotBottom(ROC_BOX) + 11} text-anchor="middle"
            >{t}</text
          >
          <text
            class="tick"
            x={plotLeft(ROC_BOX) - 4}
            y={roc.g.yOf(t)}
            text-anchor="end"
            dominant-baseline="middle">{t}</text
          >
        {/each}
        <text
          class="tick"
          x={(plotLeft(ROC_BOX) + plotRight(ROC_BOX)) / 2}
          y={ROC_BOX.height - 3}
          text-anchor="middle">False positive rate</text
        >
        <text
          class="tick strong"
          x={plotRight(ROC_BOX) - 4}
          y={plotBottom(ROC_BOX) - 6}
          text-anchor="end">AUC {fmt(roc.curve.auc ?? rocAuc(roc.curve))}</text
        >
      </svg>
      <p class="note">
        True positive rate (up) against false positive rate (across); the dashed line is chance.
      </p>
    </div>
  {/if}

  {#if assets.groups.length > 0}
    <div class="block" data-testid="diagnostics-figures">
      <h5>Figures from the model's authors</h5>
      {#each assets.groups as group (group.kind)}
        <div class="group" data-testid="diagnostics-group" data-kind={group.kind}>
          <p class="group-head">{group.label}</p>
          <ul class="figures">
            {#each group.figures as f (f.key)}
              <li>
                <a href={f.url} target="_blank" rel="noopener noreferrer">
                  {#if f.display === "image"}
                    <img src={f.url} alt={f.title} loading="lazy" />
                  {/if}
                  <span>{f.predictor ? `${titleOf(f.predictor)}: ${f.title}` : f.title}</span>
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </div>
  {/if}

  {#each data?.warnings ?? [] as w (w)}
    <p class="note">{w}</p>
  {/each}
</section>

<style>
  .diag {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-top: var(--space-2);
    border-top: 1px solid var(--divider);
  }
  .head {
    margin: 0;
    font-size: var(--text-md);
  }
  h5 {
    margin: 0 0 var(--space-1);
    font-size: var(--text-sm);
  }
  .block {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .note,
  .sub {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: 400;
    color: var(--text-secondary);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  th,
  td {
    padding: 2px var(--space-1) 2px 0;
    text-align: left;
    font-weight: 400;
    border-bottom: 1px solid var(--divider);
    vertical-align: top;
  }
  thead th {
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  td .sub {
    display: block;
  }
  .predictor {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-bottom: var(--space-2);
  }
  .predictor-head {
    margin: 0;
    font-size: var(--text-sm);
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1);
  }
  .chip {
    padding: 0 var(--space-1);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-pill);
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .bars {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: minmax(0, auto) minmax(60px, 1fr) auto;
    gap: var(--space-1) var(--space-2);
    align-items: center;
    font-size: var(--text-sm);
  }
  .bars li {
    display: contents;
  }
  .bar-track {
    position: relative;
    height: 10px;
    border-radius: var(--radius-pill);
    background: var(--fill-track);
  }
  .bar-fill {
    position: absolute;
    inset: 0 auto 0 0;
    border-radius: var(--radius-pill);
    background: var(--border-accent);
  }
  .bar-whisker {
    position: absolute;
    top: 50%;
    height: 0;
    border-top: 2px solid var(--text-primary);
  }
  .roc {
    display: block;
    width: 100%;
    max-width: 240px;
    height: auto;
  }
  .frame {
    fill: none;
    stroke: var(--divider);
  }
  .diagonal {
    fill: none;
    stroke: var(--text-secondary);
    stroke-dasharray: 4 3;
  }
  .line {
    fill: none;
    stroke: var(--border-accent);
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .tick {
    fill: var(--text-secondary);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }
  .tick.strong {
    fill: var(--text-primary);
    font-weight: 700;
  }
  .group-head {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .figures {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: var(--space-2);
  }
  .figures a {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: var(--text-xs);
    color: var(--text-link);
  }
  .figures img {
    width: 100%;
    height: auto;
    border: 1px solid var(--divider);
    border-radius: var(--radius-control);
    /* a figure is drawn for a white page */
    background: white;
  }
  @media (forced-colors: active) {
    .bar-fill {
      background: CanvasText;
    }
    .line {
      stroke: CanvasText;
    }
  }
</style>
