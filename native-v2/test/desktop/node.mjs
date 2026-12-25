// ─── The homepool node: off until shared ───
// (native-gpui/test/desktop.mjs's section.) Nothing runs for it until the
// owner shares this PC from the Homepool tab. The Homepool tab's "This PC"
// card is told by this very node (desktop's `homepool::Host`).

export async function run(T, t) {
  const r = await T.act('homepool-status');
  t.check('the node is off, with this PC\'s id', r.ok && r.status.state === 'off' && /^pc-/.test(r.status.deviceId), r);
  t.check('…not set up, no streams, nothing sent', r.status.configured === false && r.status.enabled === false && r.status.streams === 0 && r.status.bytesUp === 0 && r.status.bytesDown === 0, r.status);

  const pc = (s) => s.areas?.ops?.homepool?.pc;
  const nodes = async () => (await T.api.http('GET', '/api/homepool')).body.nodes || [];
  await T.ui('tab', 'homepool');
  await T.until('the Homepool tab knows this PC (the server runs on it)', (s) => pc(s)?.is === 'Server');
  // As if the server stood elsewhere: shared, the node itself runs, and stops again.
  await T.ui('ops:homepool-local', 'false');
  await T.until('this PC is not shared', (s) => pc(s)?.is === 'NotShared');
  await T.ui('ops:homepool-pc', 'share');
  await T.until('it asks for its name and its network', (s) => s.areas.ops.homepool.sheet?.ok === 'Share');
  await T.ui('ops:homepool-sheet', 'network', 'home');
  await T.ui('ops:homepool-sheet', 'ok');
  await T.until('shared: the card shows the node of this PC', (s) => pc(s)?.is === 'Here' && pc(s).on);
  const on = await T.act('homepool-status');
  t.check('the node itself is set up and switched on', on.status.configured && on.status.enabled, on.status);
  t.check('and the server has it, by this PC\'s id', (await nodes()).some((n) => n.deviceId === r.status.deviceId), await nodes());
  t.check('and nothing goes through it', on.status.streams === 0, on.status);
  await T.ui('ops:homepool-pc', 'stop');
  await T.until('Stop sharing asks first', (s) => s.dialog?.title === 'Stop sharing this PC?');
  await T.ui('dialog-answer', 'true', '');
  await T.until('stopped', (s) => pc(s)?.is === 'NotShared');
  const off = await T.act('homepool-status');
  t.check('the node forgot the server, and keeps this PC\'s id', !off.status.configured && !off.status.enabled && off.status.deviceId === r.status.deviceId, off.status);
  t.check('and the server has it no more', !(await nodes()).some((n) => n.deviceId === r.status.deviceId));
  await T.ui('tab', 'workbench');
}
