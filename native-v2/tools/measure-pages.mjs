#!/usr/bin/env node
// Web pages before and after the GPU frames (docs/build/redesign-8-gpu.md 7.3), on Linux
// only, in no suite. Five pages from files of the run's own, each in a drawer tab at the
// drawer's size and at 1920x1080 (the tab's custom size: the page is drawn at that size and
// shown fitted), each for MEASURE_SECONDS:
//
//   text     a long text page, scrolled by the wheel over the page (one event every 16 ms)
//   canvas   a canvas that repaints all of itself every frame
//   video    a playing video (a VP8 clip made by ffmpeg; skipped without ffmpeg)
//   square   a small square moving on a still page
//   keys     a page that shows a key as it is pressed: MEASURE_KEYS keys, about 100 ms apart
//
// Numbers per page and size: frames the app took per second (and the host's sent), the
// processor time of the app, the host and Chromium together per frame (from /proc, the
// client's whole process tree), the bytes the host copied per frame (its own counter), and
// for the key page the time from each key sent to the first frame that shows it. The key
// page draws its count as a strip of blocks, which the client reads as it takes a frame
// (crates/webview/src/measure.rs, on with CRUNDI_MEASURE_PAGES=1, which this sets).
//
//   native-v2/tools/test-server.sh 4776 --bare
//   CRUNDI_TEST_SERVER=http://localhost:4776 CRUNDI_TEST_PORT=4777 [NATIVE_BIN=…/crundi-v2] \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 2560x1440x24" node native-v2/tools/measure-pages.mjs [label]
//
//   MEASURE_SECONDS=<s>   each page's stretch (default 8)
//   MEASURE_KEYS=<n>      keys on the key page (default 60)
//   MEASURE_PAGES=a,b     some pages only; MEASURE_SIZES=drawer,1920x1080 likewise
//   MEASURE_OUT=<dir>     the report's folder (default a new one in /tmp; the client's log there)
//   MEASURE_PERF=1        also write perf/pages-<date>[-label].md: a release client only (a
//                         debug one's numbers are not the app's), so the binary's path must
//                         say release, unless MEASURE_ANY_BUILD=1
//   CRUNDI_BROWSER_GPU    passed to the client as it is (the mode is in the report)
//
// The server must be fresh (test/lib.mjs begin: its own account, never the owner's), the
// client runs on the virtual display xvfb-run gives and its config folder goes at the end.
// Numbers only: nothing is compared or turned into a limit here.
//
// Under xvfb-run the app itself draws with lavapipe (software Vulkan: no GPU on a virtual
// display), which is most of the app's processor time there. Before and after are only
// comparable when taken the same way; the GPU mode needs a display on the GPU.

import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';

const LABEL = process.argv[2] || '';
const OUT = process.env.MEASURE_OUT || mkdtempSync(join(tmpdir(), 'crundi-v2-pages-'));
mkdirSync(OUT, { recursive: true });
// Set before test/lib.mjs is loaded (it reads them once): the client's log and pictures
// go to the run's folder, never beside the suites' screens.
process.env.DRIVE_OUT ||= OUT;
process.env.SCREENS_DIR ||= join(OUT, 'screens');
process.env.CRUNDI_MEASURE_PAGES = '1';
const t = await import('../test/lib.mjs');
const { mcpOf } = await import('../test/desktop/drawer.mjs');

const SECONDS = Number(process.env.MEASURE_SECONDS || 8);
const KEYS = Number(process.env.MEASURE_KEYS || 60);
const pick = (v, all) => (v ? v.split(',').filter((x) => all.includes(x)) : all);
const PAGES = pick(process.env.MEASURE_PAGES, ['text', 'canvas', 'video', 'square', 'keys']);
const SIZES = pick(process.env.MEASURE_SIZES, ['drawer', '1920x1080']);
const W = 1920, H = 1200; // the window

// ─── The pages: files in a folder of the run's own, served on 127.0.0.1 ───
const DIR = mkdtempSync(join(tmpdir(), 'crundi-v2-pages-files-'));
process.on('exit', () => { try { rmSync(DIR, { recursive: true, force: true }); } catch { /* gone */ } });
const page = (title, body, css = '') => `<!doctype html><meta name=viewport content="width=device-width"><title>${title}</title>
<style>html,body{margin:0;height:100%}body{font:18px/1.5 sans-serif}${css}</style><body>${body}`;
const words = 'the quick brown fox jumps over a lazy dog while pages draw and frames cross from one process to another'.split(' ');
const para = (i) => `<p>${i}. ${Array.from({ length: 60 }, (_, j) => words[(i * 7 + j * 3) % words.length]).join(' ')}</p>`;
writeFileSync(join(DIR, 'text.html'), page('text', `<main style="padding:20px 40px">${Array.from({ length: 600 }, (_, i) => para(i)).join('')}</main>`));
writeFileSync(join(DIR, 'canvas.html'), page('canvas', `<canvas id=c></canvas><script>
const c=document.getElementById('c'),g=c.getContext('2d');let n=0;
function size(){c.width=innerWidth*devicePixelRatio;c.height=innerHeight*devicePixelRatio;c.style.width=innerWidth+'px';c.style.height=innerHeight+'px'}size();addEventListener('resize',size);
(function f(){n++;g.fillStyle='hsl('+(n*3%360)+',60%,50%)';g.fillRect(0,0,c.width,c.height);
for(let i=0;i<300;i++){g.fillStyle='hsl('+((n*7+i*13)%360)+',70%,'+(30+i%40)+'%)';const x=(i*97+n*11)%c.width,y=(i*53+n*5)%c.height;g.fillRect(x,y,40,40)}
requestAnimationFrame(f)})()</script>`, 'body{overflow:hidden;background:#000}canvas{display:block}'));
let video = false;
try {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-t', '12', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '2M', join(DIR, 'clip.webm')], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 120000 });
  video = existsSync(join(DIR, 'clip.webm'));
} catch (e) { console.log(`(no video: ffmpeg ${e.code === 'ENOENT' ? 'is not installed' : 'failed: ' + String(e.stderr || e.message).slice(0, 200)})`); }
writeFileSync(join(DIR, 'video.html'), page('video', '<video src=clip.webm autoplay muted loop playsinline></video>', 'body{background:#000;overflow:hidden}video{width:100vw;height:100vh;object-fit:contain;display:block}'));
writeFileSync(join(DIR, 'square.html'), page('square', `<main style="padding:20px 40px">${Array.from({ length: 30 }, (_, i) => para(i)).join('')}</main><div id=s></div><script>
const s=document.getElementById('s');let n=0;(function f(){n++;s.style.transform='translate('+(n*4%(innerWidth-24))+'px,0)';requestAnimationFrame(f)})()</script>`,
'body{overflow:hidden}#s{position:fixed;left:0;top:50%;width:24px;height:24px;background:#d33}'));
// The strip measure.rs reads: white, black, then 16 bits of the count (white for 1), 16 px each.
writeFileSync(join(DIR, 'keys.html'), page('keys', `<div id=strip></div><div id=n>0</div><script>
const st=document.getElementById('strip'),nd=document.getElementById('n'),cells=[];
for(let i=0;i<18;i++){const d=document.createElement('div');d.style.cssText='position:absolute;top:0;width:16px;height:16px;left:'+(i*16)+'px';st.appendChild(d);cells.push(d)}
let n=0;function draw(){cells[0].style.background='#fff';cells[1].style.background='#000';for(let i=0;i<16;i++)cells[2+i].style.background=(n>>(15-i))&1?'#fff':'#000';nd.textContent=n}
draw();addEventListener('keydown',()=>{n++;draw()})</script>`, 'body{background:#808080}#n{position:absolute;top:60px;left:40px;font:64px sans-serif;color:#fff}'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.webm': 'video/webm' };
const files = http.createServer((req, res) => {
  const f = join(DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, ''));
  if (!f.startsWith(DIR) || !existsSync(f)) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', TYPES[extname(f)] || 'application/octet-stream');
  res.end(readFileSync(f));
});
await new Promise((r) => files.listen(0, '127.0.0.1', r));
files.unref();
const BASE = `http://127.0.0.1:${files.address().port}`;

// ─── The processor time of the client's whole tree (app, host, Chromium) ───
const TICK = Number(execFileSync('getconf', ['CLK_TCK']).toString().trim()) || 100;
function cpu(root) {
  const kids = new Map(); const time = new Map();
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    let s; try { s = readFileSync(`/proc/${d}/stat`, 'utf8'); } catch { continue; }
    const f = s.slice(s.lastIndexOf(')') + 2).split(' ');
    const pid = Number(d), ppid = Number(f[1]);
    time.set(pid, (Number(f[11]) + Number(f[12])) * 1000 / TICK);
    if (!kids.has(ppid)) kids.set(ppid, []);
    kids.get(ppid).push(pid);
  }
  let rest = 0; const todo = [...(kids.get(root) || [])];
  while (todo.length) { const p = todo.pop(); rest += time.get(p) || 0; todo.push(...(kids.get(p) || [])); }
  return { app: time.get(root) || 0, browser: rest };
}

// ─── The run ───
const T = await t.begin('pages');
const D = (p) => p.areas?.desktop || {};
const mcp = mcpOf(T);
const report = { label: LABEL, client: process.env.NATIVE_BIN, at: new Date().toISOString(), day: new Date().toLocaleDateString('sv'), seconds: SECONDS, scenes: [] };
const fail = async (why) => { console.log('error', why); report.error = why; writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1)); await T.end(); };
try {
  await T.d.send({ cmd: 'resize', w: W, h: H });
  await T.ui('desktop:drawer', 'true');
  for (const size of SIZES) {
    for (const name of PAGES) {
      if (name === 'video' && !video) continue;
      const r = await T.ui('desktop:new-tab', `${BASE}/${name}.html`);
      if (!r.ok) { await fail(`no tab for ${name}: ${JSON.stringify(r)}`); break; }
      const tab = r.id;
      if (!await T.until(`${name} at ${size}: loaded`, (p) => D(p).drawer.tabs.find((x) => x.id === tab)?.title === name, 30000)) continue;
      if (size !== 'drawer') {
        const [w, h] = size.split('x').map(Number);
        await mcp('browser_resize', { key: `drawer:${tab}`, width: w, height: h });
        await T.until('…at its size', (p) => JSON.stringify(D(p).drawer.tabs.find((x) => x.id === tab)?.custom) === JSON.stringify([w, h]));
      }
      await t.sleep(1500);
      let s = await T.state();
      const dw = D(s).drawer;
      // The page's middle in the window (the drawer is its side's column).
      const px = dw.side === 'left' ? dw.width / 2 : W - dw.width / 2, py = H / 2;
      const take = (st) => { const b = D(st).browserHost || {}; return { frames: b.frames || 0, sent: b.host?.sent || 0, copied: b.host?.copied || 0, mode: b.host?.mode || b.gpu?.mode || '' }; };
      if (name === 'keys') { await T.ui('desktop:page-button', '300', '300', 'left', 'click'); await t.sleep(500); s = await T.state(); }
      const a = take(s), ca = cpu(T.app.pid), t0 = Date.now();
      const sent = [];
      if (name === 'text') {
        for (let i = 0; Date.now() - t0 < SECONDS * 1000; i++) { await T.mouse('wheel', px, py, { dy: (i % 120) < 60 ? -60 : 60 }); await t.sleep(16); }
      } else if (name === 'keys') {
        for (let i = 0; i < KEYS && Date.now() - t0 < Math.max(SECONDS, KEYS * 0.15) * 1000; i++) {
          sent.push(performance.timeOrigin + performance.now());
          await T.key('a');
          await t.sleep(90 + Math.floor(Math.random() * 20));
        }
        await t.sleep(500);
      } else await t.sleep(SECONDS * 1000);
      const secs = (Date.now() - t0) / 1000;
      s = await T.state();
      const b = take(s), cb = cpu(T.app.pid);
      const frames = b.frames - a.frames;
      const per = (x) => (frames ? Math.round((x / frames) * 100) / 100 : null);
      const scene = {
        page: name, size, mode: b.mode, seconds: Math.round(secs * 10) / 10,
        fps: Math.round((frames / secs) * 10) / 10, sentPerSecond: Math.round(((b.sent - a.sent) / secs) * 10) / 10,
        cpuMsPerFrame: { app: per(cb.app - ca.app), browser: per(cb.browser - ca.browser), all: per(cb.app - ca.app + cb.browser - ca.browser) },
        copiedPerFrame: per(b.copied - a.copied),
      };
      if (name === 'keys') {
        // The tab is new, so its count starts at 0: key i shows i + 1. (Marks of an earlier key page are older than the first key.)
        const marks = new Map((D(s).browserHost?.measure || []).filter(([, at]) => at >= sent[0]).map(([n, at]) => [n, at]));
        const ms = sent.map((at, i) => (marks.has(i + 1) ? marks.get(i + 1) - at : null));
        const got = ms.filter((x) => x !== null).sort((x, y) => x - y);
        const q = (p) => (got.length ? Math.round(got[Math.min(got.length - 1, Math.ceil(p * got.length) - 1)] * 10) / 10 : null);
        scene.keys = { sent: sent.length, seen: got.length, median: q(0.5), p95: q(0.95), worst: q(1) };
      }
      report.scenes.push(scene);
      console.log(`${name.padEnd(7)} ${size.padEnd(10)}`, JSON.stringify(scene));
      await T.ui('desktop:close-tab', tab);
      await t.sleep(500);
    }
  }
} catch (e) { await fail(String(e?.stack || e)); }

writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const row = (s) => `| ${s.page} | ${s.size} | ${s.mode || '-'} | ${s.fps} | ${s.sentPerSecond} | ${s.cpuMsPerFrame.app ?? '-'} | ${s.cpuMsPerFrame.browser ?? '-'} | ${s.cpuMsPerFrame.all ?? '-'} | ${s.copiedPerFrame === null ? '-' : Math.round(s.copiedPerFrame / 1e4) / 100} | ${s.keys ? `${s.keys.median} / ${s.keys.p95} / ${s.keys.worst} (${s.keys.seen} of ${s.keys.sent})` : ''} |`;
const md = `# Pages ${report.day}${LABEL ? ` (${LABEL})` : ''}\n\nClient: \`${report.client}\`. Each page ${SECONDS} s (tools/measure-pages.mjs, redesign-8-gpu.md 7.3).\n\n`
  + '| Page | Size | Mode | Frames/s taken | Sent/s | App ms/frame | Host+Chromium ms/frame | All ms/frame | MB copied/frame | Key to frame ms: median / 95th / worst |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n'
  + report.scenes.map(row).join('\n') + '\n';
writeFileSync(join(OUT, 'pages.md'), md);
console.log(`\n${md}\nreport: ${join(OUT, 'report.json')}`);
if (process.env.MEASURE_PERF === '1') {
  if (!/\/release\//.test(report.client || '') && process.env.MEASURE_ANY_BUILD !== '1') console.log('(not written to perf/: not a release client; MEASURE_ANY_BUILD=1 to write anyway)');
  else { const f = join(import.meta.dirname, '..', 'perf', `pages-${report.day}${LABEL ? '-' + LABEL : ''}.md`); writeFileSync(f, md); console.log(`written: ${f}`); }
}
await T.end();
