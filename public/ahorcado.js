// Pantalla de el ahorcado. Cada adivinador tiene su tablero y su muñeco.

(function hangmanApp() {
  const ROWS = ['ABCDEFG', 'HIJKLMN', 'ÑOPQRST', 'UVWXYZ'];

  let live = null;
  let shown = '';
  let solving = false;

  function fill(id, html, sig) {
    const el = document.getElementById(id);
    if (!el) return;
    const key = String(sig);
    if (el.dataset.sig === key) return;
    el.dataset.sig = key;
    el.innerHTML = html;
  }

  function part(tag, attrs, on, fresh) {
    const cls = ['part', on ? 'show' : '', fresh ? 'fresh' : ''].filter(Boolean).join(' ');
    return `<${tag} class="${cls}" ${attrs}></${tag}>`;
  }

  function gallows(misses, hanged) {
    const on = (n) => misses >= n;
    const fresh = (n) => misses === n;
    return `
      <svg class="gallows" viewBox="0 0 160 210" role="img" aria-label="${hanged ? 'Muñeco colgado' : `Muñeco, ${misses} de 6`}">
        <line class="wood" x1="18" y1="196" x2="146" y2="196"></line>
        <line class="wood" x1="40" y1="196" x2="40" y2="16"></line>
        <line class="wood" x1="40" y1="16" x2="104" y2="16"></line>
        <line class="wood" x1="40" y1="44" x2="66" y2="16"></line>
        <line class="rope" x1="104" y1="16" x2="104" y2="40"></line>
        <g class="doll${misses ? ' swing' : ''}${hanged ? ' hanged' : ''}">
          ${part('circle', 'cx="104" cy="56" r="15"', on(1), fresh(1))}
          ${part('line', 'x1="104" y1="71" x2="104" y2="118"', on(2), fresh(2))}
          ${part('line', 'x1="104" y1="84" x2="76" y2="108"', on(3), fresh(3))}
          ${part('line', 'x1="104" y1="84" x2="132" y2="108"', on(4), fresh(4))}
          ${part('line', 'x1="104" y1="118" x2="80" y2="158"', on(5), fresh(5))}
          ${part('line', 'x1="104" y1="118" x2="128" y2="158"', on(6), fresh(6))}
          <g class="part face${on(6) ? ' show fresh' : ''}">
            <line x1="97" y1="51" x2="101" y2="55"></line>
            <line x1="101" y1="51" x2="97" y2="55"></line>
            <line x1="107" y1="51" x2="111" y2="55"></line>
            <line x1="111" y1="51" x2="107" y2="55"></line>
          </g>
        </g>
      </svg>`;
  }

  function wordHtml(room) {
    if (!room.slots || !room.slots.length) {
      return '<p class="hang-wait">La palabra todavía no está</p>';
    }
    return `<div class="hang-word" aria-label="Palabra">${room.slots.map((slot) => `
      <span class="slot${slot.t ? ' pop' : ''}">${slot.t ? esc(slot.t) : ''}</span>
    `).join('')}</div>`;
  }

  function recentHtml(room) {
    const said = room.said || [];
    if (!said.length) return '<p class="hang-recent empty">Todavía no has dicho ninguna letra</p>';
    return `<p class="hang-recent"><span class="recent-label">Tus letras</span>${said.map((item) => `
      <span class="said ${item.hit ? 'hit' : 'miss'}">${esc(item.letter)}</span>
    `).join('')}</p>`;
  }

  function keysHtml(room) {
    const used = new Set(room.used || []);
    const mine = !!room.canGuess;
    return `<div class="hang-keys">${ROWS.map((row) => [...row].map((letter) => {
      const said = used.has(letter);
      const hit = said && (room.said || []).some((item) => item.letter === letter && item.hit);
      const cls = hit ? ' hit' : said ? ' miss' : '';
      const off = !mine || said ? ' disabled' : '';
      return `<button type="button" class="hang-key${cls}" data-letter="${letter}"${off}>${letter}</button>`;
    }).join('')).join('')}</div>`;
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
        <p class="eyebrow">El ahorcado · toca el código para copiarlo</p>
        <h1 id="bigcode" class="roomcode">${esc(room.code)}</h1>
        <p id="role-line" class="hang-role"></p>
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
            <span id="turn-line" class="fine"></span>
            <span data-balance>…</span>
          </div>
          <button type="button" class="iconbtn" id="mute">Sonido</button>
        </header>
        <p id="pot-line" class="pot-line"></p>
        <div id="away"></div>
        <div id="gallows"></div>
        <p id="hang-caption" class="hang-caption"></p>
        <div id="hang-word"></div>
        <p id="hang-hint" class="hang-hint"></p>
        <div id="hang-recent"></div>
        <p id="hang-note" class="hang-note"></p>
        <details class="more">
          <summary>Opciones</summary>
          <ul class="seats compact" id="seats"></ul>
          <div id="rules">${rules()}</div>
        </details>
        <div class="dock" id="dock"></div>
      </div>`;
  }

  function rules() {
    return `<details class="rules"><summary>Cómo se juega al ahorcado</summary><ol>
      <li>De 2 a 6 jugadores. Quien abre la sala piensa la primera palabra. En la ronda siguiente piensa la siguiente persona por orden de entrada, y así se turnan el papel de verdugo.</li>
      <li>Una sola palabra, de 3 a 14 letras. Puede llevar una pista. La E vale también para la É. La Ñ es otra letra.</li>
      <li>Los demás adivinan a la vez, cada uno con sus propias letras y su propio muñeco. No hay turnos: di una letra cuando quieras. Si está, sale en los sitios de tu tablero. Si no está, se dibuja una parte de tu muñeco: cabeza, cuerpo, brazo izquierdo, brazo derecho, pierna izquierda y pierna derecha.</li>
      <li>En cualquier momento puedes decir la palabra entera. Si no es, suma un fallo a tu muñeco. A los seis fallos tu muñeco queda colgado y ya no adivinas en esa ronda.</li>
      <li>El primero que completa la palabra se lleva el bote y la ronda termina. Si todos cuelgan su muñeco, se lo lleva quien la pensó.</li>
      <li>Cada jugador apuesta 10 monedas. Si te vas y solo queda una persona, se lleva el bote. Si se va quien pensó la palabra, se descubre y los demás se la reparten. Si se va alguien que adivinaba y quedáis más, deja su apuesta y la partida sigue.</li>
    </ol></details>`;
  }

  function seats(room) {
    return (room.players || []).map((player) => {
      const bits = [];
      if (player.isVerdugo) {
        bits.push(room.status === 'playing' && room.phase === 'think' ? 'pensando' : 'piensa');
      } else if (player.out) {
        bits.push('colgado');
      } else if (room.status === 'playing' && room.phase === 'guess') {
        bits.push(`${player.misses || 0}/6 fallos`);
      }
      if (player.isHost) bits.push('anfitrión');
      if (player.won) bits.push('gana la ronda');
      if (!player.connected) bits.push('desconectado');
      return `<li class="seat${player.isYou ? ' you' : ''}${player.out ? ' out' : ''}">
        <span class="seat-top"><b>${esc(player.name)}</b></span>
        <span class="fine">${esc(bits.join(' · '))}</span>
      </li>`;
    }).join('');
  }

  function dock(room) {
    if (room.status === 'finished') {
      const prize = room.prizeText ? `${room.prizeText}. ` : '';
      return `<p class="hint">${esc(prize || room.note || 'Partida terminada')}</p><button type="button" class="btn btn-gold" id="next-hand">Otra palabra</button>`;
    }
    if (room.phase === 'think') {
      if (room.youAreVerdugo) {
        return `
          <label class="hang-field">La palabra
            <input id="secret-word" maxlength="14" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="done" placeholder="CAMIÓN">
          </label>
          <label class="hang-field">Pista, si quieres
            <input id="secret-hint" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="Un vehículo">
          </label>
          <button type="button" class="btn btn-gold" id="set-word">Esta es la palabra</button>`;
      }
      return `<p class="hint">${esc(room.verdugoName)} está pensando la palabra</p>`;
    }
    if (room.youAreVerdugo) return '<p class="hint">Ellos adivinan a la vez, cada uno con su muñeco</p>';
    if (room.youAreOut) return '<p class="hint">Tu muñeco está colgado. Mira a los demás</p>';
    if (solving && room.canGuess) {
      return `
        <label class="hang-field">La palabra entera
          <input id="solve-word" maxlength="14" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="done">
        </label>
        <div class="dock-row">
          <button type="button" class="btn btn-ghost" id="solve-back">Letras</button>
          <button type="button" class="btn btn-gold" id="solve-send">Decirla</button>
        </div>`;
    }
    const hint = room.canGuess ? '<p class="hint">Di una letra cuando quieras</p>' : '<p class="hint">Espera…</p>';
    const solve = room.canGuess ? '<button type="button" class="btn btn-ghost" id="solve">La digo</button>' : '';
    return `${hint}${keysHtml(room)}${solve}`;
  }

  function paintLobby(room) {
    const list = document.getElementById('seats');
    if (list) list.innerHTML = seats(room);
    const role = document.getElementById('role-line');
    if (role) role.textContent = `La palabra la piensa ${room.verdugoName}. Los demás adivinan a la vez, cada uno con su muñeco.`;
    const invite = document.getElementById('invite-url');
    if (invite && typeof plainUrl === 'function' && typeof bestShare === 'function') {
      invite.textContent = plainUrl(bestShare());
    }
    const stake = room.stake || 10;
    const poor = (room.players || []).filter((player) => (player.coins ?? 0) < stake);
    const enough = (room.players || []).length >= 2;
    const ready = enough && poor.length === 0;
    let label = 'Esperando jugadores';
    if (!room.youAreHost) label = `Esperando a ${room.players.find((player) => player.isHost)?.name || 'el anfitrión'}`;
    else if (poor.length) label = `${poor[0].name} no tiene ${stake} monedas`;
    else if (ready) label = `Empezar · −${stake}`;
    fill('dock', `<button type="button" class="btn btn-gold" id="start"${room.youAreHost && ready ? '' : ' disabled'}>${esc(label)}</button>`, `${room.youAreHost}|${ready}|${label}`);
  }

  function paintTable(room) {
    const code = document.getElementById('room-code');
    if (code) code.textContent = room.code;
    const line = document.getElementById('turn-line');
    if (line) {
      if (room.status === 'finished') line.textContent = 'Partida terminada';
      else if (room.phase === 'think') line.textContent = room.youAreVerdugo ? 'Piensa la palabra' : `${room.verdugoName} piensa`;
      else if (room.youAreVerdugo) line.textContent = 'Tu palabra';
      else if (room.youAreOut) line.textContent = 'Muñeco colgado';
      else line.textContent = 'Adivina la palabra';
    }
    const list = document.getElementById('seats');
    if (list) list.innerHTML = seats(room);
    const hanged = room.youAreOut || (room.misses || 0) >= 6;
    if (room.youAreVerdugo) fill('gallows', '', `none|${room.status}|${room.phase}`);
    else fill('gallows', gallows(room.misses || 0, hanged), `${room.misses}|${hanged}|${room.status}`);
    const caption = document.getElementById('hang-caption');
    if (caption) {
      if (room.status === 'finished') caption.textContent = 'La palabra';
      else if (room.youAreVerdugo) caption.textContent = room.phase === 'think' ? '' : 'Tu palabra';
      else caption.textContent = room.hint ? '' : 'La palabra';
    }
    fill('hang-word', wordHtml(room), `${(room.slots || []).map((slot) => slot.t).join('|')}|${room.phase}|${room.status}`);
    const hint = document.getElementById('hang-hint');
    if (hint) hint.textContent = room.hint ? `Pista: ${room.hint}` : '';
    if (room.youAreVerdugo) {
      fill('hang-recent', '', `none|${room.said ? room.said.length : 0}`);
    } else {
      fill('hang-recent', recentHtml(room), `${(room.said || []).map((item) => item.letter + (item.hit ? 1 : 0)).join('')}`);
    }
    const note = document.getElementById('hang-note');
    if (note) note.textContent = room.note || '';
    if (!room.canGuess) solving = false;
    fill('dock', dock(room), `${room.status}|${room.phase}|${room.canGuess}|${room.youAreVerdugo}|${room.youAreOut}|${solving}|${(room.used || []).join('')}|${room.verdugoName}|${room.prizeText}|${room.note}`);
  }

  function paintPot(room) {
    const el = document.getElementById('pot-line');
    if (!el || !room) return;
    const stake = room.stake || 10;
    if (room.prizeText) el.textContent = room.prizeText;
    else if (room.pot) el.textContent = `En la mesa: ${room.pot} monedas`;
    else el.textContent = `Cada uno pone ${stake} monedas. Quien gane se lleva el bote.`;
  }

  function apply(room) {
    live = room;
    const mode = room.status === 'lobby' ? 'lobby' : 'mesa';
    const key = `ahorcado:${mode}`;
    if (shown !== key) {
      shown = key;
      solving = false;
      document.body.dataset.screen = mode === 'lobby' ? 'lobby' : 'mesa';
      document.body.dataset.game = 'ahorcado';
      document.title = `El ahorcado ${room.code}`;
      if (mode === 'lobby') mountLobby(room);
      else mountTable();
    }
    document.body.dataset.phase = room.phase || '';
    if (room.status === 'lobby') paintLobby(room);
    else paintTable(room);
    paintPot(room);
    const away = document.getElementById('away');
    if (away && typeof awayHtml === 'function') away.innerHTML = awayHtml(room.players);
    if (typeof paintMute === 'function') paintMute();
    if (typeof paintBalance === 'function') paintBalance();
  }

  function handle(target) {
    if (!live || live.game !== 'ahorcado') return false;
    if (target.dataset.letter) {
      if (target.disabled || !live.canGuess) return true;
      ask('ahorcadoLetter', { letter: target.dataset.letter });
      return true;
    }
    if (target.id === 'set-word') {
      const word = document.getElementById('secret-word');
      const hint = document.getElementById('secret-hint');
      ask('ahorcadoWord', {
        word: word ? word.value : '',
        hint: hint ? hint.value : '',
      });
      return true;
    }
    if (target.id === 'solve') {
      solving = true;
      paintTable(live);
      const input = document.getElementById('solve-word');
      if (input) input.focus();
      return true;
    }
    if (target.id === 'solve-back') {
      solving = false;
      paintTable(live);
      return true;
    }
    if (target.id === 'solve-send') {
      const input = document.getElementById('solve-word');
      ask('ahorcadoSolve', { word: input ? input.value : '' });
      solving = false;
      return true;
    }
    if (target.id === 'next-hand') {
      ask('nextHand');
      return true;
    }
    return false;
  }

  function onKey(event) {
    if (!live || live.game !== 'ahorcado') return;
    if (event.key === 'Enter' && event.target.id === 'secret-word') {
      event.preventDefault();
      const hint = document.getElementById('secret-hint');
      ask('ahorcadoWord', { word: event.target.value, hint: hint ? hint.value : '' });
      return;
    }
    if (event.key === 'Enter' && event.target.id === 'solve-word') {
      event.preventDefault();
      ask('ahorcadoSolve', { word: event.target.value });
      solving = false;
      return;
    }
    if (live.phase !== 'guess' || !live.canGuess) return;
    if (event.target.matches('input, textarea')) return;
    if (solving) return;
    const letter = String(event.key || '').toLocaleUpperCase('es');
    const fold = letter === 'Ñ' ? 'Ñ' : letter.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!/^[A-ZÑ]$/.test(fold)) return;
    event.preventDefault();
    ask('ahorcadoLetter', { letter: fold });
  }

  document.addEventListener('keydown', onKey);

  function reset() {
    live = null;
    shown = '';
    solving = false;
  }

  window.Ahorcado = { apply, handle, reset };
}());
