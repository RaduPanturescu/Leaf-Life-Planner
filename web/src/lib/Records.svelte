<script lang="ts">
  import Odometer from '$lib/Odometer.svelte';
  import { planner } from './planner.svelte';
  import Entry from './Entry.svelte';
  import { formatDate } from './domain';
  import type { Item } from './model';
  const p = planner();
  let items = $derived(p.data.items.filter((i) => i.kind === p.view));
  let profiles = $derived(items.filter((i) => i.details.entity_type === 'record'));
  let old = $derived(
    items.filter(
      (i) =>
        !i.details.entity_type ||
        (i.details.entity_type === 'activity' && !profiles.some((r) => r.id === i.details.parent_id))
    )
  );
  function upcoming(i: Item) {
    return !i.completed && (!i.date || i.date >= p.today);
  }
  function history(record: Item) {
    const related = items.filter((i) => i.details.parent_id === record.id);
    return {
      record,
      related,
      past: related
        .filter((i) => !upcoming(i))
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    };
  }
</script>

<div class="stack">
  {#each profiles.map(history) as { record, related, past } (record.id)}
    <details
      class="panel records-card"
      open={p.expanded.includes(record.id)}
      ontoggle={(e) => {
        if (e.currentTarget.open && !p.expanded.includes(record.id)) p.expanded.push(record.id);
        else if (!e.currentTarget.open) p.expanded = p.expanded.filter((id) => id !== record.id);
      }}
    >
      <summary class="records-summary">
        <strong>{record.title}</strong><small class="records-muted">
          <Odometer value={related.length} /> activities
        </small>
      </summary>
      <div class="stack records-body">
        <div class="facts records-facts">
          {#each Object.entries(record.details) as [key, value]}
            {#if value && key !== 'entity_type'}<div>
                <small>{key.replaceAll('_', ' ')}</small>{key.endsWith('_date') || key === 'birthday'
                  ? formatDate(value)
                  : value}
              </div>{/if}
          {/each}
        </div>
        {#if record.notes}<p>{record.notes}</p>{/if}
        <div class="row wrap">
          <button class="soft" onclick={() => p.edit(record)}>Edit profile</button><button
            aria-label="Add activity"
            class="primary"
            onclick={() => p.create(record.kind, null, record)}
          >
            + Add activity
          </button>
        </div>
        <section>
          <h3>Upcoming</h3>
          {#each related
            .filter(upcoming)
            .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')) as item}<Entry
              {item}
            />{:else}<p class="empty">No upcoming activities.</p>{/each}
        </section>
        <details>
          <summary>
            Past and completed (<Odometer value={past.length} />)
          </summary>{#each past as item}<Entry {item} />{/each}
        </details>
        <div class="gallery">
          {#each [record, ...related] as item}{#each item.files as file}
              <a
                href={p.src(file.id)}
                download={file.mime === 'application/pdf' ? 'document.pdf' : undefined}
                target="_blank"
                rel="noreferrer"
                data-sveltekit-reload
              >
                {#if file.mime === 'application/pdf'}PDF ↓{:else}<img
                    alt={item.title}
                    loading="lazy"
                    src={p.src(file.id)}
                  />{/if}<small>{item.title}</small>
              </a>
            {/each}{/each}
        </div>
      </div>
    </details>
  {:else}<p class="panel empty">Add a profile to track activities, dates and receipts.</p>{/each}
  {#if old.length}<section class="panel">
      <h2>Unclassified items</h2>
      {#each old as item}<Entry {item} />{/each}
    </section>{/if}
</div>
