// Cartones españoles (90 bolas), salas y cantos. La economía vive en el servidor.

const PRICE = 10;
const DAILY = 200;
const MAX_CARDS = 6;
const MAX_PLAYERS = 24;
const LINEA_MIN = 20;
const BINGO_MIN = 60;

const RANGES = [
  [1, 9],
  [10, 19],
  [20, 29],
  [30, 39],
  [40, 49],
  [50, 59],
  [60, 69],
  [70, 79],
  [80, 90],
];

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function signatureOf(grid) {
  return grid
    .flat()
    .filter((n) => n != null)
    .sort((a, b) => a - b)
    .join(',');
}

function prizeSplit(pot) {
  const naturalLinea = Math.round(pot * 0.3);
  const naturalBingo = pot - naturalLinea;
  const linea = Math.max(LINEA_MIN, naturalLinea);
  const bingo = Math.max(BINGO_MIN, naturalBingo);
  return {
    linea,
    bingo,
    lineaBoost: linea > naturalLinea,
    bingoBoost: bingo > naturalBingo,
  };
}

function randomMask() {
  const cols = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  for (let attempt = 0; attempt < 400; attempt++) {
    const chosen = [0, 1, 2].map(() => shuffle(cols.slice()).slice(0, 5));
    const count = Array(9).fill(0);
    chosen.forEach((row) => row.forEach((c) => count[c]++));
    if (count.every((n) => n >= 1 && n <= 3)) {
      const mask = [0, 1, 2].map(() => Array(9).fill(false));
      chosen.forEach((row, r) => row.forEach((c) => {
        mask[r][c] = true;
      }));
      return mask;
    }
  }
  return null;
}

function fallbackMask() {
  const base = [
    [1, 1, 1, 1, 1, 0, 0, 0, 0],
    [1, 1, 1, 0, 0, 1, 1, 0, 0],
    [0, 0, 0, 1, 1, 1, 0, 1, 1],
  ];
  const order = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const rowOrder = shuffle([0, 1, 2]);
  return rowOrder.map((r) => order.map((c) => !!base[r][c]));
}

function generateGrid() {
  const mask = randomMask() || fallbackMask();
  const grid = [0, 1, 2].map(() => Array(9).fill(null));
  for (let c = 0; c < 9; c++) {
    const rows = [];
    for (let r = 0; r < 3; r++) if (mask[r][c]) rows.push(r);
    const [from, to] = RANGES[c];
    const pool = [];
    for (let n = from; n <= to; n++) pool.push(n);
    shuffle(pool);
    const nums = pool.slice(0, rows.length).sort((a, b) => a - b);
    rows.forEach((r, i) => {
      grid[r][c] = nums[i];
    });
  }
  return grid;
}

function validateCard(grid) {
  if (!Array.isArray(grid) || grid.length !== 3 || grid.some((row) => !Array.isArray(row) || row.length !== 9)) {
    return 'forma';
  }
  let total = 0;
  for (let c = 0; c < 9; c++) {
    const nums = [];
    for (let r = 0; r < 3; r++) if (grid[r][c] != null) nums.push(grid[r][c]);
    if (nums.length < 1 || nums.length > 3) return `columna ${c}`;
    const [from, to] = RANGES[c];
    for (const n of nums) {
      if (!Number.isInteger(n) || n < from || n > to) return `rango ${n}`;
    }
    for (let i = 1; i < nums.length; i++) {
      if (nums[i] <= nums[i - 1]) return `orden ${c}`;
    }
    total += nums.length;
  }
  for (let r = 0; r < 3; r++) {
    if (grid[r].filter((n) => n != null).length !== 5) return `fila ${r}`;
  }
  if (total !== 15) return 'total';
  const flat = grid.flat().filter((n) => n != null);
  if (new Set(flat).size !== 15) return 'repetidos';
  return null;
}

function isGrid(grid) {
  return validateCard(grid) == null;
}

class Room {
  constructor(code, host) {
    this.game = 'bingo';
    this.code = code;
    this.players = new Map();
    this.hostId = host.id;
    this.status = 'lobby';
    this.pot = 0;
    this.called = [];
    this.calledSet = new Set();
    this.lastBall = null;
    this.lastBallAt = 0;
    this.lastDrawAt = 0;
    this.linea = null;
    this.bingo = null;
    this.prizes = null;
    this.auto = { on: false, everyMs: 2500 };
    this.manualMarks = false;
    this.events = [];
    this.signatures = new Set();
    this.seq = 1;
    this.createdAt = Date.now();
    this.touched = Date.now();
    this.onEvent = null;
    this.players.set(host.id, {
      id: host.id,
      name: host.name,
      socketId: host.socketId || null,
      connected: host.connected !== false,
      cards: [],
    });
  }

  pushEvent(text) {
    const entry = { text, at: Date.now() };
    this.events.unshift(entry);
    if (this.events.length > 40) this.events.length = 40;
    this.touched = entry.at;
    if (typeof this.onEvent === 'function') this.onEvent(text);
  }

  cardCount() {
    let n = 0;
    for (const player of this.players.values()) n += player.cards.length;
    return n;
  }

  canDeal(playerId) {
    if (playerId === this.hostId) return true;
    const host = this.players.get(this.hostId);
    return !host || !host.connected;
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
    const player = {
      id: person.id,
      name: person.name,
      socketId: person.socketId || null,
      connected: person.connected !== false,
      cards: [],
    };
    this.players.set(player.id, player);
    this.pushEvent(`${player.name} entra en la sala`);
    return player;
  }

  freshCard(batch) {
    for (let i = 0; i < 50; i++) {
      const grid = generateGrid();
      const signature = signatureOf(grid);
      if (!this.signatures.has(signature) && !batch.has(signature)) {
        return { id: `c${this.seq++}`, grid, signature };
      }
    }
    const grid = generateGrid();
    return { id: `c${this.seq++}`, grid, signature: signatureOf(grid) };
  }

  buy(playerId, count, charge) {
    if (this.status !== 'lobby') return { error: 'Ahora no se compran cartones' };
    const player = this.players.get(playerId);
    if (!player) return { error: 'No estás en la sala' };
    count = Math.floor(Number(count));
    if (!Number.isFinite(count) || count < 1) return { error: 'Elige cuántos cartones' };
    if (player.cards.length + count > MAX_CARDS) {
      return { error: `Máximo ${MAX_CARDS} cartones por persona` };
    }
    const batch = new Set();
    const fresh = [];
    for (let i = 0; i < count; i++) {
      const card = this.freshCard(batch);
      batch.add(card.signature);
      fresh.push(card);
    }
    const cost = count * PRICE;
    if (!charge(cost)) return { error: 'No tienes monedas suficientes' };
    for (const card of fresh) {
      player.cards.push(card);
      this.signatures.add(card.signature);
    }
    this.pot += cost;
    const noun = count === 1 ? 'cartón' : 'cartones';
    this.pushEvent(`${player.name} compra ${count} ${noun}`);
    return { ok: true, cost };
  }

  refund(playerId, cardId, credit) {
    if (this.status !== 'lobby') return { error: 'Los cartones ya están en juego' };
    const player = this.players.get(playerId);
    if (!player) return { error: 'No estás en la sala' };
    const idx = player.cards.findIndex((card) => card.id === cardId);
    if (idx < 0) return { error: 'Ese cartón no es tuyo' };
    const [card] = player.cards.splice(idx, 1);
    this.signatures.delete(card.signature);
    this.pot = Math.max(0, this.pot - PRICE);
    credit(PRICE);
    this.pushEvent(`${player.name} devuelve un cartón`);
    return { ok: true };
  }

  extract(playerId) {
    const player = this.players.get(playerId);
    if (!player) return null;
    let refund = 0;
    if (this.status === 'lobby') {
      refund = player.cards.length * PRICE;
      this.pot = Math.max(0, this.pot - refund);
      for (const card of player.cards) this.signatures.delete(card.signature);
    }
    this.players.delete(playerId);
    if (this.players.size === 0) return { refund, empty: true };
    if (this.hostId === playerId) {
      const next = this.players.values().next().value;
      this.hostId = next.id;
      this.pushEvent(`${next.name} pasa a ser anfitrión`);
    }
    this.pushEvent(`${player.name} sale de la sala`);
    if (this.status === 'playing' && this.cardCount() === 0) {
      this.status = 'finished';
      this.auto.on = false;
      this.pushEvent('No quedan cartones. Partida cerrada');
    }
    return { refund, empty: false };
  }

  start(playerId) {
    if (!this.canDeal(playerId)) return { error: 'Solo el anfitrión puede empezar' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    if (this.cardCount() < 1) return { error: 'Hace falta al menos un cartón' };
    this.prizes = prizeSplit(this.pot);
    this.status = 'playing';
    this.called = [];
    this.calledSet = new Set();
    this.lastBall = null;
    this.lastBallAt = Date.now();
    this.linea = null;
    this.bingo = null;
    for (const player of this.players.values()) {
      for (const card of player.cards) card.marks = [];
    }
    this.pushEvent(this.manualMarks ? 'Empieza la partida. Se tacha a mano' : 'Empieza la partida');
    return { ok: true };
  }

  newRound(playerId) {
    if (!this.canDeal(playerId)) return { error: 'Solo el anfitrión puede abrir otra partida' };
    if (this.status === 'playing') return { error: 'Hay una partida en curso' };
    for (const player of this.players.values()) player.cards = [];
    this.signatures.clear();
    this.called = [];
    this.calledSet = new Set();
    this.lastBall = null;
    this.pot = 0;
    this.linea = null;
    this.bingo = null;
    this.prizes = null;
    this.status = 'lobby';
    this.auto.on = false;
    this.pushEvent('Nueva partida: a por los cartones');
    return { ok: true };
  }

  setManual(playerId, on) {
    if (!this.canDeal(playerId)) return { error: 'Solo el anfitrión cambia la sala' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    this.manualMarks = !!on;
    this.pushEvent(this.manualMarks ? 'Cada uno tachará sus números' : 'Los números se tachan solos');
    return { ok: true };
  }

  mark(playerId, cardId, n) {
    if (!this.manualMarks) return { error: 'En esta sala se tachan solos' };
    if (this.status !== 'playing') return { error: 'Ahora no se tacha' };
    const player = this.players.get(playerId);
    if (!player) return { error: 'No estás en la sala' };
    const card = player.cards.find((item) => item.id === cardId);
    if (!card) return { error: 'Ese cartón no es tuyo' };
    const num = Number(n);
    if (!card.grid.flat().includes(num)) return { error: 'Ese número no está en el cartón' };
    if (!this.calledSet.has(num)) return { error: 'Ese número no ha salido' };
    if (!Array.isArray(card.marks)) card.marks = [];
    const index = card.marks.indexOf(num);
    if (index >= 0) card.marks.splice(index, 1);
    else card.marks.push(num);
    return { ok: true };
  }

  setAuto(playerId, on, everyMs) {
    if (!this.canDeal(playerId)) return { error: 'Solo quien lleva el bombo puede cambiarlo' };
    if (this.status === 'finished') return { error: 'La partida ya ha terminado' };
    const allowed = [1600, 2500, 4000];
    const ms = allowed.includes(everyMs) ? everyMs : this.auto.everyMs;
    const was = this.auto.on;
    this.auto = { on: !!on, everyMs: ms };
    if (was !== this.auto.on) {
      if (this.auto.on) {
        this.pushEvent(this.status === 'playing' ? 'El bombo pasa a automático' : 'Al empezar, el bombo irá solo');
      } else {
        this.pushEvent('El bombo pasa a manual');
      }
    }
    return { ok: true };
  }

  rename(playerId, name) {
    const player = this.players.get(playerId);
    if (!player) return { error: 'No estás en la sala' };
    if (!name) return { error: 'Escribe un nombre' };
    player.name = name;
    if (this.linea && this.linea.playerId === playerId) this.linea.name = name;
    if (this.bingo && this.bingo.playerId === playerId) this.bingo.name = name;
    return { ok: true };
  }

  analyze(card) {
    const rows = [];
    for (let r = 0; r < 3; r++) {
      const nums = card.grid[r].filter((n) => n != null);
      if (nums.length === 5 && nums.every((n) => this.calledSet.has(n))) rows.push(r);
    }
    return { rows, full: rows.length === 3 };
  }

  findLine(player) {
    for (const card of player.cards) {
      const info = this.analyze(card);
      if (info.rows.length) return { card, row: info.rows[0] };
    }
    return null;
  }

  findBingo(player) {
    for (const card of player.cards) {
      if (this.analyze(card).full) return { card };
    }
    return null;
  }

  packLine(player, hit) {
    return {
      playerId: player.id,
      name: player.name,
      amount: this.prizes.linea,
      cardId: hit.card.id,
      row: hit.row,
      grid: hit.card.grid,
    };
  }

  claim(playerId, type) {
    if (this.status !== 'playing') return { error: 'Ahora no se puede cantar' };
    const player = this.players.get(playerId);
    if (!player) return { error: 'No estás en la sala' };
    if (type !== 'linea' && type !== 'bingo') return { error: 'Canto no válido' };
    if (!this.prizes) this.prizes = prizeSplit(this.pot);

    const bingoHit = this.findBingo(player);
    if (type === 'linea' && bingoHit && !this.bingo) type = 'bingo';

    const awards = [];
    if (type === 'linea') {
      if (this.linea) return { error: 'La línea ya está cantada' };
      const hit = this.findLine(player);
      if (!hit) return { error: 'Todavía no tienes línea' };
      this.linea = this.packLine(player, hit);
      awards.push({ playerId, amount: this.prizes.linea, reason: 'linea' });
      this.pushEvent(`${player.name} canta línea`);
      return { ok: true, awards, effect: 'linea' };
    }

    if (this.bingo) return { error: 'El bingo ya está cantado' };
    if (!bingoHit) return { error: 'Todavía no tienes bingo' };
    if (!this.linea) {
      const hit = this.findLine(player);
      if (hit) {
        this.linea = this.packLine(player, hit);
        awards.push({ playerId, amount: this.prizes.linea, reason: 'linea' });
      }
    }
    this.bingo = {
      playerId,
      name: player.name,
      amount: this.prizes.bingo,
      cardId: bingoHit.card.id,
      grid: bingoHit.card.grid,
    };
    this.status = 'finished';
    this.auto.on = false;
    awards.push({ playerId, amount: this.prizes.bingo, reason: 'bingo' });
    this.pushEvent(`${player.name} canta bingo`);
    return { ok: true, awards, effect: 'bingo' };
  }

  orderedPlayers() {
    const connected = [];
    const away = [];
    for (const player of this.players.values()) {
      (player.connected ? connected : away).push(player);
    }
    return connected.concat(away);
  }

  awardRemaining() {
    const awards = [];
    if (!this.prizes) this.prizes = prizeSplit(this.pot);
    if (!this.linea) {
      for (const player of this.orderedPlayers()) {
        const hit = this.findLine(player);
        if (!hit) continue;
        this.linea = this.packLine(player, hit);
        awards.push({ playerId: player.id, amount: this.prizes.linea, reason: 'linea' });
        this.pushEvent(`Última bola: línea para ${player.name}`);
        break;
      }
    }
    if (!this.bingo) {
      for (const player of this.orderedPlayers()) {
        const hit = this.findBingo(player);
        if (!hit) continue;
        this.bingo = {
          playerId: player.id,
          name: player.name,
          amount: this.prizes.bingo,
          cardId: hit.card.id,
          grid: hit.card.grid,
        };
        awards.push({ playerId: player.id, amount: this.prizes.bingo, reason: 'bingo' });
        this.pushEvent(`Última bola: bingo para ${player.name}`);
        break;
      }
    }
    this.status = 'finished';
    this.auto.on = false;
    return awards;
  }

  drawBall() {
    if (this.status !== 'playing') return { error: 'La partida no está en juego' };
    const left = [];
    for (let n = 1; n <= 90; n++) if (!this.calledSet.has(n)) left.push(n);
    if (!left.length) return { error: 'Ya han salido todas las bolas' };
    const n = left[Math.floor(Math.random() * left.length)];
    this.called.push(n);
    this.calledSet.add(n);
    this.lastBall = n;
    this.lastBallAt = Date.now();
    this.lastDrawAt = this.lastBallAt;
    const awards = this.called.length === 90 ? this.awardRemaining() : [];
    return { ok: true, ball: n, awards, finished: this.status === 'finished' };
  }

  debugBall(n) {
    if (this.calledSet.has(n)) return false;
    this.called.push(n);
    this.calledSet.add(n);
    this.lastBall = n;
    this.lastBallAt = Date.now();
    return true;
  }

  lineaView() {
    if (!this.linea) return null;
    const view = {
      playerId: this.linea.playerId,
      name: this.linea.name,
      amount: this.linea.amount,
      cardId: this.linea.cardId,
      row: this.linea.row,
    };
    if (this.status === 'finished') view.grid = this.linea.grid;
    return view;
  }

  snapshot(viewerId) {
    const host = this.players.get(this.hostId);
    const you = this.players.get(viewerId);
    const prizes = this.prizes || prizeSplit(this.pot);
    const players = [...this.players.values()]
      .sort((a, b) => {
        if (a.id === this.hostId) return -1;
        if (b.id === this.hostId) return 1;
        return 0;
      })
      .map((player) => ({
        id: player.id,
        name: player.name,
        connected: player.connected,
        cards: player.cards.length,
        isHost: player.id === this.hostId,
        isYou: player.id === viewerId,
      }));

    let canBingo = false;
    let canLinea = false;
    if (you && this.status === 'playing' && !this.bingo) {
      canBingo = !!this.findBingo(you);
      canLinea = !canBingo && !this.linea && !!this.findLine(you);
    }

    return {
      game: 'bingo',
      code: this.code,
      status: this.status,
      hostId: this.hostId,
      hostName: host ? host.name : '',
      hostConnected: !!(host && host.connected),
      youCanDeal: this.canDeal(viewerId),
      youAreHost: viewerId === this.hostId,
      yourId: viewerId,
      yourName: you ? you.name : '',
      pot: this.pot,
      price: PRICE,
      maxCards: MAX_CARDS,
      prizes,
      called: this.called,
      lastBall: this.lastBall,
      lastBallAt: this.lastBallAt,
      auto: { on: this.auto.on, everyMs: this.auto.everyMs },
      manualMarks: !!this.manualMarks,
      linea: this.lineaView(),
      bingo: this.bingo
        ? {
          playerId: this.bingo.playerId,
          name: this.bingo.name,
          amount: this.bingo.amount,
          cardId: this.bingo.cardId,
          grid: this.bingo.grid,
        }
        : null,
      players,
      yourCards: (you ? you.cards : []).map((card) => ({
        id: card.id,
        grid: card.grid,
        marks: Array.isArray(card.marks) ? card.marks.slice() : [],
        ...this.analyze(card),
      })),
      canClaim: { linea: canLinea, bingo: canBingo },
      events: this.events.slice(0, 8).map((event) => event.text),
      cardCount: this.cardCount(),
    };
  }

  toJSON() {
    return {
      game: 'bingo',
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      pot: this.pot,
      called: this.called,
      lastBall: this.lastBall,
      lastBallAt: this.lastBallAt,
      linea: this.linea,
      bingo: this.bingo,
      prizes: this.prizes,
      auto: this.auto,
      manualMarks: this.manualMarks,
      events: this.events.slice(0, 40),
      seq: this.seq,
      createdAt: this.createdAt,
      players: [...this.players.values()].map((player) => ({
        id: player.id,
        name: player.name,
        cards: player.cards,
      })),
    };
  }

  static fromJSON(data) {
    if (!data || (data.game && data.game !== 'bingo') || typeof data.code !== 'string' || !Array.isArray(data.players) || !data.players.length) {
      return null;
    }
    const host = data.players.find((player) => player.id === data.hostId) || data.players[0];
    if (!host || !host.id || !host.name) return null;
    const room = new Room(data.code, { id: host.id, name: String(host.name).slice(0, 18), connected: false });
    room.status = ['lobby', 'playing', 'finished'].includes(data.status) ? data.status : 'lobby';
    room.pot = Number(data.pot) || 0;
    room.called = Array.isArray(data.called) ? data.called.filter((n) => Number.isInteger(n) && n >= 1 && n <= 90) : [];
    room.calledSet = new Set(room.called);
    room.lastBall = Number.isInteger(data.lastBall) ? data.lastBall : null;
    room.lastBallAt = Number(data.lastBallAt) || 0;
    room.linea = data.linea || null;
    room.bingo = data.bingo || null;
    room.prizes = data.prizes || null;
    const everyMs = data.auto && [1600, 2500, 4000].includes(data.auto.everyMs) ? data.auto.everyMs : 2500;
    room.auto = { on: !!(data.auto && data.auto.on) && room.status === 'playing', everyMs };
    room.manualMarks = !!data.manualMarks;
    room.events = Array.isArray(data.events) ? data.events.slice(0, 40) : [];
    room.createdAt = data.createdAt || Date.now();
    room.touched = Date.now();
    room.players.clear();
    room.signatures.clear();
    let maxSeq = 1;
    for (const raw of data.players) {
      if (!raw || !raw.id || !raw.name) continue;
      const cards = [];
      for (const card of Array.isArray(raw.cards) ? raw.cards : []) {
        if (!card || !isGrid(card.grid)) continue;
        const signature = card.signature || signatureOf(card.grid);
        const seq = parseInt(String(card.id || '').replace(/\D/g, ''), 10) || 0;
        if (seq >= maxSeq) maxSeq = seq + 1;
        const marks = Array.isArray(card.marks)
          ? card.marks.filter((n) => Number.isInteger(n) && card.grid.flat().includes(n))
          : [];
        cards.push({ id: card.id || `c${maxSeq}`, grid: card.grid, signature, marks });
      }
      room.players.set(raw.id, {
        id: raw.id,
        name: String(raw.name).slice(0, 18),
        socketId: null,
        connected: false,
        cards,
      });
      for (const card of cards) room.signatures.add(card.signature);
    }
    if (room.players.size === 0) return null;
    if (!room.players.has(room.hostId)) room.hostId = room.players.keys().next().value;
    room.seq = Math.max(maxSeq, Number(data.seq) || 1);
    if (room.status === 'playing' && room.called.length >= 90) room.status = 'finished';
    return room;
  }
}

function selfTest() {
  function assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  const seen = new Set();
  for (let i = 0; i < 3000; i++) {
    const grid = generateGrid();
    const err = validateCard(grid);
    assert(!err, `cartón inválido: ${err}`);
    seen.add(signatureOf(grid));
  }
  assert(seen.size > 2900, 'poca variedad de cartones');

  const coins = { a: 200, b: 200 };
  const charge = (id) => (amount) => {
    if (coins[id] < amount) return false;
    coins[id] -= amount;
    return true;
  };
  const credit = (id) => (amount) => {
    coins[id] += amount;
  };

  const room = new Room('TEST', { id: 'a', name: 'Ana' });
  room.admit({ id: 'b', name: 'Luis' });
  assert(room.buy('a', 2, charge('a')).ok, 'compra de Ana');
  assert(room.buy('b', 1, charge('b')).ok, 'compra de Luis');
  assert(coins.a === 180 && coins.b === 190 && room.pot === 30, 'monedas tras comprar');
  const anaCard = room.players.get('a').cards[0];
  assert(room.refund('a', anaCard.id, credit('a')).ok, 'devolución');
  assert(coins.a === 190 && room.pot === 20, 'monedas tras devolver');
  assert(room.start('b').error, 'Luis no empieza');
  assert(room.start('a').ok, 'Ana empieza');
  assert(room.claim('a', 'linea').error, 'línea falsa');

  const kept = room.players.get('a').cards[0];
  for (const n of kept.grid[0]) if (n != null) room.debugBall(n);
  const mid = room.snapshot('a');
  assert(mid.canClaim.linea && !mid.canClaim.bingo, 'puede cantar línea');
  const linea = room.claim('a', 'linea');
  assert(linea.ok && linea.awards[0].amount === 20, 'premio de línea');
  for (const award of linea.awards) coins[award.playerId] += award.amount;
  for (const n of kept.grid.flat()) if (n != null) room.debugBall(n);
  assert(room.status === 'playing', 'sigue tras la línea');
  const bingo = room.claim('a', 'bingo');
  assert(bingo.ok && room.status === 'finished', 'bingo');
  for (const award of bingo.awards) coins[award.playerId] += award.amount;
  assert(coins.a === 270 && coins.b === 190, `reparto ${coins.a}/${coins.b}`);
  const done = room.snapshot('a');
  assert(Array.isArray(done.linea.grid) && done.bingo.grid, 'al final se enseña el cartón');
  const luis = room.snapshot('b');
  assert(luis.yourCards.length === 1 && !luis.yourCards.some((card) => card.id === kept.id), 'cada uno ve sus cartones');

  const rushed = new Room('ALL', { id: 'a', name: 'Ana' });
  assert(rushed.buy('a', 1, () => true).ok, 'un cartón');
  assert(rushed.start('a').ok, 'arranque');
  let paid = 0;
  let guard = 0;
  while (rushed.status === 'playing' && guard < 100) {
    const drawn = rushed.drawBall();
    assert(drawn.ok, drawn.error || 'bola');
    for (const award of drawn.awards || []) paid += award.amount;
    guard += 1;
  }
  assert(rushed.status === 'finished' && rushed.bingo && paid === 80, `cierre ${paid}`);
  assert(rushed.drawBall().error, 'no hay más bolas');

  const broke = new Room('BROKE', { id: 'a', name: 'Ana' });
  assert(broke.buy('a', 1, () => false).error, 'sin monedas');
  assert(broke.cardCount() === 0, 'no se queda el cartón');
  const full = new Room('FULL', { id: 'a', name: 'Ana' });
  assert(full.buy('a', 6, () => true).ok, 'seis cartones');
  assert(full.buy('a', 1, () => true).error, 'el séptimo no entra');

  const copy = Room.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
  assert(copy && copy.status === 'finished' && copy.bingo && copy.bingo.name === 'Ana', 'la sala se guarda');
  assert(copy.called.length === room.called.length, 'las bolas se guardan');

  const hand = new Room('MANO', { id: 'a', name: 'Ana' });
  assert(hand.buy('a', 1, () => true).ok, 'cartón para tachar');
  assert(hand.setManual('a', true).ok && hand.manualMarks, 'se elige tachar a mano');
  assert(hand.start('a').ok, 'empieza a mano');
  const marked = hand.players.get('a').cards[0];
  const number = marked.grid.flat().find((n) => n != null);
  assert(hand.mark('a', marked.id, number).error, 'no se tacha un número que no ha salido');
  hand.debugBall(number);
  assert(hand.mark('a', marked.id, number).ok && marked.marks.includes(number), 'se tacha el número');
  const keptMarks = Room.fromJSON(JSON.parse(JSON.stringify(hand.toJSON())));
  assert(keptMarks && keptMarks.manualMarks, 'el modo a mano se guarda');
  assert(keptMarks.players.get('a').cards[0].marks.includes(number), 'el tachón se guarda');
}

if (require.main === module) {
  try {
    selfTest();
    console.log('Cartones y partidas: ok');
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

module.exports = {
  PRICE,
  DAILY,
  MAX_CARDS,
  MAX_PLAYERS,
  LINEA_MIN,
  BINGO_MIN,
  Room,
  prizeSplit,
  generateGrid,
  validateCard,
};
