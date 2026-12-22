// Advisor sheet: one internal A4 page, in Portuguese, with what a finished letter leaves to the advisor: what to settle
// before sending, what to discuss with the client, and what the reviewer and the checks flagged.
// v7.mjs calls it after the letter and its PDF are verified, in its three modes. It reads the run's facts.json and
// letter/checks.json and writes only to its own folder. No model runs and no figure is computed.
//
// What must hold:
// - A premise approved for the exercise is not a proven fact, and a reviewer without objections is not an approval.
// - No open item is dropped. One without Portuguese wording here is printed with a pointer to its source.
// - When the page is full, the last topics leave it and the sheet names them.
import fs from 'node:fs';
import path from 'node:path';
import { esc, mark, shell } from '../letter/src/mock-common.mjs';
import { money, pct } from '../letter/src/shared.mjs';

const CLASSES = JSON.parse(fs.readFileSync(new URL('./house_params.json', import.meta.url), 'utf8')).classes;
const KEY_OF = Object.fromEntries(Object.entries(CLASSES).map(([key, info]) => [info.label, key]));
const BOTTOM_MM = 10;
const FREE_MM = 297 - BOTTOM_MM - 2; // A4 less the bottom margin and 2 mm to spare

const brl = value => money(value).replace('&nbsp;', ' ');
const capital = text => text[0].toUpperCase() + text.slice(1);
const listed = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`);
const plain = name => name.replace(/ (?:Advisory|FIC|FIM|FIA|FIRF|Simples|REF|DI|CP|S\.A\.)(?=\s|$)/g, '').trim();
const day = iso => iso.split('-').reverse().join('/');
const SIDE = { over: 'acima da faixa', under: 'abaixo da faixa', in: 'na faixa' };

// ---- what to settle before sending -------------------------------------------------------------------

function beforeSending({ rule, statement_warnings: warnings, class_checks: classes }) {
  const rows = [];
  const about = id => rule.considerations.find(item => item.id === id);
  const horizon = about('horizon');
  if (horizon) {
    const moved = rule.advisor_pending.find(item => item.reason === 'second_destination');
    const after = rule.allocation_alternative;
    rows.push([`Confirmar com o cliente se o dinheiro pode ficar aplicado: ${listed(horizon.legs.map(leg => `${leg.instrument} até ${leg.until}`))}`,
      'As sugestões da carta dependem disso',
      moved && after ? `Se não puder, ${brl(moved.amount)} vão para ${listed([...new Set(after.moves.map(move => move.to_instrument))])}: ${
        listed(after.classes.map(item => `${CLASSES[item.class].label_pt} em ${pct(item.share_pct)}, ${SIDE[item.status]}`))}` : 'Rever o destino antes de enviar']);
  }
  const needs = about('commitments');
  if (needs && rule.known_expenses === null) {
    rows.push(['Perguntar por despesas já previstas e pela reserva necessária', 'O perfil não informa',
      `${brl(needs.available_on_the_day)} têm resgate no mesmo dia. Se precisar de mais, reduzir a aplicação a prazo`]);
  } else if (needs?.reserve_meets_reported_amount === false) {
    rows.push(['Rever a reserva com o cliente', `Despesas informadas: ${brl(rule.known_expenses)}`,
      `Só ${brl(needs.available_on_the_day)} têm resgate no mesmo dia`]);
  }
  for (const item of rule.holdings.filter(holding => holding.action === 'fix')) {
    const change = /replaced by (\w+) on ([\d/]+)/.exec(item.note);
    rows.push(change ? [`Corrigir o cadastro de ${item.name}: agora é ${change[1]}`, `Código trocado em ${change[2]}`, 'Necessário antes de qualquer operação com a ação']
      : [`Confirmar os dados de ${plain(item.name)}`, 'Motivo em facts.json, rule.holdings', 'Nenhuma operação com a posição até resolver']);
  }
  if (warnings.some(text => text.startsWith('profile names the client'))) {
    rows.push(['Confirmar que o perfil é do titular da conta', 'O arquivo do perfil traz só o primeiro nome', 'A recomendação inteira parte desse perfil']);
  }
  for (const item of classes) {
    rows.push([`Confirmar a classe de ${plain(item.holding)}`, 'A regra e o cálculo do retorno classificam de formas diferentes', brl(item.value)]);
  }
  for (const item of rule.advisor_pending.filter(({ reason }) => ['data_to_confirm', 'cash_shortfall', 'not_run'].includes(reason))) {
    rows.push([{ data_to_confirm: `Confirmar os dados de ${plain(item.topic)}`, cash_shortfall: 'Rever as despesas: passam do saldo disponível',
      not_run: 'Resolver a recomendação, que não foi calculada' }[item.reason], 'Motivo em facts.json, rule.advisor_pending', item.amount === null ? '–' : brl(item.amount)]);
  }
  rows.push(['Ler a carta inteira contra os fatos e aprovar', 'O revisor automático pode deixar passar um erro',
    'Sem a aprovação do assessor, a carta não sai. Toda operação depende da autorização do cliente']);
  return rows.map((row, i) => [String(i + 1), ...row]);
}

// ---- what to discuss with the client -----------------------------------------------------------------

const IN_FIRST_TABLE = ['second_destination', 'data_to_confirm', 'cash_shortfall', 'not_run'];
const NO_ACTION = 'Nenhum neste mês';
const ORDER = ['limit_breached', 'funds', 'class_above_band', 'type_absent_from_profile', 'beyond_two_proposals'];

function holdingsOf(rule, key, terms) {
  const held = rule.holdings.filter(item => item.class === key && !['sell', 'reduce', 'idle'].includes(item.action));
  const stocks = held.filter(item => item.wrapper !== 'fund').map(item => `${item.name}: ${{
    keep: item.research === 'buy' ? 'manter, o research da XP recomenda compra' : 'manter', fix: 'corrigir o cadastro', review: 'decidir, perfil e research divergem' }[item.action]
    ?? (/irregular dividends/.test(item.note) ? 'aguardar, dividendos irregulares' : 'aguardar')}`);
  const funds = held.filter(item => item.wrapper === 'fund');
  const unknown = funds.filter(item => !terms.get(item.name)).map(item => plain(item.name));
  return [...stocks, ...funds.filter(item => terms.get(item.name)).map(item => `${plain(item.name)}: resgate ${terms.get(item.name)}`),
    ...(unknown.length ? [`${listed(unknown)}: prazo de resgate desconhecido`] : [])].join('; ');
}

function toDiscuss(rule) {
  const funds = rule.considerations.find(item => item.id === 'funds');
  const terms = new Map((funds?.funds ?? []).map(fund => [fund.name, fund.redemption]));
  const rows = [];
  if (funds && !funds.in_profile) {
    const known = funds.funds.filter(fund => fund.redemption).map(fund => plain(fund.name));
    rows.push(['funds', 'Fundos fora dos produtos do perfil', `${brl(funds.value)}, ${pct(funds.share_pct)} do patrimônio`,
      `${funds.funds.length} fundos. ${known.length ? `Só ${listed(known)} tem` : 'Nenhum tem'} prazo de resgate conhecido`, 'Perguntar se a lista do perfil é exclusiva']);
  }
  for (const item of rule.advisor_pending.filter(({ reason }) => !IN_FIRST_TABLE.includes(reason))) {
    const [, label, side] = /^(.+) (above|below) its band$/.exec(item.topic) ?? [];
    const key = KEY_OF[label];
    const amount = item.amount === null ? '–' : brl(item.amount);
    const limit = item.reason === 'limit_breached' && /private credit/.test(item.topic) && rule.limits.find(({ id }) => id === 'private_credit_total');
    const failed = item.detail.split('; ').filter(part => part.includes(': ')).map(part => part.split(': ')[0] + (/no rating/.test(part) ? ', sem rating' : ''));
    const words = limit ? [listed(limit.holdings.map(plain)), 'Conferir composição e prazos de resgate'] : key && {
      class_above_band: [holdingsOf(rule, key, terms), 'Rever com o cliente no próximo contato'],
      type_absent_from_profile: ['Fundos não estão entre os produtos do perfil', 'Decidir após a resposta sobre a lista do perfil'],
      instrument_failed_filter: [`${listed(failed) || 'O produto da lista'}: não passou nos filtros de perfil, limites e dados`, NO_ACTION],
      no_instrument: ['Nenhum produto desta classe na lista do mês', NO_ACTION],
      no_money_left: ['Há produto adequado, mas o dinheiro do mês já tem outro destino na carta', NO_ACTION],
    }[item.reason];
    rows.push([item.reason, limit ? 'Crédito privado acima da boa prática' : key ? `${capital(CLASSES[key].label_pt)} ${side === 'above' ? 'acima' : 'abaixo'} da faixa` : item.topic,
      limit ? `${amount}, ${pct(limit.share_pct)} do patrimônio contra ${limit.limit_pct}%` : amount + (key ? (side === 'above' ? ' acima do teto' : ' abaixo do piso') : ''),
      ...(words ?? ['Item sem redação própria nesta ficha', 'Ler em facts.json, rule.advisor_pending'])]);
  }
  const rank = reason => (ORDER.includes(reason) ? ORDER.indexOf(reason) : ORDER.length);
  return rows.sort((a, b) => rank(a[0]) - rank(b[0]) || (a[4] === NO_ACTION) - (b[4] === NO_ACTION)).map(([, ...row]) => row);
}

// ---- reviewer and checks -----------------------------------------------------------------------------

const PASSAGES = { opening: 'Abertura', overview: 'Overview', scenario: 'Cenário', rationale: 'Justificativa', monitoring: 'Risco da carteira', before_execution: 'Antes da execução' };
const passage = field => field.replace(/^[a-z_]+/, name => PASSAGES[name] ?? name);
// Printed elsewhere on the sheet.
const PLACED = ['letter: reviewer', 'letter: length', 'letter: demonstration', 'statement: warning', 'recommendation: class', 'recommendation: advisor list'];

function alerts({ checks }) {
  const reviewer = checks.filter(item => item.code === 'letter: reviewer');
  if (!reviewer.length) throw new Error('letter/checks.json não traz o parecer do revisor');
  const out = [];
  for (const { status, detail } of reviewer) {
    const [, field, sentence, verdict] = /^([^:]+): "([\s\S]*)" \((unsupported|contradicted): /.exec(detail) ?? [];
    if (status === 'OK') out.push('Revisor automático: nenhuma frase apontada. Isso não é aprovação, e as pendências acima continuam valendo.');
    else if (verdict) out.push(`Revisor, ${passage(field)}: “${sentence}” ${verdict === 'contradicted' ? 'contradiz os fatos' : 'não tem apoio nos fatos'}. Conferir e decidir antes de enviar.`);
    else out.push('Revisor: há frases sem parecer. Ler essas frases em letter/checks.json antes de enviar.');
  }
  const length = checks.find(item => item.code === 'letter: length' && item.status === 'WARNING');
  if (length) {
    const over = [...length.detail.matchAll(/([a-z_]+(?: \w+)?) (\d+)\/(\d+)/g)].map(([, field, words, limit]) => `${passage(field)}, ${words} palavras para ${limit}`);
    out.push(`Textos acima do tamanho pedido: ${over.join('; ')}. A carta coube em duas páginas.`);
  }
  const rest = [...new Set(checks.filter(item => item.status === 'WARNING' && !PLACED.includes(item.code)).map(item => item.code))];
  if (rest.length) out.push(`Outros avisos: ${rest.join(', ')}. Ler em letter/checks.json.`);
  return out;
}

// ---- facts, premises and open data -------------------------------------------------------------------

const SIGNALS = {
  quantity_price_gap: 'quantidade × preço difere da posição', stale_quote_date: 'cota de data antiga', matured_fixed_income: 'renda fixa já vencida',
  date_mismatch: 'datas divergentes na mesma linha', statement_price_vs_market: 'preço impresso difere do mercado',
  statement_prices_match_other_date: 'preços impressos são de outra data', statement_integrity: 'extrato não fecha',
  statement_total_mismatch: 'linhas não somam os totais', duplicate_holding: 'posição repetida', applied_after_opening: 'aplicação feita depois da abertura do mês',
};

function grounds({ dates, rule, statement_warnings: warnings }) {
  const rows = [['Fato', `Posição e pesos de ${day(dates.position)}; abertura em ${day(dates.opening)}`, 'Quantidades do extrato com cotações dessas datas, não com os preços impressos nele']];
  for (const item of rule.holdings.filter(holding => holding.action === 'idle')) {
    const matured = /matured on ([\d/]+)/.exec(item.note)?.[1];
    rows.push(['Premissa', `${plain(item.name)}: ${brl(item.value)} contados como caixa`,
      `${matured ? `Vencido em ${matured}. ` : ''}A liquidação foi assumida, não comprovada`]);
  }
  const groups = { approved: [], exercise: [], info: [], open: [] };
  for (const text of warnings.filter(item => !item.startsWith('profile names the client'))) {
    const [, code, severity, status, names] = /^(\w+) \[(\w+), (?:waived by \S+ \((\w+)\)|no waiver)\]: (.+)$/.exec(text) ?? [];
    const items = names?.split(', ') ?? [];
    const where = !items.length || names === 'statement' ? '' : items.length > 4 ? ` (${items.length} posições)` : ` (${listed(items.map(plain))})`;
    const group = groups[status ?? severity] ?? groups.open;
    // Signals about the same holding share one mention of its name.
    const same = where && group.find(entry => entry.where === where);
    if (same) same.signals.push(SIGNALS[code] ?? code);
    else group.push({ where, signals: [code ? SIGNALS[code] ?? code : 'aviso sem redação própria'] });
  }
  const worded = group => capital(group.map(({ where, signals }) => listed(signals) + where).join('; '));
  if (groups.approved.length) rows.push(['Premissa', worded(groups.approved), 'Divergência do extrato, aceita por decisão do projeto, não da XP']);
  if (groups.exercise.length) rows.push(['Premissa', worded(groups.exercise), 'Divergência do extrato, aceita só neste exercício, não em uso real']);
  if (groups.info.length) rows.push(['Fato', worded(groups.info), 'Diferença pequena no extrato, abaixo do limite de materialidade']);
  if (groups.open.length) rows.push(['Pendência', worded(groups.open), 'Nenhuma decisão a aceita. Conferir no extrato']);
  return rows;
}

// ---- page --------------------------------------------------------------------------------------------

const CSS = `
.band{padding:4.4mm 14mm 3.4mm;display:flex;align-items:center;gap:5mm}
.band-mark{width:8mm;height:auto;color:#fff;flex:none}
.band-title{font-size:12.5pt;line-height:1.2}
.band-tag{margin-left:auto;color:#000;background:#FFC000;font-weight:700;font-size:7.6pt;letter-spacing:.4pt;text-transform:uppercase;padding:.8mm 2.4mm}
.demo{margin-top:3mm;border:1pt solid #000;font-weight:700;font-size:8.6pt;padding:1.2mm 2mm}
.status{margin-top:3mm;font-size:8.6pt}
h2{margin-top:3.4mm}
.t{font-size:8.2pt}
.t th{font-size:7.6pt}
.t td,.t th{padding-right:2mm}
.t td{vertical-align:top;padding-top:.8mm;padding-bottom:.8mm}
.t .lead{font-weight:500}
.left,.source{font-size:7.8pt;margin-top:1.2mm}
.source{color:#3B3838;margin-top:3mm}
ul{padding:0;list-style:none}
li{font-size:8.4pt;padding-left:3mm;position:relative;margin-top:.7mm}
li::before{content:"";position:absolute;left:.6mm;top:1.45mm;width:1mm;height:1mm;background:#FFC000;border:.4pt solid #000}
`;

const table = (columns, widths, lead, rows) => `<table class="t"><colgroup>${widths.map(width => `<col style="width:${width}%">`).join('')}</colgroup>
<thead><tr>${columns.map(name => `<th>${esc(name)}</th>`).join('')}</tr></thead>
<tbody>${rows.map(row => `<tr>${row.map((cell, i) => `<td${i === lead ? ' class="lead"' : ''}>${esc(cell)}</td>`).join('')}</tr>`).join('\n')}</tbody></table>`;

function render(sheet, hidden) {
  const shown = sheet.topics.slice(0, sheet.topics.length - hidden);
  const left = sheet.topics.slice(shown.length).map(([topic]) => topic);
  return shell({ title: sheet.title, pageCss: `@page{size:A4;margin:0 0 ${BOTTOM_MM}mm 0}`, css: CSS, body: `
<header class="band">${mark('band-mark')}<h1 class="band-title">${esc(sheet.title)}</h1><span class="band-tag">Uso interno do assessor</span></header>
<div class="body">
${sheet.demo ? '<p class="demo">DEMONSTRAÇÃO: o texto da carta veio de respostas fixas, não do modelo. Não usar em atendimento.</p>' : ''}
<p class="status">A carta passou nas verificações automáticas. <strong>Falta a aprovação do assessor.</strong> Execução ${esc(sheet.run)}.</p>
<h2>1. Pendências antes do envio</h2>
${table(['#', 'O que fazer', 'Por quê', 'Efeito'], [4, 34, 25, 37], 1, sheet.before)}
<h2>2. Assuntos para a conversa com o cliente</h2>
${shown.length ? table(['Assunto', 'Valor após as sugestões', 'Situação', 'Próximo passo'], [22, 22, 33, 23], 0, shown) : '<p>Nenhum nesta execução.</p>'}
${left.length ? `<p class="left"><strong>Não couberam ${left.length}:</strong> ${esc(left.join('; '))}. Lista completa em facts.json, rule.advisor_pending.</p>` : ''}
<h2>3. Revisor e verificações</h2>
<ul>${sheet.alerts.map(text => `<li>${esc(text)}</li>`).join('')}</ul>
<h2>4. Fato, premissa ou pendência nos dados</h2>
${table(['Tipo', 'O que é', 'Base'], [11, 52, 37], 0, sheet.grounds)}
<p class="source">Fonte completa: facts.json (rule, statement_warnings, class_checks) e letter/checks.json desta execução. Esta ficha não vai ao cliente.</p>
</div>` });
}

// Prints the sheet to <out>/advisor_sheet.pdf and returns the path. The file is written only after the one-page check, so
// a failure leaves nothing behind that could pass for a sheet.
export async function writeAdvisorSheet({ facts, checks, run, out, chromium }) {
  if (checks?.verdict !== 'READY') throw new Error('a carta não está READY');
  for (const [name, value] of Object.entries({ 'rule.advisor_pending': facts.rule?.advisor_pending, 'rule.considerations': facts.rule?.considerations,
    'rule.holdings': facts.rule?.holdings, statement_warnings: facts.statement_warnings, class_checks: facts.class_checks })) {
    if (!Array.isArray(value)) throw new Error(`facts.json não traz ${name}`);
  }
  if (facts.rule.known_expenses === undefined) throw new Error('facts.json não traz rule.known_expenses');
  const sheet = { title: `Ficha do assessor · ${capital(facts.dates.month_pt)}`, run, demo: checks.demo === true,
    before: beforeSending(facts), topics: toDiscuss(facts.rule), alerts: alerts(checks), grounds: grounds(facts) };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
    await page.emulateMedia({ media: 'print' });
    for (let hidden = 0; ; hidden += 1) {
      if (hidden > sheet.topics.length) throw new Error('a ficha não cabe em uma página');
      await page.setContent(render(sheet, hidden), { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      if (await page.evaluate(() => document.querySelector('.sheet').getBoundingClientRect().height) * 25.4 / 96 <= FREE_MM) break;
    }
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
    if (pages !== 1) throw new Error(`a ficha saiu com ${pages} páginas`);
    const file = path.join(out, 'advisor_sheet.pdf');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(file, pdf, { flag: 'wx' });
    return file;
  } finally {
    await browser.close();
  }
}
