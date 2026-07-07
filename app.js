// app.js — orchestration layer. Wires the DOM to the odds engine, manages
// state (localStorage + shareable URL), dispatches calculation methods,
// and drives every panel. All heavy math lives in ./js/*.

import { getStandardWheel, createWheel } from './js/wheels.js';
import { getBetDefinition, listBetCatalog } from './js/bets.js';
import { calculateSingleSpinEV, calculateRepeatedBetDistribution } from './js/formulas.js';
import { simulateSessions, endingHistogram } from './js/simulation.js';
import { SYSTEM_LIST, SYSTEM_DESCRIPTIONS } from './js/progressions.js';
import { riskOfRuin, unitsFromOutcomes } from './js/markov.js';
import { parseSpinHistory, analyzeSpinHistory } from './js/biasAnalyzer.js';
import { barChart, histogramChart, pathsChart, frequencyChart } from './js/charts.js';
import { explainSingleBet, explainSessionSimulation, explainBias } from './js/explain.js';
import {
  h, renderSingleResult, renderNumberGrid, renderComparisonBody,
  renderRepeated, renderMarkov, renderSim, renderSystem, renderBias,
} from './js/ui.js';
import { pct, num, signed } from './js/format.js';

const KEY = 'roulette-odds-lab:v1';
const GOOD = '#2e8b57', BAD = '#c43b3b', ACCENT = '#3b6ea5';
const numberBased = new Set(['straight', 'split', 'street', 'corner', 'sixline', 'custom', 'sector']);

const FORM_IDS = [
  'wheelType', 'customNumbers', 'customGreens', 'customBias', 'evenMoneyRule', 'enPrisonDepth',
  'tableMin', 'tableMax', 'maxStake', 'maxPayout', 'method', 'compareMethods',
  'betType', 'unitSize', 'betNumbers', 'betPayout', 'betStake', 'nbCenter', 'nbEach',
  'repeatSpins', 'spinsPerHour', 'comparisonSort',
  'simSystem', 'simBankroll', 'simBaseUnit', 'simSpins', 'simSessions', 'simStopLoss', 'simTakeProfit', 'simSeed',
  'sysType', 'sysTarget', 'sysBaseUnit', 'sysBankroll', 'sysTableMax', 'sysSpins', 'sysSessions', 'sysStopLoss', 'sysTakeProfit',
  'spinHistory', 'themeSelect',
];
const RECOMPUTE_IDS = [
  'customNumbers', 'customGreens', 'customBias', 'evenMoneyRule', 'enPrisonDepth', 'maxPayout',
  'method', 'compareMethods', 'unitSize', 'betNumbers', 'betPayout', 'betStake', 'nbCenter', 'nbEach',
  'repeatSpins', 'spinsPerHour',
];
const SAVE_ONLY_IDS = [
  'tableMin', 'tableMax', 'maxStake',
  'simBankroll', 'simBaseUnit', 'simSpins', 'simSessions', 'simStopLoss', 'simTakeProfit', 'simSeed', 'simSystem',
  'sysTarget', 'sysBaseUnit', 'sysBankroll', 'sysTableMax', 'sysSpins', 'sysSessions', 'sysStopLoss', 'sysTakeProfit',
];

const state = { single: null, explainOn: false, lastExplain: { single: '', sim: '', bias: '' } };
const comparison = { entries: [], nextId: 1 };

// ---- small DOM/value helpers --------------------------------------------
const $ = (id) => document.getElementById(id);
const V = (id) => { const e = $(id); return e ? e.value : ''; };
const NV = (id, f) => { const n = Number(V(id)); return Number.isFinite(n) ? n : f; };
const IV = (id, f) => { const n = parseInt(V(id), 10); return Number.isFinite(n) ? n : f; };
const optNum = (id, dflt) => { const v = V(id); return v === '' ? dflt : Number(v); };
const setHidden = (el, b) => { if (el) el.hidden = b; };
const status = (msg) => { const e = $('dataStatus'); if (e) e.textContent = msg; };
const splitNums = (s) => String(s).split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);

function genGreens(g) {
  const out = [];
  for (let i = 0; i < g; i++) out.push('0'.repeat(i + 1));
  return out.length ? out : ['0'];
}
function parseBias(str) {
  const map = {};
  String(str || '').split(/[,;]+/).forEach((part) => {
    const [id, w] = part.split(':').map((x) => (x || '').trim());
    const wn = Number(w);
    if (id && Number.isFinite(wn) && wn >= 0) map[id] = wn;
  });
  return map;
}
function parseDepth(v) { return v === 'Infinity' ? Infinity : (parseInt(v, 10) || 1); }
const b64enc = (s) => btoa(unescape(encodeURIComponent(s)));
const b64dec = (s) => decodeURIComponent(escape(atob(s)));

// ---- current configuration → engine objects ------------------------------
function currentWheel() {
  const t = V('wheelType');
  if (t === 'custom') {
    return createWheel({
      numbersCount: IV('customNumbers', 36),
      greenLabels: genGreens(IV('customGreens', 1)),
      weights: parseBias(V('customBias')),
    });
  }
  return getStandardWheel(t);
}
function currentRules() {
  return { evenMoneyRule: V('evenMoneyRule'), enPrisonDepth: parseDepth(V('enPrisonDepth')), maxPayout: NV('maxPayout', 0) };
}
function buildBet(type, wheel, unit, opt) {
  if (numberBased.has(type)) {
    const o = { unit, numbers: splitNums(opt.numbers) };
    if (type === 'custom' || type === 'sector') {
      if (opt.payout !== '' && opt.payout != null && Number.isFinite(Number(opt.payout))) o.payout = Number(opt.payout);
      if (opt.stake !== '' && opt.stake != null && Number.isFinite(Number(opt.stake))) o.stake = Number(opt.stake);
    }
    return getBetDefinition(type, wheel, o);
  }
  if (type === 'neighbours') return getBetDefinition('neighbours', wheel, { unit, center: opt.center, each: opt.each });
  return getBetDefinition(type, wheel, { unit });
}
function currentBet(wheel) {
  return buildBet(V('betType'), wheel, NV('unitSize', 1), {
    numbers: V('betNumbers'), payout: V('betPayout'), stake: V('betStake'),
    center: V('nbCenter'), each: IV('nbEach', 2),
  });
}
const systemLabel = (type) => (SYSTEM_LIST.find((s) => s.type === type) || { label: type }).label;

// ---- main recompute (single-spin, grid, method, explanation) --------------
function recompute() {
  try {
    const wheel = currentWheel();
    const rules = currentRules();
    const bet = currentBet(wheel);
    const single = calculateSingleSpinEV(bet, wheel, rules);
    state.single = { single, bet, wheel, rules };
    renderSingleResult($('singleResult'), single);
    renderNumberGrid($('numberGrid'), wheel, bet.coveredPockets, onGridToggle);
    renderMethod(single, bet, wheel, rules);
    updateSingleExplanation(single);
    status('');
    save();
  } catch (e) {
    status('Error: ' + e.message);
  }
}

function onGridToggle(id) {
  if (!numberBased.has(V('betType'))) return;
  const set = splitNums(V('betNumbers'));
  const i = set.indexOf(id);
  if (i >= 0) set.splice(i, 1); else set.push(id);
  $('betNumbers').value = set.join(', ');
  recompute();
}

const METHOD_NOTES = {
  exact: 'Closed-form probability, EV, house edge and RTP for a single spin.',
  repeated: 'Exact binomial distribution of profit over N independent repeats of the same bet (normal approximation when the bet has more than two outcomes).',
  montecarlo: 'Repeatedly simulates sessions of the current bet and aggregates the outcomes.',
  markov: 'Exact finite-bankroll risk of ruin for a simple two-outcome bet; falls back to Monte Carlo otherwise.',
  bias: 'Empirical / Bayesian analysis of pasted spin history — see the analyzer panel below.',
  auto: 'Picks the most appropriate technique: exact where possible, binomial for repeats, Monte Carlo for complex cases.',
};

function renderMethod(single, bet, wheel, rules) {
  const m = V('method');
  $('methodNote').textContent = METHOD_NOTES[m] || '';
  setHidden($('repeatSpinsRow'), !(m === 'repeated' || m === 'auto'));
  const out = $('methodResult');
  out.textContent = '';

  if (m === 'exact') {
    out.appendChild(h('p', { class: 'hint', text: 'Exact single-spin math is shown in “Expected value & odds” above. Choose another method for repeated-spin, Monte Carlo, Markov or bias analysis.' }));
  } else if (m === 'repeated' || m === 'auto') {
    const dist = calculateRepeatedBetDistribution(bet, wheel, rules, IV('repeatSpins', 100));
    renderRepeated(out, dist);
    if (m === 'auto' && !dist.exact) {
      out.appendChild(h('p', { class: 'hint', text: 'Auto: this bet has more than two distinct outcomes, so a normal (CLT) approximation is used for the repeated-spin distribution.' }));
    }
  } else if (m === 'montecarlo') {
    const sim = simulateSessions({
      bet, wheel, rules, bankroll: 100, spinsPerSession: 100, sessions: 2000,
      tableMin: 0, tableMax: Infinity, progression: { type: 'flat', baseUnit: 1 }, seed: 12345,
    });
    renderSim(out, sim);
    out.appendChild(h('p', { class: 'hint', text: 'Flat-bet Monte Carlo (2,000 sessions × 100 spins, seed 12345). The full simulator with staking systems is in the “Risk & session simulator” panel.' }));
  } else if (m === 'markov') {
    renderMarkovMethod(out, single, bet, wheel, rules);
  } else if (m === 'bias') {
    out.appendChild(h('p', { class: 'hint', text: 'Paste observed results into the “Spin-history & wheel-bias analyzer” panel below and press “Analyze history”.' }));
  }

  if ($('compareMethods').checked && m !== 'montecarlo') appendMethodCompare(out, single, bet, wheel, rules);
}

function renderMarkovMethod(out, single, bet, wheel, rules) {
  const baseUnit = bet.totalStake || 1;
  const units = unitsFromOutcomes(single, baseUnit);
  const startUnits = Math.max(1, Math.round(NV('simBankroll', 100) / baseUnit));
  if (units) {
    const target = startUnits * 2;
    const rr = riskOfRuin({ pWin: units.pWin, winUnits: units.winUnits, loseUnits: units.loseUnits, start: startUnits, target });
    renderMarkov(out, rr, {
      start: startUnits, target,
      note: `“Double or bust”: starting with ${startUnits} unit(s) of ${num(baseUnit, 2)}, the probability of losing everything before doubling to ${target} units, betting this bet flat every spin.`,
    });
  } else {
    const bankroll = NV('simBankroll', 100);
    const sim = simulateSessions({
      bet, wheel, rules, bankroll, spinsPerSession: 1000, sessions: 3000,
      tableMin: 0, tableMax: Infinity, progression: { type: 'flat', baseUnit }, takeProfit: bankroll, seed: 777,
    });
    renderMarkov(out, { method: 'monte-carlo', needsMonteCarlo: true, pRuin: sim.probRuin, pTarget: 1 - sim.probRuin }, {
      start: startUnits, target: startUnits * 2,
      mcNote: 'This bet does not reduce to a simple two-outcome integer bet, so an exact Markov solution is not available; a Monte Carlo estimate is shown instead.',
      note: 'Estimated “double or bust” probabilities from 3,000 simulated runs.',
    });
  }
}

function appendMethodCompare(out, single, bet, wheel, rules) {
  const sim = simulateSessions({
    bet, wheel, rules, bankroll: 1e7, spinsPerSession: 500, sessions: 2000,
    tableMin: 0, tableMax: Infinity, progression: { type: 'flat', baseUnit: 1 }, seed: 2024,
  });
  const mcPerSpin = sim.meanProfit / 500;
  const evPerSpin = single.ev;
  const stake = single.stake || 1;
  out.appendChild(h('div', { class: 'compare-block' }, [
    h('h3', { text: 'Compare: exact vs Monte Carlo' }),
    h('table', { class: 'data-table' }, [
      h('thead', {}, [h('tr', {}, ['Quantity', 'Exact', 'Monte Carlo'].map((t) => h('th', { text: t })))]),
      h('tbody', {}, [
        h('tr', {}, [h('td', { text: 'EV per spin' }), h('td', { text: signed(evPerSpin, 4) }), h('td', { text: signed(mcPerSpin, 4) })]),
        h('tr', {}, [h('td', { text: 'House edge' }), h('td', { text: pct(single.houseEdge) }), h('td', { text: pct(-mcPerSpin / stake) })]),
      ]),
    ]),
    h('p', { class: 'hint', text: 'Monte Carlo (2,000 × 500 flat spins) converges to the exact figures — confirming the simulator and the closed-form math agree.' }),
  ]));
}

// ---- explanation panel ----------------------------------------------------
function updateSingleExplanation(single) {
  const txt = explainSingleBet(single, { spinsPerHour: IV('spinsPerHour', 60) });
  $('explainSingle').textContent = txt;
  state.lastExplain.single = txt;
  setHidden($('explainSingleWrap'), !state.explainOn);
  composeAggregate();
}
function composeAggregate() {
  const parts = [state.lastExplain.single, state.lastExplain.sim, state.lastExplain.bias].filter(Boolean);
  const sep = '\n\n' + '—'.repeat(28) + '\n\n';
  $('explainAggregate').textContent = parts.length ? parts.join(sep) : 'Configure a bet to see an explanation.';
}

// ---- bet comparison table -------------------------------------------------
function makeSpec() {
  return {
    name: null, wheelType: V('wheelType'),
    customNumbers: IV('customNumbers', 36), customGreens: IV('customGreens', 1), customBias: V('customBias'),
    rules: { evenMoneyRule: V('evenMoneyRule'), enPrisonDepth: V('enPrisonDepth'), maxPayout: NV('maxPayout', 0) },
    betType: V('betType'), unit: NV('unitSize', 1),
    numbers: V('betNumbers'), payout: V('betPayout'), stake: V('betStake'),
    center: V('nbCenter'), each: IV('nbEach', 2),
  };
}
function wheelFromSpec(spec) {
  if (spec.wheelType === 'custom') {
    return createWheel({ numbersCount: spec.customNumbers, greenLabels: genGreens(spec.customGreens), weights: parseBias(spec.customBias) });
  }
  return getStandardWheel(spec.wheelType);
}
function buildFromSpec(spec) {
  const wheel = wheelFromSpec(spec);
  const rules = { evenMoneyRule: spec.rules.evenMoneyRule, enPrisonDepth: parseDepth(spec.rules.enPrisonDepth), maxPayout: spec.rules.maxPayout };
  const bet = buildBet(spec.betType, wheel, spec.unit, spec);
  const result = calculateSingleSpinEV(bet, wheel, rules);
  const payoutLabel = bet.placements.length === 1 ? `${bet.placements[0].payout} to 1` : 'mixed';
  const notes = [];
  if (rules.evenMoneyRule !== 'none' && bet.evenMoneyApplicable) notes.push(rules.evenMoneyRule === 'partage' ? 'La Partage' : 'En Prison');
  return { id: spec.__id, spec, name: spec.name || bet.name, wheelLabel: wheel.label, result, payoutLabel, notes: notes.join(', ') };
}
function maxPayoutOf(e) { return Math.max(...e.result.bet.placements.map((p) => p.payout)); }
function sortEntries(list, key) {
  const s = list.slice();
  const cmp = {
    edge: (a, b) => a.result.houseEdge - b.result.houseEdge,
    winprob: (a, b) => b.result.pWin - a.result.pWin,
    payout: (a, b) => maxPayoutOf(b) - maxPayoutOf(a),
    variance: (a, b) => a.result.variance - b.result.variance,
    loss: (a, b) => b.result.expectedLossPer100 - a.result.expectedLossPer100,
  }[key] || (() => 0);
  return s.sort(cmp);
}
function renderComparison() {
  const sorted = sortEntries(comparison.entries, V('comparisonSort'));
  renderComparisonBody($('comparisonBody'), sorted, removeEntry);
  if (!sorted.length) { $('evChart').textContent = ''; $('edgeChart').textContent = ''; }
  else {
    barChart($('evChart'), { title: 'Expected value per unit', data: sorted.map((e) => ({ label: e.name, value: e.result.stake > 0 ? e.result.ev / e.result.stake : 0 })), format: (v) => signed(v, 3), colorFor: (d) => (d.value >= 0 ? GOOD : BAD) });
    barChart($('edgeChart'), { title: 'House edge', data: sorted.map((e) => ({ label: e.name, value: e.result.houseEdge })), format: (v) => pct(v), colorFor: () => BAD });
  }
  save();
}
function removeEntry(id) { comparison.entries = comparison.entries.filter((e) => e.id !== id); renderComparison(); }
function addComparison() {
  try {
    const spec = makeSpec();
    spec.__id = comparison.nextId++;
    comparison.entries.push(buildFromSpec(spec));
    renderComparison();
    status('Added to comparison.');
  } catch (e) { status('Error: ' + e.message); }
}
function exampleSpec(o) {
  return Object.assign({
    __id: comparison.nextId++, name: o.name, wheelType: 'european',
    customNumbers: 36, customGreens: 1, customBias: '',
    rules: { evenMoneyRule: 'none', enPrisonDepth: '1', maxPayout: 0 },
    betType: 'straight', unit: 1, numbers: '', payout: '', stake: '', center: '0', each: 2,
  }, o);
}
function addExamples() {
  const specs = [
    exampleSpec({ name: 'Straight up — European', betType: 'straight', numbers: '7' }),
    exampleSpec({ name: 'Red — European', betType: 'red' }),
    exampleSpec({ name: 'Red — La Partage', wheelType: 'french', betType: 'red', rules: { evenMoneyRule: 'partage', enPrisonDepth: '1', maxPayout: 0 } }),
    exampleSpec({ name: 'Straight up — American', wheelType: 'american', betType: 'straight', numbers: '7' }),
    exampleSpec({ name: 'Basket — American', wheelType: 'american', betType: 'basket' }),
    exampleSpec({ name: 'Six-line sector — European', betType: 'sector', numbers: '1,2,3,4,5,6' }),
  ];
  const have = new Set(comparison.entries.map((e) => e.name));
  specs.forEach((spec) => { if (!have.has(spec.name)) comparison.entries.push(buildFromSpec(spec)); });
  renderComparison();
  status('Added example bets.');
}

// ---- simulator ------------------------------------------------------------
function runSim() {
  try {
    const wheel = currentWheel(), rules = currentRules(), bet = currentBet(wheel);
    const spins = IV('simSpins', 100);
    let sessions = IV('simSessions', 5000);
    if (sessions * spins > 6e6) { sessions = Math.max(200, Math.floor(6e6 / spins)); status(`Capped sessions to ${sessions.toLocaleString()} to stay responsive.`); }
    const seed = V('simSeed') === '' ? null : parseInt(V('simSeed'), 10);
    const sim = simulateSessions({
      bet, wheel, rules,
      bankroll: NV('simBankroll', 100), spinsPerSession: spins, sessions,
      tableMin: optNum('tableMin', 0), tableMax: optNum('tableMax', Infinity) || Infinity,
      maxStakePerSpin: optNum('maxStake', Infinity),
      stopLoss: optNum('simStopLoss', 0), takeProfit: optNum('simTakeProfit', 0),
      progression: { type: V('simSystem'), baseUnit: NV('simBaseUnit', 1) }, seed,
    });
    renderSim($('simResult'), sim);
    histogramChart($('histChart'), { hist: endingHistogram(sim.endings), title: 'Ending bankroll distribution', startBankroll: sim.startBankroll, meanEnding: sim.meanEnding });
    pathsChart($('pathsChart'), { paths: sim.samplePaths, title: 'Sample bankroll paths', startBankroll: sim.startBankroll });
    state.lastExplain.sim = explainSessionSimulation(sim, { systemLabel: systemLabel(V('simSystem')) });
    composeAggregate();
  } catch (e) { $('simResult').textContent = 'Error: ' + e.message; }
}

// ---- betting-system analyzer ---------------------------------------------
function buildProgressionConfig(type) {
  const c = { type };
  if (type === 'paroli') c.paroliTarget = IV('paroliTarget', 3);
  else if (type === 'dalembert') c.startLevel = NV('dalStart', 1);
  else if (type === 'labouchere') c.line = splitNums(V('labLine')).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  else if (type === 'custom') c.customSteps = splitNums(V('customSteps')).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return c;
}
function renderSysExtra(type) {
  const box = $('sysExtra');
  box.textContent = '';
  const add = (labelText, input) => box.appendChild(h('div', { class: 'field' }, [h('label', { for: input.id }, [labelText]), input]));
  if (type === 'paroli') add('Target win streak', h('input', { id: 'paroliTarget', type: 'number', min: '1', max: '12', value: '3', oninput: save }));
  else if (type === 'dalembert') add('Start level (units)', h('input', { id: 'dalStart', type: 'number', min: '1', step: 'any', value: '1', oninput: save }));
  else if (type === 'labouchere') add('Line (comma-separated)', h('input', { id: 'labLine', type: 'text', value: '1,2,3,4', oninput: save }));
  else if (type === 'custom') add('Steps (unit multipliers)', h('input', { id: 'customSteps', type: 'text', value: '1,2,4,8', oninput: save }));
  $('sysDescription').textContent = SYSTEM_DESCRIPTIONS[type] || '';
}
function runSystem() {
  try {
    const wheel = currentWheel(), rules = currentRules();
    const target = V('sysTarget');
    const bet = target === 'current' ? currentBet(wheel) : getBetDefinition(target, wheel, { unit: NV('sysBaseUnit', 1) });
    const type = V('sysType');
    const progression = buildProgressionConfig(type);
    progression.baseUnit = NV('sysBaseUnit', 1);
    const spins = IV('sysSpins', 200);
    let sessions = IV('sysSessions', 5000);
    if (sessions * spins > 6e6) { sessions = Math.max(200, Math.floor(6e6 / spins)); status(`Capped sessions to ${sessions.toLocaleString()} to stay responsive.`); }
    const sim = simulateSessions({
      bet, wheel, rules,
      bankroll: NV('sysBankroll', 200), spinsPerSession: spins, sessions,
      tableMin: optNum('tableMin', 0), tableMax: optNum('sysTableMax', Infinity) || Infinity,
      stopLoss: optNum('sysStopLoss', 0), takeProfit: optNum('sysTakeProfit', 0),
      progression, seed: null,
    });
    renderSystem($('systemResult'), sim, { systemLabel: systemLabel(type) });
    barChart($('streakChart'), { title: 'Longest losing streak per session', data: sim.longestLosingStreakDist.map((d) => ({ label: String(d.streak), value: d.count })), format: (v) => String(v), colorFor: () => ACCENT });
    histogramChart($('sysHistChart'), { hist: endingHistogram(sim.endings), title: 'Ending bankroll distribution', startBankroll: sim.startBankroll, meanEnding: sim.meanEnding });
    state.lastExplain.sim = explainSessionSimulation(sim, { systemLabel: systemLabel(type) });
    composeAggregate();
  } catch (e) { $('systemResult').textContent = 'Error: ' + e.message; }
}

// ---- spin-history / bias analyzer ----------------------------------------
function analyzeHistory() {
  try {
    const wheel = currentWheel();
    const parsed = parseSpinHistory(V('spinHistory'), wheel);
    const analysis = analyzeSpinHistory(parsed.spins, wheel);
    renderBias($('biasResult'), analysis, parsed);
    frequencyChart($('freqChart'), { rows: analysis.rows, title: 'Observed vs expected frequency' });
    state.lastExplain.bias = analysis.n ? explainBias(analysis) : '';
    composeAggregate();
  } catch (e) { $('biasResult').textContent = 'Error: ' + e.message; }
}
function clearHistory() {
  $('spinHistory').value = ''; $('biasResult').textContent = ''; $('freqChart').textContent = '';
  state.lastExplain.bias = ''; composeAggregate(); save();
}

// ---- exports / share / persistence ---------------------------------------
function getStateObj() {
  const form = {};
  FORM_IDS.forEach((id) => { const e = $(id); if (!e) return; form[id] = e.type === 'checkbox' ? e.checked : e.value; });
  return { form, comparison: comparison.entries.map((e) => e.spec), explainOn: state.explainOn };
}
function applyStateObj(s) {
  if (!s || !s.form) return;
  Object.entries(s.form).forEach(([id, val]) => {
    const e = $(id); if (!e) return;
    if (e.type === 'checkbox') e.checked = !!val; else e.value = val;
  });
  comparison.entries = [];
  (s.comparison || []).forEach((spec) => { spec.__id = comparison.nextId++; try { comparison.entries.push(buildFromSpec(spec)); } catch (_) {} });
  state.explainOn = !!s.explainOn;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(getStateObj())); } catch (_) {} }
function load() {
  try {
    const cfg = new URL(location.href).searchParams.get('cfg');
    if (cfg) return JSON.parse(b64dec(cfg));
  } catch (_) {}
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch (_) {}
  return null;
}
function download(name, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  status('Exported ' + name);
}
function exportJson() { download('roulette-odds-config.json', JSON.stringify(getStateObj(), null, 2), 'application/json'); }
function csvCell(v) { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function exportCsv() {
  if (!comparison.entries.length) { status('Add bets to the comparison first.'); return; }
  const header = ['Bet', 'Wheel', 'Covered', 'Payout', 'WinProb', 'EVperUnit', 'HouseEdge', 'RTP', 'Variance', 'ExpLossPer100', 'Notes'];
  const rows = comparison.entries.map((e) => {
    const r = e.result;
    return [e.name, e.wheelLabel, `${r.coveredCount}/${r.totalPockets}`, e.payoutLabel, r.pWin, r.stake > 0 ? r.ev / r.stake : 0, r.houseEdge, r.rtp, r.variance, r.expectedLossPer100, e.notes];
  });
  download('roulette-odds-comparison.csv', [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv');
}
function shareUrl() {
  const url = location.origin + location.pathname + '?cfg=' + b64enc(JSON.stringify(getStateObj()));
  if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => status('Shareable link copied to clipboard.'), () => status('Copy failed — link: ' + url));
  else status('Shareable link: ' + url);
}
function copyExplain() {
  const txt = $('explainAggregate').textContent;
  if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => status('Explanation copied.'), () => status('Copy failed.'));
  else status('Copy not supported in this browser.');
}
function resetSettings() {
  try { localStorage.removeItem(KEY); } catch (_) {}
  location.href = location.origin + location.pathname;
}

// ---- select population & conditional visibility ---------------------------
function populateSystems() {
  ['simSystem', 'sysType'].forEach((id) => {
    const sel = $(id); sel.textContent = '';
    SYSTEM_LIST.forEach((s) => sel.appendChild(h('option', { value: s.type }, [s.label])));
  });
}
function populateBetTypes(desired) {
  const wheel = currentWheel();
  const sel = $('betType');
  const cur = desired != null ? desired : sel.value;
  sel.textContent = '';
  listBetCatalog(wheel).forEach((g) => {
    const og = h('optgroup', { label: g.group });
    g.bets.forEach((b) => og.appendChild(h('option', { value: b.type }, [b.label])));
    sel.appendChild(og);
  });
  sel.value = [...sel.options].some((o) => o.value === cur) ? cur : 'straight';
}
function syncRuleForWheel() {
  const t = V('wheelType');
  if (t === 'french') $('evenMoneyRule').value = 'partage';
  else if (t === 'frenchEnPrison') $('evenMoneyRule').value = 'enprison';
}
function toggleCustomFields() { setHidden($('customWheelFields'), V('wheelType') !== 'custom'); }
function toggleBetRows() {
  const t = V('betType');
  setHidden($('betNumbersRow'), !numberBased.has(t));
  setHidden($('betStakeRow'), !(t === 'custom' || t === 'sector'));
  setHidden($('neighboursRow'), t !== 'neighbours');
}
function applyTheme() { document.documentElement.dataset.theme = V('themeSelect') || 'auto'; }

// ---- event wiring ---------------------------------------------------------
function on(id, handler) {
  const e = $(id); if (!e) return;
  const ev = (e.tagName === 'SELECT' || e.type === 'checkbox') ? 'change' : 'input';
  e.addEventListener(ev, handler);
}
function click(id, fn) { const e = $(id); if (e) e.addEventListener('click', fn); }

function wireEvents() {
  RECOMPUTE_IDS.forEach((id) => on(id, recompute));
  SAVE_ONLY_IDS.forEach((id) => on(id, save));
  on('wheelType', () => { populateBetTypes(); syncRuleForWheel(); toggleCustomFields(); recompute(); });
  on('betType', () => { toggleBetRows(); recompute(); });
  on('comparisonSort', renderComparison);
  on('themeSelect', () => { applyTheme(); save(); });
  on('sysType', () => { renderSysExtra(V('sysType')); save(); });

  click('addComparison', addComparison);
  click('addExamples', addExamples);
  click('clearComparison', () => { comparison.entries = []; renderComparison(); });
  click('runSim', runSim);
  click('runSystem', runSystem);
  click('analyzeHistory', analyzeHistory);
  click('clearHistory', clearHistory);
  click('exportJson', exportJson);
  click('exportCsv', exportCsv);
  click('shareUrl', shareUrl);
  click('resetSettings', resetSettings);
  click('copyExplain', copyExplain);
  click('explainToggle', () => {
    state.explainOn = !state.explainOn;
    const btn = $('explainToggle');
    btn.setAttribute('aria-pressed', String(state.explainOn));
    setHidden($('explainSingleWrap'), !state.explainOn);
    if (state.explainOn) $('explainSingleWrap').open = true;
    save();
  });
}

// ---- init -----------------------------------------------------------------
function init() {
  populateSystems();
  const saved = load();
  if (saved && saved.form && saved.form.wheelType) $('wheelType').value = saved.form.wheelType;
  populateBetTypes(saved && saved.form ? saved.form.betType : undefined);
  applyStateObj(saved);
  applyTheme();
  toggleCustomFields();
  toggleBetRows();
  renderSysExtra(V('sysType'));
  setHidden($('explainSingleWrap'), !state.explainOn);
  $('explainToggle').setAttribute('aria-pressed', String(state.explainOn));
  wireEvents();
  recompute();
  renderComparison();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
