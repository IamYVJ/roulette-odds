// markov.js — finite-bankroll risk of ruin via exact gambler's-ruin formulas
// and absorbing-Markov-chain value iteration. Falls back (returns needsMonteCarlo)
// when the integer state space is too large or the bet is not two-outcome.

// Closed-form gambler's ruin for a 1:1 (even-money) bet staking one unit per
// spin. Returns probability of reaching 0 before `target`, starting at `start`.
export function gamblerRuinEvenMoney(pWin, start, target) {
  start = Math.round(start);
  target = Math.round(target);
  if (start <= 0) return { pRuin: 1, pTarget: 0 };
  if (start >= target) return { pRuin: 0, pTarget: 1 };
  const q = 1 - pWin;
  if (Math.abs(pWin - 0.5) < 1e-12) {
    const pRuin = (target - start) / target;
    return { pRuin, pTarget: 1 - pRuin };
  }
  const r = q / pWin;
  // P(success) = (r^start - 1) / (r^target - 1)
  const pSuccess = (Math.pow(r, start) - 1) / (Math.pow(r, target) - 1);
  return { pRuin: 1 - pSuccess, pTarget: pSuccess };
}

// General risk of ruin for a single repeated two-outcome bet using
// absorbing-Markov-chain value iteration on integer-unit bankroll states.
// config: { pWin, winUnits (>0), loseUnits (>0), start, target, maxStates, maxIters, tol }
export function riskOfRuin(config) {
  const {
    pWin, winUnits, loseUnits, start, target,
    maxStates = 200000, maxIters = 200000, tol = 1e-12,
  } = config;

  const a = Math.round(winUnits);
  const b = Math.round(loseUnits);
  const T = Math.round(target);
  const S = Math.round(start);

  if (!(a > 0 && b > 0)) return { method: 'unsupported', needsMonteCarlo: true };
  if (S <= 0) return { method: 'trivial', pRuin: 1, pTarget: 0 };
  if (S >= T) return { method: 'trivial', pRuin: 0, pTarget: 1 };

  // Even-money special case: exact closed form.
  if (a === 1 && b === 1) {
    const res = gamblerRuinEvenMoney(pWin, S, T);
    return { method: 'closed-form', ...res, states: T };
  }

  if (T > maxStates) return { method: 'too-large', needsMonteCarlo: true, states: T };

  // u[x] = probability of eventual ruin starting from x units.
  // Absorbing: x <= 0 -> 1, x >= T -> 0. Interior solved by iteration.
  const u = new Float64Array(T + 1); // index 0..T (treat >=T as 0)
  const pLose = 1 - pWin;
  let iter = 0;
  let delta = Infinity;
  while (iter < maxIters && delta > tol) {
    delta = 0;
    for (let x = 1; x < T; x++) {
      const up = x + a >= T ? 0 : u[x + a];
      const dn = x - b <= 0 ? 1 : u[x - b];
      const nv = pWin * up + pLose * dn;
      delta = Math.max(delta, Math.abs(nv - u[x]));
      u[x] = nv;
    }
    iter += 1;
  }
  const pRuin = u[Math.min(S, T)];
  return {
    method: 'value-iteration',
    pRuin,
    pTarget: 1 - pRuin,
    states: T,
    iterations: iter,
    converged: delta <= tol,
  };
}

// Convenience: derive integer win/lose units for a two-outcome bet from its
// single-spin outcomes, given a base unit. Returns null if not two-outcome or
// not cleanly expressible in integer units.
export function unitsFromOutcomes(single, baseUnit) {
  if (!single.twoOutcome) return null;
  const win = single.outcomes.find((o) => o.profit > 0);
  const lose = single.outcomes.find((o) => o.profit <= 0);
  if (!win || !lose) return null;
  const winUnits = win.profit / baseUnit;
  const loseUnits = -lose.profit / baseUnit;
  const rWin = Math.round(winUnits);
  const rLose = Math.round(loseUnits);
  if (Math.abs(winUnits - rWin) > 1e-6 || Math.abs(loseUnits - rLose) > 1e-6) return null;
  if (rWin <= 0 || rLose <= 0) return null;
  return { winUnits: rWin, loseUnits: rLose, pWin: win.prob };
}
