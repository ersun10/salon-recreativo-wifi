// Chinchón con baraja española de 40. De 2 a 4 jugadores.
// Grupos de tres o cuatro del mismo número, y escaleras del mismo palo.
// El orden es as, 2, 3, 4, 5, 6, 7, sota, caballo y rey. El as no sigue al rey.
// En tu turno robas del mazo o del descarte y tiras una carta.
// No puedes devolver la carta que acabas de coger del descarte.
// Cierras si lo que te queda suelto suma 5 o menos. Con todo ligado, −10.
// Siete seguidas del mismo palo es chinchón y gana la partida.
// Los demás pueden colocar sus sueltas en las combinaciones de quien cierra.
// Las figuras sueltas valen 10. Quien pasa de 100 queda eliminado; 100 justo sigue.
// Gana el último que queda, o quien hace chinchón.

const {
  chinchonPoints, isCard, rankOf, rankOrder, shuffle, spanishDeck, suitOf,
} = require('./cards');

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const LIMIT = 100;

function pointsOf(cards) {
  let total = 0;
  for (const card of cards) total += chinchonPoints(card);
  return total;
}

function isSet(cards) {
  if (cards.length < 3 || cards.length > 4) return false;
  const rank = rankOf(cards[0]);
  const suits = new Set();
  for (const card of cards) {
    if (rankOf(card) !== rank) return false;
    if (suits.has(suitOf(card))) return false;
    suits.add(suitOf(card));
  }
  return true;
}

function isRun(cards) {
  if (cards.length < 3) return false;
  const suit = suitOf(cards[0]);
  const orders = [];
  for (const card of cards) {
    if (suitOf(card) !== suit) return false;
    orders.push(rankOrder(card));
  }
  orders.sort((a, b) => a - b);
  for (let i = 1; i < orders.length; i++) {
    if (orders[i] !== orders[i - 1] + 1) return false;
  }
  return true;
}

function isChinchon(cards) {
  return cards.length === 7 && isRun(cards);
}

function meldState(groups) {
  return groups.map((group) => {
    if (isSet(group)) return { kind: 'set', rank: rankOf(group[0]), n: group.length };
    const orders = group.map((card) => rankOrder(card)).sort((a, b) => a - b);
    return { kind: 'run', suit: suitOf(group[0]), lo: orders[0], hi: orders[orders.length - 1] };
  });
}

function canPlace(meld, card) {
  if (meld.kind === 'set') return rankOf(card) === meld.rank && meld.n < 4;
  const order = rankOrder(card);
  return suitOf(card) === meld.suit && (order === meld.lo - 1 || order === meld.hi + 1);
}

function placed(melds, index, card) {
  const copy = melds.map((meld) => ({ ...meld }));
  const meld = copy[index];
  if (meld.kind === 'set') {
    meld.n += 1;
    return copy;
  }
  const order = rankOrder(card);
  if (order < meld.lo) meld.lo = order;
  else meld.hi = order;
  let guard = 0;
  let changed = true;
  while (changed && guard < 8) {
    guard += 1;
    changed = false;
    for (let i = 0; i < copy.length && !changed; i++) {
      for (let j = i + 1; j < copy.length; j++) {
        const a = copy[i];
        const b = copy[j];
        if (a.kind !== 'run' || b.kind !== 'run' || a.suit !== b.suit) continue;
        if (a.hi + 1 < b.lo || b.hi + 1 < a.lo) continue;
        a.lo = Math.min(a.lo, b.lo);
        a.hi = Math.max(a.hi, b.hi);
        copy.splice(j, 1);
        changed = true;
        break;
      }
    }
  }
  return copy;
}

function layOff(loose, foreignMelds) {
  if (!loose.length) return { points: 0, left: [] };
  const base = meldState(foreignMelds || []);
  let best = { points: pointsOf(loose), left: loose.slice() };
  function walk(index, melds, kept) {
    if (pointsOf(kept) >= best.points) return;
    if (index === loose.length) {
      best = { points: pointsOf(kept), left: kept.slice() };
      return;
    }
    kept.push(loose[index]);
    walk(index + 1, melds, kept);
    kept.pop();
    for (let i = 0; i < melds.length; i++) {
      if (!canPlace(melds[i], loose[index])) continue;
      walk(index + 1, placed(melds, i, loose[index]), kept);
    }
  }
  walk(0, base, []);
  return best;
}

function arrange(cards, foreignMelds) {
  if (isChinchon(cards)) {
    return {
      points: 0,
      chinchon: true,
      melds: [cards.slice()],
      loose: [],
      laidOff: [],
    };
  }
  const list = cards.slice();
  const n = list.length;
  let best = {
    points: pointsOf(list),
    chinchon: false,
    melds: [],
    loose: list.slice(),
    laidOff: [],
  };
  function consider(melds, loose) {
    const outcome = layOff(loose, foreignMelds);
    if (outcome.points >= best.points) return;
    const left = new Set(outcome.left);
    best = {
      points: outcome.points,
      chinchon: false,
      melds: melds.map((meld) => meld.slice()),
      loose: outcome.left.slice(),
      laidOff: loose.filter((card) => !left.has(card)),
    };
  }
  function rec(melded, skipped, melds) {
    if (best.points === 0) return;
    const foreign = foreignMelds && foreignMelds.length;
    if (!foreign && pointsOf(list.filter((_, i) => skipped & (1 << i))) >= best.points) return;
    let first = -1;
    for (let i = 0; i < n; i++) {
      if ((melded & (1 << i)) === 0 && (skipped & (1 << i)) === 0) {
        first = i;
        break;
      }
    }
    if (first < 0) {
      consider(melds, list.filter((_, i) => skipped & (1 << i)));
      return;
    }
    rec(melded, skipped | (1 << first), melds);
    const rest = [];
    for (let i = first + 1; i < n; i++) {
      if ((melded & (1 << i)) === 0 && (skipped & (1 << i)) === 0) rest.push(i);
    }
    const max = 1 << rest.length;
    for (let mask = 0; mask < max; mask++) {
      const group = [list[first]];
      let bits = 1 << first;
      for (let bit = 0; bit < rest.length; bit++) {
        if ((mask & (1 << bit)) === 0) continue;
        group.push(list[rest[bit]]);
        bits |= 1 << rest[bit];
      }
      if (group.length < 3) continue;
      if (!isSet(group) && !isRun(group)) continue;
      melds.push(group);
      rec(melded | bits, skipped, melds);
      melds.pop();
    }
  }
  if (n) rec(0, 0, []);
  return best;
}

class ChinchonRoom {
  constructor(code, host) {
    this.game = 'chinchon';
    this.code = code;
    this.maxPlayers = MAX_PLAYERS;
    this.players = new Map();
    this.order = [];
    this.hostId = host.id;
    this.status = 'lobby';
    this.limit = LIMIT;
    this.dealerId = host.id;
    this.turnId = null;
    this.phase = 'lobby';
    this.stock = [];
    this.discard = [];
    this.hands = {};
    this.taken = null;
    this.reshuffles = 0;
    this.scores = {};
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
      eliminated: false,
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

  nextActive(id) {
    const index = Math.max(0, this.order.indexOf(id));
    for (let step = 1; step <= this.order.length; step++) {
      const cand = this.order[(index + step) % this.order.length];
      const player = this.players.get(cand);
      if (player && !player.eliminated) return cand;
    }
    return null;
  }

  activeIds() {
    return this.order.filter((id) => {
      const player = this.players.get(id);
      return player && !player.eliminated;
    });
  }

  extract(playerId) {
    const player = this.players.get(playerId);
    if (!player) return null;
    const name = player.name;
    const wasTurn = this.turnId === playerId;
    this.players.delete(playerId);
    this.order = this.order.filter((id) => id !== playerId);
    delete this.hands[playerId];
    delete this.scores[playerId];
    if (this.dealerId === playerId) this.dealerId = this.activeIds()[0] || this.order[0] || null;
    if (this.players.size === 0) return { refund: 0, empty: true };
    if (this.hostId === playerId) {
      this.hostId = this.order[0];
      this.pushEvent(`${this.nameOf(this.hostId)} pasa a ser anfitrión`);
    }
    const stake = this.stake || 10;
    const live = this.status === 'playing' || this.status === 'scoring';
    if (live) {
      const active = this.activeIds();
      if (active.length < MIN_PLAYERS) {
        this.status = 'finished';
        this.phase = 'over';
        this.turnId = null;
        this.winnerIds = active.slice();
        const who = active.length ? this.nameOf(active[0]) : '';
        const text = who && this.pot > 0
          ? `${name} se va. ${who} se lleva el bote de ${this.pot} monedas.`
          : `${name} se va y se acaba la partida.`;
        this.report = { void: false, chinchon: false, rows: [], text };
        this.pushEvent(text);
      } else if (this.status === 'playing') {
        this.voidHand(`${name} se va y deja sus ${stake} monedas en la mesa. Esta mano no cuenta. El bote sigue en ${this.pot}.`);
      } else {
        if (wasTurn) this.turnId = this.activeIds()[0] || null;
        this.pushEvent(this.pot > 0
          ? `${name} se va y deja su apuesta. El bote sigue en ${this.pot} monedas.`
          : `${name} sale de la sala`);
      }
    } else {
      if (wasTurn) this.turnId = this.activeIds()[0] || null;
      this.pushEvent(`${name} sale de la sala`);
    }
    return { refund: 0, empty: false };
  }

  start(playerId) {
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión puede empezar' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    if (this.order.length < MIN_PLAYERS) return { error: 'Hacen falta al menos 2 jugadores' };
    for (const id of this.order) {
      this.scores[id] = 0;
      this.players.get(id).eliminated = false;
    }
    this.dealerId = this.hostId;
    this.winnerIds = [];
    this.beginHand();
    return { ok: true };
  }

  nextHand(playerId) {
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    if (this.status === 'finished') return this.newRound(playerId);
    if (this.status !== 'scoring') return { error: 'Todavía se está jugando la mano' };
    if (this.activeIds().length < MIN_PLAYERS) return { error: 'No quedáis bastantes para seguir' };
    this.dealerId = this.nextActive(this.dealerId) || this.dealerId;
    this.beginHand();
    return { ok: true };
  }

  newRound(playerId) {
    if (playerId !== this.hostId && this.status !== 'finished') {
      return { error: 'Solo el anfitrión puede abrir otra partida' };
    }
    if (this.status === 'playing') return { error: 'Hay una mano en curso' };
    for (const player of this.players.values()) player.eliminated = false;
    for (const id of this.order) this.scores[id] = 0;
    this.winnerIds = [];
    this.report = null;
    this.pot = 0;
    this.potPaid = false;
    this.prizeText = '';
    this.hands = {};
    this.stock = [];
    this.discard = [];
    this.turnId = null;
    this.phase = 'lobby';
    this.status = 'lobby';
    this.pushEvent('Nueva partida');
    return { ok: true };
  }

  beginHand(preset) {
    const active = this.activeIds();
    this.stock = (preset || shuffle(spanishDeck())).slice();
    this.discard = [];
    this.hands = {};
    this.taken = null;
    this.reshuffles = 0;
    this.report = null;
    for (const id of active) this.hands[id] = [];
    const first = this.nextActive(this.dealerId);
    const start = this.order.indexOf(first);
    for (let round = 0; round < 7; round++) {
      for (let step = 0; step < this.order.length; step++) {
        const id = this.order[(start + step) % this.order.length];
        if (!this.hands[id]) continue;
        this.hands[id].push(this.stock.shift());
      }
    }
    this.discard.push(this.stock.shift());
    this.turnId = first;
    this.phase = 'draw';
    this.status = 'playing';
    this.pushEvent('Empieza la mano');
  }

  voidHand(text) {
    this.status = 'scoring';
    this.phase = 'score';
    this.turnId = null;
    this.taken = null;
    this.hands = {};
    this.report = { void: true, chinchon: false, rows: [], text };
    this.pushEvent(text);
  }

  refillStock() {
    if (this.stock.length) return 'ok';
    if (this.discard.length <= 1) return 'stuck';
    if (this.reshuffles >= 1) return 'void';
    const top = this.discard.pop();
    this.stock = shuffle(this.discard);
    this.discard = [top];
    this.reshuffles += 1;
    this.pushEvent('Se baraja el descarte y sigue el mazo');
    return 'ok';
  }

  draw(playerId, from) {
    if (this.status !== 'playing' || this.phase !== 'draw') return { error: 'Ahora no toca robar' };
    if (playerId !== this.turnId) return { error: 'No es tu turno' };
    let card = null;
    if (from === 'discard') {
      if (!this.discard.length) return { error: 'No hay descarte' };
      card = this.discard.pop();
      this.taken = card;
      this.pushEvent(`${this.nameOf(playerId)} coge del descarte`);
    } else if (from === 'stock') {
      const filled = this.refillStock();
      if (filled === 'void' || filled === 'stuck') {
        this.voidHand('El mazo se acaba por segunda vez. La mano no cuenta.');
        return { ok: true, effect: '' };
      }
      card = this.stock.shift();
      this.taken = null;
      this.pushEvent(`${this.nameOf(playerId)} roba del mazo`);
    } else {
      return { error: 'Elige de dónde robar' };
    }
    this.hands[playerId].push(card);
    this.phase = 'drop';
    return { ok: true };
  }

  drop(playerId, card, close) {
    if (this.status !== 'playing' || this.phase !== 'drop') return { error: 'Ahora no toca descartar' };
    if (playerId !== this.turnId) return { error: 'No es tu turno' };
    const hand = this.hands[playerId] || [];
    if (!isCard(card) || !hand.includes(card)) return { error: 'Esa carta no está en tu mano' };
    if (this.taken && card === this.taken) return { error: 'No puedes devolver la carta que acabas de coger' };
    const rest = hand.filter((item) => item !== card);
    if (close) return this.closeWith(playerId, card, rest);
    this.hands[playerId] = rest;
    this.discard.push(card);
    this.taken = null;
    this.phase = 'draw';
    this.turnId = this.nextActive(playerId);
    this.pushEvent(`${this.nameOf(playerId)} descarta`);
    return { ok: true };
  }

  closeWith(playerId, discard, rest) {
    const layout = arrange(rest, []);
    if (!layout.chinchon && layout.points > 5) {
      return { error: layout.points === 0 ? 'No puedes cerrar' : `Te sobran ${layout.points} puntos` };
    }
    this.hands[playerId] = rest;
    this.discard.push(discard);
    this.taken = null;
    this.turnId = null;
    if (layout.chinchon) {
      this.status = 'finished';
      this.phase = 'over';
      this.winnerIds = [playerId];
      this.report = {
        void: false,
        chinchon: true,
        text: `${this.nameOf(playerId)} hace chinchón y gana la partida`,
        rows: this.revealRows(playerId, layout, true),
      };
      this.pushEvent(`${this.nameOf(playerId)} hace chinchón`);
      return { ok: true, effect: 'chinchon' };
    }
    const delta = layout.points === 0 ? -10 : layout.points;
    this.scores[playerId] = (this.scores[playerId] || 0) + delta;
    const rows = [{
      id: playerId,
      name: this.nameOf(playerId),
      closer: true,
      chinchon: false,
      minusTen: delta === -10,
      delta,
      total: this.scores[playerId],
      melds: layout.melds,
      loose: layout.loose,
      laidOff: [],
    }];
    for (const id of this.activeIds()) {
      if (id === playerId) continue;
      const other = arrange(this.hands[id] || [], layout.melds);
      this.scores[id] = (this.scores[id] || 0) + other.points;
      rows.push({
        id,
        name: this.nameOf(id),
        closer: false,
        chinchon: false,
        minusTen: false,
        delta: other.points,
        total: this.scores[id],
        melds: other.melds,
        loose: other.loose,
        laidOff: other.laidOff,
      });
    }
    for (const row of rows) {
      const player = this.players.get(row.id);
      if (player && row.total > LIMIT) {
        player.eliminated = true;
        row.eliminated = true;
        this.pushEvent(`${row.name} se pasa de ${LIMIT} y queda fuera`);
      } else {
        row.eliminated = false;
      }
    }
    this.report = { void: false, chinchon: false, rows, text: '' };
    const alive = this.activeIds();
    if (alive.length <= 1) {
      this.status = 'finished';
      this.phase = 'over';
      this.winnerIds = alive.slice();
      const winner = alive[0] ? this.nameOf(alive[0]) : 'Nadie';
      this.report.text = alive.length ? `Gana ${winner}` : 'Todos se pasan. Gana quien menos puntos tiene';
      if (!alive.length) {
        const ranked = rows.slice().sort((a, b) => a.total - b.total || Number(b.closer) - Number(a.closer));
        this.winnerIds = ranked.length ? [ranked[0].id] : [];
        if (ranked[0]) this.report.text = `Gana ${ranked[0].name}, con menos puntos`;
      }
      this.pushEvent(this.report.text);
    } else {
      this.status = 'scoring';
      this.phase = 'score';
      const noun = delta === -10 ? 'a menos diez' : `con ${delta}`;
      this.pushEvent(`${this.nameOf(playerId)} cierra ${noun}`);
    }
    this.hands = {};
    return { ok: true, effect: 'close' };
  }

  revealRows(playerId, layout) {
    const rows = [{
      id: playerId,
      name: this.nameOf(playerId),
      closer: true,
      chinchon: true,
      minusTen: false,
      delta: 0,
      total: this.scores[playerId] || 0,
      melds: layout.melds,
      loose: [],
      laidOff: [],
      eliminated: false,
    }];
    for (const id of this.order) {
      if (id === playerId || !this.hands[id]) continue;
      const other = arrange(this.hands[id], []);
      rows.push({
        id,
        name: this.nameOf(id),
        closer: false,
        chinchon: false,
        minusTen: false,
        delta: 0,
        total: this.scores[id] || 0,
        melds: other.melds,
        loose: other.loose,
        laidOff: [],
        eliminated: !!this.players.get(id).eliminated,
      });
    }
    return rows;
  }

  closeOptions(hand) {
    return hand.map((card) => {
      const rest = hand.filter((item) => item !== card);
      const layout = arrange(rest, []);
      const canDrop = card !== this.taken;
      const canClose = canDrop && (layout.chinchon || layout.points <= 5);
      return {
        card,
        canDrop,
        canClose,
        points: layout.points,
        chinchon: !!layout.chinchon,
        minusTen: layout.points === 0 && !layout.chinchon,
      };
    });
  }

  snapshot(viewerId) {
    const you = this.players.get(viewerId);
    const yourHand = (this.hands[viewerId] || []).slice();
    const choosing = this.status === 'playing' && viewerId === this.turnId && this.phase === 'drop';
    return {
      game: 'chinchon',
      code: this.code,
      status: this.status,
      hostId: this.hostId,
      youAreHost: viewerId === this.hostId,
      yourId: viewerId,
      yourName: you ? you.name : '',
      limit: this.limit,
      phase: this.phase,
      dealerId: this.dealerId,
      turnId: this.turnId,
      yourTurn: viewerId === this.turnId,
      stock: this.stock.length,
      discardTop: this.discard.length ? this.discard[this.discard.length - 1] : null,
      discardCount: this.discard.length,
      yourHand,
      options: choosing ? this.closeOptions(yourHand) : [],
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
          eliminated: !!player.eliminated,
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
      game: 'chinchon',
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      dealerId: this.dealerId,
      turnId: this.turnId,
      phase: this.phase,
      stock: this.stock,
      discard: this.discard,
      hands: this.hands,
      taken: this.taken,
      reshuffles: this.reshuffles,
      scores: this.scores,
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
        return { id, name: player.name, eliminated: !!player.eliminated };
      }),
    };
  }

  static fromJSON(data) {
    if (!data || data.game !== 'chinchon' || !Array.isArray(data.players) || !data.players.length) return null;
    const host = data.players.find((player) => player.id === data.hostId) || data.players[0];
    if (!host || !host.id || !host.name) return null;
    const room = new ChinchonRoom(data.code, { id: host.id, name: String(host.name).slice(0, 18), connected: false });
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
        eliminated: !!raw.eliminated,
      });
      room.order.push(raw.id);
    }
    if (!room.players.size) return null;
    if (!room.players.has(room.hostId)) room.hostId = room.order[0];
    room.status = ['lobby', 'playing', 'scoring', 'finished'].includes(data.status) ? data.status : 'lobby';
    room.phase = typeof data.phase === 'string' ? data.phase : 'lobby';
    room.dealerId = room.players.has(data.dealerId) ? data.dealerId : room.order[0];
    room.turnId = room.players.has(data.turnId) ? data.turnId : null;
    room.stock = Array.isArray(data.stock) ? data.stock.filter(isCard) : [];
    room.discard = Array.isArray(data.discard) ? data.discard.filter(isCard) : [];
    room.taken = isCard(data.taken) ? data.taken : null;
    room.reshuffles = Number(data.reshuffles) || 0;
    room.report = data.report || null;
    room.winnerIds = Array.isArray(data.winnerIds) ? data.winnerIds.filter((id) => room.players.has(id)) : [];
    room.pot = Number(data.pot) || 0;
    room.potPaid = !!data.potPaid;
    room.prizeText = typeof data.prizeText === 'string' ? data.prizeText.slice(0, 80) : '';
    room.events = Array.isArray(data.events) ? data.events.slice(0, 40) : [];
    room.createdAt = data.createdAt || Date.now();
    room.touched = Date.now();
    room.hands = {};
    for (const id of room.order) {
      room.scores[id] = Number(data.scores && data.scores[id]) || 0;
      const cards = data.hands && data.hands[id];
      if (Array.isArray(cards)) room.hands[id] = cards.filter(isCard);
    }
    return room;
  }
}

function selfTest() {
  function assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  assert(chinchonPoints('oros:10') === 10 && chinchonPoints('oros:12') === 10, 'las figuras valen 10');
  assert(chinchonPoints('oros:7') === 7, 'el siete vale 7');
  assert(isRun(['oros:7', 'oros:10', 'oros:11']), 'del 7 a la sota y al caballo hay escalera');
  assert(!isRun(['oros:12', 'oros:1', 'oros:2']), 'el rey no enlaza con el as');
  assert(isSet(['oros:7', 'copas:7', 'espadas:7']), 'trío de sietes');
  assert(!isSet(['oros:7', 'oros:7', 'copas:7']), 'no se repite palo en un trío');
  assert(isChinchon(['oros:1', 'oros:2', 'oros:3', 'oros:4', 'oros:5', 'oros:6', 'oros:7']), 'chinchón del as al 7');
  assert(!isChinchon(['oros:1', 'oros:2', 'oros:3', 'oros:4', 'oros:5', 'oros:6', 'copas:7']), 'el chinchón es de un solo palo');

  const casi = arrange([
    'oros:12', 'copas:12', 'espadas:12',
    'oros:1', 'copas:1', 'espadas:1',
    'bastos:2',
  ], []);
  assert(casi.points === 2 && casi.melds.length === 2, 'dos tríos y un dos suelto');

  const limpio = arrange([
    'oros:5', 'copas:5', 'espadas:5', 'bastos:5',
    'oros:1', 'oros:2', 'oros:3',
  ], []);
  assert(limpio.points === 0 && !limpio.chinchon, 'cuatro y escalera: todo ligado');

  const puente = arrange(['oros:4'], [
    ['oros:1', 'oros:2', 'oros:3'],
    ['oros:5', 'oros:6', 'oros:7'],
  ]);
  assert(puente.points === 0 && puente.laidOff.includes('oros:4'), 'el 4 junta las dos escaleras');

  const extiende = arrange([
    'oros:4', 'oros:10',
    'copas:12', 'espadas:12', 'bastos:12',
    'copas:1', 'copas:3',
  ], [['oros:5', 'oros:6', 'oros:7']]);
  assert(extiende.points === 1 + 3, 'coloca el 4 y la sota y le quedan as y tres');
  assert(extiende.laidOff.includes('oros:4') && extiende.laidOff.includes('oros:10'), 'las dos entran en la escalera');

  const started = Date.now();
  for (let i = 0; i < 25; i++) {
    const deck = shuffle(spanishDeck(), () => ((i + 1) * 17 + deckJuggle(i)) % 100 / 100);
    arrange(deck.slice(0, 7), []);
  }
  assert(Date.now() - started < 1500, 'combinar una mano es inmediato');

  const ana = { id: 'ana', name: 'Ana' };
  const luis = { id: 'luis', name: 'Luis' };
  const room = new ChinchonRoom('CHIN', ana);
  room.admit(luis);
  const deck = [
    'oros:1', 'copas:1', 'espadas:1', 'bastos:4', 'oros:5', 'copas:6', 'espadas:2',
    'bastos:1', 'bastos:2', 'bastos:3', 'copas:4', 'espadas:4', 'oros:6', 'copas:2',
    'oros:3',
  ];
  const rest = spanishDeck().filter((card) => !deck.includes(card));
  room.beginHand(deck.concat(rest));
  assert(room.turnId === 'luis', 'empieza el de la derecha de quien reparte');
  assert(room.hands.luis.length === 7 && room.hands.ana.length === 7, 'siete cartas');
  assert(room.discard[0] === 'oros:3', 'la siguiente abre el descarte');
  assert(room.draw('ana', 'stock').error, 'Ana no roba en el turno de Luis');
  assert(!room.draw('luis', 'discard').error, 'Luis coge el descarte');
  assert(room.hands.luis.includes('oros:3'), 'el descarte entra en la mano');
  assert(room.drop('luis', 'oros:3', false).error, 'no puede devolver lo que acaba de coger');
  const away = room.hands.luis.find((card) => card !== 'oros:3');
  assert(!room.drop('luis', away, false).error, 'descarta otra carta');
  assert(room.turnId === 'ana' && room.phase === 'draw', 'el turno pasa');

  const closer = new ChinchonRoom('CIER', ana);
  closer.admit(luis);
  closer.status = 'playing';
  closer.phase = 'drop';
  closer.turnId = 'ana';
  closer.taken = null;
  closer.scores = { ana: 98, luis: 100 };
  closer.hands = {
    ana: ['oros:1', 'copas:1', 'espadas:1', 'bastos:1', 'oros:2', 'oros:3', 'oros:4', 'copas:6'],
    luis: ['oros:5', 'oros:6', 'oros:7', 'oros:4', 'copas:4', 'espadas:4', 'bastos:4'],
  };
  const closed = closer.drop('ana', 'copas:6', true);
  assert(!closed.error, closed.error || 'cierra');
  assert(closer.scores.ana === 88, 'cerrar con todo ligado resta 10');
  assert(closer.scores.luis === 100 && closer.players.get('luis').eliminated === false, '100 justo no elimina');
  const luisRow = closer.report.rows.find((row) => row.id === 'luis');
  assert(luisRow && luisRow.delta === 0, 'Luis tiene la mano ligada y no suma');

  const fuera = new ChinchonRoom('FUER', ana);
  fuera.admit(luis);
  fuera.status = 'playing';
  fuera.phase = 'drop';
  fuera.turnId = 'ana';
  fuera.scores = { ana: 0, luis: 96 };
  fuera.hands = {
    ana: ['oros:12', 'copas:12', 'espadas:12', 'oros:2', 'copas:2', 'espadas:2', 'bastos:5', 'oros:7'],
    luis: ['oros:10', 'copas:10', 'espadas:10', 'bastos:4', 'copas:4', 'espadas:4', 'bastos:6'],
  };
  assert(!fuera.drop('ana', 'oros:7', true).error, 'cierra con un 5');
  assert(fuera.scores.ana === 5, 'suma el 5 suelto');
  assert(fuera.players.get('luis').eliminated, 'pasar de 100 elimina');
  assert(fuera.status === 'finished' && fuera.winnerIds.includes('ana'), 'el último en pie gana');

  const chin = new ChinchonRoom('GANA', ana);
  chin.admit(luis);
  chin.status = 'playing';
  chin.phase = 'drop';
  chin.turnId = 'ana';
  chin.scores = { ana: 90, luis: 10 };
  chin.hands = {
    ana: ['copas:1', 'copas:2', 'copas:3', 'copas:4', 'copas:5', 'copas:6', 'copas:7', 'oros:12'],
    luis: ['oros:1', 'oros:2', 'oros:3', 'oros:4', 'oros:5', 'oros:6', 'oros:7'],
  };
  const win = chin.drop('ana', 'oros:12', true);
  assert(win.effect === 'chinchon' && chin.status === 'finished', 'el chinchón gana la partida');
  assert(chin.scores.ana === 90, 'el chinchón no suma la mano');

  const mazo = new ChinchonRoom('MAZO', ana);
  mazo.admit(luis);
  mazo.status = 'playing';
  mazo.phase = 'draw';
  mazo.turnId = 'ana';
  mazo.hands = { ana: ['oros:1'], luis: ['copas:1'] };
  mazo.stock = [];
  mazo.discard = ['espadas:1', 'bastos:1', 'oros:2'];
  assert(!mazo.draw('ana', 'stock').error, 'la primera vez se baraja el descarte');
  assert(mazo.reshuffles === 1 && mazo.discard.length === 1, 'se deja la carta de arriba');
  mazo.stock = [];
  mazo.phase = 'draw';
  mazo.turnId = 'ana';
  const again = mazo.draw('ana', 'stock');
  assert(!again.error && mazo.status === 'scoring' && mazo.report.void, 'a la segunda el mazo anula la mano');

  const saved = ChinchonRoom.fromJSON(fuera.toJSON());
  assert(saved.players.get('luis').eliminated && saved.status === 'finished', 'la sala se guarda');
}

function deckJuggle(seed) {
  return (seed * 13) % 97;
}

if (require.main === module) {
  selfTest();
  console.log('Chinchón: ok');
}

module.exports = {
  ChinchonRoom,
  arrange,
  isRun,
  isSet,
  isChinchon,
  LIMIT,
  MIN_PLAYERS,
  MAX_PLAYERS,
};
