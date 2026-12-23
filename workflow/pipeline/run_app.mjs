// Runs the letter graph in Rivet Desktop, saves what each run shows and prints its letter. run.mjs --real calls it once.
//
//   node pipeline/run_app.mjs --preflight [--facts <file>] [--report <file>] [--scenario <cached JSON>]
//   node pipeline/run_app.mjs --label <name> --runs <n> --out <folder> [--first <index>] [--facts <file>]
//        [--report <file>] [--scenario <cached JSON>] [--project <file expected in the active tab>] [--writer-reply <file>]
//
// --preflight checks the local inputs without connecting to Rivet. Every other run calls the model and is paid.
// --writer-reply names the fixed reply of a project built with build_graph.mjs --writer-reply: only the reviewer is called.
// Before clicking Run, it checks the visible cards and input paths: a restored tab may hold another version.
// The verified macro table is shared, while the writer, reviewer, letter verdict, tokens and time are per run.
// Captures and letters contain client information. Keep them local. See workflow/README.md for the live run.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { reconstructedPrompts } from './prompt_context.mjs';
import { proseForReview } from './letter_check.mjs';
import { readMacro } from './macro_input.mjs';
import { NODES, cardNames, capturedVerdict, desktopChats, readCards } from './desktop_capture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const argv = process.argv.slice(2);
const opt = { preflight: argv.includes('--preflight') };
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--preflight') continue;
  if (!argv[i].startsWith('--') || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`Expected an option and value at ${argv[i]}`);
  opt[argv[i].slice(2)] = argv[++i];
}
const first = Number(opt.first ?? 1);
if (!opt.preflight && (!opt.label || !opt.out || !Number.isInteger(Number(opt.runs)) || Number(opt.runs) < 1 || !Number.isInteger(first) || first < 1)) {
  console.error('usage: node pipeline/run_app.mjs --preflight | --label <name> --runs <n> --out <folder> [--first <index>] [--project <file>] [--facts <file>] [--report <file>] [--scenario <file>] [--writer-reply <file>]');
  process.exit(2);
}
const facts = path.resolve(opt.facts ?? path.join(root, 'runs', 'facts.json'));
const report = path.resolve(opt.report ?? path.join(here, '..', '..', 'inputs', 'XP - Macro analysis.txt'));
const packageData = JSON.parse(fs.readFileSync(facts, 'utf8'));
if (!packageData.macro?.scenario || packageData.schema !== 'enter-thin-facts/16') throw new Error('Rebuild the current package with facts.py');
const scenario = path.resolve(opt.scenario ?? packageData.macro.scenario);
const fixedWriter = opt['writer-reply'] ? fs.readFileSync(opt['writer-reply'], 'utf8') : null;
const writerInput = path.join(path.dirname(facts), 'writer_input.json');
const writer = JSON.parse(fs.readFileSync(writerInput, 'utf8'));
if (!isDeepStrictEqual(writer, { schema: 'enter-thin-writer/12', profile: packageData.profile, ...packageData.writer })) {
  throw new Error('writer_input.json differs from facts.json. Run facts.py again.');
}
if (!packageData.letter?.client_notes || (packageData.letter.recommendations.plans?.length ?? 0) !== packageData.rule.proposals.length) {
  throw new Error('Rebuild the letter view with facts.py before a model call');
}
const { verified } = readMacro(packageData, report, scenario);
const table = JSON.parse(verified);
console.log(`Macro: ${table.rows.length} rows, ${Object.keys(table.markers).length} markers, sha256 ${packageData.macro.sha256}`);
if (opt.preflight) {
  console.log('Inputs verified. No Rivet connection or model call.');
  process.exit(0);
}

const out = path.resolve(opt.out);
for (let i = first; i < first + Number(opt.runs); i++) {
  const tag = `${opt.label}-${String(i).padStart(2, '0')}`;
  if (fs.existsSync(path.join(out, tag)) || fs.existsSync(path.join(out, 'captures', tag + '.json'))) {
    throw new Error(`Attempt already recorded: ${tag}`);
  }
}
const columns = ['run', 'verdict', 'graph_verdict', 'agree', 'report_sha256', 'macro_sha256', 'macro_rows', 'macro_cells', 'model_calls', 'pages', 'words', 'writer_tokens', 'reviewer_tokens', 'seconds',
  'stop_reason', 'letter_warnings', 'reviewer_flags', 'reviewer', 'finish_exit'];
const cell = value => (/[",\n]/.test(String(value ?? '')) ? `"${String(value).replace(/"/g, '""')}"` : String(value ?? ''));
const csvFile = path.join(out, 'runs.csv');
const earlier = fs.existsSync(csvFile) ? fs.readFileSync(csvFile, 'utf8').trimEnd().split('\n') : [];
if (earlier.length && earlier.shift() !== columns.join(',')) throw new Error('Use a new output directory for this version');
const CARDS = cardNames(Boolean(opt['writer-reply']));
const appScript = path.join(here, '..', 'rivet', 'rivet_app.mjs');
fs.mkdirSync(path.join(out, 'captures'), { recursive: true });
const before = path.join(out, 'captures', 'before-' + opt.label + '-' + first + '.json');
const project = opt.project ? ['--project', path.resolve(opt.project)] : [];
const inspect = spawnSync(process.execPath, [appScript, 'nodes', ...project, '--out', before], { encoding: 'utf8' });
if (inspect.status !== 0) throw new Error(inspect.stderr || 'Cannot inspect the app before Run');
const shown = readCards(before);
if (Object.keys(shown).length !== NODES || shown['SCENARIO CHAT'] || Object.values(CARDS).some(name => !shown[name])) {
  throw new Error('Open the current graph from disk and show all ' + NODES + ' nodes before Run');
}
for (const [card, file] of [['MACRO TABLE PATH', scenario], ['MACRO REPORT PATH', report], ['WRITER INPUT PATH (FACTS.PY)', writerInput]]) {
  const input = shown[card]?.text.split(/\nOUTPUT(?:\n|$)/)[0].replaceAll('\u00a0', ' ');
  if (input?.split('\n').slice(1).join('').trim() !== file) throw new Error(`Wrong or missing ${card}. Reload the generated graph from disk.`);
}

let previous = shown;
const rows = [];
let lost = 0;

for (let i = first; i < first + Number(opt.runs); i += 1) {
  const tag = `${opt.label}-${String(i).padStart(2, '0')}`;
  const capture = path.join(out, 'captures', `${tag}.json`);
  const dir = path.join(out, tag);
  fs.mkdirSync(dir); // Reserve before the click, even if the app times out.
  fs.copyFileSync(facts, path.join(dir, 'facts.json'));
  fs.copyFileSync(writerInput, path.join(dir, 'writer_input.json'));
  const app = spawnSync(process.execPath, [appScript, 'run', ...project, '--out', capture], { encoding: 'utf8' });
  if (app.status !== 0) { lost += 1; console.log(`${tag} APP ERROR ${(app.stderr || app.stdout).trim().split('\n').at(-1)}`); break; }
  const cards = readCards(capture);
  // The reviewer does not run on a stopped letter: its card is then empty, and the verdict says why.
  const missing = Object.values(CARDS).filter(name => !cards[name]);
  const failed = Object.values(cards).filter(node => /\berror\b/.test(node.cls)).map(node => node.text.split('\n')[0]);
  if (Object.keys(cards).length !== NODES || missing.length || failed.length) {
    lost += 1;
    console.log(`${tag} CAPTURE INCOMPLETE: ${Object.keys(cards).length} nodes${missing.length ? `, missing ${missing.join(', ')}` : ''}${failed.length ? `, with error ${failed.join(', ')}` : ''}`);
    break;
  }
  const graphVerdict = capturedVerdict(cards, CARDS);
  let chats;
  try {
    chats = desktopChats(cards, previous, CARDS, graphVerdict, fixedWriter !== null);
  } catch (error) {
    lost += 1;
    console.error(`${tag} CAPTURE INCOMPLETE: ${error.message}. Inspect ${capture} before retrying.`);
    break;
  }
  previous = cards;
  const review = chats.reviewer?.reply ?? '';
  fs.writeFileSync(path.join(dir, 'scenario.txt'), verified);
  fs.writeFileSync(path.join(dir, 'letter.txt'), fixedWriter ?? chats.writer.reply);
  fs.writeFileSync(path.join(dir, 'review.txt'), review);

  const finish = spawnSync(process.execPath, [path.join(here, 'finish.mjs'), '--facts', facts, '--report', report, '--scenario', path.join(dir, 'scenario.txt'),
    '--letter', path.join(dir, 'letter.txt'), '--graph-verdict', graphVerdict, ...(fixedWriter ? ['--demo'] : []), ...(review ? ['--review', path.join(dir, 'review.txt')] : []), '--out', path.join(dir, 'letter')], { encoding: 'utf8' });
  const sheet = JSON.parse(fs.readFileSync(path.join(dir, 'letter', 'checks.json'), 'utf8'));
  const filled = path.join(dir, 'letter', 'letter.json');
  const prose = fs.existsSync(filled) ? proseForReview(JSON.parse(fs.readFileSync(filled, 'utf8')), writer) : null;
  const prompts = reconstructedPrompts(writer, table, prose);
  if (!fixedWriter) fs.writeFileSync(path.join(dir, 'writer_prompt.reconstructed.txt'), prompts.writer);
  if (graphVerdict === 'READY' && prompts.reviewer) {
    fs.writeFileSync(path.join(dir, 'reviewer_prompt.reconstructed.txt'), prompts.reviewer);
  }
  const calls = Object.values(chats).filter(Boolean);
  const row = {
    run: tag, verdict: sheet.verdict, graph_verdict: graphVerdict, agree: sheet.checks.some(c => c.code === 'graph: letter check' && c.status === 'OK'),
    report_sha256: packageData.sources.report.sha256, macro_sha256: packageData.macro.sha256,
    macro_rows: table.rows.length, macro_cells: Object.keys(table.markers).length, model_calls: calls.length,
    pages: Number(sheet.checks.find(c => c.code === 'pdf: pages')?.detail.match(/^(\d+)/)?.[1] ?? NaN) || null,
    words: Number(sheet.checks.find(c => c.code === 'letter: length')?.detail.match(/^(\d+)/)?.[1] ?? NaN) || null,
    writer_tokens: chats.writer?.tokens ?? '',
    reviewer_tokens: chats.reviewer?.tokens ?? '',
    seconds: (calls.reduce((sum, chat) => sum + chat.ms, 0) / 1000).toFixed(1),
    reviewer_flags: sheet.checks.filter(c => c.code === 'letter: reviewer' && c.status === 'WARNING').length,
    stop_reason: sheet.checks.filter(c => c.status === 'STOPPED').map(c => `${c.code}: ${c.detail}`).join(' | '),
    letter_warnings: sheet.checks.filter(c => c.status === 'WARNING' && /^(letter|scenario)/.test(c.code) && c.code !== 'letter: reviewer').map(c => `${c.code}: ${c.detail}`).join(' | '),
    reviewer: sheet.checks.filter(c => c.code === 'letter: reviewer').map(c => c.detail).join(' | '),
    finish_exit: finish.status,
  };
  rows.push(row);
  console.log(JSON.stringify(row));
  // Exit 3 is a reported content stop. A broken exporter must not trigger another paid run.
  if (finish.status !== 0 && finish.status !== 3) {
    process.exitCode = 1;
    break;
  }
}

fs.writeFileSync(csvFile, [columns.join(','), ...earlier, ...rows.map(row => columns.map(key => cell(row[key])).join(','))].join('\n') + '\n');
fs.writeFileSync(path.join(out, `runs-${opt.label}-${String(first).padStart(2, '0')}.json`), JSON.stringify(rows, null, 2));
const ready = rows.filter(row => row.verdict === 'READY').length;
console.log(`${opt.label}: ${ready} READY of ${rows.length} checked${lost ? `, ${lost} not captured` : ''}; graph and finish agree in ${rows.filter(row => row.agree).length} -> ${csvFile}`);
if (lost) process.exitCode = 1;
