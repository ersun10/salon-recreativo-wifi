// El ahorcado.
// Una persona piensa una palabra. Las demás dicen letras por turnos.
// Si la letra está, se escribe en todos sus sitios. Si no, se dibuja
// una parte del muñeco: cabeza, cuerpo, brazo izquierdo, brazo derecho,
// pierna izquierda y pierna derecha. A los seis fallos queda colgado.
// Quien completa la palabra se lleva el bote. Si el muñeco se completa,
// se lo lleva quien pensó la palabra. La E vale también para la É.
// La Ñ es una letra distinta.

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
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

class AhorcadoRoom {
  constructor(code, host) {
    this.game = 'ahorcado';
    this.code = code;
    this.maxPlayers = MAX_PLAYERS;
    this.players = new Map();
    this.order = [];
    this.hostId = host.id;
    this.verdugoId = host.id;
    this.status = 'lobby';
    this.phase = 'wait';
    this.turnId = null;
    this.chars = [];
    this.found = new Set();
    this.said = [];
    this.misses = 0;
    this.hint = '';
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
    const wasTurn = this.turnId === playerId;
    this.players.delete(playerId);
    this.order = this.order.filter((id) => id !== playerId);
    if (this.players.size === 0) return { refund: 0, empty: true };
    if (this.hostId === playerId) {
      this.hostId = this.order[0];
      this.pushEvent(`${this.nameOf(this.hostId)} pasa a ser anfitrión`);
    }
    if (this.status === 'playing' && this.order.length < MIN_PLAYERS) {
      this.finish(this.order.slice(), `${name} se va. ${this.nameOf(this.order[0])} se lleva el bote de ${this.pot} monedas.`);
    } else if (this.status === 'playing' && wasVerdugo) {
      const who = this.order.map((id) => this.nameOf(id)).join(' y ');
      const word = this.secret();
      const extra = word ? ` La palabra era ${word}.` : ' No llegó a poner la palabra.';
      this.finish(this.order.slice(), `${name} se va y era el verdugo.${extra} ${who} se llevan el bote de ${this.pot} monedas.`);
    } else if (this.status === 'playing') {
      if (wasTurn) this.turnId = this.nextGuesser(playerId);
      this.pushEvent(this.pot > 0
        ? `${name} se va y deja sus ${this.stake || 10} monedas en la mesa. La partida sigue. El bote es de ${this.pot} monedas.`
        : `${name} sale de la sala`);
    } else {
      if (this.verdugoId === playerId) this.verdugoId = this.order[0];
      this.pushEvent(`${name} sale de la sala`);
    }
    return { refund: 0, empty: false };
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

  nextGuesser(afterId) {
    if (!this.order.length) return null;
    const start = Math.max(0, this.order.indexOf(afterId));
    for (let step = 1; step <= this.order.length; step++) {
      const id = this.order[(start + step) % this.order.length];
      if (id !== this.verdugoId && this.players.has(id)) return id;
    }
    return null;
  }

  clearRound() {
    this.chars = [];
    this.found = new Set();
    this.said = [];
    this.misses = 0;
    this.hint = '';
    this.note = '';
    this.turnId = null;
    this.phase = 'wait';
  }

  start(playerId) {
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión empieza' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    if (this.order.length < MIN_PLAYERS) return { error: 'Hacen falta dos jugadores' };
    if (!this.players.has(this.verdugoId)) this.verdugoId = this.hostId;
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
    this.phase = 'guess';
    this.turnId = this.nextGuesser(playerId);
    this.pushEvent('La palabra ya está. Se dicen letras por turnos');
    return { ok: true };
  }

  guessLetter(playerId, raw) {
    if (this.status !== 'playing' || this.phase !== 'guess') return { error: 'Ahora no se dicen letras' };
    if (playerId === this.verdugoId) return { error: 'El verdugo no dice letras' };
    if (playerId !== this.turnId) return { error: 'No es tu turno' };
    const letter = foldChar(raw);
    if (!/^[A-ZÑ]$/.test(letter)) return { error: 'Di una letra' };
    if (this.said.some((item) => item.letter === letter)) return { error: 'Esa letra ya se ha dicho' };
    this.note = '';
    const hit = this.chars.some((ch) => ch.fold === letter);
    this.said.push({ letter, hit });
    this.touched = Date.now();
    if (hit) {
      this.found.add(letter);
      if (this.complete()) return this.finish([playerId], `${this.nameOf(playerId)} completa la palabra`, 'win');
      this.turnId = this.nextGuesser(playerId);
      return { ok: true, effect: 'hit' };
    }
    this.misses += 1;
    if (this.misses >= MISSES) {
      return this.finish([this.verdugoId], `El muñeco está colgado. Gana ${this.nameOf(this.verdugoId)}`, 'hanged');
    }
    this.turnId = this.nextGuesser(playerId);
    return { ok: true, effect: 'miss' };
  }

  guessWord(playerId, raw) {
    if (this.status !== 'playing' || this.phase !== 'guess') return { error: 'Ahora no se puede decir la palabra' };
    if (playerId === this.verdugoId) return { error: 'El verdugo ya la sabe' };
    if (playerId !== this.turnId) return { error: 'No es tu turno' };
    const parsed = parseWord(raw);
    if (parsed.error) return parsed;
    const attempt = parsed.chars.map((ch) => ch.fold).join('');
    if (attempt === this.folded()) {
      for (const ch of this.chars) this.found.add(ch.fold);
      return this.finish([playerId], `${this.nameOf(playerId)} dice la palabra`, 'win');
    }
    this.note = `${this.nameOf(playerId)} ha dicho ${parsed.chars.map((ch) => ch.show).join('')} y no era`;
    this.misses += 1;
    this.touched = Date.now();
    if (this.misses >= MISSES) {
      return this.finish([this.verdugoId], `El muñeco está colgado. Gana ${this.nameOf(this.verdugoId)}`, 'hanged');
    }
    this.turnId = this.nextGuesser(playerId);
    return { ok: true, effect: 'miss' };
  }

  complete() {
    return this.chars.length > 0 && this.chars.every((ch) => this.found.has(ch.fold));
  }

  finish(winnerIds, text, effect) {
    this.status = 'finished';
    this.phase = 'done';
    this.turnId = null;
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
    const idx = Math.max(0, this.order.indexOf(this.verdugoId));
    const next = this.order[(idx + 1) % this.order.length];
    this.verdugoId = next && this.players.has(next) ? next : this.order[0];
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
    const open = this.status === 'finished' || viewerId === this.verdugoId;
    return this.chars.map((ch) => ({
      t: open || this.found.has(ch.fold) ? ch.show : '',
    }));
  }

  snapshot(viewerId) {
    const you = this.players.get(viewerId);
    return {
      game: this.game,
      code: this.code,
      yourId: viewerId,
      yourName: you ? you.name : '',
      youAreHost: viewerId === this.hostId,
      youAreVerdugo: viewerId === this.verdugoId,
      yourTurn: viewerId === this.turnId && this.phase === 'guess',
      status: this.status,
      phase: this.phase,
      turnId: this.turnId,
      verdugoId: this.verdugoId,
      verdugoName: this.nameOf(this.verdugoId),
      misses: this.misses,
      maxMisses: MISSES,
      hint: this.phase === 'think' ? '' : this.hint,
      note: this.note,
      slots: this.slotsFor(viewerId),
      said: this.said.slice(-10),
      used: this.said.map((item) => item.letter),
      stake: this.stake,
      pot: this.pot,
      potPaid: this.potPaid,
      prizeText: this.prizeText,
      winnerIds: this.winnerIds.slice(),
      players: this.order.map((id) => {
        const player = this.players.get(id);
        return {
          id,
          name: player.name,
          connected: player.connected !== false,
          isYou: id === viewerId,
          isHost: id === this.hostId,
          isTurn: id === this.turnId,
          isVerdugo: id === this.verdugoId,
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
      status: this.status,
      phase: this.phase,
      turnId: this.turnId,
      chars: this.chars,
      found: [...this.found],
      said: this.said,
      misses: this.misses,
      hint: this.hint,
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
    room.verdugoId = room.players.has(data.verdugoId) ? data.verdugoId : room.order[0];
    room.turnId = room.players.has(data.turnId) ? data.turnId : null;
    room.chars = Array.isArray(data.chars)
      ? data.chars.filter((ch) => ch && /^[A-ZÑ]$/.test(ch.fold) && ch.show).slice(0, MAX_LETTERS)
      : [];
    room.found = new Set(Array.isArray(data.found) ? data.found.filter((letter) => /^[A-ZÑ]$/.test(letter)) : []);
    room.said = Array.isArray(data.said)
      ? data.said.filter((item) => item && /^[A-ZÑ]$/.test(item.letter)).slice(-27)
      : [];
    room.misses = Math.max(0, Math.min(MISSES, Number(data.misses) || 0));
    room.hint = cleanHint(data.hint);
    room.note = typeof data.note === 'string' ? data.note.slice(0, 180) : '';
    room.winnerIds = Array.isArray(data.winnerIds) ? data.winnerIds.filter((id) => room.players.has(id)) : [];
    room.pot = Number(data.pot) || 0;
    room.potPaid = !!data.potPaid;
    room.prizeText = typeof data.prizeText === 'string' ? data.prizeText.slice(0, 120) : '';
    room.events = Array.isArray(data.events) ? data.events.slice(0, 40) : [];
    room.createdAt = data.createdAt || Date.now();
    room.touched = Date.now();
    if (room.status === 'lobby') room.phase = 'wait';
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
  assert(!room.admit({ id: 'eva', name: 'Eva' }), 'no cabe un quinto');
  room.extract('nara');

  assert(room.start('luis').error, 'solo empieza el anfitrión');
  assert(!room.start('ana').error, 'empiezan tres');
  assert(room.phase === 'think' && room.verdugoId === 'ana', 'el anfitrión piensa la primera');
  assert(room.setWord('luis', 'gato').error, 'otro no pone la palabra');
  assert(room.setWord('ana', 'ok').error, 'demasiado corta');
  assert(room.setWord('ana', 'gato negro').error, 'una sola palabra');
  assert(!room.setWord('ana', 'camión', 'un vehículo').error, 'acepta tildes');
  assert(room.hint === 'un vehículo', 'guarda la pista');

  const hidden = room.snapshot('luis');
  assert(hidden.slots.length === 6 && hidden.slots.every((slot) => slot.t === ''), 'el otro no ve la palabra');
  assert(!JSON.stringify(hidden.slots).includes('Ó'), 'no se cuela la ó');
  assert(room.snapshot('ana').slots.map((slot) => slot.t).join('') === 'CAMIÓN', 'el verdugo ve su palabra');

  assert(room.guessLetter('ana', 'A').error, 'el verdugo no dice letras');
  assert(room.guessLetter('sol', 'A').error, 'no es el turno de Sol');
  assert(!room.guessLetter('luis', 'Z').error && room.misses === 1, 'un fallo dibuja una parte');
  assert(room.turnId === 'sol', 'pasa el turno');
  assert(!room.guessLetter('sol', 'O').error && room.misses === 1, 'la O descubre la Ó');
  assert(room.snapshot('luis').slots.map((slot) => slot.t).join('') === '___Ó__'.replace(/_/g, ''), 'se ve la ó acentuada');
  const shown = room.snapshot('luis').slots.map((slot) => slot.t);
  assert(shown[4] === 'Ó' && shown[0] === '' && shown[5] === '', 'solo la ó, no el resto');

  const nino = new AhorcadoRoom('NINO', ana);
  nino.admit(luis);
  nino.start('ana');
  nino.setWord('ana', 'niño');
  nino.guessLetter('luis', 'N');
  const slots = nino.snapshot('luis').slots.map((slot) => slot.t);
  assert(slots.join('') === 'N', 'la N no descubre la Ñ');
  assert(slots[0] === 'N' && slots[2] === '', 'la eñe sigue tapada');
  assert(nino.guessLetter('luis', 'N').error, 'no se repite letra');
  assert(!nino.guessWord('luis', 'nino').error && nino.misses === 1, 'fallar la palabra cuesta un fallo');
  assert(nino.note.includes('NINO'), 'se avisa la palabra fallada');
  assert(!nino.guessWord('luis', 'niño').error && nino.status === 'finished', 'decirla bien gana');
  assert(nino.winnerIds[0] === 'luis', 'gana quien la dice');

  const hang = new AhorcadoRoom('HANG', ana);
  hang.admit(luis);
  hang.start('ana');
  hang.setWord('ana', 'sol');
  for (const letter of ['A', 'B', 'C', 'D', 'E']) {
    assert(!hang.guessLetter('luis', letter).error, `fallo ${letter}`);
  }
  const last = hang.guessLetter('luis', 'F');
  assert(last.effect === 'hanged' && hang.misses === 6, 'al sexto fallo se cuelga');
  assert(hang.winnerIds[0] === 'ana' && hang.snapshot('luis').slots.map((slot) => slot.t).join('') === 'SOL', 'gana el verdugo y se ve la palabra');

  const pace = new AhorcadoRoom('PACE', ana);
  pace.admit(luis);
  pace.start('ana');
  pace.setWord('ana', 'abcdefghijkl');
  for (const letter of ['A', 'B', 'C', 'D', 'E', 'F']) pace.guessLetter('luis', letter);
  for (const letter of ['Z', 'Y', 'X', 'W', 'V']) pace.guessLetter('luis', letter);
  assert(pace.said.length === 11 && pace.status === 'playing', 'siguen vivas once letras');
  assert(pace.snapshot('luis').said.length === 10, 'el historial enseña las diez últimas');
  assert(pace.snapshot('luis').said[0].letter === 'B', 'la más antigua se sale del historial');
  assert(pace.snapshot('luis').used.length === 11, 'las anteriores siguen dichas');

  const left = new AhorcadoRoom('LEFT', ana);
  left.admit(luis);
  left.admit(sol);
  left.pot = 30;
  left.start('ana');
  left.setWord('ana', 'mesa');
  left.extract('ana');
  assert(left.status === 'finished' && left.winnerIds.includes('luis') && left.winnerIds.includes('sol'), 'si se va el verdugo se reparten');
  assert(left.snapshot('luis').slots.map((slot) => slot.t).join('') === 'MESA', 'al irse se descubre la palabra');

  const saved = AhorcadoRoom.fromJSON(pace.toJSON());
  assert(saved && saved.chars.map((ch) => ch.fold).join('') === 'ABCDEFGHIJKL', 'la sala se guarda');
  assert(saved.snapshot('luis').slots[0].t === 'A' && saved.snapshot('ana').slots.join, 'al volver se respeta quién ve la palabra');
  assert(saved.snapshot('ana').slots.map((slot) => slot.t).join('') === 'ABCDEFGHIJKL', 'el verdugo sigue viéndola');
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
