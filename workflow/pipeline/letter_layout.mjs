// Adapts the verified view and the checked, filled prose to the two-page renderer, letter/src/letter.mjs.
import { render, measurePages, PAGE_MM } from '../letter/src/letter.mjs';

export { measurePages, PAGE_MM };
export const NOTICE = 'Rascunho para revisão do assessor. Não enviar ao cliente sem aprovação.';
export const DEMO_NOTICE = 'DEMONSTRAÇÃO OFFLINE';
export const RESERVE_MM = 2;

// Only whitespace is negotiable. In particular, keep all seven projection rows.
export const ARRANGEMENTS = ['normal', 'compact', 'tight'].flatMap(spacing =>
  ['normal', 'tight'].map(first => ({ id: first + '/' + spacing, first, spacing, omits: [] })));

function lineAndWord(closing) {
  const found = closing.match(/^(.*[.!?])\s+([^.!?]+,)$/s);
  return found ? { line: found[1], word: found[2] } : { line: closing, word: '' };
}

const indicators = {
  growth: ['Crescimento real do PIB', '%'], unemployment: ['Taxa de desemprego no fim do ano', '%'],
  inflation: ['Inflação em 12 meses (IPCA)', '%'], interest_rates: ['Selic no fim do ano', '% a.a.'],
  exchange_rate: ['Câmbio no fim do ano (R$/US$)', ''], primary_result: ['Resultado primário do setor público (% do PIB)', '%'],
  gross_debt: ['Dívida bruta do governo geral (% do PIB)', '%'],
};

function dataset(view, filled, demo) {
  const rec = filled.recommendation;
  const [name, role] = filled.signature.split('\n');
  const projections = filled.projections ?? { years: [], rows: [] };
  const plans = view.recommendations.plans ?? [];
  if (plans.length !== rec.rows.length || !view.client_notes) throw new Error('Rebuild the letter view with facts.py');
  plans.forEach(({ legs, keep }, i) => {
    const row = rec.rows[i];
    const printed = legs.map(leg => leg.rate ? leg.instrument + ' (' + leg.rate + '): R$ ' + leg.amount
      : 'saldo disponível, até definirmos o produto na conversa: R$ ' + leg.amount);
    if (keep) printed.push('mantido em conta: R$ ' + keep);
    if (row.n !== i + 1 || printed.join('; ') !== row.destination) throw new Error('Proposal differs from verified destination');
  });
  return { letter: {
    title: view.title, client_line: view.client_line, footer: NOTICE, demo: demo ? DEMO_NOTICE : '',
    highlights: view.highlights, greeting: filled.greeting, opening: filled.opening,
    overview: { heading: view.overview_heading, paragraphs: filled.overview },
    position: view.position, notes: view.client_notes.map(text => ({ text })),
    macro: {
      ...view.scenario, paragraph: filled.scenario,
      years: projections.years.map(y => y.year + (y.projected ? 'E' : 'A')),
      rows: projections.rows.map(r => {
        const [label, suffix] = indicators[r.key] ?? [r.label, ''];
        return [label, ...r.values.map(v => v.replace('-', '−') + suffix)];
      }),
    },
    recs: {
      intro: rec.intro, none: rec.none, items: rec.rows.map(r => [String(r.n), r.movement, r.amount, r.destination, r.rationale]),
      plans, before: rec.before, watch: rec.monitoring, link_url: rec.link?.match(/https?:\/\/\S+$/)?.[0],
    },
    allocation: view.allocation,
    closing: { ...lineAndWord(filled.closing), name, role, date: view.issue_date },
  } };
}

export function renderLetter(view, filled, { demo = false, arrangement = ARRANGEMENTS[0] } = {}) {
  return render(dataset(view, filled, demo), arrangement);
}

export async function fitLetter(view, filled, { demo = false, measure }) {
  const tried = [];
  for (const arrangement of ARRANGEMENTS) {
    // Compress page one only if it is the page that needs it.
    if (arrangement.first === 'tight' && tried.at(-1)?.free[0] >= RESERVE_MM) continue;
    const html = renderLetter(view, filled, { demo, arrangement });
    const free = await measure(html);
    tried.push({ id: arrangement.id, free });
    if (free.length === 2 && free.every(mm => mm >= RESERVE_MM)) return { arrangement, html, free, tried };
  }
  return { arrangement: null, tried };
}
