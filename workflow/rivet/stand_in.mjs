// Runs a Rivet graph with the real Rivet engine while every Chat node talks to a local
// stand-in for the OpenAI API. Nothing leaves the machine and nothing is billed.
//
// Why a stand-in instead of an empty API key: with no key the Chat node still posts the full
// prompt (client data) to api.openai.com before being rejected. Pointing OPENAI_ENDPOINT at
// 127.0.0.1 keeps the request local and lets us record exactly what each node would have sent.
//
// It knows a Chat by the heading of its prompt, in two graphs: the writer and the reviewer of enter_challenge.rivet-project,
// and the three summaries and the letter of the starter graph, inputs/starter.rivet-project. Each reply is fixed and
// carries a unique marker, so the next prompt shows which field it lands in. Only the reviewer's is made from its
// prompt: it approves every sentence. --replies, a JSON file from stage name to text, replaces any of them.
// This tests wiring, not model quality.
//
// Usage (from the workflow folder; the CLI itself runs in the project file's folder, which Read File paths are relative to):
//   node rivet/stand_in.mjs --cli node_modules/@ironclad/rivet-cli/bin/cli.js --project <file> \
//        --out <folder for raw logs> [--graph <name, default main_challenge>] [--bare] [--replies <stage->reply JSON>]
// --bare calls the CLI without a graph name.

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { createHash } from 'node:crypto';

const FROZEN_SUMMARIES = [
  {
    stage: 'portfolio_summary',
    promptHeading: 'Summarize the Client’s Portfolio Results',
    reply: '[[MARKER-PORTFOLIO-A1]] Frozen portfolio summary. Not produced by a model.',
  },
  {
    stage: 'risk_profile_summary',
    promptHeading: 'Summarize the Client’s Risk Profile',
    reply: '[[MARKER-PROFILE-B2]] Frozen risk profile summary. Not produced by a model.',
  },
  {
    stage: 'macro_summary',
    promptHeading: 'Summarize the Macroeconomic Outlook',
    reply: '[[MARKER-MACRO-C3]] Frozen macro summary. Not produced by a model.',
  },
];
// The reviewer owes one verdict per numbered sentence, so its stand-in reads the numbers off the prompt.
const everySentenceOk = (prompt) =>
  JSON.stringify({ checks: [...prompt.matchAll(/^\((\d+)\) \[/gm)].map(([, n]) => ({ n: Number(n), fact: 'none needed', compare: 'stand-in', verdict: 'ok' })) });
const LETTER_STAGES = [
  { stage: 'writer', promptHeading: '# Monthly client letter with markers in place of numbers', reply: '[[MARKER-WRITER-F6]]' },
  { stage: 'reviewer', promptHeading: '# Review of a monthly client letter against its facts', reply: everySentenceOk },
];
const FINAL_STAGE = {
  stage: 'letter',
  promptHeading: 'Write the Monthly Investment Letter',
  reply: '[[MARKER-LETTER-D4]] Stand-in letter. Not produced by a model.',
};

function parseArgs(argv) {
  const args = { graph: 'main_challenge', bare: false };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--bare') args.bare = true;
    else if (key.startsWith('--')) args[key.slice(2)] = argv[(i += 1)];
  }
  for (const required of ['cli', 'project', 'out']) {
    if (!args[required]) throw new Error(`Missing --${required}`);
  }
  return args;
}

function classify(promptText) {
  return (
    [...FROZEN_SUMMARIES, FINAL_STAGE, ...LETTER_STAGES].find((s) => promptText.includes(s.promptHeading)) ?? {
      stage: 'unrecognized',
      reply: '[[MARKER-UNRECOGNIZED]]',
    }
  );
}

function messageText(message) {
  if (typeof message.content === 'string') return message.content;
  return (message.content ?? []).map((part) => part.text ?? '').join('');
}

function startStandIn(logFile) {
  let sequence = 0;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      const promptText = (body.messages ?? []).map(messageText).join('\n');
      const stage = classify(promptText);
      const reply = replies[stage.stage] ?? (typeof stage.reply === 'function' ? stage.reply(promptText) : stage.reply);
      sequence += 1;
      appendFileSync(
        logFile,
        `${JSON.stringify({
          sequence,
          stage: stage.stage,
          path: req.url,
          model: body.model,
          temperature: body.temperature,
          max_tokens: body.max_tokens ?? body.max_completion_tokens,
          reasoning_effort: body.reasoning_effort,
          stream: body.stream,
          response_format: body.response_format,
          promptChars: promptText.length,
          promptSha256: createHash('sha256').update(promptText).digest('hex'),
          promptText,
        })}\n`,
      );
      const chunk = (delta, finish) =>
        `data: ${JSON.stringify({
          id: `standin-${sequence}`,
          object: 'chat.completion.chunk',
          model: body.model,
          choices: [{ index: 0, delta, finish_reason: finish }],
        })}\n\n`;
      if (body.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(chunk({ role: 'assistant', content: reply }, null));
        res.write(chunk({}, 'stop'));
        res.end('data: [DONE]\n\n');
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: `standin-${sequence}`,
            object: 'chat.completion',
            model: body.model,
            choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          }),
        );
      }
    });
  });
  return new Promise((ready) => server.listen(0, '127.0.0.1', () => ready(server)));
}

const args = parseArgs(process.argv.slice(2));
const replies = args.replies ? JSON.parse(readFileSync(resolve(args.replies), 'utf8')) : {};
const outDir = resolve(args.out);
mkdirSync(outDir, { recursive: true });
const requestLog = resolve(outDir, 'requests.jsonl');
writeFileSync(requestLog, '');

const projectPath = resolve(args.project);
const server = await startStandIn(requestLog);
const endpoint = `http://127.0.0.1:${server.address().port}/v1/chat/completions`;

const cliArgs = [resolve(args.cli), 'run', basename(projectPath)];
if (!args.bare) cliArgs.push(args.graph);

const child = spawn(process.execPath, cliArgs, {
  cwd: dirname(projectPath),
  env: { ...process.env, OPENAI_ENDPOINT: endpoint, OPENAI_API_KEY: 'offline-stand-in', OPENAI_ORG_ID: '' },
});
let stdout = '';
let stderr = '';
child.stdout.on('data', (d) => (stdout += d));
child.stderr.on('data', (d) => (stderr += d));
child.on('close', (exitCode) => {
  server.close();
  writeFileSync(resolve(outDir, 'cli_stdout.txt'), stdout);
  writeFileSync(resolve(outDir, 'cli_stderr.txt'), stderr);
  writeFileSync(
    resolve(outDir, 'run.json'),
    JSON.stringify({ command: ['rivet', ...cliArgs.slice(1)], exitCode, standIn: true }, null, 2),
  );
  console.log(`exit ${exitCode} · stdout ${stdout.length} chars · stderr ${stderr.length} chars · log ${requestLog}`);
  process.exitCode = exitCode ?? 1;
});
