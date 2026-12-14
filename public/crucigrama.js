// Pantalla del crucigrama. Solo no se apuesta. Entre dos, cada uno pone 10 monedas.

(function crosswordApp() {
  const KEYS = [
    ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    ['H', 'I', 'J', 'K', 'L', 'M', 'N'],
    ['Ñ', 'O', 'P', 'Q', 'R', 'S', 'T'],
    ['U', 'V', 'W', 'X', 'Y', 'Z', '⌫'],
  ];

  let live = null;
  let shown = '';
  let focus = null;

  function fill(id, html, sig) {
    const el = document.getElementById(id);
    if (!el) return;
    const key = String(sig);
    if (el.dataset.sig === key) return;
    el.dataset.sig = key;
    el.innerHTML = html;
  }

  function clock(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const min = Math.floor(total / 60);
    return `${min}:${String(total % 60).padStart(2, '0')}`;
  }

  function elapsed(room) {
    if (!room.startedAt) return '0:00';
    const end = room.status === 'finished' && room.finishedAt ? room.finishedAt : Date.now();
    return clock(end - room.startedAt);
  }

  function wordsAt(room, r, c) {
    return (room.clues || []).filter((clue) => {
      if (clue.dir === 'H') return r === clue.r && c >= clue.c && c < clue.c + clue.len;
      return c === clue.c && r >= clue.r && r < clue.r + clue.len;
    });
  }

  function ensureFocus(room) {
    const clues = room.clues || [];
    if (!clues.length) return;
    const same = focus && focus.code === room.code && focus.rows === room.rows && focus.cols === room.cols;
    if (same && wordsAt(room, focus.r, focus.c).length) return;
    const first = clues.find((clue) => !clue.done) || clues[0];
    focus = { code: room.code, rows: room.rows, cols: room.cols, r: first.r, c: first.c, dir: first.dir };
  }

  function activeWord(room) {
    if (!focus) return null;
    const words = wordsAt(room, focus.r, focus.c);
    return words.find((clue) => clue.dir === focus.dir) || words[0] || null;
  }

  function cellAt(word, index) {
    return {
      r: word.dir === 'H' ? word.r : word.r + index,
      c: word.dir === 'H' ? word.c + index : word.c,
    };
  }

  function cellOf(room, r, c) {
    if (!room.cells || r < 0 || c < 0 || r >= room.rows || c >= room.cols) return null;
    return room.cells[r * room.cols + c];
  }

  function moveFocus(room, delta) {
    const word = activeWord(room);
    if (!word || !focus) return false;
    let index = (word.dir === 'H' ? focus.c - word.c : focus.r - word.r) + delta;
    while (index >= 0 && index < word.len) {
      const spot = cellAt(word, index);
      const cell = cellOf(room, spot.r, spot.c);
      if (cell && !cell.b && !cell.lock) {
        focus = { code: room.code, rows: room.rows, cols: room.cols, r: spot.r, c: spot.c, dir: word.dir };
        return true;
      }
      index += delta > 0 ? 1 : -1;
    }
    return false;
  }

  function placeLetter(letter) {
    if (!live || live.status !== 'playing' || !focus) return;
    const here = cellOf(live, focus.r, focus.c);
    if (!here || here.b || here.lock) {
      if (!moveFocus(live, 1)) return;
    }
    const r = focus.r;
    const c = focus.c;
    ask('crucigramaLetter', { r, c, letter });
    moveFocus(live, 1);
    paintTable(live);
  }

  function eraseLetter() {
    if (!live || live.status !== 'playing' || !focus) return;
    const here = cellOf(live, focus.r, focus.c);
    if (here && here.ch && !here.lock) {
      ask('crucigramaLetter', { r: focus.r, c: focus.c, letter: '' });
      paintTable(live);
      return;
    }
    if (!moveFocus(live, -1)) return;
    ask('crucigramaLetter', { r: focus.r, c: focus.c, letter: '' });
    paintTable(live);
  }

  function selectCell(room, r, c) {
    const words = wordsAt(room, r, c);
    if (!words.length) return;
    if (focus && focus.r === r && focus.c === c && words.length > 1) {
      const other = words.find((clue) => clue.dir !== focus.dir);
      focus.dir = other ? other.dir : words[0].dir;
    } else {
      const keep = words.find((clue) => focus && clue.dir === focus.dir);
      focus = {
        code: room.code,
        rows: room.rows,
        cols: room.cols,
        r,
        c,
        dir: keep ? keep.dir : words[0].dir,
      };
    }
    paintTable(room);
  }

  function selectClue(room, n, dir) {
    const clue = (room.clues || []).find((item) => item.n === Number(n) && item.dir === dir);
    if (!clue) return;
    focus = { code: room.code, rows: room.rows, cols: room.cols, r: clue.r, c: clue.c, dir: clue.dir };
    paintTable(room);
  }

  function inWord(word, r, c) {
    if (!word) return false;
    if (word.dir === 'H') return r === word.r && c >= word.c && c < word.c + word.len;
    return c === word.c && r >= word.r && r < word.r + word.len;
  }

  function gridHtml(room) {
    const word = activeWord(room);
    let html = '';
    for (let r = 0; r < room.rows; r++) {
      for (let c = 0; c < room.cols; c++) {
        const cell = cellOf(room, r, c);
        if (!cell || cell.b) {
          html += '<div class="xw-cell black"></div>';
          continue;
        }
        const on = focus && focus.r === r && focus.c === c;
        const cls = [
          'xw-cell',
          on ? 'on' : '',
          inWord(word, r, c) ? 'word' : '',
          cell.lock ? 'lock' : '',
          cell.bad ? 'bad' : '',
          cell.miss ? 'miss' : '',
        ].filter(Boolean).join(' ');
        const num = cell.n ? `<span class="n">${cell.n}</span>` : '';
        html += `<button type="button" class="${cls}" data-r="${r}" data-c="${c}">${num}${cell.ch ? esc(cell.ch) : ''}</button>`;
      }
    }
    return html;
  }

  function sizeGrid(el, rows, cols) {
    if (!el || !rows || !cols) return;
    const paper = el.parentElement;
    const parent = paper ? paper.clientWidth - 4 : window.innerWidth - 36;
    const maxH = Math.max(168, window.innerHeight - 430);
    const cell = Math.max(18, Math.floor(Math.min(parent / cols, maxH / rows)));
    el.style.gridTemplateColumns = `repeat(${cols}, ${cell}px)`;
    el.style.gridTemplateRows = `repeat(${rows}, ${cell}px)`;
    el.style.width = `${cell * cols}px`;
    el.style.fontSize = `${Math.max(13, Math.floor(cell * 0.52))}px`;
  }

  function clueLine(room) {
    const word = activeWord(room);
    if (!word) return 'Elige una casilla';
    const way = word.dir === 'H' ? 'Horizontal' : 'Vertical';
    const mark = word.done ? ' ✓' : '';
    return `${word.n}. ${way}. ${word.text}${mark}`;
  }

  function chipsHtml(room) {
    const word = activeWord(room);
    return (room.clues || []).map((clue) => {
      const on = word && clue.n === word.n && clue.dir === word.dir;
      const way = clue.dir === 'H' ? '→' : '↓';
      const cls = `xw-chip${on ? ' on' : ''}${clue.done ? ' done' : ''}`;
      return `<button type="button" class="${cls}" data-clue="${clue.n}-${clue.dir}">${clue.n}${way} ${esc(clue.text)}</button>`;
    }).join('');
  }

  function keysHtml() {
    return `<div class="xw-keys">${KEYS.map((row) => row.map((key) => {
      if (key === '⌫') return '<button type="button" class="xw-key" data-key="back" aria-label="Borrar">⌫</button>';
      return `<button type="button" class="xw-key" data-letter="${key}">${key}</button>`;
    }).join('')).join('')}</div>`;
  }

  function progressHtml(room) {
    const time = `<span id="xw-time">${elapsed(room)}</span>`;
    const you = `Tú ${room.solved || 0}/${room.total || 0}`;
    if (room.solo || !room.rival) return `${time} · ${you}`;
    return `${time} · ${you} · ${esc(room.rival.name)} ${room.rival.solved}/${room.total || 0}`;
  }

  function rules() {
    return `<details class="rules"><summary>Cómo se juega al crucigrama</summary><ol>
      <li>Las casillas negras separan las palabras. El número marca dónde empieza una horizontal, una vertical, o las dos.</li>
      <li>Toca una casilla para elegirla. Tócala otra vez para cambiar entre horizontal y vertical. Escribe con el teclado: la letra salta a la siguiente.</li>
      <li>Una palabra se queda en verde solo cuando está entera y bien. Las letras mal puestas siguen hasta que las cambias.</li>
      <li>Solo no se apuesta y puedes pulsar Comprobar: las que no valen se marcan en rojo, sin decir cuál era.</li>
      <li>Entre dos se juega el mismo crucigrama, cada uno el suyo. No ves las letras del otro, solo cuántas palabras lleva. Quien lo complete antes se lleva el bote. Cada uno apuesta 10 monedas.</li>
      <li>Si te vas en mitad de una partida entre dos, quien se queda se lleva las monedas.</li>
    </ol></details>`;
  }

  function seats(room) {
    return (room.players || []).map((player) => {
      const bits = [];
      if (player.isHost) bits.push('anfitrión');
      if (!player.connected) bits.push('desconectado');
      if (room.status !== 'lobby') bits.push(`${player.solved || 0}/${room.total || 0}`);
      return `<li class="seat${player.isYou ? ' you' : ''}">
        <span class="seat-top"><b>${esc(player.name)}</b></span>
        <span class="fine">${esc(bits.join(' · '))}</span>
      </li>`;
    }).join('');
  }

  function modesHtml(room) {
    if (!room.youAreHost) {
      return `<p class="xw-mode">${room.solo ? 'Se juega solo, sin apuesta.' : 'Se juega entre dos, a 10 monedas.'}</p>`;
    }
    return `<div class="mode-row">
      <button type="button" class="chip${room.solo ? ' on' : ''}" data-mode="solo">Solo</button>
      <button type="button" class="chip${room.solo ? '' : ' on'}" data-mode="pair">En pareja</button>
    </div>
    <p class="fine">${room.solo ? 'Sin apuesta. Podrás comprobar las letras.' : 'Cada uno pone 10. Quien lo complete antes se lleva el bote.'}</p>`;
  }

  function mountLobby(room) {
    document.getElementById('app').innerHTML = `
      <div class="screen">
        <header class="topbar">
          <button type="button" class="iconbtn" id="leave">Salir</button>
          <div class="top-mid">
            <strong class="topcode">${esc(room.code)}</strong>
            <span data-balance>…</span>
          </div>
          <button type="button" class="iconbtn" id="mute">Sonido</button>
        </header>
        <p id="pot-line" class="pot-line"></p>
        <div id="away"></div>
        <p class="eyebrow">Crucigrama · toca el código para copiarlo</p>
        <h1 id="bigcode" class="roomcode">${esc(room.code)}</h1>
        <div id="modes"></div>
        <ul class="seats" id="seats"></ul>
        <details class="more">
          <summary>Opciones</summary>
          <label class="rename">Tu nombre
            <input id="rename" maxlength="18" autocomplete="nickname" enterkeyhint="done" value="${esc(room.yourName || '')}">
          </label>
          <button type="button" class="btn btn-ghost" id="share">Compartir invitación</button>
          <p class="fine" id="invite-url"></p>
          <div id="rules">${rules()}</div>
        </details>
        <div class="dock" id="dock"></div>
      </div>`;
  }

  function mountTable() {
    document.getElementById('app').innerHTML = `
      <div class="screen">
        <header class="topbar">
          <button type="button" class="iconbtn" id="leave">Salir</button>
          <div class="top-mid">
            <strong id="room-code" class="topcode"></strong>
            <span data-balance>…</span>
          </div>
          <button type="button" class="iconbtn" id="mute">Sonido</button>
        </header>
        <p id="pot-line" class="pot-line"></p>
        <div id="away"></div>
        <div class="xw-paper">
          <p id="xw-progress" class="xw-progress"></p>
          <div id="xw" class="xw"></div>
          <p id="xw-clue" class="xw-clue"></p>
          <div id="xw-chips" class="xw-chips"></div>
        </div>
        <details class="more">
          <summary>Opciones</summary>
          <ul class="seats compact" id="seats"></ul>
          <div id="rules">${rules()}</div>
        </details>
        <div class="dock" id="dock"></div>
      </div>`;
  }

  function dockHtml(room) {
    if (room.status === 'finished') {
      const prize = room.prizeText ? `<p class="hint">${esc(room.prizeText)}</p>` : '<p class="hint">Crucigrama terminado</p>';
      if (!room.youAreHost) return `${prize}<p class="hint">Esperando a que se abra otro.</p>`;
      return `${prize}<button type="button" class="btn btn-gold" id="next-hand">Otro crucigrama</button>`;
    }
    const word = activeWord(room);
    const way = word && word.dir === 'V' ? 'Escribes en vertical' : 'Escribes en horizontal';
    const check = room.solo ? '<button type="button" class="btn btn-ghost" id="xw-check">Comprobar</button>' : '';
    return `<p class="hint">${way}</p>${keysHtml()}${check}`;
  }

  function paintLobby(room) {
    fill('modes', modesHtml(room), `${room.youAreHost}|${room.solo}|${room.players.length}`);
    const list = document.getElementById('seats');
    if (list) list.innerHTML = seats(room);
    const invite = document.getElementById('invite-url');
    if (invite && typeof plainUrl === 'function' && typeof bestShare === 'function') {
      invite.textContent = plainUrl(bestShare());
    }
    const people = room.players || [];
    const poor = people.filter((player) => (player.coins ?? 0) < 10);
    const ready = room.solo || (people.length >= 2 && poor.length === 0);
    let label = 'Empezar';
    if (!room.youAreHost) label = `Esperando a ${people.find((player) => player.isHost)?.name || 'el anfitrión'}`;
    else if (!room.solo && people.length < 2) label = 'Falta otra persona, o juega solo';
    else if (!room.solo && poor.length) label = `${poor[0].name} no tiene 10 monedas`;
    else if (!room.solo) label = 'Empezar · −10';
    const on = room.youAreHost && ready;
    fill('dock', `<button type="button" class="btn btn-gold" id="start"${on ? '' : ' disabled'}>${esc(label)}</button>`, `${on}|${label}`);
  }

  function paintTable(room) {
    ensureFocus(room);
    const code = document.getElementById('room-code');
    if (code) code.textContent = room.code;
    const progress = document.getElementById('xw-progress');
    if (progress) progress.innerHTML = progressHtml(room);
    const grid = document.getElementById('xw');
    const word = activeWord(room);
    const gridSig = `${room.status}|${focus ? `${focus.r},${focus.c},${focus.dir}` : ''}|${(room.cells || []).map((cell) => `${cell.b ? '#' : cell.ch}|${cell.lock || 0}|${cell.bad || 0}|${cell.miss || 0}|${cell.n || 0}`).join(';')}`;
    fill('xw', gridHtml(room), gridSig);
    if (grid) sizeGrid(grid, room.rows, room.cols);
    const clue = document.getElementById('xw-clue');
    if (clue) clue.textContent = clueLine(room);
    fill('xw-chips', chipsHtml(room), `${(room.clues || []).map((item) => `${item.n}${item.dir}${item.done}`).join('')}|${word ? word.n + word.dir : ''}`);
    const list = document.getElementById('seats');
    if (list) list.innerHTML = seats(room);
    fill('dock', dockHtml(room), `${room.status}|${room.solo}|${word ? word.dir : ''}|${room.youAreHost}|${room.prizeText}`);
  }

  function paintPot(room) {
    const el = document.getElementById('pot-line');
    if (!el || !room) return;
    if (room.prizeText) el.textContent = room.prizeText;
    else if (room.solo) el.textContent = 'Juegas solo. No se apuesta.';
    else if (room.pot) el.textContent = `En la mesa: ${room.pot} monedas`;
    else el.textContent = 'Entre dos, cada uno pone 10 monedas.';
  }

  function apply(room) {
    live = room;
    const mode = room.status === 'lobby' ? 'lobby' : 'mesa';
    const key = `crucigrama:${mode}`;
    if (shown !== key) {
      shown = key;
      focus = null;
      document.body.dataset.screen = mode === 'lobby' ? 'lobby' : 'mesa';
      document.body.dataset.game = 'crucigrama';
      document.title = `Crucigrama ${room.code}`;
      if (mode === 'lobby') mountLobby(room);
      else mountTable();
    }
    document.body.dataset.phase = room.status === 'lobby' ? 'lobby' : room.status === 'finished' ? 'done' : 'play';
    if (room.status === 'lobby') paintLobby(room);
    else paintTable(room);
    paintPot(room);
    const away = document.getElementById('away');
    if (away && typeof awayHtml === 'function') away.innerHTML = awayHtml(room.players);
    if (typeof paintMute === 'function') paintMute();
    if (typeof paintBalance === 'function') paintBalance();
  }

  function handle(target) {
    if (!live || live.game !== 'crucigrama') return false;
    if (target.dataset.mode) {
      if (!live.youAreHost || live.status !== 'lobby') return true;
      ask('crucigramaMode', { solo: target.dataset.mode === 'solo' });
      return true;
    }
    if (target.dataset.clue && live.status !== 'lobby') {
      const [n, dir] = target.dataset.clue.split('-');
      selectClue(live, n, dir);
      return true;
    }
    if (target.dataset.r != null && target.dataset.c != null && live.status !== 'lobby') {
      selectCell(live, Number(target.dataset.r), Number(target.dataset.c));
      return true;
    }
    if (target.dataset.letter) {
      placeLetter(target.dataset.letter);
      return true;
    }
    if (target.dataset.key === 'back') {
      eraseLetter();
      return true;
    }
    if (target.id === 'xw-check') {
      ask('crucigramaCheck');
      return true;
    }
    if (target.id === 'next-hand') {
      ask('nextHand');
      return true;
    }
    return false;
  }

  function onKey(event) {
    if (!live || live.game !== 'crucigrama' || live.status !== 'playing') return;
    if (event.target.matches('input, textarea')) return;
    if (event.key === 'Backspace') {
      event.preventDefault();
      eraseLetter();
      return;
    }
    const letter = String(event.key || '').toLocaleUpperCase('es');
    const fold = letter === 'Ñ' ? 'Ñ' : letter.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!/^[A-ZÑ]$/.test(fold)) return;
    event.preventDefault();
    placeLetter(fold);
  }

  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => {
    const el = document.getElementById('xw');
    if (el && live && live.rows) sizeGrid(el, live.rows, live.cols);
  });
  setInterval(() => {
    const el = document.getElementById('xw-time');
    if (!el || !live || !live.startedAt || live.status === 'lobby') return;
    el.textContent = elapsed(live);
  }, 1000);

  function reset() {
    live = null;
    shown = '';
    focus = null;
  }

  window.Crucigrama = { apply, handle, reset };
}());
