<script lang="ts">
  import { planner } from './planner.svelte';
  import { euro, type Occurrence } from './domain';
  import { loanInstallmentUpdate } from './loans';
  const p = planner();
  let { entry }: { entry: Occurrence } = $props();
  let busy = $state(false);
  const status = $derived(
    entry.completed
      ? 'Paid, change the paid count in Edit to correct it'
      : entry.next
        ? 'Mark installment paid'
        : 'Complete earlier installments first'
  );
  async function complete() {
    if (!entry.next || busy) return;
    busy = true;
    try {
      const number = entry.installment!.number;
      await p.update(entry.item, { details: loanInstallmentUpdate(entry.item, number) }, number);
    } catch (e) {
      p.notice = (e as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<div class={['day-entry', { 'item-done': entry.completed }]}>
  <button
    class={['check', { checked: entry.completed }]}
    disabled={!entry.next || busy}
    title={status}
    aria-label={status + ': ' + entry.title}
    aria-pressed={entry.completed}
    onclick={complete}
  >
    {entry.completed ? '✓' : ''}
  </button>
  <button class="item-content" onclick={() => (p.loanPayment = entry)}>
    <strong>{entry.title}</strong>
    <small>
      {euro(entry.installment!.payment * 100)} · {entry.completed
        ? 'Paid'
        : entry.next
          ? 'Unpaid'
          : 'Unpaid · earlier installment required'}
    </small>
  </button>
</div>
