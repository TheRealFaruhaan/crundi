// operations.mjs's "skills" section: Settings, Skills and Backup and restore,
// and the sign-in screen's restore (docs/build/redesign-8-4b.md 16.3,
// docs/build/redesign-8-cloud.md job AJ). run(T, t) with T from
// t.begin('ops') (test/lib.mjs).
//
// Everything that writes stays inside the test server: skills go into the
// test projects' own .claude/skills (never "All projects", which is the
// machine's ~/.claude/skills), and no backup or restore runs (no storage is
// set up).
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export async function run(T, t) {
  const pages = (p) => p.areas.ops.settings.pages || {};
  const S = (p) => pages(p).skills || {};
  const B = (p) => pages(p).backup || {};
  const R = (p) => p.areas.ops.skills.restore;
  const press = (...a) => T.act('settings-do', ...a);
  const field = (n, v) => T.act('settings-field', n, v);
  const now = () => T.props();
  const has = (p, scope, name) => S(p).rows.some((r) => r.scope === scope && r.name === name);
  const at = (p, name, scope) => S(p).open?.name === name && (!scope || S(p).open.scope === scope);
  const still = async (name) => {
    await T.ui('toasts-clear');
    await t.sleep(1500);
    const mine = (s) => Object.fromEntries(Object.entries(s.renders || {}).filter(([k]) => /^settings|^backup/.test(k)));
    const a = mine(await T.state());
    await t.sleep(3000);
    const b = mine(await T.state());
    const more = Object.keys(b).filter((k) => b[k] !== (a[k] ?? 0));
    t.check(`skills: ${name}: still for 3 s, nothing of it is drawn`, more.length === 0, more);
  };

  const scratch = join(tmpdir(), 'ops-skills-test');
  mkdirSync(scratch, { recursive: true });
  // What an earlier, interrupted run left in the test projects' own skills (never ~/.claude).
  for (const dir of [T.projDir, T.projDir + '2']) for (const n of ['native-test', 'native-renamed', 'native-upload']) rmSync(join(dir, '.claude', 'skills', n), { recursive: true, force: true });
  // A second project, so a skill can be copied and moved between two
  // project folders (both under the test server's /tmp).
  const p2 = await T.api.http('POST', '/api/projects', { alias: 'demo2', name: 'Demo two', path: T.projDir + '2', create: true });
  t.check('skills: a second test project', p2.status < 300, p2.body);

  // ─── The list ───
  await T.ui('tab', 'settings');
  await T.act('settings-open', 'skills');
  await T.until('skills: the page opens alone and is read', (p) => S(p).state === 'data');
  await T.act('settings-reload');
  let p = await T.until('skills: a place for each project', (p) => ['global', 'project:demo', 'project:demo2'].every((s) => S(p).scopes?.includes(s)));
  // Never write outside the test projects.
  if (!p) return;
  t.check('skills: every project comes first', S(p).scopes[0] === 'global', S(p).scopes);
  await still('the list');

  // ─── New ───
  await press('add', 'new');
  await T.until('skills: Add, New asks for its name', (p) => S(p).form?.title === 'New skill');
  await press('form', 'to', 'project:demo');
  await press('form', 'name', 'native-test');
  await press('form', 'description', 'A skill the native test made');
  await press('form', 'ok');
  p = await T.until('skills: the new skill opens at its SKILL.md', (p) => at(p, 'native-test', 'project:demo') && S(p).file?.path === 'SKILL.md');
  if (!p) return;
  t.check('skills: SKILL.md holds the description', /A skill the native test made/.test(S(p).file.text), S(p).file);
  t.check('skills: the list knows it', has(p, 'project:demo', 'native-test') && S(p).target === 'project:demo', S(p).rows);

  // ─── A file: changed, left, saved ───
  await field('text', S(p).file.text + '\nEdited by the native client.\n');
  await T.until('skills: an edit is a change', (p) => S(p).file.dirty === true);
  await T.act('settings-back');
  await T.until('skills: leaving with a change asks', (p) => /Leave/.test(p.dialog?.title || ''));
  await T.dialog(false);
  t.check('skills: Stay keeps the words', /Edited by the native/.test(S(await now()).file?.text || ''));
  await press('save-file');
  await T.until('skills: Save writes it', (p) => S(p).file && !S(p).file.dirty && !S(p).saving);
  const f = await T.api.http('GET', '/api/skills/file?scope=project:demo&name=native-test&path=SKILL.md');
  t.check('skills: the server has the saved text', /Edited by the native client/.test(f.body?.text || ''), f.body);
  await still('a file');
  await T.snap('settings-skill-file');
  await field('text', 'unsaved');
  await T.act('settings-back');
  await T.until('skills: it asks again', (p) => !!p.dialog);
  await T.dialog(true);
  await T.until('skills: left, it is the skill that shows', (p) => at(p, 'native-test') && S(p).file === null);
  const f2 = await T.api.http('GET', '/api/skills/file?scope=project:demo&name=native-test&path=SKILL.md');
  t.check('skills: …and nothing of that was saved', !/unsaved/.test(f2.body?.text || ''));
  await still('a skill');

  // ─── Its files ───
  await press('new-file');
  await press('form', 'path', 'SKILL.md');
  await T.until('skills: a name that is there is an error', (p) => S(p).form?.errors?.path === 'There is one with this name');
  await press('form', 'path', 'reference/notes.md');
  await press('form', 'ok');
  await T.until('skills: a new file is listed and opened', (p) => S(p).files.includes('reference/notes.md') && S(p).file?.path === 'reference/notes.md');
  await press('delete-file');
  await T.until('skills: deleting a file asks', (p) => /reference\/notes\.md/.test(p.dialog?.title || ''));
  await T.dialog(true);
  await T.until('skills: Delete removes the file', (p) => !S(p).files.includes('reference/notes.md') && S(p).file === null);
  const asset = join(scratch, 'example.txt');
  writeFileSync(asset, 'an example file\n');
  await T.ui('pick-next', asset);
  await press('add-file');
  await T.until('skills: Upload adds a file of this PC', (p) => S(p).files.includes('example.txt'));
  await T.snap('settings-skill');

  // ─── Rename, copy, replace ───
  await press('more', 'rename');
  await press('form', 'name', 'native-renamed');
  await press('form', 'ok');
  await T.until('skills: Rename keeps it open', (p) => at(p, 'native-renamed') && !S(p).form);
  const copy = async () => { await press('more', 'copy'); await press('form', 'to', 'project:demo2'); await press('form', 'ok'); };
  await copy();
  await T.until('skills: Copy opens the copy', (p) => at(p, 'native-renamed', 'project:demo2') && has(p, 'project:demo', 'native-renamed'));
  await press('skill', 'project:demo\nnative-renamed');
  await T.until('skills: the first one again', (p) => at(p, 'native-renamed', 'project:demo'));
  await copy();
  p = await T.until('skills: a copy onto one that is there asks', (p) => /^Replace native-renamed/.test(p.dialog?.title || ''));
  await T.dialog(true);
  await T.until('skills: Replace does it', (p) => at(p, 'native-renamed', 'project:demo2'));

  // ─── Upload, install from a link ───
  const md = join(scratch, 'SKILL.md');
  writeFileSync(md, '---\ndescription: uploaded by the native test\n---\nHello.\n');
  const upload = async () => { await T.ui('pick-next', md); await press('add', 'upload'); await press('form', 'to', 'project:demo'); await press('form', 'ok'); };
  await upload();
  p = await T.until('skills: an upload with no name asks for one', (p) => S(p).form?.title === 'Name the skill' || at(p, 'skill'));
  if (p && S(p).form) {
    await press('form', 'name', 'native-upload');
    await press('form', 'ok');
    await T.until('skills: named, it installs and opens', (p) => at(p, 'native-upload', 'project:demo') && !S(p).form);
    await upload();
    await T.until('skills: the same again asks its name', (p) => S(p).form?.title === 'Name the skill');
    await press('form', 'name', 'native-upload');
    await press('form', 'ok');
    await T.until('skills: …and before it replaces', (p) => /^Replace native-upload/.test(p.dialog?.title || ''));
    await T.dialog(false);
  }
  t.check('skills: the server installs from links', S(await now()).links === true);
  await press('add', 'link');
  await press('form', 'url', 'not a link');
  await T.ui('toasts-clear');
  await press('form', 'ok');
  await T.until('skills: a bad link says the server\'s words', (p) => p.toast && !/Fetching/.test(p.toast.text ?? p.toast));

  // ─── The account's, folded ───
  p = await now();
  if (S(p).rows.some((r) => r.scope === 'synced')) {
    await press('synced');
    await T.until('skills: the account\'s unfold', (p) => S(p).synced === true);
    await press('synced');
  }

  // ─── Download, delete ───
  const zip = join(scratch, 'skill.zip');
  rmSync(zip, { force: true });
  await press('skill', 'project:demo\nnative-renamed');
  await T.until('skills: open for download', (p) => at(p, 'native-renamed', 'project:demo'));
  await T.ui('pick-next', zip);
  await press('more', 'download');
  const end = Date.now() + 10000;
  while (!existsSync(zip) && Date.now() < end) await t.sleep(200);
  t.check('skills: Download saves the zip', existsSync(zip));
  for (const [scope, name] of [['project:demo', 'native-renamed'], ['project:demo2', 'native-renamed'], ['project:demo', 'native-upload']]) {
    if (!has(await now(), scope, name)) continue;
    await press('skill', `${scope}\n${name}`);
    if (!await T.until(`skills: ${name} in ${scope} opens`, (p) => at(p, name, scope), 8000)) continue;
    await press('more', 'delete');
    await T.until(`skills: deleting asks (${scope} ${name})`, (p) => p.dialog?.title === `Delete ${name}?`);
    await T.dialog(true);
    await T.until(`skills: deleted (${scope} ${name})`, (p) => !has(p, scope, name) && S(p).open === null);
  }
  await T.snap('settings-skills');

  // ─── Backup and restore: not set up (nothing runs) ───
  await T.act('settings-open', 'backup');
  p = await T.until('backup: the page opens alone and is read', (p) => B(p).state === 'data');
  if (!p) return;
  t.check('backup: not set up says so', B(p).rows.some((r) => r[0] === 'Next' && /Set up the storage/.test(r[1])) && B(p).rows[0][1] === 'None yet', B(p).rows);
  t.check('backup: Back up now is off until then', B(p).canRun === false && (await T.ui('ops:settings-do', 'run')).ok === false);
  await still('Backup and restore');
  await T.snap('settings-backup');
  const was = JSON.stringify(B(p).boxes);
  await field('pass', 'one passphrase');
  await field('pass2', 'another');
  await press('save');
  await T.until('backup: two that differ are refused', (p) => B(p).hold.errors.pass2 === 'The two are not the same');
  await field('pass', ''); await field('pass2', '');
  await field('keep', '2000');
  await press('save');
  await T.until('backup: a number out of its range is an error', (p) => B(p).hold.errors.keep === 'From 0 to 1000');
  await T.act('settings-open', 'server');
  await T.until('backup: leaving with a change asks', (p) => /Leave/.test(p.dialog?.title || ''));
  await T.dialog(true);
  await T.until('backup: left', (p) => p.areas.ops.settings.page === 'server');
  await T.act('settings-open', 'backup');
  await T.until('backup: what was typed is gone', (p) => B(p).state === 'data' && JSON.stringify(B(p).boxes) === was && !B(p).dirty);
  // The schedule: saved, and back.
  const sch = (await T.api.http('GET', '/api/backup')).body;
  await press('on', 'true');
  await press('often', 'hours');
  await field('hours', '12');
  await press('time', '04:30');
  await field('keep', '3');
  await T.snap('settings-backup-hours');
  await press('save');
  await T.until('backup: a schedule with nowhere to go is refused, and stays as typed', (p) => /^Not saved: Set up the storage/.test(p.toast || '') && B(p).dirty && B(p).set.often === 'hours');
  // (A storage that nothing answers at; the words are invented.)
  for (const [k, v] of [['endpoint', 'https://127.0.0.1:9'], ['bucket', 'none'], ['id', 'EXAMPLE'], ['secret', 'example-secret'], ['pass', 'one passphrase'], ['pass2', 'one passphrase']]) await field(k, v);
  await press('save');
  await T.until('backup: Save takes the schedule', (p) => !B(p).dirty && B(p).set.often === 'hours' && !B(p).hold.busy.length);
  let got = (await T.api.http('GET', '/api/backup')).body;
  t.check('backup: what is hidden is empty again, and said as set', await T.until('backup: set up now', (p) => !B(p).boxes.pass && !B(p).boxes.secret && B(p).hasPassphrase && B(p).canRun, 5000));
  t.check('backup: the server keeps it', got.schedule.enabled && got.schedule.frequency === 'hours' && got.schedule.everyHours === 12 && got.schedule.time === '04:30' && got.keep === 3, got.schedule);
  await T.api.http('POST', '/api/backup/settings', { schedule: sch.schedule, keep: sch.keep, storage: { endpoint: '', bucket: '' } });
  await T.act('settings-reload');
  await T.until('backup: another client\'s change is on it', (p) => B(p).boxes.keep === String(sch.keep) && B(p).set.on === !!sch.schedule.enabled && !B(p).dirty);
  await press('test');
  await T.until('backup: no storage fails the test, in the server\'s words', (p) => B(p).test && B(p).test !== 'ok', 30000);
  await press('show');
  await T.until('backup: Show asks the storage (an error with none set up)', (p) => B(p).items !== null, 30000);
  await T.act('settings-open', 'server');

  // ─── Restore at sign-in: the form, and a storage that is not there ───
  await T.act('skills-lr-open', T.SERVER);
  t.check('restore: opens', R(await now()).open === true);
  await T.act('skills-field', 'lr-endpoint', 'http://127.0.0.1:9');
  await T.act('skills-field', 'lr-bucket', 'none');
  await T.act('skills-act', 'lr-find', '');
  p = await T.until('restore: Find backups answers (this server is set up, or the storage is unreachable)', (p) => !R(p).finding && (R(p).error !== '' || R(p).list !== ''), 30000);
  t.check('restore: the answer is shown, not a list', p && R(p).error !== '', p && R(p));
  await T.act('skills-act', 'lr-back', '');
  t.check('restore: "Set up a new password instead" closes it', R(await now()).open === false);

  rmSync(scratch, { recursive: true, force: true });
}
