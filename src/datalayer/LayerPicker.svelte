<script lang="ts">
  // the environmental layer's picker (0.22.0): a button with the current choice that opens a popover (Popover.svelte,
  // on the side with more room, its height the room left) holding a filter field and the list. the field is a
  // combobox over a listbox: the arrow keys move the active entry, Enter chooses it, Escape closes the popover and
  // focus goes back to the button (Popover.svelte's own). the rules are ../lib/datalayer/picker.ts (the place
  // picker's filter and stepping); the look is the Atlas's palette listbox (lens/scores/LayersPanel.svelte).
  import { tick } from "svelte";
  import Icon from "../lib/ui/Icon.svelte";
  import Popover from "../lib/ui/Popover.svelte";
  import { uid } from "../lib/ui/uid";
  import {
    filterPick,
    PICK_ACTION,
    pickOrder,
    stepPick,
    type PickGroup,
  } from "../lib/datalayer/picker";

  let {
    label,
    value,
    shown,
    groups,
    onpick,
    action = null,
    noun = "layer",
    testid,
  }: {
    /** what is picked ("Layer", "Depth"): the field's and the list's name */
    label: string;
    value: string;
    /** the button's words for the current choice */
    shown: string;
    groups: readonly PickGroup[];
    onpick: (value: string) => void;
    /** an entry after the list that is not a choice ("Add a layer from a URL") */
    action?: { label: string; run: () => void } | null;
    /** what one entry is, for "No layer matches" */
    noun?: string;
    testid?: string;
  } = $props();

  const id = uid("lp");
  let open = $state(false);
  let q = $state("");
  let active = $state<string | null>(null);
  let field = $state<HTMLInputElement | undefined>();

  const listed = $derived(filterPick(groups, q));
  const order = $derived(pickOrder(listed, !!action));
  const optId = (v: string) => `${id}-${v === PICK_ACTION ? "act" : order.indexOf(v)}`;

  // each opening starts with an empty filter, the current choice active and the field focused
  $effect(() => {
    if (!open) return;
    q = "";
    active = value;
    tick().then(() => {
      field?.focus({ preventScroll: true });
      show(value);
    });
  });
  // a filter that leaves the active entry out moves it to the first one left
  $effect(() => {
    if (active !== null && !order.includes(active)) active = order[0] ?? null;
  });

  function show(v: string | null) {
    if (v !== null) document.getElementById(optId(v))?.scrollIntoView({ block: "nearest" });
  }

  function key(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (active !== null) choose(active);
      return;
    }
    const next = stepPick(order, active, e.key);
    if (next === null) return;
    e.preventDefault();
    active = next;
    show(next);
  }

  function choose(v: string) {
    open = false;
    if (v === PICK_ACTION) action?.run();
    else if (v !== value) onpick(v);
  }
</script>

<div class="lp-field">
  <span class="lp-label" id={`${id}-label`}>{label}</span>
  <Popover label={`${label}: ${shown}`} triggerClass="lp-trigger" bind:open matchTriggerWidth fill>
    {#snippet trigger()}
      <span class="lp-shown" data-testid={testid}>{shown}</span>
      <Icon name="chevronDown" size={14} />
    {/snippet}
    <input
      bind:this={field}
      bind:value={q}
      class="lp-filter"
      type="text"
      role="combobox"
      autocomplete="off"
      spellcheck="false"
      placeholder="Filter by name or code"
      aria-label={`Filter the ${label.toLowerCase()} list`}
      aria-expanded={open}
      aria-controls={`${id}-list`}
      aria-autocomplete="list"
      aria-activedescendant={active !== null && open ? optId(active) : undefined}
      data-testid={testid ? `${testid}-filter` : undefined}
      onkeydown={key}
    />
    <div class="lp-list" role="listbox" id={`${id}-list`} aria-labelledby={`${id}-label`}>
      {#each listed as g, gi (g.label)}
        <div
          role="group"
          aria-labelledby={g.label ? `${id}-g${gi}` : undefined}
          aria-label={g.label ? undefined : label}
        >
          {#if g.label}<div class="lp-group" id={`${id}-g${gi}`}>{g.label}</div>{/if}
          {#each g.choices as c (c.value)}
            <div
              class="lp-option"
              class:lp-option--active={active === c.value}
              role="option"
              id={optId(c.value)}
              tabindex="-1"
              aria-selected={c.value === value}
              title={c.code}
              onpointerdown={(e) => e.preventDefault()}
              onpointermove={() => (active = c.value)}
              onclick={() => choose(c.value)}
              onkeydown={key}
            >
              <span class="lp-option-name">{c.label}</span>
              {#if c.value === value}<Icon name="check" size={14} />{/if}
            </div>
          {/each}
        </div>
      {/each}
      {#if !listed.length}<p class="lp-none">No {noun} matches the filter.</p>{/if}
      {#if action}
        <div
          class="lp-option lp-action"
          class:lp-option--active={active === PICK_ACTION}
          role="option"
          id={optId(PICK_ACTION)}
          tabindex="-1"
          aria-selected="false"
          data-testid={testid ? `${testid}-action` : undefined}
          onpointerdown={(e) => e.preventDefault()}
          onpointermove={() => (active = PICK_ACTION)}
          onclick={() => choose(PICK_ACTION)}
          onkeydown={key}
        >
          {action.label}
        </div>
      {/if}
    </div>
  </Popover>
</div>

<style>
  .lp-field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .lp-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  /* the palette picker's button (lens/scores/LayersPanel.svelte `.ramp-trigger`): a select-shaped row. two classes and
     the element, or Popover.svelte's own scoped `.popover-trigger` (no background, no padding) wins */
  :global(button.popover-trigger.lp-trigger) {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: var(--size-touch);
    padding: 0 var(--space-2);
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    text-align: left;
  }
  .lp-shown {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .lp-filter {
    flex: none;
    min-height: 32px;
    margin-bottom: var(--space-1);
    padding: 4px var(--space-2);
    font: inherit;
    font-size: var(--text-sm);
    color: var(--text-primary);
    background: var(--surface-sunken);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
  }
  .lp-filter:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 0;
  }
  .lp-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* a dataset's heading, its variables indented under it */
  .lp-group {
    padding: var(--space-2) var(--space-2) 2px;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
  }
  .lp-group ~ .lp-option {
    padding-left: var(--space-4);
  }
  .lp-option {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-control);
    color: var(--text-primary);
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .lp-option[aria-selected="true"] {
    font-weight: 600;
  }
  .lp-option--active {
    background: var(--fill-control);
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }
  .lp-option-name {
    flex: 1 1 auto;
    min-width: 0;
  }
  .lp-action {
    margin-top: var(--space-1);
    border-top: 1px solid var(--divider);
    border-radius: 0;
    color: var(--text-link);
  }
  .lp-none {
    margin: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
</style>
