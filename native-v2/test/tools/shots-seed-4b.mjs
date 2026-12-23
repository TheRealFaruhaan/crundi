// What delivery 4b's pictures need on the pictures' server (shots-seed.mjs says
// when it runs; shots-states-4b.mjs has the pictures). Harbour's notes, ideas,
// media, schedules, services, messages and secrets are scripts/seed-tabs-try.mjs's;
// this adds a project of its own, Quay, with what those have not: a page of every
// kind of block, ideas linked to a finished card, a sub task and one that is gone,
// a video, and a schedule of each kind that is on (none of them is due while a
// picture is taken). What is the machine's own, Docker, Homepool, the workers, the
// browsers and most of Settings, is not made at all: this delivery's front answers
// it (shots-front-4b.mjs), which `after` starts and gives as the session's `front`.
import { execFileSync, spawn } from 'node:child_process';
import { openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { picture } from './shots-kit.mjs';
import { pdf, wav } from '../../../scripts/seed-tabs-try.mjs';

const DAY = 24 * 3600_000, PROJECT = 'quay';
/** Three still seconds of 960x540, so that a player has a picture and a length. */
const VIDEO = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAASvEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggErTbuMU6uEHFO7a1OsggSZ7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiECfQAAAAAAAFlSua86uAQAAAAAAAEXXgQFzxYjfqfiVWjk1OpyBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+ODhB3NZQDglrCCA8C6ggIcmoECU8CBAVWwhFW5gQESVMNnQIBzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYwLjE2LjEwMHNz2mPAi2PFiN+p+JVaOTU6Z8ilRaOHRU5DT0RFUkSHmExhdmM2MC4zMS4xMDIgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDIuMDAwMDAwMDAwAB9DtnVC4ueBAKBB6KFBg4EAAACCSYNCADvwIbYCOCQcGPYQAQhiC5ZxXrSMDvT/k+H8TxnqvovyfL5j9jCwA0OY3FI8wAAAAAEHE7//7sT2tpC54r7fy+NN/45fgNDEhJyXvgFUE2xtXPiqsg4VpRGTcms73c5D6E9Hu/pQG2+y2XpeZv03KVyeq071Ch3TT5gFeXhvqiw7Kf6YCMMMAgOp/CoDV4SgZw889KOq7S/pW0bmFLH3oQ/P2EMOq40uPQhYr4JC2OhFvrDX5a6P1trIpQgNwxYjMIIaWgKag4AosFZvcA6PSJnkvRs0q4sUl1Lcy+nFKbTM2WyzjtQ2HtorzG9el/A8lafksZC69evWzmYLlBNrKdkP9HeDcfV4UGIUPSBtQVtyxfYJ4XD9miWMm8cA1MvuV8fj5/IeX6Al6FtyWY5EidFeowXIzc6InnAc3/sT/DdaCofeaFP/T9rHxgYzjOzjSjTaM6eGsWWiOID5jDUEHTWJ3+U6lUN6iRnMeVnx7BPINY8tW0VDjtDAAHWh36bd7oEBpdiCSYNCADvwIbYAOCQcGPYQAFBh9jr2gFzR7gAAAAAAGmbh1jQzw35EeHHjx48ePDjx48ePJBiKkR34ZuHWNDPDhSSI8ePHjx4cePHjx48eHHnc47RUOMAAoNihqIEB9ACGAECSHARZAQAFACfRbsojea0IAAAAAAAGaqfLwD94ai7aFgB1oaempe6BAaWghgBAkhwAWQEABAAmrKI3mtCAAAAAAARqMGRoai7aFgD7gv4MoMyhoYED6ACGAECSnARYAQABgCAAAAAAAAZqlO9vUyhqLtoWAHWhoqag7oEBpZuGAECSnABYAQABgCAAAAAAAARqMGRoai7aFgD7gv4MoMqhn4EF3ACGAECSHABZAQABgCAAAAAAAARqMGRoai7aFgB1oaKmoO6BAaWbhgBAkhwAWQEAAYAgAAAAAAAEajBkaGou2hYA+4L+DBxTu2uRu4+zgQC3iveBAfGCAbHwgQM=';

const b = (type, text, more = {}) => ({ type, text, ...more });
const PAGES = [
  ['Moorings', [
    b('h1', 'Moorings for the winter'), b('p', 'Who lies where from <strong>November</strong> to <em>March</em>, and what each berth still needs. The <a href="https://example.com/tides">tide table</a> hangs by the door.'),
    b('h2', 'Before the first frost'), b('todo', 'Turn off the water on the north pier', { checked: true }), b('todo', 'Double the lines on berths 7 to 12'), b('todo', 'Fenders for the ferry', { level: 1 }),
    b('h3', 'In this order'), b('number', 'North pier'), b('number', 'Fuel dock'), b('number', 'The pontoon, both sides', { level: 1 }), b('number', 'South pier'),
    b('bullet', 'Boats that stay in the water'), b('bullet', 'Miso, berth 4', { level: 1 }), b('bullet', 'Late Tide, berth 9', { level: 1 }), b('bullet', 'Boats that come out', { folded: true }), b('bullet', 'Blue Heron', { level: 1 }),
    b('quote', 'A line that is too short breaks twice.'),
    { type: 'code', lang: 'js', text: "export const free = (berths) => berths.filter((b) => !b.boat);\n\nexport const depth = (b, tide) => (b.metres + tide).toFixed(1);" },
    { type: 'table', header: true, rows: [['Berth', 'Boat', 'Metres', 'Lines'], ['4', 'Miso', '2.4', 'doubled'], ['7', 'free', '3.1', ''], ['9', 'Late Tide', '3.0', 'to do']] },
    { type: 'divider' }, b('p', 'Next look round: the first Monday of the month.')]],
  ['Harbour fees', [b('p', 'Paid by the week, the month or the season.'), b('bullet', 'Up to 8 metres'), b('bullet', 'Up to 12 metres')]],
  ['Keys', [b('p', 'Two for the fuel dock, one for the crane.')]],
];
const CARDS = [['Double the winter lines', 'in_progress', ['Berth 7', 'Berth 9', 'Berth 12']], ['Turn off the north pier’s water', 'done', []], ['A new sign for the fuel dock', 'todo', []]];
// [text, more, children]; card: [which of CARDS, which of its sub tasks]
const IDEAS = ['Winter at the quay', { notes: ['Everything that has to be done before the first frost.'] }, [
  ['Water', { card: [1] }, [['Drain the pipes', { card: [1] }], ['A tap for the last boat']]],
  ['Lines', { card: [0], notes: ['The old ones were cut to size for the summer berths.', 'Ask at the sail loft for thimbles.'] }, [['Thimbles'], ['Berth 9 first', { card: [0, 1] }]]],
  ['Signs', { gone: true }, [['One at the fuel dock']]],
]];

/** Quay, a folder with a page in it. */
export async function before({ D, now, put, git, registerProject }) {
  const dir = join(D, PROJECT);
  put(dir, 'README.md', '# Quay\n\nThe berths, the lines and the winter.\n'); put(dir, 'package.json', JSON.stringify({ name: PROJECT, private: true, scripts: { test: 'node --test' } }, null, 2) + '\n');
  git(dir, ['init', '-q', '-b', 'main']); git(dir, ['config', 'user.name', 'Ada Lovelace']); git(dir, ['config', 'user.email', 'ada@example.com']); git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'Start the quay'], now - 9 * DAY);
  const r = registerProject(PROJECT, dir, 'Quay'); if (r && r.ok === false) throw new Error(r.error);
}

/** Once it runs: Quay's own things by the server's API, then the front. */
export async function after({ call, session }) {
  const project = PROJECT, post = (path, body) => call('POST', path, { project, ...body }), ids = {};
  for (const [title, blocks] of [['An old list', [b('p', 'Last winter’s.')], true], ...[...PAGES].reverse()]) { const r = await post('/api/notes', { action: 'create', title, blocks }); if (title === 'An old list') await post('/api/notes', { action: 'delete', id: r.page.id }); else ids['note' + title.split(' ')[0]] = r.page.id; }
  const cards = [];
  for (const [title, status, todos] of CARDS) cards.push((await post('/api/kanban', { action: 'addTask', title, description: 'Before the first frost.', status, todos })).task);
  const extra = (await post('/api/kanban', { action: 'addTask', title: 'A sign nobody wanted', status: 'backlog' })).task;
  const plant = async ([text, more = {}, kids = []], parentId) => {
    const card = more.gone ? extra : more.card ? cards[more.card[0]] : null, todo = more.card && more.card.length > 1 ? card.todos[more.card[1]] : null;
    const n = (await post('/api/mindmap', { action: 'addNode', text, parentId, notes: more.notes, project: undefined, ...(card ? { project, taskId: card.id, ...(todo ? { todoId: todo.id } : {}) } : {}) })).node;
    ids['idea' + text.split(' ')[0]] = n.id;
    for (const k of kids) await plant(k, n.id);
  };
  await plant(IDEAS, null);
  await post('/api/mindmap', { action: 'scopeProject', id: ids.ideaWinter });
  await plant(['Ask the harbour master'], null);   // of no project
  await post('/api/kanban', { action: 'deleteTask', taskId: extra.id });
  const file = (name, body, link) => post('/api/media/upload', { name, data: Buffer.from(body).toString('base64'), ...(link ? { link } : {}) });
  await file('berth-plan.pdf', pdf('Berths 1 to 24, winter plan.')); await file('fog-signal.wav', wav());
  await file('keys-of-the-dock.zip', Buffer.concat([Buffer.from('PK\x05\x06', 'latin1'), Buffer.alloc(18)]));
  await file('fees.csv', 'berth,metres,fee\n4,2.4,120\n7,3.1,150\n9,3.0,150\n');
  await file('north-pier.png', picture(1280, 853), { type: 'task', taskId: cards[0].id }); await file('knots.png', picture(600, 800), { type: 'task', taskId: cards[0].id }); await file('berth-nine.png', picture(900, 600), { type: 'todo', taskId: cards[0].id, todoId: cards[0].todos[1].id });
  await file('first-frost.webm', Buffer.from(VIDEO, 'base64')); await file('winter-sketch.png', picture(1000, 700), { type: 'node', nodeId: ids.ideaLines });
  // On, and not due: days after tomorrow, a date far off, or only when it is called.
  const far = new Date(Date.now() + 30 * DAY), ymd = `${far.getFullYear()}-${String(far.getMonth() + 1).padStart(2, '0')}-${String(far.getDate()).padStart(2, '0')}`, dow = new Date().getDay(), days = [(dow + 2) % 7, (dow + 4) % 7].sort();
  const SCHEDULES = [
    ['Look at the lines', { mode: 'recurring', time: '07:30', days }, { kind: 'chat', mode: 'normal', model: 'sonnet', effort: 'medium', session: 'new', cwd: '', prompt: 'Read the wind forecast and say which berths need a second line.' }, [{ type: 'usage', metric: '5h', op: 'below', value: 60 }, { type: 'kanban', taskId: cards[0].id, todoId: '', status: 'in_progress' }]],
    ['Order the salt', { mode: 'once', date: ymd, time: '09:00' }, { kind: 'agent', agent: 'claude', mode: 'normal', model: 'opus', effort: 'high', session: 'new', prompt: 'Write the order for forty bags of salt.' }, []],
    ['A boat calls ahead', { mode: 'webhook' }, { kind: 'chat', mode: 'normal', model: '', effort: '', session: 'new', cwd: '', prompt: 'Find a berth for {{payload.boat}}, {{payload.metres}} metres.' }, []],
    ['Count the berths', { mode: 'recurring', time: '18:00', days: [days[0]] }, { kind: 'command', command: 'node --test' }, [{ type: 'terminals', op: 'below', value: 2 }]],
  ];
  for (const [name, when, action, conditions] of SCHEDULES) ids['sched' + name.split(' ')[0]] = (await post('/api/schedules', { action: 'add', schedule: { name, project, when, action, conditions, enabled: name !== 'Count the berths', tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(when.mode === 'webhook' ? { webhook: { auth: 'key' } } : {}) } })).schedule.id;

  const port = session.port + 4, D = `/tmp/crundi-devtest-${session.port}`;
  if (execFileSync('ss', ['-ltnH', `sport = :${port}`]).toString().trim()) throw new Error(`port ${port} (delivery 4b's front's) is taken; pick another port`);
  const out = openSync(`${D}/front-4b.log`, 'a');
  const f = spawn(process.execPath, [fileURLToPath(new URL('shots-front-4b.mjs', import.meta.url)), String(port), new URL(session.front).port, D], { detached: true, stdio: ['ignore', out, out] });
  writeFileSync(`${D}/front-4b.pid`, String(f.pid));
  f.unref();
  return { ...ids, quayCard: cards[0].id, front: `http://127.0.0.1:${port}` };
}
