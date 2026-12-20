<script lang="ts">
  let {
    label,
    action,
    disabled = false
  }: { label: string; action: () => void; disabled?: boolean } = $props();
  let timer: ReturnType<typeof setTimeout> | undefined,
    holding = $state(false);
  function cancel() {
    clearTimeout(timer);
    holding = false;
  }
  function start() {
    if (disabled) return;
    holding = true;
    timer = setTimeout(() => {
      holding = false;
      action();
    }, 1200);
  }
  import { onDestroy } from 'svelte';
  onDestroy(cancel);
</script>

<button
  type="button"
  class={['danger hold', { holding }]}
  {disabled}
  onpointerdown={(e) => {
    if (e.button === 0) start();
  }}
  onpointerleave={cancel}
  onpointercancel={cancel}
  onpointerup={cancel}
  onblur={cancel}
  onclick={(e) => {
    if (!e.detail && confirm(label + '? This cannot be undone.')) action();
  }}
>
  Hold to {label}
</button>
