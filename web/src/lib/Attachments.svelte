<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { ImagePlus } from '@lucide/svelte';
  import { planner } from './planner.svelte';
  import { size } from './domain';
  import type { Attachment } from './model';
  let {
    photo,
    existing,
    keep = $bindable(),
    files = $bindable(),
    working = $bindable(),
    compact = false,
    name = '',
    onphoto,
    disabled = false
  }: {
    photo: boolean;
    existing: Attachment[];
    keep: string[];
    files: File[];
    working: boolean;
    compact?: boolean;
    name?: string;
    onphoto?: (file: File) => Promise<void>;
    disabled?: boolean;
  } = $props();
  const p = planner();
  let originals = $state.raw<File[]>(untrack(() => files.slice())),
    message = $state(''),
    worker: Worker | undefined;
  onDestroy(() => worker?.terminate());
  function optimize(file: File) {
    return new Promise<Blob>((resolve, reject) => {
      const w = (worker ??= new Worker(new URL('./optimize.worker.ts', import.meta.url), {
        type: 'module'
      }));
      w.onmessage = (e) => resolve(e.data);
      w.onerror = () => {
        worker = undefined;
        w.terminate();
        reject(new Error('Cannot process this file.'));
      };
      w.postMessage(file);
    });
  }
  async function prepare(list: File[]) {
    working = true;
    message = '';
    try {
      if (!list.length) return;
      if (!photo && list.length + keep.length + files.length > 20)
        throw new Error('Choose up to 20 files.');
      for (const file of list) {
        if (file.size > 25000000) throw new Error('Choose a source file smaller than 25 MB.');
        if (
          !['image/png', 'image/jpeg', 'image/webp', ...(photo ? [] : ['application/pdf'])].includes(
            file.type
          )
        )
          throw new Error('Unsupported file type.');
      }
      if (compact) {
        const file = list[0];
        const output = await optimize(file);
        const prepared = output.size < file.size ? new File([output], file.name, { type: output.type }) : file;
        if (prepared.size > 1048576) throw new Error('Choose an image up to 1 MiB after optimisation.');
        await onphoto?.(prepared);
        return;
      }
      if (photo) {
        keep = [];
        originals = [];
        files = [];
      }
      const offset = files.length;
      originals = [...originals, ...list];
      files = [...files, ...list];
      for (const [index, file] of list.entries()) {
        const output = await optimize(file);
        if (output.size < file.size)
          files[offset + index] = new File([output], file.name, { type: output.type });
      }
    } catch (e) {
      message = (e as Error).message;
    } finally {
      working = false;
    }
  }
</script>

{#if compact}
  <label class={['pet-photo-control', { 'pet-photo-empty': !existing.length }]} title={existing.length ? 'Change photo' : 'Upload picture'}>
    {#if existing[0]}
      <img src={p.src(existing[0].id)} alt={'Photo of ' + name} />
    {:else}
      <ImagePlus size={19} aria-hidden="true" />
    {/if}
    <input
      type="file"
      accept="image/png,image/jpeg,image/webp"
      aria-label={(existing.length ? 'Change photo of ' : 'Upload picture of ') + name}
      disabled={working || disabled}
      onchange={(e) => {
        prepare(Array.from(e.currentTarget.files || []));
        e.currentTarget.value = '';
      }}
    />
  </label>
  {#if working}<span class="records-muted" role="status">Preparing photo…</span>{/if}
  {#if message}<span class="error" role="alert">{message}</span>{/if}
{:else}
<label class={photo ? 'birthday-upload' : 'records-upload'}>
  {photo
    ? 'Profile photo (PNG, JPEG or WebP, up to 1 MiB)'
    : 'Photos and PDFs (up to 20 files, 3 MiB encoded images, 5 MB per PDF, 12 MB per save)'}
  <input
    type="file"
    accept={photo
      ? 'image/png,image/jpeg,image/webp'
      : 'image/png,image/jpeg,image/webp,application/pdf'}
    multiple={!photo}
    disabled={working}
    onchange={(e) => {
      prepare(Array.from(e.currentTarget.files || []));
      e.currentTarget.value = '';
    }}
  />
</label>
{#if photo}<p class="records-muted">
    {keep.length || files.length ? 'Photo added' : 'No photo added'}
  </p>{/if}
{#if working}<p class="records-muted" role="status">Optimising on this device…</p>{/if}
{#if message}<p class="error" role="alert">{message}</p>{/if}
<div class="records-gallery-grid">
  {#each existing.filter((f) => keep.includes(f.id)) as file, index (file.id)}
    <figure class="records-photo">
      <a
        data-sveltekit-reload
        target="_blank"
        rel="noreferrer"
        href={p.src(file.id)}
        download={file.mime === 'application/pdf' ? 'document.pdf' : undefined}
      >
        {#if file.mime === 'application/pdf'}Download PDF{:else}<img
            alt="View attachment"
            src={p.src(file.id)}
          />{/if}
      </a>

      <button
        type="button"
        class="secondary"
        onclick={() => (keep = keep.filter((id) => id !== file.id))}
      >
        {photo
          ? 'Remove photo'
          : (file.mime === 'application/pdf' ? 'Remove PDF ' : 'Remove photo ') + (index + 1)}
      </button>
      <figcaption>{size(file.bytes)}</figcaption>
    </figure>
  {/each}
  {#each files as file, index (file)}
    {const url = $derived(URL.createObjectURL(file))}
    <figure class="records-photo" {@attach () => () => URL.revokeObjectURL(url)}>
      {#if file.type.startsWith('image/')}
        <a href={url} target="_blank" rel="noreferrer">
          <img alt="Preview attachment" src={url} decoding="async" />
        </a>
      {:else}
        <a href={url} download="preview.pdf">Preview PDF</a>
      {/if}

      {#if file.size < originals[index].size}
        <button
          type="button"
          class="secondary"
          disabled={working}
          onclick={() => (files[index] = originals[index])}
        >
          Use original
        </button>
      {/if}
      <button
        type="button"
        class="secondary"
        disabled={working}
        onclick={() => {
          files = files.filter((_, i) => i !== index);
          originals = originals.filter((_, i) => i !== index);
        }}
      >
        {photo
          ? 'Remove photo'
          : (file.type === 'application/pdf' ? 'Remove PDF ' : 'Remove photo ') +
            (keep.length + index + 1)}
      </button>
      <figcaption>
        {file.name} · {originals[index].size === file.size
          ? 'Original'
          : size(originals[index].size) + ' →'}
        {size(file.size)}
      </figcaption>
    </figure>
  {/each}
</div>
{/if}
