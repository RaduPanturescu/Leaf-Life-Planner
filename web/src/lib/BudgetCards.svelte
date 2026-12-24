<script lang="ts">
  import { onDestroy } from 'svelte';
  import { cardLabels, sampleNumber } from './budget';
  import { cents, euro } from './domain';
  import type { Item } from './model';
  import { planner } from './planner.svelte';
  import BudgetCardAction from './BudgetCardAction.svelte';
  let { cards }: { cards: Item[] } = $props();
  const p = planner();
  const index = $derived(p.budgetUi.card % (cards.length || 1));
  const card = $derived(cards[index]);
  const debt = $derived(cents(card?.details.debt) ?? 0);
  const limit = $derived(cents(card?.details.limit) ?? 0);
  const wrap = (i: number) => (i + cards.length) % cards.length;
  let timer: ReturnType<typeof setTimeout>;
  let pointer: { id: number; x: number; y: number; time: number; horizontal: boolean } | undefined;
  let offset = $state(0);
  let easing = $state('none');
  let move = $state.raw<{ id: string; direction: number }>();
  let actionCard = $state.raw<Item>();
  const shift = $derived(
    move ? (move.direction > 0 ? '-66.666667%' : '0%') : `calc(-33.333333% + ${offset}px)`
  );
  onDestroy(() => clearTimeout(timer));

  function finish() {
    if (!move) return;
    clearTimeout(timer);
    const id = move.id;
    const target = cards.findIndex((c) => c.id === id);
    if (target !== -1) p.budgetUi.card = target;
    move = undefined;
    easing = 'none';
    offset = 0;
  }
  function go(target: number, direction = target > index ? 1 : -1) {
    if (move || target === index || cards.length < 2) return;
    move = { id: cards[target].id, direction };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
    easing = 'transform 300ms ease';
    timer = setTimeout(finish, 330);
  }
  /** Three slots allow wrapping in either direction and jumping directly to any dot. */
  function at(delta: number) {
    if (delta === move?.direction) return cards.find((c) => c.id === move?.id) ?? card;
    return delta && cards.length === 1 ? undefined : cards[wrap(index + delta)];
  }
  function step(direction: number) {
    go(wrap(index + direction), direction);
  }
  function grab(e: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (move || cards.length < 2 || !e.isPrimary || e.button !== 0) return;
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, horizontal: false };
  }
  function drag(e: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (!pointer || e.pointerId !== pointer.id) return;
    const dx = e.clientX - pointer.x;
    if (!pointer.horizontal && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - pointer.y)) {
      pointer.horizontal = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (pointer.horizontal) {
      easing = 'none';
      offset = dx;
    }
  }
  function release(e: PointerEvent, cancelled = false) {
    if (!pointer || pointer.id !== e.pointerId) return;
    const dx = e.clientX - pointer.x,
      distance = Math.abs(dx);
    const speed = distance / Math.max(1, e.timeStamp - pointer.time);
    const swipe =
      pointer.horizontal && !cancelled && (distance >= 45 || (distance >= 20 && speed > 0.4));
    pointer = undefined;
    if (swipe && cards.length > 1) step(dx < 0 ? 1 : -1);
    else {
      easing = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'transform 200ms ease';
      offset = 0;
    }
  }
</script>

{#snippet face(c: Item)}
  <div class={'budget-card-face budget-card-brand-' + (c.details.brand ?? 'visa')}>
    <div class="budget-card-top">
      <span>MANUAL</span><strong class="budget-card-brand">
        {c.details.brand ? cardLabels[c.details.brand] : 'Card'}
      </strong>
    </div>
    <span class="budget-card-chip" aria-hidden="true">▦</span>
    <div class="budget-card-sample-number">{sampleNumber(c.title)}</div>
    <span class="budget-card-sample-label">SAMPLE NUMBER · NOT A REAL CARD</span>
    <div class="budget-card-footer">
      <div><small>CARD NICKNAME</small><strong>{c.title}</strong></div>
      <div>
        <small>EXPIRES</small><strong>
          {c.details.expiry_month
            ? c.details.expiry_month.slice(5) + '/' + c.details.expiry_month.slice(0, 4)
            : '—'}
        </strong>
      </div>
    </div>
  </div>
{/snippet}

<section class="budget-panel">
  <div class="budget-panel-head">
    <div><h3>Credit cards</h3></div>
    {#if card}<button class="budget-button" onclick={() => p.edit(card)}>Edit</button>{/if}
  </div>
  <div class="budget-cards">
    {#if !card}
      <p class="budget-empty">No cards yet. Add a card to track its debt and limit.</p>
    {:else}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (the labelled carousel is a keyboard navigation target) -->
      <div
        class={[
          'budget-cards-viewport',
          {
            'is-transitioning': !!move,
            'is-moving-next': move?.direction === 1,
            'is-moving-previous': move?.direction === -1
          }
        ]}
        tabindex="0"
        role="region"
        aria-label="Credit cards; use left and right arrow keys to navigate"
        onkeydown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            step(e.key === 'ArrowRight' ? 1 : -1);
          }
        }}
        onpointerdown={grab}
        onpointermove={drag}
        onpointerup={(e) => release(e)}
        onpointercancel={(e) => release(e, true)}
        onlostpointercapture={(e) => {
          if (e.target === e.currentTarget) release(e, true);
        }}
      >
        <div
          class="budget-cards-track"
          style:transition={easing}
          style:transform={'translateX(' + shift + ')'}
        >
          {#key card.id}
            {#each [-1, 0, 1] as delta}
              {const c = $derived(at(delta))}
              <div
                class={['budget-cards-slide', { 'is-active': delta === 0 }]}
                aria-hidden={delta !== 0}
              >
                {#if c}
                  {#if delta === 0}
                    <button
                      class="budget-card-open"
                      type="button"
                      aria-label={'Actions for ' + c.title}
                      onclick={() => {
                        if (!move) actionCard = c;
                      }}
                    >
                      {@render face(c)}
                    </button>
                  {:else}
                    {@render face(c)}
                  {/if}
                {/if}
              </div>
            {/each}
          {/key}
        </div>
      </div>
      <div class="budget-cards-controls">
        <button
          class="budget-cards-arrow"
          disabled={cards.length < 2}
          aria-label="Previous credit card"
          onclick={() => step(-1)}
        >
          ←
        </button>
        <div class="budget-cards-dots" role="group" aria-label="Choose a credit card">
          {#each cards as c, i (c.id)}
            <button
              class={['budget-cards-dot', { 'is-active': i === index }]}
              aria-label={`Show card ${i + 1}: ${c.title}`}
              aria-current={i === index ? 'true' : undefined}
              onclick={() => go(i)}
            ></button>
          {/each}
        </div>
        <button
          class="budget-cards-arrow"
          disabled={cards.length < 2}
          aria-label="Next credit card"
          onclick={() => step(1)}
        >
          →
        </button>
      </div>
      <span class="budget-cards-status" aria-live="polite">Card {index + 1} of {cards.length}</span>
      <div class="budget-cards-summary">
        <span class="budget-cards-debt">Outstanding debt {euro(debt)}</span>
        <span>Limit {euro(limit)}</span>
        <span>Available {euro(Math.max(0, limit - debt))}</span>
      </div>
    {/if}
  </div>
</section>
{#if actionCard}<BudgetCardAction card={actionCard} close={() => (actionCard = undefined)} />{/if}
