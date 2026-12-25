#!/usr/bin/env node
/**
 * test-chat-models.mjs — the model list (docs/build/redesign-3.md, 2.3 and D5;
 * capability 'chat-models'): modelsFromInit on Claude Code 2.1.347's captured
 * initialize answer (scripts/fixtures/claude-init-models-2.1.347.json): the
 * four, in order and words, no `default`, no overflow; the fallback before any
 * chat has started; windowOf; the store keeping the list across a restart.
 *
 * Run: node scripts/test-chat-models.mjs
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-models-'));
process.env.HOME = process.env.USERPROFILE = tmp;
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

const M = await import('../src/chat-models.js');
const init = JSON.parse(read('scripts', 'fixtures', 'claude-init-models-2.1.347.json')).models;
const list = M.modelsFromInit(init);
ok(list.map((m) => m.name).join(', ') === 'Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5', 'from Claude Code: the four, in its words and order, Fable moved first', list.map((m) => m.name).join(', '));
ok(list.map((m) => m.id).join() === 'fable,opus,sonnet,haiku' && !list.some((m) => m.id === 'default'), 'from Claude Code: ids are the aliases; no default');
ok(list.map((m) => m.full).join() === 'claude-fable-5-2,claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5', 'from Claude Code: the full ids (resolvedModel)');
ok(list.map((m) => m.description).join(' | ') === 'For your toughest challenges | For complex work and everyday tasks | Most efficient for simpler tasks | Fastest for quick answers', 'from Claude Code: the design\'s descriptions');
ok(list.every((m) => m.efforts.join() === 'low,medium,high,xhigh,max'), 'from Claude Code: the five effort levels each');
ok(!list.some((m) => /4-5|fable-5-1|sonnet-5$/.test(m.full)), 'from Claude Code: the overflow (older) ones left out');
ok(M.fableFirst([{ id: 'opus' }, { id: 'sonnet' }, { id: 'x', full: 'claude-fable-6' }, { id: 'haiku' }]).map((m) => m.id).join() === 'x,opus,sonnet,haiku'
  && M.fableFirst([{ id: 'opus' }, { id: 'haiku' }]).map((m) => m.id).join() === 'opus,haiku' && M.fableFirst(null).length === 0, 'fableFirst: Fable heads the list, the rest keep their order');
ok(M.modelsFromInit(null).length === 0 && M.modelsFromInit([{ value: '' }, { value: 'default' }]).length === 0, 'nothing usable: an empty list');

ok(M.FALLBACK_MODELS.map((m) => `${m.id}:${m.name}`).join() === list.map((m) => `${m.id}:${m.name}`).join(), 'the fallback is the same four, in the same words');
ok(JSON.stringify(M.FALLBACK_MODELS.map((m) => m.description)) === JSON.stringify(list.map((m) => m.description)), 'the fallback\'s descriptions match');

ok(M.windowOf('claude-opus-5-5') === 1000000 && M.windowOf('claude-sonnet-5-5') === 1000000 && M.windowOf('claude-haiku-5-5') === 1000000, 'windowOf: Opus, Sonnet, Haiku 5.5: 1M');
ok(M.windowOf('claude-fable-5-2') === 1000000 && M.windowOf('fable') === 1000000, 'windowOf: Fable: 1M');
ok(M.windowOf('claude-haiku-4-5-20251001') === 200000, 'windowOf: Haiku 4.5: 200k');
ok(M.windowOf('opus') === 1000000 && M.windowOf('sonnet[1m]') === 1000000, 'windowOf: an alias is the current model');
ok(M.windowOf('') === 0 && M.windowOf('gpt-9') === 0, 'windowOf: unknown is 0');

const file = join(tmp, 'data', 'chat-models.json');
const store = M.createModelStore({ file });
let l = store.list();
ok(l.source === 'fallback' && l.models.length === 4 && l.models.every((m) => m.window === 1000000), 'store: before any chat, the fallback with windows');
let told = 0;
store.onChange(() => { told++; });
ok(store.noteInit(init) === true && told === 1, 'store: an initialize answer\'s list is taken, and told');
ok(store.noteInit(init) === false && told === 1, 'store: the same list again changes nothing');
l = store.list();
ok(l.source === 'claude' && l.models[0].full === 'claude-fable-5-2' && l.models[0].window === 1000000, 'store: listed as from Claude, Fable first');
ok(M.createModelStore({ file }).list().source === 'claude', 'store: a restart reads the saved list');
ok(store.find('claude-sonnet-5-5').id === 'sonnet' && store.fullOf('haiku') === 'claude-haiku-5-5', 'store: find by full id, full id of an alias');

const web = read('src', 'webapp.js');
ok(/if \(path === '\/api\/chat-models' && req\.method === 'GET'\)/.test(web) && /return json\(res, \{ ok: true, models: l\.models, source: l\.source \}\);/.test(web), 'route: GET /api/chat-models → { ok, models, source }');
ok(/if \(Array\.isArray\(resp\.models\)\) \{ try \{ models\.noteInit\(resp\.models\); \}/.test(read('src', 'claude-ui.js')), 'the chat manager keeps the list from each initialize answer');

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
