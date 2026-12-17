#!/usr/bin/env node
/**
 * test-chat-icons-homepool.mjs — the clients' side of chat icons and homepool requests in the chat
 * (docs/build/redesign-3.md, 3.13, 3.14 and 6; I3, I5, H2, H3, H5):
 *   - the picker's ids (app/vendor/crundi-chat-icons.js) are the server's CHAT_ICON_IDS, in its groups and order,
 *     and Android's ChatIcons.kt; every id has a name, the same one on Android (ChatIconSheet.kt); the search finds
 *     by name, id and group; Recent keeps the last six, newest first, and drops what is not an icon;
 *   - the homepool card's words (title, until, the answered line) against scripts/fixtures/homepool-card.json, which
 *     Android's HomepoolCardTest reads too (its copy is the same file);
 *   - the card decides through request-decide with by 'chat', and offers what Settings' "Change and approve" does;
 *   - the approvals inbox lists a homepool item with Open the chat, Approve and Refuse, decided by its source;
 *     Settings › Homepool says where a request was answered; Android's Approvals, Notifier and Homepool screen do;
 *   - nothing here runs on a clock, draws an inline SVG or an emoji.
 * Pure: no server, no browser, no ports. Files are read with CRLF made LF (Windows checkouts).
 *
 * Run: node scripts/test-chat-icons-homepool.mjs
 */

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
const has = (...p) => existsSync(join(root, ...p));
let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A page with only what the two scripts read when they load and when their pure parts are called.
function load(file, extra = {}) {
  const store = new Map();
  const window = {
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    ...extra,
  };
  vm.runInNewContext(read('app', 'vendor', file), { window, Date, JSON, Math, Promise, Object, String, Number, Array, RegExp });
  return window;
}

// ─── The picker's ids and names ───
const { CHAT_ICON_GROUPS, CHAT_ICON_IDS } = await import('../src/chat-title.js');
const W = load('crundi-chat-icons.js');
const I = W.CrundiChatIcons;
ok(I && typeof I.open === 'function' && typeof I.configure === 'function', 'crundi-chat-icons.js sets CrundiChatIcons with open and configure');
ok(same([...I.ids], [...CHAT_ICON_IDS]), 'its ids are the server\'s CHAT_ICON_IDS, in order', I.ids.join(','));
ok(same([...I.groups.work], [...CHAT_ICON_GROUPS.work]) && same([...I.groups.topics], [...CHAT_ICON_GROUPS.topics]) && same([...I.groups.status], [...CHAT_ICON_GROUPS.status]), 'in the same groups: Work, Topics, Status');
ok(I.ids.length === 40 && new Set(I.ids).size === 40, '40 icons, each once');
ok(I.ids.every((id) => typeof I.labels[id] === 'string' && /^[A-Z][a-z]+$/.test(I.labels[id])), 'every icon has a name in words');
ok(new Set(I.ids.map((id) => I.labels[id])).size === 40, 'and no two share one');

const kt = (p) => (has(...p) ? read(...p) : '');
const iconsKt = kt(['android', 'app', 'src', 'main', 'java', 'mv', 'obitech', 'crundi', 'ui', 'chats', 'ChatIcons.kt']);
const ktIds = [...iconsKt.slice(0, iconsKt.indexOf('val GROUPS')).matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]).filter((x) => CHAT_ICON_IDS.includes(x));
ok(!iconsKt || same(ktIds, [...CHAT_ICON_IDS]), 'Android\'s ChatIcons.kt lists the same ids in the same order');
const sheetKt = kt(['android', 'app', 'src', 'main', 'java', 'mv', 'obitech', 'crundi', 'ui', 'chats', 'ChatIconSheet.kt']);
const ktLabels = Object.fromEntries([...sheetKt.matchAll(/"([a-z0-9-]+)" to "([^"]+)"/g)].map((m) => [m[1], m[2]]));
ok(sheetKt && same(Object.keys(ktLabels), [...I.ids]) && I.ids.every((id) => ktLabels[id] === I.labels[id]), 'Android\'s picker names each icon the same', JSON.stringify(ktLabels).slice(0, 200));

// The search: by a name, an id's words and a group, every word the start of one.
ok(same(I.matches('test'), ['flask']), '"test" finds the flask');
ok(same(I.matches('kid'), ['smile']), '"kid" finds Kids');
ok(same(I.matches('pen'), ['pen-tool']), '"pen" finds pen-tool by its id');
ok(I.matches('work').length === 16 && I.matches('status').length === 8, 'a group\'s name finds the group');
ok(same(I.matches('git br'), ['git-branch']), 'two words, both must match');
ok(I.matches('zzz').length === 0 && I.matches('').length === 40 && I.matches('  ').length === 40, 'nothing for nonsense; everything for an empty search');

// Recent: the last six, newest first, only icons.
W.localStorage.setItem('crundi_chat_icon_recent', JSON.stringify(['bug', 'robot', 'bug', 'star', 'zap', 'mail', 'home', 'book', 'cpu', 'tag']));
ok(same(I.recent(), ['bug', 'star', 'zap', 'mail', 'home', 'book']), 'Recent: six at most, each once, what is not an icon left out', I.recent().join(','));
W.localStorage.setItem('crundi_chat_icon_recent', '{bad json');
ok(same(I.recent(), []), 'a broken record is an empty Recent');

// ─── The homepool card's words, held to the fixture Android reads ───
const H = load('crundi-chat-homepool.js').CrundiChatCards;
ok(H && typeof H.homepool === 'function', 'crundi-chat-homepool.js sets CrundiChatCards.homepool');
const fx = JSON.parse(read('scripts', 'fixtures', 'homepool-card.json'));
const local = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(String(s)); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : (Number(s) || 0); };
for (const c of fx.titles) ok(H.homepoolTitle(c.req) === c.title, 'title: ' + c.req.kind, H.homepoolTitle(c.req));
for (const c of fx.until) ok(H.homepoolUntil(local(c.at), local(c.now)) === c.words, 'until, ' + c.name + ': ' + c.words, H.homepoolUntil(local(c.at), local(c.now)));
for (const c of fx.answered) {
  const e = JSON.parse(JSON.stringify(c.entry));
  if (e.decided && e.decided.key && e.decided.key.expiresAt) e.decided.key.expiresAt = local(e.decided.key.expiresAt);
  ok(H.homepoolAnswered(e, local(c.now)) === c.line, 'answered, ' + c.name, H.homepoolAnswered(e, local(c.now)));
}
const copy = 'android/app/src/test/resources/homepool-card.json';
ok(!has(...copy.split('/')) || read(...copy.split('/')) === read('scripts', 'fixtures', 'homepool-card.json'), 'Android\'s copy of the fixture is the same file');

// ─── What the card sends and offers (source) ───
const card = read('app', 'vendor', 'crundi-chat-homepool.js');
ok(/action: 'request-decide'/.test(card) && /by: 'chat'/.test(card), 'the card decides through request-decide, saying it was decided in the chat');
ok(['networks:', 'expiresAt:', 'dailyCapMb:', 'fallbackToServer:', 'scope: d.scope'].every((k) => card.includes(k)), 'with the limits Settings\' "Change and approve" sets: networks, expiry, daily cap, the server as fallback; the browser kind\'s scope');
ok(['1 hour', '1 day', '7 days', '30 days', 'Never'].every((w) => card.includes("'" + w + "'")), 'expiry: 1 hour, 1 day, 7 days, 30 days, Never');
ok(['Fall back to the server', "'This chat'", "'The whole project'", '>Approve<', '>Refuse<', 'Pick at least one network'].every((w) => card.includes(w)) || ['Fall back to the server', 'This chat', 'The whole project', 'Approve', 'Refuse', 'Pick at least one network'].every((w) => card.includes(w)), 'its words: Fall back to the server, This chat / The whole project, Approve, Refuse');

// ─── The approvals inbox (web) and Settings › Homepool ───
const page = read('src', 'webapp-html.js');
const inbox = page.slice(page.indexOf('// ─── Approvals inbox ───'), page.indexOf('// ─── A collaborator\'s own actions ───'));
ok(inbox.length > 1000 && /homepool: 'Homepool'/.test(inbox), 'the inbox names a homepool item\'s source "Homepool"');
const hpRow = inbox.slice(inbox.indexOf("it.source === 'homepool'"), inbox.indexOf("it.source === 'chat'"));
ok(/appr-goto/.test(hpRow) && /Open the chat/.test(hpRow) && /appr-yes/.test(hpRow) && />Approve</.test(hpRow) && /appr-no/.test(hpRow) && />Refuse</.test(hpRow), 'a homepool item: Open the chat, Approve, Refuse');
ok(/source: 'homepool'/.test(inbox), 'and is decided by its source');
const hp = read('app', 'vendor', 'crundi-homepool.js');
ok(/ANSWERED_IN = \{ chat: 'in the chat', settings: 'here', approvals: 'in Things waiting on you' \}/.test(hp) && /answeredWhere\(r\)/.test(hp), 'Settings › Homepool says where a request was answered');

// ─── The card across paints (F52) and its answered line (F7), on a stand-in page ───
{
  // Only what the card touches: elements with attributes, classes, children and listeners; ids found in the page.
  class El {
    constructor(tag) { this.tagName = tag; this.attrs = {}; this.kids = []; this.parentNode = null; this.cls = new Set(); this.on = {}; this.hidden = false; this.style = {}; this.html = ''; }
    get className() { return [...this.cls].join(' '); }
    set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
    get classList() { const c = this.cls; return { contains: (x) => c.has(x), add: (x) => c.add(x), remove: (x) => c.delete(x) }; }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    get innerHTML() { return this.html; }
    set innerHTML(v) { this.html = String(v); this.kids.forEach((k) => { k.parentNode = null; }); this.kids = []; }
    set textContent(v) { this.innerHTML = v; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    hasAttribute(k) { return k in this.attrs; }
    addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.kids.push(c); return c; }
    removeChild(c) { this.kids = this.kids.filter((x) => x !== c); c.parentNode = null; return c; }
    get isConnected() { for (let n = this; n; n = n.parentNode) if (n === html) return true; return false; }
    querySelector() { return null; }
    contains() { return false; }
  }
  const html = new El('html'), head = html.appendChild(new El('head')), body = html.appendChild(new El('body'));
  const walk = (n, f) => { if (f(n)) return n; for (const k of n.kids) { const r = walk(k, f); if (r) return r; } return null; };
  const document = { documentElement: html, head, body, activeElement: null, createElement: (t) => new El(t), getElementById: (id) => walk(html, (n) => n.id === id) };
  const CrundiDS = {
    ic: () => '',
    openMenu: (trigger, m) => { body.appendChild(m); m.hidden = false; m.classList.add('is-open'); },
    closeMenu: () => { walk(html, (n) => { if (n.cls.has('is-open')) { n.cls.delete('is-open'); n.hidden = true; } return false; }); },
  };
  const window = { CrundiDS };
  vm.runInNewContext(read('app', 'vendor', 'crundi-chat-homepool.js'), { window, document, Date, JSON, Math, Promise, Object, String, Number, Array, RegExp });
  const H = window.CrundiChatCards;
  const menus = () => body.kids.filter((n) => n.cls.has('ds-menu')).length;
  const openExpiry = (card) => card.on.click.forEach((f) => f({ target: { closest: () => ({ disabled: false, hasAttribute: (a) => a === 'data-hp-exp', setAttribute() {} }) } }));
  const e = { id: 'h1', requestId: 'r1', req: { kind: 'chat' }, networks: [{ id: 'home', name: 'Home Wi-Fi' }], status: 'pending' };
  const row = body.appendChild(new El('div'));
  const paint = (entry) => { row.innerHTML = ''; return row.appendChild(H.homepool(entry, {})); };
  const c1 = paint(e);
  openExpiry(c1);
  const c2 = paint({ ...e });
  openExpiry(c2);
  const c3 = paint({ ...e });
  openExpiry(c3);
  ok(c1 === c2 && c2 === c3 && c3.id === c1.id, 'the homepool card is one card across paints, with one id (F52)', [c1.id, c2.id, c3.id].join(' '));
  ok(menus() === 1, 'and opening its expiry menu after each paint leaves one menu in the page, not one a paint', menus());
  const other = body.appendChild(new El('div'));
  const elsewhere = other.appendChild(H.homepool({ ...e }, {}));
  ok(elsewhere !== c1, 'a second view of the chat, with the first still showing, gets its own card');
  const done = paint({ ...e, status: 'approved', decided: { by: 'settings', key: { networks: ['home'], expiresAt: 0 } } });
  ok(done === c1 && done.cls.has('cc-ansline') && !done.cls.has('ds-card'), 'answered, the same card becomes the plain one-line row with no frame (F7)', done.className);
  ok(!document.getElementById(c1.id + '-menu'), 'and its expiry menu leaves the page');
  ok(/Homepool access approved, through Home Wi-Fi, in Settings/.test(done.innerHTML), 'the line reads approved, through, then where (F72)', done.innerHTML);
}

// ─── The picker's one left edge (F92): group labels and No icon on the title's edge ───
{
  const src = read('app', 'vendor', 'crundi-chat-icons.js');
  ok(/\.cc-chic-pop \.ds-sheet__grp\{padding-left:var\(--s-2,8px\)/.test(src) && /\.cc-chic-none>\.ds-btn\{margin-left:-11px\}/.test(src), 'the icon picker\'s group labels and the words of No icon start on the title\'s edge');
}

// ─── Android's side (source) ───
const A = (f) => kt(['android', 'app', 'src', 'main', 'java', 'mv', 'obitech', 'crundi', ...f.split('/')]);
const appr = A('ui/chats/Approvals.kt');
ok(/"homepool" ->/.test(appr) && /Open the chat/.test(appr) && /"Approve"/.test(appr) && /"Refuse"/.test(appr) && /decideFromApprovals/.test(appr), 'Android\'s approvals: a homepool item with Open the chat, Approve, Refuse');
ok(/fun homepoolTarget/.test(A('Notifier.kt')), 'Android\'s notification for a request opens its chat (Notifier.homepoolTarget)');
ok(/decidedBy/.test(A('ui/operations/Homepool.kt')), 'Android\'s Settings › Homepool says where a request was answered');
ok(/fun HomepoolCard\(/.test(A('ui/chats/HomepoolCard.kt')) && /fun ChatIconSheet\(/.test(A('ui/chats/ChatIconSheet.kt')), 'Android has HomepoolCard and ChatIconSheet');
ok(/"by" to "chat"/.test(A('api/HomepoolApi.kt')), 'and decides from the card saying so (by "chat")');

// ─── Nothing on a clock, no inline drawings, no emoji ───
for (const f of ['crundi-chat-icons.js', 'crundi-chat-homepool.js']) {
  const src = read('app', 'vendor', f);
  ok(!/setInterval|requestAnimationFrame|setTimeout/.test(src), f + ': nothing runs on a clock');
  ok(!/<svg/.test(src) && !/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(src), f + ': icons from the set only (no inline SVG, no emoji)');
  ok(!/@keyframes|animation\s*:/.test(src), f + ': no animation of its own');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll chat icon and homepool card checks passed.');
process.exit(failed ? 1 : 0);
