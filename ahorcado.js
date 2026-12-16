// El ahorcado.
// Una persona piensa una palabra. Los demás la adivinan a la vez, cada uno
// con sus propias letras y su propio muñeco. El primero que completa la
// palabra gana la ronda. Si todos cuelgan su muñeco, gana quien la pensó.
// En la ronda siguiente piensa la siguiente persona por orden de entrada.
// La E vale también para la É. La Ñ es una letra distinta.

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6;
const MIN_LETTERS = 3;
const MAX_LETTERS = 14;
const MISSES = 6;

function foldChar(ch) {
  const up = String(ch || '').toLocaleUpperCase('es');
  if (up === 'Ñ') return 'Ñ';
  return up.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function parseWord(raw) {
  const text = String(raw || '').trim();
  if (!text) return { error: 'Escribe una palabra' };
  const chars = [];
  for (const ch of text) {
    if (/\s/.test(ch)) return { error: 'Una sola palabra, sin espacios' };
    const fold = foldChar(ch);
    if (!/^[A-ZÑ]$/.test(fold)) return { error: 'Solo letras, sin números' };
    const show = String(ch).toLocaleUpperCase('es');
    chars.push({ show, fold });
  }
  if (chars.length < MIN_LETTERS) return { error: `Mínimo ${MIN_LETTERS} letras` };
  if (chars.length > MAX_LETTERS) return { error: `Máximo ${MAX_LETTERS} letras` };
  return { chars };
}

function cleanHint(value) {
  return String(value || '')
    .replace(/[<>&"'`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

function emptyBoard() {
  return { found: [], said: [], misses: 0, out: false, note: '' };
}

function cleanBoard(raw) {
  const board = emptyBoard();
  if (!raw || typeof raw !== 'object') return board;
  if (Array.isArray(raw.found)) {
    board.found = [...new Set(raw.found.filter((letter) => /^[A-ZÑ]$/.test(letter)))];
  }
  if (Array.isArray(raw.said)) {
    board.said = raw.said
      .filter((item) => item && /^[A-ZÑ]$/.test(item.letter))
      .slice(-27)
      .map((item) => ({ letter: item.letter, hit: !!item.hit }));
  }
  board.misses = Math.max(0, Math.min(MISSES, Number(raw.misses) || 0));
  board.out = !!raw.out || board.misses >= MISSES;
  board.note = typeof raw.note === 'string' ? raw.note.slice(0, 180) : '';
  return board;
}

function joinNames(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

class AhorcadoRoom {
  constructor(code, host) {
    this.game = 'ahorcado';
    this.code = code;
    this.maxPlayers = MAX_PLAYERS;
    this.players = new Map();
    this.order = [];
    this.hostId = host.id;
    this.verdugoId = host.id;
    this.nextVerdugoId = null;
    this.status = 'lobby';
    this.phase = 'wait';
    this.chars = [];
    this.hint = '';
    this.boards = {};
    this.note = '';
    this.winnerIds = [];
    this.stake = 10;
    this.pot = 0;
    this.potPaid = false;
    this.prizeText = '';
    this.events = [];
    this.createdAt = Date.now();
    this.touched = this.createdAt;
    this.onEvent = null;
    this.admit(host);
  }

  admit(person) {
    const existing = this.players.get(person.id);
    if (existing) {
      existing.name = person.name || existing.name;
      existing.connected = person.connected !== false;
      if (person.socketId) existing.socketId = person.socketId;
      return existing;
    }
    if (this.players.size >= MAX_PLAYERS) return null;
    if (this.status !== 'lobby') return null;
    const player = {
      id: person.id,
      name: person.name,
      socketId: person.socketId || null,
      connected: person.connected !== false,
    };
    this.players.set(player.id, player);
    this.order.push(player.id);
    if (person.id !== this.hostId) this.pushEvent(`${player.name} entra en la sala`);
    return player;
  }

  rename(playerId, name) {
    const player = this.players.get(playerId);
    if (!player) return { error: 'No estás en la sala' };
    if (!name) return { error: 'Escribe un nombre' };
    player.name = name;
    this.pushEvent(`Ahora se llama ${name}`);
    return { ok: true };
  }

  extract(playerId) {
    const player = this.players.get(playerId);
    if (!player) return null;
    const name = player.name;
    const wasVerdugo = this.verdugoId === playerId;
    const successor = wasVerdugo ? this.nextInOrder(playerId) : null;
    this.players.delete(playerId);
    this.order = this.order.filter((id) => id !== playerId);
    delete this.boards[playerId];
    if (this.players.size === 0) return { refund: 0, empty: true };
    if (this.hostId === playerId) {
      this.hostId = this.order[0];
      this.pushEvent(`${this.nameOf(this.hostId)} pasa a ser anfitrión`);
    }
    if (this.status === 'playing' && this.order.length < MIN_PLAYERS) {
      const winner = this.order[0];
      this.finish([winner], `${name} se va. ${this.nameOf(winner)} se lleva el bote de ${this.pot} monedas.`);
      if (wasVerdugo) this.nextVerdugoId = successor && this.players.has(successor) ? successor : this.order[0];
    } else if (this.status === 'playing' && wasVerdugo) {
      const who = joinNames(this.order.map((id) => this.nameOf(id)));
      const word = this.secret();
      const extra = word ? ` La palabra era ${word}.` : ' No llegó a poner la palabra.';
      this.finish(this.order.slice(), `${name} se va y era el verdugo.${extra} ${who} se llevan el bote de ${this.pot} monedas.`);
      this.nextVerdugoId = successor && this.players.has(successor) ? successor : this.order[0];
    } else if (this.status === 'playing') {
      this.pushEvent(this.pot > 0
        ? `${name} se va y deja sus ${this.stake || 10} monedas en la mesa. La partida sigue. El bote es de ${this.pot} monedas.`
        : `${name} sale de la sala`);
      if (this.allGuessersOut()) {
        this.finish([this.verdugoId], `Todos los muñecos están colgados. Gana ${this.nameOf(this.verdugoId)}`);
      }
    } else {
      if (wasVerdugo) {
        const next = successor && this.players.has(successor) ? successor : this.order[0];
        this.verdugoId = next;
        this.nextVerdugoId = next;
      }
      this.pushEvent(`${name} sale de la sala`);
    }
    return { refund: 0, empty: false };
  }

  nextInOrder(afterId) {
    const start = this.order.indexOf(afterId);
    if (start < 0) return this.order[0] || null;
    if (this.order.length < 2) return null;
    return this.order[(start + 1) % this.order.length];
  }

  pushEvent(text) {
    this.events.unshift({ text, at: Date.now() });
    if (this.events.length > 40) this.events.length = 40;
    this.touched = Date.now();
    if (typeof this.onEvent === 'function') this.onEvent(text);
  }

  nameOf(id) {
    const player = this.players.get(id);
    return player ? player.name : '';
  }

  secret() {
    return this.chars.map((ch) => ch.show).join('');
  }

  folded() {
    return this.chars.map((ch) => ch.fold).join('');
  }

  guessers() {
    return this.order.filter((id) => id !== this.verdugoId);
  }

  allGuessersOut() {
    const ids = this.guessers();
    return ids.length > 0 && ids.every((id) => this.boards[id] && this.boards[id].out);
  }

  clearRound() {
    this.chars = [];
    this.hint = '';
    this.boards = {};
    this.note = '';
    this.phase = 'wait';
  }

  start(playerId) {
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión empieza' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    if (this.order.length < MIN_PLAYERS) return { error: 'Hacen falta dos jugadores' };
    if (!this.players.has(this.verdugoId)) this.verdugoId = this.hostId;
    this.nextVerdugoId = null;
    this.clearRound();
    this.status = 'playing';
    this.phase = 'think';
    this.winnerIds = [];
    this.pushEvent(`${this.nameOf(this.verdugoId)} piensa la palabra`);
    return { ok: true };
  }

  setWord(playerId, raw, hint) {
    if (this.status !== 'playing' || this.phase !== 'think') return { error: 'Ahora no se pone la palabra' };
    if (playerId !== this.verdugoId) return { error: 'La palabra la piensa el verdugo' };
    const parsed = parseWord(raw);
    if (parsed.error) return parsed;
    this.chars = parsed.chars;
    this.hint = cleanHint(hint);
    this.boards = {};
    for (const id of this.guessers()) this.boards[id] = emptyBoard();
    this.phase = 'guess';
    this.pushEvent('La palabra ya está. Cada uno adivina por su cuenta');
    return { ok: true };
  }

  completeBoard(board) {
    return this.chars.length > 0 && this.chars.every((ch) => board.found.includes(ch.fold));
  }

  hangPlayer(playerId, board) {
    board.out = true;
    if (this.allGuessersOut()) {
      const text = `Todos los muñecos están colgados. Gana ${this.nameOf(this.verdugoId)}`;
      return this.finish([this.verdugoId], text, 'hanged');
    }
    this.pushEvent(`${this.nameOf(playerId)} ha completado su muñeco`);
    return { ok: true, effectSelf: 'hanged' };
  }

  guessLetter(playerId, raw) {
    if (this.status !== 'playing' || this.phase !== 'guess') return { error: 'Ahora no se dicen letras' };
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    if (playerId === this.verdugoId) return { error: 'El verdugo no dice letras' };
    const board = this.boards[playerId];
    if (!board) return { error: 'No estás adivinando' };
    if (board.out) return { error: 'Tu muñeco ya está colgado' };
    const letter = foldChar(raw);
    if (!/^[A-ZÑ]$/.test(letter)) return { error: 'Di una letra' };
    if (board.said.some((item) => item.letter === letter)) return { error: 'Esa letra ya se ha dicho' };
    const hit = this.chars.some((ch) => ch.fold === letter);
    board.note = '';
    board.said.push({ letter, hit });
    this.touched = Date.now();
    if (hit) {
      if (!board.found.includes(letter)) board.found.push(letter);
      if (this.completeBoard(board)) {
        return this.finish([playerId], `${this.nameOf(playerId)} completa la palabra`, 'win');
      }
      return { ok: true, effectSelf: 'hit' };
    }
    board.misses += 1;
    if (board.misses >= MISSES) return this.hangPlayer(playerId, board);
    return { ok: true, effectSelf: 'miss' };
  }

  guessWord(playerId, raw) {
    if (this.status !== 'playing' || this.phase !== 'guess') return { error: 'Ahora no se puede decir la palabra' };
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    if (playerId === this.verdugoId) return { error: 'El verdugo ya la sabe' };
    const board = this.boards[playerId];
    if (!board) return { error: 'No estás adivinando' };
    if (board.out) return { error: 'Tu muñeco ya está colgado' };
    const parsed = parseWord(raw);
    if (parsed.error) return parsed;
    const attempt = parsed.chars.map((ch) => ch.fold).join('');
    if (attempt === this.folded()) {
      for (const ch of this.chars) {
        if (!board.found.includes(ch.fold)) board.found.push(ch.fold);
      }
      return this.finish([playerId], `${this.nameOf(playerId)} dice la palabra`, 'win');
    }
    board.note = `Has dicho ${parsed.chars.map((ch) => ch.show).join('')} y no era`;
    board.misses += 1;
    this.touched = Date.now();
    if (board.misses >= MISSES) return this.hangPlayer(playerId, board);
    return { ok: true, effectSelf: 'miss' };
  }

  finish(winnerIds, text, effect) {
    this.status = 'finished';
    this.phase = 'done';
    this.winnerIds = winnerIds.filter((id) => this.players.has(id));
    this.note = text;
    this.pushEvent(text);
    return { ok: true, effect: effect || 'win' };
  }

  newRound(playerId) {
    if (this.status === 'playing') return { error: 'Hay una partida en curso' };
    if (playerId !== this.hostId && this.status !== 'finished') {
      return { error: 'Solo el anfitrión puede abrir otra partida' };
    }
    if (this.nextVerdugoId && this.players.has(this.nextVerdugoId)) {
      this.verdugoId = this.nextVerdugoId;
    } else {
      const idx = this.order.indexOf(this.verdugoId);
      const next = idx >= 0 ? this.order[(idx + 1) % this.order.length] : this.order[0];
      this.verdugoId = next && this.players.has(next) ? next : this.order[0];
    }
    this.nextVerdugoId = null;
    this.winnerIds = [];
    this.pot = 0;
    this.potPaid = false;
    this.prizeText = '';
    this.clearRound();
    this.status = 'lobby';
    this.pushEvent(`Otra palabra. La piensa ${this.nameOf(this.verdugoId)}`);
    return { ok: true };
  }

  nextHand(playerId) {
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    if (this.status === 'finished') return this.newRound(playerId);
    return { error: 'La partida sigue' };
  }

  slotsFor(viewerId) {
    const board = this.boards[viewerId];
    const open = this.status === 'finished' || viewerId === this.verdugoId;
    return this.chars.map((ch) => ({
      t: open || (board && board.found.includes(ch.fold)) ? ch.show : '',
    }));
  }

  snapshot(viewerId) {
    const you = this.players.get(viewerId);
    const board = this.boards[viewerId];
    const isVerdugo = viewerId === this.verdugoId;
    const isGuesser = !isVerdugo && !!board;
    const finished = this.status === 'finished';
    return {
      game: this.game,
      code: this.code,
      yourId: viewerId,
      yourName: you ? you.name : '',
      youAreHost: viewerId === this.hostId,
      youAreVerdugo: isVerdugo,
      youAreGuesser: isGuesser,
      youAreOut: !!(board && board.out),
      canGuess: this.status === 'playing' && this.phase === 'guess' && isGuesser && !board.out,
      status: this.status,
      phase: this.phase,
      verdugoId: this.verdugoId,
      verdugoName: this.nameOf(this.verdugoId),
      misses: board ? board.misses : 0,
      maxMisses: MISSES,
      hint: this.phase === 'think' ? '' : this.hint,
      note: finished ? this.note : (board ? board.note : ''),
      slots: this.slotsFor(viewerId),
      said: board ? board.said.slice(-10) : [],
      used: board ? board.said.map((item) => item.letter) : [],
      stake: this.stake,
      pot: this.pot,
      potPaid: this.potPaid,
      prizeText: this.prizeText,
      winnerIds: this.winnerIds.slice(),
      maxPlayers: MAX_PLAYERS,
      players: this.order.map((id) => {
        const player = this.players.get(id);
        const playerBoard = this.boards[id];
        return {
          id,
          name: player.name,
          connected: player.connected !== false,
          isYou: id === viewerId,
          isHost: id === this.hostId,
          isVerdugo: id === this.verdugoId,
          isGuesser: id !== this.verdugoId,
          misses: playerBoard ? playerBoard.misses : 0,
          out: !!(playerBoard && playerBoard.out),
          found: playerBoard ? playerBoard.found.length : 0,
          won: this.winnerIds.includes(id),
        };
      }),
    };
  }

  toJSON() {
    return {
      game: this.game,
      code: this.code,
      hostId: this.hostId,
      verdugoId: this.verdugoId,
      nextVerdugoId: this.nextVerdugoId,
      status: this.status,
      phase: this.phase,
      chars: this.chars,
      hint: this.hint,
      boards: this.boards,
      note: this.note,
      winnerIds: this.winnerIds,
      stake: this.stake,
      pot: this.pot,
      potPaid: this.potPaid,
      prizeText: this.prizeText,
      events: this.events.slice(0, 40),
      createdAt: this.createdAt,
      order: this.order,
      players: this.order.map((id) => {
        const player = this.players.get(id);
        return { id, name: player.name };
      }),
    };
  }

  static fromJSON(data) {
    if (!data || data.game !== 'ahorcado' || !Array.isArray(data.players) || !data.players.length) return null;
    const host = data.players.find((player) => player.id === data.hostId) || data.players[0];
    if (!host || !host.id || !host.name) return null;
    const room = new AhorcadoRoom(data.code, { id: host.id, name: String(host.name).slice(0, 18), connected: false });
    room.events = [];
    room.order = [];
    room.players.clear();
    for (const raw of data.players) {
      if (!raw || !raw.id || !raw.name || room.players.size >= MAX_PLAYERS) continue;
      room.players.set(raw.id, {
        id: raw.id,
        name: String(raw.name).slice(0, 18),
        socketId: null,
        connected: false,
      });
      room.order.push(raw.id);
    }
    if (!room.players.size) return null;
    if (!room.players.has(room.hostId)) room.hostId = room.order[0];
    room.status = ['lobby', 'playing', 'finished'].includes(data.status) ? data.status : 'lobby';
    room.phase = ['wait', 'think', 'guess', 'done'].includes(data.phase) ? data.phase : 'wait';
    if (room.status === 'lobby') room.phase = 'wait';
    else if (room.status === 'finished') room.phase = 'done';
    else if (room.phase !== 'think' && room.phase !== 'guess') room.phase = data.chars && data.chars.length ? 'guess' : 'think';
    room.verdugoId = room.players.has(data.verdugoId) ? data.verdugoId : room.order[0];
    room.nextVerdugoId = room.players.has(data.nextVerdugoId) ? data.nextVerdugoId : null;
    room.chars = Array.isArray(data.chars)
      ? data.chars.filter((ch) => ch && /^[A-ZÑ]$/.test(ch.fold) && ch.show).slice(0, MAX_LETTERS)
      : [];
    room.hint = cleanHint(data.hint);
    room.note = typeof data.note === 'string' ? data.note.slice(0, 180) : '';
    room.boards = {};
    const savedBoards = data.boards && typeof data.boards === 'object' ? data.boards : null;
    for (const id of room.order) {
      if (id === room.verdugoId) continue;
      if (savedBoards) {
        room.boards[id] = cleanBoard(savedBoards[id]);
      } else {
        // Salas guardadas antes de los tableros individuales: se reparte el estado común.
        room.boards[id] = cleanBoard({ found: data.found, said: data.said, misses: data.misses });
      }
    }
    room.winnerIds = Array.isArray(data.winnerIds) ? data.winnerIds.filter((id) => room.players.has(id)) : [];
    room.pot = Number(data.pot) || 0;
    room.potPaid = !!data.potPaid;
    room.prizeText = typeof data.prizeText === 'string' ? data.prizeText.slice(0, 120) : '';
    room.events = Array.isArray(data.events) ? data.events.slice(0, 40) : [];
    room.createdAt = data.createdAt || Date.now();
    room.touched = Date.now();
    return room;
  }
}

function selfTest() {
  function assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  const ana = { id: 'ana', name: 'Ana' };
  const luis = { id: 'luis', name: 'Luis' };
  const sol = { id: 'sol', name: 'Sol' };

  const room = new AhorcadoRoom('AHOR', ana);
  room.admit(luis);
  room.admit(sol);
  assert(room.admit({ id: 'nara', name: 'Nara' }), 'caben cuatro');
  assert(room.admit({ id: 'eva', name: 'Eva' }), 'caben cinco');
  assert(room.admit({ id: 'fin', name: 'Fin' }), 'caben seis');
  assert(!room.admit({ id: 'gil', name: 'Gil' }), 'no cabe un séptimo');
  room.extract('fin');
  room.extract('eva');
  room.extract('nara');

  assert(room.start('luis').error, 'solo empieza el anfitrión');
  assert(!room.start('ana').error, 'empiezan tres');
  assert(room.phase === 'think' && room.verdugoId === 'ana', 'el anfitrión piensa la primera');
  assert(room.setWord('luis', 'gato').error, 'otro no pone la palabra');
  assert(room.setWord('ana', 'ok').error, 'demasiado corta');
  assert(room.setWord('ana', 'gato negro').error, 'una sola palabra');
  assert(room.guessLetter('luis', 'G').error, 'no se dicen letras antes de la palabra');
  assert(!room.setWord('ana', 'camión', 'un vehículo').error, 'acepta tildes');
  assert(room.hint === 'un vehículo', 'guarda la pista');

  const hidden = room.snapshot('luis');
  assert(hidden.slots.length === 6 && hidden.slots.every((slot) => slot.t === ''), 'el otro no ve la palabra');
  assert(!JSON.stringify(hidden.slots).includes('Ó'), 'no se cuela la ó');
  assert(room.snapshot('ana').slots.map((slot) => slot.t).join('') === 'CAMIÓN', 'el verdugo ve su palabra');
  assert(hidden.canGuess && room.snapshot('sol').canGuess, 'todos adivinan a la vez');
  assert(room.snapshot('luis').youAreGuesser && room.snapshot('ana').youAreVerdugo, 'roles claros');

  assert(room.guessLetter('ana', 'A').error, 'el verdugo no dice letras');
  assert(!room.guessLetter('luis', 'Z').error && room.snapshot('luis').misses === 1, 'un fallo propio');
  assert(room.snapshot('sol').misses === 0, 'el fallo de uno no afecta al otro');
  assert(room.snapshot('luis').slots.every((slot) => slot.t === ''), 'la Z no descubre nada');
  assert(!room.guessLetter('sol', 'A').error, 'Sol dice A sin esperar turno');
  assert(room.snapshot('sol').slots[1].t === 'A', 'Sol ve su acierto');
  assert(room.snapshot('luis').slots[1].t === '', 'Luis no ve las letras de Sol');
  assert(room.guessLetter('sol', 'A').error, 'la misma persona no repite letra');
  assert(!room.guessLetter('luis', 'A').error, 'otra persona puede decir la misma letra');
  assert(!room.guessLetter('luis', 'O').error && room.snapshot('luis').slots[4].t === 'Ó', 'la O descubre la Ó en su tablero');
  const shown = room.snapshot('sol').slots.map((slot) => slot.t);
  assert(shown[1] === 'A' && shown[4] === '', 'los tableros son independientes');

  const nino = new AhorcadoRoom('NINO', ana);
  nino.admit(luis);
  nino.start('ana');
  nino.setWord('ana', 'niño');
  nino.guessLetter('luis', 'N');
  const slots = nino.snapshot('luis').slots.map((slot) => slot.t);
  assert(slots.join('') === 'N', 'la N no descubre la Ñ');
  assert(slots[0] === 'N' && slots[2] === '', 'la eñe sigue tapada');
  assert(nino.guessLetter('luis', 'N').error, 'no se repite letra');
  assert(!nino.guessWord('luis', 'nino').error && nino.snapshot('luis').misses === 1, 'fallar la palabra cuesta un fallo');
  assert(nino.snapshot('luis').note.includes('NINO'), 'se avisa la palabra fallada');
  assert(nino.snapshot('ana').note === '', 'el aviso es solo para quien falla');
  assert(!nino.guessWord('luis', 'niño').error && nino.status === 'finished', 'decirla bien gana');
  assert(nino.winnerIds[0] === 'luis', 'gana quien la dice');

  const race = new AhorcadoRoom('RACE', ana);
  race.admit(luis);
  race.admit(sol);
  race.start('ana');
  race.setWord('ana', 'gato');
  assert(!race.guessLetter('luis', 'G').error, 'Luis empieza');
  assert(race.status === 'playing', 'la ronda sigue');
  assert(!race.guessLetter('luis', 'A').error && !race.guessLetter('luis', 'T').error, 'Luis lleva GAT');
  assert(race.snapshot('sol').slots.every((slot) => slot.t === ''), 'Sol sigue a cero');
  assert(!race.guessLetter('sol', 'G').error && race.snapshot('sol').slots[0].t === 'G', 'Sol puede decir G aunque Luis ya la dijera');
  const wonBy = race.guessLetter('luis', 'O');
  assert(wonBy.effect === 'win' && race.status === 'finished', 'el primero que completa gana');
  assert(race.winnerIds.length === 1 && race.winnerIds[0] === 'luis', 'solo gana Luis');
  assert(race.snapshot('sol').slots.map((slot) => slot.t).join('') === 'GATO', 'al terminar se ve la solución');

  const hang = new AhorcadoRoom('HANG', ana);
  hang.admit(luis);
  hang.admit(sol);
  hang.start('ana');
  hang.setWord('ana', 'sol');
  for (const letter of ['A', 'B', 'C', 'D', 'E']) {
    assert(!hang.guessLetter('luis', letter).error, `fallo ${letter}`);
  }
  const luisHangs = hang.guessLetter('luis', 'F');
  assert(luisHangs.effectSelf === 'hanged' && hang.snapshot('luis').misses === 6, 'Luis cuelga su muñeco');
  assert(hang.status === 'playing' && hang.snapshot('luis').youAreOut && !hang.snapshot('luis').canGuess, 'Luis queda fuera');
  assert(hang.snapshot('sol').canGuess, 'Sol sigue adivinando');
  assert(hang.guessLetter('luis', 'S').error, 'quien cuelga ya no dice letras');
  assert(hang.snapshot('sol').misses === 0, 'la muerte de un muñeco no afecta al de Sol');
  for (const letter of ['A', 'B', 'C', 'D', 'E']) {
    assert(!hang.guessLetter('sol', letter).error, `fallo de Sol ${letter}`);
  }
  const last = hang.guessLetter('sol', 'F');
  assert(last.effect === 'hanged' && hang.status === 'finished', 'al colgar todos se acaba');
  assert(hang.winnerIds[0] === 'ana', 'gana el verdugo');
  assert(hang.snapshot('sol').slots.map((slot) => slot.t).join('') === 'SOL', 'se descubre la palabra');

  const pace = new AhorcadoRoom('PACE', ana);
  pace.admit(luis);
  pace.start('ana');
  pace.setWord('ana', 'abcdefghijkl');
  for (const letter of ['A', 'B', 'C', 'D', 'E', 'F']) pace.guessLetter('luis', letter);
  for (const letter of ['Z', 'Y', 'X', 'W', 'V']) pace.guessLetter('luis', letter);
  assert(pace.snapshot('luis').said.length === 10, 'el historial enseña las diez últimas');
  assert(pace.snapshot('luis').said[0].letter === 'B', 'la más antigua se sale del historial');
  assert(pace.snapshot('luis').used.length === 11, 'las anteriores siguen dichas');

  const left = new AhorcadoRoom('LEFT', ana);
  left.admit(luis);
  left.admit(sol);
  left.pot = 30;
  left.start('ana');
  left.setWord('ana', 'mesa');
  left.guessLetter('luis', 'M');
  left.extract('ana');
  assert(left.status === 'finished' && left.winnerIds.includes('luis') && left.winnerIds.includes('sol'), 'si se va el verdugo se reparten');
  assert(left.snapshot('luis').slots.map((slot) => slot.t).join('') === 'MESA', 'al irse se descubre la palabra');

  const leaves = new AhorcadoRoom('LEAV', ana);
  leaves.admit(luis);
  leaves.admit(sol);
  leaves.pot = 30;
  leaves.start('ana');
  leaves.setWord('ana', 'mesa');
  leaves.extract('sol');
  assert(leaves.status === 'playing' && leaves.pot === 30, 'si se va un adivinador la ronda sigue');
  assert(leaves.snapshot('luis').canGuess !== false, 'Luis sigue adivinando');
  const alone = new AhorcadoRoom('ALON', ana);
  alone.admit(luis);
  alone.pot = 20;
  alone.start('ana');
  alone.setWord('ana', 'mesa');
  alone.extract('luis');
  assert(alone.status === 'finished' && alone.winnerIds[0] === 'ana', 'si queda uno se lleva el bote');

  const rot = new AhorcadoRoom('ROTA', ana);
  rot.admit(luis);
  rot.admit(sol);
  rot.start('ana');
  rot.setWord('ana', 'gato');
  for (const letter of ['G', 'A', 'T', 'O']) rot.guessLetter('luis', letter);
  assert(rot.status === 'finished' && rot.winnerIds[0] === 'luis', 'ronda de rotación');
  assert(!rot.newRound('luis').error, 'tras terminar se abre otra');
  assert(rot.status === 'lobby' && rot.verdugoId === 'luis' && rot.hostId === 'ana', 'piensa el siguiente por orden');
  assert(!rot.start('ana').error, 'el anfitrión empieza la nueva');
  assert(rot.phase === 'think' && rot.verdugoId === 'luis', 'Luis es el verdugo');
  assert(rot.setWord('ana', 'gato').error, 'solo el nuevo verdugo pone la palabra');
  assert(!rot.setWord('luis', 'mesa').error, 'Luis pone la palabra');
  for (const letter of ['M', 'E', 'S', 'A']) rot.guessLetter('sol', letter);
  assert(rot.winnerIds[0] === 'sol', 'Sol gana');
  assert(!rot.newRound('ana').error, 'otra ronda');
  assert(rot.verdugoId === 'sol', 'después piensa Sol');

  const vleft = new AhorcadoRoom('VLEF', ana);
  vleft.admit(luis);
  vleft.admit(sol);
  vleft.pot = 30;
  vleft.start('ana');
  vleft.setWord('ana', 'mesa');
  vleft.guessLetter('luis', 'M');
  vleft.extract('ana');
  assert(vleft.status === 'finished' && vleft.nextVerdugoId === 'luis', 'si se va el verdugo, piensa el siguiente');
  assert(!vleft.newRound('luis').error && vleft.verdugoId === 'luis', 'la rotación no se salta al siguiente');

  const lobbyLeft = new AhorcadoRoom('LOBB', ana);
  lobbyLeft.admit(luis);
  lobbyLeft.admit(sol);
  lobbyLeft.extract('ana');
  assert(lobbyLeft.hostId === 'luis' && lobbyLeft.verdugoId === 'luis', 'en el vestíbulo hereda el papel');
  assert(!lobbyLeft.start('luis').error, 'empieza el nuevo anfitrión');
  assert(!lobbyLeft.setWord('luis', 'gato').error, 'pone la palabra');
  for (const letter of ['G', 'A', 'T', 'O']) lobbyLeft.guessLetter('sol', letter);
  assert(!lobbyLeft.newRound('sol').error && lobbyLeft.verdugoId === 'sol', 'tras jugar, rota desde el nuevo verdugo');

  const saved = AhorcadoRoom.fromJSON(pace.toJSON());
  assert(saved && saved.chars.map((ch) => ch.fold).join('') === 'ABCDEFGHIJKL', 'la sala se guarda');
  assert(saved.snapshot('luis').slots[0].t === 'A', 'al volver se respeta el tablero');
  assert(saved.snapshot('luis').misses === 5, 'al volver se respetan los fallos');
  assert(saved.snapshot('ana').slots.map((slot) => slot.t).join('') === 'ABCDEFGHIJKL', 'el verdugo sigue viéndola');

  const legacy = AhorcadoRoom.fromJSON({
    game: 'ahorcado',
    code: 'OLD1',
    hostId: 'ana',
    verdugoId: 'ana',
    status: 'playing',
    phase: 'guess',
    chars: [{ show: 'G', fold: 'G' }, { show: 'A', fold: 'A' }, { show: 'T', fold: 'T' }, { show: 'O', fold: 'O' }],
    found: ['G'],
    said: [{ letter: 'G', hit: true }, { letter: 'Z', hit: false }],
    misses: 1,
    players: [{ id: 'ana', name: 'Ana' }, { id: 'luis', name: 'Luis' }, { id: 'sol', name: 'Sol' }],
  });
  assert(legacy && legacy.snapshot('luis').misses === 1 && legacy.snapshot('sol').misses === 1, 'lo guardado antiguo se reparte');
  assert(legacy.snapshot('luis').slots[0].t === 'G' && legacy.snapshot('luis').slots[1].t === '', 'cada uno con su tablero al recuperar');
}

if (require.main === module) {
  selfTest();
  console.log('El ahorcado: ok');
}

module.exports = {
  AhorcadoRoom,
  MIN_PLAYERS,
  MAX_PLAYERS,
  MISSES,
  parseWord,
  foldChar,
};
