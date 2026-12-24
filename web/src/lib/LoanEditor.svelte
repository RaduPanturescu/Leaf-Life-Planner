<script lang="ts">
  import type { EditorState } from './model';
  import LoanWizard from './LoanWizard.svelte';
  import LoanFields from './LoanFields.svelte';
  let { editor }: { editor: EditorState } = $props();
</script>

{#if editor.item}
  <LoanFields item={editor.item} initial={editor.draft} startEditing={editor.startEditing} />
{:else}
  <LoanWizard initial={editor.draft} />
{/if}
