/**
 * The /dev/style page's "Native widgets" section (docs/build/redesign-6.md 4.2 to 4.13, 6.1): every component of
 * native-schema.json drawn live by app/vendor/crundi-native-widgets.js from its sample in
 * scripts/fixtures/native-widgets/components/, in a slot frame at the section's width (wide), at 640 (medium) and at
 * 390 (narrow, the phone), then its states (empty, saving, saved, not saved, checked with an error, disabled,
 * uploading, upload failed, refused, preparing, the tooltip shown), then the worked examples.
 *
 * Every sample is data: a <script type="application/json" data-wv-sample> (the view the lint returns, the data, the
 * store, a fixed now in UTC) right before the frame's body; the renderer mounts each one when the page loads, with a
 * stub server that saves after a moment (or fails, for the "Not saved" sample). Nothing on the page ticks: the time is
 * fixed, so a countdown never counts and a chart's "now" never moves.
 *
 * Exports: nativeWidgetSamples() (the list, for the tests), nativeWidgetsSection({ tag }) (the section's HTML and the
 * renderer's script tag) and NATIVE_STYLE_CSS (the section's own layout: nws- classes on the new tokens).
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintNative, NATIVE_SCHEMA } from './widget-native.js';

const here = dirname(fileURLToPath(import.meta.url));
export const NATIVE_FIXTURES = join(here, '..', 'scripts', 'fixtures', 'native-widgets');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));
const clone = (v) => JSON.parse(JSON.stringify(v));

const INPUTS = ['input', 'choice', 'date', 'slider', 'switch', 'stepper', 'rating', 'color'];
const CAPTURES = ['file', 'draw', 'camera', 'mic'];
const GROUPS = [
  ['Layout', ['stack', 'row', 'grid', 'split', 'section', 'tabs', 'accordion', 'card', 'divider', 'form']],
  ['Content', ['text', 'heading', 'metric', 'kv', 'list', 'table', 'badge', 'progress', 'checklist', 'timeline', 'calendar', 'heatmap', 'countdown', 'log', 'code', 'image', 'icon', 'alert', 'empty', 'audio']],
  ['Charts', ['chart']],
  ['Diagrams', ['svg', 'graph']],
  ['Inputs', ['button', 'input', 'choice', 'date', 'slider', 'switch', 'stepper', 'rating', 'color', 'file', 'draw', 'camera', 'mic']],
  ['Downloads', ['download']],
];

/** Every component in the view, in order, with a stable id given to the ones a state sample needs to name. */
function components(view, out = []) {
  if (Array.isArray(view)) { for (const v of view) components(v, out); return out; }
  if (!view || typeof view !== 'object') return out;
  if (typeof view.type === 'string') out.push(view);
  for (const [k, v] of Object.entries(view)) if (k !== 'type' && v && typeof v === 'object') components(v, out);
  return out;
}

function giveIds(manifest) {
  const used = new Set(components(manifest.view).map((c) => c.id).filter(Boolean));
  let n = 0;
  for (const c of components(manifest.view)) {
    if (c.id || !['chart', 'button', 'download', 'audio', ...CAPTURES].includes(c.type)) continue;
    let id; do id = 'nws' + (++n); while (used.has(id));
    used.add(id); c.id = id;
  }
  return manifest;
}

/** One sample's spec, as the renderer mounts it. */
function specOf(fx, { frame = 'dock', manifest = fx.manifest, data = fx.data, errors, preview, check, fail, delay } = {}) {
  const lint = lintNative(manifest);
  if (!lint.ok) throw new Error(`the sample of ${fx.component || manifest.title} does not lint: ${lint.errors.map((e) => e.at + ': ' + e.message).join('; ')}`);
  const spec = {
    view: lint.view, when: lint.when || [], data: data || {}, store: fx.store || {}, storeDefaults: manifest.store || {}, state: manifest.state || {},
    now: fx.now, utc: true, context: { frame, platform: 'desktop' },
  };
  if (errors) spec.errors = errors;
  if (preview) spec.preview = preview;
  if (check) spec.check = check;
  if (fail) spec.fail = true;
  if (typeof delay === 'number') spec.delay = delay;
  return spec;
}

/** The states of one component's sample, beyond the sample itself. */
function statesOf(fx) {
  const m = giveIds(clone(fx.manifest));
  const all = components(m.view);
  const of = (types) => all.filter((c) => types.includes(c.type) && typeof c.id === 'string');
  const out = [];
  const t = fx.component;
  if (INPUTS.includes(t)) {
    const ins = of(INPUTS);
    const seq = ['saving', 'saved', 'failed', 'disabled', 'error'];
    const preview = {};
    ins.forEach((c, i) => { preview[c.id] = seq[i % seq.length]; });
    if (ins.length) out.push({ label: 'Saving, Saved, Not saved, disabled, checked', manifest: m, preview });
    const req = ins.filter((c) => c.required || c.min !== undefined || c.minLength !== undefined || c.pattern);
    if (req.length) out.push({ label: 'Checked, with its error', manifest: m, check: req.map((c) => c.id) });
  }
  if (CAPTURES.includes(t)) {
    const caps = of(CAPTURES);
    if (caps.length) out.push({ label: 'Uploading', manifest: m, preview: Object.fromEntries(caps.map((c) => [c.id, 'uploading'])) });
    if (caps.length) out.push({ label: 'Upload failed', manifest: m, preview: Object.fromEntries(caps.map((c) => [c.id, 'upload-failed'])) });
    if (t === 'camera' || t === 'mic') {
      out.push({ label: 'Refused: blocked in the browser', manifest: m, preview: Object.fromEntries(caps.map((c) => [c.id, 'refused'])) });
      out.push({ label: 'Refused: not a secure page', manifest: m, preview: Object.fromEntries(caps.map((c) => [c.id, 'insecure'])) });
    }
    if (caps.length) out.push({ label: 'Disabled', manifest: m, preview: Object.fromEntries(caps.map((c) => [c.id, 'disabled'])) });
  }
  if (t === 'download') {
    const d = of(['download']);
    out.push({ label: 'Preparing', manifest: m, preview: Object.fromEntries(d.map((c) => [c.id, 'busy'])) });
    out.push({ label: 'Saved', manifest: m, preview: Object.fromEntries(d.map((c) => [c.id, 'saved'])) });
    out.push({ label: 'Failed, with Retry', manifest: m, preview: Object.fromEntries(d.map((c) => [c.id, 'failed'])) });
  }
  if (t === 'button') {
    const b = of(['button']);
    out.push({ label: 'Busy', manifest: m, preview: Object.fromEntries(b.map((c) => [c.id, 'busy'])) });
    out.push({ label: 'Disabled', manifest: m, preview: Object.fromEntries(b.map((c) => [c.id, 'disabled'])) });
  }
  if (t === 'audio') {
    const au = of(['audio']);
    if (au.length) out.push({ label: 'Could not play, with Retry', manifest: m, preview: Object.fromEntries(au.map((c) => [c.id, 'failed'])) });
  }
  if (t === 'chart') out.push({ label: 'The tooltip shown (only while a pointer is over it)', manifest: m, preview: Object.fromEntries(of(['chart']).map((c) => [c.id, 'tip'])) });
  if (t === 'form') {
    const ids = of(INPUTS).map((c) => c.id);
    const req = all.find((c) => INPUTS.includes(c.type) && c.required);
    const f = all.find((c) => c.type === 'form');
    if (req && f) out.push({ label: 'Submitted with a field in error', manifest: m, check: f.id });
    if (ids.length) out.push({ label: 'Not saved', manifest: m, preview: { [ids[0]]: 'failed' } });
  }
  const sourced = JSON.stringify(fx.manifest.view).includes('demo.');
  if (sourced && !['input', 'choice', 'switch', 'slider', 'stepper', 'rating', 'color', 'date', 'button', 'divider', 'icon'].includes(t)) {
    out.push({ label: 'No data yet (empty)', manifest: fx.manifest, data: {} });
  }
  return out;
}

/** Every sample on the section, in the schema's order: { id, component, group, title, note, spec, states: [{ label, spec }] }. */
export function nativeWidgetSamples() {
  const dir = join(NATIVE_FIXTURES, 'components');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  const byType = new Map(files.map((f) => { const fx = readJson(join(dir, f)); return [fx.component, fx]; }));
  const out = [];
  for (const [group, types] of GROUPS) {
    for (const t of types) {
      const fx = byType.get(t);
      if (!fx) continue;
      byType.delete(t);
      out.push({
        id: 'nw-' + t, component: t, group, title: t, note: fx.$comment || '',
        spec: specOf(fx),
        states: statesOf(fx).map((s) => ({ label: s.label, spec: specOf(fx, s) })),
      });
    }
  }
  for (const [t, fx] of byType) out.push({ id: 'nw-' + t, component: t, group: 'Other', title: t, note: fx.$comment || '', spec: specOf(fx), states: [] });
  return out;
}

/** The worked examples (4.2), each in the frame its manifest names, and the chip's face when it has one. */
export function nativeWidgetExamples() {
  const dir = join(NATIVE_FIXTURES, 'examples');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
  return files.map((f) => {
    const fx = readJson(join(dir, f));
    const slot = fx.manifest.slot || 'dock';
    const frame = slot === 'chip' ? 'pop' : slot;
    const spec = specOf(fx, { frame });
    const lint = lintNative(fx.manifest);
    const chip = lint.chipView ? Object.assign({}, spec, { chip: true, chipView: lint.chipView, context: { frame: 'chip', platform: 'desktop' } }) : null;
    return { id: 'nwx-' + f.replace(/\.json$/, ''), title: fx.manifest.title || f, note: fx.$comment || '', slot, spec, chip };
  });
}

/** A sample as data the page's renderer mounts: < is escaped, so a value can never close the script. */
const sampleJson = (spec) => '<script type="application/json" data-wv-sample>' + JSON.stringify(spec).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + '</script>';

/** A slot frame (the card of 1.2: header, then the body and the view the widget mounts in, as the real frames have
 *  them, so the body's inset is theirs). inert: a specimen on the style page, out of the tab order and focus-free. */
function frameOf(title, spec, { cls = '', meta = '', inert = false } = {}) {
  return '<div class="wf-card nws-frame' + (cls ? ' ' + cls : '') + '"' + (inert ? ' inert' : '') + '><div class="wf-head"><span class="wf-head__t">' + esc(title) + '</span>'
    + (meta ? '<span class="wf-head__meta">' + esc(meta) + '</span>' : '') + '</div>'
    + '<div class="wf-body">' + sampleJson(spec) + '<div class="wf-view"></div></div></div>';
}
const at = (label, inner, cls) => '<div class="nws-at ' + cls + '"><span class="nws-at__l">' + esc(label) + '</span>' + inner + '</div>';

/** The section, ready for the style page (and the renderer's script tag after it). inert (the style page): every
 *  specimen is out of the tab order and takes no focus, as the page's other specimens; the tests' own pages leave it
 *  off, to press and type in them. */
export function nativeWidgetsSection({ tag = () => '', inert = false } = {}) {
  const frame = (title, spec, o = {}) => frameOf(title, spec, Object.assign({ inert }, o));
  const samples = nativeWidgetSamples();
  const examples = nativeWidgetExamples();
  const comps = Object.keys(NATIVE_SCHEMA.components || {});
  const missing = comps.filter((c) => !samples.some((s) => s.component === c));
  let html = '<section class="dsp-sec" id="native-widgets">\n    <h2>Native widgets</h2>\n'
    + '    <p class="dsp-lead">Native widgets (phase 6b): a widget written as data, a view of components the host draws itself from the design system, on the web, the compact chat page and Android alike. Each component below is drawn live from its sample (scripts/fixtures/native-widgets/components), in a frame at this section\'s width, at 640 and at 390; options resolve by the width of each component\'s own container (narrow under 480, medium to 899, wide from 900), never the window. Then its states. Nothing here moves while it is still: the time is fixed, so nothing ticks.</p>\n';
  if (missing.length) html += '    <p class="dsp-note">No sample yet: ' + esc(missing.join(', ')) + '</p>\n';
  let group = '';
  for (const s of samples) {
    if (s.group !== group) {
      if (group) html += '    </div>\n';
      group = s.group;
      html += '    <h3 class="dsp-sub" id="nw-' + esc(group.toLowerCase()) + '">' + esc(group) + '</h3>\n    <div class="dsp-blocks">\n';
    }
    html += '      <article class="dsp-block dsp-block--wide" id="' + esc(s.id) + '"><h3>' + esc(s.title) + '</h3><p><span class="dsp-code">wv-' + esc(s.component) + '</span> ' + esc(s.note.replace(/^A sample of "[^"]+": /, '')) + '</p>'
      + '<div class="nws-widths">' + at('Wide', frame(s.title, s.spec), 'nws-at--wide') + at('Medium, 640', frame(s.title, s.spec), 'nws-at--640') + at('Narrow, 390 (the phone)', frame(s.title, s.spec), 'nws-at--390') + '</div>'
      + (s.states.length ? '<div class="nws-states">' + s.states.map((st) => at(st.label, frame(s.title, st.spec), 'nws-at--state')).join('') + '</div>' : '')
      + '</article>\n';
  }
  if (group) html += '    </div>\n';
  html += '    <h3 class="dsp-sub" id="nw-examples">The worked examples</h3>\n    <div class="dsp-blocks">\n';
  for (const x of examples) {
    html += '      <article class="dsp-block dsp-block--wide" id="' + esc(x.id) + '"><h3>' + esc(x.title) + '</h3><p><span class="dsp-code">' + esc(x.slot) + '</span> ' + esc(x.note) + '</p>'
      + (x.chip ? '<div class="nws-chips">' + at('Its chip', '<span class="wf-chips"' + (inert ? ' inert' : '') + '><span class="wf-chip wf-chip--face">' + sampleJson(x.chip) + '<span class="wf-chip__face"></span></span></span>', 'nws-at--chip') + '</div>' : '')
      + '<div class="nws-widths">' + at('Wide', frame(x.title, x.spec), 'nws-at--wide') + at('Narrow, 390 (the phone)', frame(x.title, x.spec), 'nws-at--390') + '</div></article>\n';
  }
  html += '    </div>\n';
  html += '    <h3 class="dsp-sub" id="nw-failed">The failed state</h3>\n    <div class="dsp-blocks"><article class="dsp-block" id="nw-failed-state"><h3>A view that cannot be drawn</h3><p><span class="dsp-code">wv-failed</span> What every client shows when the lint refused the view: the reason, in the body; the frame stays.</p>'
    + frame('Broken widget', { view: null, data: {}, now: '2026-12-19T12:00:00Z', utc: true, context: { frame: 'dock' } }, { cls: 'nws-frame--fit' }) + '</article></div>\n';
  html += '  </section>\n';
  html += '<script src="/vendor/crundi-native-widgets.js?v=' + esc(tag('crundi-native-widgets.js')) + '"></script>\n';
  return html;
}

/** The section's own layout (the frames side by side, at their widths); the samples themselves are wv- and ds-. */
export const NATIVE_STYLE_CSS = `
.nws-widths { display: flex; flex-direction: column; gap: var(--s-4); }
.nws-widths > .nws-at--640, .nws-widths > .nws-at--390 { display: inline-flex; }
.nws-states, .nws-chips { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--s-4); margin-top: var(--s-4); }
.nws-at { display: flex; flex-direction: column; gap: var(--s-1); min-width: 0; }
.nws-at__l { font-size: 12px; line-height: 1.5; color: var(--t3); }
.nws-at--640 { width: 640px; max-width: 100%; }
.nws-at--390, .nws-at--state { width: 390px; max-width: 100%; }
.nws-frame { width: 100%; max-width: none; margin: 0; }
.nws-frame--fit { width: 390px; max-width: 100%; }
`;
