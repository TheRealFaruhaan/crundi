// operations.mjs's "homepool" section: run(T, t) with T from t.begin('ops') (test/lib.mjs).
//
// Everything here is the test server's own homepool (its own data folder,
// HOMEPOOL_DISABLE=1: no listeners); the live server's is never touched.
// This PC's node is a stand-in (homepool-pc-is): no connection is lent.
export async function run(T, t) {
  const hp = (p) => p.areas.ops.homepool;
  const net = (p, name) => hp(p).nets.find((n) => n.name === name);
  const key = (p, name) => hp(p).keys.find((k) => k.name === name);
  const node = (p, id) => [...hp(p).nets.flatMap((n) => n.nodes), ...hp(p).loose].find((n) => n.id === id);
  const post = (body) => T.api.http('POST', '/api/homepool', body);
  /** A question of the shared layer, by its title. */
  const asks = (title) => T.until(`homepool: asked first: ${title}`, (p) => p.dialog?.title === title);
  const sheet = (title) => T.until(`homepool: the form "${title}"`, (p) => hp(p).sheet?.title === title && hp(p).modal);
  const once = async (name) => { await T.act('homepool-once', 'done'); await T.until(`homepool: ${name}: shown once`, (p) => !hp(p).once && !hp(p).modal); };
  /** 3 s with none of the tab's views drawn. */
  const still = async (name) => {
    await T.ui('toasts-clear');
    await t.sleep(1500);
    const mine = (s) => Object.fromEntries(Object.entries(s.renders || {}).filter(([k]) => k.startsWith('homepool')));
    const a = mine(await T.state());
    await t.sleep(3000);
    const more = Object.entries(mine(await T.state())).filter(([k, n]) => n !== (a[k] ?? 0));
    t.check(`homepool: ${name}: still for 3 s, nothing of it is drawn`, more.length === 0, more);
  };

  await T.ui('tab', 'homepool');
  let p = await T.until('homepool: it loads', (p) => hp(p).state === 'data' && hp(p).nets.length >= 3, 20000);
  if (!p) return;
  let h = hp(p);
  t.check('homepool: Networks, Access, Activity (Requests only while something waits)', h.tabs.join() === 'Networks,Access,Activity' && h.waiting === 0 && h.polling, h.tabs);
  t.check('homepool: the bar\'s figures', ['up', 'nodes', 'used', 'keys', 'today'].every((k) => k in h.sum) && h.sum.nodes === 0 && h.sum.keys === 0, h.sum);
  t.check('homepool: the server (always up), the bridge, Home', h.nets.some((n) => n.id === 'server' && n.word === 'always up') && h.nets.some((n) => typeof n.on === 'boolean') && !!net(p, 'Home') && net(p, 'Home').nodes.length === 0, h.nets);
  await T.snap('homepool-networks');
  await still('its networks');

  // ─── A network ───
  await T.act('homepool-add', 'network');
  p = await sheet('Add a network');
  t.check('homepool: a network needs a name', hp(p).sheet.waits, hp(p).sheet);
  await T.act('homepool-sheet', 'name', 'Office');
  await T.act('homepool-sheet', 'ok');
  p = await T.until('homepool: the network is added', (p) => !!net(p, 'Office') && !hp(p).sheet);
  const office = net(p, 'Office').id;
  await T.act('homepool-net', 'rename', office);
  await T.until('homepool: Rename has its name in it', (p) => hp(p).sheet?.values.name === 'Office');
  await T.act('homepool-sheet', 'name', 'Lab');
  await T.act('homepool-sheet', 'ok');
  await T.until('homepool: the network renamed', (p) => net(p, 'Lab')?.id === office && !hp(p).sheet);

  // ─── A node in Home: its code shown once ───
  await T.act('homepool-add', 'node');
  p = await sheet('Add a node');
  t.check('homepool: a node needs a name; Home is offered', hp(p).sheet.waits && /Home/.test(hp(p).sheet.choices.network), hp(p).sheet);
  await T.act('homepool-sheet', 'name', 'Test node');
  await T.act('homepool-sheet', 'network', 'home');
  await T.act('homepool-sheet', 'ok');
  p = await T.until('homepool: the node is ready: its code and QR', (p) => /is ready/.test(hp(p).once?.title || '') && hp(p).once.qr, 15000);
  if (p) t.check('homepool: the code and the docker line', hp(p).once.rows[0][1].length > 20 && hp(p).once.rows.some((r) => r[1].startsWith('docker run')), hp(p).once.rows.map((r) => r[0]));
  await T.snap('homepool-node-setup');
  await once('the node\'s code');
  p = await T.until('homepool: the node stands in Home, not up', (p) => net(p, 'Home')?.nodes.some((x) => x.name === 'Test node' && x.dot !== 'ok'));
  const nid = net(p, 'Home').nodes[0].id;
  t.check('homepool: its line says what it is', /Standalone node/.test(node(p, nid).sub), node(p, nid));

  // Move, switch off, rename, a new key.
  await T.act('homepool-node', `to:${office}`, nid);
  await T.until('homepool: moved to the other network', (p) => net(p, 'Lab')?.nodes.some((x) => x.id === nid));
  await T.act('homepool-toggle', 'node', nid, 'false');
  await T.until('homepool: switched off', (p) => node(p, nid)?.on === false);
  await T.act('homepool-node', 'rename', nid);
  await T.until('homepool: Rename has the node\'s name in it', (p) => hp(p).sheet?.values.name === 'Test node');
  await T.act('homepool-sheet', 'name', 'Lab node');
  await T.act('homepool-sheet', 'ok');
  await T.until('homepool: the node renamed', (p) => node(p, nid)?.name === 'Lab node' && !hp(p).sheet);
  await T.act('homepool-node', 'reissue', nid);
  await asks('New key for Lab node?');
  await T.dialog(true);
  await T.until('homepool: the new code is shown', (p) => hp(p).once?.rows?.[0]?.[1].length > 20);
  await once('the new code');

  // ─── Access for a piece of software: the secret shown once ───
  await T.act('homepool-tab', 'access');
  await T.until('homepool: no access yet', (p) => hp(p).tab === 'access' && hp(p).keys.length === 0);
  await T.act('homepool-add', 'access');
  p = await T.until('homepool: Give access, on a page of its own', (p) => hp(p).view === 'edit' && hp(p).edit?.title === 'Give access' && !hp(p).edit.locked);
  await T.act('homepool-edit', 'kind', 'software');
  await T.act('homepool-edit', 'nets', '');
  await T.act('homepool-edit', 'ok');
  p = await T.until('homepool: a name and at least one network, said under them', (p) => hp(p).edit?.errs.name && hp(p).edit.errs.nets === 'Pick at least one network');
  await T.act('homepool-edit', 'name', 'scraper-test');
  await T.act('homepool-edit', 'nets', `server,${office}`);
  await T.act('homepool-edit', 'fb', 'true');
  await T.act('homepool-edit', 'slots', '4');
  await T.act('homepool-edit', 'ok');
  p = await T.until('homepool: the secret is shown once', (p) => /scraper-test/.test(hp(p).once?.title || '') && hp(p).once.rows[0][0] === 'User' && hp(p).once.rows[1][0] === 'Password', 15000);
  if (p) {
    const pass = hp(p).once.rows[1][1];
    const cp = await T.act('homepool-once', 'Password');
    t.check('homepool: Copy copies the password', cp.text === pass && (await T.props()).clipboard === pass);
    const all = await T.act('homepool-once', 'copy');
    t.check('homepool: Copy the setup copies all of it', all.text.includes(pass) && /^user: /m.test(all.text));
  }
  await once('the secret');
  p = await T.until('homepool: the key, and its line', (p) => hp(p).view === 'list' && hp(p).keys.length === 1 && key(p, 'scraper-test')?.on === true);
  const id = key(p, 'scraper-test').id;
  await T.act('homepool-key', 'open', id);
  await T.until('homepool: the key\'s own page, How to use open for software', (p) => hp(p).view === 'key' && hp(p).key === id && hp(p).how === true);
  await T.act('homepool-key', 'how', id);
  await T.until('homepool: How to use closes', (p) => hp(p).how === false);
  await T.act('homepool-key', 'how', id);
  await T.until('homepool: and opens', (p) => hp(p).how === true);
  await T.snap('homepool-access');
  await still('a key\'s page');
  await T.act('homepool-back');
  await T.act('homepool-toggle', 'key', id, 'false');
  await T.until('homepool: the key switched off', (p) => key(p, 'scraper-test')?.on === false);

  // Change: its kind is fixed, and what was typed is asked about.
  await T.act('homepool-key', 'edit', id);
  await T.until('homepool: Change locks its kind', (p) => hp(p).edit?.locked && hp(p).edit.name === 'scraper-test' && hp(p).edit.ok === 'Save');
  await T.act('homepool-edit', 'nets', 'server');
  await T.act('homepool-edit', 'cap', '100');
  await T.act('homepool-edit', 'expires', '2030-01-02 03:04');
  await T.act('homepool-back');
  await asks('Leave this page?');
  await T.dialog(false);
  await T.until('homepool: Cancel stays in the form', (p) => !p.dialog && hp(p).edit?.cap === '100');
  await T.act('homepool-edit', 'ok');
  p = await T.until('homepool: saved', (p) => hp(p).view !== 'edit' && !hp(p).edit);
  const stored = async () => (await T.api.http('GET', '/api/homepool')).body.keys;
  let k = (await stored()).find((x) => x.id === id);
  t.check('homepool: changed, it is still its own key', hp(p).keys.length === 1 && hp(p).keys[0].id === id && k.dailyCapMb === 100 && !!k.expiresAt && k.networks.join() === 'server', k);

  // A second key with OK pressed twice: one key, and its secret shown (A3).
  await T.act('homepool-add', 'access');
  await T.until('homepool: Give access again, empty', (p) => hp(p).edit?.title === 'Give access' && hp(p).edit.name === '');
  await T.act('homepool-edit', 'kind', 'software');
  await T.act('homepool-edit', 'name', 'second-test');
  await T.act('homepool-edit', 'nets', 'server');
  await T.many(['ops:homepool-edit', 'ok'], ['ops:homepool-edit', 'ok']);   // in one turn of the UI
  await T.until('homepool: the second key\'s secret', (p) => /second-test/.test(hp(p).once?.title || ''), 15000);
  await once('the second secret');
  p = await T.until('homepool: two keys, not three', (p) => hp(p).keys.length === 2 && !!key(p, 'second-test'));
  const second = JSON.stringify((await stored()).find((x) => x.name === 'second-test'));
  // The first changed again: the second stays as it was.
  await T.act('homepool-key', 'edit', id);
  await T.until('homepool: the first key\'s form', (p) => hp(p).edit?.name === 'scraper-test');
  await T.act('homepool-edit', 'cap', '200');
  await T.act('homepool-edit', 'ok');
  await T.until('homepool: the first saved', (p) => hp(p).view !== 'edit' && !hp(p).edit);
  const after = await stored();
  t.check('homepool: the second key is its own', after.find((x) => x.id === id).dailyCapMb === 200 && JSON.stringify(after.find((x) => x.name === 'second-test')) === second, after);
  await T.act('homepool-key', 'remove', JSON.parse(second).id);
  await T.until('homepool: Revoke the second asks', (p) => /second-test/.test(p.dialog?.title || '') && p.dialog.danger);
  await T.dialog(true);
  await T.until('homepool: one key left', (p) => hp(p).keys.length === 1);

  // ─── The browser's key: changed here, it is still the browser's, with the chats and projects it was given (H5) ───
  await post({ action: 'key-add', key: { kind: 'browser', networks: ['home'], browserChats: ['chat-1'], browserProjects: ['demo'] } });
  await T.act('homepool-load');
  p = await T.until('homepool: the PC browser\'s key', (p) => !!key(p, 'PC browser'));
  const bid = key(p, 'PC browser').id;
  await T.act('homepool-key', 'edit', bid);
  await T.until('homepool: the browser\'s key in the form', (p) => hp(p).edit?.locked && hp(p).edit.name === 'PC browser');
  await T.act('homepool-edit', 'nets', 'server');
  await T.act('homepool-edit', 'fb', 'true');
  await T.act('homepool-edit', 'ok');
  await T.until('homepool: the browser\'s key saved', (p) => hp(p).view !== 'edit' && !hp(p).edit);
  k = (await stored()).find((x) => x.id === bid);
  t.check('homepool: still the browser\'s, with its chats and projects', k.kind === 'browser' && k.browserChats?.join() === 'chat-1' && k.browserProjects?.join() === 'demo' && k.networks.join() === 'server' && k.fallbackToServer === true, k);
  await post({ action: 'key-remove', id: bid });
  await T.act('homepool-load');

  // ─── Activity ───
  await T.act('homepool-tab', 'activity');
  p = await T.until('homepool: what was changed', (p) => hp(p).tab === 'activity' && hp(p).log.some((l) => /Lab renamed/.test(l[0])) && hp(p).log.some((l) => /scraper-test/.test(l[0])));
  await T.snap('homepool-activity');
  await still('its activity');

  // ─── The standalone bridge off and on again ───
  await T.act('homepool-tab', 'networks');
  const pool = (p) => hp(p).nets.find((n) => typeof n.on === 'boolean');
  await T.act('homepool-toggle', 'pool', 'pool', 'false');
  await T.until('homepool: the bridge off', (p) => pool(p).on === false);
  await T.act('homepool-toggle', 'pool', 'pool', 'true');
  await T.until('homepool: the bridge on', (p) => pool(p).on === true);

  // ─── This PC, shared and stopped (HP4) ───
  await T.act('homepool-local', 'false');
  await T.act('homepool-pc-is', JSON.stringify({ configured: false, enabled: false, state: 'off', name: 'Desk PC', deviceId: 'pc-test' }));
  await T.until('homepool: This PC, not shared', (p) => hp(p).pc?.is === 'NotShared');
  await T.act('homepool-pc', 'share');
  await sheet('Share this PC\u2019s connection');
  await T.act('homepool-sheet', 'network', 'home');
  await T.act('homepool-sheet', 'ok');
  p = await T.until('homepool: This PC is shared, a node of Home', (p) => hp(p).pc?.is === 'Here' && hp(p).pc.on && net(p, 'Home').nodes.some((n) => n.name === 'Desk PC'));
  await T.snap('homepool-this-pc');
  await T.act('homepool-pc', 'stop');
  await asks('Stop sharing this PC?');
  t.check('homepool: nothing stops before the answer', !!net(await T.props(), 'Home').nodes.length);
  await T.dialog(true);
  await T.until('homepool: stopped: not shared, and the node is gone from the server', (p) => hp(p).pc?.is === 'NotShared' && net(p, 'Home').nodes.length === 0);

  // ─── Revoke, remove the node and the network (each asks first) ───
  await T.act('homepool-key', 'remove', id);
  await T.until('homepool: Revoke asks first', (p) => /scraper-test/.test(p.dialog?.title || '') && p.dialog.danger);
  await T.dialog(true);
  await T.until('homepool: revoked', (p) => hp(p).keys.length === 0);
  await T.act('homepool-node', 'remove', nid);
  await T.until('homepool: Remove asks first', (p) => /Lab node/.test(p.dialog?.title || '') && p.dialog.danger);
  await T.dialog(true);
  await T.until('homepool: the node removed', (p) => !node(p, nid));
  await T.act('homepool-net', 'remove', office);
  await T.until('homepool: Remove network asks first', (p) => /Lab/.test(p.dialog?.title || '') && p.dialog.danger);
  await T.dialog(true);
  await T.until('homepool: the network removed', (p) => !net(p, 'Lab'));

  await T.ui('tab', 'workbench');
  await T.until('homepool: off the tab nothing is asked', (p) => !hp(p).polling && !hp(p).shown);
}
