// bets.js — bet definitions expressed as a list of "placements".
// A placement = { numbers:[pocketId...], payout (to one), stake, evenMoney }.
// The whole odds engine only needs placements + a wheel, so inside bets,
// outside bets, called bets and arbitrary custom portfolios are all handled
// by the same code path.

import { RACETRACK_SECTORS, neighboursOf } from './wheels.js';

// Standard "to one" payout for an inside bet covering `count` pockets.
export function payoutForCount(count) {
  switch (count) {
    case 1: return 35; // straight up
    case 2: return 17; // split
    case 3: return 11; // street / trio
    case 4: return 8;  // corner
    case 5: return 6;  // basket / first five (American)
    case 6: return 5;  // six line / double street
    default: return null;
  }
}

// Pockets on the wheel that are plain numbers 1..N (exclude green).
function numberPockets(wheel) {
  return wheel.pockets.filter((p) => !p.green && Number.isFinite(p.value));
}

function maxNumber(wheel) {
  return numberPockets(wheel).reduce((m, p) => Math.max(m, p.value), 0);
}

function idsWhere(wheel, predicate) {
  return numberPockets(wheel).filter(predicate).map((p) => p.id);
}

// Build the covered-number list for the standard outside bets, derived from
// the wheel itself so custom wheels behave sensibly.
function outsideNumbers(wheel, kind) {
  const max = maxNumber(wheel);
  switch (kind) {
    case 'red': return wheel.pockets.filter((p) => p.color === 'red').map((p) => p.id);
    case 'black': return wheel.pockets.filter((p) => p.color === 'black').map((p) => p.id);
    case 'odd': return idsWhere(wheel, (p) => p.value % 2 === 1);
    case 'even': return idsWhere(wheel, (p) => p.value % 2 === 0);
    case 'low': return idsWhere(wheel, (p) => p.value >= 1 && p.value <= Math.floor(max / 2));
    case 'high': return idsWhere(wheel, (p) => p.value > Math.floor(max / 2));
    case 'dozen1': return idsWhere(wheel, (p) => p.value >= 1 && p.value <= 12);
    case 'dozen2': return idsWhere(wheel, (p) => p.value >= 13 && p.value <= 24);
    case 'dozen3': return idsWhere(wheel, (p) => p.value >= 25 && p.value <= 36);
    case 'column1': return idsWhere(wheel, (p) => p.value % 3 === 1);
    case 'column2': return idsWhere(wheel, (p) => p.value % 3 === 2);
    case 'column3': return idsWhere(wheel, (p) => p.value % 3 === 0);
    default: return [];
  }
}

const EVEN_MONEY = new Set(['red', 'black', 'odd', 'even', 'low', 'high']);

const OUTSIDE_LABELS = {
  red: 'Red', black: 'Black', odd: 'Odd', even: 'Even',
  low: 'Low (1–18)', high: 'High (19–36)',
  dozen1: '1st Dozen (1–12)', dozen2: '2nd Dozen (13–24)', dozen3: '3rd Dozen (25–36)',
  column1: 'Column 1', column2: 'Column 2', column3: 'Column 3',
};

// Keep only ids that actually exist on this wheel.
function filterExisting(wheel, ids) {
  const present = new Set(wheel.pockets.map((p) => p.id));
  return ids.filter((id) => present.has(id));
}

// Main entry point.
// betType: see catalog below. options: { unit, stake, numbers, payout, center,
//   each, name }. Returns a normalised bet object.
export function getBetDefinition(betType, wheel, options = {}) {
  const unit = numberOr(options.unit, 1);
  let placements = [];
  let name = options.name || '';
  let evenMoneyApplicable = false;

  if (['straight', 'split', 'street', 'corner', 'sixline', 'custom', 'sector'].includes(betType)) {
    const numbers = filterExisting(wheel, (options.numbers || []).map(String));
    let payout = options.payout;
    if (payout == null) payout = payoutForCount(numbers.length);
    if (payout == null) payout = 0;
    const stake = numberOr(options.stake, unit);
    placements = [{ numbers, payout: Number(payout), stake, evenMoney: false }];
    name = name || `${capitalize(betType)} (${numbers.join(', ') || '—'})`;
  } else if (betType === 'basket') {
    // American first five: 0, 00, 1, 2, 3 at 6 to 1.
    const numbers = filterExisting(wheel, ['0', '00', '1', '2', '3']);
    const stake = numberOr(options.stake, unit);
    placements = [{ numbers, payout: 6, stake, evenMoney: false }];
    name = name || 'Basket / First Five';
  } else if (OUTSIDE_LABELS[betType]) {
    const numbers = filterExisting(wheel, outsideNumbers(wheel, betType));
    const isEven = EVEN_MONEY.has(betType);
    const payout = options.payout != null ? Number(options.payout) : (isEven ? 1 : 2);
    const stake = numberOr(options.stake, unit);
    placements = [{ numbers, payout, stake, evenMoney: isEven }];
    evenMoneyApplicable = isEven;
    name = name || OUTSIDE_LABELS[betType];
  } else if (RACETRACK_SECTORS[betType]) {
    const sector = RACETRACK_SECTORS[betType];
    placements = sector.placements.map((pl) => ({
      numbers: filterExisting(wheel, pl.numbers),
      payout: payoutForCount(pl.numbers.length),
      stake: pl.chips * unit,
      evenMoney: false,
    })).filter((pl) => pl.numbers.length > 0);
    name = name || sector.name;
  } else if (betType === 'neighbours') {
    const center = String(options.center != null ? options.center : '0');
    const each = numberOr(options.each, 2);
    const numbers = filterExisting(wheel, neighboursOf(wheel, center, each));
    // Traditionally placed as straight-ups on every covered number.
    placements = numbers.map((id) => ({ numbers: [id], payout: 35, stake: unit, evenMoney: false }));
    name = name || `Neighbours of ${center} (±${each})`;
  } else {
    throw new Error(`Unknown bet type: ${betType}`);
  }

  const covered = new Set();
  placements.forEach((pl) => pl.numbers.forEach((n) => covered.add(n)));
  const totalStake = placements.reduce((s, pl) => s + pl.stake, 0);

  return {
    type: betType,
    name,
    unit,
    placements,
    coveredPockets: covered,
    coveredCount: covered.size,
    totalStake,
    evenMoneyApplicable,
  };
}

export function getCoveredPockets(bet) {
  return Array.from(bet.coveredPockets);
}

// The catalog of bets available for a given wheel (drives the UI).
export function listBetCatalog(wheel) {
  const groups = [
    {
      group: 'Inside',
      bets: [
        { type: 'straight', label: 'Straight up (1 #)' },
        { type: 'split', label: 'Split (2 #)' },
        { type: 'street', label: 'Street (3 #)' },
        { type: 'corner', label: 'Corner (4 #)' },
        { type: 'sixline', label: 'Six line (6 #)' },
      ],
    },
    {
      group: 'Outside',
      bets: [
        { type: 'red', label: 'Red' },
        { type: 'black', label: 'Black' },
        { type: 'odd', label: 'Odd' },
        { type: 'even', label: 'Even' },
        { type: 'low', label: 'Low (1–18)' },
        { type: 'high', label: 'High (19–36)' },
        { type: 'dozen1', label: '1st Dozen' },
        { type: 'dozen2', label: '2nd Dozen' },
        { type: 'dozen3', label: '3rd Dozen' },
        { type: 'column1', label: 'Column 1' },
        { type: 'column2', label: 'Column 2' },
        { type: 'column3', label: 'Column 3' },
      ],
    },
  ];

  if (wheel.basket) {
    groups[0].bets.push({ type: 'basket', label: 'Basket / First Five (5 #)' });
  }

  if (wheel.racetrack) {
    groups.push({
      group: 'Called / Racetrack',
      bets: [
        { type: 'voisins', label: 'Voisins du Zéro' },
        { type: 'tiers', label: 'Tiers du Cylindre' },
        { type: 'orphelins', label: 'Orphelins' },
        { type: 'jeuzero', label: 'Jeu Zéro' },
        { type: 'neighbours', label: 'Neighbours of a number' },
      ],
    });
  }

  groups.push({
    group: 'Custom',
    bets: [
      { type: 'custom', label: 'Custom number set' },
      { type: 'sector', label: 'Custom sector (numbers)' },
    ],
  });

  return groups;
}

function numberOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
