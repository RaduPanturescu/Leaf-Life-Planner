<script lang="ts">
  import { tick } from 'svelte';

  type Mode = 'next' | 'full';
  let { mode, change }: { mode: Mode; change: (mode: Mode) => void } = $props();
  const modes = [
    ['full', 'Full loan'],
    ['next', 'Next payment']
  ] as const;

  async function select(button: HTMLButtonElement, key: Mode) {
    if (mode === key) return;
    const group = button.parentElement!;
    const before = group.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
    change(key);
    if (!before || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    await tick();
    if (!button.isConnected) return;
    const after = button.getBoundingClientRect(),
      parent = group.getBoundingClientRect();
    const marker = document.createElement('span');
    group.querySelector('.loan-chart-marker')?.remove();
    marker.className = 'loan-chart-marker';
    marker.setAttribute('aria-hidden', 'true');
    marker.style.top = after.top - parent.top + 'px';
    marker.style.height = after.height + 'px';
    group.appendChild(marker);
    group.classList.add('is-pill-moving');
    const frame = (left: number, width: number, offset: number) => ({
      left: left - parent.left + 'px',
      width: width + 'px',
      offset
    });
    const left = Math.min(before.left, after.left);
    const right = Math.max(before.right, after.right);
    const animation = marker.animate(
      [
        frame(before.left, before.width, 0),
        frame(left, right - left, 0.48),
        frame(after.left, after.width, 1)
      ],
      { duration: 360, easing: 'cubic-bezier(.2,.7,.2,1)' }
    );
    animation.onfinish = animation.oncancel = () => {
      if (!marker.isConnected) return;
      group.classList.remove('is-pill-moving');
      marker.remove();
    };
  }
</script>

<div class="loan-chart-switch" role="group" aria-label="Chart period">
  {#each modes as [key, label]}
    <button
      type="button"
      class="loan-chart-option"
      aria-pressed={mode === key}
      onclick={(event) => select(event.currentTarget, key)}
    >
      {label}
    </button>
  {/each}
</div>
