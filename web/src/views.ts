import type { Finished, LinkStatus, Role, Session, Snapshot } from './api';

export type EntryMode = 'host' | 'join';
export type InviteKind = 'players' | 'center';
export type Draft = { name: string; room: string; pairing: string };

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

function card(value: number | null, extra = ''): string {
  if (value === null) return `<span class="card card-back ${extra}" aria-hidden="true"><i></i></span>`;
  const rank = value <= 3 ? 'low' : value <= 7 ? 'mid' : 'high';
  return `<span class="card card-face rank-${rank} ${extra}" aria-hidden="true">
    <small>${value}</small><strong>${value}</strong><small>${value}</small>
  </span>`;
}

function cardArt(): string {
  return `<div class="card-art" aria-hidden="true">${card(null, 'art-back')}${card(7, 'art-seven')}${card(3, 'art-three')}</div>`;
}

function rules(): string {
  return `<details class="rules">
    <summary>How to play</summary>
    <ol>
      <li>Put the center screen in the middle. Each player opens their own seat.</li>
      <li>On your turn, choose a pile on the center screen. Place the card in a hidden spot on your grid.</li>
      <li>After six turns each, add all twelve cards. Take 10 points off for each row that strictly increases from left to right. Lowest score wins.</li>
    </ol>
  </details>`;
}

export function landing(): string {
  return `<div class="entrance landing">
    <div class="entrance-copy">
      <h1>Take a seat.</h1>
      <p>One grid per player. Two piles in the middle.</p>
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

function scoreboard(snapshot: Snapshot, phase: Finished, enabled: boolean): string {
  const host = snapshot.you.role === 'player' && snapshot.you.is_host;
  const name = (id: number) => escape(snapshot.players.find((player) => player.id === id)?.name ?? `Player ${id + 1}`);
  const winners = phase.winners.map(name);
  return `<section class="scores">
    <h1>${winners.length > 1 ? 'Shared win.' : `${winners[0] ?? 'Game'} wins.`}</h1>
    ${winners.length > 1 ? `<p>${winners.join(', ')} finish on the same score.</p>` : '<p>Lowest score at the table.</p>'}
    <table aria-label="Final scores">
      <thead><tr><th scope="col">Player</th><th scope="col">Cards</th><th scope="col">Row bonus</th><th scope="col">Total</th></tr></thead>
      <tbody>${[...phase.scores].sort((a, b) => a.total - b.total).map((score) =>
    `<tr class="${phase.winners.includes(score.player_id) ? 'winner' : ''}">
      <th scope="row">${name(score.player_id)}</th><td>${score.card_total}</td><td>${score.ascending_rows ? `−${10 * score.ascending_rows}` : '0'}</td><td>${score.total}</td>
    </tr>`).join('')}</tbody>
    </table>
    ${host ? `<button type="button" class="button primary" data-action="rematch" ${enabled ? '' : 'disabled'}>Play again</button>` : '<p class="muted">The host can start another game.</p>'}
  </section>`;
}

function grid(snapshot: Snapshot, canPlace: boolean): string {
  return `<div class="grid" aria-label="Your twelve cards">${(snapshot.grid ?? []).map((row, r) => row.map((value, c) => {
    const label = `Row ${r + 1}, column ${c + 1}: ${value === null ? 'hidden card' : value}`;
    return `<button type="button" class="cell" aria-label="${label}" data-action="place" data-row="${r}" data-column="${c}" ${canPlace && value === null ? '' : 'disabled'}>${card(value)}</button>`;
  }).join('')).join('')}</div>`;
}

function playing(snapshot: Snapshot, enabled: boolean): string {
  const phase = snapshot.phase;
  if (phase.type === 'lobby' || phase.type === 'finished') return '';
  const active = snapshot.players.find((player) => player.id === phase.active_player_id);
  const name = escape(active?.name ?? 'Player');
  const you = snapshot.you;
  const ownTurn = you.role === 'player' && phase.active_player_id === you.player_id;
  const title = ownTurn ? 'Your turn.' : `${name}’s turn.`;
  const text = phase.type === 'choose_pile'
    ? ownTurn ? 'Choose a pile on the center screen.' : you.role === 'pile' ? 'Choose a pile for this turn.' : `${name} is choosing a pile.`
    : ownTurn ? 'Choose a hidden spot for your card.' : `${name} is placing their card.`;
  const intro = `<div class="turn-copy"><span class="lap">Turn ${phase.lap} of 6</span><h1>${title}</h1><p>${text}</p></div>`;
  if (you.role === 'pile' && snapshot.piles) {
    const { draw_count: count, discard_top: discard } = snapshot.piles;
    const canDraw = enabled && phase.type === 'choose_pile';
    return `<div class="table center-table">
      ${intro}
      <div class="piles" aria-label="Center piles">
        <button type="button" class="pile-choice draw-pile" data-action="draw" ${canDraw && count ? '' : 'disabled'}>
          <span class="pile-stack ${count ? 'stack-full' : ''}">${count ? card(null) : '<span class="card card-empty" aria-hidden="true"></span>'}</span>
          <strong>Draw pile</strong><small>${count} ${count === 1 ? 'card' : 'cards'} left</small>
        </button>
        <button type="button" class="pile-choice discard-pile" data-action="discard" ${canDraw && discard !== null ? '' : 'disabled'}>
          <span class="pile-stack">${discard === null ? '<span class="card card-empty" aria-hidden="true"></span>' : card(discard)}</span>
          <strong>Discard pile</strong><small>${discard === null ? 'Empty' : `Top card: ${discard}`}</small>
        </button>
      </div>
      ${roster(snapshot, phase.active_player_id)}
    </div>`;
  }
  return `<div class="table player-table">
    ${intro}
    ${snapshot.pending_card !== null ? `<div class="pending"><span>Card to place</span><b>${snapshot.pending_card}</b></div>` : ''}
    ${grid(snapshot, ownTurn && phase.type === 'place_card' && enabled)}
    ${roster(snapshot, phase.active_player_id)}
  </div>`;
}

export function roomView(snapshot: Snapshot, session: Session, kind: InviteKind, enabled: boolean, roomLinks: boolean): string {
  let contents: string;
  if (snapshot.phase.type === 'lobby') contents = lobby(snapshot, session, kind, enabled);
  else if (snapshot.phase.type === 'finished') {
    contents = `<div class="table results ${snapshot.grid ? 'with-grid' : ''}">
      ${scoreboard(snapshot, snapshot.phase, enabled)}
      ${snapshot.grid ? `<section class="final-grid"><h2>Your grid</h2>${grid(snapshot, false)}</section>` : ''}
    </div>`;
  } else contents = playing(snapshot, enabled);

  const hostLinks = snapshot.you.role === 'player' && snapshot.you.is_host && snapshot.phase.type !== 'lobby';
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
