// What is said to Cru and by her in delivery 3's pictures (shots-states-3.mjs
// puts it in their scenes), and what her server answers there: invented words
// about an invented ferry company, in the shapes of src/webapp.js. No turn, no
// speech and no microphone ever reaches the server, so none of it can cost
// anything: every POST of hers is answered by the front (CALLS), and what is
// heard is the scene's `voice`.
export const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** A local time of a day before `now`: at(now, 1, 16, 20) is yesterday, 16:20. */
const at = (now, daysAgo, h, m) => { const d = new Date(now); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d.getTime(); };
const post = (path, answer) => ({ method: 'POST', path, answer });

export const SETTINGS = (d) => ({ ...d, ok: true, brain: 'claude-code', deepgramKeySet: true, anthropicKeySet: false, adminMode: false, deepgramLimitReached: false, deepgramLimitUsd: 200, spend: { ...d.spend, deepgramUsd: 4.18, claudeUsd: 0 }, ttsVoice: 'aura-2-thalia-en', volume: 100, pauseMs: 2000 });
export const ASKED = 'When does the last boat leave for Pearl Island?';
export const ANSWER = { ok: true, speak: 'The last boat leaves at half past six. It is the Heron, and eighty seats are still free.', show: 'After it, tomorrow:\n\n- **06:30** Heron, 118 of 120 sold\n- **09:10** Heron, 64 of 120 sold\n- **14:20** Heron, 12 of 120 sold' };
export const LONG = 'The wind is thirty one knots at the pier and falling. The harbour closes the pier to small boats at thirty five, so the Sandpiper stays in until four. I have told the desk, moved the eleven o\'clock to the board as cancelled, and written to the six people who had booked it. The Heron and the Kingfisher sail as planned.';
/** What she says unasked, of a chat that has finished. */
export const NEWS = 'The chat about the winter timetable has finished. It wants you to pick a first day.';
const STEPS = [{ tool: 'read_file', what: 'Read today\'s sailings', ok: true, ms: 420, result: 'Eight sailings, three boats' }, { tool: 'kanban_add_task', what: 'Add "Call the pier master" to the board', ok: true, ms: 1240, result: 'Added to Backlog' }, { tool: 'web_fetch', what: 'Read the wind at the pier', ok: false, ms: 5100, result: 'The station did not answer in 5 seconds' }];
/** The same, as they come while the turn runs: the third not done yet. */
export const LIVE = [...STEPS.slice(0, 2).flatMap(({ tool, what, ms }, i) => [{ i, tool, what }, { i, ok: true, ms }]), { i: 2, tool: STEPS[2].tool, what: STEPS[2].what }];

/** Two days of talk: a report, a turn with workings, a picture, a card. `n`: only the last ones. */
export const history = (shown) => (d, now) => ({ ok: true, more: false, turns: [
  { at: at(now, 1, 16, 20), said: 'Is the Sandpiper back?', speak: 'Yes. She came in at ten past four, and is on berth three.', show: '' },
  { at: at(now, 1, 18, 2), said: '', speak: NEWS, show: '', report: true },
  { at: at(now, 0, 0, 5), said: 'Show me how full the boats are.', speak: 'Here they are. The half past six was the fullest.', show: '', media: [{ kind: 'image', name: shown, filename: 'how-full.png', size: 24000, w: 640, h: 360, caption: 'Seats taken, by sailing' }] },
  { at: at(now, 0, 0, 9), said: 'Which ones still have room?', speak: 'Three of them.', show: '', workings: STEPS, media: [{ kind: 'card', title: 'Seats left', blocks: [{ type: 'table', headers: ['Leaves', 'To', 'Left'], rows: [['14:20', 'Pearl Island', '34'], ['16:05', 'Long Reef', '38'], ['18:30', 'Pearl Island', '80']] }, { type: 'chips', items: [{ text: 'Heron', tone: 'ok' }, { text: 'Sandpiper: wind', tone: 'warn' }] }] }] },
] });
export const DETAILS = (d, now) => ({ ok: true, more: false, turns: [{ at: at(now, 0, 0, 4), said: ASKED, speak: ANSWER.speak, show: ANSWER.show, workings: STEPS }] });
export const NONE = () => ({ ok: true, more: false, turns: [] });

/** Her live screen: blocks in Crundi's own style. */
export const SCREEN = { title: 'This afternoon', rev: 1, at: 0, kid: false, blocks: [
  { type: 'heading', text: 'Before the 14:20' }, { type: 'checklist', items: [{ text: 'Ramp down', done: true }, { text: 'Cars on, lane 1 first', done: true }, { text: 'Lashings checked', done: false }] },
  { type: 'progress', label: 'Aboard', value: 72 }, { type: 'table', headers: ['Leaves', 'To', 'Boat'], rows: [['14:20', 'Pearl Island', 'Heron'], ['16:05', 'Long Reef', 'Sandpiper'], ['18:30', 'Pearl Island', 'Heron']] },
  { type: 'chips', items: [{ text: 'Wind 31 kn', tone: 'warn' }, { text: 'Tide high at 15:10', tone: 'info' }, { text: 'Pump 2 stopped', tone: 'bad' }] }, { type: 'text', text: 'The Sandpiper waits for the wind.' }] };
/** A game as a page of its own (screen.js `doc`): still, so that it is the same in both pictures. */
const shape = (inner, name) => `<button aria-label="${name}"><svg viewBox="0 0 100 100" width="150" height="150">${inner}</svg></button>`;
export const GAME = { title: 'Find the star', rev: 1, at: 0, kid: true, blocks: [], doc: `<!doctype html><meta charset="utf-8"><title>Find the star</title><style>html,body{height:100%;margin:0}body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:36px;background:#fdf6e3;font:700 40px/1.2 system-ui,sans-serif;color:#22304a}div{display:flex;gap:28px}button{border:0;border-radius:28px;background:#fff;padding:22px;box-shadow:0 4px 0 #e6dcc0}</style><p style="margin:0">Where is the star?</p><div>${shape('<circle cx="50" cy="50" r="40" fill="#e4572e"/>', 'Circle')}${shape('<path d="M50 8 62 38 94 40 69 60 78 92 50 74 22 92 31 60 6 40 38 38Z" fill="#f3a712"/>', 'Star')}${shape('<rect x="14" y="14" width="72" height="72" rx="8" fill="#2e86ab"/>', 'Square')}</div>` };
/** Kid mode, on for twelve minutes; and the PC lock. */
export const kid = (more) => (d, now) => ({ ...d, ok: true, on: true, since: now - 12 * MIN - 20_000, extraMinutes: 15, playing: 'Find the star', paused: false, asks: [], pinSet: true, ...more });
export const lock = (mode) => (d) => ({ ...d, ok: true, on: true, mode, pinSet: true });

/** What a client of hers POSTs. `turn` and `speak`: 'never', or an answer; what is not named is taken and nothing done. */
export const calls = ({ turn = 'never', kidExit = { status: 403, body: { ok: false, error: 'That is not the PIN' } }, unlock = kidExit } = {}) => [
  post(/^\/api\/voice\/turn$/, () => (turn === 'never' ? turn : { status: turn.status || 200, body: turn.body || turn })),
  // A reply is being said for as long as its sound has not come; the short lines kept ready for a child are refused (never answered, they would take every connection a browser has).
  post(/^\/api\/voice\/speak$/, (b) => ([turn.speak, NEWS].includes(b.text) ? 'never' : { status: 503, body: { ok: false, error: 'no voice in a picture' } })), post(/^\/api\/voice\/compact$/, () => 'never'),
  post(/^\/api\/voice\/attach$/, (b) => ({ body: { ok: true, id: 'shot-' + String(b.name || '').length, name: b.name, kind: /png|jpe?g/i.test(b.name) ? 'image' : 'file' } })),
  post(/^\/api\/voice\/kid\/exit$/, () => kidExit), post(/^\/api\/lock\/unlock$/, () => unlock),
  post(/^\/api\/(voice|lock)\//, () => ({ body: { ok: true } })),
];
