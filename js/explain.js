// explain.js — beginner-friendly plain-text explanations. Returns strings so
// they can be shown in the UI and copied/exported verbatim.

import { pct, num, signed, money } from './format.js';

export function explainSingleBet(result, config = {}) {
  const { bet, wheel, rules } = result;
  const lines = [];
  const total = wheel.pockets.length;
  const greenList = wheel.greenLabels.join(', ');

  lines.push(`Bet: ${bet.name}`);
  lines.push(`Wheel: ${wheel.label} — ${total} pockets total (${wheel.greenLabels.length} green: ${greenList}).`);
  lines.push(`Covered numbers (${bet.coveredCount}): ${Array.from(bet.coveredPockets).join(', ') || '—'}`);
  lines.push(`Total stake: ${num(bet.totalStake, 2)} unit(s).`);

  if (result.twoOutcome && bet.placements.length === 1 && !(bet.evenMoneyApplicable && rules.evenMoneyRule !== 'none')) {
    const pl = bet.placements[0];
    const pWin = result.pWin;
    const pLose = result.pLose;
    lines.push(`Winning pockets: ${result.winningPockets} of ${total}. Losing pockets: ${total - result.winningPockets}.`);
    lines.push(`Payout on a win: ${pl.payout} to 1 (profit ${num(pl.payout * pl.stake, 2)} on a ${num(pl.stake, 2)} stake). A loss forfeits the stake.`);
    lines.push('');
    lines.push('Expected value per 1 unit staked:');
    lines.push(`  EV = pWin × payout − pLose × 1`);
    lines.push(`     = (${result.winningPockets}/${total} × ${pl.payout}) − (${total - result.winningPockets}/${total} × 1)`);
    lines.push(`     = ${signed(result.ev / bet.totalStake, 4)} per unit`);
    lines.push(`Win probability ≈ ${pct(pWin)}, loss probability ≈ ${pct(pLose)}.`);
  } else if (bet.evenMoneyApplicable && rules.evenMoneyRule !== 'none') {
    lines.push(`Winning pockets: ${result.winningPockets} of ${total}.`);
    lines.push(`Payout on a win: 1 to 1.`);
    if (rules.evenMoneyRule === 'partage') {
      lines.push(`Zero handling: La Partage — if a green pocket lands you lose only HALF the stake.`);
      lines.push(`This roughly halves the house edge on even-money bets versus plain single-zero roulette.`);
      lines.push(`Outcome probabilities: win ${pct(result.pWin)}, full loss ${pct(result.pLose)}, half-loss ${pct(result.pHalfLoss)}.`);
    } else {
      lines.push(`Zero handling: En Prison (depth ${rules.enPrisonDepth}) — a green pocket imprisons the stake; it is returned only if the bet wins on the resolving spin.`);
      lines.push(`Outcome probabilities: win ${pct(result.pWin)}, loss ${pct(result.pLose)}, imprisoned ${pct(result.pPrison)}.`);
    }
    lines.push('');
    lines.push(`Expected value ≈ ${signed(result.ev / bet.totalStake, 4)} per unit staked.`);
  } else {
    // Composite / called / multi-placement bet.
    lines.push(`This bet spreads ${num(bet.totalStake, 2)} unit(s) across ${bet.placements.length} placement(s):`);
    bet.placements.forEach((pl) => {
      lines.push(`  • ${pl.numbers.length} number(s) [${pl.numbers.join(', ')}] at ${pl.payout} to 1, stake ${num(pl.stake, 2)}.`);
    });
    lines.push(`Winning pockets (any payout): ${result.winningPockets} of ${total}.`);
    lines.push('');
    lines.push(`Expected value is the probability-weighted average net profit across every pocket:`);
    lines.push(`  EV = Σ P(pocket) × netProfit(pocket) = ${signed(result.ev, 4)} unit(s) total (${signed(result.ev / bet.totalStake, 4)} per unit).`);
  }

  lines.push('');
  lines.push(`House edge = −EV / stake = ${pct(result.houseEdge)}.`);
  lines.push(`RTP (return to player) = ${pct(result.rtp)}.`);
  lines.push(`Standard deviation per spin ≈ ${num(result.sd, 3)} unit(s) — this is the volatility you feel spin-to-spin.`);
  lines.push(`Over 100 spins at this stake you would lose about ${money(result.expectedLossPer100, 2)} unit(s) on average.`);
  if (config.spinsPerHour) {
    lines.push(`At ${config.spinsPerHour} spins/hour that is roughly ${money(-result.ev * config.spinsPerHour, 2)} unit(s) lost per hour on average.`);
  }
  lines.push('');
  lines.push('Note: the house edge applies to every unit wagered over time, not just to your starting money.');
  return lines.join('\n');
}

export function explainSessionSimulation(result, config = {}) {
  const lines = [];
  lines.push(`Monte Carlo session simulation`);
  lines.push(`Simulated ${result.sessions.toLocaleString()} independent sessions of up to ${result.spinsPerSession} spins each.`);
  if (config.systemLabel) lines.push(`Staking system: ${config.systemLabel} (base unit ${num(result.config.baseUnit, 2)}).`);
  lines.push(`Starting bankroll: ${num(result.startBankroll, 2)}.`);
  const c = result.config;
  const limits = [];
  if (c.tableMin) limits.push(`table min ${num(c.tableMin, 2)}`);
  if (c.tableMax && isFinite(c.tableMax)) limits.push(`table max ${num(c.tableMax, 2)}`);
  if (c.stopLoss) limits.push(`stop-loss ${num(c.stopLoss, 2)}`);
  if (c.takeProfit) limits.push(`take-profit ${num(c.takeProfit, 2)}`);
  if (limits.length) lines.push(`Constraints: ${limits.join(', ')}.`);
  lines.push('');
  lines.push(`Mean ending bankroll: ${num(result.meanEnding, 2)} (average net ${signed(result.meanProfit, 2)}).`);
  lines.push(`Median ending bankroll: ${num(result.medianEnding, 2)}.`);
  lines.push(`Probability of ending ahead: ${pct(result.probAhead)}; behind: ${pct(result.probBehind)}.`);
  lines.push(`Probability of ruin (could not make the minimum bet): ${pct(result.probRuin)}.`);
  lines.push(`Average maximum drawdown: ${num(result.avgMaxDrawdown, 2)}.`);
  lines.push(`5th–95th percentile ending bankroll: ${num(result.percentiles[0.05], 2)} to ${num(result.percentiles[0.95], 2)}.`);
  lines.push(`Largest bet actually placed: ${num(result.maxBetUsed, 2)}; average bet ${num(result.avgBetSize, 2)}.`);
  lines.push('');
  lines.push(`Why this can differ from single-spin EV: variance. A staking system can make most sessions end with a small gain while a few end in large losses, but the average still tracks the negative expected value of the underlying bet.`);
  return lines.join('\n');
}

export function explainBias(analysis) {
  const lines = [];
  const { n, pockets, chiSquare, warning } = analysis;
  lines.push(`Spin-history (bias) analysis`);
  lines.push(`Observed sample size: ${n} spins across ${pockets} pockets (~${(n / pockets).toFixed(1)} per pocket).`);
  lines.push(`Under a fair wheel every pocket is equally likely, so the expected count per pocket is ${(n / pockets).toFixed(2)}.`);
  lines.push(`Chi-square goodness-of-fit: χ² = ${num(chiSquare.chiSq, 2)} on ${chiSquare.df} d.f., p ≈ ${num(chiSquare.p, 4)}.`);
  if (chiSquare.minExpected < 5) {
    lines.push(`Caution: the smallest expected count is ${num(chiSquare.minExpected, 2)} (< 5), so the chi-square p-value is only a rough approximation.`);
  }
  lines.push('');
  if (chiSquare.p < 0.01) {
    lines.push(`A small p-value means the observed spread is unlikely under a perfectly fair wheel — but with limited data it is far more often explained by ordinary randomness or recording error than by genuine wheel bias.`);
  } else {
    lines.push(`This p-value gives no real evidence of bias: the spread is well within what a fair wheel produces by chance.`);
  }
  lines.push(warning.message);
  lines.push('');
  lines.push(`Gambler's fallacy: past spins do not influence future spins on an ideal wheel. "Hot" and "cold" numbers in a small sample are noise, not predictions. Establishing real, exploitable wheel bias requires many thousands of spins collected under controlled conditions.`);
  return lines.join('\n');
}
