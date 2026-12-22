// Shared components of the two letter layouts: pt-BR formatting, the header band, the highlights strip,
// the two exhibits (consolidated position, allocation against the profile band), the projections table,
// the recommendation blocks and tables, signature, notes and the base stylesheet. A layout module
// (editorial.mjs, guiada.mjs) only composes these; every visible word comes from the dataset.
//
// Invariant: nothing here computes a result. Figures are formatted as stated; the only arithmetic is
// bar and rail geometry and the rounding note, which compares the figures as printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.join(here, '..', 'assets');

// The XP symbol enters the page through this one constant. Set it to null to print the letters without it.
const MARK_FILE = path.join(assets, 'xp-mark.svg');

const MINUS = '−';
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// ---- formatting -------------------------------------------------------------------------------------

// Escapes for HTML and keeps "R$" on the same line as its amount (a non-breaking space, not a rewrite).
export const esc = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/R\$ (?=\d)/g, () => 'R$&nbsp;');

const decimal = value => Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = value => Number(value.toFixed(2));

// The sign follows the printed figure: a value that prints as 0,00 carries no sign.
const sign = value => (round2(value) > 0 ? '+' : round2(value) < 0 ? MINUS : '');

export const money = value => `${round2(value) < 0 ? MINUS : ''}R$&nbsp;${decimal(value)}`;
export const signedPct = value => `${sign(value)}${decimal(value)}%`;
export const pct = value => `${decimal(value)}%`;
export const signedPp = value => `${sign(value)}${decimal(value)} p.p.`;
// Table cells carry the unit in the column head, so they print bare numbers.
const num = value => `${round2(value) < 0 ? MINUS : ''}${decimal(value)}`;
const signedNum = value => `${sign(value)}${decimal(value)}`;

export function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
}

// Bold run-in: the first sentence of a note ("Metodologia.") reads as its label.
function runIn(text) {
  const cut = text.indexOf('. ');
  if (cut < 0) return esc(text);
  return `<strong>${esc(text.slice(0, cut + 1))}</strong>${esc(text.slice(cut + 1))}`;
}

// Presentation rule decided on printed values: when the printed contributions do not add to the printed
// total, the letter says so instead of silently showing a sum that does not close.
export function roundingNote(data) {
  const items = data.contributions.items;
  const printedSum = round2(items.reduce((total, item) => total + round2(item.contribution_pp), 0));
  const printedTotal = round2(data.contributions.total_pp);
  if (printedSum === printedTotal) return '';
  return data.labels.rounding_note.replace('{sum}', signedPp(printedSum)).replace('{total}', signedPp(printedTotal));
}

export const paragraphs = (list, className = '') => list.map(text => `<p${className ? ` class="${className}"` : ''}>${esc(text)}</p>`).join('\n');

// ---- assets -----------------------------------------------------------------------------------------

function fontFaces() {
  // Embedded so the built file renders the same from any folder, under file:// and with no network.
  return [300, 400, 500, 700].map(weight => {
    const data = fs.readFileSync(path.join(assets, 'fonts', `roboto-latin-${weight}-normal.woff2`)).toString('base64');
    return `@font-face{font-family:Roboto;font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${data}) format("woff2")}`;
  }).join('\n');
}

export function mark(className) {
  if (!MARK_FILE) return '';
  return fs.readFileSync(MARK_FILE, 'utf8').trim().replace('<svg ', `<svg class="${className}" `);
}

const HATCH = `<defs><pattern id="hatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)"><rect width="4" height="4" fill="#FFFFFF"/><line x1="0" y1="0" x2="0" y2="4" stroke="#000000" stroke-width="1.4"/></pattern></defs>`;

// ---- header and highlights --------------------------------------------------------------------------

export function band(data) {
  return `<header class="band">
  <div class="band-top">${mark('band-mark')}<p class="band-meta"><span class="band-period">${esc(data.period.label)}</span><span>${esc(data.letter.city)}, ${esc(longDate(data.letter.issue_date))}</span></p></div>
  <h1 class="band-title">${esc(data.letter.title)}</h1>
  <p class="band-sub">${esc(data.client.name)}</p>
  <p class="band-client">${esc(data.client.account)} · ${esc(data.profile.label)}</p>
</header>
<p class="notice-screen">${esc(data.simulation_notice)}</p>`;
}

// Six label/value cells in the pattern of the XP statement header. Without a comparable index the two
// reference cells print the dataset's "not measured" label, never a zero.
export function highlights(data) {
  const l = data.labels;
  const comparable = data.reference.comparable;
  const nd = esc(l.not_measured);
  const cells = [
    [esc(l.wealth), money(data.wealth.total)],
    [esc(l.total_invested), money(data.wealth.total_invested)],
    [esc(l.cash), money(data.wealth.cash)],
    [`${esc(l.period_return)} · ${esc(data.performance.scope_label)}`, signedPct(data.performance.return_pct)],
    [esc(l.reference), comparable ? signedPct(data.reference.return_pct) : nd],
    [esc(l.reference_difference), comparable ? signedPp(data.reference.difference_pp) : nd],
  ];
  return `<div class="highlights">${cells.map(([label, value]) => `<div class="hl"><span class="hl-label">${label}</span><span class="hl-value">${value}</span></div>`).join('')}</div>`;
}

// ---- exhibits ---------------------------------------------------------------------------------------

function exhibit(meta, inner, extraNotes = [], legend = '') {
  const foot = [meta.source, meta.note, ...extraNotes].filter(Boolean).map(text => `<p class="ex-foot">${esc(text)}</p>`).join('');
  // The title travels as the table caption: a figcaption can be left alone at the foot of a page.
  const caption = `<caption><span class="ex-title">${esc(meta.title)}</span><span class="ex-sub"><span>${esc(meta.subtitle)}</span>${legend}</span></caption>`;
  return `<figure class="exhibit">
  ${inner.replace(/(<table[^>]*>)/, `$1${caption}`)}
  ${foot}
</figure>`;
}

export const BAR_W = 84;

// Every row shares one zero and one scale, so the bars read as one chart. The zero sits where the largest
// loss and the largest gain both fit, which lets the scale use the whole width of the cell.
export function barScale(values) {
  const maxGain = Math.max(0, ...values);
  const maxLoss = Math.max(0, ...values.map(value => -value));
  const span = maxGain + maxLoss;
  const unit = span ? (BAR_W - 4) / span : 0;
  return { zero: 2 + maxLoss * unit, unit };
}

// Sign is carried by side of the axis, the signed number beside it and the fill (solid against hatched).
export function contributionBar(value, scale) {
  const { zero } = scale;
  const length = Math.abs(value) * scale.unit;
  const bar = round2(value) === 0 ? ''
    : value > 0 ? `<rect x="${zero}" y="3" width="${length.toFixed(1)}" height="10" fill="#FFC000"/>`
      : `<rect x="${(zero - length).toFixed(1)}" y="3.5" width="${length.toFixed(1)}" height="9" fill="url(#hatch)" stroke="#000000" stroke-width="0.75"/>`;
  return `<svg class="cbar" width="${BAR_W}" height="14" viewBox="0 0 ${BAR_W} 14" aria-hidden="true">${value < 0 ? HATCH : ''}${bar}<line x1="${zero}" x2="${zero}" y1="0" y2="14" stroke="#3F3F3F" stroke-width="0.9"/></svg>`;
}

export const emptyBar = scale => `<svg class="cbar" width="${BAR_W}" height="14" viewBox="0 0 ${BAR_W} 14" aria-hidden="true"><line x1="${scale.zero}" x2="${scale.zero}" y1="0" y2="14" stroke="#3F3F3F" stroke-width="0.9"/></svg>`;

// Exhibit 1: consolidated position grouped by asset class, with the month's contribution of each share.
export function positionExhibit(data) {
  const l = data.labels;
  const nd = `${esc(l.not_measured)}¹`;
  const items = data.contributions.items;
  const scale = barScale([...items.map(item => item.contribution_pp), data.contributions.total_pp]);
  const rows = [];
  for (const cls of data.allocation.classes) {
    const measuredClass = cls.period_return_pct !== null;
    // The class row of the measured class carries the stated totals (performance.gain, contributions.total_pp).
    rows.push(`<tr class="class-row"><td>${esc(cls.name)}</td><td class="num">${num(cls.position)}</td><td class="num">${pct(cls.allocation_pct)}</td>`
      + `<td class="num">${measuredClass ? signedNum(cls.period_return_pct) : nd}</td>`
      + `<td class="num">${measuredClass ? signedNum(data.performance.gain) : nd}</td>`
      + `<td class="num contrib">${measuredClass ? `<span>${signedNum(data.contributions.total_pp)}</span>${contributionBar(data.contributions.total_pp, scale)}` : `<span>${nd}</span>${emptyBar(scale)}`}</td></tr>`);
    for (const item of items.filter(i => i.asset_class === cls.name)) {
      rows.push(`<tr><td class="asset">${esc(item.name)} (${esc(item.ticker)})</td><td class="num">${num(item.end_value)}</td><td class="num">${pct(item.allocation_pct)}</td>`
        + `<td class="num">${signedNum(item.return_pct)}</td><td class="num">${signedNum(item.gain)}</td>`
        + `<td class="num contrib"><span>${signedNum(item.contribution_pp)}</span>${contributionBar(item.contribution_pp, scale)}</td></tr>`);
    }
    for (const holding of data.coverage.unmeasured.filter(h => h.asset_class === cls.name)) {
      rows.push(`<tr><td class="asset">${esc(holding.name)}</td><td class="num">${num(holding.end_value)}</td><td class="num">${pct(holding.allocation_pct)}</td>`
        + `<td class="num">${nd}</td><td class="num">${nd}</td><td class="num contrib"><span>${nd}</span>${emptyBar(scale)}</td></tr>`);
    }
  }
  const foot = `<tr class="total-row"><td>${esc(l.total)}</td><td class="num">${num(data.wealth.total_invested)}</td><td class="num">${pct(100)}</td><td class="num">${nd}</td><td class="num">${nd}</td><td class="num contrib"><span>${nd}</span>${emptyBar(scale)}</td></tr>`
;
  const table = `<table class="position">
  <colgroup><col><col style="width:12%"><col style="width:10.5%"><col style="width:12%"><col style="width:12.5%"><col style="width:${BAR_W + 44}px"></colgroup>
  <thead><tr><th>${esc(l.asset)}</th><th class="num">${esc(l.position)} (R$)</th><th class="num">${esc(l.allocation)}</th><th class="num">${esc(l.period_return)} (%)</th><th class="num">${esc(l.result)} (R$)</th><th class="num">${esc(l.contribution)} (p.p.)</th></tr></thead>
  <tbody>${rows.join('')}${foot}</tbody>
</table>`;
  const rounding = roundingNote(data);
  return exhibit(data.contributions.exhibit, table, rounding ? [rounding] : []);
}

export const RAIL_W = 120;

// Rail geometry shared by the allocation exhibit and the before/after table: one scale for every row,
// the profile band as a shaded segment, and markers drawn as shapes so they never depend on a font glyph.
export function railScale(values, width = RAIL_W) {
  const top = Math.ceil(Math.max(...values) / 10) * 10;
  return { top, width, x: value => 3 + (value / top) * (width - 6) };
}

export function rail(cls, scale, markers) {
  const { x, width } = scale;
  const marks = markers.map(marker => marker.hollow
    ? `<rect x="${(x(marker.value) - 1.5).toFixed(1)}" y="1" width="3" height="14" fill="#FFFFFF" stroke="#000000" stroke-width="1"/>`
    : `<rect x="${(x(marker.value) - 1.5).toFixed(1)}" y="0" width="3" height="16" fill="#000000"/>`).join('');
  return `<svg class="rail" width="${width}" height="16" viewBox="0 0 ${width} 16" aria-hidden="true">`
    + `<line x1="3" x2="${width - 3}" y1="8" y2="8" stroke="#BFBFBF" stroke-width="1"/>`
    + `<rect x="${x(cls.band_min_pct).toFixed(1)}" y="3" width="${(x(cls.band_max_pct) - x(cls.band_min_pct)).toFixed(1)}" height="10" fill="#BFBFBF"/>${marks}</svg>`;
}

export const SWATCH = {
  band: `<svg width="14" height="10" viewBox="0 0 14 10" aria-hidden="true"><rect x="0" y="1" width="14" height="8" fill="#BFBFBF"/></svg>`,
  solid: `<svg width="5" height="12" viewBox="0 0 5 12" aria-hidden="true"><rect x="1" y="0" width="3" height="12" fill="#000000"/></svg>`,
  hollow: `<svg width="5" height="12" viewBox="0 0 5 12" aria-hidden="true"><rect x="1" y="0.5" width="3" height="11" fill="#FFFFFF" stroke="#000000" stroke-width="1"/></svg>`,
};
export const railLegend = entries => `<span class="legend">${entries.map(([swatch, label]) => `<span>${swatch}${esc(label)}</span>`).join('')}</span>`;

export const ARROW = {
  above: `<svg class="arrow" width="9" height="8" viewBox="0 0 9 8" aria-hidden="true"><path d="M4.5 0 9 8H0Z" fill="#000000"/></svg>`,
  below: `<svg class="arrow" width="9" height="8" viewBox="0 0 9 8" aria-hidden="true"><path d="M0 0h9L4.5 8Z" fill="#000000"/></svg>`,
  within: '',
};

// Exhibit 2: each class against the profile band. Rail on a scale common to all rows, the band as a
// shaded segment and a marker at the current allocation; status is text with an arrow, never colour only.
export function allocationExhibit(data) {
  const l = data.labels;
  const classes = data.allocation.classes;
  const scale = railScale(classes.flatMap(c => [c.band_max_pct, c.allocation_pct]));
  const legend = railLegend([[SWATCH.band, l.band], [SWATCH.solid, l.allocation]]);
  const rows = classes.map(cls => `<tr><td>${esc(cls.name)}</td><td class="num">${pct(cls.allocation_pct)}</td>`
    + `<td class="num">${cls.band_min_pct}% a ${cls.band_max_pct}%</td><td class="rail-cell">${rail(cls, scale, [{ value: cls.allocation_pct }])}</td>`
    + `<td class="${cls.band_status === 'within' ? '' : 'out'}">${ARROW[cls.band_status]}${esc(data.allocation.status_labels[cls.band_status])}</td>`
    + `<td class="num">${signedNum(cls.since_purchase_pct)}</td></tr>`).join('');
  const total = data.allocation.total;
  const table = `<table class="allocation">
  <colgroup><col><col style="width:10%"><col style="width:11.5%"><col style="width:${RAIL_W + 12}px"><col style="width:19%"><col style="width:17%"></colgroup>
  <thead><tr><th>${esc(l.asset_class)}</th><th class="num">${esc(l.allocation)}</th><th class="num">${esc(l.band)}</th><th class="rail-scale"><span>0%</span><span>${scale.top}%</span></th><th>${esc(l.band_status)}</th><th class="num">${esc(l.since_purchase)} (%)</th></tr></thead>
  <tbody>${rows}<tr class="total-row"><td>${esc(l.total)}</td><td class="num">${pct(100)}</td><td></td><td></td><td></td><td class="num">${signedNum(total.since_purchase_pct)}</td></tr></tbody>
</table>`;
  return exhibit(data.allocation.exhibit, table, [], legend);
}

export function profileNote(data) {
  return `<p class="small">${esc(data.profile.objective)} ${esc(data.profile.compatible_products)}</p>`;
}

// Projections in the style of the Macro Mensal table: black head with XP yellow, projected columns shaded.
export function projectionsTable(data) {
  const p = data.scenario.projections;
  const shade = index => (p.columns[index].projected ? ' proj' : '');
  return `<div class="projections"><table class="proj-table">
  <colgroup><col>${p.columns.map(() => '<col style="width:14%">').join('')}</colgroup>
  <thead><tr><th>${esc(p.title)}</th>${p.columns.map(c => `<th class="num">${esc(c.label)}</th>`).join('')}</tr></thead>
  <tbody>${p.rows.map(r => `<tr><td>${esc(r.indicator)}</td>${r.values.map((v, i) => `<td class="num${shade(i)}">${num(v)}</td>`).join('')}</tr>`).join('')}</tbody>
</table><p class="ex-foot">${esc(p.source)}</p></div>`;
}

// ---- recommendation ---------------------------------------------------------------------------------

const STEP_KEYS = ['proposal', 'reason', 'counterpoint', 'client_action'];

export function nextStepProse(data) {
  const n = data.next_step;
  return STEP_KEYS.map(key => `<p><strong>${esc(n.labels[key])}.</strong> ${esc(n[key])}</p>`).join('');
}

export function nextStepTable(data) {
  const n = data.next_step;
  return `<table class="step"><tbody>${STEP_KEYS.map(key => `<tr><th scope="row">${esc(n.labels[key])}</th><td>${esc(n[key])}</td></tr>`).join('')}</tbody></table>`;
}

const MOVES_RAIL_W = 170;

// Printed only when the recommendation moves money; otherwise nothing takes its place. One table: each
// class before and after against its band, with the suggested moves listed under the class they change.
export function movesTables(data) {
  const n = data.next_step;
  if (!n.moves || !n.moves.length) return '';
  const l = data.labels;
  const after = Object.fromEntries(n.allocation_after.map(a => [a.name, a.pct]));
  const classes = data.allocation.classes;
  const scale = railScale(classes.flatMap(c => [c.band_max_pct, c.allocation_pct, after[c.name]]), MOVES_RAIL_W);
  const rows = classes.map(c => `<tr class="class-row"><td>${esc(c.name)}</td><td class="num">${pct(c.allocation_pct)}</td><td></td><td class="num">${pct(after[c.name])}</td>`
    + `<td class="rail-cell">${rail(c, scale, [{ value: c.allocation_pct, hollow: true }, { value: after[c.name] }])}</td></tr>`
    + n.moves.filter(m => m.class === c.name).map(m => `<tr><td class="asset">${esc(m.action)} ${esc(m.asset)}</td><td></td><td class="num">${signedNum(m.amount)}</td><td></td><td></td></tr>`).join('')).join('');
  return `<div class="moves-tables"><table class="moves">
  <colgroup><col><col style="width:9%"><col style="width:12%"><col style="width:14%"><col style="width:${MOVES_RAIL_W + 12}px"></colgroup>
  <thead><tr><th>${esc(l.asset_class)} · ${esc(l.operation)}</th><th class="num">${esc(l.current)}</th><th class="num">${esc(l.amount)} (R$)</th><th class="num">${esc(l.after)}</th><th class="rail-scale"><span>0%</span><span>${scale.top}%</span></th></tr></thead>
  <tbody>${rows}</tbody>
</table><p class="ex-foot">${railLegend([[SWATCH.band, l.band], [SWATCH.hollow, l.current], [SWATCH.solid, l.after]])}</p></div>`;
}

export function closing(data) {
  const a = data.advisor;
  return `<div class="closing">
  ${paragraphs(data.sign_off)}
  <p class="closing-word">${esc(data.letter.closing)}</p>
  <p class="signature"><strong>${esc(a.name)}</strong><span>${esc(a.role)} · ${esc(a.office)}</span><span>${esc(a.code)} · ${esc(a.contact)}</span></p>
</div>`;
}

export const notes = data => `<section class="notes">${data.notes.map(note => `<p>${runIn(note)}</p>`).join('')}</section>`;

// ---- document shell ---------------------------------------------------------------------------------

// Page furniture lives in @page margin boxes so it repeats on every printed page: the simulation notice
// and page number at the foot, a running head from page 2. CSS strings need their quotes escaped.
const cssString = text => `"${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

// Exported because qa/print.mjs derives the content area of a printed page from the same margins.
export const PAGE_MARGIN_MM = { top: 13, bottom: 16 };

function pageCss(data) {
  const head = `${data.letter.title} · ${data.period.label} · ${data.client.name}`;
  return `
@page{size:A4;margin:${PAGE_MARGIN_MM.top}mm 0 ${PAGE_MARGIN_MM.bottom}mm 0;
  @top-center{content:${cssString(head)};font:400 9pt/1 Roboto;color:#3B3838;text-align:left;vertical-align:bottom;padding:0 0 2mm;border-bottom:0.5pt solid #000000;margin:0 14mm}
  @bottom-left{content:${cssString(data.simulation_notice)};font:400 9pt/1.3 Roboto;color:#3B3838;text-align:left;vertical-align:top;padding:2.5mm 0 0 14mm;width:166mm}
  @bottom-right{content:counter(page) "/" counter(pages);font:400 9pt/1.3 Roboto;color:#3B3838;text-align:right;vertical-align:top;padding:2.5mm 14mm 0 0;width:30mm}
}
@page:first{margin-top:0;@top-center{content:none;border:0}}`;
}

const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html{background:#F0F0F0}
body{font-family:Roboto;font-weight:400;font-size:9.8pt;line-height:1.3;color:#000000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{background:#FFFFFF;width:210mm;margin:0 auto;padding-bottom:20mm}
.body{padding:0 14mm}
p{text-align:justify;hyphens:auto}
p + p{margin-top:1.4mm}
strong{font-weight:500}
.band{background:#000000;color:#FFFFFF;padding:4mm 14mm 3mm}
.band-top{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:2mm}
.band-mark{width:9mm;height:auto;color:#FFFFFF}
.band-meta{text-align:right;font-size:9pt;line-height:1.35;display:flex;flex-direction:column}
.band-period{color:#FFC000;font-size:11pt;font-weight:500}
.band-title{color:#FFC000;font-weight:700;font-size:18pt;line-height:1.1}
.band-sub{color:#FFFFFF;font-weight:300;font-size:16pt;line-height:1.2;text-align:left;margin-top:0.5mm}
.band-client{color:#FFFFFF;font-size:9pt;text-align:left;margin-top:1.5mm}
.notice-screen{margin:4mm 14mm 0;padding:2mm 3mm;background:#F2F2F2;font-size:9pt;line-height:1.4;color:#3B3838;text-align:left}
.highlights{display:grid;grid-template-columns:repeat(3,max-content) repeat(3,1fr);border-bottom:0.75pt solid #000000;margin:1.5mm 0 2mm}
.hl{display:flex;flex-direction:column;justify-content:space-between;gap:0.5mm;padding:1mm 2mm 1.5mm;border-left:0.5pt solid #BFBFBF}
.hl:first-child{border-left:0;padding-left:0}
.hl-label{font-size:9pt;line-height:1.25;color:#3B3838}
.hl-value{font-size:12pt;font-weight:300;line-height:1.15;white-space:nowrap;font-variant-numeric:tabular-nums}
.greeting{margin-bottom:1.5mm}
h2{font-weight:700;font-size:12pt;line-height:1.2;margin:2.6mm 0 1mm;break-after:avoid;page-break-after:avoid}
.exhibit{margin:2mm 0 2mm}
.exhibit caption{text-align:left;padding-bottom:1mm;break-after:avoid}
.exhibit caption span{display:block}
.ex-title{font-weight:700;font-size:10pt;line-height:1.3}
.ex-sub{font-weight:400;font-size:9pt;line-height:1.3;color:#3B3838;display:flex !important;justify-content:space-between;align-items:center;gap:4mm}
.exhibit caption .ex-sub span{display:inline}
.legend{display:inline-flex !important;gap:4mm;font-size:9pt;line-height:1.3;color:#3B3838;white-space:nowrap}
.legend span{display:inline-flex !important;align-items:center;gap:1.2mm}
.legend svg{height:9px;width:auto}
tr.total-row{break-before:avoid;page-break-before:avoid}
.arrow{display:inline-block;margin-right:1.2mm}
.ex-foot{font-size:9pt;line-height:1.35;color:#3B3838;margin-top:1mm;text-align:left;break-before:avoid;page-break-before:avoid}
.small{font-size:9pt;line-height:1.4;color:#3B3838;text-align:left}
table{width:100%;border-collapse:collapse;font-size:9.8pt;line-height:1.2}
th{font-weight:500;text-align:left;padding:1mm 1.5mm 1mm 0;border-bottom:0.75pt solid #000000;vertical-align:bottom;font-size:9pt;line-height:1.25;color:#3B3838}
td{padding:0.25mm 1.5mm 0.25mm 0;border-bottom:0.5pt solid #BFBFBF;vertical-align:middle;hyphens:manual}
tr{break-inside:avoid;page-break-inside:avoid}
thead{break-after:avoid}
.signature,.notes p{break-inside:avoid}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
th.num{white-space:normal}
td:last-child,th:last-child{padding-right:0}
.class-row td{font-weight:500;border-bottom:0.5pt solid #000000}
.position td.asset{padding-left:3mm}
.total-row td{font-weight:500;border-top:0.75pt solid #000000}
td.contrib .cbar{display:inline-block;vertical-align:middle;margin-left:2mm}
.rail{display:block}
.rail-cell{padding-right:3mm}
th.rail-scale{font-weight:400;padding-right:3mm}
th.rail-scale span{display:inline-block;width:50%}
th.rail-scale span + span{text-align:right}
td.out{font-weight:500}
.projections{margin:2.5mm 0 1.5mm;break-inside:avoid;page-break-inside:avoid}
.proj-table th{background:#000000;color:#FFC000;font-size:10pt;padding:1mm 1.5mm;border:0}
.proj-table th:first-child{padding-left:1.5mm}
.proj-table td:first-child{padding-left:1.5mm}
.proj-table td:last-child,.proj-table th:last-child{padding-right:1.5mm}
.proj-table td.proj{background:#FFF2CC}
.proj-table th.num{white-space:nowrap}

.moves-tables{margin-top:2mm;break-inside:avoid;page-break-inside:avoid}
.moves td.asset{padding-left:3mm}
.moves .rail-cell,.moves th.rail-scale{padding-left:4mm;padding-right:0}
.step{margin-top:1mm}
.step th{width:34mm;background:#F2F2F2;color:#000000;font-size:10pt;font-weight:500;padding:0.9mm 2mm;border-bottom:0.5pt solid #BFBFBF;vertical-align:top}
.step td{padding:0.9mm 0 0.9mm 2.5mm;vertical-align:top;text-align:left}
.closing{margin-top:2mm}
.closing-word{margin-top:1mm}
.signature{margin-top:1.5mm;display:flex;flex-direction:column;text-align:left;line-height:1.35;hyphens:manual}
.signature strong{font-weight:700}
.notes{margin-top:2mm;padding-top:1.5mm;border-top:0.5pt solid #000000;font-size:9pt;line-height:1.22;color:#3B3838}
.notes p + p{margin-top:0.5mm}
.notes strong{color:#000000}
@media screen{.sheet{margin:6mm auto;outline:1px solid #BFBFBF}}
/* On a phone the A4 sheet becomes the screen width and wide tables scroll inside their figure. */
@media screen and (max-width:800px){.sheet{width:100%;margin:0}.body,.band{padding-left:5mm;padding-right:5mm}.notice-screen{margin:4mm 5mm 0}.highlights{grid-template-columns:repeat(2,1fr)}.hl:nth-child(odd){border-left:0;padding-left:0}.exhibit,.projections,.moves-tables{overflow-x:auto}.exhibit table,.moves-tables table{min-width:600px}}
@media print{html{background:#FFFFFF}.sheet{width:auto;margin:0;padding-bottom:0}.notice-screen{display:none}}
`;

export function documentShell(data, { title, css, body }) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${fontFaces()}
${pageCss(data)}
${BASE_CSS}
${css}
</style>
</head>
<body>
<main class="sheet">
${body}
</main>
</body>
</html>
`;
}
