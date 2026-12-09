// Naipes dibujados para el salón, con la pinta de la baraja española.
// Oros, copas, espadas y bastos; las figuras son sota, caballo y rey.

(function barajaDeck() {
  const LABEL = { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 10: '10', 11: '11', 12: '12' };
  const COURT = { 10: 'SOTA', 11: 'CABALLO', 12: 'REY' };
  const INK = { oros: '#8a5e12', copas: '#a52828', espadas: '#1c2430', bastos: '#1d5c34' };
  const CLOTH = { oros: '#9a1c1c', copas: '#1e4d8c', espadas: '#243044', bastos: '#1f6b3a' };
  const TRIM = { oros: '#e0b44a', copas: '#c0392b', espadas: '#d5d8e0', bastos: '#6b3e26' };

  function pip(suit) {
    if (suit === 'oros') {
      return `<g>
        <circle r="16" fill="#f4d56a" stroke="#8a5e12" stroke-width="2"/>
        <circle r="11.5" fill="none" stroke="#a97820" stroke-width="1.3"/>
        <circle r="6" fill="#e2b03a" stroke="#8a5e12" stroke-width="1"/>
        <circle r="2" fill="#fff6d0"/>
      </g>`;
    }
    if (suit === 'copas') {
      return `<g>
        <path d="M-14 -16 H14 V-10 C14 2 8 10 0 14 C-8 10 -14 2 -14 -10 Z" fill="#c0392b" stroke="#7d1c1c" stroke-width="1"/>
        <path d="M-9 -12 H-3 V-2 C-3 2 -8 3 -10 -2 Z" fill="#f6d0c8"/>
        <rect x="-2.2" y="12" width="4.4" height="8" fill="#c0392b"/>
        <rect x="-10" y="20" width="20" height="4.5" rx="1" fill="#a52828"/>
      </g>`;
    }
    if (suit === 'espadas') {
      return `<g fill="#1c2430">
        <path d="M0 -20 L5.2 -11 H2.3 V9 H7.2 V14 H-7.2 V9 H-2.3 V-11 H-5.2 Z"/>
        <circle cy="-5" r="2.3" fill="#e2b03a"/>
      </g>`;
    }
    return `<g>
      <rect x="-4.2" y="-14" width="8.4" height="28" rx="4" fill="#2f6b3a" stroke="#1a3d22" stroke-width="1"/>
      <circle cy="-16" r="7" fill="#6b3a1f" stroke="#3d2414" stroke-width="1"/>
      <circle cy="16" r="7" fill="#6b3a1f" stroke="#3d2414" stroke-width="1"/>
      <rect x="-6.5" y="-2.6" width="13" height="5.2" rx="1" fill="#c4a46a"/>
    </g>`;
  }

  function placed(suit, x, y, scale, flip) {
    return `<g transform="translate(${x} ${y}) rotate(${flip ? 180 : 0}) scale(${scale})">${pip(suit)}</g>`;
  }

  // Las de abajo van giradas, como en la baraja de toda la vida.
  const LAYOUT = {
    1: [[100, 168, 1.9, 0]],
    2: [[100, 108, 1.15, 0], [100, 228, 1.15, 1]],
    3: [[100, 96, 1, 0], [100, 168, 1, 0], [100, 240, 1, 1]],
    4: [[70, 108, 1, 0], [130, 108, 1, 0], [70, 228, 1, 1], [130, 228, 1, 1]],
    5: [[70, 104, 0.9, 0], [130, 104, 0.9, 0], [100, 168, 0.9, 0], [70, 232, 0.9, 1], [130, 232, 0.9, 1]],
    6: [[70, 96, 0.82, 0], [130, 96, 0.82, 0], [70, 164, 0.82, 0], [130, 164, 0.82, 0], [70, 232, 0.82, 1], [130, 232, 0.82, 1]],
    7: [[70, 92, 0.74, 0], [130, 92, 0.74, 0], [70, 146, 0.74, 0], [130, 146, 0.74, 0], [100, 188, 0.74, 0], [70, 236, 0.74, 1], [130, 236, 0.74, 1]],
  };

  function frame() {
    return `<rect width="200" height="320" rx="16" fill="#f7f1e4"/>
      <rect x="7" y="7" width="186" height="306" rx="12" fill="none" stroke="#d9c7a1" stroke-width="2"/>
      <rect x="12" y="12" width="176" height="296" rx="9" fill="none" stroke="#c6a15e" stroke-width="1.2"/>`;
  }

  function corners(label, suit, color) {
    const block = `<text x="16" y="40" fill="${color}" font-family="Georgia, 'Times New Roman', serif" font-size="30" font-weight="700">${label}</text>
      <g transform="translate(30 58) scale(0.4)">${pip(suit)}</g>`;
    return `${block}<g transform="rotate(180 100 160)">${block}</g>`;
  }

  function sota(suit) {
    const cloth = CLOTH[suit];
    const trim = TRIM[suit];
    return `<ellipse cx="100" cy="246" rx="34" ry="6" fill="#eadcc4"/>
      <rect x="86" y="198" width="10" height="40" rx="4" fill="#3a2a22"/>
      <rect x="104" y="198" width="10" height="40" rx="4" fill="#3a2a22"/>
      <ellipse cx="90" cy="238" rx="9" ry="4" fill="#24180f"/>
      <ellipse cx="110" cy="238" rx="9" ry="4" fill="#24180f"/>
      <path d="M76 148 Q100 134 124 148 L132 204 Q100 216 68 204 Z" fill="${cloth}"/>
      <path d="M88 146 L100 164 L112 146" fill="${trim}"/>
      <circle cx="100" cy="114" r="20" fill="#f0c9a0"/>
      <path d="M80 112 Q86 84 100 80 Q114 84 120 112 Q108 100 100 104 Q92 100 80 112" fill="${trim}"/>
      <circle cx="93" cy="114" r="1.7" fill="#2a2118"/>
      <circle cx="107" cy="114" r="1.7" fill="#2a2118"/>
      <path d="M94 122 Q100 126 106 122" fill="none" stroke="#a5684a" stroke-width="1.3"/>
      <g transform="translate(100 176) scale(0.5)">${pip(suit)}</g>`;
  }

  function caballo(suit) {
    const cloth = CLOTH[suit];
    const trim = TRIM[suit];
    return `<ellipse cx="108" cy="214" rx="46" ry="7" fill="#eadcc4"/>
      <path d="M146 168 Q168 186 154 214" fill="none" stroke="#3a2416" stroke-width="5" stroke-linecap="round"/>
      <ellipse cx="108" cy="176" rx="42" ry="20" fill="#6b3e26"/>
      <path d="M78 170 Q64 146 84 128 Q102 146 98 174 Z" fill="#6b3e26"/>
      <ellipse cx="74" cy="122" rx="18" ry="11" fill="#6b3e26"/>
      <path d="M66 114 L60 98 L78 112 Z" fill="#4a2c18"/>
      <circle cx="66" cy="120" r="1.5" fill="#24180f"/>
      <path d="M88 132 Q104 154 94 172" fill="none" stroke="#3a2416" stroke-width="4" stroke-linecap="round"/>
      <rect x="76" y="190" width="8" height="32" rx="3" fill="#4a2c18"/>
      <rect x="92" y="190" width="8" height="32" rx="3" fill="#4a2c18"/>
      <rect x="118" y="190" width="8" height="32" rx="3" fill="#4a2c18"/>
      <rect x="134" y="190" width="8" height="32" rx="3" fill="#4a2c18"/>
      <path d="M92 150 Q112 138 128 156 L122 176 L90 170 Z" fill="${cloth}"/>
      <circle cx="112" cy="122" r="13" fill="#f0c9a0"/>
      <path d="M98 120 Q112 100 128 118 Q118 112 112 114 Q106 112 98 120" fill="${trim}"/>
      <circle cx="108" cy="122" r="1.4" fill="#2a2118"/>
      <circle cx="116" cy="122" r="1.4" fill="#2a2118"/>
      <g transform="translate(112 160) scale(0.38)">${pip(suit)}</g>`;
  }

  function rey(suit) {
    const cloth = CLOTH[suit];
    const trim = TRIM[suit];
    return `<ellipse cx="100" cy="246" rx="40" ry="6" fill="#eadcc4"/>
      <path d="M58 168 Q100 150 142 168 L150 232 Q100 248 50 232 Z" fill="${cloth}"/>
      <path d="M78 104 L86 82 L94 104 L100 74 L106 104 L114 82 L122 104 L124 116 L76 116 Z" fill="${trim}" stroke="#8a5e12" stroke-width="1"/>
      <circle cx="86" cy="86" r="3" fill="#fff6d0"/>
      <circle cx="100" cy="78" r="3.2" fill="#fff6d0"/>
      <circle cx="114" cy="86" r="3" fill="#fff6d0"/>
      <circle cx="100" cy="124" r="18" fill="#f0c9a0"/>
      <path d="M84 128 Q100 156 116 128 Q108 138 100 138 Q92 138 84 128" fill="#cfcfd4"/>
      <circle cx="93" cy="122" r="1.6" fill="#2a2118"/>
      <circle cx="107" cy="122" r="1.6" fill="#2a2118"/>
      <line x1="128" y1="156" x2="150" y2="108" stroke="${trim}" stroke-width="4" stroke-linecap="round"/>
      <g transform="translate(152 100) scale(0.42)">${pip(suit)}</g>
      <path d="M86 160 L100 176 L114 160" fill="${trim}"/>`;
  }

  function court(suit, rank) {
    const body = rank === 10 ? sota(suit) : rank === 11 ? caballo(suit) : rey(suit);
    return `${body}
      <text x="100" y="268" text-anchor="middle" fill="${INK[suit]}" font-family="Georgia, 'Times New Roman', serif" font-size="15" font-weight="700" letter-spacing="1.5">${COURT[rank]}</text>`;
  }

  function card(id) {
    const bits = String(id || '').split(':');
    const suit = bits[0];
    const rank = Number(bits[1]);
    if (!INK[suit] || !LABEL[rank]) return '';
    const pips = rank <= 7
      ? LAYOUT[rank].map(([x, y, scale, flip]) => placed(suit, x, y, scale, flip)).join('')
      : court(suit, rank);
    return `<svg viewBox="0 0 200 320" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${frame()}${pips}${corners(LABEL[rank], suit, INK[suit])}</svg>`;
  }

  function back() {
    let lattice = '';
    for (let y = 36; y <= 286; y += 22) {
      for (let x = 32; x <= 170; x += 22) {
        lattice += `<path d="M${x} ${y - 7} L${x + 7} ${y} L${x} ${y + 7} L${x - 7} ${y} Z" fill="none" stroke="#f6e7c4" stroke-width="0.8" opacity="0.55"/>`;
      }
    }
    return `<svg viewBox="0 0 200 320" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect width="200" height="320" rx="16" fill="#7c1c24"/>
      ${lattice}
      <rect x="10" y="10" width="180" height="300" rx="12" fill="none" stroke="#e8c36a" stroke-width="3"/>
      <rect x="18" y="18" width="164" height="284" rx="8" fill="none" stroke="#f3e6c8" stroke-width="1"/>
      <circle cx="100" cy="160" r="38" fill="#5c1016" stroke="#e8c36a" stroke-width="3"/>
      <circle cx="100" cy="160" r="24" fill="none" stroke="#e8c36a" stroke-width="1.6"/>
      <circle cx="100" cy="160" r="8" fill="#e8c36a"/>
    </svg>`;
  }

  window.Baraja = { card, back };
}());
