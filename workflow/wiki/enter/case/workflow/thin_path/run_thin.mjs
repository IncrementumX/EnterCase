// Runs the thin path end to end from the terminal, with the model replaced by the local stand-in of
// v_enter/run_offline.mjs. Nothing leaves the machine. The real model runs only in the Rivet app,
// with Eduardo (DEC-14); for that run, see README.md in this folder.
//
//   node wiki/enter/case/workflow/thin_path/run_thin.mjs --cli <rivet-cli/bin/cli.js> --out <folder>
//        [--case <returns case folder>] [--replies <stage->reply JSON>] [--profile|--report <input file>]
//        [--macro-cache <folder>] [--no-pdf]
//
// --case defaults to the exercise (returns/cases/albert_2025-04); --replies defaults to tests/replies_ok.json, the
// stand-in's fixed answers for the writer and optional reviewer. Because the prose is a fixed reply, the letter is a
// demonstration and every page says so.
//
// Steps, each stopping the run with its reason:
//   facts        facts.py runs the returns engine into <out>/returns/ and writes <out>/facts.json and
//                <out>/writer_input.json;
//   build_graph  build_graph.mjs writes a copy of the project to <out>/graph.rivet-project whose Read File nodes
//                point at the writer's input, the original report and the shared scenario;
//   rivet        run_offline.mjs runs main_challenge_incrementumtest on the CLI (requests logged in
//                <out>/rivet/requests.jsonl, with client data: keep it local);
//   finish       finish.mjs checks the replies, fills the markers and prints the letter to <out>/letter/.
// What an earlier run left in <out> is removed first, so a failed run can never sit next to an older letter.
// <out>/run.json records every run, stopped or not: the steps, their exit codes, the verdict and the reason.
//
// Exit code: 0 letter ready for the advisor's review; 2 an input is missing, unreadable or inconsistent, or the
// returns engine stopped; 1 the graph run failed; 3 the check stopped the letter.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const opt = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  if (!argv[i].startsWith('--')) continue;
  const next = argv[i + 1];
  opt[argv[i].slice(2)] = next === undefined || next.startsWith('--') ? true : argv[(i += 1)];
}
if (!opt.cli || !opt.out) {
  console.error('usage: run_thin.mjs --cli <rivet-cli/bin/cli.js> --out <folder> [--case <folder>] [--replies <file>] [--profile|--report <file>] [--no-pdf]');
  process.exit(2);
}
const out = path.resolve(opt.out);
const cli = path.resolve(opt.cli);
const modules = path.resolve(cli, '..', '..', '..', '..');  // <node_modules>/@ironclad/rivet-cli/bin/cli.js
const caseDir = path.resolve(opt.case ?? path.join(here, '..', 'returns', 'cases', 'albert_2025-04'));
const replies = path.resolve(opt.replies ?? path.join(here, 'tests', 'replies_ok.json'));
// The graph and the finish step need the report's path; facts.py decides whether it can be read.
function reportPath() {
  if (opt.report) return path.resolve(opt.report);
  try {
    const named = JSON.parse(fs.readFileSync(path.join(caseDir, 'case.json'), 'utf8')).statement?.report;
    if (named) return path.resolve(caseDir, named);
  } catch { /* facts.py reports a missing or unreadable case */ }
  return path.join(caseDir, 'report-not-named-by-the-case.txt');
}
const report = reportPath();
const facts = path.join(out, 'facts.json');
for (const name of ['facts.json', 'writer_input.json', 'returns', 'graph.rivet-project', 'rivet', 'letter', 'run.json']) fs.rmSync(path.join(out, name), { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const steps = [];
const started = new Date();
let macro;
function close(verdict, exitCode, stoppedAt, reason) {
  fs.writeFileSync(path.join(out, 'run.json'), JSON.stringify({
    verdict, exit_code: exitCode, stopped_at: stoppedAt ?? null, reason: reason ?? null, model: 'offline stand-in (fixed replies)',
    started_at: started.toISOString(), seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    case: caseDir, replies, report, macro, steps,
    calls: fs.existsSync(path.join(out, 'rivet', 'requests.jsonl'))
      ? fs.readFileSync(path.join(out, 'rivet', 'requests.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line).stage) : [],
  }, null, 2));
  process.exit(exitCode);
}

function step(name, command, args, failCode) {
  const began = Date.now();
  const result = spawnSync(command, args, { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  steps.push({ step: name, exit: result.status, seconds: Number(((Date.now() - began) / 1000).toFixed(1)) });
  if (result.status !== 0) {
    console.error(`run_thin: ${name} ended with code ${result.status}`);
    const said = (result.stderr ?? '').trim().split('\n').filter(Boolean);
    close('STOPPED', failCode ?? result.status ?? 1, name, (said.find(line => line.startsWith('STOPPED:')) ?? said.at(-1) ?? '').replace(/^STOPPED:\s*/, ''));
  }
}

const inputs = ['profile', 'report', 'macro-cache'].flatMap(key => (opt[key] ? [`--${key}`, path.resolve(opt[key])] : []));
step('facts', 'python', ['-X', 'utf8', '-B', path.join(here, 'facts.py'), '--case', caseDir, '--out', facts, ...inputs]);
macro = JSON.parse(fs.readFileSync(facts, 'utf8')).macro;
step('build_graph', process.execPath, [path.join(here, 'build_graph.mjs'), '--modules', modules, '--out', path.join(out, 'graph.rivet-project'), '--writer-input', path.join(out, 'writer_input.json'), '--report-path', report, '--scenario', macro.scenario], 1);
step('rivet', process.execPath, [path.join(here, '..', 'v_enter', 'run_offline.mjs'), '--cli', cli, '--project', path.join(out, 'graph.rivet-project'),
  '--out', path.join(out, 'rivet'), '--graph', 'main_challenge_incrementumtest', '--replies', replies], 1);
step('finish', process.execPath, [path.join(here, 'finish.mjs'), '--facts', facts, '--report', report, '--outputs', path.join(out, 'rivet', 'cli_stdout.txt'),
  '--out', path.join(out, 'letter'), '--demo', ...(opt['no-pdf'] ? ['--no-pdf'] : [])]);
close('READY', 0);
