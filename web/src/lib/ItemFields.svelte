<script lang="ts">
  import { fields, petChecks } from './fields';
  import { birthdayDate } from './domain';
  import { formatDurationInput, formatMinutes, parseTaskDuration } from './time';
  import { parseTaskSlots } from './ongoing';
  import type { Details, Draft } from './model';
  let { draft = $bindable(), existing, occurrenceEditing = false }: { draft: Draft; existing: boolean; occurrenceEditing?: boolean } = $props();
  const kind = $derived(draft.kind);
  const d = $derived(draft.details);
  const scheduledOngoing = $derived(kind === 'todo' && parseTaskSlots(d.task_slots).length > 0);
  const record = $derived(d.entity_type === 'record');
  const activity = $derived(d.entity_type === 'activity');
  const originalBirthday = draft.date;
  let birthday = $state(
    originalBirthday ? originalBirthday.slice(8, 10) + '/' + originalBirthday.slice(5, 7) : ''
  );
  let birthdayMonthError = $state(false);
  function updateBirthday(input: HTMLInputElement) {
    const raw = input.value;
    const position = input.selectionStart ?? raw.length;
    const before = raw.slice(0, position);
    const slash = raw.indexOf('/');
    const digits = raw.replace(/\D/g, '');
    const day = (slash < 0 ? digits.slice(0, 2) : raw.slice(0, slash).replace(/\D/g, '')).slice(0, 2);
    const month = (slash < 0 ? digits.slice(2) : raw.slice(slash + 1).replace(/\D/g, '')).slice(0, 2);
    if (month && (month[0] > '1' || (month.length === 2 && (month === '00' || Number(month) > 12)))) {
      birthdayMonthError = true;
      input.value = birthday;
      const caret = Math.min(position, birthday.length);
      input.setSelectionRange(caret, caret);
      return;
    }
    birthdayMonthError = false;
    birthday = day + (slash >= 0 || month ? '/' + month : '');
    const count = before.replace(/\D/g, '').length;
    const caret = Math.min(
      birthday.length,
      count + (before.includes('/') || count > day.length ? 1 : 0)
    );
    input.value = birthday;
    input.setSelectionRange(caret, caret);
    draft.date = birthdayDate(month, day, originalBirthday);
  }
  const choices = $derived.by(() => {
    const list =
      kind === 'vehicle'
        ? ['maintenance', 'repair', 'receipt', 'reminder', 'appointment', 'other']
        : ['appointment', 'reminder', 'receipt', 'other'];
    if (d.activity_type && !list.includes(d.activity_type)) list.push(d.activity_type);
    return list;
  });
  const titleLabels = {
    event: 'Event name',
    todo: 'Task name',
    shopping: 'Item name',
    document: 'Document name',
    pet: 'Entry name',
    vehicle: 'Entry name',
    budget: 'Transaction name',
    loan: 'Name',
    medication: 'Medication name',
    anniversary: "Person's name"
  };
  let duration = $state(draft.details.duration ? formatMinutes(Number(draft.details.duration)) : '');
  let durationError = $state('');
  let durationInput = $state<HTMLInputElement>();
  function setTaskTime(time: string) {
    const hadTime = !!draft.details.time;
    const details: Details = { ...draft.details, time };
    if (time) details.duration ||= '60';
    else {
      delete details.time;
      delete details.duration;
    }
    draft.details = details;
    if (!time || !hadTime) {
      duration = details.duration ? formatMinutes(Number(details.duration)) : '';
      durationError = '';
      durationInput?.setCustomValidity('');
    }
  }
  function updateDuration(input: HTMLInputElement) {
    const formatted = formatDurationInput(input.value, input.selectionStart ?? input.value.length);
    duration = formatted.value;
    input.value = duration;
    input.setSelectionRange(formatted.caret, formatted.caret);
    if (!duration) {
      delete draft.details.duration;
      input.setCustomValidity('');
      durationError = '';
      return;
    }
    const minutes = parseTaskDuration(duration);
    const error = minutes === undefined ? 'Enter a duration from 00:15 to 24:00.' : '';
    input.setCustomValidity(error);
    if (minutes !== undefined) {
      draft.details.duration = String(minutes);
      durationError = '';
    } else if (durationError) durationError = error;
  }
</script>

{#snippet priority(label = 'Priority')}
  <label>
    {label}<select name="priority" bind:value={draft.priority}>
      <option value="low">Low</option><option value="medium">Medium</option><option value="high">
        High
      </option>
    </select>
  </label>
{/snippet}
{#snippet details(keys: (keyof Details)[] = [])}
  {#each fields(draft).filter(([key]) => !keys.length || keys.includes(key)) as [key, label, type, min, max] (key)}
    <label>
      {label}
      {#if key === 'record_type'}
        <select name={key} bind:value={d.record_type}>
          <option value="maintenance">Maintenance</option><option value="repair">Repair</option><option
            value="vehicle"
          >
            Vehicle details
          </option>
        </select>
      {:else}
        <input
          type={type || 'text'}
          inputmode={type === 'number' ? (kind === 'budget' ? 'decimal' : 'numeric') : undefined}
          name={key}
          {min}
          {max}
          step={type === 'number' ? (kind === 'budget' ? 0.01 : 1) : undefined}
          maxlength={type ? undefined : 500}
          value={d[key] ?? ''}
          oninput={(e) => (draft.details = { ...d, [key]: e.currentTarget.value })}
        />
      {/if}
    </label>
  {/each}
{/snippet}
{#snippet notes(label: string, full = false)}
  <label class={{ full }}>
    {label}<textarea
      name="notes"
      rows="3"
      maxlength="20000"
      placeholder={full ? 'Add any details...' : undefined}
      bind:value={draft.notes}></textarea>
  </label>
{/snippet}

{#if record || activity}
  <div class="records-form-grid">
    <label>
      {activity
        ? 'Element name'
        : kind === 'vehicle'
          ? 'Vehicle name'
          : kind === 'pet'
            ? 'Pet name'
            : 'Document name'}
      <input type="text" name="name" maxlength="200" required bind:value={draft.title} />
    </label>
    {#if record && kind === 'vehicle' && existing}
      <label>
        Vehicle type
        <select name="vehicle_type" value={d.vehicle_type ?? ''} onchange={(event) => {
          const value = event.currentTarget.value;
          if (value === 'car' || value === 'motorcycle') d.vehicle_type = value;
          else delete d.vehicle_type;
        }}>
          <option value="">Not specified</option>
          <option value="car">Car</option>
          <option value="motorcycle">Motorcycle / scooter</option>
        </select>
      </label>
    {/if}
    {#if activity}
      <label>
        Type<select name="activity_type" bind:value={d.activity_type}>
          {#each choices as key}<option value={key}>{key[0].toUpperCase() + key.slice(1)}</option>{/each}
        </select>
      </label>
      <label>Date<input type="date" name="date" bind:value={draft.date} /></label>
      {#if d.activity_type !== 'receipt'}{@render priority()}{/if}
      {@render notes('Notes')}
      <label class="records-checkbox">
        <input type="checkbox" name="completed" bind:checked={draft.completed} />Completed
      </label>
    {:else}
      {@render details()}
      {#if kind === 'document'}
        {#if d.expiry_date}{@render priority('Expiry priority')}{/if}
        {#if existing}{@render notes('Notes')}{/if}
      {:else if kind === 'pet'}
        <div class="records-pet-checks">
          {#each petChecks as [key, label]}
            <label class="records-checkbox">
              <input
                type="checkbox"
                name={key}
                checked={d[key] === 'true'}
                onchange={(e) => (d[key] = e.currentTarget.checked ? 'true' : 'false')}
              />{label}
            </label>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
{:else if kind === 'medication'}
  <div class="records-form-grid">
    <label>
      Medication name<input
        name="name"
        type="text"
        maxlength="200"
        placeholder="Paracetamol"
        required
        bind:value={draft.title}
      />
    </label>
    <label>Start date<input type="date" name="start_date" required bind:value={draft.date} /></label>
    <label class="medication-end-date">
      End date (optional)<input type="date" name="end_date" bind:value={d.end_date} />
    </label>
    <p class="records-muted full">Leave the end date empty for ongoing daily reminders.</p>
    <label>
      Doses per day<input
        type="number"
        inputmode="numeric"
        min="1"
        max="100"
        step="1"
        name="doses_per_day"
        value={d.doses_per_day ?? ''}
        oninput={(e) => (d.doses_per_day = e.currentTarget.value)}
      />
    </label>
    <label>Dosage<input type="text" name="dosage" maxlength="500" bind:value={d.dosage} /></label>
    {@render notes('Additional information')}
  </div>
{:else if kind === 'anniversary'}
  <div class="records-form-grid">
    <label>
      Person's name<input name="name" type="text" maxlength="200" required bind:value={draft.title} />
    </label>
    <label>
      Birthday (DD/MM)<input
        type="text"
        name="birthday"
        inputmode="numeric"
        placeholder="DD/MM"
        pattern={'[0-9]{2}/[0-9]{2}'}
        title="Enter a date in DD/MM format, for example 29/02."
        maxlength="5"
        required
        value={birthday}
        aria-label="Birthday (DD/MM)"
        aria-invalid={birthdayMonthError ? 'true' : undefined}
        aria-describedby={birthdayMonthError ? 'birthday-month-error' : undefined}
        oninput={(e) => updateBirthday(e.currentTarget)}
      />
      {#if birthdayMonthError}
        <small id="birthday-month-error" class="error" role="alert">Use a month from 01 to 12. Your entry was not applied.</small>
      {/if}
    </label>
    <label>
      Gift ideas<textarea name="gift_ideas" maxlength="5000" rows="3" bind:value={d.gift_ideas}
      ></textarea>
    </label>
    {@render notes('Extra info')}
  </div>
{:else}
  <div class={['form-grid', { 'event-fields': kind === 'event' || kind === 'todo' }]}>
    <label class="full">
      {titleLabels[kind]}<input
        name="title"
        maxlength="200"
        required
        placeholder={kind === 'event'
          ? 'What is happening?'
          : kind === 'todo'
            ? 'What needs done?'
            : 'What would you like to remember?'}
        bind:value={draft.title}
      />
    </label>
    {#if kind !== 'shopping'}
      {#if !occurrenceEditing}<label>
        {kind === 'todo' ? 'Due date' : 'Date'}<input type="date" name="date" required={kind === 'todo' && !!d.time} disabled={scheduledOngoing} bind:value={draft.date} oninput={() => {
          if (kind === 'todo' && draft.date) {
            delete draft.details.ongoing_completed_on;
            delete draft.details.ongoing_completed_slot;
          }
        }} />
        {#if scheduledOngoing}<small>Remove the scheduled occurrences before setting a due date.</small>{/if}
      </label>
      {#if kind === 'event'}{@render details(['time'])}{/if}
      {#if kind === 'todo'}
        <label>
          Start time<input type="time" name="time" value={d.time ?? ''} disabled={scheduledOngoing} oninput={(e) => setTaskTime(e.currentTarget.value)} />
        </label>
      {/if}{/if}
      {#if kind !== 'budget' && kind !== 'event'}{@render priority()}{/if}
      {#if kind === 'todo' && !occurrenceEditing}
        <label>
          Duration<input
            type="text"
            name="duration"
            inputmode="numeric"
            autocomplete="off"
            maxlength="5"
            placeholder="--:--"
            disabled={!d.time}
            bind:this={durationInput}
            value={duration}
            aria-invalid={durationError ? 'true' : undefined}
            aria-describedby={durationError ? 'duration-error' : 'duration-help'}
            oninput={(e) => updateDuration(e.currentTarget)}
            onblur={(e) => (durationError = e.currentTarget.validationMessage)}
            oninvalid={(e) => (durationError = e.currentTarget.validationMessage)}
          />
          <small id="duration-help">15 minutes to 24 hours</small>
          {#if durationError}<small id="duration-error" class="error" role="alert">{durationError}</small>{/if}
        </label>
      {/if}
    {/if}
    {#if kind === 'event'}
      {@render details(['location'])}
    {:else}
      <div id="extra-fields" class="extra-fields">
        {#if kind === 'budget'}
          <label>
            Type<select name="direction" bind:value={d.direction}>
              <option value="expense">Expense</option><option value="income">Income</option>
            </select>
          </label>
        {/if}
        {@render details()}
      </div>
    {/if}
    {#if kind !== 'shopping'}{@render notes(
        kind === 'todo' ? 'Task details' : kind === 'event' ? 'Details' : 'Notes',
        true
      )}{/if}
  </div>
{/if}
