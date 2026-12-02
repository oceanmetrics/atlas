<script lang="ts">
  // A value profiled across one dimension, as a LINE (a seasonal cycle over months, a forecast over lead
  // times) or as BARS (scenarios, groups): the two non-flower layouts of the profile view
  // (`lib/catalog/profile.ts`). Hand-drawn SVG off `chartGeometry.ts`'s pure geometry, as the flower is off
  // `flowerGeometry.ts`; the same data is the table under the chart and the screen-reader summary, so the
  // three cannot drift. No data is a gap in the line and a missing bar, never a zero.
  import {
    ordinalChartGeometry,
    plotBottom,
    plotLeft,
    plotRight,
    type ChartBox,
  } from "./chartGeometry";
  import { uid } from "./uid";

  interface Point {
    key: string;
    label: string;
    value: number | null;
    note?: string;
    current: boolean;
  }

  interface Props {
    layout: "line" | "bars";
    /** the heading ("Seasonal cycle"). */
    title: string;
    /** what the profile is of ("Present (2000-2020) · 42.375, -68.625"). */
    subject?: string;
    points: readonly Point[];
    /** the y axis. */
    domain: readonly [number, number];
    /** a reference value drawn as a dashed line (a composite), with its label. */
    reference?: { label: string; value: number | null } | null;
    /** a value as text ("0.42"). */
    format: (v: number) => string;
    /** the unit beside the axis ("%"); "" for none. */
    unit?: string;
    /** the one-sentence reading for a screen reader. */
    summary: string;
    /** true while some values are still being read. */
    loading?: boolean;
  }

  let {
    layout,
    title,
    subject = "",
    points,
    domain,
    reference = null,
    format,
    unit = "",
    summary,
    loading = false,
  }: Props = $props();

  const BOX: ChartBox = { width: 320, height: 168, left: 38, right: 8, top: 10, bottom: 26 };
  const geometry = $derived(
    ordinalChartGeometry(
      points.map((p) => p.value),
      domain,
      BOX,
      reference?.value ?? null,
    ),
  );
  // a label needs about 22 units; a crowded axis shows every 2nd, 3rd ... label (the table has them all)
  const labelEvery = $derived(Math.max(1, Math.ceil(22 / Math.max(1, geometry.band))));
  const captionId = uid("profile-caption");
  const text = (p: Point): string => (p.value === null ? (p.note ?? "No data") : format(p.value));
</script>

<figure
  class="profile"
  data-testid="profile-chart"
  data-layout={layout}
  aria-labelledby={captionId}
>
  <figcaption id={captionId}>
    <span class="title">{title}</span>
    {#if subject}<span class="subject">{subject}</span>{/if}
  </figcaption>
  <p class="sr-only">{summary}</p>
  <svg viewBox={`0 0 ${BOX.width} ${BOX.height}`} role="img" aria-label={summary}>
    {#each geometry.ticks as t (t.value)}
      <line class="grid" x1={plotLeft(BOX)} x2={plotRight(BOX)} y1={t.y} y2={t.y} />
      <text class="tick" x={plotLeft(BOX) - 4} y={t.y} text-anchor="end" dominant-baseline="middle"
        >{format(t.value)}</text
      >
    {/each}
    <line
      class="axis"
      x1={plotLeft(BOX)}
      x2={plotRight(BOX)}
      y1={geometry.baseline}
      y2={geometry.baseline}
    />
    {#if geometry.reference !== null && reference}
      <line
        class="reference"
        x1={plotLeft(BOX)}
        x2={plotRight(BOX)}
        y1={geometry.reference}
        y2={geometry.reference}
      />
      <text class="tick" x={plotRight(BOX)} y={geometry.reference - 3} text-anchor="end"
        >{reference.label}</text
      >
    {/if}
    {#if layout === "bars"}
      {#each points as p, i (p.key)}
        {@const bar = geometry.bars[i]}
        {#if bar}
          <rect
            class="bar"
            class:current={p.current}
            data-testid="profile-bar"
            x={bar.x}
            y={bar.y}
            width={bar.width}
            height={Math.max(bar.height, 0.75)}
            rx="1.5"
          >
            <title>{p.label}: {text(p)}</title>
          </rect>
        {/if}
      {/each}
    {:else}
      <path class="line" data-testid="profile-line" d={geometry.path} />
      {#each points as p, i (p.key)}
        {@const m = geometry.marks[i]}
        {#if m.y !== null}
          <circle class="dot" class:current={p.current} cx={m.x} cy={m.y} r={p.current ? 4 : 2.5}>
            <title>{p.label}: {text(p)}</title>
          </circle>
        {/if}
      {/each}
    {/if}
    {#each points as p, i (p.key)}
      {#if i % labelEvery === 0}
        <text
          class="tick"
          class:current={p.current}
          x={geometry.marks[i].x}
          y={plotBottom(BOX) + 14}
          text-anchor="middle">{p.label}</text
        >
      {/if}
    {/each}
    {#if unit}
      <text class="tick" x={2} y={8}>{unit}</text>
    {/if}
  </svg>
  {#if loading}<p class="note" role="status">Reading the values…</p>{/if}
  <details class="values">
    <summary>Values</summary>
    <table>
      <thead>
        <tr><th scope="col">{title}</th><th scope="col">Value</th></tr>
      </thead>
      <tbody>
        {#each points as p (p.key)}
          <tr class:current={p.current}>
            <th scope="row">{p.label}</th>
            <td>{text(p)}</td>
          </tr>
        {/each}
        {#if reference}
          <tr>
            <th scope="row">{reference.label}</th>
            <td>{reference.value === null ? "No data" : format(reference.value)}</td>
          </tr>
        {/if}
      </tbody>
    </table>
  </details>
</figure>

<style>
  .profile {
    margin: var(--space-2) 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  figcaption {
    display: flex;
    flex-direction: column;
  }
  .title {
    font-size: var(--text-sm);
    font-weight: 700;
  }
  .subject,
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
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
  .reference {
    stroke: var(--text-secondary);
    stroke-width: 1;
    stroke-dasharray: 4 3;
  }
  .tick {
    fill: var(--text-secondary);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }
  .tick.current {
    fill: var(--text-primary);
    font-weight: 700;
  }
  .line {
    fill: none;
    stroke: var(--border-accent);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .dot,
  .bar {
    fill: var(--border-accent);
  }
  /* the value of the layer on the map: outlined, so it does not rely on colour alone */
  .dot.current,
  .bar.current {
    stroke: var(--text-primary);
    stroke-width: 1.5;
  }
  .values {
    font-size: var(--text-xs);
  }
  .values summary {
    cursor: pointer;
    color: var(--text-secondary);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: 2px var(--space-1);
    text-align: left;
    font-weight: 400;
    border-bottom: 1px solid var(--divider);
  }
  td {
    text-align: right;
  }
  tr.current th,
  tr.current td {
    font-weight: 700;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  @media (forced-colors: active) {
    .line {
      stroke: CanvasText;
    }
    .dot,
    .bar {
      fill: CanvasText;
    }
  }
</style>
