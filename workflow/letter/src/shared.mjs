// Formatting shared by the letter and the advisor sheet: text escaped for HTML, amounts and shares in Brazilian Portuguese,
// and the XP mark. Invariant: nothing here computes a result. A figure is printed as it was given.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MARK_FILE = path.join(here, '..', 'assets', 'xp-mark.svg');
const MINUS = '−';

// Escapes for HTML and keeps "R$" on the same line as its amount (a non-breaking space, not a rewrite).
export const esc = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/R\$ (?=\d)/g, () => 'R$&nbsp;');

const decimal = value => Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = value => Number(value.toFixed(2));

// The sign follows the printed figure: a value that prints as 0,00 carries no sign.
export const money = value => `${round2(value) < 0 ? MINUS : ''}R$&nbsp;${decimal(value)}`;
// A share of a total is never negative, so it prints no sign.
export const pct = value => `${decimal(value)}%`;

export function mark(className) {
  return fs.readFileSync(MARK_FILE, 'utf8').trim().replace('<svg ', `<svg class="${className}" `);
}
