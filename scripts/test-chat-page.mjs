#!/usr/bin/env node
/**
 * test-chat-page.mjs — the compact chat at /chat/<id>, and the project mark.
 *
 * The page is what a chat bubble on a phone opens. It is small on purpose and
 * most of what can go wrong with it is structural: a script written into the
 * template (where a stray escape breaks it silently), a palette that drifts
 * from the main page's, a route that does not reach it, or a mark that comes
 * out differently on the phone than on the server.
 *
 * Run: node scripts/test-chat-page.mjs
 */

import vm from 'node:vm';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getChatPageHtml, CHAT_PAGE_ROWS } from '../src/chat-page.js';
import { iconPathsFromPage } from '../src/icons.js';
import { projectMark, chatMark, markInitials, markHue } from '../src/project-mark.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

// ─── The mark ───
// These exact values are the contract with the phone app's own copy of the
// recipe. If one changes, every bubble head changes colour on every phone.
const PINNED = [
  ['crundi', 'C', 316, '#b93195', '#8c2170'],
  ['dhivo-socials', 'DS', 202, '#3187b9', '#21658c'],
  ['my_cool project', 'MC', 148, '#2da967', '#1e804c'],
  ['a', 'A', 340, '#b9315f', '#8c2145'],
  ['', '?', 61, '#979929', '#72741b'],
];
for (const [name, initials, hue, color, colorDeep] of PINNED) {
  const m = projectMark(name);
  ok(m.initials === initials && m.hue === hue && m.color === color && m.colorDeep === colorDeep, `the mark for ${JSON.stringify(name)} is ${initials} on ${color}`);
}
ok(JSON.stringify(projectMark('Crundi')) === JSON.stringify(projectMark('crundi')) && markHue('CRUNDI') === markHue('crundi'), 'the colour does not depend on how the name is capitalised');
ok(markInitials('日本語 プロジェクト') === '日プ' && markInitials('émile-zola') === 'ÉZ' && markInitials('  --  ') === '?', 'initials work for any script, and a name with no letters still gets a tile');
ok(markInitials('one two three four') === 'OT' && markInitials('x') === 'X', 'at most two letters');
{
  // White letters have to read on every tile there can be.
  const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  let worst = 99;
  for (let i = 0; i < 400; i++) { const m = projectMark('project-' + i); worst = Math.min(worst, 1.05 / (lum(m.color) + 0.05)); }
  ok(worst >= 3, `white on the lightest tile there can be still reads (${worst.toFixed(2)} to 1)`);
}

// A chat wears its project's colour and its own letters.
{
  const a = chatMark('crundi', 'Fix login redirect'), b = chatMark('crundi', 'Add tests'), other = chatMark('dhivo-socials', 'Fix login redirect');
  ok(a.initials === 'FL' && b.initials === 'AT' && a.color === b.color && a.color === projectMark('crundi').color, 'two chats in one project share its colour and differ by their initials');
  ok(other.initials === 'FL' && other.color !== a.color, 'the same title in another project is another colour');
  ok(chatMark('crundi', 'Chat').initials === 'C' && chatMark('crundi', '').initials === 'C' && chatMark('crundi', '  ---  ').initials === 'C', 'a chat nobody has named yet wears the project\'s letters');
  ok(chatMark('crundi', 'Android app scoping').initials === 'AA', 'the letters come from the first two words of the title');
}

// ─── The page ───
const main = readFileSync(join(root, 'src', 'webapp-html.js'), 'utf8').replace(/\r\n/g, '\n');
const rootCss = /:root\s*\{[^}]*\}/.exec(main)[0];
const icons = iconPathsFromPage(main);
const html = getChatPageHtml({ version: '1.20.0-dev.1', rootCss, icons, tag: (f) => 'tag-' + f });
ok(html.startsWith('<!DOCTYPE html>') && html.includes('data-version="1.20.0-dev.1"'), 'the page says which server version built it');
ok(html.includes('--bg0: #0e0f11') && html.includes('--accent: #8b8ef5') && !html.includes('--bg-primary'), 'it carries the main page\'s palette, taken from the main page');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
ok(scripts.length === 14 && scripts.every((m) => /\bsrc="\/vendor\/[a-z-]+\.js\?v=tag-[a-z-]+\.js"/.test(m[1]) && m[2] === ''), 'every script is a file, with a version on its address; none is written into the page');
ok(html.indexOf('claude-chat.js') < html.indexOf('crundi-chat-page.js'), 'the chat component loads before the page that hosts it');
ok(!/\son[a-z]+=/.test(html.replace(/<style>[\s\S]*?<\/style>/, '')), 'and no handler is written into the markup');
for (const id of ['cp-head', 'cp-back', 'cp-mark', 'cp-title', 'cp-by', 'cp-sub', 'cp-dot', 'cp-proj', 'cp-more', 'cp-conn', 'cp-chat', 'cp-note', 'cp-menu', 'cp-sheet', 'cp-font', 'cp-font-menu', 'cp-aside', 'cp-ask', 'cp-factory']) ok(html.includes(`id="${id}"`), 'the page has its ' + id);
ok(getChatPageHtml({ version: '"><script>x</script>', rootCss: '', tag: () => '"><b>' }).match(/<script\b/g).length === 14, 'nothing passed in can add markup');
// "Bring changes back" for a chat on a PC: the shared dialog, loaded before the page's own script.
ok(html.indexOf('crundi-pc-pull.js') > 0 && html.indexOf('crundi-pc-pull.js') < html.indexOf('crundi-chat-page.js') && !html.includes('id="cp-pc"') && html.includes('data-do="pull"'), 'a chat on a PC has "bring changes back": a row of the "…" list (no longer a header button), the shared dialog');

// ─── Phase 2: the shell's look (docs/build/redesign-2.md 3.13, Q19, Q20, P10) ───
ok(/<script src="\/vendor\/crundi-ds\.js\?v=[^"]+"><\/script>/.test(scripts[1][0]) && html.split('/vendor/crundi-ds.js').length === 2, 'the shared components (crundi-ds.js) load once, right after the icon set');
// ─── Phase 3, S0: the chat's scripts and stylesheet (docs/build/redesign-3.md D1, D3, 1.5) ───
{
  const names = scripts.map((m) => /\/vendor\/([a-z-]+\.js)/.exec(m[1])[1]);
  // Mini is retired (docs/build/redesign-5.md, D7): the compact page no longer loads crundi-mini.js.
  // Phase 7a (3.9): the factory's cards, for a Director's chat, before the page.
  const want = ['crundi-icons.js', 'crundi-ds.js', 'crundi-toast.js', 'crundi-voice.js', 'claude-chat.js', 'crundi-chat-icons.js', 'crundi-chat-homepool.js',
    'crundi-widgets.js', 'crundi-native-widgets.js', 'crundi-secret-lock.js', 'crundi-chat-secrets.js', 'crundi-pc-pull.js', 'crundi-factory-cards.js', 'crundi-chat-page.js'];
  ok(JSON.stringify(names) === JSON.stringify(want), 'the scripts load in this order: the icon set, crundi-ds, …, the chat, its icon picker and homepool card, …, the page (' + names.join(', ') + ')');
  const withCss = getChatPageHtml({ version: '1', rootCss, chatCss: '.cc-root{--probe:1}', icons, tag: (f) => 'tag-' + f });
  const style = withCss.slice(withCss.indexOf('<style>'), withCss.indexOf('</style>'));
  ok(style.includes('.cc-root{--probe:1}'), 'the chat\'s stylesheet (chatCss) is in the page\'s <style>: the chat body no longer injects it');
  const { CHAT_CSS } = await import('../src/design-system.js');
  ok(CHAT_CSS.includes('.cc-root{') && CHAT_CSS.includes('.cc-composer{') && CHAT_CSS.includes('.cc-agpanel{'), 'CHAT_CSS holds the transcript, the composer and the agents');
}
const head = html.slice(html.indexOf('<div id="cp-head"'), html.indexOf('<div id="cp-ask"'));
ok(/<div id="cp-head" class="ds ds-ph shl-cph">/.test(head), 'the header carries the ds scope and the panel header pattern');
ok(!/id="cp-body"[^>]*class="[^"]*\bds\b/.test(html) && !/id="cp-chat"[^>]*class="[^"]*\bds\b/.test(html), 'the chat body is not under the scope (phase 3 restyles it)');
ok(!head.includes('id="cp-lock"') && !head.includes('id="cp-pc"'), 'no lock and no PC button in the header: they are rows of the "…" list');
ok(/id="cp-mark" class="ds-pic ds-pic--24"/.test(head) && /id="cp-title" class="ds-ph__title"/.test(head) && /id="cp-by" class="ds-ph__mark"/.test(head) && /id="cp-dot" class="ds-dot"/.test(head), 'the picture, the title with its pencil mark and the state dot are the shared parts');
ok(/class="ds-ib ds-ib--count ds-ph__tool" id="cp-secrets"/.test(head) && /class="ds-ib ds-ph__tool" id="cp-font"/.test(head) && /class="ds-ib ds-ph__fold" id="cp-more"/.test(head), 'wider than a phone, Secrets and Text size are header buttons (ds-ph__tool, folded away under 640); "…" never folds');
ok(/<div class="ds-ph__tools">/.test(head), 'the header\'s small controls sit in ds-ph__tools, which sets their touch reach (P10: 2 apart, reach 1)');
ok(/id="cp-conn" class="ds-reconn" hidden/.test(head), 'the reconnecting line is the shared ds-reconn, at the header\'s foot');
ok(head.includes('<svg class="ic"') && !html.includes('M19 12H5M11 6l-6 6 6 6') && !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html), 'icons come from the one set, and there is no emoji');
ok(JSON.stringify(CHAT_PAGE_ROWS) === JSON.stringify(['sidinfo', 'ctx', 'agents', 'tasks', 'plan', 'secrets', 'textsize', 'sched', 'enter', 'sid', 'rename', 'autotitle', 'icon', 'pull', 'aside', 'stop', 'open', 'away', 'park', 'close']), 'the "…" list is 3.8\'s rows in the one order: the D10 info row (the wider menu), Context, Agents, Background commands, the plan, Secrets, Text size, Scheduled messages, Enter sends, Copy session id, Rename, Let Claude name it, Icon…, …, Close chat last');
ok(/id="cp-ag-agent" data-kind="agent"/.test(head) && /id="cp-ag-task" data-kind="task"/.test(head) && head.indexOf('cp-plan-slot') < head.indexOf('cp-ag-agent') && head.indexOf('cp-ag-task') < head.indexOf('id="cp-secrets"') && /class="ds-ib ds-ib--count ds-ph__tool cp-ag"/.test(head), 'the header\'s tools in 3.7.1\'s order: the plan pill, Agents, Background commands (counts, folded under 640), Secrets, Text size, "…"');
ok(/id="cp-mk" class="ds-dot ds-dot--rail cp-mk"/.test(head) && /id="cp-time" class="cp-time ds-mono" aria-live="off"/.test(head) && /id="cp-chic"/.test(head), 'the phone\'s one mark on "…" (O3e), the working timer (D15) and the chat\'s icon (3.13) are in the header');
const sheetPart = html.slice(html.indexOf('<div id="cp-sheet"'), html.indexOf('<div id="cp-font-menu"'));
ok(!html.includes('.shl-') && !html.includes('outline:0') && !/<input[^>]*style=/.test(html), 'the page\'s own styles use no shell (shl-) selectors and remove no focus ring');
const menuPart = html.slice(html.indexOf('<div id="cp-menu"'), html.indexOf('<div id="cp-sheet"'));
ok(/class="ds ds-sheet" role="dialog" aria-modal="true"/.test(sheetPart) && /class="ds ds-menu" role="menu"/.test(menuPart), 'the list is a ds-sheet on a phone and a ds-menu wider');
for (const act of CHAT_PAGE_ROWS) {
  ok(new RegExp('<button type="button" class="ds-sheet__row[^"]*"(?: role="switch" aria-checked="false")? data-do="' + act + '" hidden>').test(sheetPart) && new RegExp('<button type="button" class="ds-mi[^"]*" role="menuitem(?:checkbox" aria-checked="false)?" data-do="' + act + '" hidden>').test(menuPart), `the row "${act}" is in both, hidden until it applies`);
}
ok(/class="ds-sheet__row ds-sheet__row--danger" data-do="close"/.test(sheetPart) && /class="ds-mi ds-mi--danger" role="menuitem" data-do="close"/.test(menuPart) && !html.includes('cp-mi--danger'), 'Close chat is drawn as destructive, with the shared classes (no page one-off)');
const pageCss = html.slice(html.indexOf('*{box-sizing:border-box}'), html.indexOf('</style>'));
ok(!/infinite/.test(pageCss) && !/@keyframes/.test(pageCss), 'the page\'s own styles run no animation: the live pulse and the sweep are the shared ones, on only while working or reconnecting');
// Secrets pre-authorised for this chat: the same dialog and PIN choice as the workbench.
ok(html.includes('/vendor/crundi-chat-secrets.js') && html.indexOf('crundi-chat-secrets.js') < html.indexOf('crundi-chat-page.js'), 'the shared chat-secrets script loads before the page');
ok(html.includes('/vendor/crundi-secret-lock.js') && html.indexOf('crundi-secret-lock.js') < html.indexOf('crundi-chat-page.js'), 'the shared secret-lock script (PIN or passphrase, upgrade) loads before the page');
ok(html.includes('id="cp-secrets"') && html.includes('data-do="secrets"'), 'a Secrets button in the header (wide) and a row of the list (phone) for this chat\'s secrets');

// ─── Its script ───
const js = readFileSync(join(root, 'app', 'vendor', 'crundi-chat-page.js'), 'utf8').replace(/\r\n/g, '\n');
const secretsJs = readFileSync(join(root, 'app', 'vendor', 'crundi-chat-secrets.js'), 'utf8').replace(/\r\n/g, '\n');   // the request card it shares with the workbench
ok(/addEventListener\('chat-secrets'/.test(js) && /CS\.requests\(\$\('cp-ask'\)/.test(js) && /allowForChat: forChat/.test(secretsJs) && /CS\.open\(sid, \{ trigger: \$\('cp-secrets'\) \}\)/.test(js), 'the page hears this chat\'s grants, offers "Allow for this chat" on the PIN prompt, and opens the dialog');
ok(/canAllow: function \(r\) \{ return CS\.isSupported\(\)/.test(js) && /CS\.supported\(\)\.then/.test(js), 'only when the server offers it');
ok(js.includes("window.CrundiChat.mount($('cp-chat')") && js.includes("type: 'presence'"), 'the script mounts the same chat component the workbench uses, and reports presence');
ok(js.includes("opts.headers['X-Crundi-Web'] = VERSION") && js.includes('res.status === 426'), 'it sends its version and handles being refused for it');
ok(/'crundi_token'/.test(js) && /'crundi_refresh'/.test(js), 'it uses the main page\'s sign-in, so a signed-in browser is signed in here');
for (const fn of ['session', 'saveSession', 'close', 'openMain', 'chatState']) ok(js.includes(`bridge('${fn}'`), `the app's bridge is asked for ${fn} by name, and is optional`);
// The one markup write is Ask on the side's answer, through the chat's own renderer, which escapes everything first (F305).
// The chat's icon is CrundiDS.chatIcon's markup, drawn from the icon set by a name it knows (never the server's text).
ok(!/innerHTML\s*=\s*[^'"]/.test(js.replace(/el\.textContent = ''/g, '').replace("a.innerHTML = mdf(aside.answer)", '').replace("el.innerHTML = key && window.CrundiDS && window.CrundiDS.chatIcon ? window.CrundiDS.chatIcon(i, 15) : ''", '')), 'nothing from the server is written as markup, but through the chat\'s escaping Markdown');
ok(js.includes("window.CrundiChat.md") && js.includes("a.innerHTML = mdf(aside.answer)") && /md: md,/.test(readFileSync(join(root, 'app', 'vendor', 'claude-chat.js'), 'utf8')) && js.includes("el('span', 'ds-spin', null, w)"), 'Ask on the side shows the ds spinner while asking and the answer as Markdown, as Android does (F305)');

// ─── Wired in ───
const server = readFileSync(join(root, 'src', 'webapp.js'), 'utf8').replace(/\r\n/g, '\n');
const routeAt = server.indexOf('html(res, chatPageHtml())');
ok(routeAt > 0 && routeAt < server.indexOf('// ─── PWA: manifest + service worker ───'), 'the server serves the page at /chat/<id>, before anything that needs a login');
ok(/\^\\\/chat\\\/\[A-Za-z0-9_-\]\{1,80\}/.test(server), 'only for an address shaped like a chat id');
ok(server.includes("mark: markOf(s.project, s.title)") && server.includes("mark: markOf(term.project || '', term.title)") && !server.includes('mark: chatMark('), 'the chat list and a chat\'s notifications carry the same mark');
ok(/function markOf\(project, title\) \{\s*const mark = chatMark\(/.test(server) && server.includes('return icon ? { ...mark, icon } : mark;'), 'a mark always has its letters and colour, with the project\'s icon added where it has one');
ok(js.includes("m.icon ? markIcon(m.icon) : ''") && js.includes('else mark.textContent = letters(projectLabel());') && js.includes("img.className = 'ds-pic__img'"), 'the compact chat draws the project\'s icon (own or found, by its address), and its letters until it has it or when it cannot (Q19)');
ok(/function letters\(name\) \{\s*var raw = String\(name \|\| ''\);/.test(js), 'the letters are worked out by the one rule every client draws a project with (the workbench\'s projectInitials; checked against it below)');
// The list's rows, each where it applies, and what they do.
ok(js.includes("showRow('aside', can('chat-aside') && running)") && js.includes("'/aside'") && js.includes("'/api/handshake'"), 'Ask on the side is offered where the server has chat-aside, and asks it');
ok(js.includes("showRow('stop', meta.state === 'working')") && js.includes("'/interrupt'") && js.includes("showRow('close', !meta.factory)") && js.includes("'/close'"), 'Stop Claude (while it works) and Close chat (not a factory\'s chat) are wired');
ok(/if \(ROW_WORDS\[act\] && armed !== act\) \{[\s\S]{0,160}arm\(act\);/.test(js) && js.includes('armTimer = setTimeout(disarm, 3000)'), 'both ask for a second tap within 3 s');
ok(js.includes("showRow('away', inBubble)") && js.includes("showRow('secrets', csOk && folded($('cp-secrets')))"), 'Put the bubble away only in the app\'s bubble; Secrets a row only where its header button is folded away');
ok(js.includes("if (act === 'away') bridge('close');"), 'Put the bubble away puts the bubble away, even with a file shown (Back puts the file away first)');
ok(js.includes("showRow('textsize', folded($('cp-font')))") && html.includes('id="cp-font-sheet"') && /id="cp-font-sheet"[\s\S]*data-font="-1"[\s\S]*data-font="1"[\s\S]*data-font="0"/.test(html) && js.includes("rowValue('textsize', px + ' px')"), 'Text size is a row where its header button is folded away (the phone), with the size, opening A−, A+ and Reset as a sheet');
ok(js.includes("showRow('park', !meta.collaborator && !meta.factoryManager && running && parkOk)") && js.includes("'/api/panes/' + encodeURIComponent(sid) + '/park'") && /r\.status === 404 \|\| r\.status === 405\) \{ parkOk = false;/.test(js) && /if \(leftElsewhere\(\)\) return;[^]{0,200}ownPark = false;\s*afterExit\(function \(\) \{ note\('Put away', 'This chat is put away\. Resume it from Crundi\.'/.test(js), 'Put away (park) is offered to the owner for a running chat, says when the server lacks it, and shows the parked card at once; the words alone only where the server has no card (ruling 27)');
ok(js.includes("r.classList.toggle('is-armed', on);"), 'a row armed for its second press takes the shared is-armed look');
ok(/var words = on \? \(inSheet \? 'Tap ' : 'Click '\) \+ ARMED_WORDS\[act\] : ROW_WORDS\[act\];/.test(js), 'the second press says "Tap again" in the sheet and "Click again" in the menu');
ok(secretsJs.includes('field = DS.field(') && js.includes("field.className = 'ds-field cp-rename'") && js.includes("el('textarea', 'ds-composer__text', null, comp)"), 'the PIN, rename and question boxes are the shared field and composer, with the system\'s focus ring');
ok(/\{ act: 'textsize', icon: \['type', 'file-text'\]/.test(readFileSync(join(root, 'src', 'chat-page.js'), 'utf8').replace(/\r\n/g, '\n')) && getChatPageHtml({ version: 'v', rootCss: '', icons: { type: '<path d="TYPE"/>', 'file-text': '<path d="DOC"/>' }, tag: () => 't' }).includes('data-do="textsize" hidden><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="TYPE"/>'), 'the Text size row draws the type icon ("T") once the set has it, the document icon until then');
ok(/@media not all and \(max-width:640px\)\{#cp-aside\{left:0;right:0;margin-inline:auto;/.test(html) && !/#cp-aside\{[^}]*transform/.test(html), 'Ask on the side is centred without a transform, so the sheet rises straight up');
ok(js.includes('DS.openSheet(listOpen)') && js.includes("DS.openMenu($('cp-more'), listOpen, { align: 'end' })"), 'the list opens through the shared components');
ok(js.includes("'crundi_term_font'") && js.includes("style.setProperty('--cc-fs'"), 'Text size shares the workbench\'s per-chat size');
ok(js.includes("el.className = 'ds-reconn ' + (offline ? 'is-off' : 'is-busy')") && js.includes("el.className = 'ds-reconn is-back'") && js.includes('connWait = setTimeout(connPaint, 1200)'), 'the reconnecting line waits a moment, sweeps while it tries, is still while offline and fades once when back');
ok(/const about = chat \? \{ chat, url: `\/chat\/\$\{term\.id\}` \} : \{\};/.test(server), 'a chat\'s notifications say which chat, and point at its page');
const cv = await import('../src/client-version.js');
ok(cv.isGated('/chat/abc') === false, 'a client too old for the server can still load the page that tells it so');
// What Claude shows in a chat is drawn the same in both pages.
const widgets = readFileSync(join(root, 'app', 'vendor', 'crundi-widgets.js'), 'utf8').replace(/\r\n/g, '\n');
ok(widgets.includes('function toolMedia(sessionId, entry)') && widgets.includes('toolMedia: toolMedia'), 'pictures, files and frames Claude shows are parsed in one shared place');
ok(main.includes('return window.CrundiWidgets.toolMedia(t.id, entry);') && !main.includes('const EMBED = /^[0-9a-f]{16}[.]embed$/'), 'the workbench uses it, and keeps no copy of its own');
ok(html.includes('/vendor/crundi-widgets.js') && js.includes('toolExtra: toolExtra') && js.includes('W.toolMedia(sid, entry)'), 'the compact chat loads it and draws them too: a file offered there used to be invisible');
ok(/function showParked\(\) \{\n    setUpWidgets\(\);/.test(js) && js.split('CrundiWidgets.configure(').length === 2, 'a parked chat has them too: the pictures and sounds in Peek have a way to be fetched and played');
ok(html.includes('<template id="cp-robot">') && /note\('Update required', \[[\s\S]{0,900}, true\);/.test(js), '"Update required" has the robot over it');
ok(widgets.includes("cfg.fileIcon(it.filename || 'file') : IC.file") && /file: svg\(/.test(widgets), 'a file offered in the compact chat is drawn as a file, not as the panels icon');
ok(!/handleEvent\(d\);\s*dock\(\)/.test(js), 'a panel event is not docked from stale data before the fresh list arrives');
ok(js.includes('openPath: openPath') && js.includes("'/api/files/resolve?project='") && js.includes('window.CrundiFiles.open(alias, d.file, line ? { line: Number(line[1]) } : {})') && !html.includes('cp-file'), 'a file path in the compact chat opens in the workbench\'s own file window, at its line (F170)');
ok(/data-codemirror="\/vendor\/codemirror\.js\?v=tag-codemirror\.js" data-files="\/vendor\/crundi-files\.js\?v=tag-crundi-files\.js"/.test(html) && !names14(html).some((n) => /codemirror|crundi-files/.test(n)), 'the editor and the file window are fetched with the first file, not with the page');
function names14(h) { return [...h.matchAll(/<script src="\/vendor\/([a-z-]+\.js)/g)].map((m) => m[1]); }
ok(getChatPageHtml({ version: '1', rootCss: '', dsCss: '.ds-x{}', tag: () => 't' }).includes('.fw--full') && !html.includes('.fw--full'), 'the file window\'s styles come with the design system\'s');
// A widget Check's picture opens in the shared media viewer (CrundiMedia.view), not the old zoom: its script is fetched
// the first time a picture is opened (a stand-in CrundiMedia until then), its rules come with the design system's.
ok(/data-media="\/vendor\/crundi-media\.js\?v=tag-crundi-media\.js"/.test(html) && !names14(html).includes('crundi-media.js')
  && getChatPageHtml({ version: '1', rootCss: '', dsCss: '.ds-x{}', tag: () => 't' }).includes('.md-v')
  && /if \(!window\.CrundiMedia && document\.body\.dataset\.media\)/.test(js) && /mediaHere\(\)\.then\(function \(\) \{\s*if \(window\.CrundiMedia && window\.CrundiMedia !== lazyMedia\) window\.CrundiMedia\.view\(list, index, o\);/.test(js),
  'a widget Check\'s picture opens in CrundiMedia.view on the compact chat page too, its script fetched the first time it is needed');
ok(/window\.addEventListener\('popstate'/.test(js) && /if \(fileBack\(\)\) return;/.test(js), 'Back, the page\'s and the browser\'s, closes the file before it leaves the chat (F171)');
ok(server.includes("path === '/api/files/resolve'") && server.includes("replace(/^[/\\\\]+/, '')"), 'the server says where a path is, trying it from the project when it is not on the disk as written');
ok(js.includes('return r === undefined ? true : r'), 'a call the app answered with nothing still counts as done, so the page does not do it again');
ok(js.includes("bridge('download', abs") && js.includes("var name = String(o.name || 'download')") && js.includes('a.download = name'), 'a file is saved by the phone inside the app, and by a plain link in a browser');
ok(/if \(!o\.quiet\) return save\(\);\s*return apiFetch\(o\.url, \{ method: 'HEAD' \}\)/.test(js) && js.includes("return { ok: false, error: w || 'Download failed (' + g.status + ')' }"),
  'a widget\'s download (quiet) is asked about first and a failure answers { ok: false, error }, so the widget shows its alert line with Retry, as on the workbench (F255)');

// The phone app's bridge, never the widget renderer of the same name (it has mount; it keeps an app's as CrundiApp).
ok(main.includes("function appBridge() { const b = window.CrundiApp || window.CrundiNative; return b && typeof b.mount !== 'function' ? b : null; }")
  && js.includes("var b = window.CrundiApp || window.CrundiNative; return b && typeof b.mount !== 'function' ? b : null;")
  && !/window\.CrundiNative\.(seen|can|download|openSettings|openBubble|pair|unpaired)\(/.test(main), 'the page and the compact page read the app\'s bridge, never the widget renderer of the same name');

// A chat that is being read loses its notification.
ok(main.includes('appBridge().seen(String(id))') && /shown \/ Math\.min\(r\.height, window\.innerHeight\) >= 0\.4/.test(main), 'the workbench tells the app which chats are really on screen, measured, not assumed');
ok(js.includes("bridge('seen', sid)"), 'and so does the compact chat');

// A secret Claude asks for can be answered from the compact chat.
ok(html.includes('id="cp-ask"') && js.includes("apiFetch('/api/secrets')") && secretsJs.includes("action: 'approve', reqId: r.id, pin: v") && secretsJs.includes("action: 'deny', reqId: r.id"), 'the compact chat shows a secret request and can approve it with the PIN, or deny it');
ok(js.includes("r.sessionId ? r.sessionId === sid : (!r.project || r.project === meta.project)"), 'it shows the requests of its own chat, and ones no chat is named for');
ok(/cards\[r\.id\] \|\| \(cards\[r\.id\] = make\(r\)\)/.test(secretsJs), 'and does not rebuild the card under someone typing a PIN');

// The rest of what the workbench gives a chat.
ok(js.includes('W.shotsNode(meta.project, id)') && js.includes('W.inlineNode(meta.project, id)') && js.includes('window.CrundiWidgets.setProject(meta.project'), 'panels Claude places in the chat are drawn in the compact chat too');
ok(html.includes('data-do="plan"') && /if \('plan' in patch\) \{ hasPlan = !!patch\.plan;[^}]*paintRows\(\);/.test(js) && js.includes("showRow('plan', hasPlan)") && js.includes('view.togglePlan()'), 'the plan can be shown, when there is one');
ok(html.includes('data-do="rename"') && js.includes("'/rename'") && !/window\.(prompt|confirm|alert)\(/.test(js), 'and the chat can be renamed, without a dialog a web view in an app would not show');
ok(js.includes("openMain('/chat/' + encodeURIComponent(sid))"), '"Open in Crundi" names the chat in a way the app can act on');

// A panel docked to the chat, and the icons everything is drawn with.
ok(/\.ic\{width:1em;height:1em;/.test(html), 'the compact page sizes icons as the main page does: without it a panel\'s icon filled the bubble');
ok(js.includes("window.CrundiWidgets.syncDock($('cp-body'), sid)") && /#cp-body\{[^}]*display:flex;flex-direction:column/.test(html), 'a panel docked to the chat sits above the conversation, as in the workbench');
ok(js.includes("new EventSource('/api/events?token='") && js.includes("es.addEventListener('widget'") && js.includes("es.addEventListener('secret-requests'"), 'it listens to the server for panel updates and for secret requests as they are raised');

// Going to a chat without loading the page again.
ok(main.includes('window.crundiOpenChat = (sid) =>') && /if \(!done && \+\+tries < 24\) setTimeout\(attempt, 250\);/.test(main), 'the app can ask the loaded page for a chat, and the page keeps trying while its chats are still arriving');

// The phone app's two extras in a chat's menu.
ok(main.includes("title: 'Open as a bubble'") && main.includes("act: 'chat-bubble'") && main.includes("case 'chat-bubble':"), 'a chat\'s "…" can offer Open as a bubble, and it is wired');
{
  // Its own icon, not the Context row's layers (F90): message-circle, drawn with Android's path (IconPaths.kt).
  const kt = existsSync(join(root, 'android/app/src/main/java/mv/obitech/crundi/ui/icons/IconPaths.kt')) ? readFileSync(join(root, 'android/app/src/main/java/mv/obitech/crundi/ui/icons/IconPaths.kt'), 'utf8') : '';
  const ktPath = (kt.match(/"message-circle" to listOf\("([^"]+)"\)/) || [])[1] || '';
  const webPath = (main.match(/'message-circle': '<path d="([^"]+)"\/>'/) || [])[1] || '';
  ok(main.includes("[{ icon: 'message-circle', title: 'Open as a bubble',") && webPath && (!kt || webPath === ktPath), 'Open as a bubble has the message-circle icon, the same path as Android\'s', webPath + ' / ' + ktPath);
}
ok(/t\.kind === 'ui' && NATIVE_CAN\.indexOf\('bubble'\) >= 0 \? \[/.test(main) && main.includes('(b && b.can) ? String(b.can())'), 'but only where the app round the page says it can: in a browser it is not drawn');
ok(!/chat-pip|openPip|cp-pip|crundiSetPip/.test(main + html + js), 'the floating window is gone: bubbles are the one way a chat floats');
// A reply that ended while the page was away (card 0983dd82: stopped mid-sentence, "working" for ever).
ok(/else if \(ws\.readyState === 1 && view\) \{ heardAt = Date\.now\(\); view\.resubscribe\(\); \}/.test(js), 'back in front with the socket open, it asks for the conversation again, which replaces what is drawn');
ok(js.includes("es.addEventListener('state'") && js.includes("serverState = t ? (t.status === 'exited' ? 'exited' : (t.agentState || '')) : null;"), 'it reads what the server says the chat is doing from the event stream');
ok(/if \(now - disagreeSince >= 8000 && \(!caughtUpAt \|\| now - caughtUpAt >= 30000\)\) \{ catchUp\(\); return; \}/.test(js) && /var quiet = now - Math\.max\(heardAt, caughtUpAt\);/.test(js) && /if \(quiet >= 120000\) catchUp\(\);/.test(js), 'a turn the server says has ended, or one gone quiet, gets a new socket, which replays the conversation');
ok(/if \(meta\.state !== 'working'\) \{ disagreeSince = 0; return; \}/.test(js) && /function catchUp\(\) \{[^}]*connect\(\); \}/.test(js), 'only while the turn shows at work');
ok(/if \(!view \|\| msg\.id !== sid\) return;\s*heardAt = Date\.now\(\);/.test(js), 'anything for the chat counts as hearing from it');
ok(/if \(streamingNow && quiet >= \(!caughtUpAt \|\| heardAt > caughtUpAt \? 15000 : 30000\)\) \{ catchUp\(\); return; \}/.test(js) && /if \(ev\.type === 'delta'\) streamingNow = true;/.test(js), 'a reply that stops mid-word for fifteen seconds gets a new socket, which replays the conversation');
ok(/addEventListener\('online', function \(\) \{[^}]*netChanged\(\); \}\)/.test(js) && /if \(nc\.type !== ncType\) \{ ncType = nc\.type; netChanged\(\); \}/.test(js) && /function netChanged\(\) \{[^}]*connect\(\);/.test(js), 'a network change (back online, Wi-Fi to mobile data) gets a new socket at once');
// L3 (3.11.1): the main page has the same handling: online or a change of network kind → a new socket, at most once a second.
{
  const mainSrc = readFileSync(join(root, 'src', 'webapp-html.js'), 'utf8').replace(/\r\n/g, '\n');
  ok(/function netChanged\(\) \{\n\s*if \(!token \|\| clientRefused \|\| Date\.now\(\) - netChangedAt < 1000\) return;\n\s*netChangedAt = Date\.now\(\);\n\s*connectWS\(\);/.test(mainSrc)
    && /window\.addEventListener\('online', netChanged\);/.test(mainSrc) && /if \(nc\.type !== ncType\) \{ ncType = nc\.type; netChanged\(\); \}/.test(mainSrc),
    'the main page: back online or Wi-Fi to mobile data gets a new socket at once, at most once a second (L3)');
}

// ─── The live chat and terminal headers (phase 2, C2: docs/build/redesign-2.md 3.6, Q11 to Q13) ───
{
  const fnOf = (name) => { const i = main.indexOf('function ' + name + '('); return i < 0 ? '' : main.slice(i, main.indexOf('\n    }\n', i) + 6); };
  const live = fnOf('headHtmlLive');
  ok(/return panelHeadHtml\(\{/.test(live) && live.includes("icon: isChat ? 'message-square' : 'terminal'") && live.includes("act: 'term-rename'") && live.includes("mark: tbyMarked(t)"), 'the live headers are panelHeadHtml\'s: the kind\'s icon, the title that renames, the pencil mark');
  ok(live.includes("[{ raw: planTagHtml(t) }, { raw: chatAgBtnHtml(t, AG_KINDS[0]) }, { raw: chatAgBtnHtml(t, AG_KINDS[1]) }, { raw: chatSecretsBtnHtml(t) }, { raw: liveFontBtnHtml(t) }]") && live.includes(": [{ raw: liveFontBtnHtml(t) }]") && live.includes('pin: true, full: true') && live.includes("close: { act: 'term-close'"), 'the fixed tool order (3.7.1): a chat\'s plan pill, Agents, Background commands, Secrets, Text size (a terminal\'s Text size), then "…", Pin, Full screen, Close');
  const more = fnOf('liveMoreRows');
  ok(more.includes('const rows = shlPaneMore();') && more.indexOf("title: 'Rename'") < more.indexOf("title: 'Let Claude name it'") && more.includes('nativeChatRows(t)') && more.includes("'Bring changes back from '"), 'the "…" (Q11): Split right, Split down, Move left, Move right, Rename, Let Claude name it, Open as a bubble, Bring changes back');
  const st = fnOf('liveState');
  ok(st.includes("word: 'Working'") && st.includes("word: 'Needs input'") && st.includes("word: 'Waiting'") && st.includes("word: 'Exited'") && st.includes("{ st: 'running', word: '' }"), 'Q12: the dot and the word (Working, Needs input, Waiting, Exited), the still dot alone for idle, no timer');
  ok(!/setInterval|requestAnimationFrame/.test(live + fnOf('updateCellHead') + st + fnOf('liveStateHtml')), 'nothing in the live headers runs on a clock');
  ok(/data-ic="type" data-value="[^>]*title="Text size"/.test(fnOf('liveFontBtnHtml')) && fnOf('liveFontRows').includes("'Reset to ' + base + ' px'"), 'Text size is "Aa" (a row with the type icon where it folds), opening A−, A+ and Reset');
  const block = main.slice(main.indexOf('/* ─── Live panel headers (phase 2, Web chat) ───'), main.indexOf('/* ─── Interactive browser panel ─── */'));
  ok(block.length > 200 && ['572px', '512px', '477px', '420px'].every((n) => block.includes('@container ds-ph (max-width: ' + n + ')')), 'Q13: the chat folds at panel widths 591, 531, 496 and 439 (header widths 572, 512, 477, 420), in the Live panel headers block');
  ok(/max-width: 572px\) \{ \.term-cell\[data-chat="1"\] \.shl-lh-font, \.term-cell\[data-chat="1"\] \.pane-pin, \.term-cell\[data-chat="1"\] \.term-full \{ display: none; \}/.test(block) && /max-width: 420px\) \{ \.term-cell\[data-chat="1"\] \.chat-secrets-btn/.test(block), 'under 591 Text size, Pin and Full screen fold into "…", under 439 Secrets');
  ok(!/\.term-status-dot|\.term-agent-badge|\.term-head-tools|function headTools|\.tby-let|\.csb-|\.term-plan-tag \{|\.term-kind-tag \{|class="term-drag"|class="term-status-dot/.test(main), 'the old header is gone: no status dot, badge, folded tools menu, A-/A+ boxes or drag grip');
  ok(/row\.classList\.add\('is-armed'\);/.test(main) && /row\.classList\.remove\('is-armed'\);/.test(main), 'the panel sheet\'s two-step Close takes the shared armed look');
  ok(/field\.className = 'ds-field shl-lh-rename';/.test(fnOf('renameTerminal')), 'renaming is the shared field in the title\'s place');
  // Rendered, from the page's own functions as the browser gets them: a chat with no plan and no Secrets (a
  // collaborator's, or on a server without them) has no tool without a name, and no stand-in square (F112).
  {
    const { getWebappHtml } = await import('../src/webapp-html.js');
    const page = getWebappHtml('', 'test');
    const pick = (name) => { const i = page.indexOf('function ' + name + '('); if (i < 0) throw new Error('no ' + name); return page.slice(i, page.indexOf('\n    }\n', i) + 6); };
    const names = ['escHtml', 'shlAttrs', 'shlDotCls', 'shlStateWord', 'phStateSig', 'phStateHtml', 'panelHeadHtml', 'shlPaneMore', 'tbyMarked', 'tbyOffered', 'nativeChatRows', 'chatSecretsFor', 'chatSecretsBtnHtml', 'planTagFor', 'planTagHtml', 'chatWaitWords', 'chatWaitState', 'chatWaitOf', 'liveState', 'liveMoreRows', 'liveFontBtnHtml', 'chatIconHtml', 'chatIconSig', 'chatAgBtnHtml', 'wtTagBranch', 'wtTagHtml', 'headHtmlLive'];
    let render = null;
    try {
      const src = names.map(pick).join('\n');
      // eslint-disable-next-line no-new-func
      render = new Function('window', 'userRole', 'NATIVE_CAN', 'TBY_MARK_TITLE', 'ic', 'cellFont', 'chatLive', 'AG_KINDS', src + '\nreturn headHtmlLive;')({}, 'collaborator', [], 'You named this', (n) => '<svg data-ic="' + n + '"></svg>', (id, kind) => (kind === 'chat' ? 13 : 14), new Map(), [{ kind: 'agent', part: 'agents', icon: 'network', name: 'Agents' }, { kind: 'task', part: 'tasks', icon: 'terminal', name: 'Background commands' }]);
    } catch (e) { ok(false, 'the live header can be rendered from the page\'s functions: ' + e.message); }
    if (render) {
      for (const [what, t] of [['a chat', { id: 'abc', kind: 'ui', title: 'Chat', agentState: 'idle' }], ['a terminal', { id: 'def', kind: 'pty', title: 'Shell', status: 'exited' }]]) {
        const h = render(t);
        const tools = [...h.matchAll(/<button type="button" class="ds-ib ds-ph__tool[^"]*"[^>]*>/g)].map((m) => m[0]);
        ok(tools.length >= 1 && tools.every((b) => /aria-label="[^"]+"/.test(b)) && !h.includes('data-ic="square"') && !/<button type="button" class="ds-ib ds-ph__tool" title="" aria-label=""/.test(h),
          `${what} with no plan and no Secrets has no tool without a name, and no stand-in square (F112)`);
      }
      ok(/class="ds-ib ds-ph__tool shl-lh-font"[^>]*data-value="13 px"/.test(render({ id: 'x', kind: 'ui', title: 'Chat', agentState: 'idle' })) && /data-value="14 px"/.test(render({ id: 'y', kind: 'pty', title: 'Shell' })), 'Text size carries the pane\'s size, for its row where it folds (F124)');
      ok(/data-sig="running\|\|0\|"/.test(render({ id: 'x', kind: 'ui', title: 'Chat', agentState: 'idle' })) && /data-sig="working\|Working\|0\|"/.test(render({ id: 'x', kind: 'ui', title: 'Chat', agentState: 'working' })), 'one state builder (phStateHtml) writes the signature a live header compares (F120)');
    }
  }
  ok(/:where\(\.term-head\.ds-ph\) \.ds-ph__kind:not\(\[hidden\]\) \{ align-items/.test(block) && !/\.term-head\.ds-ph \.ds-ph__kind \{ display/.test(main) && /@media \(max-width: 640px\) \{ :where\(\.term-head\.ds-ph\) \.ds-ph__kind \{ display: none; \} \}/.test(block), 'the kind folds as every header\'s does (under a panel of 520, and on the phone): the live block sets no display that outranks it (F113)');
  ok(/\.ds-field__input:focus, \.ds-composer__text:focus \{ box-shadow: none; outline: 0; \}/.test(readFileSync(join(root, 'src', 'design-system', 'ds.css'), 'utf8').replace(/\r\n/g, '\n')), 'the shared field draws one ring: the page\'s older input:focus shadow does not reach its text (F114)');
  ok(/value: Math\.max\(lo, cur - 1\) \+ ' px', mono: true/.test(fnOf('liveFontRows')) && /'<span class="ds-mi__value' \+ \(r\.mono \? ' ds-mono' : ''\)/.test(main) && /'<span class="ds-sheet__value' \+ \(r\.mono \? ' ds-mono' : ''\)/.test(main), 'Text size\'s figures are mono, in the menu and the sheet (F115)');
  ok(main.includes("'Tap again to close the chat' : 'Tap again to close the terminal'"), 'the sheet\'s armed Close says Q20\'s words (F118)');
  ok(!main.includes('shl-mi--danger') && main.includes("(r.danger ? ' ds-mi--danger' : '')") && !readFileSync(join(root, 'src', 'design-system', 'shell.css'), 'utf8').replace(/\r\n/g, '\n').includes('shl-mi--danger'), 'a destructive menu row is the shared ds-mi--danger (F119)');
  ok(!/\n {6}\}\);\n {6}return h;\n {4}\}/.test(live) && !/return h;/.test(live), 'headHtmlLive returns panelHeadHtml\'s header and nothing after it (F123)');
  {
    const more = fnOf('shlPanelMore');
    ok(more.includes('const label = b.dataset.label || b.getAttribute(\'aria-label\')') && more.includes('const value = b.dataset.value || \'\';') && more.includes('value: value || undefined, mono: !!value'), 'a folded tool\'s row shows its label and its value in mono, in the "…" menu and the phone sheet (F124)');
    ok(/data-label="Secrets for this chat" data-value=""/.test(fnOf('chatSecretsBtnHtml')) && /if \(b\.dataset\.value !== \(n \? String\(n\) : ''\)\) b\.dataset\.value = n \? String\(n\) : '';/.test(fnOf('paintChatSecretBtns')) && /fontBtn\.dataset\.value = px \+ ' px';/.test(fnOf('applyCellFont')), 'Secrets carries its count and Text size its size, kept up to date (F124)');
  }
  // One letter rule for a project's picture (F125): the compact page draws the letters the workbench does.
  {
    const { getWebappHtml } = await import('../src/webapp-html.js');
    const page = getWebappHtml('', 'test');
    const wi = page.indexOf('function projectInitials(name)');
    const workbench = new Function(page.slice(wi, page.indexOf('\n    }\n', wi) + 6) + '\nreturn projectInitials;')();
    const ci = js.indexOf('function letters(name)');
    const compact = new Function(js.slice(ci, js.indexOf('\n  }\n', ci) + 4) + '\nreturn letters;')();
    const names = ['Atlas', 'atlas', 'dhivo-socials', 'my_cool project', 'Crundi', 'a', 'x1', 'Ünïcode name', '日本語', '', 'web.app v2', 'R2-D2'];
    const diff = names.filter((n) => workbench(n) !== compact(n));
    ok(diff.length === 0 && compact('Atlas') === 'AT' && compact('dhivo-socials') === 'DS', 'the compact page draws a project\'s letters by the workbench\'s rule, for every name tried (F125)' + (diff.length ? ': ' + diff.join(', ') : ''));
    ok(js.includes("meta.projectName = s.projectName || '';") && /function projectLabel\(\)[^}]*meta\.projectName[^}]*meta\.project/.test(js) && /setText\(\$\('cp-proj'\), \[projectLabel\(\),/.test(js) && js.includes("'l:' + letters(projectLabel())"), 'and shows the project\'s display name, the alias on an older server (F125)');
    const server = readFileSync(join(root, 'src', 'webapp.js'), 'utf8').replace(/\r\n/g, '\n');
    ok(/return projectName \? \{ \.\.\.s, mark: markOf\(s\.project, s\.title\), projectName \} :/.test(server) && cv.CAPABILITIES.includes('chat-project-name'), 'the server gives each chat its project\'s display name, named in CAPABILITIES (chat-project-name)');
  }
  ok(/if \(sheet && trigger && trigger\.focus && document\.activeElement !== trigger && trigger\.offsetParent !== null\) \{ try \{ trigger\.focus\(\{ preventScroll: true \}\);/.test(main), 'a sheet gives focus back to its trigger, never to a hidden panel\'s terminal (F121)');
}

// Phase 2 UAT: one phone breakpoint (F196), and the header's sub line in the meta role (F152).
ok(/\bPHONE_MQ\s*=\s*'\(max-width:\s*640px\)'/.test(js) && /matchMedia\(PHONE_MQ\)/.test(js) && !/min-width: ?641px/.test(js + html) && (html.match(/@media not all and \(max-width:640px\)/g) || []).length >= 2, 'the page has one phone query, PHONE_MQ (max-width: 640px), and its stylesheet uses it and its inverse, so no width falls between (F196)');
ok(/#cp-sub\{[^}]*font-size:12px;line-height:1\.5;color:var\(--t2\)/.test(html), 'the line under the title is 12/1.5 in --t2, so the pair centres in the header (F152)');
// UAT round 2 (F279, F280): the plan pill and whose chat it is, as on the workbench and Android; one "Ask on the side".
{
  const ti = js.indexOf('function planTagFor()');
  const planFn = js.slice(ti, js.indexOf('\n  }\n', ti) + 4);
  const run = (planStatus, permissionMode) => new Function('meta', planFn + '\nreturn planTagFor();')({ planStatus, permissionMode });
  ok(run('proposed', '').label === 'Plan' && run('proposed', '').read && run('executing', '').title === 'Approved plan: click to read it' && run('rejected', '').cls === 'rejected'
    && run('', 'plan').label === 'Planning' && run('', 'plan').read === false && run('', 'default') === null,
    'the compact page\'s plan pill has the workbench\'s states and words: Planning (a plain pill), Plan to read (proposed, approved, sent back) (F279)');
  const wi = main.indexOf('function planTagFor(t) {');
  const wb = main.slice(wi, main.indexOf('\n    }\n', wi) + 6);
  const wbRun = (planStatus, permissionMode) => new Function(wb + '\nreturn planTagFor;')()({ planStatus, permissionMode });
  ok(['proposed', 'executing', 'rejected', ''].every((st) => ['plan', 'default'].every((pm) => JSON.stringify(wbRun(st, pm)) === JSON.stringify(run(st, pm)))), 'and gives the same answer as the workbench\'s planTagFor for every state (F279)');
  ok(html.includes('id="cp-plan-info"') && /var info = \$\('cp-plan-info'\)/.test(js) && /p && !p\.read \? p\.title/.test(js), 'where the pill is folded, the phone sheet starts with Planning in the pill\'s words, as the workbench\'s sheet (F334)');
  ok(/<span id="cp-plan-slot"><\/span>/.test(html) && /if \(slot\.getAttribute\('data-st'\) === sig\) return;/.test(js) && /pill\.className = [^;]*'ds-pill ds-pill--plan is-'[^;]*p\.cls/.test(js) && js.includes('view.togglePlan()'), 'the pill sits first in the header\'s tools, redrawn only when its state changes, and a plan to read opens it (F279)');
  ok(/\.ds-ph__tool \{ display: none; \}/.test(readFileSync(join(root, 'src', 'design-system', 'ds.css'), 'utf8').replace(/\r\n/g, '\n').slice(readFileSync(join(root, 'src', 'design-system', 'ds.css'), 'utf8').replace(/\r\n/g, '\n').indexOf('@media (max-width: 640px)'))) && !/never folded/.test(js + html), 'the pill is a header tool (ds-ph__tool): folded under 640 with the others, as on the workbench and Android, the sheet\'s "Show the plan" row standing for it (F294)');
  ok(/if \(\$\('cp-proj'\)\.title !== projTip\) \$\('cp-proj'\)\.title = projTip;/.test(js) && !/\$\('cp-proj'\)\.title = whose/.test(js), 'the line under the title rewrites its tooltip only when it changes (F295)');
  ok(/meta\.planStatus = patch\.plan \?/.test(js) && /if \(patch\.permissionMode\) \{ meta\.permissionMode = patch\.permissionMode; paintPlan\(\); \}/.test(js) && js.includes("meta.planStatus = s.planStatus || '';"), 'it follows the chat: from the list at start, then the chat\'s own plan and mode changes (F279)');
  ok(/var whose = [^;]*meta\.collabName[^;]*viewerRole === 'owner'/.test(js) && /\[projectLabel\(\), branchLabel\(\), whose, pc, word\]/.test(js), 'a collaborator\'s chat seen by the owner says whose it is, under the title (F279)');
  ok(html.includes('id="cp-aside-t">Ask on the side</div>') && !html.includes('>On the side<') && /#cp-aside \.cp-aside-why\{[^}]*color:var\(--t2\)/.test(html) && /\{ act: 'aside', icon: 'message-square', label: 'Ask on the side' \}/.test(readFileSync(join(root, 'src', 'chat-page.js'), 'utf8').replace(/\r\n/g, '\n')), 'one "Ask on the side": the row (no subtitle), the sheet\'s title, and its explanation in --t2 (F280)');
}
// ─── A parked chat (docs/build/redesign-4.md 3.2, D8; capability 'parked-gauge') ───
{
  const js = readFileSync(join(root, 'app', 'vendor', 'crundi-chat-page.js'), 'utf8').replace(/\r\n/g, '\n');
  const page = getChatPageHtml({ version: 't', rootCss: '', tag: () => 't' });
  ok(/if \(!s\) \{\s*return loadParked\(\)\.then\(function \(pane\) \{\s*if \(!pane\) \{ note\('Chat closed', 'This chat is no longer open on the server\.'/.test(js), 'not among the running chats: GET /api/panes/<id> is asked, and "Chat closed" is kept for a 404 (or an older server)');
  ok(js.includes("apiFetch('/api/panes/' + encodeURIComponent(sid)).then(function (r) { return r.status === 200 ? r.json() : null; })"), 'the parked row comes from GET /api/panes/<id>; anything but 200 is not parked');
  ok(js.includes("'/api/panes/' + encodeURIComponent(sid) + '/preview'") && /mine\.view\.applyHistory\(pkSnap\('parked'\)\)/.test(js), 'the transcript comes from /api/panes/<id>/preview, drawn by the chat body');
  ok(/DS\.parkedModel\(pk\.row, Date\.now\(\)\)/.test(js) && /DS\.parkedCard\(\$\('cp-pk'\), m,/.test(js) && /DS\.peekStrip\(strip, m,/.test(js), 'the card, its words and the peek strip are the shared CrundiDS builders (one look on every client)');
  ok(/host\.classList\.add\('ds-pk-host'\)/.test(js) && /\$\('cp-chat'\)\.classList\.add\('ds-pk-log'\)/.test(js) && page.includes('<div id="cp-pk" hidden></div>'), 'the body is the card\'s host and the chat its transcript at 45% (the design system\'s classes)');
  ok(/'\/api\/panes\/' \+ encodeURIComponent\(sid\) \+ '\/resume', \{ method: 'POST'.{0,80}body: JSON\.stringify\(\{ mode: mode \}\)/.test(js), 'Resume, Compact and resume and New session post /api/panes/<id>/resume with their mode');
  ok(/if \(id && id !== sid\) \{ location\.replace\('\/chat\/' \+ encodeURIComponent\(id\)/.test(js), 'a resume under another id opens that chat\'s page (D8); the same id comes back live in place');
  ok(/function afterExit\(none\) \{\s*if \(ownPark \|\| pk \|\| exitLoading\) return;/.test(js) && /if \(ev\.type === 'exit'\) \{[^}]*afterExit\(\); \}/.test(js) && /function parkChat\(\) \{\s*ownPark = true;/.test(js), 'a chat put away elsewhere (or parked for idleness) shows the card in place; while this page\'s own Put away is under way it waits for the server\'s answer');
  ok(/if \(t\.kind !== 'parked'\) \{ goLive\(sid\); return; \}/.test(js), 'resumed from another page: back to the live chat in place');
  ok(/var changes = init && init\.method && String\(init\.method\)\.toUpperCase\(\) !== 'GET';/.test(js) && /return pkResume\('resume'\)\.then/.test(js), 'peeking: anything that changes the chat resumes it first, then goes');
  ok(/'\/api\/panes\/' \+ encodeURIComponent\(sid\) \+ '\/discard'/.test(js), 'Close on a parked chat closes it for good');
  ok(!/setInterval|requestAnimationFrame/.test(js.slice(js.indexOf('// ─── A parked chat'), js.indexOf('// ─── Start ───'))), 'nothing in the parked view ticks (no timer, no animation frame)');
  // Round 2 (UAT findings).
  ok(/if \(view && !ownPark && !stopped && e\.data\.indexOf\('"parked"'\) >= 0\) \{[\s\S]{0,300}?lp\[j\]\.id === sid && lp\[j\]\.kind === 'parked'\) \{ afterExit\(\); return; \}/.test(js), 'F51: a chat the state stream lists as parked turns into the card in place, exit heard or not');
  ok(/if \(!t\) \{ closedForGood\(\); return; \}/.test(js) && /function closedForGood\(\) \{[\s\S]{0,400}?note\('Chat closed', 'This chat is no longer open on the server\.'/.test(js), 'F11: a parked chat closed for good elsewhere says "Chat closed"');
  ok(/var to = on \? document\.querySelector\('#cp-chat \.cc-composer textarea'\) : \$\('cp-pk'\)\.querySelector\('\[data-pk="peek"\]'\);/.test(js) && /focusVisible: !quiet/.test(js), 'F10/F35: Peek focuses the composer, Hide goes back to Peek; after a pointer, no ring');
  ok(/function pkSnap\(status\) \{[\s\S]{0,200}?model: g\.model \|\| ''/.test(js), 'F33: the peek composer\'s model pill is seeded from the parked row\'s gauge');
  ok(/mine\.view = window\.CrundiChat\.mount\(\$\('cp-chat'\), chatOpts\(\)\);/.test(js) && /mountLive\(keep\)/.test(js) && /view = existing \|\| window\.CrundiChat\.mount\(\$\('cp-chat'\), chatOpts\(\)\);/.test(js), 'F59: the peek view becomes the live chat, so the transcript stays during a send');
  ok(/if \(!changes\) return String\(path\)\.indexOf\('\/' \+ sid\) >= 0 \? Promise\.resolve\(new Response\('\{\}'\)\) : apiFetch\(path, init\);/.test(js), 'parked: the server\'s own lists (capabilities, models) are read for real, so the view that becomes live has them');
  ok(/wsSend: function \(obj\) \{ if \(!pk\) wsSend\(obj\); \}/.test(js) && /apiFetch: function \(path, init\) \{ return pk \? peekFetch\(path, init\) : apiFetch\(path, init\); \}/.test(js), 'F59: while parked the view reaches no socket, and its requests go through peekFetch');
  ok(/btn\.className = 'ds-btn ds-btn--primary';/.test(js) && !/#cp-note button\{/.test(page), 'F46: the note\'s button is the design system\'s primary button, no accent fill');
  ok(/if \(mk && !mk\.textContent && !mk\.firstChild\) mk\.hidden = true;/.test(js) && page.includes('#cp-mark[hidden]'), 'F46: no empty project tile beside a note');
}

// Phase 6 (redesign-6.md 3.11, O8): the widget frames' stylesheet, and the Open buttons that reach the workbench.
{
  const { WIDGETS_CSS } = await import('../src/design-system.js');
  const page = getChatPageHtml({ version: 'w', rootCss: ':root{--x:1}', chatCss: '.cc-root{--probe:1}', icons, tag: (f) => 'tag-' + f });
  const style = (/<style>([\s\S]*?)<\/style>/.exec(page) || [])[1] || '';
  ok(WIDGETS_CSS.length > 1000 && style.includes(WIDGETS_CSS), 'the page carries the widget frames\' stylesheet (WIDGETS_CSS)');
  ok(style.indexOf('.cc-root{--probe:1}') < style.indexOf(WIDGETS_CSS), 'after the chat\'s own stylesheet');
  ok(!getChatPageHtml({ version: 'w', rootCss: '', widgetsCss: '', tag: () => 't' }).includes('.wf-card'), 'and only that: without it, no frame classes');
  const pjs = readFileSync(join(root, 'app', 'vendor', 'crundi-chat-page.js'), 'utf8').replace(/\r\n/g, '\n');
  ok(/openTab: openWidget, openPane: openWidget,/.test(pjs) && /isMobile: isPhone,/.test(pjs), 'configure gives the widgets file openTab, openPane and the page\'s own isMobile');

  // What the functions do, run in a sandbox with the page's surroundings stubbed (UAT F23, F30).
  /** A function's source out of the page's script, by its braces. */
  const fnSource = (name) => {
    const at = pjs.indexOf('function ' + name + '(');
    if (at < 0) return '';
    let depth = 0, i = pjs.indexOf('{', at);
    for (; i < pjs.length; i++) { if (pjs[i] === '{') depth++; else if (pjs[i] === '}' && --depth === 0) break; }
    return pjs.slice(at, i + 1);
  };
  const runOpen = ({ bridgeSays = undefined, opened = 'tab', throws = false } = {}) => {
    const log = { open: [], main: [], bridge: [] };
    const tab = { opener: 'this page' };
    const ctx = {
      bridge: (op, path) => { log.bridge.push([op, path]); return bridgeSays; },
      openMain: (path) => log.main.push(path),
      window: { open: (...a) => { log.open.push(a); if (throws) throw new Error('blocked'); return opened === 'tab' ? tab : null; } },
      encodeURIComponent, String,
    };
    vm.createContext(ctx);
    vm.runInContext(fnSource('openWidget') + '; openWidget("shop-board");', ctx);
    return { log, tab };
  };
  {
    const { log, tab } = runOpen();
    ok(log.open.length === 1 && log.open[0][0] === '/?widget=shop-board' && log.open[0][1] === '_blank' && !String(log.open[0][2] || '').includes('noopener'),
      'F23: a browser opens the workbench at the widget in a new tab, without the noopener feature (with it window.open is always null)', JSON.stringify(log.open));
    ok(log.main.length === 0, 'F23: and this page stays where it is', JSON.stringify(log.main));
    ok(tab.opener === null, 'F23: the new tab is cut from this one (opener null)');
  }
  {
    const { log } = runOpen({ opened: null });
    ok(log.main.length === 1 && log.main[0] === '/?widget=shop-board', 'a refused tab (window.open null): this page goes to the widget instead');
    const t = runOpen({ throws: true });
    ok(t.log.main.length === 1, 'a window.open that throws: the same');
    const b = runOpen({ bridgeSays: true });
    ok(b.log.bridge[0][0] === 'openMain' && b.log.bridge[0][1] === '/?widget=shop-board' && b.log.open.length === 0 && b.log.main.length === 0, 'in the phone app\'s bubble the app opens it, and nothing else does');
  }
  {
    // The widgets file's isMobile is the workbench's isPhone (640): anchored menus and the side dock above it (F3, F26).
    const run = (matches) => { const ctx = { phoneMq: { matches }, window: { innerWidth: 1280 } }; vm.createContext(ctx); return vm.runInContext(fnSource('isPhone') + '; isPhone();', ctx); };
    ok(run(true) === true && run(false) === false, 'F26: isMobile follows the page\'s width (640), not always a phone');
    ok(/#cp-body\.wf-docked--side\{flex-direction:row\}/.test(page), 'F3: 900 or wider the dock is the column beside the messages (the page\'s #cp-body yields to wf-docked--side)');
    {
      const at = pjs.indexOf('liveChats: function () {');
      const live = at < 0 ? null : vm.runInNewContext('(' + pjs.slice(at + 'liveChats: '.length, pjs.indexOf('},', at) + 1) + ')', { pk: null, sid: 'c1' });
      ok(!!live && JSON.stringify(live()) === '["c1"]' && JSON.stringify(vm.runInNewContext('(' + pjs.slice(at + 'liveChats: '.length, pjs.indexOf('},', at) + 1) + ')()', { pk: { row: {} }, sid: 'c1' })) === '[]',
        'a parked chat docks nothing (liveChats empty while the card is up), as a parked pane on the workbench');
      ok(/pkDraw\(\);\s*\/\/[^\n]*\n\s*dock\(\);/.test(fnSource('showParked')), 'and parking takes the dock away at once');
    }
    ok(/html,body\{margin:0;height:100%;background:var\(--bg0, #0e0f11\)/.test(page) && page.includes('<meta name="theme-color" content="#0e0f11">'), 'F2: the page is the chat\'s --bg0, so the dock band above the messages matches them');
  }
}

const check = readFileSync(join(root, 'scripts', 'check-syntax.mjs'), 'utf8').replace(/\r\n/g, '\n');
ok(check.includes("'crundi-chat-page.js'"), 'the page\'s script is in the syntax check');

// ─── A factory's cards on the page (docs/build/redesign-7a.md 3.9) ───
{
  const html = getChatPageHtml({ version: '1', rootCss: '', tag: () => '1' });
  const cards = html.indexOf('/vendor/crundi-factory-cards.js'), page = html.indexOf('/vendor/crundi-chat-page.js');
  ok(cards > 0 && cards < page, 'factory cards: the cards\' script loads before the page\'s, so the page finds CrundiFactoryCards');
  ok(!html.includes('id="cp-fcards"'), 'factory cards: no host of their own above the chat (they go in the chat\'s band, between the transcript and the wait line)');
  const DS = await import('../src/design-system.js');
  // factory.css builds on the stylesheet's ds- classes, so it comes with the stylesheet (dsCss), as the server always gives it.
  const styled = getChatPageHtml({ version: '1', rootCss: '', dsCss: DS.DS_CSS || '', tag: () => '1' });
  ok(typeof DS.FACTORY_CSS !== 'string' || (styled.includes(DS.FACTORY_CSS.slice(0, 200)) && !html.includes(DS.FACTORY_CSS.slice(0, 200))), 'factory cards: the page carries FACTORY_CSS with the stylesheet (when the tree has it), and not without it');
  ok(typeof DS.FACTORY_CSS !== 'string' || (!DS.FACTORY_CSS.includes('.shl-') && !/outline:\s*(0|none)\b/.test(DS.FACTORY_CSS) && !/min-width: ?641px/.test(DS.FACTORY_CSS)), 'factory cards: FACTORY_CSS uses no shell (shl-) selectors, removes no focus ring and has no min-width 641px query');
  const js = readFileSync(join(root, 'app', 'vendor', 'crundi-chat-page.js'), 'utf8').replace(/\r\n/g, '\n');
  const host = js.slice(js.indexOf('// ─── A factory\'s cards'), js.indexOf('// ─── What the server can do ───'));
  ok(host.length > 500 && /window\.CrundiFactoryCards\.render\(host, waiting \|\| \[\], \{ onAnswer: answerFactory/.test(host), 'factory cards: drawn by CrundiFactoryCards.render(el, waiting, { onAnswer })');
  ok(/action: 'permission', runId: id, id: item\.id, allow: !!ans\.allow, scope:/.test(host) && /action: 'ask', id: id, tokenId: item\.tokenId \}/.test(host) && /ab\.replyId = ans\.replyId/.test(host) && /ab\.skip = true/.test(host) && /ab\.other = ans\.other/.test(host), 'factory cards: a permission and an Ask me are answered from the page');
  ok(/can\('factory-run-view'\)/.test(host) && /can\('factory-person-permission'\)/.test(host) && /This server does not support it/.test(host), 'factory cards: an older server keeps the band alone, and a missing action says the server does not support it');
  ok(!/setInterval|setTimeout|requestAnimationFrame/.test(host), 'factory cards: asked again on a change, never on a timer (nothing redraws an idle page)');
  ok(/w\.kind === 'factory'/.test(js), 'factory cards: the waiting line of kind factory leads to the card');
  ok(/band: factoryBand/.test(js) && /function factoryBand\(el\)/.test(js), 'factory cards: the page hands the chat opts.band, so the cards sit between the transcript and the wait line as on the docked chat');
  const chatCss = readFileSync(join(root, 'src', 'design-system', 'chat-composer.css'), 'utf8');
  ok(/\.cc-root>\.cc-above:has\(>\.cc-band:not\(\[hidden\]\)\)\{min-height:0;max-height:65%\}/.test(chatCss) && /\.cc-root>\.cc-above>\.cc-band\{[^}]*max-height:none;overflow-y:auto;/.test(chatCss) && /\.cc-band\[hidden\]\{display:none\}/.test(chatCss), 'F183: many cards scroll in the band before they take the page: the cap is on the column over the composer, for this page and the docked chat alike');
  ok(/\.filter\(function \(w\) \{ return !\(w && w\.own\); \}\)/.test(host), 'factory cards: the Director\'s own request (own: true) is its chat\'s own prompt, not drawn again as a card');
  ok(/addEventListener\('factoryRun'/.test(js), 'factory cards: a change to the run asks for the cards again (the factoryRun event), so a card answered elsewhere goes');
  ok(/scrollToEntry\(fcRun\.resultEntry\)/.test(host) && /moveToServer/.test(host) && /This server does not support answering it here/.test(host) && /moveAsked !== mk/.test(host), 'factory cards: Open, Move (asked on the card: a second press, no dialog) and an older server read as on the bench');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
