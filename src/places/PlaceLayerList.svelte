<script lang="ts">
  // The Layers panel's "Place boundaries" section (the `data-overlays` stack row's body, in every lens since
  // 0.18.0): one line on what they are, then only the gazetteer collections that are drawn, one row each (colour
  // swatch, title, "all 18" or "2 of 18", about, remove), or "None drawn yet.", then "Add boundaries" and the
  // line that points to Summarize. "Add boundaries" opens the place picker on
  // its chooser (every collection, grouped by authority); a row's count reopens it on that collection's
  // places. The picker ends in Draw (the collection drawn: all its places or the ticked ones) or Summarize
  // these (the ticked places added to the Summarize list, then Summarize opens). State and rules are in
  // `overlays.svelte.ts` / `overlays.ts` and `pickerHost.ts` (the lazy kit); this file only renders them.
  import { tick } from "svelte";
  import type { PlaceOverlays } from "./overlays.svelte";
  import { drawnLayers, rowCountWords, swatchColor, type OverlayLayer } from "./overlays";
  import { styleWords, swatchBackground } from "./overlayLook";
  import Popover from "../lib/ui/Popover.svelte";
  import { loadPickerClient, loadPickerKit, loadPickerRows, type PickerKit } from "./pickerKit";
  import Icon from "../lib/ui/Icon.svelte";
  import { notify } from "../lib/ui/announcer";
  import type { SelStore } from "../lib/state/sel.svelte";
  import type { PlacesClient } from "@oceanmetrics/places-ui";
  import type { PickerResult } from "./pickerHost";
  import LayerInfoModal from "./LayerInfoModal.svelte";
  import { INSTANCE } from "../lib/brand/instance";

  interface Props {
    overlays: PlaceOverlays;
    /** the link's state, for Summarize these (the ticked places go into `#pl=`); without it the picker offers
     * Draw alone. */
    selStore?: SelStore;
    /** opens the Summarize tool; without it the helper line names Summarize in plain text. */
    onOpenSummarize?: () => void;
  }
  let { overlays, selStore, onOpenSummarize }: Props = $props();

  const drawn = $derived(drawnLayers(overlays.layers, overlays.on));

  // ---- the style control: one popover per row, its editor a lazy chunk loaded on the first open ----
  let styleSlug = $state<string | null>(null);
  type Editor = typeof import("./OverlayStyleEditor.svelte").default;
  let StyleEditor = $state.raw<Editor | null>(null);
  async function toggleStyle(slug: string, open: boolean) {
    if (!open) {
      if (styleSlug === slug) styleSlug = null;
      return;
    }
    // the editor first, then open: the popover measures where it fits with its content in it
    try {
      StyleEditor ??= (await import("./OverlayStyleEditor.svelte")).default;
      // the row to the top of its panel or sheet, so the popover opens below it with the most room
      document
        .querySelector(`[data-testid="boundary-row"][data-slug="${CSS.escape(slug)}"]`)
        ?.scrollIntoView({ block: "start" });
      styleSlug = slug;
    } catch {
      notify("The style control could not be loaded. Try again.");
    }
  }

  // the layer whose info dialog is open (one dialog, re-pointed per layer; created on first use)
  let infoSlug = $state<string | null>(null);

  // ---- the place picker: on its chooser ("Add boundaries") or on one collection (a row's count) ----
  // (`<om-place-picker>` of @oceanmetrics/places-ui in `PlacePickerDialog.svelte`, all of it one lazy kit). Draw takes a
  // collection whole (`ov=<slug>`, no `ovp=`/`ovx=`), so Choose all here chooses it as one entry
  // (`chooseAll="collection"`, 0.16.0); Summarize's picker keeps choosing places one by one under its cap.
  let pick = $state<{
    start: "chooser" | "places";
    slug: string | null;
    client: PlacesClient;
    /** the slugs on offer in the chooser's order */
    order: string[];
  } | null>(null);
  let kit = $state.raw<PickerKit | null>(null);
  let pickOpener: HTMLElement | null = null;

  // every listed collection (and an unlisted one while a link has it on), in the panel's order
  const offered = $derived(overlays.groups.flatMap((g) => g.layers));
  const pickSlugs = $derived(kit && pick ? kit.host.offeredSlugs(offered) : []);
  const pickSlug = $derived(
    kit && pick ? (pick.slug ?? kit.host.firstPickSlug(pick.order, kit.host.lastPick())) : null,
  );
  /** the Layers panel draws every kind of place */
  const PICK_KINDS = ["polygon", "line", "point"] as const;
  const layerOf = (slug: string): OverlayLayer | undefined =>
    overlays.layers.find((l) => l.slug === slug);

  async function openPicker(start: "chooser" | "places", slug: string | null, opener: HTMLElement) {
    pickOpener = opener;
    try {
      kit ??= await loadPickerKit();
      // the app's gazetteer client (the element marks the collections the map draws, `drawn`)
      const client = await loadPickerClient();
      const order = await kit.host.chooserSlugs(client, kit.host.offeredSlugs(offered), PICK_KINDS);
      pick = { start, slug, client, order };
    } catch {
      pick = null;
      notify("The place picker could not be loaded. Try again.");
    }
  }

  function closePicker() {
    pick = null;
    const opener = pickOpener;
    pickOpener = null;
    // the dialog gave focus back as it closed; this holds when the row was redrawn meanwhile (a row that
    // was added, or the "Add boundaries" button that moved below it)
    void tick().then(() => {
      if (opener?.isConnected) opener.focus();
    });
  }

  function applyPicker(results: PickerResult[], shown: string, action: string) {
    if (!kit) return;
    const host = kit.host;
    host.rememberPick(shown);
    const layer = layerOf(shown);
    const result = results.find((r) => r.slug === shown);
    if (action === host.DRAW) {
      if (!layer || !result) return;
      const choice = host.drawChoice(result);
      if (typeof choice === "object" && "tooMany" in choice) return;
      overlays.choose(layer.slug, choice);
      notify(host.drawWords(choice, layer.label, overlays.countWords(layer)));
      return;
    }
    if (action === host.SUMMARIZE && selStore) {
      const areas = results.filter((r) => isArea(r.slug));
      const out = host.summarizeIntoLink(selStore.sel.pl, areas);
      if (out.select !== null) selStore.set({ pl: out.pl, sel: `place:${out.select}` });
      notify(
        out.change.refused
          ? `${host.changeWords(out.change)} ${out.change.refused}`
          : host.changeWords(out.change),
      );
      onOpenSummarize?.();
    }
  }

  const isArea = (slug: string): boolean => {
    const l = layerOf(slug);
    return !!l && !!kit && kit.host.isAreaLayer(l);
  };
</script>

<div class="place-layers" data-testid="place-layers">
  <p class="note" data-testid="boundaries-what">
    Boundaries of named places, such as EEZs, sanctuaries and protected areas, from the
    <a href={INSTANCE.places.site} target="_blank" rel="noopener">places gazetteer</a>.
  </p>
  {#if overlays.phase === "loading" && !overlays.layers.length}
    <p class="note" role="status">Loading the boundaries…</p>
  {:else if overlays.phase === "error"}
    <p class="note" role="alert">
      The boundaries could not be loaded ({overlays.error}).
      <button type="button" class="retry" onclick={() => overlays.reload()}>Retry</button>
    </p>
  {:else}
    {#if drawn.length}
      <ul class="rows" aria-label="Boundaries on the map">
        {#each drawn as layer, index (layer.slug)}
          {@const count = rowCountWords(layer, overlays.subsets)}
          {@const style = overlays.resolvedStyle(layer.slug)}
          <li class="row" data-testid="boundary-row" data-slug={layer.slug}>
            <!-- the swatch is the button that opens the style control (0.11.0): one colour, a ramp's
                 gradient, and a mark when single places have their own colour -->
            <span class="style-slot" data-testid="boundary-style">
              <Popover
                label={`Style of ${layer.label}: ${style ? styleWords(style) : "one colour"}. Change style`}
                triggerClass="style-trigger"
                bind:open={() => styleSlug === layer.slug, (v) => void toggleStyle(layer.slug, v)}
              >
                {#snippet trigger()}
                  <span
                    class="swatch"
                    style:background={style ? swatchBackground(style) : swatchColor(layer)}
                    aria-hidden="true"
                  ></span>
                  {#if style && Object.keys(style.places).length}
                    <span class="mark" aria-hidden="true" data-testid="boundary-style-mark"></span>
                  {/if}
                {/snippet}
                {#if styleSlug === layer.slug && StyleEditor && style}
                  <StyleEditor
                    {layer}
                    {index}
                    resolved={style}
                    style={overlays.styles[layer.slug]}
                    onchange={(next) => overlays.setStyle(layer.slug, next)}
                  />
                {/if}
              </Popover>
            </span>
            <span class="label">{layer.label}</span>
            <button
              type="button"
              class="pick"
              class:pick--subset={overlays.subsetOf(layer.slug) !== null}
              aria-label={`Places of ${layer.label} drawn: ${count}. Choose places`}
              aria-haspopup="dialog"
              title="Choose which places are drawn"
              data-testid="place-layer-pick"
              data-slug={layer.slug}
              onclick={(e) => openPicker("places", layer.slug, e.currentTarget)}
            >
              {count}
            </button>
            <button
              type="button"
              class="icon"
              aria-label={`About ${layer.label}`}
              aria-haspopup="dialog"
              data-testid="place-layer-info"
              onclick={() => (infoSlug = layer.slug)}
            >
              <Icon name="info" size={14} />
            </button>
            <button
              type="button"
              class="icon"
              aria-label={`Remove ${layer.label} from the map`}
              data-testid="boundary-remove"
              onclick={() => overlays.toggle(layer.slug, false)}
            >
              <Icon name="close" size={14} />
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="note" data-testid="boundaries-none">None drawn yet.</p>
    {/if}
    <div class="adds">
      <button
        type="button"
        class="add"
        aria-haspopup="dialog"
        disabled={!offered.length}
        data-testid="boundaries-add"
        onclick={(e) => openPicker("chooser", null, e.currentTarget)}>Add boundaries</button
      >
      {#if drawn.length > 1}
        <button type="button" class="clear" onclick={() => overlays.clear()}>Remove all</button>
      {/if}
    </div>
  {/if}

  <p class="note" data-testid="boundaries-help">
    They are drawn to look at. To compute over places, use
    <span class="nowrap"
      >{#if onOpenSummarize}<button type="button" class="link" onclick={onOpenSummarize}
          >Summarize</button
        >{:else}Summarize{/if}.</span
    >
  </p>

  {#if infoSlug}
    <LayerInfoModal
      open={true}
      slug={infoSlug}
      manifest={overlays.manifestRow(infoSlug) ?? null}
      onclose={() => (infoSlug = null)}
    />
  {/if}

  {#if pick && kit && pickSlug}
    {@const host = kit.host}
    {@const theme = host.pickerTheme(document.documentElement.dataset.theme)}
    <kit.Picker
      open={true}
      title={pick.start === "chooser" ? "Add boundaries" : "Places to draw"}
      client={pick.client}
      slugs={pickSlugs}
      kinds={PICK_KINDS}
      slug={pickSlug}
      start={pick.start}
      {theme}
      colors={host.pickerColors(theme)}
      drawn={overlays.on}
      max={host.MAX_PICK}
      chooseAll="collection"
      loadRows={loadPickerRows}
      initial={(slug, rows) =>
        host.layerInitial(overlays.isOn(slug), overlays.subsetOf(slug), rows, slug)}
      actions={(results, shown) => {
        const all = host.pickerActions({
          host: "layers",
          results,
          shown,
          n: shown ? (layerOf(shown.slug)?.n ?? null) : null,
          places: host.placesOf(selStore?.sel.pl),
          summarizable: isArea,
        });
        return selStore ? all : all.filter((a) => a.id === host.DRAW);
      }}
      onapply={applyPicker}
      onclose={closePicker}
    />
  {/if}

  {#if overlays.credits.length}
    <div class="credits" data-testid="place-layer-credits">
      <h5>Boundary credits</h5>
      <ul>
        {#each overlays.credits as credit (credit.slug)}
          <li><span class="credit-title">{credit.title}:</span> {credit.attribution}</li>
        {/each}
      </ul>
    </div>
  {/if}
</div>

<style>
  .place-layers {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    color: var(--accent);
    text-decoration: underline;
    cursor: pointer;
  }
  .nowrap {
    white-space: nowrap;
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .note a {
    color: var(--text-link);
  }
  .credits h5 {
    margin: 0 0 var(--space-1);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }
  .rows {
    gap: 2px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 30px;
  }
  .style-slot {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
  }
  .style-slot :global(.style-trigger) {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-color: transparent;
    border-radius: var(--radius-control);
  }
  .style-slot :global(.style-trigger:hover) {
    border-color: var(--border-control);
    background: var(--fill-control);
  }
  .swatch {
    width: 16px;
    height: 16px;
    border-radius: 3px;
    border: 1px solid var(--border-control);
  }
  /* single places in their own colour: a small dot on the swatch's corner (the name says so in words) */
  .mark {
    position: absolute;
    right: 0;
    top: 0;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--text-primary);
    border: 1.5px solid var(--surface-raised);
  }
  .place-layers .style-slot :global(.popover) {
    width: min(288px, calc(100vw - 40px));
  }
  .label {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .icon {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--icon-muted);
    cursor: pointer;
  }
  .icon:hover {
    color: var(--text-primary);
    background: var(--fill-control);
  }
  .pick {
    flex: none;
    min-height: 24px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-pill);
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    white-space: nowrap;
    cursor: pointer;
  }
  .pick:hover {
    color: var(--text-primary);
    background: var(--fill-control);
  }
  .pick--subset {
    border-color: var(--border-accent);
    color: var(--text-primary);
    font-weight: 600;
  }
  .adds {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .add,
  .retry,
  .clear {
    min-height: 28px;
    padding: 0 var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-pill);
    background: var(--fill-control);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .add {
    border-color: var(--border-accent);
    font-weight: 600;
  }
  .add:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .clear {
    background: none;
    font-size: var(--text-xs);
    min-height: 24px;
  }
  .link:focus-visible,
  .icon:focus-visible,
  .pick:focus-visible,
  .add:focus-visible,
  .clear:focus-visible,
  .retry:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
  }
  .credits li {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    margin-bottom: var(--space-1);
  }
  .credit-title {
    font-weight: 600;
  }
</style>
