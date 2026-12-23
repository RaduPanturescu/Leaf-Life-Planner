import { loanPrepareUpdate } from './loans';
import { savePreviewLoan, deletePreviewLoan } from './loans-preview';
import { listName, shoppingItems, deleteRows } from './shopping';
import { confetti } from './motion';
import { calendarEntries, installmentIndex, type Occurrence } from './domain';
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
import type { ActionResult, EditorState } from './model';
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
import { cardBalance, cardEntry, openingCard } from './credit';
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
  create(kind: Kind, date: string | null = null, parent?: Item, card = false, list?: string) {
    const d = blank(kind, date);
    if (parent) d.details = { entity_type: 'activity', parent_id: parent.id, activity_type: 'other' };
    else if (recordKinds.includes(kind)) d.date = null;
    if (kind === 'budget') {
      if (card) {
        d.details = { budget_type: 'card', debt: '0' };
        d.date = null;
      } else d.date = date || this.today;
    }
    if (list) d.details.list = list;
    this.editor = { draft: d };
  }
  edit(item: Item) {
    const { kind, title, date, priority, notes, completed, details } = item;
    this.editor = {
      item,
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
    if (isPersonal(command)) {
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
  async update(item: Item, patch: Partial<Draft>, installment?: number) {
    const { id, created_at, updated_at, files, ...draft } = item;
    return await this.act({
      op: 'save',
      id,
      version: updated_at,
      installment,
      keep: files.map((f) => f.id),
      item: { ...draft, ...patch }
    });
  }
  async toggle(item: Item, button: HTMLButtonElement, keyboard: boolean) {
    const { left, top, width, height } = button.getBoundingClientRect();
    const ok = await this.update(item, { completed: !item.completed });
    await tick();
    if (keyboard)
      (
        document.querySelector<HTMLButtonElement>('[data-toggle="' + item.id + '"]') ||
        document.querySelector<HTMLButtonElement>('#add-button')
      )?.focus();
    if (
      ok &&
      !item.completed &&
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
          await savePreviewLoan(item, c.version);
          this.data = { ...this.data, items: [item, ...this.data.items.filter((i) => i.id !== c.id)] };
          return;
        }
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
        const now = new Date().toISOString();
        card.details.debt = debt;
        card.updated_at = crypto.randomUUID();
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
