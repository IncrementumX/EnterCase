// The two-page letter as HTML, and the measure of the space left on each page. Totals and policy decisions arrive ready
// in the view (pipeline/letter_view.py). Only the bars and the ranges are drawn from the printed figures.
import { readFileSync } from 'node:fs';
import { esc, mark, parsePt, sup, link, shell } from './page.mjs';

const css = readFileSync(new URL('./letter.css', import.meta.url), 'utf8');
export const PAGE_MM = 296.65;
const cols = widths => '<colgroup>' + widths.map(width => `<col style="width:${width}%">`).join('') + '</colgroup>';
const labels = new Map([['Patrimônio', 'Patrimônio Consolidado'], ['Valor investido', 'Valor Investido'],
  ['Saldo disponível', 'Disponibilidades'], ['Renda variável Brasil', 'Ações Brasil'], ['Pós-fixado', 'Pós-Fixado']]);
const label = name => esc(labels.get(name) ?? name);
const paragraphs = text => String(text ?? '').split(/\n+/).filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('');

function header(L) {
  const [title, month] = L.title.split(' · ');
  const [client, account, profile] = L.client_line.split(' · ');
  const period = month?.replace(' de ', ' ') ?? '';
  const details = `<strong>${esc(client)}</strong>${account ? ' (' + esc(account) + ')' : ''}`;
  return `<header class="mast">${mark('logo')}<div class="period"><strong>${esc(title)}</strong>
    <span class="sep">|</span> <b>${esc(period)}</b></div>
    <div class="details">${details} <span class="sep">|</span> ${esc(profile ?? '')}</div></header>`;
}

function footer(L, number) {
  const title = L.title.replace(' · ', ' | ').replace(' de ', ' ');
  return `<footer class="folio"><span>${esc(L.demo ?? '')}</span><b>${number}</b>
    <span class="period-end">${esc(title)}</span></footer>`;
}

function highlights(H) {
  if (!H) return '';
  const { position: P, returns: R } = H;
  const items = [...R.rows.slice(0, 2), ...R.rows.slice(2).reverse()];
  const changes = items.map(([, value]) => parsePt(value));
  const low = Math.min(0, ...changes);
  const scale = Math.max(0, ...changes) - low || 1;
  const balances = P.rows.map(([k, v]) => `<div><dt>${label(k)}${sup(k === 'Valor investido' ? 1 : '')}</dt>
    <dd>${v === 'n.d.' ? '' : esc(P.unit) + ' '}${esc(v)}</dd></div>`).join('');
  const returns = items.map(([k, v], i) => {
    const width = Math.abs(changes[i]) * 100 / scale;
    const offset = (Math.min(0, changes[i]) - low) * 100 / scale;
    return `<div><dt>${label(k)}${sup(k === 'Valor investido' ? 1 : '')}</dt>
      <dd><i class="bar" style="--share:${width}%;--offset:${offset}%"></i>${i < 2 ? '<strong>' + esc(v) + '</strong>' : esc(v)}</dd></div>`;
  }).join('');
  return `<section class="portfolio-summary"><div class="closing-position"><h2>${esc(P.head)}</h2><dl>${balances}</dl></div>
    <div class="monthly-return"><h2>${esc(R.head.replace('Rentabilidade', 'Retorno'))}</h2><dl>${returns}</dl></div></section>`;
}

function position(P, notes) {
  if (!P) return '';
  // Older captures have seven columns and invested contributions.
  const current = Object.hasOwn(P, 'contribution_base');
  const total = P.rows.some(r => r.name === 'Valor investido');
  notes.push(total ? 'O valor investido exclui o caixa.' : 'A parcela apurada inclui apenas aplicações com dados suficientes.');
  if (P.rows.some(r => r.groups?.some(g => g.name === 'Ações Individuais'))) {
    notes[0] += ' O retorno das ações exclui dividendos e outros proventos recebidos.';
  }
  if (!current) notes.push(`Contribuição para o retorno ${total ? 'do valor investido' : 'da parcela apurada'}, em pontos percentuais (p.p.).`);
  else notes.push(P.contribution_base === 'opening_net_worth'
    ? 'A contribuição de cada posição para o retorno do patrimônio é medida em pontos percentuais (p.p.), com base no patrimônio inicial.'
    : 'Sem o patrimônio inicial apurado, não há contribuição em pontos percentuais (p.p.).');
  const noteId = text => {
    if (!notes.includes(text)) notes.push(text);
    return notes.indexOf(text) + 1;
  };
  function row(r, grouped = false) {
    const cash = r.name === 'Saldo disponível';
    const kind = { class: 'asset-class', group: 'asset-group', total: cash ? 'cash' : 'portfolio-total', asset: grouped ? 'position grouped' : 'position' }[r.kind];
    const note = r.ticker_note ? noteId(r.ticker_note) : r.name === 'Valor investido' || r.name === 'Parcela apurada' ? 1 : '';
    const ref = cash || r.kind === 'asset' || r.kind === 'group' ? '–' : r.ref || '–';
    const ret = cash && (!current || r.ret === '-') ? '–' : r.ret;
    return `<tr class="${kind}"><th>${label(r.name)}${sup(note)}</th><td>${esc(r.pos)}</td><td>${esc(r.pct)}</td>
      <td>${esc(ret ?? 'n.d.')}${sup(r.retNote ? noteId(P.notes[Number(r.retNote) - 1].replace('aplicação avaliada por premissa aprovada, que entra nos totais.', 'valor estimado incluído nos totais.')) : '')}</td>
      ${current ? '<td>' + esc(r.gain ?? 'n.d.') + '</td>' : ''}<td>${esc(ref)}</td><td>${esc(cash ? '–' : r.refpct || '–')}</td><td>${esc(current ? r.contrib?.replace(' p.p.', '') ?? 'n.d.' : r.contrib ?? '–')}</td></tr>`;
  }
  const blocks = [], totals = [];
  for (const r of P.rows) {
    if (r.kind === 'total') totals.push(r);
    else if (r.kind === 'class') blocks.push({ head: r, members: [] });
    else blocks.at(-1).members.push(r);
  }
  const byValue = (a,b) => parsePt(b.pos) - parsePt(a.pos);
  const body = blocks.sort((a,b) => Number(Boolean(b.head.groups)) - Number(Boolean(a.head.groups)) || byValue(a.head,b.head)).map(({head, members}) => {
    if (!head.groups) return row(head) + members.sort(byValue).map(r => row(r)).join('');
    const children = head.groups.map(group => row(group) + members.splice(0, group.count).sort(byValue).map(r => row(r,true)).join(''));
    if (members.length) throw new Error('Unassigned holdings in equity breakdown');
    return row(head) + children.join('');
  }).join('');
  return `<h2 class="performance-title">${esc(P.heading)}</h2>
    <table class="performance">${cols(current ? [27.8,11.2,9.3,8.6,10.2,9.3,10.6,13] : [33.8,13.1,9.6,8.4,10.1,11.5,13.5])}
    <thead><tr><th>Aplicação</th><th>Posição (R$)</th><th>% do<br>Patrimônio</th>${current ? '<th>Retorno<br>(%)</th><th>Resultado<br>(R$)</th>' : '<th>Retorno</th>'}<th>Referência</th>
    <th>vs.<br>Referência</th><th>Contribuição<sup>2</sup>${current ? '<br>(p.p.)' : ''}</th></tr></thead>
    <tbody>${body}</tbody><tfoot>${totals.map(r => row(r)).join('')}</tfoot></table>
    <p class="performance-source"><strong>Fonte:</strong> ${esc(P.statement ?? P.source)}${P.source.includes('Sem índice') ? ' Sem índice de referência apurado no período.' : ''}
    ${P.source.includes('Sem valor') ? 'Sem posição completa, o patrimônio e os pesos não são informados.' : ''}</p>`;
}

function macro(M) {
  const first = M.years.findIndex(y => y.endsWith('E'));
  const cell = (tag, v, i) => `<${tag}${i === first && first >= 0 ? ' class="estimate"' : ''}>${esc(v)}</${tag}>`;
  const rows = M.rows.map(([name, ...values]) => `<tr><th>${esc(name)}</th>${values.map((v,i) => cell('td', v, i)).join('')}</tr>`).join('');
  const base = 'XP, Brasil Macro Mensal, ' + M.report_date;
  const original = M.years.filter(y => y.endsWith('A') && y.slice(0,-1) !== M.actuals?.year).map(y => y.slice(0,-1));
  const source = M.actuals ? base + ' (' + [...original, 'projeções'].join(' e ') + ') e ' + M.actuals.date + ' (' + M.actuals.year + ').'
    : M.report_date ? base + '.' : M.source;
  return `<section class="market"><h2>${esc(M.heading)}</h2>${paragraphs(M.paragraph)}</section>
    ${rows ? `<section class="forecast"><h3>Projeções Macroeconômicas</h3><table>
    ${cols([37, ...M.years.map(() => 63 / M.years.length)])}<thead><tr><th>Indicador</th>
    ${M.years.map((v,i) => cell('th',v,i)).join('')}</tr></thead><tbody>${rows}</tbody></table>
    <div class="reference"><span><strong>${M.actuals ? 'Fontes' : 'Fonte'}:</strong> ${esc(source)}</span><span>A = realizado &nbsp;&nbsp; E = projeção da XP</span></div></section>` : ''}`;
}

function recommendations(R) {
  const rows = [], reasons = [], notes = [];
  R.items.forEach(([,move,value,dest,why], i) => {
    const { legs, keep, balance, classification } = R.plans?.[i] ?? { legs: [{ instrument: dest, amount: value }] };
    if (!legs.length) throw new Error('Missing proposal destination');
    const origin = balance ? 'Saldo disponível' : move;
    const mark = classification ? '*'.repeat(notes.length + 2) : '';
    if (mark) notes.push(mark + ' ' + classification);
    for (const leg of legs) rows.push(`<tr><th>${esc(origin + mark)}</th>
      <td><strong>${esc(leg.instrument)}</strong><span>${esc(leg.rate_pt ?? leg.rate ?? '')}</span></td>
      <td class="amount">${esc(leg.amount)}</td><td>${esc(leg.objective ?? '')}</td></tr>`);
    reasons.push(`<p class="reason"><strong>${esc(origin.replace('Venda integral de ', 'Venda de '))}.</strong> ${esc(why)}${keep ? ' Permanecem em conta R$ ' + esc(keep) + '.' : ''}</p>`);
  });
  const considerations = [...R.before.map(b => b.text), R.watch && 'Risco da carteira. ' + R.watch]
    .filter(Boolean).map(paragraphs).join('').replace(/<p>(Risco de mercado|Prazo e liquidez|Risco da carteira)\./g, '<p><strong>$1.</strong>');
  return `<section class="suggestions"><h2>Recomendações de Investimento</h2>
    ${rows.length ? `<p class="intro">${esc(R.intro ?? '')}</p>
    <table>${cols([25,28,15,32])}<thead><tr><th>Origem dos recursos</th><th>Aplicação sugerida*</th><th>Valor (R$)*</th><th>Objetivo</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table>${reasons.join('')}
    <div class="reference">* Valores e taxas são indicativos e podem variar até a execução.${notes.map(n => '<br>' + esc(n)).join('')}</div>` : paragraphs(R.none)}
    ${considerations ? '<h3>Ponderações</h3>' + considerations : ''}
    ${R.link_url ? `<div class="reference">Para mais detalhes, consulte as ${link(R.link_url,'carteiras de alocação recomendadas pela XP')}.</div>` : ''}</section>`;
}

function allocation(A, profile) {
  if (!A) return '';
  const after = A.has_after;
  const top = Math.max(45, ...A.rows.flatMap(r => [r.hi, parsePt(r.now), parsePt(r.after ?? '')]));
  const statuses = { abaixo: 'Abaixo da faixa', acima: 'Acima da faixa', dentro: 'Na faixa' };
  const rows = A.rows.map(r => {
    const status = statuses[after ? r.after_status : r.status] ?? (A.has_after === undefined ? r.status : null);
    if (!status) throw new Error('Missing policy status for ' + r.name);
    const style = `--axis:${top};--low:${r.lo};--high:${r.hi};--initial:${parsePt(r.now)};--projected:${parsePt(after ? r.after : r.now)}`;
    return `<tr><th>${label(r.name)}</th><td>${esc(r.now)}</td>${after ? '<td>' + esc(r.after) + '</td>' : ''}
      <td>${esc(r.band)}</td><td class="comparison"><span class="range" style="${style}"><i></i><b></b></span></td><td>${status}</td></tr>`;
  }).join('');
  const cited = A.source_link_url ? link(A.source_link_url, A.source_link_text) : esc(A.source_link_text);
  return `<section class="allocation"><div class="allocation-heading"><h2>Alocação por Classe${after ? ': Atual vs Sugerida (%)' : ' (%)'}</h2>
    <span>${esc(profile)}</span></div>
    <table class="${after ? 'projected' : 'current'}">${cols(after ? [17,11.7,15.9,16.85,21.9,16.65] : [21,16,19,24,20])}
    <thead><tr><th>Classe</th><th><i class="today"></i>${esc(A.legend.now)}</th>
    ${after ? '<th><i class="after"></i>Após ajustes</th>' : ''}<th><i class="band"></i>Faixa de referência</th>
    <th class="comparison">Comparação</th><th>Situação ${after ? 'projetada' : 'atual'}</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="reference"><strong>Fonte:</strong> ${cited}.</div></section>`;
}

function closing(C) {
  return `<section class="signoff"><p>${esc(C.line)}</p>${C.word ? '<p>' + esc(C.word) + '</p>' : ''}
    <p><strong>${esc(C.name)}</strong> | ${esc(C.role)}</p></section>`;
}

export function render(data, { spacing = 'normal', first = 'normal' } = {}) {
  const L = data.letter;
  const notes = [];
  const table = position(L.position, notes);
  const foot = notes.map((t,i) => `<p>${sup(i+1)} ${esc(t)}</p>`).join('');
  const body = `<article class="paper sheet-one ${first}">${header(L)}<div class="page-one">
    ${highlights(L.highlights)}<section class="portfolio-overview"><p class="greeting">${esc(L.greeting)}</p>
    ${paragraphs(L.opening)}<h2>${esc(L.overview.heading)}</h2>${L.overview.paragraphs.map(paragraphs).join('')}</section>
    ${table}</div><aside class="endnotes">${foot}${table ? '<p>Os totais são calculados antes do arredondamento e podem diferir da soma dos valores exibidos.</p>' : ''}<p>${esc(L.notes.map(n => n.text).join(' '))}</p></aside>${footer(L,1)}</article>
    <article class="paper sheet-two ${spacing}">${header(L)}<div class="page-two">
    ${macro(L.macro)}${recommendations(L.recs)}${allocation(L.allocation, L.client_line.split(' · ').at(-1))}
    ${closing(L.closing)}</div>${footer(L,2)}</article>`;
  return shell({ title: L.title + ' · ' + L.client_line, css, pageCss: '', body, base: false });
}

// Executed in Chromium under print media. The margin above each pinned footer is the
// remaining budget. Subtract any growth past A4 and reject overflowing cells or headers.
export function measurePages(pageMm) {
  const mm = px => px * 25.4 / 96;
  const box = el => el.getBoundingClientRect();
  if (![...document.fonts].filter(f => ['400','700'].includes(f.weight)).every(f => f.status === 'loaded')) return [];
  return [...document.querySelectorAll('.paper')].map(paper => {
    const content = paper.querySelector('.page-one, .page-two');
    const gap = box(content.nextElementSibling).top - box(content).bottom;
    if ([...paper.querySelectorAll('td,th,.mast,dd,.folio,.details,p')].some(e => e.scrollWidth > e.clientWidth + 1)) return -1;
    return mm(gap) + pageMm - mm(box(paper).height);
  });
}
