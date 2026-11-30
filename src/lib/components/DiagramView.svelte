<script lang="ts">
  import DOMPurify from 'dompurify';
  import type { DiagramPart } from '../chatModel';

  let { part }: { part: DiagramPart } = $props();
  let el = $state<HTMLDivElement>();

  const label = $derived(part.title ? `Diagram: ${part.title}` : 'Diagram');

  // Pele draws the model's Mermaid text as SVG shapes and text. Its output is a string, so the
  // same rules as the Markdown renderer apply: sanitize before it enters the document.
  // `foreignObject` (HTML math labels), raster images, external use references and links stay out;
  // the diagram's geometry, labels and theme variables survive.
  const purify = (svg: string) => {
    const clean = DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ['foreignObject', 'image', 'use', 'a'],
    });
    // DOMPurify drops `role` on SVG elements; the diagram is a picture for assistive technology.
    return clean.replace('<svg ', '<svg role="img" ');
  };

  let peleError = $state<string | null>(null);

  $effect(() => {
    if (!el) return;
    const host = el;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void (async () => {
      const pele = await import('pele');
      if (cancelled) return;
      peleError = null;
      let svg: string;
      try {
        // The panel gives the diagram its width; pele wraps or turns what does not fit.
        svg = pele.render(part.diagram, { maxWidth: Math.max(host.clientWidth, 240) }).svg;
      } catch (e) {
        // Parse errors quote the diagram text, so they go in as text, never as HTML.
        peleError = e instanceof Error ? e.message : String(e);
        return;
      }
      if (cancelled) return;
      host.innerHTML = purify(svg);
      const node = host.querySelector('svg');
      // Wide diagrams shrink to the panel as charts do; the zoom controls open the natural size.
      if (node) {
        node.setAttribute('aria-label', label);
        const zoom = pele.enableZoom(host, { controls: true });
        zoom.refresh();
        cleanup = () => zoom.destroy();
      }
    })().catch((e) => console.warn('The diagram could not be drawn.', e));
    return () => {
      cancelled = true;
      cleanup?.();
      host.innerHTML = '';
    };
  });
</script>

<figure class="rounded-md border border-rule bg-sunken px-6 pt-6 pb-4">
  {#if part.title}
    <figcaption class="mb-4">
      <p class="text-lg font-semibold whitespace-pre-wrap [overflow-wrap:anywhere]">{part.title}</p>
    </figcaption>
  {/if}
  {#if peleError}
    <div class="py-2" role="alert">
      <p class="text-sm text-danger">The diagram could not be drawn.</p>
      <pre class="mt-2 max-h-32 overflow-auto rounded border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs break-all whitespace-pre-wrap text-muted">{peleError}</pre>
      <details class="group mt-2">
        <summary class="cursor-pointer text-xs text-faint select-none hover:text-ink">Diagram source</summary>
        <pre class="mt-1 max-h-48 overflow-auto rounded border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs break-all whitespace-pre-wrap text-muted">{part.diagram}</pre>
      </details>
    </div>
  {:else}
    <div bind:this={el} class="pele-box w-full"></div>
  {/if}
</figure>

<style>
  /* Pele reads its theme from CSS variables; the paper-and-ink tokens apply in both modes. */
  .pele-box {
    --pele-bg: var(--c-field);
    --pele-fg: var(--c-ink);
    --pele-muted: var(--c-muted);
    --pele-line: var(--c-ink);
    --pele-surface: var(--c-field);
    --pele-surface-alt: var(--c-canvas);
    --pele-border: var(--c-rule);
    --pele-accent: var(--c-accent);
    --pele-error: var(--c-danger);
    --pele-font: var(--font-sans);
    --pele-font-mono: var(--font-mono);
    --pele-series-1: #1c4592;
    --pele-series-2: #a43020;
    --pele-series-3: #126042;
    --pele-series-4: #c08a2a;
    --pele-series-5: #5a4691;
    --pele-series-6: #2f7f86;
    --pele-series-7: #8a4a12;
    --pele-series-8: #6b7a2a;
  }
  :global(.dark) .pele-box {
    --pele-series-1: #9db8ff;
    --pele-series-2: #ff8f7a;
    --pele-series-3: #74d3a4;
    --pele-series-4: #e9c77f;
    --pele-series-5: #c3b1f5;
    --pele-series-6: #7cc4cc;
    --pele-series-7: #f0ae6e;
    --pele-series-8: #b8c97a;
  }
  .pele-box :global(svg.pele) {
    margin-inline: auto;
    display: block;
  }
  /* The zoom buttons print on the paper, not over the text. */
  .pele-box :global(.pele-zoom button) {
    color: var(--c-ink);
  }
</style>
