#!/usr/bin/env node
/**
 * test-chat-composer-fit.mjs: the composer as phase 3's first UAT round left it (Region C of
 * app/vendor/claude-chat.js, src/design-system/chat-composer.css, the composer folds in ds.css).
 *
 * Covers: the folds written as C - 19 (a container query sees the composer's content box, F1, F46); a scheduled
 * message being edited never goes twice and its text goes in the field on its own (F33); the scheduled rows' words
 * in Geist and figures in mono (F17); the recorder's words after the bars (F18); one icon a field and a 24-hour
 * time (F19); the upload's progress row gone with the alert (F20); Fable without chat-models (F45); the 4 px grid
 * (F53); a sheet's title and description grouped (F23); Effort and Send later in Android's words (F4); the composer
 * in the column of 820 in any panel (F26).
 *
 * Run: node scripts/test-chat-composer-fit.mjs
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

const chat = read('app/vendor/claude-chat.js');
const C = chat.slice(chat.indexOf('// ═══ Region C'), chat.indexOf('// ═══ Region A'));
const css = read('src/design-system/chat-composer.css');
const ds = read('src/design-system/ds.css');

// F1, F46: the folds.
ok(/@container cc-bar \(max-width: 569px\) \{ \.ds-composer__bar > \.ds-keys-tg/.test(ds) && /@container cc-bar \(max-width: 483px\) \{ \.ds-composer__bar > \.ds-ctx/.test(ds),
  'ds.css: the send-key toggle under a composer of 588, the meter under 502 (569, 483)');
ok(/@container cc-bar \(max-width:348px\)\{\.cc-mv\{display:none\}\}/.test(css) && /@container cc-bar \(max-width:326px\)\{\.cc-mode \.cc-pill-l/.test(css)
  && /@container cc-bar \(max-width:299px\)\{\.cc-model>\.ds-pill__chev/.test(css), 'the model family under 367, the pill\'s icon alone under 345, the chevron under 318 (348, 326, 299)');
ok(/@container cc-bar \(max-width:483px\)\{\.cc-pill-l\{display:none\}\.cc-pill-s\{display:inline\}\}/.test(css) && !/\.cc-narrow \.cc-pill/.test(css),
  'the permission pill\'s short label folds with the meter, by the composer, not by .cc-narrow');

// F33: an edited scheduled message.
ok(/function editScheduled\(it\) \{[\s\S]{0,300}input\.value = it\.text;/.test(C) && !/cur \+ '\\n' \+ it\.text/.test(C), 'Edit puts its text in the field on its own');
ok(/if \(schedEditing\) endSchedEdit\('sent'\);/.test(C) && /if \(how === 'sent' && was\.id\) cancelScheduled\(was, true\);/.test(C), 'a plain Send sends it now and cancels the old copy');
ok(/if \(schedEditing && !input\.value\.trim\(\)\) endSchedEdit\('emptied'\)/.test(C) && /if \(schedEditing === old\) endSchedEdit\('scheduled'\);/.test(C),
  'the edit ends when it is scheduled or the field is emptied (the old copy then stays)');
ok(/function openLater\(trigger, editing\) \{\n\s*if \(editing\) schedEditing = editing;/.test(C) && /desc: schedEditing \? 'It replaces the scheduled message you are editing'/.test(C),
  'while it lasts, Send later says it replaces the message being edited: never unannounced');

// F17: words in Geist, figures in mono.
ok(/function whenHtml\(it\)[\s\S]{0,200}'<span class="ds-mono">' \+ t \+ '<\/span>'/.test(C) && /\.cc-srow__when'\)\.innerHTML = whenHtml\(it\)/.test(C)
  && /\.ds-row__time'\)\.innerHTML = whenHtml\(it\)/.test(C) && /\.cc-slist__time\{font-family:var\(--sans\)\}/.test(css), 'scheduled rows and the list: the time mono, the words Geist');

// F18, F19, F20.
ok(/\.cc-recbox \.ds-rec__words\{flex:0 1 auto\}/.test(css) && /\.cc-recbox \.cc-rec__x\{margin-left:auto\}/.test(css), 'the recorder\'s words follow the bars, cut from their start');
ok(/\.cc-pick__d::-webkit-calendar-picker-indicator\{display:none\}/.test(css) && /showPicker\(\)/.test(C) && /cc-pick__t" type="text" inputmode="numeric"/.test(C) && /HH:MM, 24-hour/.test(C), 'Pick a date and time: one icon a field, a 24-hour time');
ok(/var fail = function \(err\) \{ uploadGone\(id\); showAlert/.test(C), 'a failed upload\'s progress row goes when the alert comes');

// F45, F47 (the web's half), F53, F23, F4, F26, F11.
{
  // Without chat-models (an older server): the list is aliases, the chat reports its full id; the current model is
  // matched by family, so it is ticked, Fable included (F45). Fable always heads the list (owner's try, 12).
  const pick = (name) => { const m = C.match(new RegExp('\\n    function ' + name + '\\([^)]*\\) \\{[^]*?\\n    \\}')); if (!m) throw new Error(name + ' not in Region C'); return m[0]; };
  const oldList = /var OLD_MODELS = [^\n]*/.exec(C)[0];
  const make = new Function('cs', `var models = null; ${oldList}
    ${pick('modelList')}
    ${pick('currentModel')}
    ${pick('familyOf')}
    ${pick('fableFirst')}
    return { modelList, currentModel };`);
  const on = (model, modelId) => make({ model, modelId });
  const fable = on('', 'claude-fable-5-2');
  ok(fable.modelList().map((m) => m.id).join() === 'fable,opus,sonnet,haiku', 'without chat-models, Fable is listed (first) when the chat is on it');
  ok((fable.currentModel() || {}).id === 'fable', 'and a Fable chat ticks Fable (claude-fable-5-2 matched by family)');
  ok((on('', 'claude-opus-5-5').currentModel() || {}).id === 'opus' && (on('', 'claude-haiku-4-5-20251001').currentModel() || {}).id === 'haiku'
    && (on('sonnet', 'claude-sonnet-5-5').currentModel() || {}).id === 'sonnet', 'Opus, Haiku and Sonnet chats tick theirs too');
  const fromServer = new Function('cs', 'models', `${pick('modelList')}
    ${pick('fableFirst')}
    return modelList;`)({ modelId: 'claude-opus-5-5' }, [{ id: 'opus', full: 'claude-opus-5-5' }, { id: 'fable', full: 'claude-fable-5-2' }, { id: 'sonnet' }]);
  ok(fromServer().map((m) => m.id).join() === 'fable,opus,sonnet', 'a server list in Claude Code\'s order (an older server) is shown Fable first, on an Opus chat too');
  ok(on('', 'claude-opus-5-5').modelList().length === 3 && on('', '').currentModel() === null, 'no Fable row otherwise, and nothing ticked when the chat names no model');
}
{
  // Owner's try 2: each mode row leads with its mode's icon (the pill's), its tick on the trailing edge; the default row has an icon too.
  const mm = C.slice(C.indexOf('function modeMenu'), C.indexOf('function modeMenu') + 1600);
  ok(/title: m\.name, lead: m\.icon,/.test(mm) && /'Use as default for new chats', lead: 'star',/.test(mm) && /tick: true, tickEnd: true,/.test(mm), 'mode rows: their icons, the default row a star (pin is a pinned pane), the tick at the end');
  const ci = C.slice(C.indexOf('function choiceItem'), C.indexOf('function choiceItem') + 3000);
  ok(/spec\.tick && !it\.more && \(!it\.lead \|\| spec\.tickEnd\) \? 'menuitemradio'/.test(ci) && /: spec\.tick && !spec\.tickEnd \?/.test(ci)
    && /if \(spec\.tickEnd && role !== 'menuitem' && !it\.sw\) right \+= ic\('check', phone \? 'ds-sheet__tick' : 'ds-mi__tick'\);/.test(ci), 'choiceItem: with tickEnd a row is still a radio, and its tick comes last (menu and sheet)');
  // Owner's try 3, 4b, 6, 11: the band above the composer has the composer's side margins and no fill; the suggestion
  // is a --bg2 chip with a hairline (no dashed border) inside them; the wait line's ring sits on the text's edge.
  const logCss = read('src/design-system/chat-log.css');
  ok(/\.cc-root>\.cc-above\{padding:0 var\(--s-2\);background:none\}/.test(logCss), 'the band: the composer\'s side margins, no fill');
  ok(/\.cc-sug\{[^}]*max-width:100%;[^}]*border:1px solid var\(--line\);[^}]*background:var\(--bg2\)/.test(logCss) && !/dashed/.test(logCss.slice(logCss.indexOf('.cc-sug{'), logCss.indexOf('.cc-sug-x'))), 'the suggestion: a --bg2 chip with a hairline, never dashed');
  ok(/\.cc-wait\{padding:0 var\(--s-2\)\}/.test(logCss), 'the wait line inside the margins');
  // Owner's try 7: no rail and no indent on tool rows.
  ok(!/data-kind="tool"\]\{margin-left/.test(logCss) && !/\.cc-entry\[data-kind="tool"\]\{[^}]*border-left/.test(logCss) && /\.cc-trow\{[^}]*margin:0 calc\(var\(--s-2\) \* -1\);padding:0 var\(--s-2\);/.test(logCss), 'tool rows: no rail, the chevron on the text\'s edge');
}
{
  // F114/F121: the ticked row of a phone sheet is on --bg3, as the desktop menu's and Android's; a switch row is not.
  // F124: the rule lives on the design-system piece (ds.css), so every ds-sheet and the style page match.
  const dsCss = read('src/design-system/ds.css');
  ok(/\.ds-sheet__row\[aria-checked="true"\]:not\(\[role="switch"\]\):not\(\.ds-sheet__row--switch\) \{ background: var\(--bg3\); \}/.test(dsCss)
    && /\(it\.sw \? ' ds-sheet__row--switch' : ''\)/.test(C)
    && !/\.cc-choices \.ds-sheet__row\[aria-checked/.test(css)
    && /it\.sw \? 'menuitemcheckbox'/.test(C), 'phone sheets: the ticked row on --bg3 (ds.css), switch rows left out');
  // F116: the model menu's closing line in Android's words (ModelWords.cost), the effort half when it is not per turn.
  const mm = C.slice(C.indexOf('function modelMenu'), C.indexOf('function capMissing'));
  ok(/if \(t\) \{/.test(mm) && mm.includes("note: 'Changing the model re-reads the whole conversation once (<span class=\"ds-mono\">' + esc(tokText(t)) + '</span> tokens)'")
    && mm.includes("+ (cs.perTurnEffort === false ? '. Changing the effort re-reads it too' : '')"), 'model menu closing line: Android\'s words, the effort sentence when the effort is not per turn, nothing without a conversation');
}
ok(/'ok' in err \|\| 'error' in err\)\) return \{ status: Number\(err\.status\) \|\| 0, message: String\(err\.error \|\| err\.message \|\| ''\), answered: true \}/.test(C), 'an upload the server answered is marked answered (no "cannot be reached")');
ok(/\.cc-queue-body\{margin-top:var\(--s-1\);/.test(css) && /\.cc-queue-hint\{margin-top:var\(--s-1\);/.test(css), 'the queue\'s body and hint on the 4 px grid');
ok(/\.cc-choices>\.ds-sheet__title\.cc-ch__tt\{padding-bottom:0\}/.test(css) && /\.cc-choices>\.ds-sheet__title\+\.ds-sheet__info\{padding-top:0\}/.test(css), 'a sheet\'s title and description are one group');
ok(/desc: 'Now: ' \+ nowLine\(\) \+ \(working\(\) \? '\. From the next turn' : ''\)/.test(C) && /return choice && choice\.phone \? \[\] :/.test(C), 'Effort: Android\'s description, no back row on the phone');
ok(/title: 'Send later', desc: schedEditing \? 'It replaces the scheduled message you are editing' : ''/.test(C), 'Send later: no description but while editing, in Android\'s words');
ok(/^\.cc-root>\.cc-above,\.cc-root>\.cc-composer\{box-sizing:border-box;width:100%;max-width:calc\(820px \+ var\(--s-2\) \* 2\);margin-left:auto;margin-right:auto\}/m.test(css), 'the composer and what waits above it in the column of 820, in any panel');
ok(/items\.push\(\{ title: sizeText\(n\), mono: true,/.test(C), 'auto-compact sizes are figures: mono');

console.log(failed ? `\n${failed} check(s) failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
