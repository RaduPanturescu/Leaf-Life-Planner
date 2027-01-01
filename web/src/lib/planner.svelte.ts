import { loanPrepareUpdate } from './loans';
import { savePreviewLoan, deletePreviewLoan, previewLoans, updatePreviewTransaction } from './loans-preview';
import { listName, shoppingItems, deleteRows } from './shopping';
import { confetti } from './motion';
import { calendarEntries, installmentIndex, ongoingSlots, type Occurrence } from './domain';
import { serializeTaskSlots, taskSlotSegment, type TaskSlot } from './ongoing';
import { taskAdjustment } from './task-adjuster';
import { taskAdjusterSetting } from './task-adjuster-setting';
import { getContext, tick } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import {
  change,
  isPersonal,
  project,
  resolveCommand,
  splitAfterFailure,
  type Change,
  type Personal
} from './changes';
import type { ActionResult, EditorState, SaveReceipt } from './model';
import { invalidateAll } from '$app/navigation';
import {
  blank,
  recordKinds,
  type View,
  type Command,
  type Snapshot,
  type Item,
  type Draft,
  type Kind
} from './model';
import { dayKey, day, birthdayDate } from './domain';
import { cents } from './domain';
import { cardBalance, cardEntry, editedRepaymentBalance, openingCard, repaymentLimitVerified } from './credit';

export function taskCompletionState(item: Item, date: string, slotId?: string): {
  slot?: TaskSlot;
  completed: boolean;
  disabled: boolean;
  reason?: string;
} {
  const slots = ongoingSlots(item);
  if (!slots.length) return slotId
    ? { completed: item.completed, disabled: true, reason: 'This scheduled occurrence no longer exists.' }
    : { completed: item.completed, disabled: false };
  const matching = slots.filter((slot) => !!taskSlotSegment(slot, date));
  const slot = slotId
    ? slots.find((entry) => entry.id === slotId)
    : item.completed
      ? slots.find((entry) => entry.id === item.details.ongoing_completed_slot) ?? slots.findLast((entry) => entry.completed)
      : matching.length === 1 ? matching[0] : undefined;
  return {
    slot,
    completed: slot?.completed ?? item.completed,
    disabled: !slot,
    reason: slot ? undefined : matching.length
      ? 'Complete each numbered occurrence separately.'
      : 'Schedule this task on the selected day before completing it.'
  };
}

function taskSlotsPatch(item: Item, slots: TaskSlot[], completedOn: string, completedSlot?: string, pruneFutureOnCompletion = true) {
  const details = { ...item.details };
  const completed = slots.length > 0 && slots.every((slot) => slot.completed);
  const retained = pruneFutureOnCompletion && completed && !item.completed
    ? slots.filter((slot) => slot.date <= completedOn) : slots;
  if (retained.length) details.task_slots = serializeTaskSlots(retained);
  else delete details.task_slots;
  if (completed) {
    details.ongoing_completed_on = completedOn;
    const last = retained.find((slot) => slot.id === completedSlot) ?? retained.findLast((slot) => slot.completed);
    if (last) details.ongoing_completed_slot = last.id;
    else delete details.ongoing_completed_slot;
  } else {
    delete details.ongoing_completed_on;
    delete details.ongoing_completed_slot;
  }
  return { details, completed };
}

/** Per-page state. Never share a mutable planner between SSR requests. */
export class Planner {
  data = $state.raw<Snapshot>()!;
  view = $state<View>('calendar');
  today = $state(dayKey());
  selected = $state(dayKey());
  month = $state(dayKey());
  budgetMonth = $state(dayKey());
  busy = $state(false);
  notice = $state('');
  timeAdjusterEnabled = $state(false);
  editor = $state.raw<EditorState | null>(null);
  pending = $state(0);
  failures = $state.raw<{ message: string; draft?: EditorState }[]>([]);
  private queue: Change[] = [];
  private confirmed: Snapshot;
  private aliases = new SvelteMap<string, string>();
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  private generation = 0;
  private refreshing?: number;
  private previewUrls = new Set<string>();
  budgetRange = $state(12);
  budgetUi = $state({
    worth: true,
    flipped: true,
    recent: true,
    expanded: false,
    card: 0,
    series: { income: true, expense: true, net: false }
  });
  completedExpanded = $state(false);
  pastExpanded = $state<string[]>([]);
  shoppingOpen = $state(false);
  loanPayment = $state.raw<Occurrence | null>(null);
  private payments = $derived(installmentIndex(this.data.items));
  entries(date: string) {
    return calendarEntries(this.data.items, date, this.payments);
  }
  filters = $state({ event: true, todo: true, anniversary: true, admin: true });
  expanded = $state<string[]>([]);
  constructor(data: Snapshot) {
    this.confirmed = this.data = data;
  }
  create(kind: Kind, date: string | null = null, parent?: Item, card = false) {
    const d = blank(kind, date);
    if (parent) d.details = { entity_type: 'activity', parent_id: parent.id, activity_type: 'other' };
    else if (recordKinds.includes(kind)) d.date = null;
    if (kind === 'budget') {
      if (card) {
        d.details = { budget_type: 'card', debt: '0' };
        d.date = null;
      } else d.date = date || this.today;
    }
    this.editor = { draft: d };
  }
  edit(item: Item, options?: { occurrenceDate?: string; occurrenceId?: string; startEditing?: boolean }) {
    const { kind, title, date, priority, notes, completed, details } = item;
    this.editor = {
      item,
      ...options,
      draft: { kind, title, date, priority, notes, completed, details: { ...details } }
    };
  }
  src(id: string) {
    const key = this.aliases.get(id) ?? id;
    return key.startsWith('blob:') ? key : '/file/' + key;
  }
  /** A delayed page load must not erase the next optimistic edit. */
  receive(data: Snapshot) {
    if (data.user.id !== this.confirmed.user.id || data.demo !== this.confirmed.demo) {
      this.dispose();
      location.reload();
    } else if (
      !this.queue.length &&
      (this.refreshing === undefined || this.refreshing === this.generation)
    )
      this.confirmed = this.data = data;
  }
  dispose() {
    this.disposed = true;
    clearTimeout(this.refreshTimer);
    for (const url of this.previewUrls) URL.revokeObjectURL(url);
    this.previewUrls.clear();
  }
  private async request(command: Command, files: File[]): Promise<ActionResult> {
    const form = new FormData();
    form.set('command', JSON.stringify(command));
    for (const file of files) form.append('files', file);
    const response = await fetch('/action', {
      method: 'POST',
      body: form,
      redirect: 'error',
      headers: { accept: 'application/json', 'x-leaf-account': this.data.user.id }
    });
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw new Error('Session expired. Reload to sign in again.');
    const result: ActionResult = await response.json();
    if (!response.ok)
      throw Object.assign(new Error(result.message || 'Save failed.'), { status: response.status });
    return result;
  }
  private paint() {
    this.pending = this.queue.length;
    this.data = this.queue.reduce((s, j) => project(s, j, this.aliases), this.confirmed);
  }
  private failed(job: Change, reason: string) {
    const { pending, cancelled } = splitAfterFailure(job, this.queue);
    this.queue = pending;
    for (const entry of cancelled) {
      const c = resolveCommand(entry.command, this.aliases);
      const message =
        (c.op === 'save' ? c.item.title + ' — ' : '') +
        (entry === job ? reason : 'An earlier change failed. This edit was cancelled.');
      let draft: EditorState | undefined;
      if (entry.review && c.op === 'save') {
        const source = this.confirmed.items.find((i) => i.id === c.id);
        // Keep local files available for review without silently retrying an ambiguous POST.
        if (!c.id || source) draft = { draft: c.item, item: source, keep: c.keep, uploads: entry.files };
      }
      this.failures = [...this.failures, { message, draft }];
    }
    return cancelled;
  }
  private async flush() {
    while (this.queue.length && !this.disposed) {
      const job = this.queue[0];
      const c = resolveCommand(job.command, this.aliases);
      let finished = [job];
      try {
        const result = await this.request(c, job.files);
        if (this.disposed) return;
        if (c.op === 'save') {
          const ack = result.saved;
          if (!ack || ack.id !== (c.id ?? c.createId) || ack.added.length !== job.attachments.length)
            throw new Error('Save could not be verified. Reload before trying again.');
          this.aliases.set(job.version, ack.updated_at);
          job.attachments.forEach((f, i) => this.aliases.set(f.id, ack.added[i].id));
        }
        this.confirmed = project(this.confirmed, job, this.aliases, result.saved);
        if (result.message) this.notice = result.message;
        this.queue.shift();
      } catch (err) {
        this.queue.shift();
        finished = this.failed(
          job,
          err instanceof TypeError
            ? 'Connection lost. Check the saved data before retrying.'
            : (err as Error).message
        );
      }
      this.paint();
      // A still-open editor can refer to the provisional version or attachment IDs.
      if (!this.queue.length && !this.editor) this.aliases.clear();
      void tick().then(() => {
        for (const entry of finished)
          for (const f of entry.attachments) {
            URL.revokeObjectURL(f.id);
            this.previewUrls.delete(f.id);
          }
      });
    }
    // Refresh cross-device edits and quota once per burst, outside the input path.
    if (!this.disposed)
      this.refreshTimer = setTimeout(() => {
        if (!this.queue.length && !this.busy) void this.refresh();
      }, 450);
  }
  private async refresh() {
    if (this.refreshing !== undefined) {
      this.refreshTimer = setTimeout(() => {
        if (!this.queue.length && !this.disposed && !this.busy) void this.refresh();
      }, 450);
      return;
    }
    this.refreshing = this.generation;
    try {
      await invalidateAll();
    } catch {
      this.notice = 'Refresh failed. Reload to check the latest data.';
    } finally {
      this.refreshing = undefined;
    }
  }
  private enqueue(c: Personal, files: File[], review: boolean) {
    this.generation++;
    clearTimeout(this.refreshTimer);
    const job = change(c, files, review);
    for (const f of job.attachments) this.previewUrls.add(f.id);
    this.queue.push(job);
    this.pending = this.queue.length;
    this.data = project(this.data, job, this.aliases);
    if (this.queue.length === 1) void this.flush();
  }
  /** Personal actions complete locally. Security and billing controls wait for server confirmation. */
  async send(command: Command, files: File[] = [], review = false) {
    if (this.busy) throw Object.assign(new Error('Please wait for the current save.'), { status: 409 });
    this.notice = '';
    if (command.op === 'save' && command.item.kind === 'loan') {
      const id = command.id;
      const current = this.data.items.find((i) => i.id === id);
      if (
        id &&
        (!current ||
          (command.version !== current.updated_at &&
            this.aliases.get(command.version ?? '') !== current.updated_at))
      )
        throw new Error('This loan changed. Close and reopen it before saving.');
      command = { ...command, item: loanPrepareUpdate(current, command.item, command.installment) };
    }
    if (command.op === 'delete') {
      const id = command.id;
      const old = this.data.items.find((i) => i.id === id);
      if (old?.details.budget_type === 'card_entry')
        throw new Error('Card ledger entries cannot be deleted.');
      if (old?.details.budget_type === 'card' && cents(old.details.debt) !== 0)
        throw new Error('Repay the outstanding debt before deleting this card.');
      if (
        old?.kind === 'shopping' &&
        old.details.entity_type !== 'list' &&
        !this.data.items.some(
          (i) => i.kind === 'shopping' && i.id !== id && listName(i) === listName(old)
        )
      )
        command = { ...command, emptyListId: crypto.randomUUID() };
    }
    if (this.data.demo) {
      await this.simulate(command, files);
      return;
    }
    if (isPersonal(command) && !(command.op === 'save' && command.installment !== undefined)) {
      this.enqueue(command, files, review);
      return;
    }
    if (this.pending)
      throw Object.assign(new Error('Wait for your planner to finish syncing first.'), { status: 409 });
    clearTimeout(this.refreshTimer);
    this.busy = true;
    try {
      const result = await this.request(command, files);
      this.notice = result.message;
      await invalidateAll();
    } finally {
      this.busy = false;
    }
  }
  async act(c: Command) {
    try {
      await this.send(c);
      return true;
    } catch (e) {
      this.notice = String((e as Error).message);
      return false;
    }
  }
  async update(item: Item, patch: Partial<Draft>, installment?: number, requireAdjusterDisabled?: boolean) {
    const { id, created_at, updated_at, files, ...draft } = item;
    return await this.act({
      op: 'save',
      id,
      version: updated_at,
      installment,
      paymentDate: installment === undefined ? undefined : dayKey(),
      requireAdjusterDisabled,
      keep: files.map((f) => f.id),
      item: { ...draft, ...patch }
    });
  }
  /** Reminder actions need a confirmed version before recording a cross-device dismissal. */
  async updateConfirmed(item: Item, patch: Partial<Draft>): Promise<SaveReceipt | null> {
    if (this.busy || this.pending) {
      this.notice = 'Wait for your planner to finish syncing first.';
      return null;
    }
    if (this.data.items.find((entry) => entry.id === item.id)?.updated_at !== item.updated_at) {
      this.notice = 'This entry changed. Reload before editing.';
      return null;
    }
    if (this.data.demo) {
      if (!(await this.update(item, patch))) return null;
      const current = this.data.items.find((entry) => entry.id === item.id);
      return current ? { id: current.id, updated_at: current.updated_at, added: [] } : null;
    }
    const { id, created_at, updated_at, files, ...draft } = item;
    this.busy = true;
    this.notice = '';
    try {
      const result = await this.request({
        op: 'save', id, version: updated_at, keep: files.map((file) => file.id), item: { ...draft, ...patch }
      }, []);
      if (!result.saved || result.saved.id !== id || result.saved.added.length)
        throw new Error('Save could not be verified. Reload before trying again.');
      try {
        await invalidateAll();
      } catch {
        this.notice = 'Saved, but refresh failed. Reload to check the latest data.';
      }
      return result.saved;
    } catch (e) {
      this.notice = e instanceof TypeError
        ? 'Connection lost. Check the saved data before retrying.'
        : (e as Error).message;
      return null;
    } finally {
      this.busy = false;
    }
  }
  private async updateTaskSlots(item: Item, slots: TaskSlot[], completedOn: string, completedSlot?: string, pruneFutureOnCompletion = true, requireAdjusterDisabled?: boolean) {
    try {
      return this.update(item, taskSlotsPatch(item, slots, completedOn, completedSlot, pruneFutureOnCompletion), undefined, requireAdjusterDisabled);
    } catch (error) {
      this.notice = (error as Error).message;
      return false;
    }
  }
  async scheduleTask(item: Item, date: string, time: string, slotId?: string) {
    const current = this.data.items.find((entry) => entry.id === item.id);
    if (!current || current.kind !== 'todo' || current.date) {
      this.notice = 'This ongoing task is no longer available.';
      return false;
    }
    const slots = ongoingSlots(current);
    if (slotId) {
      if (!slots.some((slot) => slot.id === slotId)) {
        this.notice = 'This scheduled occurrence no longer exists.';
        return false;
      }
      return this.updateTaskSlots(current, slots.map((slot) => slot.id === slotId ? { ...slot, date, time } : slot),
        current.details.ongoing_completed_on ?? date, current.details.ongoing_completed_slot);
    }
    if (current.completed) {
      this.notice = 'Reopen this task before scheduling another occurrence.';
      return false;
    }
    return this.updateTaskSlots(current, [...slots, { id: crypto.randomUUID(), date, time, duration: 60, completed: false }], date);
  }
  async removeTaskSlot(item: Item, slotId: string, date: string) {
    const current = this.data.items.find((entry) => entry.id === item.id);
    const slots = current ? ongoingSlots(current) : [];
    if (!current || !slots.some((slot) => slot.id === slotId)) {
      this.notice = 'This scheduled occurrence no longer exists.';
      return false;
    }
    return this.updateTaskSlots(current, slots.filter((slot) => slot.id !== slotId), date, undefined, false);
  }
  async completeTask(item: Item, date = this.today, slotId?: string) {
    const completedAt = new Date();
    let current = this.data.items.find((entry) => entry.id === item.id) ?? item;
    let state = taskCompletionState(current, date, slotId);
    if (state.disabled) {
      this.notice = state.reason ?? 'This occurrence is no longer available.';
      return false;
    }
    if (state.slot) {
      if (!state.slot.completed && !this.data.demo) {
        if (this.busy) {
          this.notice = 'Please wait for the current save.';
          return false;
        }
        this.busy = true;
        try {
          this.timeAdjusterEnabled = await taskAdjusterSetting(this.data.user.id);
        } catch (error) {
          this.notice = error instanceof TypeError
            ? 'Could not check the task adjuster setting. Check your connection and retry.'
            : (error as Error).message;
          return false;
        } finally {
          this.busy = false;
        }
        const latest = this.data.items.find((entry) => entry.id === item.id);
        if (!latest) {
          this.notice = 'This task is no longer available.';
          return false;
        }
        current = latest;
        state = taskCompletionState(current, date, slotId);
        if (state.disabled || !state.slot || state.slot.completed) {
          this.notice = 'This occurrence changed. Reload and retry.';
          return false;
        }
      }
      if (this.timeAdjusterEnabled && !state.slot.completed) {
        try {
          const adjustment = taskAdjustment(this.data.items, current, state.slot, completedAt);
          if (adjustment.kind === 'too_long') {
            const slots = ongoingSlots(current).map((slot) =>
              slot.id === state.slot!.id ? { ...slot, completed: true } : slot
            );
            const saved = await this.updateTaskSlots(current, slots, date, state.slot.id);
            if (saved) this.notice = 'Completed without adjusting: elapsed time exceeds 24 hours.';
            return saved;
          }
          if (adjustment.kind === 'adjusted') {
            if (this.busy || this.pending) {
              this.notice = 'Wait for your planner to finish syncing first.';
              return false;
            }
            const items = [...adjustment.slots].map(([id, slots]) => {
              const entry = this.data.items.find((candidate) => candidate.id === id);
              if (!entry) throw new Error('A scheduled task is no longer available.');
              const { id: entryId, created_at, updated_at, files, ...draft } = entry;
              return {
                id,
                version: updated_at,
                item: { ...draft, ...taskSlotsPatch(entry, slots, adjustment.date, id === current.id ? state.slot!.id : undefined) }
              };
            });
            const schedule = this.data.items
              .filter((entry) => entry.kind === 'todo' && !entry.date && entry.details.task_slots !== undefined)
              .map((entry) => ({ id: entry.id, version: entry.updated_at }));
            this.busy = true;
            this.notice = '';
            try {
              await this.request({ op: 'task_adjust', items, schedule }, []);
              try {
                await invalidateAll();
              } catch {
                this.notice = 'Saved, but refresh failed. Reload to check the latest data.';
              }
              return true;
            } finally {
              this.busy = false;
            }
          }
        } catch (error) {
          this.notice = error instanceof TypeError
            ? 'Connection lost. Check the saved data before retrying.'
            : (error as Error).message;
          return false;
        }
      }
      const slots = ongoingSlots(current).map((slot) =>
        slot.id === state.slot!.id ? { ...slot, completed: !slot.completed } : slot
      );
      return this.updateTaskSlots(current, slots, date, state.slot.id, true,
        !this.data.demo && !this.timeAdjusterEnabled && !state.slot.completed ? true : undefined);
    }
    if (current.kind === 'todo' && !current.date) {
      const details = { ...current.details };
      if (current.completed) delete details.ongoing_completed_on;
      else details.ongoing_completed_on = date;
      return this.update(current, { completed: !current.completed, details });
    }
    return this.update(current, { completed: !current.completed });
  }
  async completeScheduled(item: Item, from: string, to: string) {
    let completedOn = from;
    let completedSlot: string | undefined;
    const slots = ongoingSlots(item).map((slot) => {
      if (slot.completed || !((slot.date >= from && slot.date <= to) ||
        (slot.date < from && !!taskSlotSegment(slot, from)?.continuesBefore))) return slot;
      if (slot.date > completedOn) completedOn = slot.date;
      completedSlot = slot.id;
      return { ...slot, completed: true };
    });
    return this.updateTaskSlots(item, slots, completedOn, completedSlot);
  }
  async toggle(item: Item, button: HTMLButtonElement, keyboard: boolean, date?: string, slotId?: string) {
    const { left, top, width, height } = button.getBoundingClientRect();
    const before = taskCompletionState(item, date ?? this.today, slotId).completed;
    const ok = await this.completeTask(item, date ?? this.today, slotId);
    await tick();
    if (keyboard)
      (
        (slotId ? document.querySelector<HTMLButtonElement>('[data-slot-toggle="' + slotId + '"]') : null) ||
        document.querySelector<HTMLButtonElement>('[data-toggle="' + item.id + '"]:not(:disabled)') ||
        document.querySelector<HTMLButtonElement>('#add-button')
      )?.focus();
    if (
      ok &&
      !before &&
      item.kind === 'todo' &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      confetti(left + width / 2, top + height / 2);
    }
  }
  move(id: string, destination: string) {
    const item = this.data.items.find((i) => i.id === id);
    if (!item || item.details.entity_type === 'record' || !/^\d{4}-\d{2}-\d{2}$/.test(destination))
      return;
    const date =
      item.kind === 'anniversary'
        ? birthdayDate(destination.slice(5, 7), destination.slice(8, 10), item.date)
        : destination;
    if (!date) {
      this.notice = 'Choose a valid date.';
      return;
    }
    if (item.date === date) return;
    if (dayKey(day(date)) !== date) {
      this.notice = 'The original year has no February 29.';
      return;
    }
    void this.update(item, { date });
  }
  /** Demo never communicates with production handlers. */
  private async simulate(c: Command, files: File[]) {
    const s = structuredClone(this.data),
      a = s.admin!;
    switch (c.op) {
      case 'save': {
        const old = s.items.find((i) => i.id === c.id);
        if (c.item.kind === 'budget') {
          if (c.item.details.budget_type === 'card_entry' || old?.details.budget_type === 'card_entry')
            throw new Error('Card ledger entries cannot be edited.');
          if (!old && c.item.details.budget_type === 'card')
            throw new Error('Create cards using the credit card action.');
          if (
            old?.details.budget_type === 'card' &&
            cents(old.details.debt) !== cents(c.item.details.debt)
          )
            throw new Error('Change debt using card actions.');
          if (
            old?.details.budget_type === 'card' &&
            cents(c.item.details.limit)! < cents(old.details.debt)! &&
            cents(c.item.details.limit)! < cents(old.details.limit)!
          )
            throw new Error('The credit limit cannot be lowered below the outstanding debt.');
        }
        const attachments = [
          ...(old?.files.filter((f) => c.keep.includes(f.id)) || []),
          ...files.map((f) => ({ id: URL.createObjectURL(f), bytes: f.size, mime: f.type }))
        ];
        for (const f of attachments) if (f.id.startsWith('blob:')) this.previewUrls.add(f.id);
        s.items = [
          {
            ...structuredClone($state.snapshot(c.item)),
            id: c.id || crypto.randomUUID(),
            files: attachments,
            created_at: old?.created_at ?? new Date().toISOString(),
            updated_at: crypto.randomUUID()
          },
          ...s.items.filter((i) => i.id !== c.id)
        ];
        if (c.item.kind === 'loan') {
          const item = s.items[0];
          await savePreviewLoan(item, c.version, c.installment, c.paymentDate);
          const persisted = await previewLoans();
          const ids = new Set(persisted.map((entry) => entry.id));
          this.data = { ...this.data, items: [...persisted, ...this.data.items.filter((i) => !ids.has(i.id))] };
          return;
        }
        if (c.id && c.item.kind === 'budget')
          await updatePreviewTransaction(c.id, c.version, s.items[0]);
        break;
      }
      case 'card_create': {
        openingCard(c.item);
        const now = new Date().toISOString();
        const card: Item = {
          ...c.item,
          id: c.createId,
          files: [],
          created_at: now,
          updated_at: now
        };
        s.items.unshift(card);
        if (cents(card.details.debt)) {
          const entry = cardEntry(card, 'charge', card.details.debt!, c.date);
          s.items.unshift({
            ...entry,
            id: crypto.randomUUID(),
            files: [],
            created_at: now,
            updated_at: now
          });
        }
        break;
      }
      case 'card_action': {
        const card = s.items.find((i) => i.id === c.id && i.updated_at === c.version);
        if (!card) throw new Error('This card changed. Reload before continuing.');
        const debt = cardBalance(card, c.action, c.amount);
        const now = new Date(Math.max(Date.now(), (Date.parse(card.updated_at) || 0) + 1)).toISOString();
        card.details.debt = debt;
        card.updated_at = now;
        const entry = cardEntry(card, c.action, c.amount, c.date);
        s.items.unshift({
          ...entry,
          id: crypto.randomUUID(),
          files: [],
          created_at: now,
          updated_at: now
        });
        break;
      }
      case 'card_repayment_edit': {
        const entry = s.items.find((i) => i.id === c.id && i.updated_at === c.version);
        const card = s.items.find((i) => i.id === entry?.details.card_id);
        if (!entry || !card) throw new Error('Repayment or card unavailable. Reload and retry.');
        const later = s.items.filter((i) => i.id !== entry.id && i.kind === 'budget' &&
          i.details.budget_type === 'card_entry' && i.details.card_id === card.id &&
          i.created_at >= entry.created_at);
        const debt = editedRepaymentBalance(card, entry, later, c.amount);
        const now = new Date(Math.max(Date.now(), (Date.parse(card.updated_at) || 0) + 1,
          (Date.parse(entry.updated_at) || 0) + 1)).toISOString();
        const verified = repaymentLimitVerified(card, entry, later);
        card.details.debt = debt;
        card.updated_at = now;
        entry.details.amount = c.amount;
        entry.date = c.date;
        if (verified) entry.details.repayment_limit_verified = entry.created_at;
        else delete entry.details.repayment_limit_verified;
        entry.updated_at = now;
        break;
      }
      case 'shopping':
        if (s.items.some((i) => i.kind === 'shopping' && listName(i) === c.list))
          throw new Error('A shopping list with this name already exists.');
        s.items = [...shoppingItems(c), ...s.items];
        break;
      case 'delete':
        if (s.items.some((i) => i.details.parent_id === c.id))
          throw new Error('Remove activities first.');
        if (s.items.some((i) => i.id === c.id && i.kind === 'loan')) {
          await deletePreviewLoan(c.id, c.version ?? '');
          this.data = { ...this.data, items: deleteRows(this.data.items, c) };
          return;
        }
        await updatePreviewTransaction(c.id, c.version);
        s.items = deleteRows(s.items, c);
        break;
      case 'clear':
        s.items = s.items.filter((i) => !c.ids.includes(i.id));
        break;
      case 'profile':
        s.user.name = c.name;
        break;
      case 'profile_picture': {
        const previous = s.user.picture?.id;
        if (c.action === 'upload') {
          const file = files[0];
          if (files.length !== 1 || !file) throw new Error('Choose one profile picture.');
          const id = URL.createObjectURL(file);
          this.previewUrls.add(id);
          s.user.picture = { id, mime: file.type, bytes: file.size };
        } else {
          if (files.length) throw new Error('Remove the picture without uploading files.');
          s.user.picture = null;
        }
        if (previous?.startsWith('blob:')) {
          void tick().then(() => {
            URL.revokeObjectURL(previous);
            this.previewUrls.delete(previous);
          });
        }
        break;
      }
      case 'colors':
        s.user.colors = c.colors;
        break;
      case 'registration':
        a.registration = c.open;
        break;
      case 'allow':
        a.accounts.push({
          id: crypto.randomUUID(),
          email: c.email,
          admin: false,
          allowed: true,
          active: true,
          enrolled: false,
          bytes: 0
        });
        break;
      case 'account': {
        const target = a.accounts.find((u) => u.id === c.id)!;
        target.allowed = c.action !== 'remove';
        target.active = c.action === 'enable';
        break;
      }
      case 'cap':
        a.usage.cap = c.gb * 1e9;
        break;
    }
    this.data = s;
  }
}
export const planner = () => getContext<Planner>('leaf');
