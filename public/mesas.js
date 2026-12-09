// Mesas de escoba y chinchón. El bingo sigue en app.js.

(function mesaApp() {
  const RANK_LABEL = { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 10: 'S', 11: 'C', 12: 'R' };
  const RANK_WORD = {
    1: 'as', 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco', 6: 'seis', 7: 'siete',
    10: 'sota', 11: 'caballo', 12: 'rey',
  };
  const SUIT_ORDER = { oros: 0, copas: 1, espadas: 2, bastos: 3 };

  let live = null;
  let shown = '';
  let pick = null;

  function parse(id) {
    const bits = String(id || '').split(':');
    return { suit: bits[0], rank: Number(bits[1]) };
  }

  function short(id) {
    const card = parse(id);
    return `${RANK_WORD[card.rank] || ''} de ${card.suit}`;
  }

  function sorted(cards) {
    return (cards || []).slice().sort((a, b) => {
      const left = parse(a);
      const right = parse(b);
      return SUIT_ORDER[left.suit] - SUIT_ORDER[right.suit] || left.rank - right.rank;
    });
  }

  function face(id, opts) {
    const options = opts || {};
    const card = parse(id);
    const label = RANK_LABEL[card.rank] || '?';
    const on = options.on ? ' on' : '';
    const mini = options.mini ? ' mini' : '';
    const value = options.value && card.rank > 7
      ? `<span class="val">${card.rank === 10 ? 8 : card.rank === 11 ? 9 : 10}</span>`
      : '';
    if (options.static) {
      return `<div class="pcard ${card.suit}${mini}" aria-label="${esc(short(id))}"><span class="rk">${label}</span><span class="pip"></span>${value}<span class="rk bottom">${label}</span></div>`;
    }
    const extra = options.attr || '';
    return `<button type="button" class="pcard ${card.suit}${on}${mini}" data-card="${esc(id)}" aria-label="${esc(short(id))}"${extra}><span class="rk">${label}</span><span class="pip"></span>${value}<span class="rk bottom">${label}</span></button>`;
  }

  function faces(cards, opts) {
    if (!cards || !cards.length) return '<p class="fine">Ninguna</p>';
    return cards.map((id) => face(id, opts)).join('');
  }

  function fill(id, html, sig) {
    const el = document.getElementById(id);
    if (!el) return;
    const key = String(sig);
    if (el.dataset.sig === key) return;
    el.dataset.sig = key;
    el.innerHTML = html;
  }

  function people(room) {
    return room.players.map((player) => {
      const bits = [];
      if (player.isTurn) bits.push('turno');
      if (player.isDealer) bits.push('reparte');
      if (player.isHost) bits.push('anfitrión');
      if (player.eliminated) bits.push('fuera');
      if (!player.connected) bits.push('desconectado');
      const extra = room.game === 'escoba'
        ? `${player.cards} cartas · ${player.oros} oros · ${player.sevens} sietes · ${player.escobas} escobas`
        : `${player.hand || 0} cartas`;
      return `<li class="seat${player.isTurn ? ' turn' : ''}${player.isYou ? ' you' : ''}">
        <span class="seat-top"><b>${esc(player.name)}</b><span class="score">${player.score}</span></span>
        <span class="fine">${esc(extra)}</span>
        <span class="fine">${esc(bits.join(' · '))}</span>
      </li>`;
    }).join('');
  }

  function feed(room) {
    return (room.events || []).map((text) => `<li>${esc(text)}</li>`).join('');
  }

  function mountLobby(room) {
    const title = room.game === 'escoba' ? 'Escoba' : 'Chinchón';
    const rules = room.game === 'escoba' ? escobaRules() : chinchonRules();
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
        <p class="eyebrow">${title} · toca el código para copiarlo</p>
        <h1 id="bigcode" class="roomcode">${esc(room.code)}</h1>
        <label class="rename">Tu nombre
          <input id="rename" maxlength="18" autocomplete="nickname" enterkeyhint="done" value="${esc(room.yourName || '')}">
        </label>
        <button type="button" class="btn btn-ghost" id="share">Compartir invitación</button>
        <p class="fine" id="invite-url"></p>
        <div id="lobby-options"></div>
        <h2>En la mesa</h2>
        <ul class="seats" id="seats"></ul>
        <div id="rules">${rules}</div>
        <ul class="feed" id="feed"></ul>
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
        <div id="banner"></div>
        <ul class="seats compact" id="seats"></ul>
        <section id="felt" class="felt"></section>
        <section class="sheets">
          <h2>Tu mano</h2>
          <div id="hand" class="hand"></div>
        </section>
        <ul class="feed" id="feed"></ul>
        <div class="dock" id="dock"></div>
      </div>`;
  }

  function escobaRules() {
    return `<details class="rules"><summary>Cómo se juega a la escoba</summary><ol>
      <li>De 2 a 4 jugadores, con la baraja de 40. Con 4 se puede jugar por parejas: el anfitrión con quien entró tercero, y los otros dos juntos.</li>
      <li>Se reparten 3 cartas y se ponen 4 boca arriba. Cuando se acaban, otras 3, hasta terminar el mazo. El as vale 1, del 2 al 7 su número, la sota 8, el caballo 9 y el rey 10.</li>
      <li>Juegas una carta. Si con cartas de la mesa sumas exactamente 15, te las llevas y eliges la combinación. Si no puedes, la carta se queda. No vale dejarla si con ella sí se podía sumar.</li>
      <li>Llevarte todas las de la mesa es una escoba. Si las cuatro del principio forman un 15 o dos grupos de 15, se las lleva quien reparte.</li>
      <li>Al acabar, lo que quede es para quien capturó último, y eso no es escoba.</li>
      <li>Cada escoba vale 1. También 1 el siete de oros, la mayoría de cartas, la de oros y la de sietes. Si hay empate en una mayoría, ese punto no se lo lleva nadie.</li>
      <li>Gana quien llega a los puntos pactados, 15 o 21. Si varios llegan a la vez, manda el total y después la mano: escobas, siete de oros, oros, sietes y cartas.</li>
      <li>Cada jugador apuesta 10 monedas al empezar. Quien gana la partida se lleva todas las de la mesa. Por parejas, el bote se reparte entre los dos.</li>
    </ol></details>`;
  }

  function chinchonRules() {
    return `<details class="rules"><summary>Cómo se juega al chinchón</summary><ol>
      <li>De 2 a 4 jugadores y baraja de 40. Siete cartas cada uno, una boca arriba de descarte y el resto de mazo.</li>
      <li>En tu turno robas una: la de arriba del mazo o la del descarte. Luego tiras una. No puedes devolver la que acabas de coger del descarte.</li>
      <li>Un trío o un cuarteto son cartas del mismo número. Una escalera son tres o más seguidas del mismo palo: as, 2, 3, 4, 5, 6, 7, sota, caballo y rey. El as no sigue al rey.</li>
      <li>Puedes cerrar, al tirar, si lo que te queda suelto suma 5 o menos. Con las siete ligadas restas 10. Siete seguidas de un solo palo es chinchón: ganas la partida en ese momento.</li>
      <li>Los demás colocan lo que puedan en tus combinaciones. Lo que sigue suelto se suma. Las figuras sueltas valen 10 y el resto su número.</li>
      <li>Quien pasa de 100 queda fuera. Con 100 justo se sigue. Gana el último que queda. Si el mazo se acaba, se baraja el descarte menos la de arriba; a la segunda vez la mano no cuenta.</li>
      <li>Cada jugador apuesta 10 monedas al empezar. Quien gana la partida se lleva todas las de la mesa.</li>
    </ol></details>`;
  }

  function paintLobby(room) {
    const seats = document.getElementById('seats');
    if (seats) seats.innerHTML = people(room);
    const events = document.getElementById('feed');
    if (events) events.innerHTML = feed(room);
    const invite = document.getElementById('invite-url');
    if (invite && typeof plainUrl === 'function' && typeof bestShare === 'function') {
      invite.textContent = plainUrl(bestShare());
    }
    if (room.game === 'escoba') {
      const lock = room.youAreHost ? '' : ' disabled';
      fill('lobby-options', `
        <h2>La partida</h2>
        <div class="auto-row">
          <button type="button" class="chip${room.target === 15 ? ' on' : ''}" data-target="15"${lock}>A 15</button>
          <button type="button" class="chip${room.target === 21 ? ' on' : ''}" data-target="21"${lock}>A 21</button>
        </div>
        <button type="button" class="btn btn-ghost" id="pairs" aria-pressed="${room.pairsWanted ? 'true' : 'false'}"${lock}>${room.pairsWanted ? 'Por parejas' : 'Cada uno por su cuenta'}</button>
        <p class="fine">${room.pairsWanted ? 'Hacen falta 4. Pareja 1: anfitrión y tercero. Pareja 2: segundo y cuarto.' : 'Cada jugador suma sus propios puntos.'}</p>
      `, `${room.target}|${room.pairsWanted}|${room.youAreHost}`);
    } else {
      fill('lobby-options', '<p class="fine">Se juega a eliminación: quien pasa de 100 queda fuera. Gana el último.</p>', 'chin');
    }
    const stake = room.stake || 10;
    const poor = room.players.filter((player) => (player.coins ?? 0) < stake);
    const enough = room.players.length >= 2 && (!room.pairsWanted || room.players.length === 4);
    const ready = enough && poor.length === 0;
    const hostName = room.players.find((player) => player.isHost)?.name || 'el anfitrión';
    let label = `Esperando a ${esc(hostName)}`;
    if (room.youAreHost && poor.length) label = `${esc(poor[0].name)} no tiene ${stake} monedas`;
    else if (room.youAreHost && !enough) label = 'Esperando jugadores';
    else if (room.youAreHost) label = `Empezar · −${stake}`;
    fill('dock', `<button type="button" class="btn btn-gold" id="start"${room.youAreHost && ready ? '' : ' disabled'}>${label}</button>`, `${room.youAreHost}|${ready}|${label}|${room.players.map((player) => player.coins).join()}`);
  }

  function turnName(room) {
    const player = room.players.find((item) => item.id === room.turnId);
    return player ? player.name : '';
  }

  function paintEscoba(room) {
    const code = document.getElementById('room-code');
    if (code) code.textContent = room.code;
    const line = document.getElementById('turn-line');
    if (line) {
      line.textContent = room.status === 'playing'
        ? (room.yourTurn ? 'Te toca' : `Turno de ${turnName(room)}`)
        : (room.status === 'finished' ? 'Partida terminada' : 'Recuento');
    }
    const seats = document.getElementById('seats');
    if (seats) seats.innerHTML = people(room);
    const events = document.getElementById('feed');
    if (events) events.innerHTML = feed(room);
    const hand = sorted(room.yourHand);
    if (pick && !hand.includes(pick)) pick = null;
    const feltHtml = (room.status === 'scoring' || room.status === 'finished')
      ? escobaReport(room)
      : `<p class="eyebrow">Mesa · ${room.deck} en el mazo</p><div class="table-cards">${room.table.length ? room.table.map((id) => face(id, { static: true, value: true })).join('') : '<p class="fine">La mesa está limpia.</p>'}</div>`;
    fill('felt', feltHtml, `${room.status}|${room.table.join()}|${room.deck}|${room.report ? room.report.rows && room.report.rows.length : 0}|${room.report && room.report.text}`);
    fill('hand', hand.length ? hand.map((id) => face(id, { on: id === pick, value: true })).join('') : '<p class="fine">Sin cartas hasta el próximo reparto.</p>', `${hand.join()}|${pick}|${room.status}`);
    fill('dock', escobaDock(room, hand), escobaDockSig(room, hand));
  }

  function escobaDockSig(room, hand) {
    const option = (room.options || []).find((item) => item.card === pick);
    const takes = option ? option.takes.length : -1;
    return `${room.status}|${room.yourTurn}|${pick}|${takes}|${hand.join()}|${room.winnerIds.join()}|${room.pot}|${room.prizeText}`;
  }

  function escobaDock(room, hand) {
    if (room.status === 'scoring') return '<button type="button" class="btn btn-gold" id="next-hand">Otra mano</button>';
    if (room.status === 'finished') {
      const names = room.winnerIds.map((id) => {
        const player = room.players.find((item) => item.id === id);
        return player ? player.name : '';
      }).filter(Boolean).join(' y ');
      const prize = room.prizeText ? `${room.prizeText}. ` : '';
      return `<p class="hint">${esc(prize)}Gana ${esc(names)}</p><button type="button" class="btn btn-gold" id="next-hand">Nueva partida</button>`;
    }
    if (!room.yourTurn) return `<p class="hint">Turno de ${esc(turnName(room))}</p>`;
    if (!hand.length) return '<p class="hint">Espera el reparto</p>';
    if (!pick) return '<p class="hint">Elige una carta de tu mano</p>';
    const option = (room.options || []).find((item) => item.card === pick);
    if (!option || !option.takes.length) {
      return `<button type="button" class="btn btn-gold" id="drop-card">Dejar ${esc(short(pick))} en la mesa</button>`;
    }
    return option.takes.slice(0, 6).map((take, index) => `
      <button type="button" class="btn btn-gold" data-take="${index}">Llevar ${esc(take.map(short).join(' + '))}</button>
    `).join('');
  }

  function escobaReport(room) {
    const report = room.report;
    if (!report) return '';
    if (report.void) return `<p class="banner">${esc(report.text || 'Esta mano no cuenta.')}</p>`;
    const rows = (report.rows || []).map((row) => `
      <li class="scoreline">
        <span><b>${esc(row.name)}</b> +${row.hand} · total ${row.total}</span>
        <span class="fine">${row.escobas} escobas · ${row.cards} cartas${row.points && row.points.cartas ? ' · punto' : ''} · ${row.oros} oros${row.points && row.points.oros ? ' · punto' : ''} · ${row.sevens} sietes${row.points && row.points.sietes ? ' · punto' : ''}${row.sieteOros ? ' · siete de oros' : ''}</span>
      </li>`).join('');
    return `<h2>La mano</h2><ul class="scoreboard">${rows}</ul>`;
  }

  function paintChinchon(room) {
    const code = document.getElementById('room-code');
    if (code) code.textContent = room.code;
    const line = document.getElementById('turn-line');
    if (line) {
      if (room.status === 'playing') line.textContent = room.yourTurn ? (room.phase === 'draw' ? 'Te toca robar' : 'Te toca tirar') : `Turno de ${turnName(room)}`;
      else line.textContent = room.status === 'finished' ? 'Partida terminada' : 'Recuento';
    }
    const seats = document.getElementById('seats');
    if (seats) seats.innerHTML = people(room);
    const events = document.getElementById('feed');
    if (events) events.innerHTML = feed(room);
    const hand = sorted(room.yourHand);
    if (pick && !hand.includes(pick)) pick = null;
    const feltHtml = (room.status === 'scoring' || room.status === 'finished') ? chinchonReport(room) : chinchonFelt(room);
    fill('felt', feltHtml, `${room.status}|${room.phase}|${room.yourTurn}|${room.discardTop}|${room.stock}|${room.report ? (room.report.text || 'counted') : ''}`);
    const option = (room.options || []).find((item) => item.card === pick);
    fill('hand', hand.length ? hand.map((id) => face(id, { on: id === pick })).join('') : '<p class="fine">Las cartas se enseñan en el recuento.</p>', `${hand.join()}|${pick}|${room.phase}|${room.status}`);
    fill('dock', chinchonDock(room, option), `${room.status}|${room.phase}|${room.yourTurn}|${pick}|${option ? option.points : ''}|${option && option.canClose}|${room.discardTop}|${room.stock}|${room.pot}|${room.prizeText}`);
  }

  function chinchonFelt(room) {
    const canDraw = room.yourTurn && room.phase === 'draw';
    const stock = canDraw
      ? `<button type="button" class="pcard back" data-draw="stock" aria-label="Robar del mazo"><span class="count">${room.stock}</span></button>`
      : `<div class="pcard back" aria-hidden="true"><span class="count">${room.stock}</span></div>`;
    let discard = '<p class="fine">Sin descarte</p>';
    if (room.discardTop) {
      discard = canDraw
        ? face(room.discardTop, { attr: ' data-draw="discard"' })
        : face(room.discardTop, { static: true });
    }
    return `<div class="piles"><div><p class="eyebrow">Mazo</p>${stock}</div><div><p class="eyebrow">Descarte</p>${discard}</div></div>`;
  }

  function chinchonDock(room, option) {
    if (room.status === 'scoring') {
      const note = room.report && room.report.void ? room.report.text : 'Mano contada';
      return `<p class="hint">${esc(note || '')}</p><button type="button" class="btn btn-gold" id="next-hand">Otra mano</button>`;
    }
    if (room.status === 'finished') {
      const text = room.prizeText || (room.report && room.report.text) || 'Partida terminada';
      return `<p class="hint">${esc(text)}</p><button type="button" class="btn btn-gold" id="next-hand">Nueva partida</button>`;
    }
    if (!room.yourTurn) return `<p class="hint">Turno de ${esc(turnName(room))}</p>`;
    if (room.phase === 'draw') {
      return `<button type="button" class="btn btn-gold" data-draw="stock">Robar del mazo</button>
        <button type="button" class="btn btn-ghost" data-draw="discard"${room.discardTop ? '' : ' disabled'}>Coger el descarte</button>`;
    }
    if (!pick || !option) return '<p class="hint">Elige la carta que vas a tirar</p>';
    let note = `Tirando esta te sobran ${option.points}`;
    if (!option.canDrop) note = 'No puedes devolver la carta que acabas de coger';
    else if (option.chinchon && option.canClose) note = 'Si la tiras, haces chinchón';
    else if (option.minusTen && option.canClose) note = 'Si cierras con esta, menos diez';
    else if (option.canClose) note = option.points === 0 ? 'Cierras con todo ligado' : `Si cierras con esta, sumas ${option.points}`;
    const closeLabel = option.chinchon ? '¡Chinchón!' : option.minusTen ? 'Cerrar a −10' : 'Cerrar';
    return `<p class="hint">${esc(note)}</p>
      <button type="button" class="btn btn-gold" id="discard"${option.canDrop ? '' : ' disabled'}>Descartar ${esc(short(pick))}</button>
      <button type="button" class="btn btn-line" id="close-hand"${option.canClose ? '' : ' disabled'}>${closeLabel}</button>`;
  }

  function chinchonReport(room) {
    const report = room.report;
    if (!report) return '';
    if (report.void) return `<p class="banner">${esc(report.text || 'Esta mano no cuenta.')}</p>`;
    const head = report.text ? `<p class="banner">${esc(report.text)}</p>` : '';
    const rows = (report.rows || []).map((row) => {
      const melds = (row.melds || []).map((group) => `<div class="meld">${faces(group, { static: true, mini: true })}</div>`).join('');
      const loose = row.loose && row.loose.length ? `<div class="loose">${faces(row.loose, { static: true, mini: true })}</div>` : '';
      const laid = row.laidOff && row.laidOff.length ? `<p class="fine">Coloca: ${esc(row.laidOff.map(short).join(', '))}</p>` : '';
      const delta = row.chinchon ? 'chinchón' : row.minusTen ? '−10' : `+${row.delta}`;
      return `<li class="scoreline"><span><b>${esc(row.name)}</b> ${delta} · total ${row.total}${row.eliminated ? ' · fuera' : ''}</span>${melds}${loose}${laid}</li>`;
    }).join('');
    return `${head}<ul class="scoreboard">${rows}</ul>`;
  }

  function paint() {
    if (!live) return;
    if (live.status === 'lobby') paintLobby(live);
    else if (live.game === 'escoba') paintEscoba(live);
    else paintChinchon(live);
    if (typeof paintMute === 'function') paintMute();
    if (typeof paintBalance === 'function') paintBalance();
    paintPot(live);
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
    const key = `${room.game}:${mode}`;
    if (shown !== key) {
      shown = key;
      pick = null;
      document.body.dataset.screen = mode === 'lobby' ? 'lobby' : 'mesa';
      document.body.dataset.game = room.game;
      const title = room.game === 'escoba' ? 'Escoba' : 'Chinchón';
      document.title = `${title} ${room.code}`;
      if (mode === 'lobby') mountLobby(room);
      else mountTable();
    }
    paint();
  }

  function handle(target) {
    if (!live) return false;
    if (target.dataset.draw) {
      ask('chinchonDraw', { from: target.dataset.draw });
      pick = null;
      return true;
    }
    if (target.dataset.card) {
      pick = target.dataset.card;
      paint();
      return true;
    }
    if (target.dataset.target && live.game === 'escoba') {
      ask('escobaOptions', { target: Number(target.dataset.target), pairs: !!live.pairsWanted });
      return true;
    }
    if (target.id === 'pairs' && live.game === 'escoba') {
      ask('escobaOptions', { target: live.target, pairs: !live.pairsWanted });
      return true;
    }
    if (target.id === 'drop-card' && pick) {
      ask('escobaPlay', { card: pick, take: [] });
      pick = null;
      return true;
    }
    if (target.dataset.take != null && pick) {
      const option = (live.options || []).find((item) => item.card === pick);
      const take = option && option.takes[Number(target.dataset.take)];
      if (take) ask('escobaPlay', { card: pick, take });
      pick = null;
      return true;
    }
    if (target.id === 'discard' && pick) {
      ask('chinchonDrop', { card: pick, close: false });
      pick = null;
      return true;
    }
    if (target.id === 'close-hand' && pick) {
      ask('chinchonDrop', { card: pick, close: true });
      pick = null;
      return true;
    }
    if (target.id === 'next-hand') {
      ask('nextHand');
      return true;
    }
    return false;
  }

  function reset() {
    live = null;
    shown = '';
    pick = null;
  }

  window.Mesas = { apply, handle, reset };
}());
