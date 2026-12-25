// ─── This PC as a worker: a job's notification (read until round 13) ───
// local/worker.rs: a job that starts or ends on this PC is a notification
// ("Crundi is running a job on this PC", "Job finished on this PC", "Job
// ended on this PC (exit 2)"), its command and project under it. The worker
// program is a stand-in (desktop.mjs's CRUNDI_WORKER) that says what a real
// one says on its stdout; the switch joins this PC as the person's does.

export async function run(T, t) {
  const D = T.D;
  const N = (p) => D(p).notifications || [];
  const W = (p) => D(p).local?.worker || {};
  if (!process.env.CRUNDI_WORKER_STUB) { t.check('worker: the stand-in worker program is set', false); return; }
  await T.act('worker-dir', process.env.CRUNDI_WORKER_DIR);
  const n0 = N(await T.state()).length;
  await T.act('worker-toggle', 'on');
  let p = await T.until('worker: joined, the stand-in running and online', (p) => W(p).configured && W(p).state === 'online', 30000);
  p = await T.until('worker: its job notified: started, finished, ended with its code', (p) => N(p).length >= n0 + 3, 15000);
  const got = N(p || {}).slice(n0).map((n) => [n.title, n.body]);
  t.check('worker: "Crundi is running a job on this PC", its command and project', got.some(([a, b]) => a === 'Crundi is running a job on this PC' && b === 'npm test (demo)'), got);
  t.check('worker: "Job finished on this PC"', got.some(([a, b]) => a === 'Job finished on this PC' && b === 'npm test (demo)'), got);
  t.check('worker: "Job ended on this PC (exit 2)"', got.some(([a, b]) => a === 'Job ended on this PC (exit 2)' && b === 'make (demo)'), got);
  t.check('worker: …none of them opens a chat', N(p || {}).slice(n0).every((n) => n.chat === ''), N(p || {}).slice(n0));
  await T.act('worker-toggle', 'off');
  await T.until('worker: switched off', (p) => W(p).state === 'off' || W(p).enabled === false, 15000);
}
