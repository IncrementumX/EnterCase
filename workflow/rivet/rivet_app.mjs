// Drives Rivet Desktop through the WebView2 debugging port, so a script can open a
// project, show a graph, run it and read what every node shows, without clicking on screen.
// Runs happen inside the app on purpose: the OpenAI key lives only in the app settings and is never
// read or copied. For runs that need no model, use rivet/stand_in.mjs instead.
//
// Usage (from the workflow folder):
//   node rivet/rivet_app.mjs <command> [args]
//     start                  launch Rivet with the debugging port; Rivet must be closed first, and its
//                            open tabs come back from the app's own storage
//     status                 window title, open tabs, nodes on screen and their run state
//     open <file>            open a .rivet-project by absolute path (answers the app's file dialog)
//     close                  close the active project tab without saving: a tab the app restored from its own
//                            storage can hold an older graph than the file, so close it and open the file again
//     graph <name>           show a graph of the active project, e.g. main_challenge_incrementumtest
//     fit <count> --project <file>   zoom out until the expected number of cards is mounted, without running
//     run [--out <file>]     click Run, wait for the end, save every node's text (default runs/rivet-app/)
//     nodes [--out <file>]   save every node's text as it is on screen now, without running
//   Options: --port <n> (default 9333), --pw <folder of another playwright-core>, --project <expected active path> (graph, fit, run, nodes).
//   The driver is the playwright-core that npm ci installs in the workflow folder, the one that prints the letter.
//
// Each command connects, acts and disconnects; the app keeps running. A node's text is what the app
// shows on its card: after a run, a Chat card carries the model's response, duration and tokens.
//
// Rivet Desktop 1.11.3 draws only nodes in view. On a graph wider than the view,
// zoom the canvas out (mouse wheel over empty canvas) before run or nodes, or the capture misses nodes.

import fs from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf('--' + name); return i > -1 ? argv.splice(i, 2)[1] : fallback; };
const port = Number(opt('port', 9333));
const pw = opt('pw');
const out = opt('out');
const expected = opt('project');
const [cmd, arg] = argv;
const RIVET = join(process.env.LOCALAPPDATA ?? '', 'Rivet', 'Rivet.exe');
const endpoint = `http://127.0.0.1:${port}`;

const fail = (msg) => { console.error(msg); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rivetRunning = () => /Rivet\.exe/i.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq Rivet.exe'], { encoding: 'utf8' }));
const portOpen = async () => { try { return (await fetch(endpoint + '/json/version')).ok; } catch { return false; } };

async function start() {
  if (await portOpen()) return console.log('already running with the debugging port', port);
  if (rivetRunning()) fail('Rivet is open without the debugging port. Close it (nothing unsaved is lost: the app keeps its tabs) and run start again.');
  if (!fs.existsSync(RIVET)) fail('Rivet not found at ' + RIVET);
  spawn(RIVET, [], { detached: true, stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` } }).unref();
  for (let i = 0; i < 30; i++) { await sleep(1000); if (await portOpen()) return console.log('Rivet started, debugging port', port); }
  fail('Rivet started but the debugging port did not answer in 30 s');
}

async function connect() {
  if (!(await portOpen())) fail(`No Rivet on port ${port}. Run: node rivet/rivet_app.mjs start`);
  const require = createRequire(import.meta.url);
  let driver;
  try {
    driver = require.resolve(pw ? resolve(pw) : 'playwright-core');
  } catch {
    fail('playwright-core not found. Install Playwright in the workflow folder or pass --pw with the package directory.');
  }
  const { chromium } = require(driver);
  const browser = await chromium.connectOverCDP(endpoint);
  const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools'));
  if (!page) fail('connected, but the app page was not found');
  // Rivet draws only the cards in view, and only their titles below 40% zoom. On a laptop screen the whole graph
  // does not fit above that, so the path check would stop every run. This gives the page a large canvas whatever
  // the window size. It lasts while this command is connected and changes neither the window nor the project.
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  return page;
}

// The app opens projects through a native file dialog. This hook answers the next dialog request
// with a given path instead of showing it (Tauri v1 sends dialogs through the WebView2 message bridge).
async function installDialogHook(page) {
  await page.evaluate(() => {
    if (window.__rivetAppHook) return;
    const hook = (window.__rivetAppHook = { path: null, log: [] });
    const wv = window.chrome.webview;
    const post = wv.postMessage.bind(wv);
    wv.postMessage = (m) => {
      try {
        const j = typeof m === 'string' ? JSON.parse(m) : m;
        if (j?.__tauriModule === 'Dialog' && j.message?.cmd === 'openDialog' && hook.path) {
          const p = hook.path; hook.path = null; hook.log.push('answered ' + p);
          setTimeout(() => window['_' + j.callback](p), 50);
          return;
        }
      } catch (e) { hook.log.push('error ' + e.message); }
      return post(m);
    };
  });
}

const status = (page) => page.evaluate(() => ({
  title: document.title,
  tabs: [...document.querySelectorAll('.draggableProject')].map((e) => e.innerText.trim()),
  active: document.querySelector('.draggableProject .active')?.innerText.trim(),
  nodes: document.querySelectorAll('.node').length,
  succeeded: document.querySelectorAll('.node.success').length,
  failed: document.querySelectorAll('.node.error').length,
  running: !![...document.querySelectorAll('button')].find((b) => /Abort|Pause/.test(b.innerText)),
}));

function verifyProject(state, project = expected) {
  if (project && !state.active?.endsWith('[' + resolve(project) + ']')) {
    fail('Wrong active project. Open the new Desktop copy and select its graph.');
  }
}

// A wheel over a card scrolls its text. Only zoom on background containing the cards,
// away from the project tabs. run_app verifies the actual titles and paths before Run.
async function fit(page, count) {
  if (!expected || !Number.isSafeInteger(count) || count < 1) fail('fit needs a positive node count and --project <file>');
  // A restored canvas may need more than 16 wheel ticks to mount the leftmost path cards.
  const maxZoomSteps = 32;
  for (let i = 0; i <= maxZoomSteps; i++) {
    const state = await status(page);
    verifyProject(state);
    if (state.running) fail('A graph is already running. Cannot adjust the canvas.');
    if (state.nodes === count) return console.log(count, 'nodes visible');
    if (state.nodes > count || i === maxZoomSteps) fail(`Expected ${count} nodes, found ${state.nodes}. Check the graph and canvas zoom before Run.`);
    const point = await page.evaluate(() => {
      for (const fx of [0.55, 0.65, 0.45, 0.75, 0.35, 0.85]) {
        for (const fy of [0.5, 0.35, 0.65, 0.2, 0.8]) {
          const x = Math.round(innerWidth * fx), y = Math.round(innerHeight * fy);
          const el = document.elementFromPoint(x, y);
          if (el?.querySelector('.node') && !el.querySelector('.draggableProject')) return { x, y };
        }
      }
      return null;
    });
    if (point) {
      await page.mouse.move(point.x, point.y);
      await page.mouse.wheel(0, 120);
    }
    await sleep(350);
  }
}

async function saveNodes(page, label) {
  verifyProject(await status(page));
  const nodes = await page.evaluate(() => [...document.querySelectorAll('.node')].map((n) => ({ cls: n.className, data: { ...n.dataset }, text: n.innerText })));
  const file = resolve(out ?? join(import.meta.dirname, '..', 'runs', 'rivet-app', `${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`));
  fs.mkdirSync(dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(nodes, null, 1));
  for (const n of nodes) {
    const head = n.text.split('\n')[0];
    const state = /\bsuccess\b/.test(n.cls) ? 'ok' : /\berror\b/.test(n.cls) ? 'ERROR' : '-';
    console.log(state.padEnd(6), head.padEnd(32), n.text.length, 'chars');
  }
  console.log(nodes.length, 'nodes ->', file);
}

if (cmd === 'start') await start();
else if (['status', 'open', 'close', 'graph', 'fit', 'run', 'nodes'].includes(cmd)) {
  const page = await connect();
  if (cmd === 'status') console.log(JSON.stringify(await status(page), null, 1));
  if (cmd === 'open') {
    if (!arg || !fs.existsSync(arg)) fail('open needs the absolute path of an existing .rivet-project');
    // The WebView2 port may answer before the app has restored its tabs and shortcuts.
    // Without any project, Rivet shows a welcome screen whose button is called Open.
    const button = page.getByRole('button', { name: /^Open( Project)?$/ });
    let current = await status(page);
    for (let i = 0; i < 60 && !current.tabs.length && !(await button.count()); i++) {
      await sleep(250);
      current = await status(page);
    }
    if (current.running) fail('A graph is already running. Cannot open a new project.');
    if (!current.tabs.length && !(await button.count())) fail('Rivet did not finish loading.');
    await installDialogHook(page);
    await page.evaluate((p) => { window.__rivetAppHook.path = p; }, resolve(arg));
    try {
      if (await button.count()) await button.first().click();
      else await page.keyboard.press('Control+O');
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        current = await status(page);
        if (current.active?.endsWith('[' + resolve(arg) + ']')) break;
      }
    } finally {
      await page.evaluate(() => { window.__rivetAppHook.path = null; });
    }
    verifyProject(current, arg);
    const log = await page.evaluate(() => window.__rivetAppHook.log.slice(-1));
    console.log(JSON.stringify({ dialog: log, ...current }, null, 1));
  }
  if (cmd === 'close') {
    const closed = await page.evaluate(() => {
      const b = document.querySelector('.draggableProject .project.active button.close-project') ?? document.querySelector('.draggableProject button.close-project');
      if (!b) return false;
      b.click();
      return true;
    });
    if (!closed) fail('no project tab to close');
    await sleep(1500);
    console.log(JSON.stringify(await status(page), null, 1));
  }
  if (cmd === 'graph') {
    if (!arg) fail('graph needs a graph name');
    const item = page.getByText(arg, { exact: true }).first();
    await item.waitFor({ state: 'visible', timeout: 10000 });
    const current = await status(page);
    verifyProject(current);
    if (current.running) fail('A graph is already running. Cannot switch graphs.');
    await item.click();
    await sleep(800);
    console.log(JSON.stringify(await status(page), null, 1));
  }
  if (cmd === 'fit') await fit(page, Number(arg));
  if (cmd === 'run') {
    const current = await status(page);
    verifyProject(current);
    if (current.running) fail('A graph is already running. No new run was started.');
    const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Run'); if (!b) return false; b.click(); return true; });
    if (!clicked) fail('Run button not found');
    await sleep(5000);
    let s = await status(page);
    for (let i = 0; i < 60 && s.running; i++) { await sleep(3000); s = await status(page); }
    if (s.running) fail('still running after 3 minutes; nothing saved');
    console.log(`run finished: ${s.succeeded} ok, ${s.failed} with error, ${s.nodes} nodes`);
    await saveNodes(page, 'run');
  }
  if (cmd === 'nodes') await saveNodes(page, 'nodes');
  process.exit(0);
} else {
  fail('usage: node rivet/rivet_app.mjs start | status | open <file> | close | graph <name> | fit <count> --project <file> | run [--out f] | nodes [--out f]');
}
