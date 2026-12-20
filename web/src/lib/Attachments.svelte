<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { planner } from './planner.svelte';
  import { size } from './domain';
  import type { Attachment } from './model';
  let {
    photo,
    existing,
    keep = $bindable(),
    files = $bindable(),
    working = $bindable()
  }: {
    photo: boolean;
    existing: Attachment[];
    keep: string[];
    files: File[];
    working: boolean;
  } = $props();
  const p = planner();
  let originals = $state.raw<File[]>(untrack(() => files.slice())),
    message = $state(''),
    worker: Worker | undefined;
  onDestroy(() => worker?.terminate());
  async function prepare(list: File[]) {
    working = true;
    message = '';
    try {
      if (list.length + keep.length + files.length > (photo ? 1 : 20))
        throw new Error(photo ? 'Remove the existing photo first.' : 'Choose up to 20 files.');
      for (const file of list) {
        if (file.size > 25000000) throw new Error('Choose a source file smaller than 25 MB.');
        if (
          !['image/png', 'image/jpeg', 'image/webp', ...(photo ? [] : ['application/pdf'])].includes(
            file.type
          )
        )
          throw new Error('Unsupported file type.');
      }
      const offset = files.length;
      originals = [...originals, ...list];
      files = [...files, ...list];
      for (const [index, file] of list.entries()) {
        const output = await new Promise<Blob>((resolve, reject) => {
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

<div class="stack wide">
  <label>
    {photo ? 'Profile photo' : 'Photos and PDFs'}<input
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
  <small>
    {photo ? 'One image up to 1 MiB' : '20 files · 3 MiB encoded images · 5 MB per PDF · 12 MB per save'}
  </small>
  {#if working}<p role="status">Optimising on this device…</p>{/if}
  {#if message}<p role="alert">{message}</p>{/if}
  {#each existing.filter((f) => keep.includes(f.id)) as file}
    <div class="row wrap">
      <a
        data-sveltekit-reload
        target="_blank"
        rel="noreferrer"
        href={p.src(file.id)}
        download={file.mime === 'application/pdf' ? 'document.pdf' : undefined}
      >
        {#if file.mime.startsWith('image/')}<img
            width="74"
            alt="View attachment"
            src={p.src(file.id)}
          />{:else}Download PDF{/if}
      </a>{size(file.bytes)}
      <button
        type="button"
        class="danger push"
        onclick={() => (keep = keep.filter((id) => id !== file.id))}
      >
        Remove
      </button>
    </div>
  {/each}
  {#each files as file, i (file)}
    {const url = $derived(URL.createObjectURL(file))}
    <div class="row wrap" {@attach () => () => URL.revokeObjectURL(url)}>
      {#if file.type.startsWith('image/')}<a href={url} target="_blank" rel="noreferrer">
          <img width="74" alt="Preview attachment" src={url} decoding="async" />
        </a>
      {:else}<a href={url} download="preview.pdf">Preview PDF</a>{/if}
      <small>
        {file.name} · {originals[i].size === file.size ? 'Original' : size(originals[i].size) + ' →'}
        {size(file.size)}
      </small>
      {#if file.size < originals[i].size}<button
          type="button"
          disabled={working}
          onclick={() => (files = files.map((f, n) => (n === i ? originals[i] : f)))}
        >
          Use original
        </button>{/if}
      <button
        type="button"
        class="danger push"
        disabled={working}
        onclick={() => {
          files = files.filter((_, n) => n !== i);
          originals = originals.filter((_, n) => n !== i);
        }}
      >
        Remove
      </button>
    </div>
  {/each}
</div>
