#!/usr/bin/env node
/**
 * test-chat-body.mjs: the transcript and its cards as docs/build/redesign-3.md 3.1, 3.2 and 3.10 have them
 * (Region T of app/vendor/claude-chat.js, the module-level helpers, src/design-system/chat-log.css).
 *
 * Covers: icons from the one set (no inline <svg>, no Unicode marks for icons); nothing drawn while idle
 * (the transcript's one interval runs only while a running row is on screen and the page is shown; no
 * animation frames; no endless loops in the stylesheet but the shared spinner; the jump button's nudge
 * three times, none under reduced motion); day markers and diffs from the shared CrundiDS helpers; the
 * wait line's words from the server only; the question card's keys only for the newest one and never
 * while a field has focus; the exited words; the compact page as a full-screen log.
 *
 * Run: node scripts/test-chat-body.mjs
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

const chat = read('app/vendor/claude-chat.js');
const at = (m) => chat.indexOf(m);
const kAt = at('// ═══ Region K'), tAt = at('// ═══ Region T'), cAt = at('// ═══ Region C');
ok(kAt > 0 && tAt > kAt && cAt > tAt, 'the regions are where they were');
const mod = chat.slice(0, kAt);
const T = chat.slice(tAt, cAt);
const code = (s) => s.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

// Icons: the one set.
ok(!/<svg/i.test(mod) && !/<svg/i.test(T), 'no inline <svg> in the transcript or its helpers: CrundiDS.ic');
const MARKS = /[✕✖✓✔☐☑☒▸▹▾▿▶►◀●○◆◇★☆→←↑↓⏎⌘⚠]/;
ok(!MARKS.test(code(mod)) && !MARKS.test(code(T)), 'no Unicode marks standing in for icons');
ok(/dsIc\('chevron-right', 'cc-chev'\)/.test(T) && /dsIc\('copy'\)/.test(T) && /dsIc\('arrow-down', 'cc-jump__ic'\)/.test(T), 'chevrons, copy and the jump arrow are icons from the set');
ok(!/function tic\(/.test(T) && /function dsIc\(/.test(mod), 'one icon helper: the module\'s dsIc(), no copy of it in Region T (F53)');

// Nothing drawn while idle.
const intervals = T.match(/setInterval\(/g) || [];
ok(intervals.length === 1, 'one interval in the transcript (the running step\'s timer)');
ok(/var want = !destroyed && runShown\.size > 0 && !document\.hidden;\n\s+if \(want && !runTimer\) runTimer = setInterval\(runTick, 1000\);\n\s+else if \(!want && runTimer\) \{ clearInterval\(runTimer\); runTimer = null; \}/.test(T),
  'it runs only while a running row is on screen and the page is shown, and stops otherwise');
ok(/new IntersectionObserver/.test(T) && /visibilitychange', runSync/.test(T), 'it follows what is on screen and whether the page is shown');
ok(!/requestAnimationFrame/.test(T) && !/requestAnimationFrame/.test(mod), 'no animation frames in the transcript');
ok(/function stopT\(\)[\s\S]{0,200}clearInterval\(runTimer\)/.test(T) && /stopT\(\);/.test(chat.slice(kAt, tAt)), 'closing the chat stops the timer');
ok(!/cc-cursor/.test(T), 'no blinking cursor while text streams');

const css = read('src/design-system/chat-log.css');
const loops = [...css.matchAll(/animation\s*:[^;}]*\binfinite\b[^;}]*/g)].map((m) => m[0]);
ok(loops.every((l) => /\bds-spin\b/.test(l)), 'the transcript\'s stylesheet has no endless animation but the shared spinner');
ok(!/cc-blink|cc-shimmer|cc-jump-nudge/.test(css), 'the old loops are gone (cc-blink, cc-shimmer, cc-jump-nudge; D16)');
ok(/\.cc-jump\.is-on\.is-new \.cc-jump__ic\{animation:cc-nudge [^;}]* 3\}/.test(css), 'the jump button nudges three times then stays still (D18)');
ok(/prefers-reduced-motion:reduce\)\{[\s\S]*\.cc-jump\.is-on\.is-new \.cc-jump__ic\{animation:none\}/.test(css), 'and not at all under reduced motion');
ok(/^\.ds-still \.cc-jump\.is-on\.is-new \.cc-jump__ic\{animation:none\}/m.test(css), 'nor with the still switch (.ds-still twin, F49)');
ok(/\.cc-day\{margin:var\(--s-3\) 0;font-family:var\(--mono\);font-size:11px;font-weight:500;[^}]*color:var\(--t3\);text-align:center/.test(css) && !/\.cc-day::(before|after)/.test(css),
  'day markers: mono 11/500 --t3, centred, 12 above and below, no hairlines (D17, F13/F50)');
ok(!/\.cc-spin\b|\.cc-dot-ok|\.cc-dot-err/.test(css), 'the dead .cc-spin and .cc-dot-ok/err are gone (F48)');
ok(/\.cc-fr__list\{[^}]*gap:var\(--s-1\);margin:var\(--s-1\) 0 0 20px\}/.test(css), 'the factory card\'s file list on the 4 px grid (F53)');
ok(/^\.cc-log\{padding-left:max\(var\(--s-4\),calc\(\(100% - 820px\) \/ 2\)\);padding-right:max/m.test(css), 'in any wide panel the transcript is a column of at most 820, centred (F26)');
ok(/\.cc-q__hdr\{font-family:var\(--sans\)/.test(css) && /'cc-q__n ds-mono'/.test(T) && /'cc-q__hdr'/.test(T), 'the question\'s header word in Geist, only its figures in mono (F6c)');
ok(/^\.cc-root\{/m.test(css) && !/\.cc-entry\[data-kind="tool"\]\{[^}]*border-left/.test(css), 'tool rows have no rail (owner\'s try, 7)');
ok(/\.cc-trow\{[^}]*height:28px/.test(css) && /\.cc-trow\.is-running\{background:var\(--bg2\)\}/.test(css), 'tool rows are 28 high; a running step on --bg2');
ok(/\.cc-diff\{[^}]*border-radius:10px;background:var\(--bg0\)/.test(css) && /\.cc-dl__g\{[^}]*width:12px/.test(css), 'diffs on --bg0, radius 10, a 12 gutter (D22)');
ok(/\.cc-user-body\{[^}]*max-width:85%;[^}]*border-radius:12px 12px 4px 12px;background:var\(--bg3\)/.test(css), 'your messages: --bg3, radius 12 12 4 12, at most 85%');
ok(/\.cc-q\{padding:20px;border-radius:16px\}/.test(css) && /\.cc-q__pick\{[^}]*min-height:56px/.test(css) && /\.cc-q__key\{[^}]*width:32px;height:32px/.test(css),
  'the question card: radius 16, padding 20, rows of 56, keycaps of 32');
ok(!/#[0-9a-fA-F]{3,8}\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'colours from the tokens only');

// Shared helpers.
ok(/window\.CrundiDS\.dayLabel\(rec\.data\.at, now\)/.test(T), 'day markers from CrundiDS.dayLabel (D17)');
ok(/window\.CrundiDS\.lineDiff\(/.test(T), 'diffs from CrundiDS.lineDiff (D22)');

// What it waits on: the server's words, never guessed here.
const setW = T.slice(T.indexOf('function setWaitingOn'), T.indexOf('function waitGo'));
ok(setW.length > 0 && /String\(w\.words\)/.test(setW) && !/'Waiting for/.test(setW), 'the wait line shows the server\'s words, none of its own');
ok(/t\.entryId && scrollToEntry\(t\.entryId\)/.test(T) && /is-flash/.test(T) && /setTimeout\(function \(\) \{ card\.classList\.remove\('is-flash'\); \}, 600\)/.test(T),
  'a press on it brings the card into view and flashes its border once, 600 ms');

const go = T.slice(T.indexOf('function waitGo'), T.indexOf('function scrollToEntry'));
ok(go.indexOf('togglePlan(true)') > 0 && go.indexOf('togglePlan(true)') < go.indexOf('scrollToEntry(t.entryId)'), 'a plan wait\'s press opens the plan panel first (3.2.6, F51)');

// The question's own card is the step: its AskUserQuestion row hides (F6a, F74).
ok(/e\.name === 'AskUserQuestion' && e\.toolUseId && questionFor\.has\(e\.toolUseId\)\) \{\n\s*node\.style\.display = 'none';/.test(T)
  && /case 'question':\s+noteQuestion\(e\);/.test(T), 'the AskUserQuestion row hides while its question card shows');
// Nothing removed: '+N' alone (F12).
ok(/\(del === 0 \? '' : ' <span class="cc-del">/.test(T), 'an edit that removed nothing reads +N, no red −0');
// A rebuilt log re-tracks a running row's timer (F44).
ok(/had\.node !== node\) \{[\s\S]{0,200}runIO\.unobserve\(had\.node\);[\s\S]{0,80}runIO\.observe\(node\);/.test(T) && /runReset\(msgs\);[\s\S]{0,80}msgs\.forEach\(addEntry\);/.test(chat.slice(kAt, tAt)) && /function runReset\(msgs\)/.test(T),
  'a rebuilt row is observed again and the old rows are forgotten');

// The question card's keys.
const qk = T.slice(T.indexOf('function questionKeys'), T.indexOf('function questionKeys') + 1400);
ok(/a\.tagName === 'INPUT' \|\| a\.tagName === 'TEXTAREA'/.test(qk) && /newest/.test(qk), 'keys 1 to 9 only for the newest waiting card, never while a field has focus');
ok(/crundi_chat_ans_/.test(T), 'half-made answers are kept (crundi_chat_ans_)');
ok(/This question outlived the session that asked it\. Answering sends your choice as a message\./.test(T), 'the orphaned card keeps its words');

// Pull up for a side question: touch only, with the capability, a drag of 112 (owner's try, 8).
ok(/hasCap\('chat-aside'\)/.test(T) && /var PULL_AT = 112;/.test(T) && /dy \/ PULL_AT/.test(T), 'pull up only with chat-aside, a drag of 112');
{
  // Owner's try 1: the hint slides out from behind the composer, clipped at the log's foot, and pushes the transcript
  // up rather than drawing over it; it is placed out of sight before it is shown (no first-frame jump).
  const logCss = read('src/design-system/chat-log.css');
  ok(/\.cc-pull\{position:absolute;left:0;right:0;bottom:var\(--cc-over-h,0px\);height:40px;overflow:hidden;[^}]*pointer-events:none\}/.test(logCss)
    && /\.cc-pull>\.ds-pull\{transform:translateY\(40px\)\}/.test(logCss)
    && /\.cc-log\{padding-bottom:calc\(var\(--s-4\) \+ var\(--cc-pull-room,0px\) \+ var\(--cc-over-h,0px\)\)\}/.test(logCss), 'the pull hint is clipped at the log\'s foot (over the overlaid band), starts below it, and the log makes room for it');
  // Owner's second try, 11: the recap, the goal and the suggestion lie OVER the foot of the log; the log keeps their
  // height as room (a ResizeObserver, no clock), the jump button sits above them; the wait line stays in the flow.
  ok(/\.cc-over\{position:absolute;left:0;right:0;bottom:0;[^}]*max-width:calc\(820px \+ var\(--s-2\) \* 2\);margin:0 auto;padding:0 var\(--s-2\);background:none;pointer-events:none\}/.test(logCss)
    && /\.cc-over \.cc-recap,\.cc-over \.cc-goal,\.cc-over \.cc-sug\{pointer-events:auto\}/.test(logCss)
    && /\.cc-jump\{position:absolute;right:var\(--s-3\);bottom:calc\(var\(--s-3\) \+ var\(--cc-over-h,0px\)\);/.test(logCss), 'the band lies over the log in the composer\'s column, only its cards take taps, the jump button above it');
  ok(/overBand\.appendChild\(recapBox\);\s*overBand\.appendChild\(goalCard\);\s*overBand\.appendChild\(sugBox\);\s*logWrap\.appendChild\(overBand\);\s*goalBar\.appendChild\(waitBtn\);/.test(T)
    && /new ResizeObserver\(overSize\)\.observe\(overBand\)/.test(T) && /logWrap\.style\.setProperty\('--cc-over-h', h \+ 'px'\);/.test(T)
    && /if \(h === overH\) return;/.test(T), 'recap, goal and suggestion overlay the log; the wait line stays in flow; the room follows the band\'s size only when it changes');
  const mv = T.slice(T.indexOf('function pullMove'), T.indexOf('function pullTouchEnd'));
  ok(mv.indexOf('pullShow(0);') > 0 && mv.indexOf('pullShow(0);') < mv.indexOf('pullEl.hidden = false;'), 'placed out of sight first, then shown');
  ok(/Math\.abs\(dx\) > 8 && Math\.abs\(dx\) >= Math\.abs\(dy\)\) \{ pull\.armed = false; return; \}/.test(mv), 'a sideways pan never starts it');
  ok(/pull\.armed = pullAllowed\(\) && !ownScroller\(ev\.target\);/.test(T), 'a gesture that starts in a box that scrolls on its own never starts it');
  // ownScroller, run (F120, UAT ruling c): a code block, a command box and a tool's output count by kind, long or short,
  // as on Android; anything else that scrolls sideways or up and down counts only when it has something to scroll.
  const fn = T.slice(T.indexOf('var OWN_SCROLL_KINDS'), T.indexOf('function pullStart'));
  ok(/var OWN_SCROLL_KINDS = 'pre, \.cc-card__pre, \.cc-tdetail__in, \.cc-tdetail__out, \.cc-diff__b';/.test(fn), 'the boxes that are their own by kind: code, the command box, tool output and its diff');
  const styles = new Map();
  const own = new Function('log', 'document', 'window', fn + '; return ownScroller;');
  const log = { nodeType: 1, parentNode: null, matches: () => false };
  const win = { getComputedStyle: (n) => styles.get(n) || { overflowX: 'visible', overflowY: 'visible' } };
  // kind: the node's tag ('pre') or class ('.cc-card__pre'); matches() answers for a selector list the way the DOM does.
  const node = (sw, cw, sh, ch, st, parent, kind) => {
    const n = { nodeType: 1, parentNode: parent || log, scrollWidth: sw, clientWidth: cw, scrollHeight: sh, clientHeight: ch,
      matches: (sel) => !!kind && sel.split(',').map((x) => x.trim()).includes(kind) };
    styles.set(n, st); return n;
  };
  const f = own(log, {}, win);
  const flat = { overflowX: 'visible', overflowY: 'visible' };
  const longPre = node(900, 300, 40, 40, { overflowX: 'auto', overflowY: 'hidden' }, null, 'pre');
  const shortPre = node(300, 300, 40, 40, { overflowX: 'auto', overflowY: 'hidden' }, null, 'pre');
  const cmd = node(300, 300, 24, 24, { overflowX: 'auto', overflowY: 'hidden' }, null, '.cc-card__pre');
  const out = node(300, 300, 40, 40, { overflowX: 'hidden', overflowY: 'auto' }, null, '.cc-tdetail__out');
  const inside = node(0, 0, 0, 0, flat, shortPre);
  const box = node(300, 300, 400, 120, { overflowX: 'hidden', overflowY: 'auto' });
  const still = node(300, 300, 40, 40, { overflowX: 'auto', overflowY: 'auto' });
  const para = node(0, 0, 0, 0, flat);
  ok(f(longPre) && f(shortPre) && f(cmd) && f(out) && f(inside), 'ownScroller: a code block, the command box and tool output count whether or not they overflow (and what is inside them)');
  ok(f(box) && !f(still) && !f(para) && !f(log), 'ownScroller: anything else counts only when it can scroll; the transcript itself never does');
}
ok(!/addEventListener\('(mousedown|pointerdown|wheel)', pull/.test(T), 'never with a mouse');

// Exited, and the compact page.
ok(/This chat(?:'|\u2019)s Claude has ended/.test(T) && /Put it away and resume it from the workbench, or start a new chat/.test(T), 'the exited notice in Android\'s words');
ok(/if \(opts\.full\) root\.classList\.add\('cc-full'\);/.test(T) && /full: true,/.test(read('app/vendor/crundi-chat-page.js')), 'the compact chat page shows the full-screen log');

// Markdown as Android draws it: tables, a list inside an item, numbers that go on.
{
  const el = () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} });
  const win = { addEventListener() {} };
  vm.runInContext(chat, vm.createContext({ window: win, document: { addEventListener() {}, createElement: el, head: el(), documentElement: el() }, localStorage: { length: 0 }, navigator: {}, setTimeout() {}, console }));
  const md = win.CrundiChat.md;
  ok(md('- a\n  - b\n    1. c\n- d') === '<ul><li>a<ul><li>b<ol><li>c</li></ol></li></ul></li><li>d</li></ul>', 'a list inside an item is drawn inside it');
  ok(/<ol start="2"><li>y<\/li><\/ol>$/.test(md('1. x\n```\nq\n```\n2. y')), 'a numbered list goes on counting after a block of code');
  ok(md('| A | B |\n|---|--:|\n| <b> | a \\| `c` |\n| 1 |\n\nend') === '<div class="cc-tb"><div class="ds-md__tb"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>&lt;b&gt;</td><td>a | <code>c</code></td></tr><tr><td>1</td><td></td></tr></tbody></table></div><button type="button" class="ds-ib cc-precopy" title="Copy table" aria-label="Copy table"></button></div><p>end</p>', 'a table is drawn as one, escaped, in its own scrolling box, with its Copy');
  ok(md('yes | no\nmaybe') === '<p>yes | no<br>maybe</p>', 'a bar in a sentence is not a table');
}

// F126/F130/F132 (UAT ruling): on touch every code block shows its own corner Copy at rest, as Android's; a pointer
// keeps the hover copy; the long press menu stays.
{
  const logCss = read('src/design-system/chat-log.css');
  ok(mod.includes(`fences.push('<div class="cc-pre"><pre><code data-lang="' + esc(lang) + '">' + esc(body.replace(/\\n$/, '')) + '</code></pre>'`)
    && mod.includes(`'<button type="button" class="ds-ib cc-precopy" title="Copy code" aria-label="Copy code">' + dsIc('copy') + '</button></div>'`), 'every fenced block has its frame and its own Copy button, outside the pre (copied text unchanged)');
  ok(/\.cc-pre,\.cc-tb\{position:relative;margin:0 0 var\(--s-2\)\}/.test(logCss) && /:is\(\.cc-pre,\.cc-tb\)>\.cc-precopy\{display:none;position:absolute;top:6px;right:6px;width:24px;height:24px;border:1px solid var\(--line-2\);background:var\(--bg2\)\}/.test(logCss)
    && /@media \(hover:none\)\{\.cc-assistant :is\(\.cc-pre,\.cc-tb\)>\.cc-precopy\{display:inline-flex\}/.test(logCss), 'the corner Copy: 24 on --bg2 with a --line-2 hairline, 6 in, shown at rest only where nothing hovers');
  ok(/b\.ccDoneT = setTimeout\(function \(\) \{ b\.classList\.remove\('is-done'\); b\.innerHTML = dsIc\('copy'\); \}, 1500\);/.test(T)
    && /closest\('\.cc-precopy'\)/.test(T), 'a tap copies the block and shows a tick for 1.5 s (a timer only after a copy)');
  ok(/if \(n && \(n\.tagName === 'PRE' \|\| isTable\(n\)\) && noHover\(\)\) return;/.test(T) && /function openPressMenu/.test(T) && /log\.addEventListener\('mouseover'/.test(T), 'a pointer keeps the hover copy, a tap adds no second one, the long press menu stays');
}

// The three slips of 23 Dec: the PC card's pill, a narrow table's heading, where the long title starts.
{
  ok(/\.cc-wj__st\{gap:6px;margin-left:auto\}/.test(css), 'the PC command card\'s pill: 6 between the dot and the word, as a dot beside a word has');
  ok(/\.cc-assistant th\{[^}]*overflow-wrap:break-word\}/.test(css), 'a table\'s heading is never cut inside a word: the narrow table scrolls in its own box instead');
  ok(/\.ds-md__tb \{ max-width: 100%;[^}]*overflow-x: auto; \}/.test(read('src/design-system/ds.css')), '  and that box scrolls');
  // The header's content box is the panel less its border (2) and its padding (4 and 12): a panel of 560 is 542 here.
  const web = read('src/webapp-html.js');
  ok(/@container ds-ph \(min-width: 542px\) \{\n\s*\.term-head \.ds-ph__title\[data-long\] \{ font-size: 0; \}/.test(web), 'the long title starts with a panel of 560, not 559');
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
