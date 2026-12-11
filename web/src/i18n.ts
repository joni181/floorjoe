import type { LinkStatus } from './api';

/**
 * Every piece of text the game shows. Names passed to these functions are already escaped,
 * and card values are already formatted with `cardValue`.
 */
type Strings = {
  // Header
  connection: Record<LinkStatus, string>;
  home: string;
  room: string;
  switchScreen: string;
  language: string;

  // Landing and entry screens
  howToPlay: string;
  rules: string[];
  landingTitle: string;
  landingText: string;
  playerScreen: string;
  centerScreen: string;
  entryTitle: string;
  tableSetup: string;
  hostTable: string;
  joinTable: string;
  yourName: string;
  namePlaceholder: string;
  roomCode: string;
  connecting: string;
  createRoom: string;
  joinRoom: string;
  centerTitle: string;
  centerAsk: string;
  pairingLink: string;
  pairingPlaceholder: string;
  pairScreen: string;

  // Lobby and invites
  players: string;
  you: string;
  roomLinks: string;
  deviceToInvite: string;
  invitePlayers: string;
  pairCenter: string;
  centerQr: string;
  playerQr: string;
  centerScan: string;
  playerScan: string;
  centerLink: string;
  playerLink: string;
  copyLink: string;
  openCenter: string;
  tableOpen: string;
  centerPaired: string;
  hostInvite: string;
  waitForHost: string;
  atTable: string;
  startGame: string;
  needTwo: string;

  // Layouts and seats
  playerN: (number: number) => string;
  and: string;
  faceDown: string;
  removed: string;
  yourLayout: string;
  cellLabel: (row: number, column: number, card: string) => string;
  layoutOf: (name: string, cards: string) => string;
  holding: (card: string) => string;
  out: string;
  points: string;
  layoutMeta: (hidden: number, showing: string) => string;
  pointsSoFar: (total: string) => string;
  drawPileCount: (count: number) => string;
  discard: string;
  empty: string;

  // The turn
  round: (round: number) => string;
  lastLap: string;
  turnsLeft: (count: number) => string;
  youAreOut: (turns: string) => string;
  yourFinalTurn: string;
  isOut: (name: string, turns: string) => string;
  setup: string;
  ready: string;
  revealedOf: (count: number) => string;
  youDrew: string;
  youTook: string;
  drawnCardChoice: string;
  swapIn: string;
  discardIt: string;
  mustSwap: string;
  yourPick: string;
  pickHint: (top: string | null) => string;
  isUp: (name: string) => string;
  waitingForPile: string;
  drew: (name: string) => string;
  took: (name: string) => string;
  pickingSpot: string;
  startsThisRound: (name: string) => string;
  highestPairStarts: string;
  revealTwo: string;
  tapToReveal: (left: number) => string;
  revealTwoEach: string;
  cardsRevealed: string;
  waitingFor: (names: string) => string;
  yourTurn: string;
  turnOf: (name: string) => string;
  choosePile: string;
  choosePileFor: (name: string) => string;
  isChoosing: (name: string) => string;
  rejectHint: string;
  exchangeHint: string;
  tookFromDiscard: (name: string, card: string) => string;
  drewCard: (name: string, value: number, card: string) => string;
  centerPiles: string;
  drawPile: string;
  cardsLeft: (count: number) => string;
  discardPile: string;
  emptyPile: string;
  topCard: (card: string) => string;

  // Scores
  scorePad: string;
  player: string;
  roundShort: (round: number) => string;
  total: string;
  endedTheRound: string;
  doubled: string;
  legend: (mark: string, doubled: string) => string;
  doubledScore: (name: string, card: string) => string;
  endedRound: (name: string) => string;
  sharedWin: string;
  wins: (name: string) => string;
  shareLowest: (names: string) => string;
  lowestWins: string;
  gameEnded: string;
  hostEnded: (rounds: number) => string;
  hostEndedBeforeScoring: string;
  reached100: (names: string, count: number) => string;
  playAgain: string;
  backToLobby: string;
  hostCanRestart: string;
  roundScored: (round: number) => string;
  startsRound: (name: string, round: number) => string;
  dealRound: (round: number) => string;
  hostDeals: string;
  finalLayouts: string;

  // Footer and end-game dialog
  endGame: string;
  endGameIn: (seconds: number) => string;
  endTitle: string;
  endText: string;
  keepPlaying: string;
  leaveDevice: string;
  leaveConfirm: string;

  // Connection screen
  expiredTitle: string;
  expiredText: string;
  findingTitle: string;
  findingText: string;
  backToSetup: string;
  retry: string;

  // Notices
  wrongScreen: string;
  reconnectingNotice: string;
  sameAddress: string;
  completeLink: string;
  newPairing: string;
  enterCode: string;
  askForCenter: string;
  couldNotJoin: string;
  turnChanged: string;
  moveFailed: string;
  linkCopied: string;
  linkSelected: string;
  unreachable: string;
  requestFailed: string;
  /** Messages for the server's error codes. */
  errors: Record<string, string>;
};

const en: Strings = {
  connection: { connecting: 'Connecting', live: 'Connected', reconnecting: 'Reconnecting', expired: 'Seat expired' },
  home: 'Floorjoe home',
  room: 'Room',
  switchScreen: 'Switch screen',
  language: 'Language',

  howToPlay: 'How to play',
  rules: [
    'Put the center screen in the middle. Each player opens their own seat and gets twelve face-down cards in four columns of three. Turn over any two to begin.',
    'On your turn, choose a pile on the center screen. Swap a discard into your layout. Swap a drawn card into your layout, or discard it and turn over one of your face-down cards.',
    'Three equal face-up cards in a column are removed, even when they are low.',
    'Turning over your last card ends the round. Everyone else plays one more turn. If your score is positive and another player has the same or less, your round score is doubled.',
    'Once someone reaches 100 points, the lowest total wins.',
  ],
  landingTitle: 'Take a seat.',
  landingText: 'One layout per player. Two piles in the middle. Lowest total wins.',
  playerScreen: 'Player screen',
  centerScreen: 'Center screen',
  entryTitle: 'Your seat.',
  tableSetup: 'Table setup',
  hostTable: 'Host a table',
  joinTable: 'Join a table',
  yourName: 'Your name',
  namePlaceholder: 'Sam',
  roomCode: 'Room code',
  connecting: 'Connecting…',
  createRoom: 'Create room',
  joinRoom: 'Join room',
  centerTitle: 'Center screen.',
  centerAsk: 'Ask the host to show the center QR code or send you the private link.',
  pairingLink: 'Pairing link',
  pairingPlaceholder: 'Paste the host’s link',
  pairScreen: 'Pair this screen',

  players: 'Players',
  you: 'You',
  roomLinks: 'Room links',
  deviceToInvite: 'Device to invite',
  invitePlayers: 'Invite players',
  pairCenter: 'Pair center',
  centerQr: 'Center pairing QR code',
  playerQr: 'Player join QR code',
  centerScan: 'Scan on the device in the middle of the table.',
  playerScan: 'Scan on each player’s device or enter this room code.',
  centerLink: 'Private center link',
  playerLink: 'Player link',
  copyLink: 'Copy link',
  openCenter: 'Open center',
  tableOpen: 'The table is open.',
  centerPaired: 'Paired. Keep this screen in the middle of the table.',
  hostInvite: 'Invite your players and pair the center screen.',
  waitForHost: 'Wait for the host to start the game.',
  atTable: 'At the table',
  startGame: 'Start game',
  needTwo: 'At least two players are needed.',

  playerN: (number) => `Player ${number}`,
  and: 'and',
  faceDown: 'face-down card',
  removed: 'removed',
  yourLayout: 'Your layout',
  cellLabel: (row, column, card) => `Row ${row}, column ${column}: ${card}`,
  layoutOf: (name, cards) => `${name}’s layout: ${cards}`,
  holding: (card) => `Holding ${card}`,
  out: 'Out',
  points: 'pts',
  layoutMeta: (hidden, showing) => `${hidden} hidden · showing ${showing}`,
  pointsSoFar: (total) => `${total} points so far`,
  drawPileCount: (count) => `Draw pile: ${count} ${count === 1 ? 'card' : 'cards'}`,
  discard: 'Discard',
  empty: 'empty',

  round: (round) => `Round ${round}`,
  lastLap: 'Last lap',
  turnsLeft: (count) => `${count} ${count === 1 ? 'turn' : 'turns'} left`,
  youAreOut: (turns) => `You’re out · ${turns}`,
  yourFinalTurn: 'Your final turn',
  isOut: (name, turns) => `${name} is out · ${turns}`,
  setup: 'Setup',
  ready: 'Ready',
  revealedOf: (count) => `${count} of 2 cards turned over`,
  youDrew: 'You drew',
  youTook: 'You took',
  drawnCardChoice: 'What to do with the drawn card',
  swapIn: 'Swap it in',
  discardIt: 'Discard it',
  mustSwap: 'A card from the discard pile must be swapped in.',
  yourPick: 'Your pick',
  pickHint: (top) => `Draw a card${top === null ? '' : `, or take the ${top} from the discard pile`}.`,
  isUp: (name) => `${name} is up`,
  waitingForPile: 'Waiting for a pile.',
  drew: (name) => `${name} drew`,
  took: (name) => `${name} took`,
  pickingSpot: 'Picking a spot for it.',
  startsThisRound: (name) => `${name} starts this round.`,
  highestPairStarts: 'The highest pair starts.',
  revealTwo: 'Reveal two cards.',
  tapToReveal: (left) => left === 1
    ? 'Tap one more face-down card to turn it over.'
    : 'Tap two face-down cards to turn them over.',
  revealTwoEach: 'Reveal two cards each.',
  cardsRevealed: 'Cards revealed.',
  waitingFor: (names) => `Waiting for ${names}.`,
  yourTurn: 'Your turn.',
  turnOf: (name) => `${name}’s turn.`,
  choosePile: 'Choose a pile on the center screen.',
  choosePileFor: (name) => `Choose a pile for ${name}.`,
  isChoosing: (name) => `${name} is choosing a pile.`,
  rejectHint: 'Tap a face-down card to turn it over. The drawn card goes on the discard pile.',
  exchangeHint: 'Tap any card in your layout to replace it. Face-down cards are swapped unseen.',
  tookFromDiscard: (name, card) => `${name} took the ${card} from the discard pile.`,
  drewCard: (name, value, card) => `${name} drew ${value === 8 || value === 11 ? 'an' : 'a'} ${card}.`,
  centerPiles: 'Center piles',
  drawPile: 'Draw pile',
  cardsLeft: (count) => `${count} ${count === 1 ? 'card' : 'cards'} left`,
  discardPile: 'Discard pile',
  emptyPile: 'Empty',
  topCard: (card) => `Top card: ${card}`,

  scorePad: 'Score pad',
  player: 'Player',
  roundShort: (round) => `R${round}`,
  total: 'Total',
  endedTheRound: 'Ended the round',
  doubled: 'Doubled',
  legend: (mark, doubled) => `${mark} ended the round · ${doubled} finisher’s score doubled`,
  doubledScore: (name, card) => `${name} ended the round without the lowest score, so their ${card} counts double.`,
  endedRound: (name) => `${name} ended the round.`,
  sharedWin: 'Shared win.',
  wins: (name) => `${name} wins.`,
  shareLowest: (names) => `${names} share the lowest total.`,
  lowestWins: 'Lowest total wins.',
  gameEnded: 'Game ended.',
  hostEnded: (rounds) => `The host ended the game after ${rounds} ${rounds === 1 ? 'round' : 'rounds'}.`,
  hostEndedBeforeScoring: 'The host ended the game before any round was scored.',
  reached100: (names) => `${names} reached 100.`,
  playAgain: 'Play again',
  backToLobby: 'Back to lobby',
  hostCanRestart: 'The host can start another game or reopen the lobby.',
  roundScored: (round) => `Round ${round} scored.`,
  startsRound: (name, round) => `${name} starts round ${round}.`,
  dealRound: (round) => `Deal round ${round}`,
  hostDeals: 'The host deals the next round.',
  finalLayouts: 'Final layouts',

  endGame: 'End game',
  endGameIn: (seconds) => `End game (${seconds})`,
  endTitle: 'End the game now?',
  endText: 'Scores from completed rounds stand and the lowest total wins. The current round is not scored.',
  keepPlaying: 'Keep playing',
  leaveDevice: 'Leave this device',
  leaveConfirm: 'Leave this seat on this device? Your place at the table will stay reserved.',

  expiredTitle: 'This seat has expired.',
  expiredText: 'Open a fresh room or use a new invite from the host.',
  findingTitle: 'Finding your table.',
  findingText: 'Connect this device to the same network as the table.',
  backToSetup: 'Back to setup',
  retry: 'Retry connection',

  wrongScreen: 'This link is for a different screen. Ask the host for the correct link.',
  reconnectingNotice: 'Connection lost. Reconnecting to the table…',
  sameAddress: 'Open the same Floorjoe address as the host, then paste the link again.',
  completeLink: 'Paste the complete center link from the host.',
  newPairing: 'Ask the host for a new pairing link.',
  enterCode: 'Enter the six-character room code on the host’s screen.',
  askForCenter: 'Ask the host for the center link.',
  couldNotJoin: 'Could not join this table.',
  turnChanged: 'The turn changed. Check the table and try again.',
  moveFailed: 'That move could not be played.',
  linkCopied: 'Link copied.',
  linkSelected: 'Link selected. Copy it from the field.',
  unreachable: 'Could not reach the table. Check your connection and try again.',
  requestFailed: 'The table could not complete that request.',
  errors: {
    invalid_name: 'Name must contain 1 to 32 characters and no control characters.',
    room_not_found: 'Room code was not found.',
    unauthorized: 'A valid session token is required.',
    lobby_closed: 'This match has already started.',
    room_full: 'The room already has eight players.',
    stale_revision: 'Refresh the room before sending another command.',
    wrong_role: 'This device cannot send this command.',
    need_players: 'At least two players must join before starting.',
    wrong_phase: 'This action is unavailable in the current phase.',
    not_your_turn: 'Only the active player can play the selected card.',
    invalid_position: 'Choose a row from 0 to 2 and a column from 0 to 3.',
    removed_position: 'That column has been removed from the layout.',
    occupied_position: 'Choose a card that is still face down.',
    reveal_limit: 'You have already revealed two cards for this round.',
    must_exchange: 'A card taken from the discard pile must be exchanged into your layout.',
    empty_pile: 'The selected pile is empty.',
  },
};

const de: Strings = {
  connection: { connecting: 'Verbinde', live: 'Verbunden', reconnecting: 'Verbinde neu', expired: 'Platz abgelaufen' },
  home: 'Floorjoe Startseite',
  room: 'Raum',
  switchScreen: 'Bildschirm wechseln',
  language: 'Sprache',

  howToPlay: 'So wird gespielt',
  rules: [
    'Stell den Tischbildschirm in die Mitte. Alle öffnen ihren eigenen Platz und bekommen zwölf verdeckte Karten in vier Spalten zu je drei. Zu Beginn deckt jeder zwei beliebige davon auf.',
    'Wähle in deinem Zug einen Stapel auf dem Tischbildschirm. Eine Karte vom Ablagestapel tauschst du in deine Auslage. Eine gezogene Karte tauschst du ein, oder du legst sie ab und deckst eine deiner verdeckten Karten auf.',
    'Drei gleiche offene Karten in einer Spalte werden entfernt, auch wenn sie niedrig sind.',
    'Wer die letzte Karte aufdeckt, beendet die Runde. Alle anderen spielen noch einen Zug. Ist deine Punktzahl positiv und hat jemand anderes gleich viel oder weniger, zählt deine Runde doppelt.',
    'Sobald jemand 100 Punkte erreicht, gewinnt die niedrigste Gesamtpunktzahl.',
  ],
  landingTitle: 'Nimm Platz.',
  landingText: 'Eine Auslage pro Person. Zwei Stapel in der Mitte. Die niedrigste Punktzahl gewinnt.',
  playerScreen: 'Spielerbildschirm',
  centerScreen: 'Tischbildschirm',
  entryTitle: 'Dein Platz.',
  tableSetup: 'Tisch einrichten',
  hostTable: 'Tisch eröffnen',
  joinTable: 'Tisch beitreten',
  yourName: 'Dein Name',
  namePlaceholder: 'Sam',
  roomCode: 'Raumcode',
  connecting: 'Verbinde…',
  createRoom: 'Raum erstellen',
  joinRoom: 'Raum beitreten',
  centerTitle: 'Tischbildschirm.',
  centerAsk: 'Bitte den Host, den QR-Code für den Tischbildschirm zu zeigen oder dir den privaten Link zu schicken.',
  pairingLink: 'Kopplungslink',
  pairingPlaceholder: 'Link vom Host einfügen',
  pairScreen: 'Bildschirm koppeln',

  players: 'Spieler',
  you: 'Du',
  roomLinks: 'Raumlinks',
  deviceToInvite: 'Einzuladendes Gerät',
  invitePlayers: 'Spieler einladen',
  pairCenter: 'Tisch koppeln',
  centerQr: 'QR-Code zum Koppeln des Tischbildschirms',
  playerQr: 'QR-Code zum Beitreten',
  centerScan: 'Mit dem Gerät in der Tischmitte scannen.',
  playerScan: 'Auf jedem Spielergerät scannen oder diesen Raumcode eingeben.',
  centerLink: 'Privater Tischlink',
  playerLink: 'Spielerlink',
  copyLink: 'Link kopieren',
  openCenter: 'Tisch öffnen',
  tableOpen: 'Der Tisch ist offen.',
  centerPaired: 'Gekoppelt. Lass diesen Bildschirm in der Tischmitte.',
  hostInvite: 'Lade deine Mitspieler ein und kopple den Tischbildschirm.',
  waitForHost: 'Warte, bis der Host das Spiel startet.',
  atTable: 'Am Tisch',
  startGame: 'Spiel starten',
  needTwo: 'Es werden mindestens zwei Spieler gebraucht.',

  playerN: (number) => `Spieler ${number}`,
  and: 'und',
  faceDown: 'verdeckte Karte',
  removed: 'entfernt',
  yourLayout: 'Deine Auslage',
  cellLabel: (row, column, card) => `Reihe ${row}, Spalte ${column}: ${card}`,
  layoutOf: (name, cards) => `Auslage von ${name}: ${cards}`,
  holding: (card) => `Hält ${card}`,
  out: 'Raus',
  points: 'Pkt.',
  layoutMeta: (hidden, showing) => `${hidden} verdeckt · offen ${showing}`,
  pointsSoFar: (total) => `Bisher ${total} Punkte`,
  drawPileCount: (count) => `Nachziehstapel: ${count} ${count === 1 ? 'Karte' : 'Karten'}`,
  discard: 'Ablage',
  empty: 'leer',

  round: (round) => `Runde ${round}`,
  lastLap: 'Endspurt',
  turnsLeft: (count) => `noch ${count} ${count === 1 ? 'Zug' : 'Züge'}`,
  youAreOut: (turns) => `Du bist raus · ${turns}`,
  yourFinalTurn: 'Dein letzter Zug',
  isOut: (name, turns) => `${name} ist raus · ${turns}`,
  setup: 'Vorbereitung',
  ready: 'Bereit',
  revealedOf: (count) => `${count} von 2 Karten aufgedeckt`,
  youDrew: 'Gezogen',
  youTook: 'Genommen',
  drawnCardChoice: 'Was mit der gezogenen Karte passiert',
  swapIn: 'Eintauschen',
  discardIt: 'Ablegen',
  mustSwap: 'Eine Karte vom Ablagestapel muss eingetauscht werden.',
  yourPick: 'Deine Wahl',
  pickHint: (top) => top === null ? 'Zieh eine Karte.' : `Zieh eine Karte oder nimm die ${top} vom Ablagestapel.`,
  isUp: (name) => `${name} ist dran`,
  waitingForPile: 'Wartet auf einen Stapel.',
  drew: (name) => `${name} hat gezogen`,
  took: (name) => `${name} hat genommen`,
  pickingSpot: 'Sucht einen Platz dafür.',
  startsThisRound: (name) => `${name} beginnt diese Runde.`,
  highestPairStarts: 'Das höchste Paar beginnt.',
  revealTwo: 'Deck zwei Karten auf.',
  tapToReveal: (left) => left === 1
    ? 'Tippe noch eine verdeckte Karte an, um sie aufzudecken.'
    : 'Tippe zwei verdeckte Karten an, um sie aufzudecken.',
  revealTwoEach: 'Alle decken zwei Karten auf.',
  cardsRevealed: 'Karten aufgedeckt.',
  waitingFor: (names) => `Warte auf ${names}.`,
  yourTurn: 'Du bist dran.',
  turnOf: (name) => `${name} ist dran.`,
  choosePile: 'Wähle einen Stapel auf dem Tischbildschirm.',
  choosePileFor: (name) => `Wähle einen Stapel für ${name}.`,
  isChoosing: (name) => `${name} wählt einen Stapel.`,
  rejectHint: 'Tippe eine verdeckte Karte an, um sie aufzudecken. Die gezogene Karte kommt auf den Ablagestapel.',
  exchangeHint: 'Tippe eine Karte deiner Auslage an, um sie zu ersetzen. Verdeckte Karten werden ungesehen getauscht.',
  tookFromDiscard: (name, card) => `${name} hat die ${card} vom Ablagestapel genommen.`,
  drewCard: (name, _value, card) => `${name} hat eine ${card} gezogen.`,
  centerPiles: 'Stapel in der Mitte',
  drawPile: 'Nachziehstapel',
  cardsLeft: (count) => `noch ${count} ${count === 1 ? 'Karte' : 'Karten'}`,
  discardPile: 'Ablagestapel',
  emptyPile: 'Leer',
  topCard: (card) => `Oben: ${card}`,

  scorePad: 'Punkteblock',
  player: 'Spieler',
  roundShort: (round) => `R${round}`,
  total: 'Gesamt',
  endedTheRound: 'Hat die Runde beendet',
  doubled: 'Verdoppelt',
  legend: (mark, doubled) => `${mark} hat die Runde beendet · ${doubled} Punkte verdoppelt`,
  doubledScore: (name, card) => `${name} hat die Runde ohne die niedrigste Punktzahl beendet, darum zählt die ${card} doppelt.`,
  endedRound: (name) => `${name} hat die Runde beendet.`,
  sharedWin: 'Geteilter Sieg.',
  wins: (name) => `${name} gewinnt.`,
  shareLowest: (names) => `${names} teilen sich die niedrigste Punktzahl.`,
  lowestWins: 'Die niedrigste Punktzahl gewinnt.',
  gameEnded: 'Spiel beendet.',
  hostEnded: (rounds) => `Der Host hat das Spiel nach ${rounds} ${rounds === 1 ? 'Runde' : 'Runden'} beendet.`,
  hostEndedBeforeScoring: 'Der Host hat das Spiel beendet, bevor eine Runde gewertet wurde.',
  reached100: (names, count) => `${names} ${count === 1 ? 'hat' : 'haben'} 100 erreicht.`,
  playAgain: 'Nochmal spielen',
  backToLobby: 'Zurück zur Lobby',
  hostCanRestart: 'Der Host kann ein neues Spiel starten oder die Lobby wieder öffnen.',
  roundScored: (round) => `Runde ${round} gewertet.`,
  startsRound: (name, round) => `${name} beginnt Runde ${round}.`,
  dealRound: (round) => `Runde ${round} geben`,
  hostDeals: 'Der Host gibt die nächste Runde.',
  finalLayouts: 'Letzte Auslagen',

  endGame: 'Spiel beenden',
  endGameIn: (seconds) => `Spiel beenden (${seconds})`,
  endTitle: 'Spiel jetzt beenden?',
  endText: 'Die Punkte aus abgeschlossenen Runden zählen, die niedrigste Gesamtpunktzahl gewinnt. Die laufende Runde wird nicht gewertet.',
  keepPlaying: 'Weiterspielen',
  leaveDevice: 'Dieses Gerät abmelden',
  leaveConfirm: 'Diesen Platz auf diesem Gerät verlassen? Dein Platz am Tisch bleibt reserviert.',

  expiredTitle: 'Dieser Platz ist abgelaufen.',
  expiredText: 'Eröffne einen neuen Raum oder nutze eine neue Einladung vom Host.',
  findingTitle: 'Suche deinen Tisch.',
  findingText: 'Verbinde dieses Gerät mit demselben Netzwerk wie den Tisch.',
  backToSetup: 'Zurück zum Start',
  retry: 'Erneut verbinden',

  wrongScreen: 'Dieser Link ist für einen anderen Bildschirm. Bitte den Host um den richtigen Link.',
  reconnectingNotice: 'Verbindung verloren. Verbinde neu mit dem Tisch…',
  sameAddress: 'Öffne dieselbe Floorjoe-Adresse wie der Host und füge den Link dann erneut ein.',
  completeLink: 'Füge den vollständigen Tischlink vom Host ein.',
  newPairing: 'Bitte den Host um einen neuen Kopplungslink.',
  enterCode: 'Gib den sechsstelligen Raumcode vom Bildschirm des Hosts ein.',
  askForCenter: 'Bitte den Host um den Tischlink.',
  couldNotJoin: 'Beitritt zu diesem Tisch nicht möglich.',
  turnChanged: 'Der Zug hat sich geändert. Sieh auf den Tisch und versuch es noch einmal.',
  moveFailed: 'Dieser Zug war nicht möglich.',
  linkCopied: 'Link kopiert.',
  linkSelected: 'Link markiert. Kopiere ihn aus dem Feld.',
  unreachable: 'Der Tisch ist nicht erreichbar. Prüfe deine Verbindung und versuch es noch einmal.',
  requestFailed: 'Der Tisch konnte die Anfrage nicht ausführen.',
  errors: {
    invalid_name: 'Der Name muss 1 bis 32 Zeichen lang sein und darf keine Steuerzeichen enthalten.',
    room_not_found: 'Diesen Raumcode gibt es nicht.',
    unauthorized: 'Eine gültige Sitzung ist erforderlich.',
    lobby_closed: 'Dieses Spiel hat schon begonnen.',
    room_full: 'Der Raum hat schon acht Spieler.',
    stale_revision: 'Lade den Raum neu, bevor du den nächsten Befehl sendest.',
    wrong_role: 'Dieses Gerät kann diesen Befehl nicht senden.',
    need_players: 'Vor dem Start müssen mindestens zwei Spieler beitreten.',
    wrong_phase: 'Das ist in dieser Spielphase nicht möglich.',
    not_your_turn: 'Nur wer am Zug ist, kann die Karte spielen.',
    invalid_position: 'Wähle eine Reihe von 0 bis 2 und eine Spalte von 0 bis 3.',
    removed_position: 'Diese Spalte wurde aus der Auslage entfernt.',
    occupied_position: 'Wähle eine Karte, die noch verdeckt ist.',
    reveal_limit: 'Du hast in dieser Runde schon zwei Karten aufgedeckt.',
    must_exchange: 'Eine Karte vom Ablagestapel muss in deine Auslage getauscht werden.',
    empty_pile: 'Der gewählte Stapel ist leer.',
  },
};

export type Lang = 'en' | 'de';

const dictionaries: Record<Lang, Strings> = { en, de };
const storageKey = 'floorjoe:lang';

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === 'en' || saved === 'de') return saved;
  } catch { /* Storage can be blocked; fall back to the system language. */ }
  const preferred = navigator.languages?.[0] ?? navigator.language ?? '';
  return preferred.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export let lang: Lang = initialLang();
/** The strings for the current language. This binding changes when the language does. */
export let t: Strings = dictionaries[lang];
document.documentElement.lang = lang;

export function setLang(next: Lang): void {
  lang = next;
  t = dictionaries[next];
  document.documentElement.lang = next;
  try { localStorage.setItem(storageKey, next); } catch { /* The choice lasts for this visit. */ }
}

/** "Ana", "Ana and Ben", "Ana, Ben and Cy". */
export function listNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${t.and} ${names.at(-1)}`;
}

/** A message for a failed request in the current language. */
export function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    if (error.code === 'unreachable') return t.unreachable;
    const known = t.errors[error.code];
    if (known) return known;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}
