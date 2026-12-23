// The entry point of the workflow. From this folder: node run.mjs --offline | --layout <run folder> | --real
// One action after setup. Only --real may reach Rivet Desktop, and only run_app clicks Run.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createRequire } from 'node:module';
import { NODES, cardNames, capturedVerdict, desktopChats, readCards } from './pipeline/desktop_capture.mjs';
import { readReview } from './pipeline/letter_check.mjs';
import { readMacro } from './pipeline/macro_input.mjs';

const workflow = import.meta.dirname;
const pipeline = path.join(workflow, 'pipeline');
const modules = path.join(workflow, 'node_modules');
const report = path.join(workflow, '../inputs/XP - Macro analysis.txt');
const scripts = path.join(workflow, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin');
const python = path.join(scripts, process.platform === 'win32' ? 'python.exe' : 'python');
// run_offline invokes "python". Set PATH for this process tree only, including Windows' mixed-case Path.
const env = { ...process.env, PYTHONUTF8: '1' };
const pathKey = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH';
env[pathKey] = scripts + path.delimiter + env[pathKey];
const read = file => fs.readFileSync(file, 'utf8');
const json = file => JSON.parse(read(file));
const usage = 'Uso: node run.mjs --offline | --layout <pasta-da-tentativa> | --real [--openai-region us] (consome API)';
function fail(message, code = 1) {
  throw Object.assign(new Error(message), { exitCode: code });
}
function step(command, args) {
  const child = spawnSync(command, args, { cwd: workflow, env, encoding: 'utf8' });
  if (child.error) throw child.error;
  if (child.status !== 0) {
    const lines = (child.stderr.trim() || child.stdout.trim()).split('\n');
    // Start at the reason. On Node.js 26 the stack trace under it is longer than the ten lines shown.
    const reason = lines.findIndex(line => /^(STOPPED:|[\w.]*Error\b)/.test(line));
    // A step that stops already says STOPPED, and the last lines of this file say it again.
    const detail = lines.slice(reason < 0 ? -10 : reason).slice(0, 10).join('\n').replace(/^STOPPED: /, '');
    fail(detail || 'Falha em ' + path.basename(args[0]), child.status || 1);
  }
}
const node = (script, ...args) => step(process.execPath, [path.join(pipeline, script), ...args]);

function ready(result) {
  if (result?.verdict === 'STOPPED') {
    fail(result.stop_reason || result.reason || 'Tentativa bloqueada', result.finish_exit === 1 ? 1 : 3);
  }
  if (result?.verdict !== 'READY') fail('Veredito ausente ou inválido.');
}

// Read only the single-run record next to the requested attempt. Check the replies against the
// actual cards so a different run's review, writer text or verdict cannot silently be reused.
function desktopResult(dir, facts, verified) {
  const tag = path.basename(dir);
  const parent = path.dirname(dir);
  const rows = json(path.join(parent, 'runs-' + tag + '.json'));
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.run !== tag) fail('Tentativa ausente ou ambígua: ' + tag);
  const row = rows[0];
  ready(row);
  if (row.graph_verdict !== 'READY' || row.agree !== true || row.finish_exit !== 0 || row.pages !== 2 ||
      row.model_calls !== 2 || row.report_sha256 !== facts.sources.report.sha256 || row.macro_sha256 !== facts.macro.sha256) {
    fail('Grafo, conferência, fontes ou exportação inconsistentes: ' + tag);
  }
  const match = /^(.+)-(\d+)$/.exec(tag);
  if (!match) fail('Identificador inválido: ' + tag);
  const cards = readCards(path.join(parent, 'captures', tag + '.json'));
  const before = readCards(path.join(parent, 'captures', 'before-' + match[1] + '-' + Number(match[2]) + '.json'));
  const names = cardNames(false);
  if (Object.keys(cards).length !== NODES || capturedVerdict(cards, names) !== row.graph_verdict) fail('Captura incompleta: ' + tag);
  const chats = desktopChats(cards, before, names, row.graph_verdict);
  const file = name => path.join(dir, name + '.txt');
  if (row.writer_tokens !== chats.writer.tokens || row.reviewer_tokens !== chats.reviewer.tokens ||
      read(file('letter')) !== chats.writer.reply || read(file('review')) !== chats.reviewer.reply ||
      read(file('scenario')) !== verified || !isDeepStrictEqual(facts, json(path.join(parent, 'facts.json')))) {
    fail('Os arquivos não correspondem à captura de ' + tag);
  }
  return { demo: false, review: chats.reviewer.reply, args: ['--scenario', file('scenario'), '--letter', file('letter'),
    '--review', file('review'), '--graph-verdict', row.graph_verdict] };
}

function offlineResult(dir) {
  const run = json(path.join(dir, 'run.json'));
  ready(run);
  const file = path.join(dir, 'rivet', 'cli_stdout.txt');
  const outputs = json(file);
  if (run.exit_code !== 0 || !isDeepStrictEqual(run.calls, ['writer', 'reviewer']) ||
      JSON.parse(outputs.letter_checked.value).verdict !== 'READY') fail('Simulação incompleta.');
  return { demo: true, review: outputs.review?.value, args: ['--outputs', file, '--demo'] };
}

function verifyPdf(folder, demo) {
  const sheet = json(path.join(folder, 'checks.json'));
  ready(sheet);
  const ok = code => sheet.checks.some(c => c.code === code && c.status === 'OK');
  if (sheet.demo !== demo || !ok('graph: letter check') || !ok('pdf: pages') ||
      sheet.checks.some(c => c.status === 'STOPPED')) fail('A conferência do PDF falhou.');
  const pdf = path.join(folder, 'letter.pdf');
  step(python, ['-B', '-c', 'import fitz, sys\nwith fitz.open(sys.argv[1]) as pdf:\n if not pdf.is_pdf or len(pdf) != 2: sys.exit("PDF inválido ou sem duas páginas")', pdf]);
  console.log('READY' + (demo ? ' (demonstração)' : ' para revisão humana') + ' — ' + pdf);
  console.log('Conferência: ' + path.join(folder, 'checks.json'));
}

// The letter is verified by now. The sheet is loaded and printed here so that no failure of its own can take the letter,
// or the exit code, with it.
async function advisorSheet(letter, facts, run) {
  try {
    const { writeAdvisorSheet } = await import('./pipeline/advisor_sheet.mjs');
    const { chromium } = createRequire(import.meta.url)(path.join(modules, 'playwright'));
    const file = await writeAdvisorSheet({ facts, run, chromium, checks: json(path.join(letter, 'checks.json')),
      out: path.join(path.dirname(letter), 'advisor_sheet') });
    console.log('Ficha do assessor (uso interno): ' + file);
  } catch (error) {
    console.error('ATENÇÃO: a carta acima é válida, mas a ficha do assessor NÃO foi gerada. Motivo: ' + error.message);
  }
}

async function runDesktop(out, region) {
  const id = path.basename(out);
  const facts = path.join(out, 'facts.json');
  const project = path.join(out, 'desktop.rivet-project');
  const app = (...args) => node('../rivet/rivet_app.mjs', ...args);
  step(python, ['-X', 'utf8', '-B', path.join(pipeline, 'facts.py'), '--out', facts]);
  node('build_graph.mjs', '--modules', modules, '--writer-input', path.join(out, 'writer_input.json'),
    '--out', project, '--desktop-label', id, ...region);
  node('run_app.mjs', '--preflight', '--facts', facts);
  // Detect a missing print browser before any paid action.
  const { chromium } = createRequire(import.meta.url)(path.join(modules, 'playwright'));
  await (await chromium.launch()).close();
  app('start');
  app('open', project);
  app('graph', 'main_challenge_incrementumtest', '--project', project);
  app('fit', String(NODES), '--project', project);
  console.log('Rivet Desktop: uma tentativa com API. Não clique em Run nem troque de aba.');
  node('run_app.mjs', '--facts', facts, '--project', project, '--label', id, '--runs', '1', '--out', out);
  return path.join(out, id + '-01');
}

async function main(args) {
  const [mode, source] = args;
  const layout = mode === '--layout';
  // A key of a project with US data residency is answered only at OpenAI's regional address.
  const region = args.join(' ') === '--real --openai-region us' ? args.slice(1) : [];
  if (layout ? args.length !== 2 || !source || source.startsWith('-') :
      args.length !== 1 + region.length || !['--offline', '--real'].includes(mode)) fail(usage, 2);
  if (!fs.existsSync(python) || !fs.existsSync(path.join(modules, 'playwright'))) {
    fail('Siga a instalação em workflow/README.md para preparar o Python e o Node.js.', 2);
  }
  if (layout) {
    // Every run keeps its facts. A demonstration keeps its record, run.json, in the same folder. A live run keeps it beside.
    const given = path.resolve(source);
    const records = [path.join(given, 'run.json'), path.join(path.dirname(given), 'runs-' + path.basename(given) + '.json')];
    if (!fs.existsSync(path.join(given, 'facts.json')) || !records.some(file => fs.existsSync(file))) {
      fail('Esta não é a pasta de uma execução completa: ' + given + '. Use a pasta que o terminal mostrou depois de "Captura".', 2);
    }
  }
  const base = path.join(workflow, 'runs', mode.slice(2));
  fs.mkdirSync(base, { recursive: true });
  const out = fs.mkdtempSync(path.join(base, 'run_'));
  console.log('Saída: ' + out);
  let dir = out;
  if (layout) dir = path.resolve(source);
  else if (mode === '--offline') {
    node('run_offline.mjs', '--cli', path.join(modules, '@ironclad/rivet-cli/bin/cli.js'), '--out', out);
  } else dir = await runDesktop(out, region);

  const recorded = json(path.join(dir, 'facts.json'));
  const writer = json(path.join(dir, 'writer_input.json'));
  if (!isDeepStrictEqual(writer, { schema: 'enter-thin-writer/12', profile: recorded.profile, ...recorded.writer })) {
    fail('writer_input.json diverge de facts.json.');
  }
  // Every new run keeps a copy of the macro files it used. A capture without that copy, made with run_app.mjs alone,
  // reads the cache its facts name. Only the paths in a new layout copy may change. readMacro checks every hash.
  const facts = structuredClone(recorded);
  const local = path.join(dir, 'macro');
  if (layout && fs.existsSync(local)) {
    for (const key of ['scenario', 'trace']) facts.macro[key] = path.join(local, key + '.json');
    if (facts.macro.actuals) facts.macro.actuals.file = path.join(local, 'actuals.json');
  }
  const { verified } = readMacro(facts, report);
  // Preserve the inputs for an audit even when the graph stops or the review is unreadable.
  if (!layout) {
    fs.mkdirSync(local);
    for (const key of ['scenario', 'trace']) fs.copyFileSync(facts.macro[key], path.join(local, key + '.json'));
    if (facts.macro.actuals) fs.copyFileSync(facts.macro.actuals.file, path.join(local, 'actuals.json'));
    console.log('Captura: ' + dir);
  }
  const demo = mode === '--offline' || (layout && fs.existsSync(path.join(dir, 'run.json')));
  const result = demo ? offlineResult(dir) : desktopResult(dir, recorded, verified);
  const review = readReview(result.review, '');
  if (review.error) fail('Revisão inválida: ' + review.error, 3);
  const folder = path.join(layout ? out : dir, 'letter');
  if (layout) {
    const copy = path.join(out, 'facts.json');
    fs.writeFileSync(copy, JSON.stringify(facts, null, 2), { flag: 'wx' });
    node('finish.mjs', '--facts', copy, '--report', report, ...result.args, '--out', folder);
  }
  verifyPdf(folder, result.demo);
  await advisorSheet(folder, facts, path.basename(dir));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error('STOPPED: ' + error.message);
  process.exitCode = error.exitCode ?? 1;
}
