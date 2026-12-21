<script lang="ts">
  // The Report tool: the printable report (`report.html`) on the places of Summarize. 0.18.0: the places are
  // chosen in Summarize (its Places view is the MarineSensitivity Places flow, `ReportPlaces.svelte`, as on the
  // OceanMetrics rail), so this pane is the report alone: what it will cover (the subject sentence), the last
  // clicked place with Add to places, Open report, the way back to Summarize and "Reports opened this
  // session". R4-D's rules stand: one pane, no sub-tabs, Open report the primary action. A plain component (not
  // inlined into Shell.svelte) so its anchors need no stub in index.html's static skeleton
  // (`shell-invariants.test.ts` scans only Shell.svelte + TopBarActions.svelte).
  import Icon from "../lib/ui/Icon.svelte";
  import { reportSubjectSentence, type ReportSubject } from "../lib/state/subjects";
  import type { Sel } from "../lib/state/types";
  import {
    loadRecentReports,
    recordRecentReport,
    reportAction,
    reportOpenEnabled,
    type RecentReport,
  } from "./report";

  interface Props {
    sel: Sel;
    ver: string | null;
    /** the SAME `reportSubjects()` result the Table's subject line reads. */
    subject: ReportSubject;
    /** `lastClicked.ts#lastClickedLabel` -- `null` hides the Last-clicked row. */
    lastClickedLabel: string | null;
    onAddLastClicked: () => void;
    /** #10: the clicked cell encoded as a one-place `#pl=` token (Shell.svelte), so Open report
     * can report on it; `null` for no cell click or while the place codec is still loading. */
    lastClickedPl?: string | null;
    /** opens Summarize on its Places view, where the places are chosen. */
    onChoosePlaces: () => void;
  }

  let {
    sel,
    ver,
    subject,
    lastClickedLabel,
    onAddLastClicked,
    lastClickedPl = null,
    onChoosePlaces,
  }: Props = $props();

  function storage(): Storage | null {
    try {
      return window.sessionStorage;
    } catch {
      return null; // private mode / storage disabled -- chrome, not correctness
    }
  }

  let recents = $state<RecentReport[]>(loadRecentReports(storage()));

  const action = $derived(reportAction(sel, ver, lastClickedPl));
  const enabled = $derived(reportOpenEnabled(action));

  function openReport() {
    if (action.kind !== "open") return;
    // window.open() runs SYNCHRONOUSLY in the click handler, no `await` before it, or the popup
    // blocker treats the tab as not user-initiated (report-model.md, windowOpenSync.wiring.test.ts).
    window.open(action.href, "_blank", "noopener");
    recents = recordRecentReport(storage(), { href: action.href, label: action.label });
  }
</script>

<div class="report-tool" data-testid="report-tool">
  <p class="report-what">
    A printable report of the scores, species and maps of your places: print it, or download it as a
    web page, a Word document or a data package.
  </p>
  <p class="report-subject-sentence" data-testid="report-subject-sentence">
    {reportSubjectSentence(subject)}
  </p>
  {#if lastClickedLabel}
    <div class="last-clicked" data-testid="report-last-clicked">
      <span>Last clicked: {lastClickedLabel}</span>
      <button type="button" class="secondary" onclick={onAddLastClicked}>Add to places</button>
    </div>
  {/if}
  <div class="report-actions">
    <button
      type="button"
      class="report-primary"
      data-testid="open-report"
      disabled={!enabled}
      onclick={openReport}
    >
      <Icon name="report" size={16} />Open report
    </button>
    <button
      type="button"
      class="secondary"
      data-testid="report-choose-places"
      onclick={onChoosePlaces}
    >
      <Icon name="places" size={16} />Choose places in Summarize
    </button>
  </div>
  {#if recents.length}
    <h4 class="recents-heading">Reports opened this session</h4>
    <ul class="report-recent">
      {#each recents as r (r.href)}
        <li><a href={r.href} target="_blank" rel="noopener">{r.label}</a></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .report-tool {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .report-what,
  .report-subject-sentence {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }

  .report-subject-sentence {
    color: var(--text-primary);
  }

  .last-clicked {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-card);
    font-size: var(--text-sm);
  }

  .report-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .secondary {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--size-touch);
    padding: 0 var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }

  .secondary:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .report-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    height: var(--size-touch);
    padding: 0 var(--space-4);
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: var(--fill-accent);
    color: var(--text-on-accent);
    font: inherit;
    cursor: pointer;
  }

  .report-primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .report-primary:focus-visible,
  .report-recent a:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .recents-heading {
    margin: 0 0 var(--space-1);
    font-size: var(--text-sm);
    font-weight: 600;
  }

  .report-recent {
    list-style: none;
    margin: 0 0 var(--space-2);
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .report-recent a {
    color: var(--text-link);
    font-size: var(--text-sm);
  }
</style>
