// The projection checks shared by the Rivet Code nodes and finish.mjs.
// Python binds each measurement to its full source column before the graph runs.
// verifyTable keeps row-level diagnostics. verifiedTable requires the complete cached table.
//
// Because the text runs inside a Rivet Code node, this file imports nothing and every "export" starts its line
// (build_graph.mjs removes that word and nothing else).

export const norm = text => String(text).normalize('NFC').replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'").replace(/[–—−]/g, '-')
  .replace(/[ \t]+/g, ' ').trim().toLowerCase();

//   unit  how a value reads in the letter, so a marker never prints a bare "6,20"
export const ROWS = {
  growth: { unit: '%' }, unemployment: { unit: '%' }, inflation: { unit: '%' }, interest_rates: { unit: '%' },
  exchange_rate: { unit: 'R$' }, primary_result: { unit: '% do PIB' }, gross_debt: { unit: '% do PIB' },
};
const NUMBER = /^-?\p{Nd}+(?:,\p{Nd}+)?$/u;
const cleanValue = value => String(value ?? '').replace(/[−–—]/g, '-').replace(/\s|%|R\$/gu, '').trim();
// The numbers of a row: from the line that holds its label to the next line that names something else (a word of four
// letters or more). A bare year ("2024", as in a column head) is not a value: every value of the table has a decimal.
function rowNumbers(lines, label) {
  const at = lines.findIndex(line => line.includes(label));
  if (at < 0) return null;
  const numbers = [];
  const own = lines[at].slice(lines[at].indexOf(label) + label.length);
  for (const [i, line] of [[at, own], ...lines.slice(at + 1).map((l, j) => [at + 1 + j, l])]) {
    if (i > at && /\p{L}{4,}/u.test(line)) break;
    numbers.push(...(line.match(/-?\p{Nd}+(?:[.,]\p{Nd}+)*/gu) ?? []).filter(n => !/^(?:19|20)\p{Nd}{2}$/u.test(n)));
  }
  return numbers;
}

// Check a single row against the text of the report.
export function verifyRow(row, years, reportLines) {
  const key = row?.key;
  if (!ROWS[key]) return { ok: false, detail: `the key ${JSON.stringify(key ?? null)} is not one of ${Object.keys(ROWS).join(', ')}` };
  const label = norm(row.label ?? '');
  if (label.length < 4) return { ok: false, detail: 'no label' };
  const values = Array.isArray(row.values) ? row.values.map(cleanValue) : [];
  if (values.length !== years.length) return { ok: false, detail: `${values.length} value(s) for ${years.length} year(s)` };
  const bad = values.find(v => !NUMBER.test(v));
  if (bad !== undefined) return { ok: false, detail: `the value ${JSON.stringify(bad)} is not a number` };
  const numbers = rowNumbers(reportLines, label);
  if (!numbers) return { ok: false, detail: `the label "${row.label}" is not in the report` };
  let from = 0;
  for (const value of values) {
    const i = numbers.indexOf(value, from);
    if (i < 0) return { ok: false, detail: `the value ${value} is not among the report's numbers for "${row.label}" after the previous year's` };
    from = i + 1;
  }
  return { ok: true, values };
}

// Row diagnostics for the final check and the graph's input gate.
export function verifyTable(replyText, reportText) {
  const text = String(replyText ?? '').trim();
  const fenced = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n?```$/);
  let reply;
  try { reply = JSON.parse(fenced ? fenced[1] : text); } catch (err) { return { published: null, years: [], rows: [], dropped: [], error: `reply is not JSON (${err.message})` }; }
  const years = Array.isArray(reply?.years) ? reply.years.filter(y => /^\p{Nd}{4}$/u.test(String(y?.year))).map(y => ({ year: String(y.year), projected: y.projected === true })) : [];
  const reportLines = String(reportText).split(/\r?\n/).map(norm);
  if (!years.length || !Array.isArray(reply?.rows)) return { published: reply?.published ?? null, years, rows: [], dropped: [], error: 'the reply has no list of years with their year, or no list "rows"' };
  const missing = years.filter(y => !reportLines.some(line => line.includes(y.year))).map(y => y.year);
  if (missing.length) return { published: reply.published ?? null, years, rows: [], dropped: [], error: `year(s) not in the report: ${missing.join(', ')}` };
  const rows = [];
  const dropped = [];
  for (const row of reply.rows) {
    const check = rows.some(r => r.key === row?.key) ? { ok: false, detail: 'a second row for the key' } : verifyRow(row, years, reportLines);
    if (check.ok) rows.push({ key: row.key, label: String(row.label).trim(), values: check.values });
    else dropped.push({ key: row?.key ?? null, detail: check.detail });
  }
  // A table this module already verified (the graph's output) carries what it dropped; checked again, it keeps saying so.
  const before = Array.isArray(reply.dropped) ? reply.dropped.filter(d => d && typeof d.detail === 'string') : [];
  return { published: reply.published ?? null, years, rows, dropped: [...before, ...dropped], error: null };
}

// The markers of the verified table, as the writer uses them and the letter prints them: proj_<key>_<year>.
export function projectionMarkers(table) {
  const show = (value, unit) => (unit === 'R$' ? `R$ ${value}` : `${value}${unit}`);
  const out = {};
  for (const row of table.rows) {
    table.years.forEach((y, i) => {
      out[`proj_${row.key}_${y.year}`] = { value: show(row.values[i], ROWS[row.key].unit),
        label: `${row.label}, ${y.year}${y.projected ? ' (XP projection)' : ' (realized)'}` };
    });
  }
  return out;
}

// What the graph's Code node hands on: the verified table with the marker of each value, as JSON.
export function verifiedTable(replyText, reportText) {
  const table = verifyTable(replyText, reportText);
  if (table.error || table.dropped.length) {
    throw new Error('Review required: ' + (table.error ?? table.dropped.map(d => d.detail).join(', ')));
  }
  const { published, years, rows } = table;
  if (!published || rows.length !== Object.keys(ROWS).length || rows.some((r, i) => r.key !== Object.keys(ROWS)[i])
      || JSON.stringify({ published, years, rows }) !== JSON.stringify(JSON.parse(replyText))) {
    throw new Error('Review required: incomplete or changed macro table');
  }
  return JSON.stringify({ ...table, markers: projectionMarkers(table) }, null, 2);
}

// A case may pin a later public edition for one realized column. The original report remains the table's
// source and is always verified first. This complement is accepted only when its complete local file is bound
// to that report and was public by the letter's issue date.
export function verifiedActuals(text, table, expectedReportSha, issueDate) {
  let value;
  try { value = JSON.parse(String(text)); } catch (err) { throw new Error(`Review required: macro actuals are not JSON (${err.message})`); }
  const source = value?.source;
  const keys = Object.keys(value ?? {}).sort().join(',');
  const sourceKeys = Object.keys(source ?? {}).sort().join(',');
  const rowKeys = Object.keys(value?.rows ?? {});
  const validDate = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return false;
    const time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  };
  if (keys !== 'base_report_sha256,rows,schema,source,year' || sourceKeys !== 'page,published,title,url'
      || value.schema !== 'enter-macro-actuals/1' || value.base_report_sha256 !== expectedReportSha
      || !validDate(source?.published) || !validDate(issueDate) || source.published > issueDate
      || !Number.isInteger(source?.page) || source.page < 1 || typeof source?.title !== 'string' || !source.title.trim()
      || !/^https:\/\//.test(source?.url ?? '') || !/^\d{4}$/.test(value?.year ?? '')
      || rowKeys.join(',') !== Object.keys(ROWS).join(',')) {
    throw new Error('Review required: incomplete or changed macro actuals');
  }
  const year = table.years.find(y => y.year === value.year);
  if (!year || year.projected !== true) throw new Error('Review required: macro actuals do not replace one projected column');
  for (const key of rowKeys) if (!NUMBER.test(cleanValue(value.rows[key]))) {
    throw new Error(`Review required: macro actual ${key} is not a number`);
  }
  return { schema: value.schema, base_report_sha256: value.base_report_sha256,
    source: { title: source.title.trim(), published: source.published, page: source.page, url: source.url },
    year: value.year, rows: Object.fromEntries(rowKeys.map(key => [key, cleanValue(value.rows[key])])) };
}

export function applyActuals(table, actuals) {
  if (!actuals) return table;
  const years = table.years.map(y => y.year === actuals.year ? { year: y.year, projected: false } : { ...y });
  const at = years.findIndex(y => y.year === actuals.year);
  if (at < 0) throw new Error('Review required: macro actuals year is absent from the verified table');
  const rows = table.rows.map(row => ({ ...row, values: row.values.map((value, i) => i === at ? actuals.rows[row.key] : value) }));
  const effective = { published: table.published, years, rows, dropped: table.dropped ?? [], error: table.error ?? null, actuals };
  return { ...effective, markers: projectionMarkers(effective) };
}
