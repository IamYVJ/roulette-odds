// biasAnalyzer.js — exploratory empirical-frequency analysis of pasted spin
// history. Computes observed vs expected frequencies, a chi-square goodness-of-
// fit test, and a Bayesian (Dirichlet) posterior. Everything here is
// EXPLORATORY: small samples cannot establish a biased wheel.

import { getTotalWeight } from './wheels.js';
import { chiSquarePValue } from './mathutil.js';

// Parse free-form spin history into pocket ids that exist on the wheel.
// Accepts 0, 00, 000, 1..N and any custom pocket label, separated by commas,
// spaces, semicolons or newlines.
export function parseSpinHistory(text, wheel) {
  const valid = new Set(wheel.pockets.map((p) => p.id));
  const labelToId = new Map(wheel.pockets.map((p) => [p.label.toLowerCase(), p.id]));
  const tokens = String(text || '')
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  const spins = [];
  const unrecognized = [];
  tokens.forEach((tok) => {
    const lower = tok.toLowerCase();
    if (valid.has(tok)) spins.push(tok);
    else if (labelToId.has(lower)) spins.push(labelToId.get(lower));
    else unrecognized.push(tok);
  });
  return { spins, unrecognized, tokenCount: tokens.length };
}

export function chiSquareTest(observed, expected) {
  let chiSq = 0;
  let minExpected = Infinity;
  for (let i = 0; i < observed.length; i++) {
    const e = expected[i];
    minExpected = Math.min(minExpected, e);
    if (e > 0) chiSq += (observed[i] - e) ** 2 / e;
  }
  const df = observed.length - 1;
  const p = chiSquarePValue(chiSq, df);
  return { chiSq, df, p, minExpected };
}

// Group membership for the standard side bets, derived from the wheel.
function categoryProb(wheel, predicate) {
  const total = getTotalWeight(wheel);
  let w = 0;
  wheel.pockets.forEach((p) => { if (predicate(p)) w += p.weight; });
  return w / total;
}

function countWhere(spins, wheel, predicate) {
  const byId = new Map(wheel.pockets.map((p) => [p.id, p]));
  let c = 0;
  spins.forEach((id) => { const p = byId.get(id); if (p && predicate(p)) c += 1; });
  return c;
}

export function analyzeSpinHistory(spins, wheel) {
  const total = getTotalWeight(wheel);
  const n = spins.length;
  const counts = new Map(wheel.pockets.map((p) => [p.id, 0]));
  spins.forEach((id) => { if (counts.has(id)) counts.set(id, counts.get(id) + 1); });

  const rows = wheel.pockets.map((p) => {
    const observed = counts.get(p.id);
    const prob = p.weight / total;
    const expected = n * prob;
    return {
      id: p.id, label: p.label, color: p.color,
      observed, expected,
      deviation: observed - expected,
      ratio: expected > 0 ? observed / expected : 0,
    };
  });

  const observedArr = rows.map((r) => r.observed);
  const expectedArr = rows.map((r) => r.expected);
  const chi = chiSquareTest(observedArr, expectedArr);

  const byDeviation = rows.slice().sort((a, b) => b.deviation - a.deviation);
  const hot = byDeviation.slice(0, 5);
  const cold = byDeviation.slice(-5).reverse();

  const sideBets = {
    red: bucket(spins, wheel, n, (p) => p.color === 'red'),
    black: bucket(spins, wheel, n, (p) => p.color === 'black'),
    green: bucket(spins, wheel, n, (p) => p.green),
    odd: bucket(spins, wheel, n, (p) => !p.green && p.value % 2 === 1),
    even: bucket(spins, wheel, n, (p) => !p.green && p.value % 2 === 0),
    low: bucket(spins, wheel, n, (p) => !p.green && p.value >= 1 && p.value <= 18),
    high: bucket(spins, wheel, n, (p) => !p.green && p.value >= 19 && p.value <= 36),
    dozen1: bucket(spins, wheel, n, (p) => !p.green && p.value >= 1 && p.value <= 12),
    dozen2: bucket(spins, wheel, n, (p) => !p.green && p.value >= 13 && p.value <= 24),
    dozen3: bucket(spins, wheel, n, (p) => !p.green && p.value >= 25 && p.value <= 36),
    column1: bucket(spins, wheel, n, (p) => !p.green && p.value % 3 === 1),
    column2: bucket(spins, wheel, n, (p) => !p.green && p.value % 3 === 2),
    column3: bucket(spins, wheel, n, (p) => !p.green && p.value % 3 === 0),
  };

  const k = wheel.pockets.length;
  const warning = sampleWarning(n, k, chi.minExpected);

  return {
    n,
    pockets: k,
    rows,
    hot,
    cold,
    chiSquare: chi,
    sideBets,
    warning,
    bayesian: estimateBiasBayesian(spins, wheel),
  };
}

function bucket(spins, wheel, n, predicate) {
  const observed = countWhere(spins, wheel, predicate);
  const prob = categoryProb(wheel, predicate);
  const expected = n * prob;
  return { observed, expected, prob, deviation: observed - expected };
}

function sampleWarning(n, k, minExpected) {
  // Rule of thumb: detecting genuine wheel bias needs thousands of spins.
  const perPocket = n / k;
  let level = 'ok';
  let message = '';
  if (n === 0) {
    level = 'empty';
    message = 'No spins entered yet.';
  } else if (perPocket < 5 || minExpected < 5) {
    level = 'severe';
    message = `Far too few spins (${n}). With about ${perPocket.toFixed(1)} spins per pocket the chi-square approximation is unreliable and apparent "hot"/"cold" numbers are almost certainly random noise. Detecting real bias typically needs several thousand spins.`;
  } else if (perPocket < 30) {
    level = 'high';
    message = `Small sample (${n} spins, ~${perPocket.toFixed(0)} per pocket). Streaks at this scale are expected by chance. Treat any deviation as exploratory only.`;
  } else if (perPocket < 100) {
    level = 'moderate';
    message = `Moderate sample (${n} spins). Genuine wheel bias is small and usually needs thousands of spins to detect with confidence.`;
  } else {
    level = 'ok';
    message = `Sample of ${n} spins (~${perPocket.toFixed(0)} per pocket). Still interpret cautiously — confirmed wheel bias is rare and requires careful, large-scale data collection.`;
  }
  return { level, message, perPocket, spins: n };
}

// Dirichlet posterior with a uniform prior (alpha = 1 per pocket).
// Posterior marginal for each pocket is Beta(count+1, n - count + (K-1)).
// We report the posterior mean and an approximate 95% credible interval.
export function estimateBiasBayesian(spins, wheel) {
  const k = wheel.pockets.length;
  const n = spins.length;
  const alpha = 1;
  const alpha0 = alpha * k;
  const counts = new Map(wheel.pockets.map((p) => [p.id, 0]));
  spins.forEach((id) => { if (counts.has(id)) counts.set(id, counts.get(id) + 1); });
  const fairProb = 1 / k;

  const rows = wheel.pockets.map((p) => {
    const c = counts.get(p.id);
    const a = c + alpha;
    const bta = n - c + (alpha0 - alpha);
    const mean = a / (n + alpha0);
    const variance = (a * bta) / ((a + bta) ** 2 * (a + bta + 1));
    const sd = Math.sqrt(variance);
    return {
      id: p.id, label: p.label,
      posteriorMean: mean,
      ci95: [Math.max(0, mean - 1.96 * sd), Math.min(1, mean + 1.96 * sd)],
      fairProb,
      // Probability the pocket is "favoured" vs fair, rough normal approx.
      aboveFair: mean > fairProb,
    };
  });
  return { alpha, fairProb, rows };
}
