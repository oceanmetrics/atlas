<script lang="ts">
  // "Add a layer from a URL" (0.20.0, as the places site's UrlLayerForm.svelte): a box for the address of an ERDDAP
  // griddap dataset or a Copernicus Marine product, read in the browser (a line says what is being read, a sentence
  // says why one cannot be: a tabledap address, a server that does not answer), then a variable and, where the data has
  // more than one level, a depth; "Draw it" hands them to the section, which writes `layer=`, `src=` and `lvl=`. what a
  // server says is shown as text, never as markup. no rules here (urlLayer.ts, the package's readers).
  import type { Pasted } from "../lib/datalayer/urlLayer";

  let {
    url,
    onpick,
    onclose,
  }: {
    url: typeof import("../lib/datalayer/urlLayer");
    onpick: (v: { layer: string; src: string; lvl: number | null }) => void;
    onclose: () => void;
  } = $props();

  let text = $state("");
  let stage = $state<"idle" | "reading" | "ready" | "error">("idle");
  let line = $state("");
  let got = $state.raw<Pasted | null>(null);
  let choice = $state("");
  let level = $state("");
  let seq = 0;
  let input = $state<HTMLInputElement>();
  $effect(() => {
    input?.focus();
  });

  async function read(e: SubmitEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    const mine = ++seq;
    stage = "reading";
    got = null;
    line = url.reading(t) ?? "Reading…";
    try {
      const p = await url.read(t);
      if (mine !== seq) return;
      got = p;
      choice = p.preset ?? p.choices[0]?.value ?? "";
      level = "";
      stage = "ready";
    } catch (err) {
      if (mine !== seq) return;
      stage = "error";
      line = String((err as Error)?.message ?? err);
    }
  }
  const groups = $derived(got ? [...new Set(got.choices.map((c) => c.group ?? ""))] : []);
  const levels = $derived(
    !got
      ? []
      : got.kind === "erddap"
        ? got.levels
        : url.depthChoices(got.choices.find((c) => c.value === choice)?.depths ?? []),
  );
  // a new variable may have other levels: back to the top one
  $effect(() => {
    void choice;
    level = "";
  });
  const draw = () => {
    if (got && choice)
      onpick({ layer: choice, src: got.src, lvl: level === "" ? null : Number(level) });
  };
</script>

<form
  class="url"
  aria-label="Add a layer from a URL"
  onsubmit={read}
  data-testid="data-layer-url-form"
>
  <label class="field">
    <span class="field-label">Address of a dataset</span>
    <input
      bind:this={input}
      class="control"
      type="url"
      inputmode="url"
      autocomplete="off"
      spellcheck="false"
      bind:value={text}
      placeholder="https://coastwatch.pfeg.noaa.gov/erddap/griddap/jplMURSST41.html"
    />
  </label>
  <div class="acts">
    <button class="btn" type="submit" disabled={stage === "reading" || !text.trim()}>Read it</button
    >
    <button class="btn" type="button" onclick={onclose}>Cancel</button>
  </div>
  <p class="note">
    Paste the address of {url.LAYER_URL_HINT}. It is read in your browser from its own server.
  </p>
  {#if stage === "reading" || stage === "error"}
    <p
      class="said"
      class:problem={stage === "error"}
      role={stage === "error" ? "alert" : "status"}
      data-testid="data-layer-url-said"
    >
      {line}
    </p>
  {/if}
  {#if stage === "ready" && got}
    <p class="said" role="status" data-testid="data-layer-url-said">{got.title}, from {got.host}</p>
    <div class="acts">
      <label class="field">
        <span class="field-label">Variable</span>
        <select class="control" bind:value={choice}>
          {#each groups as g (g)}
            <optgroup label={g}>
              {#each got.choices.filter((c) => (c.group ?? "") === g) as c (c.value)}
                <option value={c.value} title={c.code}>{c.label}</option>
              {/each}
            </optgroup>
          {/each}
        </select>
      </label>
      {#if levels.length}
        <label class="field">
          <span class="field-label">Depth</span>
          <select class="control" bind:value={level}>
            {#each levels as l (l.value)}<option value={l.value}>{l.label}</option>{/each}
          </select>
        </label>
      {/if}
      <button
        class="btn"
        type="button"
        disabled={!choice}
        onclick={draw}
        data-testid="data-layer-url-draw">Draw it</button
      >
    </div>
  {/if}
</form>

<style>
  .url {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .field-label,
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-2);
  }
  .control,
  .btn {
    max-width: 100%;
    min-height: 32px;
    padding: 4px var(--space-2);
    font: inherit;
    font-size: var(--text-sm);
    color: var(--text-primary);
    background: var(--surface-raised);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
  }
  .btn {
    cursor: pointer;
  }
  .control:focus-visible,
  .btn:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
  .said {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-primary);
    overflow-wrap: anywhere;
  }
  .problem {
    padding: 4px var(--space-2);
    border: 1px solid var(--border-control);
    border-left: 3px solid var(--focus-ring);
    border-radius: var(--radius-control);
  }
</style>
