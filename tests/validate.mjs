// Validation suite for the Roulette Odds Lab math engine.
// Run with:  node tests/validate.mjs   (package.json sets "type":"module")

import { getStandardWheel, createWheel, getPocketCount } from '../js/wheels.js';
import { getBetDefinition } from '../js/bets.js';
import {
  calculateSingleSpinEV, calculateRepeatedBetDistribution, DEFAULT_RULES,
  enPrisonNetFactor,
} from '../js/formulas.js';
import { simulateSessions } from '../js/simulation.js';
import { gamblerRuinEvenMoney, riskOfRuin, unitsFromOutcomes } from '../js/markov.js';
import { parseSpinHistory, analyzeSpinHistory, chiSquareTest } from '../js/biasAnalyzer.js';

let pass = 0, fail = 0;
const fails = [];

function approx(name, got, want, tol = 1e-4) {
  const ok = Math.abs(got - want) <= tol;
  log(name, ok, `got ${fmt(got)}, want ${fmt(want)} (±${tol})`);
}
function assert(name, cond, detail = '') {
  log(name, !!cond, detail);
}
function log(name, ok, detail) {
  if (ok) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; fails.push(name); console.log(`  FAIL  ${name} — ${detail}`); }
}
function fmt(x) { return Number.isFinite(x) ? x.toFixed(6) : String(x); }

function section(t) { console.log(`\n# ${t}`); }

const rules = { ...DEFAULT_RULES };

// ---------------------------------------------------------------------------
section('Standard house edges');

{
  const w = getStandardWheel('european');
  const bet = getBetDefinition('straight', w, { unit: 1, numbers: ['7'] });
  const r = calculateSingleSpinEV(bet, w, rules);
  approx('European straight-up house edge ≈ 2.70%', r.houseEdge, 1 / 37);
  approx('European straight-up RTP = 1 − edge', r.rtp, 1 - 1 / 37);
  assert('European straight-up is two-outcome', r.twoOutcome);
  approx('European straight-up win prob = 1/37', r.pWin, 1 / 37);
}
{
  const w = getStandardWheel('american');
  const bet = getBetDefinition('straight', w, { unit: 1, numbers: ['7'] });
  const r = calculateSingleSpinEV(bet, w, rules);
  approx('American straight-up house edge ≈ 5.26%', r.houseEdge, 2 / 38);
}
{
  const w = getStandardWheel('european');
  const bet = getBetDefinition('red', w, { unit: 1 });
  const r = calculateSingleSpinEV(bet, w, rules);
  approx('European red house edge ≈ 2.70%', r.houseEdge, 1 / 37);
  approx('European red win prob = 18/37', r.pWin, 18 / 37);
  approx('European red loss prob = 19/37', r.pLose, 19 / 37);
}
{
  const w = getStandardWheel('american');
  const bet = getBetDefinition('red', w, { unit: 1 });
  const r = calculateSingleSpinEV(bet, w, rules);
  approx('American red house edge ≈ 5.26%', r.houseEdge, 2 / 38);
}

// ---------------------------------------------------------------------------
section('French rules (La Partage / En Prison)');

{
  const w = getStandardWheel('french');
  const bet = getBetDefinition('red', w, { unit: 1 });
  const r = calculateSingleSpinEV(bet, w, { ...rules, evenMoneyRule: 'partage' });
  approx('La Partage red house edge ≈ 1.35%', r.houseEdge, 1 / 74);
  assert('La Partage edge < plain European edge', r.houseEdge < 1 / 37 - 1e-6, `${r.houseEdge}`);
  assert('La Partage reports half-loss probability', Math.abs(r.pHalfLoss - 1 / 37) < 1e-9);
}
{
  const w = getStandardWheel('european');
  const bet = getBetDefinition('red', w, { unit: 1 });
  const r = calculateSingleSpinEV(bet, w, { ...rules, evenMoneyRule: 'enprison', enPrisonDepth: 1 });
  approx('En Prison (single) red house edge ≈ 1.388%', r.houseEdge, 19 / 1369);
  assert('En Prison edge < plain European edge', r.houseEdge < 1 / 37 - 1e-6);
  const fInf = enPrisonNetFactor(18 / 37, 18 / 37, 1 / 37, Infinity);
  approx('En Prison infinite factor = -0.5', fInf, -0.5);
}

// ---------------------------------------------------------------------------
section('Bad bets: basket & triple zero');

{
  const w = getStandardWheel('american');
  const bet = getBetDefinition('basket', w, { unit: 1 });
  const r = calculateSingleSpinEV(bet, w, rules);
  approx('American basket house edge ≈ 7.89%', r.houseEdge, 3 / 38);
  assert('Basket worse than standard American (5.26%)', r.houseEdge > 2 / 38 + 1e-6);
  assert('Basket covers 5 numbers', r.coveredCount === 5, `covered ${r.coveredCount}`);
}
{
  const w = getStandardWheel('tripleZero');
  assert('Triple-zero has 39 pockets', getPocketCount(w) === 39);
  const bet = getBetDefinition('straight', w, { unit: 1, numbers: ['7'] });
  const r = calculateSingleSpinEV(bet, w, rules);
  approx('Triple-zero straight house edge ≈ 7.69%', r.houseEdge, 3 / 39);
  const am = getBetDefinition('straight', getStandardWheel('american'), { unit: 1, numbers: ['7'] });
  const amR = calculateSingleSpinEV(am, getStandardWheel('american'), rules);
  assert('Triple-zero worse than double-zero', r.houseEdge > amR.houseEdge + 1e-6);
}

// ---------------------------------------------------------------------------
section('Called bets decompose to European edge');

for (const [type, count] of [['voisins', 17], ['tiers', 12], ['orphelins', 8], ['jeuzero', 7]]) {
  const w = getStandardWheel('european');
  const bet = getBetDefinition(type, w, { unit: 1 });
  const r = calculateSingleSpinEV(bet, w, rules);
  assert(`${type} covers ${count} numbers`, r.coveredCount === count, `covered ${r.coveredCount}`);
  approx(`${type} house edge ≈ 2.70%`, r.houseEdge, 1 / 37, 1e-6);
}

// ---------------------------------------------------------------------------
section('Variance & repeated-spin distribution');

{
  const w = getStandardWheel('european');
  const bet = getBetDefinition('red', w, { unit: 1 });
  const r = calculateSingleSpinEV(bet, w, rules);
  approx('European red variance ≈ 1 − (1/37)²', r.variance, 1 - (1 / 37) ** 2, 1e-6);

  const dist = calculateRepeatedBetDistribution(bet, w, rules, 100);
  assert('Repeated dist uses exact binomial', dist.method === 'binomial-exact');
  const sum = dist.distribution.reduce((s, d) => s + d.prob, 0);
  approx('Binomial pmf sums to 1', sum, 1, 1e-6);
  assert('P(profit) over 100 spins < 0.5 (negative drift)', dist.probProfit < 0.5, `${dist.probProfit}`);
  approx('Mean profit = N×EV', dist.meanProfit, 100 * r.ev, 1e-6);
}

// ---------------------------------------------------------------------------
section('Markov / gambler ruin');

{
  const p = 18 / 37;
  const cf = gamblerRuinEvenMoney(p, 10, 20);
  assert('Even-money ruin prob in (0,1)', cf.pRuin > 0 && cf.pRuin < 1, `${cf.pRuin}`);
  assert('Negative drift ⇒ ruin > 0.5 from midpoint', cf.pRuin > 0.5, `${cf.pRuin}`);
  approx('pRuin + pTarget = 1', cf.pRuin + cf.pTarget, 1, 1e-9);

  // General value-iteration must match closed form for even money.
  const vi = riskOfRuin({ pWin: p, winUnits: 1, loseUnits: 1, start: 10, target: 20 });
  approx('Value-iteration matches closed form (even money)', vi.pRuin, cf.pRuin, 1e-4);

  // Two-outcome unit extraction for a straight-up bet.
  const w = getStandardWheel('european');
  const bet = getBetDefinition('straight', w, { unit: 1, numbers: ['7'] });
  const single = calculateSingleSpinEV(bet, w, rules);
  const units = unitsFromOutcomes(single, 1);
  assert('Straight-up extracts +35 / -1 units', units && units.winUnits === 35 && units.loseUnits === 1, JSON.stringify(units));
}

// ---------------------------------------------------------------------------
section('Monte Carlo: Martingale behaviour');

{
  const w = getStandardWheel('european');
  const bet = getBetDefinition('red', w, { unit: 1 });
  const sim = simulateSessions({
    bet, wheel: w, rules,
    bankroll: 100, spinsPerSession: 60, sessions: 4000,
    tableMin: 1, tableMax: 100,
    progression: { type: 'martingale', baseUnit: 1 },
    seed: 12345,
  });
  assert('Martingale: mean profit is negative', sim.meanProfit < 0, `${sim.meanProfit}`);
  assert('Martingale: escalates above base bet', sim.maxBetUsed > 1, `${sim.maxBetUsed}`);
  assert('Martingale: many sessions end ahead', sim.probAhead > 0.4, `${sim.probAhead}`);
  assert('Martingale: tail risk present (ruin or large loss)', sim.probRuin + sim.probLargeLoss > 0, `ruin ${sim.probRuin}, largeLoss ${sim.probLargeLoss}`);

  // Flat betting sanity: mean profit ≈ N × per-spin EV.
  const flat = simulateSessions({
    bet, wheel: w, rules, bankroll: 100000, spinsPerSession: 200, sessions: 4000,
    tableMin: 1, tableMax: 1e9, progression: { type: 'flat', baseUnit: 1 }, seed: 999,
  });
  const single = calculateSingleSpinEV(bet, w, rules);
  approx('Flat mean profit ≈ 200 × EV (MC)', flat.meanProfit, 200 * single.ev, 0.6);
}

// ---------------------------------------------------------------------------
section('Spin-history parsing & bias warnings');

{
  const am = getStandardWheel('american');
  const parsedAm = parseSpinHistory('17, 4, 0, 32, 32, 8, 00, 14', am);
  assert('American parses 8 spins incl. 00', parsedAm.spins.length === 8, JSON.stringify(parsedAm));
  assert('American: no unrecognized tokens', parsedAm.unrecognized.length === 0);

  const eu = getStandardWheel('european');
  const parsedEu = parseSpinHistory('17, 4, 0, 00, 14', eu);
  assert('European flags 00 as unrecognized', parsedEu.unrecognized.includes('00'));

  const analysis = analyzeSpinHistory(parsedAm.spins, am);
  assert('Small sample triggers warning', analysis.warning.level === 'severe', analysis.warning.level);
  assert('Frequency rows cover all pockets', analysis.rows.length === 38);

  const chi = chiSquareTest([10, 10, 10], [10, 10, 10]);
  approx('Chi-square zero when observed = expected', chi.chiSq, 0, 1e-9);
  approx('Perfect fit p-value = 1', chi.p, 1, 1e-9);
}

// ---------------------------------------------------------------------------
section('Custom biased wheel');

{
  const w = createWheel({ numbersCount: 36, greenLabels: ['0'], weights: { '7': 5 } });
  const bet = getBetDefinition('straight', w, { unit: 1, numbers: ['7'] });
  const r = calculateSingleSpinEV(bet, w, rules);
  // Pocket 7 now has weight 5 of total (36 + 5*? ) -> base total weight = 41.
  // win prob = 5/41, payout 35 -> EV per unit = (5/41)*35 - (36/41) = (175-36)/41 = 139/41
  approx('Biased pocket raises win prob to 5/41', r.pWin, 5 / 41, 1e-9);
  assert('Biased straight-up flips to positive EV', r.ev > 0, `${r.ev}`);
}

// ---------------------------------------------------------------------------
console.log(`\n${'='.repeat(48)}`);
console.log(`RESULT: ${pass} passed, ${fail} failed`);
if (fail) { console.log(`Failed: ${fails.join(', ')}`); process.exit(1); }
else { console.log('All validation cases passed.'); }
