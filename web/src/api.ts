import { t } from './i18n';

export type Role = 'player' | 'pile';
export type Viewer = { role: 'player'; player_id: number; is_host: boolean } | { role: 'pile' };
/** A face-up card value, a face-down card, or a position whose column was removed. */
export type CellView = number | 'hidden' | 'removed';
export type Layout = CellView[][];
/** `left`: the player left after the game ended; the seat goes away with the next game or lobby. */
export type Player = { id: number; name: string; total: number; layout: Layout | null; left: boolean };
export type Source = 'draw' | 'discard';
export type FinalTurns = { finisher_id: number; remaining: number };
export type Setup = { type: 'setup'; round: number; waiting_for: number[] };
export type ChoosePile = { type: 'choose_pile'; round: number; active_player_id: number; final_turns: FinalTurns | null };
/** `card` is the held card, which everyone sees while the player picks a position. */
export type PlaceCard = Omit<ChoosePile, 'type'> & { type: 'place_card'; source: Source; card: number };
export type RoundOver = { type: 'round_over'; round: number; next_player_id: number };
export type Finished = { type: 'finished'; round: number; winners: number[]; ended_early: boolean };
export type Phase = { type: 'lobby' } | Setup | ChoosePile | PlaceCard | RoundOver | Finished;
export type RoundScore = { player_id: number; card_total: number; doubled: boolean; score: number; total: number };
export type RoundResult = { round: number; finisher_id: number; scores: RoundScore[] };
/** The most recent completed turn. Discarded cards are public. */
export type LastMove = {
  id: number;
  player_id: number;
  kind: 'exchange' | 'reject';
  source: Source;
  row: number;
  column: number;
  shown: number;
  discarded: number;
  discarded_was_hidden: boolean;
  removed_columns: { column: number; card: number }[];
};
export type Snapshot = {
  room_code: string;
  revision: number;
  you: Viewer;
  players: Player[];
  phase: Phase;
  pending_card: number | null;
  piles: { draw_count: number; discard_top: number | null } | null;
  rounds: RoundResult[];
  last_move: LastMove | null;
  /** Without a center screen, players pick piles on their own devices. */
  center_connected: boolean;
};

export type Action =
  | { type: 'start' | 'next_round' | 'end_game' | 'rematch' | 'back_to_lobby' }
  /** The players' current IDs in their new order. */
  | { type: 'set_order'; order: number[] }
  | { type: 'choose_pile'; source: Source }
  | { type: 'reveal_card' | 'place_card' | 'reject_card'; row: number; column: number };

export type Session = { room: string; token: string; pileToken?: string };
/** `expired`: this device's seat is gone. `closed`: the room is gone, usually because the host closed it. */
export type LinkStatus = 'connecting' | 'live' | 'reconnecting' | 'expired' | 'closed';
type SessionReply = Viewer & { token: string };
type CreatedRoom = { room_code: string; player: SessionReply; pile: SessionReply };

export class RequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const roomsPath = '/api/rooms';

/** The server closes a socket with this code when its session leaves or the room closes. */
const SESSION_ENDED = 4000;

async function request<T>(path: string, body?: unknown, token?: string, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8_000);

  try {
    const response = await fetch(path, {
      headers,
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new RequestError(response.status, error?.error ?? '', error?.message ?? t.requestFailed);
    }
    return response.status === 204 ? undefined as T : await response.json() as T;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(0, 'unreachable', t.unreachable);
  } finally {
    clearTimeout(timeout);
  }
}

export async function createRoom(name: string): Promise<Session> {
  const created = await request<CreatedRoom>(roomsPath, { name });
  return { room: created.room_code, token: created.player.token, pileToken: created.pile.token };
}

export async function joinRoom(room: string, name: string): Promise<Session> {
  const player = await request<SessionReply>(`${roomsPath}/${encodeURIComponent(room)}/join`, { name });
  return { room, token: player.token };
}

export function getRoom(session: Session): Promise<Snapshot> {
  return request(`${roomsPath}/${encodeURIComponent(session.room)}`, undefined, session.token);
}

export function command(session: Session, revision: number, action: Action): Promise<Snapshot> {
  return request(`${roomsPath}/${encodeURIComponent(session.room)}/commands`, { revision, action }, session.token);
}

/** A player other than the host gives up their seat in the lobby. */
export function leaveRoom(session: Session): Promise<void> {
  return request(`${roomsPath}/${encodeURIComponent(session.room)}/leave`, undefined, session.token, 'POST');
}

/** The host closes the room for everyone. */
export function closeRoom(session: Session): Promise<void> {
  return request(`${roomsPath}/${encodeURIComponent(session.room)}`, undefined, session.token, 'DELETE');
}

export function validCode(room: string): boolean {
  return /^[A-Z2-9]{6}$/.test(room);
}

export function validToken(token: string): boolean {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(token);
}

const storageKey = (role: Role) => `floorjoe:${role}`;

export function loadSession(role: Role): Session | null {
  for (const kind of ['sessionStorage', 'localStorage'] as const) {
    try {
      const data = JSON.parse(window[kind].getItem(storageKey(role)) ?? 'null');
      if (data && validCode(data.room) && validToken(data.token)) {
        return { room: data.room, token: data.token, pileToken: validToken(data.pileToken ?? '') ? data.pileToken : undefined };
      }
    } catch { /* Storage can be blocked by browser settings. */ }
  }
  return null;
}

export function saveSession(role: Role, session: Session | null): void {
  for (const kind of ['sessionStorage', 'localStorage'] as const) {
    try {
      const storage = window[kind];
      if (session) storage.setItem(storageKey(role), JSON.stringify(session));
      else storage.removeItem(storageKey(role));
    } catch { /* The current tab can still play without storage. */ }
  }
}

export function connectRoom(
  session: Session,
  onSnapshot: (snapshot: Snapshot) => void,
  onStatus: (status: LinkStatus) => void,
): { close: () => void; refresh: () => Promise<void>; retry: () => void } {
  let closed = false;
  let socket: WebSocket | null = null;
  let retryTimer: number | undefined;
  let connectTimer: number | undefined;
  let attempts = 0;
  let expired = false;

  const refresh = async () => {
    try {
      const current = await getRoom(session);
      if (!closed && !expired) onSnapshot(current);
    } catch (error) {
      if (!closed && error instanceof RequestError && (error.status === 401 || error.status === 404)) {
        expired = true;
        clearTimeout(retryTimer);
        socket?.close();
        onStatus(error.status === 404 ? 'closed' : 'expired');
      }
    }
  };

  const open = () => {
    if (closed || expired || socket || !navigator.onLine) return;
    clearTimeout(retryTimer);
    const url = new URL(`${roomsPath}/${encodeURIComponent(session.room)}/events`, location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const connection = new WebSocket(url);
    socket = connection;
    connectTimer = window.setTimeout(() => connection.close(), 8_000);

    connection.addEventListener('open', () => {
      if (!closed) connection.send(JSON.stringify({ token: session.token }));
    });
    connection.addEventListener('message', (message) => {
      if (closed || expired) return;
      const current = JSON.parse(message.data) as Snapshot;
      clearTimeout(connectTimer);
      attempts = 0;
      onStatus('live');
      onSnapshot(current);
    });
    connection.addEventListener('close', (event) => {
      socket = null;
      clearTimeout(connectTimer);
      if (closed || expired) return;
      // The seat or the room is gone: find out which without reporting a lost connection.
      if (event.code === SESSION_ENDED) {
        void refresh().then(() => open());
        return;
      }
      onStatus('reconnecting');
      retryTimer = window.setTimeout(open, Math.min(750 * (2 ** attempts++), 5_000));
      void refresh();
    });
  };

  const offline = () => {
    if (closed || expired) return;
    clearTimeout(retryTimer);
    socket?.close();
    onStatus('reconnecting');
  };

  if (navigator.onLine) {
    open();
    void refresh();
  } else {
    window.queueMicrotask(offline);
  }
  window.addEventListener('online', open);
  window.addEventListener('offline', offline);

  return {
    refresh,
    retry() {
      if (socket?.readyState === WebSocket.OPEN) void refresh();
      else if (socket) socket.close();
      else open();
    },
    close() {
      closed = true;
      clearTimeout(retryTimer);
      clearTimeout(connectTimer);
      window.removeEventListener('online', open);
      window.removeEventListener('offline', offline);
      socket?.close();
    },
  };
}
