<script lang="ts">
  import type { EditorState } from './model';
  import ItemEditor from './ItemEditor.svelte';
  import BudgetEditor from './BudgetEditor.svelte';
  import BudgetRepaymentEditor from './BudgetRepaymentEditor.svelte';
  import LoanEditor from './LoanEditor.svelte';
  let { editor }: { editor: EditorState } = $props();
</script>

{#key editor}
  {#if editor.draft.kind === 'loan'}
    <LoanEditor {editor} />
  {:else if editor.draft.kind === 'budget' && editor.draft.details.budget_type === 'card_entry' && editor.draft.details.direction === 'transfer' && editor.item}
    <BudgetRepaymentEditor item={editor.item} />
  {:else if editor.draft.kind === 'budget' && editor.draft.details.budget_type}
    <BudgetEditor {editor} />
  {:else}
    <ItemEditor {editor} />
  {/if}
{/key}
