// operations.mjs's "docker" section: run(T, t) with T from t.begin('ops') (test/lib.mjs).
//
// The machine's Docker is shared and live: this section only acts on what it
// makes itself (two containers, a stack of one, a volume, a network, all named
// ops-native-dk-*),
// never prunes (its question is asked and left), never pulls a real image (a
// pull of a name that does not exist shows the job drawer), and removes what it
// made at the end. It needs a real engine; without one, see DK_EXPECT.
//
// DK_EXPECT=unreachable or absent: the test server was started with
// DOCKER_HOST at something that is not Docker (see specs/ops/docker.md);
// only the gate's state is checked.
import { execFileSync } from 'node:child_process';
import net from 'node:net';

// A port free right now on 127.0.0.1 (the system's pick), so the container's
// published port stays the same across its stop and start below.
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

const sh = (...a) => { try { return execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return ''; } };

export async function run(T, t) {
  const dk = (p) => p.areas.ops.docker;
  const expect = process.env.DK_EXPECT || '';
  if (expect) {
    await T.ui('tab', 'docker');
    const p = await T.until(`docker: the ${expect} state`, (p) => dk(p).gate === expect, 30000);
    if (expect === 'unreachable') t.check('docker: its error is said', !!(p && dk(p).gateError), p && dk(p));
    await T.snap(`docker-${expect}`);
    if (expect === 'unreachable') {
      await T.act('docker-recheck');
      await T.until('docker: Try again asks again and stays out of reach', (p) => dk(p).gate === 'unreachable');
    }
    return;
  }

  const tag = Math.random().toString(36).slice(2, 8);
  const NAME = `ops-native-dk-${tag}`, NAME2 = NAME + '-b';
  const QUIET = `ops-native-dk-quiet-${tag}`;
  const STACK = `ops-native-dk-stack-${tag}`;
  const VOL = `ops-native-dk-vol-${tag}`;
  const NET = `ops-native-dk-net-${tag}`;
  // A container that logs a coloured line every half second, with a published port
  // (a fixed one: a random host port would change on the restart below, orphaning the forward).
  const cid = sh('run', '-d', '--name', NAME, '-p', `127.0.0.1:${await freePort()}:80`, '-e', 'API_TOKEN=hush', 'alpine:3', 'sh', '-c',
    'i=0; while true; do i=$((i+1)); printf "tick %s \\033[32mok\\033[0m\\n" $i; sleep 0.5; done');
  // One that says one line and is quiet after it; it wears a stack's labels (no files of it are there).
  const qid = sh('run', '-d', '--name', QUIET, '--label', `com.docker.compose.project=${STACK}`, '--label', 'com.docker.compose.service=quiet',
    '--label', `com.docker.compose.project.working_dir=/tmp/${STACK}`, '--label', `com.docker.compose.project.config_files=/tmp/${STACK}/compose.yml`, 'alpine:3', 'sh', '-c', 'echo once; exec sleep 100000');
  sh('volume', 'create', VOL);
  sh('network', 'create', NET);
  if (!t.check('docker: a test container to work on', !!cid && !!qid, 'docker run failed')) return;
  const hostPort = (sh('port', NAME, '80/tcp').split(':').pop() || '').trim();
  /** What one of a container's facts says ("" when it is not there). */
  const fact = (list, k) => (list || []).find((f) => f[0] === k)?.[1] ?? '';
  const row = (p, name) => dk(p).rows.find((r) => r.name === name);
  const field = (p, name) => p.dialog?.fields?.find((f) => f.name === name);
  /** Send the form as it stands (T.dialog's "" would be put in its first field). */
  const send = () => T.ui('dialog-answer', 'true');
  /** What a question means, in words. */
  const means = (p) => p.dialog?.intro || p.dialog?.message || '';
  /** Type `words` in the field that has the keys, over what is in it. */
  const type = async (words) => { await T.key('a', ['ctrl']); await T.key('Backspace'); for (const c of words) await T.key(c); };
  /** What the engine says of its containers' ages: "Up 40 seconds" is a new word every poll. */
  const ages = () => sh('ps', '--format', '{{.Names}} {{.Status}}');
  /** 3 s, and none of the tab's own views drawn (`most`: how often each of these may be).
   *  Taken again when a container's age turned meanwhile ("Up 2 minutes", "Up 3 minutes"). */
  const still = async (name, most = {}) => {
    const young = Date.now() + 75000;
    while (/\bUp (\d+|Less than a) seconds?/.test(ages()) && Date.now() < young) await t.sleep(1000);
    await T.ui('toasts-clear');
    const mine = (s) => Object.fromEntries(Object.entries(s.renders || {}).filter(([k]) => k.startsWith('docker') || k === 'ops-row'));
    let more = [];
    for (let i = 0; i < 3; i++) {
      await t.sleep(6500); // (a poll, each 5 s at most, takes in what turned)
      const age = ages(), a = mine(await T.state());
      // (Others' figures may move once a poll, every 3 s: a window shorter than a poll holds one at most.)
      await t.sleep(Object.keys(most).length ? 2500 : 3000);
      const b = mine(await T.state());
      more = Object.entries(b).map(([k, n]) => [k, n - (a[k] ?? 0)]).filter(([k, n]) => n > (most[k] ?? 0));
      if (!more.length || age === ages()) break;
    }
    t.check(`docker: ${name}: still for 3 s`, more.length === 0, more);
  };

  try {
    await T.ui('tab', 'docker');
    let p = await T.until('docker: the containers load', (p) => dk(p).gate === 'ok' && dk(p).loaded && !!row(p, NAME), 30000);
    if (!p) return;
    p = await T.until('docker: with their figures', (p) => /CPU, of one core · .+ memory/.test(dk(p).sum), 15000) || p;
    let d = dk(p);
    t.check('docker: the bar has the seven views, with counts', d.segs.map((s) => s.label).join(',') === 'Containers,Stacks,Images,Volumes,Networks,Forwards,System' && d.segs[0].count === d.count, d.segs);
    t.check('docker: the count line (containers, running, CPU, memory)', new RegExp(`^${d.count} containers · \\d+ running`).test(d.sum), d.sum);
    t.check('docker: every container has a row', d.rows.length === d.count, [d.rows.length, d.count]);
    t.check('docker: a running row says so and shows its port', row(p, NAME).state === 'running' && row(p, NAME).chips.some((c) => c.includes('→80')), row(p, NAME));
    t.check('docker: the bar\'s "…" refreshes and clears', d.more.map((m) => m.label).join() === 'Refresh,Remove stopped containers…', d.more);
    await T.snap('docker-containers');

    await T.act('docker-filter', NAME);
    await T.until('docker: the filter narrows the list', (p) => dk(p).rows.length === 1 && dk(p).rows[0].name === NAME);
    await T.act('docker-filter', 'zz-nothing-here-zz');
    await T.until('docker: nothing matches', (p) => dk(p).nomatch === true);
    // Each view keeps its own filter.
    await T.act('docker-view', 'networks');
    await T.until('docker: another view has a filter of its own', (p) => dk(p).view === 'networks' && dk(p).filter === '');
    await T.act('docker-view', 'containers');
    await T.until('docker: and the first one kept its own', (p) => dk(p).filter === 'zz-nothing-here-zz');
    await T.act('docker-filter', '');

    // A clean-up asks, with what it means; Cancel cleans nothing.
    await T.act('docker-prune', 'containers');
    p = await T.until('docker: Remove stopped containers asks first', (p) => p.dialog?.title === 'Remove every stopped container?' && p.dialog.danger);
    if (p) t.check('docker: and says that Docker is shared', /shared by every project on this machine/.test(means(p)), p.dialog);
    await T.dialog(false);
    await T.until('docker: Cancel closes it', (p) => !p.dialog);

    // A container's page.
    await T.act('docker-open', NAME);
    p = await T.until('docker: its page opens', (p) => dk(p).page?.state === 'data' && dk(p).page.name === NAME);
    if (!p) return;
    d = dk(p).page;
    t.check('docker: running: Stop, Restart, Pause, Kill', d.acts.join(',') === 'Stop,Restart,Pause,Kill', d.acts);
    t.check('docker: Rename, Kill and Remove are in its "…"', ['Rename…', 'Kill', 'Remove…'].every((l) => d.menu.some((m) => m.label === l)), d.menu);
    t.check('docker: the overview has its state and what it runs', fact(d.ovState, 'Status') === 'running' && fact(d.ovRuns, 'Image') === 'alpine:3', d);
    t.check('docker: its published port, with Add forward', d.ports.some((x) => String(x.port) === hostPort && x.btn === 'Add forward'), d.ports);
    t.check('docker: its environment and networks', d.ovEnv.length >= 2 && d.ovNets.length >= 1, d);
    t.check('docker: a secret of its environment is not shown', !JSON.stringify(d.ovEnv).includes('hush'), d.ovEnv);
    await T.snap('docker-detail-overview');

    // A forward for its port: the shared form (services-edit-*).
    const form = (p) => p.areas.ops.services.form;
    await T.act('docker-fwd-add', hostPort);
    p = await T.until('docker: the forward form opens for the port', (p) => form(p)?.port === hostPort);
    if (p) t.check('docker: it suggests a name from the container', form(p).name === NAME.replace(/[^a-z0-9-]/g, '-').slice(0, 32).replace(/-+$/, ''), form(p));
    await T.act('services-edit-name', `dk${tag}`);
    await T.act('services-edit-mode', 'path');
    await T.act('services-edit-save');
    await T.until('docker: the forward shows on its port', (p) => !form(p) && dk(p).page?.ports.some((x) => String(x.port) === hostPort && x.fwds.includes(`dk${tag}`) && x.btn === 'Another'), 20000);

    // Logs over /ws.
    await T.act('docker-tab', 'logs');
    p = await T.until('docker: the log follows live', (p) => (dk(p).page?.tail || []).filter((l) => l.startsWith('tick')).length >= 3, 20000);
    const n0 = p ? dk(p).page.lines : 0;
    await T.until('docker: new lines keep coming', (p) => dk(p).page.lines > n0, 10000);
    await T.snap('docker-logs');
    await T.act('docker-log-filter', 'tick 1');
    p = await T.until('docker: the line filter narrows the rows', (p) => dk(p).page.logRows > 0 && dk(p).page.logRows < dk(p).page.lines);
    await T.act('docker-log-filter', '');
    await T.act('docker-log-option', 'follow', 'false');
    await T.until('docker: it can stop following', (p) => dk(p).page.logFollow === false);
    await T.act('docker-log-option', 'follow', 'true');
    await T.act('docker-log-option', 'wrap', 'false');
    await T.until('docker: and not wrap its lines', (p) => dk(p).page.logWrap === false && dk(p).page.logFollow === true);
    await T.act('docker-log-option', 'wrap', 'true');
    await T.act('docker-log-option', 'ts', 'true');
    const cp = await T.act('docker-log-copy');
    t.check('docker: Copy takes the lines, with their times, without colour codes', /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} tick \d+ ok/.test(cp.text || '') && !(cp.text || '').includes('\u001b'), (cp.text || '').slice(0, 200));
    await T.act('docker-log-option', 'ts', 'false');
    await T.act('docker-log-clear');
    await T.until('docker: Clear empties the log', (p) => dk(p).page.lines < 5);

    // Stats.
    await T.act('docker-tab', 'stats');
    p = await T.until('docker: the charts draw', (p) => dk(p).page.statsState === 'On' && dk(p).page.charts.length === 4 && dk(p).page.charts[0].line, 20000);
    if (p) t.check('docker: CPU, Memory, Network, Disk', dk(p).page.charts.map((c) => c.title).join(',') === 'CPU,Memory,Network,Disk' && /process(es)? · a sample every 2 seconds/.test(dk(p).page.statsNote), dk(p).page);
    const s0 = p ? dk(p).page.samples : 0;
    await T.act('docker-tab', 'overview');
    await T.act('docker-tab', 'stats');
    p = await T.props();
    t.check('docker: what was measured is still there', dk(p).page.samples >= s0, [s0, dk(p).page.samples]);

    // Shell over /ws.
    await T.act('docker-tab', 'shell');
    // Its prompt first: a shell's line editor drops what is typed before it starts reading.
    await T.until('docker: a shell opens, with its prompt', (p) => dk(p).page.shellLive && dk(p).page.shellBtn === 'New shell' && /[#$] ?$/.test(dk(p).page.shellText.trim()), 15000);
    // The prompt can show before the line editor reads (F2: the start of a line sent at
    // once was lost): a short echo, sent again until its answer comes, then the command.
    // (The answer, hs-<n+100>, is never in the typed line itself.)
    {
      let settled = false;
      for (let i = 1; i <= 6 && !settled; i++) {
        await T.act('docker-shell-send', `echo hs-$((${i}+100))-${tag}`);
        const end = Date.now() + 2500;
        while (Date.now() < end && !settled) { settled = dk(await T.props()).page.shellText.includes(`hs-${i + 100}-${tag}`); if (!settled) await t.sleep(150); }
      }
      t.check('docker: the shell reads what is typed (an echo answered)', settled);
    }
    await T.act('docker-shell-send', `echo shell-$((6*7))-${tag}`);
    if (!await T.until('docker: the shell runs a command', (p) => dk(p).page.shellText.includes(`shell-42-${tag}`), 15000)) { const d = dk(await T.props()).page; console.log('     shell:', JSON.stringify({ live: d.shellLive, bar: d.shellBar, btn: d.shellBtn, text: d.shellText.slice(-400) })); }
    // Alive while the tab is hidden: what it does meanwhile is there on coming back.
    await T.act('docker-shell-send', `sleep 1; echo hidden-$((7*7))-${tag}`);
    await T.ui('tab', 'workbench');
    await t.sleep(2000);
    await T.ui('tab', 'docker');
    await T.until('docker: the shell lives on while the tab is hidden', (p) => dk(p).page?.shellLive && dk(p).page.shellText.includes(`hidden-49-${tag}`), 10000);
    await T.snap('docker-shell');
    await still('a shell that waits');
    await T.act('docker-shell-send', 'exit');
    await T.until('docker: the shell ends and offers Open again', (p) => !dk(p).page.shellLive && dk(p).page.shellBtn === 'Open again' && /ended/.test(dk(p).page.shellBar), 15000);
    await T.act('docker-shell-again');
    await T.until('docker: Open again opens a new one', (p) => dk(p).page.shellLive, 15000);

    // Inspect.
    await T.act('docker-tab', 'inspect');
    p = await T.until('docker: the raw inspect shows', (p) => dk(p).page.tab === 'inspect' && dk(p).page.inspect > 100);
    const ij = await T.act('docker-inspect-copy');
    let parsed = null; try { parsed = JSON.parse(ij.text); } catch { /* no */ }
    t.check('docker: Copy JSON copies the inspect', parsed && parsed.Name === '/' + NAME, (ij.text || '').slice(0, 100));

    // Rename: a form; a name that is taken keeps it, with what was typed.
    await T.act('docker-tab', 'overview');
    await T.act('docker-ctr', '', 'rename');
    await T.until('docker: Rename asks, with its name', (p) => p.dialog?.title === `Rename ${NAME}` && field(p, 'name')?.value === NAME);
    await type(QUIET);
    await send();
    p = await T.until('docker: a name that is taken is refused under its field', (p) => !!field(p, 'name')?.error && !p.dialog.busy, 15000);
    if (p) t.check('docker: what was typed is still there', field(p, 'name').value === QUIET, p.dialog);
    await type(NAME2);
    await send();
    await T.until('docker: renamed', (p) => dk(p).page.name === NAME2 && !p.dialog, 15000);

    // Pause and resume: done at once.
    await T.act('docker-ctr', '', 'pause');
    await T.until('docker: paused, it offers Resume and Stop', (p) => dk(p).page.is === 'paused' && dk(p).page.acts.join(',') === 'Resume,Stop' && fact(dk(p).page.ovState, 'Status') === 'paused', 20000);
    // With the only busy container paused, the figures of the list stand still.
    await T.act('docker-back');
    p = await T.until('docker: back to the list', (p) => dk(p).page === null && dk(p).view === 'containers' && row(p, NAME2)?.state === 'paused');
    // (Other containers of this machine may move theirs: then one draw a poll, of the list and of the
    // tab over it, which a view's change marks too.)
    const alone = p && dk(p).rows.filter((r) => r.state === 'running').length === 1;
    // (Its forward is read again within 15 s, and may say that it stopped.)
    await t.sleep(16000);
    await still(alone ? 'the list, its figures unchanged' : 'the list, others\' figures at most once a poll', alone ? {} : { docker: 1, 'docker-list': 1, 'ops-row': 40 });
    // A log that says nothing new.
    await T.act('docker-open', QUIET);
    await T.act('docker-tab', 'logs');
    await T.until('docker: a quiet log has its one line', (p) => dk(p).page?.name === QUIET && dk(p).page.logLive && dk(p).page.tail.join() === 'once', 15000);
    await t.sleep(2000);
    await still('a quiet log');
    await T.act('docker-back');
    await T.act('docker-open', NAME2);
    await T.until('docker: the paused one again', (p) => dk(p).page?.state === 'data' && dk(p).page.name === NAME2);
    await T.act('docker-ctr', '', 'unpause');
    await T.until('docker: it goes on', (p) => dk(p).page.is === 'running', 20000);

    // Stop asks, with what it means; then start.
    await T.act('docker-ctr', '', 'stop');
    await T.until('docker: Stop asks first', (p) => p.dialog?.title === `Stop ${NAME2}?` && /What runs in it ends/.test(means(p)));
    await T.dialog(false);
    await t.sleep(500);
    p = await T.props();
    t.check('docker: Cancel stops nothing', dk(p).page.is === 'running' && sh('inspect', '-f', '{{.State.Status}}', NAME2) === 'running', dk(p).page.is);
    await T.act('docker-ctr', '', 'stop');
    await T.until('docker: it asks again', (p) => p.dialog?.title === `Stop ${NAME2}?`);
    await T.dialog(true);
    p = await T.until('docker: stopped, it offers Start', (p) => dk(p).page.is === 'exited' && dk(p).page.acts.join(',') === 'Start', 30000);
    await T.until('docker: its overview is read again', (p) => fact(dk(p).page.ovState, 'Status') === 'exited' && fact(dk(p).page.ovState, 'Exit code') !== '', 15000);
    await T.act('docker-tab', 'stats');
    await T.until('docker: stats say there is nothing to measure', (p) => dk(p).page.statsState === 'Off', 10000);
    await T.act('docker-tab', 'shell');
    await T.until('docker: the shell asks for a start', (p) => /Start the container/.test(dk(p).page.shellBar) || /ended/.test(dk(p).page.shellBar), 10000);
    await T.act('docker-ctr', '', 'start');
    await T.until('docker: started again', (p) => dk(p).page.is === 'running' && dk(p).page.acts[0] === 'Stop', 30000);
    await T.act('docker-tab', 'overview');
    await T.act('docker-ctr', '', 'remove');
    await T.until('docker: Remove asks, with Stop it first', (p) => dk(p).remove?.title === `Remove ${NAME2}?` && dk(p).remove.asksForce && dk(p).remove.force && !dk(p).remove.volumes);
    await T.snap('docker-remove');
    await T.key('Escape');
    await T.until('docker: Esc leaves it, and the page stays', (p) => !dk(p).remove && dk(p).page?.name === NAME2);
    await T.key('Escape');
    await T.until('docker: Esc again goes back to the list', (p) => dk(p).page === null && dk(p).view === 'containers');

    // Stacks.
    await T.act('docker-view', 'stacks');
    p = await T.until('docker: stacks load', (p) => dk(p).view === 'stacks' && dk(p).loaded && dk(p).stacks.some((s) => s.name === STACK), 20000);
    await T.snap('docker-stacks'); // (F98)
    if (p) t.check('docker: a stack says how many run', (() => { const s = dk(p).stacks.find((s) => s.name === STACK); return s.live === 1 && s.total === 1 && s.services === 1 && /^\d+ stacks? · \d+ of \d+ containers? running$/.test(dk(p).sum); })(), [dk(p).stacks, dk(p).sum]);

    // Images, and a pull that fails (a name that does not exist): the job drawer.
    await T.act('docker-view', 'images');
    p = await T.until('docker: images load', (p) => dk(p).view === 'images' && dk(p).loaded && dk(p).rows.length > 0, 20000);
    // (F108: the picture shows the suite's own image only, not this shared machine's.)
    await T.act('docker-filter', 'alpine:3'); await t.sleep(300);
    await T.snap('docker-images');
    await T.act('docker-filter', '');
    if (p) t.check('docker: the images line, and one in use cannot be removed', /^\d+ images? · \d+ in use · /.test(dk(p).sum) && dk(p).rows.some((r) => r.name === 'alpine:3' && /^In use/.test(r.cannot)), dk(p));
    await T.act('docker-pull', '');
    p = await T.until('docker: Pull asks for an image', (p) => p.dialog?.title === 'Pull an image' && field(p, 'reference')?.value === '');
    // A name that is none is refused by the server: the form stays, with it.
    await type('-bad name');
    await send();
    p = await T.until('docker: a bad name is refused under its field', (p) => !!field(p, 'reference')?.error && !p.dialog.busy, 15000);
    if (p) t.check('docker: and is still in it', field(p, 'reference').value === '-bad name' && dk(p).job === null, p.dialog);
    await type(`ops-native-test/does-not-exist-${tag}:none`);
    await send();
    await T.until('docker: the job drawer shows the pull', (p) => !p.dialog && /^Pull /.test(dk(p).job?.title || ''), 10000);
    p = await T.until('docker: the failed pull says so', (p) => dk(p).job?.done && !dk(p).job.ok && /^Failed/.test(dk(p).job.word) && dk(p).job.text.length > 0, 60000);
    const folded = p && dk(p).job.folded;
    await T.act('docker-job-fold');
    await T.until('docker: the drawer folds', (p) => dk(p).job.folded === !folded);
    await T.act('docker-job-close');
    await T.until('docker: the drawer closes', (p) => dk(p).job === null);

    // Volumes: remove the test's own.
    await T.act('docker-view', 'volumes');
    await T.act('docker-filter', VOL);
    p = await T.until('docker: our volume, unused', (p) => dk(p).view === 'volumes' && dk(p).rows.length === 1 && dk(p).rows[0].cannot === '' && /^unused/.test(dk(p).rows[0].sub), 20000);
    await T.snap('docker-volumes');
    await T.act('docker-rm', 'volumes', VOL);
    await T.until('docker: a volume says that its data goes', (p) => p.dialog?.title === `Remove the volume ${VOL}?` && means(p) === 'Its data is deleted for good.' && p.dialog.ok === 'Delete');
    await T.dialog(true);
    if (!await T.until('docker: the volume is removed', (p) => dk(p).rows.length === 0, 20000)) { const m = dk(await T.props()); console.log('     volumes:', JSON.stringify({ rows: m.rows, nomatch: m.nomatch, error: m.error }).slice(0, 1500)); }
    t.check('docker: and gone from Docker', sh('volume', 'ls', '-q', '--filter', `name=${VOL}`) === '');

    // Networks: remove the test's own.
    await T.act('docker-view', 'networks');
    await T.act('docker-filter', '');
    p = await T.until('docker: networks load, the built-in ones locked', (p) => dk(p).view === 'networks' && dk(p).rows.some((r) => r.name === 'bridge' && r.cannot === 'Docker’s own'), 20000);
    await T.act('docker-filter', NET); await t.sleep(300);
    await T.snap('docker-networks');
    p = await T.until('docker: our network', (p) => dk(p).rows.length === 1 && dk(p).rows[0].cannot === '');
    await T.act('docker-rm', 'networks', p ? dk(p).rows[0].key : '');
    await T.until('docker: it asks first', (p) => p.dialog?.title === `Remove the network ${NET}?`);
    await T.dialog(true);
    await T.until('docker: the network is removed', (p) => dk(p).rows.length === 0, 20000);
    await T.act('docker-filter', '');

    // Forwards: ours is matched to the container; watch it; one more on a free port (an orphan).
    await T.act('docker-view', 'forwards');
    p = await T.until('docker: the forwards, by what is behind them', (p) => dk(p).view === 'forwards' && dk(p).groups.some((g) => g.title === 'Running container' && g.n === 1) && dk(p).rows.some((r) => r.name === `dk${tag}` && r.state === 'container' && r.container === NAME2), 20000);
    if (!p) { const m = dk(await T.props()); console.log('     forwards:', JSON.stringify({ want: [`dk${tag}`, NAME2], groups: m.groups, rows: m.rows }).slice(0, 2000)); }
    await T.act('docker-fwd-watch', `dk${tag}`, 'true');
    await T.until('docker: watched', (p) => row(p, `dk${tag}`)?.watch === true, 15000);
    // Its project: a form of one choice.
    await T.act('docker-fwd-act', `dk${tag}`, 'project');
    await T.until('docker: Project asks', (p) => form(p)?.title === `Which project does dk${tag} serve?`);
    await T.key('Escape');
    await T.until('docker: and is left', (p) => !form(p) && dk(p).view === 'forwards');
    // Copy the address (after Open, as Android's and the web's menu): on this display's own clipboard.
    await T.act('docker-fwd-act', `dk${tag}`, 'copy');
    await T.until('docker: Copy the address says Copied', (p) => p.toast === 'Copied', 6000);
    await T.act('docker-fwd-add', '0');
    await T.until('docker: the form for any port', (p) => form(p)?.title === 'Add a forward' && form(p).port === '');
    await T.act('services-edit-port', '1');
    await T.act('services-edit-name', `orphan${tag}`);
    await T.act('services-edit-mode', 'path');
    await T.act('services-edit-save');
    await T.until('docker: an orphaned forward', (p) => dk(p).orphans.join() === `orphan${tag}` && dk(p).groups[0].title === 'Nothing behind it' && / · 1 with nothing behind them$/.test(dk(p).sum), 20000);
    await T.snap('docker-forwards');
    await still('the forwards');
    // Public asks first; Cancel makes nothing.
    await T.act('docker-fwd-add', '0');
    await T.until('docker: the form again', (p) => form(p)?.title === 'Add a forward');
    await T.act('services-edit-port', '1');
    await T.act('services-edit-name', `pub${tag}`);
    await T.act('services-edit-mode', 'path');
    await T.act('services-edit-public', 'true');
    await T.act('services-edit-save');
    await T.until('docker: Public asks first', (p) => p.dialog?.title === `Publish pub${tag}?` && p.dialog.danger && p.dialog.ok === 'Publish');
    await T.dialog(false);
    await t.sleep(1000);
    const fw = (await T.api.http('GET', '/api/forwards')).body;
    t.check('docker: Cancel publishes nothing', !JSON.stringify(fw ?? '').includes(`pub${tag}`), fw);
    await T.act('services-edit-cancel');
    await T.dialog(true); // ("Leave this page?": its fields were typed in.)
    await T.until('docker: the form is left', (p) => !form(p) && !p.dialog);
    await T.act('docker-rm-orphans');
    await T.until('docker: Remove orphaned asks, and names it', (p) => p.dialog?.title === 'Remove 1 orphaned forward?' && JSON.stringify(p.dialog).includes(`orphan${tag}`));
    await T.dialog(true);
    await T.until('docker: Remove orphaned removes it', (p) => dk(p).orphans.length === 0 && !p.dialog, 20000);
    await T.act('docker-rm-fwd', `dk${tag}`);
    await T.until('docker: a forward asks, with what it means', (p) => p.dialog?.title === `Remove the forward dk${tag}?` && /left alone/.test(means(p)));
    await T.dialog(true);
    await T.until('docker: the last forward removed: the empty state', (p) => dk(p).loaded && dk(p).count === 0 && !p.dialog, 20000);

    // System.
    await T.act('docker-view', 'system');
    p = await T.until('docker: the engine', (p) => dk(p).view === 'system' && dk(p).system.engine.some(([k]) => k === 'Engine') && dk(p).system.contents.some(([k]) => k === 'Containers'), 20000);
    await T.snap('docker-system');
    await T.until('docker: the disk use, measured', (p) => Array.isArray(dk(p).system.disk) && dk(p).system.disk.length === 4, 120000);

    // Remove the container from its page (it is running: stopped first).
    await T.act('docker-view', 'containers');
    await T.act('docker-open', NAME2);
    await T.until('docker: open again', (p) => dk(p).page?.state === 'data');
    await T.act('docker-ctr', '', 'remove');
    await T.until('docker: Remove asks', (p) => !!dk(p).remove);
    await T.act('docker-remove', 'true', 'true');
    await T.until('docker: removed, back to the list', (p) => dk(p).page === null && !dk(p).remove && dk(p).loaded && !row(p, NAME2), 30000);
    t.check('docker: and gone from Docker too', sh('ps', '-aq', '--filter', `name=${NAME2}`) === '');
  } finally {
    sh('rm', '-f', NAME); sh('rm', '-f', NAME2); sh('rm', '-f', QUIET);
    sh('volume', 'rm', VOL); sh('network', 'rm', NET);
  }
}
