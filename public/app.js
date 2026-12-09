const storage = window.localStorage;
const net = document.getElementById('net');
const pending = new Set();

let playerId = storage.getItem('bingo.playerId');
if (!playerId) {
  playerId = (window.crypto && crypto.randomUUID && crypto.randomUUID())
    || `p-${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
  storage.setItem('bingo.playerId', playerId);
}

let muted = storage.getItem('bingo.mute') === '1';
let info = {};
let coins = null;
let room = null;
let openRooms = [];
let screen = '';
let boardOpen = window.matchMedia('(min-width: 900px)').matches;
const GAME_NAME = { bingo: 'Bingo', escoba: 'Escoba', chinchon: 'Chinchón' };
let gamePick = storage.getItem('bingo.game') || 'bingo';
if (!GAME_NAME[gamePick]) gamePick = 'bingo';
let audioCtx = null;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function cleanName(value) {
  return String(value || '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);
}

function savedName() {
  return storage.getItem('bingo.name') || '';
}

function money(value) {
  return value == null ? '…' : `${value} monedas`;
}

function decade(n) {
  if (n >= 80) return 'd8';
  return `d${Math.floor(n / 10)}`;
}

function serialOf(id) {
  let hash = 0;
  const text = String(id);
  for (let i = 0; i < text.length; i++) hash = (hash * 33 + text.charCodeAt(i)) >>> 0;
  return String(1000 + (hash % 9000));
}

function bestShare() {
  const host = location.hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') return location.origin;
  if (info.urls && info.urls.length) return info.urls[0];
  return location.origin;
}

function plainUrl(url) {
  return String(url || '').replace(/^https?:\/\//, '');
}

function toast(text, kind) {
  const el = document.createElement('div');
  el.className = `toast ${kind || ''}`;
  el.textContent = text;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function audio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || muted) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function tone(freq, when, dur, type, gain) {
  const ac = audio();
  if (!ac) return;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type || 'sine';
  osc.frequency.value = freq;
  const start = ac.currentTime + when;
  amp.gain.setValueAtTime(gain || 0.05, start);
  amp.gain.exponentialRampToValueAtTime(0.001, start + dur);
  osc.connect(amp);
  amp.connect(ac.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

function blip() {
  tone(523.25, 0, 0.08, 'sine', 0.05);
  tone(783.99, 0.07, 0.12, 'sine', 0.045);
  if (!muted && navigator.vibrate) navigator.vibrate(18);
}

function fanfare(big) {
  const notes = big ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
  notes.forEach((freq, i) => tone(freq, i * 0.12, 0.2, 'triangle', big ? 0.07 : 0.05));
  if (!muted && navigator.vibrate) navigator.vibrate(big ? [30, 40, 30, 40, 90] : [20, 30, 20]);
}

function confetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const root = document.createElement('div');
  root.className = 'confetti';
  const colors = ['#e8c36a', '#d6453d', '#fffaf0', '#1f8f55', '#e08a2c'];
  for (let i = 0; i < 42; i++) {
    const bit = document.createElement('i');
    bit.style.left = `${Math.random() * 100}%`;
    bit.style.background = colors[i % colors.length];
    bit.style.animationDelay = `${Math.random() * 0.15}s`;
    bit.style.animationDuration = `${1 + Math.random() * 0.45}s`;
    root.appendChild(bit);
  }
  document.body.appendChild(root);
  setTimeout(() => root.remove(), 1700);
}

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-999px';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  toast(message || 'Copiado');
}

function ask(event, data, onOk) {
  if (!socket.connected) return toast('Sin conexión con la mesa', 'bad');
  if (pending.has(event)) return;
  pending.add(event);
  let done = false;
  const finish = (res) => {
    if (done) return;
    done = true;
    pending.delete(event);
    if (!res || res.ok === false) toast((res && res.error) || 'No se ha podido', 'bad');
    else if (onOk) onOk(res);
  };
  socket.emit(event, data || {}, finish);
  setTimeout(() => finish({ ok: false, error: 'La mesa no responde' }), 5000);
}

function cardHtml(card, options) {
  const opts = options || {};
  const cells = card.grid.map((row, r) => row.map((n) => (
    n == null
      ? `<div class="cell empty" data-row="${r}"></div>`
      : `<div class="cell" data-n="${n}" data-row="${r}">${n}</div>`
  )).join('')).join('');
  return `
    <article class="carton ${opts.extraClass || ''}" data-id="${esc(card.id)}">
      ${opts.caption ? `<p class="caption">${esc(opts.caption)}</p>` : ''}
      <div class="carton-top"><span>BINGO</span><span>nº ${serialOf(card.id)}</span></div>
      <div class="grid">${cells}</div>
    </article>`;
}

function playersHtml() {
  return room.players.map((player) => `
    <li class="${player.connected ? '' : 'off'}">
      <div class="who">
        <strong>${esc(player.name)}</strong>
        ${player.isHost ? '<span class="badge">Anfitrión</span>' : ''}
        ${player.isYou ? '<span class="badge you">Tú</span>' : ''}
        ${player.connected ? '' : '<span class="badge off">Fuera</span>'}
      </div>
      <span class="meta">${player.cards} cart. · ${player.coins} mon.</span>
    </li>`).join('');
}

function potHtml() {
  const prizes = room.prizes;
  const house = prizes.lineaBoost || prizes.bingoBoost;
  return `
    <p class="pot-num">${room.pot} <small>en el bote</small></p>
    <p>Línea <strong>${prizes.linea}</strong> · Bingo <strong>${prizes.bingo}</strong></p>
    <p class="fine">${room.cardCount} ${room.cardCount === 1 ? 'cartón' : 'cartones'} en la sala${house ? '. La casa completa el mínimo: línea 20, bingo 60.' : ''}</p>`;
}

function buyHtml() {
  const have = room.yourCards.length;
  const roomLeft = room.maxCards - have;
  const afford = Math.floor((coins || 0) / room.price);
  const max = Math.min(3, roomLeft, afford);
  if (roomLeft <= 0) return '<p class="fine">Ya tienes el máximo de cartones.</p>';
  if (afford <= 0) return '<p class="fine">No te llegan las monedas. Si mañana tienes menos de 200, se reponen.</p>';
  let html = '<div class="buy-row">';
  for (let n = 1; n <= max; n++) {
    const cls = n === 1 ? 'btn btn-gold' : 'btn btn-ghost';
    const label = n === 1 ? 'cartón' : 'cartones';
    html += `<button type="button" class="${cls}" data-buy="${n}">${n} ${label} · ${n * room.price}</button>`;
  }
  html += '</div>';
  return html;
}

function autoHtml() {
  if (!room.youCanDeal || room.status === 'finished') return '';
  const speeds = [[4000, 'Lenta'], [2500, 'Normal'], [1600, 'Rápida']];
  return `
    <div class="auto-row">
      <button type="button" class="chip ${room.auto.on ? 'on' : ''}" id="auto-toggle">${room.auto.on ? 'Auto' : 'Manual'}</button>
      ${speeds.map(([ms, label]) => `<button type="button" class="chip ${room.auto.everyMs === ms ? 'on' : ''}" data-speed="${ms}">${label}</button>`).join('')}
    </div>
    ${room.status === 'lobby' && room.auto.on ? '<p class="fine">Al empezar, el bombo tira solo.</p>' : ''}
    <p id="countdown" class="fine countdown"></p>`;
}

function lobbyDock() {
  if (!room.youCanDeal) return `<p class="hint">${esc(room.hostName)} empezará cuando estéis listos.</p>`;
  const hint = room.cardCount < 1
    ? 'Comprad al menos un cartón.'
    : `${room.cardCount} ${room.cardCount === 1 ? 'cartón listo' : 'cartones listos'}.`;
  return `<button type="button" class="btn btn-gold" id="start" ${room.cardCount < 1 ? 'disabled' : ''}>Empezar partida</button><p class="hint">${hint}</p>`;
}

function playDock() {
  if (room.status === 'finished') {
    if (room.youCanDeal) return '<button type="button" class="btn btn-gold" id="again">Nueva partida</button>';
    return `<p class="hint">Esperando a que ${esc(room.hostName)} abra otra partida.</p>`;
  }
  let html = '';
  const claiming = room.canClaim.bingo || room.canClaim.linea;
  if (room.canClaim.bingo) {
    html += '<button type="button" class="btn btn-bingo" data-claim="bingo">¡BINGO!</button>';
    if (!room.linea) html += '<p class="hint">También se lleva la línea.</p>';
  } else if (room.canClaim.linea) {
    html += '<button type="button" class="btn btn-line" data-claim="linea">¡LÍNEA!</button>';
  }
  if (room.youCanDeal) {
    html += `<button type="button" class="${claiming ? 'btn btn-ghost' : 'btn btn-gold'}" id="draw">Sacar bola</button>`;
  } else if (!claiming) {
    html += `<p class="hint">${esc(room.hostConnected ? room.hostName : 'Alguien')} saca las bolas.</p>`;
  }
  return html;
}

function boardHtml() {
  const called = new Set(room.called);
  let html = '';
  for (let n = 1; n <= 90; n++) {
    const cls = ['bn'];
    if (called.has(n)) cls.push('on');
    if (n === room.lastBall) cls.push('hot');
    html += `<span class="${cls.join(' ')}">${n}</span>`;
  }
  return html;
}

function paintBalance() {
  document.querySelectorAll('[data-balance]').forEach((el) => {
    el.textContent = money(coins);
  });
}

function paintMute() {
  const button = document.getElementById('mute');
  if (!button) return;
  button.textContent = muted ? 'Silencio' : 'Sonido';
  button.setAttribute('aria-pressed', muted ? 'true' : 'false');
}

function paintEconomy() {
  const el = document.getElementById('economy');
  if (!el) return;
  const daily = info.daily || 200;
  const price = info.price || 10;
  if (gamePick === 'escoba' || gamePick === 'chinchon') {
    el.textContent = 'Cada jugador apuesta 10 monedas. Quien gana la partida se lleva todo el bote.';
  } else el.textContent = `Hoy entras con ${daily} monedas. Cada cartón cuesta ${price}.`;
}

function paintRules() {
  const root = document.getElementById('rules');
  if (!root) return;
  const price = info.price || 10;
  const daily = info.daily || 200;
  const games = {
    bingo: `
      <li>Cada cartón cuesta ${price} monedas. El día empieza con ${daily}. Si al día siguiente tienes menos, vuelves a ${daily}; lo que hayas ganado se conserva.</li>
      <li>El cartón tiene 15 números en 3 filas. El anfitrión saca bolas del 1 al 90 y se tachan solas.</li>
      <li>La primera fila completa es la línea: 30% del bote, mínimo 20. El cartón entero es el bingo: el resto, mínimo 60. Hay que cantarlo con el botón.</li>`,
    escoba: `
      <li>Baraja de 40. Tres cartas y cuatro en la mesa. Se captura sumando exactamente 15. La sota vale 8, el caballo 9 y el rey 10.</li>
      <li>Vaciar la mesa es una escoba. Al final puntúan las escobas, el siete de oros y la mayoría de cartas, oros y sietes.</li>
      <li>Gana quien llega a 15, o a 21 si lo pacta el anfitrión. Con 4 jugadores se puede jugar por parejas.</li>
      <li>Cada jugador apuesta 10 monedas. Quien gana la partida se lleva todas las de la mesa.</li>`,
    chinchon: `
      <li>Baraja de 40 y siete cartas. Robas del mazo o del descarte y tiras una. No puedes devolver la que acabas de coger.</li>
      <li>Tríos del mismo número y escaleras del mismo palo, del as al rey, con el 7 seguido de la sota. El as no sigue al rey.</li>
      <li>Cierras con 5 puntos sueltos o menos. Con todo ligado, menos diez. Siete seguidas de un palo es chinchón y gana la partida. Quien pasa de 100 queda fuera.</li>
      <li>Cada jugador apuesta 10 monedas. Quien gana la partida se lleva todas las de la mesa.</li>`,
  };
  root.innerHTML = `
    <details class="rules">
      <summary>Cómo se juega</summary>
      <ol>
        <li>Quien esté en el mismo WiFi abre la dirección de arriba.</li>
        <li>Elige bingo, escoba o chinchón. Una persona crea la sala y el resto entra con el código, o tocando la sala en la lista.</li>
        ${games[gamePick] || games.bingo}
      </ol>
    </details>`;
}

function paintShare() {
  const url = bestShare();
  const el = document.getElementById('share-url');
  if (el) {
    const known = (info.urls && info.urls.length) || (location.hostname !== 'localhost' && location.hostname !== '127.0.0.1');
    el.textContent = known ? plainUrl(url) : 'Buscando la dirección del WiFi…';
  }
  const img = document.getElementById('qr');
  if (img && url) {
    const src = `/api/qr.svg?u=${encodeURIComponent(url)}`;
    if (img.getAttribute('src') !== src) {
      img.onerror = () => { img.hidden = true; };
      img.src = src;
      img.hidden = false;
    }
  }
  const extra = document.getElementById('extra-urls');
  if (extra) {
    const others = (info.urls || []).filter((item) => item !== url);
    extra.textContent = others.length ? `Otras: ${others.map(plainUrl).join(' · ')}` : '';
  }
}

function paintRoomList() {
  const root = document.getElementById('room-list');
  if (!root) return;
  if (!openRooms.length) {
    root.innerHTML = '<p class="fine">Nadie ha abierto sala todavía. Crea la primera.</p>';
    return;
  }
  root.innerHTML = openRooms.map((item) => {
    const state = item.status === 'playing' ? 'En juego' : item.status === 'finished' ? 'Terminada' : 'Esperando';
    const people = item.players === 1 ? 'jugador' : 'jugadores';
    const cardWord = item.cards === 1 ? 'cartón' : 'cartones';
    const game = GAME_NAME[item.game] || 'Bingo';
    const detail = item.game && item.game !== 'bingo'
      ? `${esc(item.hostName)} · ${item.players} ${people}`
      : `${esc(item.hostName)} · ${item.players} ${people} · ${item.cards} ${cardWord}`;
    return `
      <button type="button" class="roomrow" data-join="${esc(item.code)}">
        <span class="rowtop"><b>${esc(item.code)}</b><span class="pill">${game} · ${state}</span></span>
        <span class="fine">${detail}</span>
      </button>`;
  }).join('');
}

function mountHome() {
  document.getElementById('app').innerHTML = `
    <div class="screen">
      <header class="hero">
        <p class="eyebrow">Misma WiFi · sala con código</p>
        <h1>Salón</h1>
        <p class="lede">Bingo, escoba y chinchón para los móviles de casa.</p>
        <p class="balance" data-balance>…</p>
        <p class="fine" id="economy"></p>
      </header>
      <div class="gamegrid" id="gamegrid">
        <button type="button" class="gamepick" data-game="bingo">Bingo<small>cartones</small></button>
        <button type="button" class="gamepick" data-game="escoba">Escoba<small>sumar 15</small></button>
        <button type="button" class="gamepick" data-game="chinchon">Chinchón<small>ligar cartas</small></button>
      </div>
      <section class="panel">
        <label for="name">Tu nombre
          <input id="name" maxlength="18" autocomplete="nickname" enterkeyhint="done" placeholder="Ana" value="${esc(savedName())}">
        </label>
        <button type="button" class="btn btn-gold" id="create">Crear sala</button>
        <div class="join-row">
          <input id="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="CÓDIGO" aria-label="Código de sala">
          <button type="button" class="btn btn-ghost" id="join">Entrar</button>
        </div>
      </section>
      <h2>Salas en esta WiFi</h2>
      <div id="room-list"></div>
      <section class="sharebox">
        <p class="eyebrow">Abrid esto en el móvil</p>
        <img id="qr" alt="Código QR de la mesa" width="200" height="200">
        <p id="share-url" class="url"></p>
        <button type="button" class="btn btn-ghost" id="copy-url">Copiar dirección</button>
        <p id="extra-urls" class="fine"></p>
      </section>
      <div id="rules"></div>
    </div>`;
  paintRules();
}

function mountLobby() {
  document.getElementById('app').innerHTML = `
    <div class="screen">
      <header class="topbar">
        <button type="button" class="iconbtn" id="leave">Salir</button>
        <span data-balance>…</span>
        <button type="button" class="iconbtn" id="mute">Sonido</button>
      </header>
      <p class="eyebrow">Sala · toca el código para copiarlo</p>
      <h1 id="bigcode" class="roomcode"></h1>
      <label class="rename">Tu nombre
        <input id="rename" maxlength="18" autocomplete="nickname" enterkeyhint="done">
      </label>
      <button type="button" class="btn btn-ghost" id="share">Compartir invitación</button>
      <p class="fine" id="invite-url"></p>
      <section class="pot" id="pot"></section>
      <h2>En la sala</h2>
      <ul class="people" id="players"></ul>
      <h2>Tus cartones</h2>
      <div id="cards"></div>
      <div id="buy"></div>
      <div id="auto"></div>
      <div class="dock" id="dock"></div>
    </div>`;
  const input = document.getElementById('rename');
  input.value = (room && room.yourName) || savedName();
}

function mountPlay() {
  document.getElementById('app').innerHTML = `
    <div class="screen">
      <div class="layout">
        <div class="ballbar">
          <header class="topbar">
            <button type="button" class="iconbtn" id="leave">Salir</button>
            <div class="top-mid">
              <strong id="room-code" class="topcode"></strong>
              <span data-balance>…</span>
            </div>
            <button type="button" class="iconbtn" id="mute">Sonido</button>
          </header>
          <div id="ball" aria-live="polite"></div>
          <div id="recent" class="recent"></div>
        </div>
        <div id="banner" aria-live="assertive"></div>
        <p id="dealnote" class="fine"></p>
        <section class="sheets">
          <div id="showcase"></div>
          <h2>Tus cartones</h2>
          <p class="fine">Se tachan solos. Cuando cierres una fila o el cartón, cántalo abajo.</p>
          <div id="cards"></div>
        </section>
        <section class="side">
          <div id="auto"></div>
          <p class="keys">Espacio saca bola. Si puedes cantar, el espacio canta.</p>
          <button type="button" class="textbtn" id="board-toggle">Ver tablero</button>
          <div id="board" class="board" hidden></div>
          <div id="feed"></div>
          <details class="people-box">
            <summary id="people-sum">Jugadores</summary>
            <ul class="people" id="players"></ul>
          </details>
          <div class="dock" id="dock"></div>
        </section>
      </div>
    </div>`;
}

function paintGamePick() {
  document.querySelectorAll('.gamepick').forEach((button) => {
    const on = button.dataset.game === gamePick;
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const create = document.getElementById('create');
  if (create) create.textContent = `Crear sala de ${GAME_NAME[gamePick] || 'Bingo'}`;
  paintEconomy();
  paintRules();
}

function paintHome() {
  paintRoomList();
  paintShare();
  paintGamePick();
}

function paintLobby() {
  const code = document.getElementById('bigcode');
  if (code) code.textContent = room.code;
  const input = document.getElementById('rename');
  if (input && document.activeElement !== input && input.value !== room.yourName) input.value = room.yourName;
  const invite = document.getElementById('invite-url');
  if (invite) invite.textContent = plainUrl(bestShare());
  const pot = document.getElementById('pot');
  if (pot) pot.innerHTML = potHtml();
  const people = document.getElementById('players');
  if (people) people.innerHTML = playersHtml();
  const cards = document.getElementById('cards');
  if (cards) {
    cards.innerHTML = room.yourCards.length
      ? room.yourCards.map((card, i) => `
          <div class="mini-wrap">
            ${cardHtml(card, { extraClass: 'compact', caption: `Cartón ${i + 1}` })}
            <button type="button" class="textbtn" data-refund="${esc(card.id)}">Devolver · +${room.price}</button>
          </div>`).join('')
      : '<p class="fine">Todavía no tienes cartones.</p>';
  }
  const buy = document.getElementById('buy');
  if (buy) buy.innerHTML = buyHtml();
  paintAuto();
  const dock = document.getElementById('dock');
  const sig = `${room.youCanDeal}|${room.cardCount}|${room.hostName}`;
  if (dock && dock.dataset.sig !== sig) {
    dock.dataset.sig = sig;
    dock.innerHTML = lobbyDock();
  }
}

function paintAuto() {
  const el = document.getElementById('auto');
  if (!el || !room) return;
  const sig = `${room.youCanDeal}|${room.status}|${room.auto.on}|${room.auto.everyMs}`;
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  el.innerHTML = autoHtml();
}

function paintBall() {
  const el = document.getElementById('ball');
  if (!el) return;
  const key = room.lastBall == null ? '' : String(room.lastBall);
  if (el.dataset.n === key) return;
  el.dataset.n = key;
  if (room.lastBall == null) {
    el.innerHTML = '<div class="bigball idle" aria-hidden="true">–</div><p class="ballcap">Todavía no ha salido ninguna</p>';
    return;
  }
  el.innerHTML = `<div class="bigball fresh ${decade(room.lastBall)}">${room.lastBall}</div><p class="ballcap">Bola ${room.called.length} de 90</p>`;
}

function paintRecent() {
  const el = document.getElementById('recent');
  if (!el) return;
  const prev = room.called.slice(-6, -1);
  el.innerHTML = prev.map((n) => `<span class="miniball ${decade(n)}">${n}</span>`).join('');
}

function paintBanner() {
  const el = document.getElementById('banner');
  if (!el) return;
  if (room.bingo) {
    const line = room.linea ? `<p>Línea de ${esc(room.linea.name)} · +${room.linea.amount}</p>` : '';
    el.hidden = false;
    el.className = 'banner bingo';
    el.innerHTML = `<p>¡Bingo de ${esc(room.bingo.name)}!</p><p class="gain">+${room.bingo.amount} monedas</p>${line}`;
    return;
  }
  if (room.linea) {
    el.hidden = false;
    el.className = 'banner';
    el.innerHTML = `<p>Línea de ${esc(room.linea.name)} · +${room.linea.amount} monedas</p><p class="fine">Se sigue hasta el bingo.</p>`;
    return;
  }
  el.hidden = true;
  el.innerHTML = '';
}

function paintBoard() {
  const box = document.getElementById('board');
  const toggle = document.getElementById('board-toggle');
  if (!box || !toggle || !room) return;
  box.hidden = !boardOpen;
  toggle.textContent = boardOpen ? 'Ocultar tablero' : `Ver tablero · ${room.called.length}/90`;
  if (boardOpen) box.innerHTML = boardHtml();
}

function paintOwnCards() {
  const root = document.getElementById('cards');
  if (!root) return;
  const cards = room.yourCards || [];
  const sig = cards.map((card) => card.id).join('|');
  if (root.dataset.sig !== sig) {
    root.dataset.sig = sig;
    root.innerHTML = cards.length
      ? cards.map((card, i) => cardHtml(card, { caption: `Cartón ${i + 1}` })).join('')
      : '<p class="fine">No llevas cartones en esta partida. Puedes mirar y comprar en la siguiente.</p>';
  }
  const called = new Set(room.called);
  root.querySelectorAll('.carton').forEach((carton) => {
    const meta = cards.find((card) => card.id === carton.dataset.id);
    carton.classList.toggle('ready', !!(meta && meta.full && !room.bingo));
    carton.querySelectorAll('.cell').forEach((cell) => {
      const row = Number(cell.dataset.row);
      const n = cell.dataset.n ? Number(cell.dataset.n) : null;
      if (n != null) {
        cell.classList.toggle('on', called.has(n));
        cell.classList.toggle('hot', n === room.lastBall);
      }
      const openLine = !!(meta && meta.rows.includes(row) && !room.linea);
      const wonLine = !!(room.linea && room.linea.playerId === room.yourId && room.linea.cardId === carton.dataset.id && room.linea.row === row);
      cell.classList.toggle('line', openLine);
      cell.classList.toggle('won', wonLine);
    });
  });
}

function paintShowcase() {
  const el = document.getElementById('showcase');
  if (!el) return;
  if (!room.bingo) {
    el.innerHTML = '';
    el.dataset.key = '';
    return;
  }
  if (el.dataset.key !== room.bingo.cardId) {
    el.dataset.key = room.bingo.cardId;
    el.innerHTML = `<h2>Cartón ganador</h2>${cardHtml({ id: room.bingo.cardId, grid: room.bingo.grid }, { caption: room.bingo.name })}`;
  }
  const called = new Set(room.called);
  el.querySelectorAll('.cell[data-n]').forEach((cell) => {
    const n = Number(cell.dataset.n);
    cell.classList.toggle('on', called.has(n));
    cell.classList.toggle('hot', n === room.lastBall);
  });
}

function paintPlay() {
  const code = document.getElementById('room-code');
  if (code) code.textContent = room.code;
  paintBall();
  paintRecent();
  paintBanner();
  const note = document.getElementById('dealnote');
  if (note) {
    note.textContent = room.status === 'playing' && !room.hostConnected && room.youCanDeal
      ? 'El anfitrión no está conectado: puedes sacar tú.'
      : '';
  }
  paintAuto();
  paintBoard();
  const feed = document.getElementById('feed');
  if (feed) feed.innerHTML = room.events.length ? `<ul class="feed">${room.events.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>` : '';
  const sum = document.getElementById('people-sum');
  if (sum) sum.textContent = `Jugadores · ${room.players.length}`;
  const people = document.getElementById('players');
  if (people) people.innerHTML = playersHtml();
  paintShowcase();
  paintOwnCards();
  const dock = document.getElementById('dock');
  const sig = `${room.status}|${room.youCanDeal}|${room.canClaim.linea}|${room.canClaim.bingo}|${room.linea ? 1 : 0}|${room.hostName}|${room.hostConnected}`;
  if (dock && dock.dataset.sig !== sig) {
    dock.dataset.sig = sig;
    dock.innerHTML = playDock();
  }
}

function applyScreen() {
  if (room && (room.game === 'escoba' || room.game === 'chinchon')) {
    screen = room.status === 'lobby' ? 'card-lobby' : 'card-table';
    if (window.Mesas) Mesas.apply(room);
    return;
  }
  if (window.Mesas) Mesas.reset();
  document.body.dataset.game = 'bingo';
  const next = !room ? 'home' : room.status === 'lobby' ? 'lobby' : 'play';
  if (next !== screen) {
    screen = next;
    document.body.dataset.screen = screen;
    if (screen === 'home') mountHome();
    if (screen === 'lobby') mountLobby();
    if (screen === 'play') mountPlay();
    document.title = room ? `Bingo ${room.code}` : 'Salón';
  }
  if (screen === 'home') paintHome();
  if (screen === 'lobby') paintLobby();
  if (screen === 'play') paintPlay();
  paintBalance();
  paintMute();
}

function readName() {
  const input = document.getElementById('name');
  const name = cleanName(input ? input.value : savedName());
  if (name) storage.setItem('bingo.name', name);
  return name;
}

function createRoom() {
  const name = readName();
  if (!name) return toast('Escribe tu nombre', 'bad');
  ask('createRoom', { name, game: gamePick });
}

function joinCode(code) {
  const name = readName();
  if (!name) {
    const input = document.getElementById('name');
    if (input) input.focus();
    return toast('Escribe tu nombre', 'bad');
  }
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (clean.length !== 4) return toast('El código tiene 4 caracteres', 'bad');
  ask('joinRoom', { name, code: clean });
}

function leaveRoom() {
  if (room && room.game && room.game !== 'bingo' && room.status !== 'lobby') {
    if (!window.confirm('Si sales ahora abandonas la partida. ¿Sales?')) return;
  } else if (room && room.status !== 'lobby') {
    if (!window.confirm('Si sales ahora pierdes los cartones de esta partida. ¿Sales?')) return;
  }
  ask('leave', {}, (res) => {
    if (res.refunded) {
      toast(res.refunded === 1 ? `Cartón devuelto · +${room ? room.price : 10}` : `Has recuperado ${res.refunded * (room ? room.price : 10)} monedas`);
    }
  });
}

async function shareInvite() {
  if (!room) return;
  const label = GAME_NAME[room.game] || 'Bingo';
  const text = `${label} en el WiFi\n${bestShare()}\nCódigo: ${room.code}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: label, text });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  await copyText(text, 'Invitación copiada');
}

if (typeof io !== 'function') {
  document.getElementById('app').textContent = 'No se ha podido abrir la mesa.';
  throw new Error('socket.io no está disponible');
}

const socket = io();

socket.on('connect', () => {
  net.hidden = true;
  socket.emit('hello', { playerId, name: savedName() });
});

socket.on('disconnect', () => {
  net.hidden = false;
  net.textContent = 'Sin conexión. Reintentando…';
});

socket.on('wallet', (wallet) => {
  coins = wallet.coins;
  if (wallet.refilled) toast('Nuevo día: vuelves a tener 200 monedas');
  if (screen === 'lobby') paintLobby();
  paintBalance();
});

socket.on('rooms', (list) => {
  openRooms = list || [];
  if (screen === 'home') paintRoomList();
});

socket.on('state', (next) => {
  room = next;
  if (typeof next.yourCoins === 'number') coins = next.yourCoins;
  applyScreen();
});

socket.on('left', () => {
  room = null;
  applyScreen();
});

socket.on('effect', (effect) => {
  if (!effect) return;
  if (effect.type === 'ball') blip();
  if (effect.type === 'linea') fanfare(false);
  if (effect.type === 'bingo' || effect.type === 'chinchon') {
    fanfare(true);
    confetti();
  }
  if (effect.type === 'escoba' || effect.type === 'close') fanfare(false);
});

document.body.addEventListener('click', (event) => {
  const target = event.target.closest('button, #bigcode');
  if (!target) return;
  if (room && (room.game === 'escoba' || room.game === 'chinchon') && window.Mesas && Mesas.handle(target)) return;
  if (target.dataset.game) {
    gamePick = target.dataset.game;
    storage.setItem('bingo.game', gamePick);
    paintGamePick();
  } else if (target.id === 'create') createRoom();
  else if (target.id === 'join') joinCode(document.getElementById('code') && document.getElementById('code').value);
  else if (target.dataset.join) joinCode(target.dataset.join);
  else if (target.id === 'copy-url') copyText(bestShare(), 'Dirección copiada');
  else if (target.id === 'share') shareInvite();
  else if (target.id === 'bigcode' && room) copyText(room.code, 'Código copiado');
  else if (target.id === 'leave') leaveRoom();
  else if (target.id === 'mute') {
    muted = !muted;
    storage.setItem('bingo.mute', muted ? '1' : '0');
    paintMute();
  } else if (target.id === 'start') ask('start');
  else if (target.id === 'again') ask('newRound');
  else if (target.id === 'draw') ask('draw');
  else if (target.dataset.claim) ask('claim', { type: target.dataset.claim });
  else if (target.dataset.buy) {
    const count = Number(target.dataset.buy);
    ask('buyCards', { count }, () => {
      toast(count === 1 ? `Cartón comprado · −${room.price}` : `${count} cartones · −${count * room.price}`);
    });
  } else if (target.dataset.refund) {
    ask('refundCard', { cardId: target.dataset.refund }, () => toast(`Devuelto · +${room.price}`));
  } else if (target.id === 'auto-toggle' && room) {
    ask('setAuto', { on: !room.auto.on, everyMs: room.auto.everyMs });
  } else if (target.dataset.speed && room) {
    ask('setAuto', { on: room.auto.on, everyMs: Number(target.dataset.speed) });
  } else if (target.id === 'board-toggle') {
    boardOpen = !boardOpen;
    paintBoard();
  }
});

document.body.addEventListener('input', (event) => {
  if (event.target.id === 'name') storage.setItem('bingo.name', event.target.value);
  if (event.target.id === 'code') {
    const next = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (next !== event.target.value) event.target.value = next;
  }
});

document.body.addEventListener('change', (event) => {
  if (event.target.id !== 'rename') return;
  const name = cleanName(event.target.value);
  if (!name) return toast('Escribe un nombre', 'bad');
  storage.setItem('bingo.name', name);
  ask('rename', { name });
});

document.body.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.id === 'name') createRoom();
  if (event.key === 'Enter' && event.target.id === 'code') joinCode(event.target.value);
  if (event.key === 'Enter' && event.target.id === 'rename') event.target.blur();
  if (event.code !== 'Space' || event.target.matches('input, textarea') || !room) return;
  if (room.canClaim && room.canClaim.bingo) {
    event.preventDefault();
    ask('claim', { type: 'bingo' });
  } else if (room.canClaim && room.canClaim.linea) {
    event.preventDefault();
    ask('claim', { type: 'linea' });
  } else if (room.youCanDeal && room.status === 'playing') {
    event.preventDefault();
    ask('draw');
  }
});

setInterval(() => {
  const el = document.getElementById('countdown');
  if (!el) return;
  if (!room || room.status !== 'playing' || !room.auto.on) {
    el.textContent = '';
    return;
  }
  const left = room.auto.everyMs - (Date.now() - room.lastBallAt);
  el.textContent = `Siguiente bola en ${Math.max(0, left / 1000).toFixed(1)} s`;
}, 200);

async function loadInfo() {
  try {
    const res = await fetch('/api/info');
    info = await res.json();
  } catch {
    info = {};
  }
  if (screen === 'home') {
    paintShare();
    paintEconomy();
    paintRules();
  }
  const invite = document.getElementById('invite-url');
  if (invite && room) invite.textContent = plainUrl(bestShare());
}

applyScreen();
loadInfo();
