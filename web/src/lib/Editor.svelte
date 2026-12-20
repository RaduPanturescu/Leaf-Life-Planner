<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { X } from '@lucide/svelte';
  import { planner } from './planner.svelte';
  import { labels, blank, categories, recordKinds, type Draft, type Item, type Kind } from './model';
  import { fields } from './fields';
  import { payment, euro } from './domain';
  import Hold from './Hold.svelte';
  import Attachments from './Attachments.svelte';
  let { editor }: { editor: { draft: Draft; item?: Item } } = $props();
  const p = planner();
  const source = untrack(() => editor.item);
  let dialog: HTMLDialogElement;
  let draft = $state<Draft>(untrack(() => ({ ...editor.draft, details: { ...editor.draft.details } })));
  let d = $derived(draft.details),
    k = $derived(draft.kind);
  let activity = $derived(d.entity_type === 'activity'),
    record = $derived(d.entity_type === 'record'),
    card = $derived(d.budget_type === 'card');
  let files = $state<File[]>([]),
    working = $state(false),
    message = $state('');
  let keep = $state(source?.files.map((f) => f.id) || []);
  let parent = $derived(activity ? p.data.items.find((i) => i.id === d.parent_id) : undefined);
  let noun = $derived(
    activity
      ? 'activity'
      : card
        ? 'credit card'
        : {
            todo: 'task',
            shopping: 'shopping item',
            anniversary: 'birthday',
            document: 'document',
            pet: 'pet',
            event: 'event',
            loan: 'loan or mortgage',
            budget: 'transaction',
            medication: 'medication',
            vehicle: 'vehicle'
          }[k]
  );
  let locked = $derived(p.busy || working);
  function switchKind(kind: Kind) {
    const date = draft.date;
    draft = {
      ...blank(kind, recordKinds.includes(kind) ? null : kind === 'budget' ? date || p.today : date),
      title: draft.title,
      notes: kind === 'budget' ? '' : draft.notes
    };
    files = [];
    message = '';
  }
  onMount(() => {
    if (draft.kind === 'anniversary' && draft.details.person) draft.title = draft.details.person;
    dialog.showModal();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      dialog.animate(
        [
          { opacity: 0, transform: 'translateY(12px) scale(.98)' },
          { opacity: 1, transform: 'none' }
        ],
        { duration: 170 }
      );
  });
  function close() {
    dialog.close();
    p.editor = null;
  }
  async function submit() {
    if (locked) return;
    message = '';
    const item = $state.snapshot(draft);
    item.title = item.title.trim();
    if (record && k === 'vehicle') item.details.vehicle = item.title;
    if (record && k === 'pet') item.details.pet_name = item.title;
    if (k === 'anniversary' && d.person) item.details.person = item.title;
    if (item.date === '') item.date = null;

    if (k === 'document' && record && d.expiry_date && !d.reminder_days) {
      message = 'Set reminder days to 0 to disable the reminder.';
      return;
    }
    try {
      const selected = files.slice();
      await p.send(
        { op: 'save', item, id: source?.id, version: source?.updated_at, keep: [...keep] },
        selected
      );
      if (k === 'budget' && d.budget_type === 'transaction' && item.date) p.budgetMonth = item.date;
      await tick();
      if (record && !source) {
        const created = p.data.items.find((i) => i.kind === k && i.title === item.title);
        if (created) p.expanded.push(created.id);
      }
      close();
    } catch (err) {
      message = (err as Error).message;
    }
  }
  async function remove() {
    if (!source) return;
    try {
      await p.send({ op: 'delete', id: source.id });
      close();
    } catch (err) {
      message = (err as Error).message;
    }
  }
</script>

<dialog
  bind:this={dialog}
  oncancel={(e) => {
    if (locked) e.preventDefault();
    else p.editor = null;
  }}
  aria-labelledby="edit-title"
>
  <form
    class="stack"
    onsubmit={(e) => {
      e.preventDefault();
      submit();
    }}
  >
    <div class="row">
      <h2 id="edit-title">{source ? 'Edit' : 'Add'} {noun}</h2>
      <button class="icon push" type="button" aria-label="Close" disabled={p.busy} onclick={close}>
        <X size={18} />
      </button>
    </div>
    {#if parent}<small>{parent.title}</small>{/if}
    <fieldset class="fields" disabled={locked}>
      {#if !source && !activity && !card}
        <label class="wide">
          Category<select value={k} onchange={(e) => switchKind(e.currentTarget.value as Kind)}>
            {#each Object.entries(labels) as [key, title]}<option value={key}>{title}</option>{/each}
          </select>
        </label>
      {/if}
      <label class="wide">
        {card
          ? 'Card nickname'
          : k === 'anniversary'
            ? 'Person’s name'
            : k === 'budget'
              ? 'Description'
              : 'Name'}<input required maxlength="200" bind:value={draft.title} />
      </label>
      {#if activity}
        <label>
          Activity type<select bind:value={draft.details.activity_type}>
            {#each ['appointment', 'reminder', 'receipt', 'other', ...(k === 'vehicle' ? ['maintenance', 'repair'] : [])] as type}<option
                value={type}
              >
                {type}
              </option>{/each}
          </select>
        </label>
      {/if}
      {#if !record && !card}
        <label>
          {k === 'anniversary'
            ? 'Birthday'
            : k === 'todo'
              ? 'Due date'
              : k === 'medication'
                ? 'Start date'
                : 'Date'}<input
            type="date"
            required={k === 'anniversary' || !!d.budget_type}
            bind:value={draft.date}
          />
        </label>
      {/if}
      {#if k === 'budget' && !card}
        <label>
          Type<select bind:value={draft.details.direction}>
            <option value="expense">Expense</option><option value="income">Income</option>
          </select>
        </label>
        {#if d.budget_type}<label>
            Spending category<select bind:value={draft.details.category}>
              {#each Object.entries(categories) as [key, title]}<option value={key}>
                  {title}
                </option>{/each}
            </select>
          </label>{/if}
      {/if}
      {#if !['budget', 'loan', 'anniversary'].includes(k) && (!record || (k === 'document' && d.expiry_date)) && d.activity_type !== 'receipt'}
        <label>
          {record ? 'Expiry priority' : 'Priority'}<select bind:value={draft.priority}>
            {#each ['low', 'medium', 'high'] as priority}<option value={priority}>
                {priority}
              </option>{/each}
          </select>
        </label>
      {/if}
      {#each fields(draft) as [field, label, type, min, max] (field)}
        {#if field === 'gift_ideas'}<label class="wide">
            Gift ideas<textarea bind:value={draft.details.gift_ideas}></textarea>
          </label>
        {:else}
          <label>
            {label}<input
              type={type || 'text'}
              min={type === 'number' ? (min ?? 0) : undefined}
              {max}
              step={type === 'number'
                ? field === 'interest'
                  ? 0.001
                  : ['budget', 'loan'].includes(k)
                    ? 0.01
                    : 1
                : undefined}
              required={!!d.budget_type}
              value={d[field] || ''}
              oninput={(e) => (draft.details = { ...d, [field]: e.currentTarget.value })}
            />
          </label>
        {/if}
      {/each}
      {#if k === 'loan'}<div class="wide">
          <strong>
            {payment(d)
              ? euro(Math.round(payment(d)! * 100)) + ' / month'
              : 'Enter loan details to estimate payment'}
          </strong><small>Fixed principal and interest only. Excludes insurance, taxes and fees.</small>
        </div>{/if}
      {#if card}<p class="wide">
          Manual tracking only. Never enter card numbers or security codes.
        </p>{/if}
      {#if k === 'anniversary'}<small class="wide">
          Repeats yearly. February 29 falls on February 28 in ordinary years.
        </small>{/if}
      {#if !d.budget_type}<label class="wide">
          Notes<textarea bind:value={draft.notes} maxlength="20000"></textarea>
        </label>{/if}
      {#if activity}<label class="row">
          <input type="checkbox" bind:checked={draft.completed} />Completed
        </label>{/if}
      {#if activity || k === 'document' || k === 'anniversary' || (k === 'vehicle' && !record)}
        {#key k}<Attachments
            photo={k === 'anniversary'}
            existing={source?.files || []}
            bind:keep
            bind:files
            bind:working
          />{/key}
      {/if}
    </fieldset>
    {#if message}<div class="notice" role="alert">
        {message}{#if message.includes('storage is full')}<button
            type="button"
            onclick={() => {
              files = [];
              message = '';
              keep = source?.files.map((f) => f.id) || [];
            }}
          >
            Discard new uploads
          </button>{/if}
      </div>{/if}
    <div class="row wrap">
      {#if source}<Hold label="delete" action={remove} disabled={locked} />{/if}
      <button class="push" type="button" disabled={p.busy} onclick={close}>Cancel</button><button
        class="primary"
        disabled={locked}
      >
        {p.busy ? 'Saving…' : 'Save'}
      </button>
    </div>
  </form>
</dialog>
