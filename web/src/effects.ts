import type { CellView, LastMove, Snapshot } from './api';
import { card } from './views';

/** Timings in milliseconds. Every animation is built from these. */
const TIME = {
  deal: 320,
  dealStagger: 22,
  flip: 440,
  flipStagger: 45,
  take: 460,
  land: 360,
  liftAt: 200,
  holdUntil: 1000,
  showTaken: 1300,
  flyAway: 460,
  rejectFly: 460,
  clearPulse: 320,
  clearStagger: 90,
  titleSlam: 420,
  screen: 320,
  countUp: 900,
};

const CONFETTI = { pieces: 56, colors: ['#e7fa64', '#b24144', '#5293bc', '#d7c729', '#53815a', '#f7f2db'] };
const SPARKS = { pieces: 14, colors: ['#e7fa64', '#9cf0c9', '#f7f2db'] };
const SPRING = 'cubic-bezier(.2, .9, .3, 1.25)';
const SMOOTH = 'cubic-bezier(.45, .05, .25, 1)';

const layer = document.querySelector<HTMLElement>('#fx')!;

/** Positions of the animated parts of a screen, read before it changes. */
export type Capture = {
  slots: Map<string, DOMRect[]>;
  hand: DOMRect | null;
  draw: DOMRect | null;
  discard: DOMRect | null;
  /** The lobby's rows, in turn order. */
  roster: DOMRect[];
  screen: string | null;
};

/** An element's position, or `null` when this layout does not show it. */
function rectOf(element: Element | null): DOMRect | null {
  const rect = element?.getBoundingClientRect();
  return rect?.width ? rect : null;
}

// A device that does not show the piles usually lies in front of its player with the center screen
// beyond it, so there cards come from and leave through the top edge.
function drawTarget(root: Element): Element | null {
  return root.querySelector('.draw-pile .pile-stack');
}

function discardTarget(root: Element): Element | null {
  return root.querySelector('.discard-pile .pile-stack');
}

/** A card-sized spot just above the top edge of the screen, toward the center of the table. */
function offTop(width = 72): DOMRect {
  return new DOMRect(window.innerWidth / 2 - width / 2, -width * 1.25 - 48, width, width * 1.25);
}

export function capture(root: Element): Capture {
  const slots = new Map<string, DOMRect[]>();
  for (const element of root.querySelectorAll<HTMLElement>('[data-slot]')) {
    const key = element.dataset.slot!;
    const rect = rectOf(element);
    if (rect) slots.set(key, [...(slots.get(key) ?? []), rect]);
  }
  return {
    slots,
    hand: rectOf(root.querySelector('.hand-card')),
    draw: rectOf(drawTarget(root)),
    discard: rectOf(discardTarget(root)),
    roster: [...root.querySelectorAll('.roster li')].map((row) => row.getBoundingClientRect()),
    screen: root.firstElementChild?.getAttribute('data-key') ?? null,
  };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Browsers only allow vibration once someone has tapped the page. */
function vibrate(pattern: number | number[]): void {
  if ('vibrate' in navigator && navigator.userActivation?.hasBeenActive) navigator.vibrate(pattern);
}

function center(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** A card above the page. It starts face down when `faceDown` is set, ready to flip. */
function ghost(rect: DOMRect, value: CellView | null, faceDown = false): { element: HTMLElement; inner: HTMLElement } {
  const element = document.createElement('div');
  element.className = 'ghost';
  const width = rect.width;
  Object.assign(element.style, {
    left: `${rect.left}px`,
    top: `${rect.top + rect.height / 2 - width * 0.625}px`,
    width: `${width}px`,
    height: `${width * 1.25}px`,
    fontSize: `${width}px`,
  });
  element.innerHTML = `<div class="ghost-inner"><div class="ghost-face">${card(value)}</div><div class="ghost-face ghost-back">${card(null)}</div></div>`;
  const inner = element.firstElementChild as HTMLElement;
  if (faceDown) inner.style.transform = 'rotateY(180deg)';
  layer.append(element);
  return { element, inner };
}

function removeAfter(element: HTMLElement, animation: Animation): void {
  animation.finished.then(() => element.remove(), () => element.remove());
}

/** Turn a ghost from its back to its face. */
function flip(inner: HTMLElement, delay: number, duration = TIME.flip): Animation {
  return inner.animate(
    [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }],
    { delay, duration, easing: SMOOTH, fill: 'both' },
  );
}

/** Keep the real element invisible while a ghost stands in for it. */
function conceal(element: Element, duration: number): void {
  element.animate([{ opacity: 0 }, { opacity: 0 }], { duration });
}

/** The offset that moves `from`'s center onto `to`'s center, and the scale that matches their widths. */
function travel(from: DOMRect, to: DOMRect): { dx: number; dy: number; scale: number } {
  const a = center(from);
  const b = center(to);
  return { dx: b.x - a.x, dy: b.y - a.y, scale: to.width / from.width };
}

function pop(element: Element, delay = 0): void {
  element.animate(
    [{ transform: 'scale(.55)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.65 }, { transform: 'scale(1)', opacity: 1 }],
    { delay, duration: TIME.land, easing: SPRING, fill: 'backwards' },
  );
}

function flipInPlace(element: Element, value: number, delay: number): void {
  const rect = element.getBoundingClientRect();
  if (!rect.width) return;
  const { element: copy, inner } = ghost(rect, value, true);
  conceal(element, delay + TIME.flip);
  flip(inner, delay);
  const lift = copy.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.14)', offset: 0.5 }, { transform: 'scale(1)' }],
    { delay, duration: TIME.flip, easing: SMOOTH, fill: 'both' },
  );
  removeAfter(copy, lift);
}

function sparks(rect: DOMRect, delay: number): void {
  const { x, y } = center(rect);
  for (let index = 0; index < SPARKS.pieces; index++) {
    const spark = document.createElement('span');
    spark.className = 'spark';
    spark.style.left = `${x}px`;
    spark.style.top = `${y}px`;
    spark.style.background = SPARKS.colors[index % SPARKS.colors.length];
    layer.append(spark);
    const angle = (index / SPARKS.pieces) * Math.PI * 2 + Math.random() * 0.4;
    const distance = 40 + Math.random() * 50 + rect.width * 0.4;
    const animation = spark.animate(
      [
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(angle) * distance}px), calc(-50% + ${Math.sin(angle) * distance}px)) scale(.2)`, opacity: 0 },
      ],
      { delay, duration: 620, easing: 'cubic-bezier(.1, .7, .3, 1)', fill: 'both' },
    );
    removeAfter(spark, animation);
  }
}

function confetti(): void {
  for (let index = 0; index < CONFETTI.pieces; index++) {
    const piece = document.createElement('span');
    piece.className = 'confetti';
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.background = CONFETTI.colors[index % CONFETTI.colors.length];
    layer.append(piece);
    const drift = (Math.random() - 0.5) * 160;
    const spin = (Math.random() - 0.5) * 1080;
    const animation = piece.animate(
      [
        { transform: 'translate(0, -4vh) rotate(0deg)', opacity: 1 },
        { transform: `translate(${drift}px, 104vh) rotate(${spin}deg)`, opacity: 0.85 },
      ],
      { delay: Math.random() * 500, duration: 1700 + Math.random() * 1100, easing: 'cubic-bezier(.25, .4, .55, 1)', fill: 'both' },
    );
    removeAfter(piece, animation);
  }
}

/**
 * Keep showing the earlier discard-pile cards until the flying cards land.
 * The cover sits below the flying cards.
 */
function coverDiscard(element: Element | null, segments: { value: number | null; until: number }[]): void {
  const [first, ...rest] = segments;
  const rect = rectOf(element);
  if (!element || !rect || !first) return;
  // An empty pile has no earlier card to show.
  if (first.value === null) return conceal(element, first.until);
  const { element: cover } = ghost(rect, first.value);
  cover.classList.add('ghost-flat');
  layer.prepend(cover);
  let at = first.until;
  for (const segment of rest) {
    const shown = segment.value;
    window.setTimeout(() => {
      if (shown !== null) cover.querySelector('.ghost-face')!.innerHTML = card(shown);
    }, at);
    at = segment.until;
  }
  window.setTimeout(() => cover.remove(), at);
}

function slotElements(root: Element, key: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`[data-slot="${key}"]`)];
}

function phaseRound(snapshot: Snapshot): number | null {
  return 'round' in snapshot.phase ? snapshot.phase.round : null;
}

function activePlayer(snapshot: Snapshot): number | null {
  return 'active_player_id' in snapshot.phase ? snapshot.phase.active_player_id : null;
}

function viewerId(snapshot: Snapshot): number | null {
  return snapshot.you.role === 'player' ? snapshot.you.player_id : null;
}

/** A card taken from a pile travels to the hand slot. The center screen has none, so there it is shown and leaves. */
function take(previous: Snapshot, next: Snapshot, before: Capture, root: Element): void {
  const phase = next.phase;
  if (phase.type !== 'place_card' || previous.phase.type !== 'choose_pile') return;
  const pile = phase.source === 'draw' ? before.draw : before.discard;
  // The held card is public, so a drawn card turns face up on every screen as it travels.
  const faceDown = phase.source === 'draw';
  const hand = root.querySelector('.hand-card');
  const target = rectOf(hand);
  if (!hand || !target) {
    if (pile) showTaken(pile, phase.card, faceDown);
    return;
  }

  const start = pile ?? offTop(target.width);
  const { element, inner } = ghost(start, phase.card, faceDown);
  const path = travel(start, target);
  const animation = element.animate(
    [
      { transform: 'translate(0, 0) rotate(0deg) scale(1)' },
      { transform: `translate(${path.dx * 0.5}px, ${path.dy * 0.5 - 30}px) rotate(-6deg) scale(${(1 + path.scale) / 2 + 0.08})`, offset: 0.5 },
      { transform: `translate(${path.dx}px, ${path.dy}px) rotate(0deg) scale(${path.scale})` },
    ],
    { duration: TIME.take, easing: SMOOTH, fill: 'both' },
  );
  conceal(hand, TIME.take);
  if (faceDown) flip(inner, TIME.take * 0.45, TIME.take * 0.55);
  removeAfter(element, animation);
}

function showTaken(pile: DOMRect, value: number, faceDown: boolean): void {
  const { element, inner } = ghost(pile, value, faceDown);
  element.classList.add('ghost-lifted');
  if (faceDown) flip(inner, 80);
  removeAfter(element, element.animate(
    [
      { transform: 'translateY(0) scale(1)', opacity: 1 },
      { transform: 'translateY(-4%) scale(1.06)', opacity: 1, offset: 0.2 },
      { transform: 'translateY(-4%) scale(1.06)', opacity: 1, offset: 0.75 },
      { transform: 'translateY(-30%) scale(.8)', opacity: 0 },
    ],
    { duration: TIME.showTaken, easing: 'ease-in-out', fill: 'both' },
  ));
}

/** The player puts the drawn card on the discard pile, or takes it back, before turning over a card. */
export function moveHeldCard(snapshot: Snapshot, toDiscard: boolean, before: Capture, root: Element): void {
  const phase = snapshot.phase;
  if (reducedMotion() || phase.type !== 'place_card') return;
  const from = toDiscard ? before.hand : before.discard;
  const target = toDiscard ? discardTarget(root) : root.querySelector('.hand-card');
  const to = rectOf(target);
  if (!from || !target || !to) return;
  tossed(from, phase.card, to);
  if (toDiscard) coverDiscard(target, [{ value: snapshot.piles?.discard_top ?? null, until: TIME.rejectFly }]);
  else conceal(target, TIME.rejectFly);
}

/**
 * Animate the turn that just finished: the swap or reveal, the discard, and any cleared columns.
 * `discarded`: this player already saw the drawn card go to the discard pile.
 */
function move(previous: Snapshot, next: Snapshot, before: Capture, root: Element, discarded: boolean): Set<string> {
  const handled = new Set<string>();
  const last = next.last_move;
  if (!last || last.id === previous.last_move?.id) return handled;
  const key = `${last.player_id}:${last.row}:${last.column}`;
  handled.add(key);
  for (const { column } of last.removed_columns) {
    for (let row = 0; row < 3; row++) handled.add(`${last.player_id}:${row}:${column}`);
  }

  const discardElement = discardTarget(root);
  const visibleDiscard = rectOf(discardElement);
  const discardRect = visibleDiscard ?? before.discard ?? offTop();
  const cleared = last.removed_columns.some(({ column }) => column === last.column);
  const fromRects = before.slots.get(key) ?? [];
  const exchange = last.kind === 'exchange';
  const discardLands = exchange && fromRects.length ? TIME.holdUntil + TIME.flyAway : discarded ? 0 : TIME.rejectFly;

  if (exchange) {
    // The replaced card lifts, turns face up if it was hidden, holds, then flies to the discard pile.
    for (const rect of fromRects) outgoing(rect, last, discardRect);
    for (const element of slotElements(root, key)) {
      if (before.hand) arrive(element, before.hand, last.shown, !cleared);
      else if (!cleared) pop(element, 120);
    }
  } else {
    if (before.hand && !discarded) tossed(before.hand, last.discarded, discardRect);
    if (!cleared) for (const element of slotElements(root, key)) flipInPlace(element, last.shown, 0);
  }
  // This screen does not show the player's layout, so the card comes in from the edge.
  if (visibleDiscard && !fromRects.length && (exchange || !before.hand)) {
    tossed(offTop(visibleDiscard.width), last.discarded, visibleDiscard);
  }

  let landed = discardLands;
  last.removed_columns.forEach((removed, index) => {
    landed = clearColumn(before, last, removed, index, discardRect, exchange, Boolean(before.hand));
    if (!landed) {
      landed = discardLands + (index + 1) * TIME.rejectFly;
      if (visibleDiscard) tossed(offTop(visibleDiscard.width), removed.card, visibleDiscard, landed - TIME.rejectFly);
    }
  });
  if (last.removed_columns.length && viewerId(next) === last.player_id) vibrate([18, 40, 18]);

  coverDiscard(discardElement, [
    ...(discardLands ? [{ value: previous.piles?.discard_top ?? null, until: discardLands }] : []),
    ...(last.removed_columns.length ? [{ value: last.discarded, until: landed }] : []),
  ]);
  return handled;
}

function outgoing(rect: DOMRect, last: LastMove, target: DOMRect): void {
  const total = TIME.holdUntil + TIME.flyAway;
  const small = rect.width < 90;
  const lift = small ? 1.7 : 1.12;
  const { element, inner } = ghost(rect, last.discarded, last.discarded_was_hidden);
  element.classList.add('ghost-lifted');
  const away = travel(rect, target);
  const animation = element.animate(
    [
      { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
      { transform: `translate(0, -26%) rotate(-4deg) scale(${lift})`, opacity: 1, offset: TIME.liftAt / total },
      { transform: `translate(0, -26%) rotate(3deg) scale(${lift})`, opacity: 1, offset: TIME.holdUntil / total },
      { transform: `translate(${away.dx}px, ${away.dy}px) rotate(14deg) scale(${away.scale})`, opacity: 1 },
    ],
    { duration: total, easing: 'ease-in-out', fill: 'both' },
  );
  if (last.discarded_was_hidden) flip(inner, 140, 380);
  removeAfter(element, animation);
}

/** The placed card flies from the hand panel into its position, then settles. */
function arrive(element: HTMLElement, from: DOMRect, value: number, settle: boolean): void {
  const rect = element.getBoundingClientRect();
  if (!rect.width) return;
  const { element: copy } = ghost(from, value);
  const path = travel(from, rect);
  conceal(element, TIME.land);
  const animation = copy.animate(
    [
      { transform: 'translate(0, 0) scale(1)' },
      { transform: `translate(${path.dx}px, ${path.dy}px) scale(${path.scale})` },
    ],
    { duration: TIME.land, easing: SMOOTH, fill: 'both' },
  );
  removeAfter(copy, animation);
  if (!settle) return;
  element.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.08)', offset: 0.4 }, { transform: 'scale(1)' }],
    { delay: TIME.land, duration: 260, easing: SPRING },
  );
}

/** A card tossed onto a pile, or picked back up from it. */
function tossed(from: DOMRect, value: number, target: DOMRect, delay = 0): void {
  const { element } = ghost(from, value);
  const path = travel(from, target);
  const animation = element.animate(
    [
      { transform: 'translate(0, 0) rotate(0deg) scale(1)' },
      { transform: `translate(${path.dx * 0.4}px, ${path.dy * 0.4 - 40}px) rotate(-12deg) scale(${Math.max(path.scale, 1) * 1.05})`, offset: 0.4 },
      { transform: `translate(${path.dx}px, ${path.dy}px) rotate(0deg) scale(${path.scale})` },
    ],
    { delay, duration: TIME.rejectFly, easing: SMOOTH, fill: 'both' },
  );
  removeAfter(element, animation);
}

/**
 * A matching column glows, bursts, and flies to the discard pile after the move's own discard.
 * Returns when it lands, or 0 when this screen does not show the column.
 */
function clearColumn(
  before: Capture, last: LastMove, removed: { column: number; card: number }, index: number,
  target: DOMRect, exchange: boolean, fromHand: boolean,
): number {
  const pulseAt = exchange ? TIME.land + 140 : TIME.flip;
  const flyAt = (exchange ? TIME.holdUntil + TIME.flyAway : TIME.flip + TIME.clearPulse) + index * 3 * TIME.clearStagger;
  let landed = 0;
  for (let row = 0; row < 3; row++) {
    const key = `${last.player_id}:${row}:${removed.column}`;
    const isMove = row === last.row && removed.column === last.column;
    // A swapped-in card appears once it has arrived; a rejected draw's reveal flips in place.
    const appearAt = isMove && exchange ? (fromHand ? TIME.land : 120) : 0;
    for (const rect of before.slots.get(key) ?? []) {
      const pulseEnd = pulseAt + TIME.clearPulse;
      const flyStart = Math.max(pulseEnd + 2, flyAt + row * TIME.clearStagger);
      const total = flyStart + TIME.flyAway;
      landed = Math.max(landed, total);
      const path = travel(rect, target);
      const at = (time: number) => time / total;
      const { element, inner } = ghost(rect, removed.card, isMove && !exchange);
      if (isMove && !exchange) flip(inner, 0);
      element.classList.add('ghost-glow');
      const animation = element.animate(
        [
          { offset: 0, transform: 'scale(1)', opacity: appearAt ? 0 : 1, filter: 'brightness(1)' },
          { offset: at(appearAt), transform: 'scale(1)', opacity: appearAt ? 0 : 1, filter: 'brightness(1)' },
          { offset: at(Math.max(appearAt, pulseAt) + 1), transform: 'scale(1)', opacity: 1, filter: 'brightness(1)' },
          { offset: at(pulseAt + TIME.clearPulse / 2 + 1), transform: 'scale(1.16)', opacity: 1, filter: 'brightness(1.3)' },
          { offset: at(pulseEnd + 1), transform: 'scale(1.04)', opacity: 1, filter: 'brightness(1.1)' },
          { offset: at(flyStart), transform: 'translate(0, 0) rotate(0deg) scale(1.04)', opacity: 1, filter: 'brightness(1.1)' },
          { offset: 1, transform: `translate(${path.dx}px, ${path.dy}px) rotate(-10deg) scale(${path.scale})`, opacity: 1, filter: 'brightness(1)' },
        ],
        { duration: total, easing: 'ease-in-out', fill: 'both' },
      );
      removeAfter(element, animation);
      if (row === 1) sparks(rect, pulseAt + 80);
    }
  }
  return landed;
}

/** Flip every card that turned face up without a move of its own: setup reveals and the final reveal. */
function reveals(previous: Snapshot, next: Snapshot, root: Element, skip: Set<string>): void {
  let stagger = 0;
  for (const player of next.players) {
    const before = previous.players.find((entry) => entry.id === player.id)?.layout;
    const after = player.layout;
    if (!before || !after) continue;
    after.forEach((row, r) => row.forEach((value, c) => {
      const key = `${player.id}:${r}:${c}`;
      if (skip.has(key) || before[r]?.[c] !== 'hidden' || typeof value !== 'number') return;
      for (const element of slotElements(root, key)) flipInPlace(element, value, stagger * TIME.flipStagger);
      stagger++;
    }));
  }
}

function deal(root: Element): void {
  const cards = [...root.querySelectorAll<HTMLElement>('.grid .cell, .mini')];
  cards.forEach((element, index) => {
    element.animate(
      [
        { transform: 'translate(0, -28px) rotate(-10deg) scale(.6)', opacity: 0 },
        { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
      ],
      { delay: Math.min(index, 60) * TIME.dealStagger, duration: TIME.deal, easing: SPRING, fill: 'backwards' },
    );
  });
}

function enterScreen(root: Element): void {
  [...root.children].forEach((element, index) => {
    element.animate(
      [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }],
      { delay: index * 70, duration: TIME.screen, easing: SMOOTH, fill: 'backwards' },
    );
  });
}

function slamTitle(root: Element): void {
  root.querySelector('.turn-copy h1')?.animate(
    [
      { transform: 'scale(1.35)', opacity: 0, letterSpacing: '.04em' },
      { transform: 'scale(.97)', opacity: 1, offset: 0.6 },
      { transform: 'scale(1)', opacity: 1, letterSpacing: '-.025em' },
    ],
    { duration: TIME.titleSlam, easing: SPRING },
  );
}

function softTitle(root: Element): void {
  root.querySelector('.turn-copy h1')?.animate(
    [{ transform: 'translateY(8px)', opacity: 0.2 }, { transform: 'translateY(0)', opacity: 1 }],
    { duration: 260, easing: SMOOTH },
  );
}

function countUp(element: HTMLElement, from: number, to: number, delay: number): void {
  if (from === to) return;
  const format = (value: number) => value < 0 ? `−${-value}` : String(value);
  const started = performance.now() + delay;
  element.textContent = format(from);
  const step = (now: number) => {
    if (!element.isConnected || element.dataset.total !== String(to)) return;
    const progress = Math.min(1, Math.max(0, (now - started) / TIME.countUp));
    const eased = 1 - (1 - progress) ** 3;
    element.textContent = format(Math.round(from + (to - from) * eased));
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function results(previous: Snapshot, next: Snapshot, root: Element): void {
  const rows = [...root.querySelectorAll<HTMLElement>('.score-pad tbody tr')];
  rows.forEach((row, index) => {
    const delay = 250 + index * 110;
    row.animate(
      [{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
      { delay, duration: 360, easing: SPRING, fill: 'backwards' },
    );
    const total = row.querySelector<HTMLElement>('td[data-total]');
    const id = Number(row.dataset.player);
    const from = previous.players.find((player) => player.id === id)?.total ?? 0;
    if (total) countUp(total, from, Number(total.dataset.total), delay + 200);
  });
  // The doubled score in the newest round lands like a stamp.
  const stamp = root.querySelector<HTMLElement>('.score-pad tbody td:nth-last-child(2) .doubled');
  if (stamp) {
    const delay = 400 + rows.length * 110;
    stamp.animate(
      [
        { transform: 'scale(3) rotate(-20deg)', opacity: 0 },
        { transform: 'scale(.9) rotate(4deg)', opacity: 1, offset: 0.7 },
        { transform: 'scale(1) rotate(0deg)', opacity: 1 },
      ],
      { delay, duration: 420, easing: SPRING, fill: 'backwards' },
    );
    stamp.closest('tr')?.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }],
      { delay: delay + 280, duration: 320 },
    );
  }
  if (next.phase.type === 'finished') {
    confetti();
    vibrate([30, 60, 30, 60, 80]);
  }
}

/** Animate the change from `previous` to `next`, after the screen already shows `next`. */
export function play(previous: Snapshot, next: Snapshot, before: Capture, root: Element, discarded: boolean): void {
  if (reducedMotion() || previous.room_code !== next.room_code) return;
  const screen = root.firstElementChild?.getAttribute('data-key') ?? null;
  const newScreen = screen !== before.screen;
  if (newScreen) enterScreen(root);

  const newRound = next.phase.type === 'setup' && (previous.phase.type !== 'setup' || phaseRound(previous) !== phaseRound(next));
  if (newRound) {
    deal(root);
    return;
  }

  take(previous, next, before, root);
  const handled = move(previous, next, before, root, discarded);
  reveals(previous, next, root, handled);

  if (next.phase.type === 'round_over' || next.phase.type === 'finished') {
    if (previous.phase.type !== next.phase.type) results(previous, next, root);
    return;
  }

  const me = viewerId(next);
  const active = activePlayer(next);
  const myTurnStarts = me !== null && active === me && next.phase.type === 'choose_pile' && activePlayer(previous) !== me;
  if (myTurnStarts) {
    slamTitle(root);
    vibrate(35);
  } else if (active !== activePlayer(previous)) {
    softTitle(root);
  }

  const lastLap = root.querySelector('.last-lap');
  const lapStarted = 'final_turns' in next.phase && next.phase.final_turns
    && !('final_turns' in previous.phase && previous.phase.final_turns);
  if (lastLap && lapStarted) {
    lastLap.animate(
      [
        { transform: 'scale(.4)', opacity: 0 },
        { transform: 'scale(1.15)', opacity: 1, offset: 0.55 },
        { transform: 'scale(1) rotate(-2deg)', offset: 0.75 },
        { transform: 'scale(1) rotate(2deg)', offset: 0.88 },
        { transform: 'scale(1) rotate(0deg)', opacity: 1 },
      ],
      { duration: 620, easing: SPRING },
    );
  }

  if (next.phase.type === 'lobby' && previous.phase.type === 'lobby') {
    const rows = [...root.querySelectorAll('.roster li')];
    if (rows.length > previous.players.length) for (const row of rows.slice(previous.players.length)) pop(row);
    else if (rows.length === previous.players.length) reorder(previous, next, before, rows);
  }
}

/** Players who changed seats in the lobby slide to their new row. */
function reorder(previous: Snapshot, next: Snapshot, before: Capture, rows: Element[]): void {
  rows.forEach((row, index) => {
    const name = next.players[index]?.name;
    if (name === previous.players[index]?.name) return;
    const from = before.roster[previous.players.findIndex((player) => player.name === name)];
    if (!from) return;
    const offset = from.top - row.getBoundingClientRect().top;
    row.animate([{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }], { duration: 240, easing: SMOOTH });
  });
}
