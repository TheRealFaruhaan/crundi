#!/usr/bin/env node
/**
 * "Widget" for a widget, "panel" for a workbench panel only (phase 6,
 * docs/build/redesign-6.md 3.14, R1 to R6).
 *
 * Every file the rename touched is read, and every place it says "panel" must
 * be one of the workbench's own uses listed below for that file (by text).
 * A new "panel" for a widget fails here, with the file and the line.
 *
 * `lines`: every line counts, comments too (the server's files, the guide,
 * the skill). `strings`: only quoted text counts (files where code names such
 * as PanelFrame stay, D15; a comment line there is not text). `pending`: a
 * part of a run that has not landed yet; its file is skipped, loudly, until
 * it has.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (cond, name, detail = '') => {
  if (cond) console.log(`PASS  ${name}`);
  else { failed++; console.log(`FAIL  ${name}${detail ? '\n      ' + detail : ''}`); }
};

// Anywhere: the design token, and Cru's tool for the workbench's panels.
const EVERYWHERE = [/--r-panel/, /list_panels/];

// The workbench's own panel words (3.14 "Left as they are") and the code names built on "panel" (class names, ids,
// a pane key's "panel:" prefix): allowed in every `strings` file that has `workbench: true`. Shared by many files and
// changed by none of this run's rename, so they are not part of the per-file "still there" check below.
const WORKBENCH = [
  /Jump to a panel, card or chat/i, /Open(-| )panels/i, /Drop a panel here/, /New panel/, /Close panel/, /Add a panel/,
  /how the panels are grouped/, /Give every panel the same room/, /Dock as a side panel/, /Team panel/,
  /[\w#.-]*-panel\b[\w-]*/, /\bpanel-[\w-]+/, /['"]panel:?['"]/,
];

const FILES = [
  { file: 'src/mcp-tools.js', mode: 'lines', allow: [/a Workbench terminal panel/, /leaves a terminal panel open/] },
  { file: 'src/system-prompt.js', mode: 'lines', allow: [] },
  { file: 'src/workers-chats.js', mode: 'lines', allow: [] },
  { file: 'src/voice/tools.js', mode: 'lines', allow: [/The workbench panels: the chats/] },
  { file: 'src/voice/ui-nav.js', mode: 'lines', allow: [/data-tab \/ data-panel/] },
  { file: 'src/widget-render.js', mode: 'lines', allow: [] },
  { file: 'src/widget-api.js', mode: 'lines', allow: [] },
  { file: 'src/widget-doc.js', mode: 'lines', allow: [/the panel, the chat, the sheet and the tab/, /\['panel', 'Workbench'\]/] },
  { file: 'src/widget-store.js', mode: 'lines', allow: [/"panel" is a tab or a/] },
  { file: 'src/widget-runtime/runtime.js', mode: 'lines', allow: [] },
  { file: 'src/widget-runtime/GUIDE.md', mode: 'lines', allow: [/in a chat panel 900 or wider/, /A workbench panel, kind "Widget"/, /close \(the panel header\)/] },
  { file: 'skills/crundi-widgets/SKILL.md', mode: 'lines', allow: [/"widget", "dashboard", "panel", "show me live"/] },
  { file: 'app/vendor/crundi-chat-page.js', mode: 'lines', allow: [/chat panel header pattern/, /words of the panel header/] },
  { file: 'src/widget-runtime/kit.css', mode: 'lines', allow: [/panel on --bg1/] },
  // The web's widget screens and Android's: code names keep "Panel" (D15), so only their quoted text counts.
  { file: 'app/vendor/crundi-widgets.js', mode: 'strings', allow: [] },
  // The phone's stored key for which widget each pane shows (stored keys stay, R6).
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/panels/Panels.kt', mode: 'strings', allow: [/crundi-panel-panes/] },
  // The host page's made-up origin, never shown.
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/panels/PanelFrame.kt', mode: 'strings', allow: [/panel\.crundi\.invalid/] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/panels/PanelsModel.kt', mode: 'strings', allow: [] },
  // The rest of 3.14's files (UAT F29). The web page: the tab, the + menu, the empty leaf, the phone Workbench sheet,
  // "Widgets did not load", the strip's fallback; what stays is the workbench's (a non-widget pane's fallback "Panel",
  // the jump list's "Panels" group).
  { file: 'src/webapp-html.js', mode: 'strings', workbench: true, allow: [/'Widget' : 'Panel'/, /\|\| 'Panel'/, /group: 'Panels'/, /group === 'Panels'/] },
  // /dev/style: its prose is about workbench panels; a widget there is a widget.
  { file: 'src/style-page.js', mode: 'strings', workbench: true, allow: [
    /Panels, the rail, docked side panels/, /focused panel/, /on a panel/, /in a panel under 520/i, /Panel folds/, /A panel under 520/,
    /in the panel\\'s sheet/, /chat panel\\'s header/, /the panel\\'s sheet has/, /A terminal panel/, /by the panel\\'s width/,
    /never the panel cell/, /numbers are panel widths/, /group: 'Panels'/, /docked as a side panel/, /in a panel\\'s body/, /than the panel \(/, /at a panel width/, /shows the panel\\'s, --bg1 in a framed panel/,
    /navIt\('panel', 'Workbench'/, /Panel frame and header/, /every panel kind/, /every tool but "…" and Close is in the panel\\'s sheet/, /per-panel buttons/,
    /folds by the panel\\'s width/, /the panel\\'s menu/, /chip per open panel/, /its panel is alone/, /its panel\\'s "…"/, /that panel/,
    /a working panel\\'s timer/, /in a panel header/, /fading to the panel/, /A widget in the workbench is a panel like any other/,
    /about a panel/, /The panel behind the sheet/, /the panel\\'s sheet/, /label: 'Panel'/,
    // Phase 7a: the Factory bench panel's view switch and the run's side panel (a workbench panel, never a widget).
    /Factory panel view/, /in the side panel\)/, /Note \(the side panel\\'s\)/,
  ] },
  { file: 'src/chat-page.js', mode: 'strings', workbench: true, allow: [] },
  // What's new (phase 2's tour): every pane's header, the phone's panels, the jump list, the chat panel step.
  { file: 'app/vendor/whatsnew/1.21.11-dev.1/steps.json', mode: 'strings', workbench: true, allow: [/A panel in a window of its own/, /drag a panel\x27s header out of the window/, /every panel\x27s header/, /the panels sit one at a time/, /jump to a panel, card or chat/, /A calmer chat panel/, /the panel header, the tabs on a phone/] },
  // Android's shell and workbench: "panels" is the Widgets area's stored id (R6); the rest is the workbench's.
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/shell/Area.kt', mode: 'strings', workbench: true, allow: [/Panels\("panels"/] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/shell/Shell.kt', mode: 'strings', workbench: true, allow: [] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/shell/ShellData.kt', mode: 'strings', workbench: true, allow: [] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/workbench/WorkbenchController.kt', mode: 'strings', workbench: true, allow: [] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/workbench/Panes.kt', mode: 'strings', workbench: true, allow: [] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/workbench/PaneFrame.kt', mode: 'strings', workbench: true, allow: [] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/chats/ChatLog.kt', mode: 'strings', workbench: true, allow: [] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/panels/WidgetFrames.kt', mode: 'strings', workbench: true, allow: [] },
  { file: 'android/app/src/main/java/mv/obitech/crundi/ui/panels/WidgetMeta.kt', mode: 'strings', workbench: true, allow: [] },
];

/** The quoted strings of a line ('…', "…", `…`, “…”), roughly: enough to tell text from code names. */
function quoted(line) {
  return line.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|“[^”]*”/g) || [];
}

/** The lines of a file that call a widget a panel, as "line: text". */
function badLines(f, lines) {
  const bad = [];
  const allowed = [...EVERYWHERE, ...(f.workbench ? WORKBENCH : []), ...f.allow];
  const strip = (t) => { for (const a of allowed) t = t.replace(new RegExp(a.source, 'g' + (a.flags.includes('i') ? 'i' : '')), ''); return t; };
  lines.forEach((line, i) => {
    // In strings mode a comment line (//, /*, or a block comment's *) names code, not text a person reads. The
    // allowed uses come out of the line first (so an allow can name its context, 'Widget' : 'Panel'), then its
    // quoted text is what counts; in lines mode the whole line counts.
    const comment = /^\s*(\/\/|\/\*|\*)/.test(line);
    if (f.mode === 'strings' && comment) return;
    const rest = strip(line);
    const parts = f.mode === 'strings' ? quoted(rest) : [rest];
    for (const p of parts) if (/panel/i.test(p)) bad.push(`${i + 1}: ${p.trim().slice(0, 140)}`);
  });
  return bad;
}

for (const f of FILES) {
  const abs = join(root, f.file);
  if (f.pending) { console.log(`SKIP  ${f.file}: waits for ${f.pending}. NOT checked yet.`); continue; }
  if (!existsSync(abs)) { ok(false, `${f.file} exists`); continue; }
  const lines = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const bad = badLines(f, lines);
  ok(bad.length === 0, `${f.file}: no widget called a panel`, bad.slice(0, 6).join('\n      '));
  // An allowed use that is gone should leave the list, so the list stays true.
  const text = lines.join('\n');
  const stale = f.allow.filter((a) => !a.test(text));
  ok(stale.length === 0, `${f.file}: every allowed "panel" is still there (the list is current)`, stale.map(String).join(', '));
}

// The check bites: the widget strings 3.14 renamed fail where they would come back, the workbench's own pass.
{
  const web = FILES.find((f) => f.file === 'src/webapp-html.js');
  const kt = FILES.find((f) => f.file.endsWith('Shell.kt'));
  for (const back of ["toast('Panels did not load. Reload the page.')", "label: 'Open a panel Claude built'", "title: 'Panels built by Claude'", "x ? 'Panel' : y"]) {
    ok(badLines(web, [back]).length === 1, `the check finds ${back}`);
  }
  ok(badLines(kt, ['Text("No panels in the top bar")']).length === 1, 'the check finds an Android widget string');
  ok(badLines(kt, ['// PanelFrame draws the panel']).length === 0 && badLines(kt, ['Text("Close panel")']).length === 0, 'comments and the workbench\'s "Close panel" pass');
}

// Cru: the tab is "widgets"; "panels" is not a tab and gets no alias (R4).
{
  const { UI_TABS, makeUiNavTools, createUiTarget, createAcks } = await import('../src/voice/ui-nav.js');
  ok(UI_TABS.includes('widgets') && !UI_TABS.includes('panels'), 'ui-nav: UI_TABS has widgets, not panels');
  const target = createUiTarget({ now: () => 1 });
  target.note({ page: 'p', deviceId: 'web', device: 'web' });
  const [tool] = makeUiNavTools({ target, acks: createAcks({ timeoutMs: 10 }), send: () => {}, projects: () => [] });
  const r = await tool.run({ tab: 'panels' });
  ok(r.ok === false && /No tab "panels"/.test(r.error), 'ui-nav: show_in_crundi with tab "panels" fails with No tab "panels"', JSON.stringify(r));
  ok(/Widgets tab/.test(tool.input_schema.properties.widget.description), 'ui-nav: a widget opens the Widgets tab');
}

// The MCP tools: widget_* say widget, and the tab is the Widgets tab.
{
  const src = readFileSync(join(root, 'src', 'mcp-tools.js'), 'utf8');
  ok(/full size in the Widgets tab/.test(src) && !/Panels tab/.test(src), 'mcp-tools: the tab is the Widgets tab');
}

console.log(failed ? `\n${failed} FAILED` : '\nWidget words: all passed.');
process.exit(failed ? 1 : 0);
