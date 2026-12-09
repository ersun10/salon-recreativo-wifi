// Baraja española de 40 cartas, compartida por la escoba y el chinchón.

const SUITS = ['oros', 'copas', 'espadas', 'bastos'];
const RANKS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const SUIT_NAME = { oros: 'oros', copas: 'copas', espadas: 'espadas', bastos: 'bastos' };
const RANK_NAME = {
  1: 'as', 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco', 6: 'seis', 7: 'siete',
  10: 'sota', 11: 'caballo', 12: 'rey',
};

function cardId(suit, rank) {
  return `${suit}:${rank}`;
}

function isCard(value) {
  if (typeof value !== 'string') return false;
  const [suit, raw] = value.split(':');
  const rank = Number(raw);
  return SUITS.includes(suit) && RANKS.includes(rank) && value === cardId(suit, rank);
}

function suitOf(card) {
  return String(card).split(':')[0];
}

function rankOf(card) {
  return Number(String(card).split(':')[1]);
}

function rankName(card) {
  return RANK_NAME[rankOf(card)] || '';
}

function cardName(card) {
  return `${rankName(card)} de ${SUIT_NAME[suitOf(card)] || ''}`;
}

// As 1 … 7, sota 8, caballo 9, rey 10. Así se suma 15 en la escoba.
function escobaValue(card) {
  const rank = rankOf(card);
  if (rank <= 7) return rank;
  if (rank === 10) return 8;
  if (rank === 11) return 9;
  return 10;
}

// En el chinchón de 40 cartas las figuras cuentan 10 si se quedan sueltas.
function chinchonPoints(card) {
  const rank = rankOf(card);
  return rank <= 7 ? rank : 10;
}

// 1, 2, 3, 4, 5, 6, 7, sota, caballo, rey. El as no enlaza con el rey.
function rankOrder(card) {
  const rank = rankOf(card);
  if (rank <= 7) return rank - 1;
  if (rank === 10) return 7;
  if (rank === 11) return 8;
  return 9;
}

function spanishDeck() {
  const cards = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) cards.push(cardId(suit, rank));
  }
  return cards;
}

function shuffle(list, rng = Math.random) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const swap = copy[i];
    copy[i] = copy[j];
    copy[j] = swap;
  }
  return copy;
}

function sameCards(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  const left = a.slice().sort();
  const right = b.slice().sort();
  return left.every((card, i) => card === right[i]);
}

function sumPoints(cards, valueOf) {
  let total = 0;
  for (const card of cards) total += valueOf(card);
  return total;
}

module.exports = {
  SUITS,
  RANKS,
  cardId,
  isCard,
  suitOf,
  rankOf,
  rankName,
  cardName,
  escobaValue,
  chinchonPoints,
  rankOrder,
  spanishDeck,
  shuffle,
  sameCards,
  sumPoints,
};
