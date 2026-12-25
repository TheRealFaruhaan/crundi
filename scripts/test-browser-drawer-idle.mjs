// Drawer tabs are the person's: the server's 10-minute idle close for hidden
// browsers must never reach them. instFor() gives a drawer key a throwaway
// record on every call, so an idle timer on it could never be cleared and
// closed the person's tab 10 minutes after any tool call (seen 13 Dec 2026).
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/browser.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, name) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${name}`); if (!c) failed++; };
const body = (name) => { const i = src.indexOf(`function ${name}(`); const j = src.indexOf('\n}\n', i); return i < 0 ? '' : src.slice(i, j); };
const idle = body('resetIdleTimer');
ok(/if \(!inst \|\| inst\.drawer\) return;/.test(idle), 'resetIdleTimer leaves drawer tabs alone');
ok(idle.indexOf('inst.drawer') < idle.indexOf('setTimeout'), '...before any timer is set');
ok(/drawer: true/.test(body('instFor')), 'instFor still marks a drawer key as a drawer record');
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
