#!/usr/bin/env node
/**
 * test-pane-tools.mjs — a pane's folded tools open above what the pane's
 * body floats over its content.
 *
 * At phone width a pane's secondary buttons (text size A- / reset / A+, pin,
 * split) fold into a menu that hangs below the header, over the body. A
 * terminal's body has buttons of its own floating at its top right ("Select")
 * and bottom ("scroll to bottom"). The header was lifted to z-index 6 while
 * its menu was open and those sit at 11, so "Select" was drawn on top of the
 * menu's "A+" and took its taps (seen at 390 wide).
 *
 * The layers are plain numbers in the page's CSS; this holds them in order.
 * How it looks is checked in a browser (screenshots at 390x844 and 412x915).
 *
 * Run: node scripts/test-pane-tools.mjs
 */
import { readFileSync } from 'node:fs';

let failed = 0;
const ok = (c, name, detail = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${name}${c || detail === '' ? '' : '\n      ' + String(detail).slice(0, 400)}`); if (!c) failed++; };
const html = readFileSync(new URL('../src/webapp-html.js', import.meta.url), 'utf8');
/** The z-index in the first rule whose selector is exactly `sel`. */
const layer = (sel) => {
  const at = html.indexOf(`    ${sel} {`);
  if (at < 0) return null;
  const m = /z-index:\s*(\d+)/.exec(html.slice(at, html.indexOf('}', at)));
  return m ? Number(m[1]) : null;
};
// Phase 2 (docs/build/redesign-2.md 3.6): a header's folded tools are no longer a box hanging from the header.
// Its "…" opens the shared menu (desktop) or the panel's sheet (phone), floating layers of the design system
// (ds.css: the scrim, the sheet and the menu, at the top of the page's stack). So the order to hold is: the
// menu and the sheet above everything the pane's body floats over its content.
const ds = readFileSync(new URL('../src/design-system/ds.css', import.meta.url), 'utf8');
const dsLayer = (sel) => { const m = new RegExp('\\n' + sel.replace(/[.]/g, '\\.') + ' \\{[^}]*?z-index:\\s*(\\d+)').exec(ds); return m ? Number(m[1]) : null; };
const menu = dsLayer('.ds-menu'), sheet = dsLayer('.ds-sheet');
const floats = { '.term-select-toggle': layer('.term-select-toggle'), '.term-scroll-bottom': layer('.term-scroll-bottom'), '.term-select-overlay': layer('.term-select-overlay') };
ok(menu != null && sheet != null && Object.values(floats).every((v) => v != null), 'the layers are there to be read', JSON.stringify({ menu, sheet, floats }));
ok(Object.values(floats).every((v) => menu > v && sheet > v), 'a header\'s "…" menu and the panel\'s sheet are above the terminal\'s Select, scroll-to-bottom and selection layer', JSON.stringify({ menu, sheet, floats }));
ok(/data-action="ph-more"/.test(html) && /case 'ph-more': e\.stopPropagation\(\); shlPanelMore\(actionEl\); break;/.test(html) && /CrundiDS\.openMenu\(trigger, el/.test(html) && /CrundiDS\.openSheet\(el\)/.test(html), 'the "…" opens the shared menu or sheet (shlPanelMore), not a box inside the header');
ok(!/\.term-head-tools|\.term-head\.tools-open/.test(html), 'and the old box and its lifted header are gone');

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll pane-tools checks passed.');
process.exit(failed ? 1 : 0);
