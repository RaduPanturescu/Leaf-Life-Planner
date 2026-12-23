<script lang="ts">
  import { onMount } from 'svelte';

  let { grid, from, to }: { grid: HTMLDivElement; from: string; to: string } = $props();
  let path = $state('');
  let threads = $state<string[]>([]);
  let layout = $state('');

  onMount(() => {
    let frame = 0;
    const buttons = [...grid.querySelectorAll<HTMLButtonElement>('.birthday-person')];
    const sourceButton = buttons.find((button) => button.dataset.itemId === from);
    const targetButton = buttons.find((button) => button.dataset.itemId === to);
    const source = sourceButton?.querySelector<HTMLElement>('.birthday-avatar');
    const target = targetButton?.querySelector<HTMLElement>('.birthday-avatar');
    if (!sourceButton || !targetButton || !source || !target) return;

    function measure() {
      frame = 0;
      const x1 = sourceButton!.offsetLeft + source!.offsetLeft + source!.offsetWidth;
      const y1 = sourceButton!.offsetTop + source!.offsetTop + source!.offsetHeight / 2;
      const x2 = targetButton!.offsetLeft + target!.offsetLeft;
      const y2 = targetButton!.offsetTop + target!.offsetTop + target!.offsetHeight / 2;
      if (Math.abs(y1 - y2) < 1 && x1 < x2) {
        layout = 'same-row';
        const curve = Math.min(12, (x2 - x1) / 4);
        path = `M ${x1} ${y1} C ${x1 + curve} ${y1 - curve}, ${x2 - curve} ${y2 - curve}, ${x2} ${y2}`;
        const spread = Math.min(14, (x2 - x1) / 4);
        threads = [-spread, spread].map(
          (bend) => `M ${x1} ${y1} C ${x1 + curve} ${y1 + bend}, ${x2 - curve} ${y2 + bend}, ${x2} ${y2}`
        );
      } else {
        layout = y2 > y1 ? 'next-row' : 'year-wrap';
        const right = grid.clientWidth - 4, left = 4;
        const corridor = y2 > y1 ? targetButton!.offsetTop + target!.offsetTop - 8 : grid.clientHeight - 8;
        path = `M ${x1} ${y1} C ${right} ${y1}, ${right} ${y1}, ${right} ${corridor}
          L ${left} ${corridor} L ${left} ${y2} Q ${left} ${y2} ${x2} ${y2}`;
        threads = [-4, 4].map((offset) => {
          const r = Math.max(x1, Math.min(grid.clientWidth - 2, right + offset));
          const l = Math.min(x2, Math.max(2, left - offset));
          const y = corridor + offset;
          return `M ${x1} ${y1} C ${r} ${y1}, ${r} ${y1}, ${r} ${y}
            L ${l} ${y} L ${l} ${y2} Q ${l} ${y2} ${x2} ${y2}`;
        });
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(grid);
    observer.observe(source);
    observer.observe(target);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  });
</script>

<svg class="birthday-link" data-layout={layout} aria-hidden="true">
  <path class="birthday-link-glow" d={path} />
  <path class="birthday-link-line" d={path} />
  {#each threads as thread}
    <path class="birthday-link-thread" d={thread} />
  {/each}
  <path class="birthday-link-particles" d={path} />
  <path class="birthday-link-particles birthday-link-particles-alt" d={path} />
</svg>
