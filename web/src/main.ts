import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import './style.css';
import qrcode from 'qrcode-generator';
import {
  command, connectRoom, createRoom, getRoom, joinRoom, loadSession, RequestError, saveSession, validCode, validToken,
  type Action, type LinkStatus, type Role, type Session, type Snapshot,
} from './api';
import { capture, play as animate } from './effects';
import { errorMessage, setLang, t, type Lang } from './i18n';
import { morph } from './morph';
import {
  connectionScreen, header, landing, pileEntry, playerEntry, roomView,
  type Draft, type EndDialog, type EntryMode, type InviteKind, type PlaceMode,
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
let placeMode: PlaceMode = 'exchange';
/** When the host opened the end-game confirmation, if it is open. */
let endOpenedAt: number | null = null;
let endTimer: number | undefined;
const END_CONFIRM_DELAY = 3_000;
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

function focusSelector(): string | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !screen.contains(active)) return null;
  if (active instanceof HTMLInputElement && active.name) return `[name="${active.name}"]`;
  const { action, row, column } = active.dataset;
  if (action === 'cell') return `[data-action="cell"][data-row="${row}"][data-column="${column}"]`;
  return action ? `[data-action="${action}"]` : null;
}

/**
 * Show the current state. The screen is patched in place so that nothing flashes or jumps.
 * Pass the snapshot that was showing before to animate the change from it.
 */
function render(previous?: Snapshot | null): void {
  const selection = focusSelector();
  morph(top, header(role, session?.room, status));
  let html: string;
  if (!role) html = landing();
  else if (!session) html = role === 'player' ? playerEntry(mode, draft, busy) : pileEntry(draft, busy);
  else if (!snapshot || status === 'expired') html = connectionScreen(status);
  // A pending request does not disable the table: `play` ignores taps until it settles.
  else html = roomView(snapshot, session, inviteKind, status === 'live', placeMode, endDialog());

  const before = previous && snapshot ? capture(screen) : null;
  morph(screen, html);

  // Keep the focus on an input or button that remains available after a live update.
  if (selection && !screen.contains(document.activeElement)) {
    screen.querySelector<HTMLElement>(selection)?.focus({ preventScroll: true });
  }
  drawCodes();
  if (before && previous && snapshot) animate(previous, snapshot, before, screen);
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
  // A drawn card starts each turn in exchange mode.
  const phase = current.phase;
  const before = snapshot?.phase;
  const sameTurn = phase.type === 'place_card' && before?.type === 'place_card'
    && before.round === phase.round && before.active_player_id === phase.active_player_id;
  if (!sameTurn) placeMode = 'exchange';
  const previous = snapshot;
  snapshot = current;
  if (phase.type === 'lobby' || phase.type === 'finished') closeEndDialog(false);
  render(previous);
}

function endDialog(): EndDialog {
  if (endOpenedAt === null) return null;
  return { secondsLeft: Math.max(0, Math.ceil((END_CONFIRM_DELAY - (performance.now() - endOpenedAt)) / 1_000)) };
}

/** The confirm button stays disabled for a few seconds so a stray tap cannot end the game. */
function openEndDialog(): void {
  endOpenedAt = performance.now();
  clearInterval(endTimer);
  endTimer = window.setInterval(() => {
    render();
    if (!endDialog()?.secondsLeft) clearInterval(endTimer);
  }, 200);
  render();
  screen.querySelector<HTMLElement>('.modal [data-action="end-cancel"]')?.focus();
}

function closeEndDialog(rerender = true): void {
  if (endOpenedAt === null) return;
  endOpenedAt = null;
  clearInterval(endTimer);
  if (!rerender) return;
  render();
  screen.querySelector<HTMLElement>('[data-action="end-open"]')?.focus();
}

/** Tapping a card reveals it during setup, or plays the held card on it during a turn. */
function cellAction(row: number, column: number): Action | null {
  const phase = snapshot?.phase;
  if (phase?.type === 'setup') return { type: 'reveal_card', row, column };
  if (phase?.type !== 'place_card') return null;
  const rejecting = phase.source === 'draw' && placeMode === 'reject';
  return { type: rejecting ? 'reject_card' : 'place_card', row, column };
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

screen.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const target = event.target.closest<HTMLElement>('[data-action]');
  if (!target) return;
  const { action, row, column } = target.dataset;
  switch (action) {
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
      if (!snapshot || window.confirm(t.leaveConfirm)) clearSeat();
      return;
    case 'start': case 'rematch': return void play({ type: action });
    case 'next-round': return void play({ type: 'next_round' });
    case 'back-to-lobby': return void play({ type: 'back_to_lobby' });
    case 'end-open': return openEndDialog();
    case 'end-cancel': return closeEndDialog();
    case 'end-confirm':
      if (endDialog()?.secondsLeft !== 0) return;
      closeEndDialog(false);
      return void play({ type: 'end_game' });
    case 'draw': case 'discard': return void play({ type: 'choose_pile', source: action });
    case 'mode-exchange': case 'mode-reject':
      placeMode = action === 'mode-reject' ? 'reject' : 'exchange';
      return render();
    case 'cell': {
      const move = cellAction(Number(row), Number(column));
      return void (move && play(move));
    }
  }
});

// The language switch lives in the header, outside the screen.
top.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const target = event.target.closest<HTMLElement>('[data-action="lang"]');
  const next = target?.dataset.lang;
  if (next !== 'en' && next !== 'de') return;
  setLang(next as Lang);
  // A notice stays in the language it was shown in, so only the connection warning is kept.
  showNotice(status === 'reconnecting' ? t.reconnectingNotice : '', true);
  render();
  top.querySelector<HTMLElement>(`[data-lang="${next}"]`)?.focus({ preventScroll: true });
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && endOpenedAt !== null) closeEndDialog();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') connection?.retry();
});

initialize();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => {
    // The site can still play on browsers and origins that block service workers.
  });
}
