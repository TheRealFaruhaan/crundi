// Delivery 2's pictures (docs/build/redesign-8-2.md 11.2), the ones with a web
// twin: the transcript with every kind of row and card, the header, the
// composer, the launcher, parked and resumed, the sessions, the terminal. The
// number before a row is its place in that list. How a row looks: web-shots.mjs.
//
// All of it is one real chat of the stub server ($pics in the project Lantern,
// shots-seed-2.mjs), which a scene shows in the state it needs: `chat` changes
// the snapshot either client is given over /ws, `answers` its row in the
// workbench and the lists beside it, `calls` what the server says to a press.
// shots-front-2.mjs does the first and the last; what they say is in
// shots-chat-2.mjs. Neither client is touched, but for the four rows below that
// say so: what only a browser has is put in its page there.
import { waitingOf } from '../../../src/chat-waiting.js';
import * as C from './shots-chat-2.mjs';
import { col, row, wide } from './shots-kit.mjs';

export const CHAT = 'Night market page', PROJECT = 'lantern';
/** What this delivery's seed adds; only its own scenes show it (shots-front.mjs). */
export const own = { projects: [PROJECT] };
const { SEC, MIN, HOUR, DAY } = C;
const iso = (t) => new Date(t).toISOString();
const K = 1000;

// ─── What the server says in every one of these scenes ───
const MODELS = [['fable', 'claude-fable-5-2', 'Fable 5.2', 'For your toughest challenges'], ['opus', 'claude-opus-5-5', 'Opus 5.5', 'For complex work and everyday tasks'], ['sonnet', 'claude-sonnet-5-5', 'Sonnet 5.5', 'Most efficient for simpler tasks'], ['haiku', 'claude-haiku-5-5', 'Haiku 5.5', 'Fastest for quick answers']]
  .map(([id, full, name, description]) => ({ id, full, name, description, efforts: ['low', 'medium', 'high', 'xhigh', 'max'], window: 1000 * K, ultracode: id !== 'haiku' }));
const COMMON = {
  '/api/chat-models': () => ({ ok: true, models: MODELS, source: 'live' }),
  '/api/chat-defaults': () => ({ ok: true, permissionMode: 'acceptEdits', autocompact: '' }),
  // (The key is not there and nothing listens: the front answers the microphone, shots-front-2.mjs.)
  '/api/voice/settings': (d) => ({ ...d, ok: true, deepgramKeySet: true }),
};
const context = (tokens, max = 400 * K, source = 'settings') => ({ tokens, window: 1000 * K, max, compactAt: max - 33 * K, source });

/**
 * One scene of the chat. o: messages(now), state, snap (more of the snapshot),
 * row (more of its row), other (answers), calls, voice; fn or value, given now.
 */
function scene(o = {}) {
  const of = (v, now) => (typeof v === 'function' ? v(now) : v) || {};
  const made = (now) => {
    const messages = (o.messages || C.short)(now), snap = of(o.snap, now), state = o.state || 'idle';
    const working = state === 'working' ? { workingSince: now - 42 * SEC } : {};
    const waitingOn = snap.waitingOn !== undefined ? snap.waitingOn : waitingOf({
      pending: messages.filter((m) => /^(permission|question)$/.test(m.kind) && m.status === 'pending'), messages, plan: snap.plan, state, waiting: snap.waiting, limitResetsAt: snap.limitResetsAt }, { now });
    return { messages, state, snap: { model: 'opus', modelId: 'claude-opus-5-5', effort: 'high', perTurnEffort: true, ultracode: false, ultracodeAvailable: true, autocompact: '', context: context(84200), permissionMode: 'acceptEdits',
      bypass: { ok: true, why: '' }, totalCostUsd: 0.6724, agents: [], goal: null, plan: null, suggestion: null, recap: null, pendingInjections: [], ...working, waitingOn, ...snap } };
  };
  return {
    chat: (s, now) => { const m = made(now); return { ...s, ...m.snap, waiting: undefined, limitResetsAt: undefined, state: m.state, messages: m.messages, status: m.snap.status || 'running' }; },
    answers: { ...COMMON, ...o.other, '/api/state': (d, now) => ({ ...d, terminals: (d.terminals || []).filter((t) => t.project !== PROJECT || (o.show || [CHAT]).includes(t.title)).map((t) => {
      if (t.title !== CHAT) return t;
      const { state, snap } = made(now);
      return { ...t, agentState: state, status: snap.status || 'running', model: snap.model, permissionMode: snap.permissionMode, planStatus: snap.plan ? snap.plan.status : '', bypass: snap.bypass, workingSince: snap.workingSince || 0, waitingOn: snap.waitingOn, titleBy: 'auto', longTitle: '', ...of(o.row, now) };
    }) }) },
    calls: o.calls || [], voice: o.voice || '',
  };
}
const card = (e, state = 'needs-input', o = {}) => scene({ state, messages: (now) => C.more(now, C.short(now), C.me('Build it afresh, and put the map in.', { ago: 70 * SEC }), ...(Array.isArray(e) ? e : [e])), ...o });

// ─── What it says to a press ───
const post = (path, answer) => ({ method: 'POST', path, answer });
const NEVER = () => 'never';
const chatCall = (what, answer) => post(new RegExp(`^/api/ui-sessions/[^/]+/${what}$`), answer);
const workers = (o) => post(/^\/api\/workers$/, (b, now) => (o[b.action] ? { body: o[b.action](now, b) } : undefined));
const PLACES = { 'chat-places': () => ({ ok: true, places: [{ id: 'studio', name: 'Studio PC', where: 'worker:studio' }, { id: 'laptop', name: 'Laptop', where: 'worker:laptop' }] }) };
const NO_PLACES = { 'chat-places': () => ({ ok: true, places: [] }) };
const PC = { where: 'worker:studio', name: 'Studio PC', online: true, branch: 'crundi/night-market', worktree: '', pulling: false };
const DEST = { kind: 'branch', branch: 'crundi/night-market', path: '/srv/lantern-night-market', project: PROJECT };
const file = (path, size, status, more) => ({ path, size, status, ticked: true, ...more });
const PREVIEW = { ok: true, preview: { pc: 'Studio PC', supported: true, destination: DEST, commits: { count: 3, bytes: 48200 }, more: null, nothing: false, total: { files: 1218, bytes: 96e6 }, rows: [
  file('src/map.js', 6120, 'added'), file('src/page.js', 3480, 'changed'), file('src/old-list.js', 2210, 'removed'), file('assets/lanterns.mp4', 58.4e6, 'added', { large: true }), file('assets/lanes', 812e3, 'added', { dir: true, files: 14 }), file('node_modules', 36.1e6, 'added', { dir: true, files: 1199, cache: true, ticked: false })] } };
const pull = (state, more) => (now) => ({ ok: true, pull: { id: 'pull-shot', chat: '', pc: 'Studio PC', state, startedAt: now - 20 * SEC, endedAt: state === 'running' ? null : now, receivedBytes: 22.6e6, totalBytes: 59.3e6, files: 19, canCancel: state === 'running', result: null, ...more } });
const onPc = (o, pulling) => scene({ row: { where: PC.where, pc: { ...PC, pulling: !!pulling } }, snap: { where: PC.where, pc: { ...PC, pulling: !!pulling } }, calls: [workers(o)] });
const later = (id, text, trigger, chat = true) => ({ id, project: PROJECT, text, trigger, status: 'pending', chat: chat ? { id: 'shot', title: chat === true ? CHAT : chat } : null });
const morning = (now) => { const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return iso(d.getTime()); };
const WAITING = (now) => [later('s1', 'Run the tests again and tell me what fails', { type: 'turn-end' }), later('s2', 'Write what changed today in the notes', { type: 'time', at: morning(now) }), later('s3', 'Draw the crafts lanes', { type: 'limit-reset' }), later('s4', 'Ask about the music square', { type: 'time', at: iso(Date.parse(morning(now)) + 3 * DAY) }), later('s5', 'Check the tide times', { type: 'time', at: iso(Date.parse(morning(now)) + 4 * DAY) }, 'Tide table')];
const schedule = (n, on = true) => ({ '/api/chat-schedule': (d, now) => ({ ...d, ok: true, items: WAITING(now).slice(0, n), limitWarmup: on }) });
const without = (...caps) => ({ '/api/handshake': (d) => ({ ...d, server: { ...d.server, capabilities: d.server.capabilities.filter((c) => !caps.includes(c)) } }) });
const grants = (...list) => ({ method: 'GET', path: /^\/api\/secrets\/chat$/, answer: (b, now, { session, url }) => { const g = list.map(([name, ms], i) => ({ secretId: `shot-${i}`, name, expiresAt: ms ? iso(now + ms) : null, untilChatEnds: !ms, grantedAt: iso(now - 5 * MIN) })); return { body: url.searchParams.get('sessionId') ? { ok: true, sessionId: url.searchParams.get('sessionId'), grants: g } : { ok: true, chats: { [session.pics]: g } } }; } });
const VAULT = { '/api/secrets': (d) => ({ ...d, ok: true, secrets: [['MAP_TILES_KEY', 'pin'], ['MARKET_API_TOKEN', 'pin'], ['PRINTER_LOGIN', 'passphrase']].map(([name, lock], i) => ({ id: `shot-${i}`, name, lock, needsUpgrade: false, createdAt: iso(Date.UTC(2026, 10, 2)) })) }) };
const REC = [{ type: 'interim', text: 'put the lane map beside the list and light the stalls' }];
const only = (...show) => scene({ show });
const HEAD = { icon: { name: 'lightbulb', color: 'violet' }, titleBy: 'person' };

export const scenes = {
  'chat': scene(),
  'chat-rows': scene({ messages: C.rows, snap: { context: context(126400) } }),
  'chat-stream': scene({ state: 'working', messages: (now) => C.more(now, C.short(now), C.me('Now put the map beside the list.', { ago: 44 * SEC }), C.thinks('The list is 360 wide on a phone, so beside means below there. On a desktop the map takes the wider half.', { id: 'shot-live', streaming: true, ago: 30 * SEC })) }),
  'chat-writing': scene({ state: 'working', messages: (now) => C.more(now, C.short(now), C.me('Now put the map beside the list.', { ago: 44 * SEC }), C.thinks('', { tokens: 640 }), C.says('The map goes beside the list from 720 up, and below it on a phone. I will start with', { id: 'shot-live', streaming: true })) }),
  'chat-edits': scene({ messages: C.edits }), 'chat-long': scene({ messages: C.longWrite }),
  'chat-groups': scene({ state: 'working', messages: C.groups }),
  'chat-failed': scene({ messages: C.failedTurn }), 'chat-ended': scene({ snap: { status: 'exited', exitCode: 1 }, row: { status: 'exited' } }),
  'chat-days': scene({ messages: C.twoDays }),
  'perm-waiting': card(C.permission({ id: 'shot-perm' })), 'perm-once': card(C.permission({ id: 'shot-perm', suppressAlwaysAllow: true, decisionReason: 'The command deletes a folder' })),
  'perm-sent': card(C.permission({ id: 'shot-perm', escalated: true, routedTo: 'manager' }), 'working', { snap: { waitingOn: null } }), 'perm-owner': card(C.permission({ id: 'shot-perm', escalated: true, approvalId: 'a11ce00000000009' }), 'working', { snap: { waitingOn: null } }),
  'perm-answered': card([C.permission({ status: 'allowed' }), C.permission({ status: 'allowed', always: true, answeredBy: 'cru' }), C.permission({ status: 'denied' }), C.permission({ status: 'unanswered', title: 'Claude wants to delete the build folder' }), C.says('The page is built afresh.')], 'idle'),
  'pc-running': card(C.pcJob(), 'working'),
  'pc-away': card(C.pcJob({ offline: true }), 'working'),
  'pc-failed': card([C.pcJob({ running: false, state: 'failed', exitCode: 2, durationMs: 131 * SEC, tail: 'lane 4   11 stalls\nlane 5   9 stalls\nError: lane 6 has a stall with no hours: "Shell lamps"\n    at build (build.mjs:31:11)' }), C.pcJob({ running: false, state: 'done', exitCode: 0, durationMs: 152 * SEC, artifacts: { count: 3, bytes: 4.6e6, path: 'dist-studio' }, tail: 'lane 6   10 stalls\nlane 7   8 stalls\n\nbuilt in 2.4 s' })], 'idle'),
  'factory-ask': card(C.factoryResult({ id: 'shot-fr' }), 'idle'), 'factory-merged': card(C.factoryResult({ state: 'merged', commit: '9c2e417ab0', followUps: [] }), 'idle'),
  'q-one': card(C.question(false, { id: 'shot-q' })), 'q-several': card(C.question(true, { id: 'shot-q' })), 'q-outlived': card(C.question(false, { id: 'shot-q', status: 'unanswered' }), 'idle'),
  'q-answered': card([C.question(true, { status: 'allowed', answeredInput: { answers: { [C.QUESTIONS[0].question]: 'Beside the list', [C.QUESTIONS[1].question]: 'Food, Crafts', [C.QUESTIONS[2].question]: 'A lantern' }, annotations: { [C.QUESTIONS[0].question]: { notes: 'below it on a phone' } } } }), C.says('Beside the list, and below it on a phone.')], 'idle'),
  'hp-access': card(C.homepool('access', { id: 'shot-hp' }), 'working'), 'hp-browser': card(C.homepool('browser', { id: 'shot-hp' }), 'working'),
  'hp-answered': card((() => { const key = { networks: ['home'], expiresAt: 0 }; return [C.homepool('access', { status: 'approved', decided: { by: 'chat', key } }), C.homepool('browser', { requestId: 'hp-2', status: 'approved', decided: { by: 'approvals' } }), C.homepool('access', { requestId: 'hp-3', status: 'refused', decided: { by: 'settings' } })]; })(), 'idle'),
  'plan': scene({ state: 'needs-input', snap: { permissionMode: 'plan', plan: { text: C.PLAN, filePath: '', at: 0, status: 'proposed' } }, messages: (now) => C.more(now, C.short(now), C.me('Plan the lane map first.', { ago: 80 * SEC }), C.step('ExitPlanMode', { plan: C.PLAN }, null)) }),
  'band': scene({ snap: (now) => ({ goal: { condition: 'The page is right at 01:00, and every test passes', verdicts: 2, lastVerdict: '', looping: true, startedAt: now - 20 * MIN }, recap: { text: 'The late stalls show after midnight and the tests pass. The lane map is planned but not started.', at: now - 3 * MIN, why: 'away' }, suggestion: { text: 'Draw the lane map beside the list', uuid: 'shot-s' } }) }),
  'goal-stopped': scene({ snap: (now) => ({ goal: { condition: 'The page is right at 01:00, and every test passes', verdicts: 3, lastVerdict: '', looping: false, startedAt: now - 40 * MIN } }) }),
  'wait-more': card([C.permission({ id: 'shot-perm' }), C.homepool('access', { id: 'shot-hp' })]),
  'wait-task': scene({ state: 'waiting', snap: { waiting: new Map([['t1', { description: 'the dev server to answer on 4310' }]]) } }),
  'wait-limit': scene({ snap: (now) => ({ limitResetsAt: now + 83 * MIN }) }),
  'head': scene({ messages: C.agentLog, row: HEAD, snap: (now) => ({ agents: C.agents(now), plan: { text: C.PLAN, filePath: '', at: now, status: 'executing' } }), calls: [grants(['MAP_TILES_KEY', 47 * MIN], ['MARKET_API_TOKEN', 0])], other: VAULT }),
  'secrets-none': scene({ calls: [grants()], other: VAULT }),
  'aside-asking': scene({ state: 'working', calls: [chatCall('aside', NEVER)] }),
  'aside-answered': scene({ state: 'working', calls: [chatCall('aside', () => ({ body: { ok: true, answer: 'Two of the eleven stalls close after midnight:\n\n- **Late noodles**, at 02:00\n- **Tea and dates**, at 00:30\n\nThe rule is in `src/stalls.js`.' } }))] }),
  'working': scene({ state: 'working', messages: (now) => C.more(now, C.short(now), C.me('Now put the map beside the list.', { ago: 44 * SEC }), C.step('Bash', { command: 'npm run build', description: 'Build the page' }, null, { ago: 21 * SEC })) }),
  'queued': scene({ state: 'working', snap: { pendingInjections: [{ text: 'And keep the lanes in the same order as the list.', uuid: 'shot-u', state: 'queued' }] } }),
  'sent': scene({ state: 'working', snap: { pendingInjections: [{ text: 'And keep the lanes in the same order as the list.', uuid: 'shot-u', state: 'started' }] } }),
  'held': scene({ state: 'working', calls: [chatCall('send', (b) => ({ body: { ok: true, command: 'autocompact', from: 'turn-end', text: String(b.text || ''), autocompact: 600 * K } }))] }),
  'compacting': scene({ state: 'working', snap: { context: context(351300) }, messages: (now) => C.more(now, C.short(now), C.me('/compact', { ago: 42 * SEC })) }),
  'near-full': scene({ snap: { context: context(351300) } }),
  'no-bypass': scene({ snap: { bypass: { ok: false, why: 'This chat was started without it. Start a new chat to use it.' } } }),
  'later': scene({ other: schedule(0) }), 'later-off': scene({ other: schedule(0, false) }), 'scheduled': scene({ state: 'working', other: schedule(5) }),
  'upload-failed': scene({ calls: [post(/^\/api\/attachments\/upload$/, () => ({ status: 507, body: { ok: false, error: 'There is no room left on the server’s disk' } }))] }),
  'upload-going': scene({ calls: [post(/^\/api\/attachments\/upload$/, NEVER)] }),
  'recorder': scene({ voice: REC }), 'recorder-silent': scene({ voice: [] }),
  'launch-places': { ...only(), calls: [workers(PLACES)] }, 'launch-here': { ...only(), calls: [workers(NO_PLACES)] },
  'chooser-failed': { ...only(), calls: [workers(NO_PLACES), { method: 'GET', path: /^\/api\/ui-sessions\/resumable$/, answer: () => ({ status: 500, body: { ok: false, error: 'the transcripts’ folder cannot be read' } }) }] },
  'pull-look': onPc({ 'chat-pull-status': pull('idle', { id: '' }), 'chat-pull-preview': () => PREVIEW }), 'pull-asking': onPc({ 'chat-pull-status': pull('idle', { id: '' }), 'chat-pull-preview': () => 'never' }),
  'pull-going': onPc({ 'chat-pull-status': pull('running') }, true), 'pull-nothing': onPc({ 'chat-pull-status': pull('idle', { id: '' }), 'chat-pull-preview': () => ({ ok: true, preview: { ...PREVIEW.preview, rows: [], commits: null, nothing: true } }) }),
  'pull-done': onPc({ 'chat-pull-status': pull('running') }, true),
  'pull-failed': onPc({ 'chat-pull-status': pull('idle', { id: '' }), 'chat-pull-preview': () => ({ ok: false, offline: true, error: 'Studio PC is offline.' }) }),
  'parked-short': only('Stall list'), 'parked-long': only('Lantern festival map'), 'parked-shell': only('Build log'), 'parked-both': only('Stall list', 'Lantern festival map', 'Build log'),
  'parked-refused': { ...only('Stall list'), calls: [post(/^\/api\/panes\/\w+\/resume$/, () => ({ body: { ok: false, error: 'Studio PC is not connected, so this chat cannot be resumed there' } }))] },
  'parked-resuming': { ...only('Lantern festival map'), calls: [post(/^\/api\/panes\/\w+\/resume$/, NEVER)] },
  'settings-chats': scene({ other: { '/api/claude-autocompact': () => ({ ok: true, env: null, sizes: [200, 300, 400, 600, 800, 1000].map((n) => n * K), models: MODELS.map((m) => ({ id: m.id, full: m.full, name: m.name, window: m.window, value: m.id === 'opus' ? 400 * K : 'auto', from: m.id === 'opus' ? 'model' : 'default' })) }) } }),
  'old-server': scene({ other: without('chat-effort', 'chat-ultracode', 'chat-autocompact', 'chat-autocompact-live', 'chat-defaults', 'chat-aside', 'chat-icons') }),
};

// ─── How each is reached ───
const PICS = 'live:$pics', at = (sel) => `.term-cell[data-cellkey="${PICS}"] ${sel}`;
const ends = (sel) => async (p) => { await p.wait(at('.cc-log')); await p.eval(`(() => { const l = document.querySelector('.cc-log'); l.scrollTop = ${sel === 'top' ? 0 : 'l.scrollHeight'}; })()`); };
const show = (id) => async (p) => { await p.eval(`document.querySelector('.cc-log [data-id="${id}"]').scrollIntoView({ block: 'center' })`); };
const open = (id, sel = '.cc-trow') => async (p) => { await p.click(at(`[data-id="${id}"] ${sel}`)); await show(id)(p); };
const press = (...sels) => async (p) => { for (const s of sels) { await p.click(/^\./.test(s) && !/^\.(ds-menu|ds-pop|ds-sheet|ds-dlg|shl-|cc-pcp|term-launch|parked)/.test(s) ? at(s) : s); await p.quiet(150); } };
const write = (text, ...then) => async (p) => { await p.click(at('.cc-input')); await p.type(text); for (const f of then) await f(p); };
const enter = (p) => p.key('Enter');
const item = (n) => `.ds-menu.is-open [data-i="${n}"]`;
const more = '.ds-ph__fold', menuRow = (act) => `.ds-menu.is-open [data-act="${act}"], .ds-menu.is-open [data-action="${act}"]`;
const chain = (...fns) => async (p) => { for (const f of fns) await f(p); };
const S = (scn, o) => ({ project: PROJECT, layout: PICS, scene: scn, ...o });
const px = (key, n) => wide(key, n, null), low = (key, n) => col([key, n], [null, 804 - n]);
// A browser's own: an upload's progress as the page is told it, and a microphone where there is none.
const UPLOADS = `(() => { const at = [0.62, 0.18]; XMLHttpRequest.prototype.send = function () { const f = at.shift(), u = this.upload; setTimeout(() => { const e = new ProgressEvent('progress', { lengthComputable: true, loaded: 1e6 * f, total: 1e6 }); u.dispatchEvent(e); }, 50); }; })()`;
const MIC = `navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream`;
// Pressed by script: on a busy machine a real press can last past 350 ms, which is push to talk.
const talk = (until) => async (p) => { await p.eval(MIC); await p.eval(`document.querySelector(${JSON.stringify(at('.cc-mic').replace('$pics', p.session.pics))}).click()`); await p.wait(at('.is-rec')); if (until) await p.wait(at(until)); await p.quiet(1500); };
const put = (name) => (p) => p.file(at('input[type="file"]').replace('$pics', p.session.pics), name, Buffer.from('invented'));

export const states = [
  // 1
  ['chat', null, S('chat', { small: true })],
  ['chat-rows', ends(), S('chat-rows', { small: true })], ['chat-rows-top', ends('top'), S('chat-rows', { small: true })],
  ['chat-thinking-live', null, S('chat-stream')], ['chat-writing', null, S('chat-writing')],
  // 2
  ['chat-edit-open', open('shot-edit'), S('chat-edits')], ['chat-write-open', open('shot-write'), S('chat-edits')],
  ['chat-write-long', chain(open('shot-long'), ends()), S('chat-long')],
  // 3
  ['chat-groups', null, S('chat-groups')], ['chat-group-open', chain(press('[data-id="shot-g2"] button'), show('shot-g2')), S('chat-groups')], ['chat-step-failed-open', open('shot-failed'), S('chat-groups')],
  // 4, 5
  ['chat-failed-turn', null, S('chat-failed')], ['chat-ended', null, S('chat-ended')], ['chat-days', ends('top'), S('chat-days')],
  // 6
  ...['waiting', 'once', 'sent', 'owner', 'answered'].map((n) => [`perm-${n}`, null, S(`perm-${n}`)]),
  // 7, 8
  ...['running', 'away', 'failed'].map((n) => [`pc-${n}`, null, S(`pc-${n}`)]),
  ['factory-ask', chain(press('[data-id="shot-fr"] summary'), ends()), S('factory-ask')], ['factory-merged', null, S('factory-merged')],
  // 9
  ['question-one', null, S('q-one')], ['question-note', chain(press('[data-id="shot-q"] .cc-q__nb'), (p) => p.type('below it on a phone')), S('q-several')], ['question-several', press('[data-id="shot-q"] .cc-q__pick'), S('q-several')],
  ['question-outlived', null, S('q-outlived')], ['question-answered', null, S('q-answered')],
  // 10
  ['homepool-access', null, S('hp-access')], ['homepool-browser', null, S('hp-browser')], ['homepool-answered', null, S('hp-answered')],
  // 11, 12, 13
  ['plan-panel', press('.term-plan-tag'), S('plan')], ['chat-band', null, S('band')], ['chat-goal-stopped', null, S('goal-stopped')],
  ['wait-more', null, S('wait-more')], ['wait-task', null, S('wait-task')], ['wait-limit', null, S('wait-limit')],
  // 14
  ['head-full', null, S('head')], ['head-496', null, S('head', { layout: px(PICS, 480) })], ['head-439', null, S('head', { layout: px(PICS, 425) })],
  // 15
  ['chat-more', press(more), S('head', { small: true })],
  // 16
  ['agents-list', press('.shl-ph-ag[data-kind="agent"]'), S('head')], ['commands-list', press('.shl-ph-ag[data-kind="task"]'), S('head')], ['agent-transcript', press('.shl-ph-ag[data-kind="agent"]', '.ds-pop.is-open .cc-agrow__open'), S('head')],
  // 17
  ['icon-picker', press(more, menuRow('chat-icon')), S('head')], ['icon-none', chain(press(more, menuRow('chat-icon')), (p) => p.wait('.ds-pop.is-open input'), press('.ds-pop.is-open input'), (p) => p.type('zebra')), S('head')],
  // 18
  ['aside-asking', chain(press(more, menuRow('chat-aside'), '.shl-ask textarea'), (p) => p.type('Which stalls close after midnight?'), (p) => p.key('Enter', { ctrl: true })), S('aside-asking')],
  ['aside-answered', chain(press(more, menuRow('chat-aside'), '.shl-ask textarea'), (p) => p.type('Which stalls close after midnight?'), (p) => p.key('Enter', { ctrl: true }), (p) => p.wait('.shl-ask__a')), S('aside-answered')],
  ['aside-in-chat', write('/btw Which stalls close after midnight?', enter, (p) => p.quiet(600)), S('aside-answered')],
  // 19
  ['composer-typed', write('Put the lane map beside the list, and below it on a phone.\nLight the stalls that are open.'), S('chat')], ['composer-slash', write('/b'), S('chat')],
  ['composer-working', null, S('working')], ['composer-stop', press('.cc-stop'), S('working')], ['composer-queued', null, S('queued')], ['composer-sent', null, S('sent')],
  ['composer-held', write('/autocompact 600k', enter, (p) => p.quiet(700)), S('held')],
  ['composer-502', null, S('working', { layout: px(PICS, 486) })], ['composer-326', null, S('working', { layout: px(PICS, 312), small: true })],
  ['chat-compacting', null, S('compacting')], ['chat-near-full', null, S('near-full')],
  // 20, 21
  ['mode-menu', press('.cc-mode'), S('chat')], ['mode-no-bypass', press('.cc-mode'), S('no-bypass')],
  ['model-menu', press('.cc-model'), S('chat')], ['model-effort', press('.cc-model', item(4)), S('chat')], ['model-compact', press('.cc-model', item(6)), S('chat')], ['model-working', press('.cc-model'), S('working')],
  // 22
  ['later-menu', write('Write what changed today in the notes', press('.cc-later')), S('later')], ['later-empty', press('.cc-later'), S('later')], ['later-no-warmer', write('Draw the crafts lanes', press('.cc-later')), S('later-off')],
  ['later-pick', write('Write what changed today in the notes', press('.cc-later', item(3)), (p) => p.wait('.ds-dlg.is-open'), press('.ds-dlg.is-open .ds-field--select'), (p) => p.wait('.ds-pop--when')), S('later')],
  ['scheduled-rows', null, S('scheduled')], ['scheduled-list', press('.cc-srow__more'), S('scheduled')],
  // 23
  ['uploads', chain((p) => p.eval(UPLOADS), put('lanes of the market, drawn by hand.pdf'), (p) => p.quiet(200), put('stalls.csv'), (p) => p.quiet(300)), S('upload-going')], ['upload-alert', chain(put('lanes.pdf'), (p) => p.wait(at('.ds-alert__act').replace('$pics', p.session.pics))), S('upload-failed')],
  // 24
  ['recorder', talk('.ds-rec__words:not(.is-idle)'), S('recorder')], ['recorder-silent', talk(''), S('recorder-silent')],
  // 25
  ['secrets', press('.chat-secrets-btn'), S('head')], ['secrets-none', press('.chat-secrets-btn'), S('secrets-none')], ['secrets-form', press('.chat-secrets-btn', '.ds-pop.is-open .cc-sec-add', '.ds-pop.is-open .cc-sec-pick .ds-switch'), S('secrets-none')],
  // 26
  ['launcher-here', null, S('launch-here', { layout: 'launch', small: true })], ['launcher-places', (p) => p.wait('.tl-place'), S('launch-places', { layout: 'launch', small: true })], ['launcher-on-pc', press('.term-launch .tl-place[data-where="worker:studio"]'), S('launch-places', { layout: 'launch' })],
  // 27
  ['terminal', null, { layout: row('chat', 'term'), small: true }], ['terminal-typed', chain((p) => p.click('.term-cell[data-cellkey="live:$term"] .shl-tin__text'), (p) => p.type('ls -la src')), { layout: row('chat', 'term') }],
  // 28
  ['pull-asking', press('[data-action="chat-pc-pull"]'), S('pull-asking')], ['pull-look', chain(press('[data-action="chat-pc-pull"]'), (p) => p.wait('.cc-pcp__list')), S('pull-look')], ['pull-nothing', press('[data-action="chat-pc-pull"]'), S('pull-nothing')],
  ['pull-going', press('[data-action="chat-pc-pull"]'), S('pull-going')], ['pull-failed', press('[data-action="chat-pc-pull"]'), S('pull-failed')],
  ['pull-done', chain(press('[data-action="chat-pc-pull"]'), (p) => p.wait('.cc-pcp__prog'), async (p) => p.eval(`CrundiPcPull.handleEvent(${JSON.stringify({ id: p.session.pics, pull: pull('done', { result: { ok: true, text: '3 commits and 19 files came back, on branch crundi/night-market.', leftText: 'Left on Studio PC: 1,199 files, 34 MB.', destination: DEST } })(Date.now()).pull })})`)), S('pull-done')],
  // 29, 30
  ['parked-short', null, S('parked-short', { layout: 'live:$parkedShort', small: true })], ['parked-long', null, S('parked-long', { layout: 'live:$parkedLong', small: true })],
  ['parked-refused', chain(press('.parked-cell .ds-pk [data-mode="resume"], .parked-cell .ds-pk .ds-btn--primary'), (p) => p.quiet(400)), S('parked-refused', { layout: 'live:$parkedShort', small: true })], ['parked-resuming', press('.parked-cell .ds-pk .ds-btn--primary'), S('parked-resuming', { layout: 'live:$parkedLong' })],
  // The card goes by the body's height, under 330 and under 210.
  ['parked-330', null, S('parked-long', { layout: low('live:$parkedLong', 320) })], ['parked-210', null, S('parked-long', { layout: low('live:$parkedLong', 236) })], ['parked-narrow', null, S('parked-long', { layout: px('live:$parkedLong', 316) })],
  ['parked-terminal', null, S('parked-shell', { layout: 'live:$parkedShell', small: true })],
  ['parked-peek', press('.parked-cell .ds-pk__peek'), S('parked-long', { layout: 'live:$parkedLong' })],
  // 31
  ['chooser', press('.term-launch .btn-chat'), S('launch-here', { layout: 'launch' })], ['chooser-long', press('.term-launch .btn-chat', '#shl-cr [data-sid="$sessionLong"]'), S('launch-here', { layout: 'launch' })], ['chooser-failed', press('.term-launch .btn-chat'), S('chooser-failed', { layout: 'launch' })],
  // 32
  ['settings-chats', async (p) => { await p.eval(`document.querySelector('.tab-btn[data-tab="settings"]').click()`); await p.quiet(900); await p.click('#settings-panel [data-st-page="chats"]'); await p.quiet(900); await p.eval(`document.querySelectorAll('#settings-panel, #settings-panel *').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; })`); await p.quiet(300); }, S('settings-chats')],
  // 33
  ['old-model-menu', press('.cc-model'), S('old-server')], ['old-mode-menu', press('.cc-mode'), S('old-server')], ['old-chat-more', press(more), S('old-server')],
];
