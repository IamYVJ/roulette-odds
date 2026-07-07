// formulas.js — exact single-spin math and exact repeated-spin distribution.
// Everything is derived from a per-pocket net-profit vector, so biased wheels,
// La Partage, En Prison and multi-placement portfolios are all handled here.

import { getTotalWeight } from './wheels.js';
import { binomialPmf, normalCdf, normalQuantile, logChoose } from './mathutil.js';

const EPS = 1e-9;

// Default rule set. The UI overrides individual fields.
export const DEFAULT_RULES = {
  evenMoneyRule: 'none',   // 'none' | 'partage' | 'enprison'
  enPrisonDepth: 1,        // 1 = single imprisonment; Infinity = re-imprison forever
  maxPayout: 0,            // 0 = no cap; otherwise caps net win per spin
};

// Expected net value (as a fraction of stake) of an imprisoned even-money
// stake under En Prison, given the bet's own win/lose/green probabilities.
export function enPrisonNetFactor(winProb, loseNonGreenProb, greenProb, depth) {
  if (!Number.isFinite(depth)) {
    // Infinite imprisonment: solve f = -loseNonGreen + green*f.
    const denom = winProb + loseNonGreenProb;
    return denom > 0 ? -loseNonGreenProb / denom : -1;
  }
  let f = -1; // depth 0 -> forced loss
  for (let d = 1; d <= depth; d++) {
    f = winProb * 0 + loseNonGreenProb * -1 + greenProb * f;
  }
  return f;
}

// Map of pocketId -> net profit if that pocket hits (for the whole bet).
export function profitVector(bet, wheel, rules = DEFAULT_RULES) {
  const total = getTotalWeight(wheel);
  const map = new Map();
  wheel.pockets.forEach((p) => map.set(p.id, 0));

  bet.placements.forEach((pl) => {
    const covers = new Set(pl.numbers);
    let prisonFactor = null;
    if (pl.evenMoney && rules.evenMoneyRule === 'enprison') {
      let w = 0, lng = 0, g = 0;
      wheel.pockets.forEach((p) => {
        const prob = p.weight / total;
        if (covers.has(p.id)) w += prob;
        else if (p.green) g += prob;
        else lng += prob;
      });
      prisonFactor = enPrisonNetFactor(w, lng, g, rules.enPrisonDepth);
    }
    wheel.pockets.forEach((p) => {
      let contrib;
      if (covers.has(p.id)) {
        contrib = pl.stake * pl.payout;
      } else if (p.green && pl.evenMoney && rules.evenMoneyRule === 'partage') {
        contrib = -0.5 * pl.stake;
      } else if (p.green && pl.evenMoney && rules.evenMoneyRule === 'enprison') {
        contrib = pl.stake * prisonFactor;
      } else {
        contrib = -pl.stake;
      }
      map.set(p.id, map.get(p.id) + contrib);
    });
  });

  // Optional table payout cap on net win per spin.
  if (rules.maxPayout && rules.maxPayout > 0) {
    map.forEach((v, id) => {
      if (v > rules.maxPayout) map.set(id, rules.maxPayout);
    });
  }
  return map;
}

function categoryOf(pocket, profit, bet, rules) {
  if (profit > EPS) return 'win';
  if (Math.abs(profit) <= EPS) return 'push';
  if (pocket.green && bet.evenMoneyApplicable) {
    if (rules.evenMoneyRule === 'partage') return 'halfloss';
    if (rules.evenMoneyRule === 'enprison') return 'prison';
  }
  return 'loss';
}

export function calculateHouseEdge(ev, stake) {
  return stake > 0 ? -ev / stake : 0;
}

export function calculateRTP(ev, stake) {
  return stake > 0 ? 1 + ev / stake : 0;
}

// Full single-spin analysis.
export function calculateSingleSpinEV(bet, wheel, rules = DEFAULT_RULES) {
  const total = getTotalWeight(wheel);
  const profits = profitVector(bet, wheel, rules);

  let ev = 0;
  const cat = { win: 0, loss: 0, push: 0, halfloss: 0, prison: 0 };
  let winningPockets = 0;
  // Distinct outcome buckets (profit -> probability) for repeated-spin logic.
  const distinct = new Map();

  wheel.pockets.forEach((p) => {
    const prob = p.weight / total;
    const profit = profits.get(p.id);
    ev += prob * profit;
    const c = categoryOf(p, profit, bet, rules);
    cat[c] += prob;
    if (c === 'win') winningPockets += 1;
    const key = round(profit, 9);
    distinct.set(key, (distinct.get(key) || 0) + prob);
  });

  let variance = 0;
  wheel.pockets.forEach((p) => {
    const prob = p.weight / total;
    const profit = profits.get(p.id);
    variance += prob * (profit - ev) ** 2;
  });

  const stake = bet.totalStake;
  const outcomes = Array.from(distinct.entries())
    .map(([profit, prob]) => ({ profit, prob }))
    .sort((a, b) => a.profit - b.profit);

  return {
    bet,
    wheel,
    rules,
    ev,
    stake,
    houseEdge: calculateHouseEdge(ev, stake),
    rtp: calculateRTP(ev, stake),
    variance,
    sd: Math.sqrt(variance),
    pWin: cat.win,
    pLose: cat.loss,
    pPush: cat.push,
    pHalfLoss: cat.halfloss,
    pPrison: cat.prison,
    winningPockets,
    totalPockets: wheel.pockets.length,
    coveredCount: bet.coveredCount,
    profits,
    outcomes,
    expectedLossPer100: -ev * 100,
    twoOutcome: outcomes.length === 2,
  };
}

export function calculateVariance(bet, wheel, rules = DEFAULT_RULES) {
  return calculateSingleSpinEV(bet, wheel, rules).variance;
}

// Exact repeated-spin distribution for the *same* independent bet over N spins.
// Uses the binomial distribution when the bet has exactly two outcomes
// (one win profit, one loss); otherwise falls back to a normal approximation
// of the aggregate profit (CLT), which is clearly flagged in the result.
export function calculateRepeatedBetDistribution(bet, wheel, rules, spins) {
  const single = calculateSingleSpinEV(bet, wheel, rules);
  const N = Math.max(1, Math.round(spins));
  const meanProfit = single.ev * N;
  const varProfit = single.variance * N;
  const sd = Math.sqrt(varProfit);

  const result = {
    spins: N,
    single,
    meanProfit,
    varProfit,
    sd,
    expectedLoss: meanProfit < 0 ? -meanProfit : 0,
    expectedLossPer100: -single.ev * 100,
  };

  if (single.twoOutcome && N <= 20000) {
    // Exact binomial. Identify the win outcome and its probability.
    const winOutcome = single.outcomes.find((o) => o.profit > 0) || single.outcomes[1];
    const loseOutcome = single.outcomes.find((o) => o.profit <= 0) || single.outcomes[0];
    const a = winOutcome.profit;     // profit per win (>0)
    const b = loseOutcome.profit;    // profit per loss (<=0, negative)
    const p = winOutcome.prob;

    // Profit for k wins = k*a + (N-k)*b.
    const profitForK = (k) => k * a + (N - k) * b;
    // Smallest k making profit strictly positive.
    let kProfit = Infinity;
    if (a - b > 0) kProfit = Math.floor((-N * b) / (a - b)) + 1;

    let probProfit = 0;
    let probBreakEvenOrBetter = 0;
    const dist = [];
    for (let k = 0; k <= N; k++) {
      const pk = binomialPmf(N, k, p);
      const profit = profitForK(k);
      if (profit > EPS) probProfit += pk;
      if (profit >= -EPS) probBreakEvenOrBetter += pk;
      dist.push({ k, prob: pk, profit });
    }

    result.method = 'binomial-exact';
    result.exact = true;
    result.winProfit = a;
    result.lossProfit = b;
    result.pWin = p;
    result.probProfit = probProfit;
    result.probBreakEvenOrBetter = probBreakEvenOrBetter;
    result.kThresholdForProfit = Number.isFinite(kProfit) ? kProfit : null;
    result.distribution = dist;
    result.probExactlyKWins = (k) => binomialPmf(N, k, p);
    result.probAtLeastKWins = (k) => {
      let s = 0;
      for (let i = Math.max(0, Math.ceil(k)); i <= N; i++) s += binomialPmf(N, i, p);
      return s;
    };
    // Percentiles from the exact distribution.
    result.percentiles = percentilesFromDist(dist, [0.05, 0.25, 0.5, 0.75, 0.95]);
  } else {
    // Normal approximation of aggregate profit.
    result.method = 'normal-approx';
    result.exact = false;
    result.probProfit = sd > 0 ? 1 - normalCdf(0, meanProfit, sd) : (meanProfit > 0 ? 1 : 0);
    result.percentiles = {};
    [0.05, 0.25, 0.5, 0.75, 0.95].forEach((q) => {
      result.percentiles[q] = meanProfit + normalQuantile(q) * sd;
    });
  }
  return result;
}

function percentilesFromDist(dist, qs) {
  // dist sorted by k; cumulative over profit order.
  const byProfit = dist.slice().sort((a, b) => a.profit - b.profit);
  const out = {};
  let cum = 0;
  const targets = qs.map((q) => ({ q, hit: null }));
  for (const row of byProfit) {
    cum += row.prob;
    for (const t of targets) {
      if (t.hit === null && cum >= t.q) t.hit = row.profit;
    }
  }
  targets.forEach((t) => { out[t.q] = t.hit == null ? byProfit[byProfit.length - 1].profit : t.hit; });
  return out;
}

// Probability of exactly k / at least k wins for an arbitrary single-bet win
// probability over N spins (exposed for the explanation panel and tests).
export function binomialExactlyK(N, k, p) {
  return binomialPmf(N, k, p);
}

export function binomialAtLeastK(N, k, p) {
  let s = 0;
  for (let i = Math.max(0, Math.ceil(k)); i <= N; i++) s += binomialPmf(N, i, p);
  return s;
}

export function logChooseExport(n, k) {
  return logChoose(n, k);
}

function round(v, digits) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
