# Roulette Odds Lab

An educational, fully client-side lab for the **mathematics of roulette** — probability,
expected value, house edge, variance, risk of ruin, betting-system behaviour and
biased-wheel analysis. It is a calculator and teaching tool, **not** a gambling game:
there is no spin animation, no "place a bet and win money" loop, and no real-money framing.

Everything runs in the browser as plain HTML/CSS/ES-module JavaScript. There is no backend,
no build step, no tracking, and **no data ever leaves your browser**. It is designed to be
hosted as a static site on GitHub Pages.

> **Educational use only.** Under standard casino rules roulette has a negative expected
> value. Nothing here is gambling advice. No betting system overcomes the house edge of an
> ideal wheel — systems only reshape variance and risk of ruin.

---

## Features

- **Wheel & rules configuration**
  - European single-zero (37), French La Partage (37), French En Prison (37),
    American double-zero (38), Triple-zero (39), and a **custom wheel** with configurable
    pocket count, green labels and per-pocket bias weights.
  - Even-money zero rules: none, **La Partage** (lose half), **En Prison** (stake imprisoned)
    with single / double / triple / infinite re-imprisonment depth.
  - Table minimum / maximum, optional max stake and max payout cap.
- **Bet builder** covering every standard family:
  - Inside: straight-up, split, street, corner, six-line.
  - Outside: red / black, odd / even, low / high, dozens, columns.
  - Called / racetrack: Voisins du Zéro, Tiers du Cylindre, Orphelins, Jeu Zéro,
    neighbours-of-a-number, and a free **custom sector**.
  - Fully custom bets (arbitrary covered pockets, payout and stake).
- **Comparison table** — add any number of bets/wheels/rules side by side and sort by lowest
  house edge, highest win probability, highest payout, lowest variance, or highest expected loss.
  Includes bar charts of EV and house edge.
- **Six selectable calculation methods** (see below), with an optional **Compare Methods**
  view that shows the exact result next to a Monte Carlo estimate.
- **Risk / session simulator** — Monte Carlo over many sessions with a chosen staking system,
  bankroll, table limits, stop-loss / take-profit, seedable RNG, ending-bankroll histogram and
  sample bankroll paths.
- **Betting-system analyzer** — Flat, Martingale, Paroli, D'Alembert, Fibonacci, Labouchère,
  Oscar's Grind and Custom step sequences, with an explicit demonstration that systems change
  variance and risk **but not** the house edge.
- **Wheel-bias / spin-history analyzer** — paste observed spins, get observed-vs-expected
  frequencies, a chi-square goodness-of-fit test and a Bayesian (Dirichlet) posterior, all with
  strong small-sample warnings.
- **Plain-language explanation panel** that turns the current numbers into readable prose.
- **Exports & persistence** — export the full configuration as **JSON**, results as **CSV**,
  a **shareable URL** (`?cfg=…`), copyable explanation text, and automatic **localStorage**
  persistence between visits.
- **Accessible & responsive** — semantic HTML, real `<button>`/`<label>` controls, ARIA where
  needed, full keyboard support, light/dark/auto themes, `prefers-reduced-motion` respect, and a
  layout that collapses from two columns to one on narrow screens.

---

## Tests

A dependency-free validation suite checks the math engine against known analytical results:

```bash
npm test
# or:
node tests/validate.mjs
```

It verifies, among other cases:

- Standard house edges — European straight-up and red (2.70%), American (5.26%).
- French rules — La Partage red (1.35%) and single En Prison (≈1.388%).
- "Bad" bets — American basket / top-line (7.89%) and triple-zero straight-up (7.69%).
- Called bets — Voisins, Tiers, Orphelins and Jeu Zéro all decompose back to the 2.70% edge.
- Repeated-spin distribution — exact binomial pmf sums to 1; mean profit = N × EV; negative drift.
- Markov / gambler's ruin — value iteration matches the even-money closed form; unit extraction.
- Monte Carlo — Martingale escalates and stays negative-EV; flat betting tracks N × per-spin EV.
- Spin-history parsing, chi-square behaviour and small-sample warnings.
- Custom biased wheel — a heavily weighted pocket flips a straight-up bet to positive EV.

All cases currently pass.

---

## Calculation methods

Selectable in the **Methodology** control; the active method is labelled on every result.

1. **Exact single-spin math** — probability, EV, house edge and RTP computed directly from
   winning pockets, total pockets, payout and stake.
2. **Exact repeated-spin distribution** — the binomial distribution for one repeated independent
   bet: probability of exactly / at least *k* wins, expected profit, variance and percentiles.
3. **Monte Carlo session simulation** — many simulated sessions with staking systems, table
   limits, stop-loss / take-profit and bankroll depletion, using a seedable PRNG for
   reproducibility.
4. **Markov chain / dynamic programming** — exact finite-bankroll risk of ruin for simple
   repeated bets (absorbing-state value iteration and the gambler's-ruin closed form); falls
   back to Monte Carlo when the state space is too large.
5. **Biased-wheel / empirical frequency** — observed vs expected frequencies, a chi-square
   goodness-of-fit test and a Bayesian (Dirichlet) posterior, with strong small-sample warnings.
6. **Auto / Hybrid** — picks exact where possible, binomial for repeated bets, Markov for simple
   finite-bankroll cases, and Monte Carlo for complex systems. Each result is labelled with the
   method actually used.

### Core formulas

For a bet covering *w* winning pockets on a wheel with *n* total pockets (weighted by bias if
custom), stake *s* and payout *x*-to-1:

- Win probability: `pWin = w / n` (weighted pocket mass / total mass for biased wheels).
- Expected value per unit staked: `EV = pWin · x − pLose · 1` (summed over the per-pocket
  net-profit vector, which cleanly unifies inside/outside/called/custom bets).
- Return to player: `RTP = 1 + EV` and house edge `= −EV / stake`.
- **La Partage:** if an even-money bet loses to a zero, only half the stake is lost, so the
  even-money edge is halved (European 2.70% → 1.35%).
- **En Prison:** the stake is imprisoned for the next spin; the app models single / double /
  triple / infinite re-imprisonment. In the infinite limit the net factor on a zero tends to
  −0.5, matching La Partage.

---

## Rule assumptions

- Spins on an **ideal** wheel are independent; past results never influence future spins.
- Payouts follow standard casino convention, quoted as "*x* to 1" (the winning stake is
  returned in addition to the winnings).
- **La Partage** applies to even-money bets: when the ball lands on zero the player loses half
  the stake rather than all of it.
- **En Prison** defaults to **single imprisonment** (stake locked for one spin, released on a
  subsequent win). Deeper re-imprisonment is configurable and documented in the UI.
- Betting systems are evaluated under **finite bankroll and table limits**, which is precisely
  why progressive systems cannot manufacture a positive expectation.

---

## Known limitations

- **No physical prediction.** This app models the *probability* of an ideal or explicitly biased
  wheel. It does not attempt physics-based prediction from wheel/ball dynamics (see the Small &
  Tse reference below).
- **Biased-wheel analysis needs very large samples.** Chi-square and the Bayesian posterior are
  informative only with thousands of spins; short histories are flagged as unreliable and must
  not be read as a real edge.
- **Repeated-spin exactness** uses the binomial only for genuinely two-outcome bets; multi-outcome
  repeated scenarios rely on a normal/CLT approximation or Monte Carlo.
- **Monte Carlo carries sampling error.** Results vary slightly run to run unless a fixed seed is
  used; exact methods are preferred whenever the scenario is simple enough.
- Custom-wheel bias is a modelling convenience for exploring "what if" scenarios, not a claim that
  any real wheel behaves that way.

---

## Possible future improvements

- Exact multinomial repeated-spin distributions for multi-outcome bets.
- Additional called/announced bets and configurable racetrack layouts.
- Confidence intervals / effect-size reporting alongside the chi-square p-value.
- Downloadable chart images.

---

## Research & references

All figures in the app are **computed from code**, not copied from any source. References are for
validation and context.

- **Wizard of Odds — Roulette** (<https://wizardofodds.com/games/roulette/>): a practical
  cross-check for standard odds, payouts and house edges.
- **M. Small & C. K. Tse, "Predicting the outcome of roulette," *Chaos* 22, 033150 (2012)**,
  [arXiv:1204.6412](https://arxiv.org/abs/1204.6412): physical/deterministic prediction, which is
  distinct from ideal-wheel probability. This app does **not** implement physical prediction.
- **A. V. Kavokin, A. S. Sheremet, M. Yu. Petrov, "Bunching of numbers in a non-ideal roulette,"**
  [arXiv:1602.06943](https://arxiv.org/abs/1602.06943): context for biased / non-ideal wheels and
  why small samples are unreliable.
- **Martingale & optional-stopping theory** (e.g. Grimmett & Stirzaker, *Probability and Random
  Processes*): why progressive staking systems cannot create positive expectation under real
  bankroll and table-limit constraints.
- **General house-edge references:** expected loss accrues on the **total amount wagered over
  time**, not merely on the starting bankroll.

---

## Project structure

```
index.html            App shell and all section markup
styles.css            Theming (CSS custom properties), responsive two-column layout
app.js                Orchestration: reads the DOM, drives the engine, renders results
js/
  wheels.js           Wheel definitions and custom/biased wheel construction
  bets.js             Bet catalog and per-placement bet abstraction
  mathutil.js         Shared numeric helpers
  formulas.js         Exact single-spin EV, binomial repeated distribution, French rules
  progressions.js     Betting-system staking sequences
  simulation.js       Seedable Monte Carlo session engine + histograms
  markov.js           Gambler's-ruin closed form and absorbing-chain value iteration
  biasAnalyzer.js     Spin-history parsing, chi-square, Dirichlet posterior
  charts.js           Dependency-free, injection-safe SVG charts
  format.js           Number / percent / signed formatting
  explain.js          Plain-language explanation generators
  ui.js               DOM builders and result renderers
tests/
  validate.mjs        Node validation suite (npm test)
```

---

## Responsible use

This project exists to make the underlying mathematics transparent — including the fact that the
house edge is unavoidable on an ideal wheel and that no staking system changes it. If gambling is
affecting you or someone you know, please seek support from a qualified local resource.

## License

MIT.
