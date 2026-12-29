// A small Chrome DevTools Protocol client for the tour walk (docs/build/next-2-review/tour/walk.mjs).
// Headless Chrome on the PC, one page, no puppeteer: only `ws`, which Crundi already depends on.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import WebSocket from 'ws';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ port, profile, chrome = 'google-chrome', args = [] }) {
  mkdirSync(profile, { recursive: true });
  const proc = spawn(chrome, [
    '--headless=new', `--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--hide-scrollbars', '--mute-audio', '--disable-background-timer-throttling', ...args, 'about:blank',
  ], { stdio: 'ignore' });
  let info = null;
  for (let i = 0; i < 60 && !info; i++) {
    await sleep(250);
    try { info = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { info = null; }
  }
  const page = (info || []).find((t) => t.type === 'page');
  if (!page) { proc.kill(); throw new Error('Chrome did not come up'); }
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 512 * 1024 * 1024 });
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  let id = 0; const wait = new Map(); const hears = [];
  ws.on('message', (m) => {
    const d = JSON.parse(m);
    if (d.id && wait.has(d.id)) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.j(new Error(d.error.message)) : w.r(d.result); }
    else if (d.method) hears.forEach((h) => h(d));
  });
  const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; wait.set(n, { r, j }); ws.send(JSON.stringify({ id: n, method, params })); });
  const on = (f) => hears.push(f);
  const evaluate = async (expr) => {
    const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error('eval: ' + (res.exceptionDetails.exception && res.exceptionDetails.exception.description || res.exceptionDetails.text));
    return res.result.value;
  };
  const close = async () => { try { ws.close(); } catch { /* gone */ } proc.kill('SIGTERM'); await sleep(300); };
  return { proc, send, on, evaluate, close, sleep };
}
