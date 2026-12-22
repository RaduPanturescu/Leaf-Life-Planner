<script lang="ts">
  import { planner } from './planner.svelte';
  import { recordNames, recordFacts } from './fields';
  import type { Item } from './model';
  import Odometer from './Odometer.svelte';
  const p = planner();
  const noun = $derived(recordNames[p.view as keyof typeof recordNames]);
  /** Index links once, including legacy entries without a parent relationship. */
  const records = $derived.by(() => {
    const items = p.data.items.filter((i) => i.kind === p.view);
    const parents = items.filter((i) => i.details.entity_type === 'record');
    const linked = new Map<string, Item[]>(parents.map((parent) => [parent.id, []]));
    const other: Item[] = [];
    for (const entry of items) {
      if (entry.details.entity_type === 'record') continue;
      const group =
        entry.details.entity_type === 'activity' && linked.get(entry.details.parent_id ?? '');
      if (group) group.push(entry);
      else other.push(entry);
    }
    const cards = parents.map((parent) => {
      const children = linked.get(parent.id)!;
      const upcoming = children
        .filter((item) => !item.completed && (!item.date || item.date >= p.today))
        .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
      const past = children
        .filter((item) => item.completed || (item.date && item.date < p.today))
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const gallery = (parent.kind === 'pet' ? children : [parent, ...children]).flatMap((item) =>
        item.files.map((file, index) => ({
          file,
          label:
            (item === parent ? 'Document ' : item.title + ' — ') +
            (file.mime === 'application/pdf' ? 'PDF ' : 'photo ') +
            (index + 1)
        }))
      );
      return { parent, count: children.length, upcoming, past, gallery, facts: recordFacts(parent) };
    });
    return { cards, other };
  });
  function expand(name: 'expanded' | 'pastExpanded', id: string, open: boolean) {
    if (open && !p[name].includes(id)) p[name].push(id);
    else if (!open && p[name].includes(id)) p[name] = p[name].filter((key) => key !== id);
  }
</script>

{#snippet activity(item: Item)}
  <div class="records-activity" data-item-id={item.id}>
    <div class="records-activity-info">
      <strong>{item.title}</strong>
      <p class="records-muted">
        {item.date || 'No date'} · {item.details.activity_type || 'other'} · {item.priority}{item.completed
          ? ' · Completed'
          : ''}
      </p>
      {#if item.notes}<p class="records-notes">{item.notes}</p>{/if}
    </div>
    <button class="secondary" onclick={() => p.edit(item)}>View element</button>
  </div>
{/snippet}

{#if !records.cards.length && !records.other.length}<p class="empty">No records yet.</p>{/if}
{#each records.cards as { parent, count, upcoming, past, gallery, facts } (parent.id)}
  <details
    class="records-card"
    data-item-id={parent.id}
    open={p.expanded.includes(parent.id)}
    ontoggle={(e) => expand('expanded', parent.id, e.currentTarget.open)}
  >
    <summary class={['records-summary', { 'records-summary-portrait': parent.kind === 'pet' && parent.files[0] }]}>
      {#if parent.kind === 'pet' && parent.files[0]}
        <img class="records-pet-avatar" src={p.src(parent.files[0].id)} alt="" loading="lazy" />
      {/if}
      <strong>{parent.title}</strong>
      <span class="records-muted">
        <Odometer value={count} />
        {count === 1 ? 'element' : 'elements'}
      </span>
    </summary>
    <div class="records-body">
      {#if facts.length}
        <dl class="records-facts">
          {#each facts as [key, value]}
            <div>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          {/each}
        </dl>
      {/if}
      {#if parent.notes}<p class="records-notes">{parent.notes}</p>{/if}
      <div class="records-actions">
        <button class="secondary" onclick={() => p.edit(parent)}>View {noun} info</button>
        <button class="secondary" onclick={() => p.create(parent.kind, null, parent)}>
          Add element to {noun}
        </button>
      </div>
      <h3>Upcoming</h3>
      {#each upcoming as item (item.id)}{@render activity(item)}{:else}<p class="records-muted">
          No upcoming elements.
        </p>{/each}
      <details
        class="records-past"
        open={p.pastExpanded.includes(parent.id)}
        ontoggle={(e) => expand('pastExpanded', parent.id, e.currentTarget.open)}
      >
        <summary>Past and completed (<Odometer value={past.length} />)</summary>
        {#each past as item (item.id)}{@render activity(item)}{:else}<p class="records-muted">
            No past or completed elements.
          </p>{/each}
      </details>
      {#if gallery.length}
        <section class="records-gallery">
          <h4>Photos and receipts</h4>
          <div class="records-gallery-grid">
            {#each gallery as { file, label } (file.id)}
              <figure class="records-photo">
                <a
                  href={p.src(file.id)}
                  target="_blank"
                  rel="noreferrer"
                  data-sveltekit-reload
                  download={file.mime === 'application/pdf' ? 'document.pdf' : undefined}
                >
                  {#if file.mime === 'application/pdf'}PDF ↓{:else}<img
                      alt={label}
                      loading="lazy"
                      src={p.src(file.id)}
                    />{/if}
                </a>
                <figcaption>{label}</figcaption>
              </figure>
            {/each}
          </div>
        </section>
      {/if}
    </div>
  </details>
{/each}
{#if records.other.length}
  <section class="records-legacy">
    <h3>Unclassified items</h3>
    {#each records.other as item (item.id)}
      <div class="records-activity" data-item-id={item.id}>
        <strong>{item.title}</strong>
        {#if !item.details.entity_type}
          <button class="secondary" onclick={() => p.edit(item)}>View item</button>
        {:else}
          <span class="records-muted">Parent record unavailable</span>
        {/if}
      </div>
    {/each}
  </section>
{/if}
