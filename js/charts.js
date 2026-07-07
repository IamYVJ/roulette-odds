// charts.js — tiny dependency-free SVG charts. Each function renders into a
// target element (clearing it first). SVGs use a viewBox so they scale to the
// container width and respect light/dark theme via CSS variables.

const SVGNS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, String(v));
  }
  children.forEach((c) => node.appendChild(c));
  return node;
}

function text(x, y, str, cls = 'chart-label', extra = {}) {
  const t = svgEl('text', { x, y, class: cls, ...extra });
  t.textContent = str; // textContent is safe (no HTML injection)
  return t;
}

function frame(W, H, title) {
  const svg = svgEl('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'chart-svg',
    role: 'img',
    'aria-label': title || 'chart',
    preserveAspectRatio: 'xMidYMid meet',
  });
  return svg;
}

function mount(target, svg) {
  target.textContent = '';
  target.appendChild(svg);
  return svg;
}

const COLOR = { red: '#c43b3b', black: '#2b2f36', green: '#2e8b57', accent: '#3b6ea5', neutral: '#7a8290' };

// Vertical bar chart with a zero baseline (handles negative values, e.g. EV).
export function barChart(target, { data, title, format = (v) => String(v), colorFor }) {
  const W = 720, H = 320;
  const padL = 56, padR = 16, padT = title ? 34 : 16, padB = 84;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const svg = frame(W, H, title);
  if (title) svg.appendChild(text(W / 2, 22, title, 'chart-title', { 'text-anchor': 'middle' }));

  const vals = data.map((d) => d.value);
  const maxV = Math.max(0, ...vals);
  const minV = Math.min(0, ...vals);
  const range = (maxV - minV) || 1;
  const yOf = (v) => padT + plotH * (1 - (v - minV) / range);
  const zeroY = yOf(0);

  // Axis + zero line.
  svg.appendChild(svgEl('line', { x1: padL, y1: padT, x2: padL, y2: padT + plotH, class: 'chart-axis' }));
  svg.appendChild(svgEl('line', { x1: padL, y1: zeroY, x2: W - padR, y2: zeroY, class: 'chart-axis' }));

  const n = data.length || 1;
  const slot = plotW / n;
  const bw = Math.min(48, slot * 0.7);

  data.forEach((d, i) => {
    const cx = padL + slot * i + slot / 2;
    const x = cx - bw / 2;
    const y = d.value >= 0 ? yOf(d.value) : zeroY;
    const h = Math.abs(yOf(d.value) - zeroY);
    const fill = (colorFor && colorFor(d)) || d.color || COLOR.accent;
    svg.appendChild(svgEl('rect', { x, y, width: bw, height: Math.max(0.5, h), rx: 3, fill, class: 'chart-bar' }));
    // Value label.
    svg.appendChild(text(cx, d.value >= 0 ? y - 5 : y + h + 13, format(d.value), 'chart-value', { 'text-anchor': 'middle' }));
    // Category label (rotated for room).
    const lbl = text(cx, padT + plotH + 16, d.label, 'chart-cat', { 'text-anchor': 'end', transform: `rotate(-35 ${cx} ${padT + plotH + 16})` });
    svg.appendChild(lbl);
  });

  return mount(target, svg);
}

// Histogram of ending bankrolls with reference lines for start and mean.
export function histogramChart(target, { hist, title, startBankroll, meanEnding, format = (v) => Math.round(v) }) {
  const W = 720, H = 300;
  const padL = 48, padR = 16, padT = title ? 34 : 16, padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const svg = frame(W, H, title);
  if (title) svg.appendChild(text(W / 2, 22, title, 'chart-title', { 'text-anchor': 'middle' }));

  const bins = hist.bins || [];
  const maxC = Math.max(1, ...bins.map((b) => b.count));
  const xOf = (v) => padL + plotW * ((v - hist.min) / ((hist.max - hist.min) || 1));
  const yOf = (c) => padT + plotH * (1 - c / maxC);

  svg.appendChild(svgEl('line', { x1: padL, y1: padT + plotH, x2: W - padR, y2: padT + plotH, class: 'chart-axis' }));

  const bw = plotW / (bins.length || 1);
  bins.forEach((b) => {
    const x = xOf(b.x0);
    const y = yOf(b.count);
    const h = padT + plotH - y;
    svg.appendChild(svgEl('rect', { x: x + 0.5, y, width: Math.max(0.5, bw - 1), height: Math.max(0, h), fill: COLOR.accent, class: 'chart-bar' }));
  });

  const marker = (val, color, label) => {
    if (val == null || !isFinite(val) || val < hist.min || val > hist.max) return;
    const x = xOf(val);
    svg.appendChild(svgEl('line', { x1: x, y1: padT, x2: x, y2: padT + plotH, stroke: color, 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }));
    svg.appendChild(text(x, padT - 2, label, 'chart-cat', { 'text-anchor': 'middle', fill: color }));
  };
  marker(startBankroll, COLOR.neutral, 'start');
  marker(meanEnding, COLOR.green, 'mean');

  // x-axis min/mid/max labels.
  [hist.min, (hist.min + hist.max) / 2, hist.max].forEach((v, i) => {
    svg.appendChild(text(padL + plotW * (i / 2), padT + plotH + 16, format(v), 'chart-cat', { 'text-anchor': i === 0 ? 'start' : i === 2 ? 'end' : 'middle' }));
  });

  return mount(target, svg);
}

// Sample bankroll paths (one polyline per session) plus a start reference line.
export function pathsChart(target, { paths, title, startBankroll, format = (v) => Math.round(v) }) {
  const W = 720, H = 300;
  const padL = 52, padR = 16, padT = title ? 34 : 16, padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const svg = frame(W, H, title);
  if (title) svg.appendChild(text(W / 2, 22, title, 'chart-title', { 'text-anchor': 'middle' }));

  const allVals = paths.flat();
  let minV = Math.min(startBankroll, ...allVals);
  let maxV = Math.max(startBankroll, ...allVals);
  if (minV === maxV) { minV -= 1; maxV += 1; }
  const maxLen = Math.max(1, ...paths.map((p) => p.length - 1));
  const xOf = (i) => padL + plotW * (i / maxLen);
  const yOf = (v) => padT + plotH * (1 - (v - minV) / (maxV - minV));

  // axes
  svg.appendChild(svgEl('line', { x1: padL, y1: padT, x2: padL, y2: padT + plotH, class: 'chart-axis' }));
  svg.appendChild(svgEl('line', { x1: padL, y1: padT + plotH, x2: W - padR, y2: padT + plotH, class: 'chart-axis' }));
  // start reference
  const sy = yOf(startBankroll);
  svg.appendChild(svgEl('line', { x1: padL, y1: sy, x2: W - padR, y2: sy, stroke: COLOR.neutral, 'stroke-dasharray': '4 3' }));
  svg.appendChild(text(W - padR, sy - 3, 'start', 'chart-cat', { 'text-anchor': 'end', fill: COLOR.neutral }));

  const palette = ['#3b6ea5', '#2e8b57', '#c4843b', '#8b5fbf', '#c43b6e', '#3ba3a3', '#7a8290', '#a5683b'];
  paths.forEach((p, idx) => {
    const pts = p.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');
    svg.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: palette[idx % palette.length], 'stroke-width': 1.5, 'stroke-opacity': 0.85 }));
  });

  // y labels
  [maxV, (maxV + minV) / 2, minV].forEach((v, i) => {
    svg.appendChild(text(padL - 6, padT + (plotH * i) / 2 + 4, format(v), 'chart-cat', { 'text-anchor': 'end' }));
  });

  return mount(target, svg);
}

// Spin-history frequency chart: observed bars with per-pocket expected markers.
export function frequencyChart(target, { rows, title, colorByPocket = true }) {
  const W = 720, H = 300;
  const padL = 40, padR = 12, padT = title ? 34 : 16, padB = 56;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const svg = frame(W, H, title);
  if (title) svg.appendChild(text(W / 2, 22, title, 'chart-title', { 'text-anchor': 'middle' }));

  const maxV = Math.max(1, ...rows.map((r) => Math.max(r.observed, r.expected)));
  const yOf = (v) => padT + plotH * (1 - v / maxV);
  svg.appendChild(svgEl('line', { x1: padL, y1: padT + plotH, x2: W - padR, y2: padT + plotH, class: 'chart-axis' }));

  const n = rows.length || 1;
  const slot = plotW / n;
  const bw = Math.min(22, slot * 0.8);
  rows.forEach((r, i) => {
    const cx = padL + slot * i + slot / 2;
    const x = cx - bw / 2;
    const y = yOf(r.observed);
    const h = padT + plotH - y;
    const fill = colorByPocket
      ? (r.color === 'red' ? COLOR.red : r.color === 'green' ? COLOR.green : COLOR.black)
      : COLOR.accent;
    svg.appendChild(svgEl('rect', { x, y, width: bw, height: Math.max(0, h), fill, class: 'chart-bar' }));
    // expected marker
    const ey = yOf(r.expected);
    svg.appendChild(svgEl('line', { x1: x - 1, y1: ey, x2: x + bw + 1, y2: ey, stroke: COLOR.accent, 'stroke-width': 1.5 }));
    if (n <= 40) {
      svg.appendChild(text(cx, padT + plotH + 14, r.label, 'chart-cat', { 'text-anchor': 'middle' }));
    }
  });
  // legend
  svg.appendChild(svgEl('line', { x1: padL, y1: H - 14, x2: padL + 18, y2: H - 14, stroke: COLOR.accent, 'stroke-width': 1.5 }));
  svg.appendChild(text(padL + 24, H - 10, 'expected (uniform/fair)', 'chart-cat'));

  return mount(target, svg);
}
