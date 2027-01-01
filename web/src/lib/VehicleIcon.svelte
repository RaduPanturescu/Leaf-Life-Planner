<script lang="ts">
  import { CarFront, Motorbike } from '@lucide/svelte';
  import type { Details } from './model';

  let { type }: { type: Details['vehicle_type'] } = $props();
</script>

{#if type}
  <span class="vehicle-icon" role="img" aria-label={type === 'car' ? 'Car' : 'Motorcycle or scooter'}>
    {#if type === 'car'}<CarFront aria-hidden="true" />{:else}<Motorbike aria-hidden="true" />{/if}
  </span>
{/if}
