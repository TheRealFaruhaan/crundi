// A drawer page's input, as a person gives it (phase 8):
// - copy, cut, paste both ways with the app's clipboard: Ctrl+C / X / V,
//   Shift+Insert, the right-click menu (as the page allows), an image pasted
//   as a file, Copy image, the middle button's primary selection on Linux,
//   and the page's text into the app's own field (the address bar) (389cbd68);
// - a touch device emulated: the pointer over the page is a finger (touch
//   events, no hover), Shift + drag pinches; a desktop size stays a mouse
//   (f17310621);
// - browser_scroll as trusted wheel ticks (browserWheel, 'browser-wheel').
// Every press and key here is a real GPUI event in the window (the driver's
// key and the desktop area's page-button), on the suite's own display: the
// clipboard is Xvfb's, never a person's.

import http from 'node:http';
import { dr, evalTab, mcpOf, openPop } from './drawer.mjs';

let PAGE = null;
async function pages() {
  if (PAGE) return PAGE;
  const srv = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // Fields, a text to select, a picture; every paste and copy noted.
    if (req.url.startsWith('/edit')) return res.end(`<!doctype html><title>edit</title><body style="font:16px sans-serif;margin:0">
<input id=f style="position:absolute;left:20px;top:20px;width:300px;height:30px">
<textarea id=t style="position:absolute;left:20px;top:80px;width:300px;height:60px"></textarea>
<p id=s style="position:absolute;left:20px;top:160px;margin:0">Selectable words here</p>
<img id=i src="/pic.png" width=40 height=40 style="position:absolute;left:20px;top:200px">
<div id=pz contenteditable style="position:absolute;left:80px;top:200px;width:200px;height:40px;border:1px solid #888"></div>
<script>window.log=[];document.addEventListener('paste',function(e){var d=e.clipboardData;window.log.push({t:'paste',text:d.getData('text/plain'),files:Array.from(d.files).map(function(f){return f.type+':'+f.size})});if(e.target&&e.target.id==='pz'&&d.files.length){e.preventDefault();e.target.textContent='image '+d.files[0].type;}});
document.addEventListener('copy',function(e){window.log.push({t:'copy'})});</script>`);
    if (req.url.startsWith('/pic.png')) {
      res.setHeader('Content-Type', 'image/png');
      return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64'));
    }
    // Touches, pointers and hovers noted; the visual viewport's scale.
    if (req.url.startsWith('/touch')) return res.end(`<!doctype html><meta name=viewport content="width=device-width"><title>touch</title><body style="margin:0;height:2000px">
<div id=pad style="position:absolute;left:0;top:0;width:100%;height:600px;background:#eef"></div>
<script>window.ev={touch:0,two:0,pointer:[],hover:0};var pad=document.getElementById('pad');
pad.addEventListener('touchstart',function(e){ev.touch++;ev.trusted=e.isTrusted});pad.addEventListener('touchmove',function(e){if(e.touches.length>=2)ev.two++});
pad.addEventListener('pointerdown',function(e){ev.pointer.push(e.pointerType)});pad.addEventListener('mouseover',function(){ev.hover++});</script>`);
    // A long page: its wheel events noted (trusted or not).
    if (req.url.startsWith('/long')) return res.end(`<!doctype html><title>long</title><body style="margin:0;height:6000px;font:16px sans-serif">
<p>top</p><script>window.wh={n:0,trusted:0};addEventListener('wheel',function(e){wh.n++;if(e.isTrusted)wh.trusted++},{passive:true});</script>`);
    res.end('<!doctype html><title>x</title>');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  PAGE = `http://127.0.0.1:${srv.address().port}`;
  return PAGE;
}

export async function run(T, t) {
  const P = await pages();
  const D = (p) => dr(T, p);
  const mcp = mcpOf(T);
  const ev = async (tab, code) => (await evalTab(T, t, tab, code)).result;
  const press = (x, y, button = 'left', kind = 'click', ...mods) => T.act('page-button', x, y, button, kind, ...mods);
  // The clipboard once it holds [want] (a copy goes page, browser host, the
  // system's clipboard, the app: across processes, so it comes when it comes), or the last read.
  // A tab loaded and drawn, not only loaded: a press is placed by what the
  // page shows (a new tab's first frame can come seconds after its load).
  const drawn = (id, title) => (p) => { const x = D(p).tabs.find((x) => x.id === id); return x?.title === title && !x.loading && x.frames > 0; };
  const clipWhen = async (want, ms = 3000) => {
    let c;
    for (const end = Date.now() + ms; ; await t.sleep(150)) { c = await T.act('clipboard-get'); if (c.text === want || Date.now() > end) return c; }
  };

  // ─── Copy and paste (389cbd68) ───
  if (!D(await T.state())?.open) await T.act('drawer', 'true');
  const r = await T.act('new-tab', `${P}/edit`);
  t.check('a tab with fields', r.ok, r);
  const tab = r.id;
  await T.until('…loaded and drawn', drawn(tab, 'edit'), 30000);
  await t.sleep(800);

  await T.act('clipboard-set', 'from the app');
  await press(100, 35);
  await T.key('v', ['ctrl']);
  await t.sleep(600);
  t.check('Ctrl+V pastes the app\'s clipboard into the page\'s field', await ev(tab, "document.getElementById('f').value") === 'from the app');
  const log1 = await ev(tab, 'JSON.stringify(window.log)');
  t.check('…as a paste event the page sees, with the text', /"t":"paste","text":"from the app"/.test(log1 || ''), log1);

  await T.act('clipboard-set', ' and more');
  await T.key('Insert', ['shift']);
  await t.sleep(600);
  t.check('Shift+Insert pastes too', await ev(tab, "document.getElementById('f').value") === 'from the app and more');

  await ev(tab, "(function(){var f=document.getElementById('f');f.focus();f.setSelectionRange(0,4);return 1})()");
  await T.key('c', ['ctrl']);
  let c = await clipWhen('from');
  t.check('Ctrl+C puts the page\'s selection on the clipboard', c.text === 'from', c);
  t.check('…through the page\'s copy event', /"t":"copy"/.test(await ev(tab, 'JSON.stringify(window.log)') || ''));

  await ev(tab, "(function(){var f=document.getElementById('f');f.focus();f.setSelectionRange(0,5);return 1})()");
  await T.key('x', ['ctrl']);
  c = await clipWhen('from ');
  t.check('Ctrl+X cuts: on the clipboard and out of the field', c.text === 'from ' && await ev(tab, "document.getElementById('f').value") === 'the app and more', c);

  // The page's text into the app's own field: the address bar.
  await ev(tab, "(function(){var r=document.createRange();r.selectNodeContents(document.getElementById('s'));var s=getSelection();s.removeAllRanges();s.addRange(r);document.activeElement.blur();return 1})()");
  await press(60, 170);
  await ev(tab, "(function(){var r=document.createRange();r.selectNodeContents(document.getElementById('s'));var s=getSelection();s.removeAllRanges();s.addRange(r);return 1})()");
  await T.key('c', ['ctrl']);
  await t.sleep(600);
  c = await T.act('clipboard-get');
  t.check('page text (not a field) copied', c.text === 'Selectable words here', c);

  // An image as a file: the page's own paste handler takes it.
  await T.act('clipboard-set-image');
  // (On the box where the page has it: the drawer may be narrower than the page's fields' row.)
  const box = JSON.parse(await ev(tab, "JSON.stringify(document.getElementById('pz').getBoundingClientRect())") || '{}');
  await press(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2));
  await T.key('v', ['ctrl']);
  await t.sleep(800);
  const pz = await ev(tab, "document.getElementById('pz').textContent");
  t.check('an image on the clipboard pastes as a file the page takes', pz === 'image image/png', { pz, log: await ev(tab, 'JSON.stringify(window.log)') });

  // The right-click menu: what the page allows there.
  await T.act('clipboard-set', 'menu text');
  await press(100, 110, 'right');
  let p = await T.until('a right click on a field opens the page\'s menu', (p) => (T.D(p).menu?.items || []).some((i) => i.id === 'paste'), 5000);
  const items = (T.D(p || {}).menu?.items || []).map((i) => i.id);
  t.check('…Cut, Copy, Paste, Select all', ['cut', 'copy', 'paste', 'select-all'].every((x) => items.includes(x)), T.D(p || {}).menu);
  await T.snap('desktop', 'drawer-page-menu');
  await T.ui('menu-pick', 'paste');
  await t.sleep(600);
  t.check('…Paste from it fills the field', await ev(tab, "document.getElementById('t').value") === 'menu text');
  await press(100, 110, 'right');
  await T.until('the menu again', (p) => (T.D(p).menu?.items || []).some((i) => i.id === 'select-all'), 5000);
  await T.ui('menu-pick', 'select-all');
  await t.sleep(400);
  t.check('…Select all selects the field\'s text', await ev(tab, "(function(){var t=document.getElementById('t');return t.selectionEnd-t.selectionStart})()") === 9);
  await press(40, 220, 'right');
  p = await T.until('a right click on a picture offers Copy image', (p) => (T.D(p).menu?.items || []).some((i) => i.id === 'copy-image'), 5000);
  await T.ui('menu-pick', 'copy-image');
  c = null;
  for (let i = 0; i < 20 && !c?.image; i++) { await t.sleep(250); c = await T.act('clipboard-get'); }
  t.check('…Copy image puts the picture on the clipboard', c?.image?.type === 'image/png' && c.image.bytes > 0, c);

  // The middle button (Linux): the primary selection into the field under it.
  if (process.platform === 'linux') {
    await T.act('primary-set', 'primary words');
    await ev(tab, "document.getElementById('t').value=''");
    await press(100, 110, 'middle');
    await t.sleep(800);
    t.check('the middle button pastes the primary selection into the field', await ev(tab, "document.getElementById('t').value") === 'primary words');
  }
  await T.act('close-tab', tab);

  // ─── A touch device (f17310621) ───
  const r2 = await T.act('new-tab', `${P}/touch`);
  const tt = r2.id;
  await T.until('a touch page', drawn(tt, 'touch'), 30000);
  await t.sleep(600);
  // A desktop size first: the mouse stays a mouse.
  await press(100, 100, 'left', 'move');
  await press(100, 100);
  await t.sleep(400);
  let e = JSON.parse(await ev(tt, 'JSON.stringify(ev)') || '{}');
  t.check('Responsive: a click is a mouse (no touch, hover seen)', e.touch === 0 && e.pointer?.[0] === 'mouse' && e.hover > 0, e);
  await ev(tt, 'window.ev={touch:0,two:0,pointer:[],hover:0};1');
  await T.act('pop', 'dev');
  await T.act('pick', '3');
  await T.until('iPhone 15 Pro on the tab', (p) => D(p).tabs.find((x) => x.id === tt)?.device === 3);
  await T.until('…its page loaded again', (p) => D(p).tabs.find((x) => x.id === tt)?.title === 'touch' && !D(p).tabs.find((x) => x.id === tt)?.loading, 20000);
  await t.sleep(1500);
  await ev(tt, 'window.ev={touch:0,two:0,pointer:[],hover:0};1');
  await press(120, 200, 'left', 'move');
  await t.sleep(200);
  e = JSON.parse(await ev(tt, 'JSON.stringify(ev)') || '{}');
  t.check('a touch device: the pointer passing over the page is no hover', e.hover === 0, e);
  await press(120, 200);
  await t.sleep(500);
  e = JSON.parse(await ev(tt, 'JSON.stringify(ev)') || '{}');
  t.check('…a click is a finger: a trusted touchstart, a touch pointer', e.touch >= 1 && e.trusted === true && e.pointer?.[0] === 'touch', e);
  await T.snap('desktop', 'drawer-touch');
  // Shift + drag: two fingers (a pinch).
  await ev(tt, 'window.ev={touch:0,two:0,pointer:[],hover:0};1');
  await press(150, 250, 'left', 'down', 'shift');
  for (let k = 1; k <= 8; k++) await press(150 + k * 8, 250 + k * 8, 'left', 'move', 'shift');
  await press(214, 314, 'left', 'up', 'shift');
  await t.sleep(500);
  e = JSON.parse(await ev(tt, 'JSON.stringify(ev)') || '{}');
  t.check('Shift + drag: the page sees two fingers', e.two > 0, e);
  await T.act('pop', 'dev');
  await T.act('pick', '0');
  await T.until('back to Responsive', (p) => D(p).tabs.find((x) => x.id === tt)?.device === 0);
  await T.act('close-tab', tt);

  // ─── browser_scroll as trusted wheel ticks ───
  const k = await mcp('browser_drawer_open', { url: `${P}/long` });
  t.check('a long page in a drawer tab', k.ok, k);
  const key = k.key || 'drawer:none';
  await t.sleep(1200);
  const s = await mcp('browser_scroll', { key, y: 1500 });
  t.check('browser_scroll answers', s.ok, s);
  const wh = await mcp('browser_eval', { key, code: 'JSON.stringify({y:scrollY,wh:wh})' });
  const w = JSON.parse(wh.result || '{}');
  t.check('…by trusted wheel events (browserWheel), not the script fallback', w.y > 0 && w.wh?.trusted > 0 && w.wh.trusted === w.wh.n, w);
  await mcp('browser_close', { key });
}
