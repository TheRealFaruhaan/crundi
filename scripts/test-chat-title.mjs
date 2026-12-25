#!/usr/bin/env node
// The title Claude may give its own chat: short, plain, and never over one the
// person typed.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'crundi-title-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
// For the restart test further down: one project, and a stand-in `claude`
// that is found first (its own HOME, and the front of PATH).
process.env.PROJECTS_DIR = join(tmp, 'projects');
mkdirSync(join(tmp, 'projects', 'proj'), { recursive: true });
writeFileSync(join(tmp, 'projects', 'proj', 'a.txt'), 'a\n');
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home', '.local', 'bin'), { recursive: true });
process.env.PATH = join(tmp, 'home', '.local', 'bin') + delimiter + process.env.PATH;
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT']) delete process.env[k];

// Everything this makes is in its own temp folder, removed however it ends (a failed check, a throw).
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });
process.on('uncaughtException', (err) => { console.log('FAIL  the test itself: ' + (err && err.stack ? err.stack : err)); process.exit(1); });
process.on('unhandledRejection', (err) => { console.log('FAIL  the test itself: ' + (err && err.stack ? err.stack : err)); process.exit(1); });

let failed = 0;
const ok = (cond, name, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond || !detail ? '' : '\n      ' + detail}`);
  if (!cond) failed++;
};

const { cleanAutoTitle, cleanLongTitle, MAX_AUTO_TITLE, MAX_LONG_TITLE } = await import('../src/chat-title.js');

ok(MAX_AUTO_TITLE === 20, 'the limit is 20 characters');
ok(cleanAutoTitle('Fix login redirect').title === 'Fix login redirect', 'a plain title passes');
ok(cleanAutoTitle('  "Orders   dashboard".  ').title === 'Orders dashboard', 'quotes, extra spaces and a trailing full stop are dropped');
ok(cleanAutoTitle('12345678901234567890').ok, 'exactly 20 characters passes');
// Claude is told 20; up to 25 is accepted so a near miss costs no retry.
ok(cleanAutoTitle('1234567890123456789012345').ok, 'up to 25 characters is accepted quietly');
const long = cleanAutoTitle('12345678901234567890123456');
ok(!long.ok && /26 characters/.test(long.error) && /limit is 20\b/.test(long.error), '26 characters is refused, with the count, not cut; the stated limit stays 20', long.error);
ok(cleanAutoTitle('ދިވެހި ޓައިޓަލް').ok, 'length is counted in characters, not bytes');
ok(!cleanAutoTitle('').ok && !cleanAutoTitle('   ').ok && !cleanAutoTitle('""').ok && !cleanAutoTitle(null).ok, 'an empty title is refused');
ok(cleanAutoTitle('Line one\nline two').title === 'Line one line two', 'a line break becomes a space');
ok(MAX_LONG_TITLE === 50, 'the long form allows 50 characters');
ok(cleanLongTitle('Fix the redirect loop after password login').ok, 'long: a 42-character title passes');
ok(cleanLongTitle('x'.repeat(55)).ok && !cleanLongTitle('x'.repeat(56)).ok, 'long: 55 passes quietly, 56 is refused');
ok(cleanLongTitle('').ok && cleanLongTitle('').title === '' && cleanLongTitle(undefined).title === '', 'long: leaving it out is fine');

// The person's own title wins, in both kinds of session.
const src = (await import('node:fs')).readFileSync(new URL('../src/claude-ui.js', import.meta.url), 'utf8')
  + (await import('node:fs')).readFileSync(new URL('../src/claude-terminals.js', import.meta.url), 'utf8');
ok((src.match(/if \(auto && titleHeld\(\w+\.titleBy\)\) return \{ ok: false/g) || []).length === 2, 'chat and terminal both refuse an automatic rename over the person\'s title');
ok((src.match(/\w+\.titleBy = auto \? TITLE_BY_AUTO : TITLE_BY_PERSON;/g) || []).length === 2, 'chat and terminal both remember a rename the person made');

const bridge = (await import('node:fs')).readFileSync(new URL('../src/mcp-stdio.js', import.meta.url), 'utf8');
ok(!/name: 'rename_chat'/.test(bridge), 'rename_chat is gone: Claude Code names the session itself');
const { COLLABORATOR_MCP_TOOLS } = await import('../src/access-policy.js');
ok(!COLLABORATOR_MCP_TOOLS.has('rename_chat'), 'not offered to collaborators (their session is not checked for ownership yet)');
const { BASE, MAX_LAYER } = await import('../src/system-prompt.js');
ok(!/rename_chat|name the chat/i.test(BASE), 'the base prompt no longer asks Claude to name its chat');
ok(BASE.length < MAX_LAYER, 'the base prompt still fits in one layer', String(BASE.length));

// ─── The server-side namer ───
{
  const { isDefaultTitle, titleFromReply, titlesFromReply, createAutoTitler } = await import('../src/chat-autotitle.js');
  ok(isDefaultTitle('Chat') && isDefaultTitle('Chat (skip perms)') && !isDefaultTitle('Fix login') && !isDefaultTitle('Nightly report'), 'only a launch title counts as unnamed');
  ok(titleFromReply('CV heading review\n') === 'CV heading review', 'reply: a plain title');
  ok(titleFromReply('NONE') === null && titleFromReply('') === null && titleFromReply(null) === null, 'reply: NONE or nothing means no title');
  ok(titleFromReply('"Refactor the payment retry logic"') === 'Refactor the payment', 'reply: too long is cut at a word, not mid-word', String(titleFromReply('"Refactor the payment retry logic"')));
  ok(titleFromReply('Supercalifragilisticexpialidocious') === null, 'reply: one over-long word gives no title rather than half a word');
  const two = titlesFromReply('SHORT: Fix login redirect\nLONG: Fix the redirect loop after password login');
  ok(two && two.title === 'Fix login redirect' && two.long === 'Fix the redirect loop after password login', 'reply: both forms are read', JSON.stringify(two));
  const over = titlesFromReply('short: Port lookup\nlong: ' + 'word '.repeat(20));
  ok(over && [...over.long].length <= 50 && !/\s$/.test(over.long) && over.long.startsWith('word word'), 'reply: an over-long LONG is cut at a word', JSON.stringify(over));
  ok(titlesFromReply('SHORT: Port lookup\nLONG: port lookup').long === '', 'reply: a long form that repeats the short one is dropped');
  ok(titlesFromReply('SHORT: Port lookup').long === '', 'reply: a missing long form is fine');
  ok(titlesFromReply('LONG: only a long one') === null, 'reply: no short title means no title');

  const { EventEmitter } = await import('node:events');
  const titles = { a: 'Chat', b: 'Chat', c: 'My name', d: 'Chat', e: 'Chat' };
  const calls = [];
  const longs = {};
  const fake = (reply, onSpawn) => (bin, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdin = { end: (text) => { calls.push({ args, text, cwd: opts.cwd }); if (onSpawn) onSpawn(); setTimeout(() => { child.stdout.emit('data', reply); child.emit('close', 0); }, 5); } };
    child.kill = () => {};
    return child;
  };
  const make = (reply, onSpawn) => createAutoTitler({
    claudeBin: () => '/bin/claude', currentTitle: (id) => (id in titles ? titles[id] : null),
    apply: (id, t, long) => { titles[id] = t; longs[id] = long; return { ok: true }; }, spawnImpl: fake(reply, onSpawn),
  });
  const wait = () => new Promise((r) => setTimeout(r, 40));

  let t = make('SHORT: Port lookup\nLONG: Find which port the server listens on');
  ok(t.maybe('a', 'what port does the server use?') === true, 'namer: starts on the first message');
  await wait();
  ok(titles.a === 'Port lookup' && longs.a === 'Find which port the server listens on', 'namer: applies both forms');
  ok(calls[0].args.includes('--strict-mcp-config') && calls[0].args[calls[0].args.indexOf('--tools') + 1] === '' && calls[0].args.includes('haiku'), 'namer: one-shot call with no tools, no MCP servers, a small model');
  ok(calls[0].text.includes('what port does the server use?') && !calls[0].args.join(' ').includes('what port'), 'namer: the message goes in as data on stdin, not as an argument');
  ok(t.maybe('a', 'and another thing') === false, 'namer: a named chat is not asked about again');
  ok(make('X').maybe('c', 'do a thing') === false && titles.c === 'My name', 'namer: a chat that already has a name is left alone');
  ok(make('X').maybe('b', '/compact') === false && make('X').maybe('b', '   ') === false, 'namer: a slash command or blank line is not a job');
  t = make('NONE'); t.maybe('b', 'hi'); await wait();
  ok(titles.b === 'Chat', 'namer: a greeting leaves the title as it was');
  ok(t.maybe('b', 'now fix the login bug') === true, 'namer: and the next message gets another go');
  await wait();
  ok(t.maybe('b', 'x') === true && (await wait(), t.maybe('b', 'y')) === false, 'namer: three attempts at most');
  // Someone names it while the call is in flight.
  t = make('Late title', () => { titles.d = 'Named meanwhile'; }); t.maybe('d', 'do the thing'); await wait();
  ok(titles.d === 'Named meanwhile', 'namer: does not overwrite a name set while it was thinking');
  ok(createAutoTitler({ claudeBin: () => null, currentTitle: () => 'Chat', apply: () => ({ ok: true }) }).maybe('e', 'job') === true, 'namer: no claude binary is survivable');
  await wait();
  ok(titles.e === 'Chat', 'namer: and leaves the title alone');

  // Claude Code's own title, from the chat itself, comes first.
  {
    const { titlesFromChat } = await import('../src/chat-autotitle.js');
    const tf = titlesFromChat('Directory listing and a.txt');
    ok(tf && tf.title === 'Directory listing' && tf.long === 'Directory listing and a.txt', 'from chat: the long form as given, the short one cut at a word');
    ok(titlesFromChat('Kanban trigger').long === '', 'from chat: a short title has no separate long form');
    ok(titlesFromChat('Product categorization duplicates').title === 'Product categorization', 'from chat: cut within what a title may be (25), not to one word', JSON.stringify(titlesFromChat('Product categorization duplicates')));
    ok(titlesFromChat('Payments service staging Docker deployment').title === 'Payments service staging', 'from chat: a longer one cut at a word', JSON.stringify(titlesFromChat('Payments service staging Docker deployment')));
    ok(titlesFromChat('') === null && titlesFromChat('Supercalifragilisticexpialidociousness') === null, 'from chat: nothing, or no word that fits, is no title');
    let spawned = 0;
    titles.f = 'Chat';
    const viaChat = createAutoTitler({
      claudeBin: () => '/bin/claude', currentTitle: (id) => titles[id] ?? null,
      apply: (id, t, long) => { titles[id] = t; longs[id] = long; return { ok: true }; },
      fromChat: async () => 'Payment retry logic', spawnImpl: fake('SHORT: Other\nLONG: Other', () => { spawned++; }),
    });
    viaChat.maybe('f', 'refactor the payment retry logic'); await wait();
    ok(titles.f === 'Payment retry logic' && spawned === 0, 'from chat: used when the chat gives one, with no extra process');
    titles.g = 'Chat';
    const fallback = createAutoTitler({
      claudeBin: () => '/bin/claude', currentTitle: (id) => titles[id] ?? null,
      apply: (id, t, long) => { titles[id] = t; longs[id] = long; return { ok: true }; },
      fromChat: async () => null, spawnImpl: fake('SHORT: Port lookup\nLONG: Find the port'),
    });
    fallback.maybe('g', 'what port?'); await wait();
    ok(titles.g === 'Port lookup', 'from chat: none given, the one-off call names it');
  }
}

// ─── A Claude terminal pane takes Claude Code's window title ───
{
  const { claudeWindowTitle, windowTitlesIn } = await import('../src/claude-terminals.js');
  ok(claudeWindowTitle('\u2733 Package.json name field') === 'Package.json name field', 'terminal: the spinner glyph goes, the title stays');
  ok(claudeWindowTitle('\u25d1 Package.json name field') === 'Package.json name field', 'terminal: whichever glyph the spinner is on');
  ok(claudeWindowTitle('Claude Code') === '' && claudeWindowTitle('\u2733 Claude Code') === '' && claudeWindowTitle('  ') === '', 'terminal: the default title is not a name');
  const data = 'x\x1b]0;\u2733 First title\x07y\x1b]2;\u2722 Second\x1b\\z';
  ok(JSON.stringify(windowTitlesIn(data)) === JSON.stringify(['\u2733 First title', '\u2722 Second']), 'terminal: OSC 0 and 2, ended by BEL or ST, in order');
  ok(windowTitlesIn('plain output').length === 0, 'terminal: ordinary output has none');
  const tsrc = (await import('node:fs')).readFileSync(new URL('../src/claude-terminals.js', import.meta.url), 'utf8');
  ok(/if \(shellOnly \|\| rawCommand/.test(tsrc) && /titleHeld\(entry\.titleBy\)\) continue/.test(tsrc), 'terminal: not a shell, not over a title the person typed');
}

// ─── Who named it: the one rule ───
{
  const { titleByOf, titleHeld, isLaunchTitle, restoredTitleBy } = await import('../src/chat-title.js');
  ok(titleHeld('person') && titleHeld('unknown') && !titleHeld('auto') && !titleHeld('') && !titleHeld(undefined), 'a title is held when the person typed it, or when it cannot be told who did');
  ok(titleByOf('person') === 'person' && titleByOf('auto') === 'auto' && titleByOf('unknown') === 'unknown' && titleByOf('me') === '' && titleByOf(true) === '' && titleByOf(undefined) === '', 'who named it is one of person, auto, unknown, or nobody');
  ok(['Chat', 'chat (skip perms)', 'Chat (resumed)', 'Chat (new)', 'Chat (compacted)', 'Terminal', 'Shell', ' Chat '].every(isLaunchTitle) && !['Fix login', 'Chat about cats', 'Terminal 2', '', 'Chats'].some(isLaunchTitle), 'a launch title is one nobody chose');
  ok(restoredTitleBy({ title: 'Fix login', titleBy: 'person' }) === 'person' && restoredTitleBy({ title: 'Fix login', titleBy: 'auto' }) === 'auto' && restoredTitleBy({ title: 'Fix login', titleBy: '' }) === '', 'a saved record says who named it');
  ok(restoredTitleBy({ title: 'Fix login' }) === 'unknown', 'an older save without the field: its title is held, it cannot be told who typed it');
  ok(restoredTitleBy({ title: 'Chat' }) === '' && restoredTitleBy({ title: 'Chat (resumed)' }) === '' && restoredTitleBy({ title: 'Terminal' }) === '' && restoredTitleBy({ title: 'Chat', titleBy: 'auto' }) === '' && restoredTitleBy({ title: 'Shell', titleBy: 'unknown' }) === '', 'a launch title nobody typed is never held, whatever else the save says');
  ok(restoredTitleBy({ title: 'Chat', titleBy: 'person' }) === 'person' && restoredTitleBy({ title: 'Shell', titleBy: 'person' }) === 'person' && restoredTitleBy({ title: 'Terminal', titleBy: 'person' }) === 'person' && restoredTitleBy({ title: 'Claude', titleBy: 'person' }) === 'person', 'a save that says the person typed it is believed first: someone who names a chat "Chat" has named it');
}

// ─── A title the person typed stays theirs: a restart, a park, a resume, a rebuilt chat ───
// The real chat store, the real terminal store and the real pane record
// (panes.js: what survives a restart), with a stand-in `claude`. "Restart" is
// what a restart is to them: every process gone, new stores made over the
// same data folder.
// The stand-in is a script with a `#!` line, which Windows cannot start as a
// program: there this part is skipped, and said.
if (process.platform === 'win32') {
  console.log('SKIP  a typed title across a restart, a park, a resume and a rebuilt chat: the stand-in claude is a POSIX script. NOT verified on Windows.');
} else {
  const fakeClaude = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.1.999 (Claude Code)'); process.exit(0); }
if (!args.includes('stream-json')) {
  // A terminal: Claude Code shows its session's title as the window title.
  const say = (t) => process.stdout.write('\\x1b]0;\\u2733 ' + t + '\\x07');
  say('Terminal job title');
  process.stdout.write('ready\\r\\n');
  process.stdin.on('data', (d) => { if (String(d).includes('again')) say('Another job now'); });
  setInterval(() => {}, 1000);
} else {
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.type === 'control_request') {
      const sub = m.request && m.request.subtype;
      const response = sub === 'initialize' ? { commands: [], models: [] } : sub === 'generate_session_title' ? { title: 'Release notes for version two' } : {};
      out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response } });
      return;
    }
    if (m.type !== 'user') return;
    out({ type: 'system', subtype: 'init', session_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', tools: [] });
    out({ type: 'assistant', message: { id: 'a' + Date.now(), role: 'assistant', content: [{ type: 'text', text: 'Done.' }] }, parent_tool_use_id: null });
    out({ type: 'result', subtype: 'success', num_turns: 1, total_cost_usd: 0 });
  });
}
`;
  writeFileSync(join(tmp, 'home', '.local', 'bin', 'claude'), fakeClaude, { mode: 0o755 });
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const { createClaudeTerminals } = await import('../src/claude-terminals.js');
  const { createPanes } = await import('../src/panes.js');
  const { getProject } = await import('../src/project-store.js');
  const { createAutoTitler } = await import('../src/chat-autotitle.js');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };
  const PANES = join(process.env.DATA_DIR, 'panes.json');
  const HELD = /The person named this (chat|terminal) themselves\. Leave their title\./;
  /** The stores a running server has, made over the data folder as it is now, wired as webapp.js wires them. */
  const boot = () => {
    const ui = createClaudeUiSessions({});
    const terms = createClaudeTerminals({});
    const panes = createPanes({
      dataDir: process.env.DATA_DIR, claudeTerminals: terms, claudeUi: ui, getProject,
      readTranscriptHistory: () => ({ messages: [] }), timeoutMinutes: () => 0, awayFor: () => false,
      terminalState: () => 'idle', onChange: () => {},
    });
    // A title or who named it changed: the pane records are written down at once.
    ui.onTitle(() => panes.snapshot());
    terms.onTitle(() => panes.snapshot());
    return { ui, terms, panes };
  };
  /** The server is KILLED: nothing is written down on the way out, its tick never comes, every process goes. */
  const kill = async (S) => { S.panes.stop(); S.ui.closeAll(); S.terms.closeAll(); await sleep(150); };
  /** The server stops: its panes are written down as they are, and every process goes. */
  const stop = async (S) => { S.panes.snapshot(); S.panes.stop(); S.ui.closeAll(); S.terms.closeAll(); await sleep(150); };
  /** Every automatic path there is for a chat, tried in turn. Returns what the title is afterwards. */
  const autoPaths = async (S, id) => {
    // rename_chat (Claude naming its own chat), and what the title watcher and the namer end in:
    const direct = S.ui.rename(id, 'Auto title', { auto: true, long: 'An automatic title, the long form' });
    // The namer of a new chat (chat-autotitle.js), wired as webapp.js wires it.
    const namer = createAutoTitler({
      claudeBin: () => null, currentTitle: (cid) => { const m = S.ui.meta(cid); return m ? m.title : null; },
      apply: (cid, t, long) => S.ui.rename(cid, t, { auto: true, long: long || '' }), fromChat: async () => 'Named by the namer',
    });
    namer.maybe(id, 'please do the thing with the release');
    await sleep(60);
    return { direct, title: S.ui.meta(id).title };
  };

  let S = boot();
  ok(!!getProject('proj'), 'the test project is there');
  // ── A chat ──
  const c = await S.ui.create('proj', { title: 'Chat' });
  ok(c.ok, 'a chat starts (the stand-in claude)', JSON.stringify(c));
  const C = c.id;
  const pane = () => S.ui.list().find((x) => x.id === C);
  ok(pane().titleBy === '' && S.ui.meta(C).titleHeld === false, 'a new chat: nobody named it');
  // Its first automatic title goes through, with a long form.
  const first = S.ui.rename(C, 'Release notes', { auto: true, long: 'Write the release notes for version two' });
  ok(first.ok && pane().title === 'Release notes' && pane().longTitle === 'Write the release notes for version two' && pane().titleBy === 'auto', 'an unnamed chat gets its automatic title, marked as Claude\'s', JSON.stringify(pane()));
  // The person types a title.
  const mine = S.ui.rename(C, 'My release notes');
  ok(mine.ok && mine.titleBy === 'person' && pane().title === 'My release notes' && pane().titleBy === 'person', 'a rename by the person is theirs', JSON.stringify(mine));
  ok(pane().longTitle === '' && !('long' in mine) && S.ui.meta(C).longTitle === '', 'a typed title has no long form: what they typed is what shows everywhere');
  let tried = await autoPaths(S, C);
  ok(!tried.direct.ok && HELD.test(tried.direct.error) && tried.direct.keptTitle === 'My release notes' && tried.title === 'My release notes', 'while the server runs, every automatic rename is refused in words and the title stays', JSON.stringify(tried));

  // ── A terminal ──
  const t0 = await S.terms.create('proj', {});
  ok(t0.ok, 'a Claude terminal starts', JSON.stringify(t0));
  const T = t0.id;
  const term = () => S.terms.list().find((x) => x.id === T);
  ok(!!(await until(() => term().title === 'Terminal job title')) && term().titleBy === 'auto', 'the terminal takes the title Claude Code shows for its session', JSON.stringify(term()));
  const tmine = S.terms.rename(T, 'My deploy terminal');
  ok(tmine.ok && term().titleBy === 'person' && term().longTitle === '', 'the person renames the terminal: theirs, no long form', JSON.stringify(term()));
  S.terms.write(T, 'again\r');
  await sleep(400);
  ok(term().title === 'My deploy terminal', 'Claude Code showing another title does not replace it', term().title);

  // ── The server restarts ──
  await stop(S);
  const saved = JSON.parse(readFileSync(PANES, 'utf8')).panes;
  ok(saved[C] && saved[C].title === 'My release notes' && saved[C].titleBy === 'person' && saved[T] && saved[T].titleBy === 'person', 'who named it is written down with the title (panes.json)', JSON.stringify({ chat: saved[C] && saved[C].titleBy, terminal: saved[T] && saved[T].titleBy }));
  S = boot();
  S.panes.start();
  const parked = S.panes.listParked();
  ok(parked.find((x) => x.id === C)?.titleBy === 'person' && parked.find((x) => x.id === C)?.title === 'My release notes' && parked.find((x) => x.id === T)?.titleBy === 'person', 'after the restart the parked panes still say the titles are the person\'s', JSON.stringify(parked.map((x) => [x.title, x.titleBy])));
  const back = await S.panes.resume(C, {});
  ok(back.ok && back.id === C && S.ui.meta(C).title === 'My release notes' && S.ui.meta(C).titleBy === 'person', 'the chat comes back with its title and whose it is', JSON.stringify(S.ui.meta(C)));
  tried = await autoPaths(S, C);
  // THE CARD'S TEST. Before the fix the restored chat had forgotten who typed its title, and this rename went through.
  ok(!tried.direct.ok && HELD.test(tried.direct.error) && tried.title === 'My release notes', 'rename a chat, restart the server: an automatic rename is refused and the title stays', JSON.stringify(tried));
  const tback = await S.panes.resume(T, {});
  ok(tback.ok && S.terms.meta(T).titleBy === 'person', 'the terminal comes back as the person named it', JSON.stringify(S.terms.meta(T)));
  await sleep(500);   // the new Claude Code process shows its own title at once
  ok(S.terms.list().find((x) => x.id === T).title === 'My deploy terminal' && !S.terms.rename(T, 'Auto', { auto: true }).ok, 'rename a terminal, restart the server: Claude Code\'s title and an automatic rename are both refused', S.terms.list().find((x) => x.id === T).title);

  // ── Parked and resumed, each way ──
  for (const mode of ['resume', 'compact', 'new']) {
    ok(S.panes.park(C, 'manual').ok, `parked (then resumed: ${mode})`);
    const r = await S.panes.resume(C, { mode });
    tried = await autoPaths(S, C);
    ok(r.ok && S.ui.meta(C).titleBy === 'person' && tried.title === 'My release notes' && !tried.direct.ok, `park and resume (${mode}) keep the title and the hold`, JSON.stringify([r, tried]));
  }

  // ── "Let Claude name it" ──
  // Nothing said in this chat yet: Claude names it when its next turn ends.
  let let1 = await S.ui.letClaudeName(C);
  ok(let1.ok && let1.when === 'next-turn' && let1.title === 'My release notes' && S.ui.meta(C).titleBy === 'auto' && S.ui.meta(C).titleHeld === false && S.ui.meta(C).titleWanted === true, 'Let Claude name it, with nothing said yet: the hold is cleared and Claude is to name it at its next turn', JSON.stringify([let1, S.ui.meta(C)]));
  const next = S.ui.rename(C, 'Version two notes', { auto: true, long: 'The notes for version two' });
  ok(next.ok && S.ui.meta(C).title === 'Version two notes' && S.ui.meta(C).titleBy === 'auto' && S.ui.meta(C).titleWanted === false && S.ui.meta(C).longTitle === 'The notes for version two', 'the next automatic title goes through', JSON.stringify(S.ui.meta(C)));
  // The person types again, says something, and gives it back: named at once.
  S.ui.rename(C, 'Mine again');
  S.ui.sendMessage(C, 'Write the release notes for version two of the app');
  await until(() => S.ui.meta(C).state !== 'working' && (S.ui.history(C)?.messages || []).some((m) => m.kind === 'assistant-text'));
  const let2 = await S.ui.letClaudeName(C);
  ok(let2.ok && let2.when === 'now' && S.ui.meta(C).titleBy === 'auto' && S.ui.meta(C).title !== 'Mine again' && let2.title === S.ui.meta(C).title, 'Let Claude name it in a chat that has something to name it from: named at once', JSON.stringify(let2));
  // And that too survives a restart: it is Claude's title now, and may change.
  await stop(S);
  S = boot(); S.panes.start();
  await S.panes.resume(C, {});
  ok(S.ui.meta(C).titleBy === 'auto' && S.ui.rename(C, 'A later job', { auto: true }).ok && S.ui.meta(C).title === 'A later job', 'after "Let Claude name it" and a restart, automatic titles still go through', JSON.stringify(S.ui.meta(C)));
  // The terminal: Claude Code's last title is taken at once; a plain shell has no Claude to name it.
  await S.panes.resume(T, {});
  await until(() => true, 10); await sleep(400);
  const tlet = S.terms.letClaudeName(T);
  ok(tlet.ok && tlet.when === 'now' && tlet.title === 'Terminal job title' && S.terms.meta(T).titleBy === 'auto', 'Let Claude name it on a terminal: the title Claude Code shows is taken at once', JSON.stringify(tlet));
  const sh = await S.terms.create('proj', { shell: true });
  S.terms.rename(sh.id, 'My shell');
  ok(!S.terms.letClaudeName(sh.id).ok && S.terms.list().find((x) => x.id === sh.id).shellOnly === true && S.terms.meta(sh.id).titleBy === 'person', 'a plain shell keeps the title typed for it; there is no Claude to name it');
  ok(!(await S.ui.letClaudeName('nope')).ok && !S.terms.letClaudeName('nope').ok, 'Let Claude name it for a pane that is not there: an error, not a throw');
  await stop(S);

  // ── Killed within the tick: a rename seconds before a kill -9 is not lost ──
  // Seen on a dev server: renamed a chat and a terminal, kill -9 three seconds
  // later; both came back with Claude's earlier title, free to be renamed.
  {
    writeFileSync(PANES, JSON.stringify({ v: 1, panes: {} }));
    S = boot(); S.panes.start();
    const kc = await S.ui.create('proj', { title: 'Chat' });
    const kt = await S.terms.create('proj', {});
    S.ui.rename(kc.id, 'Port lookup', { auto: true, long: 'Find which port the server listens on' });
    await until(() => S.terms.list().find((x) => x.id === kt.id).title === 'Terminal job title');
    // The 30 s tick comes round: the panes are written down as Claude named them.
    S.panes.tick();
    const atTick = JSON.parse(readFileSync(PANES, 'utf8')).panes;
    ok(atTick[kc.id].title === 'Port lookup' && atTick[kc.id].titleBy === 'auto' && atTick[kt.id].title === 'Terminal job title', 'at the tick the record has Claude\'s titles');
    // The person renames both. No tick follows; the server is killed.
    S.ui.rename(kc.id, 'My port notes');
    S.terms.rename(kt.id, 'My deploy terminal');
    const written = JSON.parse(readFileSync(PANES, 'utf8')).panes;
    ok(written[kc.id].title === 'My port notes' && written[kc.id].titleBy === 'person' && written[kc.id].longTitle === '' && written[kt.id].title === 'My deploy terminal' && written[kt.id].titleBy === 'person', 'a rename is written down at once, not at the next tick', JSON.stringify([written[kc.id], { title: written[kt.id].title, titleBy: written[kt.id].titleBy }]));
    await kill(S);
    S = boot(); S.panes.start();
    const kp = Object.fromEntries(S.panes.listParked().map((x) => [x.id, [x.title, x.titleBy]]));
    ok(String(kp[kc.id]) === 'My port notes,person' && String(kp[kt.id]) === 'My deploy terminal,person', 'rename, no tick, kill: the typed titles and whose they are come back', JSON.stringify(kp));
    await S.panes.resume(kc.id, {});
    await S.panes.resume(kt.id, {});
    await sleep(500);
    ok(!S.ui.rename(kc.id, 'Auto', { auto: true }).ok && S.ui.meta(kc.id).title === 'My port notes' && S.terms.list().find((x) => x.id === kt.id).title === 'My deploy terminal' && !S.terms.rename(kt.id, 'Auto', { auto: true }).ok, 'and both are held against automatic titles, the chat and the terminal');
    // The same for the other changes of a title or its owner: an automatic title, and "Let Claude name it".
    const let3 = await S.ui.letClaudeName(kc.id);
    const afterLet = JSON.parse(readFileSync(PANES, 'utf8')).panes[kc.id];
    ok(let3.when === 'next-turn' && afterLet.titleBy === 'auto' && afterLet.titleWanted === true, '"Let Claude name it" is written down at once, with that Claude is still to name it', JSON.stringify(afterLet));
    S.terms.letClaudeName(kt.id);
    ok(JSON.parse(readFileSync(PANES, 'utf8')).panes[kt.id].titleBy === 'auto' && JSON.parse(readFileSync(PANES, 'utf8')).panes[kt.id].title === 'Terminal job title', 'on a terminal too');
    // Killed again, before Claude named the chat: after the restart it still is to (titleWanted is kept),
    // so the title watcher names it whatever the person's old title was.
    await kill(S);
    S = boot(); S.panes.start();
    await S.panes.resume(kc.id, {});
    ok(S.ui.meta(kc.id).titleBy === 'auto' && S.ui.meta(kc.id).titleWanted === true && S.ui.meta(kc.id).title === 'My port notes', 'given back to Claude and not yet named: after a restart Claude is still to name it', JSON.stringify(S.ui.meta(kc.id)));
    ok(S.ui.rename(kc.id, 'Port lookup again', { auto: true }).ok && S.ui.meta(kc.id).titleWanted === false, 'and once it has, that is settled');
    S.panes.tick();
    ok(!('titleWanted' in JSON.parse(readFileSync(PANES, 'utf8')).panes[kc.id]), 'in the record as well');
    // A title that is held is never "wanted", whatever a record says.
    await stop(S);
    const recs = JSON.parse(readFileSync(PANES, 'utf8')).panes;
    recs[kc.id] = { ...recs[kc.id], title: 'Typed', titleBy: 'person', titleWanted: true, status: 'live' };
    writeFileSync(PANES, JSON.stringify({ v: 1, panes: recs }));
    S = boot(); S.panes.start();
    await S.panes.resume(kc.id, {});
    ok(S.ui.meta(kc.id).titleBy === 'person' && S.ui.meta(kc.id).titleWanted === false, 'a held title is never one Claude is to name');

    // ── A title the person typed that reads like a launch title ──
    S.ui.rename(kc.id, 'Chat');
    ok(S.ui.meta(kc.id).titleBy === 'person' && !S.ui.rename(kc.id, 'Auto', { auto: true }).ok, 'the person names a chat "Chat": held while the server runs');
    // The namer of new chats does not spend a call on it either (webapp.js gives it no title for a held chat).
    let asked = 0;
    const namer = createAutoTitler({
      claudeBin: () => null, currentTitle: (cid) => { const m = S.ui.meta(cid); return m && !m.collaborator && !m.titleHeld ? m.title : null; },
      apply: (cid, t, long) => S.ui.rename(cid, t, { auto: true, long: long || '' }), fromChat: async () => { asked++; return 'Named by the namer'; },
    });
    ok(namer.maybe(kc.id, 'do the thing with the ports') === false && asked === 0, 'and the namer does not even ask for a title');
    await S.panes.resume(kt.id, {});
    S.terms.rename(kt.id, 'Terminal');
    await stop(S);
    S = boot(); S.panes.start();
    const lp = Object.fromEntries(S.panes.listParked().map((x) => [x.id, [x.title, x.titleBy]]));
    ok(String(lp[kc.id]) === 'Chat,person' && String(lp[kt.id]) === 'Terminal,person', 'and after a restart: a saved "the person typed it" is believed, whatever the title reads', JSON.stringify(lp));
    await S.panes.resume(kc.id, {});
    await S.panes.resume(kt.id, {});
    await sleep(500);
    ok(!S.ui.rename(kc.id, 'Auto', { auto: true }).ok && S.ui.meta(kc.id).title === 'Chat' && S.terms.list().find((x) => x.id === kt.id).title === 'Terminal', 'so Claude still leaves it alone, the chat and the terminal');

    // ── A collaborator's chat is not named by Claude: nothing to give back to ──
    const cc = await S.ui.create('proj', { title: 'Chat', collaborator: { id: 'k1', key: 'ck_test', name: 'Sam', project: 'proj' }, cwd: join(tmp, 'projects', 'proj') });
    if (!cc.ok && /sandbox is not ready/.test(cc.error || '')) {
      // A collaborator's chat runs in a sandbox (bubblewrap, socat): not on this machine (Windows, a bare CI runner).
      console.log('SKIP  a collaborator\'s chat: ' + cc.error + ' NOT verified here.');
    } else {
    ok(cc.ok, 'a collaborator\'s chat', JSON.stringify(cc));
    S.ui.rename(cc.id, 'Their own name');
    const refused = await S.ui.letClaudeName(cc.id);
    ok(!refused.ok && /collaborator/.test(refused.error) && S.ui.meta(cc.id).titleBy === 'person' && S.ui.meta(cc.id).titleWanted === false && S.ui.meta(cc.id).title === 'Their own name', '"Let Claude name it" is refused for a collaborator\'s chat (the watcher never runs there): the title stays theirs, no promise is made', JSON.stringify(refused));
    }
    await stop(S);
  }

  // ── A save made before who-named-it was recorded ──
  {
    const old = {
      '0000000000000a01': { id: '0000000000000a01', project: 'proj', kind: 'ui', title: 'Fix login redirect', order: 0, sessionId: '', cwd: '', opts: {}, status: 'live' },
      '0000000000000a02': { id: '0000000000000a02', project: 'proj', kind: 'ui', title: 'Chat', order: 1, sessionId: '', cwd: '', opts: {}, status: 'live' },
      '0000000000000a03': { id: '0000000000000a03', project: 'proj', kind: 'ui', title: 'Chat (resumed)', order: 2, sessionId: '', cwd: '', opts: {}, status: 'parked', parkedAt: 1, reason: 'idle' },
      '0000000000000a04': { id: '0000000000000a04', project: 'proj', kind: 'terminal', title: 'Deploy box', order: 3, sessionId: '', opts: { shellOnly: false }, status: 'live', screen: '' },
    };
    writeFileSync(PANES, JSON.stringify({ v: 1, panes: old }));
    S = boot(); S.panes.start();
    const by = Object.fromEntries(S.panes.listParked().map((x) => [x.id, x.titleBy]));
    ok(by['0000000000000a01'] === 'unknown' && by['0000000000000a02'] === '' && by['0000000000000a03'] === '' && by['0000000000000a04'] === 'unknown', 'an old save: a title somebody chose is "unknown" (held, not marked), a launch title is nobody\'s', JSON.stringify(by));
    await S.panes.resume('0000000000000a01', {});
    const kept = S.ui.rename('0000000000000a01', 'Auto', { auto: true });
    ok(!kept.ok && HELD.test(kept.error) && S.ui.meta('0000000000000a01').title === 'Fix login redirect' && S.ui.meta('0000000000000a01').titleBy === 'unknown' && S.ui.list().find((x) => x.id === '0000000000000a01').titleBy === 'unknown', 'an old save\'s title is left untouched by every automatic path', JSON.stringify(kept));
    ok(S.ui.rename('0000000000000a01', 'Login fix').ok && S.ui.meta('0000000000000a01').titleBy === 'person', 'until the person renames it (then it is theirs)');
    await S.panes.resume('0000000000000a02', {});
    ok(S.ui.rename('0000000000000a02', 'First title', { auto: true }).ok && S.ui.meta('0000000000000a02').titleBy === 'auto', 'an old save with a launch title is still named: an unnamed chat gets its first automatic title');
    await S.panes.resume('0000000000000a03', {});
    ok(S.ui.rename('0000000000000a03', 'Picked up again', { auto: true }).ok, '"Chat (resumed)" is a launch title too');
    await S.panes.resume('0000000000000a04', {});
    await sleep(500);
    ok(S.terms.list().find((x) => x.id === '0000000000000a04').title === 'Deploy box' && S.terms.meta('0000000000000a04').titleBy === 'unknown', 'an old save\'s terminal keeps its title against Claude Code\'s', JSON.stringify(S.terms.list().find((x) => x.id === '0000000000000a04')));
    const olet = S.terms.letClaudeName('0000000000000a04');
    ok(olet.ok && S.terms.meta('0000000000000a04').titleBy === 'auto', 'or until they say "Let Claude name it"', JSON.stringify(olet));

    // ── A chat rebuilt under its id by someone with a name of their own (a factory run restarting its chat) ──
    const f = await S.ui.create('proj', { id: '00000000000fac01', title: 'Factory: Stage A', background: true });
    S.ui.rename(f.id, 'The Stage A run');
    S.ui.close(f.id);
    await stop(S);
    S = boot();
    const f2 = await S.ui.create('proj', { id: '00000000000fac01', title: 'Factory: Stage A', background: true });
    ok(f2.ok && S.ui.meta('00000000000fac01').title === 'The Stage A run' && S.ui.meta('00000000000fac01').titleBy === 'person' && !S.ui.rename('00000000000fac01', 'Auto', { auto: true }).ok, 'a chat started again under its id with a name of the caller\'s keeps the title the person typed, and the hold', JSON.stringify(S.ui.meta('00000000000fac01')));
    await S.ui.letClaudeName('00000000000fac01');
    S.ui.close('00000000000fac01'); await sleep(100);
    const f3 = await S.ui.create('proj', { id: '00000000000fac01', title: 'Factory: Stage A', background: true });
    ok(f3.ok && S.ui.meta('00000000000fac01').title === 'Factory: Stage A' && S.ui.meta('00000000000fac01').titleBy === '', 'given back to Claude, the next start takes the caller\'s name again', JSON.stringify(S.ui.meta('00000000000fac01')));
    const g = await S.ui.create('proj', { title: 'Nightly report' });
    ok(S.ui.meta(g.id).titleBy === '' && S.ui.rename(g.id, 'Report for Tuesday', { auto: true }).ok, 'a title a caller gives without saying whose it is (a schedule\'s) is not held, as before');
    await stop(S);
  }

  // ── A conversation picked up again comes with its title ──
  // Closing a chat and resuming its conversation (the session chooser) made
  // a new chat called "Chat", so Claude's next automatic title replaced the
  // name the person had typed for it. It now starts with the title recorded
  // for the conversation (chat-title-store.js), and who named it.
  {
    const { chatTitleStore } = await import('../src/chat-title-store.js');
    const SID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';   // the stand-in claude's session id
    const row = () => chatTitleStore().labelOf(SID);      // what the chooser shows for it
    const chat = (id) => S.ui.list().find((x) => x.id === id);
    const turn = async (id) => { S.ui.sendMessage(id, 'Write the release notes for version two of the app'); await until(() => chat(id).sessionId === SID && chat(id).agentState === 'idle'); await sleep(60); };
    S = boot();
    const a = await S.ui.create('proj', { title: 'Chat', sessionMode: 'new' });
    ok(a.ok && chat(a.id).title === 'Chat' && chat(a.id).titleBy === '' && !S.ui.meta(a.id).titleHeld, 'a new session starts unnamed, as before', JSON.stringify(chat(a.id)));
    await turn(a.id);
    S.ui.rename(a.id, 'My typed name');
    S.ui.close(a.id);
    await sleep(120);
    // Resumed from the chooser: the client sends a launch title and does not say who named it.
    const b = await S.ui.create('proj', { title: 'Chat (resumed)', sessionMode: 'resume', resumeId: SID });
    ok(b.ok && b.id !== a.id && chat(b.id).title === 'My typed name' && chat(b.id).titleBy === 'person' && S.ui.meta(b.id).titleHeld, 'a resumed conversation with a typed title opens under it, still the person\'s', JSON.stringify(chat(b.id)));
    await turn(b.id);
    const tried = await autoPaths(S, b.id);
    ok(!tried.direct.ok && HELD.test(tried.direct.error) && tried.title === 'My typed name' && row() === 'My typed name', 'an automatic rename is refused: the chat and its row in the chooser both show the typed title', JSON.stringify({ tried, row: row() }));
    // The person gives it back, Claude names it, the chat is closed.
    await S.ui.letClaudeName(b.id);
    ok(S.ui.rename(b.id, 'Release notes', { auto: true, long: 'Write the release notes for version two' }).ok && row() === 'Write the release notes for version two', 'given back, it is Claude\'s to name again');
    S.ui.close(b.id);
    await sleep(120);
    const c = await S.ui.create('proj', { title: 'Chat (resumed)', sessionMode: 'resume', resumeId: SID });
    ok(c.ok && chat(c.id).title === 'Release notes' && chat(c.id).longTitle === 'Write the release notes for version two' && chat(c.id).titleBy === 'auto' && !S.ui.meta(c.id).titleHeld, 'a resumed conversation with an automatic title shows it at once, as Claude\'s', JSON.stringify(chat(c.id)));
    const next = S.ui.rename(c.id, 'Upgrade guide', { auto: true, long: 'Write the upgrade guide for version two' });
    ok(next.ok && chat(c.id).title === 'Upgrade guide' && row() === 'Write the upgrade guide for version two', 'and may be renamed by Claude, in the chat and in the chooser', JSON.stringify(next));
    S.ui.close(c.id);
    await sleep(120);
    // A caller that names the chat itself, or says who named it, is believed over the record.
    const d = await S.ui.create('proj', { title: 'Nightly report', sessionMode: 'resume', resumeId: SID });
    ok(d.ok && chat(d.id).title === 'Nightly report' && chat(d.id).titleBy === '', 'a caller that gives the chat a name of its own keeps it');
    S.ui.close(d.id);
    await sleep(120);
    const e = await S.ui.create('proj', { title: 'Chat', titleBy: '', sessionMode: 'resume', resumeId: SID });
    ok(e.ok && chat(e.id).title === 'Chat' && chat(e.id).titleBy === '', 'so does a pane coming back, which says who named its title');
    await stop(S);
  }

  // ── No automatic path is allowed to rename as the person ──
  {
    const web = readFileSync(new URL('../src/webapp.js', import.meta.url), 'utf8');
    const calls = [...web.matchAll(/claude(Ui|Terminals)\.rename\(([^\n]*)/g)].map((m) => m[0]);
    const asPerson = calls.filter((x) => !/auto: true/.test(x));
    ok(calls.length >= 5 && asPerson.length === 2 && asPerson.every((x) => /body\.title\)/.test(x)), 'in webapp.js only the two rename routes a client calls rename as the person; rename_chat, the namer and the title watcher all say auto', asPerson.join(' | '));
    ok(/if \(!m \|\| m\.collaborator \|\| m\.titleHeld \|\| isDefaultTitle\(m\.title\)\) return;/.test(web) && /if \(!now \|\| now\.titleHeld \|\| now\.title !== m\.title\) return;/.test(web), 'the title watcher does not even ask for a title that is held');
    ok(/claudeUi\?\.onTitle\?\.\(saveTitles\);/.test(web) && /claudeTerminals\?\.onTitle\?\.\(saveTitles\);/.test(web) && /const saveTitles = \(\) => \{ try \{ panes\.snapshot\(\); \}/.test(web), 'webapp.js writes the pane records down when a chat\'s or a terminal\'s title changes');
    ok((web.match(/if \(isConfined\(principal\)\) return json\(res, \{ ok: false, error: 'Only the owner can give a title back to Claude\. Rename it instead\.' \}, 403\);/g) || []).length === 2, 'both auto-title routes refuse a collaborator\'s request');
    ok(/currentTitle: \(id\) => \{ const m = claudeUi && claudeUi\.meta\(id\); return m && !m\.collaborator && !m\.titleHeld \? m\.title : null; \}/.test(web), 'the namer is given no title for a chat whose title is held');
    const pageJs = readFileSync(new URL('../app/vendor/crundi-chat-page.js', import.meta.url), 'utf8');
    const htmlJs = readFileSync(new URL('../src/webapp-html.js', import.meta.url), 'utf8');
    ok(/showRow\('autotitle', \(meta\.titleBy === 'person' \|\| meta\.titleBy === 'unknown'\) && !meta\.collaborator\)/.test(pageJs) && /meta\.collaborator = !!s\.collaborator;/.test(pageJs), 'the compact chat page does not offer it in a collaborator\'s chat');
    ok(/userRole !== 'collaborator' && !t\.collaborator; \}/.test(htmlJs), 'nor does the main page');
    const { CAPABILITIES } = await import('../src/client-version.js');
    ok(CAPABILITIES.includes('title-by'), 'the server lists the capability title-by');
  }
}

console.log(failed ? `\n${failed} FAILED` : '\nAll chat-title checks passed.');
process.exit(failed ? 1 : 0);
