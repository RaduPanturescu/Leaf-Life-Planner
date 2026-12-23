<script lang="ts">
  import { onMount } from 'svelte';

  let { grid, from, to }: { grid: HTMLDivElement; from: string; to: string } = $props();
  let path = $state('');
  let threads = $state<{
    first: string;
    second: string;
    color: string;
    opacity: number;
    width: number;
    duration: number;
    delay: number;
  }[]>([]);
  let layout = $state('');
  let reducedMotion = $state(true);

  function wave(x1: number, y1: number, x2: number, y2: number, amplitude: number, frequency: number, phase: number) {
    const segments = 5;
    const sample = (t: number) => {
      const envelope = Math.sin(Math.PI * t);
      const angle = 2 * Math.PI * frequency * t + phase;
      return {
        x: x1 + (x2 - x1) * t,
        y: y1 + (y2 - y1) * t + amplitude * envelope * Math.sin(angle),
        dx: x2 - x1,
        dy: y2 - y1 + amplitude * (Math.PI * Math.cos(Math.PI * t) * Math.sin(angle) +
          envelope * 2 * Math.PI * frequency * Math.cos(angle))
      };
    };
    const f = (n: number) => n.toFixed(2);
    let result = `M ${f(x1)} ${f(y1)}`;
    for (let i = 0; i < segments; i++) {
      const a = sample(i / segments), b = sample((i + 1) / segments);
      const step = 1 / (segments * 3);
      result += ` C ${f(a.x + a.dx * step)} ${f(a.y + a.dy * step)}, ${f(b.x - b.dx * step)} ${f(b.y - b.dy * step)}, ${f(b.x)} ${f(b.y)}`;
    }
    return result;
  }

  onMount(() => {
    let frame = 0;
    const buttons = [...grid.querySelectorAll<HTMLButtonElement>('.birthday-person')];
    const sourceButton = buttons.find((button) => button.dataset.itemId === from);
    const targetButton = buttons.find((button) => button.dataset.itemId === to);
    const source = sourceButton?.querySelector<HTMLElement>('.birthday-avatar');
    const target = targetButton?.querySelector<HTMLElement>('.birthday-avatar');
    if (!sourceButton || !targetButton || !source || !target) return;
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => (reducedMotion = media.matches);
    updateMotion();
    media.addEventListener('change', updateMotion);

    function measure() {
      frame = 0;
      const wraps = sourceButton!.offsetTop > targetButton!.offsetTop ||
        (sourceButton!.offsetTop === targetButton!.offsetTop && sourceButton!.offsetLeft > targetButton!.offsetLeft);
      sourceButton!.classList.toggle('birthday-wrap-source', wraps);
      sourceButton!.classList.toggle('birthday-wrap-first-column', wraps && sourceButton!.offsetLeft === 0);
      const x1 = sourceButton!.offsetLeft + source!.offsetLeft + source!.offsetWidth;
      const y1 = sourceButton!.offsetTop + source!.offsetTop + source!.offsetHeight / 2;
      const x2 = targetButton!.offsetLeft + target!.offsetLeft;
      const y2 = targetButton!.offsetTop + target!.offsetTop + target!.offsetHeight / 2;
      let strand: (index: number, phase: number) => string;
      if (Math.abs(y1 - y2) < 1 && x1 < x2) {
        layout = 'same-row';
        const curve = Math.min(12, (x2 - x1) / 4);
        path = `M ${x1} ${y1} C ${x1 + curve} ${y1 - curve}, ${x2 - curve} ${y2 - curve}, ${x2} ${y2}`;
        const spread = Math.min(22, Math.max(10, (x2 - x1) * 0.3));
        strand = (index, phase) => wave(
          x1, y1, x2, y2, spread * (0.55 + (index % 4) * 0.15),
          0.9 + (index % 4) * 0.18, index * Math.PI / 3 + phase
        );
      } else if (wraps) {
        layout = 'year-wrap';
        const startX = x1 - source!.offsetWidth / 2, startY = y1 + source!.offsetHeight / 2;
        const labels = [...sourceButton!.querySelectorAll<HTMLElement>('strong, .birthday-date')];
        const labelLeft = Math.min(...labels.map((label) => sourceButton!.offsetLeft + label.offsetLeft));
        const via = Math.min(startX - 10, labelLeft - 16);
        const left = Math.min(8, x2 - 4, via - 10);
        const corridor = sourceButton!.offsetTop + sourceButton!.offsetHeight + 8;
        const route = (offset: number, ripple: number) => {
          const y = corridor + offset;
          const radius = Math.min(28, (via - left) / 4, (y - startY - 24) / 2);
          const endRadius = Math.min(28, Math.abs(y - y2) / 2);
          const start = via - radius, end = left + radius;
          const middle = (start + end) / 2, control = (start - end) / 6;
          const sway = Math.min(5, (start - end) / 8) * ripple;
          return `M ${startX} ${startY}
            C ${startX} ${startY + 16}, ${via} ${startY + 8}, ${via} ${startY + 24}
            L ${via} ${y - radius}
            Q ${via} ${y}, ${start} ${y}
            C ${start - control} ${y}, ${middle + control} ${y + sway}, ${middle} ${y + sway}
            C ${middle - control} ${y + sway}, ${end + control} ${y}, ${end} ${y}
            Q ${left} ${y}, ${left} ${y - endRadius}
            L ${left} ${y2 + endRadius}
            C ${left} ${y2}, ${x2 - (x2 - left) * 0.7} ${y2}, ${x2} ${y2}`;
        };
        path = route(0, 0);
        strand = (index, phase) => {
          const angle = index * Math.PI / 3 + phase;
          return route(Math.sin(angle) * 6, Math.cos(angle));
        };
      } else {
        layout = 'next-row';
        const right = Math.max(grid.clientWidth - 8, x1 + 4), left = Math.min(8, x2 - 4);
        const corridor = y2 > y1 ? targetButton!.offsetTop + target!.offsetTop - 8 : grid.clientHeight - 8;
        const route = (offset: number, ripple: number) => {
          const y = corridor + offset;
          const direction = Math.sign(y2 - y);
          const firstRadius = Math.min(28, (y - y1) / 2);
          const lastRadius = Math.min(28, Math.abs(y2 - y) / 2);
          const horizontalRadius = Math.min(28, (right - left) / 4);
          const start = right - horizontalRadius, end = left + horizontalRadius;
          const middle = (start + end) / 2, control = (start - end) / 6;
          return `M ${x1} ${y1}
            C ${x1 + (right - x1) * 0.7} ${y1}, ${right} ${y1}, ${right} ${y1 + firstRadius}
            L ${right} ${y - firstRadius}
            Q ${right} ${y}, ${start} ${y}
            C ${start - control} ${y}, ${middle + control} ${y + ripple}, ${middle} ${y + ripple}
            C ${middle - control} ${y + ripple}, ${end + control} ${y}, ${end} ${y}
            Q ${left} ${y}, ${left} ${y + direction * lastRadius}
            L ${left} ${y2 - direction * lastRadius}
            C ${left} ${y2}, ${x2 - (x2 - left) * 0.7} ${y2}, ${x2} ${y2}`;
        };
        path = route(0, 0);
        strand = (index, phase) => {
          const angle = index * Math.PI / 3 + phase;
          return route(Math.sin(angle) * 6, Math.cos(angle) * 5);
        };
      }
      const colors = ['#7df0a4', '#b4ffd0', '#43d780', '#91eeb1'];
      threads = Array.from({ length: 6 }, (_, i) => ({
        first: strand(i, 0),
        second: strand(i, Math.PI),
        color: colors[i % colors.length],
        opacity: 0.2 + (i % 5) * 0.13,
        width: 0.55 + (i % 4) * 0.25,
        duration: 9 + (i % 4) * 1.4,
        delay: i * 0.48
      }));
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(grid);
    observer.observe(source);
    observer.observe(target);
    observer.observe(sourceButton);
    observer.observe(targetButton);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      observer.disconnect();
      sourceButton.classList.remove('birthday-wrap-source');
      sourceButton.classList.remove('birthday-wrap-first-column');
      window.removeEventListener('resize', schedule);
      media.removeEventListener('change', updateMotion);
      cancelAnimationFrame(frame);
    };
  });
</script>

<svg class="birthday-link" data-layout={layout} aria-hidden="true">
  <path class="birthday-link-glow" d={path} />
  <path class="birthday-link-line" d={path} />
  {#each threads as thread, i (i)}
    <path class="birthday-link-thread" d={thread.first}
      style:stroke={thread.color} style:stroke-width={thread.width} style:opacity={thread.opacity}>
      {#if !reducedMotion}
        <animate attributeName="d" values={`${thread.first};${thread.second};${thread.first}`}
          dur={`${thread.duration}s`} begin={`${-thread.delay}s`} repeatCount="indefinite"
          calcMode="spline" keyTimes="0;0.5;1" keySplines=".4 0 .6 1;.4 0 .6 1" />
      {/if}
    </path>
    {#if i % 3 === 0}
      <path class="birthday-link-particles birthday-ribbon-particle" d={thread.first}
        style:animation-duration={`${20 + i * 1.36}s`} style:animation-delay={`${-thread.delay}s`}>
        {#if !reducedMotion}
          <animate attributeName="d" values={`${thread.first};${thread.second};${thread.first}`}
            dur={`${thread.duration}s`} begin={`${-thread.delay}s`} repeatCount="indefinite"
            calcMode="spline" keyTimes="0;0.5;1" keySplines=".4 0 .6 1;.4 0 .6 1" />
        {/if}
      </path>
    {/if}
  {/each}
  <path class="birthday-link-particles" d={path} />
  <path class="birthday-link-particles birthday-link-particles-alt" d={path} />
</svg>
