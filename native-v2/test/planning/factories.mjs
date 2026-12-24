import { execSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Factories (run by test/planning.mjs), ported from
// native-gpui/test/planning/factories.mjs. The Factories tab (one screen:
// the start form, the saved factories with their templates, the runs and the
// triggers; Cleanup and a trigger over it), the editor and the live graph
// (tab and panel), the panel's earlier runs and triggers. A run is
// started for real: start the test server with tools/stub-server.sh (its
// `claude` is the stand-in, so the Manager's chat opens and no real Claude
// is spent). Without it the run's checks are skipped.

let T;
const F = (p) => p.planningArea?.factories;
const V = (p) => F(p)?.viewer;
const E = (p) => F(p)?.editor;
const D = (p) => F(p)?.dialogs;
const fx = (...a) => T.act('factories-act', ...a);
const fe = (...a) => T.act('factories-edit', ...a);
// The open confirm or prompt (the widgets' ask layer): the driver's "dialog".
const DLG = (p) => p.dialog || F(p)?.dialog;
const answer = (ok, v = '') => T.ui('dialog-answer', ok ? 'true' : 'false', v);

export async function run(T_, t) {
  T = T_;
  const projDir = `/tmp/crundi-devtest-${new URL(T.SERVER).port}/proj`;
  // ── The Library: no factories of our own yet, the templates ──
  await T.ui('tab', 'factories');
  const lib = await T.until('the library loads with the templates', (p) => F(p)?.view === 'library' && !F(p).library.loading && F(p).library.empty && F(p).library.templates.length >= 3);
  t.check('the templates name their team', F(lib)?.library.templates.every((x) => x.team.length > 0), F(lib)?.library.templates);
  await sleep(300); await T.snap('planning', 'factories-library-empty');
  // (The pan's or the load's last frames land first: F105/F122.)
  await T.settle(500, 6000);
  const still = T.frames.mark();
  await sleep(1500);
  t.check('the idle library draws no frames', T.frames.since(still).frames === 0, T.frames.since(still));

  // Use a template: it is copied and opens in the editor.
  await fx('use-template', 'tpl_pair');
  const ed = await T.until('the template opens in the editor', (p) => F(p)?.sub === 'editor' && E(p)?.state === 'ok' && E(p).nodes.length >= 5 && E(p).pane?.mode === 'settings', 30000);
  const mgr = E(ed).nodes.find((n) => n.kind === 'manager');
  t.check('the Manager step has Finish among its outputs', mgr && mgr.outs.some((o) => o.label === 'Finish'), mgr);
  await sleep(300); await T.snap('planning', 'factories-editor');

  // Select a step and rename it: Unsaved, then Saved; undo.
  const emp = E(ed).nodes.find((n) => n.kind === 'employee');
  await T.act('factories-node-click', 'e', emp.id);
  await T.until('the step inspector', (p) => E(p).pane?.mode === 'node' && E(p).pane.kindLabel === 'Employee' && E(p).sel === 'node:' + emp.id);
  await fe('ed', 'label', 'Build it');
  await T.until('the label shows and it is unsaved', (p) => E(p).nodes.find((n) => n.id === emp.id)?.title === 'Build it' && E(p).saveLabel === 'Unsaved' && E(p).canUndo);
  await T.until('saved after a moment', (p) => E(p).saveLabel === 'Saved', 8000);
  await fx('e-undo');
  await T.until('undo puts the name back', (p) => E(p).nodes.find((n) => n.id === emp.id)?.title !== 'Build it' && E(p).canRedo);
  await fx('e-redo');
  await T.until('redo again', (p) => E(p).nodes.find((n) => n.id === emp.id)?.title === 'Build it');
  // Move it on the canvas (snapped to the grid).
  const before = E(await T.props()).nodes.find((n) => n.id === emp.id);
  await T.act('factories-node-move', emp.id, '37', '0');
  await T.until('the step moved by the grid', (p) => { const n = E(p).nodes.find((x) => x.id === emp.id); return n && n.x !== before.x && n.x % 16 === 0; });
  // The Team pane, a person, the Issues pane.
  await fx('e-tab', 'team');
  await T.until('the Team lists the Manager and the people', (p) => E(p).pane?.mode === 'team' && E(p).pane.people.length >= 2);
  await fx('e-person', 'manager');
  await T.until('the Manager\'s persona', (p) => E(p).pane?.mode === 'person' && E(p).pane.persona.length > 20);
  await sleep(300); await T.snap('planning', 'factories-editor-team');
  await fx('e-tab', 'issues');
  await T.until('the Issues pane says it can run', (p) => E(p).pane?.mode === 'issues' && E(p).pane.issuesTitle === 'Ready to run');
  await fx('e-back');
  await T.until('Back saves and shows the library', (p) => F(p).sub === '' && F(p).library.factories.length === 1);

  // New factory: a name, the skeleton (Task, Manager, Result); add a person and wire them.
  await fx('new');
  await T.until('New factory asks for a name', (p) => DLG(p)?.fields?.[0]?.value === 'New factory');
  await sleep(300); await T.snap('planning', 'factories-new-prompt');
  await answer(true, 'Two step');
  const sk = await T.until('the skeleton opens', (p) => E(p)?.state === 'ok' && E(p).name === 'Two step' && E(p).nodes.length === 3);
  const skm = E(sk).nodes.find((n) => n.kind === 'manager');
  await fx('e-add', 'employee:');
  await T.until('adding someone new opens the Team', (p) => E(p).nodes.length === 4 && E(p).tab === 'team');
  await fx('e-add-person', 'fullstack');
  const withDev = await T.until('the new person is on the step', (p) => E(p).people.includes('Developer') && E(p).nodes.some((n) => n.kind === 'employee' && n.title === 'Developer'));
  const dev = E(withDev).nodes.find((n) => n.kind === 'employee');
  const c1 = await T.act('factories-connect', skm.id, 'out', dev.id);
  t.check('the Manager hands work to the developer', c1?.ok, c1);
  await T.act('factories-connect', dev.id, 'out', skm.id);
  await T.until('back to the Manager closes a loop: a round limit, said once', (p) => E(p).edges.some((e) => e.label === 'max 3') && /closes a loop/.test(E(p).toast));
  const bad = await T.act('factories-connect', skm.id, 'out', skm.id);
  t.check('a step cannot connect to itself', bad?.ok === false, bad);
  const loop = E(await T.props()).edges.find((e) => e.label === 'max 3');
  await T.act('factories-edge-click', loop.id);
  await T.until('the connection inspector', (p) => E(p).pane?.mode === 'edge' && E(p).pane.rounds === '3');
  await fe('ed', 'rounds', '5');
  await T.until('the round limit changes', (p) => E(p).edges.some((e) => e.label === 'max 5'));
  await T.until('it saves and checks out', (p) => E(p).saveLabel === 'Saved' && !E(p).draft, 10000);
  // The Dry run walks the flow without Claude (the engine, here): the Manager has the work, hands it on.
  await fx('e-tab', 'dry');
  await fx('e-dry-start');
  const dr = await T.until('the dry run starts with someone at work', (p) => E(p).dry?.on && E(p).dry.tokens.length >= 1);
  await fx('e-dry-handoff', E(dr).dry.tokens[0].id, '');
  await T.until('a handoff moves it on and is logged', (p) => E(p).dry.log.some((l) => /handed off/.test(l)) && E(p).dry.handoffs >= 1);
  await fx('e-dry-end');
  await T.until('End leaves the dry run', (p) => E(p).dry && !E(p).dry.on);
  // The '/' skills menu in the description (when this machine has skills).
  await fx('e-settings');
  await T.until('the factory settings', (p) => E(p).pane?.mode === 'settings');
  await T.act('factories-slash', 'description', 'Use /');
  const sl = await T.props();
  if (E(sl).slash?.items?.length) {
    const sk = E(sl).slash.items[0];
    await T.act('factories-slash-pick', sk);
    await T.until('picking a skill writes its name', (p) => !E(p).slash && E(p).pane?.mode === 'settings');
  }
  await sleep(300); await T.snap('planning', 'factories-editor-new');
  await fx('e-back');
  const two = await T.until('two factories in the library', (p) => F(p).sub === '' && F(p).library.factories.length === 2);
  await sleep(300); await T.snap('planning', 'factories-library');

  // Runs: none yet.
  await fx('view', 'runs');
  await T.until('No runs yet', (p) => F(p).view === 'runs' && !F(p).runs.loading && F(p).runs.items.length === 0);

  // ── Start a factory: the change request ──
  writeFileSync(`${projDir}/not-committed.txt`, 'x');
  try { execSync('git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init', { cwd: projDir }); } catch { /* already a repo */ }
  const pair = F(two).library.factories.find((f) => f.name !== 'Two step');
  await fx('view', 'library');
  await fx('start-one', pair.id);
  const st = await T.until('the start form: project, factory, the change request, the precheck', (p) => D(p)?.start?.open && !D(p).start.loading && D(p).start.sections.length >= 3
    && D(p).start.branch === 'main' && F(p).pointerModal, 20000);
  t.check('it starts from the factory picked', D(st)?.start.factories[D(st).start.factory] === pair.name, D(st)?.start);
  // Not everything is committed: said, and it starts all the same.
  t.check('uncommitted changes are said before the start', D(st)?.start.goEnabled && D(st).start.info.some((x) => x.kind === 'warn' && /uncommitted changes/.test(x.text)), D(st)?.start);
  // A picture pasted in the change request attaches, named as the web names
  // it (pasted-<time>-<n>.png); its x takes it off again.
  await T.act('factories-clip-image', 'start|title');
  await T.key('v', ['control']);
  await T.until('a pasted picture attaches as pasted-….png', (p) => D(p).start.files.length === 1 && /^pasted-\d+-\d+\.png$/.test(D(p).start.files[0]) && D(p).start.title === '');
  await fx('st-unattach', '0');
  await T.until('its x takes it off', (p) => D(p).start.files.length === 0);
  await fx('st-go');
  await T.until('Start without a title asks for one', (p) => D(p).start.titleBad);
  await fe('start', 'title', 'Add a health check');
  for (const s of D(st).start.sections) await fe('start', 'sec:' + s.id, s.id === 'done' ? 'GET /health answers 200' : 'Something about ' + s.label);
  await sleep(300); await T.snap('planning', 'factories-start');
  await fx('st-go');
  // "/health" in the text reads as a skill the project does not have: said, with Start anyway.
  await T.until('a missing skill is named, with Start anyway', (p) => D(p).start.info.some((x) => /names skill the project does not have: \/health/.test(x.text)) && D(p).start.info.some((x) => x.kind === 'anyway'), 20000);
  await fx('st-go', 'anyway');
  const started = await T.until('the run starts and its live graph opens', (p) => !D(p).start.open && F(p).sub === 'viewer' && V(p)?.state === 'ok' && V(p).nodes.length >= 5, 40000);
  if (!started) { const p = await T.props(); console.log('start form:', JSON.stringify(D(p)?.start), 'sub:', F(p)?.sub, 'viewer:', JSON.stringify(V(p))?.slice(0, 400), 'toast:', JSON.stringify(p.toast)); t.check('(the run could not start: is the server started with tools/stub-server.sh?)', false); return; }
  t.check('the graph has the Manager at work (or starting)', V(started).nodes.some((n) => n.kind === 'manager'), V(started).nodes.map((n) => n.kind));
  await T.until('the timeline has the start', (p) => V(p).timeline.some((x) => x.main === 'Started'), 20000);
  await T.until('the run pane lists the task and the branch', (p) => V(p).kv.some((x) => x[0] === 'Task' && x[1].includes('Add a health check')) && V(p).kv.some((x) => x[0] === 'Branch'));
  await sleep(300); await T.snap('planning', 'factories-run');
  // A step's pane, the timeline tab.
  await T.act('factories-node-click', 'v', V(started).nodes.find((n) => n.kind === 'manager').id);
  await T.until('the step pane', (p) => V(p).sel && /working|not reached|done|waiting|deciding/.test(V(p).now));
  await fx('v-tab', 'timeline');
  await T.until('the timeline tab', (p) => V(p).tab === 'timeline');
  // The replay slider: to the first event, then back to live.
  const ev = V(await T.props()).events;
  if (ev > 1) {
    await T.act('factories-slider', '1');
    const r1 = await T.until('the slider replays the first event', (p) => !V(p).live && V(p).at === 1);
    // The run as it was then (the journal folded): the token still at Start, none invented.
    const act1 = V(r1).nodes.filter((n) => n.active);
    t.check('at the first event the one token is at Start', act1.length === 1 && act1[0].kind === 'start', V(r1).nodes.map((n) => [n.kind, n.active, n.token]));
    const begin = V(r1).timeline.find((x) => x.main === 'The Manager got the task');
    if (begin) {
      await T.act('factories-slider', String(begin.i));
      const r2 = await T.until('replayed to the Manager getting the task', (p) => V(p).at === begin.i);
      t.check('then the Manager has it, and Start does not', V(r2).nodes.find((n) => n.kind === 'manager')?.active && !V(r2).nodes.find((n) => n.kind === 'start')?.active, V(r2).nodes.map((n) => [n.kind, n.active, n.token]));
    }
    // (Its end now: the run may have logged more since.)
    await T.act('factories-slider', String(V(await T.props()).events));
    await T.until('at its end it is live again', (p) => V(p).live);
  }
  await fx('v-tab', 'run');
  await fx('v-unselect');

  // A person's transcript is their live chat (the web's chat page in a
  // frame): the conversation from the server's replay on subscribe, live as
  // it changes, and its message box.
  const rid = V(await T.props()).runId;
  const got = await T.api.http('GET', `/api/factory-runs/get?id=${encodeURIComponent(rid)}`);
  const mchat = got.body?.run?.managerChatId;
  t.check('the run has the Manager\'s chat', !!mchat, got.body);
  if (mchat) {
    const TR = (p) => V(p).transcript;
    await T.act('factories-transcript', mchat, 'Manager', 'sheet');
    const s1 = await T.until('the transcript shows the chat, its history', (p) => TR(p).open && TR(p).stores?.[0]?.id === mchat && TR(p).stores[0].rows > 0, 20000);
    if (s1) {
      const rows0 = TR(s1).stores[0].rows;
      await T.act('factories-transcript-send', 'Hello from the graph');
      await T.until('a message from its box, and the reply, show live', (p) => TR(p).stores[0].rows >= rows0 + 2 && TR(p).stores[0].state !== 'working', 30000);
      await sleep(300); await T.snap('planning', 'factories-transcript');
      // The page's header (#cp-head, F188): the chat's mark (its initials on
      // the project's colours, or the project's icon), ⋯ with Rename chat,
      // Stop Claude (only while it works) and Open in Crundi; renaming in the head.
      const H = (p) => TR(p).stores[0].head;
      const h0 = H(await T.props());
      t.check('the header has the chat\'s mark', h0 && (h0.icon || /^[A-Z0-9]{1,2}$/.test(h0.mark)), h0);
      await T.act('factories-transcript-head', 'menu');
      const mn = await T.until('⋯ opens the page\'s menu', (p) => p.planningArea?.menu?.items?.length >= 3);
      const ids = (mn?.planningArea.menu.items || []).map((i) => i.id);
      t.check('…with Rename chat, Stop Claude and Open in Crundi', ['rename', 'stop', 'open'].every((x) => ids.includes(x)), mn?.planningArea.menu);
      t.check('…Stop Claude off while Claude is not working', mn?.planningArea.menu.items.find((i) => i.id === 'stop')?.enabled === (H(mn).state === 'working'), mn?.planningArea.menu);
      await T.ui('menu-pick', 'none');
      await T.act('factories-transcript-head', 'rename', 'Renamed in the head');
      await T.until('a rename in the head renames the chat', (p) => H(p).title === 'Renamed in the head', 15000);
      await T.act('factories-transcript-head', 'rename-escape', 'Not this');
      await sleep(800);
      t.check('…Escape keeps the name', H(await T.props()).title === 'Renamed in the head');
      t.check('no secret requests: no approval cards', (H(await T.props()).asks?.cards || []).length === 0, H(await T.props()).asks);
      // F210: each card starts with an empty box, its word from the lock; a
      // PIN typed for one request never stays for the next.
      {
        const rq = (id, lock, name) => ({ id, lock, secretName: name, secretId: 's-' + id, kind: 'read', reason: 'test', project: '', sessionId: '' });
        const A = (p) => H(p).asks || {};
        await T.act('factories-transcript-head', 'ask-set', JSON.stringify([rq('rqa', 'pin', 'Alpha')]));
        const a1 = await T.until('a secret request: its card, armed, the box saying PIN', (p) => A(p).cards?.[0]?.armed && A(p).placeholder === 'PIN', 6000);
        t.check('…the box empty', A(a1).pin === '', A(a1));
        // F216: the cards are drawn, with their height (not 0 px).
        await T.until('…the card drawn with its height', (p) => A(p).h > 40, 6000);
        // F224: the whole card shows (its PIN box, Approve, Reject), not cut off.
        await T.until('…the whole card shows, not cut off', (p) => A(p).clipped === false && A(p).h > 100, 6000);
        await sleep(300); await T.snap('planning', 'factories-transcript-ask-1');
        // F222: the PIN box takes 6 characters at most.
        await T.act('factories-transcript-head', 'ask-type', '1234567');
        await sleep(300);
        t.check('…the PIN box takes no more than 6 characters', A(await T.props()).pin === '', A(await T.props()));
        await T.act('factories-transcript-head', 'ask-type', '123456');
        await T.until('…the PIN typed', (p) => A(p).pin === '123456');
        // F217: a wrong PIN says why and empties the box for the next try.
        await T.act('factories-transcript-head', 'ask-approve');
        const aw = await T.until('a wrong PIN: the card says why', (p) => A(p).error && A(p).cards?.[0]?.armed, 8000);
        t.check('…and the box is empty', A(aw).pin === '', A(aw));
        // Two requests: both cards drawn, taller than one.
        const h1 = A(aw).h;
        await T.act('factories-transcript-head', 'ask-set', JSON.stringify([rq('rqa', 'pin', 'Alpha'), rq('rqc', 'pin', 'Gamma')]));
        await T.until('two requests: both cards drawn, taller than one', (p) => A(p).cards?.length === 2 && A(p).h > h1 + 40, 6000);
        await T.until('…both whole, the second not cut off', (p) => A(p).cards?.length === 2 && A(p).clipped === false, 6000);
        await sleep(300); await T.snap('planning', 'factories-transcript-ask-2');
        await T.act('factories-transcript-head', 'ask-type', '123456');
        await T.until('…the PIN typed', (p) => A(p).pin === '123456');
        await T.act('factories-transcript-head', 'ask-set', JSON.stringify([rq('rqb', 'passphrase', 'Beta')]));
        const a2 = await T.until('the next request armed by itself', (p) => A(p).cards?.[0]?.id === 'rqb' && A(p).cards[0].armed, 6000);
        t.check('…its box empty: the PIN typed before is gone', A(a2).pin === '', A(a2));
        t.check('…saying Passphrase for a passphrase lock', A(a2).placeholder === 'Passphrase', A(a2));
        await T.act('factories-transcript-head', 'ask-type', 'a passphrase');
        await T.act('factories-transcript-head', 'ask-reject', 'rqb');
        const a3 = await T.until('Reject empties the box', (p) => A(p).pin === '', 6000);
        t.check('…the box empty after Reject', A(a3).pin === '', A(a3));
        // F229: after an approve the next card is armed, whichever comes
        // first, the server's push or the POST's answer.
        // (The server's own list, loaded a moment late, can replace the one set here:
        // set again until it holds.)
        const two = (p) => A(p).cards?.length === 2 && A(p).cards[0].id === 'rqd' && A(p).cards[0].armed;
        for (let i = 0; i < 3; i++) {
          await T.act('factories-transcript-head', 'ask-set', JSON.stringify([rq('rqd', 'pin', 'Delta'), rq('rqe', 'pin', 'Epsilon')]));
          await sleep(500);
          if (two(await T.props())) break;
        }
        await T.until('two requests, the first armed', two, 6000);
        await T.act('factories-transcript-head', 'ask-set', JSON.stringify([rq('rqe', 'pin', 'Epsilon')]));
        await T.until('the push first: the next card armed', (p) => A(p).cards?.[0]?.id === 'rqe' && A(p).cards[0].armed, 6000);
        await T.act('factories-transcript-head', 'ask-approved', 'rqd');
        await sleep(300);
        t.check('…the approve\'s answer after it leaves the next card armed', A(await T.props()).cards?.[0]?.armed === true, A(await T.props()));
        await T.act('factories-transcript-head', 'ask-set', JSON.stringify([rq('rqd', 'pin', 'Delta'), rq('rqe', 'pin', 'Epsilon')]));
        await T.until('again two requests, the first armed', (p) => A(p).cards?.length === 2 && A(p).cards.some((c) => c.armed), 6000);
        await T.act('factories-transcript-head', 'ask-approved', 'rqd');
        await T.act('factories-transcript-head', 'ask-set', JSON.stringify([rq('rqe', 'pin', 'Epsilon')]));
        const a5 = await T.until('the answer first, then the push: the next card armed', (p) => A(p).cards?.length === 1 && A(p).cards[0].id === 'rqe' && A(p).cards[0].armed, 6000);
        t.check('…its box empty, saying PIN', A(a5).pin === '' && A(a5).placeholder === 'PIN', A(a5));
        await T.act('factories-transcript-head', 'ask-set', '[]');
        await T.until('…no requests: no cards', (p) => (A(p).cards || []).length === 0);
      }
    }
    await fx('chat-close');
    await T.until('closed, the transcript lets go of the chat', (p) => !TR(p).open && TR(p).views.length === 0);
  }

  // The list while the run goes on: the project's form says so and opens it.
  await fx('v-back');
  const on = await T.until('one at a time: the form names the run that is going, with Open it', (p) => F(p).sub === '' && D(p).column.goEnabled === false && D(p).column.info.some((x) => /already running here/.test(x.text)) && D(p).column.info.some((x) => x.kind === 'open' && x.id === rid), 20000);
  t.check('…and Recent runs has it, by its own line', F(on)?.runs.items.length === 1 && F(on).runs.items[0].line.length > 0 && /^Today \d\d:\d\d/.test(F(on).runs.items[0].meta), F(on)?.runs);
  await sleep(300); await T.snap('planning', 'factories-list-live');
  await T.settle(500, 6000);
  await heldStill(t, 'the list, while a run goes on');
  await fx('st-open-active', rid);
  await T.until('Open it shows the run', (p) => F(p).sub === 'viewer' && V(p)?.runId === rid);

  // The project's Factory panel: the live graph, Follow and Details.
  await T.act('open-pane', 'factory');
  await T.ui('tab', 'workbench');
  const pl = await T.until('the panel is the run\'s live graph', (p) => F(p).panel.state === 'live' && V(p)?.panel && V(p).state === 'ok' && V(p).follow, 20000);
  t.check('the panel has no Back', pl && V(pl).panel, pl && V(pl));
  await fx('v-drawer');
  await T.until('Details opens the drawer', (p) => V(p).drawer);
  await T.until('the graph is fitted to the panel', (p) => V(p).zoom > 0 && V(p).nodes.length >= 5);
  await sleep(300); await T.snap('planning', 'factories-panel-live');
  await fx('v-drawer');

  // Stop it: asked first; the panel then offers a new start, the earlier run, triggers.
  await fx('v-stop');
  await T.until('Stop asks first', (p) => /Stop this factory/.test(DLG(p)?.message || ''));
  await answer(true);
  const idle = await T.until('stopped: the panel shows the start, the earlier run and Triggers', (p) => F(p).panel.state === 'idle' && F(p).panel.earlier.length === 1 && F(p).panel.earlier[0].chip === 'Stopped', 30000);
  t.check('the earlier run is the one stopped', F(idle)?.panel.earlier[0].task.includes('Add a health check'), F(idle)?.panel);

  // A trigger: when a card enters To do.
  await fx('trigger', '');
  const tr = await T.until('New trigger: kanban, To do, the card\'s title as the CR\'s', (p) => D(p).trigger.open && !D(p).trigger.loading && D(p).trigger.title === 'New trigger' && D(p).trigger.crTitle === '{{card.title}}'
    && D(p).trigger.sections.some((s) => s.id === 'goal' && s.value === '{{card.description}}'), 20000);
  t.check('a new trigger waits its turn', D(tr)?.trigger.busy === 1, D(tr)?.trigger);
  await fe('trig', 'name', 'Cards to the team');
  await sleep(300); await T.snap('planning', 'factories-trigger');
  await fx('tr-save');
  await T.until('saved: the panel lists it, Triggers open', (p) => !D(p).trigger.open && F(p).panel.triggersOpen && F(p).panel.triggers.some((x) => x.name === 'Cards to the team' && x.task === 'When a card enters To do'), 20000);
  await sleep(300); await T.snap('planning', 'factories-panel');

  // Back in the tab: Runs lists the stopped run; Cleanup its worktree.
  await T.ui('tab', 'factories');
  await fx('v-back');
  await fx('view', 'runs');
  await T.until('Runs lists the run, stopped', (p) => F(p).runs.items.length === 1 && F(p).runs.items[0].chip === 'Stopped' && /^Today \d\d:\d\d · \d/.test(F(p).runs.items[0].meta));
  await theTriggers(t, pair);
  await fx('view', 'cleanup');
  const cl = await T.until('Cleanup lists the stopped run\'s worktree', (p) => F(p).view === 'cleanup' && !F(p).cleanup.loading && F(p).cleanup.items.length >= 1, 20000);
  t.check('it says what it is', /Worktree of a stopped run|Kept branch/.test(F(cl)?.cleanup.items[0].title || ''), F(cl)?.cleanup);
  await sleep(300); await T.snap('planning', 'factories-cleanup');
  await fx('cleanup-delete');
  await T.until('Delete selected without a pick says so', (p) => /Choose what to delete first/.test(JSON.stringify(p.toast || '')));
  // What is picked, and what would be lost with it, is asked first.
  const left = F(cl).cleanup.items.length, gone = F(cl).cleanup.items[0].id;
  await fe('cleanup', 'pick:' + gone, '1');
  await T.until('one is picked', (p) => F(p).cleanup.items.some((x) => x.id === gone && x.picked));
  await fx('cleanup-delete');
  const lose = await T.until('it asks, and says what is lost', (p) => /^Delete/.test(DLG(p)?.title || '') && DLG(p).danger && DLG(p).intro.length > 10);
  await sleep(300); await T.snap('planning', 'factories-cleanup-ask');
  await answer(true);
  await T.until('deleted: it is off the list', (p) => !DLG(p) && !F(p).cleanup.loading && F(p).cleanup.items.length === left - 1 && !F(p).cleanup.items.some((x) => x.id === gone), 20000);
  if (!lose) console.log('dialog:', JSON.stringify(DLG(await T.props())));
  await T.key('Escape');
  await T.until('Escape closes Cleanup; the list is under it', (p) => !F(p).cleanup.open && F(p).view === 'library');
  // A plain refusal of a save is shown whole (fe2e4a70), as the branches' one would be: here the factory is deleted elsewhere while open.
  await fx('view', 'library');
  const tw = F(await T.until('the library again', (p) => F(p).view === 'library' && F(p).library.factories.length === 2)).library.factories.find((f) => f.name === 'Two step');
  await fx('edit', tw.id);
  const twe = await T.until('Two step opens in the editor', (p) => F(p).sub === 'editor' && E(p)?.state === 'ok' && E(p).name === 'Two step');
  await T.api.http('POST', '/api/factories', { action: 'delete', id: tw.id });
  await T.act('factories-node-click', 'e', E(twe).nodes.find((n) => n.kind === 'employee').id);
  await fe('ed', 'label', 'Gone elsewhere');
  await T.until('the server\'s refusal is shown whole', (p) => E(p).saveLabel === 'Not saved' && E(p).toast === 'Factory not found', 10000);
  // Export and Duplicate save first: refused, they say so, and why.
  await fx('export', tw.id);
  await T.until('Export says Not exported, with the reason', (p) => /Not exported: .*Factory not found/.test(JSON.stringify(p.toast || '')), 8000);
  await fx('copy', tw.id);
  await T.until('Duplicate says Not copied, with the reason', (p) => /Not copied: .*Factory not found/.test(JSON.stringify(p.toast || '')), 8000);
  // Back closes only what is saved: it says why it is not, and offers to stay.
  await fx('e-back');
  await T.until('Back asks before it lets go of an edit', (p) => F(p).sub === 'editor' && DLG(p)?.title === 'Leave without saving?' && /Factory not found/.test(DLG(p).intro) && DLG(p).ok === 'Leave without saving' && DLG(p).cancel === 'Stay');
  await sleep(300); await T.snap('planning', 'factories-editor-leave');
  await answer(false);
  await T.until('Stay keeps the editor and the words', (p) => !DLG(p) && F(p).sub === 'editor' && E(p).saveLabel === 'Not saved' && E(p).nodes.some((n) => n.title === 'Gone elsewhere'));
  await fx('e-back');
  await T.until('…asked again', (p) => !!DLG(p));
  await answer(true);
  await T.until('Leave without saving shows the library', (p) => F(p).sub === '' && F(p).view === 'library' && F(p).library.factories.length === 1);
  // Saved by someone else meanwhile: nothing of it is sent until it is reloaded.
  const own = F(await T.props()).library.factories[0];
  await fx('edit', own.id);
  await T.until('the other factory opens', (p) => F(p).sub === 'editor' && E(p)?.state === 'ok' && E(p).id === own.id);
  const srv = await T.api.http('GET', `/api/factories/get?id=${own.id}`);
  await T.api.http('POST', '/api/factories', { action: 'save', id: own.id, definition: { ...srv.body.factory, name: 'Named elsewhere' }, baseVersion: srv.body.factory.version });
  await fe('ed', 'name', 'Named here');
  await T.until('it says Changed elsewhere', (p) => E(p).saveLabel === 'Changed elsewhere', 10000);
  await fe('ed', 'name', 'Named here too');
  await sleep(1600);
  const cf = E(await T.props());
  t.check('…and stays so while the typing goes on', cf.saveLabel === 'Changed elsewhere' && cf.name === 'Named here too', cf);
  await sleep(300); await T.snap('planning', 'factories-editor-conflict');
  await fx('e-reload');
  await T.until('Reload shows the other version', (p) => E(p).saveLabel === 'Saved' && E(p).name === 'Named elsewhere', 10000);
  // Another place opened while an edit waits: saved first.
  await fe('ed', 'name', 'Named last');
  await fx('view', 'library');
  await fx('edit', own.id);
  await T.until('opened again, the edit is in it', (p) => E(p)?.state === 'ok' && E(p).name === 'Named last' && E(p).saveLabel === 'Saved', 10000);
  await fx('e-back');
  await T.until('…and Back closes it', (p) => F(p).sub === '' && !DLG(p));
  await fx('view', 'library');
}

/** Nothing is drawn, and no view's count moves, for three seconds. */
async function heldStill(t, what) {
  const m = T.frames.mark(), was = (await T.props()).renders;
  await sleep(3000);
  const f = T.frames.since(m), is = (await T.props()).renders;
  const moved = Object.keys(is).filter((k) => is[k] !== was[k]);
  t.check(`${what}: still for 3 s, no view drawn again`, moved.length === 0, { moved, frames: f });
}

/** The saved factories, their runs and their triggers, on the one screen. */
async function theTriggers(t, pair) {
  await fx('view', 'library');
  const row = (p, name) => F(p).triggers.items.find((x) => x.name === name);
  await T.until('the trigger made in the panel is in the tab\'s list too', (p) => row(p, 'Cards to the team')?.on && /when a card enters To do/.test(row(p, 'Cards to the team').sub));

  // At a time of day.
  await fx('trigger', '');
  await T.until('a new trigger', (p) => D(p).trigger.open && !D(p).trigger.loading && D(p).trigger.title === 'New trigger');
  await fe('trig', 'kind', '1');
  await fe('trig', 'name', 'Monday mornings');
  await fe('trig', 'at', '07:30');
  await fe('trig', 'day', '1');
  // A title has to come out filled in: refused, the form keeps what was typed.
  await fx('tr-save');
  await T.until('without a title it is not saved, says why, and keeps what was typed', (p) => D(p).trigger.open && /title/i.test(JSON.stringify(p.toast || '')) && D(p).trigger.name === 'Monday mornings' && D(p).trigger.at === '07:30', 8000);
  await fe('trig', 'title', 'Prices of {{date}}');
  await fx('tr-save');
  await T.until('at a time: saved, its row says when', (p) => !D(p).trigger.open && /at 07:30 on Mon/.test(row(p, 'Monday mornings')?.sub || ''), 15000);

  // By a webhook, signed.
  await fx('trigger', '');
  await T.until('one more', (p) => D(p).trigger.open && !D(p).trigger.loading);
  await fe('trig', 'kind', '2');
  await fe('trig', 'name', 'An alert');
  await fe('trig', 'title', 'Look at {{payload.message}}');
  await fe('trig', 'sample', '{"message": "CPU above 90%"}');
  await fx('tr-preview');
  await T.until('Preview fills it in from the sample', (p) => D(p).trigger.preview.some((l) => l.includes('Look at CPU above 90%')), 8000);
  await fe('trig', 'sample', '{"message": ');
  await fx('tr-preview');
  await T.until('…and says when it is not JSON', (p) => /^That is not valid JSON/.test(D(p).trigger.preview[0] || ''));
  await fx('tr-save');
  const hk = await T.until('saved: it stays, with its address', (p) => D(p).trigger.open && D(p).trigger.editing && D(p).trigger.hook && /\/api\/factory-hook\/trigger\/trg_/.test(D(p).trigger.hookUrl), 15000);
  const list = await T.api.http('GET', '/api/factory-triggers');
  const key = list.body.triggers.find((x) => x.name === 'An alert').webhook.key;
  t.check('the driver never tells its key', !!key && !JSON.stringify(await T.props()).includes(key), D(hk)?.trigger.hookUrl);
  await sleep(300); await T.snap('planning', 'factories-trigger-webhook');
  await fx('tr-rotate', 'key');
  await T.until('a new key is asked for first', (p) => /key/i.test(DLG(p)?.title || ''));
  await answer(true);
  await T.until('…and made', (p) => !DLG(p) && D(p).trigger.open, 8000);
  const now = (await T.api.http('GET', '/api/factory-triggers')).body.triggers.find((x) => x.name === 'An alert').webhook.key;
  t.check('the key is another one', !!now && now !== key);
  await T.key('Escape');
  await T.until('Escape closes it; nothing was changed, nothing asked', (p) => !D(p).trigger.open && !DLG(p) && !!row(p, 'An alert'));

  // Run now: what it did is kept with it.
  await fx('list-trigger', F(await T.props()).triggers.items.find((x) => x.name === 'Monday mornings').id);
  await T.until('the time\'s trigger again', (p) => D(p).trigger.open && !D(p).trigger.loading && D(p).trigger.at === '07:30' && D(p).trigger.days.join() === '1' && D(p).trigger.crTitle === 'Prices of {{date}}');
  await fx('tr-run');
  const ran = await T.until('Run now starts one, by its own row', (p) => F(p).runs.items.length === 2 && F(p).runs.items[0].task.startsWith('Prices of '), 30000);
  await T.until('…and What it did has it', (p) => D(p).trigger.open && D(p).trigger.history >= 1, 10000);
  await T.key('Escape');
  await T.until('…and Escape closes it', (p) => !D(p).trigger.open && !DLG(p));
  await T.api.http('POST', '/api/factory-runs', { action: 'stop', id: F(ran)?.runs.items[0].id });
  await T.until('stopped from elsewhere: its row follows', (p) => F(p).runs.items[0].chip === 'Stopped', 20000);

  // Export: the open editor's words are in the file.
  const out = `/tmp/crundi-export-${process.pid}.json`;
  await fx('edit', pair.id);
  await T.until('the editor', (p) => F(p).sub === 'editor' && E(p)?.state === 'ok' && E(p).id === pair.id);
  await fe('ed', 'description', 'Words not saved yet');
  await fx('view', 'library');
  await T.ui('pick-next', out);
  await fx('export', pair.id);
  await T.until('exported', (p) => existsSync(out) && /Saved /.test(JSON.stringify(p.toast || '')), 15000);
  t.check('what was typed last is in the file', existsSync(out) && readFileSync(out, 'utf8').includes('Words not saved yet'));
  // Import brings it in as another one, whose trigger loses it when it is deleted.
  await fx('v-back'); await fx('e-back');
  await T.until('the list again', (p) => F(p).sub === '');
  const had = F(await T.props()).library.factories.map((f) => f.id);
  await T.ui('pick-next', out);
  await fx('import');
  const im = await T.until('imported as another factory', (p) => F(p).library.factories.length === had.length + 1, 15000);
  rmSync(out, { force: true });
  const copy = F(im)?.library.factories.find((f) => !had.includes(f.id));
  const made = await T.api.http('POST', '/api/factory-triggers', { action: 'save', trigger: { name: 'Left behind', enabled: true, project: 'demo', factoryId: copy?.id, kind: 'schedule', schedule: { at: '09:00', days: [] }, cr: { title: 'A title' }, ifBusy: 'queue' } });
  await fx('delete', copy?.id);
  await T.until('Delete asks', (p) => /^Delete "/.test(DLG(p)?.title || ''));
  await answer(true);
  await T.until('it is gone', (p) => !DLG(p) && F(p).library.factories.length === had.length, 10000);
  await fx('retry');
  await T.until('its trigger stays in the list, with no factory\'s name', (p) => /^At 09:00/.test(row(p, 'Left behind')?.sub || ''), 10000);
  await fx('list-trigger', made.body?.trigger?.id || F(await T.props()).triggers.items.find((x) => x.name === 'Left behind')?.id);
  await T.until('its form says No longer there', (p) => D(p).trigger.open && D(p).trigger.lost);
  await fx('tr-save');
  await T.until('Save asks for another factory, and never takes one by itself', (p) => D(p).trigger.wrong && D(p).trigger.factoryId === copy?.id);
  await sleep(300); await T.snap('planning', 'factories-trigger-lost');
  await fx('tr-delete');
  await T.until('Delete asks', (p) => !!DLG(p));
  await answer(true);
  await T.until('deleted', (p) => !D(p).trigger.open && !row(p, 'Left behind'), 10000);

  // Still, with all of it on show.
  await T.settle(500, 6000);
  await heldStill(t, 'the list');
}
