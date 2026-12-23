// The check of the macro files that run.mjs, build_graph.mjs, run_app.mjs and finish.mjs make before using them.
// macro/extract.py owns source interpretation. Only its complete, unchanged table may reach a Chat.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import { verifiedActuals, verifiedTable } from './scenario_check.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function readMacro(facts, reportPath, scenarioPath = facts.macro?.scenario) {
  const { macro } = facts;
  if (!macro?.scenario || !macro.trace) throw new Error('missing macro files in facts, rerun facts.py');
  const report = fs.readFileSync(reportPath);
  if (sha256(report) !== facts.sources?.report?.sha256) {
    throw new Error(`the report given (${path.basename(reportPath)}) is not the file the facts package was built from`);
  }
  const raw = fs.readFileSync(scenarioPath);
  const evidence = fs.readFileSync(macro.trace);
  if (sha256(raw) !== macro.sha256 || sha256(evidence) !== macro.trace_sha256) {
    throw new Error('macro scenario or trace changed since facts were built, review required');
  }
  const trace = JSON.parse(evidence);
  if (trace.sha256 !== facts.sources.report.sha256) throw new Error('macro trace belongs to another report');
  const reportText = report.toString('utf8');
  const verified = verifiedTable(raw.toString('utf8'), reportText);
  let actuals = null;
  if (macro.actuals) {
    const actualBytes = fs.readFileSync(macro.actuals.file);
    if (sha256(actualBytes) !== macro.actuals.sha256) throw new Error('macro actuals changed since facts were built, review required');
    actuals = verifiedActuals(actualBytes.toString('utf8'), JSON.parse(verified), facts.sources.report.sha256, facts.dates.issue);
  }
  const column = actuals && { year: actuals.year, rows: actuals.rows, published: actuals.source.published };
  if (!isDeepStrictEqual(facts.writer.scenario.actuals ?? null, column)
      || (facts.sources.macro_actuals?.sha256 ?? null) !== (macro.actuals?.sha256 ?? null))
    throw new Error('macro actuals differ from the reviewed input');
  return { reportText, verified, trace, actuals };
}
