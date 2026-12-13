import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import './style.css';
import qrcode from 'qrcode-generator';
import {
  closeRoom, command, connectRoom, createRoom, getRoom, joinRoom, leaveRoom, loadSession, RequestError, saveSession,
  validCode, validToken,
  type Action, type LinkStatus, type Role, type Session, type Snapshot, type Source,
} from './api';
import { capture, moveHeldCard, play as animate } from './effects';
import { errorMessage, setLang, t, type Lang } from './i18n';
import { morph } from './morph';
import {
  connectionScreen, header, landing, pileEntry, playerEntry, roomView,
  type Dialog, type Draft, type EntryMode, type HeaderState, type InviteKind, type Menu,
} from './views';

const top = document.querySelector<HTMLElement>('#top')!;
const screen = document.querySelector<HTMLElement>('#screen')!;
const notice = document.querySelector<HTMLElement>('#notice')!;
const route = location.pathname.replace(/\/$/, '');
const role: Role | null = route === '/player' ? 'player' : route === '/pile' ? 'pile' : null;
const initialRoom = (new URL(location.href).searchParams.get('room') ?? '').toUpperCase();
const draft: Draft = { name: '', room: validCode(initialRoom) ? initialRoom : '', pairing: '' };

let mode: EntryMode = draft.room ? 'join' : 'host';
let inviteKind: InviteKind = 'players';
/** This player put the drawn card on the discard pile. The server hears about it with the card they turn over. */
let discarding = false;
/** Show the piles on this device even though a center screen is connected. */
let wantsPiles = loadPilesChoice();
/** The open confirmation popup and when it opened. */
let dialog: { kind: NonNullable<Dialog>['kind']; openedAt: number } | null = null;
let dialogTimer: number | undefined;
/** The confirm button stays disabled this long so a stray tap cannot end the game or close the lobby. */
const CONFIRM_DELAY = { end: 3_000, close: 2_000, pair: 0, seats: 0 };
let menu: Menu = null;
let session: Session | null = null;
let snapshot: Snapshot | null = null;
let connection: ReturnType<typeof connectRoom> | null = null;
let status: LinkStatus = 'connecting';
let busy = false;
let noticeTimer: number | undefined;

function showNotice(message = '', warning = false): void {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.classList.toggle('warning', warning);
  notice.hidden = !message;
  if (message && !warning) noticeTimer = window.setTimeout(() => showNotice(), 4_000);
}

function drawCodes(): void {
  for (const canvas of screen.querySelectorAll<HTMLCanvasElement>('canvas[data-qr]')) {
    const qr = qrcode(0, 'M');
    qr.addData(canvas.dataset.qr!);
    qr.make();
    const module = 5;
    const margin = 4;
    const count = qr.getModuleCount();
    canvas.width = canvas.height = (count + margin * 2) * module;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#221b43';
    for (let row = 0; row < count; row++) {
      for (let column = 0; column < count; column++) {
        if (qr.isDark(row, column)) ctx.fillRect((column + margin) * module, (row + margin) * module, module, module);
      }
    }
  }
}

function loadPilesChoice(): boolean {
  try { return localStorage.getItem('floorjoe:piles') === 'on'; } catch { return false; }
}

function savePilesChoice(): void {
  try { localStorage.setItem('floorjoe:piles', wantsPiles ? 'on' : 'off'); } catch { /* The choice lasts for this visit. */ }
}

function pilesState(): HeaderState['piles'] {
  if (!snapshot || role !== 'player') return null;
  return !snapshot.center_connected ? 'needed' : wantsPiles ? 'on' : 'off';
}

function focusSelector(): string | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !screen.contains(active)) return null;
  if (active instanceof HTMLInputElement && active.name) return `[name="${active.name}"]`;
  const { action, row, column, player } = active.dataset;
  if (player) return `[data-action="${action}"][data-player="${player}"]`;
  if (action === 'cell') return `[data-action="cell"][data-row="${row}"][data-column="${column}"]`;
  return action ? `[data-action="${action}"]` : null;
}

/**
 * Show the current state. The screen is patched in place so that nothing flashes or jumps.
 * Pass the snapshot that was showing before to animate the change from it.
 */
function render(previous?: Snapshot | null, discarded = false): void {
  const selection = focusSelector();
  const seated = Boolean(session && snapshot && status !== 'expired');
  const inGame = seated && snapshot!.phase.type !== 'lobby';
  if (!inGame && menu === 'main') menu = null;
  if (inGame && menu === 'lang') menu = null;
  morph(top, header({
    role,
    room: inGame ? undefined : session?.room,
    inGame,
    menu,
    canEnd: inGame && isHost() && snapshot!.phase.type !== 'finished',
    canPair: inGame && isHost() && Boolean(session?.pileToken),
    piles: inGame ? pilesState() : null,
  }));
  let html: string;
  if (!role) html = landing();
  else if (!session) html = role === 'player' ? playerEntry(mode, draft, busy) : pileEntry(draft, busy);
  else if (!snapshot || status === 'expired') html = connectionScreen(status);
  // A pending request does not disable the table: `play` ignores taps until it settles.
  else {
    html = roomView(snapshot, session, inviteKind, {
      enabled: status === 'live', discarding, showPiles: pilesState() !== 'off',
    }, dialogState());
  }
  setStage(inGame && snapshot!.phase.type !== 'round_over' && snapshot!.phase.type !== 'finished');

  const before = previous && snapshot ? capture(screen) : null;
  morph(screen, html);

  // Keep the focus on an input or button that remains available after a live update.
  if (selection && !screen.contains(document.activeElement)) {
    screen.querySelector<HTMLElement>(selection)?.focus({ preventScroll: true });
  }
  drawCodes();
  fitTitles();
  if (before && previous && snapshot) animate(previous, snapshot, before, screen, discarded);
}

/** During play the page is a fixed table that never scrolls. It changes color while this player is up. */
function setStage(inPlay: boolean): void {
  const phase = snapshot?.phase;
  const mine = inPlay && snapshot!.you.role === 'player' && (phase?.type === 'choose_pile' || phase?.type === 'place_card')
    && phase.active_player_id === snapshot!.you.player_id;
  const root = document.documentElement;
  root.dataset.view = inPlay ? 'play' : 'page';
  root.dataset.turn = mine ? 'mine' : 'other';
  const color = getComputedStyle(root).getPropertyValue('--table').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}

/**
 * Turn titles stay on one line so the table below never moves. A title that is too wide for
 * the screen is set smaller instead; its line keeps the same height. A name too long even for
 * the smallest size is shortened with an ellipsis.
 */
function fitTitles(): void {
  const SMALLEST = 0.6;
  for (const title of screen.querySelectorAll<HTMLElement>('.turn-copy h1')) {
    const name = title.querySelector<HTMLElement>('.who');
    title.style.removeProperty('font-size');
    name?.style.removeProperty('max-width');
    if (title.scrollWidth <= title.clientWidth) continue;
    const size = parseFloat(getComputedStyle(title).fontSize);
    const scale = Math.max(SMALLEST, title.clientWidth / title.scrollWidth * 0.98);
    title.style.fontSize = `${Math.floor(size * scale * 10) / 10}px`;
    const excess = title.scrollWidth - title.clientWidth;
    if (excess > 0 && name) name.style.maxWidth = `${Math.max(0, name.offsetWidth - excess - 2)}px`;
  }
}

function isHost(): boolean {
  return snapshot?.you.role === 'player' && snapshot.you.is_host;
}

function receive(current: Snapshot): void {
  if (!session || current.room_code !== session.room || (snapshot && current.revision <= snapshot.revision)) return;
  if (current.you.role !== role) {
    connection?.close();
    status = 'expired';
    showNotice(t.wrongScreen, true);
    render();
    return;
  }
  // A card only stays on the discard pile until its player's move is complete.
  const phase = current.phase;
  const before = snapshot?.phase;
  const sameTurn = phase.type === 'place_card' && before?.type === 'place_card'
    && before.round === phase.round && before.active_player_id === phase.active_player_id;
  const discarded = discarding;
  if (!sameTurn) discarding = false;
  const previous = snapshot;
  snapshot = current;
  // A confirmation only makes sense in the phase it was opened in.
  const stillValid = dialog?.kind === 'end' ? phase.type !== 'lobby' && phase.type !== 'finished'
    : dialog?.kind === 'seats' ? phase.type === 'setup' || phase.type === 'choose_pile' || phase.type === 'place_card'
    // In the lobby the pairing link is already on the screen.
    : dialog?.kind === 'pair' ? phase.type !== 'lobby'
    : phase.type === 'lobby';
  if (dialog && !stillValid) closeDialog(false);
  render(previous, discarded);
}

function dialogState(): Dialog {
  if (!dialog) return null;
  const left = CONFIRM_DELAY[dialog.kind] - (performance.now() - dialog.openedAt);
  return { kind: dialog.kind, secondsLeft: Math.max(0, Math.ceil(left / 1_000)) };
}

function openDialog(kind: NonNullable<Dialog>['kind']): void {
  menu = null;
  dialog = { kind, openedAt: performance.now() };
  clearInterval(dialogTimer);
  dialogTimer = window.setInterval(() => {
    render();
    if (!dialogState()?.secondsLeft) clearInterval(dialogTimer);
  }, 200);
  render();
  screen.querySelector<HTMLElement>('.modal [data-action="dialog-cancel"]')?.focus();
}

function closeDialog(rerender = true): void {
  if (!dialog) return;
  const { kind } = dialog;
  dialog = null;
  clearInterval(dialogTimer);
  if (!rerender) return;
  render();
  const opener = kind === 'close' ? screen.querySelector<HTMLElement>('[data-action="close-lobby"]') : kind === 'seats' ? screen.querySelector<HTMLElement>('[data-action="seats-open"]')
    : top.querySelector<HTMLElement>('[data-action="menu"]');
  opener?.focus();
}

/** Tapping a card reveals it during setup, or plays the held card on it during a turn. */
function cellAction(row: number, column: number): Action | null {
  const phase = snapshot?.phase;
  if (phase?.type === 'setup') return { type: 'reveal_card', row, column };
  if (phase?.type !== 'place_card') return null;
  return { type: discarding ? 'reject_card' : 'place_card', row, column };
}

/** Tapping a pile takes a card from it. While holding a drawn card, the discard pile takes that card instead. */
function pileAction(source: Source): void {
  if (snapshot?.phase.type !== 'place_card') return void play({ type: 'choose_pile', source });
  if (source !== 'discard' || busy) return;
  const before = capture(screen);
  discarding = !discarding;
  render();
  moveHeldCard(snapshot, discarding, before, screen);
}

/** The host moves a player one seat up or down in the lobby. */
async function movePlayer(id: number, step: -1 | 1): Promise<void> {
  const order = snapshot?.players.map((player) => player.id) ?? [];
  if (!(id in order) || !(id + step in order)) return;
  order[id] = id + step;
  order[id + step] = id;
  await play({ type: 'set_order', order });
  // Keep the focus on the player who moved, so they can be moved again.
  const row = `[data-player="${id + step}"]:not(:disabled)`;
  (screen.querySelector<HTMLElement>(`.move-${step < 0 ? 'up' : 'down'}${row}`) ?? screen.querySelector<HTMLElement>(`.move${row}`))
    ?.focus({ preventScroll: true });
}

function attach(newSession: Session): void {
  if (!role) return;
  connection?.close();
  session = newSession;
  snapshot = null;
  status = 'connecting';
  saveSession(role, newSession);
  showNotice();
  render();
  connection = connectRoom(newSession, receive, (updated) => {
    if (status === updated) return;
    if (updated === 'closed') {
      clearSeat();
      showNotice(t.tableClosed, true);
      return;
    }
    status = updated;
    if (updated === 'reconnecting') showNotice(t.reconnectingNotice, true);
    else showNotice();
    render();
  });
}

function clearSeat(): void {
  if (role) saveSession(role, null);
  connection?.close();
  connection = null;
  session = null;
  snapshot = null;
  status = 'connecting';
  draft.pairing = '';
  menu = null;
  dialog = null;
  discarding = false;
  clearInterval(dialogTimer);
  history.replaceState(null, '', location.pathname);
  showNotice();
  render();
}

function parsePairing(text: string): Session {
  const url = new URL(text, location.origin);
  if (url.origin !== location.origin) {
    throw new Error(t.sameAddress);
  }
  const room = (url.searchParams.get('room') ?? '').toUpperCase();
  const token = new URLSearchParams(url.hash.slice(1)).get('token') ?? '';
  if (url.pathname.replace(/\/$/, '') !== '/pile' || !validCode(room) || !validToken(token)) {
    throw new Error(t.completeLink);
  }
  return { room, token };
}

function initialize(): void {
  if (!role) return render();
  if (role === 'pile' && location.hash) {
    const pairing = location.href;
    history.replaceState(null, '', location.pathname);
    try { return attach(parsePairing(pairing)); }
    catch (error) { showNotice(error instanceof Error ? error.message : t.newPairing, true); }
    return render();
  }
  const saved = loadSession(role);
  if (saved && (!draft.room || draft.room === saved.room)) attach(saved);
  else render();
}

screen.addEventListener('input', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  if (input.name === 'room') {
    input.value = input.value.toUpperCase();
    draft.room = input.value;
  } else if (input.name === 'name') draft.name = input.value;
  else if (input.name === 'pairing') draft.pairing = input.value;
});

screen.addEventListener('submit', (event) => {
  if (!(event.target instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (!busy) void enter(event.target.dataset.form);
});

async function enter(form: string | undefined): Promise<void> {
  busy = true;
  showNotice();
  render();
  try {
    if (form === 'host') attach(await createRoom(draft.name.trim()));
    else if (form === 'join') {
      const room = draft.room.trim();
      if (!validCode(room)) throw new Error(t.enterCode);
      attach(await joinRoom(room, draft.name.trim()));
    } else if (form === 'pair') {
      const pairing = parsePairing(draft.pairing.trim());
      const paired = await getRoom(pairing);
      if (paired.you.role !== 'pile') throw new Error(t.askForCenter);
      attach(pairing);
      receive(paired);
    }
  } catch (error) {
    showNotice(errorMessage(error, t.couldNotJoin), true);
  } finally {
    busy = false;
    render();
  }
}

async function play(action: Action): Promise<void> {
  if (!session || !snapshot || status !== 'live' || busy) return;
  busy = true;
  showNotice();
  render();
  try {
    receive(await command(session, snapshot.revision, action));
  } catch (error) {
    if (error instanceof RequestError && error.code === 'stale_revision') {
      await connection?.refresh();
      showNotice(t.turnChanged, true);
    } else {
      showNotice(errorMessage(error, t.moveFailed), true);
    }
  } finally {
    busy = false;
    render();
  }
}

/** Leave the lobby. Players give up their seat; the center screen simply unpairs. */
async function leaveTable(): Promise<void> {
  if (!session || busy) return;
  if (role === 'player') {
    busy = true;
    try {
      await leaveRoom(session);
    } catch (error) {
      // A seat that is already gone has nothing left to give up.
      if (!(error instanceof RequestError && (error.status === 401 || error.status === 404))) {
        showNotice(errorMessage(error, t.couldNotJoin), true);
        return;
      }
    } finally {
      busy = false;
      render();
    }
  }
  clearSeat();
  showNotice(t.leftTable);
}

async function closeTable(): Promise<void> {
  if (!session || busy) return;
  busy = true;
  try {
    await closeRoom(session);
  } catch (error) {
    if (!(error instanceof RequestError && error.status === 404)) {
      showNotice(errorMessage(error, t.moveFailed), true);
      return;
    }
  } finally {
    busy = false;
    render();
  }
  clearSeat();
  showNotice(t.tableClosed);
}

async function copyLink(): Promise<void> {
  const field = screen.querySelector<HTMLInputElement>('.link-field input');
  if (!field) return;
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(field.value);
      showNotice(t.linkCopied);
      return;
    } catch { /* The field remains selectable on restricted connections. */ }
  }
  field.focus();
  field.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { /* Offer manual copying instead. */ }
  showNotice(copied ? t.linkCopied : t.linkSelected);
}

// One handler serves the header and the screen, so menu items can open dialogs on the screen.
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  // A tap outside an open dropdown only closes it.
  if (menu && (!event.target.closest('.dropdown') || event.target.closest('[data-action="menu-dismiss"]'))) {
    menu = null;
    render();
    return;
  }
  const target = event.target.closest<HTMLElement>('[data-action]');
  if (!target) return;
  const { action, row, column } = target.dataset;
  switch (action) {
    case 'menu': case 'lang-menu': {
      const which = action === 'menu' ? 'main' : 'lang';
      menu = menu === which ? null : which;
      render();
      if (menu) top.querySelector<HTMLElement>('.dropdown-panel button')?.focus({ preventScroll: true });
      return;
    }
    case 'lang': {
      const next = target.dataset.lang;
      if (next !== 'en' && next !== 'de') return;
      setLang(next as Lang);
      menu = null;
      // A notice stays in the language it was shown in, so only the connection warning is kept.
      showNotice(status === 'reconnecting' ? t.reconnectingNotice : '', true);
      render();
      top.querySelector<HTMLElement>('.dropdown-toggle')?.focus({ preventScroll: true });
      return;
    }
    case 'mode-host': case 'mode-join':
      if (busy) return;
      mode = action === 'mode-host' ? 'host' : 'join';
      showNotice();
      return render();
    case 'invite-players': case 'invite-center':
      inviteKind = action === 'invite-players' ? 'players' : 'center';
      showNotice();
      return render();
    case 'copy': return void copyLink();
    case 'retry': return connection?.retry();
    case 'forget': return clearSeat();
    case 'leave':
      menu = null;
      render();
      if (!snapshot || window.confirm(t.leaveConfirm)) clearSeat();
      return;
    case 'leave-lobby': return void leaveTable();
    case 'close-lobby': return openDialog('close');
    case 'start': case 'rematch': return void play({ type: action });
    case 'next-round': return void play({ type: 'next_round' });
    case 'back-to-lobby': return void play({ type: 'back_to_lobby' });
    case 'end-open': return openDialog('end');
    case 'pair-open': return openDialog('pair');
    case 'dialog-cancel': return closeDialog();
    case 'dialog-confirm': {
      if (!dialog || dialogState()?.secondsLeft !== 0) return;
      const { kind } = dialog;
      closeDialog(false);
      return void (kind === 'end' ? play({ type: 'end_game' }) : closeTable());
    }
    case 'seats-open': return openDialog('seats');
    case 'toggle-piles':
      wantsPiles = !wantsPiles;
      savePilesChoice();
      menu = null;
      return render();
    case 'move-up': return void movePlayer(Number(target.dataset.player), -1);
    case 'move-down': return void movePlayer(Number(target.dataset.player), 1);
    case 'draw': case 'discard': return pileAction(action);
    case 'cell': {
      const move = cellAction(Number(row), Number(column));
      return void (move && play(move));
    }
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (menu) {
    menu = null;
    render();
    top.querySelector<HTMLElement>('.dropdown-toggle')?.focus();
  } else if (dialog) closeDialog();
});

window.addEventListener('resize', fitTitles);

// Safari ignores the viewport's zoom limits, so a pinch is also stopped here.
document.addEventListener('gesturestart', (event) => event.preventDefault());

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') connection?.retry();
});

initialize();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => {
    // The site can still play on browsers and origins that block service workers.
  });
}
