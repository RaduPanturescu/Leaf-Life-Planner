<script lang="ts">
  import { planner } from './planner.svelte';
  import { occurrenceCompleted } from './domain';
  const p = planner();
  const messages = $derived.by(() => {
    const today = p
      .entries(p.today)
      .filter((entry) => !occurrenceCompleted(entry))
      .map((r) => ({ text: r.title, number: r.number, total: r.total }));
    const lines = [
      { ...(today[0] ?? { text: 'Nothing planned' }), text: 'Today: ' + (today[0]?.text ?? 'Nothing planned') },
      ...today.slice(1)
    ];
    if (p.data.demo)
      lines.unshift({ text: 'Preview: loans and their payment transactions are saved on this device; other changes are not saved.', number: undefined, total: undefined });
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
    {#each messages as message}<span class="ticker-message">{message.text}{#if message.number} <span aria-hidden="true">{message.number}/{message.total}</span><span class="sr-only"> occurrence {message.number} of {message.total}</span>{/if}</span>{/each}
  </span>
</div>
