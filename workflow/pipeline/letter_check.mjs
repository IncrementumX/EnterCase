// Checks of the writer's reply and the assembly of the letter: the one source for the two places that use it.
// finish.mjs imports it before printing the letter; build_graph.mjs copies this file's text, after
// scenario_check.mjs, into the graph's Code node "Letter check and fill", so the verdict is visible in Rivet
// right after the writer (DEC-32). One source, so the graph and the finish step cannot disagree.
//
// Who writes what (DEC-42). Code writes every figure, the tables (projections, proposals), the conditions the rule
// attaches, the greeting and the signature. The writer writes the prose: opening, overview, scenario, the rationale of
// each proposal, the considerations before execution, what stays in monitoring, with a fixed sign-off, every figure bound
// to a reference (DEC-20). Where a part of a field has one right wording, code writes it into the field (codeText): the
// overview's paragraphs, the scenario's dated projections and the horizon's single approved alternative.
//
// What code checks (DEC-43): only what has one right answer. The reply's shape for the month's situation, every
// reference in its own scope, every typed figure traced to the reference of what its sentence names (bindTyped), no unit
// left without its figure, explicit promise patterns and no technical reference in the letter (C1). Each of these stops the
// letter. Whether a sentence is supported by the facts is the reviewer node's question: it warns the advisor and never
// stops the letter. A valid reference can still be misinterpreted in prose.
//
// Because the text runs inside a Rivet Code node, this file imports nothing and every "export" starts its line
// (build_graph.mjs removes that word and nothing else). It reads no file: the caller hands in the texts, and
// scenario_check.mjs as the "verifier", since nothing can be imported here.

const MARKER = /\[\[([a-z0-9_]+)\]\]/g;
// Portuguese phrasings of a promise: a gain, protection or the client's own money guaranteed. A guarantee of access on
// the day passes, and so does a denial ("não há garantia", "nenhuma aplicação garante"). Most promises use none of
// these words: finding them is the reviewer's work.
const DENIED = String.raw`(?<!(?<!\p{L})(?:não(?!\s(?:só|apenas|somente)\s)|nem|sem|nenhum\p{L}*|nada|ninguém)\s(?:\p{L}+\s){0,2})`;
const GAIN = 'retorno|rentabilidade|rendimento|ganho|lucro|resultado|valorização';
const PROMISE = new RegExp([
  // "garante, até o vencimento, a rentabilidade", "garantindo proteção contra a inflação"
  DENIED + String.raw`(?:garant(?!idor)|assegur)(?!\p{L}*\s(?:o\s)?(?:acesso|resgate))\p{L}*(?:,[^.;,]{0,40},)?[^.;,]{0,40}?(?:${GAIN}|render|prote[çgj]|segurança|patrimônio|preserva|poder (?:de compra|aquisitivo))`,
  // "o retorno é garantido", "o seu capital fica garantido"
  String.raw`(?:${GAIN}|capital|dinheiro|poder de compra)[^.;,]{0,40}?\s` + DENIED + '(?:garantid|assegurad)[oa]',
  DENIED + String.raw`(?:retorno certo|sem riscos?(?!\p{L})|certeza de (?:ganho|retorno))`,
].join('|'), 'iu');
// Figures come by reference, so a unit or a term left alone in the prose has lost its own: "resgate em D+".
const BARE_UNIT = /.{0,30}(?:(?<![\p{L}\p{N}])[Dd]\s?\+(?!\s?\p{Nd})|(?<!\p{Nd}\s?)(?:%|p\.\s?p(?!\p{L}))|R\$(?!\s?\p{Nd})).{0,15}/u;
const CLOSING = 'Estamos à disposição. Atenciosamente,';
// A reference of the build that must never reach a client (C1): a decision or issue code, a file name, a field or
// marker name, an engine term.
const TECHNICAL = /\b(?:DEC|E|RET)-\d+\b|\b[\w-]+\.(?:json|csv|py|mjs|md|txt|html|pdf)\b|\b[a-z]+(?:_[a-z0-9]+)+\b|\[\[|\]\]|\b(?:publishable|withheld|reclassified|covered_return)\b/;
const SIGNATURE_TITLE = 'Assessor de investimentos';
// A figure of a class or a holding that can explain the month.
const FACTOR = /^(?:class|holding)_\w+_(?:return|result|against|contribution)$/;
const SITUATIONS = ['proposal', 'no_proposal', 'partial'];
// The part of the page budget a prompt can hold (L10): words per writer field. Page two carries the introduction, two tables
// and the terms of each product, and these limits leave it room for a modest overrun (measured with the page's own
// renderer). The prompt states each limit (build_graph.mjs reads this table); a field over it is a warning, since the
// layout measures the page. Overview, rationale and before_execution: per item. The scenario counts code's first sentence.
export const WORD_LIMITS = { opening: 35, overview: 45, scenario: 65, rationale: 30, before_execution: 45, monitoring: 35 };
// What each situation's prompt asks for (build_graph.mjs).
const FIELDS = {
  proposal: ['opening', 'overview', 'scenario', 'rationale', 'before_execution', 'monitoring', 'closing'],
  no_proposal: ['opening', 'overview', 'scenario', 'monitoring', 'closing'],
  partial: ['opening', 'overview', 'scenario', 'closing'],
};

class LetterStop extends Error {}

// A model reply must be one JSON object. A reply wrapped in a ```json fence is accepted and reported as fenced;
// anything else throws with what was found.
export function parseObject(text) {
  let body = String(text ?? '').trim();
  const fenced = body.match(/^```(?:json)?\s*\n([\s\S]*?)\n?```$/);
  if (fenced) body = fenced[1];
  let value;
  try { value = JSON.parse(body); } catch (err) { throw new Error(`reply is not the JSON object requested (${err.message}); start: ${JSON.stringify(body.slice(0, 80))}`); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`reply is not the JSON object requested (not an object); start: ${JSON.stringify(body.slice(0, 80))}`);
  return { value, fenced: Boolean(fenced) };
}

// The first technical reference in a text, or null (C1). Also run by finish.mjs on the whole page.
export function technicalReference(text) {
  return String(text ?? '').match(TECHNICAL)?.[0] ?? null;
}

// The same allowlists drive prompt selection and authorization. The full catalog remains for audit.
// Keep self-contained: the graph builder embeds this function in the context node as well.
export function referenceScopes(writer, table) {
  const select = (markers, accept) => Object.fromEntries(Object.entries(markers ?? {}).filter(([key]) => accept(key)));
  const { month, position_date, profile, report_date, letter_year } = writer.letter.markers;
  const year = letter_year.value;
  const projected = table.years.some(y => y.year === year && y.projected);
  const scenario = { report_date, profile, letter_year };
  if (writer.letter.markers.report_month && report_date.value.endsWith(year)) scenario.report_month = writer.letter.markers.report_month;
  for (const link of Object.values(writer.scenario.links)) Object.assign(scenario, link.markers);
  for (const topic of ['growth', 'inflation', 'interest_rates', 'exchange_rate']) {
    const key = `proj_${topic}_${year}`;
    if (projected && table.markers[key] && (topic !== 'exchange_rate' || writer.scenario.links[topic]?.held)) scenario[key] = table.markers[key];
  }
  // The result is on net worth, and the return of the invested part can stand beside it under its own name. Without a complete
  // position the result is of what was measured.
  const result = writer.overview.markers.portfolio_result ? 'portfolio_result|invested_return' : 'invested_(?:result|gain)';
  const inOverview = new RegExp('^(?:' + result + '|(?:cdi|ibov)_move|available_balance(?:_share)?|cash_in_account|matured_(?:amount|holding))$');
  // The investments the letter trades can be named anywhere. Their figures belong to the rationale of their own proposal.
  const traded = Object.assign({}, ...writer.proposals.items.map(item => select(item.markers, key => /_(holding|product_\d+)$/.test(key))));
  const scopes = {
    opening: { month, position_date },
    overview: { month, ...select(writer.overview.markers, key => inOverview.test(key)), ...writer.portfolio.markers, ...traded },
    scenario: { ...scenario, ...traded }, closing: {}, monitoring: { ...writer.monitoring?.markers, ...traded },
  };
  for (const item of writer.proposals.items) {
    scopes[`rationale ${item.n}`] = { profile, ...(item.trigger === 'apply_balance' ? select(writer.overview.markers, key => key === 'available_balance') : {}), ...item.markers };
  }
  for (const item of writer.before_execution) {
    scopes[`before_execution ${item.id}`] = select(item.markers, key => key.startsWith('horizon_otherwise_'));
  }
  return scopes;
}

// Full trace catalog. Only references authorized by referenceScopes can enter the prose.
export function catalogOf(writer, projections) {
  const out = {};
  const add = markers => Object.entries(markers ?? {}).forEach(([name, m]) => { out[name] = m; });
  add(writer.letter?.markers);
  add(writer.overview?.markers);
  add(writer.portfolio?.markers);
  Object.values(writer.scenario?.links ?? {}).forEach(link => add(link.markers));
  (writer.proposals?.items ?? []).forEach(item => add(item.markers));
  (writer.before_execution ?? []).forEach(item => add(item.markers));
  add(writer.monitoring?.markers);
  add(projections);
  return out;
}

// ---- what code writes into the writer's fields ---------------------------------------------------------------
// The context node identifies what is already covered without showing finished prose as an example to copy.
// codeText inserts the same clauses with markers before validation, filling, tracing and review.
// Keep each self-contained: build_graph.mjs also embeds them in the context node.

// The letter's first sentence, when the month was measured whole.
export function openingText() {
  return 'Apresentamos a seguir a evolução do seu patrimônio em [[month]], bem como as considerações da nossa equipe sobre a composição da sua carteira.';
}

// The paragraph that opens the overview of a month measured whole: the result and, beside it, the indices, with no claim
// that the portfolio beat them. The writer comments below it. A month measured only in part is the writer's to word, and
// a withheld one prints the engine's sentence.
export function overviewParagraphs(writer, refs) {
  if (!writer.overview.full_month) return;
  const result = refs.portfolio_result ? '[[portfolio_result]]'
    : refs.invested_result && 'Em [[month]], [[invested_result]]' + (refs.invested_gain ? ' ([[invested_gain]])' : '');
  if (!result) return;
  const indices = ['cdi_move', 'ibov_move'].filter(key => refs[key]).map(key => '[[' + key + ']]');
  return [result + '.' + (indices.length ? ' No mesmo período, ' + indices.join(' e ') + '.' : '')];
}

// The scenario's first sentence: XP's report, by its publication date, and its projections for the letter year, each
// indicator by the key of its own row. The year is named by its marker: "this year" would mean another year to a
// client who reads the letter after the turn of the year. Without a projection for that year there is no sentence,
// and the writer explains the gap.
export function scenarioLead(writer, scope) {
  const year = writer.letter.markers.letter_year.value;
  const clauses = [['growth', 'crescimento do PIB de ', ''], ['inflation', 'IPCA de ', ''], ['interest_rates', 'Selic de ', ' ao fim do ano']]
    .filter(([topic]) => Object.hasOwn(scope, 'proj_' + topic + '_' + year))
    .map(([topic, before, after]) => before + '[[proj_' + topic + '_' + year + ']]' + after);
  if (!clauses.length || !Object.hasOwn(scope, 'report_date')) return;
  const list = clauses.length > 1 ? clauses.slice(0, -1).join(', ') + ' e ' + clauses.at(-1) : clauses[0];
  if (scope.report_month) return 'Em [[report_month]], a XP projetava para [[letter_year]] ' + list + '.';
  return 'No relatório publicado em [[report_date]], a XP projeta para [[letter_year]] ' + list + '.';
}

// The horizon's supplement when one approved alternative serves every product with a term. Otherwise there is none,
// and the writer names every distinct alternative, or asks the advisor to confirm access where there is none.
export function horizonAlternative(writer, scope) {
  const horizon = (writer.before_execution ?? []).find(c => c.id === 'horizon');
  if (!horizon) return;
  // Link by leg ID even when only some instruments have an approved alternative.
  const keys = Object.keys(horizon.markers).filter(key => key.startsWith('horizon_product_'))
    .map(key => key.replace('horizon_product_', 'horizon_otherwise_'));
  const fallback = scope[keys[0]]?.value;
  const legs = (writer.proposals?.items ?? []).flatMap(item => item.destinations).filter(d => d.until);
  if (!fallback || legs.length !== keys.length || !legs.every(d => d.otherwise === fallback)
      || !keys.every(key => scope[key]?.value === fallback)) return;
  // Every key names the same product, so the first in order stands for all of them. The alternative takes the money
  // when it is applied, in place of the products with a term: the sentence must not read as a way out of them later.
  const instead = keys.length > 1 ? 'das aplicações a prazo' : 'dessa aplicação';
  return 'Se você precisar do dinheiro em um prazo menor, podemos optar desde o início por [[' + [...keys].sort()[0] + ']] em lugar ' + instead + '.';
}

const text = value => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

// Assemble the fixed opening and performance lead before the advisor commentary, the
// scenario's first sentence before the writer's continuation, the horizon's alternative as that condition's text.
// What the writer put where code writes is not printed and is named in "replaced"; so is a copy of code's sentences
// opening the writer's text, with their markers or as the client reads them. With an exposure measured, the
// outlook's implications are the writer's: an empty continuation stays empty and the field check stops it. With none,
// code's sentence can stand alone, for an empty or absent scenario; a scenario that is not text still stops. "lead" is
// the sentence when it opens the scenario.
function codeText(letter, writer, scopes) {
  const reply = { ...letter };
  const replaced = [];
  const own = (value, printed, scope, field) => {
    let rest = text(value);
    for (const sentence of printed.split(/(?<=\.)\s/)) {
      const copy = [sentence, sentence.replace(MARKER, (_, key) => scope[key].value)].find(form => rest.startsWith(form));
      if (copy) [rest] = [rest.slice(copy.length).trim(), replaced.push(field + ' "a copy of code\'s own sentence"')];
    }
    return rest;
  };
  const opened = overviewParagraphs(writer, scopes.overview);
  if (writer.overview.full_month && text(letter.opening)) replaced.push('opening');
  if (writer.overview.full_month) reply.opening = openingText();
  // Without a comment the overview stays empty and the field check stops it.
  if (opened && Array.isArray(letter.overview)) {
    const comment = letter.overview.map(p => own(p, opened[0], scopes.overview, 'overview')).filter(Boolean);
    reply.overview = comment.length ? [...opened, ...comment] : [];
  }
  let lead = scenarioLead(writer, scopes.scenario);
  if (lead) {
    const continuation = own(letter.scenario, lead, scopes.scenario, 'scenario');
    if (continuation) reply.scenario = lead + ' ' + continuation;
    else if (!Object.keys(writer.scenario.links).length && typeof (letter.scenario ?? '') === 'string') reply.scenario = lead;
    else [reply.scenario, lead] = ['', undefined];
  }
  const alternative = writer.situation === 'proposal' && horizonAlternative(writer, scopes['before_execution horizon'] ?? {});
  if (alternative) {
    const entries = Array.isArray(letter.before_execution) ? letter.before_execution : [];
    if (entries.some(entry => entry?.condition === 'horizon')) replaced.push('before_execution "horizon"');
    reply.before_execution = [...entries.filter(entry => entry?.condition !== 'horizon'), { condition: 'horizon', text: alternative }];
  }
  return { reply, replaced, lead, opened: opened?.length ?? 0 };
}

// ---- a fact typed in place of its reference -------------------------------------------------------------------
// The writer is asked for references. A fact it types instead is accepted only as one of them (DEC-20): the same number,
// unit and sign, in a reference of the passage that measures what the sentence names. The same number of something else,
// or of nothing the sentence names, stays loose, and a loose digit stops the letter.
const FIGURE = /(?<![\p{L}\p{N}_/])(?:(D)\s?\+\s?|(\+\s?|[−-])?(?:(R\$)\s?)?)(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)(?:\s?(%)(\sdo CDI)?|\s?(p\.\s?p\.?|pontos? percentua(?:l|is)))?(?![\p{L}\p{N}_/])/gu;
const figuresOf = value => [...value.matchAll(FIGURE)].map(m => ({ at: m.index, end: m.index + m[0].length, cdi: Boolean(m[6]), sign: (m[2] ?? '').trim().replace('-', '−'),
  unit: m[1] ? 'D+' : m[3] ?? m[5] ?? (m[7] ? 'p.p.' : ''), number: Number(m[4].replace(/\./g, '').replace(',', '.')) }));
// What a reference measures: its key without the measure.
const ownerOf = key => key.replace(/^(cash_in_account|idle_ceiling)$/, 'available_balance').replace(/^(proj_\w+)_\d{4}$/, '$1').replace(/^(proposal_\d+)_(?:product|weight|rate|amount)(_\d+)$/, '$1$2')
  .replace(/_(?:name|share|weight|return|result|gain|against|contribution|after|target|band|ceiling|guide|value|amount|holding|redemption|mandate)$/, '');
// How a sentence names what has no proper name. A holding and a product go by theirs.
const NAMED = Object.entries({ class_br_equity: 'ações|renda variável', class_global_equity: 'ações globais|renda variável global', class_global_fixed_income: 'renda fixa global', class_listed_funds: 'fundos listados',
  class_post_fixed: 'pós-fixad', class_pre_fixed: 'prefixad', class_inflation: 'inflação', class_multimarket: 'multimercado', class_alternatives: 'alternativ', available_balance: 'saldo|caixa|disponibilidades',
  private_credit: 'crédito privado', funds: 'fundos', invested: 'investid', matured: 'vencid', proj_growth: 'PIB|atividade', proj_inflation: 'IPCA|inflação', proj_interest_rates: 'Selic|juros' });
const EARNED = /(?<!\p{L})(?:rend(?:eu|eram|er?(?!\p{L}))|retorn|rentabil|valoriz|subi[ur])/iu;
const LIMITED = /(?<!\p{L})(?:teto|limite|m[áí][xn]im|piso|alvo|meta(?!\p{L})|faixa|prática|recomend|refer[êe]nc|acima|abaixo|superior|inferior|supera|exced|ultrapass|até(?!\p{L}))/iu;
const WEIGHED = /(?<!\p{L})(?:represent|pes[aoe]|patrimônio|carteira|fatia|parcela|teto|limite|faixa)/iu;

// What the passage can name, as [owner, pattern]. A name of another passage's subject counts too: a figure beside it is not
// this passage's. The first word of a name is enough where only one subject of the passage opens with it.
function subjectsOf(writer, allowed) {
  const own = new Set(Object.keys(allowed).map(ownerOf));
  const names = Object.entries(catalogOf(writer)).filter(([key]) => /^(holding_\w+_name|matured_holding|proposal_\d+_product_\d+)$/.test(key)).map(([key, { value }]) => [ownerOf(key), value]);
  const first = name => name.split(' ')[0];
  const whole = forms => new RegExp('(?<![\\p{L}\\p{N}_])(?:' + forms.map(form => form.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}_])', 'giu');
  const stem = words => new RegExp('(?<!\\p{L})(?:' + words + ')\\p{L}*', 'giu');
  return [...NAMED.filter(([owner]) => own.has(owner) || owner.startsWith('class_')).map(([owner, words]) => [owner, stem(words)]),
    ...names.map(([owner, name]) => [owner, whole([name, name.replace(/\s\d{4}$/, ''), ...(own.has(owner) ? name.match(/\p{L}+\d+/gu) ?? [] : []),
      ...(own.has(owner) && !names.some(([other, n]) => other !== owner && own.has(other) && first(n) === first(name)) ? [first(name)] : [])])]),
    // The clause on why a holding does not fit is about its longest words, not about the company: "dividendos".
    ...Object.keys(allowed).filter(key => key.endsWith('_fit')).map(key => [key, stem(allowed[key].value.match(/\p{L}{7,}/gu)?.join('|') ?? '(?!)')])];
}

// Binds the typed figures of one passage. "heading" is what the page prints right before it. Returns the text, with the
// reference in place of a figure it prints whole; "loose", the same text without the figures that found theirs; "bound", the
// pairs [typed, key].
function bindTyped(piece, allowed, writer, heading) {
  const lead = heading ? heading + ' ' : '', source = lead + piece;
  const hidden = source.replace(MARKER, marker => '§'.repeat(marker.length));
  const subjects = subjectsOf(writer, allowed);
  const facts = Object.entries(allowed).map(([key, { value }]) => ({ key, value, owner: ownerOf(key), figures: figuresOf(value.replace(/\//g, ' ')), alone: !value.replace(FIGURE, '').trim() }));
  // Where the text names a subject, by its words or by one of its references. The longest name wins; one name can be of two.
  const mentions = [...[...source.matchAll(MARKER)].map(m => [ownerOf(m[1]), m]).filter(([owner]) => subjects.some(([known]) => known === owner)),
    ...subjects.flatMap(([owner, pattern]) => [...hidden.matchAll(pattern)].map(m => [owner, m]))]
    .map(([owner, m]) => ({ owners: [owner], at: m.index, end: m.index + m[0].length })).sort((a, b) => a.at - b.at || b.end - a.end)
    .reduce((kept, m) => { const last = kept.at(-1); if (last && last.at === m.at && last.end === m.end) last.owners.push(...m.owners); else if (!last || m.at >= last.end) kept.push(m); return kept; }, []);
  // Figures of one kind in a row are one statement: "2022, 2023 e 2024", "de 23,61% para 22,75%". One subject answers for all.
  const units = figuresOf(hidden).filter(f => f.at >= lead.length && !mentions.some(m => f.at < m.end && f.end > m.at)).reduce((rows, f) => {
    const last = rows.at(-1)?.at(-1);
    if (last?.unit === f.unit && /^(?:,|\s?[–-]|,?\s(?:e|a|até|ou|nem|para))?\s?(?:(?:em|de|d?os)\s)?$/.test(hidden.slice(last.end, f.at))) rows.at(-1).push(f); else rows.push([f]);
    return rows;
  }, []);
  // The clause, then the clauses it is coordinated with, then the sentence.
  const cuts = pattern => [...hidden.matchAll(pattern)].map(m => [m.index, m.index + m[0].length]);
  const sentences = cuts(/(?<=[.!?][”")]?)\s+(?=[\p{Lu}\d§“"])/gu), groups = [...sentences, ...cuts(/[;:]|,?\s(?:enquanto|mas|porém|já)\s|,\s+e\s/gu)];
  const clauses = [...groups, ...cuts(/,(?!\d)|[()—–]|\s(?:e|contra)\s/gu)];
  const around = (list, from, to) => [Math.max(0, ...list.map(([, end]) => end).filter(end => end <= from)), Math.min(hidden.length, ...list.map(([start]) => start).filter(start => start >= to))];
  const named = (from, to) => mentions.filter(m => m.at >= from && m.end <= to);
  const pairs = [];
  for (const unit of units) {
    const from = unit[0].at, to = unit.at(-1).end;
    const sentence = hidden.slice(...around(sentences, from, to)), clause = hidden.slice(...around(clauses, from, to));
    // "Rendeu 5%" is a return and "representa 5%" a weight. A limit is one only after a word that says so, and "o teto de 10%"
    // is nothing else.
    const opening = hidden.slice(around(groups, from, to)[0], from), limited = /(?:teto|limite|máximo|piso|alvo|meta)\s(?:d[ao]\s\p{L}+\s)?de\s$/iu.test(opening);
    const earned = EARNED.test(clause), weighed = WEIGHED.test(clause);
    const measured = key => (/_(target|band|ceiling|guide)$/.test(key) ? LIMITED.test(opening) : !limited && (earned === weighed || earned === /_(return|against|rate_\d+)$/.test(key)));
    const same = (typed, fact) => typed.unit === fact.unit && typed.number === fact.number && (typed.sign ? typed.sign === fact.sign : fact.sign !== '−')
      && (typed.cdi === fact.cdi || (fact.cdi && /CDI/.test(sentence)));
    // The references of a subject that state every figure of the unit: one that states them all, or one for each.
    const claim = owner => {
      const own = facts.filter(fact => fact.owner === owner && !(/^não\s/.test(fact.value) && !/(?<!\p{L})(?:não|nem|nunca|sem|nenhum\p{L}*)(?!\p{L})/iu.test(sentence))
        && (unit[0].unit !== '%' || measured(fact.key)));
      const states = (fact, typed) => fact.figures.some(figure => same(typed, figure));
      const all = unit.length > 1 && own.find(fact => unit.every(typed => states(fact, typed)));
      const found = unit.map(typed => all || (own.find(fact => fact.alone && states(fact, typed)) ?? own.find(fact => states(fact, typed))));
      return found.every(Boolean) && found;
    };
    // The nearest subject of a kind answers for its kind: "a NTN-B, 22,34%, e o Tesouro Selic, 22,34%" is not the NTN-B twice.
    const pick = list => {
      const kinds = new Set();
      for (const owner of list.flatMap(m => m.owners)) {
        const [kind] = owner.split('_'), found = !kinds.has(kind) && claim(owner);
        if (found) return found;
        kinds.add(kind);
      }
      return null;
    };
    // The subject comes before its figure, or right after it where nothing came before. A clause that names one decides, and so
    // does a name the figure stands against: "LREN3 (+0,97 p.p.)".
    const resolve = () => {
      const beside = named(0, from).at(-1);
      if (beside && /^\s*[(:–—]?\s*$/.test(hidden.slice(beside.end, from))) return pick([beside]);
      for (const list of [clauses, groups, sentences]) {
        const [start, end] = around(list, from, to), before = named(start, from).reverse();
        if (before.length) return pick(before);
        const after = pick(named(to, end));
        if (after) return after;
      }
      // "O fundo tem 19,79%": the subject is in the sentence before. A bare year needs it in its own.
      return unit[0].unit ? pick(named(0, from).slice(-1)) : null;
    };
    const found = resolve();
    if (found) unit.forEach((typed, i) => pairs.push({ ...typed, key: found[i].key, alone: found[i].alone }));
  }
  let printed = source, loose = source;
  for (const { at, end, key, alone } of pairs.sort((a, b) => b.at - a.at)) {
    if (alone) printed = printed.slice(0, at) + '[[' + key + ']]' + printed.slice(end);
    loose = loose.slice(0, at) + (alone ? '[[' + key + ']]' : '…') + loose.slice(end);
  }
  return { text: printed.slice(lead.length), loose: loose.slice(lead.length), bound: pairs.reverse().map(({ at, end, key }) => [source.slice(at, end), key]) };
}

// Every string a letter prints: the values of its fields, not the keys that only route them (an id, a row's key).
const printedStrings = value => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(printedStrings)
  : value && typeof value === 'object' ? Object.entries(value).filter(([key]) => !['id', 'key', 'n'].includes(key)).flatMap(([, v]) => printedStrings(v)) : []);

// Checks the writer's reply against its input and assembles the letter.
//   letter   the writer's parsed object
//   table    the verified projections table: { years, rows }, and its markers
//   writer   the writer's input (facts.py): situation, sections, the proposals table
// Returns { verdict: 'READY' | 'STOPPED', checks, filled, used }. Every check that ran is in "checks" with OK,
// WARNING or STOPPED; the first STOPPED ends the checking, and "filled" exists only when READY.
//
// "diagnose" reads a stopped reply offline (diagnose.mjs); the graph and the print step never set it. A check that
// stops records it and the checking goes on, so one reading lists the stops of the reply as written instead of the
// first. A field without usable text, or whose markers cannot be read, is left out of the checks after its own, so its
// stop is not repeated as a missing reference or a typed digit. The letter is assembled only when nothing stopped, so
// the two checks made on the assembled letter (technical reference, fixed closing) wait for that. The first stop is
// the one production gives.
export function checkAndFill({ letter: reply, table, markers: projections, writer, diagnose = false }) {
  const checks = [];
  const record = (code, status, detail) => checks.push({ code, status, detail });
  const halt = (code, detail) => { record(code, 'STOPPED', detail); throw new LetterStop(detail); };
  // The same stop in two paragraphs has one wording, so a diagnosis records it once.
  const stop = diagnose ? (code, detail) => { if (!checks.some(c => c.code === code && c.detail === detail)) record(code, 'STOPPED', detail); } : halt;
  const failed = code => checks.some(c => c.status === 'STOPPED' && (code === undefined || c.code === code));
  // A check's OK line says it passed, so a diagnosis that recorded its stop leaves the line out.
  const pass = (code, detail) => { if (!failed(code)) record(code, 'OK', detail); };
  try {
    // ---- shape, for the month's situation ------------------------------------------------------------
    const situation = writer.situation;
    if (!SITUATIONS.includes(situation)) halt('letter: situation', `the writer's input names no known situation (${JSON.stringify(situation ?? null)})`);
    const scopes = referenceScopes(writer, { ...table, markers: projections });
    const { reply: letter, replaced, lead, opened } = codeText(reply, writer, scopes);
    const wanted = FIELDS[situation];
    const ignored = [...Object.keys(letter).filter(key => !wanted.includes(key)), ...replaced];
    const printed = [];  // [where, text] of every piece of the writer's prose that reaches the letter
    const fieldOf = where => where.split('[')[0];  // an overview paragraph belongs to the field "overview"
    for (const key of ['opening', 'scenario', ...(Object.hasOwn(letter, 'closing') ? ['closing'] : [])]) {
      if (!text(letter[key])) { stop('letter: fields', `field "${key}" missing or empty`); continue; }
      printed.push([key, text(letter[key])]);
    }
    const fixed = writer.overview?.fixed ?? [];
    let overview = [];
    if (fixed.length) {
      if (Array.isArray(letter.overview) && letter.overview.some(p => text(p))) ignored.push('overview');
    } else {
      overview = Array.isArray(letter.overview) ? letter.overview.map(text).filter(Boolean) : [];
      // The writer's own, below the paragraph code opens with.
      const own = overview.length && overview.length - opened;
      if (!own || own > 3) stop('letter: fields', `field "overview" must be a list of one to three paragraphs (got ${Array.isArray(letter.overview) ? own : typeof letter.overview})`);
      overview.forEach((p, i) => printed.push([`overview[${i + 1}]`, p]));
    }
    // Each proposal of the table gets its rationale, each client condition its consideration (R8): one each, and
    // no more. One missing leaves a row or a condition unexplained, so it stops; one for nothing is not printed.
    const items = situation === 'proposal' ? writer.proposals?.items ?? [] : [];
    const rationale = {};
    if (items.length) {
      for (const entry of Array.isArray(letter.rationale) ? letter.rationale : []) {
        const n = Number(entry?.proposal);
        if (!items.some(item => item.n === n) || rationale[n] || !text(entry?.text)) ignored.push(`rationale ${JSON.stringify(entry?.proposal ?? null)}`);
        else rationale[n] = text(entry.text);
      }
      const missing = items.filter(item => !rationale[item.n]).map(item => item.n);
      if (missing.length) stop('letter: fields', `no rationale for proposal ${missing.join(', ')}`);
      items.filter(item => rationale[item.n]).forEach(item => printed.push([`rationale ${item.n}`, rationale[item.n]]));
    }
    const conditions = situation === 'proposal' ? writer.before_execution ?? [] : [];
    const before = {};
    for (const entry of Array.isArray(letter.before_execution) ? letter.before_execution : []) {
      const id = entry?.condition;
      if (!conditions.some(c => c.id === id) || before[id] || !text(entry?.text)) ignored.push(`before_execution ${JSON.stringify(id ?? null)}`);
      else before[id] = text(entry.text);
    }
    const unstated = conditions.filter(c => !before[c.id]).map(c => c.id);
    if (unstated.length) stop('letter: fields', `no consideration for the condition ${unstated.join(', ')}`);
    conditions.filter(c => before[c.id]).forEach(c => printed.push([`before_execution ${c.id}`, before[c.id]]));
    const monitoring = wanted.includes('monitoring') && writer.monitoring ? text(letter.monitoring) : '';
    if (wanted.includes('monitoring') && writer.monitoring && !monitoring) stop('letter: fields', 'field "monitoring" missing or empty');
    if (monitoring) printed.push(['monitoring', monitoring]);
    else if (wanted.includes('monitoring') && text(letter.monitoring)) ignored.push('monitoring');
    // A copied draft can contain every required reference and still have a blank for the writer.
    for (const [where, piece] of printed) {
      if (/(?:^|\s)(?:\.{3}|…)(?=\s|$|[.,;:!?])/.test(piece)) stop('letter: fields', 'unfilled draft in ' + where);
    }
    if (ignored.length) record('letter: fields', 'WARNING', `not printed, the letter does not take them: ${[...new Set(ignored)].join(', ')}`);
    else pass('letter: fields', `the fields of the ${situation} situation came filled in`);

    // ---- markers and digits ------------------------------------------------------------------------
    const catalog = catalogOf(writer, projections);
    const normalized = new Map();
    const used = new Set();
    const unknown = [];
    const wrongScope = [];
    const loose = new Map();  // each passage without the figures that found their reference
    const bound = [];         // [where, typed, key] of each fact the writer typed
    for (const [where, piece] of printed) {
      const allowed = scopes[fieldOf(where)];
      let value = piece;
      // A name, a date or a whole clause says by itself which fact it is. The scope decides which ones a field has, so another
      // proposal's product stays a typed digit. The longest goes first: a date holds the letter's year.
      const exact = Object.entries(allowed).filter(([key, { value: fact }]) => /\d/.test(fact)
        && /^(month|position_date|report_date|letter_year|holding_\w+_(name|redemption|mandate)|matured_holding|proposal_\d+_(holding|product_\d+|fit)|horizon_otherwise_\d+|(portfolio|invested)_result|(cdi|ibov)_move)$/.test(key));
      for (const [key, marker] of exact.sort(([, a], [, b]) => b.value.length - a.value.length)) {
        const escaped = marker.value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
        value = value.replace(new RegExp('(?<![\\p{L}\\p{N}_/])' + escaped + '(?![\\p{L}\\p{N}_/%])', 'gu'), typed => { bound.push([where, typed, key]); return '[[' + key + ']]'; });
      }
      // Any other figure needs its subject. A rationale follows the source of the money, which the page prints before it.
      const own = items.find(item => where === 'rationale ' + item.n);
      const typed = bindTyped(value, allowed, writer, own && (own.trigger === 'apply_balance' ? 'Saldo disponível.' : own.movement + '.'));
      typed.bound.forEach(([text, key]) => { bound.push([where, text, key]); used.add(key); });
      loose.set(where, typed.loose);
      value = typed.text;
      // A value brings its unit: one repeated beside it is not printed twice.
      value = value.replace(/\[\[([a-z0-9_]+)\]\]( do CDI| p\.p\.| em relação ao (?:CDI|Ibovespa))/g,
        (whole, name, unit) => allowed[name]?.value.endsWith(unit) ? '[[' + name + ']]' : whole)
        .replace(/(?<![\p{L}\p{N}])R\$\s*\[\[([a-z0-9_]+)\]\]/gu, (whole, name) => /^−?R\$/.test(allowed[name]?.value) ? '[[' + name + ']]' : whole);
      normalized.set(where, value);
      for (const [, name] of value.matchAll(MARKER)) {
        if (!Object.hasOwn(catalog, name)) unknown.push(name);
        else if (!Object.hasOwn(allowed, name)) wrongScope.push(where + ': ' + name);
        else used.add(name);
      }
    }
    // Code's first sentence states its projections once. A continuation that repeats one is right, and longer than it needs to be.
    if (lead) {
      const keys = [...lead.matchAll(MARKER)].map(([, name]) => name).filter(name => name.startsWith('proj_'));
      const again = [...normalized.get('scenario').slice(lead.length).matchAll(MARKER)].map(([, name]) => name).filter(name => keys.includes(name));
      if (again.length) record('letter: repetition', 'WARNING', 'the scenario repeats what its first sentence states: ' + [...new Set(again)].join(', '));
    }
    if (unknown.length) stop('letter: markers', 'unknown marker: ' + [...new Set(unknown)].join(', '));
    if (wrongScope.length) stop('letter: markers', 'marker not allowed in ' + wrongScope.join(', '));
    const pieces = [...normalized];
    for (const [field, value] of pieces) {
      // The reference already includes its sign and unit. Never let adjacent text change its value.
      if (/(?:[+−$-]\s*|–)\[\[|\]\]\s*(?:%|por cento|pontos? percentua)|\]\]\[\[/.test(value)) {
        stop('letter: markers', 'attached sign, currency, percent or adjacent markers in ' + field);
      }
    }
    const stray = pieces.filter(([, piece]) => /[[\]{}]/.test(piece.replace(MARKER, ''))).map(([where]) => where);
    if (stray.length) stop('letter: markers', 'malformed marker or stray bracket in ' + stray.join(', '));
    // Whether a field's markers can be read by the checks below. False only in a diagnosis, for a field that already
    // has its stop: absent, or with a malformed marker.
    const readable = field => pieces.some(([where]) => fieldOf(where) === field) && !stray.some(where => fieldOf(where) === field);
    const digits = pieces.filter(([where]) => !stray.includes(where)).flatMap(([where]) => {
      const excerpt = loose.get(where).replace(MARKER, '[[…]]').match(/.{0,30}\p{Nd}.{0,30}/u);
      return excerpt ? [where + ': ' + JSON.stringify(excerpt[0])] : [];
    });
    if (digits.length) stop('letter: digits', 'digit typed outside a marker in ' + digits.join(', '));
    const bare = pieces.filter(([where]) => !stray.includes(where)).flatMap(([where, piece]) => {
      const excerpt = piece.replace(/(?:R\$\s*)?\[\[[a-z0-9_]+\]\]\s*%?/g, '').match(BARE_UNIT);  // a unit beside a marker has its own stop above
      return excerpt ? [where + ': ' + JSON.stringify(excerpt[0].trim())] : [];
    });
    if (bare.length) stop('letter: digits', 'unit without its figure in ' + bare.join(', '));
    if (bound.length) record('letter: typed facts', 'OK', bound.map(([where, typed, key]) => where + ': ' + JSON.stringify(typed) + ' => ' + key).join(', '));
    pass('letter: digits', 'every figure is bound to a verified reference');
    const requireReference = (where, key) => {
      if (readable(where) && !normalized.get(where).includes('[[' + key + ']]')) stop('letter: markers', 'missing ' + key + ' in ' + where);
    };
    requireReference('opening', 'month');
    if (!writer.overview.full_month) requireReference('opening', 'position_date');
    // The scenario names XP's report by its date and the year it speaks of: in code's sentence or, when XP does not
    // project that year, in the writer's.
    for (const key of [lead?.includes('[[report_month]]') ? 'report_month' : 'report_date', 'letter_year']) requireReference('scenario', key);
    for (const key of Object.keys(scopes.scenario)) {
      if (key.startsWith('proj_') && !key.startsWith('proj_exchange_rate_')) requireReference('scenario', key);
    }
    if (!fixed.length && readable('overview') && scopes.overview.invested_result && !used.has('invested_result')) {
      stop('letter: markers', 'missing invested_result in overview');
    }
    if (opened && readable('overview')) {
      const comment = pieces.filter(([where]) => where.startsWith('overview[') && where !== 'overview[1]')
        .flatMap(([, piece]) => [...piece.matchAll(MARKER)].map(([, name]) => name));
      if (Object.keys(scopes.overview).some(key => FACTOR.test(key)) && !comment.some(key => FACTOR.test(key)))
        stop('letter: markers', 'missing quantified performance factor in overview');
    }
    // The evidence against a holding, by reference or typed from its first figure to its last.
    for (const item of items) {
      const fit = 'proposal_' + item.n + '_fit', field = 'rationale ' + item.n;
      if (!writer.overview.full_month || item.trigger !== 'profile_fit' || !item.markers[fit]) continue;
      const typed = bound.filter(([where, , key]) => where === field && key === fit).map(([, figure]) => figure);
      const evidence = item.markers[fit].value.match(/\d+/g);
      if (!evidence || ![evidence[0], evidence.at(-1)].every(figure => typed.includes(figure))) requireReference(field, fit);
    }
    for (const c of conditions) {
      const field = 'before_execution ' + c.id;
      // Where the writer words the horizon, it names every distinct approved alternative, by any of its references:
      // instruments that share one need it once, and an instrument with none adds nothing to require.
      if (c.id === 'horizon' && readable(field)) {
        const offered = Object.entries(scopes[field]);
        const named = new Set(offered.filter(([key]) => used.has(key)).map(([, marker]) => marker.value));
        const missing = offered.filter(([, marker], i) => !named.has(marker.value) && offered.findIndex(([, m]) => m.value === marker.value) === i);
        if (missing.length) stop('letter: markers', 'missing approved horizon alternative: ' + missing.map(([key]) => key).join(', '));
      }
    }
    pass('letter: markers', used.size + ' markers verified in their own fields');
    // The page's tables show the balance a proposal applies, so a text that never says how much it is does not stop.
    if (items.some(item => item.trigger === 'apply_balance') && !used.has('available_balance') && !used.has('available_balance_share'))
      record('letter: available balance', 'WARNING', 'the text does not say how much the available balance is');
    // A holding's figure belongs beside its name, and the return of the invested part beside its base. Whose figure a
    // sentence reads as is still the reviewer's question.
    const nameless = pieces.flatMap(([where, piece]) => [...piece.matchAll(/\[\[(holding_[a-z0-9]+|invested)_(?:weight|return|result|against|contribution)\]\]/g)]
      .filter(([marker, owner]) => (owner !== 'invested' ? !piece.includes('[[' + owner + '_name]]') && !piece.includes(catalog[owner + '_name']?.value ?? '')
        : marker === '[[invested_return]]' && !/investid/i.test(piece)))
      .map(([marker]) => where + ': ' + marker));
    if (nameless.length) record('letter: subject', 'WARNING', 'a figure in a paragraph that does not name its holding or base: ' + nameless.join(', '));
    const promised = printed.filter(([, piece]) => PROMISE.test(piece)).map(([where]) => where);
    if (promised.length) stop('letter: promise', 'possible promise of gain in ' + promised.join(', '));
    pass('letter: promise', 'no explicit promise pattern detected');

    // ---- what code writes: greeting, signature -----------------------------------------------------
    const values = Object.fromEntries(Object.entries(catalog).map(([name, m]) => [name, m.value]));
    if (typeof values.first_name !== 'string' || !values.first_name.trim()) stop('letter: recipient', 'the writer\'s input has no first name to open the letter');
    if (typeof values.advisor !== 'string' || !values.advisor.trim()) stop('letter: signature', 'the writer\'s input has no advisor to sign the letter');
    pass('letter: recipient', "written by code: the statement's first name, without a salutation");
    pass('letter: signature', "written by code: the statement's advisor and the title");

    // ---- fill ---------------------------------------------------------------------------------------
    if (failed()) throw new LetterStop();
    // A value that ends in an abbreviation ("p.p.") already closes the sentence.
    const fill = where => normalized.get(where).replace(/\[\[([a-z0-9_]+)\]\](\.?)/g, (_, name, stop) => {
      if (typeof values[name] !== 'string') throw new Error(`marker without a value: ${name}`);
      return values[name].endsWith('.') ? values[name] : values[name] + stop;
    });
    const proposals = writer.proposals ?? {};
    const filled = {
      greeting: `${values.first_name},`,
      opening: fill('opening'),
      overview: fixed.length ? [...fixed] : overview.map((_, i) => fill('overview[' + (i + 1) + ']')),
      scenario: fill('scenario'),
      projections: { years: table.years, rows: table.rows.map(row => ({ key: row.key, label: row.label, values: row.values })) },
      recommendation: {
        intro: proposals.intro ?? null,
        rows: items.map(item => ({ n: item.n, movement: item.movement, amount: item.amount, destination: item.destination, rationale: fill('rationale ' + item.n) })),
        none: proposals.none ?? null,
        before: conditions.map(c => ({ id: c.id, text: [c.fixed, fill('before_execution ' + c.id)].filter(Boolean).join(' ') })),
        monitoring: monitoring ? fill('monitoring') : null,
        link: monitoring ? writer.monitoring.link ?? null : null,
      },
      closing: CLOSING,
      signature: `${values.advisor}\n${SIGNATURE_TITLE}`,
    };
    // C1: nothing of the build reaches the client, in the prose or in what code put next to it.
    if (printedStrings(filled).some(s => /\bautoriza(?:ção|r|do|da)\b/i.test(s))) stop('letter: fields', 'authorization language in client letter');
    const reference = technicalReference(letter.closing) || printedStrings(filled).map(technicalReference).find(Boolean);
    if (reference) stop('letter: technical reference', `a reference of the build in the letter: "${reference}"`);
    if (letter.closing && text(letter.closing) !== CLOSING) stop('letter: fields', 'closing is fixed by the advisory team');
    pass('letter: technical reference', 'no decision code, file, field or marker name in the letter');
    if (failed()) throw new LetterStop();
    // Words of each field as printed, against its limit.
    const count = piece => (String(piece ?? '').match(/\S+/g) ?? []).length;
    const measured = [['opening', 'opening', filled.opening], ...(fixed.length ? [] : filled.overview.map((p, i) => [`overview ${i + 1}`, 'overview', p])),
      ['scenario', 'scenario', filled.scenario], ...filled.recommendation.rows.map(r => [`rationale ${r.n}`, 'rationale', r.rationale]),
      ...filled.recommendation.before.map(b => [`before_execution ${b.id}`, 'before_execution', fill('before_execution ' + b.id)]), ['monitoring', 'monitoring', filled.recommendation.monitoring]];
    const over = measured.filter(([, key, piece]) => count(piece) > WORD_LIMITS[key]);
    const total = measured.reduce((sum, [, , piece]) => sum + count(piece), 0);
    record('letter: length', over.length ? 'WARNING' : 'OK', `${total} words of variable prose; ${over.length
      ? `over the limit: ${over.map(([field, key, piece]) => `${field} ${count(piece)}/${WORD_LIMITS[key]}`).join(', ')}` : 'every field within its limit'}`);
    return { verdict: 'READY', checks, filled, used: [...used].sort() };
  } catch (err) {
    if (!(err instanceof LetterStop)) record('letter: unexpected error', 'STOPPED', err?.message ?? String(err));
    return { verdict: 'STOPPED', checks, filled: null, used: [] };
  }
}

// The check of the shared table and the client's writer reply, as the graph's Code node and finish.mjs both run it.
//   scenarioText  the verified macro table, from the graph or the app runner
//   letterText    the writer's reply
//   reportText    the macro report, as read from its file
//   writer        the writer's input (facts.py)
//   verifier      scenario_check.mjs: { verifyTable, projectionMarkers, applyActuals }
// Returns { verdict, reason, checks, filled, used, table }. A reply that cannot be read is a STOPPED verdict with its
// reason, never an exception: in the graph the stop is data, and the letter does not come out. "diagnose" is
// checkAndFill's: the reason stays the first stop.
export function checkRun({ scenarioText, letterText, reportText, writer, verifier, diagnose = false }) {
  const checks = [];
  const record = (code, status, detail) => checks.push({ code, status, detail });
  const stopped = (code, detail) => {
    if (code) record(code, 'STOPPED', detail);
    return { verdict: 'STOPPED', reason: detail, checks, filled: null, used: [], table: null };
  };
  try {
    // The table is verified again here, whatever reached the node: the letter prints only rows the report supports.
    let table = verifier.verifyTable(scenarioText, reportText);
    if (table.error) return stopped('scenario: table', table.error);
    table.dropped.forEach(d => record('scenario: row', 'WARNING', `${d.key ?? '?'} left out of the table: ${d.detail}`));
    if (!table.rows.length) return stopped('scenario: table', 'no row of the projections table is verified in the report');
    record('scenario: table', 'OK', `${table.rows.length} row(s) of the projections table verified in the report, ${table.years.length} year(s): ${table.rows.map(r => r.key).join(', ')}`);
    if (writer.scenario?.actuals) {
      table = verifier.applyActuals(table, writer.scenario.actuals);
      record('scenario: actuals', 'OK', table.actuals.year + ' realized, XP ' + table.actuals.published);
    }
    let letter;
    try {
      const parsed = parseObject(letterText);
      if (parsed.fenced) record('letter: format', 'WARNING', 'reply came inside a code fence; its content was read');
      letter = parsed.value;
    } catch (err) {
      return stopped('letter: format', err.message);
    }
    const result = checkAndFill({ letter, table, markers: verifier.projectionMarkers(table), writer, diagnose });
    checks.push(...result.checks);
    const reason = result.verdict === 'READY' ? null : result.checks.find(c => c.status === 'STOPPED')?.detail ?? 'the letter check stopped';
    return { verdict: result.verdict, reason, checks, filled: result.filled, used: result.used, table };
  } catch (err) {
    return stopped('check: unexpected error', err?.message ?? String(err));
  }
}

// What the graph's Code node returns: the verdict, its reason, every check and, when READY, the assembled letter.
export function graphVerdict(scenarioText, letterText, reportText, writerInputText, verifier) {
  let writer;
  try { writer = JSON.parse(writerInputText); } catch (err) { return JSON.stringify({ verdict: 'STOPPED', reason: `the writer's input is not JSON (${err.message})`, checks: [], letter: null }, null, 2); }
  const run = checkRun({ scenarioText, letterText, reportText, writer, verifier });
  return JSON.stringify({ verdict: run.verdict, reason: run.reason, checks: run.checks, letter: run.filled }, null, 2);
}

// The page as text, in reading order: headings, printed sentences, the passages and what the tables beside them show.
// "[field] text" keeps one line per field. The labels are the ones the page prints before a passage. "fields" holds the
// text of each: gaps for the writer, prose for the reviewer. Embedded in the context node as well, so keep it self-contained.
export function letterPage(writer, fields) {
  const { items, none, intro, allocation } = writer.proposals;
  const lines = [];
  const put = (field, label = '', after = '') => { if (fields[field]) lines.push('[' + field + '] ' + label + fields[field].replace(/\s+/g, ' ').trim() + after); };
  put('opening');
  lines.push('', '## Overview da Carteira');
  Object.keys(fields).filter(key => key.startsWith('overview ')).forEach(field => put(field));
  if (writer.portfolio?.rows?.length) lines.push('(table: each class and holding with position, ' + (writer.overview.markers.net_worth ? 'weight, return, result and contribution)' : 'return and result; weight and contribution appear as “n.d.”)'));
  lines.push('', '## Cenário Econômico e Implicações para a Carteira');
  put('scenario');
  lines.push('(table: XP’s projections)', '', '## Recomendações de Investimento');
  if (!items.length && none) lines.push('(printed) ' + none);
  if (items.length) {
    lines.push('(printed) ' + intro, '(table: source of the money, product and rate, amount, objective. Its rows stand here beside the passage on each proposal)');
    items.forEach(item => {
      const balance = item.trigger === 'apply_balance', origin = balance ? 'Saldo disponível' : item.movement;
      item.destinations.forEach((d, j) => lines.push('(row) ' + [origin, d.instrument ? d.instrument + ', ' + d.rate_pt : 'Produto a definir',
        ...(d.instrument ? [item.markers['proposal_' + item.n + '_amount_' + (j + 1)].value] : []), d.objective].join(' | ')));
      put('rationale ' + item.n, origin.replace('Venda integral de ', 'Venda de ') + '. ',
        balance && item.kept ? ' Permanecem em conta ' + item.kept.amount + '.' : '');
      if (item.research === 'none' && item.research_label) {
        lines.push('(note) Na XP, ' + item.markers['proposal_' + item.n + '_holding'].value + ' consta como “' + item.research_label + '”, sem opinião de investimento. A sugestão de '
          + (item.action === 'sell_entire_holding' ? 'venda' : 'redução') + ' é da assessoria.');
      }
    });
  }
  const considerations = Object.keys(fields).filter(key => key.startsWith('before_execution '));
  if (considerations.length || fields.monitoring) lines.push('', '## Ponderações');
  considerations.forEach(field => put(field));
  put('monitoring', 'Risco da carteira. ');
  if (Object.keys(allocation).length) lines.push('(table: weight of each class today' + (items.length ? ', after the proposals' : '') + ' and XP’s range)');
  lines.push('');
  put('closing');
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The letter the reviewer reads (DEC-43): the page in reading order, one numbered sentence per line, whoever wrote it. The
// reviewer answers by number, so a warning always quotes the letter itself.
export function proseForReview(filled, writer) {
  if (!filled) return '';
  const rec = filled.recommendation ?? {};
  const parts = [['opening', filled.opening], ...(filled.overview ?? []).map((p, i) => [`overview ${i + 1}`, p]),
    ['scenario', filled.scenario], ...(rec.rows ?? []).map(r => [`rationale ${r.n}`, r.rationale]),
    ...(rec.before ?? []).map(b => [`before_execution ${b.id}`, b.text]), ['monitoring', rec.monitoring], ['closing', filled.closing]];
  let n = 0;
  return letterPage(writer, Object.fromEntries(parts.filter(([, value]) => text(value)))).replace(/^\[([^\]]+)\] (.+)$/gm, (_, field, body) =>
    body.split(/(?<=[.!?][”")]?)(?<!\b(?:S\.A|Ltda|ex)\.)\s+(?=[\p{Lu}\d“"])/u)
      // A title such as "Risco de mercado." belongs to the sentence it opens.
      .reduce((out, part) => (out.length && out.at(-1).split(' ').length < 5 ? [...out.slice(0, -1), out.at(-1) + ' ' + part] : [...out, part]), [])
      .map(sentence => `(${++n}) [${field}] ${sentence}`).join('\n'));
}

// The reviewer's reply: one verdict per numbered sentence. An objection is a warning for the advisor and never stops the
// letter (DEC-43). A sentence without a verdict is returned as unread, so silence is not taken for approval.
export function readReview(replyText, prose) {
  let value;
  try { value = parseObject(replyText).value; } catch (err) { return { error: `the reviewer's ${err.message}`, flags: [], unread: [] }; }
  const checks = Array.isArray(value.checks) ? value.checks.filter(c => ['ok', 'contradicted', 'unsupported'].includes(c?.verdict)) : [];
  if (!checks.length) return { error: 'the reviewer\'s reply has no verdict in a "checks" list', flags: [], unread: [] };
  const sentences = new Map([...prose.matchAll(/^\((\d+)\) \[([^\]]+)\] (.+)$/gm)].map(([, n, field, sentence]) => [Number(n), { field, sentence }]));
  const read = new Set(checks.map(c => Number(c.n)));
  return {
    error: null,
    // Every objection is kept, also one that disagrees with an "ok" for the same sentence or names a number the letter has not.
    flags: checks.filter(c => c.verdict !== 'ok').map(({ n, verdict, fact, compare }) => ({
      ...(sentences.get(Number(n)) ?? { field: 'unknown', sentence: 'sentence ' + n + ', not in this letter' }), verdict, fact: text(fact), why: text(compare) })),
    unread: [...sentences].filter(([n]) => !read.has(n)).map(([, s]) => s.sentence),
  };
}
