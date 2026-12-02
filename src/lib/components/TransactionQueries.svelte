<script lang="ts">
  import { X } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { placePopup, type PopupAnchor } from './ui/popup';

  let { anchor, queries, onclose }: { anchor: PopupAnchor; queries: string[]; onclose: () => void } = $props();
  let panel: HTMLDivElement;

  onMount(() => panel.focus());

  function close() {
    if (anchor instanceof HTMLElement) anchor.focus({ preventScroll: true });
    onclose();
  }

  function key(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }
</script>

<div
  bind:this={panel}
  class="popover fixed z-menu w-[34rem] overflow-auto p-0 motion-safe:animate-popover-in"
  role="dialog"
  aria-label="Queries in the open transaction"
  tabindex="-1"
  use:placePopup={{ anchor, align: 'start', dismiss: onclose }}
  onkeydown={key}
>
  <div class="flex items-center gap-2 border-b border-line px-3 py-2">
    <div class="min-w-0 flex-1">
      <div class="text-sm font-medium text-ink">Transaction queries</div>
      <div class="text-xs text-muted">Successful statements in the open transaction, oldest first.</div>
    </div>
    <button class="btn btn-ghost size-6 p-0" title="Close" aria-label="Close transaction queries" onclick={close}><X size={13} /></button>
  </div>
  {#if queries.length}
    <ol class="max-h-80 overflow-auto py-1">
      {#each queries as query, i}
        <li class="flex gap-2.5 px-3 py-1.5 text-sm">
          <span class="w-6 shrink-0 pt-0.5 text-right font-mono text-xs text-faint tabular-nums">{i + 1}</span>
          <pre class="min-w-0 flex-1 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink">{query}</pre>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="px-3 py-3 text-sm text-muted">No queries have completed in this transaction yet.</p>
  {/if}
</div>
