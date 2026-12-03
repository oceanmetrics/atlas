<script lang="ts">
  // A row of five rating stars, drawn by hand (`lib/ui/starGeometry.ts`): each star's outline, and its solid
  // shape clipped to the share of it the value fills, so 3.5 is three solid stars, a half and an empty one. The
  // value is in the shape and in `label` (read out; pass "" beside a text that already says it), never in a
  // colour alone.
  import { starFills } from "../../../lib/sdm/reviews";
  import { starCells, starPath } from "../../../lib/ui/starGeometry";

  interface Props {
    /** 0 to 5 (a mean may be fractional); null draws five empty stars. */
    value: number | null;
    /** the accessible name; "" hides the stars from a screen reader (the text beside them says it). */
    label?: string;
    /** the side of one star, in px. */
    size?: number;
  }
  let { value, label = "", size = 14 }: Props = $props();

  const cells = $derived(starCells(starFills(value), size));
  const d = $derived(starPath(size));
</script>

<svg
  class="stars"
  width={size * cells.length}
  height={size}
  viewBox={`0 0 ${size * cells.length} ${size}`}
  role={label ? "img" : undefined}
  aria-label={label || undefined}
  aria-hidden={label ? undefined : "true"}
  data-testid="stars"
  data-value={value ?? ""}
>
  {#each cells as c (c.x)}
    <path class="empty" {d} transform={`translate(${c.x} 0)`} />
    {#if c.solid > 0}
      <!-- a nested svg clips to its own box: the solid star, cut at the share it fills -->
      <svg x={c.x} y="0" width={c.solid} height={size} viewBox={`0 0 ${c.solid} ${size}`}>
        <path class="solid" {d} />
      </svg>
    {/if}
  {/each}
</svg>

<style>
  .stars {
    flex: none;
    display: block;
    overflow: visible;
  }
  .empty {
    fill: none;
    stroke: var(--border-control);
    stroke-width: 1;
    stroke-linejoin: round;
  }
  .solid {
    fill: var(--border-accent);
    stroke: var(--border-accent);
    stroke-width: 1;
    stroke-linejoin: round;
  }
  @media (forced-colors: active) {
    .empty {
      stroke: CanvasText;
    }
    .solid {
      fill: CanvasText;
      stroke: CanvasText;
    }
  }
</style>
