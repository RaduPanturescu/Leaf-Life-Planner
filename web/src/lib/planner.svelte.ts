import { getContext, tick } from 'svelte';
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
import { dayKey, day } from './domain';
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
  editor = $state<{ draft: Draft; item?: Item } | null>(null);
  budgetRange = $state(6);
  expanded = $state<string[]>([]);
  constructor(data: Snapshot) {
    this.data = data;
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
    return this.data.demo ? id : '/file/' + id;
  }
  async send(command: Command, files: File[] = []) {
    if (this.busy) throw new Error('Please wait for the current save.');
    this.busy = true;
    this.notice = '';
    try {
      if (this.data.demo) {
        this.simulate(command, files);
        return;
      }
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
      const result = (await response.json()) as { message: string };
      if (!response.ok) throw new Error(result.message || 'Save failed.');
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
  async update(item: Item, patch: Partial<Draft>) {
    const { id, created_at, updated_at, files, ...draft } = item;
    return await this.act({
      op: 'save',
      id,
      version: updated_at,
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
        document.querySelector<HTMLButtonElement>('#new')
      )?.focus();
    if (
      ok &&
      !item.completed &&
      item.kind === 'todo' &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      for (let j = 0; j < 16; j++) {
        const dot = document.createElement('span');
        dot.className = 'confetti';
        dot.style.cssText = `left:${left + width / 2}px;top:${top + height / 2}px;background:hsl(${j * 42} 68% 53%)`;
        document.body.appendChild(dot);
        dot.animate(
          [
            { transform: 'translate(0,0)' },
            {
              transform: `translate(${Math.cos(j) * 58}px,${Math.sin(j) * 58}px) rotate(185deg)`,
              opacity: 0
            }
          ],
          { duration: 500, easing: 'ease-out' }
        ).onfinish = () => dot.remove();
      }
    }
  }
  move(id: string, destination: string) {
    const item = this.data.items.find((i) => i.id === id);
    if (!item || item.details.entity_type === 'record') return;
    const date =
      item.kind === 'anniversary' && item.date
        ? item.date.slice(0, 4) + destination.slice(4)
        : destination;
    if (dayKey(day(date)) !== date) {
      this.notice = 'The original year has no February 29.';
      return;
    }
    void this.update(item, { date });
  }
  /** Demo never communicates with production handlers. */
  private simulate(c: Command, files: File[]) {
    const s = structuredClone(this.data),
      a = s.admin!;
    switch (c.op) {
      case 'save': {
        const old = s.items.find((i) => i.id === c.id);
        const attachments = [
          ...(old?.files.filter((f) => c.keep.includes(f.id)) || []),
          ...files.map((f) => ({ id: URL.createObjectURL(f), bytes: f.size, mime: f.type }))
        ];
        s.items = [
          {
            ...structuredClone($state.snapshot(c.item)),
            id: c.id || crypto.randomUUID(),
            files: attachments,
            created_at: '',
            updated_at: ''
          },
          ...s.items.filter((i) => i.id !== c.id)
        ];
        break;
      }
      case 'delete':
        if (s.items.some((i) => i.details.parent_id === c.id))
          throw new Error('Remove activities first.');
        s.items = s.items.filter((i) => i.id !== c.id);
        break;
      case 'clear':
        s.items = s.items.filter((i) => !c.ids.includes(i.id));
        break;
      case 'profile':
        s.user.name = c.name;
        break;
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
