#!/usr/bin/env node
/**
 * test-live-card-extras.mjs: the phones' live cards carry what the chat waits on and its own icon
 * (capability 'live-card-waiting-on'), and a homepool request is a card in the chat on every page.
 *
 * Covers: the chat on a card (liveChatOf) with icon and waitingOn when there are some, neither when not; a
 * working chat waiting on the owner (homepool, a PC) sent as needs-input, other waits and states unchanged;
 * the silent push and GET /api/push/mobile/states giving the same; a change of title, icon or wait sending
 * the card again; the homepool alert's channel line in the chat's own words; the transcript drawing a
 * homepool entry with CrundiChatCards.homepool (ctx.patch updating it in place), a plain line without it,
 * and the wait line's press going to the card; both pages loading the card's script; a homepool call's row
 * without a timer while it waits, no activity row under the wait line, the compact header following the wait.
 *
 * Run: node scripts/test-live-card-extras.mjs
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

const web = read('src/webapp.js');
const fnSrc = (name) => {
  const i = web.indexOf('  function ' + name + '(');
  if (i < 0) return '';
  const j = web.indexOf('\n  }\n', i);
  return web.slice(i, j + 4);
};

// The two pure parts, run for real (markOf stubbed: the project's letters are not what is tested here; chatProject
// stubbed for a plain project: a worktree's parent and worktree fields are test-worktrees-routes' to check).
const make = new Function('markOf', 'chatProject', fnSrc('liveChatOf') + '\n' + fnSrc('cardState') + '\nreturn { liveChatOf, cardState };');
const { liveChatOf, cardState } = make((project, title) => ({ initials: 'DE', project, title }), (alias) => ({ project: alias || '' }));
const w = { kind: 'homepool', words: 'Waiting for you: homepool access', code: '', target: { entryId: 'e1' } };
const plain = liveChatOf({ id: 'c1', title: 'A chat', project: 'demo' });
ok(plain.id === 'c1' && plain.title === 'A chat' && plain.project === 'demo' && plain.mark && !('icon' in plain) && !('waitingOn' in plain),
  'a chat with no icon and no wait: the card as before, neither field');
const full = liveChatOf({ id: 'c1', title: 'short', longTitle: 'The long title', project: 'demo', icon: { name: 'bug', color: '' }, waitingOn: w });
ok(full.title === 'The long title' && full.icon && full.icon.name === 'bug' && full.waitingOn === w, 'with an icon and a wait: both on the chat, as the chat has them');
ok(!('waitingOn' in liveChatOf({ id: 'c1', waitingOn: { kind: 'task' } })), 'a wait without words is left out');
ok(cardState('working', w) === 'needs-input' && cardState('working', { kind: 'pc', words: 'x' }) === 'needs-input',
  'working while it waits on the owner (homepool, a PC): sent as needs-input');
ok(cardState('working', { kind: 'task', words: 'x' }) === 'working' && cardState('working', undefined) === 'working' && cardState('waiting', w) === 'waiting' && cardState('needs-input', w) === 'needs-input',
  'other waits and states are sent as they are');

ok(/const chat = liveChatOf\(term\);[\s\S]{0,200}sendState\(chat, cardState\(state, chat\.waitingOn\), since\);/.test(fnSrc('tellPhonesState')), 'the silent push sends that chat and state');
ok(/states\.push\(\{ state: cardState\(state, chat\.waitingOn\), since: workingSince\.get\(id\) \|\| 0, chat \}\)/.test(web), 'GET /api/push/mobile/states gives the same');
const re = fnSrc('retitleLiveCards');
ok(/liveChatOf\(/.test(re) && /JSON\.stringify\(next\) === JSON\.stringify\(chat\)/.test(re) && /sendState\(next, cardState\(state, next\.waitingOn\)/.test(re), 'a card whose title, icon or wait changed is sent again, an unchanged one is not');
ok(/claudeUi\.onWaitingChange\(\(\) => \{ try \{ retitleLiveCards\(\); \}/.test(web), 'a change of what it waits on reaches the cards');
ok(/claudeUi\.setIcon\(sid, body\) \|\| \{\};\n\s+if \(out\.ok\) \{ broadcastState\(\); retitleLiveCards\(\); \}/.test(web), 'so does a new icon');
ok(/const chat = term\.kind === 'ui' \? liveChatOf\(term\) : null;/.test(web) && /notifyEvent\('needsInput', w \? `⏳ \$\{name\}\$\{proj\}: \$\{w\.words\}`/.test(web),
  'the needs-input notification: the same chat, and the chat\'s own words');
ok(/t\.waitingOn\.kind === 'homepool'[\s\S]{0,300}const head = w \? `⏳ \$\{t\.title \|\| 'Claude'\}\$\{t\.project \? ` \(\$\{folderWords\(t\.project\)\}\)` : ''\}: \$\{w\.words\}` : '';[\s\S]{0,200}channelText: head \+ '\\n' \+ body/.test(web),
  'a homepool request a chat waits on: the channels get the same needs-input line in its words (its folder named as everywhere: a worktree as its project and branch), then the details');
ok(/'live-card-waiting-on'/.test(read('src/client-version.js')), 'CAPABILITIES names live-card-waiting-on');

// The transcript's plug point.
const chat = read('app/vendor/claude-chat.js');
const hp = chat.slice(chat.indexOf('function homepoolNode(e)'), chat.indexOf('// ─── Thinking ───'));
ok(/case 'homepool':\s+node\.appendChild\(homepoolNode\(e\)\);/.test(chat), 'an entry of kind homepool is drawn by homepoolNode');
ok(/var cards = window\.CrundiChatCards;\n\s+if \(cards && typeof cards\.homepool === 'function'\)/.test(hp) && /cards\.homepool\(e, \{/.test(hp), 'by CrundiChatCards.homepool(entry, ctx) when the page has it');
ok(/patch: function \(p\) \{ var r = entries\.get\(e\.id\); if \(r\) \{ Object\.assign\(r\.data, p \|\| \{\}\); paint\(r\.node, r\.data\); \} \}/.test(hp), 'ctx.patch updates the entry in place');
ok(/apiFetch: apiFetch/.test(hp) && /caps: function \(name\) \{ return hasCap\(name\); \}/.test(hp), 'ctx gives the card the chat\'s fetch and its server\'s capabilities');
ok(/return el\('div', 'cc-notice', [^\n]*'A homepool request: answer it in Homepool'\);/.test(hp), 'a page without the card (an old cached one): a plain line');
ok(/if \(t\.entryId && scrollToEntry\(t\.entryId\)\) return;/.test(chat) && /var card = rec\.node\.querySelector\('\.cc-card, \.ds-card'\)/.test(chat), 'the wait line\'s press goes to the card and flashes it');
ok(/kind: 'homepool', words: 'Waiting for you: homepool access', code: '', target: \{ entryId: e\.id \}/.test(read('src/chat-waiting.js')), 'a homepool wait points at its entry');
ok(/return isHomepoolCall\(e\) && !!waitingOn && waitingOn\.kind === 'homepool';/.test(chat) && /if \(hpWas !== !!\(w && w\.kind === 'homepool'\)\) repaintHomepoolCalls\(\);/.test(chat),
  'a homepool call waiting on the owner: no spinner and no timer on its row, back when the wait ends');
ok(/if \(state !== 'working' \|\| waitingOn\) \{\n\s+if \(activityNode\)/.test(chat), 'no "Working…" row while the wait line says what it waits on');
ok(/homepool_\(request\|browser\)\$\/\.test\(String\(name \|\| ''\)\)\) return truncate\(input\.reason/.test(chat), 'its row says why it is asked, not the raw input');
const cp = read('app/vendor/crundi-chat-page.js');
ok(/var shown = waiting \? \(waiting\.kind === 'task' \|\| waiting\.kind === 'limit' \? 'waiting' : 'needs-input'\) : meta\.state;/.test(cp) && /STATE_DOTS\[shown\]/.test(cp) && /onWaiting: (?:live\()?function \(w\)/.test(cp)
  && /const onYou = w\.kind !== 'task' && w\.kind !== 'limit';\s*return \{ st: onYou \? 'input' : 'waiting', word: onYou \? 'Needs input' : 'Waiting', tip: chatWaitWords\(w\) \};/.test(read('src/webapp-html.js'))
  && /if \(w\) return chatWaitState\(w\);/.test(read('src/webapp-html.js')),
  'the compact page\'s header and the workbench\'s panel header say Needs input while the chat waits on you, Waiting on a background task or the usage limit (F2, F30), as Android\'s stateWord does');
const html = read('src/webapp-html.js'), page = read('src/chat-page.js');
ok(/crundi-chat-homepool\.js/.test(html) && /crundi-chat-homepool\.js/.test(page), 'the main page and the compact chat page load the card');

console.log(failed ? `\n${failed} check(s) failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
