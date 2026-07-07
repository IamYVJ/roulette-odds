// ui.js — pure-ish DOM rendering helpers. These take computed data (+ optional
// callbacks) and render into a target element. All computation lives in app.js.

import { pct, num, signed, money, intc } from './format.js';

export function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v; // only used with trusted, code-built strings
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else node.setAttribute(k, String(v));
  }
  (Array.isArray(children) ? children : [children]).forEach((c) => {
    if (c == null) return;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  });
  return node;
}

export function clear(node) { if (node) node.textContent = ''; }

export function metricCard({ label, value, sub, tone, wide }) {
  return h('div', { class: `metric ${tone || ''} ${wide ? 'wide' : ''}` }, [
    h('div', { class: 'label', text: label }),
    h('div', { class: 'value', text: value }),
    sub ? h('div', { class: 'sub', text: sub }) : null,
  ]);
}

export function riskLevel(sdPerUnit) {
  if (sdPerUnit <= 1.3) return { key: 'low', label: 'Low' };
  if (sdPerUnit <= 4) return { key: 'mid', label: 'Medium' };
  return { key: 'high', label: 'High' };
}

export function renderSingleResult(container, r) {
  clear(container);
  const sdPerUnit = r.stake > 0 ? r.sd / r.stake : r.sd;
  const risk = riskLevel(sdPerUnit);
  const cards = [
    metricCard({ label: 'House edge', value: pct(r.houseEdge), tone: 'bad', sub: `RTP ${pct(r.rtp)}` }),
    metricCard({ label: 'EV per unit', value: signed(r.stake > 0 ? r.ev / r.stake : 0, 4), tone: r.ev >= 0 ? 'good' : 'bad', sub: `${signed(r.ev, 4)} total` }),
    metricCard({ label: 'Win probability', value: pct(r.pWin), sub: `${r.winningPockets}/${r.totalPockets} pockets` }),
    metricCard({ label: 'Loss probability', value: pct(r.pLose) }),
    metricCard({ label: 'Covered numbers', value: `${r.coveredCount}`, sub: `of ${r.totalPockets} pockets` }),
    metricCard({ label: 'Std dev / spin', value: num(r.sd, 3), sub: `risk: ${risk.label}` }),
    metricCard({ label: 'Total stake', value: num(r.stake, 2) }),
    metricCard({ label: 'Exp. loss / 100 spins', value: money(r.expectedLossPer100, 2), tone: 'bad' }),
  ];
  if (r.pHalfLoss > 0) cards.push(metricCard({ label: 'Half-loss prob (La Partage)', value: pct(r.pHalfLoss) }));
  if (r.pPrison > 0) cards.push(metricCard({ label: 'Imprisoned prob (En Prison)', value: pct(r.pPrison) }));
  if (r.pPush > 0) cards.push(metricCard({ label: 'Push probability', value: pct(r.pPush) }));
  cards.forEach((c) => container.appendChild(c));
}

// Roulette layout as focusable buttons. Standard 36-number wheels use the
// classic 3×12 grid; other counts use a simple wrapped grid.
export function renderNumberGrid(container, wheel, coveredSet, onToggle) {
  clear(container);
  const numberPockets = wheel.pockets.filter((p) => !p.green);
  const greens = wheel.pockets.filter((p) => p.green);
  const classic = numberPockets.length === 36;

  const makeCell = (p) => h('button', {
    type: 'button',
    class: `cell ${p.color}${coveredSet.has(p.id) ? ' covered' : ''}`,
    'aria-pressed': coveredSet.has(p.id) ? 'true' : 'false',
    'aria-label': `${p.label}${coveredSet.has(p.id) ? ', covered' : ''}`,
    title: p.label,
    onclick: () => onToggle && onToggle(p.id),
  }, [p.label]);

  if (classic) {
    container.className = 'number-grid';
    container.style.gridTemplateColumns = 'minmax(34px, 0.8fr) repeat(12, 1fr)';
    const greenWrap = h('div', { style: 'grid-column:1;grid-row:1 / span 3;display:flex;flex-direction:column;gap:4px;' });
    greens.forEach((p) => { const c = makeCell(p); c.style.flex = '1'; greenWrap.appendChild(c); });
    container.appendChild(greenWrap);
    const byId = new Map(numberPockets.map((p) => [p.value, p]));
    for (let c = 1; c <= 12; c++) {
      for (let row = 1; row <= 3; row++) {
        const value = 3 * c - (row - 1);
        const p = byId.get(value);
        if (!p) continue;
        const cell = makeCell(p);
        cell.style.gridColumn = String(c + 1);
        cell.style.gridRow = String(row);
        container.appendChild(cell);
      }
    }
  } else {
    container.className = 'number-grid simple';
    container.style.gridTemplateColumns = '';
    greens.forEach((p) => container.appendChild(makeCell(p)));
    numberPockets.forEach((p) => container.appendChild(makeCell(p)));
  }
}

export function renderComparisonBody(tbody, entries, onRemove) {
  clear(tbody);
  if (!entries.length) {
    tbody.appendChild(h('tr', {}, [h('td', { colspan: '11', class: 'hint', text: 'No bets added yet. Configure a bet and press “Add to comparison”, or “Add example bets”.' })]));
    return;
  }
  entries.forEach((e) => {
    const r = e.result;
    const sdPerUnit = r.stake > 0 ? r.sd / r.stake : r.sd;
    const risk = riskLevel(sdPerUnit);
    const payoutTxt = e.payoutLabel || '—';
    tbody.appendChild(h('tr', {}, [
      h('td', { text: e.name }),
      h('td', { text: e.wheelLabel }),
      h('td', { text: `${r.coveredCount}/${r.totalPockets}` }),
      h('td', { text: payoutTxt }),
      h('td', { text: pct(r.pWin) }),
      h('td', { text: signed(r.stake > 0 ? r.ev / r.stake : 0, 4) }),
      h('td', { text: pct(r.houseEdge) }),
      h('td', { text: pct(r.rtp) }),
      h('td', {}, [h('span', { class: `pill ${risk.key}`, text: risk.label })]),
      h('td', { text: e.notes || '' }),
      h('td', {}, [h('button', { class: 'row-remove', title: 'Remove', 'aria-label': `Remove ${e.name}`, onclick: () => onRemove && onRemove(e.id) }, ['✕'])]),
    ]));
  });
}

export function renderRepeated(container, dist) {
  clear(container);
  const badge = h('span', { class: 'method-badge', text: dist.exact ? 'Method: exact binomial' : 'Method: normal approximation (CLT)' });
  container.appendChild(badge);
  const cards = h('div', { class: 'result-cards' }, [
    metricCard({ label: `Spins`, value: intc(dist.spins) }),
    metricCard({ label: 'Expected profit', value: signed(dist.meanProfit, 2), tone: dist.meanProfit >= 0 ? 'good' : 'bad' }),
    metricCard({ label: 'Std dev of profit', value: num(dist.sd, 2) }),
    metricCard({ label: 'P(end in profit)', value: pct(dist.probProfit), tone: dist.probProfit >= 0.5 ? 'good' : 'bad' }),
    metricCard({ label: 'Expected loss', value: money(dist.expectedLoss, 2), tone: 'bad' }),
  ]);
  container.appendChild(cards);

  const pc = dist.percentiles || {};
  const pctRow = h('div', { class: 'result-cards' }, [
    metricCard({ label: '5th percentile', value: signed(pc[0.05], 2) }),
    metricCard({ label: '25th', value: signed(pc[0.25], 2) }),
    metricCard({ label: 'Median', value: signed(pc[0.5], 2) }),
    metricCard({ label: '75th', value: signed(pc[0.75], 2) }),
    metricCard({ label: '95th percentile', value: signed(pc[0.95], 2) }),
  ]);
  container.appendChild(pctRow);

  if (dist.exact) {
    const k = dist.kThresholdForProfit;
    const info = h('p', { class: 'hint' }, [
      `Win probability per spin ${pct(dist.pWin)}; win pays ${signed(dist.winProfit, 2)}, a loss ${signed(dist.lossProfit, 2)}. `,
      k != null ? `You need at least ${k} wins out of ${dist.spins} to finish ahead — P(at least ${k}) = ${pct(dist.probAtLeastKWins(k))}.` : '',
    ]);
    container.appendChild(info);
  }
}

export function renderMarkov(container, rr, meta) {
  clear(container);
  const label = rr.method === 'closed-form' ? 'Method: exact gambler’s-ruin formula'
    : rr.method === 'value-iteration' ? 'Method: absorbing Markov chain (value iteration)'
    : rr.method === 'trivial' ? 'Method: boundary case'
    : 'Method: Monte Carlo fallback';
  container.appendChild(h('span', { class: 'method-badge', text: label }));

  if (rr.needsMonteCarlo) {
    container.appendChild(h('p', { class: 'notice moderate', text: meta && meta.mcNote ? meta.mcNote : 'The exact state space is too large or the bet is not a simple two-outcome integer bet, so a Monte Carlo estimate is shown instead.' }));
  }
  const cards = h('div', { class: 'result-cards' }, [
    metricCard({ label: 'Start / target (units)', value: `${intc(meta.start)} → ${intc(meta.target)}` }),
    metricCard({ label: 'Probability of ruin', value: pct(rr.pRuin), tone: 'bad' }),
    metricCard({ label: 'Probability of reaching target', value: pct(rr.pTarget), tone: 'good' }),
  ]);
  container.appendChild(cards);
  if (meta.note) container.appendChild(h('p', { class: 'hint', text: meta.note }));
}

export function renderSim(container, sim) {
  clear(container);
  container.appendChild(h('span', { class: 'method-badge', text: 'Method: Monte Carlo session simulation' }));
  const cards = h('div', { class: 'result-cards' }, [
    metricCard({ label: 'Sessions', value: intc(sim.sessions), sub: `${intc(sim.spinsPerSession)} spins each` }),
    metricCard({ label: 'Mean ending', value: num(sim.meanEnding, 2), sub: `net ${signed(sim.meanProfit, 2)}`, tone: sim.meanProfit >= 0 ? 'good' : 'bad' }),
    metricCard({ label: 'Median ending', value: num(sim.medianEnding, 2) }),
    metricCard({ label: 'P(end ahead)', value: pct(sim.probAhead), tone: sim.probAhead >= 0.5 ? 'good' : 'bad' }),
    metricCard({ label: 'P(end behind)', value: pct(sim.probBehind) }),
    metricCard({ label: 'P(ruin)', value: pct(sim.probRuin), tone: 'bad' }),
    metricCard({ label: 'Avg max drawdown', value: num(sim.avgMaxDrawdown, 2) }),
    metricCard({ label: '5th pct ending', value: num(sim.percentiles[0.05], 2) }),
    metricCard({ label: '95th pct ending', value: num(sim.percentiles[0.95], 2) }),
    metricCard({ label: 'Worst / best', value: `${num(sim.worstEnding, 0)} / ${num(sim.bestEnding, 0)}` }),
  ]);
  container.appendChild(cards);
}

export function renderSystem(container, sim, meta) {
  clear(container);
  container.appendChild(h('span', { class: 'method-badge', text: `Method: Monte Carlo — ${meta.systemLabel}` }));
  const cards = h('div', { class: 'result-cards' }, [
    metricCard({ label: 'Expected net', value: signed(sim.meanProfit, 2), tone: sim.meanProfit >= 0 ? 'good' : 'bad', sub: `mean end ${num(sim.meanEnding, 2)}` }),
    metricCard({ label: 'P(small gain)', value: pct(sim.probSmallGain), sub: `≤ +${num(sim.smallGainCeiling, 0)}` }),
    metricCard({ label: 'P(large loss)', value: pct(sim.probLargeLoss), tone: 'bad', sub: `≥ −${num(sim.largeLossFloor, 0)}` }),
    metricCard({ label: 'P(hit table max)', value: pct(sim.probHitTableMax) }),
    metricCard({ label: 'P(bankroll exhausted)', value: pct(sim.probRuin), tone: 'bad' }),
    metricCard({ label: 'Avg longest losing streak', value: num(sim.avgLongestLosingStreak, 2), sub: `max seen ${sim.maxLongestLosingStreak}` }),
    metricCard({ label: 'Average bet size', value: num(sim.avgBetSize, 2) }),
    metricCard({ label: 'Max bet required', value: num(sim.maxBetUsed, 2), tone: sim.probHitTableMax > 0 ? 'bad' : '' }),
  ]);
  container.appendChild(cards);
  const warns = [];
  if (sim.probHitTableMax > 0.001) warns.push(`In ${pct(sim.probHitTableMax)} of sessions the progression wanted to bet more than the table maximum — it cannot fully recover at that point.`);
  if (sim.probRuin > 0.001) warns.push(`Bankroll was exhausted in ${pct(sim.probRuin)} of sessions.`);
  if (warns.length) container.appendChild(h('div', { class: 'warn-inline', text: warns.join(' ') }));
}

export function renderBias(container, analysis, parseInfo) {
  clear(container);
  const w = analysis.warning;
  container.appendChild(h('div', { class: `notice ${w.level === 'empty' ? 'high' : w.level}`, text: w.message }));
  if (parseInfo && parseInfo.unrecognized.length) {
    container.appendChild(h('p', { class: 'hint', text: `Ignored ${parseInfo.unrecognized.length} unrecognized token(s): ${parseInfo.unrecognized.slice(0, 12).join(', ')}${parseInfo.unrecognized.length > 12 ? '…' : ''}` }));
  }
  if (analysis.n === 0) return;

  const chi = analysis.chiSquare;
  const cards = h('div', { class: 'result-cards' }, [
    metricCard({ label: 'Observations', value: intc(analysis.n) }),
    metricCard({ label: 'Chi-square', value: num(chi.chiSq, 2), sub: `${chi.df} d.f.` }),
    metricCard({ label: 'p-value', value: num(chi.p, 4), tone: chi.p < 0.01 ? 'bad' : '', sub: chi.p < 0.01 ? 'unusual — but likely noise' : 'consistent with fair' }),
    metricCard({ label: 'Spins / pocket', value: num(w.perPocket, 1) }),
  ]);
  container.appendChild(cards);

  const hot = analysis.hot.map((r) => `${r.label} (${r.observed}, ${signed(r.deviation, 1)})`).join(', ');
  const cold = analysis.cold.map((r) => `${r.label} (${r.observed}, ${signed(r.deviation, 1)})`).join(', ');
  container.appendChild(h('p', {}, [h('strong', { text: 'Most above expected: ' }), hot]));
  container.appendChild(h('p', {}, [h('strong', { text: 'Most below expected: ' }), cold]));

  const sb = analysis.sideBets;
  const tbl = h('table', { class: 'data-table' }, [
    h('thead', {}, [h('tr', {}, ['Category', 'Observed', 'Expected', 'Deviation'].map((t) => h('th', { text: t })))]),
    h('tbody', {}, Object.entries(sb).map(([k, v]) => h('tr', {}, [
      h('td', { text: k }), h('td', { text: intc(v.observed) }),
      h('td', { text: num(v.expected, 1) }), h('td', { text: signed(v.deviation, 1) }),
    ]))),
  ]);
  container.appendChild(h('div', { class: 'table-wrap' }, [tbl]));

  container.appendChild(h('p', { class: 'hint', text: 'Bayesian (Dirichlet, uniform prior) posterior means and 95% intervals are available in the exported data. Even a “significant” chi-square in a modest sample is far more likely to be noise or recording error than a genuinely biased wheel.' }));
}
