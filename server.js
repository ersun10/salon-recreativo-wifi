// Salón recreativo WiFi. Arranque: npm start  →  http://localhost:42000

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const QRCode = require('qrcode');
const { Server } = require('socket.io');
const { createAuth } = require('./auth');
const { Room, PRICE, DAILY, MAX_CARDS, MAX_PLAYERS } = require('./game');
const { EscobaRoom } = require('./escoba');
const { ChinchonRoom } = require('./chinchon');
const { FigurasRoom } = require('./figuras');
const { AhorcadoRoom } = require('./ahorcado');
const { CrucigramaRoom } = require('./crucigrama');

const PORT = Number(process.env.PORT) || 42000;
const PUBLIC_URL = cleanOrigin(process.env.PUBLIC_URL);
const EXTRA_URLS = String(process.env.EXTRA_URLS || '')
  .split(',')
  .map(cleanOrigin)
  .filter(Boolean);
const AUTH_PASSWORD = process.env.AUTH_PASSWORD || 'family';
const dataDir = path.join(__dirname, 'data');
const walletFile = path.join(dataDir, 'wallets.json');
const roomsFile = path.join(dataDir, 'rooms.json');

const rooms = new Map();
const playerRoom = new Map();
const online = new Map();
const timers = new Map();

let wallets = loadJson(walletFile, {});
let roomTimer = null;
let roomDirtyAt = 0;

function loadJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function ensureDataDir() {
  fs.mkdirSync(dataDir, { recursive: true });
}

function cleanOrigin(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (url.username || url.password || url.search || url.hash) return '';
    if (url.pathname !== '/' && url.pathname !== '') return '';
    return url.origin;
  } catch {
    return '';
  }
}

function authSecret() {
  const fromEnv = String(process.env.AUTH_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  const file = path.join(dataDir, '.auth-secret');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {
    // still not created
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    ensureDataDir();
    fs.writeFileSync(file, generated, { mode: 0o600 });
  } catch (err) {
    console.error('No se ha podido guardar el secreto de sesión:', err.message);
  }
  return generated;
}

function saveWalletsNow() {
  ensureDataDir();
  fs.writeFileSync(walletFile, JSON.stringify(wallets));
}

function saveRoomsNow() {
  clearTimeout(roomTimer);
  roomTimer = null;
  roomDirtyAt = 0;
  ensureDataDir();
  const data = [...rooms.values()].map((room) => room.toJSON());
  fs.writeFileSync(roomsFile, JSON.stringify(data));
}

function saveRoomsSoon() {
  if (!roomDirtyAt) roomDirtyAt = Date.now();
  clearTimeout(roomTimer);
  const wait = Date.now() - roomDirtyAt > 2000 ? 0 : 500;
  roomTimer = setTimeout(() => {
    roomDirtyAt = 0;
    saveRoomsNow();
  }, wait);
}

function todayKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function ensureWallet(id) {
  const day = todayKey();
  let refilled = false;
  const current = wallets[id];
  if (!current || typeof current.coins !== 'number') {
    wallets[id] = { coins: DAILY, day, name: '' };
    saveWalletsNow();
  } else if (current.day !== day) {
    if (current.coins < DAILY) {
      current.coins = DAILY;
      refilled = true;
    }
    current.day = day;
    saveWalletsNow();
  }
  return { wallet: wallets[id], refilled };
}

function charge(id, amount) {
  const { wallet } = ensureWallet(id);
  if (wallet.coins < amount) return false;
  wallet.coins -= amount;
  saveWalletsNow();
  return true;
}

function credit(id, amount) {
  const { wallet } = ensureWallet(id);
  wallet.coins += amount;
  saveWalletsNow();
  return wallet.coins;
}

function cleanName(value) {
  return String(value || '')
    .replace(/[<>&"'`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
}

function cleanId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9-]{8,48}$/.test(value) ? value : null;
}

function cleanCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

function wire(room) {
  room.onEvent = (text) => console.log(`[${room.code}] ${text}`);
}

function remember(room) {
  wire(room);
  rooms.set(room.code, room);
  for (const id of room.players.keys()) playerRoom.set(id, room.code);
}

function restoreRooms() {
  const saved = loadJson(roomsFile, []);
  if (!Array.isArray(saved)) return;
  for (const item of saved) {
    const room = item && item.game === 'escoba'
      ? EscobaRoom.fromJSON(item)
      : item && item.game === 'chinchon'
        ? ChinchonRoom.fromJSON(item)
        : item && item.game === 'figuras'
          ? FigurasRoom.fromJSON(item)
          : item && item.game === 'ahorcado'
            ? AhorcadoRoom.fromJSON(item)
            : item && item.game === 'crucigrama'
              ? CrucigramaRoom.fromJSON(item)
              : Room.fromJSON(item);
    if (room) {
      remember(room);
      settleTable(room);
      syncFiguras(room);
    }
  }
}

function lanIPs() {
  const found = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      const v4 = net.family === 'IPv4' || net.family === 4;
      if (!v4 || net.internal) continue;
      if (String(net.address).startsWith('169.254.')) continue;
      found.push(net.address);
    }
  }
  const rank = (ip) => {
    if (ip.startsWith('192.168.')) return 0;
    if (ip.startsWith('10.')) return 1;
    if (ip.startsWith('172.')) return 2;
    return 3;
  };
  found.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return [...new Set(found)];
}

function defaultRouteIPv4() {
  // `route print` es de Windows; en Linux/la Raspberry no hace falta para nada.
  if (process.platform !== 'win32') return null;
  try {
    const output = require('child_process').execSync('route print -4', { encoding: 'utf8' });
    let best = null;
    for (const line of output.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts[0] !== '0.0.0.0' || parts[1] !== '0.0.0.0' || parts.length < 5) continue;
      const ip = parts[3];
      const metric = Number(parts[4]);
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip) || !Number.isFinite(metric)) continue;
      if (!best || metric < best.metric) best = { ip, metric };
    }
    return best ? best.ip : null;
  } catch {
    return null;
  }
}

function lanUrls() {
  const ips = lanIPs();
  const primary = defaultRouteIPv4();
  const ordered = [];
  if (primary && ips.includes(primary)) ordered.push(primary);
  for (const ip of ips) {
    if (!ordered.includes(ip)) ordered.push(ip);
  }
  const chosen = ordered.length ? ordered : ips;
  // La dirección que se comparte es la de la ruta por defecto (el WiFi de verdad).
  // El resto se queda por si el móvil está en otro adaptador de la misma máquina.
  return (primary && ips.includes(primary) ? [primary] : chosen.slice(0, 1)).map((ip) => `http://${ip}:${PORT}`);
}

function shareUrls() {
  if (PUBLIC_URL) return [PUBLIC_URL, ...EXTRA_URLS];
  return lanUrls();
}

function allowedUrl(target, req) {
  let url;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password || url.search || url.hash) return false;
  if (url.pathname !== '/' && url.pathname !== '') return false;
  const allowed = new Set([
    `http://localhost:${PORT}`,
    `http://127.0.0.1:${PORT}`,
    ...shareUrls(),
    ...lanUrls(),
  ]);
  if (req && req.headers.host) {
    const proto = req.protocol === 'https' ? 'https' : 'http';
    allowed.add(`${proto}://${req.headers.host}`);
  }
  return allowed.has(url.origin);
}

function roomSummaries() {
  return [...rooms.values()]
    .filter((room) => room.status !== 'finished')
    .map((room) => ({
      code: room.code,
      game: room.game || 'bingo',
      hostName: room.players.get(room.hostId)?.name || '',
      players: room.players.size,
      maxPlayers: Number(room.maxPlayers) || MAX_PLAYERS,
      cards: typeof room.cardCount === 'function' ? room.cardCount() : 0,
      status: room.status === 'scoring' ? 'playing' : room.status,
      pot: room.pot || 0,
      solo: !!room.solo,
    }));
}

function emitRoomList() {
  io.emit('rooms', roomSummaries());
}

function emitWallet(id, refilled = false) {
  const sock = online.get(id);
  if (!sock) return;
  const found = ensureWallet(id);
  sock.emit('wallet', { coins: found.wallet.coins, refilled: refilled || found.refilled });
}

function enrich(snap) {
  for (const player of snap.players) {
    const found = ensureWallet(player.id);
    player.coins = found.wallet.coins;
    if (found.refilled) emitWallet(player.id, true);
  }
  const me = snap.players.find((player) => player.isYou);
  snap.yourCoins = me ? me.coins : ensureWallet(snap.yourId).wallet.coins;
  return snap;
}

function emitRoom(room) {
  if (!room) return;
  for (const player of room.players.values()) {
    if (!player.socketId) continue;
    const sock = io.sockets.sockets.get(player.socketId);
    if (!sock) continue;
    sock.emit('state', enrich(room.snapshot(player.id)));
  }
}

function clearAuto(room) {
  const timer = timers.get(room.code);
  if (timer) clearInterval(timer);
  timers.delete(room.code);
}

function autoRunnable(room) {
  if (!room || (room.game || 'bingo') !== 'bingo' || !room.auto || !room.auto.on || room.status !== 'playing') return false;
  for (const player of room.players.values()) if (player.connected) return true;
  return false;
}

function scheduleAuto(room) {
  clearAuto(room);
  if (!autoRunnable(room)) return;
  const timer = setInterval(() => {
    const live = rooms.get(room.code);
    if (!live || !autoRunnable(live)) {
      clearAuto(live || room);
      return;
    }
    performDraw(live, false);
  }, room.auto.everyMs);
  timers.set(room.code, timer);
}

function syncAuto(room) {
  if (autoRunnable(room)) scheduleAuto(room);
  else clearAuto(room);
}

const slapTimers = new Map();
const callTimers = new Map();

function clearFiguras(room) {
  if (!room) return;
  const timer = slapTimers.get(room.code);
  if (timer) clearTimeout(timer);
  slapTimers.delete(room.code);
}

function clearFigurasCall(room) {
  if (!room) return;
  const pending = callTimers.get(room.code);
  if (pending) clearTimeout(pending.timer);
  callTimers.delete(room.code);
}

function stopFiguras(room) {
  clearFiguras(room);
  clearFigurasCall(room);
}

function armFiguras(room) {
  clearFiguras(room);
  if (!room || room.game !== 'figuras' || room.phase !== 'slap' || !room.slap) return;
  const left = Math.max(0, room.slap.openedAt + (room.slapMs || 5000) - Date.now());
  const timer = setTimeout(() => {
    slapTimers.delete(room.code);
    if (room.phase !== 'slap') return;
    const result = room.resolveSlap();
    if (result && result.effect) io.to(room.code).emit('effect', { type: result.effect });
    settleTable(room);
    syncFiguras(room);
    emitRoom(room);
    emitRoomList();
    if (room.status === 'playing') saveRoomsSoon();
    else saveRoomsNow();
  }, left);
  slapTimers.set(room.code, timer);
}

function armFigurasCall(room) {
  if (!room || !room.callNextAt) return;
  const prev = callTimers.get(room.code);
  if (prev && prev.due === room.callNextAt) return;
  if (prev) clearTimeout(prev.timer);
  const due = room.callNextAt;
  const left = Math.max(0, due - Date.now());
  const timer = setTimeout(() => {
    const current = callTimers.get(room.code);
    if (!current || current.timer !== timer) return;
    callTimers.delete(room.code);
    if (room.game !== 'figuras' || room.status !== 'playing' || room.phase !== 'gap') return;
    if (typeof room.stepCall === 'function') room.stepCall();
    emitRoom(room);
    saveRoomsSoon();
  }, left);
  callTimers.set(room.code, { timer, due });
}

function syncFiguras(room) {
  if (!room || room.game !== 'figuras') return;
  if (room.status === 'playing' && room.phase === 'slap') {
    clearFigurasCall(room);
    armFiguras(room);
    return;
  }
  clearFiguras(room);
  if (room.status === 'playing' && room.phase === 'gap') armFigurasCall(room);
  else clearFigurasCall(room);
}

const STAKE = 10;

function isCardGame(room) {
  return !!room && (room.game === 'escoba' || room.game === 'chinchon' || room.game === 'figuras' || room.game === 'ahorcado' || room.game === 'crucigrama');
}

function collectStake(room) {
  const stake = room.stake || STAKE;
  const ids = [...room.players.keys()];
  const poor = ids.filter((id) => ensureWallet(id).wallet.coins < stake);
  if (poor.length) {
    const names = poor.map((id) => room.players.get(id).name).join(', ');
    return { error: poor.length === 1 ? `${names} no tiene ${stake} monedas` : `${names} no tienen ${stake} monedas` };
  }
  for (const id of ids) charge(id, stake);
  room.pot = ids.length * stake;
  room.potPaid = false;
  room.prizeText = '';
  room.pushEvent(`Cada uno apuesta ${stake}. En la mesa hay ${room.pot}`);
  for (const id of ids) emitWallet(id);
  return { ok: true };
}

function refundStake(room) {
  const stake = room.stake || STAKE;
  for (const id of room.players.keys()) {
    credit(id, stake);
    emitWallet(id);
  }
  room.pot = 0;
  room.potPaid = false;
  room.prizeText = '';
}

function settleTable(room) {
  if (!isCardGame(room) || room.status !== 'finished' || room.potPaid || !(room.pot > 0)) return;
  const winners = (room.winnerIds || []).filter((id) => room.players.has(id));
  if (!winners.length) return;
  const share = Math.floor(room.pot / winners.length);
  let rest = room.pot - share * winners.length;
  const names = [];
  for (const id of winners) {
    const extra = rest > 0 ? 1 : 0;
    if (extra) rest -= 1;
    credit(id, share + extra);
    emitWallet(id);
    names.push(room.players.get(id).name);
  }
  room.potPaid = true;
  room.prizeText = winners.length > 1
    ? `${names.join(' y ')} se llevan el bote: ${share} monedas cada una`
    : `${names[0]} se lleva el bote: ${room.pot} monedas`;
  room.pushEvent(room.prizeText);
}

function payAwards(awards) {
  const paid = new Set();
  for (const award of awards || []) {
    credit(award.playerId, award.amount);
    paid.add(award.playerId);
  }
  for (const id of paid) emitWallet(id);
}

function performDraw(room, manual) {
  if (manual && Date.now() - room.lastDrawAt < 350) return { ok: true, ignored: true };
  const result = room.drawBall();
  if (!result.ok) return { ok: false, error: result.error || 'No se ha podido sacar' };
  payAwards(result.awards);
  if (room.auto.on && room.status === 'playing') scheduleAuto(room);
  else clearAuto(room);
  saveRoomsSoon();
  emitRoom(room);
  emitRoomList();
  io.to(room.code).emit('effect', { type: 'ball', n: result.ball });
  if ((result.awards || []).some((award) => award.reason === 'bingo')) {
    io.to(room.code).emit('effect', { type: 'bingo' });
  } else if ((result.awards || []).some((award) => award.reason === 'linea')) {
    io.to(room.code).emit('effect', { type: 'linea' });
  }
  return { ok: true, ball: result.ball };
}

function currentRoom(id) {
  const code = playerRoom.get(id);
  if (!code) return null;
  const room = rooms.get(code);
  if (!room) {
    playerRoom.delete(id);
    return null;
  }
  return room;
}

function leaveRoom(id, socket) {
  const code = playerRoom.get(id);
  if (!code) return null;
  const room = rooms.get(code);
  playerRoom.delete(id);
  if (!room) return null;
  if (socket) socket.leave(code);
  const result = room.extract(id);
  if (!result) return null;
  if (result.empty) {
    clearAuto(room);
    stopFiguras(room);
    rooms.delete(code);
    saveRoomsSoon();
    emitRoomList();
    return { refund: result.refund };
  }
  settleTable(room);
  emitRoom(room);
  syncAuto(room);
  syncFiguras(room);
  saveRoomsSoon();
  emitRoomList();
  return { refund: result.refund };
}

function reply(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}

function fail(ack, error) {
  reply(ack, { ok: false, error });
}

function replyResult(ack, result) {
  if (!result || result.error) fail(ack, (result && result.error) || 'No se ha podido');
  else reply(ack, { ok: true, ...result });
}

function must(socket, ack) {
  const id = socket.data.playerId;
  if (!id) {
    fail(ack, 'Todavía conectando');
    return null;
  }
  const room = currentRoom(id);
  if (!room || !room.players.has(id)) {
    fail(ack, 'No estás en ninguna sala');
    return null;
  }
  return { id, room };
}

function safe(handler) {
  return (...args) => {
    try {
      handler(...args);
    } catch (err) {
      console.error(err);
      const ack = [...args].reverse().find((arg) => typeof arg === 'function');
      fail(ack, 'Ha fallado la mesa');
    }
  };
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 15000, pingTimeout: 30000 });
const auth = createAuth({
  password: AUTH_PASSWORD,
  secret: authSecret(),
  cookieSecure: PUBLIC_URL.startsWith('https://'),
});

io.use(auth.socketMiddleware);
io.engine.use((req, res, next) => {
  if (auth.isAuthenticated(req)) return next();
  res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end('No autorizado');
});

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(auth.router);
app.use(auth.middleware);

app.get('/api/info', (_req, res) => {
  res.json({
    port: PORT,
    urls: shareUrls(),
    price: PRICE,
    daily: DAILY,
    maxCards: MAX_CARDS,
  });
});

app.get('/api/qr.svg', async (req, res) => {
  try {
    const target = String(req.query.u || '');
    if (!allowedUrl(target, req)) return res.status(400).end();
    const svg = await QRCode.toString(target, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#241c14', light: '#fbf6ea' },
    });
    res.setHeader('Cache-Control', 'no-store');
    res.type('image/svg+xml').send(svg);
  } catch (err) {
    console.error(err);
    res.status(500).end();
  }
});

app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  lastModified: false,
  cacheControl: false,
  setHeaders(res) {
    res.setHeader('Cache-Control', 'no-store');
  },
}));

io.on('connection', (socket) => {
  socket.on('hello', safe((payload) => {
    const id = cleanId(payload && payload.playerId);
    if (!id) return;
    const name = cleanName(payload && payload.name);
    socket.data.playerId = id;
    online.set(id, socket);
    const found = ensureWallet(id);
    if (name) {
      found.wallet.name = name;
      saveWalletsNow();
    }
    socket.emit('wallet', { coins: found.wallet.coins, refilled: found.refilled });
    const room = currentRoom(id);
    if (room) {
      const player = room.players.get(id);
      if (player) {
        const back = player.connected === false;
        player.connected = true;
        player.socketId = socket.id;
        if (name) player.name = name;
        socket.join(room.code);
        room.touched = Date.now();
        if (back) room.pushEvent(`${player.name} ha vuelto a la partida`);
        emitRoom(room);
        syncAuto(room);
        syncFiguras(room);
        socket.emit('session', { code: room.code });
      } else socket.emit('session', { code: null });
    } else socket.emit('session', { code: null });
    emitRoomList();
  }));

  socket.on('disconnect', () => {
    const id = socket.data.playerId;
    if (!id) return;
    if (online.get(id) === socket) online.delete(id);
    const room = currentRoom(id);
    if (!room) return;
    const player = room.players.get(id);
    if (!player || player.socketId !== socket.id) return;
    player.connected = false;
    player.socketId = null;
    room.touched = Date.now();
    const away = `${player.name} se ha quedado sin conexión`;
    if (!room.events[0] || room.events[0].text !== away) room.pushEvent(away);
    if (typeof room.noteDisconnect === 'function') {
      const result = room.noteDisconnect();
      if (result && result.effect) io.to(room.code).emit('effect', { type: result.effect });
      settleTable(room);
    }
    syncAuto(room);
    syncFiguras(room);
    emitRoom(room);
    saveRoomsSoon();
  });

  socket.on('createRoom', safe((payload, ack) => {
    const id = socket.data.playerId;
    if (!id) return fail(ack, 'Todavía conectando');
    const found = ensureWallet(id);
    const name = cleanName(payload && payload.name) || cleanName(found.wallet.name);
    if (!name) return fail(ack, 'Escribe tu nombre');
    found.wallet.name = name;
    saveWalletsNow();
    const left = leaveRoom(id, socket);
    if (left && left.refund) credit(id, left.refund);
    let code = makeCode();
    for (let i = 0; i < 20 && rooms.has(code); i++) code = makeCode();
    const kind = payload && payload.game;
    const Factory = kind === 'escoba' ? EscobaRoom : kind === 'chinchon' ? ChinchonRoom : kind === 'figuras' ? FigurasRoom : kind === 'ahorcado' ? AhorcadoRoom : kind === 'crucigrama' ? CrucigramaRoom : Room;
    const room = new Factory(code, { id, name, socketId: socket.id, connected: true });
    remember(room);
    room.pushEvent(`${name} abre la sala`);
    socket.join(code);
    emitWallet(id);
    emitRoom(room);
    emitRoomList();
    saveRoomsSoon();
    reply(ack, { ok: true, code });
  }));

  socket.on('joinRoom', safe((payload, ack) => {
    const id = socket.data.playerId;
    if (!id) return fail(ack, 'Todavía conectando');
    const found = ensureWallet(id);
    const name = cleanName(payload && payload.name) || cleanName(found.wallet.name);
    if (!name) return fail(ack, 'Escribe tu nombre');
    const code = cleanCode(payload && payload.code);
    if (code.length !== 4) return fail(ack, 'El código tiene 4 caracteres');
    const room = rooms.get(code);
    if (!room) return fail(ack, 'No hay ninguna sala con ese código');

    if (playerRoom.get(id) === code) {
      const player = room.admit({ id, name, socketId: socket.id, connected: true });
      if (player) player.socketId = socket.id;
      socket.join(code);
      found.wallet.name = name;
      saveWalletsNow();
      emitWallet(id);
      emitRoom(room);
      syncAuto(room);
      return reply(ack, { ok: true });
    }

    if (room.solo) return fail(ack, 'Esta sala es para jugar solo');
    const cap = room.maxPlayers || MAX_PLAYERS;
    if (room.players.size >= cap) return fail(ack, 'La sala está llena');
    if (isCardGame(room) && room.status !== 'lobby') {
      return fail(ack, 'La partida ya ha empezado');
    }
    const left = leaveRoom(id, socket);
    if (left && left.refund) credit(id, left.refund);
    const player = room.admit({ id, name, socketId: socket.id, connected: true });
    if (!player) return fail(ack, 'No se ha podido entrar');
    playerRoom.set(id, code);
    socket.join(code);
    found.wallet.name = name;
    saveWalletsNow();
    emitWallet(id);
    emitRoom(room);
    emitRoomList();
    syncAuto(room);
    saveRoomsSoon();
    reply(ack, { ok: true });
  }));

  socket.on('leave', safe((_payload, ack) => {
    const id = socket.data.playerId;
    if (!id) return fail(ack, 'Todavía conectando');
    const left = leaveRoom(id, socket);
    const cards = left && left.refund ? left.refund / PRICE : 0;
    if (left && left.refund) credit(id, left.refund);
    emitWallet(id);
    socket.emit('left');
    emitRoomList();
    saveRoomsSoon();
    reply(ack, { ok: true, refunded: cards });
  }));

  function onlyBingo(ctx, ack) {
    if (!ctx || (ctx.room.game || 'bingo') === 'bingo') return true;
    fail(ack, 'Eso es del bingo');
    return false;
  }

  socket.on('buyCards', safe((payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx || !onlyBingo(ctx, ack)) return;
    const result = ctx.room.buy(ctx.id, payload && payload.count, (amount) => charge(ctx.id, amount));
    if (result.error) return fail(ack, result.error);
    emitWallet(ctx.id);
    emitRoom(ctx.room);
    emitRoomList();
    saveRoomsSoon();
    reply(ack, { ok: true });
  }));

  socket.on('refundCard', safe((payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx || !onlyBingo(ctx, ack)) return;
    const result = ctx.room.refund(ctx.id, String((payload && payload.cardId) || ''), (amount) => credit(ctx.id, amount));
    if (result.error) return fail(ack, result.error);
    emitWallet(ctx.id);
    emitRoom(ctx.room);
    emitRoomList();
    saveRoomsSoon();
    reply(ack, { ok: true });
  }));

  socket.on('rename', safe((payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx) return;
    const name = cleanName(payload && payload.name);
    const result = ctx.room.rename(ctx.id, name);
    if (result.error) return fail(ack, result.error);
    ensureWallet(ctx.id).wallet.name = name;
    saveWalletsNow();
    emitRoom(ctx.room);
    saveRoomsSoon();
    reply(ack, { ok: true });
  }));

  socket.on('start', safe((_payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx) return;
    let staked = false;
    if (isCardGame(ctx.room) && ctx.room.status === 'lobby' && !ctx.room.solo) {
      const stake = collectStake(ctx.room);
      if (stake.error) return fail(ack, stake.error);
      staked = true;
    }
    const result = ctx.room.start(ctx.id);
    if (result.error) {
      if (staked) refundStake(ctx.room);
      return fail(ack, result.error);
    }
    syncAuto(ctx.room);
    syncFiguras(ctx.room);
    emitRoom(ctx.room);
    emitRoomList();
    saveRoomsNow();
    reply(ack, { ok: true });
  }));

  socket.on('draw', safe((_payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx || !onlyBingo(ctx, ack)) return;
    if (!ctx.room.canDeal(ctx.id)) return fail(ack, 'Solo el anfitrión saca bolas');
    const result = performDraw(ctx.room, true);
    if (!result.ok) return fail(ack, result.error);
    reply(ack, result);
  }));

  socket.on('setAuto', safe((payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx || !onlyBingo(ctx, ack)) return;
    const result = ctx.room.setAuto(ctx.id, payload && payload.on, Number(payload && payload.everyMs));
    if (result.error) return fail(ack, result.error);
    syncAuto(ctx.room);
    emitRoom(ctx.room);
    saveRoomsSoon();
    reply(ack, { ok: true });
  }));

  socket.on('setManual', safe((payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx || !onlyBingo(ctx, ack)) return;
    const result = ctx.room.setManual(ctx.id, !!(payload && payload.on));
    if (result.error) return fail(ack, result.error);
    emitRoom(ctx.room);
    saveRoomsSoon();
    reply(ack, { ok: true });
  }));

  socket.on('mark', safe((payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx || !onlyBingo(ctx, ack)) return;
    const result = ctx.room.mark(ctx.id, payload && payload.cardId, payload && payload.n);
    if (result.error) return fail(ack, result.error);
    emitRoom(ctx.room);
    saveRoomsSoon();
    reply(ack, { ok: true });
  }));

  socket.on('claim', safe((payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx || !onlyBingo(ctx, ack)) return;
    const result = ctx.room.claim(ctx.id, payload && payload.type);
    if (result.error) return fail(ack, result.error);
    payAwards(result.awards);
    if (ctx.room.status !== 'playing') clearAuto(ctx.room);
    emitRoom(ctx.room);
    emitRoomList();
    saveRoomsNow();
    if (result.effect) io.to(ctx.room.code).emit('effect', { type: result.effect });
    reply(ack, { ok: true, effect: result.effect });
  }));

  socket.on('newRound', safe((_payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx) return;
    if (isCardGame(ctx.room)) settleTable(ctx.room);
    const result = ctx.room.newRound(ctx.id);
    if (result.error) return fail(ack, result.error);
    clearAuto(ctx.room);
    syncFiguras(ctx.room);
    emitRoom(ctx.room);
    emitRoomList();
    saveRoomsNow();
    reply(ack, { ok: true });
  }));

  function cardAct(socket, ack, game, run) {
    const ctx = must(socket, ack);
    if (!ctx) return;
    if (ctx.room.game !== game) return fail(ack, 'Esta sala es de otro juego');
    const result = run(ctx);
    if (!result || result.error) return fail(ack, (result && result.error) || 'No se ha podido');
    if (result.effect) io.to(ctx.room.code).emit('effect', { type: result.effect });
    if (result.effectSelf) socket.emit('effect', { type: result.effectSelf });
    settleTable(ctx.room);
    syncFiguras(ctx.room);
    emitRoom(ctx.room);
    emitRoomList();
    if (ctx.room.status === 'playing') saveRoomsSoon();
    else saveRoomsNow();
    reply(ack, { ok: true });
  }

  socket.on('escobaOptions', safe((payload, ack) => {
    cardAct(socket, ack, 'escoba', (ctx) => ctx.room.setOptions(ctx.id, payload || {}));
  }));

  socket.on('escobaPlay', safe((payload, ack) => {
    cardAct(socket, ack, 'escoba', (ctx) => ctx.room.play(ctx.id, payload && payload.card, payload && payload.take));
  }));

  socket.on('chinchonDraw', safe((payload, ack) => {
    cardAct(socket, ack, 'chinchon', (ctx) => ctx.room.draw(ctx.id, payload && payload.from));
  }));

  socket.on('chinchonDrop', safe((payload, ack) => {
    cardAct(socket, ack, 'chinchon', (ctx) => ctx.room.drop(ctx.id, payload && payload.card, !!(payload && payload.close)));
  }));

  socket.on('figurasOptions', safe((payload, ack) => {
    cardAct(socket, ack, 'figuras', (ctx) => ctx.room.setOptions(ctx.id, payload || {}));
  }));

  socket.on('figurasPlay', safe((_payload, ack) => {
    cardAct(socket, ack, 'figuras', (ctx) => ctx.room.play(ctx.id));
  }));

  socket.on('figurasMano', safe((_payload, ack) => {
    cardAct(socket, ack, 'figuras', (ctx) => ctx.room.mano(ctx.id));
  }));

  socket.on('ahorcadoWord', safe((payload, ack) => {
    cardAct(socket, ack, 'ahorcado', (ctx) => ctx.room.setWord(ctx.id, payload && payload.word, payload && payload.hint));
  }));

  socket.on('ahorcadoLetter', safe((payload, ack) => {
    cardAct(socket, ack, 'ahorcado', (ctx) => ctx.room.guessLetter(ctx.id, payload && payload.letter));
  }));

  socket.on('ahorcadoSolve', safe((payload, ack) => {
    cardAct(socket, ack, 'ahorcado', (ctx) => ctx.room.guessWord(ctx.id, payload && payload.word));
  }));

  socket.on('crucigramaMode', safe((payload, ack) => {
    cardAct(socket, ack, 'crucigrama', (ctx) => ctx.room.setMode(ctx.id, !!(payload && payload.solo)));
  }));

  socket.on('crucigramaLetter', safe((payload, ack) => {
    cardAct(socket, ack, 'crucigrama', (ctx) => ctx.room.typeLetter(ctx.id, payload && payload.r, payload && payload.c, payload && payload.letter));
  }));

  socket.on('crucigramaCheck', safe((_payload, ack) => {
    cardAct(socket, ack, 'crucigrama', (ctx) => ctx.room.check(ctx.id));
  }));

  socket.on('nextHand', safe((_payload, ack) => {
    const ctx = must(socket, ack);
    if (!ctx) return;
    if (!isCardGame(ctx.room)) return fail(ack, 'Esta sala es de otro juego');
    settleTable(ctx.room);
    const result = ctx.room.nextHand(ctx.id);
    if (!result || result.error) return fail(ack, (result && result.error) || 'No se ha podido');
    emitRoom(ctx.room);
    emitRoomList();
    saveRoomsNow();
    reply(ack, { ok: true });
  }));
});

setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const [code, room] of rooms) {
    let anyone = false;
    for (const player of room.players.values()) if (player.connected) anyone = true;
    const limit = room.status === 'lobby' ? 2 * 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
    if (!anyone && now - (room.touched || room.createdAt || now) > limit) {
      console.log(`[${code}] sala cerrada por inactividad`);
      clearAuto(room);
      stopFiguras(room);
      for (const id of room.players.keys()) {
        if (playerRoom.get(id) === code) playerRoom.delete(id);
      }
      rooms.delete(code);
      changed = true;
    }
  }
  if (changed) {
    saveRoomsNow();
    emitRoomList();
  }
}, 60 * 1000);

function shutdown() {
  saveWalletsNow();
  saveRoomsNow();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

restoreRooms();

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`El puerto ${PORT} ya está en uso. Cierra la otra ventana de Bingo y vuelve a intentarlo.`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, '0.0.0.0', () => {
  const shared = shareUrls();
  console.log('');
  console.log('  Salón listo: bingo, escoba, chinchón, sota caballo y rey, el ahorcado y el crucigrama');
  console.log(`  En este equipo:  http://localhost:${PORT}`);
  if (PUBLIC_URL) {
    console.log(`  En internet:     ${PUBLIC_URL}`);
    for (const url of EXTRA_URLS) console.log(`  También:         ${url}`);
  } else if (shared.length) {
    for (const url of shared) console.log(`  En la red:       ${url}`);
  }
  console.log('  Acceso protegido con contraseña.');
  console.log('');
  if (!PUBLIC_URL) {
    console.log(`  Abre el puerto ${PORT} en el router (TCP) hacia este ordenador para que entren desde fuera.`);
  }
  console.log('');
});
