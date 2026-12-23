// Reads the cards of the letter graph as rivet/rivet_app.mjs saves them from Rivet Desktop: the verdict of the letter
// check, and the reply, tokens and time of each Chat. run_app.mjs uses it on every run, run.mjs before it reprints one.
import fs from 'node:fs';

export const NODES = 16;
export const cardNames = fixed => ({ macro: 'MACRO TABLE', context: 'VERIFIED PROJECTIONS AND TASK CONTEXT (CODE)',
  writer: fixed ? 'WRITER REPLY (FIXED, BENCH COPY)' : 'WRITER CHAT', check: 'LETTER CHECK AND FILL (CODE)', reviewer: 'REVIEWER CHAT' });
export const readCards = file => Object.fromEntries(JSON.parse(fs.readFileSync(file, 'utf8')).map(node => [node.text.split('\n')[0], node]));
export const capturedVerdict = (cards, names) => cards[names.check].text.split('\nOUTPUT\n').at(-1).match(/"verdict": "(\w+)"/)?.[1];

// Rivet Desktop displays the counts, duration and final reply on each completed Chat card.
// Verify execution here. The meaning and format of a review are assessed separately by finish.mjs.
export function desktopChats(cards, previous, names, verdict, fixedWriter = false) {
  if (!['READY', 'STOPPED'].includes(verdict)) throw new Error('missing graph verdict');
  const success = name => cards[name]?.cls.split(/\s+/).includes('success');
  if (!success(names.check)) throw new Error(names.check + ' did not complete');
  function usage(card) {
    const match = card?.text?.match(/^Request Tokens: (\d+)\r?\nResponse Tokens: (\d+)[\s\S]*?^Duration: (\d+)ms\r?\n([\s\S]*)$/m);
    if (!match || !Number(match[1]) || !Number(match[2]) || !match[4].trim()) return null;
    return { tokens: match[1] + '/' + match[2], ms: Number(match[3]), reply: match[4].trim().replaceAll('\r\n', '\n') };
  }
  function completed(name) {
    if (!success(name)) throw new Error(name + ' did not complete');
    const chat = usage(cards[name]);
    if (!chat) throw new Error(name + ' response or usage missing');
    // A changed heading or trailing newline does not prove a new call. Identical prose can have a new duration.
    const prior = usage(previous[name]);
    if (prior && prior.tokens === chat.tokens && prior.ms === chat.ms && prior.reply === chat.reply) {
      throw new Error(name + ' unchanged since before Run');
    }
    return chat;
  }
  const writer = fixedWriter ? null : completed(names.writer);
  const reviewer = verdict === 'READY' ? completed(names.reviewer) : null;
  if (!reviewer && !cards[names.reviewer]?.cls.split(/\s+/).includes('not-ran')) {
    throw new Error('reviewer was not excluded on a stopped letter');
  }
  return { writer, reviewer };
}
