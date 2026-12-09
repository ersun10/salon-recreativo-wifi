// Sota, caballo y rey.
// Se reparten todas las cartas boca abajo. Por turnos se dice
// uno, dos, tres, cuatro, cinco, seis, siete, sota, caballo y rey,
// y se destapa la de arriba. Si coincide, todos ponen la mano:
// el último se lleva el montón. Quien pone la mano sin coincidir
// también se lo lleva. Gana quien se queda sin cartas.

const {
  cardName, isCard, rankOf, shuffle, spanishDeck,
} = require('./cards');

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const SLAP_MS = 5000;
const SPEEDS = [2400, 1600, 1000];
const CALLS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const CALL_NAME = {
  1: 'uno', 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco', 6: 'seis', 7: 'siete',
  10: 'sota', 11: 'caballo', 12: 'rey',
};

class FigurasRoom {
  constructor(code, host) {
    this.game = 'figuras';
    this.code = code;
    this.maxPlayers = MAX_PLAYERS;
    this.slapMs = SLAP_MS;
    this.announce = 'voice';
    this.speedMs = 1600;
    this.callSeq = 0;
    this.callNextAt = 0;
    this.players = new Map();
    this.order = [];
    this.hostId = host.id;
    this.status = 'lobby';
    this.phase = 'play';
    this.dealerId = host.id;
    this.turnId = null;
    this.decks = {};
    this.pile = [];
    this.callAt = 0;
    this.slap = null;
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
    this.decks[player.id] = [];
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
    const wasTurn = this.turnId === playerId;
    const next = this.nextOf(playerId);
    this.players.delete(playerId);
    this.order = this.order.filter((id) => id !== playerId);
    delete this.decks[playerId];
    if (this.slap && this.slap.hits) delete this.slap.hits[playerId];
    if (this.players.size === 0) return { refund: 0, empty: true };
    if (this.hostId === playerId) {
      this.hostId = this.order[0];
      this.pushEvent(`${this.nameOf(this.hostId)} pasa a ser anfitrión`);
    }
    if (this.status === 'playing' && this.order.length < MIN_PLAYERS) {
      this.status = 'finished';
      this.phase = 'play';
      this.slap = null;
      this.winnerIds = this.order.slice();
      this.turnId = null;
      const who = this.winnerIds.map((id) => this.nameOf(id)).join(' y ');
      const text = who && this.pot > 0
        ? `${name} se va. ${who} se lleva el bote de ${this.pot} monedas.`
        : `${name} se va y se acaba la partida.`;
      this.pushEvent(text);
    } else if (this.status === 'playing') {
      if (wasTurn && this.phase === 'play') this.turnId = this.playerWithCards(next) || this.order[0];
      this.pushEvent(this.pot > 0
        ? `${name} se va y deja sus ${this.stake || 10} monedas en la mesa. La partida sigue. El bote es de ${this.pot} monedas.`
        : `${name} sale de la sala`);
    } else this.pushEvent(`${name} sale de la sala`);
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
    return player ? player.name : 'Alguien';
  }

  nextOf(id) {
    const index = this.order.indexOf(id);
    if (index < 0) return this.order[0];
    return this.order[(index + 1) % this.order.length];
  }

  playerWithCards(startId) {
    const start = this.order.indexOf(startId);
    if (start < 0) return null;
    for (let step = 0; step < this.order.length; step++) {
      const id = this.order[(start + step) % this.order.length];
      if ((this.decks[id] || []).length) return id;
    }
    return null;
  }

  connectedIds() {
    return this.order.filter((id) => {
      const player = this.players.get(id);
      return player && player.connected;
    });
  }

  start(playerId) {
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión puede empezar' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    if (this.order.length < MIN_PLAYERS) return { error: 'Hacen falta al menos 2 jugadores' };
    this.dealerId = this.hostId;
    this.winnerIds = [];
    this.deal();
    return { ok: true };
  }

  newRound(playerId) {
    if (playerId !== this.hostId && this.status !== 'finished') {
      return { error: 'Solo el anfitrión puede abrir otra partida' };
    }
    if (this.status === 'playing') return { error: 'Hay una partida en curso' };
    this.winnerIds = [];
    this.pot = 0;
    this.potPaid = false;
    this.prizeText = '';
    this.phase = 'play';
    this.slap = null;
    this.pile = [];
    this.callAt = 0;
    this.turnId = null;
    this.callSeq = 0;
    this.callNextAt = 0;
    for (const id of this.order) this.decks[id] = [];
    this.status = 'lobby';
    if (this.order.length >= MIN_PLAYERS) this.pushEvent('Nueva partida');
    return { ok: true };
  }

  nextHand(playerId) {
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    if (this.status === 'finished') return this.newRound(playerId);
    return { error: 'La partida sigue' };
  }

  setOptions(playerId, options) {
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión cambia la partida' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    const choice = options && options.announce;
    if (choice === 'voice' || choice === 'text') this.announce = choice;
    const speed = Number(options && options.speedMs);
    if (SPEEDS.includes(speed)) this.speedMs = speed;
    const how = this.announce === 'text' ? 'en pantalla' : 'en voz';
    const pace = this.speedMs === 2400 ? 'lenta' : this.speedMs === 1000 ? 'rápida' : 'normal';
    this.pushEvent(`La cuenta irá ${how}, ${pace}`);
    return { ok: true };
  }

  stepCall() {
    this.callAt = (this.callAt + 1) % CALLS.length;
    this.callSeq = (this.callSeq || 0) + 1;
    this.callNextAt = 0;
    if (this.status === 'playing') this.phase = 'play';
    this.touched = Date.now();
  }

  beginGap() {
    this.phase = 'gap';
    this.callNextAt = Date.now() + this.speedMs;
    this.touched = Date.now();
  }

  leaveSlap(playedBy, effect) {
    this.phase = 'play';
    this.slap = null;
    const result = this.afterPlay(playedBy, effect);
    if (this.status === 'playing') this.beginGap();
    return result;
  }

  deal() {
    const deck = shuffle(spanishDeck());
    for (const id of this.order) this.decks[id] = [];
    this.pile = [];
    this.callAt = 0;
    this.callSeq = 1;
    this.callNextAt = 0;
    this.phase = 'play';
    this.slap = null;
    const first = this.nextOf(this.dealerId);
    const start = this.order.indexOf(first);
    let step = 0;
    while (deck.length) {
      const id = this.order[(start + step) % this.order.length];
      this.decks[id].push(deck.pop());
      step += 1;
    }
    this.turnId = first;
    this.status = 'playing';
    this.pushEvent(this.announce === 'text'
      ? 'Empieza en uno. La cuenta se lee y espera a que destapen'
      : 'Empieza en uno. La cuenta se oye y espera a que destapen');
  }

  callRank() {
    return CALLS[this.callAt % CALLS.length];
  }

  play(playerId) {
    if (this.status !== 'playing') return { error: 'Ahora no se juega' };
    if (this.phase !== 'play') return { error: 'Primero hay que poner la mano' };
    if (playerId !== this.turnId) return { error: 'No es tu turno' };
    const deck = this.decks[playerId] || [];
    if (!deck.length) return { error: 'No te quedan cartas' };
    const card = deck.shift();
    if (!isCard(card)) return { error: 'Carta que no vale' };
    this.pile.push(card);
    const call = this.callRank();
    const matched = rankOf(card) === call;
    if (matched) {
      this.phase = 'slap';
      this.slap = {
        openedAt: Date.now(),
        hits: {},
        playedBy: playerId,
        call,
        card,
      };
      this.pushEvent(`${this.nameOf(playerId)} destapa ${cardName(card)}. ¡Coincide!`);
      return { ok: true, effect: 'slap', slap: true };
    }
    this.pushEvent(`${this.nameOf(playerId)} destapa ${cardName(card)}`);
    const result = this.afterPlay(playerId, '');
    if (this.status === 'playing') this.beginGap();
    return result;
  }

  mano(playerId) {
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    if (this.status !== 'playing') return { error: 'Ahora no se juega' };
    if (this.phase === 'slap') {
      if (!this.slap.hits[playerId]) this.slap.hits[playerId] = Date.now();
      const contenders = this.connectedIds();
      if (contenders.length >= 2 && contenders.every((id) => this.slap.hits[id])) return this.resolveSlap();
      return { ok: true };
    }
    if (!this.pile.length) return { error: 'No hay cartas en la mesa' };
    const count = this.pile.length;
    this.givePile(playerId);
    this.pushEvent(`${this.nameOf(playerId)} pone la mano sin coincidir y se lleva ${count}`);
    return { ok: true, effect: 'badslap' };
  }

  noteDisconnect() {
    if (this.phase !== 'slap' || !this.slap) return null;
    const contenders = this.connectedIds();
    if (contenders.length < 2) return this.resolveSlap();
    if (contenders.every((id) => this.slap.hits[id])) return this.resolveSlap();
    return null;
  }

  resolveSlap() {
    if (this.phase !== 'slap' || !this.slap) return { ok: true };
    const playedBy = this.slap.playedBy;
    const contenders = this.connectedIds();
    if (contenders.length < 2) {
      this.pushEvent('No hay bastantes manos: el montón se queda');
      return this.leaveSlap(playedBy, '');
    }
    const start = Math.max(0, this.order.indexOf(playedBy));
    const ranked = contenders.map((id) => ({
      id,
      hit: this.slap.hits[id],
      seat: (this.order.indexOf(id) - start + this.order.length) % this.order.length,
    }));
    ranked.sort((a, b) => {
      const aMiss = a.hit == null;
      const bMiss = b.hit == null;
      if (aMiss !== bMiss) return aMiss ? 1 : -1;
      if (!aMiss && a.hit !== b.hit) return a.hit - b.hit;
      return a.seat - b.seat;
    });
    const slow = ranked[ranked.length - 1];
    const count = this.pile.length;
    this.givePile(slow.id);
    this.pushEvent(`${this.nameOf(slow.id)} llega el último y se lleva ${count}`);
    return this.leaveSlap(playedBy, 'slap');
  }

  givePile(id) {
    if (!this.decks[id]) this.decks[id] = [];
    this.decks[id].push(...this.pile);
    this.pile = [];
  }

  afterPlay(playedBy, effect) {
    if (this.players.has(playedBy) && !(this.decks[playedBy] || []).length) {
      return this.finish(playedBy);
    }
    const start = this.players.has(playedBy) ? this.nextOf(playedBy) : this.order[0];
    this.turnId = this.playerWithCards(start);
    if (!this.turnId && this.order.length) {
      this.status = 'finished';
      this.winnerIds = this.order.slice(0, 1);
      this.turnId = null;
    }
    return { ok: true, effect: effect || '' };
  }

  finish(playerId) {
    this.status = 'finished';
    this.phase = 'play';
    this.slap = null;
    this.turnId = null;
    this.winnerIds = [playerId];
    this.pushEvent(`${this.nameOf(playerId)} se queda sin cartas`);
    return { ok: true, effect: 'win' };
  }

  snapshot(viewerId) {
    const you = this.players.get(viewerId);
    const call = this.phase === 'slap' && this.slap ? this.slap.call : this.callRank();
    const top = this.pile.length ? this.pile.slice(-4) : [];
    return {
      game: 'figuras',
      code: this.code,
      status: this.status,
      hostId: this.hostId,
      youAreHost: viewerId === this.hostId,
      yourId: viewerId,
      yourName: you ? you.name : '',
      phase: this.phase,
      dealerId: this.dealerId,
      turnId: this.turnId,
      yourTurn: viewerId === this.turnId && this.phase === 'play',
      call,
      callWord: CALL_NAME[call] || '',
      prevWord: (this.callSeq || 0) > 1
        ? (CALL_NAME[CALLS[(this.callAt - 1 + CALLS.length) % CALLS.length]] || '')
        : '',
      callSeq: this.callSeq || 0,
      announce: this.announce,
      speedMs: this.speedMs,
      pile: top,
      pileCount: this.pile.length,
      yourCount: (this.decks[viewerId] || []).length,
      slapUntil: this.slap ? this.slap.openedAt + this.slapMs : 0,
      slapMsLeft: this.slap ? Math.max(0, this.slap.openedAt + this.slapMs - Date.now()) : 0,
      youSlapped: !!(this.slap && this.slap.hits[viewerId]),
      players: this.order.map((id) => {
        const player = this.players.get(id);
        const cards = (this.decks[id] || []).length;
        return {
          id,
          name: player.name,
          connected: player.connected,
          isYou: id === viewerId,
          isHost: id === this.hostId,
          isDealer: id === this.dealerId,
          isTurn: id === this.turnId,
          score: cards,
          hand: cards,
        };
      }),
      stake: this.stake,
      pot: this.pot,
      prizeText: this.prizeText,
      winnerIds: this.winnerIds.slice(),
      events: this.events.slice(0, 8).map((event) => event.text),
    };
  }

  toJSON() {
    return {
      game: 'figuras',
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      phase: this.phase,
      dealerId: this.dealerId,
      turnId: this.turnId,
      decks: this.decks,
      pile: this.pile,
      callAt: this.callAt,
      callSeq: this.callSeq,
      callNextAt: this.callNextAt,
      announce: this.announce,
      speedMs: this.speedMs,
      slap: this.slap,
      stake: this.stake,
      pot: this.pot,
      potPaid: this.potPaid,
      prizeText: this.prizeText,
      winnerIds: this.winnerIds,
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
    if (!data || data.game !== 'figuras' || !Array.isArray(data.players) || !data.players.length) return null;
    const host = data.players.find((player) => player.id === data.hostId) || data.players[0];
    if (!host || !host.id || !host.name) return null;
    const room = new FigurasRoom(data.code, { id: host.id, name: String(host.name).slice(0, 18), connected: false });
    room.events = [];
    room.order = [];
    room.players.clear();
    room.decks = {};
    for (const raw of data.players) {
      if (!raw || !raw.id || !raw.name || room.players.size >= MAX_PLAYERS) continue;
      room.players.set(raw.id, {
        id: raw.id,
        name: String(raw.name).slice(0, 18),
        socketId: null,
        connected: false,
      });
      room.order.push(raw.id);
      room.decks[raw.id] = [];
    }
    if (!room.players.size) return null;
    if (!room.players.has(room.hostId)) room.hostId = room.order[0];
    room.status = ['lobby', 'playing', 'finished'].includes(data.status) ? data.status : 'lobby';
    room.phase = data.phase === 'slap' ? 'slap' : data.phase === 'gap' ? 'gap' : 'play';
    room.dealerId = room.players.has(data.dealerId) ? data.dealerId : room.order[0];
    room.turnId = room.players.has(data.turnId) ? data.turnId : null;
    room.pile = Array.isArray(data.pile) ? data.pile.filter(isCard) : [];
    room.callAt = Number.isInteger(data.callAt) ? data.callAt % CALLS.length : 0;
    room.announce = data.announce === 'text' ? 'text' : 'voice';
    room.speedMs = SPEEDS.includes(Number(data.speedMs)) ? Number(data.speedMs) : 1600;
    room.callSeq = Number(data.callSeq) || 0;
    room.callNextAt = Number(data.callNextAt) || 0;
    room.winnerIds = Array.isArray(data.winnerIds) ? data.winnerIds.filter((id) => room.players.has(id)) : [];
    room.pot = Number(data.pot) || 0;
    room.potPaid = !!data.potPaid;
    room.prizeText = typeof data.prizeText === 'string' ? data.prizeText.slice(0, 80) : '';
    room.events = Array.isArray(data.events) ? data.events.slice(0, 40) : [];
    room.createdAt = data.createdAt || Date.now();
    room.touched = Date.now();
    for (const id of room.order) {
      room.decks[id] = Array.isArray(data.decks && data.decks[id]) ? data.decks[id].filter(isCard) : [];
    }
    if (room.phase === 'slap' && data.slap && data.slap.playedBy) {
      const hits = {};
      const rawHits = data.slap.hits || {};
      for (const id of Object.keys(rawHits)) {
        if (room.players.has(id)) hits[id] = Number(rawHits[id]) || 0;
      }
      room.slap = {
        openedAt: Number(data.slap.openedAt) || Date.now(),
        hits,
        playedBy: data.slap.playedBy,
        call: CALLS.includes(data.slap.call) ? data.slap.call : room.callRank(),
        card: isCard(data.slap.card) ? data.slap.card : (room.pile[room.pile.length - 1] || null),
      };
    } else {
      room.phase = room.phase === 'slap' ? 'play' : room.phase;
      room.slap = null;
    }
    if (room.phase === 'play') room.callNextAt = 0;
    if (room.status === 'playing' && room.phase === 'gap' && !room.callNextAt) {
      room.callNextAt = Date.now() + room.speedMs;
    }
    return room;
  }
}

function selfTest() {
  function assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  const ana = { id: 'ana', name: 'Ana' };
  const luis = { id: 'luis', name: 'Luis' };
  const room = new FigurasRoom('FIGU', ana);
  room.admit(luis);
  assert(!room.start('luis').ok, 'solo empieza el anfitrión');
  assert(!room.start('ana').error, 'empiezan dos');
  assert(room.decks.ana.length + room.decks.luis.length === 40, 'se reparte la baraja');
  assert(Math.abs(room.decks.ana.length - room.decks.luis.length) <= 1, 'el reparto es parejo');
  assert(room.turnId === 'luis', 'empieza quien está a la derecha del que reparte');

  room.decks.ana = ['oros:2', 'copas:4'];
  room.decks.luis = ['espadas:5', 'bastos:3'];
  room.pile = [];
  room.callAt = 0;
  room.turnId = 'ana';
  room.phase = 'play';
  room.status = 'playing';
  const miss = room.play('ana');
  assert(!miss.error && room.phase === 'gap' && room.callAt === 0, 'el dos no coincide y la cuenta se queda en uno');
  assert(room.pile[0] === 'oros:2' && room.turnId === 'luis', 'la carta queda y pasa el turno');

  room.callAt = 0;
  room.turnId = 'luis';
  room.phase = 'play';
  room.decks.luis = ['oros:1', 'copas:2'];
  const hit = room.play('luis');
  assert(hit.effect === 'slap' && room.phase === 'slap', 'el as coincide con uno');
  room.slap.hits.ana = 10;
  room.slap.hits.luis = 30;
  const resolved = room.resolveSlap();
  assert(resolved.effect === 'slap', 'se resuelve la mano');
  assert(room.pile.length === 0 && room.decks.luis.includes('oros:1'), 'el último se lleva el montón');
  assert(room.decks.ana.includes('copas:4'), 'a Ana no se le devuelven las suyas');

  room.pile = ['oros:5', 'copas:6'];
  room.phase = 'play';
  const penalty = room.mano('ana');
  assert(penalty.effect === 'badslap' && room.decks.ana.includes('oros:5'), 'la mano en falso se lleva el montón');
  assert(room.mano('ana').error, 'sin montón no hay pena');

  room.decks.ana = ['bastos:4'];
  room.decks.luis = ['copas:7'];
  room.pile = [];
  room.callAt = 0;
  room.turnId = 'ana';
  room.phase = 'play';
  room.status = 'playing';
  room.winnerIds = [];
  const won = room.play('ana');
  assert(won.effect === 'win' && room.status === 'finished' && room.winnerIds[0] === 'ana', 'sin cartas, gana');

  const tight = new FigurasRoom('FIN', ana);
  tight.admit(luis);
  tight.start('ana');
  tight.decks.ana = ['oros:1'];
  tight.decks.luis = ['copas:3'];
  tight.pile = [];
  tight.callAt = 0;
  tight.turnId = 'ana';
  tight.phase = 'play';
  tight.status = 'playing';
  tight.play('ana');
  tight.slap.hits.ana = 5;
  tight.slap.hits.luis = 40;
  const still = tight.resolveSlap();
  assert(still.effect === 'win' && tight.winnerIds[0] === 'ana', 'si no eres el último, la última carta gana');

  const pace = new FigurasRoom('RITMO', ana);
  pace.admit(luis);
  assert(pace.setOptions('luis', { announce: 'text', speedMs: 1000 }).error, 'solo el anfitrión elige la cuenta');
  assert(!pace.setOptions('ana', { announce: 'text', speedMs: 1000 }).error, 'se elige pantalla y rápida');
  assert(pace.announce === 'text' && pace.speedMs === 1000, 'queda guardada la cuenta');
  pace.start('ana');
  pace.decks.ana = ['oros:2', 'copas:5'];
  pace.decks.luis = ['copas:3', 'espadas:4'];
  pace.turnId = 'ana';
  pace.callAt = 0;
  pace.phase = 'play';
  pace.status = 'playing';
  pace.play('ana');
  assert(pace.callAt === 0 && pace.phase === 'gap' && pace.turnId === 'luis', 'destapar no cambia la cuenta');
  assert(pace.play('luis').error, 'no se destapa hasta la siguiente palabra');
  pace.stepCall();
  assert(pace.callAt === 1 && pace.phase === 'play' && !pace.callNextAt, 'después de destapar, la cuenta sigue');
  assert(pace.snapshot('ana').prevWord === 'uno', 'se recuerda la cuenta anterior');

  const gone = new FigurasRoom('SALE', ana);
  gone.admit(luis);
  gone.status = 'playing';
  gone.pot = 20;
  gone.extract('luis');
  assert(gone.status === 'finished' && gone.winnerIds[0] === 'ana', 'si se queda uno, gana');
  assert(gone.events.some((event) => /Ana se lleva el bote de 20/.test(event.text)), 'se dice quién se lleva el bote');
  pace.callAt = 9;
  pace.stepCall();
  assert(pace.callAt === 0, 'después del rey se vuelve a uno');

  const saved = FigurasRoom.fromJSON(room.toJSON());
  assert(saved && saved.status === 'finished' && saved.winnerIds[0] === 'ana', 'la sala se guarda');

  const waiting = new FigurasRoom('WAIT', ana);
  assert(waiting.start('ana').error, 'hacen falta dos');
}

if (require.main === module) {
  selfTest();
  console.log('Sota, caballo y rey: ok');
}

module.exports = {
  FigurasRoom,
  CALLS,
  CALL_NAME,
  SLAP_MS,
  SPEEDS,
  MIN_PLAYERS,
  MAX_PLAYERS,
};
