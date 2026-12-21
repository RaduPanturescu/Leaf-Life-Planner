<script lang="ts">
  import { onDestroy } from 'svelte';
  let {
    label,
    action,
    disabled = false,
    duration = 1200,
    literal = false,
    class: classes = '',
    id,
    ariaLabel,
    confirmation,
    controls,
    expanded,
    inert = false
  }: {
    label: string;
    action: () => void;
    disabled?: boolean;
    duration?: number;
    literal?: boolean;
    class?: string;
    id?: string;
    ariaLabel?: string;
    confirmation?: string;
    controls?: string;
    expanded?: boolean;
    inert?: boolean;
  } = $props();
  let timer: ReturnType<typeof setTimeout> | undefined,
    holding = $state(false);
  let title = $derived(literal ? label : 'Hold to ' + label);
  function cancel() {
    clearTimeout(timer);
    holding = false;
  }
  function start() {
    if (holding || disabled || inert) return;
    holding = true;
    timer = setTimeout(() => {
      holding = false;
      if (!disabled && !inert) action();
    }, duration);
  }
  $effect(() => {
    if (disabled || inert) cancel();
  });
  onDestroy(cancel);
</script>

<button
  type="button"
  {id}
  {disabled}
  {inert}
  class={['hold-button', classes, { holding }]}
  aria-label={ariaLabel ?? title + ', or activate for a confirmation prompt'}
  aria-controls={controls}
  aria-expanded={expanded}
  style:--hold-duration={duration + 'ms'}
  onpointerdown={(e) => {
    if (e.isPrimary && e.button === 0) {
      e.currentTarget.setPointerCapture(e.pointerId);
      start();
    }
  }}
  onpointermove={(e) => {
    if (!holding) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cancel();
  }}
  onpointerup={cancel}
  onlostpointercapture={cancel}
  onpointercancel={cancel}
  onblur={cancel}
  onkeydown={(e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) start();
    }
  }}
  onkeyup={(e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      cancel();
    }
  }}
  onclick={(e) => {
    if (!e.detail && confirm(confirmation ?? label + '? This cannot be undone.')) action();
  }}
>
  <span class="hold-fill" aria-hidden="true"></span><span class="hold-label">{title}</span>
</button>
