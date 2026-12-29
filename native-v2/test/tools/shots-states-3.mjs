// Delivery 3's pictures (docs/build/redesign-8-3.md 11.2), the ones with a web
// twin: Cru, kid mode and the PC lock, the widgets, and the native components of
// /dev/style. The number before a row is its place in that list. How a row
// looks: web-shots.mjs.
//
// Cru is taken over Harbour, as delivery 1 left it; the widgets in the project
// Ferry desk (shots-seed-3.mjs), where a scene says which of them there are.
// What she hears is the scene's `voice` and what she is told its `calls`
// (shots-front-3.mjs), so no microphone, no speech and no Claude is used. What
// only the PC app has is put in the page here, and says so. The field is frozen
// by `frozen`: the levels are in FIELD, for the native client's cru::test_state.
import { readFileSync } from 'node:fs';
import { shiftDates } from '../../../scripts/seed-widgets.mjs';
import * as C from './shots-cru-3.mjs';
import { picture, row, tab, wide } from './shots-kit.mjs';

const PROJECT = 'pier', FERRY = 'live:$ferry', SHOWN = 'fe44000000000001.png';
const chain = (...fns) => async (p) => { for (const f of fns) if (f) await f(p); };
const press = (...sels) => async (p) => { for (const s of sels) { await p.click(s); await p.quiet(150); } };
const ask = (js) => (p) => p.eval(`void (${js})`);
const see = (sel, ms) => (p) => p.wait(sel, ms);

// ─── Cru's scenes ───
const NEVER = 'never';
const cru = ({ other, history = C.NONE, screen = null, unread = 0, voice = [], ...calls } = {}) => ({
  answers: { '/api/voice/settings': C.SETTINGS, '/api/voice/history': history, '/api/voice/screen': (d) => ({ ...d, ok: true, screen }), '/api/voice/unread': (d) => ({ ...d, ok: true, count: unread }), ...other },
  calls: C.calls(calls), voice,
});
const said = (...texts) => texts.map((text) => ({ type: 'utterance', text }));
const words = [{ type: 'interim', text: 'when does the last boat leave for Pearl' }];
export const KID_PAGE = 'shots-pc-page';
const kid = (state, o) => cru({ other: { '/api/voice/kid': C.kid(state) }, screen: C.GAME, turn: { ok: true, speak: '', show: '' }, ...o });
const LATE = { status: 429, body: { ok: false, locked: true, retryInMs: 28000, error: 'Too many tries. Try again in 28 seconds.' } };
const locked = (mode, o) => cru({ other: { '/api/lock': C.lock(mode) }, ...o });

// ─── The widgets' ───
/** Only these widgets, in this order; [id, what of it is otherwise] changes one. */
const only = (...ids) => (d) => (Array.isArray(d.widgets) ? { ...d, widgets: ids.flatMap((x) => { const [id, more] = [].concat(x), w = d.widgets.find((y) => y.id === id); return w ? [{ ...w, ...more }] : []; }) } : d);
const NOW = (c, o) => ({ kind: 'tool', toolUseId: 'toolu_' + c, name: c, input: o, status: 'done', result: '{"ok":true}' });
const ferryChat = (tools) => (s, now) => ({ ...s, state: 'idle', messages: [
  { kind: 'user', text: 'What does a return cost now, and how full is the 14:20?' }, ...tools.map(([name, input]) => NOW(name, input)),
  { kind: 'assistant-text', text: 'An adult pays 20 there and back from the first of January. The 14:20 has 86 of its 120 seats taken, and boards from two o\'clock.' },
  { kind: 'result', subtype: 'success', isError: false, durationMs: 21000, costUsd: 0.0412 },
].map((m, i) => ({ id: `shot-${i}`, at: now - (6 - i) * C.MIN, ...m })) });
const widgets = (ids, { tools = [], calls = [], other } = {}) => ({ answers: { '/api/widgets': only(...ids), ...other }, chat: ferryChat(tools), calls });
/** One widget's GET answered here: `what` is doc or data. */
const answer = (what, id, body) => ({ method: 'GET', path: new RegExp(`^/api/widgets/${what}$`), answer: (b, now, { url }) => (url.searchParams.get('id') === id ? { body } : undefined) });
/** A worked example whose figures are this machine's own, or a chat's: its fixture's instead, dated from now. */
const example = (id, file) => {
  const { data } = JSON.parse(readFileSync(new URL(`../../../scripts/fixtures/native-widgets/examples/${file}.json`, import.meta.url), 'utf8'));
  const { answer: of, ...call } = answer('data', id);
  return { ...call, answer: (b, now, c) => of(b, now, c) && { body: { ok: true, store: {}, data: Object.fromEntries(Object.entries(shiftDates(data, now)).map(([k, value]) => [k, { value, error: '', at: now, rev: 1, kind: 'push' }])) } } };
};
const CHIPS = ['next-ferry', 'crossings', 'wind', 'pump', 'berths', 'tickets'];
const TAB = ['next-ferry', 'berths', ['tickets', {}], 'sailings', ['passengers', {}], ['fares', { global: true }], 'fuel', 'winter-plan'];
const BROKEN = '<!doctype html><title>Pier camera</title><body style="margin:16px;color:#9aa0ad;background:#17181d;font:14px system-ui"><p>The pier, as the camera last saw it.</p>';

export const scenes = {
  // 1 to 4
  'cru': cru(), 'cru-heard': cru({ voice: words }), 'cru-think': cru({ voice: said(C.ASKED) }), 'cru-speak': cru({ voice: said(C.ASKED), turn: C.ANSWER }), 'cru-long': cru({ voice: said('Can the small boats sail?'), turn: { ok: true, speak: C.LONG, show: '' } }),
  'cru-queued': cru({ voice: said(C.ASKED, 'And is there room for a car?') }), 'cru-ask': cru({ voice: said('Cancel the eleven o\'clock.'), turn: { ok: true, speak: 'Shall I write to the six people who booked it?', show: '', pending: [{ question: 'Shall I write to the six people who booked it?' }] } }),
  // 6, 7
  'cru-steps': cru({ history: C.DETAILS }), 'cru-talk': cru({ history: C.history(SHOWN) }), 'cru-lost': cru({ history: C.DETAILS, voice: said('And the first one tomorrow?'), turn: { status: 502, body: { ok: false, error: 'HTTP 502' } } }),
  // 11 to 16
  'cru-screen': cru({ screen: C.SCREEN, history: C.DETAILS }), 'cru-screen-full': cru({ screen: { ...C.SCREEN, full: true }, history: C.DETAILS }), 'cru-unread': cru({ unread: 2, history: C.history(SHOWN) }), 'cru-locked': locked('full', { voice: words }),
  // 17 to 20
  'kid-listen': kid(), 'kid-think': kid({}, { turn: NEVER }), 'kid-speak': kid({}, { turn: { ok: true, speak: 'Yes! You found the star. Shall we look for the circle now?', show: '', expressivity: 1 } }),
  'kid-break': kid({ paused: true }), 'kid-ask': kid({ asks: [{ id: 'k1', kind: 'game', title: 'A new game about boats', choices: [], createdAt: 0 }] }), 'kid-no-game': kid({ playing: '' }, { screen: null }),
  // Phase 2 (next-2.md D; compare.md row 8): kid mode with where its screen runs. The PC client of the pictures is
  // given the page id KID_PAGE (CRUNDI_TEST_PAGE_ID, test/kid-shots.mjs): this-pc is its own, other-pc is not.
  'kid-screen-this-pc': kid({ screen: { page: KID_PAGE, device: 'harbour-desk', kind: 'pc' } }), 'kid-screen-other-pc': kid({ screen: { page: 'shots-other-page', device: 'Studio PC', kind: 'pc' } }),
  // 21, 22
  'lock-full': locked('full'), 'lock-tries': locked('full', { unlock: LATE }), 'lock-seen': locked('visible'),
  // 23 to 33
  'w-tab': widgets(TAB), 'w-tab-cru': { ...widgets(TAB, { other: cru().answers, calls: cru().calls }), voice: [] }, 'w-none': widgets([]), 'w-list-failed': widgets([], { calls: [{ method: 'GET', path: /^\/api\/widgets$/, answer: () => ({ status: 500, body: { ok: false, error: 'the widgets’ folder cannot be read' } }) }] }),
  'w-line': widgets(['gate-notice']),
  'w-cell': widgets(['passengers']), 'w-dock': widgets(['loading', 'crew']), 'w-dock-folded': widgets([['loading', { collapsed: true }], 'crew']),
  'w-inline': widgets(['fares'], { tools: [['mcp__crundi__widget_open', { id: 'fares', slot: 'inline' }]] }), 'w-inline-pane': widgets([['fares', { slot: 'cell' }]], { tools: [['mcp__crundi__widget_open', { id: 'fares', slot: 'inline' }]] }),
  'w-render': widgets(['sailings'], { tools: [['mcp__crundi__widget_render', { id: 'sailings' }]] }),
  'w-chips': widgets(['next-ferry', 'crossings', 'wind']), 'w-chips-2': widgets(['pump', 'berths']), 'w-chips-3': widgets(['tickets', 'ci-chip']), 'w-chips-all': widgets(CHIPS), 'w-fail': widgets(TAB, { calls: [answer('doc', 'sailings', { ok: false, error: 'its folder is gone' })] }),
  'w-stall': widgets([...TAB, 'pier-camera'], { calls: [answer('doc', 'pier-camera', { ok: true, html: BROKEN, rev: 1, widget: { id: 'pier-camera', title: 'Pier camera' } })] }),
  'w-choose': widgets(['passengers', 'sailings', 'crew', 'tickets', 'berths', 'winter-plan']),
  // 44
  'w-examples': widgets(['server', 'task-progress', ['release-builds', { slot: 'inline' }], 'ci-chip'], { tools: [['mcp__crundi__widget_open', { id: 'release-builds', slot: 'inline' }]], calls: [example('server', 'dashboard-sidebar'), example('task-progress', 'task-progress')] }),
};

// ─── What the page is given that only the PC app, or a room with someone in it, has ───
const MIC = `navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream`;
const NO_MIC = `navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }`;
/**
 * The page written again with these in it before its own scripts, as the PC app
 * has them there (scripts/ui-cru-check.mjs does the same): `api` is what of the
 * app's own it has. What the server would push is then said by `pushed`, on
 * the page's own event stream or socket.
 */
const inApp = (api) => async (p) => {
  const head = `${MIC};window.api = ${api};for (const [n, k] of [['EventSource', '__sse'], ['WebSocket', '__ws']]) window[n] = class extends window[n] { constructor(...a) { super(...a); if (!/voice/.test(a[0])) window[k] = this; } };`;
  await p.eval(`fetch('/').then((r) => r.text()).then((h) => { document.open(); document.write(h.replace('<head>', '<head><script>' + ${JSON.stringify(head)} + '</scr' + 'ipt>')); document.close(); })`);
  await p.until(`document.querySelector('#app.visible') && document.getElementById('shl-conn-t').textContent === 'Connected' && document.querySelector('#term-grid .term-cell .cc-log') && !document.querySelector('#boot:not(.gone)') && document.querySelector('#shl-meters').title.indexOf('loading') < 0`, 20000);
  await p.quiet(900); await p.eval(`document.activeElement && document.activeElement.blur()`);
};
const APP = { at: '/dev/null-app', bare: true };
const pushed = (event, data) => ask(event === 'ws' ? `__ws.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(${data}) }))` : `__sse.dispatchEvent(new MessageEvent(${JSON.stringify(event)}, { data: JSON.stringify(${data}) }))`);
const KIOSK = '{ kidLock() {} }', DRAWER = `{ wbrowser: { drawer: new Proxy({}, { get: (t, k) => (k === 'pw' ? null : () => Promise.resolve({})) }) } }`;
const drawer = chain(inApp(DRAWER), (p) => p.click('#brd-toggle'), (p) => p.until(`!document.getElementById('brd').classList.contains('brd-closed')`), (p) => p.quiet(500));

// ─── Cru's field, held still ───
/** Her levels: how far the rings are off round, and how far round they have turned (radians). */
export const FIELD = { quiet: { lvl: 0, spin: 0 }, voice: { lvl: 0.55, spin: 0 }, think: { lvl: 0.12, spin: 0.6 }, speak: { lvl: 0.6, spin: 0 } };
/** The next frame of hers is drawn from FIELD, at t = 0, and is the last one. `_test.peek` is her own state (crundi-voice.js). */
const frozen = (k) => async (p) => {
  const { lvl, spin } = FIELD[k];
  await p.eval(`(async () => { const T = CrundiVoice._test, S = T.peek(), R = window.requestAnimationFrame; let draw = null;
    window.requestAnimationFrame = (f) => (f.name === 'frame' ? ((draw = f), -1) : R(f));
    if (S.speaking) S.speakDeadline = Date.now() + 6e5;
    for (const [n, v] of [['micShown', ${lvl}], ['outAnalyser', null]]) Object.defineProperty(S, n, { get: () => v, set() {}, configurable: true });
    await new Promise((r) => setTimeout(r, 400));
    if (!draw) { S.raf = 0; S.ov.setAttribute('data-st', ''); T.render(); await new Promise((r) => setTimeout(r, 400)); }
    if (!draw) return;
    for (let i = 0; i < 2; i++) { S.t = 0; S.spin = ${spin}; S.lvl = ${lvl}; S.voiceBump = ${(lvl - 0.3) / 0.6 / 0.94}; S.lastMs = 1; draw(1); }
  })()`);
};
const says = (w) => (p) => p.until(`document.querySelector('.crv-st').textContent === ${JSON.stringify(w)}`, 12000);
const open = async (p) => { await p.eval(MIC); await p.click('#shl-mark'); await p.wait('.crv .crv-head'); };
/** Opened by the mark, in this state, still. */
const at = (word, k, ...then) => chain(open, says(word), ...then, frozen(k));
const VOICE = { crundi_cru_chat_view: '0' }, DOCKED = { crundi_cru_dock: '1' }, CHAT_VIEW = { crundi_cru_chat_view: '1' };
const K = (scene, o) => ({ ...APP, scene, ...o }), cv = (scene, o) => ({ scene, store: VOICE, ...o }), cc = (scene, o) => ({ scene, store: CHAT_VIEW, ...o });
/** The mic pressed and held, and slid `dx` away: a pointer of the page's own, since it stays down for the picture. */
const hold = (dx) => async (p) => {
  await p.eval(`(async () => { const m = document.querySelector('.crv-mic'), r = m.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const e = (t, d) => m.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, button: 0, clientX: x + d, clientY: y }));
    m.setPointerCapture = () => {}; e('pointerdown', 0); await new Promise((r) => setTimeout(r, 500)); e('pointermove', ${dx}); })()`);
  await p.wait('.crv-hint__hold');
};
const type = async (p) => { await p.file('.crv-file', 'pier in the morning.png', picture(320, 200)); await p.file('.crv-file', 'timetable.pdf', Buffer.from('invented')); await p.until(`document.querySelectorAll('.crv-att .crv-chip:not(.is-up)').length === 2`); };
/** The turn's steps as the server sends them while it runs. */
const steps = ask(`(() => { const id = CrundiVoice._test.peek().req.id; for (const s of ${JSON.stringify(C.LIVE)}) CrundiVoice.step({ requestId: id, ...s }); })()`);
/** Kid mode, or the lock, on the PC app's own window: it is on as the app starts. */
const onKid = (...then) => chain(inApp(KIOSK), see('.crv.kid'), (p) => p.quiet(1300), ...then, (p) => p.quiet(300));
const pin = (n) => async (p) => { for (const d of String(n)) await p.eval(`[...document.querySelectorAll('.kid-pad button, .crv-pin-k button')].find((b) => b.textContent === '${d}').click()`); };
const lockUp = (...then) => chain(inApp(KIOSK), see('#pc-lock'), (p) => p.quiet(300), ...then);
const enter = (sel) => (p) => p.eval(`[...document.querySelectorAll(${JSON.stringify(sel)})].at(-1).click()`);

// ─── The widgets' screens ───
const F = (scene, o) => ({ project: PROJECT, layout: FERRY, scene, ...o });
const inTab = (id, ...then) => chain(tab('widgets'), id && ask(`CrundiWidgets.selectInTab(${JSON.stringify(id)})`), (p) => p.quiet(900), ...then);
const bar = (icon) => `.wf-tab__acts .ds-btn[title^="${icon}"]`;
const rowOf = (words) => async (p) => { await p.eval(`[...document.querySelectorAll('.ds-menu.is-open .ds-mi')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(words)})).click()`); await p.quiet(300); };

// ─── /dev/style: the components' samples at one width ───
/**
 * Which samples a picture has: [name, the width of a sample, its columns, each
 * the samples in it]. A column starts 24 from the top and 24 from the one
 * before, and its samples are 24 apart. 'x' is the sample itself, 'x/2' its
 * second state (the page's "states", counted from 1); 'x@400' begins 400
 * further down, for one taller than the picture. The states, and the views with
 * no data yet, are taken at 360; at the other widths only what 11.2 names.
 */
export const PAGES = [
  ['nw-layout-360', 360, ['stack row split', 'grid section tabs', 'accordion card divider split/1']], ['nw-layout-360-2', 360, ['form grid/1 tabs/1']],
  ['nw-layout-560', 560, ['stack row grid', 'split section tabs divider']], ['nw-layout-560-2', 560, ['accordion card form']],
  ['nw-layout-960', 960, ['stack row grid']], ['nw-layout-960-2', 960, ['split section tabs card']], ['nw-layout-960-3', 960, ['accordion divider form']],
  ['nw-content-360', 360, ['text heading metric', 'kv badge countdown code', 'progress icon alert']], ['nw-content-360-2', 360, ['image heading/1', 'empty audio button', 'download']], ['nw-content-360-3', 360, ['text/1 metric/1 badge/1', 'kv/1 progress/1 countdown/1', 'code/1 audio/1 button/1']], ['nw-content-360-4', 360, ['audio/2 button/2', 'download/1', 'download/2']], ['nw-content-360-5', 360, ['download/3', 'download/4']], ['nw-content-360-6', 360, ['download/3@800']],
  ['nw-content-560', 560, ['text heading metric badge', 'kv progress code']], ['nw-content-560-2', 560, ['countdown image icon alert', 'empty audio button']], ['nw-content-560-3', 560, ['download@24']],
  ['nw-content-960', 960, ['text heading metric kv']], ['nw-content-960-2', 960, ['badge progress countdown icon']], ['nw-content-960-3', 960, ['code image alert button']], ['nw-content-960-4', 960, ['empty audio']], ['nw-content-960-5', 960, ['download@24']],
  ['nw-lists-360', 360, ['list table', 'checklist log list/1 log/1', 'table/1 checklist/1']],
  ['nw-lists-560', 560, ['list table', 'checklist log']],
  ['nw-lists-960', 960, ['list table']], ['nw-lists-960-2', 960, ['checklist log']],
  ['nw-calendar-360', 360, ['calendar timeline timeline/1', 'heatmap heatmap/1', 'calendar/1']],
  ['nw-calendar-560', 560, ['calendar timeline', 'heatmap']],
  ['nw-calendar-960', 960, ['calendar timeline']], ['nw-calendar-960-2', 960, ['heatmap']],
  ['nw-inputs-360', 360, ['input choice switch', 'date slider stepper rating', 'color']],
  ['nw-inputs-560', 560, ['input choice slider', 'date switch stepper rating']], ['nw-inputs-560-2', 560, ['color']],
  ['nw-inputs-960', 960, ['input choice slider']], ['nw-inputs-960-2', 960, ['date switch stepper rating']], ['nw-inputs-960-3', 960, ['color']],
  ['nw-inputs-states-360', 360, ['input/1 input/2', 'choice/1 date/1 slider/1', 'date/2 slider/2 switch/1 stepper/1 stepper/2']], ['nw-inputs-states-360-2', 360, ['rating/1 rating/2 color/1', 'form/1 form/2']],
  ['nw-inputs-states-560', 560, ['input/1 input/2', 'choice/1 date/1 slider/1']], ['nw-inputs-states-560-2', 560, ['date/2 slider/2 switch/1 stepper/1 stepper/2', 'rating/1 rating/2 color/1 form/1']], ['nw-inputs-states-560-3', 560, ['form/2']],
  ['nw-inputs-states-960', 960, ['input/1 input/2']], ['nw-inputs-states-960-2', 960, ['choice/1 date/1 slider/1']], ['nw-inputs-states-960-3', 960, ['date/2 slider/2 switch/1 stepper/1 stepper/2']], ['nw-inputs-states-960-4', 960, ['rating/1 rating/2 color/1 form/1']], ['nw-inputs-states-960-5', 960, ['form/2']],
  ['nw-chart-360', 360, ['chart', 'chart@800', 'chart/2']], ['nw-chart-360-2', 360, ['chart/2@800']],
  ['nw-chart-560', 560, ['chart']],
  ['nw-chart-960', 960, ['chart']],
  ['nw-chart-tip-360', 360, ['chart/1']], ['nw-chart-tip-360-2', 360, ['chart/1@800']],
  ['nw-chart-tip-560', 560, ['chart/1']],
  ['nw-chart-tip-960', 960, ['chart/1']],
  ['nw-diagrams-360', 360, ['svg graph graph/1']],
  ['nw-diagrams-560', 560, ['svg graph']],
  ['nw-diagrams-960', 960, ['svg graph']],
  ['nw-captures-360', 360, ['file camera mic file/1', 'draw mic/1', 'file/2 file/3 camera/5']], ['nw-captures-360-2', 360, ['camera/1 camera/2 mic/2', 'camera/3 camera/4 mic/3', 'mic/4 mic/5']], ['nw-captures-360-3', 360, ['draw/1', 'draw/2', 'draw/3']],
  ['nw-captures-560', 560, ['file camera mic', 'draw']],
  ['nw-captures-960', 960, ['file camera mic']], ['nw-captures-960-2', 960, ['draw']],
];
const style = (cols, w) => async (p) => {
  await p.until(`document.querySelector('#nw-chart .wv-root svg')`, 15000);
  await p.eval(`(() => { const page = document.createElement('div'); page.className = 'ds'; page.style.cssText = 'position:fixed;inset:0;z-index:99;overflow:hidden;background:var(--bg0);display:flex;gap:24px;padding:24px;align-items:flex-start';
    // (All found before any is moved. A sample in the picture twice: the second is the page's next copy of it.)
    const twice = {}, found = ${JSON.stringify(cols.map((c) => c.split(' ')))}.map((names) => names.map((n) => {
      const [, id, state, from] = /^([a-z]+)(?:\\/(\\d+))?(?:@(\\d+))?$/.exec(n), all = document.querySelectorAll('#nw-' + id + (state ? ' .nws-states' : ' .nws-widths') + ' .nws-frame');
      return { f: all[state ? state - 1 : (twice[id] = (twice[id] ?? -1) + 1)], from };
    }));
    for (const names of found) { const c = document.createElement('div'); c.style.cssText = 'flex:none;width:${w}px;display:flex;flex-direction:column;gap:24px'; page.appendChild(c);
      for (const { f, from } of names) { const box = document.createElement('div'); box.style.cssText = 'flex:none;margin-top:-' + (from || 0) + 'px'; box.appendChild(f); c.appendChild(box); } }
    page.id = 'shots'; document.body.appendChild(page); })()`);
  await p.quiet(1000);
  // A chart drawn again at its new width has let go of its tip.
  await p.eval(`(() => { for (const s of document.querySelectorAll('#shots script[data-wv-sample]')) for (const [id, st] of Object.entries(JSON.parse(s.textContent).preview || {})) if (st === 'tip') s.nextElementSibling.__wv.preview(id, st); })()`);
  await p.quiet(300);
};
const STYLE = { at: '/dev/style#native-widgets', bare: true };

/** Shown in these pictures only (shots-front.mjs leaves it out of the other deliveries'). */
export const own = { projects: [PROJECT] };

export const states = [
  // 1
  ['cru-ready', at('Listening', 'quiet'), cv('cru', { small: true })], ['cru-listening', at('Listening', 'voice', see('.crv-ht')), cv('cru-heard')], ['cru-thinking', at('Thinking', 'think'), cv('cru-think')], ['cru-speaking', at('Speaking', 'speak'), cv('cru-speak')],
  ['cru-off', at('Listening', 'quiet', press('.crv-sleepb'), says('Asleep')), cv('cru')], ['cru-muted', at('Listening', 'quiet'), { scene: 'cru', store: { ...VOICE, crundi_cru_voice_off: '1' } }],
  ['cru-no-mic', chain((p) => p.eval(NO_MIC), press('#shl-mark'), says('Unavailable'), frozen('quiet')), cv('cru')],
  // 2
  ['cru-answer-long', at('Speaking', 'speak', see('.crv-over')), cv('cru-long')], ['cru-queued', at('Thinking', 'think', see('.crv-q')), cv('cru-queued')], ['cru-yes-no', at('Speaking', 'speak', see('.crv-yesno')), cv('cru-ask')],
  // 3, 4, 5
  ['cru-typing', at('Ready', 'quiet', type), { scene: 'cru', store: { ...VOICE, crundi_cru_keyboard: '1', crundi_cru_draft: JSON.stringify({ v: 'Put this on the board for the morning crew,\nand add the new times.', t: Date.now() }) } }],
  ['cru-menu', at('Listening', 'quiet', press('.crv-menub')), cv('cru')],
  // Phase 2 (next-2.md F; compare.md row 13): Cru's field empty, at one line and at four (the placeholder and the
  // text centred against the box and its buttons; four lines with the same room above and below).
  ...[['cru-input-empty', ''], ['cru-input-one', 'When does the last boat leave for Pearl?'], ['cru-input-four', 'Put this on the board for the morning crew,\nand add the new times,\nand the two boats that do not sail on Sundays,\nand tell the café.']].map(([name, v]) => [name, at('Ready', 'quiet'), { scene: 'cru', store: { ...VOICE, crundi_cru_keyboard: '1', ...(v ? { crundi_cru_draft: JSON.stringify({ v, t: Date.now() }) } : {}) } }]),
  ['cru-held', at('Listening', 'voice', hold(0)), cv('cru-heard')], ['cru-slid-away', at('Listening', 'voice', hold(140)), cv('cru-heard')],
  // 6
  ['cru-running', at('Thinking', 'think', see('.crv-typing'), steps, see('.crv-wk__now')), cc('cru-think')],
  ['cru-steps-open', at('Listening', 'quiet', press('.crv-wk__h[data-wk]'), press('.crv-wk__s:nth-of-type(2)')), cc('cru-steps')], ['cru-details', at('Listening', 'quiet', press('.crv-dt')), cc('cru-steps')], ['cru-details-voice', at('Speaking', 'speak', press('.crv-dt')), cv('cru-speak')],
  // 7
  ['cru-chat', at('Listening', 'quiet', see('.crv-mm img'), (p) => p.quiet(700)), cc('cru-talk', { small: true })], ['cru-chat-top', at('Listening', 'quiet', see('.crv-mm img'), (p) => p.quiet(700), ask(`document.querySelector('.crv-chat').scrollTop = 0`)), cc('cru-talk')],
  ['cru-lost', chain(open, see('.crv-again', 40000), says('Listening'), frozen('quiet')), cc('cru-lost', { small: true })],
  // 8, 9; 10 is the second of them at 1200 wide
  ['cru-docked', at('Listening', 'quiet', see('.crv-mm img')), { scene: 'cru-talk', store: DOCKED }],
  ['cru-docked-drawer', chain(drawer, at('Listening', 'quiet', see('.crv-mm img'))), K('cru-talk', { store: DOCKED, small: true })],
  // 11
  ['cru-screen', at('Listening', 'quiet', see('.crv-scr-b .crv-b-tb')), cv('cru-screen')], ['cru-screen-docked', at('Listening', 'quiet', see('.crv-scr-b .crv-b-tb')), { scene: 'cru-screen', store: DOCKED }], ['cru-screen-full', at('Listening', 'quiet', see('.crv-scr-b .crv-b-tb')), cv('cru-screen-full')],
  // 12
  ['cru-message', chain(inApp('{}'), pushed('ws', `{ type: 'voice-report', speak: ${JSON.stringify(C.NEWS)}, show: '- Monday 4 January\\n- Saturday 9 January' }`), says('Speaking'), frozen('speak')), K('cru', { store: VOICE })],
  // 13: open floating and docked are above
  ['cru-mark-unread', see('#shl-mark.cru-unread'), { scene: 'cru-unread' }], ['cru-mark-hover', chain((p) => p.eval(MIC), ask(`document.getElementById('shl-mark').dispatchEvent(new MouseEvent('mouseenter'))`), says('Listening'), frozen('quiet')), cv('cru')],
  // 14
  ['cru-spotlight', chain(inApp('{}'), at('Listening', 'quiet', pushed('cru-ui', `{ id: 'shot', page: CrundiVoice._test.peek().opts.pageId, highlight: 'Schedule', note: 'The boats that sail by themselves are in here.' }`), see('#cru-spot-note'))), K('cru', { store: VOICE, soon: true })],
  // 15, 16
  ['cru-over-dialog', chain((p) => p.eval(MIC), ask(`CrundiDS.ask({ title: 'Close this chat?', body: 'The Claude session stops. The conversation stays in the list of sessions.', confirm: 'Close the chat', danger: true })`), see('.ds-dlg.is-open'), ask('crundiOpenVoice()'), says('Listening'), frozen('quiet')), cv('cru')],
  ['cru-over-lock', lockUp(ask('crundiOpenVoice()'), says('Listening'), see('.crv-ht'), frozen('voice')), K('cru-locked', { store: VOICE })],
  ['cru-server-gone', at('Listening', 'quiet', (p) => p.scene('down'), see('#reconn-line.is-busy'), ask('CrundiVoice._test.peek().ws.close()'), says('Offline'), (p) => p.quiet(500)), cv('cru')],

  // 17, 18, 19
  ['kid-listening', onKid(says('Listening'), ask(`CrundiVoice._test.peek().ws.dispatchEvent(new MessageEvent('message', { data: '{"type":"interim","text":"is it the yellow one"}' }))`), see('.crv-ht')), K('kid-listen')], ['kid-thinking', onKid(), K('kid-think')], ['kid-speaking', onKid((p) => p.until(`document.querySelector('.crv-reply').textContent`)), K('kid-speak')], ['kid-game', onKid(), K('kid-listen', { small: true })], ['kid-no-game', onKid(frozen('quiet')), K('kid-no-game')],
  ['kid-pin', onKid(press('.crv-lock'), pin('12')), K('kid-listen')], ['kid-pin-wrong', onKid(press('.crv-lock'), pin('1234'), enter('.crv-pin-k button'), (p) => p.until(`document.querySelector('.crv-pin-e').textContent`)), K('kid-listen')],
  ['kid-break', onKid(see('.crv-break')), K('kid-break')],
  // 20
  ['kid-card', see('.kid-card .kid-box'), { scene: 'kid-listen' }], ['kid-card-break', see('.kid-card .kid-box'), { scene: 'kid-break' }], ['kid-card-asking', see('.kid-card .kid-ask'), { scene: 'kid-ask' }], ['kid-card-folded', see('.kid-pill'), { scene: 'kid-listen', session: { crundi_kid_folded: '1' } }],
  // 21, 22
  ['lock', lockUp(), K('lock-full')], ['lock-digits', lockUp(pin('123')), K('lock-full')], ['lock-wrong', lockUp(pin('1234'), enter('.kid-pad button'), see('#pc-lock .kid-err')), K('lock-full')], ['lock-tries', lockUp(pin('1234'), enter('.kid-pad button'), see('#pc-lock .kid-err')), K('lock-tries', { small: true })],
  ['lock-visible', lockUp(), K('lock-seen')],

  // 23
  ['widget-text-one-line', inTab('gate-notice'), F('w-line')],
  ['widgets-tab', inTab('sailings'), F('w-tab', { small: true })], ['widgets-tab-none', inTab(''), F('w-none', { small: true })], ['widgets-tab-failed', inTab(''), F('w-list-failed', { small: true })], ['widgets-tab-closed', inTab('winter-plan'), F('w-tab')], ['widgets-tab-history', inTab('sailings', press(bar('Earlier'))), F('w-tab')],
  // 24: Cru docked at her widest takes the room. Move to is the last to go into "…", which no width with both does; it opens from the bar
  ...[['more', press('.wf-tab__more')], ['move', press('.wf-tab__acts [aria-haspopup="menu"]')]].map(([n, how]) => [`widgets-tab-${n}`, chain(open, says('Listening'), inTab('sailings'), how, frozen('quiet')), F('w-tab-cru', { store: { ...DOCKED, crundi_cru_w: '560' } })]),
  // 25
  ['widget-cell', see('.term-cell .wf-cell .wv-root'), F('w-cell', { layout: row(FERRY, null) })], ['widget-cell-menu', press('.term-cell[data-cellkey^="widget:"] .ds-ph__fold'), F('w-cell', { layout: row(FERRY, null) })],
  ['widget-cell-move', chain(press('.term-cell[data-cellkey^="widget:"] .ds-ph__fold'), rowOf('Move to')), F('w-cell', { layout: row(FERRY, null) })],
  // 26
  ['widget-dock', see('.wf-card--dock .wv-root'), F('w-dock', { layout: wide(FERRY, 720, null) })], ['widget-dock-folded', see('.wf-card--dock.wf-collapsed'), F('w-dock-folded', { layout: wide(FERRY, 720, null) })], ['widget-dock-beside', see('.wf-card--side .wv-root'), F('w-dock', { layout: wide(FERRY, 976, null) })],
  // 27
  ['widget-inline', see('.wf-card--inline .wv-root'), F('w-inline', { layout: wide(FERRY, 800, null) })], ['widget-inline-pane', see('.wf-card--inline.wf-collapsed'), F('w-inline-pane', { layout: row(FERRY, null) })],
  // 28
...[['widget-chips', '.wf-chip[data-wid="wind"]', 'w-chips'], ['widget-chips-face', '.wf-chip--face .wv-root', 'w-chips-2'], ['widget-chips-approve', '.wf-chip .wf-badge', 'w-chips-3']].map(([n, sel, scene]) => [n, see(sel), F(scene)]), ['widget-chips-folded', press('#shl-chipfold'), F('w-chips-all', { small: true })],
  // 29
  ['widget-pop', chain(press('.wf-chip[data-wid="next-ferry"]'), see('.wf-card--pop .wv-root')), F('w-chips')], ['widget-pop-list', press('.wf-chip[data-wid="next-ferry"]', '.wf-card--pop .wf-head__tools > button'), F('w-chips')],
  // 30
  ['widget-approval', chain(press('.wf-chip[data-wid="tickets"]'), see('.wf-card--pop .wf-alert')), F('w-chips-3')], ['widget-failed', inTab('sailings', see('.wf-tab__stage .wf-alert')), F('w-fail')], ['widget-not-started', inTab('pier-camera', see('[data-wf-stall]', 12000)), F('w-stall')], ['widget-own-error', inTab('fuel'), F('w-tab')],
  // 31
  ['widget-checks', inTab('sailings', press(bar('The screenshots')), see('.wf-shot__i'), (p) => p.quiet(600)), F('w-tab')], ['widget-checks-chat', chain(see('.wf-shot__i'), (p) => p.quiet(600)), F('w-render', { layout: wide(FERRY, 800, null) })],
  // 32
  ['widget-delete', inTab('sailings', press(bar('Delete')), see('.wf-ask')), F('w-tab')],
  // 33
  ['widget-add-menu', press('#tab-add-term'), F('w-choose')], ['widget-chooser', press('#tab-add-term', '#wb-add-menu [data-kind="widget"]'), F('w-choose')],

  // 44
  ['widget-example-tab', inTab('server', see('.wf-tab__stage .wv-root svg')), F('w-examples', { small: true })],
  ['widget-example-dock', see('.wf-card--dock .wv-root'), F('w-examples', { layout: wide(FERRY, 720, null) })],
  ['widget-example-inline', chain(see('.wf-card--inline .wv-root'), ask(`document.querySelector('.wf-card--inline').scrollIntoView({ block: 'center' })`), (p) => p.quiet(400)), F('w-examples', { layout: wide(FERRY, 800, null) })],
  ['widget-example-chip', chain(press('.wf-chip[data-wid="ci-chip"]'), see('.wf-card--pop .wv-root')), F('w-examples')],

  // 34 to 43
  ...PAGES.map(([name, w, cols]) => [name, style(cols, w), STYLE]),
];
