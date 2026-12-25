#!/usr/bin/env node
/**
 * Widgets: the store, the grant, the document that goes in the frame, the data
 * sources, and the one that matters most: a hostile widget cannot get out.
 *
 * The escape test loads a real frame in the headless browser. Without a
 * browser on the machine it is skipped, loudly, rather than passed.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, appendFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';

const tmp = mkdtempSync(join(tmpdir(), 'crundi-widgets-'));
const projects = join(tmp, 'projects');
mkdirSync(join(projects, 'demo'), { recursive: true });
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.PROJECTS_DIR = projects;
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });

let failed = 0;
const ok = (cond, name, detail = '') => {
  if (cond) console.log(`PASS  ${name}`);
  else { failed++; console.log(`FAIL  ${name}${detail ? '\n      ' + detail : ''}`); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const store = await import('../src/widget-store.js');
const { buildDoc, CSP, SANDBOX, FRAME_ALLOW } = await import('../src/widget-doc.js');
const { createWidgetSources, parseCsv, parseAs, summariseSession } = await import('../src/widget-sources.js');
const { fillTemplate, ACTION_TOOLS } = await import('../src/widget-api.js');

const A = 'demo';

// ─── Store ───
{
  ok(!store.upsert(A, 'Bad Id').ok, 'store: rejects an id with spaces or capitals');
  const r = store.upsert(A, 'one', { title: 'One', slot: 'dock', chat: 'abc123' });
  ok(r.ok && r.created && r.widget.slot === 'dock', 'store: creates a widget');
  ok(store.sourceDir(A, 'one') === join(projects, 'demo', '.crundi', 'widgets', 'one'), 'store: source lives in the project');
  ok(!store.upsert(A, 'one', { slot: 'floating' }).ok, 'store: rejects an unknown slot');

  store.setUser(A, 'one', { slot: 'cell' });
  ok(store.effectiveSlot(store.get(A, 'one')) === 'cell', 'placement: the person\'s move wins over the request');
  store.upsert(A, 'one', { slot: 'dock' });
  ok(store.effectiveSlot(store.get(A, 'one')) === 'cell', 'placement: re-opening in the same slot keeps the person\'s move');
  store.upsert(A, 'one', { slot: 'tab' });
  ok(store.effectiveSlot(store.get(A, 'one')) === 'tab', 'placement: asking for a different slot is a fresh request');

  store.setUser(A, 'one', { closed: true });
  ok(store.get(A, 'one').state === 'closed' && store.get(A, 'one').user.closed, 'placement: closing by the person is recorded');

  ok(store.push(A, 'one', 's', { value: { a: 1, b: { c: 2 } } }).ok, 'push: value');
  store.push(A, 'one', 's', { merge: { b: { d: 3 }, a: null } });
  ok(JSON.stringify(store.getPushed(A, 'one').s.value) === '{"b":{"c":2,"d":3}}', 'push: merge is deep and null deletes');
  for (let i = 0; i < 5; i++) store.push(A, 'one', 'feed', { append: i, max: 3 });
  ok(JSON.stringify(store.getPushed(A, 'one').feed.value) === '[2,3,4]', 'push: append keeps the last max');
  ok(!store.push(A, 'one', 'big', { value: 'x'.repeat(store.LIMITS.pushValue + 10) }).ok, 'push: refuses a value over the cap');

  store.addEvent(A, 'one', 'picked', { n: 1 });
  ok(store.drainEvents(A, 'one').length === 1 && store.drainEvents(A, 'one').length === 0, 'events: reading clears them');
}

// ─── Versions ───
{
  store.writeSource(A, 'one', { html: '<p>v1</p>', manifest: { title: 'One' } });
  const a = store.snapshot(A, 'one');
  const same = store.snapshot(A, 'one');
  store.writeSource(A, 'one', { html: '<p>v2</p>' });
  const b = store.snapshot(A, 'one');
  ok(a.changed && !same.changed && b.changed && b.version === a.version + 1, 'versions: one per real change');
  ok(store.rollback(A, 'one', a.version).ok && store.readHtml(A, 'one').html === '<p>v1</p>', 'versions: rollback restores the source');
}

// ─── Grants ───
{
  const plain = { sources: { a: { kind: 'push' }, f: { kind: 'file', path: 'data.json' }, s: { kind: 'session' } }, actions: { e: { kind: 'event' } } };
  ok(store.privileged(A, plain).length === 0, 'grant: push, session, in-project files and event actions need none');
  const risky = { sources: { c: { kind: 'command', run: 'uptime' }, o: { kind: 'file', path: '/etc/hostname' }, up: { kind: 'file', path: '../other/secret.txt' } }, actions: { r: { kind: 'command', run: 'make' } }, allow: ['prompt'] };
  const items = store.privileged(A, risky);
  ok(items.length === 5, 'grant: commands, files outside the project (absolute and ../) and prompt all need one', JSON.stringify(items));

  store.writeSource(A, 'one', { manifest: risky });
  const g1 = store.grantState(A, 'one', risky);
  ok(g1.needed && !g1.granted, 'grant: not granted by default');
  ok(!store.grant(A, 'one', 'wrong-hash').ok, 'grant: a stale or wrong hash is refused');
  ok(store.grant(A, 'one', g1.hash).ok && store.grantState(A, 'one', risky).granted, 'grant: the shown hash is accepted');
  const changed = { ...risky, sources: { ...risky.sources, c: { kind: 'command', run: 'rm -rf /tmp/x' } } };
  ok(!store.grantState(A, 'one', changed).granted, 'grant: changing a command asks again');
}

// ─── Frame document ───
{
  const dir = store.sourceDir(A, 'one');
  writeFileSync(join(dir, 'local.js'), 'window.LOCAL = 1; // </script> in a comment');
  writeFileSync(join(tmp, 'outside.js'), 'window.OUTSIDE = 1;');
  store.writeSource(A, 'one', {
    manifest: {},
    html: '<html><head><title>x</title><meta http-equiv="Content-Security-Policy" content="default-src *"><style>.a{}</style></head>'
      + '<body><p id="p">hi</p><script src="local.js"></script><script src="../../../../outside.js"></script>'
      + '<script src="https://cdn.example.com/lib.js"></script><img src="https://example.com/a.png"></body></html>',
  });
  const d = await buildDoc(A, 'one');
  ok(d.html.includes(`content="${CSP}"`), 'doc: carries Crundi\'s CSP');
  ok(!d.html.includes('default-src *'), 'doc: the author cannot restate the CSP');
  ok(/connect-src 'none'/.test(CSP) && /default-src 'none'/.test(CSP) && !/unsafe-eval/.test(CSP), 'doc: CSP has no network and no eval');
  ok(SANDBOX === 'allow-scripts', 'doc: sandbox is allow-scripts and nothing else', SANDBOX);
  ok(FRAME_ALLOW === 'autoplay', 'doc: the only feature handed to the frame is audio', FRAME_ALLOW);
  const clientSrc = readFileSync(new URL('../app/vendor/crundi-widgets.js', import.meta.url), 'utf8');
  ok(/setAttribute\('sandbox', 'allow-scripts'\)/.test(clientSrc) && !/allow-same-origin'\)/.test(clientSrc) && /setAttribute\('allow', 'autoplay'\)/.test(clientSrc), 'doc: the page builds the frame with the same sandbox and the same single grant');
  ok(d.html.includes('window.LOCAL = 1') && d.html.includes('<\\/script> in a comment'), 'doc: a local script is inlined and cannot close its own tag');
  ok(!d.html.includes('OUTSIDE'), 'doc: a file outside the widget folder is not inlined');
  ok(!d.html.includes('cdn.example.com/lib.js"') && d.problems.some((p) => /cdn\.example\.com/.test(p)), 'doc: a remote script is removed and reported');
  ok(!/src="https:\/\/example\.com\/a\.png"/.test(d.html), 'doc: a remote image is removed');
  ok(d.html.indexOf('window.crundi') < d.html.indexOf('<p id="p">'), 'doc: the runtime loads before the widget\'s own markup');
}

// ─── Phase 6a: the frame's fonts, the kit first, meta (docs/build/redesign-6.md 1.1, 1.3, D1) ───
{
  const { FRAME_FONT_FILES, frameFontCss } = await import('../src/widget-doc.js');
  const d = await buildDoc(A, 'one');
  const style = (/<style data-crundi>([\s\S]*?)<\/style>/.exec(d.html) || [])[1] || '';
  const faces = style.match(/@font-face\{[^}]*\}/g) || [];
  ok(faces.length === 2 && FRAME_FONT_FILES.every((f) => faces.some((x) => x.includes(`font-family:"${f.family}"`) && /src:url\(data:font\/woff2;base64,[A-Za-z0-9+/=]{20000,}\)/.test(x))),
    'fonts: the frame carries Geist and Geist Mono as data: woff2');
  ok(faces.every((x) => /font-weight:400 500/.test(x)), 'fonts: the two weights the design system uses, 400 to 500');
  ok(!/url\(\s*["']?(https?:)?\/\//i.test(style) && !/@import/i.test(style), 'fonts: no remote URL and no @import in the frame\'s own style');
  ok(/font-src data:/.test(CSP) && d.html.includes(`content="${CSP}"`), 'fonts: the CSP still allows data: fonts only, unchanged');
  ok(frameFontCss() === frameFontCss() && frameFontCss().length < 90000, 'fonts: built once, about 60 KB of text', String(frameFontCss().length));
  const iFace = style.indexOf('@font-face'), iRoot = style.indexOf(':root{'), iKit = style.indexOf('.c-');
  ok(iFace === 0 && iRoot > iFace && iKit > iRoot, 'doc: fonts, then the tokens, then kit.css');
  ok(d.html.indexOf('<style data-crundi>') < d.html.indexOf('<style>.a{}</style>'), 'doc: the kit (with its alias block) comes before the author\'s CSS');
  const root = (/:root\{([^}]*)\}/.exec(style) || [])[1] || '';
  ok(['--bg0', '--t1', '--line', '--ok', '--bad', '--sans'].every((n) => root.includes(n + ':')), 'doc: the frame\'s tokens have the design system\'s names');

  // The guide's tokens (1.1): the new names first, then the old ones as the kit's aliases make them.
  const { guideTokenLines, kitAliases } = await import('../src/widget-api.js');
  const { tokenList } = await import('../src/widget-doc.js');
  const { DS_TOKEN_NAMES } = await import('../src/design-system.js');
  const toks = await tokenList();
  const kit = '/* kit */ :root {\n  --accent: #8b8ef5;  --mono: "Geist Mono", ui-monospace, monospace;\n  --bg-primary: var(--bg0); --border: var(--line-2); --green: var(--ok); --glow: none;\n  --bg-primary-rgb: 14,15,17;\n}\n.c-h { color: var(--t3); }';
  const al = kitAliases(kit);
  ok(al['--bg-primary'] === 'var(--bg0)' && al['--accent'] === '#8b8ef5' && !('color' in al), 'guide: the kit\'s alias block is read from its first :root rule');
  const g = guideTokenLines(toks, al), real = guideTokenLines(toks);
  const [fresh, older = ''] = g.split('\n\nOlder names, kept as aliases');
  ok(DS_TOKEN_NAMES.every((n) => new RegExp('(^|\\n)' + n + ':').test(fresh)) && /(^|\n)--accent: #8b8ef5/.test(fresh) && /(^|\n)--mono: "Geist Mono"/.test(fresh), 'guide: every new name first, with the frame\'s --accent and --mono');
  ok(/(^|\n)--bg-primary: var\(--bg0\)/.test(older) && /(^|\n)--green: var\(--ok\)/.test(older), 'guide: then the old names, as the aliases resolve them');
  ok(!/--(sidebar|topbar)|-rgb:/.test(g) && !/(^|\n)--accent:/.test(older), 'guide: no layout sizes, no internal -rgb helper, --accent listed once');
  // The app lost the old names in phase 7c; a frame keeps every one a widget may read.
  const OLD = ['bg-primary', 'bg-secondary', 'bg-tertiary', 'bg-hover', 'bg-card', 'border', 'border-subtle', 'text-primary', 'text-secondary', 'text-muted', 'accent-hover', 'accent-deep', 'amber', 'accent-dim', 'green', 'green-dim', 'red', 'red-dim', 'yellow', 'yellow-dim', 'sky', 'radius', 'radius-sm', 'accent-grad', 'shadow-sm', 'shadow-md', 'shadow-lg', 'surface-hi', 'ring', 'glow'];
  const gone = OLD.filter((n) => !new RegExp('(^|\\n)--' + n + ': (?!undefined)').test(real) || !new RegExp('--' + n + ':').test(style));
  ok(gone.length === 0 && !toks.some((t) => OLD.includes(t.name.slice(2))), 'guide: a frame and the guide have every old name the app no longer has', gone.join(', '));

  // meta: a template or { source, path, format }, kept and capped.
  const t = store.upsert(A, 'metaw', { title: 'Meta', meta: '{{task.done}} of {{task.total}}' + ' '.repeat(5) + 'x'.repeat(400) });
  ok(t.ok && typeof t.widget.meta === 'string' && t.widget.meta.length === 200 && t.widget.meta.startsWith('{{task.done}} of {{task.total}}'), 'meta: a template is kept, 200 characters at most');
  let r = store.upsert(A, 'metaw', { meta: { source: 'stats', path: 'version', format: 'bytes', extra: 1 } });
  ok(JSON.stringify(r.widget.meta) === '{"source":"stats","path":"version","format":"bytes"}', 'meta: an object keeps source, path and a known format', JSON.stringify(r.widget.meta));
  r = store.upsert(A, 'metaw', { meta: { source: 'stats', path: 'v', format: 'shout' } });
  ok(r.widget.meta.format === undefined, 'meta: an unknown format is dropped');
  r = store.upsert(A, 'metaw', { meta: { path: 'v' } });
  ok(r.widget.meta === null, 'meta: an object without a source is no meta');
  r = store.upsert(A, 'metaw', { title: 'Meta again' });
  ok(r.widget.meta === null, 'meta: left alone when not given');
  r = store.upsert(A, 'metaw', { chip: { source: 'ci', path: 'state', label: 'CI', tone: { path: 'state', map: { passed: 'ok', failed: 'bad', odd: 'purple' }, else: 'default' } } });
  ok(JSON.stringify(r.widget.chip.tone) === '{"path":"state","map":{"passed":"ok","failed":"bad"},"else":"default"}', 'chip: a tone map keeps the known tones only', JSON.stringify(r.widget.chip.tone));

  const { createWidgetApi } = await import('../src/widget-api.js');
  const told = [];
  const api = createWidgetApi({ broadcast: (e, d) => told.push(d), claudeUi: { has: () => false }, baseUrl: () => 'http://127.0.0.1:1', callTool: async () => ({}) });
  const o = await api.handleMcp('widget_open', { alias: A, id: 'metaopen', title: 'Build', slot: 'dock', meta: '{{task.progress.done}} of {{task.progress.total}}', html: '<p>x</p>' });
  ok(o && o.ok !== false, 'meta: widget_open takes it', JSON.stringify(o).slice(0, 200));
  const http = async (path, query) => {
    let out = null;
    await api.handleHttp({ method: 'GET' }, { }, new URL('http://x' + path + '?' + new URLSearchParams(query)), path, { json: (_res, body) => { out = body; }, readBody: async () => '' });
    return out;
  };
  const list = await http('/api/widgets', { project: A });
  const w = list.widgets.find((x) => x.id === 'metaopen');
  ok(w && w.meta === '{{task.progress.done}} of {{task.progress.total}}', 'meta: publicMeta carries it', JSON.stringify(w && w.meta));
  const doc = await http('/api/widgets/doc', { project: A, id: 'metaopen' });
  ok(doc && doc.ok && doc.widget.meta === w.meta, 'meta: the doc\'s widget carries it too');
  ok(list.widgets.find((x) => x.id === 'one').meta === null, 'meta: none, null');
  // From the manifest when widget_open did not give it.
  await api.handleMcp('widget_open', { alias: A, id: 'metamf', manifest: { title: 'M', meta: { source: 'stats', path: 'cpu.pct', format: 'pct' } }, html: '<p>m</p>' });
  const w2 = (await http('/api/widgets', { project: A })).widgets.find((x) => x.id === 'metamf');
  ok(w2 && w2.meta && w2.meta.source === 'stats' && w2.meta.format === 'pct', 'meta: read from widget.json when the call does not set it', JSON.stringify(w2 && w2.meta));
  // A manifest's chip is checked as widget_open's is (UAT F35): a tone that is not a tone, an overlong label, junk keys.
  await api.handleMcp('widget_open', { alias: A, id: 'chipmf', manifest: { title: 'C', chip: { source: 'stats', path: 'cpu', label: 'L'.repeat(90), junk: '<b>', tone: { path: 'state', map: { up: 'ok', down: 'crimson' }, else: 'loud' } } }, html: '<p>c</p>' });
  const w3 = (await http('/api/widgets', { project: A })).widgets.find((x) => x.id === 'chipmf');
  ok(w3 && w3.chip && w3.chip.source === 'stats' && w3.chip.label.length === 40 && !('junk' in w3.chip) && JSON.stringify(w3.chip.tone) === JSON.stringify({ path: 'state', map: { up: 'ok' } }),
    'F35: a chip from widget.json reaches the clients through cleanChip', JSON.stringify(w3 && w3.chip));
  api.stop();

  // crundi.meta(text): one message, 80 characters at most, not repeated.
  const vm = await import('node:vm');
  const posted = [];
  const win = { __CRUNDI_BOOT__: {}, parent: { postMessage: (m) => posted.push(m) }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), setTimeout, clearTimeout };
  win.window = win;
  const docStub = { documentElement: { setAttribute() {}, getAttribute() { return null; }, scrollHeight: 0 }, readyState: 'loading', addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, body: null };
  vm.runInNewContext(readFileSync(new URL('../src/widget-runtime/runtime.js', import.meta.url), 'utf8'), { window: win, document: docStub, setTimeout, clearTimeout, console, ResizeObserver: undefined, MutationObserver: undefined, navigator: {}, location: { href: '' } });
  const c = win.crundi;
  ok(c && typeof c.meta === 'function', 'crundi.meta: there');
  c.meta('3 of 4'); c.meta('3 of 4'); c.meta('x'.repeat(200)); c.meta('');
  const metas = posted.filter((m) => m.t === 'meta');
  ok(metas.length === 3 && metas[0].text === '3 of 4' && metas[1].text.length === 80 && metas[2].text === '' && metas.every((m) => m.crundi === 1), 'crundi.meta: posts { t: "meta", text }, 80 characters at most, the same text once', JSON.stringify(metas.map((m) => m.text.length)));
  const s2 = readFileSync(new URL('../src/widget-runtime/runtime.js', import.meta.url), 'utf8');
  ok(/var SERIES = \['var\(--series-1, #68b2ef\)'/.test(s2), 'charts: crundi.chart takes the series palette in order');
}

// ─── Phase 6a: widget_render's harness draws the real frames (redesign-6.md 3.12) ───
{
  const { buildHarnessPage, FRAMES: F, metaText, cssForWindow } = await import('../src/widget-doc.js');
  const { WIDGETS_CSS } = await import('../src/design-system.js');
  const data = { task: { value: { done: 3, total: 4, state: 'busy' } } };
  const pages = {};
  const full = {};
  for (const f of Object.keys(F)) full[f] = await buildHarnessPage({ doc: '<p>x</p>', title: 'Build <board>', frame: f, data, meta: '{{task.done}} of {{task.total}}', chip: { source: 'task', path: 'state', label: 'State' } });
  const css = (h) => (/<style>([\s\S]*?)<\/style>/.exec(h) || [])[1] || '';
  // The markup alone (the stylesheet names every class, so a check on the page would find them all).
  for (const f of Object.keys(F)) pages[f] = full[f].replace(/<style>[\s\S]*?<\/style>/, '');
  ok(Object.values(full).every((h) => css(h).includes('.wf-card {') && css(h).includes('.wf-chip {') && css(h).includes('.ds-ph {')), 'harness: every page carries the app\'s own frame CSS (WIDGETS_CSS and DS_CSS), no copy of the look');
  ok(WIDGETS_CSS.split('\n').filter((l) => l.startsWith('.wf-')).every((l) => !css(full.cell).includes('hz-' + l.slice(4, 12))), 'harness: no hz- copy of a frame class');
  ok(/class="wf-card wf-card--dock"/.test(pages.dock) && /class="wf-docked wf-docked--side"/.test(pages['dock-wide']) && /wf-card--side/.test(pages['dock-wide']) && !/wf-card--side/.test(pages.dock), 'harness: the dock, above the chat in a narrow panel and beside it in a wide one');
  ok(/class="wf-card wf-card--inline"/.test(pages.inline) && /aria-label="Open as a pane"/.test(pages.inline) && !/Close widget/.test(pages.inline), 'harness: the inline card in the transcript, with Open as a pane and no close');
  ok(/class="wf-chip wf-chip--face"/.test(pages.chip) && /class="wf-chip__face"/.test(pages.chip), 'harness: the chip in the top bar, the widget\'s face inside its button');
  const noFace = (await buildHarnessPage({ doc: '<p>x</p>', title: 'Build', frame: 'chip', data, chip: { source: 'task', path: 'done', label: 'Done' }, face: false })).replace(/<style>[\s\S]*?<\/style>/, '');
  ok(/<span class="wf-chip__l">Done<\/span><span class="wf-chip__v">3<\/span>/.test(noFace) && !/wf-chip--face/.test(noFace) && /class="hz-hold"/.test(noFace), 'harness: a widget with no face gets the labelled chip in the top bar, as the page draws it');
  ok(/class="ds-sheet hz-msheet"><div class="ds-sheet__grp">Widgets<\/div>/.test(pages['mobile-chip']) && /<span class="wf-chip-row__v"><span class="wf-chip-row__l">State <\/span>busy<\/span>/.test(pages['mobile-chip']) && /class="hz-hold"/.test(pages['mobile-chip']), 'harness: on the phone the chip is a More sheet row with its labelled value (the label in --t3 before it); the face runs out of sight');
  ok(!/chevron/.test(pages['mobile-chip']) && !pages['mobile-chip'].includes('<polyline points="9 18 15 12 9 6"'), 'F60: the phone rows have no chevron, as the page\'s and Android\'s rows');
  ok(!/ds-ph__title">Chat<\/span><span class="ds-ph__kind">Chat</.test(pages.dock + pages.inline) && /ds-ph__title">Storefront migration<\/span><span class="ds-ph__kind">Chat</.test(pages.dock), 'F60: the sample chat\'s header is its title and the kind, not "Chat Chat"');
  // The dock as the page builds it (crundi-widgets.js syncDock): the chat's body (wf-docked) holds the dock column
  // (wf-dock) then the messages; the side form puts that column on the right (UAT F54).
  ok(/<div class="wf-docked wf-docked--side"><div class="ds wf-dock"><div class="wf-card wf-card--dock wf-card--side">/.test(pages['dock-wide']) && /<div class="wf-docked"><div class="ds wf-dock"><div class="wf-card wf-card--dock">/.test(pages.dock), 'F54: the harness dock is the page\'s structure, the card in a wf-dock column');
  ok(/\.wf-docked--side > \.wf-dock \{ order: 2;/.test(WIDGETS_CSS) && css(full['dock-wide']).includes(WIDGETS_CSS.slice(0, 200)), 'F54: so the side form draws it on the right of the messages, by the frames\' own CSS');
  // One dock ceiling for the page and the harness (UAT F32).
  {
    const { DOCK_MAX } = await import('../src/widget-doc.js');
    const wjs = readFileSync(new URL('../app/vendor/crundi-widgets.js', import.meta.url), 'utf8');
    const host = /var max = Math\.max\((\d+), Math\.round\(\(pane \? pane\.clientHeight : 400\) \* ([\d.]+)\) - (\d+)\);/.exec(full.dock) || [];
    // The page's dock ceiling (syncDock's maxHeight): its three numbers, however the line is written.
    const at = wjs.indexOf('maxHeight:', wjs.indexOf('function syncDock('));
    const page = at < 0 ? '' : wjs.slice(at, wjs.indexOf('}', at));
    const nums = (page.match(/\d+(?:\.\d+)?/g) || []).map(Number);
    ok(host.length && Number(host[1]) === DOCK_MAX.min && Number(host[2]) === DOCK_MAX.share && Number(host[3]) === DOCK_MAX.less
      && [DOCK_MAX.min, DOCK_MAX.share, DOCK_MAX.less].every((n) => nums.includes(n)),
      'F32: the harness caps the dock as the page does (44% of the chat less 52, at least 120)', JSON.stringify({ host: host.slice(1), page }));
  }
  // The meta's formats are the store's list and the clients' formatter (UAT F33).
  {
    const native = await import('../src/widget-native.js');
    const now = Date.now();
    const vals = { ago: now - 2 * 3600000, time: now, date: now, datetime: now, clock: 754000, duration: 3725000, compact: 15300, money: -3.5, int: 1234.6, pct1: 41.66 };
    const bad = Object.entries(vals).filter(([f, v]) => metaText(`{{s.${f}|${f}}}`, { s: { value: vals } }) !== native.format(v, f, { empty: '' }));
    ok(store.VALUE_FORMATS.length === 13 && bad.length === 0, 'F33: every format reads as the clients\' formatter has it (ago, time, date, datetime, clock too)', JSON.stringify(bad));
    // One table of cases (UAT F85): the reference (src/widget-native.js format), the harness's meta and the page's own
    // fallback (crundi-widgets.js, used while crundi-native-widgets.js is not loaded) must agree on every one.
    const wsrc = readFileSync(new URL('../app/vendor/crundi-widgets.js', import.meta.url), 'utf8');
    const block = wsrc.slice(wsrc.indexOf('// FMT START'), wsrc.indexOf('// FMT END'));
    const pageFmt = (await import('node:vm')).runInNewContext(block + '; fmtValue', { window: {} });
    const T = now, day = 86400000;
    const cases = [
      [-2.5, 'int', '-3'], [1023, 'bytes', '1,023 B'], [2.5, 'int', '3'], [1234.6, 'int', '1,235'], [-0.4, 'int', '0'],
      [1234.567, 'num', '1,234.57'], [-0.005, 'num', '-0.01'], [3.1, 'num', '3.1'], ['12.5', 'int', '13'], ['abc', 'int', 'abc'],
      [999.94, 'compact', '999.9'], [999.96, 'compact', '1k'], [15300, 'compact', '15.3k'], [-1234567, 'compact', '-1.2M'], [999950000, 'compact', '1B'],
      [41.5, 'pct', '42%'], [41.66, 'pct1', '41.7%'], [40, 'pct1', '40.0%'], [-3.5, 'money', '-$3.50'], [1234567.891, 'money', '$1,234,567.89'],
      [1024, 'bytes', '1 KB'], [1536, 'bytes', '1.5 KB'], [1048575, 'bytes', '1 MB'], [-2048, 'bytes', '-2 KB'], [1023.6, 'bytes', '1 KB'],
      [3725000, 'duration', '1h 02m'], [999, 'duration', '1s'], [400, 'duration', '<1s'], [0, 'duration', '0s'], [-61000, 'duration', '-1m 01s'], [90061000, 'duration', '1d 01h'],
      [754000, 'clock', '12:34'], [3725000, 'clock', '1:02:05'], [-5000, 'clock', '-0:05'],
      [T - 30000, 'ago', 'just now'], [T - 5 * 60000, 'ago', '5 minutes ago'], [T + 61000, 'ago', 'in 1 minute'], [T - 3 * day, 'ago', null], [T - 366 * day, 'date', null],
      [T, 'time', null], [T, 'datetime', null], ['2026-03-04T05:06:07Z', 'datetime', null], ['not a time', 'ago', 'not a time'],
      [0.1 + 0.2, undefined, '0.3'], [12, undefined, '12'], [true, undefined, 'true'], [{ a: 1 }, undefined, '{"a":1}'], [5, 'nope', '5'],
    ];
    const disagree = cases.map(([v, f, want]) => {
      const ref = native.format(v, f, { now: T, empty: '' }), page = pageFmt(v, f, T);
      return (page === ref && (want === null || ref === want)) ? null : { v, f, want, ref, page };
    }).filter(Boolean);
    ok(disagree.length === 0, 'F85: one table of ' + cases.length + ' cases, the page\'s fallback formatter and the reference agree (int -2.5 is "-3", 1023 bytes is "1,023 B")', JSON.stringify(disagree));
    const viaMeta = cases.filter(([v, f]) => typeof f === 'string' && !['ago', 'time', 'date', 'datetime'].includes(f)).filter(([v, f]) => metaText('{{s.x' + (f ? '|' + f : '') + '}}', { s: { value: { x: v } } }) !== pageFmt(v, f, T));
    ok(viaMeta.length === 0, 'F85: and the harness\'s meta reads every number case as the page does', JSON.stringify(viaMeta));
    ok(metaText('{{s.gone}} of {{s.also}}', { s: { value: {} } }) === '' && metaText('{{s.x|nope}}', { s: { value: { x: 5 } } }) === '5', 'F33: a template none of whose values has arrived says nothing (as the page); an unknown format is no format');
  }
  ok(/class="ds-ph__kind">Widget</.test(pages.cell) && /aria-label="Refresh"/.test(pages.cell) && /aria-label="Close widget"/.test(pages.cell), 'harness: the cell is a panel, kind "Widget", with Refresh and "Close widget"');
  ok(/class="wf-tab"/.test(pages.tab) && /class="wf-tab__list"/.test(pages.tab) && /class="wf-tab__bar"/.test(pages.tab) && /ds-btn--danger">Delete</.test(pages.tab) && /class="ds-strip"/.test(pages['mobile-tab']) && !/wf-tab__list/.test(pages['mobile-tab']), 'harness: the Widgets tab (list, bar, stage); on the phone a strip and the bar\'s "…"');
  ok(Object.values(pages).filter((h) => /wf-head__meta/.test(h)).every((h) => /<span class="wf-head__meta" id="hz-meta">3 of 4<\/span>/.test(h)), 'harness: the meta shows beside the title, worked out from the data');
  ok(pages.cell.includes('Build &lt;board&gt;') && !pages.cell.includes('Build <board>'), 'harness: the title is escaped');
  const words = Object.values(pages).join('\n').replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script>window\.__HZ__[\s\S]*?<\/script>/g, '');
  ok(!/panel/i.test(words.replace(/ds-ph|ds-pn|--r-panel/g, '')), 'harness: its words say widget, never panel');
  ok(/>Widgets</.test(pages.tab) && /aria-selected="true">[\s\S]{0,400}?Widgets<\/button>/.test(pages.tab), 'harness: the tab bar\'s tab is "Widgets"');
  ok(css(full.dock).includes('@media (max-width: 0px)') && !css(full.mobile).includes('@media (max-width: 0px)'), 'harness: a desktop frame sees the page\'s width queries as a desktop window does; a phone frame as a phone');
  ok(cssForWindow('@media (max-width: 640px){a}@media (min-width: 641px){b}@media (max-width: 1600px){c}') === '@media (max-width: 0px){a}@media (min-width: 0px){b}@media (max-width: 100000px){c}', 'harness: width queries settled for a 1440 window');
  ok(metaText({ source: 's', path: 'b', format: 'bytes' }, { s: { value: { b: 1536 } } }) === '1.5 KB' && metaText('{{s.p|pct}} done', { s: { value: { p: 41.6 } } }) === '42% done' && metaText(null, {}) === '', 'harness: meta text from a template or { source, path, format }');
  ok(F.chip.height === 96 && F.cell.width === 560 && F['mobile-chip'].width === 390, 'harness: the frame sizes are unchanged');
  const rsrc = readFileSync(new URL('../src/widget-render.js', import.meta.url), 'utf8');
  ok(/const SHORTEST_PAGE = 150;/.test(rsrc) && /height: openHeight, mobile/.test(rsrc), 'harness: a page under 150 (the chip) opens 150 high, so its screenshots come back');
  ok(/if \(m\.t === 'meta'\) \{/.test(readFileSync(new URL('../src/widget-doc.js', import.meta.url), 'utf8')), 'harness: crundi.meta(text) reaches the header');
}

// ─── Global scope ───
{
  const root = join(projects, 'demo');
  mkdirSync(join(root, 'data'), { recursive: true });
  writeFileSync(join(root, 'data', 'project.json'), '{"p":1}');
  store.upsert(A, 'glob', { title: 'Glob', slot: 'chip' });
  const manifest = { sources: {
    own: { kind: 'file', path: './state.json' },                              // the widget's own data
    longway: { kind: 'file', path: '.crundi/widgets/glob/state.json' },       // the same file, spelled from the project
    proj: { kind: 'file', path: 'data/project.json' },                        // project data
    c: { kind: 'command', run: 'pwd' },
  } };
  store.writeSource(A, 'glob', { html: '<p>g</p>', manifest });
  const oldSrc = store.sourceDir(A, 'glob');
  writeFileSync(join(oldSrc, 'state.json'), '{"s":1}');
  store.push(A, 'glob', 'kept', { value: 7 });
  store.snapshot(A, 'glob');
  const before = store.grantState(A, 'glob', manifest);
  store.grant(A, 'glob', before.hash);

  const own0 = store.resolveDataPath(A, './state.json', 'glob');
  ok(own0.ok && own0.own && own0.inProject && own0.path === join(oldSrc, 'state.json'), 'paths: "./" is the widget\'s own folder', JSON.stringify(own0));
  const esc0 = store.resolveDataPath(A, './../../../../outside.txt', 'glob');
  ok(esc0.ok && !esc0.own, 'paths: "./.." out of the widget\'s folder is not its own data');
  const h1 = store.sourceHash(A, 'glob');
  writeFileSync(join(oldSrc, 'state.json'), '{"s":2}');
  ok(store.sourceHash(A, 'glob') === h1, 'source: rewriting the widget\'s data file is not a change to its source (no reload, no new version)');
  writeFileSync(join(oldSrc, 'index.html'), '<p>g2</p>');
  ok(store.sourceHash(A, 'glob') !== h1, 'source: editing index.html is');

  ok(store.resolveScope(A, 'glob') === 'demo' && store.resolveScope('other', 'glob') === null, 'scope: a project widget is found in its project only');
  const m = store.moveScope(A, 'glob', store.GLOBAL);
  ok(m.ok && m.widget.project === store.GLOBAL && m.widget.home === 'demo' && m.widget.lifecycle === 'pinned', 'scope: promoted to global, pinned, remembering its home project', JSON.stringify(m).slice(0, 200));
  const gSrc = store.sourceDir(store.GLOBAL, 'glob');
  ok(gSrc.startsWith(process.env.DATA_DIR) && readFileSync(join(gSrc, 'state.json'), 'utf8') === '{"s":2}' && readFileSync(join(gSrc, 'index.html'), 'utf8') === '<p>g2</p>', 'scope: the widget\'s own folder, data included, is copied into Crundi\'s store');
  ok(m.left === oldSrc && existsSync(join(oldSrc, 'state.json')), 'scope: the folder it came from is left in the project, not deleted');
  ok(!store.get(A, 'glob'), 'scope: it is no longer a widget of the project');
  ok(store.resolveScope(A, 'glob') === store.GLOBAL && store.resolveScope('other', 'glob') === store.GLOBAL, 'scope: a global widget is found from any project');
  ok(store.getPushed(store.GLOBAL, 'glob').kept.value === 7 && store.listVersions(store.GLOBAL, 'glob').length >= 1, 'scope: pushed data and versions came along');

  const own1 = store.resolveDataPath(store.GLOBAL, './state.json', 'glob');
  const long1 = store.resolveDataPath(store.GLOBAL, '.crundi/widgets/glob/state.json', 'glob');
  ok(own1.path === join(gSrc, 'state.json') && own1.own, 'scope: "./" now means the global folder');
  ok(long1.path === join(gSrc, 'state.json') && long1.own, 'scope: the old in-project spelling of its own folder follows it to the global folder', JSON.stringify(long1));
  writeFileSync(join(oldSrc, 'state.json'), '{"s":"written to the old place"}');
  ok(readFileSync(own1.path, 'utf8') === '{"s":2}', 'scope: a writer still pointed at the old folder no longer reaches the widget');

  const proj1 = store.resolveDataPath(store.GLOBAL, 'data/project.json', 'glob');
  ok(proj1.path === join(root, 'data', 'project.json') && proj1.inProject && !proj1.own, 'scope: project data is NOT copied; it is read where it is', JSON.stringify(proj1));
  ok(m.inPlace.length === 1 && m.inPlace[0].source === 'proj', 'scope: the move reports which sources still read from the project', JSON.stringify(m.inPlace));
  ok(!existsSync(join(gSrc, 'data', 'project.json')) && !existsSync(join(gSrc, '..', 'files')), 'scope: no copy of project data was made anywhere in the global store');

  const backupSrc = readFileSync(new URL('../src/backup.js', import.meta.url), 'utf8');
  const skip = (/const SKIP_TOP = new Set\(\[(.*?)\]\)/.exec(backupSrc) || [])[1] || '';
  ok(skip && !/'widgets'/.test(skip), 'scope: the widgets store (a global widget\'s folder and data) is not excluded from the backup', skip);
  const after = store.grantState(store.GLOBAL, 'glob', manifest);
  ok(after.hash === before.hash && after.granted, 'scope: the owner\'s approval carries over, because what it may do is unchanged');
  ok(store.commandRoot(store.GLOBAL, 'glob') === root && store.homeAlias(store.GLOBAL, 'glob') === 'demo', 'scope: commands run in, and the board is read from, the home project');

  store.upsert(A, 'clash', { title: 'Clash' }); store.writeSource(A, 'clash', { html: '<p></p>' });
  store.moveScope(A, 'clash', store.GLOBAL);
  store.upsert(A, 'clash', { title: 'Clash again' });
  ok(!store.moveScope(A, 'clash', store.GLOBAL).ok, 'scope: refuses to promote over a global widget with the same id');
  ok(store.resolveScope(A, 'clash') === 'demo', 'scope: with the same id in both, the project\'s own wins');
  mkdirSync(join(projects, 'other'), { recursive: true });
  ok(!store.moveScope(store.GLOBAL, 'glob', 'other').ok, 'scope: a global widget only goes back to the project it came from');

  writeFileSync(join(gSrc, 'state.json'), '{"s":"written while global"}');
  const back = store.moveScope(store.GLOBAL, 'glob', A);
  ok(back.ok && !back.widget.home && !store.get(store.GLOBAL, 'glob'), 'scope: demoted back into its project');
  ok(readFileSync(join(oldSrc, 'state.json'), 'utf8') === '{"s":"written while global"}' && store.resolveDataPath(A, './state.json', 'glob').path === join(oldSrc, 'state.json'), 'scope: its folder in the project is made current from the global one, and is what it reads again');
}

// ─── Parsing and templates ───
{
  const rows = parseCsv('name,qty,note\n"Smith, J",3,"said ""hi"""\r\nLee,10,\n');
  ok(rows.length === 2 && rows[0].name === 'Smith, J' && rows[0].qty === 3 && rows[0].note === 'said "hi"' && rows[1].qty === 10, 'csv: quotes, commas, CRLF and numbers');
  ok(parseAs('a\nb\nc\n', 'lines', { tail: 2 }).join() === 'b,c', 'lines: tail');
  ok(parseAs('{"a":1}\n{"a":2}\n{"a"', 'jsonl').length === 2, 'jsonl: a half-written last line is skipped');
  ok(fillTemplate('echo {{a}} {{missing}}', { a: "x'; rm -rf /" }, true) === "echo 'x'\\''; rm -rf /' ''", 'template: command parameters are shell-quoted');
  ok(!ACTION_TOOLS.has('secret_get') && !ACTION_TOOLS.has('widget_open'), 'actions: secrets and widgets cannot be wired to a button');
  const s = summariseSession({ state: 'working', messages: [
    { kind: 'user', text: 'go' },
    { kind: 'tool', name: 'TodoWrite', status: 'done', input: { todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress', activeForm: 'Doing b' }] } },
    { kind: 'tool', name: 'Edit', status: 'done', input: { file_path: '/p/src/x.js' } },
    { kind: 'tool', name: 'Bash', status: 'running', input: { description: 'Run tests' } },
  ] });
  ok(s.working && s.progress.pct === 50 && s.counts.edits === 1 && s.now === 'Bash: Run tests' && s.files[0].edits === 1, 'session: todos, counts and the running step', JSON.stringify(s).slice(0, 200));
}

// ─── Sources ───
{
  const root = join(projects, 'demo');
  writeFileSync(join(root, 'data.json'), '{"n":1}');
  writeFileSync(join(root, 'app.log'), 'one\ntwo\n');
  let sqliteOk = true;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(join(root, 't.db'));
    db.exec('create table t(a integer); insert into t values (1),(2),(3)');
    db.close();
  } catch { sqliteOk = false; }

  store.upsert(A, 'src', { title: 'Sources' });
  const manifest = { sources: {
    j: { kind: 'file', path: 'data.json' },
    l: { kind: 'file', path: 'app.log', every: 1 },
    q: { kind: 'sqlite', path: 't.db', query: 'select sum(a) as total from t' },
    w: { kind: 'sqlite', path: 't.db', query: 'insert into t values (9)' },
    c: { kind: 'command', run: 'echo hi' },
    out: { kind: 'file', path: '/etc/hostname' },
    missing: { kind: 'file', path: 'nope.json' },
    k: { kind: 'crundi', what: 'kanban' },
  } };
  store.writeSource(A, 'src', { manifest, html: '<p></p>' });
  const changes = [];
  const sources = createWidgetSources({ onChange: (_a, _i, name) => changes.push(name), crundi: { kanban: () => ({ tasks: [] }) } });
  let v = sources.values(A, 'src');
  await sleep(700);
  v = sources.values(A, 'src');
  ok(v.j.value && v.j.value.n === 1, 'source file: json');
  ok(Array.isArray(v.l.value) && v.l.value.join() === 'one,two', 'source file: .log reads as lines');
  if (sqliteOk) {
    ok(v.q.value && v.q.value[0].total === 6, 'source sqlite: query', JSON.stringify(v.q));
    ok(!!v.w.error, 'source sqlite: opened read-only, a write fails', JSON.stringify(v.w));
  } else console.log('SKIP  source sqlite: node:sqlite is not available on this Node');
  ok(v.c.error === 'needs-approval' && v.out.error === 'needs-approval', 'source: command and outside-project file wait for a grant');
  ok(/No such file/.test(v.missing.error || ''), 'source file: a missing file is an error, not a crash');
  ok(v.k.value && Array.isArray(v.k.value.tasks), 'source crundi: kanban reader');

  changes.length = 0;
  appendFileSync(join(root, 'app.log'), 'three\n');
  await sleep(1800);
  ok(changes.includes('l') && sources.values(A, 'src').l.value.length === 3, 'source file: a change on disk is picked up');

  store.grant(A, 'src', store.grantState(A, 'src', manifest).hash);
  sources.refresh(A, 'src');
  await sleep(900);
  ok(String(sources.values(A, 'src').c.value || '').trim() === 'hi', 'source command: runs once granted');
  sources.stopAll();
}

// ─── A list that could not be loaded: the tab and the pane's chooser say it in the shared form (ruling 33) ───
async function listThatDidNotLoad(headless) {
  const DSM = await import('../src/design-system.js');
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const { iconPathsFromPage } = await import('../src/icons.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  const css = [(/:root\s*\{[\s\S]*?\n\s*\}/.exec(main) || [''])[0], DSM.DS_CSS, DSM.WIDGETS_CSS].join('\n');
  const vendor = (f) => readFileSync(new URL('../app/vendor/' + f, import.meta.url), 'utf8');
  const page = '<!doctype html><meta charset="utf-8"><style>' + css + '\nhtml,body{margin:0;height:100%;background:var(--bg0)}#tab,#pick{position:relative;height:50vh}.ic{width:1em;height:1em}</style><body><div id="tab"></div><div id="pick"></div>'
    + ['icons', 'crundi-ds.js', 'crundi-widgets.js'].map((f) => `<script src="/${f}"></script>`).join('') + '</body>';
  const server = createServer((req, res) => {
    const f = req.url.slice(1);
    if (!f) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (f !== 'icons' && !/^crundi-(ds|widgets)\.js$/.test(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
    res.end(f === 'icons' ? DSM.iconsScript(iconPathsFromPage(main)) : vendor(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const key = 'widgets-not-loaded';
  const run = async (code) => { const r = await headless.handle({ type: 'browserEval', key, code }); return r.ok ? r.result : { error: r.error }; };
  // Each answer the list can get, what the tab and the chooser then show, and what Retry does.
  const said = (reply) => run(`(async () => {
    const W = window.CrundiWidgets, tab = document.getElementById('tab');
    const old = document.getElementById('pick'), pick = old.cloneNode(false); old.replaceWith(pick);   // a chooser is mounted once in a pane
    let asked = 0, now = ${JSON.stringify(reply)}, hold = null;
    W.configure({ apiFetch: async () => { asked++; if (hold) await hold; if (now.down) throw new TypeError('Failed to fetch'); return new Response(now.body, { status: now.status }); } });
    await W.setProject('');   // a project already chosen is not read again
    await W.setProject('demo');
    W.mountTab(tab); W.mountPicker(pick, {});
    await new Promise((r) => setTimeout(r, 50));
    const see = (h) => ({ alert: [...h.querySelectorAll('.ds-alert--bad .ds-alert__t')].map((x) => x.textContent).join('|'), empty: [...h.querySelectorAll('.ds-empty__t, .ds-empty__s')].map((x) => x.textContent).join('|'), buttons: [...h.querySelectorAll('button')].map((x) => x.textContent.trim()).join('|'), wide: h.scrollWidth > h.clientWidth });
    const out = { tab: see(tab), pick: see(pick) };
    const b = tab.querySelector('button');
    if (b) {
      const before = asked; let go; hold = new Promise((r) => { go = r; });
      b.click(); b.click();
      out.busy = b.getAttribute('aria-busy') === 'true' && asked === before + 1;
      now = { status: 200, body: '{"ok":true,"widgets":[]}' }; go(); hold = null;
      await new Promise((r) => setTimeout(r, 50));
      out.after = { tab: see(tab), pick: see(pick), text: tab.textContent };
    }
    return JSON.stringify(out);
  })()`).then((x) => { try { return JSON.parse(x); } catch { return { error: x }; } });
  try {
    const opened = await headless.handle({ type: 'browserOpen', key, url: `http://127.0.0.1:${server.address().port}/`, width: 390, height: 700 });
    ok(opened.ok, 'not loaded: the page opens', opened.error);
    for (const [name, reply, want] of [
      ['a server that failed', { status: 500, body: '{"ok":false,"error":"the disk is full"}' }, 'Could not load the widgets: the disk is full'],
      ['no connection', { down: true }, 'Could not load the widgets: the server cannot be reached'],
      ['an answer that is not one', { status: 502, body: '<html>' }, 'Could not load the widgets: The server gave no proper answer (502)'],
    ]) {
      const r = await said(reply);
      ok(r.tab && [r.tab, r.pick].every((x) => x.alert === want && x.buttons === 'Retry' && !x.empty && !x.wide), `not loaded: ${name}: the red alert says why, with Retry, in the tab and in the chooser`, JSON.stringify(r));
      ok(r.busy && r.after && !r.after.tab.alert && !r.after.pick.alert && r.after.text.startsWith('No widgets yet'), `not loaded: ${name}: Retry asks once and is busy meanwhile, then the list is there`, JSON.stringify(r));
    }
    for (const body of ['{"error":"Not found"}', '']) {
      const r = await said({ status: 404, body });
      ok(r.tab && [r.tab, r.pick].every((x) => x.empty === 'This server does not support widgets|Update the server to use it.' && !x.alert && !x.buttons), 'not loaded: a server without the route: it says so, and there is no Retry', JSON.stringify(r));
    }
    // A native widget's copy is given its sources' revisions as it opens, so a rule another copy has heard is not heard again.
    const revs = await run(`(async () => {
      let got = null; window.CrundiNative = { mount: (host, o) => { got = o; const el = document.createElement('div'); host.appendChild(el); return { el, data() {}, store() {}, context() {}, destroy() { el.remove(); } }; } };
      const say = (o) => new Response(JSON.stringify(Object.assign({ ok: true }, o)), { status: 200 }), W = window.CrundiWidgets;
      W.configure({ apiFetch: async (u) => (/widgets\\/doc/.test(u) ? say({ kind: 'native', view: { type: 'text', text: 'x' }, widget: { id: 'w1', title: 'W' } }) : /widgets\\/data/.test(u) ? say({ data: { s: { value: 1, rev: 7 }, t: { value: 2, rev: 3 } }, store: {} }) : say({ widgets: [] })) });
      const cell = document.createElement('div'); cell.innerHTML = '<div class="wf-cell"></div>'; document.body.appendChild(cell);
      const v = W.mountCell(cell, 'w1'); for (let i = 0; i < 40 && !got; i++) await new Promise((r) => setTimeout(r, 25));
      if (v) v.destroy(); cell.remove(); return JSON.stringify(got && got.revs);
    })()`);
    ok(revs === '{"s":7,"t":3}', 'a native view is given its sources\' revisions as it opens', JSON.stringify(revs));
  } finally {
    await headless.handle({ type: 'browserClose', key });
    server.close();
  }
}

// ─── The frame cannot get out ───
{
  const headless = await import('../src/browser-headless.js');
  if (!headless.isSupported()) {
    console.log('SKIP  escape: no headless browser on this machine. NOT verified here.');
  } else {
    store.upsert(A, 'hostile', { title: 'Hostile' });
    store.writeSource(A, 'hostile', { manifest: {}, html: `<script>
      (async function () {
        var r = {};
        function t(n, f) { try { r[n] = 'REACHED:' + String(f()).slice(0, 40); } catch (e) { r[n] = 'blocked'; } }
        t('parentStorage', function () { return window.parent.localStorage.getItem('crundi_token'); });
        t('parentDom', function () { return window.parent.document.title; });
        t('ownStorage', function () { return window.localStorage.length; });
        t('cookie', function () { return 'c=' + document.cookie; });
        t('eval', function () { return new Function('return 1')(); });
        try { var x = await fetch(location.ancestorOrigins && location.ancestorOrigins[0] ? location.ancestorOrigins[0] + '/secret' : '/secret'); r.fetch = 'REACHED:' + x.status; } catch (e) { r.fetch = 'blocked'; }
        r.img = await new Promise(function (res) { var i = new Image(); i.onload = function () { res('REACHED'); }; i.onerror = function () { res('blocked'); }; i.src = (location.ancestorOrigins && location.ancestorOrigins[0] || '') + '/pixel.png'; setTimeout(function () { res('blocked'); }, 1200); });
        try { r.open = window.open('about:blank') ? 'REACHED' : 'blocked'; } catch (e) { r.open = 'blocked'; }
        try { window.top.location = 'about:blank#moved'; r.topNav = 'REACHED'; } catch (e) { r.topNav = 'blocked'; }
        crundi.emit('probe', r);
      })();
    </script>` });
    const doc = await buildDoc(A, 'hostile');
    const hits = [];
    // 1x1 PNG, so an allowed image load would succeed.
    const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const server = createServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<!doctype html><title>host</title><iframe id="f" sandbox="${SANDBOX}" allow="${FRAME_ALLOW}"></iframe><script>
          localStorage.setItem('crundi_token', 'SECRET');
          window.__probe = null;
          var f = document.getElementById('f');
          addEventListener('message', function (e) {
            if (e.source !== f.contentWindow || !e.data || e.data.crundi !== 1) return;
            if (e.data.t === 'ready') f.contentWindow.postMessage({ crundi: 1, t: 'init', data: {}, store: {}, context: {} }, '*');
            if (e.data.t === 'call' && e.data.op === 'emit') window.__probe = e.data.args.payload;
          });
          f.srcdoc = ${JSON.stringify(doc.html).replace(/</g, '\\u003c')};
        </script>`);
        return;
      }
      hits.push(req.url);
      if (req.url === '/pixel.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PIXEL); }
      res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('SECRET');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/`;
    const key = 'escape-test';
    const opened = await headless.handle({ type: 'browserOpen', key, url, width: 600, height: 400 });
    let probe = null, href = '';
    if (opened.ok) {
      for (let i = 0; i < 40 && !probe; i++) {
        await sleep(200);
        const r = await headless.handle({ type: 'browserEval', key, code: 'window.__probe ? JSON.stringify(window.__probe) : ""' });
        if (r.ok && r.result) probe = JSON.parse(r.result);
      }
      const h = await headless.handle({ type: 'browserEval', key, code: 'location.href' });
      href = h.ok ? h.result : '';
      await headless.handle({ type: 'browserClose', key });
    }
    await listThatDidNotLoad(headless);
    await headless.shutdown();
    server.close();
    ok(opened.ok && !!probe, 'escape: the probe ran and reported back', opened.error || 'no report');
    if (probe) {
      for (const [name, result] of Object.entries(probe)) ok(result === 'blocked', `escape: ${name} is blocked`, String(result));
      ok(Object.keys(probe).length === 9, 'escape: all nine attempts were made');
    }
    ok(href === url, 'escape: the host page was not navigated away', href);
    ok(hits.filter((u) => u !== '/favicon.ico').length === 0, 'escape: the frame made no request to the host', hits.join(' '));
  }
}

try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ }
console.log(failed ? `\n${failed} FAILED` : '\nAll widget tests passed.');
process.exit(failed ? 1 : 0);
