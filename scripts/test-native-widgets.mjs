/**
 * Native widgets, the web renderer (docs/build/redesign-6.md 4.2 to 4.16, 7.1): app/vendor/crundi-native-widgets.js
 * (window.CrundiNative), src/design-system/widget-native.css and the /dev/style section src/style-native-widgets.js.
 *
 *   1. The renderer's shared part is the server's reference (src/widget-native.js), function for function.
 *   2. Loaded on its own (no browser), it gives every case of formats.json, bind.json, layout.json and
 *      graph-layout.json (exactly) — the files Android is held to as well.
 *   3. The stylesheet: every selector .wv- (or .ds), no bare element, no keyframes, no :root, no important flag, no
 *      url(); it reads only the new token names and its own --wv- names; focus is the 2 px --accent outline; hover
 *      only under (hover: hover). Every wv- class the renderer uses is defined.
 *   4. In a headless browser (skipped, loudly, when the machine has none): every component sample, every state and
 *      the four examples mount with no fault and no console error at 1440 (desktop), 640 and 390 (a phone, touch);
 *      once drawn nothing animates (the live spinner aside) and nothing changes while idle; new data for one source
 *      touches only what reads it; a hostile value shows as text; width classes switch at 479/480 and 899/900 by the
 *      container, never the window; a table's CSV quotes; inputs save as 4.5 says (text on blur, Enter or 800 ms;
 *      a switch at once; a slider on release; a form once, refused with the error words and the first field focused).
 *      (when.json: how often a rule plays, over copies; file-rules.json: what a file field takes.)
 *   5. Android's copy of the fixtures, when the Android tree has one, is the same as these.
 *
 * NATIVE_SHOTS=<folder> also writes the pictures (every sample at 1440 and at 390) there.
 * Windows-safe: files read are normalised \r\n -> \n; HOME and USERPROFILE point at a temp folder.
 */
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-native-web-'));
const realHome = process.env.HOME;
const realUserProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');

const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
const readJson = (...p) => JSON.parse(read(...p));
const FX = ['scripts', 'fixtures', 'native-widgets'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok  ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail !== undefined && detail !== '' ? '\n       ' + String(detail).slice(0, 1200) : '')); }
}

const VENDOR = read('app', 'vendor', 'crundi-native-widgets.js');
const CSS = read('src', 'design-system', 'widget-native.css');
const REF = read('src', 'widget-native.js');

// ─── 1. The shared part ─────────────────────────────────────────────────
console.log('native widgets (web): the shared part');
{
  const a = VENDOR.indexOf('// ─── Shared with src/widget-native.js');
  const b = VENDOR.indexOf('// ─── End of the shared part');
  ok(a > 0 && b > a, 'the renderer marks its shared part');
  const mine = VENDOR.slice(a, b).split('\n').map((l) => (l.startsWith('  ') ? l.slice(2) : l)).join('\n');
  const start = mine.indexOf('/** Rounds half away from zero');
  const shared = mine.slice(start).trimEnd();
  const r0 = REF.indexOf('/** Rounds half away from zero');
  const r1 = REF.indexOf('// ─── Write actions');
  const ref = REF.slice(r0, r1).replace(/^export /gm, '').replace(/\n\/\/ ─── [^\n]*\n/g, '\n').trimEnd();
  const mineN = shared.replace(/\n\/\/ ─── [^\n]*\n/g, '\n').trimEnd();
  const names = (s) => [...s.matchAll(/^(?:async )?function ([A-Za-z0-9_]+)|^const ([A-Za-z0-9_]+) =/gm)].map((m) => m[1] || m[2]);
  ok(start > 0 && r0 > 0 && r1 > r0, 'both files have the reference part');
  ok(same(names(mineN), names(ref)), 'the same functions, in the same order (' + names(ref).length + ')', names(mineN).filter((n) => !names(ref).includes(n)).concat(names(ref).filter((n) => !names(mineN).includes(n))).join(', '));
  if (mineN !== ref) {
    const ml = mineN.split('\n'), rl = ref.split('\n');
    let i = 0; while (i < ml.length && ml[i] === rl[i]) i++;
    ok(false, 'the shared part is the reference, line for line', 'first difference at line ' + (i + 1) + ':\n  web: ' + ml[i] + '\n  ref: ' + rl[i]);
  } else ok(true, 'the shared part is the reference, line for line');
  const N = await import('../src/widget-native.js');
  ok(/const S = \{ widthClasses: \{ narrow: 0, medium: 480, wide: 900 \} \};/.test(VENDOR) && same(N.NATIVE_SCHEMA.widthClasses, { narrow: 0, medium: 480, wide: 900 }), 'its width classes are the schema\'s');
}

// ─── 2. The fixtures, in a bare context ─────────────────────────────────
console.log('native widgets (web): the fixtures');
let CN = null;
{
  const sandbox = {
    console, setTimeout, clearTimeout, Promise, Date, Math, JSON,
    document: { readyState: 'complete', querySelector: () => null, addEventListener() {}, head: null, createElement() { return {}; } },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  try { vm.runInContext(VENDOR, sandbox, { filename: 'crundi-native-widgets.js' }); CN = sandbox.CrundiNative; } catch (e) { ok(false, 'the renderer loads with no page', e.stack); }
  ok(!!CN && typeof CN.mount === 'function' && CN.version === 1, 'it loads with no page and names itself (version 1)');
}
if (CN) {
  const F = readJson(...FX, 'formats.json');
  const now = Date.parse(F.now);
  const bad = F.cases.filter((c) => CN.format(c.value, c.format, now, { utc: true }) !== c.expect);
  ok(bad.length === 0, `formats.json: all ${F.cases.length} cases`, bad.slice(0, 5).map((c) => `${c.format}(${JSON.stringify(c.value)}) gave ${JSON.stringify(CN.format(c.value, c.format, now, { utc: true }))}, not ${JSON.stringify(c.expect)}`).join('\n       '));

  const B = readJson(...FX, 'bind.json');
  const ctx = { ...B.context, now: Date.parse(B.now), utc: true };
  const bb = [];
  for (const c of B.paths) { const got = plain(CN.readPath(c.path, ctx)); if (c.missing ? got !== undefined : !same(got, c.expect)) bb.push('path ' + c.path + ' gave ' + JSON.stringify(got)); }
  for (const c of B.templates) { const got = CN.renderTemplate(c.template, ctx); if (got !== c.expect) bb.push('template ' + c.template + ' gave ' + JSON.stringify(got)); }
  for (const c of B.values) { const got = plain(c.asText ? CN.evalText(c.value, ctx) : (CN.evalValue(c.value, ctx) ?? null)); if (!same(got, c.expect)) bb.push('value ' + JSON.stringify(c.value) + ' gave ' + JSON.stringify(got)); }
  for (const c of B.conds) { const got = CN.evalCond(c.cond, ctx); if (got !== c.expect) bb.push('cond ' + JSON.stringify(c.cond) + ' gave ' + got); }
  for (const c of B.tones) { const got = CN.resolveTone(c.tone, ctx); if (got !== c.expect) bb.push('tone ' + JSON.stringify(c.tone) + ' gave ' + got); }
  for (const c of B.literals) { const got = plain(CN.evalLiteral(c.literal, ctx)); if (!same(got, c.expect)) bb.push('literal ' + JSON.stringify(c.literal) + ' gave ' + JSON.stringify(got)); }
  const nb = B.paths.length + B.templates.length + B.values.length + B.conds.length + B.tones.length + B.literals.length;
  ok(bb.length === 0, `bind.json: all ${nb} cases`, bb.slice(0, 6).join('\n       '));

  // One chart look: the y ticks and the x labels, the cases Android is held to as well.
  const T = readJson(...FX, 'chart-ticks.json');
  const tb = [];
  for (const c of T.yTicks) { const got = plain(CN.niceTicks(c.lo, c.hi, c.zero).ticks); if (!same(got, c.expect)) tb.push('niceTicks(' + c.lo + ', ' + c.hi + ', ' + c.zero + ') gave ' + JSON.stringify(got)); }
  for (const c of T.xLabels) { const got = plain(CN.xLabelIndexes(c.n, c.fit, c.category)); if (!same(got, c.expect)) tb.push('xLabelIndexes(' + c.n + ', ' + c.fit + ', ' + c.category + ') gave ' + JSON.stringify(got)); }
  const steps = T.yTicks.map((c) => c.expect.length - 1);
  ok(tb.length === 0 && steps.every((k) => k >= 3 && k <= 5) && T.xLabels.every((c) => c.n < 2 || (c.expect[0] === 0 && c.expect[c.expect.length - 1] === c.n - 1)), `chart-ticks.json: all ${T.yTicks.length + T.xLabels.length} cases (3 to 5 steps; the first and last x label always)`, tb.slice(0, 6).join('\n       '));

  // What a file field takes: the kinds and the sizes, the cases Android and the PC client are held to as well.
  const R = readJson(...FX, 'file-rules.json');
  if (typeof CN.fileRefusal !== 'function') ok(false, 'file-rules.json: the renderer has the rule');
  else {
    const rb = [];
    for (const [accept, name, type, takes] of R.kinds) { const got = CN.fileRefusal({ accept }, name, type, 1); if (got !== (takes ? '' : R.refused.kind)) rb.push([accept, name, type].join(' ') + ' gave ' + JSON.stringify(got)); }
    for (const [maxSize, type, size, why] of R.sizes) { const got = CN.fileRefusal(maxSize === null ? {} : { maxSize }, 'a', type, size); if (got !== (why || '')) rb.push([maxSize, type, size].join(' ') + ' gave ' + JSON.stringify(got)); }
    ok(rb.length === 0, `file-rules.json: all ${R.kinds.length + R.sizes.length} cases`, rb.join('\n       '));
  }

  // It always ends, with an axis that can be drawn: two values nearer than a tick's 12 digits are one value. (In a
  // context of its own with a limit: before 24 Dec 2026 the first of these never came back.)
  {
    const src = VENDOR.slice(VENDOR.indexOf('const NICE = ['), VENDOR.indexOf('/** Which of n points (0'));
    let bad = [];
    try {
      bad = vm.runInNewContext(src + `; (() => {
        const out = [], ends = [0.1 + 0.2, 1e16 + 2, -0.1 - 0.2, 1e-309, 1.7e308, 5e-324, 1.7976931348623157e308, 1234567.0000000002, -1e16 - 2, 1 + 2e-16];
        const starts = [0.3, 1e16, -0.3, 0, 5e-324, -1.7e308, 1e308, 1234567, -1e16, 1, -5e-324, 1e15];
        for (const lo of starts) for (const hi of ends) for (const zero of [false, true]) {
          const t = niceTicks(lo, hi, zero), low = Math.min(lo, hi), high = Math.max(lo, hi), near = Math.max(Math.abs(low), Math.abs(high)) * 1e-9;
          if (!(t.lo < t.hi) || !t.ticks.length || t.ticks.length > 7 || !t.ticks.every(Number.isFinite) || t.lo > low + near || t.hi < high - near) out.push([lo, hi, zero, t]);
        }
        return JSON.stringify(out.slice(0, 5)) + ' ' + out.length;
      })()`, { Math, Number }, { timeout: 5000 });
    } catch (e) { bad = String(e && e.message); }
    ok(bad === '[] 0', 'niceTicks ends for any two finite numbers, nearly equal, huge, tiny or negative, on an axis that takes both in', bad);
  }

  // A file's name as it is kept and saved (F236): the cases Android's safeName is held to as well.
  const SN = readJson(...FX, 'safe-names.json');
  const sb = SN.names.filter((c) => CN.safeName(c.in) !== c.out).map((c) => JSON.stringify(c.in) + ' gave ' + JSON.stringify(CN.safeName(c.in)));
  ok(sb.length === 0 && SN.names.every((c) => c.out.length <= 80 && !/[\/\\:\p{Cc}\p{Cf}]/u.test(c.out)), `safe-names.json: all ${SN.names.length} names (any script's letters and vowel signs kept, no separator, control or direction character, the extension kept when cut to 80)`, sb.slice(0, 6).join('\n       '));

  const L = readJson(...FX, 'layout.json');
  const lb = [];
  for (const c of L.widthClass) if (CN.widthClass(c.width) !== c.expect) lb.push('widthClass ' + c.width);
  for (const c of L.resolve) if (!same(plain(CN.resolveResponsive(c.value, c.class)), c.expect)) lb.push('resolve ' + JSON.stringify(c));
  for (const c of L.gridColumns) { const { width, expect, ...o } = c; if (CN.gridColumns(width, o) !== expect) lb.push('gridColumns ' + JSON.stringify(c)); }
  for (const c of L.splitStacked) if (CN.splitStacked(c.width, c.stackBelow) !== c.expect) lb.push('splitStacked ' + JSON.stringify(c));
  for (const c of L.tableAsList) if (CN.tableAsList(c.width, c.columnsShown, c.narrowAs) !== c.expect) lb.push('tableAsList ' + JSON.stringify(c));
  for (const c of L.chartHeight) if (CN.chartHeight(c.width, c.height) !== c.expect) lb.push('chartHeight ' + JSON.stringify(c));
  for (const c of L.metricSize) if (CN.metricSize(c.size, { width: c.width, inGrid: c.inGrid }) !== c.expect) lb.push('metricSize ' + JSON.stringify(c));
  ok(lb.length === 0, 'layout.json: every case', lb.slice(0, 6).join('\n       '));

  const G = readJson(...FX, 'graph-layout.json');
  const gb = G.graphs.filter((g) => !same(plain(CN.layoutGraph(g.nodes, g.edges, g.direction)), g.expect));
  ok(G.graphs.length >= 8 && gb.length === 0, `graph-layout.json: all ${G.graphs.length} graphs, exactly`, gb.map((g) => g.name).join(', '));

  ok(typeof CN.words === 'object' && CN.words.saved === "Saved" && CN.words.saving === "Saving…" && CN.words.notSaved("x") === "Not saved: x" && CN.words.fill === "Fill this in first", 'the save words are 4.5\'s: Saving…, Saved, Not saved: <reason>');
  ok(CN.sounds && ['chime', 'success', 'warning', 'error', 'tick'].every((k) => Array.isArray(CN.sounds[k]) && CN.sounds[k].length), 'the five built-in sounds are note tables (the same for Android)');
}

// ─── 3. The stylesheet ──────────────────────────────────────────────────
console.log('native widgets (web): the stylesheet');
{
  const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
  const parse = (css) => {
    const out = []; let i = 0; const t = noComments(css);
    while (i < t.length) {
      const open = t.indexOf('{', i); if (open < 0) break;
      const prelude = t.slice(i, open).trim(); let d = 1, j = open + 1;
      while (j < t.length && d) { if (t[j] === '{') d++; else if (t[j] === '}') d--; j++; }
      const body = t.slice(open + 1, j - 1);
      out.push({ prelude, body, rules: prelude.startsWith('@') ? parse(body) : null }); i = j;
    }
    return out;
  };
  const flat = (rules, inside = []) => rules.flatMap((r) => (r.rules ? flat(r.rules, [...inside, r.prelude]) : [{ ...r, inside }]));
  const split = (p) => { const o = []; let d = 0, c = ''; for (const ch of p) { if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--; if (ch === ',' && !d) { o.push(c.trim()); c = ''; } else c += ch; } if (c.trim()) o.push(c.trim()); return o; };
  const compounds = (s) => { let x = s, p; do { p = x; x = x.replace(/\([^()]*\)/g, ''); } while (x !== p); return x.replace(/\[[^\]]*\]/g, '').split(/\s*[>+~]\s*|\s+/).filter(Boolean); };
  const rules = parse(CSS);
  const all = flat(rules);
  const badSel = [];
  for (const r of all) for (const sel of split(r.prelude)) {
    if (!/^\.wv-/.test(sel) && !/^\.ds(?![A-Za-z0-9_])/.test(sel) && !/^\.ds-/.test(sel)) badSel.push(sel + ' (not .wv-)');
    else if (compounds(sel).some((c) => !c.startsWith('.') && !c.startsWith(':'))) badSel.push(sel + ' (a bare element)');
  }
  ok(badSel.length === 0, 'every selector starts with .wv- (or .ds) and names no bare element', badSel.slice(0, 6).join(' | '));
  const ats = []; const collect = (l) => { for (const r of l) { if (r.prelude.startsWith('@')) ats.push(r.prelude); if (r.rules) collect(r.rules); } }; collect(rules);
  ok(ats.every((a) => /^@(media|supports|container)\b/.test(a)), 'no keyframes: nothing in it loops', ats.filter((a) => !/^@(media|supports|container)\b/.test(a)).join(' | '));
  ok(!CSS.includes(':root') && !CSS.includes('!important') && !/@font-face|url\(/.test(noComments(CSS)), 'no token block, no important flag, no font, no url');
  const { DS_TOKEN_NAMES } = await import('../src/design-system.js');
  const known = new Set([...DS_TOKEN_NAMES, '--accent', '--mono']);
  const reads = [...new Set(all.flatMap((r) => [...r.body.matchAll(/var\((--[A-Za-z0-9-]+)/g)].map((m) => m[1])))];
  const unknown = reads.filter((n) => !known.has(n) && !n.startsWith('--wv-'));
  ok(unknown.length === 0, 'it reads only the new token names and its own --wv- names', unknown.join(', '));
  const focus = all.filter((r) => /:focus-visible/.test(r.prelude));
  ok(focus.length > 0 && focus.every((r) => /outline:\s*2px solid var\(--accent\)/.test(r.body)), 'focus is the 2 px --accent outline', focus.filter((r) => !/outline:\s*2px solid var\(--accent\)/.test(r.body)).map((r) => r.prelude).join(' | '));
  const hover = all.filter((r) => /:hover/.test(r.prelude));
  ok(hover.length > 0 && hover.every((r) => r.inside.some((a) => /hover:\s*hover/.test(a))), 'hover only where there is one, (hover: hover)', hover.filter((r) => !r.inside.some((a) => /hover:\s*hover/.test(a))).map((r) => r.prelude).join(' | '));
  const anim = all.filter((r) => /(^|[;\s])animation\s*:/.test(r.body));
  ok(anim.length === 0, 'no animation of its own (the shared spinner only)', anim.map((r) => r.prelude).join(' | '));
  const reduce = all.filter((r) => r.inside.some((a) => /prefers-reduced-motion/.test(a)));
  ok(reduce.some((r) => /transition:\s*none/.test(r.body)), 'reduced motion stops the turns');
  const coarse = all.filter((r) => r.inside.some((a) => /pointer:\s*coarse/.test(a)));
  ok(coarse.some((r) => /44px/.test(r.body)), 'touch: the controls reach 44 under (pointer: coarse)');
  // Every class the renderer writes is defined (or is a ds- one, or one of the generated per-width families).
  const used = new Set();
  for (const m of VENDOR.matchAll(/['" ](wv-[a-z0-9_-]+)/g)) used.add(m[1].replace(/-$/, ''));
  const css = noComments(CSS);
  const families = ['wv-gap', 'wv-al', 'wv-js', 'wv-cols', 'wv-span', 'wv-rspan', 'wv-w', 'wv-sbw', 'wv-msz', 'wv-kvc', 'wv-la', 'wv-block', 'wv-sb', 'wv-c', 'wv-tone', 'wv-dot', 'wv-fill', 'wv-badge', 'wv-alert', 'wv-heat', 'wv-size', 'wv-ta', 'wv-icon', 'wv-self', 'wv-on', 'wv-prog', 'wv-chart', 'wv-delta', 'wv-step', 'wv-h', 'wv-log', 'wv-fld', 'wv-steps', 'wv-pad', 'wv-shutter', 'wv-split', 'wv-graph', 'wv-cal'];
  const notDefined = [...used].filter((c) => !new RegExp('\\.' + c + '(?![A-Za-z0-9_-])').test(css) && !families.some((f) => c === f || (c.startsWith(f + '-') && new RegExp('\\.' + f + '-').test(css))) && !/--$/.test(c));
  // Classes that only mark a part for the renderer or a host (no look of their own), and id prefixes.
  const hooks = ['wv-stack-rules', 'wv-touch', 'wv-tab__l', 'wv-card__body', 'wv-cal__n', 'wv-heat__grid--week', 'wv-chart__marks', 'wv-graph__node', 'wv-pop--date', 'wv-dl__btn', 'wv-sw__other', 'wv-form__go',
    'wv-fld--input', 'wv-fld--choice', 'wv-fld--switch', 'wv-fld--slider', 'wv-fld--stepper', 'wv-fld--rating', 'wv-fld--color', 'wv-fld--date', 'wv-fld--file', 'wv-fld--draw', 'wv-fld--camera', 'wv-fld--mic',
    'wv-f', 'wv-tabs', 'wv-count-', 'wv-img-', 'wv-arrow'];
  const real = notDefined.filter((c) => !hooks.includes(c) && !hooks.includes(c + '-'));
  ok(real.length === 0, 'every wv- class the renderer writes is in the stylesheet', real.join(', '));
}

// ─── 5. Android's copy of the fixtures ──────────────────────────────────
{
  const android = join(root, 'android', 'app', 'src', 'test', 'resources', 'native-widgets');
  if (!existsSync(android)) console.log('  SKIP Android\'s copy of the fixtures: none in this tree');
  else {
    const walk = (d, base = '') => readdirSync(join(d, base), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d, join(base, e.name)) : e.name.endsWith('.json') ? [join(base, e.name)] : []));
    const mine = walk(join(root, ...FX));
    const differ = mine.filter((f) => existsSync(join(android, f)) && readFileSync(join(android, f), 'utf8').replace(/\r\n/g, '\n') !== read(...FX, f));
    ok(differ.length === 0, 'Android\'s copy of the fixtures is the same as these', differ.join(', '));
  }
}

// ─── 4. In a browser ─────────────────────────────────────────────────────
console.log('native widgets (web): in a browser');
const headless = await import('../src/browser-headless.js');
// The browser is looked for with the real home folder: HOME points at a temp folder for everything else, and a
// Chrome that only sits in the home's puppeteer cache (this machine's case) was not found, so the browser checks
// were skipped where a browser exists. CRUNDI_CHROME, when set, still wins.
if (!process.env.CRUNDI_CHROME) {
  const home = process.env.HOME, profile = process.env.USERPROFILE;
  process.env.HOME = realHome || home;
  if (realUserProfile) process.env.USERPROFILE = realUserProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = home; process.env.USERPROFILE = profile; }
}
const noBrowser = !headless.isSupported();
if (noBrowser) {
  console.log('  SKIP the browser checks: no headless browser on this machine (none on the system, in Crundi\'s data folder or in the home\'s puppeteer cache; set CRUNDI_CHROME). NOT verified here.');
} else {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const SP = await import('../src/style-page.js');
  const DSM = await import('../src/design-system.js');
  const NW = await import('../src/style-native-widgets.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  const rootCss = /:root\s*\{[^}]*\}/.exec(main)[0];
  const icons = SP.iconPathsFromPage(main);
  const style = SP.getStylePageHtml({ rootCss, dsCss: DSM.DS_CSS, widgetsCss: DSM.WIDGETS_CSS, icons, tag: () => 't', version: '1.0.0' });
  const head = style.slice(0, style.indexOf('</head>')) + '<style>\n' + CSS + '\n' + NW.NATIVE_STYLE_CSS + '\n</style>\n</head>\n';
  const section = NW.nativeWidgetsSection({ tag: () => 't' });
  const samples = NW.nativeWidgetSamples();
  const examples = NW.nativeWidgetExamples();
  const articles = [...section.matchAll(/<article [^>]*id="([^"]+)"[\s\S]*?<\/article>/g)].map((m) => ({ id: m[1], html: m[0] }));
  const scripts = '<script src="/vendor/crundi-icons.js"></script><script src="/vendor/crundi-ds.js"></script>';
  const pageOf = (body) => head + '<body class="ds dsp"><main class="dsp-page">' + body + '</main>' + scripts + '<script src="/vendor/crundi-native-widgets.js"></script><script src="/vendor/widget-lint.js"></script></body></html>';
  const files = {
    '/vendor/crundi-icons.js': DSM.iconsScript(icons),
    '/vendor/crundi-ds.js': read('app', 'vendor', 'crundi-ds.js'),
    '/vendor/crundi-native-widgets.js': VENDOR,
    // widget_render's lint, as the harness runs it over a native widget's root.
    '/vendor/widget-lint.js': read('src', 'widget-runtime', 'lint.js'),
  };
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (files[u.pathname]) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(files[u.pathname]); }
    if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(pageOf(section)); }
    if (u.pathname === '/one') {
      const a = articles.find((x) => x.id === u.searchParams.get('id'));
      res.writeHead(a ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(pageOf('<section class="dsp-sec" id="native-widgets"><div class="dsp-blocks">' + (a ? a.html : '') + '</div></section>'));
    }
    if (u.pathname === '/tone.wav') {
      // Half a second of silence, 8 kHz mono 8-bit, for the players' Play and Pause.
      const n = 4000, b = Buffer.alloc(44 + n, 128);
      b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
      b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': b.length }); return res.end(b);
    }
    if (u.pathname === '/probe') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(pageOf('<div id="probe"></div>')); }
    res.writeHead(404); res.end('');
  });
  // NATIVE_SERVE=<port> keeps the pages up for a look in a browser (127.0.0.1 only) and runs no checks.
  const servePort = Number(process.env.NATIVE_SERVE) || 0;
  await new Promise((r) => server.listen(servePort, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  if (servePort) { console.log('  serving ' + base + '/ (every sample), /one?id=<article>, /probe; stop it with its PID'); await new Promise(() => {}); }
  const H = (msg) => headless.handle(msg);
  const evalJs = async (key, code) => {
    const r = await H({ type: 'browserEval', key, code: '(async () => { try { return JSON.stringify(await (async () => {' + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) return { thrown: r.error };
    try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
  };
  const errorsOf = async (key) => { const r = await H({ type: 'browserConsole', key }); return (r.logs || []).filter((l) => /error/i.test(l.type || l.level || '') || /Uncaught|TypeError|ReferenceError/.test(l.text || '')).map((l) => l.text || JSON.stringify(l)); };
  const settle = 'await new Promise((r) => setTimeout(r, 900)); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));';

  try {
    // Every sample, state and example, at three widths.
    for (const [w, label, mobile] of [[1440, 'desktop 1440', false], [640, '640', false], [390, 'a phone, 390, touch', true]]) {
      const key = 'nw-all-' + w;
      const opened = await H({ type: 'browserOpen', key, url: base + '/', width: w, height: 900, mobile, dpr: 1 });
      ok(opened.ok, `the page opens at ${label}`, opened.error);
      if (!opened.ok) continue;
      const r = await evalJs(key, settle + `
        const hosts = [...document.querySelectorAll('script[data-wv-sample]')].map((s) => s.nextElementSibling);
        const faults = []; let roots = 0, emptyRoots = [];
        for (const h of hosts) { const m = h && h.__wv; if (!m) { faults.push('not mounted: ' + (h && h.closest('article') ? h.closest('article').id : '?')); continue; } roots++; for (const f of m.faults()) faults.push((h.closest('article') || {}).id + ': ' + f); if (!m.el.firstChild) emptyRoots.push((h.closest('article') || {}).id); }
        const failedText = [...document.querySelectorAll('.wv-failed')].filter((e) => !e.closest('#nw-failed-state')).map((e) => (e.closest('article') || {}).id + ': ' + e.textContent);
        const anims = document.getAnimations().filter((a) => !(a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.ds-spin, [aria-busy="true"]')));
        const types = [...new Set([...document.querySelectorAll('article[id^="nw-"]')].map((a) => a.id))];
        const overflow = [...document.querySelectorAll('.wv-root')].filter((e) => e.scrollWidth > e.clientWidth + 1 && !e.closest('.wf-chip')).map((e) => (e.closest('article') || {}).id).slice(0, 8);
        return { hosts: hosts.length, roots, faults, emptyRoots, failedText, anims: anims.map((a) => (a.animationName || a.constructor.name) + ' on ' + (a.effect && a.effect.target && a.effect.target.className)), types: types.length, overflow };
      `);
      if (r.thrown) { ok(false, `${label}: the page could be read`, r.thrown); continue; }
      const want = samples.reduce((n, s) => n + 3 + s.states.length, 0) + examples.reduce((n, x) => n + 2 + (x.chip ? 1 : 0), 0) + 1;
      ok(r.hosts === want && r.roots === want, `${label}: every sample, state and example mounts (${r.roots} of ${want})`);
      ok(r.faults.length === 0, `${label}: no faults`, r.faults.slice(0, 8).join('\n       '));
      ok(r.emptyRoots.length === 0 && r.failedText.length === 0, `${label}: every component draws (none shows the failed state)`, r.emptyRoots.concat(r.failedText).slice(0, 8).join('\n       '));
      ok(r.anims.length === 0, `${label}: once drawn nothing animates (the live spinner aside)`, r.anims.slice(0, 6).join(' | '));
      ok(r.overflow.length === 0, `${label}: nothing is wider than its frame`, r.overflow.join(', '));
      const errs = await errorsOf(key);
      ok(errs.length === 0, `${label}: no console error`, errs.slice(0, 5).join('\n       '));
      // Idle: nothing changes for a second and a half.
      const idle = await evalJs(key, `
        let n = 0; const seen = [];
        const mo = new MutationObserver((l) => { n += l.length; for (const x of l) if (seen.length < 5) seen.push(x.type + ' ' + (x.target.className || x.target.nodeName) + ' ' + (x.attributeName || '')); });
        mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
        await new Promise((r) => setTimeout(r, 1500)); mo.disconnect();
        return { n, seen };
      `);
      ok(idle.n === 0, `${label}: nothing is drawn while idle (no change in 1.5 s)`, idle.thrown || idle.seen.join(' | '));
      if (mobile) {
        // The tap lint (F243): Crundi's own controls in a native widget are drawn 32, 28 or 24 by design with 44 touch
        // areas from the shared CSS, so no sample is told its controls are too small; a control of the author's own,
        // and an HTML widget's 24 px button, still are.
        const tap = await evalJs(key, `
          const lint = (root) => window.__crundiLint({ context: { platform: 'mobile' } }, root).issues.filter((i) => i.rule === 'tap-target');
          const roots = [...document.querySelectorAll('.wv-root')];
          const warned = []; let small = 0;
          for (const el of roots) {
            for (const b of el.querySelectorAll('button, input, select, textarea')) { const r = b.getBoundingClientRect(); if (r.width >= 1 && r.height >= 1 && (r.width < 40 || r.height < 40)) small++; }
            for (const i of lint(el)) warned.push(((el.closest('article') || {}).id || '?') + ': ' + i.nodes.join(', '));
          }
          const one = roots.find((el) => el.querySelector('.ds-btn'));
          const mine = document.createElement('button'); mine.type = 'button'; mine.textContent = 'Go'; mine.style.cssText = 'height:24px;padding:0 6px';
          one.appendChild(mine); const inNative = lint(one); mine.remove();
          const html = document.createElement('div'); html.style.cssText = 'width:300px;padding:8px';
          html.innerHTML = '<p>An HTML widget</p><button type="button" class="ds-btn ds-btn--sm" style="height:24px">Refresh</button>';
          document.getElementById('probe') ? document.getElementById('probe').appendChild(html) : document.body.appendChild(html);
          const inHtml = lint(html); html.remove();
          return { roots: roots.length, small, warned, inNative: inNative.map((i) => i.nodes.join(', ')), inHtml: inHtml.map((i) => i.nodes.join(', ')) };
        `);
        ok(!tap.thrown && tap.roots > 0 && tap.small > 0 && tap.warned.length === 0, `${label}: the tap lint counts none of Crundi's own controls in a native widget (${tap.small} drawn under 40 by design)`, tap.thrown || tap.warned.slice(0, 6).join('\n       '));
        ok(!tap.thrown && tap.inNative.length === 1 && /button "Go" \(\d+x24\)/.test(tap.inNative[0]), `${label}: a 24 px button of the author's own in a native widget is still counted`, tap.thrown || JSON.stringify(tap.inNative));
        ok(!tap.thrown && tap.inHtml.length === 1 && /button\.ds-btn\.ds-btn--sm "Refresh" \(\d+x24\)/.test(tap.inHtml[0]), `${label}: an HTML widget's 24 px button is still counted, Crundi's classes or not`, tap.thrown || JSON.stringify(tap.inHtml));
      }
      await H({ type: 'browserClose', key });
    }

    // The scripted checks on one page.
    const key = 'nw-probe';
    const opened = await H({ type: 'browserOpen', key, url: base + '/probe', width: 1200, height: 900 });
    ok(opened.ok, 'the probe page opens', opened.error);
    if (opened.ok) {
      const mountJs = (view, extra = '') => `
        const host = document.createElement('div'); host.style.width = '600px'; document.getElementById('probe').appendChild(host);
        const calls = []; window.__calls = calls;
        const m = CrundiNative.mount(host, Object.assign({ view: ${JSON.stringify(view)}, data: {}, now: '2026-12-19T12:00:00Z', utc: true, context: { frame: 'dock' },
          call: (op, args) => { calls.push([op, JSON.parse(JSON.stringify(args))]); return Promise.resolve({ ok: true }); } }, ${extra || '{}'}));
      `;
      const { lintNative } = await import('../src/widget-native.js');
      const lv = (view, more = {}) => { const r = lintNative({ title: 'T', slot: 'dock', sources: { a: { kind: 'push' }, b: { kind: 'push' } }, view, ...more }); if (!r.ok) throw new Error(JSON.stringify(r.errors)); return r.view; };

      // A log's own show is how many lines it shows, not a condition; hide still hides it.
      {
        const vl = lv({ type: 'stack', children: [{ type: 'log', lines: 'a.lines', show: 2 }, { type: 'log', lines: 'a.lines', show: 2, hide: 'a.off' }] });
        const l = await evalJs(key, mountJs(vl, "{ data: { a: { lines: ['alpha', 'beta', 'gamma'], off: true } } }") + `
          await new Promise((r) => setTimeout(r, 50));
          const seen = [...host.querySelectorAll('.wv-log')].map((e) => e.getClientRects().length > 0), t = host.querySelector('.wv-log__lines').textContent;
          m.destroy(); host.remove(); return { seen, t };`);
        ok(!l.thrown && same(l.seen, [true, false]) && !/alpha/.test(l.t) && /beta/.test(l.t) && /gamma/.test(l.t), 'a log with a number in show is drawn, with that many lines', l.thrown || JSON.stringify(l));
      }

      // Only what reads a source changes when it does.
      const v1 = lv({ type: 'stack', children: [{ type: 'metric', label: 'A', value: 'a.n' }, { type: 'text', text: 'B is {{b.t}}' }, { type: 'list', items: 'b.rows', title: '{{row.name}}' }] });
      let r = await evalJs(key, mountJs(v1, "{ data: { a: { n: 1 }, b: { t: 'x', rows: [{ name: 'one' }, { name: 'two' }] } } }") + `
        await new Promise((r) => setTimeout(r, 50));
        const touched = new Set();
        const mo = new MutationObserver((l) => { for (const x of l) { const el = x.target.nodeType === 1 ? x.target : x.target.parentElement; touched.add(el.closest('.wv-metric') ? 'metric' : el.closest('.wv-list') ? 'list' : el.closest('.wv-text') ? 'text' : 'other:' + el.className); } });
        mo.observe(host, { subtree: true, childList: true, attributes: true, characterData: true });
        m.data('a', { n: 2 }); await new Promise((r) => setTimeout(r, 30));
        const afterA = [...touched]; touched.clear();
        m.data('a', { n: 2 }); await new Promise((r) => setTimeout(r, 30));
        const same = [...touched]; touched.clear();
        m.data('b', { t: 'x', rows: [{ name: 'one' }, { name: 'two' }, { name: 'three' }] }); await new Promise((r) => setTimeout(r, 30));
        const afterB = [...touched];
        const value = host.querySelector('.wv-metric__v').textContent;
        mo.disconnect(); m.destroy(); host.remove();
        return { afterA, same, afterB, value, rows: 3 };
      `);
      ok(!r.thrown && same(r.afterA, ['metric']) && r.value === '2', 'new data for one source touches only what reads it (the metric, not the text or the list)', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.same.length === 0, 'the same data again changes nothing', JSON.stringify(r.same));
      ok(!r.thrown && r.afterB.length && !r.afterB.includes('metric') && !r.afterB.includes('text') && r.afterB.every((x) => x === 'list'), 'a list that grows adds its row and touches nothing else', JSON.stringify(r.afterB));

      // A hostile value is text.
      const v2 = lv({ type: 'stack', children: [{ type: 'text', text: '{{a.x}}' }, { type: 'list', items: 'a.rows', title: '{{row.t}}' }, { type: 'kv', pairs: [{ key: 'K', value: 'a.x' }] }] });
      r = await evalJs(key, mountJs(v2, `{ data: { a: { x: '<img src=x onerror="window.__pwn=1">', rows: [{ t: '<b>bold</b><script>window.__pwn=2<\\/script>' }] } } }`) + `
        await new Promise((r) => setTimeout(r, 300));
        const out = { imgs: host.querySelectorAll('img, b, script').length, text: host.querySelector('.wv-text').textContent, pwn: window.__pwn || null };
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && r.imgs === 0 && r.pwn === null && r.text === '<img src=x onerror="window.__pwn=1">', 'a hostile value shows as text: no element, nothing runs', r.thrown || JSON.stringify(r));

      // Width classes follow the container, never the window.
      const v3 = lv({ type: 'grid', columns: { narrow: 1, medium: 2, wide: 3 }, children: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }, { type: 'text', text: 'c' }] });
      r = await evalJs(key, `
        const out = {};
        for (const w of [300, 479, 480, 899, 900, 1100]) {
          const host = document.createElement('div'); host.style.width = w + 'px'; document.getElementById('probe').appendChild(host);
          const m = CrundiNative.mount(host, { view: ${JSON.stringify(v3)}, data: {}, now: 0, utc: true });
          await new Promise((r) => requestAnimationFrame(r));
          out[w] = getComputedStyle(host.querySelector('.wv-grid')).gridTemplateColumns.split(' ').length;
          m.destroy(); host.remove();
        }
        return out;
      `);
      ok(!r.thrown && r[300] === 1 && r[479] === 1 && r[480] === 2 && r[899] === 2 && r[900] === 3 && r[1100] === 3, 'width classes switch at 479/480 and 899/900 by the container (a 300 column in a 1200 window is narrow)', JSON.stringify(r));

      // A span never makes the row wider than the grid's columns, given or auto-fit.
      const kid = (t, span) => ({ type: 'card', children: [{ type: 'text', text: t }], ...(span ? { span } : {}) });
      const grids = {
        given: { type: 'grid', gap: 8, columns: { wide: 4, medium: 2, narrow: 1 }, children: [kid('a'), kid('b', { wide: 2 }), kid('c', 2), kid('d')] },
        over: { type: 'grid', gap: 8, columns: 3, children: [kid('a', 5), kid('b')] },
        auto: { type: 'grid', gap: 8, children: [kid('a', 2), kid('b', 2)] },
        full: { type: 'grid', gap: 8, children: [kid('a', 'full'), kid('b')] },
        narrowAuto: { type: 'grid', gap: 8, columns: { wide: 4 }, children: [kid('a', 2), kid('b')] },
      };
      r = await evalJs(key, `
        const out = {}, grids = ${JSON.stringify(Object.fromEntries(Object.entries(grids).map(([k, v]) => [k, lv(v)])))};
        for (const [name, w] of [['given', 400], ['given', 800], ['given', 1000], ['over', 400], ['auto', 200], ['auto', 800], ['full', 800], ['narrowAuto', 200], ['narrowAuto', 1000]]) {
          const host = document.createElement('div'); host.style.width = w + 'px'; document.getElementById('probe').appendChild(host);
          const m = CrundiNative.mount(host, { view: grids[name], data: {}, now: 0, utc: true });
          for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
          const g = host.querySelector('.wv-grid');
          out[name + ' ' + w] = Array.from(g.children).map((k) => Math.round(k.getBoundingClientRect().width)).join(' ');
          m.destroy(); host.remove();
        }
        return out;
      `);
      const want = { 'given 400': '400 400 400 400', 'given 800': '396 800 800 396', 'given 1000': '244 496 496 244', 'over 400': '400 128', 'auto 200': '200 200', 'auto 800': '800 800', 'full 800': '800 396', 'narrowAuto 200': '200 200', 'narrowAuto 1000': '496 244' };
      ok(!r.thrown && same(r, want), 'a span is held to the row, in a grid with columns and in one that auto-fits', r.thrown || JSON.stringify(r));

      // The heatmap's key keeps the cells' size at every width (12, 10 compact, 2 apart).
      const heat = lv({ type: 'heatmap', items: 'a.rows', x: 'x', y: 'y', value: 'v', columns: 'category' });
      r = await evalJs(key, `
        const out = [];
        for (const [w, compact] of [[360, false], [960, false], [960, true]]) {
          const host = document.createElement('div'); host.style.width = w + 'px'; if (compact) host.className = 'wv-compact'; document.getElementById('probe').appendChild(host);
          const m = CrundiNative.mount(host, { view: ${JSON.stringify(heat)}, data: { a: { rows: [{ x: 'A', y: 'B', v: 1 }, { x: 'C', y: 'B', v: 4 }] } }, now: 0, utc: true });
          await new Promise((r) => requestAnimationFrame(r));
          const c = Array.from(host.querySelectorAll('.wv-heat__key .wv-heat__cell')).map((x) => x.getBoundingClientRect());
          out.push(c.length + ': ' + c[0].width + 'x' + c[0].height + ' by ' + (c[1].left - c[0].left));
          m.destroy(); host.remove();
        }
        return out;
      `);
      ok(!r.thrown && same(r, ['5: 12x12 by 14', '5: 12x12 by 14', '5: 10x10 by 12']), 'the heatmap key\'s cells are 12 (10 compact), 2 apart, never stretched', r.thrown || JSON.stringify(r));

      // A row that stacks under its own width, and a split that stacks under 600.
      const v4 = lv({ type: 'split', sidebar: [{ type: 'text', text: 'side' }], main: [{ type: 'text', text: 'main' }] });
      r = await evalJs(key, `
        const out = {};
        for (const w of [599, 600]) {
          const host = document.createElement('div'); host.style.width = w + 'px'; document.getElementById('probe').appendChild(host);
          const m = CrundiNative.mount(host, { view: ${JSON.stringify(v4)}, data: {}, now: 0, utc: true });
          await new Promise((r) => requestAnimationFrame(r));
          out[w] = getComputedStyle(host.querySelector('.wv-split')).gridTemplateColumns.split(' ').length;
          m.destroy(); host.remove();
        }
        return out;
      `);
      ok(!r.thrown && r[599] === 1 && r[600] === 2, 'a split stacks under 600 of its own width', JSON.stringify(r));

      // A table's CSV: quotes, commas, CRLF, header labels.
      const v5 = lv({ type: 'stack', children: [
        { type: 'table', id: 'tb', items: 'a.rows', columns: [{ key: 'name', label: 'Name' }, { key: 'note', label: 'Note, said' }, { key: 'n', label: 'N', format: 'int', align: 'end' }] },
        { type: 'download', label: 'CSV', from: { table: 'tb', as: 'csv' }, name: 'rows.csv' },
        { type: 'download', label: 'JSON', from: { table: 'tb', as: 'json' }, name: 'rows.json' }] });
      r = await evalJs(key, mountJs(v5, `{ data: { a: { rows: [{ name: 'a "quoted" one', note: 'x, y', n: 1200 }, { name: 'plain', n: 3 }] } }, download: (what, name) => what.text().then((t) => { (window.__dl = window.__dl || []).push([name, t]); return { ok: true }; }) }`) + `
        window.__dl = [];
        const bs = [...host.querySelectorAll('.wv-dl button, button.wv-dl, .wv-dl')].filter((b) => b.tagName === 'BUTTON');
        for (const b of bs) b.click();
        await new Promise((r) => setTimeout(r, 300));
        const out = window.__dl; m.destroy(); host.remove(); return out;
      `);
      const csv = !r.thrown && Array.isArray(r) ? (r.find((x) => x[0] === 'rows.csv') || [])[1] : null;
      const json = !r.thrown && Array.isArray(r) ? (r.find((x) => x[0] === 'rows.json') || [])[1] : null;
      ok(csv === 'Name,"Note, said",N\r\n"a ""quoted"" one","x, y","1,200"\r\nplain,,3\r\n' || csv === 'Name,"Note, said",N\r\n"a ""quoted"" one","x, y","1,200"\r\nplain,,3', 'a table\'s CSV quotes what needs it, keeps a missing cell empty and ends lines with CRLF', JSON.stringify(r));
      ok(!!json && same(JSON.parse(json), [{ name: 'a "quoted" one', note: 'x, y', n: 1200 }, { name: 'plain', note: null, n: 3 }]), 'its JSON is the rows\' raw values by column key, a missing one null', json);

      // Inputs save as 4.5 says.
      const v6 = lv({ type: 'stack', children: [
        { type: 'input', id: 'title', label: 'Title' },
        { type: 'switch', id: 'on', label: 'On' },
        { type: 'slider', id: 'vol', label: 'Volume', min: 0, max: 10 }] });
      r = await evalJs(key, mountJs(v6) + `
        const inp = host.querySelector('.wv-fld--input input'); inp.focus();
        inp.value = 'Hel'; inp.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 300));
        const typing = calls.length;
        inp.value = 'Hello'; inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.blur(); inp.dispatchEvent(new Event('blur')); inp.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 50));
        const blurred = calls.slice();
        inp.focus(); inp.value = 'Hello there'; inp.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 1000));
        const debounced = calls.slice();
        host.querySelector('.wv-switch').click();
        await new Promise((r) => setTimeout(r, 30));
        const switched = calls.slice();
        const rg = host.querySelector('.wv-range'); rg.value = '6'; rg.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 100));
        const sliding = calls.length;
        rg.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 30));
        const released = calls.slice();
        await new Promise((r) => setTimeout(r, 600));
        const status = [...host.querySelectorAll('.wv-fld__st')].map((s) => s.hidden ? '' : s.textContent);
        m.destroy(); host.remove();
        return { typing, blurred, debounced, switched, sliding, released, status };
      `);
      const sets = (list) => (list || []).filter((c) => c[0] === 'store.set').map((c) => c[1]);
      ok(!r.thrown && r.typing === 0, 'text: nothing is saved while typing', r.thrown || JSON.stringify(r.typing));
      ok(!r.thrown && same(sets(r.blurred), [{ key: 'title', value: 'Hello' }]), 'text: saved once on blur', JSON.stringify(r.blurred));
      ok(!r.thrown && same(sets(r.debounced).slice(-1), [{ key: 'title', value: 'Hello there' }]) && sets(r.debounced).length === 2, 'text: saved 800 ms after the last key', JSON.stringify(r.debounced));
      ok(!r.thrown && same(sets(r.switched).slice(-1), [{ key: 'on', value: true }]), 'a switch saves at once', JSON.stringify(r.switched));
      ok(!r.thrown && r.sliding === r.switched.length && same(sets(r.released).slice(-1), [{ key: 'vol', value: 6 }]), 'a slider saves on release, not while it moves', JSON.stringify(r.released));
      ok(!r.thrown && r.status.every((x) => x === ''), 'a quick save says nothing', JSON.stringify(r.status));

      // A slow save: nothing for 400 ms, then Saving…, then Saved until 3 s; a failed one is the error line with Retry.
      r = await evalJs(key, mountJs(v6, `{ call: (op, args) => new Promise((res) => setTimeout(() => res(window.__fail ? { ok: false, error: 'the server cannot be reached' } : { ok: true }), 600)) }`) + `
        const st = () => { const s = host.querySelector('.wv-fld--switch .wv-fld__st'); return s.hidden ? '' : s.textContent; };
        host.querySelector('.wv-switch').click();
        await new Promise((r) => setTimeout(r, 300)); const at300 = st();
        await new Promise((r) => setTimeout(r, 200)); const at500 = st();
        await new Promise((r) => setTimeout(r, 300)); const at800 = st();
        await new Promise((r) => setTimeout(r, 3000)); const at3800 = st();
        window.__fail = true; host.querySelector('.wv-switch').click();
        await new Promise((r) => setTimeout(r, 800));
        const err = host.querySelector('.wv-fld--switch .wv-fld__err');
        const failed = { text: err && !err.hidden ? err.textContent : '', retry: !!(err && err.querySelector('button')), on: host.querySelector('.wv-switch').getAttribute('aria-checked') };
        window.__fail = false; m.destroy(); host.remove();
        return { at300, at500, at800, at3800, failed };
      `);
      ok(!r.thrown && r.at300 === '' && r.at500 === 'Saving…' && r.at800 === 'Saved' && r.at3800 === '', 'a slow save: nothing, then Saving… after 400 ms, then Saved for 3 s', r.thrown || JSON.stringify(r));
      ok(!r.thrown && /^Not saved: the server cannot be reached/.test(r.failed.text) && r.failed.retry && r.failed.on === 'false', 'a failed save is the error line with Retry, and the field keeps the value', JSON.stringify(r.failed));

      // Standing in a field with nothing typed: another device's value shows once the person leaves it.
      const vS = lv({ type: 'stack', children: [{ type: 'input', id: 'title', label: 'Title' }, { type: 'stepper', id: 'n', label: 'N' }, { type: 'input', id: 'w', label: 'W', kind: 'number' }] });
      r = await evalJs(key, mountJs(vS, `{ store: { title: 'mine', n: 1, w: 5 } }`) + `
        const [t, n, w] = host.querySelectorAll('.wv-fld input'), out = {}, wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const leave = async (el) => { el.blur(); if (!document.hasFocus()) el.dispatchEvent(new Event('blur')); await wait(30); };
        const type = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
        t.focus(); t.dispatchEvent(new Event('focus')); m.store({ title: 'theirs', n: 1, w: 5 }); await wait(30);
        out.standing = t.value; await leave(t); out.left = t.value; out.sent = calls.length;
        n.focus(); n.dispatchEvent(new Event('focus')); m.store({ title: 'theirs', n: 4, w: 5 }); await wait(30); await leave(n); out.step = n.value;
        t.focus(); t.dispatchEvent(new Event('focus')); type(t, 'my own'); m.store({ title: 'theirs 2', n: 4, w: 5 }); await wait(30); await leave(t); out.typed = t.value;
        w.focus(); w.dispatchEvent(new Event('focus')); type(w, '1,000'); await leave(w); out.own = w.value; out.saved = calls.filter((c) => c[0] === 'store.set').map((c) => c[1].value).join();
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && r.standing === 'mine' && r.left === 'theirs' && r.sent === 0 && r.step === '4', 'a value from elsewhere shows once the person leaves a field he only stood in, and nothing is sent', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.typed === 'my own' && r.saved === 'my own,1000' && r.own === '1,000', '  what he typed wins, and stays as he wrote it', r.thrown || JSON.stringify(r));

      // A tab, a fold and a calendar's day kept in the store (the lint keeps a new widget's tab and fold in its state; the
      // renderer takes either): one that is not saved says so, with Retry.
      const vK = ({ type: 'stack', children: [
        { type: 'tabs', selected: 'store.tab', items: [{ label: 'One', view: { type: 'text', text: 'a' } }, { label: 'Two', view: { type: 'text', text: 'b' } }] },
        { type: 'section', title: 'Fold', collapsible: true, collapsed: 'store.shut', children: [{ type: 'text', text: 'c' }] },
        { type: 'calendar', select: { bind: 'store.day' } }] });
      r = await evalJs(key, mountJs(vK, `{ call: (op, args) => { calls.push(args); return Promise.resolve(window.__down ? { ok: false, error: 'the server cannot be reached' } : { ok: true }); } }`) + `
        const wait = () => new Promise((r) => setTimeout(r, 40)), fails = () => [...host.querySelectorAll('.wv-fail')], out = {};
        window.__down = true;
        for (const [k, q] of [['tab', '.wv-tabs [role=tab]:nth-child(2)'], ['fold', '.wv-section__toggle'], ['day', '.wv-cal__day:nth-of-type(12)']]) {
          window.__down = true; host.querySelector(q).click(); await wait();
          out[k] = fails().map((f) => f.textContent).join('|'); const n = calls.length;
          window.__down = false; if (fails()[0]) fails()[0].querySelector('button').click(); await wait();
          out[k + 'Again'] = [fails().length, calls.length - n, JSON.stringify(calls[n]) === JSON.stringify(calls[n - 1])].join();
        }
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && ['tab', 'fold', 'day'].every((k) => r[k] === 'Not saved: the server cannot be reachedRetry' && r[k + 'Again'] === '0,1,true'), 'a kept tab, fold or day that was not saved says so; Retry sends it again and the line goes', r.thrown || JSON.stringify(r));

      // The date field's words (the design system's date and time picker), and icons at the size they are given.
      const vD = lv({ type: 'stack', children: [{ type: 'date', id: 'd', label: 'D' }, { type: 'date', id: 't', kind: 'time', label: 'T' }, { type: 'date', id: 'b', kind: 'datetime', label: 'B' }, { type: 'date', id: 'z', label: 'Z' },
        ...[13, 14, 15, 18, 20].map((size) => ({ type: 'icon', name: 'star', size })), { type: 'section', title: 'S', icon: 'star', collapsible: true, children: [{ type: 'text', text: 'c' }] }] });
      r = await evalJs(key, mountJs(vD, `{ store: { d: '2026-12-24', t: '09:05', b: '2027-02-01T14:00' } }`) + `
        host.classList.add('ds'); await new Promise((r) => setTimeout(r, 40));
        const out = { words: [...host.querySelectorAll('.wv-date__v')].map((x) => x.textContent), mono: [...host.querySelectorAll('.wv-date__v .wv-mono')].map((x) => x.textContent), grey: host.querySelectorAll('.is-placeholder').length,
          icons: [...host.querySelectorAll('.wv-icon')].map((x) => x.getBoundingClientRect().width), section: ['.wv-section__ic', '.wv-chev'].map((q) => host.querySelector(q).getBoundingClientRect().width) };
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && same(r.words, ['Thu 24 Dec 2026', '09:05', 'Mon 1 Feb 2027, 14:00', 'Not set']) && same(r.mono, ['', '09:05', '14:00', '']) && r.grey === 1, 'a date field says "Thu 24 Dec 2026", the time in mono, "Not set"', r.thrown || JSON.stringify(r));
      ok(!r.thrown && same(r.icons, [13, 14, 15, 18, 20]) && same(r.section, [13, 13]), 'icons are drawn at the size they are given, inside the design system\'s scope too', r.thrown || JSON.stringify(r));

      // The keys: one Tab stop a group (pills, stars, swatches, segments, the calendar), the arrows inside it.
      const vA = lv({ type: 'stack', children: [
        { type: 'choice', id: 'p', label: 'P', multiple: true, options: ['a', 'b', 'c'].map((v) => ({ value: v, label: v })) },
        { type: 'choice', id: 's', label: 'S', options: ['a', 'b', 'c'].map((v) => ({ value: v, label: v })) },
        { type: 'rating', id: 'r', label: 'R' }, { type: 'color', id: 'c', label: 'C', colors: ['series-1', 'series-2'], other: true },
        { type: 'calendar', select: { bind: 'store.day' }, min: '2026-12-03', max: '2027-02-10' }, { type: 'calendar' }] });
      r = await evalJs(key, mountJs(vA, `{ store: { p: ['b'], s: 'gone', r: 3, day: '2026-12-30' } }`) + `
        await new Promise((r) => setTimeout(r, 40));
        const key = (k) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        const out = { stops: ['.wv-pills', '.wv-choice__seg', '.wv-rating', '.wv-swatches', '.wv-cal__grid', '.wv-cal--read .wv-cal__grid'].map((q) => [...host.querySelectorAll(q)].pop().querySelectorAll('button:not([tabindex="-1"])').length) };
        const cal = host.querySelector('.wv-cal__grid'); out.stops[4] = cal.querySelectorAll('button:not([tabindex="-1"])').length;
        const go = (q, keys) => { host.querySelector(q + ' [tabindex="0"]').focus(); const name = () => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent, seen = [name()]; for (const k of keys) { key(k); seen.push(name()); } return seen.join(); };
        out.pills = go('.wv-pills', ['ArrowRight', 'ArrowRight', 'End', 'Home']); out.seg = go('.wv-choice__seg', ['ArrowLeft']);
        out.stars = go('.wv-rating', ['ArrowRight', 'Home']); out.sw = go('.wv-swatches', ['ArrowRight', 'ArrowRight']);
        out.nothing = calls.length;
        out.days = go('.wv-cal__grid', ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageDown', 'Home', 'PageUp', 'PageUp', 'PageUp', 'End']);
        out.month = host.querySelector('.wv-cal__t').textContent;
        document.activeElement.click(); await new Promise((r) => setTimeout(r, 40)); out.took = JSON.stringify(calls.map((c) => c[1])); out.still = document.activeElement.getAttribute('aria-label') + ' ' + document.activeElement.getAttribute('tabindex');
        // A day of the month after, chosen by hand: its month stays shown.
        host.querySelectorAll('.wv-cal__head button')[1].click(); [...cal.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '15 January 2027').click(); await new Promise((r) => setTimeout(r, 40));
        out.after = host.querySelector('.wv-cal__t').textContent;
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && same(r.stops, [1, 1, 1, 1, 1, 0]), 'one Tab stop in the pills, the segments (a value not among them too), the stars, the swatches and the calendar; none in one that only shows', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.pills === 'b,c,a,c,a' && r.seg === 'a,c' && r.stars === '3 of 5,4 of 5,1 of 5' && r.sw === 'series-1,series-2,Other' && r.nothing === 0, 'the arrows, Home and End move inside a group and choose nothing', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.days === '30 December 2026,31 December 2026,1 January 2027,8 January 2027,1 January 2027,1 February 2027,10 February 2027,8 February 2027,8 January 2027,8 December 2026,3 December 2026,6 December 2026' && r.month === 'December 2026',
        'the calendar\'s keys: a day, a week, a month, the week\'s ends, held to its limits', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.took === '[{"key":"day","value":"2026-12-06"}]' && r.still === '6 December 2026 0' && r.after === 'January 2027', 'Enter takes the day and the keys stay on it; a day of the next month keeps that month shown', r.thrown || JSON.stringify(r));

      // A form saves once, and refuses with the error words, focusing the first field in error.
      const v7 = lv({ type: 'form', id: 'f', children: [{ type: 'input', id: 'name', label: 'Name', required: true }, { type: 'input', id: 'age', kind: 'number', label: 'Age', min: 0 }], submit: { label: 'Save', action: { kind: 'save' } } });
      r = await evalJs(key, mountJs(v7) + `
        const btn = [...host.querySelectorAll('button')].find((b) => /Save/.test(b.textContent));
        btn.click(); await new Promise((r) => setTimeout(r, 60));
        const refused = { calls: calls.length, err: [...host.querySelectorAll('.wv-fld__err')].filter((e) => !e.hidden).map((e) => e.textContent), focus: document.activeElement === host.querySelector('.wv-fld input') };
        const [n, a] = host.querySelectorAll('.wv-fld input');
        n.value = 'Ada'; n.dispatchEvent(new Event('input', { bubbles: true }));
        a.value = '36'; a.dispatchEvent(new Event('input', { bubbles: true }));
        btn.click(); await new Promise((r) => setTimeout(r, 100));
        const saved = calls.slice();
        m.destroy(); host.remove();
        return { refused, saved };
      `);
      ok(!r.thrown && r.refused.calls === 0 && r.refused.err.some((t) => /Fill this in first/.test(t)) && r.refused.focus, 'a form with a field in error saves nothing, says why and focuses the field', r.thrown || JSON.stringify(r.refused));
      ok(!r.thrown && same(sets(r.saved), [{ key: 'f', value: { name: 'Ada', age: 36 } }]), 'a form saves once, as one object', JSON.stringify(r.saved));
      // Busy (F64): the spinner in the icon's place and the -ing word while the action runs, the label after.
      const v8 = lv({ type: 'stack', children: [
        { type: 'button', label: 'Send report', icon: 'send', action: { kind: 'emit', name: 'go' } },
        { type: 'form', id: 'g', children: [{ type: 'input', id: 'x', label: 'X' }], submit: { label: 'Save', action: { kind: 'save' } } },
        { type: 'alert', tone: 'warn', text: 'Stuck', actionLabel: 'Retry', action: { kind: 'emit', name: 'fix' } }] });
      r = await evalJs(key, mountJs(v8, `{ call: (op, args) => new Promise((res) => setTimeout(() => res({ ok: true }), 300)) }`) + `
        const shown = (b) => ({ t: b.querySelector('.wv-btn__t').textContent, busy: b.getAttribute('aria-busy'), ic: [...b.querySelectorAll('.ic, svg')].filter((x) => getComputedStyle(x).display !== 'none').length, spin: getComputedStyle(b.querySelector('.ds-spin')).display !== 'none' });
        const [bt, fg, al] = [host.querySelector('.wv-btn'), host.querySelector('.wv-form__go'), host.querySelector('.ds-alert__act')];
        bt.click(); fg.click(); al.click();
        await new Promise((r) => setTimeout(r, 100));
        const during = [shown(bt), shown(fg), shown(al)];
        await new Promise((r) => setTimeout(r, 500));
        const after = [shown(bt), shown(fg), shown(al)];
        m.destroy(); host.remove();
        return { during, after };
      `);
      ok(!r.thrown && same(r.during.map((x) => x.t), ['Sending…', 'Saving…', 'Retrying…']) && r.during.every((x) => x.busy === 'true' && x.spin) && r.during[0].ic === 0,
        'a busy button shows the spinner in the icon\'s place and its -ing word (button, form, an alert\'s action)', r.thrown || JSON.stringify(r.during));
      ok(!r.thrown && same(r.after.map((x) => x.t), ['Send report', 'Save', 'Retry']) && r.after.every((x) => x.busy === null && !x.spin) && r.after[0].ic === 1,
        'when it ends, the label and the icon come back', r.thrown || JSON.stringify(r.after));
      r = await evalJs(key, `
        const host = document.createElement('div'); document.getElementById('probe').appendChild(host);
        const m = CrundiNative.mount(host, { view: { type: 'stack', children: [{ type: 'button', id: 'b1', label: 'Run' }, { type: 'button', id: 'b2', label: 'Make' }, { type: 'button', id: 'b3', label: 'Tie' }, { type: 'button', id: 'b4', label: 'Agree' }] }, data: {}, now: 0, utc: true });
        await new Promise((r) => setTimeout(r, 50));
        for (const id of ['b1', 'b2', 'b3', 'b4']) m.preview(id, 'busy');
        const out = [...host.querySelectorAll('.wv-btn__t')].map((t) => t.textContent); m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && same(r, ['Running…', 'Making…', 'Tying…', 'Agreeing…']), 'the -ing word is Android\'s busyLabel, rule for rule (Run, Make, Tie, Agree)', r.thrown || JSON.stringify(r));

      // Audio that cannot play (F65): Android's line with Retry.
      const v9 = lv({ type: 'audio', title: 'Standup', src: 'https://127.0.0.1:1/missing.mp3' });
      r = await evalJs(key, mountJs(v9) + `
        host.querySelector('.wv-audio .ds-ib').click();
        let a = null; for (let i = 0; i < 40 && !a; i++) { await new Promise((r) => setTimeout(r, 100)); a = host.querySelector('.wv-audio__fail .ds-alert'); }
        const rb = a && a.querySelector('button');
        const out = { text: a ? a.querySelector('.ds-alert__t').textContent : '', retry: rb ? rb.textContent : '', icon: !!(rb && rb.querySelector('svg')), cls: rb ? rb.className : '', hidden: host.querySelector('.wv-audio__fail').hidden };
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && r.text === 'Could not play Standup: it could not be fetched' && /Retry/.test(r.retry) && r.hidden === false, 'an audio file that cannot play says "Could not play <title>: <reason>" with Retry', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.icon && /ds-btn--sm/.test(r.cls) && !/ds-btn--(ghost|primary|danger)/.test(r.cls), 'Retry is the small default button with the refresh icon', JSON.stringify(r));

      // Play and Pause: the player's label says what a press does, on the audio component and a kept recording's row.
      const v9b = lv({ type: 'stack', children: [{ type: 'audio', title: 'Tone', src: 'files/tone.wav' }, { type: 'mic', id: 'memo', label: 'Memo' }] });
      r = await evalJs(key, mountJs(v9b, `{ fileUrl: (ref) => '/tone.wav', store: { memo: { ref: 'files/1-a.webm', name: 'a.webm', size: 4044, mime: 'audio/wav', at: 1, seconds: 1 } } }`) + `
        const lab = (b) => b.getAttribute('aria-label');
        const wait = async (b, want) => { for (let i = 0; i < 40 && lab(b) !== want; i++) await new Promise((r) => setTimeout(r, 50)); return lab(b); };
        const out = {};
        for (const [k, b] of [['audio', host.querySelector('.wv-audio .ds-ib')], ['row', host.querySelector('.wv-file .ds-ib')]]) {
          const before = lab(b); b.click(); const during = await wait(b, 'Pause'); const ended = await (async () => { for (let i = 0; i < 120 && lab(b) !== 'Play'; i++) await new Promise((r) => setTimeout(r, 50)); return lab(b); })();
          out[k] = [before, during, ended];
        }
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && same(r.audio, ['Play', 'Pause', 'Play']) && same(r.row, ['Play', 'Pause', 'Play']), 'the play button reads Pause while it plays and Play again when it ends (the audio component and a recording\'s row)', r.thrown || JSON.stringify(r));

      // A kept recording that cannot play says so in its row, with Retry.
      r = await evalJs(key, mountJs(lv({ type: 'mic', id: 'memo', label: 'Memo' }), `{ fileUrl: (ref) => '/missing.webm', store: { memo: { ref: 'files/1-a.webm', name: 'a.webm', size: 49152, mime: 'audio/webm', at: 1, seconds: 72 } } }`) + `
        host.querySelector('.wv-file .ds-ib').click();
        let a = null; for (let i = 0; i < 40 && !a; i++) { await new Promise((r) => setTimeout(r, 50)); a = host.querySelector('.wv-file > .wv-alert'); }
        const out = { text: a ? a.querySelector('.ds-alert__t').textContent : '', retry: !!(a && a.querySelector('button svg')), play: host.querySelector('.wv-file .ds-ib').getAttribute('aria-label') };
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && r.text === 'Could not play a.webm: it could not be fetched' && r.retry && r.play === 'Play', 'a recording that cannot play says "Could not play a.webm: …" in its row, with Retry', r.thrown || JSON.stringify(r));

      // The metric's icon on the label's line (F66): the value starts on the metric's edge with or without an icon.
      const v10 = lv({ type: 'stack', children: [
        { type: 'metric', label: 'CPU', icon: 'cpu', value: 75, spark: { values: 'a.s1' } },
        { type: 'metric', label: 'RAM', value: 41, spark: { values: 'a.s2' } },
        { type: 'metric', label: 'Disk', icon: 'hard-drive', iconAt: 'top', value: 9 }] });
      r = await evalJs(key, mountJs(v10, `{ data: { a: { s1: [1, 3, 2, 5], s2: [4, 2, 3, 1] } } }`) + `
        await new Promise((r) => requestAnimationFrame(r));
        const ms = [...host.querySelectorAll('.wv-metric')];
        const x = (el) => Math.round(el.getBoundingClientRect().left);
        const out = ms.map((e) => ({ edge: x(e), v: x(e.querySelector('.wv-metric__v')), ic: e.querySelector('.wv-metric__ic') ? (e.querySelector('.wv-metric__ic').parentElement.className) : '', sp: e.querySelector('.wv-spark') ? (() => { const s = e.querySelector('.wv-spark'), g = s.querySelector('svg'); return { cs: getComputedStyle(s).overflow, svgL: x(g) - x(s), svgR: Math.round(s.getBoundingClientRect().right - g.getBoundingClientRect().right) }; })() : null }));
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && r[0].v === r[0].edge && r[1].v === r[1].edge && /wv-metric__l/.test(r[0].ic), 'a metric\'s icon sits on its label\'s line, so the value starts on the metric\'s edge with or without one', r.thrown || JSON.stringify(r));
      ok(!r.thrown && /wv-metric--it/.test(r[2].ic) && r[2].v === r[2].edge, 'iconAt top keeps the icon above, on its own', JSON.stringify(r[2]));
      ok(!r.thrown && r[0].sp && r[0].sp.cs === 'hidden' && r[0].sp.svgL === 1 && r[0].sp.svgR === 1, 'the spark is inset by half its 2 px stroke and clipped at its own edges', JSON.stringify(r[0] && r[0].sp));

      // A microphone recording keeps its length: { ref, name, size, mime, at, seconds }, shown in its row.
      const v11 = lv({ type: 'mic', id: 'memo', label: 'Memo' });
      r = await evalJs(key, `
        // A microphone of our own (a tone through Web Audio), so the recorder runs headless.
        const ac = new AudioContext(); const osc = ac.createOscillator(); const dst = ac.createMediaStreamDestination(); osc.connect(dst); osc.start();
        const real = navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
        if (!navigator.mediaDevices) return { skip: 'no mediaDevices' };
        navigator.mediaDevices.getUserMedia = () => Promise.resolve(dst.stream);
        ` + mountJs(v11, `{ upload: (blob, o) => Promise.resolve({ ok: true, file: { ref: 'files/1-' + o.name, name: o.name, size: blob.size, mime: o.mime, at: 1 } }) }`) + `
        try {
          host.querySelector('.wv-mic__start').click();
          await new Promise((r) => setTimeout(r, 2300));
          const done = [...host.querySelectorAll('.wv-rec button')].find((b) => /Done/.test(b.textContent)); done.click();
          let row = null; for (let i = 0; i < 30 && !row; i++) { await new Promise((r) => setTimeout(r, 100)); row = host.querySelector('.wv-file:not(.is-uploading) .wv-file__s'); }
          const set = calls.filter((c) => c[0] === 'store.set').map((c) => c[1]).pop();
          return { set, row: row ? row.textContent : '' };
        } finally { osc.stop(); ac.close(); navigator.mediaDevices.getUserMedia = real; m.destroy(); host.remove(); }
      `);
      if (r && r.skip) console.log('  SKIP the recording check: ' + r.skip);
      else {
        const kept = r && r.set && r.set.value;
        ok(!r.thrown && kept && kept.ref && kept.name === 'recording.webm' && kept.mime && typeof kept.size === 'number' && kept.at === 1 && kept.seconds === 2,
          'a recording is kept as { ref, name, size, mime, at, seconds }', r.thrown || JSON.stringify(r));
        ok(!r.thrown && /^0:02 · \d/.test(r.row), 'its row shows the length before the size ("0:02 · 1.2 KB")', JSON.stringify(r.row));
      }
      r = await evalJs(key, mountJs(v11, `{ store: { memo: { ref: 'files/1-a.webm', name: 'a.webm', size: 49152, mime: 'audio/webm', at: 1, seconds: 72 } } }`) + `
        await new Promise((r) => setTimeout(r, 50));
        const out = [...host.querySelectorAll('.wv-file')].map((f) => ({ n: f.querySelector('.wv-file__n').textContent, s: f.querySelector('.wv-file__s').textContent, play: !!f.querySelector('.ds-ib') }));
        m.destroy(); host.remove(); return out;
      `);
      ok(!r.thrown && r.length === 1 && r[0].n === 'a.webm' && r[0].s === '1:12 · 48 KB' && r[0].play, 'a kept recording is the capture row: play, the name, "1:12 · 48 KB", remove', r.thrown || JSON.stringify(r));

      // A when-rule (F252): copies of one widget play once per change, and a rule that turns true, false and true again
      // with no data change between plays again (each copy counts its own false-to-true turns, in step).
      r = await evalJs(key, `
        const said = [];
        const mk = () => { const host = document.createElement('div'); document.getElementById('probe').appendChild(host);
          const m = CrundiNative.mount(host, { view: ${JSON.stringify(lv({ type: 'text', text: 'x' }))}, data: {}, widget: 'P/when-test', when: [{ if: { path: 'store.on', eq: true }, do: { kind: 'speak', text: 'On' } }],
            speak: (t) => { said.push(t); return Promise.resolve(false); }, call: () => Promise.resolve({ ok: true }) });
          return { m, host }; };
        const a = mk(), b = mk();
        const both = (fn) => { fn(a.m); fn(b.m); };
        both((m) => m.data('a', { n: 1 }, '', 7));
        both((m) => m.store({ on: false }));
        await new Promise((r) => setTimeout(r, 30));
        both((m) => m.store({ on: true })); await new Promise((r) => setTimeout(r, 30));
        const once = said.length;
        both((m) => m.store({ on: false })); await new Promise((r) => setTimeout(r, 30));
        both((m) => m.store({ on: true })); await new Promise((r) => setTimeout(r, 30));
        const twice = said.length;
        a.m.destroy(); b.m.destroy(); a.host.remove(); b.host.remove();
        return { once, twice };
      `);
      ok(!r.thrown && r.once === 1 && r.twice === 2, 'a when-rule: two copies play once for one turn, and a turn back to true with no data change plays again', r.thrown || JSON.stringify(r));

      // How often a rule has played after each step, for copies opened, closed and told in any order (when.json).
      for (const c of readJson(...FX, 'when.json').cases) {
        r = await evalJs(key, `
          const c = ${JSON.stringify(c)}, said = [], on = {}, got = [];
          for (const s of c.steps) {
            if (s.open) {
              const host = document.createElement('div'), data = {}, revs = {}; document.getElementById('probe').appendChild(host);
              for (const [k, v] of Object.entries(s.open.data || {})) { data[k] = v.value; if (v.rev !== undefined) revs[k] = v.rev; }
              on[s.copy] = { host, m: CrundiNative.mount(host, { view: ${JSON.stringify(lv({ type: 'text', text: 'x' }))}, data, revs, store: s.open.store || {}, widget: 'P/' + c.name, when: [{ if: c.if, do: { kind: 'speak', text: 'On' } }],
                speak: (t) => { said.push(t); return Promise.resolve(true); }, call: () => Promise.resolve({ ok: true }) }) };
            } else if (s.close) { on[s.copy].m.destroy(); on[s.copy].host.remove(); delete on[s.copy]; }
            else if (s.store) on[s.copy].m.store(s.store);
            else on[s.copy].m.data(s.data.name, s.data.value, '', s.data.rev);
            await new Promise((r) => setTimeout(r, 5)); got.push(said.length);
          }
          for (const x of Object.values(on)) { x.m.destroy(); x.host.remove(); }
          return got;
        `);
        const want = c.steps.map((x) => x.plays);
        ok(!r.thrown && same(r, want), 'when.json: ' + c.name, r.thrown || 'played ' + JSON.stringify(r) + ', not ' + JSON.stringify(want));
      }

      // An uploading row has Remove (F256), as Android's pending row: it stops the request and the row goes; the
      // answer that comes after it keeps nothing.
      r = await evalJs(key, mountJs(lv({ type: 'file', id: 'doc', label: 'Doc' }), `{ upload: (blob, o) => { window.__sig = o.signal; return new Promise((res) => { window.__res = res; }); } }`) + `
        const inp = host.querySelector('input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File(['x'.repeat(2000)], 'notes.txt', { type: 'text/plain' }));
        inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 30));
        const row = host.querySelector('.wv-file.is-uploading'); const rm = row && row.querySelector('.wv-file__rm');
        const order = row ? [...row.children].map((e) => e.className.baseVal !== undefined ? e.className.baseVal : e.className) : [];
        if (rm) rm.click();
        const aborted = !!(window.__sig && window.__sig.aborted), left = host.querySelectorAll('.wv-file').length;
        window.__res({ ok: true, file: { ref: 'files/1-notes.txt', name: 'notes.txt', size: 2000, mime: 'text/plain', at: 1 } });
        await new Promise((r) => setTimeout(r, 30));
        const set = calls.filter((c) => c[0] === 'store.set').length, after = host.querySelectorAll('.wv-file').length;
        m.destroy(); host.remove(); return { rm: !!rm, order, aborted, left, set, after };
      `);
      ok(!r.thrown && r.rm && r.aborted && r.left === 0 && r.after === 0 && r.set === 0, 'an uploading row has Remove: it aborts the upload, the row goes, and the late answer keeps nothing', r.thrown || JSON.stringify(r));

      // ─── What is on its way (24 Dec 2026): the drawing pad, a form that waits, files dropped and pasted ───
      // window.__up: the uploads asked for, each answered by hand; pen(): a line on the pad; inked(): whether the pad has any.
      const UP = `{ upload: (blob, o) => new Promise((res) => { window.__up.push({ blob, o, name: o.name, size: blob.size, aborted: () => o.signal.aborted, keep: (ref) => res({ ok: true, file: { ref: ref || 'files/' + window.__up.length + '-' + o.name, name: o.name, size: blob.size, mime: o.mime, at: 1 } }), fail: () => res({ ok: false, error: 'the server cannot be reached' }) }); }) }`;
      const PEN = `
        window.__up = []; const up = window.__up, wait = (ms) => new Promise((r) => setTimeout(r, ms)), saved = (k) => calls.filter((c) => c[0] === 'store.set' && c[1].key === k).map((c) => c[1].value);
        const cv = host.querySelector('.wv-pad__c'); if (cv) cv.setPointerCapture = () => {};
        const point = (type, x, y) => { const r = cv.getBoundingClientRect(); cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: r.left + r.width * x, clientY: r.top + r.height * y })); };
        const pen = (y) => { point('pointerdown', 0.2, y); point('pointermove', 0.8, y); point('pointerup', 0.8, y); };
        const inked = () => cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data.some((v, i) => i % 4 === 3 && v > 0);
        const press = (t) => [...host.querySelectorAll('button')].find((b) => b.getClientRects().length && b.textContent.trim() === t).click();
        const rows = () => [...host.querySelectorAll('.wv-file')].map((f) => (f.classList.contains('is-uploading') ? 'going ' : f.classList.contains('is-failed') ? 'failed ' : '') + f.querySelector('.wv-file__n').textContent);
        const give = (names) => { const dt = new DataTransfer(); for (const n of names) dt.items.add(new File(['12345'], n, { type: n.endsWith('.txt') ? 'text/plain' : n.endsWith('.png') ? 'image/png' : '' })); return dt; };
        const choose = (names, inp = host.querySelector('input[type=file]')) => { inp.files = give(names).files; inp.dispatchEvent(new Event('change', { bubbles: true })); };
        const said = () => [...host.querySelectorAll('.wv-fld__err')].filter((e) => !e.hidden).map((e) => e.querySelector('.wv-fld__errt').textContent), busy = () => host.querySelector('.wv-form__go, .wv-btn').getAttribute('aria-busy') === 'true';
        const done = () => { m.destroy(); host.remove(); };
      `;
      const pad = lv({ type: 'draw', id: 'sketch', label: 'Sketch' });
      r = await evalJs(key, mountJs(pad, UP) + PEN + `
        const out = {};
        pen(0.3); await wait(1500); out.going = [up.length, rows().join(), inked()].join();
        press('Clear'); out.stopped = up[0].aborted(); up[0].keep(); await wait(50);
        out.after = [rows().join(), inked(), JSON.stringify(saved('sketch').filter((v) => v)), host.querySelector('.wv-pad__under').hidden].join();
        // Before its picture was even made, and as it is being made.
        pen(0.3); press('Clear'); await wait(1400); out.early = up.length;
        pen(0.3); await wait(1190); for (let i = 0; i < 40 && up.length < 2; i++) { press('Clear'); await wait(1); } await wait(200);
        out.late = [inked(), up.slice(1).every((u) => u.aborted())].join();
        // A kept one: Clear takes its row too.
        pen(0.3); await wait(1500); up[up.length - 1].keep('files/k.png'); await wait(50); out.kept = [rows().join(), saved('sketch').pop().ref].join();
        press('Clear'); await wait(50); out.cleared = [rows().join(), JSON.stringify(saved('sketch').pop()), inked()].join();
        done(); return out;
      `);
      ok(!r.thrown && r.going === '1,going drawing.png,true' && r.stopped === true && r.after === ',false,[],true', 'a drawing cleared while it goes up stays cleared: the upload stops and its late answer keeps nothing', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.early === 1 && r.late === 'false,true', '  cleared before its picture is made, or while it is, it is not sent', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.kept === 'drawing.png,files/k.png' && r.cleared === ',null,false', '  a kept one goes with its row', r.thrown || JSON.stringify(r));

      r = await evalJs(key, mountJs(pad, UP) + PEN + `
        const out = {};
        pen(0.3); await wait(1500); up[0].keep('files/a.png'); await wait(50); out.one = saved('sketch').pop().ref;
        press('Undo'); await wait(1400); out.none = [JSON.stringify(saved('sketch').pop()), up.length, rows().join(), inked()].join();
        const n = saved('sketch').length; press('Undo'); await wait(1400); out.nothing = [saved('sketch').length - n, up.length].join();
        // A new drawing takes the place of one on its way, and one drawn over it later wins though the first answers last.
        pen(0.3); await wait(1500); pen(0.6); await wait(1500); out.two = [up.length, up[1].aborted(), rows().join()].join();
        up[2].keep('files/c.png'); up[1].keep('files/b.png'); await wait(50); out.last = [saved('sketch').pop().ref, rows().join()].join();
        // Its row taken away: the pad is empty too. One saved elsewhere is what the pad shows.
        host.querySelector('.wv-file .ds-ib').click(); await wait(30); out.taken = [JSON.stringify(saved('sketch').pop()), inked()].join();
        pen(0.3); await wait(1500); up[3].keep('files/d.png'); await wait(50); m.store({ sketch: { ref: 'files/theirs.png', name: 'theirs.png', size: 1, mime: 'image/png' } }); await wait(30); out.theirs = [rows().join(), inked()].join();
        done(); return out;
      `);
      ok(!r.thrown && r.one === 'files/a.png' && r.none === 'null,1,,false' && r.nothing === '0,1', 'undoing the last stroke empties the saved drawing; with nothing to undo nothing is sent', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.two === '3,true,going drawing.png' && r.last === 'files/c.png,drawing.png', '  a later drawing takes the place of one on its way', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.taken === 'null,false' && r.theirs === 'theirs.png,false', '  the pad shows what its key holds: taken away it is empty, another\'s takes its place', r.thrown || JSON.stringify(r));

      const send = lv({ type: 'form', id: 'f', reset: true, submit: { label: 'Send', action: { kind: 'emit', name: 'go', payload: { doc: '{{store.f.doc.name}}', sign: '{{store.f.sign.name}}' } } },
        children: [{ type: 'input', id: 'who', label: 'Who' }, { type: 'file', id: 'doc', label: 'Document', required: true }, { type: 'draw', id: 'sign', label: 'Sign here' }] });
      r = await evalJs(key, mountJs(send, UP) + PEN + `
        const out = {}, sent = () => calls.filter((c) => c[0] === 'emit').map((c) => [c[1].payload.doc, c[1].payload.sign].join('+')).join();
        press('Send'); await wait(20); out.first = [said().join('|'), sent(), busy()].join();
        choose(['a.txt']); await wait(20); pen(0.4); press('Send'); await wait(300);
        // The drawing is sent up at once, not a moment after its last stroke.
        out.waits = [busy(), sent(), up.map((u) => u.name).join('+'), rows().join('+')].join();
        up[0].keep('files/a.txt'); await wait(50); out.still = [busy(), sent()].join();
        up[1].keep('files/s.png'); await wait(100); out.went = [busy(), sent()].join();
        out.reset = [rows().join(), inked(), saved('f').length].join();
        // One that does not get there: the form stays, says so, and is not sent.
        choose(['b.txt']); await wait(20); press('Send'); await wait(20); up[2].fail(); await wait(50);
        out.failed = [busy(), sent(), rows().join(), host.querySelector('.wv-file .wv-alert__t, .wv-file .ds-alert__t').textContent, document.activeElement === host.querySelector('.wv-file__choose')].join();
        press('Retry'); await wait(20); up[3].keep('files/b.txt'); await wait(50); press('Send'); await wait(80); out.again = [sent(), rows().join()].join();
        // Taken away while the form waits: it goes on, and asks for one.
        choose(['c.txt']); await wait(20); press('Send'); await wait(20); host.querySelector('.wv-file__rm').click(); await wait(50); out.gone = [busy(), said().join('|'), sent()].join();
        done(); return out;
      `);
      ok(!r.thrown && r.first === 'Add one first,,false' && r.waits === 'true,,a.txt+drawing.png,going a.txt+going drawing.png' && r.still === 'true,' && r.went === 'false,a.txt+drawing.png', 'a form waits, busy, for a file and a drawing on their way, then is sent once with both', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.reset === ',false,1', 'a form that empties itself empties the pad and its files\' rows too', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.failed === 'false,a.txt+drawing.png,failed b.txt,Could not upload b.txt: the server cannot be reached. Check the connection and try again,true' && r.again === 'a.txt+drawing.png,b.txt+,', '  one that failed keeps the form, says why and has the keys; sent again it goes', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.gone === 'false,Add one first,a.txt+drawing.png,b.txt+', '  one taken away meanwhile is not waited for', r.thrown || JSON.stringify(r));

      // What is typed or chosen while a form goes stays; reset empties a file on its way.
      const slow = lv({ type: 'form', id: 'f', reset: true, submit: { label: 'Send', action: { kind: 'emit', name: 'go' } }, children: [{ type: 'input', id: 'a', label: 'A' }, { type: 'input', id: 'b', label: 'B' }] });
      r = await evalJs(key, mountJs(slow, `{ call: (op, args) => { calls.push([op, args]); return op === 'emit' ? new Promise((res) => { window.__go = res; }) : Promise.resolve({ ok: true }); } }`) + `
        const [a, b] = host.querySelectorAll('input'), type = (i, t) => { i.value = t; i.dispatchEvent(new Event('input', { bubbles: true })); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
        type(a, 'one'); type(b, 'two'); host.querySelector('.wv-form__go').click(); await wait(30); type(a, 'one more'); window.__go({ ok: true }); await wait(30);
        const out = [a.value, b.value].join(); m.destroy(); host.remove(); return { out };
      `);
      ok(!r.thrown && r.out === 'one more,', 'a form that empties itself keeps what was typed while it went', r.thrown || JSON.stringify(r));

      const tell = lv({ type: 'stack', children: [{ type: 'file', id: 'pic', label: 'Picture' }, { type: 'button', label: 'Tell', action: { kind: 'prompt', text: 'Look', attach: ['store.pic'] } }] }, { allow: ['prompt'] });
      r = await evalJs(key, mountJs(tell, UP) + PEN + `
        const asks = () => calls.filter((c) => c[0] === 'prompt').map((c) => (c[1].attach || []).join('+')).join();
        choose(['a.txt']); await wait(20); press('Tell'); await wait(20); const w = [asks(), busy()].join(); up[0].keep('files/a.txt'); await wait(50);
        const out = { w, sent: asks() }; done(); return out;
      `);
      ok(!r.thrown && r.w === ',true' && r.sent === 'files/a.txt', 'a prompt waits for a file it takes along', r.thrown || JSON.stringify(r));

      const many = lv({ type: 'file', id: 'docs', label: 'Files', multiple: true, accept: '.txt,image/*', maxSize: 300000 });
      r = await evalJs(key, mountJs(many, UP) + PEN + `
        const out = {}, zone = host.querySelector('.wv-fld--file .wv-fld__ctl'); let page = 0; const count = () => page++; for (const t of ['dragover', 'drop', 'paste']) document.addEventListener(t, count);
        const drag = (type, dt) => { const e = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }); zone.firstChild.dispatchEvent(e); return e.defaultPrevented; };
        const words = new DataTransfer(); words.setData('text/plain', 'x'); out.words = [drag('dragover', words), zone.classList.contains('is-drop')].join(); page = 0;
        out.over = [drag('dragover', give(['a.txt'])), zone.classList.contains('is-drop'), page].join();
        const big = give(['a.txt', 'run.exe', 'b.png']); big.items.add(new File(['x'.repeat(300001)], 'big.txt', { type: 'text/plain' }));
        out.drop = [drag('drop', big), zone.classList.contains('is-drop'), page]; await wait(20); out.drop = [out.drop, up.map((u) => u.name).join('+')].join(); out.refused = said().join('|');
        up[1].keep('files/b.png'); up[0].keep('files/a.txt'); await wait(50); out.kept = saved('docs').pop().map((f) => f.name).join('+'); out.stay = said().length;
        const paste = (dt) => { const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }); host.querySelector('.wv-file__choose').dispatchEvent(e); return e.defaultPrevented; };
        page = 0; out.text = [paste(words), page].join(); page = 0; out.paste = [paste(give(['image.png'])), page]; await wait(20); out.paste = [out.paste, up.length, said().length].join();
        up[2].keep('files/i.png'); await wait(50); out.all = saved('docs').pop().map((f) => f.name).join('+');
        for (const t of ['dragover', 'drop', 'paste']) document.removeEventListener(t, count); done(); return out;
      `);
      ok(!r.thrown && r.words === 'false,false' && r.over === 'true,true,0' && r.drop === 'true,false,0,a.txt+b.png' && r.kept === 'b.png+a.txt', 'files are dropped on a file field, which alone takes them; words are not', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.refused === 'Could not upload run.exe: it is not a kind this takes|Could not upload big.txt: it is larger than 293 KB' && r.stay === 2, '  each one refused says why, until the next choice', r.thrown || JSON.stringify(r));
      ok(!r.thrown && r.text === 'false,1' && r.paste === 'true,0,3,0' && r.all === 'b.png+a.txt+image.png', '  and pasted into it', r.thrown || JSON.stringify(r));

      // What is on its way when the widget closes is kept all the same; a form's is not.
      r = await evalJs(key, mountJs(lv({ type: 'stack', children: [{ type: 'draw', id: 'sketch', label: 'Sketch' }, { type: 'file', id: 'doc', label: 'Doc' }, { type: 'form', id: 'f', submit: { label: 'Send', action: { kind: 'save' } }, children: [{ type: 'file', id: 'in', label: 'In' }] }] }), UP) + PEN + `
        const ins = host.querySelectorAll('input[type=file]'); choose(['a.txt'], ins[0]); choose(['b.txt'], ins[1]); pen(0.3); await wait(20); done(); await wait(300);
        const out = { up: up.map((u) => u.name + ' ' + u.aborted()).join() }; for (const u of up) u.keep('files/' + u.name); await wait(50);
        out.kept = calls.filter((c) => c[0] === 'store.set').map((c) => c[1].key + ' ' + (c[1].value && c[1].value.ref)).sort().join(); return out;
      `);
      ok(!r.thrown && r.up === 'a.txt false,b.txt true,drawing.png false' && r.kept === 'doc files/a.txt,sketch files/drawing.png', 'a file or a drawing on its way is kept though the widget closes; a form\'s is stopped', r.thrown || JSON.stringify(r));

      // A drawing's token colours reach the picture (F104): read from the page's root, written in as #rrggbb, and
      // currentColor as the text colour (an <img> inherits nothing).
      r = await evalJs(key, mountJs(lv({ type: 'svg', alt: 'Box', svg: '<svg viewBox="0 0 40 20" width="40" height="20"><rect x="0" y="0" width="20" height="20" fill="series-1"/><rect x="20" y="0" width="20" height="20" fill="currentColor" stroke="bad"/></svg>' })) + `
        const img = host.querySelector('.wv-svg__i');
        for (let i = 0; i < 40 && !(img.complete && img.naturalWidth); i++) await new Promise((r) => setTimeout(r, 50));
        const raw = String(img.getAttribute('src') || ''); const src = decodeURIComponent(raw.slice(raw.indexOf(',') + 1));
        const want = getComputedStyle(document.documentElement).getPropertyValue('--series-1').trim();
        let px = null;
        try { const c = document.createElement('canvas'); c.width = 40; c.height = 20; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 40, 20); const d = g.getImageData(10, 10, 1, 1).data; const e = g.getImageData(30, 10, 1, 1).data; px = [[d[0], d[1], d[2], d[3]], [e[0], e[1], e[2], e[3]]]; } catch (e) { px = String(e.message); }
        m.destroy(); host.remove(); return { src, want, px };
      `);
      const hex = (x) => { const m2 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(x || ''); return m2 ? [1, 2, 3].map((i) => parseInt(m2[i], 16)) : null; };
      ok(!r.thrown && /^#[0-9a-f]{6}$/i.test(r.want) && r.src.includes('fill="' + r.want + '"') && r.src.includes('fill="#e7e8eb"') && r.src.includes('stroke="#d0736c"'),
        'a drawing\'s token names are written in as the page\'s #rrggbb values (series-1, bad), currentColor as --t1', r.thrown || JSON.stringify({ want: r.want, src: r.src && r.src.slice(0, 300) }));
      const near = (a, b) => Array.isArray(a) && b && a[3] > 200 && a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= 3);
      ok(!r.thrown && Array.isArray(r.px) && near(r.px[0], hex(r.want)) && near(r.px[1], [0xe7, 0xe8, 0xeb]), 'and the picture is drawn in those colours, not black', JSON.stringify(r.px));

      const errs = await errorsOf(key);
      ok(errs.length === 0, 'the probe page: no console error', errs.slice(0, 5).join('\n       '));
      await H({ type: 'browserClose', key });
    }

    // The pictures: every sample at 1440 and at 390.
    const shots = process.env.NATIVE_SHOTS;
    if (shots) {
      mkdirSync(shots, { recursive: true });
      let n = 0;
      for (const [w, mobile, tag] of [[1440, false, '1440'], [390, true, '390']]) {
        const k = 'nw-shot-' + w;
        const o = await H({ type: 'browserOpen', key: k, url: base + '/probe', width: w, height: 900, mobile, dpr: 1 });
        if (!o.ok) { ok(false, 'the picture page opens at ' + w, o.error); continue; }
        for (const a of articles) {
          await H({ type: 'browserNavigate', key: k, url: base + '/one?id=' + encodeURIComponent(a.id) });
          const hh = await evalJs(k, settle + ' return document.documentElement.scrollHeight;');
          const height = Math.min(8000, Math.max(300, Number(hh) || 900));
          await H({ type: 'browserResize', key: k, width: w, height });
          await evalJs(k, settle + ' return 1;');
          const s = await H({ type: 'browserScreenshot', key: k });
          if (s.ok) { writeFileSync(join(shots, a.id + '-' + tag + '.png'), Buffer.from(s.data, 'base64')); n++; }
          await H({ type: 'browserResize', key: k, width: w, height: 900 });
        }
        await H({ type: 'browserClose', key: k });
      }
      console.log('  (wrote ' + n + ' pictures to ' + shots + ')');
    }
  } finally {
    await headless.shutdown();
    server.close();
  }
}

process.env.HOME = realHome;
try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ }
console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} native widget (web) checks passed.` + (noBrowser ? ' The browser checks were SKIPPED (no headless browser): the web renderer is NOT verified here.' : ''));
process.exit(failed ? 1 : 0);
