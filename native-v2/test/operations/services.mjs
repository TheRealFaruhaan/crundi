// operations.mjs's "services" section: run(T, t) with T from t.begin('ops') (test/lib.mjs).
// The Services tab against the test server (docs/build/redesign-8-cloud.md,
// job W): empty, Register (a form that stays), the list beside one service's
// page and narrow with Back, its figures and its log, a refused address that
// leaves the old one, Public asked about, Off asked about, the port, the
// forwards no service shows and the add-forward form, a service registered
// elsewhere arriving live, stop and delete. Still for 3 s: nothing of it is
// drawn while its figures do not change.
// The services run `sleep 600` (no port of their own); the forwards name
// ports that nothing binds (4560, 4561: this section's own range).

const svc = (p) => p.areas.ops.services;
const card = (p, key) => (svc(p).cards || []).find((c) => c.key === key);
/** A form or a question of the shared layer, by its title. */
const asks = (p, title) => (p.dialog && p.dialog.title === title ? p.dialog : null);

export async function run(T, t) {
  const KEY = 'demo:web';
  const hosts = async () => ((await T.api.http('GET', '/api/forwards')).body?.forwards || []).map((f) => f.host).sort().join();
  /** 3 s with none of the tab's views drawn (`most`: how often each of these may be). */
  const still = async (name, most = {}) => {
    await T.ui('toasts-clear');
    await t.sleep(1500);
    const mine = (s) => Object.fromEntries(Object.entries(s.renders || {}).filter(([k]) => k.startsWith('services')));
    const a = mine(await T.state());
    await t.sleep(3000);
    const b = mine(await T.state());
    const more = Object.entries(b).map(([k, n]) => [k, n - (a[k] ?? 0)]).filter(([k, n]) => n > (most[k] ?? 0));
    t.check(`services: ${name}: still for 3 s, nothing of it is drawn`, more.length === 0, more);
  };

  await T.ui('tab', 'services');
  let p = await T.until('services: the tab loads, empty', (p) => svc(p).loaded && svc(p).cards.length === 0);
  if (p) t.check('services: nothing runs, of nothing', svc(p).count === '0 of 0 running' && svc(p).sel === null, svc(p));
  await T.snap('services-empty');

  // ─── Register: a form that stays ───
  await T.act('services-register-open');
  p = await T.until('services: the Register form opens', (p) => svc(p).regOpen && asks(p, 'Register a service'));
  if (p) t.check('services: its fields', p.dialog.fields.map((f) => f.name).join() === 'name,command,cwd,stop,port', p.dialog);
  await T.snap('services-register');
  await T.act('services-register-cancel');
  await T.until('services: Cancel closes it', (p) => !svc(p).regOpen && !p.dialog);

  // Nothing is sent without a name.
  await T.act('services-register', '', 'sleep 600');
  await t.sleep(300);
  p = await T.props();
  t.check('services: without a name it waits', svc(p).regOpen && !p.dialog?.busy, p.dialog);
  await T.act('services-register-cancel');
  await T.until('services: closed again', (p) => !svc(p).regOpen);
  // A port that is none is said under its field, with everything still there.
  await T.act('services-register', 'web', 'sleep 600', '', '', '99999');
  p = await T.until('services: a bad port is said, and the form stays', (p) => p.dialog?.fields?.find((f) => f.name === 'port')?.error === 'Give a port, 1 to 65535');
  if (p) t.check('services: with what was typed', p.dialog.fields[1].value === 'sleep 600' && p.dialog.fields[4].value === '99999', p.dialog.fields);
  await T.act('services-register-cancel');
  await T.dialog(true); // ("Leave this page?": three fields were typed in.)
  await T.until('services: left', (p) => !svc(p).regOpen && !p.dialog);

  await T.act('services-register', 'web', 'sleep 600', '', '', '4561');
  p = await T.until('services: the registered service is in the list', (p) => !!card(p, KEY));
  if (p) {
    const c = card(p, KEY);
    t.check('services: the form closes after Register', !svc(p).regOpen && !p.dialog);
    // A port given at Register turns the tunnel on (the server's default).
    t.check('services: stopped, port 4561, a tunnel that starts with it', c.command === 'sleep 600' && c.port === 4561 && c.mode === 'tunnel' && c.status === 'Stopped' && c.tone === 'idle', c);
  }
  await T.until('services: beside the list its page is open', (p) => svc(p).wide && svc(p).sel === KEY);
  // Off before it starts: a tunnel would publish the port on the internet (a cloudflared quick tunnel).
  await T.act('services-expose', KEY, 'off');
  await T.until('services: Off turns the tunnel off', (p) => card(p, KEY)?.mode === 'off');
  await still('one that is stopped');

  // ─── It runs ───
  await T.act('services-act', 'start', KEY);
  p = await T.until('services: it runs', (p) => card(p, KEY)?.status === 'Running', 30000);
  if (p) t.check('services: its dot, and the count', card(p, KEY).tone === 'ok' && svc(p).count === '1 of 1 running', card(p, KEY));
  p = await T.until('services: its figures arrive', (p) => /%$/.test(card(p, KEY)?.cpu || '') && / [KM]B$/.test(card(p, KEY)?.mem || ''), 20000);
  if (p) t.check('services: what was measured, and since when', /^pid \d+$/.test(card(p, KEY).measured) && Math.abs(Date.now() - card(p, KEY).since) < 120000, card(p, KEY));
  t.check('services: the figures are asked for while it is on show', svc(await T.props()).polling === true);
  await T.act('services-act', 'logs', KEY);
  await T.until('services: its log is on the page', (p) => (card(p, KEY)?.log ?? null) !== null);
  await T.snap('services-running');

  // Narrow: the list alone, then its page with Back. (The client is as narrow as it goes; the grid is the tab's.)
  await T.d.send({ cmd: 'resize', w: 800, h: 700 });
  p = await T.until('services: narrow, the list stands alone', (p) => !svc(p).wide && svc(p).sel === null);
  if (p) {
    await T.act('services-open', KEY);
    await T.until('services: its page', (p) => svc(p).sel === KEY);
    await T.snap('services-narrow');
    await T.act('services-back');
    await T.until('services: Back to the list', (p) => svc(p).sel === null);
    // A list whose figures do not change is not drawn (a `sleep` stays at 0%). At 800 its rows show their lines
    // (sizes::LINES_FROM), and a service a minute old still gets a new point of its 60 at a poll: that row's line
    // is drawn again then (a leaf drawn draws what holds it), at most once per 2 s poll.
    await still('the list alone, one running', { services: 2, 'services-list': 2 });
  }
  await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
  await T.until('services: wide again', (p) => svc(p).wide && svc(p).sel === KEY);
  // The page of one that runs counts its time as the web's words ("2h 3m"): once a minute, that leaf alone
  // (services-up; at most once in 3 s), and the page for new figures.
  await still('the page of one that runs', { 'services-page': 4, services: 4, 'services-up': 1 });

  // ─── How it is reached ───
  const opts = (await T.api.http('GET', '/api/forwards/options')).body || {};
  const sub = (opts.choices || []).find((c) => c.id === 'subdomain');
  await T.act('services-expose', KEY, 'path');
  p = await T.until('services: Path opens the form', (p) => svc(p).form?.title === 'The address of web');
  if (p) {
    const f = svc(p).form;
    t.check('services: the port it has, its name, where it will be', f.port === '4561' && f.name === 'web' && f.address === '/tunnel/web/' && f.mode === 'path' && !f.public && f.ok === 'Save', f);
  }
  await T.act('services-edit-mode', 'subdomain');
  p = await T.props();
  t.check('services: a name of its own, where the server has a domain', svc(p).form?.mode === (sub?.available ? 'subdomain' : 'path'), { form: svc(p).form, sub });
  await T.act('services-edit-mode', 'path');
  await T.act('services-edit-name', 'Bad_Name');
  p = await T.until('services: a bad name is said as it is typed', (p) => svc(p).form?.errors?.name === 'Small letters, digits and hyphens, at most 32');
  if (p) t.check('services: Save waits for a better one', svc(p).form.waits === true, svc(p).form);
  await T.act('services-edit-name', 'webx');
  await T.act('services-edit-save');
  p = await T.until('services: it is there (Path, its address)', (p) => card(p, KEY)?.mode === 'path' && /\/tunnel\/webx\/$/.test(card(p, KEY)?.link || '') && !svc(p).form);
  if (p) t.check('services: private', !card(p, KEY).public && card(p, KEY).fwdHost === 'webx', card(p, KEY));
  await T.act('services-open-url', '/tunnel/webx/');
  await T.until('services: a path address opens on this server', (p) => svc(p).lastUrl === T.SERVER + '/tunnel/webx/');

  // H12: an address the server refuses leaves the one it has. ("taken" is another port's.)
  await T.api.http('POST', '/api/forwards', { name: 'taken', port: 4560, mode: 'path' });
  await T.act('services-expose', KEY, 'path');
  await T.until('services: the form again, with the name it has', (p) => svc(p).form?.name === 'webx');
  await T.act('services-edit-name', 'taken');
  await T.act('services-edit-save');
  p = await T.until('services: refused, the form says why', (p) => svc(p).form && !svc(p).form.busy && (svc(p).form.alert || svc(p).form.errors.name));
  t.check('services: and the old address still works', (await hosts()) === 'taken,webx', await hosts());
  await T.act('services-edit-cancel');
  await T.until('services: Cancel closes it', (p) => !svc(p).form);

  // Public: asked first. Not published, nothing changes and the form says so.
  await T.act('services-expose', KEY, 'path');
  await T.until('services: the form once more', (p) => svc(p).form?.name === 'webx');
  await T.act('services-edit-public', 'true');
  await T.act('services-edit-save');
  await T.until('services: publishing asks first', (p) => asks(p, 'Publish webx?'));
  await T.snap('services-publish');
  await T.dialog(false);
  p = await T.until('services: not published, it says so', (p) => /^Not published\./.test(svc(p).form?.errors?.public || ''));
  t.check('services: nothing was sent', !card(await T.props(), KEY)?.public && (await hosts()) === 'taken,webx');
  await T.act('services-edit-save');
  await T.until('services: asked again', (p) => asks(p, 'Publish webx?'));
  await T.dialog(true);
  await T.until('services: it is public', (p) => card(p, KEY)?.public && /\/tunnel\/webx\/$/.test(card(p, KEY)?.link || '') && !svc(p).form);

  // Off takes a forward away: asked first.
  await T.act('services-expose', KEY, 'off');
  await T.until('services: Off asks', (p) => asks(p, 'Remove webx?'));
  await T.dialog(true);
  await T.until('services: the forward goes', (p) => card(p, KEY)?.mode === 'off' && card(p, KEY)?.link === '');
  t.check('services: and on the server', (await hosts()) === 'taken', await hosts());

  // The port: a form; empty clears it.
  await T.act('services-act', 'port', KEY);
  p = await T.until('services: the port\'s form', (p) => asks(p, 'Port of web'));
  if (p) t.check('services: with the port it has', p.dialog.fields[0].value === '4561', p.dialog);
  await T.dialog(false);
  await T.api.http('POST', `/api/services/${encodeURIComponent(KEY)}/tunnel`, { port: 0 });
  await T.until('services: cleared elsewhere, it is cleared here', (p) => card(p, KEY)?.port === 0, 15000);

  // ─── The forwards no service shows ───
  p = await T.until('services: one is under the list', (p) => (svc(p).others || []).some((f) => f.host === 'taken'));
  if (p) { const f = svc(p).others.find((f) => f.host === 'taken'); t.check('services: its address, port and project', /\/tunnel\/taken\/$/.test(f.url) && f.port === 4560 && f.project === '', f); }
  await T.act('services-add-forward', '0', 'demo');
  await T.until('services: the add-forward form', (p) => svc(p).form?.title === 'Add a forward' && svc(p).form.project === 'demo');
  await T.act('services-edit-name', 'loose');
  await T.act('services-edit-save');
  await T.until('services: it needs a port', (p) => svc(p).form?.errors?.port === 'Give the port to forward, 1 to 65535');
  await T.act('services-edit-port', '4562');
  await T.act('services-edit-mode', 'path');
  await T.act('services-edit-watch', 'true');
  await T.snap('services-add-forward');
  await T.act('services-edit-save');
  p = await T.until('services: it is there, for demo, and watched', (p) => (svc(p).others || []).some((f) => f.host === 'loose' && f.project === 'demo' && f.watch) && !svc(p).form);
  await T.act('services-fwd-act', 'watch', 'loose');
  await T.until('services: "Stop warning"', (p) => (svc(p).others || []).find((f) => f.host === 'loose')?.watch === false);
  await T.act('services-fwd-act', 'project', 'taken');
  await T.until('services: Project… asks which', (p) => svc(p).form?.title === 'Which project does taken serve?');
  await T.act('services-edit-project', 'demo');
  await T.act('services-edit-save');
  await T.until('services: it now serves demo', (p) => !svc(p).form && (svc(p).others || []).find((f) => f.host === 'taken')?.project === 'demo');
  for (const h of ['loose', 'taken']) {
    await T.act('services-fwd-act', 'remove', h);
    await T.until(`services: Remove asks (${h})`, (p) => asks(p, `Remove ${h}?`));
    await T.dialog(true);
    await T.until(`services: ${h} is gone`, (p) => !p.dialog && !(svc(p).others || []).some((f) => f.host === h));
  }

  // ─── Live, and its end ───
  const reg = await T.api.http('POST', '/api/services', { alias: 'demo', name: 'other', command: 'sleep 600' });
  t.check('services: registered through the API', reg.body?.ok, reg.body);
  await T.until('services: it arrives live', (p) => !!card(p, 'demo:other'), 15000);
  await T.act('services-scope', 'all');
  await T.until('services: All projects', (p) => svc(p).all === true && svc(p).cards.length === 2);
  await T.act('services-scope', 'one');

  const before = card(await T.props(), KEY)?.measured;
  await T.act('services-act', 'restart', KEY);
  await T.until('services: restarted: another process', (p) => card(p, KEY)?.status === 'Running' && card(p, KEY).measured && card(p, KEY).measured !== before, 20000);
  await T.act('services-act', 'stop', KEY);
  p = await T.until('services: stopped, without figures', (p) => card(p, KEY)?.status === 'Stopped' && card(p, KEY).cpu === '', 20000);

  // One that ends with an error says so, and is not "Starting" for long.
  await T.api.http('POST', '/api/services', { alias: 'demo', name: 'broken', command: 'sh -c "echo no; exit 3"' });
  await T.until('services: one that will fail', (p) => !!card(p, 'demo:broken'), 15000);
  await T.act('services-act', 'start', 'demo:broken');
  p = await T.until('services: it has failed', (p) => card(p, 'demo:broken')?.status === 'Failed', 15000);
  if (p) t.check('services: its dot is bad', card(p, 'demo:broken').tone === 'bad', card(p, 'demo:broken'));

  // Delete: asks first; Cancel keeps it.
  await T.act('services-act', 'delete', 'demo:other');
  await T.until('services: Delete asks first', (p) => asks(p, 'Delete other?'));
  await T.dialog(false);
  await T.until('services: kept', (p) => !p.dialog && !!card(p, 'demo:other'));
  for (const n of ['other', 'broken', 'web']) {
    await T.act('services-act', 'delete', `demo:${n}`);
    await T.until(`services: asked (${n})`, (p) => asks(p, `Delete ${n}?`));
    await T.dialog(true);
    await T.until(`services: ${n} is deleted`, (p) => !p.dialog && !card(p, `demo:${n}`));
  }
  await T.until('services: empty again', (p) => svc(p).cards.length === 0);

  // Off the tab nothing is asked for.
  await T.ui('tab', 'workbench');
  await T.until('services: the figures are not asked for off the tab', (p) => svc(p).polling === false);
}
