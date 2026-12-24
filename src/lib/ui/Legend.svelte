<script lang="ts">
  // atlas-3 spec.md §8 / "Data color": Legend takes its stops as PROPS -- it must NOT define a
  // ramp of its own. Score ramps come from src/lib/raster/ramps.ts (`legendStops()`) at runtime;
  // this component only renders whatever LegendStop[] it is handed. A continuous ramp cannot meet
  // 3:1 stop-to-stop (spec.md §8), which is why it is labelled with tick VALUES rather than relying
  // on color alone.
  //
  // since 0.19.0 the bar, its ticks and the marker are @oceanmetrics/map's <om-ramp> (map 0.5.2), the scale of the places
  // pages and the Dashboards Map too: one look for a colour scale across the platform. the histogram rides in its `above`
  // slot. the element is defined by a chunk of its own (`@oceanmetrics/map/ramp/define`), loaded with the first legend.
  // since 0.23.0 a layer whose palette can change hands `palette` (src/lib/map/atlasPalette.ts) and `onpalette`: a click or a tap
  // on the bar opens the element's own chooser (map 0.10: the palettes and Reversed), the same control as under the
  // environmental layer, on the places pages and on the Dashboards Map. without them the bar opens nothing.
  import { colorForValue, type LegendStop } from "../raster/ramps";
  import type { LayerPalette } from "../map/atlasPalette";
  import { formatMarkerValue, histogramBars, markerX, type Histogram } from "../map/density";
  import { tickCount, tickUnit } from "./legendScale";
  import { uid } from "./uid";

  interface Props {
    title: string;
    /** Ben's ask (round-3 review, UI-L2): "which layer is being displayed" -- a second line under
     * the title, built by `lib/map/legendTitle.ts#legendTitle()` (e.g. "Raster cells · All US
     * waters · v7"). `null`/omitted renders no second line at all. */
    subtitle?: string | null;
    stops: LegendStop[];
    formatValue?: (value: number) => string;
    /** the unit the values are in (e.g. "score", "%"); passed by the caller, never hard-coded
     * here -- see the ramp's aria-label below (SC 1.1.1: the ramp's only text equivalent). */
    unit: string;
    /** how many ticks get a value under the gradient: absent (the default since 0.23.1), the element's own count,
     * three on a phone and five on a larger screen (`legendScale.ts` `tickCount`); never one label per stop (the
     * atlas-4/5 fix: a species legend used to print all 11 stops at 2 dp). The GRADIENT still paints every color in
     * `stops` regardless. */
    ticks?: number;
    /** the values run on a log scale (the OBIS record counts): the middle ticks are the geometric steps (0.23.1) */
    log?: boolean;
    /** R4-A (Ben, 2026-09-30): the density of values across the WHOLE layer, drawn above the ramp
     * on the ramp's own x-axis (first..last stop value) with bars coloured by the ramp at their x.
     * It is layer-level, so it never changes with a click. `null`/omitted draws today's legend
     * exactly (a source that failed, a vector range, a release with nothing to bin). */
    histogram?: Histogram | null;
    /** the last clicked element's value: a vertical line through histogram + ramp with its value
     * as a label (and as text for screen readers). `null`/omitted draws no marker. */
    marker?: number | null;
    /** the bar's palette chooser (0.23.0): the palette drawn, the layer's own and the choices; with `onpalette`, a click or a
     * tap on the bar opens it */
    palette?: LayerPalette | null;
    /** a palette chosen in the bar ('' = the layer's own) */
    onpalette?: (id: string) => void;
  }

  let {
    title,
    subtitle = null,
    stops,
    formatValue = (v: number) => v.toFixed(2),
    unit,
    ticks,
    log = false,
    histogram = null,
    marker = null,
    palette = null,
    onpalette,
  }: Props = $props();
  const choosePal = (e: CustomEvent<{ palette: string }>) => onpalette?.(e.detail.palette);
  // the element: defined once, lazily; its number format is a property (a function), set on the element itself
  let scale = $state<HTMLElement | undefined>();
  $effect(() => {
    import("@oceanmetrics/map/ramp/define").catch(() => {});
  });
  $effect(() => {
    if (scale) (scale as HTMLElement & { format: (v: number) => string }).format = formatValue;
  });
  // the ramp's only accessible name: states the quantity (title) and both endpoints, with units --
  // a continuous ramp cannot meet 3:1 stop-to-stop (spec.md §8), so this IS the text equivalent
  // (SC 1.1.1), not merely a decorative caption.
  const rampName = $derived.by(() => {
    if (stops.length === 0) return `${title}, no data`;
    const lo = formatValue(stops[0].value);
    const hi = formatValue(stops[stops.length - 1].value);
    return `${title}, ${unit} ramp from ${lo} to ${hi} ${unit}`;
  });
  // R4-A: the histogram and the marker share the ramp's x-axis (its first and last stop value).
  const domain = $derived(
    stops.length >= 2 ? { min: stops[0].value, max: stops[stops.length - 1].value } : null,
  );
  const bars = $derived.by(() => {
    if (!domain) return [];
    const colors = stops.map((s) => s.color);
    return histogramBars(histogram, domain).map((b) => {
      // a non-hex stop (the ramp draws fine from any CSS colour) must not take the legend down
      let color = "var(--text-secondary)";
      try {
        color = colorForValue(colors, b.value, domain.min, domain.max);
      } catch {
        /* keep the neutral fill */
      }
      return { ...b, color };
    });
  });
  const markerFrac = $derived(markerX(marker, domain));
  // the popup's own rounding, not the ramp-end formatter (which keeps decimals)
  const markerLabel = $derived(formatMarkerValue(marker, domain) ?? "");
  const histogramName = $derived(
    `Distribution of ${title} across the whole layer, ${unit} from ${
      stops.length ? formatValue(stops[0].value) : ""
    } to ${stops.length ? formatValue(stops[stops.length - 1].value) : ""}`,
  );
  // fix list #11 (SC 1.3.1 + 2.4.6): the shell mounts this as a bare `<div>` child of `<main>` --
  // no landmark at all, so landmark navigation never offers it. `role="region"` + `aria-labelledby`
  // pointing at its OWN `h2` (per-instance, not a shared literal -- HexButton/Modal/Popover's own
  // identical fix) makes it reachable without inventing a second name for the same title.
  const titleId = uid("legend-title");
</script>

<div class="legend" role="region" aria-labelledby={titleId}>
  <h2 id={titleId}>{title}</h2>
  {#if subtitle}
    <p class="legend-subtitle">{subtitle}</p>
  {/if}
  {#if stops.length === 0}
    <div class="ramp-none" role="img" aria-label={rampName}></div>
  {:else}
    <om-ramp
      bind:this={scale}
      class="scale"
      data-testid="legend-chart"
      label={title}
      colors={stops.map((s) => s.color).join(",")}
      min={stops[0].value}
      max={stops[stops.length - 1].value}
      units={tickUnit(unit)}
      ticks={tickCount(ticks)}
      log={log ? "" : undefined}
      marker={markerFrac !== null && marker != null ? marker : undefined}
      marker-label={markerFrac !== null ? markerLabel : undefined}
      choose={palette && onpalette ? "" : undefined}
      palette={palette?.palette ?? ""}
      default-palette={palette?.defaultPalette ?? ""}
      palettes={palette?.palettes?.join(",") ?? ""}
      no-reverse={palette?.noReverse ? "" : undefined}
      onpalettechange={choosePal}
    >
      {#if bars.length}
        <div slot="above">
          <svg
            class="hist"
            data-testid="legend-histogram"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={histogramName}
          >
            {#each bars as b, i (i)}
              <rect
                x={b.x * 100}
                y={100 - b.h * 100}
                width={b.w * 100}
                height={b.h * 100}
                fill={b.color}
              />
            {/each}
          </svg>
        </div>
      {/if}
    </om-ramp>
  {/if}
  {#if markerFrac !== null}
    <span class="sr-only">Clicked value: {markerLabel} {unit}</span>
  {/if}
</div>

<style>
  /* 320px on the map (was 280px: a longer bar, Ben 2026-12-22), never wider than its container; the phone's legend
     dialog sets --legend-width to its own width (LegendChip.svelte) */
  .legend {
    width: var(--legend-width, 320px);
    max-width: 100%;
    font-size: var(--text-xs);
  }

  .legend h2 {
    font-size: var(--text-sm);
    margin: 0 0 var(--space-1);
  }

  .legend-subtitle {
    margin: 0 0 var(--space-2);
    color: var(--text-secondary);
    font-size: var(--text-xs);
  }

  /* the element's bar, ticks and marker; the Atlas's text size and border token (map 0.5.2 reads --border-control) */
  .scale {
    --om-ramp-font-size: var(--text-xs);
  }

  .hist {
    display: block;
    width: 100%;
    height: 32px;
    margin-bottom: 2px;
  }

  .ramp-none {
    height: 10px;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* SC 1.4.1/1.4.11: forced-colors mode replaces `background-image` with `none` outright, which
     would leave the ramp completely blank -- unlike a chrome control's state, the ramp's colors
     ARE the data (a continuous score gradient), so forced-color-adjust: none keeps the author's
     gradient instead of trying to express it in the four system colors. The bar is <om-ramp>'s,
     which does this itself since map 0.5.2 (its edge in CanvasText); the histogram's bars are
     data too. */
  @media (forced-colors: active) {
    .hist {
      forced-color-adjust: none;
    }
  }
</style>
