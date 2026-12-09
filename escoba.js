// Escoba del 15. Baraja de 40, de 2 a 4 jugadores, también por parejas.
// Cada carta vale su número; la sota vale 8, el caballo 9 y el rey 10.
// Se captura sumando exactamente 15. Vaciar la mesa es una escoba.
// Al cerrar la mano: escobas, mayoría de cartas, mayoría de oros,
// el siete de oros y mayoría de sietes. Empate en una mayoría: nadie suma.
// Gana quien llega a 15 (o a 21, si se pacta).

const {
  cardName, escobaValue, isCard, rankOf, sameCards, shuffle, spanishDeck, suitOf,
} = require('./cards');

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;

function captures(card, table) {
  const need = 15 - escobaValue(card);
  const found = [];
  if (need <= 0 || !table.length) return found;
  const cards = table.slice().sort((a, b) => escobaValue(a) - escobaValue(b) || (a < b ? -1 : 1));
  const take = [];
  function walk(start, remain) {
    if (remain === 0) {
      found.push(take.slice());
      return;
    }
    for (let i = start; i < cards.length; i++) {
      const value = escobaValue(cards[i]);
      if (value > remain) break;
      if (i > start && cards[i] === cards[i - 1]) continue;
      take.push(cards[i]);
      walk(i + 1, remain - value);
      take.pop();
    }
  }
  walk(0, need);
  return found;
}

// Las cuatro cartas iniciales se las lleva quien reparte si forman
// un grupo de 15 o dos grupos de 15. No se recogen combinaciones parciales.
function initialSweeps(table) {
  if (!table || table.length !== 4) return null;
  const values = table.map(escobaValue);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total === 15) return { groups: [table.slice()], escobas: 1 };
  if (total !== 30) return null;
  for (let mask = 1; mask < 15; mask++) {
    if ((mask & 1) === 0) continue;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < 4; i++) {
      if (mask & (1 << i)) {
        sum += values[i];
        count += 1;
      }
    }
    if (sum !== 15 || count === 4) continue;
    const first = [];
    const second = [];
    for (let i = 0; i < 4; i++) (mask & (1 << i) ? first : second).push(table[i]);
    return { groups: [first, second], escobas: 2 };
  }
  return null;
}

function groupOf(ids, captured, escobas) {
  const cards = [];
  let sweeps = 0;
  for (const id of ids) {
    cards.push(...(captured[id] || []));
    sweeps += escobas[id] || 0;
  }
  return {
    ids,
    cards,
    escobas: sweeps,
    oros: cards.filter((card) => suitOf(card) === 'oros').length,
    sevens: cards.filter((card) => rankOf(card) === 7).length,
    sieteOros: cards.includes('oros:7'),
  };
}

function majorityPoint(groups, key) {
  let best = 0;
  for (const group of groups) best = Math.max(best, group[key]);
  if (best <= 0) return [];
  const winners = groups.filter((group) => group[key] === best);
  return winners.length === 1 ? winners : [];
}

function scoreGroups(groups) {
  const cardsPoint = new Set(majorityPoint(groups, 'cards').map((group) => group.ids.join(',')));
  const orosPoint = new Set(majorityPoint(groups, 'oros').map((group) => group.ids.join(',')));
  const sevensPoint = new Set(majorityPoint(groups, 'sevens').map((group) => group.ids.join(',')));
  return groups.map((group) => {
    const key = group.ids.join(',');
    const points = {
      escobas: group.escobas,
      cartas: cardsPoint.has(key) ? 1 : 0,
      oros: orosPoint.has(key) ? 1 : 0,
      sietes: sevensPoint.has(key) ? 1 : 0,
      sieteOros: group.sieteOros ? 1 : 0,
    };
    const total = points.escobas + points.cartas + points.oros + points.sietes + points.sieteOros;
    return { ...group, points, total };
  });
}

class EscobaRoom {
  constructor(code, host) {
    this.game = 'escoba';
    this.code = code;
    this.maxPlayers = MAX_PLAYERS;
    this.players = new Map();
    this.order = [];
    this.hostId = host.id;
    this.status = 'lobby';
    this.target = 15;
    this.pairs = false;
    this.dealerId = host.id;
    this.turnId = null;
    this.deck = [];
    this.table = [];
    this.hands = {};
    this.captured = {};
    this.escobas = {};
    this.scores = {};
    this.lastCapture = null;
    this.report = null;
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
    this.scores[player.id] = 0;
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
    this.players.delete(playerId);
    this.order = this.order.filter((id) => id !== playerId);
    delete this.hands[playerId];
    delete this.captured[playerId];
    delete this.escobas[playerId];
    delete this.scores[playerId];
    if (this.dealerId === playerId) this.dealerId = this.order[0] || null;
    if (this.players.size === 0) return { refund: 0, empty: true };
    if (this.hostId === playerId) {
      this.hostId = this.order[0];
      this.pushEvent(`${this.nameOf(this.hostId)} pasa a ser anfitrión`);
    }
    const stake = this.stake || 10;
    const live = this.status === 'playing' || this.status === 'scoring';
    if (live && this.order.length < MIN_PLAYERS) {
      this.status = 'finished';
      this.winnerIds = this.order.slice();
      this.turnId = null;
      const who = this.winnerIds.map((id) => this.nameOf(id)).join(' y ');
      const text = who && this.pot > 0
        ? `${name} se va. ${who} se lleva el bote de ${this.pot} monedas.`
        : `${name} se va y se acaba la partida.`;
      this.report = { void: true, rows: [], text };
      this.pushEvent(text);
    } else if (this.status === 'playing') {
      this.turnId = null;
      this.status = 'scoring';
      const pairsNote = this.pairs && this.order.length !== 4 ? ' Se deja de jugar por parejas.' : '';
      const text = `${name} se va y deja sus ${stake} monedas en la mesa. Esta mano no cuenta.${pairsNote} El bote sigue en ${this.pot}.`;
      this.report = { void: true, rows: [], text };
      this.pushEvent(text);
    } else if (live && this.pot > 0) {
      if (wasTurn) this.turnId = null;
      this.pushEvent(`${name} se va y deja su apuesta. El bote sigue en ${this.pot} monedas.`);
    } else {
      if (wasTurn) this.turnId = null;
      this.pushEvent(`${name} sale de la sala`);
    }
    if (this.pairs && this.order.length !== 4) this.pairs = false;
    return { refund: 0, empty: false };
  }

  setOptions(playerId, options) {
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión cambia la partida' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    const target = Number(options && options.target);
    if (target === 15 || target === 21) this.target = target;
    if (options && typeof options.pairs === 'boolean') this.pairs = options.pairs;
    if (this.pairs && this.order.length > 4) this.pairs = false;
    this.pushEvent(this.pairs ? `Partida a ${this.target}, por parejas` : `Partida a ${this.target}`);
    return { ok: true };
  }

  start(playerId) {
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión puede empezar' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    if (this.order.length < MIN_PLAYERS) return { error: 'Hacen falta al menos 2 jugadores' };
    if (this.pairs && this.order.length !== 4) return { error: 'Las parejas se juegan entre 4' };
    for (const id of this.order) this.scores[id] = 0;
    this.dealerId = this.hostId;
    this.winnerIds = [];
    this.beginHand();
    return { ok: true };
  }

  nextHand(playerId) {
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    if (this.status === 'finished') return this.newRound(playerId);
    if (this.status !== 'scoring') return { error: 'Todavía se está jugando la mano' };
    if (this.order.length < MIN_PLAYERS) return { error: 'No quedáis bastantes para seguir' };
    if (this.pairs && this.order.length !== 4) this.pairs = false;
    this.dealerId = this.nextOf(this.dealerId);
    this.beginHand();
    return { ok: true };
  }

  newRound(playerId) {
    if (playerId !== this.hostId && this.status !== 'finished') {
      return { error: 'Solo el anfitrión puede abrir otra partida' };
    }
    if (this.status === 'playing') return { error: 'Hay una mano en curso' };
    if (this.order.length < MIN_PLAYERS) {
      this.status = 'lobby';
      this.report = null;
      this.pot = 0;
      this.potPaid = false;
      this.prizeText = '';
      return { ok: true };
    }
    for (const id of this.order) this.scores[id] = 0;
    this.winnerIds = [];
    this.report = null;
    this.pot = 0;
    this.potPaid = false;
    this.prizeText = '';
    this.status = 'lobby';
    this.turnId = null;
    this.table = [];
    this.deck = [];
    this.pushEvent('Nueva partida');
    return { ok: true };
  }

  nextOf(id) {
    const index = this.order.indexOf(id);
    if (index < 0) return this.order[0];
    return this.order[(index + 1) % this.order.length];
  }

  beginHand(preset) {
    this.deck = (preset || shuffle(spanishDeck())).slice();
    this.table = [];
    this.hands = {};
    this.captured = {};
    this.escobas = {};
    this.lastCapture = null;
    this.report = null;
    for (const id of this.order) {
      this.hands[id] = [];
      this.captured[id] = [];
      this.escobas[id] = 0;
    }
    this.dealBatch();
    this.table = this.deck.splice(0, 4);
    const sweep = initialSweeps(this.table);
    if (sweep) {
      this.captured[this.dealerId].push(...this.table);
      this.escobas[this.dealerId] += sweep.escobas;
      this.table = [];
      this.lastCapture = this.dealerId;
      const noun = sweep.escobas === 1 ? 'escoba' : 'escobas';
      this.pushEvent(`${this.nameOf(this.dealerId)} se lleva la salida: ${sweep.escobas} ${noun}`);
    }
    this.turnId = this.nextOf(this.dealerId);
    this.status = 'playing';
    this.pushEvent('Empieza la mano');
  }

  dealBatch() {
    const first = this.nextOf(this.dealerId);
    const start = this.order.indexOf(first);
    for (let round = 0; round < 3; round++) {
      for (let step = 0; step < this.order.length; step++) {
        const id = this.order[(start + step) % this.order.length];
        this.hands[id].push(this.deck.shift());
      }
    }
  }

  handsEmpty() {
    return this.order.every((id) => this.hands[id].length === 0);
  }

  play(playerId, card, take) {
    if (this.status !== 'playing') return { error: 'Ahora no se juega' };
    if (playerId !== this.turnId) return { error: 'No es tu turno' };
    if (!isCard(card) || !(this.hands[playerId] || []).includes(card)) {
      return { error: 'Esa carta no está en tu mano' };
    }
    const requested = Array.isArray(take) ? take.filter(isCard) : [];
    const options = captures(card, this.table);
    let chosen = null;
    if (requested.length) {
      chosen = options.find((option) => sameCards(option, requested)) || null;
      if (!chosen) return { error: 'Esas cartas no suman 15' };
    } else if (options.length) {
      return { error: 'Con esa carta puedes sumar 15: elige cuáles te llevas' };
    }

    this.hands[playerId] = this.hands[playerId].filter((item) => item !== card);
    let swept = false;
    if (chosen) {
      const taken = new Set(chosen);
      this.table = this.table.filter((item) => !taken.has(item));
      this.captured[playerId].push(card, ...chosen);
      this.lastCapture = playerId;
      swept = this.table.length === 0;
      if (swept) {
        this.escobas[playerId] += 1;
        this.pushEvent(`${this.nameOf(playerId)} hace escoba`);
      } else {
        this.pushEvent(`${this.nameOf(playerId)} se lleva ${1 + chosen.length} cartas`);
      }
    } else {
      this.table.push(card);
      this.pushEvent(`${this.nameOf(playerId)} deja el ${cardName(card)}`);
    }

    if (this.handsEmpty()) {
      if (this.deck.length) {
        this.dealBatch();
        this.turnId = this.nextOf(this.dealerId);
        this.pushEvent('Otras tres cartas');
      } else {
        this.finishHand();
      }
    } else {
      this.turnId = this.nextOf(playerId);
    }
    return { ok: true, effect: swept ? 'escoba' : '' };
  }

  teams() {
    if (this.pairs && this.order.length === 4) {
      return [
        { id: 'A', name: 'Pareja 1', ids: [this.order[0], this.order[2]] },
        { id: 'B', name: 'Pareja 2', ids: [this.order[1], this.order[3]] },
      ];
    }
    return this.order.map((id) => ({ id, name: this.nameOf(id), ids: [id] }));
  }

  finishHand() {
    if (this.table.length && this.lastCapture && this.captured[this.lastCapture]) {
      this.captured[this.lastCapture].push(...this.table);
      this.pushEvent(`${this.nameOf(this.lastCapture)} se lleva lo que queda en la mesa`);
      this.table = [];
    }
    const scored = scoreGroups(this.teams().map((team) => groupOf(team.ids, this.captured, this.escobas)));
    const rows = [];
    for (const group of scored) {
      for (const id of group.ids) {
        this.scores[id] = (this.scores[id] || 0) + group.total;
        rows.push({
          id,
          name: this.nameOf(id),
          team: group.name,
          cards: group.cards.length,
          oros: group.oros,
          sevens: group.sevens,
          sieteOros: group.sieteOros,
          escobas: group.escobas,
          points: group.points,
          hand: group.total,
          total: this.scores[id],
        });
      }
    }
    this.report = { void: false, rows };
    this.turnId = null;
    const contenders = scored.filter((group) => (this.scores[group.ids[0]] || 0) >= this.target);
    if (!contenders.length) {
      this.status = 'scoring';
      this.pushEvent('Mano contada');
      return;
    }
    contenders.sort((a, b) => {
      const scoreA = this.scores[a.ids[0]] || 0;
      const scoreB = this.scores[b.ids[0]] || 0;
      return scoreB - scoreA
        || b.escobas - a.escobas
        || Number(b.sieteOros) - Number(a.sieteOros)
        || b.oros - a.oros
        || b.sevens - a.sevens
        || b.cards.length - a.cards.length;
    });
    const best = contenders[0];
    const second = contenders[1];
    const tied = second && (this.scores[second.ids[0]] || 0) === (this.scores[best.ids[0]] || 0)
      && second.escobas === best.escobas
      && second.sieteOros === best.sieteOros
      && second.oros === best.oros
      && second.sevens === best.sevens
      && second.cards.length === best.cards.length;
    if (tied) {
      this.status = 'scoring';
      const potNote = this.pot > 0 ? ` El bote de ${this.pot} sigue en la mesa.` : '';
      this.pushEvent(`Empate a ${this.scores[best.ids[0]]}. Se juega otra mano.${potNote}`);
      return;
    }
    this.status = 'finished';
    this.winnerIds = best.ids.slice();
    this.pushEvent(`Gana ${best.ids.map((id) => this.nameOf(id)).join(' y ')}`);
  }

  pileStats(id) {
    const cards = this.captured[id] || [];
    return {
      cards: cards.length,
      oros: cards.filter((card) => suitOf(card) === 'oros').length,
      sevens: cards.filter((card) => rankOf(card) === 7).length,
      sieteOros: cards.includes('oros:7'),
      escobas: this.escobas[id] || 0,
    };
  }

  snapshot(viewerId) {
    const you = this.players.get(viewerId);
    const teams = this.teams();
    let options = [];
    if (this.status === 'playing' && viewerId === this.turnId) {
      for (const card of this.hands[viewerId] || []) {
        options.push({
          card,
          takes: captures(card, this.table),
        });
      }
    }
    return {
      game: 'escoba',
      code: this.code,
      status: this.status,
      hostId: this.hostId,
      youAreHost: viewerId === this.hostId,
      yourId: viewerId,
      yourName: you ? you.name : '',
      target: this.target,
      pairs: this.pairs && this.order.length === 4,
      pairsWanted: this.pairs,
      dealerId: this.dealerId,
      turnId: this.turnId,
      yourTurn: viewerId === this.turnId,
      table: this.table.slice(),
      yourHand: (this.hands[viewerId] || []).slice(),
      options,
      deck: this.deck.length,
      teams: teams.map((team) => ({
        id: team.id,
        name: team.name,
        ids: team.ids,
        score: this.scores[team.ids[0]] || 0,
      })),
      players: this.order.map((id) => {
        const player = this.players.get(id);
        return {
          id,
          name: player.name,
          connected: player.connected,
          isYou: id === viewerId,
          isHost: id === this.hostId,
          isDealer: id === this.dealerId,
          isTurn: id === this.turnId,
          score: this.scores[id] || 0,
          hand: (this.hands[id] || []).length,
          ...this.pileStats(id),
        };
      }),
      report: this.report,
      stake: this.stake,
      pot: this.pot,
      prizeText: this.prizeText,
      winnerIds: this.winnerIds.slice(),
      events: this.events.slice(0, 8).map((event) => event.text),
    };
  }

  toJSON() {
    return {
      game: 'escoba',
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      target: this.target,
      pairs: this.pairs,
      dealerId: this.dealerId,
      turnId: this.turnId,
      deck: this.deck,
      table: this.table,
      hands: this.hands,
      captured: this.captured,
      escobas: this.escobas,
      scores: this.scores,
      lastCapture: this.lastCapture,
      report: this.report,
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
    if (!data || data.game !== 'escoba' || !Array.isArray(data.players) || !data.players.length) return null;
    const host = data.players.find((player) => player.id === data.hostId) || data.players[0];
    if (!host || !host.id || !host.name) return null;
    const room = new EscobaRoom(data.code, { id: host.id, name: String(host.name).slice(0, 18), connected: false });
    room.events = [];
    room.order = [];
    room.players.clear();
    room.scores = {};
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
    room.status = ['lobby', 'playing', 'scoring', 'finished'].includes(data.status) ? data.status : 'lobby';
    room.target = data.target === 21 ? 21 : 15;
    room.pairs = !!data.pairs && room.order.length === 4;
    room.dealerId = room.players.has(data.dealerId) ? data.dealerId : room.order[0];
    room.turnId = room.players.has(data.turnId) ? data.turnId : null;
    room.deck = Array.isArray(data.deck) ? data.deck.filter(isCard) : [];
    room.table = Array.isArray(data.table) ? data.table.filter(isCard) : [];
    room.lastCapture = room.players.has(data.lastCapture) ? data.lastCapture : null;
    room.winnerIds = Array.isArray(data.winnerIds) ? data.winnerIds.filter((id) => room.players.has(id)) : [];
    room.pot = Number(data.pot) || 0;
    room.potPaid = !!data.potPaid;
    room.prizeText = typeof data.prizeText === 'string' ? data.prizeText.slice(0, 80) : '';
    room.report = data.report || null;
    room.events = Array.isArray(data.events) ? data.events.slice(0, 40) : [];
    room.createdAt = data.createdAt || Date.now();
    room.touched = Date.now();
    for (const id of room.order) {
      room.hands[id] = Array.isArray(data.hands && data.hands[id]) ? data.hands[id].filter(isCard) : [];
      room.captured[id] = Array.isArray(data.captured && data.captured[id]) ? data.captured[id].filter(isCard) : [];
      room.escobas[id] = Number(data.escobas && data.escobas[id]) || 0;
      room.scores[id] = Number(data.scores && data.scores[id]) || 0;
    }
    return room;
  }
}

function selfTest() {
  function assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  assert(escobaValue('oros:10') === 8, 'la sota vale 8');
  assert(escobaValue('oros:11') === 9, 'el caballo vale 9');
  assert(escobaValue('oros:12') === 10, 'el rey vale 10');
  assert(escobaValue('oros:7') === 7, 'el siete vale 7');

  const rey = captures('oros:12', ['copas:5', 'espadas:4', 'bastos:1']);
  assert(rey.some((take) => sameCards(take, ['copas:5'])), 'rey + cinco = 15');
  const sota = captures('oros:10', ['copas:7', 'espadas:6', 'bastos:1']);
  assert(sota.some((take) => sameCards(take, ['copas:7'])), 'sota + siete = 15');
  const varias = captures('espadas:1', ['oros:7', 'copas:7', 'espadas:7', 'bastos:1']);
  assert(varias.length === 3, 'el as con tres sietes tiene tres formas de sumar 15');
  assert(captures('oros:5', ['oros:7', 'copas:7']).length === 0, 'cinco y sietes no llegan a 15');

  assert(initialSweeps(['oros:1', 'oros:2', 'oros:3', 'oros:11']).escobas === 1, 'cuatro cartas que suman 15');
  assert(initialSweeps(['oros:12', 'oros:5', 'copas:12', 'copas:5']).escobas === 2, 'dos grupos de 15');
  assert(initialSweeps(['oros:12', 'copas:12', 'espadas:12', 'bastos:12']) == null, 'cuatro reyes no se barren');
  assert(initialSweeps(['oros:7', 'copas:7', 'espadas:1', 'bastos:2']) == null, 'un 15 parcial no se lleva la mesa');

  const scored = scoreGroups([
    groupOf(['a'], { a: ['oros:7', 'oros:1', 'copas:7', 'espadas:1'] }, { a: 2 }),
    groupOf(['b'], { b: ['copas:1', 'espadas:2', 'bastos:3', 'bastos:7'] }, { b: 0 }),
  ]);
  assert(scored[0].total === 2 + 1 + 1 + 1, 'escobas, oros, sietes y siete de oros');
  assert(scored[0].points.cartas === 0 && scored[1].points.cartas === 0, 'empate a cartas: nadie suma');

  const tied = scoreGroups([
    groupOf(['a'], { a: ['oros:1', 'copas:2'] }, { a: 0 }),
    groupOf(['b'], { b: ['oros:3', 'bastos:2'] }, { b: 0 }),
  ]);
  assert(tied[0].points.oros === 0 && tied[1].points.oros === 0, 'empate a oros: nadie suma');

  const ana = { id: 'ana', name: 'Ana', connected: true };
  const luis = { id: 'luis', name: 'Luis', connected: true };
  const room = new EscobaRoom('ESCO', ana);
  room.admit(luis);
  room.events = [];
  const deck = spanishDeck();
  room.beginHand(deck);
  assert(room.hands.ana.length === 3 && room.hands.luis.length === 3, 'tres cartas');
  assert(room.table.length + room.captured.ana.length + room.captured.luis.length === 4, 'salen cuatro a la mesa');
  assert(room.turnId === 'luis', 'empieza quien está a la derecha del que reparte');

  let guard = 0;
  while (room.status === 'playing' && guard < 80) {
    guard += 1;
    const id = room.turnId;
    const hand = room.hands[id];
    let move = null;
    for (const card of hand) {
      const takes = captures(card, room.table);
      if (takes.length) {
        move = { card, take: takes[0] };
        break;
      }
    }
    if (!move) move = { card: hand[0], take: [] };
    const result = room.play(id, move.card, move.take);
    assert(!result.error, result.error || 'jugada');
  }
  assert(guard < 80, 'la mano termina');
  assert(room.status === 'scoring' || room.status === 'finished', 'hay recuento');
  const seen = new Set();
  for (const id of room.order) {
    for (const card of room.captured[id]) {
      assert(!seen.has(card), 'carta repetida');
      seen.add(card);
    }
  }
  for (const card of room.table) seen.add(card);
  assert(seen.size === 40, 'salen las 40 cartas');

  const bad = room.play('ana', 'oros:1', []);
  assert(bad.error, 'no se juega fuera de la mano');

  const match = new EscobaRoom('META', ana);
  match.admit(luis);
  match.target = 15;
  match.scores.ana = 14;
  match.scores.luis = 10;
  match.dealerId = 'ana';
  match.order = ['ana', 'luis'];
  match.captured = { ana: [], luis: [] };
  match.escobas = { ana: 1, luis: 0 };
  match.lastCapture = 'ana';
  match.table = ['oros:7'];
  match.status = 'playing';
  match.finishHand();
  assert(match.scores.ana >= 15 && match.status === 'finished', 'llegar al objetivo gana');
  assert(match.winnerIds.includes('ana'), 'gana Ana');

  const restored = EscobaRoom.fromJSON(match.toJSON());
  assert(restored && restored.scores.ana === match.scores.ana && restored.status === 'finished', 'la sala se guarda');

  const cuatro = new EscobaRoom('PARE', ana);
  cuatro.admit(luis);
  cuatro.admit({ id: 'nuria', name: 'Nuria' });
  cuatro.admit({ id: 'paco', name: 'Paco' });
  const opt = cuatro.setOptions('ana', { target: 21, pairs: true });
  assert(!opt.error && cuatro.pairs && cuatro.target === 21, 'se pactan parejas a 21');
  const started = cuatro.start('ana');
  assert(!started.error, started.error || 'empieza');
  assert(cuatro.teams()[0].ids.join() === 'ana,nuria', 'pareja 1: anfitrión y tercero');
  assert(cuatro.teams()[1].ids.join() === 'luis,paco', 'pareja 2: segundo y cuarto');

  const left = new EscobaRoom('SALE', ana);
  left.admit(luis);
  left.status = 'playing';
  left.pot = 20;
  left.extract('luis');
  assert(left.status === 'finished' && left.winnerIds[0] === 'ana', 'si se queda uno, gana la escoba');
  assert(left.events.some((event) => /Ana se lleva el bote de 20/.test(event.text)), 'se dice quién se lleva el bote');
}

if (require.main === module) {
  selfTest();
  console.log('Escoba: ok');
}

module.exports = {
  EscobaRoom,
  captures,
  initialSweeps,
  scoreGroups,
  MIN_PLAYERS,
  MAX_PLAYERS,
};
