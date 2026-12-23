// Reads one writer reply offline and lists the stops of the letter check on the reply as written. The graph and the
// print step stop at the first, so a reply with several faults otherwise shows one per run. This runs the same
// letter_check.mjs on the same texts with its "diagnose" option; it prints no letter, writes no file and calls no model.
//
// Reading the list. A field without text or with a malformed marker gets one line. A typed value or a wrong marker
// where a reference is required gets two, the fault and the reference it left missing: correct the first and run
// again. The two checks made on the assembled letter (technical reference, fixed closing) appear only when nothing
// else stops.
//
//   node pipeline/diagnose.mjs --run <capture folder>    writer_input.json, scenario.txt and letter.txt of one app run
//   node pipeline/diagnose.mjs --writer-input <file> --scenario <file> --letter <file>
//        [--report <macro report .txt>]                  default: the case's report
//
// The writer's input must have the schema the check reads. A reply saved with an input of another schema can be read
// with the current writer_input.json of the same client and month in its place: the result then says how that reply
// fares under the current check, not how it fared when it was written.
//
// Exit 0: the reply is READY. Exit 3: STOPPED, one line per stop; the first is the one the letter check reports in
// production. Exit 2: usage, or a writer's input of another format.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as verifier from './scenario_check.mjs';
import { checkRun } from './letter_check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const opt = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]]] : pairs), []));
const file = (key, name) => opt[key] ?? (opt.run && path.join(opt.run, name));
const [writerInput, scenario, letter] = [file('writer-input', 'writer_input.json'), file('scenario', 'scenario.txt'), file('letter', 'letter.txt')];
if (!writerInput || !scenario || !letter) {
  console.error('usage: node pipeline/diagnose.mjs --run <capture folder> | --writer-input <file> --scenario <file> --letter <file> [--report <file>]');
  process.exit(2);
}
const read = name => fs.readFileSync(name, 'utf8');
const WRITER_SCHEMA = 'enter-thin-writer/12';
const writer = JSON.parse(read(writerInput));
if (writer.schema !== WRITER_SCHEMA) {
  console.error(`the writer's input is ${JSON.stringify(writer.schema ?? null)} and the letter check reads ${WRITER_SCHEMA}: give the current writer_input.json `
    + 'of the same client and month with this reply (--writer-input <file> --scenario <file> --letter <file>)');
  process.exit(2);
}

const run = checkRun({
  writer, scenarioText: read(scenario), letterText: read(letter),
  reportText: read(opt.report ?? path.join(here, '..', '..', 'inputs', 'XP - Macro analysis.txt')), verifier, diagnose: true,
});
const stops = run.checks.filter(c => c.status === 'STOPPED');
console.log(run.verdict === 'READY' ? 'READY: no check stops this reply' : `STOPPED: ${stops.length} stop(s); the letter check reports the first in production`);
for (const c of run.checks.filter(c => c.status !== 'OK')) console.log(`  ${c.status} ${c.code}: ${c.detail}`);
process.exitCode = run.verdict === 'READY' ? 0 : 3;
