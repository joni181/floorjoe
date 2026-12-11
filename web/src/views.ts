import type {
  CellView, Finished, Layout, LinkStatus, PlaceCard, Player, Role, RoundOver, Session, Snapshot,
} from './api';

export type EntryMode = 'host' | 'join';
export type InviteKind = 'players' | 'center';
export type Draft = { name: string; room: string; pairing: string };
/** What tapping a card does after drawing from the draw pile. */
export type PlaceMode = 'exchange' | 'reject';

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

export function header(role: Role | null, room: string | undefined, status: LinkStatus): string {
  const connections: Record<LinkStatus, string> = {
    connecting: 'Connecting', live: 'Connected', reconnecting: 'Reconnecting', expired: 'Seat expired',
  };
  return `<div class="top-inner">
    <a class="wordmark" href="/" aria-label="Floorjoe home"><span class="brand-mark" aria-hidden="true"></span>Floorjoe</a>
    <div class="top-meta">
      ${room ? `<span class="room-label">Room <b>${escape(room)}</b></span>` : ''}
      ${room ? `<span class="connection ${status === 'live' ? 'is-live' : ''}"><span class="light" aria-hidden="true"></span>${connections[status]}</span>` : ''}
      ${!room && role ? `<a class="top-link" href="/">Switch screen</a>` : ''}
    </div>
  </div>`;
}

/** Card values use a true minus sign so negative cards read clearly. */
export function cardValue(value: number): string {
  return value < 0 ? `−${-value}` : String(value);
}

function rankClass(value: number): string {
  return value < 0 ? 'rank-minus' : value <= 4 ? 'rank-low' : value <= 8 ? 'rank-mid' : 'rank-high';
}

function card(value: CellView | null, extra = ''): string {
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

function rules(): string {
  return `<details class="rules">
    <summary>How to play</summary>
    <ol>
      <li>Put the center screen in the middle. Each player opens their own seat and gets twelve face-down cards in four columns of three. Turn over any two to begin.</li>
      <li>On your turn, choose a pile on the center screen. Swap a discard into your layout. Swap a drawn card into your layout, or discard it and turn over one of your face-down cards.</li>
      <li>Three equal face-up cards in a column are removed, even when they are low.</li>
      <li>Turning over your last card ends the round. Everyone else plays one more turn. If your score is positive and another player has the same or less, your round score is doubled.</li>
      <li>Once someone reaches 100 points, the lowest total wins.</li>
    </ol>
  </details>`;
}

export function landing(): string {
  return `<div class="entrance landing">
    <div class="entrance-copy">
      <h1>Take a seat.</h1>
      <p>One layout per player. Two piles in the middle. Lowest total wins.</p>
      <div class="role-links">
        <a class="button primary" href="/player">Player screen</a>
        <a class="button outline" href="/pile">Center screen</a>
      </div>
      ${rules()}
    </div>
    ${cardArt()}
  </div>`;
}

export function playerEntry(mode: EntryMode, draft: Draft, busy: boolean): string {
  return `<div class="entrance entry">
    <div class="entrance-copy">
      <h1>Your seat.</h1>
      <div class="switcher" aria-label="Table setup">
        <button type="button" data-action="mode-host" aria-pressed="${mode === 'host'}">Host a table</button>
        <button type="button" data-action="mode-join" aria-pressed="${mode === 'join'}">Join a table</button>
      </div>
      <form class="entry-form" data-form="${mode}">
        <label>Your name<input name="name" autocomplete="nickname" maxlength="32" required placeholder="Sam" value="${escape(draft.name)}" /></label>
        ${mode === 'join' ? `<label>Room code<input name="room" autocapitalize="characters" spellcheck="false" class="code-input" maxlength="6" minlength="6" required placeholder="ABC234" value="${escape(draft.room)}" /></label>` : ''}
        <button class="button primary" ${busy ? 'disabled' : ''}>${busy ? 'Connecting…' : mode === 'host' ? 'Create room' : 'Join room'}</button>
      </form>
    </div>
    ${cardArt()}
  </div>`;
}

export function pileEntry(draft: Draft, busy: boolean): string {
  return `<div class="entrance entry">
    <div class="entrance-copy">
      <h1>Center screen.</h1>
      <p>Ask the host to show the center QR code or send you the private link.</p>
      <form class="entry-form" data-form="pair">
        <label>Pairing link<input name="pairing" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" required placeholder="Paste the host’s link" value="${escape(draft.pairing)}" /></label>
        <button class="button primary" ${busy ? 'disabled' : ''}>Pair this screen</button>
      </form>
    </div>
    ${cardArt()}
  </div>`;
}

function roster(snapshot: Snapshot, active?: number): string {
  const viewer = snapshot.you;
  return `<ol class="roster" aria-label="Players">${snapshot.players.map((player, index) => {
    const own = viewer.role === 'player' && viewer.player_id === player.id;
    return `<li class="${player.id === active ? 'current' : ''}" ${player.id === active ? 'aria-current="true"' : ''}>
      <span class="seat-number">${index + 1}</span><b>${escape(player.name)}</b>${own ? ' <small>You</small>' : ''}
    </li>`;
  }).join('')}</ol>`;
}

function invites(session: Session, kind: InviteKind): string {
  const isCenter = kind === 'center' && session.pileToken;
  const url = isCenter ? centerInvite(session.room, session.pileToken!) : playerInvite(session.room);
  return `<section class="invites" aria-label="Room links">
    <div class="switcher invite-switch" aria-label="Device to invite">
      <button type="button" data-action="invite-players" aria-pressed="${!isCenter}">Invite players</button>
      ${session.pileToken ? `<button type="button" data-action="invite-center" aria-pressed="${Boolean(isCenter)}">Pair center</button>` : ''}
    </div>
    <div class="invite-details">
      <canvas class="invite-qr" role="img" aria-label="${isCenter ? 'Center pairing QR code' : 'Player join QR code'}" data-qr="${escape(url)}"></canvas>
      <div>
        <p>${isCenter ? 'Scan on the device in the middle of the table.' : 'Scan on each player’s device or enter this room code.'}</p>
        ${isCenter ? '' : `<strong class="invite-code">${escape(session.room)}</strong>`}
        <label class="link-field"><span>${isCenter ? 'Private center link' : 'Player link'}</span><input aria-label="${isCenter ? 'Private center link' : 'Player link'}" readonly value="${escape(url)}" /></label>
        <div class="link-actions">
          <button type="button" class="button outline small" data-action="copy">Copy link</button>
          ${isCenter ? `<a class="text-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">Open center</a>` : ''}
        </div>
      </div>
    </div>
  </section>`;
}

function lobby(snapshot: Snapshot, session: Session, kind: InviteKind, enabled: boolean): string {
  const host = snapshot.you.role === 'player' && snapshot.you.is_host;
  const center = snapshot.you.role === 'pile';
  return `<div class="table lobby">
    <section class="lobby-main">
      <h1>${center ? 'Center screen.' : 'The table is open.'}</h1>
      <p>${center ? 'Paired. Keep this screen in the middle of the table.' : host ? 'Invite your players and pair the center screen.' : 'Wait for the host to start the game.'}</p>
      <h2 class="roster-title">At the table <span>${snapshot.players.length} / 8</span></h2>
      ${roster(snapshot)}
      ${host ? `<button class="button primary" data-action="start" ${!enabled || snapshot.players.length < 2 ? 'disabled' : ''}>Start game</button>
        ${snapshot.players.length < 2 ? '<p class="muted">At least two players are needed.</p>' : ''}` : ''}
    </section>
    ${host ? invites(session, kind) : `<div class="lobby-art">${cardArt()}</div>`}
  </div>`;
}

function nameOf(snapshot: Snapshot, id: number): string {
  return escape(snapshot.players.find((player) => player.id === id)?.name ?? `Player ${id + 1}`);
}

function listNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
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
  return value === 'hidden' ? 'face-down card' : value === 'removed' ? 'removed' : cardValue(value);
}

function grid(layout: Layout, enabled: (cell: CellView) => boolean): string {
  return `<div class="grid" role="group" aria-label="Your layout">${layout.map((row, r) => row.map((value, c) =>
    `<button type="button" class="cell" aria-label="Row ${r + 1}, column ${c + 1}: ${cellLabel(value)}" data-action="cell" data-row="${r}" data-column="${c}" ${enabled(value) ? '' : 'disabled'}>${card(value)}</button>`,
  ).join('')).join('')}</div>`;
}

function miniGrid(player: Player): string {
  const layout = player.layout ?? [];
  return `<div class="mini-grid" role="img" aria-label="${escape(player.name)}’s layout: ${escape(layout.map((row) => row.map(cellLabel).join(', ')).join('; '))}">${
    layout.flat().map((value) => {
      if (value === 'removed') return '<span class="mini mini-removed"></span>';
      if (value === 'hidden') return '<span class="mini mini-hidden"></span>';
      return `<span class="mini ${rankClass(value)}">${cardValue(value)}</span>`;
    }).join('')
  }</div>`;
}

/** Everyone's public layout, with cumulative totals. */
function seats(snapshot: Snapshot, options: { active?: number; finisher?: number; skipOwn?: boolean } = {}): string {
  const own = viewerId(snapshot);
  const shown = snapshot.players.filter((player) => !(options.skipOwn && player.id === own));
  if (!shown.length) return '';
  return `<ol class="seats" aria-label="Players">${shown.map((player) => {
    const current = player.id === options.active;
    const layout = player.layout ?? [];
    return `<li class="seat ${current ? 'current' : ''}" ${current ? 'aria-current="true"' : ''}>
      <div class="seat-head">
        <span class="seat-number">${player.id + 1}</span>
        <b>${escape(player.name)}</b>${player.id === own ? ' <small>You</small>' : ''}
        ${player.id === options.finisher ? '<span class="tag">Out</span>' : ''}
        <span class="seat-total">${cardValue(player.total)}<small> pts</small></span>
      </div>
      ${miniGrid(player)}
      <small class="seat-meta">${hiddenCount(layout)} hidden · showing ${cardValue(visibleSum(layout))}</small>
    </li>`;
  }).join('')}</ol>`;
}

function pileStatus(snapshot: Snapshot): string {
  if (!snapshot.piles) return '';
  const { draw_count: count, discard_top: top } = snapshot.piles;
  return `<p class="pile-status">Draw pile: ${count} ${count === 1 ? 'card' : 'cards'} · Discard: ${top === null ? 'empty' : `<b>${cardValue(top)}</b>`}</p>`;
}

function finalBanner(snapshot: Snapshot, phase: { active_player_id: number; final_turns: { finisher_id: number; remaining: number } | null }): string {
  const final = phase.final_turns;
  if (!final) return '';
  const me = viewerId(snapshot);
  const finisher = nameOf(snapshot, final.finisher_id);
  const turns = `${final.remaining} final ${final.remaining === 1 ? 'turn' : 'turns'} left`;
  const text = me === final.finisher_id ? `You turned over your last card. ${turns}.`
    : me === phase.active_player_id ? `${finisher} turned over their last card. This is your final turn.`
    : `${finisher} turned over their last card. ${turns}.`;
  return `<p class="final-banner"><b>Last lap</b> ${text}</p>`;
}

function hand(phase: PlaceCard, pending: number, mode: PlaceMode): string {
  const fromDraw = phase.source === 'draw';
  return `<div class="hand">
    <span class="hand-card">${card(pending)}</span>
    <div class="hand-copy">
      <b>${fromDraw ? 'You drew' : 'From the discard pile'}</b>
      ${fromDraw ? `<div class="switcher mode-switch" role="group" aria-label="What to do with the drawn card">
        <button type="button" data-action="mode-exchange" aria-pressed="${mode === 'exchange'}">Swap it in</button>
        <button type="button" data-action="mode-reject" aria-pressed="${mode === 'reject'}">Discard it</button>
      </div>` : '<small>A card from the discard pile must be swapped in.</small>'}
    </div>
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
  let banner = '';
  let active: number | undefined;
  let canUse: (cell: CellView) => boolean = () => false;

  if (phase.type === 'setup') {
    const waiting = phase.waiting_for.map((id) => nameOf(snapshot, id));
    const mine = meId !== null && phase.waiting_for.includes(meId);
    const previous = snapshot.rounds.at(-1);
    const starts = previous ? `${nameOf(snapshot, previous.finisher_id)} starts this round.` : 'The highest pair starts.';
    if (me?.layout && mine) {
      const left = 2 - (12 - hiddenCount(me.layout));
      title = 'Reveal two cards.';
      text = `Tap ${left === 1 ? 'one more face-down card' : 'two face-down cards'} to turn ${left === 1 ? 'it' : 'them'} over. ${starts}`;
      canUse = (cell) => enabled && cell === 'hidden';
    } else {
      title = center ? 'Reveal two cards each.' : 'Cards revealed.';
      text = `Waiting for ${listNames(waiting)}. ${starts}`;
    }
  } else {
    active = phase.active_player_id;
    const name = nameOf(snapshot, active);
    const ownTurn = meId === active;
    title = ownTurn ? 'Your turn.' : `${name}’s turn.`;
    banner = finalBanner(snapshot, phase);
    if (phase.type === 'choose_pile') {
      text = ownTurn ? 'Choose a pile on the center screen.' : center ? `Choose a pile for ${name}.` : `${name} is choosing a pile.`;
    } else if (ownTurn) {
      const rejecting = phase.source === 'draw' && mode === 'reject';
      text = rejecting
        ? 'Tap a face-down card to turn it over. The drawn card goes on the discard pile.'
        : 'Tap any card in your layout to replace it. Face-down cards are swapped unseen.';
      canUse = (cell) => enabled && (rejecting ? cell === 'hidden' : cell !== 'removed');
    } else {
      text = phase.source === 'discard' && phase.taken_card !== null
        ? `${name} took the ${cardValue(phase.taken_card)} from the discard pile.`
        : `${name} drew a card.`;
    }
  }

  const intro = `<div class="turn-copy"><span class="lap">Round ${phase.round}</span><h1>${title}</h1><p>${text}</p>${banner}</div>`;
  const finisher = phase.type === 'setup' ? undefined : phase.final_turns?.finisher_id;

  if (center && snapshot.piles) {
    const { draw_count: count, discard_top: discard } = snapshot.piles;
    const canDraw = enabled && phase.type === 'choose_pile';
    return `<div class="table center-table">
      ${intro}
      <div class="piles" aria-label="Center piles">
        <button type="button" class="pile-choice draw-pile" data-action="draw" ${canDraw && count ? '' : 'disabled'}>
          <span class="pile-stack ${count ? 'stack-full' : ''}">${count ? card(null) : card('removed')}</span>
          <strong>Draw pile</strong><small>${count} ${count === 1 ? 'card' : 'cards'} left</small>
        </button>
        <button type="button" class="pile-choice discard-pile" data-action="discard" ${canDraw && discard !== null ? '' : 'disabled'}>
          <span class="pile-stack">${card(discard ?? 'removed')}</span>
          <strong>Discard pile</strong><small>${discard === null ? 'Empty' : `Top card: ${cardValue(discard)}`}</small>
        </button>
      </div>
      ${seats(snapshot, { active, finisher })}
    </div>`;
  }

  const ownPlace = phase.type === 'place_card' && meId === phase.active_player_id && snapshot.pending_card !== null;
  return `<div class="table player-table">
    ${intro}
    ${ownPlace ? hand(phase, snapshot.pending_card!, mode) : ''}
    ${me?.layout ? grid(me.layout, canUse) : ''}
    ${me ? `<p class="own-meta"><span>${cardValue(me.total)} points so far</span><span>${hiddenCount(me.layout ?? [])} hidden · showing ${cardValue(visibleSum(me.layout ?? []))}</span></p>` : ''}
    ${pileStatus(snapshot)}
    ${seats(snapshot, { active, finisher, skipOwn: true })}
  </div>`;
}

function scorePad(snapshot: Snapshot, winners: number[]): string {
  const rounds = snapshot.rounds;
  const players = [...snapshot.players].sort((a, b) => a.total - b.total || a.id - b.id);
  return `<div class="pad-scroll"><table class="score-pad" aria-label="Score pad">
    <thead><tr><th scope="col">Player</th>${rounds.map((round) => `<th scope="col">R${round.round}</th>`).join('')}<th scope="col">Total</th></tr></thead>
    <tbody>${players.map((player) => `<tr class="${winners.includes(player.id) ? 'winner' : ''}">
      <th scope="row">${escape(player.name)}</th>
      ${rounds.map((round) => {
        const score = round.scores.find((entry) => entry.player_id === player.id);
        if (!score) return '<td></td>';
        const out = round.finisher_id === player.id ? '<span class="mark" title="Ended the round">◆</span>' : '';
        const doubled = score.doubled ? ' <span class="doubled" title="Doubled">×2</span>' : '';
        return `<td>${out}${cardValue(score.score)}${doubled}</td>`;
      }).join('')}
      <td>${cardValue(player.total)}</td>
    </tr>`).join('')}</tbody>
  </table></div>
  <p class="muted legend"><span class="mark">◆</span> ended the round · <span class="doubled">×2</span> finisher’s score doubled</p>`;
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
      ? `${finisher} ended the round without the lowest score, so their ${cardValue(score.card_total)} counts double.`
      : `${finisher} ended the round.`;
  }
  let winners: number[] = [];
  let button: string;
  if (phase.type === 'finished') {
    winners = phase.winners;
    const names = winners.map((id) => nameOf(snapshot, id));
    title = names.length > 1 ? 'Shared win.' : `${names[0] ?? 'Game'} wins.`;
    const over = snapshot.players.filter((player) => player.total >= 100).map((player) => escape(player.name));
    text += ` ${listNames(over)} reached 100. ${names.length > 1 ? `${listNames(names)} share the lowest total.` : 'Lowest total wins.'}`;
    button = host
      ? `<button type="button" class="button primary" data-action="rematch" ${enabled ? '' : 'disabled'}>Play again</button>`
      : '<p class="muted">The host can start another game.</p>';
  } else {
    title = `Round ${phase.round} scored.`;
    text += ` ${nameOf(snapshot, phase.next_player_id)} starts round ${phase.round + 1}.`;
    button = host
      ? `<button type="button" class="button primary" data-action="next-round" ${enabled ? '' : 'disabled'}>Deal round ${phase.round + 1}</button>`
      : '<p class="muted">The host deals the next round.</p>';
  }
  return `<div class="table results ${me?.layout ? 'with-grid' : ''}">
    <section class="scores">
      <span class="lap">Round ${phase.round}</span>
      <h1>${title}</h1>
      <p>${text}</p>
      ${scorePad(snapshot, winners)}
      ${button}
    </section>
    ${me?.layout ? `<section class="final-grid"><h2>Your layout</h2>${grid(me.layout, () => false)}</section>` : ''}
  </div>
  <section class="table results-seats">
    <h2>Final layouts</h2>
    ${seats(snapshot, { finisher: last?.finisher_id })}
  </section>`;
}

export function roomView(
  snapshot: Snapshot, session: Session, kind: InviteKind, enabled: boolean, roomLinks: boolean, mode: PlaceMode,
): string {
  const phase = snapshot.phase;
  const contents = phase.type === 'lobby' ? lobby(snapshot, session, kind, enabled)
    : phase.type === 'round_over' || phase.type === 'finished' ? results(snapshot, phase, enabled)
    : playing(snapshot, enabled, mode);

  const hostLinks = snapshot.you.role === 'player' && snapshot.you.is_host && phase.type !== 'lobby';
  return `${contents}
    <footer class="table-footer">
      ${hostLinks ? `<button type="button" class="text-link" aria-expanded="${roomLinks}" data-action="room-links">Room links</button>` : ''}
      <button type="button" class="text-link" data-action="leave">Leave this device</button>
    </footer>
    ${hostLinks && roomLinks ? `<div class="extra-invites">${invites(session, kind)}</div>` : ''}`;
}

export function connectionScreen(status: LinkStatus): string {
  const expired = status === 'expired';
  return `<div class="entrance status-screen"><div class="entrance-copy">
    <h1>${expired ? 'This seat has expired.' : 'Finding your table.'}</h1>
    <p>${expired ? 'Open a fresh room or use a new invite from the host.' : 'Connect this device to the same network as the table.'}</p>
    ${expired ? '<button class="button primary" type="button" data-action="forget">Back to setup</button>' : '<div class="role-links"><button class="button primary" type="button" data-action="retry">Retry connection</button><button class="text-link" type="button" data-action="leave">Back to setup</button></div>'}
  </div>${cardArt()}</div>`;
}
