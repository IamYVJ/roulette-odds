// progressions.js — staking systems. Each returns stakes in *units*; the
// simulator multiplies by the base unit and applies table / bankroll caps.
// A system only chooses how much to stake; it never changes which pocket wins,
// so it cannot change the per-spin expected value of a fair wheel.

export const SYSTEM_LIST = [
  { type: 'flat', label: 'Flat betting' },
  { type: 'martingale', label: 'Martingale' },
  { type: 'paroli', label: 'Reverse Martingale / Paroli' },
  { type: 'dalembert', label: "D'Alembert" },
  { type: 'fibonacci', label: 'Fibonacci' },
  { type: 'labouchere', label: 'Labouchère' },
  { type: 'oscars', label: "Oscar's Grind" },
  { type: 'custom', label: 'Custom progression' },
];

export const SYSTEM_DESCRIPTIONS = {
  flat: 'Stake the same amount every spin. Variance is lowest; the long-run loss rate equals the house edge.',
  martingale: 'Double the stake after every loss, reset to base after a win. Produces many small wins and rare, very large losses. Table limits and finite bankroll cap how far you can double.',
  paroli: 'Double the stake after every win (up to a target streak), reset after a loss. Chases winning streaks; most cycles end in a small loss.',
  dalembert: 'Raise the stake by one unit after a loss, lower it by one after a win. Gentler than Martingale but still negative expectation.',
  fibonacci: 'Move forward one step in the Fibonacci sequence after a loss, back two steps after a win. Slower escalation than Martingale.',
  labouchere: 'Bet the sum of the first and last numbers of a line; cross them off on a win, append the loss on a loss. The line clears on a target profit.',
  oscars: "Keep the stake flat after a loss and raise it by one unit after a win, aiming for a one-unit net profit per cycle.",
  custom: 'Cycle through a custom list of unit multipliers, advancing on a loss and resetting on a win.',
};

function intOr(v, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : fallback;
}
function numOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// Factory. config carries per-system parameters; stakes are in base units.
export function createProgression(type, config = {}) {
  const base = 1;
  switch (type) {
    case 'flat':
      return stateless(() => base, type);

    case 'martingale': {
      let stake = base;
      return {
        type,
        nextStakeUnits: () => stake,
        update: (won) => { stake = won ? base : stake * 2; },
        reset: () => { stake = base; },
      };
    }

    case 'paroli': {
      const target = Math.max(1, intOr(config.paroliTarget, 3));
      let stake = base, wins = 0;
      return {
        type,
        nextStakeUnits: () => stake,
        update: (won) => {
          if (won) {
            wins += 1;
            if (wins >= target) { stake = base; wins = 0; } else { stake *= 2; }
          } else { stake = base; wins = 0; }
        },
        reset: () => { stake = base; wins = 0; },
      };
    }

    case 'dalembert': {
      const start = Math.max(1, numOr(config.startLevel, 1));
      let units = start;
      return {
        type,
        nextStakeUnits: () => units,
        update: (won) => { units = won ? Math.max(base, units - 1) : units + 1; },
        reset: () => { units = start; },
      };
    }

    case 'fibonacci': {
      const fib = [1, 1];
      const ensure = (i) => { while (fib.length <= i) fib.push(fib[fib.length - 1] + fib[fib.length - 2]); };
      let idx = 0;
      return {
        type,
        nextStakeUnits: () => { ensure(idx); return fib[idx]; },
        update: (won) => { idx = won ? Math.max(0, idx - 2) : idx + 1; },
        reset: () => { idx = 0; },
      };
    }

    case 'labouchere': {
      const initial = (config.line && config.line.length ? config.line : [1, 2, 3, 4])
        .map(Number).filter((n) => Number.isFinite(n) && n > 0);
      let line = initial.slice();
      const stakeUnits = () => {
        if (line.length === 0) return base;
        if (line.length === 1) return line[0];
        return line[0] + line[line.length - 1];
      };
      return {
        type,
        complete: () => line.length === 0,
        nextStakeUnits: stakeUnits,
        update: (won) => {
          if (line.length === 0) return;
          const bet = stakeUnits();
          if (won) {
            if (line.length <= 1) line = [];
            else { line.shift(); line.pop(); }
          } else {
            line.push(bet);
          }
        },
        reset: () => { line = initial.slice(); },
      };
    }

    case 'oscars': {
      let stake = base, cycleProfit = 0;
      return {
        type,
        nextStakeUnits: () => stake,
        update: (won) => {
          if (won) {
            cycleProfit += stake;
            if (cycleProfit >= 1) { cycleProfit = 0; stake = base; }
            else { stake = Math.max(base, Math.min(stake + 1, 1 - cycleProfit)); }
          } else {
            cycleProfit -= stake; // stake unchanged after a loss
          }
        },
        reset: () => { stake = base; cycleProfit = 0; },
      };
    }

    case 'custom': {
      const steps = (config.customSteps && config.customSteps.length ? config.customSteps : [1, 2, 4, 8])
        .map(Number).filter((n) => Number.isFinite(n) && n > 0);
      const seq = steps.length ? steps : [1];
      let idx = 0;
      return {
        type,
        nextStakeUnits: () => seq[Math.min(idx, seq.length - 1)],
        update: (won) => { idx = won ? 0 : Math.min(idx + 1, seq.length - 1); },
        reset: () => { idx = 0; },
      };
    }

    default:
      throw new Error(`Unknown progression: ${type}`);
  }
}

function stateless(fn, type) {
  return { type, nextStakeUnits: fn, update: () => {}, reset: () => {} };
}
