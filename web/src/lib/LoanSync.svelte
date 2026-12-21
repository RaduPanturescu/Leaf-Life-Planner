<script lang="ts">
  import { onMount } from 'svelte';
  import { planner } from './planner.svelte';
  import { loanBaseline } from './loans';
  import { previewLoans } from './loans-preview';
  import LoanPayment from './LoanPayment.svelte';
  const p = planner();
  onMount(() => {
    let disposed = false;
    async function load() {
      if (p.data.demo) {
        try {
          const loans = await previewLoans();
          if (disposed) return;
          const ids = new Set(loans.map((loan) => loan.id));
          p.data = {
            ...p.data,
            items: [...loans, ...p.data.items.filter((item) => !ids.has(item.id))]
          };
        } catch {
          p.notice = 'Preview loan storage is unavailable on this device.';
        }
      }
      for (const item of p.data.items) {
        if (disposed) return;
        const details = loanBaseline(item, p.today);
        if (details) await p.update(item, { details });
      }
    }
    void load();
    return () => {
      disposed = true;
    };
  });
</script>

{#if p.loanPayment}<LoanPayment entry={p.loanPayment} />{/if}
