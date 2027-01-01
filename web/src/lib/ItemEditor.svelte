<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { planner, taskCompletionState } from './planner.svelte';
  import type { EditorState, Draft } from './model';
  import { recordNames, petChecks, displayName } from './fields';
  import { animateFromOrigin } from './motion';
  import Showcase from './Showcase.svelte';
  import Hold from './Hold.svelte';
  import Attachments from './Attachments.svelte';
  import ItemFields from './ItemFields.svelte';
  import VehicleIcon from './VehicleIcon.svelte';
  import { recordWizardSteps, type RecordWizardStep } from './record-wizard';
  import { TASK_SLOTS_MAX_BYTES, parseTaskSlots, serializeTaskSlots } from './ongoing';
  import { formatDurationInput, formatMinutes, parseTaskDuration } from './time';
  let { editor }: { editor: EditorState } = $props();
  const p = planner();
  const source = untrack(() => editor.item);
  let draft = $state<Draft>(untrack(() => ({ ...editor.draft, details: { ...editor.draft.details } })));
  const originalSlot = untrack(() => editor.occurrenceId
    ? parseTaskSlots(editor.draft.details.task_slots).find((slot) => slot.id === editor.occurrenceId)
    : undefined);
  let slotDate = $state(originalSlot?.date ?? '');
  let slotTime = $state(originalSlot?.time ?? '');
  let slotDuration = $state(originalSlot ? formatMinutes(originalSlot.duration) : '');
  let slotDurationError = $state('');
  function updateSlotDuration(input: HTMLInputElement) {
    const formatted = formatDurationInput(input.value, input.selectionStart ?? input.value.length);
    slotDuration = input.value = formatted.value;
    input.setSelectionRange(formatted.caret, formatted.caret);
    const error = parseTaskDuration(slotDuration, 1) === undefined ? 'Enter a duration from 00:01 to 24:00.' : '';
    input.setCustomValidity(error);
    if (!error) slotDurationError = '';
    else if (slotDurationError) slotDurationError = error;
  }
  const kind = untrack(() => draft.kind);
  const birthday = kind === 'anniversary';
  const medication = kind === 'medication';
  const record = untrack(() => draft.details.entity_type === 'record');
  const activity = untrack(() => draft.details.entity_type === 'activity');
  const recordWizard = record && !source && (kind === 'vehicle' || kind === 'pet' || kind === 'document');
  const generic = !record && !activity && !birthday && !medication;
  const noun = recordNames[kind as keyof typeof recordNames];
  const parent = $derived(
    activity ? p.data.items.find((i) => i.id === draft.details.parent_id) : undefined
  );
  const canComplete = !!source && !birthday && !medication && !record && kind !== 'budget' && kind !== 'event';
  const action = source ? 'Edit' : 'Add';
  const title = $derived(
    activity
      ? (source ? 'Edit element of ' : 'Add element to ') + (parent?.title || 'record')
      : record
        ? action + ' ' + noun + (source ? ' info' : '')
        : birthday
          ? source
            ? 'Birthday details'
            : 'Add birthday'
          : action +
            ' ' +
            ((
              {
                todo: 'task',
                shopping: 'shopping item',
                vehicle: 'vehicle entry',
                pet: 'pet entry',
                budget: 'transaction'
              } as Record<string, string>
            )[kind] ?? kind)
  );
  const deleteLabel = generic
    ? 'delete'
    : activity
      ? 'delete element'
      : birthday
        ? 'delete birthday'
        : medication
          ? 'delete medication'
          : 'delete ' + noun;
  const snapshot = $derived(
    source ? (p.data.items.find((i) => i.id === source.id) ?? source) : undefined
  );
  const completion = $derived(snapshot ? taskCompletionState(snapshot, editor.occurrenceDate ?? p.today, editor.occurrenceId) : undefined);
  const shown = $derived(snapshot && completion?.slot
    ? { ...snapshot, date: completion.slot.date, completed: completion.completed,
        details: { ...snapshot.details, time: completion.slot.time, duration: String(completion.slot.duration) } }
    : snapshot);
  let dialog: HTMLDialogElement;
  let files = $state<File[]>(untrack(() => editor.uploads?.slice() ?? []));
  let keep = $state<string[]>(
    untrack(() => editor.keep?.slice() ?? source?.files.map((f) => f.id) ?? [])
  );
  let editing = $state(untrack(() => !source || editor.uploads !== undefined));
  let working = $state(false);
  let saving = $state(false);
  let message = $state('');
  let wizardIndex = $state(0);
  const wizardSteps = $derived(recordWizard ? recordWizardSteps(draft, kind === 'pet' && editor.uploads !== undefined) : []);
  const wizardStep = $derived(wizardSteps[wizardIndex]);
  let photoChanged = false;
  const locked = $derived(saving || p.busy || working);

  untrack(() => {
    if (birthday && draft.details.person) draft.title = draft.details.person.trim();
    if (medication) {
      if (draft.details.recurrence !== 'daily') draft.details.end_date = draft.date ?? '';
      draft.details.recurrence = 'daily';
    }
    if (record && kind === 'document') draft.details.reminder_days ??= '30';
  });
  onMount(() => {
    const origin = document.activeElement;
    dialog.showModal();
    if (generic || (!source && (record || medication))) animateFromOrigin(dialog, origin);
  });
  async function showEditor(next: boolean) {
    if (locked) return;
    if (next && photoChanged && snapshot) {
      version = snapshot.updated_at;
      keep = snapshot.files.map((file) => file.id);
      photoChanged = false;
    }
    editing = next;
    await tick();
    dialog.scrollTop = 0;
    dialog
      .querySelector<HTMLButtonElement>(next ? '.showcase-back' : '.showcase-actions .showcase-edit')
      ?.focus({ preventScroll: true });
  }
  async function showWizardStep(step: number) {
    wizardIndex = step;
    message = '';
    await tick();
    dialog.scrollTop = 0;
    dialog.querySelector<HTMLElement>('[data-wizard-input]')?.focus({ preventScroll: true });
  }
  function wizardError(step: RecordWizardStep) {
    if (step.kind === 'vehicle_type' && !draft.details.vehicle_type) return 'Choose a vehicle type.';
    if (step.kind === 'name') {
      if (!draft.title.trim()) return 'Please enter a name.';
      if (new TextEncoder().encode(draft.title.trim()).length > 200) return 'Name must be at most 200 bytes.';
    }
    if (step.kind === 'detail') {
      const value = draft.details[step.field[0]]?.trim() ?? '';
      if (new TextEncoder().encode(value).length > 500) return 'This field must be at most 500 bytes.';
      if (step.field[0] === 'reminder_days' && draft.details.expiry_date && !value)
        return 'Set reminder days to 0 to disable the reminder.';
    }
    return '';
  }
  async function skipWizardStep() {
    if (locked || !wizardStep?.optional) return;
    if (wizardStep.kind === 'detail') {
      const key = wizardStep.field[0];
      if (key === 'reminder_days' && draft.details.expiry_date) draft.details.reminder_days = '0';
      else delete draft.details[key];
    } else if (wizardStep.kind === 'pet_checks') {
      for (const [key] of petChecks) draft.details[key] = 'false';
    } else if (wizardStep.kind === 'priority') {
      draft.priority = 'medium';
    }
    if (wizardIndex < wizardSteps.length - 1) await showWizardStep(wizardIndex + 1);
    else dialog.querySelector<HTMLFormElement>('form')?.requestSubmit();
  }
  function close() {
    dialog.close();
    p.editor = null;
  }
  // An open editor must follow its own completion save, but keep the original version for stale edits.
  let version = source?.updated_at;
  async function changePhoto(file: File) {
    if (!snapshot) return;
    const { id, updated_at, created_at, files: previous, ...item } = snapshot;
    await p.send({ op: 'save', id, version: updated_at, item, keep: [] }, [file], true);
    photoChanged = true;
    version = p.data.items.find((i) => i.id === id)?.updated_at;
  }
  async function complete() {
    if (!snapshot || locked) return;
    if (!(await p.completeTask(snapshot, editor.occurrenceDate ?? p.today, editor.occurrenceId))) throw new Error(p.notice);
    const updated = p.data.items.find((item) => item.id === snapshot.id);
    version = updated?.updated_at;
    draft.completed = updated?.completed ?? snapshot.completed;
    if (updated && kind === 'todo' && !snapshot.date) {
      for (const key of ['task_slots', 'ongoing_completed_on', 'ongoing_completed_slot'] as const) {
        const value = updated.details[key];
        if (value === undefined) delete draft.details[key];
        else draft.details[key] = value;
      }
      const slot = editor.occurrenceId
        ? parseTaskSlots(updated.details.task_slots).find((entry) => entry.id === editor.occurrenceId)
        : undefined;
      if (slot) {
        slotDate = slot.date;
        slotTime = slot.time;
        slotDuration = formatMinutes(slot.duration);
        slotDurationError = '';
      }
    }
  }
  async function removeOccurrence() {
    if (!snapshot || !editor.occurrenceId || locked) return;
    if (!(await p.removeTaskSlot(snapshot, editor.occurrenceId, editor.occurrenceDate ?? p.today)))
      throw new Error(p.notice);
    close();
  }
  async function remove() {
    if (!source || locked) return;
    if (record && p.data.items.some((i) => i.details.parent_id === source.id))
      throw new Error("Delete this record's elements first.");
    saving = true;
    try {
      await p.send({ op: 'delete', id: source.id });
      close();
    } finally {
      saving = false;
    }
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (locked || !editing) return;
    message = '';
    if (recordWizard) {
      message = wizardError(wizardStep);
      if (message) return;
      if (wizardIndex < wizardSteps.length - 1) {
        await showWizardStep(wizardIndex + 1);
        return;
      }
    }
    const item = $state.snapshot(draft);
    item.title = item.title.trim();
    if (!item.date) item.date = null;
    const d = item.details;
    if (editor.occurrenceId) {
      const slots = parseTaskSlots(d.task_slots);
      if (!slots.some((slot) => slot.id === editor.occurrenceId)) {
        message = 'This scheduled occurrence no longer exists.';
        return;
      }
      const duration = parseTaskDuration(slotDuration, 1);
      if (!slotDate || !slotTime || duration === undefined) {
        message = 'Enter a valid date, start time and duration for this occurrence.';
        return;
      }
      try {
        d.task_slots = serializeTaskSlots(slots.map((slot) => slot.id === editor.occurrenceId
          ? { ...slot, date: slotDate, time: slotTime, duration } : slot));
      } catch (error) {
        message = (error as Error).message;
        return;
      }
    }
    if (!item.title) {
      message = 'Please enter a name.';
      return;
    }
    if (record && kind === 'vehicle') d.vehicle = item.title;
    if (record && kind === 'pet') {
      d.pet_name = item.title;
      for (const [key] of petChecks) d[key] ??= 'false';
    }
    if (record && kind === 'document' && d.expiry_date && !d.reminder_days) {
      message = 'Set reminder days to 0 to disable the reminder.';
      return;
    }
    if (birthday) {
      if (!item.date) {
        message = 'Enter a valid birthday in DD/MM format.';
        return;
      }
      d.gift_ideas = d.gift_ideas?.trim() || '';
      if (d.person) {
        d.person = item.title;
        item.title = source?.title || item.title;
      }
    }
    if (medication) {
      if (!item.date || (d.end_date && d.end_date < item.date)) {
        message = 'Enter a valid start date and an end date on or after it.';
        return;
      }
      if (
        d.doses_per_day &&
        (!/^\d+$/.test(d.doses_per_day) || Number(d.doses_per_day) < 1 || Number(d.doses_per_day) > 100)
      ) {
        message = 'Doses per day must be an integer from 1 to 100.';
        return;
      }
    }
    if (activity && !parent) {
      message = 'The linked record could not be found.';
      return;
    }
    if (record)
      for (const [key, value] of Object.entries(d))
        if (typeof value === 'string') Object.assign(d, { [key]: value.trim() });
    const bytes = (value: string) => new TextEncoder().encode(value).length;
    if (bytes(draft.title.trim()) > 200 || bytes(item.title) > 200) {
      message = 'Name must be at most 200 bytes.';
      return;
    }
    if (
      bytes(item.notes) > 20000 ||
      Object.entries(d).some(
        ([key, value]) => typeof value === 'string' && bytes(value) > (key === 'task_slots' ? TASK_SLOTS_MAX_BYTES : key === 'gift_ideas' ? 5000 : 500)
      )
    ) {
      message =
        'One or more fields are too long. Use up to 20,000 bytes for notes, 5,000 for gift ideas and 500 for other details.';
      return;
    }
    saving = true;
    try {
      await p.send({ op: 'save', item, id: source?.id, version, keep: [...keep] }, files.slice(), true);
      if (record || activity) {
        const id = activity
          ? parent?.id
          : (source?.id ?? p.data.items.find((i) => i.kind === kind && i.title === item.title)?.id);
        if (id && !p.expanded.includes(id)) p.expanded.push(id);
      }
      close();
    } catch (error) {
      message = (error as Error).message;
    } finally {
      saving = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  id={generic ? 'item-dialog' : undefined}
  class={{
    'has-showcase': !!source,
    'records-dialog': (record || activity || medication) && !recordWizard,
    'loan-dialog': recordWizard,
    'loan-wizard': recordWizard,
    'record-wizard': recordWizard,
    'medication-dialog': medication,
    'birthday-dialog': birthday
  }}
  aria-labelledby={editing ? 'dialog-title' : 'showcase-title'}
  data-busy={locked ? '' : undefined}
  oncancel={(e) => {
    if (locked) e.preventDefault();
    else p.editor = null;
  }}
>
  <div class={{ 'showcase-shell': !!source, 'showcase-editing': !!source && editing }}>
    {#if shown}<Showcase
        item={shown}
        {editing}
        {parent}
        busy={locked}
        {close}
        {remove}
        edit={() => showEditor(true)}
        complete={canComplete ? complete : undefined}
        completionDisabled={completion?.disabled}
        completionReason={completion?.reason}
        removeOccurrence={editor.occurrenceId ? removeOccurrence : undefined}
        bind:photoWorking={working}
        {changePhoto}
      />{/if}
    <form
      id={generic ? 'item-form' : undefined}
      class={{ 'calendar-event-editor': (!source && p.view === 'calendar') || kind === 'todo' }}
      inert={!editing}
      aria-hidden={!editing}
      aria-busy={saving}
      onsubmit={submit}
    >
      {#if recordWizard && wizardStep}
        <div class="loan-dialog-heading" id="dialog-title">{title}</div>
        <p class="loan-wizard-progress" aria-live="polite">
          Step {wizardIndex + 1} of {wizardSteps.length}{wizardStep.optional ? ' · Optional' : ''}
        </p>
        <progress class="loan-wizard-bar" aria-label={noun + ' setup progress'} max={wizardSteps.length} value={wizardIndex + 1}></progress>
        <div class="loan-wizard-content">
          <h2 class="loan-wizard-title" id="record-wizard-step-title">{wizardStep.title}</h2>
          {#if wizardStep.kind === 'vehicle_type'}
            <fieldset class="loan-wizard-choices">
              <legend>Vehicle type</legend>
              {#each [['car', 'Car'], ['motorcycle', 'Motorcycle / scooter']] as [value, label]}
                <label class="loan-wizard-choice">
                  <input type="radio" name="vehicle_type" {value} data-wizard-input
                    checked={draft.details.vehicle_type === value}
                    onclick={() => {
                      if (value === 'car' || value === 'motorcycle') draft.details.vehicle_type = value;
                      void showWizardStep(wizardIndex + 1);
                    }} />
                  <span aria-hidden="true"><VehicleIcon type={value === 'car' ? 'car' : 'motorcycle'} /></span>
                  <span><strong>{label}</strong></span>
                </label>
              {/each}
            </fieldset>
          {:else if wizardStep.kind === 'name'}
            <label>{wizardStep.title}
              <input type="text" name="name" maxlength="200" required data-wizard-input bind:value={draft.title} />
            </label>
          {:else if wizardStep.kind === 'detail'}
            {const [key, , type, min, max] = $derived(wizardStep.field)}
            <label>{wizardStep.title}
              <input type={type || 'text'} name={key} {min} {max}
                step={type === 'number' ? 1 : undefined}
                inputmode={type === 'number' ? 'numeric' : undefined}
                maxlength={type ? undefined : 500}
                value={draft.details[key] ?? ''} data-wizard-input
                oninput={(event) => (draft.details = { ...draft.details, [key]: event.currentTarget.value })} />
            </label>
          {:else if wizardStep.kind === 'pet_checks'}
            <div class="records-pet-checks" role="group" aria-labelledby="record-wizard-step-title">
              {#each petChecks as [key, label]}
                <label class="record-wizard-checkbox">
                  <input type="checkbox" name={key} data-wizard-input checked={draft.details[key] === 'true'}
                    onchange={(event) => (draft.details[key] = event.currentTarget.checked ? 'true' : 'false')} />
                  {label}
                </label>
              {/each}
            </div>
          {:else if wizardStep.kind === 'priority'}
            <label>Expiry priority
              <select name="priority" aria-label="Expiry priority" data-wizard-input bind:value={draft.priority}>
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
              </select>
            </label>
          {/if}
          {#if kind === 'document' || (kind === 'pet' && editor.uploads !== undefined)}
            <fieldset class="records-fieldset" hidden={wizardStep.kind !== 'attachments'} disabled={locked}>
              <Attachments photo={kind === 'pet'} existing={[]} bind:files bind:working bind:keep />
            </fieldset>
          {/if}
        </div>
        {#if message}<p class="loan-error" role="alert">{message}</p>{/if}
        <div class="loan-dialog-actions record-wizard-actions">
          <button type="button" class="loan-button" disabled={locked} onclick={close}>Cancel</button>
          <div class="loan-wizard-navigation">
            {#if wizardIndex > 0}
              <button type="button" class="loan-button" disabled={locked} onclick={() => showWizardStep(wizardIndex - 1)}>Back</button>
            {/if}
            {#if wizardStep.optional && (wizardStep.kind !== 'attachments' || files.length === 0)}
              <button type="button" class="loan-button" disabled={locked} onclick={skipWizardStep}>Skip</button>
            {/if}
            <button type="submit" class="loan-button loan-primary" disabled={locked}>
              {wizardIndex < wizardSteps.length - 1 ? 'Next' : saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      {:else}
      {#if source}
        <button type="button" class="showcase-back" disabled={locked} onclick={() => showEditor(false)}>
          ← Back to details
        </button>
      {/if}
      {#if generic}
        <div class="dialog-head">
          <div>
            <p class="eyebrow">NEW ENTRY</p>
            <h2 id="dialog-title">{title}</h2>
          </div>
          <button
            type="button"
            class="close"
            id="close-dialog"
            aria-label="Close"
            disabled={locked}
            onclick={close}
          >
            ×
          </button>
        </div>
      {:else}
        <h2 id="dialog-title">{title}</h2>
      {/if}
      <fieldset class="records-fieldset" disabled={saving || p.busy}>
        <ItemFields bind:draft existing={!!source} occurrenceEditing={!!originalSlot} />
        {#if originalSlot}
          <div class="form-grid event-fields">
            <label>Scheduled date<input type="date" required bind:value={slotDate} /></label>
            <label>Scheduled time<input type="time" required bind:value={slotTime} /></label>
            <label>Duration<input type="text" inputmode="numeric" autocomplete="off" maxlength="5"
              placeholder="--:--" required value={slotDuration}
              aria-label="Duration"
              aria-invalid={slotDurationError ? 'true' : undefined}
              aria-describedby={slotDurationError ? 'slot-duration-error' : 'slot-duration-help'}
              oninput={(event) => updateSlotDuration(event.currentTarget)}
              onblur={(event) => (slotDurationError = event.currentTarget.validationMessage)}
              oninvalid={(event) => (slotDurationError = event.currentTarget.validationMessage)} />
              <small id="slot-duration-help">1 minute to 24 hours</small>
              {#if slotDurationError}<small id="slot-duration-error" class="error" role="alert">{slotDurationError}</small>{/if}
            </label>
          </div>
        {/if}
        {#if activity || birthday || kind === 'document' || (kind === 'vehicle' && !record) || (kind === 'pet' && record && editor.uploads !== undefined)}
          <Attachments
            photo={birthday || (kind === 'pet' && record)}
            existing={source?.files || []}
            bind:files
            bind:working
            bind:keep
          />
        {/if}
      </fieldset>
      {#if message}<p class="error" role="alert">{message}</p>{/if}
      <div class={generic ? 'dialog-actions' : 'records-dialog-actions'}>
        {#if source}
          <Hold
            label={deleteLabel}
            class={generic ? 'delete-button' : 'records-delete'}
            disabled={locked}
            confirmation={'Delete "' + displayName(source) + '"? This cannot be undone.'}
            action={async () => {
              try {
                await remove();
              } catch (error) {
                message = (error as Error).message;
              }
            }}
          />
        {/if}
        {#if generic}<span></span>{/if}
        <button type="button" class="secondary" disabled={locked} onclick={close}>Cancel</button>
        <button type="submit" class="primary" disabled={locked}>
          {working
            ? 'Preparing files…'
            : saving
              ? 'Saving…'
              : birthday
                ? 'Save birthday'
                : medication
                  ? 'Save medication'
                  : generic
                    ? 'Save Item'
                    : 'Save'}
        </button>
      </div>
      {/if}
    </form>
  </div>
</dialog>
