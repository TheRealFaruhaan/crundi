// operations.mjs's "info" section: the Info tab. run(T, t) with T from
// t.begin('ops') (test/lib.mjs).
//
// Nothing here changes the machine: what can be reclaimed is asked about and
// never cleared, the sandbox is never set up. Where the server has the
// sandbox, someone is invited to a project of this section's own (in the test
// server's folder), their branch is merged over a conflict (it is not) and
// then for good, and they are removed again.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const info = (p) => p.areas.ops.info;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });

/** A real press on what bears these words (the driver's find goes by the
 * words on screen), the page scrolled until it shows: a listener that reads
 * or updates its own view panics on a press (8ae9afae's audit), and the
 * driver's info-act, which runs outside the view, never meets that. */
async function press(T, words) {
  for (const dy of [-240, 240]) {
    for (let i = 0; i < 20; i++) {
      const b = await T.ui('find', words);
      if (b?.ok && b.h > 8) { await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2); await sleep(300); return b; }
      await T.mouse('wheel', 1100, 520, { dy });
      await sleep(80);
    }
  }
  return null;
}

export async function run(T, t) {
  const act = (what, arg = '') => T.act('info-act', what, arg);
  const field = (name, v = '') => T.act('info-field', name, v);
  const fact = (p, k) => info(p).facts.find((f) => f[0] === k);
  const tile = (p, k) => info(p).sys.tiles.find((x) => x.key === k);
  /** 3 s in which the tab draws no more than its figures (one poll each 2 s),
   *  from a moment at rest between two polls (waited for, not a fixed time:
   *  card 9eb48e45726df8d5). */
  const still = async (name) => {
    await T.ui('toasts-clear');
    await T.settle(1000, 15000);
    const mine = (s) => Object.fromEntries(Object.entries(s.renders || {}).filter(([k]) => /^(info|homepool|ops-row)/.test(k)));
    const a = mine(await T.state());
    await sleep(3000);
    // The part with the figures, for each poll; and once "This server", at whose minute its uptime steps on.
    const more = Object.entries(mine(await T.state())).map(([k, n]) => [k, n - (a[k] ?? 0)]).filter(([k, n]) => n > (k === 'info' || k === 'ops-row' ? 4 : 0));
    t.check(`info: ${name}: still for 3 s, only its figures are drawn`, more.length === 0, more);
  };

  await T.ui('tab', 'info');
  await T.until('info: Info is on show and polls the machine', (p) => info(p).shown && info(p).polling);

  // ─── This server (the project "demo" is open) ───
  const p1 = await T.until('info: the project and its rows', (p) => info(p).project?.alias === 'demo' && !!fact(p, 'Project') && !!fact(p, 'Host'));
  if (p1) {
    t.check('info: the project\'s name and path, the path with Copy', fact(p1, 'Project')[1] === 'Demo' && fact(p1, 'Path')[1].endsWith('/proj') && fact(p1, 'Path')[2] === fact(p1, 'Path')[1], info(p1).facts);
    t.check('info: its chats', /^\d+ chats?$|^Not started$/.test(fact(p1, 'Claude')?.[1] || ''), fact(p1, 'Claude'));
    t.check('info: its services', /^\d+ of \d+ running$|^None$/.test(fact(p1, 'Services')?.[1] || ''), fact(p1, 'Services'));
    t.check('info: Host, System, Processor, Crundi', ['Host', 'System', 'Processor', 'Crundi'].every((k) => fact(p1, k)?.[1]), info(p1).facts);
    // The test server runs --dev: no tunnel is configured.
    t.check('info: the tunnel in the web\'s words', ['Connected', 'Connecting', 'Not set up', 'Disconnected'].includes(fact(p1, 'Tunnel')?.[1]), fact(p1, 'Tunnel'));
    t.check('info: how long the machine is up, in the bar', /^Up \d/.test(info(p1).up), info(p1).up);
  }

  // ─── Now, from /api/stats (every 2 s) ───
  const p2 = await T.until('info: the machine\'s figures', (p) => info(p).sys.ready && !!tile(p, 'cpu') && !!tile(p, 'mem') && !!tile(p, 'disk'), 15000);
  if (p2) {
    t.check('info: CPU as a percentage, one bar per core', /%$/.test(tile(p2, 'cpu').value) && tile(p2, 'cpu').cores > 0, tile(p2, 'cpu'));
    t.check('info: the disk with its meter', tile(p2, 'disk').chart[0] >= 0 && tile(p2, 'disk').chart[0] <= 1, tile(p2, 'disk'));
  }
  await T.until('info: the CPU\'s line draws after two samples', (p) => tile(p, 'cpu').chart[0] >= 2, 15000);

  // ─── Reclaim space ───
  await T.until('info: what can be reclaimed loads', (p) => ['data', 'error'].includes(info(p).maint.state), 90000);   // it measures caches on a busy disk: slow under load
  let m = await T.mine();
  if (m.info.maint.state === 'data') {
    t.check('info: how much can go', m.info.maint.total === '' || / can go$/.test(m.info.maint.total), m.info.maint.total);
    const can = m.info.maint.tasks.find((x) => x.enabled), not = m.info.maint.tasks.find((x) => !x.enabled);
    if (not) {
      t.check('info: what cannot go says why', not.under !== '', not);
      await act('maint-run', not.id);
      t.check('info: and asks nothing', !(await T.props()).dialog);
    }
    if (can) {
      // A real press: it asks, naming what goes; Cancel clears nothing.
      const rb = await press(T, 'Clear') || await press(T, 'Remove');
      const p = await T.until('info: a press on a reclaim button asks, the client up', (p) => !T.exited && /^(Clear|Remove) .*\?$/.test(p.dialog?.title || ''));
      if (p) t.check('info: the question is that button\'s', !!rb && p.dialog.form, p.dialog);
      await T.dialog(false);
      await T.until('info: Cancel leaves it', (p) => !p.dialog);
    }
  }

  // ─── Forwards, by what is behind them (nothing is behind this port), and the server's log ───
  await T.until('info: the server log loads', (p) => !info(p).logsLoading);
  await T.until('info: the forwards load', (p) => info(p).forwards.state === 'data');
  await T.act('info-log', 'a warning from the native test', 'warn');
  m = await T.mine();
  t.check('info: a live line stands at the end', /^\d\d:\d\d:\d\d {2}a warning from the native test$/.test(m.info.lastLog), m.info.lastLog);
  const before = m.info.logs;
  await act('forward-add');
  const pf = await T.until('info: Add asks for a forward', (p) => p.areas.ops.services.form?.title === 'Add a forward');
  if (pf) t.check('info: for the open project', pf.areas.ops.services.form.project === 'demo', pf.areas.ops.services.form);
  await T.key('Escape');
  await T.until('info: Escape closes it', (p) => !p.areas.ops.services.form);
  // A real line from the server: adding a forward logs ("[forwards] infolog -> localhost:…"); then it goes again.
  await T.api.http('POST', '/api/forwards', { name: 'infolog', port: 4569, mode: 'path' });
  await T.until('info: the server\'s own lines arrive live (/ws server-log)', (p) => info(p).logs > before, 10000);
  await act('load');
  const row = (p) => info(p).forwards.groups.flatMap((g) => g.rows).find((r) => r.host === 'infolog');
  const pr = await T.until('info: the forward is in the list', (p) => !!row(p));
  if (pr) t.check('info: with its port and how it is reached', /^port 4569 · path/.test(row(pr).sub), row(pr));
  await T.snap('info-tab');
  await act('forward-remove', 'infolog');
  await T.until('info: Remove asks first', (p) => /infolog/.test(p.dialog?.title || '') && p.dialog.danger);
  await T.dialog(true);
  await T.until('info: the forward is gone', (p) => !p.dialog && !row(p));

  // Copy: every line to the clipboard; the same by a real press, on the log's own page.
  await T.act('info-log', 'a warning from the native test', 'warn');   // (Loaded again above: the server's lines alone.)
  await act('copy-logs');
  let pc = await T.props();
  t.check('info: Copy puts the log on the clipboard', /a warning from the native test/.test(pc.clipboard || ''), (pc.clipboard || '').slice(-200));
  await act('log-open');
  await T.until('info: the log on a page of its own', (p) => info(p).full);
  await T.act('info-log', 'one more line');
  await T.snap('info-log');
  const cp = await press(T, 'Copy the log') || await press(T, 'Copy');
  await sleep(300);
  pc = await T.props();
  t.check('info: a press on Copy: the client is still up, with the newest line', !!cp && !T.exited && /one more line/.test(pc.clipboard || ''), [cp, (pc.clipboard || '').slice(-200)]);
  await act('log-back');
  await T.until('info: and back', (p) => !info(p).full);
  await still('the page');

  // ─── Collaborators ───
  await T.until('info: the collaborators load', (p) => ['data', 'error'].includes(info(p).collab.state), 15000);
  // The invite form: the day it ends follows the amount and the unit.
  await act('inv-open');
  await T.until('info: Invite someone', (p) => info(p).sheet?.title === 'Invite someone' && info(p).sheet.waits);
  const lasts = async (n, unit) => { await field('amount', n); await field('unit', unit); return (await T.mine()).info.sheet; };
  const ends = /Ends \w{3} \d{1,2} \w{3}, \d{2}:\d{2}\. You can extend/;
  let s = await lasts('4', 'hours');
  t.check('info: four hours: the day and the clock', ends.test(JSON.stringify(s.lines)), s.lines);
  s = await lasts('0', 'hours');
  t.check('info: zero is said under its field, and no end', !!s.errors.amount && !ends.test(JSON.stringify(s.lines)), s);
  s = await lasts('7', 'days');
  t.check('info: seven days say theirs', ends.test(JSON.stringify(s.lines)) && !s.errors.amount, s);
  await act('inv-project', 'demo');
  t.check('info: a project can be ticked', (await T.mine()).info.sheet.values.projects === 'demo');
  await act('inv-project', 'demo');
  t.check('info: and unticked; with no name nothing can be sent', (await T.mine()).info.sheet.values.projects === '' && (await T.mine()).info.sheet.waits);
  await field('cancel');
  await T.dialog(true);   // ("Leave this page?", when much was typed.)
  await T.until('info: the form is left', (p) => !info(p).modal && !p.dialog);

  if (!(await T.mine()).info.collab.sandboxOk) {
    t.check('info: no sandbox here: it says so and what to do', /sandbox is not set up/.test((await T.mine()).info.collab.sandbox), (await T.mine()).info.collab);
    console.log('      (the invitation and the merge are not tried: this server has no sandbox)');
  } else await invited(T, t, { act, field });

  // Leaving Info stops the polling.
  await T.ui('tab', 'workbench');
  await T.until('info: polling stops when Info is not on show', (p) => !info(p).polling && !info(p).shown, 5000);
}

/** Someone invited to a project of this section's own, their branch merged, and removed. */
async function invited(T, t, { act, field }) {
  const dir = join(T.projDir, '..', 'shared');
  mkdirSync(dir, { recursive: true });
  // A repository with a name to commit by: the server merges in it, and may have none of its own.
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  const file = (at, words) => { writeFileSync(join(at, 'tides.md'), `${words}\n`); git(at, 'add', 'tides.md'); git(at, 'commit', '-qm', words); };
  file(dir, 'The tide');
  await T.api.http('POST', '/api/projects', { alias: 'infoshared', name: 'Shared', path: dir, create: true });
  const person = (p) => info(p).collab.people?.find((x) => x.name === 'Ibrahim');
  const all = async () => (await T.api.http('GET', '/api/collaborators')).body.collaborators;
  let id = '';
  try {
    await act('inv-open');
    await T.until('info: the form again', (p) => !!info(p).sheet && JSON.stringify(info(p).sheet.choices).includes('Shared'));
    for (const [k, v] of [['name', 'Ibrahim'], ['amount', '2'], ['unit', 'hours'], ['limit', '2M'], ['projects', 'infoshared']]) await field(k, v);
    await field('ok');
    let p = await T.until('info: the passcode, shown once', (p) => info(p).cred?.title === 'Access for Ibrahim' && info(p).cred.rows.some((r) => r[0] === 'Passcode' && r[1]), 30000);
    if (!p) return;
    const code = info(p).cred.rows.find((r) => r[0] === 'Passcode')[1];
    await act('cred-copy', 'all');
    const clip = (await T.props()).clipboard || '';
    t.check('info: Copy everything has the address, the name and the passcode', clip.includes(code) && clip.includes('Name: Ibrahim') && clip.includes('Projects: Shared'), clip.replace(code, '…'));
    await act('cred-close');
    p = await T.until('info: they are in the list, with their project', (p) => !info(p).modal && person(p)?.grants[0]?.project === 'Shared');
    if (!p) return;
    t.check('info: their passcode is nowhere else', !JSON.stringify(info(p)).includes(code));
    id = person(p).grants[0].id;
    const theirs = (await all()).find((c) => c.id === id).worktreePath;

    // The same file changed on both sides: it cannot be merged, and says which.
    file(dir, 'The tide is high');
    file(theirs, 'The tide is low');
    await act('collab-merge-owner', id);
    p = await T.until('info: a merge that conflicts shows the file, and has no Merge', (p) => p.dialog?.title === `Merge Ibrahim into ${git(dir, 'branch', '--show-current').trim()}?` && /tides\.md/.test(p.dialog.message));
    if (p) t.check('info: only Close', p.dialog.buttons?.join() === 'Close' && /^1 commit from /.test(p.dialog.message), p.dialog);
    await T.snap('info-conflict');
    await T.dialog(true);
    await T.until('info: closed', (p) => !p.dialog);
    t.check('info: nothing was merged', !git(dir, 'log', '--format=%s').includes('Merge collaborator'));

    // They settle it on their side: now it asks, and merges.
    try { git(theirs, 'rebase', '-q', '-X', 'theirs', git(dir, 'rev-parse', 'HEAD').trim()); } catch (e) { t.check('info: their branch rebased', false, String(e)); }
    await act('collab-merge-owner', id);
    await T.until('info: a clean merge says its commits and asks', (p) => /^1 commit from /.test(p.dialog?.intro || ''));
    await T.dialog(true);
    await T.until('info: merged', (p) => !p.dialog);
    t.check('info: their commit is in the project', git(dir, 'log', '--format=%s').includes('The tide is low'));

    // Revoke asks, Restore does not; Extend and the limit are forms.
    await act('collab-revoke', id);
    await T.until('info: Revoke asks first', (p) => p.dialog?.title === 'Revoke Ibrahim in Shared?' && p.dialog.danger);
    await T.dialog(true);
    await T.until('info: revoked', (p) => person(p)?.grants[0].revoked && person(p).grants[0].left === 'Revoked');
    await act('collab-unrevoke', id);
    await T.until('info: restored', (p) => person(p)?.grants[0].revoked === false);
    await act('collab-limit', id);
    await T.until('info: the limit, with the one they have', (p) => info(p).sheet?.values.limit === '2M');
    await field('limit', '3M');
    await field('ok');
    await T.until('info: the new limit', (p) => !info(p).sheet && / of 3M tokens/.test(person(p)?.sub || ''));
    await act('collab-extend', id);
    await T.until('info: Extend asks how long', (p) => info(p).sheet?.title === 'Extend Ibrahim in Shared');
    await field('amount', '10');
    await field('ok');
    await T.until('info: extended', (p) => !info(p).sheet && /^(9|10) days left$/.test(person(p)?.grants[0].left || ''));

    // Remove says what is lost.
    await act('collab-remove', id);
    await T.until('info: Remove says what is lost', (p) => p.dialog?.title === 'Remove Ibrahim from Shared?' && /did not commit is lost/.test(p.dialog.intro));
    await T.dialog(true);
    await T.until('info: removed', (p) => info(p).collab.people?.length === 0);
    id = '';
  } finally {
    if (id) await T.api.http('POST', '/api/collaborators', { action: 'remove', id });
    await T.api.http('DELETE', '/api/projects/infoshared');
  }
}
