// Delivery 3's front, before the other two (shots-seed-3.mjs starts it, and gives
// its address as the session's `front`). It is shots-front-2.mjs's, with the
// scenes of shots-states-3.mjs in the place of delivery 2's and the chat of the
// project Ferry desk in the place of theirs: what a scene there can say (chat,
// calls, voice) is what one here can. It ends by itself with the server.
//
//   node test/tools/shots-front-3.mjs <its port> <the second front's port> <the server's folder> <the chat's id>
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { front } from './shots-front-2.mjs';
import { scenes as theirs } from './shots-states-2.mjs';
import { scenes } from './shots-states-3.mjs';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [port, behind, D, chat] = process.argv.slice(2);
  // (In this process only: the second front has its own copy.)
  for (const n of Object.keys(theirs)) delete theirs[n];
  Object.assign(theirs, scenes);
  // The one chat a scene may change is this one, whatever the session behind says it is.
  await front({ port: Number(port), behind: Number(behind), session: { get pics() { return chat; }, set pics(v) { /* delivery 2's */ } } });
  const alive = () => { try { process.kill(Number(readFileSync(`${D}/server.pid`, 'utf8')), 0); return true; } catch { return false; } };
  setInterval(() => { if (!existsSync(D) || !alive()) process.exit(0); }, 2000);
}
