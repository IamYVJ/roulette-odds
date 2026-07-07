// wheels.js — wheel definitions, colours, physical order, racetrack sectors.
// A "wheel" is a list of pockets plus metadata. Every other module reads
// probability from pocket weights, so biased / custom wheels work the same
// way as standard ones.

// Standard red numbers on a 1..36 layout. Everything else 1..36 is black.
export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

// Physical pocket sequence (clockwise) for the standard single-zero wheel.
// Used for racetrack / neighbour bets.
export const EUROPEAN_ORDER = [
  '0', '32', '15', '19', '4', '21', '2', '25', '17', '34', '6', '27', '13',
  '36', '11', '30', '8', '23', '10', '5', '24', '16', '33', '1', '20', '14',
  '31', '9', '22', '18', '29', '7', '28', '12', '35', '3', '26',
];

// Physical pocket sequence for the standard double-zero wheel.
export const AMERICAN_ORDER = [
  '0', '28', '9', '26', '30', '11', '7', '20', '32', '17', '5', '22', '34',
  '15', '3', '24', '36', '13', '1', '00', '27', '10', '25', '29', '12', '8',
  '19', '31', '18', '6', '21', '33', '16', '4', '23', '35', '14', '2',
];

// Racetrack "called" bet sectors on the single-zero wheel, expressed as the
// covered numbers plus the traditional chip layout (so per-pocket payouts are
// modelled correctly, not just the coverage).
// Each placement: { numbers:[...], chips:n } at the natural payout for its size.
export const RACETRACK_SECTORS = {
  voisins: {
    name: 'Voisins du Zéro',
    chips: 9,
    placements: [
      { numbers: ['0', '2', '3'], chips: 2 }, // trio
      { numbers: ['4', '7'], chips: 1 },
      { numbers: ['12', '15'], chips: 1 },
      { numbers: ['18', '21'], chips: 1 },
      { numbers: ['19', '22'], chips: 1 },
      { numbers: ['25', '26', '28', '29'], chips: 2 }, // corner
      { numbers: ['32', '35'], chips: 1 },
    ],
  },
  tiers: {
    name: 'Tiers du Cylindre',
    chips: 6,
    placements: [
      { numbers: ['5', '8'], chips: 1 },
      { numbers: ['10', '11'], chips: 1 },
      { numbers: ['13', '16'], chips: 1 },
      { numbers: ['23', '24'], chips: 1 },
      { numbers: ['27', '30'], chips: 1 },
      { numbers: ['33', '36'], chips: 1 },
    ],
  },
  orphelins: {
    name: 'Orphelins',
    chips: 5,
    placements: [
      { numbers: ['1'], chips: 1 }, // straight up
      { numbers: ['6', '9'], chips: 1 },
      { numbers: ['14', '17'], chips: 1 },
      { numbers: ['17', '20'], chips: 1 },
      { numbers: ['31', '34'], chips: 1 },
    ],
  },
  jeuzero: {
    name: 'Jeu Zéro',
    chips: 4,
    placements: [
      { numbers: ['26'], chips: 1 }, // straight up
      { numbers: ['0', '3'], chips: 1 },
      { numbers: ['12', '15'], chips: 1 },
      { numbers: ['32', '35'], chips: 1 },
    ],
  },
};

function pocketColor(value, green) {
  if (green) return 'green';
  return RED_NUMBERS.has(value) ? 'red' : 'black';
}

// Build the pocket list for a standard wheel: numbers 1..36 plus the given
// green labels (e.g. ['0'], ['0','00'], ['0','00','000']).
function buildStandardPockets(greenLabels) {
  const pockets = [];
  greenLabels.forEach((label) => {
    pockets.push({ id: label, label, value: label === '0' ? 0 : null, green: true, color: 'green', weight: 1 });
  });
  for (let n = 1; n <= 36; n++) {
    pockets.push({ id: String(n), label: String(n), value: n, green: false, color: pocketColor(n, false), weight: 1 });
  }
  return pockets;
}

// Default even-money zero rule applied to a wheel "type".
// rules carried on the wheel are *defaults*; the UI can override.
const STANDARD_DEFINITIONS = {
  european: {
    label: 'European — single zero (37)',
    green: ['0'],
    order: EUROPEAN_ORDER,
    racetrack: true,
    evenMoneyRule: 'none',
  },
  french: {
    label: 'French — La Partage (37)',
    green: ['0'],
    order: EUROPEAN_ORDER,
    racetrack: true,
    evenMoneyRule: 'partage',
  },
  frenchEnPrison: {
    label: 'French — En Prison (37)',
    green: ['0'],
    order: EUROPEAN_ORDER,
    racetrack: true,
    evenMoneyRule: 'enprison',
  },
  american: {
    label: 'American — double zero (38)',
    green: ['0', '00'],
    order: AMERICAN_ORDER,
    racetrack: true,
    basket: true,
    evenMoneyRule: 'none',
  },
  tripleZero: {
    label: 'Triple zero (39)',
    green: ['0', '00', '000'],
    order: null, // no standardised physical order; racetrack disabled
    racetrack: false,
    evenMoneyRule: 'none',
  },
};

export function getStandardWheel(type) {
  const def = STANDARD_DEFINITIONS[type];
  if (!def) throw new Error(`Unknown standard wheel type: ${type}`);
  const pockets = buildStandardPockets(def.green);
  return {
    type,
    label: def.label,
    pockets,
    order: def.order || pockets.map((p) => p.id),
    racetrack: !!def.racetrack,
    basket: !!def.basket,
    greenLabels: def.green.slice(),
    defaultEvenMoneyRule: def.evenMoneyRule,
  };
}

// Create a fully custom wheel.
// config = {
//   numbersCount: how many non-green numbers (default 36, labelled 1..n),
//   greenLabels: array of green pocket labels (default ['0']),
//   redNumbers: optional Set/array overriding which numbers are red,
//   weights: optional map id -> relative weight (for biased-wheel experiments)
// }
export function createWheel(config = {}) {
  const numbersCount = clampInt(config.numbersCount, 1, 200, 36);
  const greenLabels = (config.greenLabels && config.greenLabels.length)
    ? config.greenLabels.slice()
    : ['0'];
  const redSet = config.redNumbers
    ? new Set(Array.from(config.redNumbers, Number))
    : RED_NUMBERS;

  const pockets = [];
  greenLabels.forEach((label) => {
    pockets.push({ id: label, label, value: label === '0' ? 0 : null, green: true, color: 'green', weight: 1 });
  });
  for (let n = 1; n <= numbersCount; n++) {
    const color = config.redNumbers
      ? (redSet.has(n) ? 'red' : 'black')
      : pocketColor(n, false);
    pockets.push({ id: String(n), label: String(n), value: n, green: false, color, weight: 1 });
  }

  // Apply custom weights for biased-wheel experiments.
  if (config.weights) {
    pockets.forEach((p) => {
      const w = Number(config.weights[p.id]);
      if (Number.isFinite(w) && w >= 0) p.weight = w;
    });
  }

  return {
    type: 'custom',
    label: config.label || `Custom (${pockets.length})`,
    pockets,
    order: pockets.map((p) => p.id),
    racetrack: false,
    basket: !!config.basket,
    greenLabels,
    defaultEvenMoneyRule: config.evenMoneyRule || 'none',
  };
}

export function getPocketCount(wheel) {
  return wheel.pockets.length;
}

export function getTotalWeight(wheel) {
  return wheel.pockets.reduce((s, p) => s + (p.weight || 0), 0);
}

export function getPocketById(wheel, id) {
  return wheel.pockets.find((p) => p.id === id) || null;
}

// Probability of a single pocket given (possibly biased) weights.
export function pocketProbability(wheel, id) {
  const total = getTotalWeight(wheel);
  const p = getPocketById(wheel, id);
  if (!p || total <= 0) return 0;
  return p.weight / total;
}

// Neighbours of a pocket on the physical wheel (n on each side, wrapping).
export function neighboursOf(wheel, id, each = 2) {
  const order = wheel.order;
  const idx = order.indexOf(id);
  if (idx < 0) return [id];
  const out = [];
  for (let k = -each; k <= each; k++) {
    out.push(order[(idx + k + order.length) % order.length]);
  }
  return out;
}

function clampInt(v, lo, hi, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

export function isRed(value) {
  return RED_NUMBERS.has(value);
}
