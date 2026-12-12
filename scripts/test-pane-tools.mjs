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
const head = layer('.term-head.tools-open');
const floats = { '.term-select-toggle': layer('.term-select-toggle'), '.term-scroll-bottom': layer('.term-scroll-bottom'), '.term-select-overlay': layer('.term-select-overlay') };
ok(head != null && Object.values(floats).every((v) => v != null), 'the layers are there to be read', JSON.stringify({ head, floats }));
ok(Object.values(floats).every((v) => head > v), 'a pane header with its menu open is above the terminal\'s Select, scroll-to-bottom and selection layer', JSON.stringify({ head, floats }));
ok(/\.term-head\.tools-open \{ position: relative; z-index: \d+; \}/.test(html), 'the header is positioned while its menu is open (a layer needs that)');
// The menu itself hangs from the header, so it is in the header's layer.
ok(/\.term-head-tools \{\s*display: none; position: absolute; top: calc\(100% \+ 2px\); right: 4px; z-index: 30;/.test(html), 'the folded tools hang below the header, inside its layer');

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll pane-tools checks passed.');
process.exit(failed ? 1 : 0);
