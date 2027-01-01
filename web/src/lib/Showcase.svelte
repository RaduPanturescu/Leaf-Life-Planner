<script lang="ts">
  import { tick } from 'svelte';
  import { planner } from './planner.svelte';
  import { labels, type Item } from './model';
  import { showcaseFacts, displayName } from './fields';
  import Hold from './Hold.svelte';
  import Attachments from './Attachments.svelte';
  import VehicleIcon from './VehicleIcon.svelte';
  /** Read-only side of the shared sliding details/editor shell. */
  let {
    item,
    editing,
    busy,
    close,
    remove,
    edit,
    complete,
    completionDisabled = false,
    completionReason,
    removeOccurrence,
    parent,
    photoWorking = $bindable(false),
    changePhoto
  }: {
    item: Item;
    editing: boolean;
    busy: boolean;
    close: () => void;
    edit: () => void;
    remove: () => void | Promise<unknown>;
    complete?: () => Promise<void>;
    completionDisabled?: boolean;
    completionReason?: string;
    removeOccurrence?: () => Promise<void>;
    parent?: Item;
    photoWorking?: boolean;
    changePhoto?: (file: File) => Promise<void>;
  } = $props();
  const p = planner();
  const title = $derived(displayName(item));
  const portrait = $derived(item.kind === 'anniversary' && item.files[0]);
  const pet = $derived(item.kind === 'pet' && item.details.entity_type === 'record');
  let photoFiles = $state<File[]>([]);
  let photoKeep = $state<string[]>([]);
  const facts = $derived(showcaseFacts(item, !!complete));
  let message = $state('');
  let pending = $state(false);
  let editButton: HTMLButtonElement;
  let locked = $derived(busy || pending || photoWorking);
  async function act(action: () => void | Promise<unknown>) {
    if (locked) return;
    message = '';
    pending = true;
    try {
      await action();
    } catch (e) {
      message = (e as Error).message;
    } finally {
      pending = false;
    }
  }
  $effect(() => {
    if (!editing) void tick().then(() => editButton?.focus({ preventScroll: true }));
  });
</script>

<section class="showcase-panel" inert={editing} aria-hidden={editing}>
  <header class="showcase-header">
    <div class="showcase-identity">
      {#if portrait}
        <img class="showcase-avatar" src={p.src(portrait.id)} alt={'Photo of ' + title} />
      {/if}
      <p class="showcase-kicker">
        {item.kind === 'event' ? 'Event' : labels[item.kind]}{parent ? ' · ' + parent.title : ''}
      </p>
      <div class="showcase-name">
        {#if item.kind === 'vehicle' && item.details.entity_type === 'record'}
          <VehicleIcon type={item.details.vehicle_type} />
        {/if}
        <h2 class="showcase-title" id="showcase-title">{title}</h2>
        {#if pet && changePhoto}
          <Attachments
            photo
            compact
            name={title}
            existing={item.files}
            bind:files={photoFiles}
            bind:keep={photoKeep}
            bind:working={photoWorking}
            onphoto={changePhoto}
            disabled={busy || pending}
          />
        {/if}
      </div>
    </div>
    <button
      class="showcase-close"
      type="button"
      aria-label="Close details"
      disabled={locked}
      onclick={close}
    >
      ×
    </button>
  </header>
  {#if facts.length}
    <dl class="showcase-facts">
      {#each facts as [label, value]}
        <div class="showcase-fact">
          <dt>{label}</dt>
          <dd>{value}{#if label === 'Priority' && item.priority !== 'low'}{' '}<span aria-hidden="true">{item.priority === 'high' ? '❗❗' : '❗'}</span>{/if}</dd>
        </div>
      {/each}
    </dl>
  {/if}
  {#if !portrait && !pet && item.files.length}
    <h3 class="showcase-gallery-title">Photos and receipts</h3>
    <div class="showcase-gallery">
      {#each item.files as file, index (file.id)}
        <a
          href={p.src(file.id)}
          target="_blank"
          rel="noreferrer"
          data-sveltekit-reload
          download={file.mime === 'application/pdf' ? 'document.pdf' : undefined}
        >
          {#if file.mime === 'application/pdf'}PDF ↓{:else}<img
              src={p.src(file.id)}
              alt={'Photo ' + (index + 1)}
            />{/if}
        </a>
      {/each}
    </div>
  {/if}
  {#if removeOccurrence}
    <Hold action={() => act(removeOccurrence!)} label="remove this occurrence" disabled={locked}
      confirmation="Remove this scheduled occurrence? This cannot be undone." />
  {/if}
  {#if message}<p class="error showcase-error" role="alert">{message}</p>{/if}
  {#if complete && completionDisabled && completionReason}<p class="muted">{completionReason}</p>{/if}
  <div class="showcase-actions">
    {#if complete}
      <button type="button" class="primary" disabled={locked || completionDisabled} title={completionReason} onclick={() => act(complete!)}>
        {item.completed ? 'Mark incomplete' : 'Mark complete'}
      </button>
    {/if}
    <button type="button" bind:this={editButton} class="secondary showcase-edit" disabled={locked} onclick={edit}>
      Edit
    </button>
    <Hold action={() => act(remove)} label="delete" class="showcase-delete" disabled={locked} />
  </div>
</section>
