<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { formatDate } from './domain';
  import { overdueTasks, rescheduleOverdue, type OverdueTask } from './overdue';
  import { planner } from './planner.svelte';

  const p = planner();
  let dismissed = $state<string[]>([]);
  let loadedDay = $state('');
  let working = $state(false);
  let loading = $state(false);
  let loadError = $state('');
  let sequence = 0;
  let mounted = false;
  let timezone = '';
  const candidate = $derived(loadedDay === p.today
    ? overdueTasks(p.data.items, p.today, new Set(dismissed))[0] : undefined);

  async function load() {
    if (!mounted || working || document.hidden) return;
    const serial = ++sequence;
    if (p.data.demo) {
      if (loadedDay !== p.today) dismissed = [];
      loadedDay = p.today;
      loadError = '';
      return;
    }
    loading = true;
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const response = await fetch('/overdue-prompts?timezone=' + encodeURIComponent(zone), {
        headers: { accept: 'application/json', 'x-leaf-account': p.data.user.id }
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error();
      const result = await response.json() as { day: string; dismissed: string[] };
      if (!mounted || serial !== sequence || working) return;
      if (typeof result.day !== 'string' || !Array.isArray(result.dismissed) ||
          !result.dismissed.every((id) => typeof id === 'string')) throw new Error();
      timezone = zone;
      dismissed = result.dismissed;
      loadedDay = result.day;
      loadError = result.day === p.today ? '' : 'Reminders unavailable. Check your device date and time.';
    } catch {
      if (mounted && serial === sequence) {
        loadedDay = '';
        loadError = 'Could not load overdue reminders. Check your connection or app setup.';
      }
    } finally {
      if (mounted && serial === sequence) loading = false;
    }
  }
  $effect(() => {
    p.today;
    untrack(() => void load());
  });
  onMount(() => {
    mounted = true;
    void load();
    const timer = setInterval(load, 60000);
    const visible = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', visible);
    return () => {
      mounted = false;
      sequence++;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', visible);
    };
  });

  async function mark(entry: OverdueTask, action: 'dismiss' | 'moved', version: string) {
    if (!p.data.demo) {
      const response = await fetch('/overdue-prompts', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', 'x-leaf-account': p.data.user.id },
        body: JSON.stringify({ timezone, day: p.today, item: entry.item.id, version, action, slot: entry.slot?.id })
      });
      if (!response.headers.get('content-type')?.includes('application/json'))
        throw new Error('Session expired. Reload to sign in again.');
      const result = await response.json() as { message?: string; dismissed?: string; day?: string };
      if (!response.ok || result.dismissed !== entry.item.id || result.day !== p.today)
        throw new Error(result.message || 'Could not save this reminder. Reload and retry.');
    }
    dismissed = [...new Set([...dismissed, entry.item.id])];
  }
  async function act(entry: OverdueTask, move: boolean) {
    if (working || p.busy || p.pending) return;
    working = true;
    sequence++;
    loading = false;
    try {
      const current = p.data.items.find((item) => item.id === entry.item.id);
      if (!current || current.updated_at !== entry.item.updated_at ||
          !overdueTasks([current], p.today, new Set()).some((result) =>
            result.date === entry.date && result.slot?.id === entry.slot?.id)) {
        p.notice = 'This task changed. Reload before continuing.';
        return;
      }
      if (!move) {
        await mark(entry, 'dismiss', current.updated_at);
      } else {
        const patch = rescheduleOverdue({ ...entry, item: current }, p.today);
        const saved = await p.updateConfirmed(current, patch);
        if (!saved) return;
        try { await mark(entry, 'moved', saved.updated_at); }
        catch {
          dismissed = [...new Set([...dismissed, entry.item.id])];
          p.notice = 'Task rescheduled, but the reminder could not be synced. Reload to check.';
        }
      }
    } catch (e) {
      p.notice = e instanceof TypeError ? 'Connection lost. Check the saved data before retrying.' : (e as Error).message;
    } finally {
      working = false;
    }
  }
</script>

{#if loadError}
  <section class="notice overdue-prompt" role="status" aria-live="polite">
    <span>{loadError}</span>
    <button type="button" disabled={loading} onclick={() => load()}>Retry reminders</button>
  </section>
{/if}
{#if candidate}
  <section class="notice overdue-prompt" aria-label="Overdue task reminder" aria-live="polite">
    <div><strong>{candidate.item.title}</strong> was due {formatDate(candidate.date)}{candidate.slot ? ' (scheduled occurrence)' : ''}.</div>
    <div class="overdue-actions">
      <button type="button" disabled={working || p.busy || p.pending > 0} onclick={() => act(candidate!, true)}>Reschedule to today</button>
      <button type="button" disabled={working || p.busy || p.pending > 0} onclick={() => act(candidate!, false)}>Dismiss for today</button>
    </div>
  </section>
{/if}

<style>
  .overdue-prompt { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  .overdue-actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
