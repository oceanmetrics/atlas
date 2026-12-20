<script lang="ts">
  // The style control of one drawn boundary collection (0.11.0), inside the row's popover: one colour (the
  // palette's swatches or a colour of one's own), from a ramp (refused, with the reason, for a collection too
  // large), single places in their own colour (a search, at most MAX_PLACE_COLORS), the outline and the fill.
  // A lazy chunk, loaded on the first open. Every rule is in `overlayStyle.ts` / `overlayStyleEdit.ts`; this
  // file only wires them, and each gesture is one url write (`onchange`).
  import { untrack } from "svelte";
  import type { OvFill, OvRamp, OvStyle, OvWidth } from "../lib/gazetteer/overlayStyleUrl";
  import { OV_RAMPS } from "../lib/gazetteer/overlayStyleUrl";
  import { uid } from "../lib/ui/uid";
  import { defaultColorAt, type ResolvedStyle } from "./overlayStyle";
  import { placesOf } from "./overlayStyleRuntime";
  import {
    FILL_WORDS,
    MAX_PLACE_COLORS,
    RAMP_LABEL,
    WIDTH_WORDS,
    paletteSwatches,
    placeCapWords,
    rampRefusal,
    swatchBackground,
  } from "./overlayLook";
  import {
    nextPlaceColor,
    placeMatches,
    withColor,
    withFill,
    withMode,
    withPlaceColor,
    withRamp,
    withWidth,
  } from "./overlayStyleEdit";
  import type { OverlayLayer } from "./overlays";

  interface Props {
    layer: OverlayLayer;
    /** its draw position (the default colour follows it). */
    index: number;
    resolved: ResolvedStyle;
    /** the link's style of this collection (`undefined`: the default). */
    style: OvStyle | undefined;
    onchange: (style: OvStyle | null) => void;
  }
  let { layer, index, resolved, style, onchange }: Props = $props();

  const id = uid("ovstyle");
  const refusal = $derived(rampRefusal(layer.n));
  const swatches = paletteSwatches();
  const defaultColor = $derived(defaultColorAt(index) ?? layer.lineColor);
  const custom = $derived(resolved.mode === "one" && style?.color ? style.color : null);
  const isPolygon = $derived(layer.kind === "polygon");

  // the collection's places: read on open (names for the coloured places and the search)
  let rows = $state.raw<readonly { id: string; name: string }[] | null>(null);
  let rowsError = $state(false);
  $effect(() => {
    const slug = layer.slug;
    untrack(() => {
      rowsError = false;
      placesOf(slug).then(
        (r) => (rows = r),
        () => (rowsError = true),
      );
    });
  });
  const nameOf = (pid: string) => rows?.find((r) => r.id === pid)?.name || pid;

  let q = $state("");
  let refused = $state<string | null>(null);
  const own = $derived(Object.entries(resolved.places));
  const atCap = $derived(own.length >= MAX_PLACE_COLORS);
  const matches = $derived(rows && !atCap ? placeMatches(rows, q, style) : []);

  function setPlace(pid: string, color: string | null) {
    const out = withPlaceColor(style, pid, color);
    refused = out.refused;
    if (!out.refused) onchange(out.style);
  }
  function addPlace(pid: string) {
    setPlace(pid, nextPlaceColor(style));
    q = "";
  }
  const pick = (v: string) => (v === "default" ? null : v);
</script>

<div class="ovstyle" data-testid="boundary-style-editor" role="group" aria-labelledby="{id}-title">
  <p class="title" id="{id}-title">Style of {layer.label}</p>

  <fieldset>
    <legend>Colour</legend>
    <label class="radio">
      <input
        type="radio"
        name="{id}-mode"
        value="one"
        checked={resolved.mode === "one"}
        onchange={() => onchange(withMode(style, "one"))}
      />
      One colour
    </label>
    <label class="radio" class:disabled={!!refusal}>
      <input
        type="radio"
        name="{id}-mode"
        value="ramp"
        checked={resolved.mode === "ramp"}
        disabled={!!refusal}
        aria-describedby={refusal ? `${id}-refusal` : undefined}
        onchange={() => onchange(withMode(style, "ramp"))}
      />
      From a ramp
    </label>
    {#if refusal}
      <p class="note" id="{id}-refusal" data-testid="boundary-style-refusal">{refusal}</p>
    {/if}
  </fieldset>

  {#if resolved.mode === "one"}
    <fieldset class="swatches">
      <legend class="visually-hidden">The colour of every place</legend>
      {#each swatches as s (s.color)}
        <label class="sw" title={s.name}>
          <input
            type="radio"
            class="visually-hidden"
            name="{id}-color"
            value={s.color}
            checked={style?.color === s.color}
            aria-label={s.name}
            onchange={(e) => onchange(withColor(style, e.currentTarget.value))}
          />
          <span class="chip" style:background={s.color}></span>
        </label>
      {/each}
      <div class="row2">
        <label class="sw sw-default">
          <input
            type="radio"
            class="visually-hidden"
            name="{id}-color"
            value="default"
            checked={!style?.color}
            onchange={(e) => onchange(withColor(style, pick(e.currentTarget.value)))}
          />
          <span class="chip" style:background={defaultColor}></span>
          Default
        </label>
        <label class="own">
          <input
            type="color"
            value={custom ?? resolved.line}
            data-testid="boundary-style-color"
            onchange={(e) => onchange(withColor(style, e.currentTarget.value))}
          />
          Own colour
        </label>
      </div>
    </fieldset>
  {:else}
    <fieldset class="ramps">
      <legend class="visually-hidden">The ramp</legend>
      {#each OV_RAMPS as r (r)}
        <label class="radio ramp">
          <input
            type="radio"
            name="{id}-ramp"
            value={r}
            checked={resolved.ramp === r}
            onchange={() => onchange(withRamp(style, r as OvRamp))}
          />
          <span
            class="strip"
            aria-hidden="true"
            style:background={swatchBackground({ ...resolved, mode: "ramp", ramp: r })}
          ></span>
          {RAMP_LABEL[r]}
        </label>
      {/each}
      <p class="note">
        {#if rowsError}The places could not be read: drawn in one colour until they are.
        {:else if !rows}Reading the places…
        {:else}Each place its own colour, in A to Z order of their names.{/if}
      </p>
    </fieldset>
  {/if}

  <fieldset class="steps">
    <legend>Outline</legend>
    {#each [1, 2, 3] as w (w)}
      <label class="step">
        <input
          type="radio"
          name="{id}-width"
          value={w}
          checked={resolved.widthStep === w}
          onchange={() => onchange(withWidth(style, w as OvWidth))}
        />
        {WIDTH_WORDS[w as OvWidth]}
      </label>
    {/each}
  </fieldset>

  {#if isPolygon}
    <fieldset class="steps">
      <legend>Fill</legend>
      {#each [0, 1, 2] as f (f)}
        <label class="step">
          <input
            type="radio"
            name="{id}-fill"
            value={f}
            checked={resolved.fillStep === f}
            onchange={() => onchange(withFill(style, f as OvFill))}
          />
          {FILL_WORDS[f as OvFill]}
        </label>
      {/each}
    </fieldset>
  {/if}

  <fieldset class="places">
    <legend>Single places</legend>
    {#if own.length}
      <ul data-testid="boundary-style-places">
        {#each own as [pid, color] (pid)}
          <li>
            <input
              type="color"
              value={color}
              aria-label={`Colour of ${nameOf(pid)}`}
              onchange={(e) => setPlace(pid, e.currentTarget.value)}
            />
            <span class="pname">{nameOf(pid)}</span>
            <button
              type="button"
              class="small"
              aria-label={`${nameOf(pid)}: back to the collection's colour`}
              onclick={() => setPlace(pid, null)}>Remove</button
            >
          </li>
        {/each}
      </ul>
    {/if}
    <label class="search">
      <span>Colour a place</span>
      <input
        type="search"
        bind:value={q}
        disabled={atCap || !rows}
        placeholder={rows ? "Find by name" : rowsError ? "Places not read" : "Reading…"}
        aria-describedby="{id}-cap"
        data-testid="boundary-style-search"
      />
    </label>
    {#if matches.length}
      <ul class="matches">
        {#each matches as m (m.id)}
          <li>
            <button type="button" class="match" onclick={() => addPlace(m.id)}
              >{m.name || m.id}</button
            >
          </li>
        {/each}
      </ul>
    {:else if q.trim() && rows && !atCap}
      <p class="note">No place matches.</p>
    {/if}
    <p class="note" id="{id}-cap" data-testid="boundary-style-cap">
      {refused ?? placeCapWords(own.length)}
    </p>
  </fieldset>

  <button
    type="button"
    class="reset"
    disabled={resolved.isDefault}
    data-testid="boundary-style-reset"
    onclick={() => onchange(null)}>Back to the default style</button
  >
</div>

<style>
  .ovstyle {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .title {
    margin: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    min-width: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--space-1);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
  }
  .radio {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    cursor: pointer;
  }
  .ramps .radio {
    width: 100%;
  }
  .radio.disabled {
    color: var(--text-secondary);
    cursor: not-allowed;
  }
  .note {
    margin: 0;
    width: 100%;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .swatches {
    align-items: center;
  }
  .sw {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 26px;
    cursor: pointer;
  }
  .chip {
    width: 20px;
    height: 20px;
    border-radius: 4px;
    border: 1px solid var(--border-control);
  }
  .row2 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    width: 100%;
  }
  .sw-default {
    width: auto;
    display: inline-flex;
    gap: var(--space-1);
  }
  .sw input:checked + .chip {
    outline: 2px solid var(--text-primary);
    outline-offset: 1px;
  }
  .sw input:focus-visible + .chip {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
  .own {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    cursor: pointer;
  }
  /* outline and fill: the legend on the line of its three choices */
  .steps legend {
    float: left;
    width: 4.5em;
    margin: 0;
    padding-top: 2px;
  }
  input[type="color"] {
    flex: none;
    width: 32px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--border-control);
    border-radius: 4px;
    background: none;
    cursor: pointer;
  }
  .ramp .strip {
    flex: none;
    width: 56px;
    height: 12px;
    border-radius: 3px;
    border: 1px solid var(--border-control);
  }
  .step {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    cursor: pointer;
  }
  .places ul {
    list-style: none;
    margin: 0;
    padding: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .places li {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .pname {
    flex: 1 1 auto;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .search {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .search input {
    min-height: 28px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--surface-panel, transparent);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
  }
  .search input:disabled {
    opacity: 0.6;
  }
  .match,
  .small,
  .reset {
    min-height: 26px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-pill);
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
    text-align: left;
  }
  .match {
    width: 100%;
    border-radius: var(--radius-control);
  }
  .reset {
    align-self: flex-start;
  }
  .reset:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .match:hover,
  .small:hover,
  .reset:hover:not(:disabled) {
    background: var(--fill-control);
  }
  .match:focus-visible,
  .small:focus-visible,
  .reset:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
  }
</style>
