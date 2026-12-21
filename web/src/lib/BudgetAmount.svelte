<script lang="ts">
  import { euro } from './domain';
  /** Roll toward the change in net, so an increased expense moves down. */
  let { value, net }: { value: number; net: number } = $props();
  let previous: { value: number; net: number } | undefined;
  let roll = $state.raw<{ up: boolean; digits: string[] } | null>(null);
  const text = $derived(euro(value));
  $effect(() => {
    const old = previous;
    previous = { value, net };
    if (!old || old.value === value || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    roll = {
      up: (net - old.net || value - old.value) > 0,
      digits: (euro(old.value).match(/\d/g) ?? []).reverse()
    };
  });
  const wheels = $derived.by(() => {
    let i = 0;
    return [...text]
      .reverse()
      .map((char) => {
        const old = /\d/.test(char) ? (roll?.digits[i++] ?? '0') : char;
        return { char, old };
      })
      .reverse();
  });
</script>

{#key roll}
  {#if roll}
    <strong
      class={roll.up ? 'budget-flash-up' : 'budget-flash-down'}
      onanimationend={(e) => {
        if (e.currentTarget === e.target) roll = null;
      }}
    >
      <span class="sr-only">{text}</span>
      <!-- prettier-ignore -->
      <span class="budget-odometer" aria-hidden="true">{#each wheels as {char,old}}{#if char===old}{char}{:else}<span class="budget-odometer-digit"><span class={['budget-odometer-track',roll.up?'roll-up':'roll-down']}><span>{roll.up?old:char}</span><span>{roll.up?char:old}</span></span></span>{/if}{/each}</span>
    </strong>
  {:else}<strong>{text}</strong>{/if}
{/key}
