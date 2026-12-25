#!/usr/bin/env node
// The tabs' stylesheets of phase 7c (docs/build/redesign-7c.md): each has only its own prefix (and ds-), reads no old
// alias, has no colour of its own and nothing that moves by itself.
import { readFileSync } from 'node:fs';
import { TAB_CSS_FILES, TABS_CSS } from '../src/design-system.js';
import { getWebappHtml } from '../src/webapp-html.js';

let failed = 0;
const ok = (cond, name, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || !extra ? '' : ': ' + extra)); if (!cond) failed++; };
const OLD = /var\(\s*--(bg-primary|bg-secondary|bg-tertiary|bg-card|bg-hover|border|border-subtle|text-primary|text-secondary|text-muted|accent-hover|accent-dim|accent-deep|accent-grad|surface-hi|ring|glow|green|yellow|red|green-dim|yellow-dim|red-dim|sky|radius|radius-sm|shadow(-(?!float\b|cru\b)[a-z]+)?)\s*[,)]/g;

for (const { name, prefix } of TAB_CSS_FILES) {
  const css = readFileSync(new URL('../src/design-system/' + name + '.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const own = new RegExp('^\\.(' + prefix + '-|ds(?![A-Za-z0-9_-])|ds-)');
  // Rule preludes: what stands before each "{", less the at-rules. Commas inside :is() and :not() do not split.
  const bad = [];
  for (const m of css.matchAll(/([^{}]+)\{/g)) {
    const pre = m[1].split(';').pop().trim();
    if (!pre || pre.startsWith('@')) continue;
    let depth = 0, cur = ''; const sels = [];
    for (const ch of pre) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { sels.push(cur.trim()); cur = ''; } else cur += ch; }
    sels.push(cur.trim());
    for (const s of sels) if (!own.test(s)) bad.push(s);
  }
  ok(!bad.length, name + '.css: every selector starts .' + prefix + '- or .ds-', bad.slice(0, 5).join(' | '));
  const old = [...css.matchAll(OLD)].map((x) => x[0]);
  ok(!old.length, name + '.css reads no old alias', [...new Set(old)].join(' '));
  ok(!/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])/i.test(css) && !/\brgba?\(/i.test(css), name + '.css has no colour of its own');
  ok(!/@keyframes|animation(-name)?\s*:(?!\s*none)/.test(css), name + '.css has no animation of its own');
}
ok(getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n').includes(TABS_CSS), 'the main page carries them all');
process.exit(failed ? 1 : 0);
