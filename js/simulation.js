// simulation.js — Monte Carlo session simulation. Samples spins from the
// (possibly biased) wheel, applies a staking system with table/bankroll
// constraints, and aggregates session outcomes.

import { getTotalWeight } from './wheels.js';
import { profitVector } from './formulas.js';
import { createProgression } from './progressions.js';
import { mulberry32, quantile, mean } from './mathutil.js';

// Precompute, for one currency unit of total stake, the net profit per pocket,
// plus a cumulative-weight table for fast sampling.
function buildSampler(bet, wheel, rules) {
  const profits = profitVector(bet, wheel, rules);
  const total = getTotalWeight(wheel);
  const unitProfit = wheel.pockets.map((p) => ({
    id: p.id,
    cum: 0,
    unit: bet.totalStake > 0 ? profits.get(p.id) / bet.totalStake : 0,
  }));
  let acc = 0;
  wheel.pockets.forEach((p, i) => { acc += p.weight; unitProfit[i].cum = acc; });
  return { unitProfit, total };
}

function sampleIndex(sampler, rng) {
  const r = rng() * sampler.total;
  const arr = sampler.unitProfit;
  // linear scan (pocket counts are tiny)
  for (let i = 0; i < arr.length; i++) {
    if (r < arr[i].cum) return i;
  }
  return arr.length - 1;
}

// config: see README. Returns aggregated statistics plus a few sample paths.
export function simulateSessions(config) {
  const {
    bet, wheel, rules,
    bankroll = 100,
    spinsPerSession = 100,
    sessions = 2000,
    tableMin = 0,
    tableMax = Infinity,
    maxStakePerSpin = Infinity,
    stopLoss = 0,      // stop if cumulative loss >= stopLoss (0 = disabled)
    takeProfit = 0,    // stop if cumulative profit >= takeProfit (0 = disabled)
    progression = { type: 'flat', baseUnit: 1 },
    seed = null,
  } = config;

  const baseUnit = Math.max(1e-9, Number(progression.baseUnit) || 1);
  const sampler = buildSampler(bet, wheel, rules);
  const rng = seed != null ? mulberry32(seed >>> 0) : Math.random;

  const N = Math.max(1, Math.round(sessions));
  const spins = Math.max(1, Math.round(spinsPerSession));
  const maxPathsStored = 8;
  const maxPathPoints = 400;

  const endings = new Array(N);
  const drawdowns = new Array(N);
  const losingStreaks = new Array(N);
  const maxBetsUsed = new Array(N);
  const avgBets = new Array(N);
  let ruinCount = 0;
  let tableMaxHits = 0;
  let bankrollLimitedSessions = 0;
  const samplePaths = [];

  for (let s = 0; s < N; s++) {
    const prog = createProgression(progression.type, progression);
    let bank = bankroll;
    let peak = bankroll;
    let maxDraw = 0;
    let curLoseStreak = 0;
    let maxLoseStreak = 0;
    let maxBet = 0;
    let betSum = 0;
    let betCount = 0;
    let hitTableMaxThisSession = false;
    let bankrollLimitedThisSession = false;
    let ruined = false;

    const storePath = s < maxPathsStored;
    const path = storePath ? [bank] : null;
    const pathStride = Math.max(1, Math.ceil(spins / maxPathPoints));

    for (let i = 0; i < spins; i++) {
      // Desired stake from the system.
      let stake = prog.nextStakeUnits() * baseUnit;
      if (stake > tableMax) { stake = tableMax; hitTableMaxThisSession = true; }
      if (stake > maxStakePerSpin) stake = maxStakePerSpin;

      // Bankroll / table-minimum constraints.
      if (bank < Math.max(tableMin, baseUnit) || bank <= 0) { ruined = true; break; }
      if (stake < tableMin) stake = Math.min(tableMin, bank);
      if (stake > bank) { stake = bank; bankrollLimitedThisSession = true; }

      const idx = sampleIndex(sampler, rng);
      const profit = sampler.unitProfit[idx].unit * stake;
      bank += profit;

      maxBet = Math.max(maxBet, stake);
      betSum += stake;
      betCount += 1;

      const won = profit > 1e-9;
      if (won) { curLoseStreak = 0; }
      else { curLoseStreak += 1; maxLoseStreak = Math.max(maxLoseStreak, curLoseStreak); }
      prog.update(won);

      if (bank > peak) peak = bank;
      maxDraw = Math.max(maxDraw, peak - bank);

      if (storePath && (i % pathStride === 0 || i === spins - 1)) path.push(bank);

      // Stop conditions.
      if (takeProfit > 0 && bank - bankroll >= takeProfit) break;
      if (stopLoss > 0 && bankroll - bank >= stopLoss) break;
      if (bank <= 0) { ruined = true; break; }
    }

    if (bank <= 0 || bank < Math.max(tableMin, baseUnit)) ruined = true;

    endings[s] = bank;
    drawdowns[s] = maxDraw;
    losingStreaks[s] = maxLoseStreak;
    maxBetsUsed[s] = maxBet;
    avgBets[s] = betCount ? betSum / betCount : 0;
    if (ruined) ruinCount += 1;
    if (hitTableMaxThisSession) tableMaxHits += 1;
    if (bankrollLimitedThisSession) bankrollLimitedSessions += 1;
    if (storePath) samplePaths.push(path);
  }

  const sorted = endings.slice().sort((a, b) => a - b);
  const profitThreshold = bankroll;
  const aheadCount = endings.filter((e) => e > profitThreshold + 1e-9).length;
  const behindCount = endings.filter((e) => e < profitThreshold - 1e-9).length;

  const smallGainCeiling = takeProfit > 0 ? takeProfit : 0.2 * bankroll;
  const largeLossFloor = stopLoss > 0 ? stopLoss : 0.5 * bankroll;
  const smallGain = endings.filter((e) => e > bankroll && e - bankroll <= smallGainCeiling).length / N;
  const largeLoss = endings.filter((e) => bankroll - e >= largeLossFloor).length / N;

  return {
    config: { ...config, baseUnit },
    sessions: N,
    spinsPerSession: spins,
    meanEnding: mean(endings),
    medianEnding: quantile(sorted, 0.5),
    startBankroll: bankroll,
    meanProfit: mean(endings) - bankroll,
    probAhead: aheadCount / N,
    probBehind: behindCount / N,
    probRuin: ruinCount / N,
    probHitTableMax: tableMaxHits / N,
    probBankrollLimited: bankrollLimitedSessions / N,
    probSmallGain: smallGain,
    probLargeLoss: largeLoss,
    smallGainCeiling,
    largeLossFloor,
    avgMaxDrawdown: mean(drawdowns),
    worstEnding: sorted[0],
    bestEnding: sorted[sorted.length - 1],
    percentiles: {
      0.05: quantile(sorted, 0.05),
      0.25: quantile(sorted, 0.25),
      0.5: quantile(sorted, 0.5),
      0.75: quantile(sorted, 0.75),
      0.95: quantile(sorted, 0.95),
    },
    avgLongestLosingStreak: mean(losingStreaks),
    maxLongestLosingStreak: Math.max(...losingStreaks),
    longestLosingStreakDist: histogramCounts(losingStreaks),
    avgBetSize: mean(avgBets),
    maxBetUsed: Math.max(...maxBetsUsed),
    endings,
    samplePaths,
  };
}

function histogramCounts(values) {
  const map = new Map();
  values.forEach((v) => map.set(v, (map.get(v) || 0) + 1));
  return Array.from(map.entries())
    .map(([streak, count]) => ({ streak, count }))
    .sort((a, b) => a.streak - b.streak);
}

// Build an equal-width histogram of ending bankrolls for charting.
export function endingHistogram(endings, bins = 24) {
  if (!endings.length) return { bins: [], min: 0, max: 0 };
  let min = Math.min(...endings);
  let max = Math.max(...endings);
  if (min === max) { min -= 1; max += 1; }
  const width = (max - min) / bins;
  const counts = new Array(bins).fill(0);
  endings.forEach((e) => {
    let b = Math.floor((e - min) / width);
    if (b < 0) b = 0;
    if (b >= bins) b = bins - 1;
    counts[b] += 1;
  });
  return {
    min, max, width,
    bins: counts.map((c, i) => ({
      x0: min + i * width,
      x1: min + (i + 1) * width,
      count: c,
    })),
  };
}

// Thin wrappers required by the spec.
export function simulateBettingSystem(systemConfig) {
  return simulateSessions(systemConfig);
}
export function runMartingale(config) {
  return simulateSessions({ ...config, progression: { ...config.progression, type: 'martingale' } });
}
export function runParoli(config) {
  return simulateSessions({ ...config, progression: { ...config.progression, type: 'paroli' } });
}
export function runDAlembert(config) {
  return simulateSessions({ ...config, progression: { ...config.progression, type: 'dalembert' } });
}
export function runFibonacci(config) {
  return simulateSessions({ ...config, progression: { ...config.progression, type: 'fibonacci' } });
}
export function runLabouchere(config) {
  return simulateSessions({ ...config, progression: { ...config.progression, type: 'labouchere' } });
}
