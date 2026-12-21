<script lang="ts">
  /** Keep the formatted text selectable and roll only digits that change place value. */
  let { value }: { value: string | number } = $props();
  const text = $derived(String(value));
  const amount = $derived(Number(text.replace(/−/g, '-').replace(/[^\d.-]/g, '')));
  let root: HTMLSpanElement;
  let previous: string | undefined;
  let previousAmount = 0;
  $effect(() => {
    const old = previous;
    const up = amount >= previousAmount;
    previous = text;
    previousAmount = amount;
    if (!old || old === text || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const node of root.querySelectorAll<HTMLElement>('.digit')) {
      const place = Number(node.dataset.place);
      const before = old.at(-place);
      if (!before || !/\d/.test(before) || before === node.textContent) continue;
      for (const motion of node.getAnimations()) motion.cancel();
      node.dataset.old = before;
      node.style.setProperty('--from', up ? '-100%' : '100%');
      const animation = node.animate(
        [{ transform: up ? 'translateY(100%)' : 'translateY(-100%)' }, { transform: 'translateY(0)' }],
        { duration: 260 + Math.min(place, 6) * 18, easing: 'cubic-bezier(.2,.8,.2,1)' }
      );
      animation.onfinish = () => {
        if (!node.getAnimations().length) delete node.dataset.old;
      };
    }
  });
</script>

<!-- prettier-ignore -->
<span class="odometer" bind:this={root}>{#each [...text] as char,i (text.length-i)}{#if /\d/.test(char)}<span class="slot"><span class="digit" data-place={text.length-i}>{char}</span></span>{:else}{char}{/if}{/each}</span>

<style>
  span.odometer,
  .odometer span {
    font-size: inherit;
    color: inherit;
    font-variant-numeric: inherit;
  }
  .odometer {
    white-space: nowrap;
  }
  /* Use ordinary inline text until a digit rolls. This preserves the surrounding font's spacing. */
  .slot:has(.digit:global([data-old])) {
    display: inline-block;
    overflow-y: clip;
    vertical-align: bottom;
  }
  .digit:global([data-old]) {
    display: block;
    position: relative;
  }
  .digit:global([data-old])::before {
    content: attr(data-old) / '';
    position: absolute;
    left: 0;
    top: var(--from);
  }
</style>
