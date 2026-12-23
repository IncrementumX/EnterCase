// The HTML shell of the two printed documents, the letter and the advisor sheet, with Roboto embedded from assets/.
// BASE_CSS is the advisor sheet's stylesheet. The letter brings its own, letter.css.
// Invariant: no figure is computed here. Pieces that need geometry parse the printed string.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc, mark } from './shared.mjs';

export { esc, mark };

const here = path.dirname(fileURLToPath(import.meta.url));
const fonts = path.join(here, '..', 'assets', 'fonts');

function fontFaces() {
  return [300, 400, 500, 700].map(weight => {
    const data = fs.readFileSync(path.join(fonts, `roboto-latin-${weight}-normal.woff2`)).toString('base64');
    return `@font-face{font-family:Roboto;font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${data}) format("woff2")}`;
  }).join('\n');
}

// "+1,35 p.p." or "27,5%" -> number, for bar and rail geometry only.
export const parsePt = text => {
  const match = String(text).replace(/\./g, '').replace('−', '-').match(/[-+]?\d+(?:,\d+)?/);
  return match ? Number(match[0].replace(',', '.')) : 0;
};

export const sup = note => (note ? `<sup>${esc(note)}</sup>` : '');
export const link = (url, text) => `<a href="${esc(url)}">${esc(text)}</a>`;

export const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html{background:#EDEDED}
body{font-family:Roboto,sans-serif;font-weight:400;font-size:9.2pt;line-height:1.34;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{background:#fff;width:210mm;margin:6mm auto;outline:1px solid #C8C8C8}
.body{padding:0 14mm}
p{text-align:left;hyphens:manual}
p + p{margin-top:1.3mm}
strong{font-weight:700}
a{white-space:nowrap;color:#000;text-decoration:underline;text-decoration-color:#9A9A9A;text-underline-offset:1px}
sup{font-size:0.7em;line-height:0;vertical-align:0.35em;font-weight:400}
h2{font-weight:700;font-size:10.6pt;line-height:1.2;margin:3.4mm 0 1.2mm;break-after:avoid}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:7.8pt;line-height:1.22}
th{font-weight:500;text-align:left;vertical-align:bottom;padding:0.8mm 1.5mm 0.8mm 0;color:#3B3838;font-size:7.3pt;line-height:1.2;border-bottom:0.75pt solid #000}
td{padding:0.5mm 1.5mm 0.5mm 0;vertical-align:middle;border-bottom:0.4pt solid #E2E2E2}
td:last-child,th:last-child{padding-right:0}
tr{break-inside:avoid}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
th.num{white-space:normal;padding-left:2mm}
.caption{font-size:7.2pt;line-height:1.3;color:#3B3838;margin-top:0.8mm}
.sub{font-size:7.4pt;line-height:1.3;color:#3B3838;margin:-0.6mm 0 1.2mm}
.band{background:#000;color:#fff}
.band-title{color:#FFC000;font-weight:700}
@media screen and (max-width:800px){.sheet{width:100%;margin:0;overflow-x:auto}}
@media print{html{background:#fff}.sheet{width:auto;margin:0;outline:0}}
`;

export function shell({ title, pageCss, css, body, base = true }) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${fontFaces()}
${pageCss}
${base ? BASE_CSS : ''}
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
