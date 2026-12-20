<script lang="ts">
  // R4 (docs/usability.md §7): the tool rail's own button, replacing HexButton.svelte in this
  // role (HexButton stays -- the gallery still shows it, and its own hexagon shape is still used
  // by the LOGO). A labelled vertical stack: icon above a visible short label, not an icon-only
  // hex needing a hover to learn (docs/usability.md's own finding: "they read as decoration ... a
  // first-timer has to hover each"). R3 (Ben, live-review 2026-09-25): "drop the tiny hexagon icon
  // next to selected tool -- excessive and distracting" -- the active state is now the accent fill
  // + ring alone (below), no separate pip glyph beside the button.
  import Icon from "./Icon.svelte";
  import type { IconName } from "./icon-paths";
  import { uid } from "./uid";
  import type { Orientation } from "./roving";

  interface Props {
    icon: IconName;
    /** the visible label AND the accessible name (no more hover-to-learn) */
    label: string;
    pressed?: boolean;
    /** spec.md §5.2: NOT the `disabled` attribute -- stays focusable and explains itself */
    inactive?: boolean;
    /** why the control is inactive; shown in a tooltip and re-announced on activation */
    inactiveReason?: string;
    onAnnounce?: (text: string) => void;
    onclick?: () => void;
    tabindex?: number;
    orientation?: Orientation;
    /** U6 (round 2): an optional tour anchor id, stamped as `data-tour`/`data-control` on the
     * real `<button>` (never the wrapping span, which has no box of its own) -- lets a guided-tour
     * step point at ONE rail tool (e.g. "rail-layers") the same way every other `data-tour`
     * anchor in the shell already works. Carried over from HexButton.svelte's own prop of the
     * same name when RailButton replaced it as the rail's button (R4). */
    tourId?: string;
  }

  /** a label longer than this is set a pixel smaller so it fits the 60px item uncut */
  const LONG_LABEL = 8;

  let {
    icon,
    label,
    pressed = false,
    inactive = false,
    inactiveReason,
    onAnnounce,
    onclick,
    tabindex = 0,
    orientation = "vertical",
    tourId,
  }: Props = $props();

  // per-INSTANCE tooltip id (SC 4.1.2) -- only rendered/wired while `inactive`, since an active
  // control's name is now the visible label and needs no tooltip of its own.
  const tooltipId = uid("railitem-tip");
  let showTooltip = $state(false);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  function showNow() {
    if (!inactive) return;
    clearTimeout(closeTimer);
    showTooltip = true;
  }

  function scheduleHide() {
    if (!inactive) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => (showTooltip = false), 150);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && showTooltip) {
      event.stopPropagation();
      clearTimeout(closeTimer);
      showTooltip = false;
    }
  }

  function handleClick() {
    if (inactive) {
      onAnnounce?.(inactiveReason ?? label);
      return;
    }
    onclick?.();
  }
</script>

<span class="railitem-wrap">
  <button
    type="button"
    class="railitem"
    class:is-on={pressed}
    class:is-long={label.length > LONG_LABEL}
    class:railitem--horizontal={orientation === "horizontal"}
    aria-label={label}
    aria-current={pressed ? "true" : undefined}
    aria-disabled={inactive ? "true" : undefined}
    aria-describedby={inactive ? tooltipId : undefined}
    {tabindex}
    data-tour={tourId}
    data-control={tourId}
    onclick={handleClick}
    onkeydown={handleKeydown}
    onfocus={showNow}
    onblur={scheduleHide}
    onmouseenter={showNow}
    onmouseleave={scheduleHide}
  >
    <Icon name={icon} size={20} class="railitem-icon {inactive ? 'railitem-icon-inactive' : ''}" />
    <span class="railitem-label">{label}</span>
  </button>
  {#if inactive}
    <span
      class="tooltip"
      id={tooltipId}
      role="tooltip"
      hidden={!showTooltip}
      onmouseenter={showNow}
      onmouseleave={scheduleHide}>{inactiveReason ?? label}</span
    >
  {/if}
</span>

<style>
  .railitem-wrap {
    position: relative;
    display: inline-block;
  }

  .railitem {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    width: 60px;
    min-height: var(--size-touch);
    padding: 8px 2px 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: 11px;
    line-height: 1.1;
    cursor: pointer;
    /* U1 fix round (CI run 35956406448, matrix.a11y "rail tool: Flower plot"): background/color
       were transitioning together over --motion-fast (150ms) -- switching tools deselects the
       PREVIOUS button, fading its gold `is-on` background back toward transparent WHILE its text
       fades from navy back to --text-secondary at the same time. Caught directly (a DOM sweep
       mid-transition): the outgoing button briefly renders `rgba(232,194,74,0.04)` (a near-
       transparent gold tint over the page's own dark surface) with text still close to
       --text-secondary -- axe scores that combination as a REAL sub-4.5:1 violation, an
       intermediate frame worse than either the idle or active end state, which is exactly what
       WCAG 1.4.3 cares about (a rendered frame, not just the settled one). Dropped: an instant,
       discrete switch between the two known-good states is the only way to guarantee no frame in
       between is ever under-contrast. `--motion-fast` itself is untouched (still used elsewhere,
       still 0ms under prefers-reduced-motion) -- this is scoped to background/color on this ONE
       element only. */
  }

  .railitem:hover {
    background: var(--fill-control);
  }

  /* the very narrow phone (320px, the smallest viewport scripts/verify.mjs covers -- the same
     breakpoint shell.css's `.topbar` squeeze already uses): five 60px items + gaps + the rail's
     own padding sum to 336px, wider than the viewport, and overflow horizontally
     (e2e/shell.a11y.spec.ts's assertLayout caught this). Narrower items fit five in 320px with
     room to spare; the label still truncates to an ellipsis rather than wrapping or disappearing,
     and the full name stays on aria-label regardless of what is visually legible. */
  @media (max-width: 380px) {
    .railitem {
      width: 44px;
    }
  }

  .railitem-label {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* a label of more than LONG_LABEL characters ("Summarize"): measured at 11px it needs 58px idle and 63px
     pressed (bold) against the 56px the item gives, and was cut to "Summa…". it takes the item's full 60px and
     sets one pixel smaller (57px pressed), so the whole word shows without changing the rail's width, which the
     loading skeleton and the camera padding mirror. below 380px the 44px item still cuts it, as before */
  .railitem.is-long {
    padding-inline: 0;
  }

  /* the line box stays the 11px label's (11 x 1.1 = 12.1px), so the item is as tall as every other and as its
     loading skeleton (shell.css `.sk-railitem`, e2e/shell.cls.spec.ts) */
  .railitem.is-long .railitem-label {
    font-size: 10px;
    line-height: 12.1px;
  }

  .railitem :global(.railitem-icon) {
    color: var(--text-primary);
  }

  .railitem.is-on {
    background: var(--fill-accent);
    color: var(--text-on-accent);
    font-weight: 700;
    /* candidate y1: --fill-accent alone is 1.49:1 on paper (exempt) -- this ring (paint only, no
       layout impact) is the boundary that carries the active state at >= 3:1, per WCAG 1.4.11. */
    box-shadow: 0 0 0 2px var(--border-accent);
  }

  .railitem.is-on :global(.railitem-icon) {
    color: var(--text-on-accent);
  }

  .railitem[aria-disabled="true"] {
    cursor: not-allowed;
  }

  .railitem :global(.railitem-icon-inactive) {
    color: var(--icon-inactive);
    transition: color var(--motion-panel) var(--ease-out);
  }

  .railitem.is-on .railitem-label,
  .railitem:not(.is-on) .railitem-label {
    color: inherit;
  }

  .railitem:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .tooltip {
    position: absolute;
    left: calc(100% + var(--space-2));
    top: 50%;
    transform: translateY(-50%);
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    color: var(--text-primary);
    font-size: var(--text-sm);
    white-space: nowrap;
    box-shadow: var(--elev-2);
    z-index: 10;
  }

  /* SC 1.4.1/1.4.11: forced-colors mode strips backgrounds/non-text colors to a handful of system
     keywords -- without an explicit fallback the idle/pressed/inactive faces read identically. */
  @media (forced-colors: active) {
    .railitem {
      color: ButtonText;
    }
    .railitem.is-on {
      background: Highlight;
      color: HighlightText;
    }
    .railitem.is-on :global(.railitem-icon) {
      color: HighlightText;
    }
    .railitem :global(.railitem-icon-inactive) {
      color: GrayText;
    }
  }
</style>
