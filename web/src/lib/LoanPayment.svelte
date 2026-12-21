<script lang="ts">
  import { onMount } from 'svelte';
  import { planner } from './planner.svelte';
  import { formatDate, euro, type Occurrence } from './domain';
  import { loanInstallmentUpdate } from './loans';
  const p = planner();
  let { entry }: { entry: Occurrence } = $props();
  const row = $derived(entry.installment!);
  let dialog: HTMLDialogElement;
  let busy = $state(false),
    message = $state('');
  function close() {
    if (!busy) {
      p.loanPayment = null;
      dialog.close();
    }
  }
  function edit() {
    close();
    const item = p.data.items.find((i) => i.id === entry.item.id);
    if (item) p.edit(item);
  }
  async function complete() {
    if (!entry.next || busy) return;
    busy = true;
    try {
      const item = entry.item;
      const details = loanInstallmentUpdate(item, row.number);
      if (!(await p.update(item, { details }, row.number))) throw new Error(p.notice);
      busy = false;
      close();
    } catch (e) {
      message = (e as Error).message;
    } finally {
      busy = false;
    }
  }
  onMount(() => dialog.showModal());
</script>

<dialog
  class="loan-dialog"
  bind:this={dialog}
  aria-labelledby="loan-installment-title"
  data-busy={busy || undefined}
  oncancel={(e) => (busy ? e.preventDefault() : close())}
>
  <section class="showcase-panel">
    <h2 class="showcase-title" id="loan-installment-title">{entry.title}</h2>
    <p>{formatDate(row.dateKey)} · {entry.completed ? 'Paid' : 'Unpaid'}</p>
    <p>
      Payment {euro(row.payment * 100)} · Principal {euro(row.principal * 100)} · Interest {euro(
        row.interest * 100
      )} · Balance after payment {euro(row.balance * 100)}
    </p>
    <p class="loan-error" role="alert">{message}</p>
    <div class="showcase-actions">
      <button
        class="loan-button"
        onclick={complete}
        disabled={busy || !entry.next}
        title={entry.completed
          ? 'Correct paid count in Edit loan.'
          : !entry.next
            ? 'Complete earlier installments first.'
            : undefined}
      >
        {entry.completed ? 'Paid' : 'Mark paid'}
      </button>
      <button class="loan-button" onclick={edit} disabled={busy}>Edit loan</button>
      <button class="loan-button" onclick={close} disabled={busy}>Close</button>
    </div>
  </section>
</dialog>
