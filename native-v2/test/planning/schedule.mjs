import { createHmac } from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Schedules and webhooks (run by test/planning.mjs), ported from
// native-gpui/test/planning/schedule.mjs: the list, a schedule's page over it
// (`dialog` in the driver's state), its saves, and that nothing moves at rest.

let T;
const S = (p) => p.planningArea?.schedule;
const D = (p) => S(p)?.dialog;
const err = (p, field) => D(p)?.errors?.[field] || '';
// A select's row by its words: with the other screens' tests run first, the
// board has their tasks too.
const nth = async (of, words) => String(of(D(await T.props())).options.indexOf(words));
const DLG = (p) => p.dialog ?? S(p)?.ask;
const answer = (ok) => T.ui('dialog-answer', ok ? 'true' : 'false');
const item = (p, name) => S(p)?.items?.find((x) => x.name === name);
const spost = (body) => T.api.http('POST', '/api/schedules', body);
// A call to a webhook from outside: no session, only the key or the signature.
const hook = async (url, body, headers = {}) => {
  const raw = JSON.stringify(body);
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: raw });
  let json = null; try { json = JSON.parse(await r.text()); } catch { /* not JSON */ }
  return { status: r.status, body: json };
};
const sign = (secret, raw) => createHmac('sha256', secret).update(raw, 'utf8').digest('hex');

export async function run(T_, t) {
  T = T_;
  // Seed: a kanban task with a subtask (for a kanban condition) and a service.
  const kt = await T.api.http('POST', '/api/kanban', { project: 'demo', action: 'addTask', title: 'Ship it', status: 'todo' });
  const taskId = kt.body?.task?.id || kt.body?.id;
  if (taskId) await T.api.http('POST', '/api/kanban', { project: 'demo', action: 'addTodo', taskId, text: 'Tests pass' });
  await T.api.http('POST', '/api/services', { name: 'web', command: 'sleep 1000', alias: 'demo' });

  // ── The empty list ──
  await T.ui('tab', 'schedule');
  await T.until('the list loads empty, filtered to the project', (p) => S(p)?.state === 'ok' && S(p).items.length === 0
    && S(p).empty === 'No scheduled tasks for this project' && S(p).hasProject && S(p).filter);
  await sleep(300); await T.snap('planning', 'schedule-empty');

  // ── Add: a page of its own, an Agent run every day, with conditions ──
  await T.act('schedule-act', 'add');
  await T.until('New schedule opens: recurring, every day, Agent', (p) => D(p)?.title === 'New schedule' && D(p).draft.when.mode === 'recurring'
    && D(p).draft.when.days.length === 7 && D(p).draft.when.time === '09:00' && D(p).draft.action.kind === 'agent' && D(p).project.on === 'Demo' && !D(p).dirty);
  await T.act('schedule-save');
  await T.until('each reason under its field', (p) => err(p, 'name') === 'Give the schedule a name' && err(p, 'prompt') === 'The agent needs a prompt' && !D(p).saving);
  await T.act('schedule-type', 'name', 'Morning review');
  await T.until('a change takes its own reason away', (p) => !err(p, 'name') && err(p, 'prompt'));
  await T.act('schedule-type', 'prompt', 'Review the open pull requests');
  await T.act('schedule-pick', 'model', '1');
  await T.act('schedule-seg', 'mode', 'skip');
  await T.act('schedule-day', '0');
  await T.act('schedule-day', '6');
  await T.until('picks and days kept (typed text survives a redraw)', (p) => D(p).model.on === 'opus' && D(p).draft.action.mode === 'skip'
    && D(p).draft.when.days.join() === '1,2,3,4,5' && D(p).name === 'Morning review' && D(p).prompt === 'Review the open pull requests');
  await T.act('schedule-add-cond', 'usage');
  await T.act('schedule-add-cond', 'terminals');
  await T.act('schedule-add-cond', 'kanban');
  await T.until('three condition rows', (p) => D(p).conds.map((c) => c.title).join() === '5h usage,Open terminals,Card'
    && D(p).conds[2].status.options.join() === 'Backlog,To do,In progress,Done' && D(p).conds[2].card.options.includes('Ship it'));
  await T.act('schedule-cond-pick', '0', 'op', '1');
  await T.act('schedule-cond-value', '0', '80');
  await T.act('schedule-cond-pick', '2', 'task', await nth((d) => d.conds[2].card, 'Ship it'));
  await T.until('a task gives its subtasks', (p) => D(p).conds[2].card.on === 'Ship it' && D(p).conds[2].todo.options.join() === 'The whole card,Tests pass');
  await T.act('schedule-cond-pick', '2', 'todo', '1');
  await T.until('a subtask: done or not', (p) => D(p).conds[2].status.options.join() === 'done,not done' && D(p).conds[2].status.on === 'done');
  await sleep(300); await T.snap('planning', 'schedule-dialog-agent');
  await T.act('schedule-remove-cond', '1');
  await T.until('× removes a row', (p) => D(p).conds.map((c) => c.title).join() === '5h usage,Card');
  // Two presses, one after the other: one schedule.
  await Promise.all([T.act('schedule-save'), T.act('schedule-save')]);
  await T.until('saved and closed; the row shows it', (p) => !D(p) && item(p, 'Morning review')?.does.endsWith('Review the open pull requests')
    && /at 09:00, if 5h usage above 80% and /.test(item(p, 'Morning review').when));
  await sleep(500);
  t.check('two presses of Save make one', S(await T.props()).items.length === 1, S(await T.props()).items);

  // ── One-time, a CLI command ──
  await T.act('schedule-act', 'add');
  await T.until('a new page', (p) => D(p)?.title === 'New schedule' && D(p).name === '');
  await T.act('schedule-type', 'name', 'Release build');
  await T.act('schedule-seg', 'whenmode', 'once');
  await T.act('schedule-seg', 'kind', 'command');
  await T.act('schedule-type', 'time', '7:5');
  await T.act('schedule-save');
  await T.until('a date for a one-time run, and a command', (p) => err(p, 'date') === 'Pick a date for the one-time run' && err(p, 'command') === 'Enter a command' && D(p).draft.when.time === '07:05');
  await T.act('schedule-type', 'date', '2099-12-01');
  await T.act('schedule-type', 'command', 'npm run build');
  await T.act('schedule-add-cond', 'usage-week');
  await T.act('schedule-add-cond', 'kanban');
  await T.act('schedule-cond-pick', '1', 'task', await nth((d) => d.conds[1].card, 'Ship it'));
  await T.until('a one-time command with its conditions', (p) => D(p).command === 'npm run build' && D(p).draft.when.date === '2099-12-01'
    && D(p).conds.map((c) => c.title).join() === 'Weekly usage,Card' && D(p).conds[1].status.on === 'Backlog');
  await sleep(300); await T.snap('planning', 'schedule-dialog-conditions');
  await T.act('schedule-save');
  await T.until('saved: once, the time tidied', (p) => !D(p) && item(p, 'Release build')?.when .startsWith('Once, ') && / 2099 at 07:05, if weekly usage below 50% and /.test(item(p, 'Release build').when) && item(p, 'Release build').does.includes('npm run build'));

  // ── Service ──
  await T.act('schedule-act', 'add');
  await T.until('a new page', (p) => D(p)?.new);
  await T.act('schedule-seg', 'kind', 'service');
  await T.until('the project\'s services, and the operations', (p) => D(p).draft.action.kind === 'service' && D(p).service.on === 'web' && D(p).draft.action.op === 'start');
  await T.act('schedule-seg', 'op', 'toggle');
  await T.until('Toggle picked', (p) => D(p).draft.action.op === 'toggle');
  await T.act('schedule-close');
  await T.until('Back asks, for it is not saved', (p) => DLG(p)?.title === 'Leave this page?' && D(p));
  await answer(true);
  await T.until('Leave: the list again', (p) => !D(p) && !DLG(p));

  // ── Opened and closed: nothing changes (no draft is written back, the
  // card's status and the conditions stay as saved) ──
  const saved = async () => JSON.stringify(((await T.api.http('GET', '/api/schedules?project=demo')).body?.schedules || [])
    .map(({ lastRun, nextRun, lastRunAt, nextRunAt, updatedAt, ...x }) => x).sort((a, b) => String(a.id).localeCompare(String(b.id))));
  const before = await saved();
  for (const name of ['Morning review', 'Release build']) {
    await T.act('schedule-act', 'edit', item(await T.props(), name).id);
    await T.until(`${name} opens`, (p) => D(p)?.name === name);
    await sleep(400);
    await T.act('schedule-close');
    await T.until(`${name} closes`, (p) => !D(p) && !DLG(p));
  }
  await sleep(500);
  t.check('opened and closed, the schedules are as they were', (await saved()) === before);

  // ── 4.6 Webhooks: the page's "When called" ──
  await webhooks(t);

  // ── Enable switch, filter, live, edit, delete ──
  const mr = item(await T.props(), 'Morning review');
  await T.act('schedule-act', 'enable', mr.id);
  await T.until('switched off', (p) => item(p, 'Morning review')?.enabled === false);
  await spost({ action: 'add', schedule: { name: 'From elsewhere', project: 'demo', action: { kind: 'command', command: 'date' }, when: { mode: 'recurring', time: '18:00', days: [1] } } });
  await T.until('a schedule made elsewhere arrives live', (p) => / at 18:00$/.test(item(p, 'From elsewhere')?.when || ''));
  await sleep(300); await T.snap('planning', 'schedule-list');
  await T.act('schedule-act', 'filter');
  await T.until('All projects', (p) => S(p).filter === false && S(p).items.length === 5);
  await T.act('schedule-act', 'filter');
  await T.until('This project again', (p) => S(p).filter === true);

  await T.act('schedule-act', 'edit', mr.id);
  await T.until('its page, filled in', (p) => D(p)?.title === 'Morning review' && D(p).name === 'Morning review' && D(p).conds.length === 2 && D(p).model.on === 'opus');
  await T.act('schedule-type', 'name', 'Morning review (edited)');
  await T.act('schedule-save');
  await T.until('updated', (p) => !D(p) && item(p, 'Morning review (edited)'));

  const fe = item(await T.props(), 'From elsewhere');
  await T.act('schedule-act', 'delete', fe.id);
  await T.until('Delete asks', (p) => DLG(p)?.title === 'Delete “From elsewhere”?');
  await answer(true);
  await T.until('deleted', (p) => !item(p, 'From elsewhere') && S(p).items.length === 4);
  await gone(t);
  await place(t);
}

// Deleted elsewhere while its page is open: it says so, and the server's
// reason for refusing the save stands on the page with all that was typed.
async function gone(t) {
  await spost({ action: 'add', schedule: { name: 'Short life', project: 'demo', action: { kind: 'command', command: 'date' }, when: { mode: 'recurring', time: '18:00', days: [1] } } });
  let p = await T.until('it arrives', (p) => item(p, 'Short life'));
  const id = item(p, 'Short life').id;
  await T.act('schedule-act', 'edit', id);
  await T.until('its page', (p) => D(p)?.id === id);
  await T.act('schedule-type', 'command', 'date -u');
  await spost({ action: 'delete', id });
  await T.until('it says that it is gone', (p) => D(p)?.lost && D(p).command === 'date -u');
  await T.act('schedule-save');
  p = await T.until('refused, in the server\'s words', (p) => D(p)?.refused === 'Schedule not found' && !D(p).saving);
  t.check('what was typed is there', D(p).command === 'date -u' && D(p).dirty, D(p));
  await sleep(300); await T.snap('planning', 'schedule-refused');
  await T.act('schedule-close');
  await T.until('leaving asks', (p) => DLG(p)?.title === 'Leave this page?');
  await answer(true);
  await T.until('the list again', (p) => !D(p) && !DLG(p));
}

// A long list keeps its place under an event; and nothing is drawn at rest,
// on the list nor on a page.
async function place(t) {
  for (let i = 0; i < 30; i++) await spost({ action: 'add', schedule: { name: `Row ${i}`, project: 'demo', enabled: false, action: { kind: 'command', command: 'date' }, when: { mode: 'recurring', time: '18:00', days: [1] } } });
  await T.until('thirty more', (p) => S(p).items.length === 34);
  await T.act('schedule-scroll', '400');
  let p = await T.until('scrolled down', (p) => S(p).scroll > 300);
  const at = S(p).scroll;
  await spost({ action: 'add', schedule: { name: 'One more', project: 'demo', enabled: false, action: { kind: 'command', command: 'date' }, when: { mode: 'recurring', time: '18:00', days: [1] } } });
  p = await T.until('one more arrives', (p) => item(p, 'One more'));
  t.check('an event keeps the place', Math.abs(S(p).scroll - at) < 2, { at, now: S(p).scroll });
  await still(t, 'the list');
  await T.act('schedule-act', 'edit', item(p, 'Morning review (edited)').id);
  await T.until('a page', (p) => D(p)?.board === 'here');
  await sleep(500);
  await still(t, 'a page');
  await T.act('schedule-close');
  p = await T.until('back', (p) => !D(p));
  t.check('the list is where it was', Math.abs(S(p).scroll - at) < 2, { at, now: S(p).scroll });
}

/** Three seconds with nothing done: no part of the tab is drawn again. */
async function still(t, what) {
  await sleep(1200);
  const of = async () => { const r = (await T.props()).renders || {}; return JSON.stringify(['schedule', 'schedule-bar', 'schedule-page'].map((k) => r[k])); };
  const a = await of();
  await sleep(3000);
  const b = await of();
  t.check(`nothing is drawn for 3 s on ${what}`, a === b && a !== '[null,null,null]', { a, b });
}

async function webhooks(t) {
  // A background chat called by Grafana: the dialog before the first save.
  await T.act('schedule-act', 'add');
  await T.until('a new page', (p) => D(p)?.new);
  await T.act('schedule-type', 'name', 'Grafana alert');
  await T.act('schedule-seg', 'whenmode', 'webhook');
  await T.until('When called: key in the URL, no URL before saving', (p) => D(p).draft.when.mode === 'webhook' && D(p).draft.webhook.auth === 'key' && D(p).hookUrl === '');
  await T.until('it runs a chat or a service only: a chat', (p) => D(p).draft.action.kind === 'chat');
  await T.act('schedule-seg', 'hookauth', 'signature');
  await T.act('schedule-type', 'ts-header', 'X-Grafana-Alerting-Signature-Timestamp');
  await T.until('signed: the signature and timestamp headers', (p) => D(p).draft.webhook.auth === 'signature' && D(p).sigHeader === 'x-crundi-signature'
    && D(p).tsHeader === 'X-Grafana-Alerting-Signature-Timestamp');
  await T.act('schedule-save');
  await T.until('the chat needs a prompt', (p) => err(p, 'prompt') === 'The chat needs a prompt');
  await T.act('schedule-type', 'prompt', 'Look into this alert: {{payload.message}}');
  await sleep(300); await T.snap('planning', 'schedule-webhook-new');
  await T.act('schedule-save');
  await T.until('a new webhook stays open: its URL and secret', (p) => D(p)?.title === 'Grafana alert' && !D(p).new && /\/api\/schedule-hook\/[0-9a-f]{16}$/.test(D(p).hookUrl)
    && D(p).hookSecret.length > 10 && D(p).notice === 'Saved. Its address is below.');
  await sleep(300); await T.snap('planning', 'schedule-webhook-signed');
  await T.act('schedule-seg', 'session', 'resume');
  await T.until('One ongoing chat: none yet, Save starts it', (p) => D(p).draft.action.session === 'resume' && D(p).sessionId === '');
  await T.act('schedule-close');
  await T.until('it asks', (p) => DLG(p));
  await answer(true);
  await T.until('its row says when it runs', (p) => !D(p) && item(p, 'Grafana alert')?.when === 'When called');

  // A service action, called from here over HTTP (a chat would start Claude).
  await T.act('schedule-act', 'add');
  await T.until('a new page', (p) => D(p)?.new);
  await T.act('schedule-type', 'name', 'Deploy hook');
  await T.act('schedule-seg', 'whenmode', 'webhook');
  await T.act('schedule-seg', 'kind', 'service');
  await T.act('schedule-type', 'idem', '{{payload.id}}');
  await T.act('schedule-save');
  let p = await T.until('saved: the URL carries the key', (p) => /\/api\/schedule-hook\/[0-9a-f]{16}\?key=.+/.test(D(p)?.hookUrl || ''));
  await sleep(300); await T.snap('planning', 'schedule-webhook-key');
  const keyUrl = D(p).hookUrl;
  let r = await hook(keyUrl, { id: 'call-1' });
  t.check('a call with the key starts it', r.status === 200 && r.body?.ok && r.body.started, r);
  r = await hook(keyUrl, { id: 'call-1' });
  t.check('the same idempotency key again is not processed', r.status === 200 && r.body?.duplicate, r);
  r = await hook(keyUrl.replace(/key=.*/, 'key=wrong'), { id: 'call-2' });
  t.check('a wrong key is refused', r.status === 403, r);

  // New key: the old URL stops working, the new one works.
  await T.act('schedule-rotate');
  await T.until('New key asks first', (p) => DLG(p)?.title === 'Make a new key?');
  await answer(true);
  p = await T.until('a new key in the URL', (p) => D(p)?.hookUrl && D(p).hookUrl !== keyUrl);
  r = await hook(keyUrl, { id: 'call-3' });
  t.check('the old key no longer works', r.status === 403, r);
  r = await hook(D(p).hookUrl, { id: 'call-3' });
  t.check('the new key does', r.status === 200 && r.body?.started, r);

  // Signed with a secret: the URL loses its key; the secret signs the body.
  await T.act('schedule-seg', 'hookauth', 'signature');
  p = await T.until('signed: the URL and the secret', (p) => D(p).draft.webhook.auth === 'signature' && !/\?key=/.test(D(p).hookUrl) && D(p).hookSecret.length > 10);
  await T.act('schedule-save');
  await T.until('saved (an edit closes)', (p) => !D(p));
  const url = D(p).hookUrl, secret = D(p).hookSecret;
  const raw = JSON.stringify({ id: 'call-4' });
  r = await hook(url, { id: 'call-4' }, { 'x-crundi-signature': 'sha256=' + sign(secret, raw) });
  t.check('a signed call is accepted', r.status === 200 && r.body?.started, r);
  r = await hook(url, { id: 'call-5' }, { 'x-crundi-signature': 'sha256=' + sign('not-the-secret', JSON.stringify({ id: 'call-5' })) });
  t.check('a bad signature is refused', r.status === 401, r);

  // New secret.
  await T.act('schedule-act', 'edit', item(await T.props(), 'Deploy hook').id);
  await T.until('reopened, signed', (p) => D(p)?.draft.webhook.auth === 'signature' && D(p).hookSecret === secret);
  await T.act('schedule-rotate');
  await T.until('New secret asks first', (p) => DLG(p)?.title === 'Make a new secret?');
  await answer(true);
  p = await T.until('a new secret', (p) => D(p)?.hookSecret && D(p).hookSecret !== secret);
  const raw6 = JSON.stringify({ id: 'call-6' });
  r = await hook(url, { id: 'call-6' }, { 'x-crundi-signature': sign(secret, raw6) });
  t.check('the old secret no longer signs', r.status === 401, r);
  r = await hook(url, { id: 'call-6' }, { 'x-crundi-signature': sign(D(p).hookSecret, raw6) });
  t.check('the new one does', r.status === 200 && r.body?.started, r);
  await T.act('schedule-close');
  await T.act('schedule-reload');
  await T.until('its row shows the last run', (p) => /^Ran \d\d:\d\d$/.test(item(p, 'Deploy hook')?.last || ''));
}
