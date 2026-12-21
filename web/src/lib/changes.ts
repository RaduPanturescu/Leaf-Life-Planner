import { deleteRows } from './shopping';
import type { Attachment, Command, Item, SaveReceipt, Snapshot } from './model';

/** One local write. Temporary versions link rapid edits to the exact save they follow. */
export type Personal = Extract<Command, { op: 'save' | 'delete' | 'clear' | 'colors' | 'profile' }>;
export interface Change {
  command: Personal;
  version: string;
  created: string;
  attachments: Attachment[];
  files: File[];
  review: boolean;
}
export function isPersonal(command: Command): command is Personal {
  return ['save', 'delete', 'clear', 'colors', 'profile'].includes(command.op);
}

export function change(command: Personal, files: File[], review: boolean): Change {
  return {
    command:
      command.op === 'save' && !command.id ? { ...command, createId: crypto.randomUUID() } : command,
    created: new Date().toISOString(),
    version: 'pending-' + crypto.randomUUID(),
    files,
    review,
    attachments: files.map((f) => ({ id: URL.createObjectURL(f), mime: f.type, bytes: f.size }))
  };
}

/** Only translate values previously issued by this tab. Real database versions are never rebased. */
export function resolveCommand(c: Personal, aliases: Map<string, string>): Personal {
  if (c.op === 'delete' && c.version) return { ...c, version: aliases.get(c.version) ?? c.version };
  if (c.op !== 'save') return c;
  const resolve = (key: string) => aliases.get(key) ?? key;
  return { ...c, version: c.version ? resolve(c.version) : undefined, keep: c.keep.map(resolve) };
}

/** Replay writes over the last confirmed state. Keep item order stable while editing. */
export function project(
  s: Snapshot,
  job: Change,
  aliases: Map<string, string>,
  receipt?: SaveReceipt
): Snapshot {
  const c = resolveCommand(job.command, aliases);
  switch (c.op) {
    case 'profile':
      return { ...s, user: { ...s.user, name: c.name.trim() } };
    case 'colors':
      return { ...s, user: { ...s.user, colors: c.colors } };
    case 'clear': {
      const ids = new Set(c.ids);
      return { ...s, items: s.items.filter((i) => !ids.has(i.id)) };
    }
    case 'delete':
      return { ...s, items: deleteRows(s.items, c) };
    case 'save': {
      const previous = c.id ? s.items.find((i) => i.id === c.id) : undefined;
      const item: Item = {
        ...c.item,
        id: c.id ?? c.createId!,
        title: c.item.title.trim(),
        created_at: previous?.created_at ?? receipt?.updated_at ?? job.created,
        updated_at: receipt?.updated_at ?? job.version,
        files: [
          ...(previous?.files.filter((f) => c.keep.includes(f.id)) ?? []),
          ...(receipt?.added ?? job.attachments)
        ]
      };
      return { ...s, items: c.id ? s.items.map((i) => (i.id === c.id ? item : i)) : [item, ...s.items] };
    }
  }
}

/** A rejected write invalidates edits based on it, but should not undo unrelated work. */
export function splitAfterFailure(failed: Change, remaining: Change[]) {
  const blocked = new Set<string>();
  const cancelled: Change[] = [failed],
    pending: Change[] = [];
  function mark(c: Personal) {
    if (c.op === 'save') blocked.add(c.id ?? c.createId!);
    if (c.op === 'delete') blocked.add(c.id);
  }
  mark(failed.command);
  for (const job of remaining) {
    const c = job.command;
    if (
      (c.op === 'save' && (blocked.has(c.id ?? '') || blocked.has(c.item.details.parent_id ?? ''))) ||
      (c.op === 'delete' && blocked.has(c.id)) ||
      (c.op === 'clear' && c.ids.some((id) => blocked.has(id)))
    ) {
      cancelled.push(job);
      mark(c);
    } else pending.push(job);
  }
  return { pending, cancelled };
}
