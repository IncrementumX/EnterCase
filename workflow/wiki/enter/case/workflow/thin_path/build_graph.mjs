// Writes the thin path into the main_challenge_incrementumtest graph of the v_enter project, and
// preserves the other graphs. The graph is generated, never edited by hand: change this script
// and run it again.
//
//   node wiki/enter/case/workflow/thin_path/build_graph.mjs --modules <node_modules with @ironclad/rivet-core>
//        [--project <in>] [--out <out>] [--writer-input <file>] [--facts <file>] [--report-path <file>] [--scenario <file>]
//        [--writer-reply <file> --out <out>] [--desktop-label <label> --out <new project> [--openai-region us]]
//
// First run facts.py. The writer input and the cached macro files must belong to the same package.
// Local copies read three files by absolute path. Its Code node checks both macro file hashes
// before the writer or reviewer gets the verified table. The writer's situation and the links to the
// portfolio come only from the client's input. The letter check runs again in finish.mjs.
// --writer-reply builds a separate copy of the project for the reviewer bench.
//
// Guard: the other three graphs are compared before and after, as parsed objects; any difference
// aborts without writing.
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMacro } from './macro_input.mjs';
import { WORD_LIMITS, referenceScopes, overviewParagraphs, scenarioLead, horizonAlternative, openingText, letterPage } from './letter_check.mjs';
import { WRITER_PROMPT, REVIEWER_PROMPT, chatContext, pageName, factSheet, passages, outlookLinks, passageGuide, writerSchema, reviewSchema } from './prompt_context.mjs';
import { isDeepStrictEqual } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]]] : pairs), []));
if (!args.modules) throw new Error('usage: build_graph.mjs --modules <dir with @ironclad/rivet-core> [--project] [--out] [--writer-input] [--report-path]');
const core = createRequire(path.resolve(args.modules) + path.sep)('@ironclad/rivet-core');

const template = path.join(here, '..', 'v_enter', 'enter_challenge.rivet-project');
const projectIn = path.resolve(args.project ?? template);
const projectOut = path.resolve(args.out ?? projectIn);
const writesTemplate = path.relative(template, projectOut) === '';
const desktop = args['desktop-label'];
if ('desktop-label' in args && (!desktop || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/.test(desktop)
  || !args.out || writesTemplate || fs.existsSync(projectOut))) {
  throw new Error('--desktop-label requires a short alphanumeric label and --out pointing to a new project');
}
// OpenAI answers a key of a project with US data residency only at its regional address. The shared template keeps the default.
if ('openai-region' in args && (!desktop || args['openai-region'] !== 'us')) throw new Error('--openai-region us requires a Desktop copy (--desktop-label)');
const caseDir = path.resolve(here, '..', '..');
const repoRoot = path.resolve(caseDir, '..', '..', '..');
const writerInputPath = path.resolve(args['writer-input'] ?? path.join(repoRoot, 'tmp', 'enter-thin', 'writer_input.json'));
const reportPath = path.resolve(args['report-path'] ?? path.join(caseDir, 'enunciado', 'Input', 'XP - Macro analysis.txt'));
const factsPath = path.resolve(args.facts ?? path.join(path.dirname(writerInputPath), 'facts.json'));
const facts = JSON.parse(fs.readFileSync(factsPath, 'utf8'));
const scenarioPath = path.resolve(args.scenario ?? facts.macro.scenario);
readMacro(facts, reportPath, scenarioPath);
const writerText = fs.readFileSync(writerInputPath, 'utf8');
if (facts.schema !== 'enter-thin-facts/16' || !isDeepStrictEqual(JSON.parse(writerText), {
  schema: 'enter-thin-writer/12', profile: facts.profile, ...facts.writer,
})) throw new Error('Rebuild matching facts and writer inputs before generating the graph');
const TARGET = 'main_challenge_incrementumtest';

const [project, attached] = core.deserializeProject(fs.readFileSync(projectIn, 'utf8'));
const graphs = Object.values(project.graphs);
const target = graphs.find(g => g.metadata.name === TARGET);
if (!target) throw new Error(`graph ${TARGET} not found in ${projectIn}`);
const digest = g => createHash('sha256').update(JSON.stringify(g)).digest('hex');
const before = Object.fromEntries(graphs.filter(g => g !== target).map(g => [g.metadata.name, digest(g)]));

// A Text node interpolates {{name}}: a fixed reply must hold none, and it never goes into the committed project.
function fixedReply(file) {
  if (!args.out || path.relative(projectIn, projectOut) === '' || writesTemplate) throw new Error('--writer-reply builds a copy: give --out another file');
  const reply = fs.readFileSync(file, 'utf8');
  if (reply.includes('{{')) throw new Error('the fixed reply holds "{{", which the Text node would read as an input');
  return reply;
}

let nodeSeq = 0;
const node = (type, title, x, y, data, width = 280) => ({
  id: `thin${String(++nodeSeq).padStart(2, '0')}${type}`.padEnd(21, '0').slice(0, 21), type, title,
  isSplitRun: false, splitRunMax: 10, visualData: { x, y, width, zIndex: nodeSeq }, data, variants: [],
});
const chatData = {
  additionalParameters: [], cache: false, enableFunctionUse: false, maxTokens: 1024, model: 'gpt-4o-mini',
  parallelFunctionCalling: true, stop: '', temperature: 0.5, top_p: 1, useAdditionalParametersInput: false,
  useAsGraphPartialOutput: true, useFrequencyPenaltyInput: false, useMaxTokensInput: false, useModelInput: false,
  usePresencePenaltyInput: false, useStop: false, useStopInput: false, useTemperatureInput: false, useTopP: false,
  useTopPInput: false, useUseTopPInput: false, useUserInput: false,
};
const readData = { asBinary: false, errorOnMissingFile: true, path: '', usePathInput: true };
const codeData = (code, inputNames, outputNames = ['output']) => ({ code, inputNames, outputNames, allowFetch: false, allowRequire: false, allowRivet: false, allowProcess: false, allowConsole: false });
// Bind the files to this report at generation and again when Rivet reads them.
const checkSource = fs.readFileSync(path.join(here, 'scenario_check.mjs'), 'utf8').replace(/\r\n/g, '\n');
if (/^import\s/m.test(checkSource) || !checkSource.includes('export function verifiedTable')) throw new Error('scenario_check.mjs must import nothing and export verifiedTable');
const bodyOf = source => source.replace(/^export /gm, '');
// The sections of the two prompts, and the shape of each reply.
const sections = ['facts', 'page', 'outlook', 'guide', 'shape'];
const schemas = ['schema', 'review_schema'];
const embed = fn => fn.toString().replace(/\r\n/g, '\n');
const filterCode = `// GENERATED from scenario_check.mjs by build_graph.mjs.
${bodyOf(checkSource)}
async function requireDigest(text, expected, name) {
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  if (hash !== expected) throw new Error(name + ' changed, review required before writing');
}
await requireDigest(inputs.report.value, '${facts.sources.report.sha256}', 'Macro report');
await requireDigest(inputs.scenario.value, '${facts.macro.sha256}', 'Macro table');
await requireDigest(inputs.facts.value, '${createHash('sha256').update(writerText).digest('hex')}', 'Client input');
const WORD_LIMITS = ${JSON.stringify(WORD_LIMITS)};
${[referenceScopes, overviewParagraphs, scenarioLead, horizonAlternative, openingText, letterPage,
    pageName, factSheet, passages, outlookLinks, passageGuide, writerSchema, reviewSchema, chatContext].map(embed).join('\n')}
const output = verifiedTable(inputs.scenario.value, inputs.report.value);
const sections = chatContext(JSON.parse(inputs.facts.value), JSON.parse(output), referenceScopes);
return Object.fromEntries(Object.entries({ output, ...sections }).map(([k, value]) => [k, { type: typeof value === 'string' ? 'string' : 'object', value }]));
`;
// The letter's Code node carries both modules: the letter check verifies the table again, so the letter prints only
// rows the report supports, whatever reached the node.
const letterSource = fs.readFileSync(path.join(here, 'letter_check.mjs'), 'utf8').replace(/\r\n/g, '\n');
if (/^import\s/m.test(letterSource) || !letterSource.includes('export function graphVerdict')) throw new Error('letter_check.mjs must import nothing and export graphVerdict');
if (!letterSource.includes('export function proseForReview')) throw new Error('letter_check.mjs must export proseForReview');
// Two outputs: the verdict, and the filled prose for the reviewer; a stopped letter excludes the reviewer, which then
// does not run.
const letterCode = `// GENERATED from workflow/thin_path/scenario_check.mjs and letter_check.mjs by build_graph.mjs: edit those files, not this node.\n${bodyOf(checkSource)}\n${bodyOf(letterSource)}\n`
  + `const verdict = graphVerdict(inputs.scenario.value, inputs.letter.value, inputs.report.value, inputs.facts.value, { verifyTable, projectionMarkers, applyActuals });\n`
  + `const checked = JSON.parse(verdict);\nlet writerInput = null;\ntry { writerInput = JSON.parse(inputs.facts.value); } catch { /* the verdict already says so */ }\n`
  + `return { output: { type: 'string', value: verdict }, letter: checked.letter ? { type: 'string', value: proseForReview(checked.letter, writerInput) } : { type: 'control-flow-excluded', value: undefined } };\n`;

const prompt = (title, x, y, text) => node('prompt', title, x, y, { enableFunctionCall: false, promptText: text, type: 'user', useTypeInput: false });
// Keep workstation paths out of the shared template. Desktop and CLI run separate copies.
function inputPath(file) {
  if (!writesTemplate) return file;
  const relative = path.relative(repoRoot, file);
  if (path.isAbsolute(relative) || relative.startsWith('..' + path.sep)) throw new Error('Use --out for external inputs');
  return relative.split(path.sep).join('/');
}
const factsText = node('text', 'Writer input path (facts.py)', 0, 0, { text: inputPath(writerInputPath) }, 330);
const factsRead = node('readFile', 'Writer input', 400, 0, readData);
const reportText = node('text', 'Macro report path', 0, 300, { text: inputPath(reportPath) }, 330);
const reportRead = node('readFile', 'Macro report', 400, 300, readData);
const scenarioText = node('text', 'Macro table path', 0, 600, { text: inputPath(scenarioPath) }, 330);
const scenarioRead = node('readFile', 'Macro table', 400, 600, readData);
const scenarioFilter = node('code', 'Verified projections and task context (code)', 1120, 600, codeData(filterCode, ['scenario', 'report', 'facts'], ['output', ...sections, ...schemas]), 300);
// One template for every month (DEC-42): the sections carry what the situation needs, and nothing of the others.
const writerPrompt = prompt('Writer prompt', 1480, 0, WRITER_PROMPT);
// Both Chats use GPT-6 Luna, which takes its limit as max_completion_tokens. Rivet Desktop 1.11.3 sends that field only in the
// explicit reasoning mode, and there leaves the temperature out: it goes with the effort in the additional parameters.
// The API holds each reply to its schema. The writer's is made for this letter: its passages, proposals and conditions.
const luna = (schemaName, temperature, maxTokens) => ({ ...chatData, overrideModel: 'gpt-6-luna', reasoningMode: 'reasoning', temperature, maxTokens,
  additionalParameters: [{ key: 'reasoning_effort', value: 'none' }, { key: 'temperature', value: String(temperature) }],
  responseFormat: 'json_schema', responseSchemaName: schemaName, ...(args['openai-region'] && { endpoint: 'https://us.api.openai.com/v1/chat/completions' }) });
const writerChat = args['writer-reply']
  ? node('text', 'Writer reply (fixed, bench copy)', 2180, 0, { text: fixedReply(args['writer-reply']) }, 230)
  : node('chat', 'Writer chat', 2180, 0, luna('monthly_letter', 0.5, 2048), 230);
const writerOut = args['writer-reply'] ? 'output' : 'response';
const outScenario = node('graphOutput', 'Output: verified projections', 1480, 600, { id: 'scenario', dataType: 'string' }, 230);
const outLetter = node('graphOutput', 'Output: letter with markers', 2520, 0, { id: 'letter_markers', dataType: 'string' }, 230);
const letterCheck = node('code', 'Letter check and fill (code)', 2180, 300, codeData(letterCode, ['letter', 'scenario', 'report', 'facts'], ['output', 'letter']), 300);
const outChecked = node('graphOutput', 'Output: verdict and filled letter', 2520, 300, { id: 'letter_checked', dataType: 'string' }, 230);
const reviewerPrompt = prompt('Reviewer prompt', 2520, 600, REVIEWER_PROMPT);
// The reviewer uses temperature zero. The writer keeps the MVP's temperature (DEC-22) and twice its limit: a real reply for
// two proposals took 521 tokens.
// One verdict per sentence takes about 50 tokens, and a letter has up to thirty sentences.
const reviewerChat = node('chat', 'Reviewer chat', 2880, 600, luna('letter_review', 0, 4096), 230);
const outReview = node('graphOutput', 'Output: review', 3240, 600, { id: 'review', dataType: 'string' }, 230);

const wire = (from, out, to, input) => ({ outputNodeId: from.id, outputId: out, inputNodeId: to.id, inputId: input });
target.nodes = [factsText, factsRead, reportText, reportRead, scenarioText, scenarioRead, scenarioFilter, writerPrompt, writerChat,
  outScenario, outLetter, letterCheck, outChecked, reviewerPrompt, reviewerChat, outReview];
target.connections = [
  wire(factsText, 'output', factsRead, 'path'),
  wire(reportText, 'output', reportRead, 'path'),
  wire(scenarioText, 'output', scenarioRead, 'path'),
  wire(scenarioRead, 'content', scenarioFilter, 'scenario'),
  wire(reportRead, 'content', scenarioFilter, 'report'),
  wire(scenarioFilter, 'output', outScenario, 'value'),
  wire(factsRead, 'content', scenarioFilter, 'facts'),
  ...sections.map(key => wire(scenarioFilter, key, writerPrompt, key)),
  ...(args['writer-reply'] ? [] : [wire(writerPrompt, 'output', writerChat, 'prompt'), wire(scenarioFilter, 'schema', writerChat, 'responseSchema')]),
  wire(writerChat, writerOut, outLetter, 'value'),
  wire(writerChat, writerOut, letterCheck, 'letter'),
  wire(scenarioFilter, 'output', letterCheck, 'scenario'),
  wire(reportRead, 'content', letterCheck, 'report'),
  wire(factsRead, 'content', letterCheck, 'facts'),
  wire(letterCheck, 'output', outChecked, 'value'),
  wire(scenarioFilter, 'facts', reviewerPrompt, 'facts'),
  wire(letterCheck, 'letter', reviewerPrompt, 'letter'),
  wire(reviewerPrompt, 'output', reviewerChat, 'prompt'),
  wire(scenarioFilter, 'review_schema', reviewerChat, 'responseSchema'),
  wire(reviewerChat, 'response', outReview, 'value'),
];
target.metadata.description = 'Code computes returns and recommendations, extracts XP projections once per report and verifies them before the writer. A second Chat reviews the checked prose. Generated by workflow/thin_path/build_graph.mjs.';

// Only the target graph's block is replaced in the file text. Re-serializing the whole project would
// re-wrap the YAML of the other graphs (same content, different bytes), and they must stay identical.
const original = fs.readFileSync(projectIn, 'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
if (eol === '\r\n' && /(^|[^\r])\n/.test(original)) throw new Error('mixed line endings in the project file: nothing written');
const blockOf = (text, id) => {
  const lines = text.split(/\r?\n/);
  const first = lines.indexOf(`    ${id}:`);
  if (first < 0) throw new Error(`graph block ${id} not found`);
  let last = first + 1;
  while (last < lines.length && !/^ {0,4}\S/.test(lines[last])) last += 1;
  return { lines, first, last };
};
const serialized = core.serializeProject(project, attached);
const fresh = blockOf(serialized, target.metadata.id);
// The target as the engine reads it back from a plain serialization; the spliced file must read the same.
const targetRead = digest(Object.values(core.deserializeProject(serialized)[0].graphs).find(g => g.metadata.name === TARGET));
const old = blockOf(original, target.metadata.id);
const spliced = [...old.lines.slice(0, old.first), ...fresh.lines.slice(fresh.first, fresh.last), ...old.lines.slice(old.last)].join(eol);

const outside = ({ lines, first, last }) => [...lines.slice(0, first), ...lines.slice(last)].join(eol);
if (outside(blockOf(spliced, target.metadata.id)) !== outside(old)) throw new Error('text outside the target graph would change: nothing written');
// Rivet can restore an older tab by project ID. Give a Desktop copy its own identity without rewrapping other graphs.
let output = spliced;
if (desktop) {
  const { id, title } = project.metadata;
  const header = `    id: ${id}${eol}    title: ${title}${eol}`;
  if (spliced.split(header).length !== 2) throw new Error('Cannot identify the project metadata safely');
  const newId = randomBytes(16).toString('base64url').slice(0, 21);
  output = spliced.replace(header, `    id: ${newId}${eol}    title: Enter ${desktop}${eol}`);
}
const [check] = core.deserializeProject(output);
for (const g of Object.values(check.graphs)) {
  const expected = g.metadata.name === TARGET ? targetRead : before[g.metadata.name];
  if (digest(g) !== expected) throw new Error(`graph ${g.metadata.name} does not read back as intended: nothing written`);
}
fs.mkdirSync(path.dirname(projectOut), { recursive: true });
fs.writeFileSync(projectOut, output, { flag: desktop ? 'wx' : 'w' });
console.log(`${TARGET}: nodes ${target.nodes.length} connections ${target.connections.length} -> ${projectOut}`);
console.log(`Other graphs byte-identical: ${Object.keys(before).join(', ')}`);
if (desktop) console.log(`Desktop tab: ${check.metadata.title} (project ${check.metadata.id})`);
