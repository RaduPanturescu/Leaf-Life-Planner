<script lang="ts">
  import { planner } from './planner.svelte';
  import { occurrenceCompleted } from './domain';
  const p = planner();
  const messages = $derived.by(() => {
    const today = p
      .entries(p.today)
      .filter((entry) => !occurrenceCompleted(entry))
      .map((r) => r.title);
    const lines = ['Today: ' + (today[0] ?? 'Nothing planned'), ...today.slice(1)];
    if (p.data.demo)
      lines.unshift('Preview: loans and their payment transactions are saved on this device; other changes are not saved.');
    return lines;
  });
  function speed(node: HTMLElement) {
    const observer = new ResizeObserver(
      () => (node.style.animationDuration = node.scrollWidth / 48 + 's')
    );
    observer.observe(node);
    return () => observer.disconnect();
  }
</script>

<div id="preview-ticker" class="preview-ticker" role="status">
  <span {@attach speed}>
    {#each messages as message}<span class="ticker-message">{message}</span>{/each}
  </span>
</div>
