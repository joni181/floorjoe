import type {
  CellView, ChoosePile, Finished, Layout, LinkStatus, PlaceCard, Player, Role, RoundOver, Session, Setup, Snapshot, Source,
} from './api';
import { lang, listNames, t } from './i18n';

export type EntryMode = 'host' | 'join';
export type InviteKind = 'players' | 'center';
export type Draft = { name: string; room: string; pairing: string };
/** An open popup. `secondsLeft` counts down until ending the game or closing the lobby can be confirmed. */
export type Dialog = { kind: 'end' | 'close' | 'pair' | 'seats'; secondsLeft: number } | null;
export type TableState = {
  /** Moves can be sent. */
  enabled: boolean;
  /** This player put the drawn card on the discard pile and still has to turn over a card. */
  discarding: boolean;
  /** Players see the piles on their own device. */
  showPiles: boolean;
};
/** The open header dropdown: the language picker or the in-game menu. */
export type Menu = 'lang' | 'main' | null;
export type HeaderState = {
  role: Role | null;
  /** The room code, shown while players can still join. */
  room?: string;
  /** A game is running: the header holds only the menu. */
  inGame: boolean;
  menu: Menu;
  canEnd: boolean;
  /** The host can show the center pairing link during the game. */
  canPair: boolean;
  /** Whether this player's device shows the piles. `needed`: no center screen is connected, so it has to. */
  piles: 'on' | 'off' | 'needed' | null;
};

export function escape(text: string | number): string {
  return String(text).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

export function playerInvite(room: string): string {
  const url = new URL('/player', location.origin);
  url.searchParams.set('room', room);
  return url.href;
}

export function centerInvite(room: string, token: string): string {
  const url = new URL('/pile', location.origin);
  url.searchParams.set('room', room);
  url.hash = new URLSearchParams({ token }).toString();
  return url.href;
}

const FLAG_US = `<svg viewBox="0 0 24 13" preserveAspectRatio="none" aria-hidden="true"><rect width="24" height="13" fill="#fff"/>${
  [0, 2, 4, 6, 8, 10, 12].map((y) => `<rect y="${y}" width="24" height="1" fill="#b22234"/>`).join('')
}<rect width="10" height="7" fill="#3c3b6e"/>${
  [1.2, 2.7, 4.2, 5.7].flatMap((cy, row) => [0, 1, 2, 3].map((i) =>
    `<circle cx="${1.3 + i * 2.3 + (row % 2) * 1.15}" cy="${cy}" r=".42" fill="#fff"/>`)).join('')
}</svg>`;
const FLAG_DE = '<svg viewBox="0 0 5 3" preserveAspectRatio="none" aria-hidden="true"><rect width="5" height="1" fill="#000"/><rect y="1" width="5" height="1" fill="#d00"/><rect y="2" width="5" height="1" fill="#ffce00"/></svg>';

const LANGUAGES = [
  { code: 'en', name: 'English', flag: FLAG_US },
  { code: 'de', name: 'Deutsch', flag: FLAG_DE },
] as const;

/** Shows only the current language; the other one appears when the button is pressed. */
function languagePicker(open: boolean): string {
  const current = LANGUAGES.find((option) => option.code === lang)!;
  return `<div class="dropdown">
    <button type="button" class="dropdown-toggle lang-toggle" data-action="lang-menu" aria-haspopup="menu" aria-expanded="${open}" aria-label="${t.language}: ${current.name}">${current.flag}<span class="caret" aria-hidden="true"></span></button>
    ${open ? `<div class="dropdown-scrim" data-action="menu-dismiss"></div><div class="dropdown-panel" role="menu">${LANGUAGES.filter((option) => option.code !== lang).map((option) =>
      `<button type="button" role="menuitem" data-action="lang" data-lang="${option.code}" lang="${option.code}">${option.flag}<span>${option.name}</span></button>`).join('')}</div>` : ''}
  </div>`;
}

function gameMenu({ menu, canEnd, canPair, piles }: HeaderState): string {
  const open = menu === 'main';
  return `<div class="dropdown">
    <button type="button" class="dropdown-toggle menu-toggle" data-action="menu" aria-haspopup="menu" aria-expanded="${open}" aria-label="${t.menu}"><span class="burger" aria-hidden="true"><i></i><i></i><i></i></span></button>
    ${open ? `<div class="dropdown-scrim" data-action="menu-dismiss"></div><div class="dropdown-panel" role="menu">
      <div role="group" aria-label="${t.language}">${LANGUAGES.map((option) =>
        `<button type="button" role="menuitemradio" aria-checked="${option.code === lang}" data-action="lang" data-lang="${option.code}" lang="${option.code}">${option.flag}<span>${option.name}</span></button>`).join('')}</div>
      <hr>
      ${piles ? `<button type="button" role="menuitemcheckbox" aria-checked="${piles !== 'off'}" data-action="toggle-piles" ${piles === 'needed' ? 'disabled' : ''}>
        <span>${t.showPiles}${piles === 'needed' ? `<small>${t.pilesNeeded}</small>` : ''}</span></button>` : ''}
      ${canPair ? `<button type="button" role="menuitem" aria-haspopup="dialog" data-action="pair-open">${t.pairCenterScreen}</button>` : ''}
      ${canEnd ? `<button type="button" role="menuitem" aria-haspopup="dialog" data-action="end-open">${t.endGame}</button>` : ''}
      <button type="button" role="menuitem" data-action="leave">${t.leaveDevice}</button>
    </div>` : ''}
  </div>`;
}

export function header(state: HeaderState): string {
  const { role, room, inGame, menu } = state;
  return `<div class="top-inner">
    <a class="wordmark" href="/" aria-label="${t.home}"><span class="brand-mark" aria-hidden="true"></span>Floorjoe</a>
    <div class="top-meta">
      ${inGame ? gameMenu(state) : `
        ${room ? `<span class="room-label">${t.room} <b>${escape(room)}</b></span>` : ''}
        ${!room && role ? `<a class="top-link" href="/">${t.switchScreen}</a>` : ''}
        ${languagePicker(menu === 'lang')}`}
    </div>
  </div>`;
}

/** Card values use a true minus sign so negative cards read clearly. */
export function cardValue(value: number): string {
  return value < 0 ? `−${-value}` : String(value);
}

function rankClass(value: number): string {
  return value < 0 ? 'rank-minus' : value === 0 ? 'rank-zero' : value <= 4 ? 'rank-low' : value <= 8 ? 'rank-mid' : 'rank-high';
}

export function card(value: CellView | null, extra = ''): string {
  if (value === 'removed') return `<span class="card card-empty ${extra}" aria-hidden="true"></span>`;
  if (value === null || value === 'hidden') return `<span class="card card-back ${extra}" aria-hidden="true"><i></i></span>`;
  const text = cardValue(value);
  return `<span class="card card-face ${rankClass(value)} ${extra}" aria-hidden="true">
    <small>${text}</small><strong>${text}</strong><small>${text}</small>
  </span>`;
}

function cardArt(): string {
  return `<div class="card-art" aria-hidden="true">${card(null, 'art-back')}${card(12, 'art-seven')}${card(-2, 'art-three')}</div>`;
}

export function landing(): string {
  return `<div class="entrance landing">
    <div class="entrance-copy">
      <h1>${t.landingTitle}</h1>
      <div class="role-links">
        <a class="button primary" href="/player">${t.playerScreen}</a>
        <a class="button outline" href="/pile">${t.centerScreen}</a>
      </div>
    </div>
    ${cardArt()}
  </div>`;
}

export function playerEntry(mode: EntryMode, draft: Draft, busy: boolean): string {
  return `<div class="entrance entry">
    <div class="entrance-copy">
      <h1>${t.entryTitle}</h1>
      <div class="switcher" aria-label="${t.tableSetup}">
        <button type="button" data-action="mode-host" aria-pressed="${mode === 'host'}">${t.hostTable}</button>
        <button type="button" data-action="mode-join" aria-pressed="${mode === 'join'}">${t.joinTable}</button>
      </div>
      <form class="entry-form" data-form="${mode}">
        <label>${t.yourName}<input name="name" autocomplete="nickname" maxlength="32" required placeholder="${t.namePlaceholder}" value="${escape(draft.name)}" /></label>
        ${mode === 'join' ? `<label>${t.roomCode}<input name="room" autocapitalize="characters" spellcheck="false" class="code-input" maxlength="6" minlength="6" required placeholder="ABC234" value="${escape(draft.room)}" /></label>` : ''}
        <button class="button primary" ${busy ? 'disabled' : ''}>${busy ? t.connecting : mode === 'host' ? t.createRoom : t.joinRoom}</button>
      </form>
    </div>
    ${cardArt()}
  </div>`;
}

export function pileEntry(draft: Draft, busy: boolean): string {
  return `<div class="entrance entry">
    <div class="entrance-copy">
      <h1>${t.centerTitle}</h1>
      <p>${t.centerAsk}</p>
      <form class="entry-form" data-form="pair">
        <label>${t.pairingLink}<input name="pairing" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" required placeholder="${t.pairingPlaceholder}" value="${escape(draft.pairing)}" /></label>
        <button class="button primary" ${busy ? 'disabled' : ''}>${t.pairScreen}</button>
      </form>
    </div>
    ${cardArt()}
  </div>`;
}

/** Everyone in turn order. The host can move players so that the order matches the table. */
function roster(snapshot: Snapshot, canArrange: boolean): string {
  const own = viewerId(snapshot);
  const last = snapshot.players.length - 1;
  const arrow = (action: 'move-up' | 'move-down', id: number, label: string, disabled: boolean) =>
    `<button type="button" class="move ${action}" data-action="${action}" data-player="${id}" aria-label="${label}" ${disabled ? 'disabled' : ''}><span class="caret" aria-hidden="true"></span></button>`;
  return `<ol class="roster" aria-label="${t.players}">${snapshot.players.map(({ id, name }) => `<li>
      <span class="seat-number">${id + 1}</span><b>${escape(name)}</b>${id === own ? ` <small>${t.you}</small>` : ''}
      ${canArrange ? `<span class="moves">${arrow('move-up', id, t.moveUp(escape(name)), id === 0)}${arrow('move-down', id, t.moveDown(escape(name)), id === last)}</span>` : ''}
    </li>`).join('')}</ol>`;
}

function invites(session: Session, kind: InviteKind, centerConnected: boolean): string {
  const isCenter = kind === 'center' && session.pileToken;
  const url = isCenter ? centerInvite(session.room, session.pileToken!) : playerInvite(session.room);
  const linkLabel = isCenter ? t.centerLink : t.playerLink;
  return `<section class="invites" aria-label="${t.roomLinks}">
    <div class="switcher invite-switch" aria-label="${t.deviceToInvite}">
      <button type="button" data-action="invite-players" aria-pressed="${!isCenter}">${t.invitePlayers}</button>
      ${session.pileToken ? `<button type="button" data-action="invite-center" aria-pressed="${Boolean(isCenter)}">${t.pairCenter}</button>` : ''}
    </div>
    <div class="invite-details">
      <canvas class="invite-qr" role="img" aria-label="${isCenter ? t.centerQr : t.playerQr}" data-qr="${escape(url)}"></canvas>
      <div>
        <p>${!isCenter ? t.playerScan : centerConnected ? t.centerIsConnected : t.centerScan}</p>
        ${isCenter ? '' : `<strong class="invite-code">${escape(session.room)}</strong>`}
        <label class="link-field"><span>${linkLabel}</span><input aria-label="${linkLabel}" readonly value="${escape(url)}" /></label>
        <div class="link-actions">
          <button type="button" class="button outline small" data-action="copy">${t.copyLink}</button>
          ${isCenter ? `<a class="text-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${t.openCenter}</a>` : ''}
        </div>
      </div>
    </div>
  </section>`;
}

function lobby(snapshot: Snapshot, session: Session, kind: InviteKind, enabled: boolean): string {
  const host = snapshot.you.role === 'player' && snapshot.you.is_host;
  const center = snapshot.you.role === 'pile';
  return `<div class="table lobby" data-key="lobby">
    <section class="lobby-main">
      <h1>${center ? t.centerTitle : t.tableOpen}</h1>
      <p>${center ? t.centerPaired : host ? t.hostInvite : t.waitForHost}</p>
      <h2 class="roster-title">${t.atTable} <span>${snapshot.players.length} / 8</span></h2>
      ${roster(snapshot, host && snapshot.players.length > 1)}
      ${snapshot.players.length > 1 ? `<p class="muted">${host ? t.arrangeSeats : t.turnOrder}</p>` : ''}
      <div class="lobby-actions">
        ${host ? `<button class="button primary" data-action="start" ${!enabled || snapshot.players.length < 2 ? 'disabled' : ''}>${t.startGame}</button>` : ''}
        <button type="button" class="button outline" ${host ? 'aria-haspopup="dialog" data-action="close-lobby"' : 'data-action="leave-lobby"'}>${host ? t.closeLobby : t.leaveLobby}</button>
      </div>
      ${host && snapshot.players.length < 2 ? `<p class="muted">${t.needTwo}</p>` : ''}
    </section>
    ${host ? invites(session, kind, snapshot.center_connected) : `<div class="lobby-art">${cardArt()}</div>`}
  </div>`;
}

function nameOf(snapshot: Snapshot, id: number): string {
  return escape(snapshot.players.find((player) => player.id === id)?.name ?? t.playerN(id + 1));
}

function hiddenCount(layout: Layout): number {
  return layout.flat().filter((cell) => cell === 'hidden').length;
}

function viewerId(snapshot: Snapshot): number | null {
  return snapshot.you.role === 'player' ? snapshot.you.player_id : null;
}

function cellLabel(value: CellView): string {
  return value === 'hidden' ? t.faceDown : value === 'removed' ? t.removed : cardValue(value);
}

/** `data-slot` names a layout position so animations can find it on every screen. */
function slot(player: number, row: number, column: number): string {
  return `data-slot="${player}:${row}:${column}"`;
}

function grid(player: number, layout: Layout, enabled: (cell: CellView) => boolean): string {
  return `<div class="grid" role="group" aria-label="${t.yourLayout}">${layout.map((row, r) => row.map((value, c) =>
    `<button type="button" class="cell" aria-label="${t.cellLabel(r + 1, c + 1, cellLabel(value))}" data-action="cell" data-row="${r}" data-column="${c}" ${slot(player, r, c)} ${enabled(value) ? '' : 'disabled'}>${card(value)}</button>`,
  ).join('')).join('')}</div>`;
}

function miniGrid(player: Player): string {
  const layout = player.layout ?? [];
  return `<div class="mini-grid" role="img" aria-label="${t.layoutOf(escape(player.name), escape(layout.map((row) => row.map(cellLabel).join(', ')).join('; ')))}">${
    layout.map((row, r) => row.map((value, c) => {
      const position = slot(player.id, r, c);
      if (value === 'removed') return `<span class="mini mini-removed" ${position}></span>`;
      if (value === 'hidden') return `<span class="mini mini-hidden" ${position}></span>`;
      return `<span class="mini ${rankClass(value)}" ${position}>${cardValue(value)}</span>`;
    }).join('')).join('')
  }</div>`;
}

type SeatOptions = {
  active?: number;
  finisher?: number;
  /** The card the active player holds. */
  held?: number;
};

function seat(snapshot: Snapshot, player: Player, options: SeatOptions, relation = ''): string {
  const current = player.id === options.active;
  const held = current && options.held !== undefined
    ? `<span class="held-card ${rankClass(options.held)}" role="img" aria-label="${t.holding(cardValue(options.held))}">${cardValue(options.held)}</span>`
    : '';
  return `<li class="seat ${relation ? 'neighbor' : ''} ${current ? 'current' : ''} ${player.left ? 'gone' : ''}" data-player="${player.id}" ${current ? 'aria-current="true"' : ''}>
    <div class="seat-head">
      <b>${escape(player.name)}</b>
      <span class="seat-total">${cardValue(player.total)}<small> ${t.points}</small></span>
      ${relation ? `<small class="relation">${relation}</small>` : ''}
      ${player.id === viewerId(snapshot) ? `<small class="relation">${t.you}</small>` : ''}
      ${player.id === options.finisher ? `<span class="tag">${t.out}</span>` : ''}
      ${player.left ? `<span class="tag">${t.gone}</span>` : ''}
    </div>
    <div class="seat-board">${miniGrid(player)}${held}</div>
  </li>`;
}

/** Everyone's public layout, with cumulative totals. */
function seats(snapshot: Snapshot, options: SeatOptions): string {
  return `<ol class="seats" aria-label="${t.players}">${snapshot.players.map((player) => seat(snapshot, player, options)).join('')}</ol>`;
}

/**
 * The other players' layouts beside a player's own. The neighbors come first: the player before
 * them decides what they can take, and the player after them gets what they discard.
 */
function opponents(snapshot: Snapshot, meId: number, options: SeatOptions): string {
  const count = snapshot.players.length;
  const inOrder = Array.from({ length: count - 1 }, (_, step) => snapshot.players[(meId + step + 1) % count]!);
  const sorted = count > 2 ? [inOrder.at(-1)!, ...inOrder.slice(0, -1)] : inOrder;
  const relation = (index: number) => count < 3 ? '' : index === 0 ? t.beforeYou : index === 1 ? t.afterYou : '';
  const others = sorted.length - 2;
  return `<aside class="opponents">
    <ol class="seats" aria-label="${t.players}">${sorted.map((player, index) => seat(snapshot, player, options, relation(index))).join('')}</ol>
    ${others > 0 ? `<button type="button" class="more-seats" data-action="seats-open" aria-haspopup="dialog" aria-label="${t.allLayouts}">+${others}</button>` : ''}
  </aside>`;
}

function seatOptions(snapshot: Snapshot): SeatOptions {
  const phase = snapshot.phase;
  if (phase.type !== 'choose_pile' && phase.type !== 'place_card') return {};
  return {
    active: phase.active_player_id,
    finisher: phase.final_turns?.finisher_id,
    held: phase.type === 'place_card' ? phase.card : undefined,
  };
}

/** The line above the title: the round, and the countdown once someone is out. */
function kicker(snapshot: Snapshot, phase: Setup | ChoosePile | PlaceCard, me?: Player): string {
  const final = phase.type === 'setup' ? null : phase.final_turns;
  let countdown = '';
  if (final && phase.type !== 'setup') {
    const turns = t.turnsLeft(final.remaining);
    const text = me?.id === phase.active_player_id ? t.yourFinalTurn
      : me?.id === final.finisher_id ? t.youAreOut(turns)
      : t.isOut(nameOf(snapshot, final.finisher_id), turns);
    countdown = `<span class="last-lap">${text}</span>`;
  }
  return `<div class="kicker">
    <span>${t.round(phase.round)}</span>${countdown}${me ? `<span>${t.yourTotal(cardValue(me.total))}</span>` : ''}
  </div>`;
}

/** `pile-stack` marks where cards leave from and land, for the animations. */
function pileButton(source: Source, face: CellView | null, label: string, enabled: boolean): string {
  const name = source === 'draw' ? t.drawPile : t.discardPile;
  const value = source === 'draw' ? '' : `: ${face === null || face === 'removed' ? t.emptyPile : cellLabel(face)}`;
  return `<button type="button" class="slot ${source}-pile" data-action="${source}" aria-label="${name}${value}" ${enabled ? '' : 'disabled'}>
    <span class="pile-stack ${source === 'draw' && face === null ? 'stack-full' : ''}">${card(face)}</span>
    <span class="slot-label">${label}</span>
  </button>`;
}

/** The center screen: the round, whose turn it is, and the two piles. */
function centerTable(snapshot: Snapshot, phase: Setup | ChoosePile | PlaceCard, enabled: boolean): string {
  const { draw_count: count, discard_top: top } = snapshot.piles!;
  const canPick = enabled && phase.type === 'choose_pile';
  const title = phase.type === 'setup' ? t.revealTwoEach
    : t.turnOf(`<span class="who">${nameOf(snapshot, phase.active_player_id)}</span>`);
  return `<div class="center-table" data-key="play">
    <div class="turn-copy">${kicker(snapshot, phase)}<h1>${title}</h1></div>
    <div class="piles" role="group" aria-label="${t.centerPiles}">
      ${pileButton('draw', count ? null : 'removed', t.drawPile, canPick && count > 0)}
      ${pileButton('discard', top ?? 'removed', t.discardPile, canPick && top !== null)}
    </div>
  </div>`;
}

/** A player's own table: the neighbors, the turn, the card in hand with the piles, and their layout. */
function playerTable(snapshot: Snapshot, phase: Setup | ChoosePile | PlaceCard, me: Player, state: TableState): string {
  const { enabled, discarding, showPiles } = state;
  const layout = me.layout!;
  const top = snapshot.piles!.discard_top;
  let title: string;
  let text = '';
  let canUse: (cell: CellView) => boolean = () => false;
  let hand: CellView = 'removed';
  let handLabel = t.onHand;
  let canPick = false;
  /** The drawn card can go to the discard pile, or come back from it until a card is turned over. */
  let canDiscard = false;
  let placing = false;

  if (phase.type === 'setup') {
    const previous = snapshot.rounds.at(-1);
    if (phase.waiting_for.includes(me.id)) {
      title = t.revealTwo;
      text = previous ? t.startsThisRound(nameOf(snapshot, previous.finisher_id)) : t.highestPairStarts;
      canUse = (cell) => enabled && cell === 'hidden';
    } else {
      title = t.cardsRevealed;
      text = t.waitingFor(listNames(phase.waiting_for.map((id) => nameOf(snapshot, id))));
    }
  } else {
    const name = nameOf(snapshot, phase.active_player_id);
    const ownTurn = phase.active_player_id === me.id;
    title = ownTurn ? t.yourTurn : t.turnOf(`<span class="who">${name}</span>`);
    if (phase.type === 'choose_pile') {
      canPick = enabled && ownTurn && showPiles;
      if (ownTurn) text = showPiles ? t.choosePile : t.choosePileOnCenter;
    } else if (ownTurn) {
      placing = true;
      const drawn = phase.source === 'draw';
      canDiscard = drawn && hiddenCount(layout) > 0;
      canUse = (cell) => enabled && (discarding ? cell === 'hidden' : cell !== 'removed');
      text = discarding ? t.turnOneOver : drawn ? t.swapOrDiscard : t.mustSwap;
      if (!discarding) {
        hand = phase.card;
        handLabel = drawn ? t.youDrew : t.youTook;
      }
    } else {
      hand = phase.card;
      handLabel = phase.source === 'draw' ? t.drew(name) : t.took(name);
    }
  }

  const discardFace = discarding && phase.type === 'place_card' ? phase.card : top ?? 'removed';
  return `<div class="board" data-key="play">
    ${opponents(snapshot, me.id, seatOptions(snapshot))}
    <div class="turn-copy">${kicker(snapshot, phase, me)}<h1>${title}</h1><p>${text}</p></div>
    <div class="tray">
      <div class="slot hand ${placing && !discarding ? 'holding' : ''}"><span class="hand-card">${card(hand)}</span><span class="slot-label">${handLabel}</span></div>
      ${showPiles ? pileButton('draw', snapshot.piles!.draw_count ? null : 'removed', t.drawPile, canPick && snapshot.piles!.draw_count > 0) : '<span class="no-draw"></span>'}
      ${showPiles || canDiscard
        ? pileButton('discard', discardFace, t.discardPile, (canPick && top !== null) || (enabled && canDiscard))
        : ''}
    </div>
    <div class="mine">${grid(me.id, layout, canUse)}</div>
  </div>`;
}

function playing(snapshot: Snapshot, phase: Setup | ChoosePile | PlaceCard, state: TableState): string {
  const me = snapshot.players.find((player) => player.id === viewerId(snapshot));
  return me?.layout ? playerTable(snapshot, phase, me, state) : centerTable(snapshot, phase, state.enabled);
}

function scorePad(snapshot: Snapshot, winners: number[]): string {
  const rounds = snapshot.rounds;
  const players = [...snapshot.players].sort((a, b) => a.total - b.total || a.id - b.id);
  return `<div class="pad-scroll"><table class="score-pad" aria-label="${t.scorePad}">
    <thead><tr><th scope="col">${t.player}</th>${rounds.map((round) => `<th scope="col">${t.roundShort(round.round)}</th>`).join('')}<th scope="col">${t.total}</th></tr></thead>
    <tbody>${players.map((player) => `<tr class="${winners.includes(player.id) ? 'winner' : ''}" data-player="${player.id}">
      <th scope="row">${escape(player.name)}${player.left ? ` <small class="gone">${t.gone}</small>` : ''}</th>
      ${rounds.map((round) => {
        const score = round.scores.find((entry) => entry.player_id === player.id);
        if (!score) return '<td></td>';
        const out = round.finisher_id === player.id ? `<span class="mark" title="${t.endedTheRound}">◆</span>` : '';
        const doubled = score.doubled ? ` <span class="doubled" title="${t.doubled}">×2</span>` : '';
        return `<td>${out}${cardValue(score.score)}${doubled}</td>`;
      }).join('')}
      <td data-total="${player.total}">${cardValue(player.total)}</td>
    </tr>`).join('')}</tbody>
  </table></div>
  ${rounds.length ? `<p class="muted legend">${t.legend('<span class="mark">◆</span>', '<span class="doubled">×2</span>')}</p>` : ''}`;
}

function results(snapshot: Snapshot, phase: RoundOver | Finished, enabled: boolean): string {
  const host = snapshot.you.role === 'player' && snapshot.you.is_host;
  const last = snapshot.rounds.at(-1);
  const meId = viewerId(snapshot);
  let title: string;
  let text = '';
  if (last) {
    const finisher = nameOf(snapshot, last.finisher_id);
    const score = last.scores.find((entry) => entry.player_id === last.finisher_id);
    text = score?.doubled
      ? t.doubledScore(finisher, cardValue(score.card_total))
      : t.endedRound(finisher);
  }
  let winners: number[] = [];
  let button: string;
  if (phase.type === 'finished') {
    winners = phase.winners;
    const names = winners.map((id) => nameOf(snapshot, id));
    title = names.length > 1 ? t.sharedWin : names[0] ? t.wins(names[0]) : t.gameEnded;
    const lowest = names.length > 1 ? t.shareLowest(listNames(names)) : t.lowestWins;
    if (phase.ended_early) {
      const played = snapshot.rounds.length;
      if (!played) title = t.gameEnded;
      text = played ? `${t.hostEnded(played)} ${lowest}` : t.hostEndedBeforeScoring;
    } else {
      const over = snapshot.players.filter((player) => player.total >= 100).map((player) => escape(player.name));
      text += ` ${t.reached100(listNames(over), over.length)} ${lowest}`;
    }
    // Reopening the lobby lets new players join; it is deliberately quieter than a rematch.
    const enough = snapshot.players.filter((player) => !player.left).length >= 2;
    button = host
      ? `<div class="result-actions">
          <button type="button" class="button primary" data-action="rematch" ${enabled && enough ? '' : 'disabled'}>${t.playAgain}</button>
          <button type="button" class="button outline" data-action="back-to-lobby" ${enabled ? '' : 'disabled'}>${t.backToLobby}</button>
        </div>
        ${enough ? '' : `<p class="muted">${t.needTwo}</p>`}`
      : `<p class="muted">${t.hostCanRestart}</p>
        ${meId !== null ? `<div class="result-actions"><button type="button" class="button outline" data-action="leave-lobby">${t.leaveLobby}</button></div>` : ''}`;
  } else {
    title = t.roundScored(phase.round);
    text += ` ${t.startsRound(nameOf(snapshot, phase.next_player_id), phase.round + 1)}`;
    button = host
      ? `<button type="button" class="button primary" data-action="next-round" ${enabled ? '' : 'disabled'}>${t.dealRound(phase.round + 1)}</button>`
      : `<p class="muted">${t.hostDeals}</p>`;
  }
  return `<div class="results" data-key="results">
    <div class="results-body">
      <section class="scores">
        <div class="kicker"><span>${t.round(phase.round)}</span></div>
        <h1>${title}</h1>
        <p>${text}</p>
        ${scorePad(snapshot, winners)}
      </section>
      <section class="final-layouts">
        <h2>${t.finalLayouts}</h2>
        ${seats(snapshot, { finisher: last?.finisher_id })}
      </section>
    </div>
    <div class="result-bar">${button}</div>
  </div>`;
}

/** Every layout at once, for phones that only have room for the two neighbors. */
function seatsDialog(snapshot: Snapshot): string {
  return `<div class="modal-backdrop" data-action="dialog-cancel">
    <div class="modal seats-modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-action="modal">
      <h2 id="dialog-title">${t.allLayouts}</h2>
      ${seats(snapshot, seatOptions(snapshot))}
      <div class="modal-actions">
        <button type="button" class="button primary small" data-action="dialog-cancel">${t.close}</button>
      </div>
    </div>
  </div>`;
}

/** The center pairing link, for a center screen that joins after the game started. */
function pairDialog(session: Session): string {
  const url = centerInvite(session.room, session.pileToken!);
  return `<div class="modal-backdrop" data-action="dialog-cancel">
    <div class="modal pair-modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-text" data-action="modal">
      <h2 id="dialog-title">${t.pairCenterScreen}</h2>
      <p id="dialog-text">${t.pairText}</p>
      <div class="pair-details">
        <canvas class="invite-qr" role="img" aria-label="${t.centerQr}" data-qr="${escape(url)}"></canvas>
        <div>
          <label class="link-field"><span>${t.centerLink}</span><input aria-label="${t.centerLink}" readonly value="${escape(url)}" /></label>
          <div class="link-actions">
            <button type="button" class="button outline small" data-action="copy">${t.copyLink}</button>
            <a class="text-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${t.openCenter}</a>
          </div>
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="button primary small" data-action="dialog-cancel">${t.close}</button>
      </div>
    </div>
  </div>`;
}

function confirmDialog(dialog: NonNullable<Dialog>): string {
  const waiting = dialog.secondsLeft > 0;
  const end = dialog.kind === 'end';
  const label = end ? t.endGame : t.closeLobby;
  // The dialog itself carries a no-op action so that clicks inside it do not reach the backdrop.
  return `<div class="modal-backdrop" data-action="dialog-cancel">
    <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-text" data-action="modal">
      <h2 id="dialog-title">${end ? t.endTitle : t.closeTitle}</h2>
      <p id="dialog-text">${end ? t.endText : t.closeText}</p>
      <div class="modal-actions">
        <button type="button" class="button outline small" data-action="dialog-cancel">${end ? t.keepPlaying : t.cancel}</button>
        <button type="button" class="button primary small danger" data-action="dialog-confirm" ${waiting ? 'disabled' : ''}>${waiting ? `${label} (${dialog.secondsLeft})` : label}</button>
      </div>
    </div>
  </div>`;
}

export function roomView(
  snapshot: Snapshot, session: Session, kind: InviteKind, state: TableState, dialog: Dialog = null,
): string {
  const phase = snapshot.phase;
  const contents = phase.type === 'lobby' ? lobby(snapshot, session, kind, state.enabled)
    : phase.type === 'round_over' || phase.type === 'finished' ? results(snapshot, phase, state.enabled)
    : playing(snapshot, phase, state);

  const popup = !dialog ? ''
    : dialog.kind === 'seats' ? seatsDialog(snapshot)
    : dialog.kind === 'pair' ? (session.pileToken ? pairDialog(session) : '')
    : confirmDialog(dialog);
  return `${contents}${popup}`;
}

export function connectionScreen(status: LinkStatus): string {
  const expired = status === 'expired';
  return `<div class="entrance status-screen"><div class="entrance-copy">
    <h1>${expired ? t.expiredTitle : t.findingTitle}</h1>
    <p>${expired ? t.expiredText : t.findingText}</p>
    ${expired ? `<button class="button primary" type="button" data-action="forget">${t.backToSetup}</button>` : `<div class="role-links"><button class="button primary" type="button" data-action="retry">${t.retry}</button><button class="text-link" type="button" data-action="leave">${t.backToSetup}</button></div>`}
  </div>${cardArt()}</div>`;
}
