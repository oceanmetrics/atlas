<script lang="ts">
  // One predictor's response curve from the diagnostics bundle: the response line, its interval as a band, the
  // density of the training data as a strip under the axis (darker = more records), and, when a clicked pixel's
  // value was read, a vertical marker at that value with a dot where it meets the curve. Hand-drawn SVG off
  // `lib/ui/chartGeometry.ts`; a categorical predictor is drawn as points with whiskers.
  import {
    plotBottom,
    plotLeft,
    plotRight,
    plotTop,
    type ChartBox,
  } from "../../../lib/ui/chartGeometry";
  import { curveGeometry } from "../../../lib/ui/curveGeometry";
  import type { ResponseCurve } from "../../../lib/sdm/bundle";
  import type { CurveMarker } from "../../../lib/sdm/predictorRead";

  interface Props {
    curve: ResponseCurve;
    /** the axis title ("Seafloor depth (m)"). */
    xLabel: string;
    marker?: CurveMarker | null;
    /** the marker's value as text ("143 m"). */
    markerLabel?: string;
    format: (v: number) => string;
    /** the one-sentence reading for a screen reader. */
    summary: string;
  }

  let { curve, xLabel, marker = null, markerLabel = "", format, summary }: Props = $props();

  const BOX: ChartBox = { width: 320, height: 170, left: 34, right: 10, top: 16, bottom: 40 };
  const STRIP_H = 6;
  const g = $derived(curveGeometry(curve, BOX));
  const mx = $derived(marker ? g.xOf(marker.x) : null);
  const my = $derived(marker && marker.y !== null ? g.yOf(marker.y) : null);
  // the label stays inside the plot: anchored away from the nearer edge
  const anchor = $derived(
    mx === null
      ? "middle"
      : mx < plotLeft(BOX) + 40
        ? "start"
        : mx > plotRight(BOX) - 40
          ? "end"
          : "middle",
  );
</script>

<svg
  viewBox={`0 0 ${BOX.width} ${BOX.height}`}
  role="img"
  aria-label={summary}
  data-testid="response-curve"
  data-predictor={curve.predictor}
>
  {#each g.yTicks as t (t.value)}
    <line class="grid" x1={plotLeft(BOX)} x2={plotRight(BOX)} y1={t.y} y2={t.y} />
    <text class="tick" x={plotLeft(BOX) - 4} y={t.y} text-anchor="end" dominant-baseline="middle"
      >{format(t.value)}</text
    >
  {/each}
  <line
    class="axis"
    x1={plotLeft(BOX)}
    x2={plotRight(BOX)}
    y1={plotBottom(BOX)}
    y2={plotBottom(BOX)}
  />
  {#if g.band}<path class="band" d={g.band} />{/if}
  {#if g.path}<path class="line" d={g.path} />{/if}
  {#each g.points as p (p.x)}
    {#if p.lower !== null && p.upper !== null}
      <line class="whisker" x1={p.x} x2={p.x} y1={p.lower} y2={p.upper} />
    {/if}
    <circle class="point" cx={p.x} cy={p.y} r="3.5" />
  {/each}
  <!-- the training data: where the model saw records along this predictor -->
  {#each g.strip as s (s.x)}
    <rect
      class="strip"
      x={s.x}
      y={plotBottom(BOX) + 2}
      width={s.width}
      height={STRIP_H}
      fill-opacity={0.08 + 0.92 * s.opacity}
    />
  {/each}
  {#each g.xTicks as t (t.label)}
    <text class="tick" x={t.x} y={plotBottom(BOX) + STRIP_H + 14} text-anchor="middle"
      >{t.label}</text
    >
  {/each}
  <text
    class="tick label"
    x={(plotLeft(BOX) + plotRight(BOX)) / 2}
    y={BOX.height - 3}
    text-anchor="middle">{xLabel}</text
  >
  {#if mx !== null && marker}
    <g
      data-testid="curve-marker"
      data-position={marker.position}
      data-x={marker.x}
      data-y={marker.y ?? ""}
    >
      <line
        class="marker"
        class:outside={marker.position !== "inside"}
        x1={mx}
        x2={mx}
        y1={plotTop(BOX)}
        y2={plotBottom(BOX) + STRIP_H + 2}
      />
      {#if my !== null}<circle class="marker-dot" cx={mx} cy={my} r="4" />{/if}
      <text class="marker-label" x={mx} y={plotTop(BOX) - 5} text-anchor={anchor}
        >{markerLabel}</text
      >
    </g>
  {/if}
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
    max-width: 480px;
  }
  .grid {
    stroke: var(--divider);
    stroke-width: 1;
  }
  .axis {
    stroke: var(--text-secondary);
    stroke-width: 1;
  }
  .tick {
    fill: var(--text-secondary);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }
  .band {
    fill: var(--border-accent);
    fill-opacity: 0.2;
    stroke: none;
  }
  .line {
    fill: none;
    stroke: var(--border-accent);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .point {
    fill: var(--border-accent);
  }
  .whisker {
    stroke: var(--border-accent);
    stroke-width: 1.5;
  }
  .strip {
    fill: var(--text-primary);
  }
  .marker {
    stroke: var(--text-primary);
    stroke-width: 1.5;
  }
  /* beyond the curve: held at its end, dashed, with no dot (the response is not extrapolated) */
  .marker.outside {
    stroke-dasharray: 3 3;
  }
  .marker-dot {
    fill: var(--surface-raised);
    stroke: var(--text-primary);
    stroke-width: 2;
  }
  .marker-label {
    fill: var(--text-primary);
    font-size: 9.5px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  @media (forced-colors: active) {
    .line,
    .whisker,
    .marker {
      stroke: CanvasText;
    }
    .point,
    .strip {
      fill: CanvasText;
    }
  }
</style>
