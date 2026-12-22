// Finish step of the thin path: reads what the Rivet graph returned, checks it against the facts package and the
// report, assembles the letter and prints it to PDF in the guided design. Every figure, table and condition comes from
// the package; the writer's prose comes with its markers filled (DEC-42). The shared projections and writer reply are checked by
// letter_check.mjs, the same module the graph's Code node "Letter check and fill" runs. This step runs the check again on the same texts and
// prints only on its own verdict. The graph's verdict, always in the CLI's outputs and given from the app with --checked or
// --graph-verdict, must agree with it, or nothing is printed.
//
//   node finish.mjs --facts <facts.json> --report <report .txt> --out <folder>
//        (--outputs <JSON printed by rivet run> | --scenario <file> --letter <file> (--checked <file> | --graph-verdict <READY|STOPPED>) [--review <file>])
//        [--no-pdf] [--demo]
//
// --outputs reads the CLI's JSON; --scenario, --letter and --checked read the Graph Output texts saved from the
// Rivet app (the verified table, the writer's letter with markers, the Code node's verdict, the reviewer's reply). The
// reviewer's flags become warnings for the advisor and never stop the letter (DEC-43). A review that is given and
// cannot be read does stop it. --graph-verdict is
// for a run in the app, whose cards show the verdict of the Code node and only the start of its letter: the verdict
// alone is compared. --demo marks every page as an offline demonstration: the prose came from the stand-in's fixed
// replies.
// Writes to <folder>: checks.json (every check and its status), and only when no check stops the letter,
// letter.json (the letter's fields), trace.csv (each figure the letter states, its value and source),
// letter.html and letter.pdf. The letter itself is in Portuguese; everything else is English.
//
// Exit 0: letter READY for the advisor's review, with the warnings listed (the advisor approves and sends;
// code never does). Exit 3: STOPPED, with the reasons in checks.json and on stderr; earlier letter files in the
// folder are removed so they cannot be mistaken for this run.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { readMacro } from './macro_input.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as verifier from './scenario_check.mjs';
import { checkRun, technicalReference, proseForReview, readReview } from './letter_check.mjs';
import { PAGE_MM, RESERVE_MM, fitLetter, measurePages, renderLetter } from './letter_layout.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const LETTER_FILES = ['letter.json', 'trace.csv', 'letter.html', 'letter.pdf'];
const FACTS_SCHEMA = 'enter-thin-facts/16';
const MAX_PAGES = 2;

// ---- small helpers ---------------------------------------------------------------------------------

const checks = [];
const record = (code, status, detail) => checks.push({ code, status, detail });
class Stop extends Error {}
const stop = (code, detail) => { record(code, 'STOPPED', detail); throw new Stop(detail); };

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const next = argv[i + 1];
    out[argv[i].slice(2)] = next === undefined || next.startsWith('--') ? true : argv[(i += 1)];
  }
  for (const key of ['facts', 'report', 'out']) if (!out[key]) throw new Error(`missing --${key}`);
  if (!out.outputs && !(out.scenario && out.letter)) throw new Error('give --outputs, or --scenario and --letter');
  return out;
}

// Playwright from any node_modules above this folder first (a copy of the workflow with its own install), then the
// repository's Dashboard install, found through git so a worktree reaches the desk checkout's.
function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* not installed above this folder */ }
  const git = (...a) => { try { return execFileSync('git', a, { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
  const roots = [git('rev-parse', '--show-toplevel'), git('rev-parse', '--path-format=absolute', '--git-common-dir')].filter(Boolean).map(r => (r.endsWith('.git') ? path.dirname(r) : r));
  for (const root of roots) {
    const folder = path.join(root, 'Dashboard', 'node_modules', 'playwright');
    if (fs.existsSync(folder)) return req(folder);
  }
  throw new Error('Playwright not found: npm install playwright in this folder or above, then npx playwright install chromium');
}

// Free height of each page of one rendering, in millimetres, before anything is printed: the page laid out at the
// A4 width with its print styles, measured by the renderer's own function.
async function measure(browser, html) {
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  try {
    await page.emulateMedia({ media: 'print' });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    return (await page.evaluate(measurePages, PAGE_MM)).map(mm => Math.round(mm * 10) / 10);
  } finally {
    await page.close();
  }
}

async function printPdf(browser, htmlFile, pdfFile) {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto(pathToFileURL(htmlFile).href);
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: pdfFile, format: 'A4', preferCSSPageSize: true, printBackground: true });
  return (fs.readFileSync(pdfFile, 'latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}

const freeText = free => free.map((mm, i) => `page ${i + 1} ${mm.toFixed(1)} mm`).join(', ');

// ---- main ------------------------------------------------------------------------------------------

const opt = args(process.argv.slice(2));
const outDir = path.resolve(opt.out);
fs.mkdirSync(outDir, { recursive: true });
const clearLetter = () => LETTER_FILES.forEach(name => fs.rmSync(path.join(outDir, name), { force: true }));
clearLetter();
fs.rmSync(path.join(outDir, 'checks.json'), { force: true });
const writeReport = verdict => fs.writeFileSync(path.join(outDir, 'checks.json'), JSON.stringify({ verdict, demo: Boolean(opt.demo), checks }, null, 2));

try {
  const facts = JSON.parse(fs.readFileSync(opt.facts, 'utf8'));
  if (facts.schema !== FACTS_SCHEMA) stop('facts: schema', `the package is ${JSON.stringify(facts.schema ?? null)}; this step reads ${FACTS_SCHEMA}`);
  let macro;
  try { macro = readMacro(facts, opt.report); }
  catch (err) { stop('report: identity', err.message); }
  const { reportText } = macro;
  record('report: identity', 'OK', 'report, cached scenario and trace match the facts package (sha256)');

  // What the returns engine allows the letter to say about the month, and whether the position supports a proposal:
  // two separate questions, each on its own line of the check sheet.
  const pub = facts.publication;
  const block = facts.performance;
  if (!Array.isArray(block?.sentences) || !block.sentences.length) stop('returns: publication', 'the facts package has no performance block');
  if (pub.contract_error) record('returns: publication', 'WARNING', `the engine's document broke the contract (${pub.contract_error}); the month is treated as withheld`);
  else if (pub.status === 'total' && !pub.blocked.length) record('returns: publication', 'OK', `total: ${block.sentences.length} approved sentences, ${block.facts.length} publishable facts cited`);
  else {
    const why = [...pub.stops.map(s => `${s.reason}: ${s.detail}`), ...pub.blocked.map(b => `${b.what} blocked`)].join('; ');
    record('returns: publication', 'WARNING', `${pub.status}${why ? ` (${why})` : ''}: the letter carries only what the engine publishes`);
  }
  const { dates, position } = facts;
  if (position.complete) record('position: date', 'OK', `positions, weights and proposals of ${dates.position}; opening ${dates.opening}; letter issued on ${dates.issue}, the information cutoff`);
  else record('position: date', 'WARNING', `no complete position on ${dates.position} (${position.reason}); the letter states no position total and carries no proposal`);

  let scenarioText;
  let letterText;
  let graphText;
  let reviewText;
  if (opt.outputs) {
    const raw = fs.readFileSync(opt.outputs, 'utf8').trim();
    let outputs;
    try { outputs = JSON.parse(raw); } catch { stop('graph: output', `the run did not return JSON; start: ${JSON.stringify(raw.slice(0, 80))}`); }
    scenarioText = outputs?.scenario?.value;
    letterText = outputs?.letter_markers?.value;
    graphText = outputs?.letter_checked?.value;
    reviewText = outputs?.review?.value;
    if (typeof scenarioText !== 'string' || typeof letterText !== 'string') stop('graph: output', 'the outputs scenario and letter_markers are missing');
    // The graph returns its Code node's verdict on every run, a stop included: without it nothing could be compared.
    if (typeof graphText !== 'string') stop('graph: output', "the output letter_checked is missing, so the graph's verdict cannot be compared with this step's: run build_graph.mjs and run the graph again");
  } else {
    scenarioText = fs.readFileSync(opt.scenario, 'utf8');
    letterText = fs.readFileSync(opt.letter, 'utf8');
    if (typeof opt.checked === 'string') graphText = fs.readFileSync(opt.checked, 'utf8');
    if (typeof opt.review === 'string') reviewText = fs.readFileSync(opt.review, 'utf8');
  }

  // No row, status, sign or marker may change in transit, even if it is absent from the prose.
  let received;
  try { received = JSON.parse(scenarioText); } catch { stop('scenario: identity', 'invalid scenario JSON'); }
  if (!isDeepStrictEqual(received, JSON.parse(macro.verified))) {
    stop('scenario: identity', 'the graph or app scenario differs from the verified macro table');
  }
  record('scenario: identity', 'OK', `complete verified table from ${facts.macro.sha256}`);

  // The writer's input is a view of the package (facts.py, writer_input): the same object the graph's node reads.
  const run = checkRun({ scenarioText, letterText, reportText, verifier, writer: { profile: facts.profile, ...facts.writer } });
  checks.push(...run.checks);
  // The graph's Code node ran the same module on the same texts. A different verdict or letter means the node in the
  // project file is not the one this code builds, or a text was changed on the way: nothing is printed.
  const shown = opt['graph-verdict'];
  if (typeof graphText !== 'string' && typeof shown !== 'string') {
    stop('graph: letter check', 'missing graph verdict: supply --checked or --graph-verdict from the same run');
  }
  if (typeof graphText === 'string') {
    let graph;
    try { graph = JSON.parse(graphText); } catch { stop('graph: letter check', `the graph's verdict is not JSON; start: ${JSON.stringify(graphText.trim().slice(0, 80))}`); }
    const same = graph.verdict === run.verdict && JSON.stringify(graph.letter ?? null) === JSON.stringify(run.filled ?? null);
    if (!same) stop('graph: letter check', `the graph's Code node says ${graph.verdict}${graph.reason ? ` (${graph.reason})` : ''} and this step says ${run.verdict}${run.reason ? ` (${run.reason})` : ''}, or their letters differ: run build_graph.mjs and run the graph again`);
    record('graph: letter check', 'OK', `the graph's Code node gave the same verdict (${graph.verdict}) and the same letter`);
  }
  // A run in the app hands over the verdict alone. A different one stops here, before anything is printed, as a
  // different letter would; the letters themselves are compared in the offline suite, where the whole output is read.
  if (typeof shown === 'string') {
    if (shown !== 'READY' && shown !== 'STOPPED') stop('graph: letter check', `the graph's verdict was not captured from the app (${shown})`);
    if (shown !== run.verdict) stop('graph: letter check', `the graph's Code node says ${shown} in the app and this step says ${run.verdict}${run.reason ? ` (${run.reason})` : ''}`);
    record('graph: letter check', 'OK', `the graph's Code node showed the same verdict in the app (${shown}); the app shows the verdict only`);
  }
  if (run.verdict !== 'READY') throw new Stop(run.reason);
  const { filled, table } = run;
  // Objections and sentences left without a verdict go to the advisor as warnings, below. A review that was given and
  // cannot be read is a technical failure: v7.mjs refuses it, so no letter or READY may be left behind here. A graph
  // run (--outputs) returns the review of every READY letter as text: one that is missing there, or is not text, is
  // the same failure. Only the app's texts may come without a review (no --review).
  const review = typeof reviewText === 'string' ? readReview(reviewText, proseForReview(filled, facts.writer)) : { error: 'the reviewer did not run', flags: [], unread: [] };
  if ((opt.outputs || typeof reviewText === 'string') && review.error) stop('letter: reviewer', `${review.error}: the prose was not reviewed against the facts`);

  fs.writeFileSync(path.join(outDir, 'letter.json'), JSON.stringify(filled, null, 2));
  // Every figure the letter states, by where it enters: each marker the writer used, with its source, and each value
  // of the projections table, with the report it was verified in.
  const trace = [['marker', 'value', 'label', 'source']];
  const source = macro.trace.tables[0];
  const reportSource = `macro report "${facts.report.title}" of ${facts.report.date}, sha256 ${macro.trace.sha256}`;
  const actualsSource = macro.actuals && `macro report "${macro.actuals.source.title}" of ${macro.actuals.source.published}, page ${macro.actuals.source.page}, `
    + `${macro.actuals.source.url}, local sha256 ${facts.sources.macro_actuals.sha256}`;
  const cellSources = {};
  for (const row of table.rows) table.years.forEach((y, i) => {
    const column = macro.trace.first_output_column + i;
    const line = source.rows[row.key].cells[column - 1].line;
    cellSources[`proj_${row.key}_${y.year}`] = macro.actuals?.year === y.year ? actualsSource : `${reportSource}, line ${line}, column ${column}`;
  });
  const projections = verifier.projectionMarkers(table);
  for (const name of run.used) {
    const m = facts.markers[name] ?? projections[name];
    trace.push([name, m.value, m.label, facts.markers[name]?.source ?? cellSources[name]]);
  }
  for (const row of table.rows) table.years.forEach((y, i) => trace.push([`table: ${row.key} ${y.year}`, row.values[i], row.label, cellSources[`proj_${row.key}_${y.year}`]]));
  fs.writeFileSync(path.join(outDir, 'trace.csv'), '\ufeff' + trace.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(';')).join('\r\n'));

  const htmlFile = path.join(outDir, 'letter.html');
  const demo = Boolean(opt.demo);
  const browser = opt['no-pdf'] ? null : await loadPlaywright().chromium.launch();
  try {
  // The page budget: each page's free height is measured before printing and the page rearranged, in a fixed order,
  // until both fit. Without the PDF nothing is measured and the page is the first arrangement.
  let html = renderLetter(facts.letter, filled, { demo });
  if (browser) {
    const fit = await fitLetter(facts.letter, filled, { demo, measure: text => measure(browser, text) });
    if (!fit.arrangement) {
      stop('page: fit', `the letter does not fit two pages with ${RESERVE_MM} mm to spare in any arrangement; free height: `
        + fit.tried.map(t => `${t.id} (${freeText(t.free)})`).join('; '));
    }
    html = fit.html;
    const omitted = fit.arrangement.omits.map(o => o.what);
    record('page: fit', omitted.length ? 'WARNING' : 'OK', `free height before printing: ${freeText(fit.free)}; arrangement ${fit.tried.length} of the page budget (${fit.arrangement.id})`
      + (omitted.length ? `; left out to fit two pages: ${omitted.join('; ')}` : '; nothing left out'));
  }
  // C1 on the whole page, notes and tables included: nothing of the build reaches the client.
  const reference = technicalReference(facts.letter.notes.join(' ')) || technicalReference(html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' '));
  if (reference) stop('page: technical reference', `a reference of the build on the page: "${reference}"`);
  record('page: technical reference', 'OK', 'no decision code, file, field or marker name on the page');
  fs.writeFileSync(htmlFile, html);
  if (browser) {
    const pages = await printPdf(browser, htmlFile, path.join(outDir, 'letter.pdf'));
    // The case asks for at most two pages; zero means the count itself failed.
    if (pages < 1 || pages > MAX_PAGES) stop('pdf: pages', `${pages} page(s); the letter must have one to ${MAX_PAGES}`);
    record('pdf: pages', 'OK', `${pages} page(s) (limit ${MAX_PAGES})`);
  }
  } finally {
    await browser?.close();
  }
  // What the advisor must see before sending: the engine's signals on the statement, the classes the rule and the
  // engine read differently, and what the rule left out of the letter.
  // The sentences the reviewer objects to, with the fact it compared each one with.
  if (review.error) record('letter: reviewer', 'WARNING', `${review.error}: the prose was not reviewed against the facts`);
  else if (review.unread.length) record('letter: reviewer', 'WARNING', 'no verdict on: ' + review.unread.map(s => JSON.stringify(s)).join(', '));
  else if (!review.flags.length) record('letter: reviewer', 'OK', 'the reviewer found no sentence the facts do not support');
  for (const f of review.flags) record('letter: reviewer', 'WARNING', `${f.field}: "${f.sentence}" (${f.verdict}: ${f.why}) [fact: ${f.fact}]`);
  if (opt.demo) record('letter: demonstration', 'WARNING', 'the prose is the offline stand-in\'s fixed reply, not the model\'s; every page says so');
  for (const warning of facts.statement_warnings ?? []) record('statement: warning', 'WARNING', warning);
  for (const item of facts.class_checks ?? []) record('recommendation: class', 'WARNING', `${item.holding} (BRL ${item.value.toFixed(2)}) is classed ${item.rule_class} by the rule and ${item.engine_exposure} by the returns engine: confirm the class (E-08)`);
  const pending = facts.rule?.advisor_pending ?? [];
  if (pending.length) record('recommendation: advisor list', 'WARNING', `${pending.length} item(s) the letter does not carry: ${pending.map(item => item.topic).join('; ')}`);
  writeReport('READY');
  const warnings = checks.filter(c => c.status === 'WARNING');
  console.log(`READY for the advisor's review · ${checks.length} checks · ${warnings.length} warning(s) -> ${outDir}`);
  warnings.forEach(c => console.log(`  WARNING ${c.code}: ${c.detail}`));
} catch (err) {
  // Any failure, planned or not, leaves a STOPPED verdict and no letter files from this run.
  clearLetter();
  if (!(err instanceof Stop)) record('unexpected error', 'STOPPED', err?.message ?? String(err));
  writeReport('STOPPED');
  console.error(`STOPPED: ${err?.message ?? err}`);
  process.exitCode = err instanceof Stop ? 3 : 1;
}
