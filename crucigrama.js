// Crucigrama. El mismo tablero para quien juega solo o para dos.
// En solitario no se apuesta. Entre dos, quien lo completa antes se lleva el bote.
// Las pistas no revelan la palabra y la solución no sale del servidor hasta el final.

const BANK = require('./crucigrama-words');

const MIN_PLAYERS = 1;
const MAX_PLAYERS = 2;
const STAKE = 10;

function normWord(value) {
  return [...String(value || '').toLocaleUpperCase('es')]
    .map((ch) => (ch === 'Ñ' ? 'Ñ' : ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))
    .join('');
}

function byLength() {
  const groups = {};
  for (const entry of BANK) {
    const word = normWord(entry[0]);
    const clue = String(entry[1] || '').trim();
    if (!/^[A-ZÑ]{3,12}$/.test(word) || !clue) continue;
    if (!groups[word.length]) groups[word.length] = [];
    groups[word.length].push({ word, clue });
  }
  return groups;
}

const DICT = byLength();

const HOOKS = {};
for (const [len, list] of Object.entries(DICT)) {
  const size = Number(len);
  if (size < 3 || size > 7) continue;
  for (const item of list) {
    for (let i = 0; i < item.word.length; i++) {
      const ch = item.word[i];
      if (!HOOKS[ch]) HOOKS[ch] = [];
      HOOKS[ch].push({ item, at: i });
    }
  }
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function slotsFrom(rows) {
  const height = rows.length;
  const width = rows[0].length;
  const slots = [];
  for (let r = 0; r < height; r++) {
    let c = 0;
    while (c < width) {
      if (rows[r][c] === '#') {
        c += 1;
        continue;
      }
      const start = c;
      while (c < width && rows[r][c] !== '#') c += 1;
      const cells = [];
      for (let i = start; i < c; i++) cells.push([r, i]);
      slots.push({ dir: 'H', r, c: start, len: cells.length, cells });
    }
  }
  for (let c = 0; c < width; c++) {
    let r = 0;
    while (r < height) {
      if (rows[r][c] === '#') {
        r += 1;
        continue;
      }
      const start = r;
      while (r < height && rows[r][c] !== '#') r += 1;
      const cells = [];
      for (let i = start; i < r; i++) cells.push([i, c]);
      slots.push({ dir: 'V', r: start, c, len: cells.length, cells });
    }
  }
  return slots;
}

function paintWord(grid, word, r, c, dir) {
  for (let i = 0; i < word.length; i++) {
    const y = dir === 'H' ? r : r + i;
    const x = dir === 'H' ? c + i : c;
    grid[y][x] = word[i];
  }
}

function wordFits(grid, word, r, c, dir, needCross) {
  const n = grid.length;
  const len = word.length;
  let crosses = 0;
  for (let i = 0; i < len; i++) {
    const y = dir === 'H' ? r : r + i;
    const x = dir === 'H' ? c + i : c;
    if (y < 1 || x < 1 || y >= n - 1 || x >= n - 1) return false;
    const cell = grid[y][x];
    if (cell === word[i]) {
      crosses += 1;
      if (dir === 'H') {
        if (grid[y][x - 1] !== '#' || grid[y][x + 1] !== '#') return false;
      } else if (grid[y - 1][x] !== '#' || grid[y + 1][x] !== '#') return false;
      continue;
    }
    if (cell !== '#') return false;
    if (dir === 'H') {
      if (grid[y - 1][x] !== '#' || grid[y + 1][x] !== '#') return false;
    } else if (grid[y][x - 1] !== '#' || grid[y][x + 1] !== '#') return false;
  }
  const beforeY = dir === 'H' ? r : r - 1;
  const beforeX = dir === 'H' ? c - 1 : c;
  const afterY = dir === 'H' ? r : r + len;
  const afterX = dir === 'H' ? c + len : c;
  if (beforeY >= 0 && beforeX >= 0 && beforeY < n && beforeX < n && grid[beforeY][beforeX] !== '#') return false;
  if (afterY >= 0 && afterX >= 0 && afterY < n && afterX < n && grid[afterY][afterX] !== '#') return false;
  return needCross ? crosses === 1 : crosses === 0;
}

function openDir(grid, r, c) {
  const across = grid[r][c - 1] !== '#' || grid[r][c + 1] !== '#';
  const down = grid[r - 1][c] !== '#' || grid[r + 1][c] !== '#';
  if (across && !down) return 'V';
  if (down && !across) return 'H';
  return '';
}

function cropSquare(source) {
  const n = source.length;
  let minR = n;
  let maxR = -1;
  let minC = n;
  let maxC = -1;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (source[r][c] === '#') continue;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
  }
  if (maxR < 0) return null;
  const height = maxR - minR + 1;
  const width = maxC - minC + 1;
  if (height < 5 || width < 5 || height > 12 || width > 12) return null;
  const grid = Array.from({ length: height }, () => Array(width).fill('#'));
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) grid[r - minR][c - minC] = source[r][c];
  }
  return grid;
}

function harvest(grid, clueOf) {
  const slots = slotsFrom(grid.map((row) => row.join('')));
  const real = [];
  const assign = [];
  for (const slot of slots) {
    if (slot.len === 1) continue;
    if (slot.len < 3) return null;
    let text = '';
    for (const [r, c] of slot.cells) text += grid[r][c];
    const clue = clueOf.get(text);
    if (!clue) return null;
    real.push(slot);
    assign.push({ word: text, clue });
  }
  if (real.length < 8) return null;
  if (new Set(assign.map((item) => item.word)).size !== assign.length) return null;
  return numberPuzzle(grid, real, assign);
}

function growPuzzle(rng) {
  const n = 15;
  const grid = Array.from({ length: n }, () => Array(n).fill('#'));
  const used = new Set();
  const clueOf = new Map();
  let placed = 0;
  const mid = (n - 1) / 2;

  function remember(item) {
    used.add(item.word);
    clueOf.set(item.word, item.clue);
    placed += 1;
  }

  const spineLen = 5 + Math.floor(rng() * 3);
  const spineList = DICT[spineLen] || [];
  const spine = spineList[Math.floor(rng() * spineList.length)];
  if (!spine) return null;
  const spineC = Math.floor((n - spine.word.length) / 2);
  const spineR = Math.floor(mid);
  if (!wordFits(grid, spine.word, spineR, spineC, 'H', false)) return null;
  paintWord(grid, spine.word, spineR, spineC, 'H');
  remember(spine);

  while (placed < 12) {
    const cells = [];
    for (let r = 1; r < n - 1; r++) {
      for (let c = 1; c < n - 1; c++) {
        if (grid[r][c] !== '#' && openDir(grid, r, c)) cells.push([r, c]);
      }
    }
    if (!cells.length) break;
    cells.sort((a, b) => (Math.abs(a[0] - mid) + Math.abs(a[1] - mid) + rng() * 0.35)
      - (Math.abs(b[0] - mid) + Math.abs(b[1] - mid) + rng() * 0.35));
    let added = false;
    for (const [r, c] of cells) {
      if (added) break;
      const dir = openDir(grid, r, c);
      const hooks = HOOKS[grid[r][c]] || [];
      for (let attempt = 0; attempt < 50 && !added; attempt++) {
        const hook = hooks[Math.floor(rng() * hooks.length)];
        if (!hook || used.has(hook.item.word)) continue;
        const rr = dir === 'H' ? r : r - hook.at;
        const cc = dir === 'H' ? c - hook.at : c;
        if (!wordFits(grid, hook.item.word, rr, cc, dir, true)) continue;
        paintWord(grid, hook.item.word, rr, cc, dir);
        remember(hook.item);
        added = true;
      }
    }
    if (!added) break;
  }

  if (placed < 8) return null;
  const square = cropSquare(grid);
  if (!square) return null;
  return harvest(square, clueOf);
}

function numberPuzzle(grid, slots, assign) {
  const rows = grid.length;
  const cols = grid[0].length;
  const nums = Array.from({ length: rows }, () => Array(cols).fill(0));
  const starts = new Set(slots.map((slot) => `${slot.r},${slot.c}`));
  let next = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!starts.has(`${r},${c}`)) continue;
      nums[r][c] = next++;
    }
  }
  const words = slots.map((slot, index) => ({
    n: nums[slot.r][slot.c],
    dir: slot.dir,
    r: slot.r,
    c: slot.c,
    len: slot.len,
    clue: assign[index].clue,
    word: assign[index].word,
  }));
  words.sort((a, b) => a.n - b.n || (a.dir === b.dir ? 0 : a.dir === 'H' ? -1 : 1));
  return { rows, cols, grid, words };
}

function buildPuzzle(seed) {
  const rng = mulberry32(seed || Date.now());
  for (let attempt = 0; attempt < 40; attempt++) {
    const puzzle = growPuzzle(rng);
    if (puzzle) return puzzle;
  }
  return null;
}

function emptyBoard() {
  return { letters: {}, solved: [] };
}

class CrucigramaRoom {
  constructor(code, host) {
    this.game = 'crucigrama';
    this.code = code;
    this.maxPlayers = MAX_PLAYERS;
    this.players = new Map();
    this.order = [];
    this.hostId = host.id;
    this.status = 'lobby';
    this.solo = false;
    this.stake = STAKE;
    this.puzzle = null;
    this.boards = {};
    this.startedAt = 0;
    this.finishedAt = 0;
    this.winnerIds = [];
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
    if (this.solo && this.players.size >= 1) return null;
    if (this.players.size >= this.maxPlayers) return null;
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

  setMode(playerId, solo) {
    if (playerId !== this.hostId) return { error: 'Solo quien abre la sala elige' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    const alone = !!solo;
    if (alone && this.players.size > 1) return { error: 'Ya hay dos personas en la sala' };
    this.solo = alone;
    this.maxPlayers = alone ? 1 : MAX_PLAYERS;
    this.stake = alone ? 0 : STAKE;
    this.pushEvent(alone ? 'Se juega solo, sin apuesta' : 'Se juega entre dos, a 10 monedas');
    return { ok: true };
  }

  extract(playerId) {
    const player = this.players.get(playerId);
    if (!player) return null;
    const name = player.name;
    this.players.delete(playerId);
    this.order = this.order.filter((id) => id !== playerId);
    delete this.boards[playerId];
    if (this.players.size === 0) return { refund: 0, empty: true };
    if (this.hostId === playerId) {
      this.hostId = this.order[0];
      this.pushEvent(`${this.nameOf(this.hostId)} pasa a ser anfitrión`);
    }
    if (this.status === 'playing' && !this.solo) {
      this.finish(this.order.slice(), `${name} se va. ${this.nameOf(this.order[0])} se lleva el bote de ${this.pot} monedas.`);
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
    return player ? player.name : '';
  }

  start(playerId) {
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión empieza' };
    if (this.status !== 'lobby') return { error: 'La partida ya ha empezado' };
    if (!this.solo && this.order.length < 2) return { error: 'Hace falta otra persona, o juega solo' };
    const puzzle = buildPuzzle((Date.now() ^ (this.code.charCodeAt(0) * 997)) >>> 0);
    if (!puzzle) return { error: 'No se ha podido armar el crucigrama' };
    this.puzzle = puzzle;
    this.boards = {};
    for (const id of this.order) this.boards[id] = emptyBoard();
    this.winnerIds = [];
    this.startedAt = Date.now();
    this.finishedAt = 0;
    this.status = 'playing';
    this.prizeText = '';
    this.pushEvent(this.solo ? 'Empieza el crucigrama' : 'Empieza el crucigrama. Quien lo complete antes gana');
    return { ok: true };
  }

  boardOf(playerId) {
    if (!this.boards[playerId]) this.boards[playerId] = emptyBoard();
    return this.boards[playerId];
  }

  key(r, c) {
    return `${r},${c}`;
  }

  wordCells(word) {
    const cells = [];
    for (let i = 0; i < word.len; i++) {
      cells.push(word.dir === 'H' ? [word.r, word.c + i] : [word.r + i, word.c]);
    }
    return cells;
  }

  letterAt(board, r, c) {
    return board.letters[this.key(r, c)] || '';
  }

  locked(board, r, c) {
    return (board.solved || []).some((index) => this.wordCells(this.puzzle.words[index]).some(([y, x]) => y === r && x === c));
  }

  refreshSolved(board) {
    const solved = [];
    this.puzzle.words.forEach((word, index) => {
      const cells = this.wordCells(word);
      const text = cells.map(([r, c]) => this.letterAt(board, r, c)).join('');
      if (text === word.word) solved.push(index);
    });
    board.solved = solved;
    return solved.length === this.puzzle.words.length;
  }

  typeLetter(playerId, row, col, raw) {
    if (this.status !== 'playing' || !this.puzzle) return { error: 'Ahora no se escribe' };
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    const r = Number(row);
    const c = Number(col);
    const rows = this.puzzle.rows;
    const cols = this.puzzle.cols;
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0 || r >= rows || c >= cols) {
      return { error: 'Casilla no válida' };
    }
    if (this.puzzle.grid[r][c] === '#') return { error: 'Esa casilla es negra' };
    const board = this.boardOf(playerId);
    if (this.locked(board, r, c)) return { ok: true, ignored: true };
    const letter = normWord(raw).slice(0, 1);
    if (letter && !/^[A-ZÑ]$/.test(letter)) return { error: 'Escribe una letra' };
    const id = this.key(r, c);
    if (letter) board.letters[id] = letter;
    else delete board.letters[id];
    if (board.bad) delete board.bad[id];
    this.touched = Date.now();
    const done = this.refreshSolved(board);
    if (done) {
      const text = this.solo
        ? `${this.nameOf(playerId)} completa el crucigrama`
        : `${this.nameOf(playerId)} completa el crucigrama y se lleva el bote`;
      return this.finish([playerId], text);
    }
    return { ok: true };
  }

  check(playerId) {
    if (!this.solo) return { error: 'En pareja no se comprueba: hay que acertar la palabra' };
    if (this.status !== 'playing' || !this.puzzle) return { error: 'Ahora no se comprueba' };
    const board = this.boardOf(playerId);
    board.bad = {};
    for (const word of this.puzzle.words) {
      for (const [r, c] of this.wordCells(word)) {
        const have = this.letterAt(board, r, c);
        if (have && have !== this.puzzle.grid[r][c]) board.bad[this.key(r, c)] = true;
      }
    }
    this.touched = Date.now();
    return { ok: true };
  }

  finish(winnerIds, text) {
    this.status = 'finished';
    this.finishedAt = Date.now();
    this.winnerIds = winnerIds.filter((id) => this.players.has(id));
    this.prizeText = this.solo ? 'Crucigrama resuelto' : text;
    this.pushEvent(text);
    return { ok: true, effect: 'win' };
  }

  newRound(playerId) {
    if (this.status === 'playing') return { error: 'Hay una partida en curso' };
    if (playerId !== this.hostId) return { error: 'Solo el anfitrión puede abrir otro crucigrama' };
    this.puzzle = null;
    this.boards = {};
    this.winnerIds = [];
    this.pot = 0;
    this.potPaid = false;
    this.prizeText = '';
    this.startedAt = 0;
    this.finishedAt = 0;
    this.status = 'lobby';
    this.pushEvent('Otro crucigrama');
    return { ok: true };
  }

  nextHand(playerId) {
    if (!this.players.has(playerId)) return { error: 'No estás en la sala' };
    if (this.status === 'finished') return this.newRound(playerId);
    return { error: 'La partida sigue' };
  }

  snapshot(viewerId) {
    const you = this.players.get(viewerId);
    const puzzle = this.puzzle;
    const board = this.boards[viewerId] || emptyBoard();
    const solved = new Set(board.solved || []);
    let cells = [];
    let clues = [];
    if (puzzle) {
      const show = this.status === 'finished';
      cells = [];
      for (let r = 0; r < puzzle.rows; r++) {
        for (let c = 0; c < puzzle.cols; c++) {
          if (puzzle.grid[r][c] === '#') {
            cells.push({ b: 1 });
            continue;
          }
          const have = board.letters[`${r},${c}`] || '';
          const answer = puzzle.grid[r][c];
          const lock = this.locked(board, r, c);
          cells.push({
            n: 0,
            ch: show ? answer : have,
            lock: lock ? 1 : 0,
            bad: !show && board.bad && board.bad[`${r},${c}`] ? 1 : 0,
            miss: show && have !== answer ? 1 : 0,
          });
        }
      }
      const numbered = new Set();
      for (const word of puzzle.words) {
        if (numbered.has(`${word.r},${word.c}`)) continue;
        numbered.add(`${word.r},${word.c}`);
        cells[word.r * puzzle.cols + word.c].n = word.n;
      }
      clues = puzzle.words.map((word, index) => ({
        n: word.n,
        dir: word.dir,
        r: word.r,
        c: word.c,
        len: word.len,
        text: word.clue,
        done: solved.has(index) || show ? 1 : 0,
      }));
    }
    const rivalId = this.order.find((id) => id !== viewerId);
    const rivalBoard = rivalId ? this.boards[rivalId] : null;
    return {
      game: this.game,
      code: this.code,
      yourId: viewerId,
      yourName: you ? you.name : '',
      youAreHost: viewerId === this.hostId,
      status: this.status,
      solo: this.solo,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      rows: puzzle ? puzzle.rows : 0,
      cols: puzzle ? puzzle.cols : 0,
      cells,
      clues,
      solved: board.solved ? board.solved.length : 0,
      total: puzzle ? puzzle.words.length : 0,
      rival: rivalId ? {
        name: this.nameOf(rivalId),
        solved: rivalBoard && rivalBoard.solved ? rivalBoard.solved.length : 0,
      } : null,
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
          solved: this.boards[id] && this.boards[id].solved ? this.boards[id].solved.length : 0,
        };
      }),
    };
  }

  toJSON() {
    return {
      game: this.game,
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      solo: this.solo,
      stake: this.stake,
      maxPlayers: this.maxPlayers,
      puzzle: this.puzzle,
      boards: this.boards,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      winnerIds: this.winnerIds,
      pot: this.pot,
      potPaid: this.potPaid,
      prizeText: this.prizeText,
      events: this.events.slice(0, 40),
      createdAt: this.createdAt,
      order: this.order,
      players: this.order.map((id) => ({ id, name: this.players.get(id).name })),
    };
  }

  static fromJSON(data) {
    if (!data || data.game !== 'crucigrama' || !Array.isArray(data.players) || !data.players.length) return null;
    const host = data.players.find((player) => player.id === data.hostId) || data.players[0];
    if (!host || !host.id || !host.name) return null;
    const room = new CrucigramaRoom(data.code, { id: host.id, name: String(host.name).slice(0, 18), connected: false });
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
    room.solo = !!data.solo;
    room.maxPlayers = room.solo ? 1 : MAX_PLAYERS;
    room.stake = room.solo ? 0 : STAKE;
    room.status = ['lobby', 'playing', 'finished'].includes(data.status) ? data.status : 'lobby';
    room.puzzle = data.puzzle && data.puzzle.grid && data.puzzle.words ? data.puzzle : null;
    room.boards = data.boards && typeof data.boards === 'object' ? data.boards : {};
    room.startedAt = Number(data.startedAt) || 0;
    room.finishedAt = Number(data.finishedAt) || 0;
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

  const seen = new Set();
  for (const [word, clue] of BANK) {
    assert(!seen.has(word), `palabra repetida ${word}`);
    seen.add(word);
    assert(!normWord(clue).includes(word), `la pista destapa ${word}`);
  }
  assert(DICT[3].length >= 40, 'faltan palabras de tres');
  assert(DICT[4].length >= 80, 'faltan palabras de cuatro');
  assert(DICT[7].length >= 60, 'faltan palabras de siete');
  assert(DICT[9].length >= 30, 'faltan palabras de nueve');

  let made = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const puzzle = buildPuzzle(seed * 9973);
    assert(puzzle, `no sale el crucigrama ${seed}`);
    made += 1;
    const words = new Set(puzzle.words.map((word) => word.word));
    assert(words.size === puzzle.words.length, 'hay una palabra repetida en el tablero');
    puzzle.words.forEach((word) => {
      let text = '';
      for (let i = 0; i < word.len; i++) {
        text += word.dir === 'H' ? puzzle.grid[word.r][word.c + i] : puzzle.grid[word.r + i][word.c];
      }
      assert(text === word.word, 'la palabra no coincide con el tablero');
    });
  }
  assert(made === 8, 'salen ocho crucigramas');

  const ana = { id: 'ana', name: 'Ana' };
  const luis = { id: 'luis', name: 'Luis' };
  const solo = new CrucigramaRoom('SOLO', ana);
  assert(solo.setMode('luis', true).error, 'otro no cambia el modo');
  assert(!solo.setMode('ana', true).error, 'puede jugar solo');
  assert(solo.stake === 0 && solo.solo, 'en solitario no se apuesta');
  assert(!solo.admit(luis), 'nadie entra en una sala solo');
  assert(!solo.start('ana').error, 'empieza una persona');
  assert(solo.snapshot('ana').cells.every((cell) => cell.b || !cell.ch), 'la solución no viaja al móvil');
  assert(solo.check('ana').ok, 'en solitario se puede comprobar');
  const word = solo.puzzle.words[0];
  for (let i = 0; i < word.len; i++) {
    const r = word.dir === 'H' ? word.r : word.r + i;
    const c = word.dir === 'H' ? word.c + i : word.c;
    solo.typeLetter('ana', r, c, word.word[i] === 'A' ? 'Z' : 'A');
  }
  solo.check('ana');
  const badCell = word.dir === 'H' ? [word.r, word.c] : [word.r, word.c];
  assert(solo.boardOf('ana').bad[`${badCell[0]},${badCell[1]}`], 'marcar la letra que no vale');
  for (let i = 0; i < word.len; i++) {
    const r = word.dir === 'H' ? word.r : word.r + i;
    const c = word.dir === 'H' ? word.c + i : word.c;
    solo.typeLetter('ana', r, c, word.word[i]);
  }
  assert(solo.snapshot('ana').solved >= 1, 'la palabra correcta queda hecha');

  const pair = new CrucigramaRoom('PARE', ana);
  pair.admit(luis);
  assert(pair.start('ana').error == null, 'empiezan dos');
  assert(pair.check('ana').error, 'en pareja no hay comprobación');
  const first = pair.puzzle.words[0];
  for (let i = 0; i < first.len; i++) {
    const r = first.dir === 'H' ? first.r : first.r + i;
    const c = first.dir === 'H' ? first.c + i : first.c;
    pair.typeLetter('ana', r, c, first.word[i]);
  }
  const anaSnap = pair.snapshot('ana');
  const luisSnap = pair.snapshot('luis');
  assert(anaSnap.solved === 1 && luisSnap.solved === 0, 'cada uno lleva su tablero');
  assert(luisSnap.rival.solved === 1, 'se ve cuántas lleva el otro');
  assert(!JSON.stringify(luisSnap.cells).includes(first.word), 'el otro no ve las letras');
  for (const item of pair.puzzle.words) {
    for (let i = 0; i < item.len; i++) {
      const r = item.dir === 'H' ? item.r : item.r + i;
      const c = item.dir === 'H' ? item.c + i : item.c;
      pair.typeLetter('ana', r, c, item.word[i]);
    }
  }
  assert(pair.status === 'finished' && pair.winnerIds[0] === 'ana', 'quien lo completa gana');
  assert(pair.snapshot('luis').cells.some((cell) => cell.ch && !cell.b), 'al terminar se ve la solución');

  const left = new CrucigramaRoom('LEFT', ana);
  left.admit(luis);
  left.pot = 20;
  left.start('ana');
  left.extract('ana');
  assert(left.status === 'finished' && left.winnerIds[0] === 'luis', 'si uno se va, gana el otro');

  const saved = CrucigramaRoom.fromJSON(pair.toJSON());
  assert(saved && saved.puzzle.words.length === pair.puzzle.words.length, 'la sala se guarda');
  assert(saved.snapshot('luis').solo === false, 'sigue siendo en pareja');
}

if (require.main === module) {
  const t0 = Date.now();
  selfTest();
  console.log(`Crucigrama: ok (${Date.now() - t0} ms)`);
}

module.exports = {
  CrucigramaRoom,
  buildPuzzle,
  STAKE,
  MAX_PLAYERS,
};
