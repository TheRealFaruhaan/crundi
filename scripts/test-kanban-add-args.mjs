// kanban_add_task: new cards go in Backlog, and a wrong field is refused
// instead of quietly landing the card in To do (which can start a factory run).
import { checkAddArgs } from '../src/kanban-store.js';

let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) failed++; };

let r = checkAddArgs({ title: 'A', alias: 'p' });
ok(r.ok && r.task.status === 'backlog', 'no status: Backlog');
r = checkAddArgs({ title: 'A', status: 'todo', alias: 'p', sessionId: 's' });
ok(r.ok && r.task.status === 'todo', 'status todo when asked');
r = checkAddArgs({ title: 'A', column: 'backlog', alias: 'p' });
ok(!r.ok && /"column"/.test(r.error) && /status/.test(r.error), 'column is refused, and names status');
r = checkAddArgs({ title: 'A', status: 'Backlog' });
ok(!r.ok && /not a column/.test(r.error), 'a status that is not a column is refused');
r = checkAddArgs({ title: 'A', description: 'd', todos: ['x'], status: '' });
ok(r.ok && r.task.status === 'backlog' && r.task.todos[0] === 'x', 'empty status: Backlog, fields kept');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
