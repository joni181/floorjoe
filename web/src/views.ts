import type {
  CellView, Finished, Layout, LinkStatus, Player, Role, RoundOver, Session, Snapshot,
} from './api';
import { lang, listNames, t } from './i18n';

export type EntryMode = 'host' | 'join';
export type InviteKind = 'players' | 'center';
export type Draft = { name: string; room: string; pairing: string };
/** What tapping a card does after drawing from the draw pile. */
export type PlaceMode = 'exchange' | 'reject';
/** A confirmation popup: ending the game or closing the lobby, with the seconds left before it can be confirmed. */
export type Dialog = { kind: 'end' | 'close' | 'pair'; secondsLeft: number } | null;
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

function gameMenu(open: boolean, canEnd: boolean, canPair: boolean): string {
  return `<div class="dropdown">
    <button type="button" class="dropdown-toggle menu-toggle" data-action="menu" aria-haspopup="menu" aria-expanded="${open}" aria-label="${t.menu}"><span class="burger" aria-hidden="true"><i></i><i></i><i></i></span></button>
    ${open ? `<div class="dropdown-scrim" data-action="menu-dismiss"></div><div class="dropdown-panel" role="menu">
      <div role="group" aria-label="${t.language}">${LANGUAGES.map((option) =>
        `<button type="button" role="menuitemradio" aria-checked="${option.code === lang}" data-action="lang" data-lang="${option.code}" lang="${option.code}">${option.flag}<span>${option.name}</span></button>`).join('')}</div>
      <hr>
      ${canPair ? `<button type="button" role="menuitem" aria-haspopup="dialog" data-action="pair-open">${t.pairCenterScreen}</button>` : ''}
      ${canEnd ? `<button type="button" role="menuitem" aria-haspopup="dialog" data-action="end-open">${t.endGame}</button>` : ''}
      <button type="button" role="menuitem" data-action="leave">${t.leaveDevice}</button>
    </div>` : ''}
  </div>`;
}

export function header(state: HeaderState): string {
  const { role, room, inGame, menu, canEnd, canPair } = state;
  return `<div class="top-inner">
    <a class="wordmark" href="/" aria-label="${t.home}"><span class="brand-mark" aria-hidden="true"></span>Floorjoe</a>
    <div class="top-meta">
      ${inGame ? gameMenu(menu === 'main', canEnd, canPair) : `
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

function roster(snapshot: Snapshot, active?: number): string {
  const viewer = snapshot.you;
  return `<ol class="roster" aria-label="${t.players}">${snapshot.players.map((player, index) => {
    const own = viewer.role === 'player' && viewer.player_id === player.id;
    return `<li class="${player.id === active ? 'current' : ''}" ${player.id === active ? 'aria-current="true"' : ''}>
      <span class="seat-number">${index + 1}</span><b>${escape(player.name)}</b>${own ? ` <small>${t.you}</small>` : ''}
    </li>`;
  }).join('')}</ol>`;
}

function invites(session: Session, kind: InviteKind): string {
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
        <p>${isCenter ? t.centerScan : t.playerScan}</p>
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
      ${roster(snapshot)}
      <div class="lobby-actions">
        ${host ? `<button class="button primary" data-action="start" ${!enabled || snapshot.players.length < 2 ? 'disabled' : ''}>${t.startGame}</button>` : ''}
        <button type="button" class="button outline" ${host ? 'aria-haspopup="dialog" data-action="close-lobby"' : 'data-action="leave-lobby"'}>${host ? t.closeLobby : t.leaveLobby}</button>
      </div>
      ${host && snapshot.players.length < 2 ? `<p class="muted">${t.needTwo}</p>` : ''}
    </section>
    ${host ? invites(session, kind) : `<div class="lobby-art">${cardArt()}</div>`}
  </div>`;
}

function nameOf(snapshot: Snapshot, id: number): string {
  return escape(snapshot.players.find((player) => player.id === id)?.name ?? t.playerN(id + 1));
}

function hiddenCount(layout: Layout): number {
  return layout.flat().filter((cell) => cell === 'hidden').length;
}

function visibleSum(layout: Layout): number {
  return layout.flat().reduce<number>((sum, cell) => typeof cell === 'number' ? sum + cell : sum, 0);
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

/** Everyone's public layout, with cumulative totals. */
function seats(snapshot: Snapshot, options: { active?: number; finisher?: number; held?: number; skipOwn?: boolean } = {}): string {
  const own = viewerId(snapshot);
  const shown = snapshot.players.filter((player) => !(options.skipOwn && player.id === own));
  if (!shown.length) return '';
  return `<ol class="seats" aria-label="${t.players}">${shown.map((player) => {
    const current = player.id === options.active;
    const layout = player.layout ?? [];
    const held = current && options.held !== undefined
      ? `<span class="held-card ${rankClass(options.held)}" role="img" aria-label="${t.holding(cardValue(options.held))}" title="${t.holding(cardValue(options.held))}">${cardValue(options.held)}</span>`
      : '';
    return `<li class="seat ${current ? 'current' : ''} ${player.left ? 'gone' : ''}" data-player="${player.id}" ${current ? 'aria-current="true"' : ''}>
      <div class="seat-head">
        <span class="seat-number">${player.id + 1}</span>
        <b>${escape(player.name)}</b>${player.id === own ? ` <small>${t.you}</small>` : ''}
        ${player.id === options.finisher ? `<span class="tag">${t.out}</span>` : ''}
        <span class="seat-total">${cardValue(player.total)}<small> ${t.points}</small></span>
      </div>
      ${miniGrid(player)}
      <div class="seat-meta"><small>${player.left ? `<b>${t.gone}</b> · ` : ''}${t.layoutMeta(hiddenCount(layout), cardValue(visibleSum(layout)))}</small>${held}</div>
    </li>`;
  }).join('')}</ol>`;
}

function pileStatus(snapshot: Snapshot): string {
  if (!snapshot.piles) return '';
  const { draw_count: count, discard_top: top } = snapshot.piles;
  return `<p class="pile-status"><span data-pile="draw">${t.drawPileCount(count)}</span> · <span data-pile="discard">${t.discard}: ${top === null ? t.empty : `<b>${cardValue(top)}</b>`}</span></p>`;
}

/** The line above the title: the round, or the final-turn countdown once someone is out. */
function kicker(snapshot: Snapshot, round: number, phase?: { active_player_id: number; final_turns: { finisher_id: number; remaining: number } | null }): string {
  const final = phase?.final_turns;
  if (!phase || !final) return `<span class="lap">${t.round(round)}</span>`;
  const me = viewerId(snapshot);
  const turns = t.turnsLeft(final.remaining);
  const text = me === final.finisher_id ? t.youAreOut(turns)
    : me === phase.active_player_id ? t.yourFinalTurn
    : t.isOut(nameOf(snapshot, final.finisher_id), turns);
  return `<span class="lap last-lap"><b>${t.lastLap}</b> ${text}</span>`;
}

/** The held card, or what the table is waiting for. It keeps the same size in every phase. */
function hand(snapshot: Snapshot, mode: PlaceMode): string {
  const phase = snapshot.phase;
  const meId = viewerId(snapshot);
  const me = snapshot.players.find((player) => player.id === meId);
  let held = card('removed');
  let label = '';
  let detail = '';
  let state = '';
  if (phase.type === 'setup') {
    const revealed = 12 - hiddenCount(me?.layout ?? []);
    label = meId !== null && phase.waiting_for.includes(meId) ? t.setup : t.ready;
    detail = `<small>${t.revealedOf(revealed)}</small>`;
  } else if (phase.type === 'place_card' && meId === phase.active_player_id && snapshot.pending_card !== null) {
    const fromDraw = phase.source === 'draw';
    held = card(snapshot.pending_card);
    state = 'holding';
    label = fromDraw ? t.youDrew : t.youTook;
    detail = fromDraw ? `<div class="switcher mode-switch" role="group" aria-label="${t.drawnCardChoice}">
        <button type="button" data-action="mode-exchange" aria-pressed="${mode === 'exchange'}">${t.swapIn}</button>
        <button type="button" data-action="mode-reject" aria-pressed="${mode === 'reject'}">${t.discardIt}</button>
      </div>` : `<small>${t.mustSwap}</small>`;
  } else if (phase.type === 'choose_pile' && meId === phase.active_player_id) {
    const top = snapshot.piles?.discard_top;
    held = card(null);
    state = 'waiting';
    label = t.yourPick;
    detail = `<small>${t.pickHint(top === null || top === undefined ? null : cardValue(top))}</small>`;
  } else if (phase.type === 'choose_pile') {
    label = t.isUp(`<span class="who">${nameOf(snapshot, phase.active_player_id)}</span>`);
    detail = `<small>${t.waitingForPile}</small>`;
  } else if (phase.type === 'place_card') {
    const name = `<span class="who">${nameOf(snapshot, phase.active_player_id)}</span>`;
    held = card(phase.card);
    label = phase.source === 'draw' ? t.drew(name) : t.took(name);
    detail = `<small>${t.pickingSpot}</small>`;
  }
  return `<div class="hand ${state}">
    <span class="hand-card">${held}</span>
    <div class="hand-copy"><b>${label}</b>${detail}</div>
  </div>`;
}

function playing(snapshot: Snapshot, enabled: boolean, mode: PlaceMode): string {
  const phase = snapshot.phase;
  if (phase.type !== 'setup' && phase.type !== 'choose_pile' && phase.type !== 'place_card') return '';
  const meId = viewerId(snapshot);
  const me = snapshot.players.find((player) => player.id === meId);
  const center = snapshot.you.role === 'pile';
  let title: string;
  let text: string;
  let active: number | undefined;
  let canUse: (cell: CellView) => boolean = () => false;

  if (phase.type === 'setup') {
    const waiting = phase.waiting_for.map((id) => nameOf(snapshot, id));
    const mine = meId !== null && phase.waiting_for.includes(meId);
    const previous = snapshot.rounds.at(-1);
    const starts = previous ? t.startsThisRound(nameOf(snapshot, previous.finisher_id)) : t.highestPairStarts;
    if (me?.layout && mine) {
      title = t.revealTwo;
      text = '';
      canUse = (cell) => enabled && cell === 'hidden';
    } else {
      title = center ? t.revealTwoEach : t.cardsRevealed;
      text = `${t.waitingFor(listNames(waiting))} ${starts}`;
    }
  } else {
    active = phase.active_player_id;
    const name = nameOf(snapshot, active);
    const ownTurn = meId === active;
    title = ownTurn ? t.yourTurn : t.turnOf(`<span class="who">${name}</span>`);
    if (phase.type === 'choose_pile') {
      text = ownTurn ? t.choosePile : center ? t.choosePileFor(name) : t.isChoosing(name);
    } else if (ownTurn) {
      const rejecting = phase.source === 'draw' && mode === 'reject';
      text = rejecting ? t.rejectHint : t.exchangeHint;
      canUse = (cell) => enabled && (rejecting ? cell === 'hidden' : cell !== 'removed');
    } else {
      text = phase.source === 'discard'
        ? t.tookFromDiscard(name, cardValue(phase.card))
        : t.drewCard(name, phase.card, cardValue(phase.card));
    }
  }

  const intro = `<div class="turn-copy">
    ${kicker(snapshot, phase.round, phase.type === 'setup' ? undefined : phase)}
    <h1>${title}</h1>
    <p>${text}</p>
  </div>`;
  const finisher = phase.type === 'setup' ? undefined : phase.final_turns?.finisher_id;
  const heldCard = phase.type === 'place_card' ? phase.card : undefined;

  if (center && snapshot.piles) {
    const { draw_count: count, discard_top: discard } = snapshot.piles;
    const canDraw = enabled && phase.type === 'choose_pile';
    return `<div class="table center-table" data-key="play">
      ${intro}
      <div class="piles" aria-label="${t.centerPiles}">
        <button type="button" class="pile-choice draw-pile" data-action="draw" ${canDraw && count ? '' : 'disabled'}>
          <span class="pile-stack ${count ? 'stack-full' : ''}">${count ? card(null) : card('removed')}</span>
          <strong>${t.drawPile}</strong><small>${t.cardsLeft(count)}</small>
        </button>
        <button type="button" class="pile-choice discard-pile" data-action="discard" ${canDraw && discard !== null ? '' : 'disabled'}>
          <span class="pile-stack">${card(discard ?? 'removed')}</span>
          <strong>${t.discardPile}</strong><small>${discard === null ? t.emptyPile : t.topCard(cardValue(discard))}</small>
        </button>
      </div>
      ${seats(snapshot, { active, finisher, held: heldCard })}
    </div>`;
  }

  return `<div class="table player-table" data-key="play">
    ${intro}
    ${hand(snapshot, mode)}
    ${me?.layout ? grid(me.id, me.layout, canUse) : ''}
    ${me ? `<p class="own-meta"><span>${t.pointsSoFar(cardValue(me.total))}</span><span>${t.layoutMeta(hiddenCount(me.layout ?? []), cardValue(visibleSum(me.layout ?? [])))}</span></p>` : ''}
    ${pileStatus(snapshot)}
    ${seats(snapshot, { active, finisher, held: heldCard, skipOwn: true })}
  </div>`;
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
  const me = snapshot.players.find((player) => player.id === meId);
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
  return `<div class="table results ${me?.layout ? 'with-grid' : ''}" data-key="results">
    <section class="scores">
      <span class="lap">${t.round(phase.round)}</span>
      <h1>${title}</h1>
      <p>${text}</p>
      ${scorePad(snapshot, winners)}
      ${button}
    </section>
    ${me?.layout ? `<section class="final-grid"><h2>${t.yourLayout}</h2>${grid(me.id, me.layout, () => false)}</section>` : ''}
  </div>
  <section class="table results-seats" data-key="results-seats">
    <h2>${t.finalLayouts}</h2>
    ${seats(snapshot, { finisher: last?.finisher_id })}
  </section>`;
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
  snapshot: Snapshot, session: Session, kind: InviteKind, enabled: boolean, mode: PlaceMode, dialog: Dialog = null,
): string {
  const phase = snapshot.phase;
  const contents = phase.type === 'lobby' ? lobby(snapshot, session, kind, enabled)
    : phase.type === 'round_over' || phase.type === 'finished' ? results(snapshot, phase, enabled)
    : playing(snapshot, enabled, mode);

  const popup = !dialog ? ''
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
