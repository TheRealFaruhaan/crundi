// operations.mjs's "panels" section: run(T, t) with T from t.begin('ops') (test/lib.mjs).
//
// Widgets against the test server: made with the same MCP calls Claude
// makes (widget_open, widget_set_data), then the tab, its bar and panes,
// the frame and its bridge (new data posted, not a reload), "…" by place,
// Keep, a chip's popover and its list, the workbench's chooser and pane,
// an approval said in its line, an inline card, failed and did not start,
// close and delete in the web's words; then
// the pages' lifetimes (93a92872): a global widget's one copy across
// projects, the settings applied at once, the cap, the warm browser.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { relaunch } from '../desktop/drawer.mjs';

export async function run(T, t) {
  const r = await T.act('ping');
  t.check('panels: the area answers', r.ok, r);

  const port = new URL(T.SERVER).port;
  const keyFile = `/tmp/crundi-devtest-${port}/data/.api-key`;
  const KEY = existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : '';
  t.check('panels: the server\'s MCP key', !!KEY, keyFile);
  const mcp = (tool, args) => fetch(T.SERVER + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY }, body: JSON.stringify({ tool, args }) }).then((x) => x.json()).catch((e) => ({ ok: false, error: String(e) }));
  const mine = (p) => p.areas.ops.panels;
  const view = (p, key) => mine(p).views?.[key];
  const ID = 'build-board';
  const TAB = `wg|tab|demo|${ID}`;
  // Without the browser host (the Desktop area's, web.rs) a copy cannot be
  // drawn: it says so ("The browser did not start…"); the rest is checked
  // the same, and what needs a page (paint, the bridge, sizes) is skipped.
  const web = !!(await T.mine()).panels.browser;
  if (!web) console.log('     (no browser host: copies are checked for the "browser did not start" state; the bridge, paint and sizes skipped)');
  const drawn = (v) => web ? (v && v.state === 'ready' && v.live && v.painted && v.msgs > 0) : (v && v.state === 'error' && /browser did not start/.test(v.error));
  const shown = (v) => web ? v?.painted : drawn(v);

  // ── Empty ──
  await T.ui('tab', 'panels');
  await T.until('panels: the empty tab', (p) => p.currentTab === 'panels' && mine(p).loaded && mine(p).widgets.length === 0);
  await T.snap('panels-empty');

  // ── A widget, as Claude opens one ──
  // On ready it says what it shows (a toast: the bridge out), and its height.
  const html = (v) => `<div class="card" style="padding:12px"><h3 style="margin:0 0 8px">Build board ${v}</h3>`
    + '<p>Status: <b data-bind="status" data-empty="none"></b></p>'
    + '<div style="height:120px;border-radius:8px;background:linear-gradient(90deg,#6366f1,#22c55e)"></div></div>'
    + '<script>crundi.ready(function(){ crundi.toast("status: " + crundi.data.status); });</script>';
  const open1 = await mcp('widget_open', { alias: 'demo', id: ID, title: 'Build board', slot: 'tab', html: html('v1'), data: { status: 'starting' } });
  t.check('panels: widget_open made it', open1.ok !== false, open1);
  await T.until('panels: the list has it, selected', (p) => mine(p).widgets.some((w) => w.id === ID) && mine(p).selected === ID);
  const ready = await T.until('panels: its frame loads, paints and talks (ready, height)', (p) => {
    return drawn(view(p, TAB));
  }, 30000);
  if (web) await T.until('panels: the bridge out: the panel\'s toast', (p) => String(p.toast?.text || p.toast || '').includes('status: starting'), 15000);
  await T.snap('panels-tab');

  // ── Live data (W7): posted to the page, never a reload; what was typed stays ──
  const evalIn = async (key, code) => {
    await T.act('panels-eval', key, code);
    for (const end = Date.now() + 8000; Date.now() < end;) { const r = await T.act('panels-eval-result'); if (r.value !== null && r.value !== undefined) return r.value; await t.sleep(60); }
    return undefined;
  };
  const loads0 = ready ? view(ready, TAB).loads : 0;
  const posts0 = ready ? view(ready, TAB).posts : 0;
  if (web) t.check('panels: something typed in the page', await evalIn(TAB, "(function(){var i=document.createElement('input');i.id='typed';i.value='kept words';document.body.appendChild(i);return i.value;})()") === 'kept words');
  const set = await mcp('widget_set_data', { alias: 'demo', id: ID, source: 'status', value: 'passing' });
  t.check('panels: widget_set_data', set.ok !== false, set);
  await T.until('panels: new data is posted to the page, not loaded again', (p) => web ? view(p, TAB)?.posts > posts0 && view(p, TAB)?.loads === loads0 : true, 20000);
  if (web) {
    let shows = '';
    for (const end = Date.now() + 10000; shows !== 'passing' && Date.now() < end;) { shows = await evalIn(TAB, "document.querySelector('[data-bind=status]').textContent"); if (shows !== 'passing') await t.sleep(200); }
    t.check('panels: …the page shows the new value', shows === 'passing', shows);
    t.check('panels: …and what was typed in it stays', await evalIn(TAB, "document.getElementById('typed') && document.getElementById('typed').value") === 'kept words');
    t.check('panels: …still the same load', (await T.mine()).panels.views[TAB].loads === loads0);
  }

  // ── A new version (Claude edits it), then History and Restore ──
  await mcp('widget_open', { alias: 'demo', id: ID, html: html('v2') });
  await T.act('panels-pane', 'history');
  await T.until('panels: History lists the versions', (p) => mine(p).pane === 'history' && mine(p).versionsState === 'list' && mine(p).versions.length >= 2);
  await T.snap('panels-history');
  const v1 = (await T.mine()).panels.versions.slice(-1)[0];
  await T.act('panels-restore', ID, v1);
  // (F115: the restored page reloads and its bridge's "status: …" toast soon
  // replaces "Restored v1": watch for the toast on its own, from the act on,
  // then for the pane, not both in one reading.)
  {
    const toastOf = (p) => String(p.toast?.text || p.toast || '');
    let said = false;
    for (const end = Date.now() + 10000; !said && Date.now() < end;) { said = toastOf(await T.props()).includes('Restored v' + v1); if (!said) await t.sleep(40); }
    t.check('panels: Restore says so', said);
    await T.until('panels: …and goes back to the widget', (p) => mine(p).pane === '');
  }

  // ── Checks: none run yet ──
  await T.act('panels-pane', 'checks');
  await T.until('panels: Checks says no check has run', (p) => mine(p).checksState === 'none');
  await T.snap('panels-checks');
  await T.act('panels-pane', '');

  // ── "…" by place, in the web's order ──
  const rowsAt = async (place) => ((await T.act('panels-more-rows', ID, place)).rows || []).map((r) => r.id).join(',');
  t.check('panels: "…" in the tab: Move to, Open in the Widgets tab, Keep', await rowsAt('tab') === 'move,tab,keep', await rowsAt('tab'));
  t.check('panels: "…" inline: Move to, Open as a pane, Open in the Widgets tab', await rowsAt('inline') === 'move,pane,tab', await rowsAt('inline'));
  t.check('panels: "…" docked: Collapse there too', await rowsAt('dock') === 'move,fold,tab,keep', await rowsAt('dock'));

  // ── Keep, global and back ──
  await T.act('panels-keep', ID);
  await T.until('panels: Keep keeps it (stored as "pinned")', (p) => mine(p).widgets.find((w) => w.id === ID)?.lifecycle === 'pinned');
  t.check('panels: …"Kept" on its switch', ((await T.act('panels-more-rows', ID, 'tab')).rows || []).find((r) => r.id === 'keep')?.switch === true);
  await T.act('panels-scope', ID, 'true');
  await T.until('panels: Make global', (p) => mine(p).widgets.find((w) => w.id === ID)?.global === true && String(p.toast?.text || p.toast || '').includes('Now global'));
  await T.act('panels-scope', ID, 'false');
  await T.until('panels: back in this project only', (p) => mine(p).widgets.find((w) => w.id === ID)?.global === false);

  // ── The top bar chip and its popover: the widget, then the list ──
  await T.act('panels-more', ID, 'tab', 'slot:chip');
  await T.until('panels: Move to › Top bar', (p) => mine(p).widgets.find((w) => w.id === ID)?.place === 'chip');
  await T.act('panels-chip', ID);
  await T.until('panels: the chip\'s popover shows the widget', (p) => mine(p).pop === ID && shown(view(p, `wg|pop|demo|${ID}`)), 30000);
  await T.snap('panels-pop');
  await T.act('panels-pop-list');
  await T.until('panels: "All top bar widgets": the list', (p) => mine(p).pop === '' && mine(p).popList === true && (p.renders?.['widget-pop'] || 0) > 0);
  await T.snap('panels-pop-list');
  await T.act('panels-pop-close');
  await T.until('panels: the popover closes', (p) => mine(p).pop === '' && mine(p).popList === false);

  // ── The workbench: the chooser, then the widget in its pane ──
  await T.act('panels-more', ID, 'pop', 'slot:tab');
  await T.until('panels: back to the tab only', (p) => mine(p).widgets.find((w) => w.id === ID)?.slot === 'tab');
  await T.ui('tab', 'workbench');
  await T.act('panels-add-pane');
  await t.sleep(1500);
  await T.snap('panels-chooser');
  // The pane the "+" menu's Widget made (the workbench keys them panel:widget:<n>): pick into it, as a click in its chooser does.
  const pane = (await T.props()).panes.filter((k) => k.startsWith('panel:widget')).pop();
  t.check('panels: an empty Widget pane with its chooser', !!pane, (await T.props()).panes);
  await T.act('panels-pick', pane || 'panel:widget', ID);
  await T.until('panels: picked: the widget is a workbench pane', (p) => mine(p).widgets.find((w) => w.id === ID)?.place === 'cell' && mine(p).picked[pane] === ID && shown(view(p, `wg|cell|demo|${ID}`)), 30000);
  await T.snap('panels-cell');
  const cells = await T.act('panels-cells');
  t.check('panels: cell_ids() lists it for the workbench', cells.cells?.includes(ID), cells);
  t.check('panels: "…" of its pane: the frame\'s rows', await rowsAt('cell') === 'move,tab,keep', await rowsAt('cell'));
  // Still: nothing drawn in 3 s. The pane's own copy of the page says "status: …"
  // in a toast when it is ready (its script above), sometimes after the picture
  // cleared the toasts: a toast still up leaves within the 3 s (4 frames of the
  // toast layer), so the screen is still once it is gone.
  const toastUp = async () => { const p = await T.state(); return !!String(p.toast?.text || p.toast || ''); };
  let still = false;
  for (let i = 0; i < 3 && !still; i++) { await T.until('panels: the pane\'s toast is gone', (p) => !String(p.toast?.text || p.toast || ''), 8000); still = (await T.settle()) && !(await toastUp()); }
  if (still) {
    const m = T.frames.mark(), s0 = await T.state(), r0 = s0.renders || {}, b0 = s0.areas?.desktop || {};
    await t.sleep(3000);
    // What drew, by its name, when anything did; and the page frames the app took meanwhile.
    const drew = Object.entries((await T.state()).renders || {}).map(([k, n]) => [k, n - (r0[k] ?? 0)]).filter(([, n]) => n > 0);
    const s1 = await T.state(), b1 = s1.areas?.desktop || {}, pumps = (b1.pumps ?? 0) - (b0.pumps ?? 0);
    // And the copies whose page said or drew anything meanwhile.
    const said = Object.entries(mine(s1).views || {}).map(([k, v]) => [k, v, mine(s0).views?.[k] || {}]).filter(([, v, u]) => ['msgs', 'height', 'chipW', 'painted', 'posts', 'w', 'h', 'state'].some((f) => v[f] !== u[f])).map(([k, v, u]) => ({ k, msgs: [u.msgs, v.msgs], height: [u.height, v.height], size: [u.w, u.h, v.w, v.h] }));
    t.check('panels: a widget pane on a still screen draws nothing in 3 s', T.frames.since(m).frames === 0, { ...T.frames.since(m), drew, said, pageFrames: (b1.browserHost?.frames ?? 0) - (b0.browserHost?.frames ?? 0), pumps, why: (b1.pumpWhy || []).slice(-Math.max(1, pumps)) });
  } else t.check('panels: a widget pane on a still screen draws nothing in 3 s', false, { why: 'it never came to rest (a toast, or frames, all along)' });

  // ── Approval: a command source asks first ──
  const GID = 'disk-gauge';
  const g = await mcp('widget_open', {
    alias: 'demo', id: GID, title: 'Disk gauge', slot: 'tab',
    html: '<div style="padding:12px">Disk: <b data-bind="disk" data-empty="waiting"></b></div>',
    manifest: { sources: { disk: { kind: 'command', run: 'echo 42%', every: 30 } } },
  });
  t.check('panels: a widget that needs approval', g.ok !== false, g);
  await T.ui('tab', 'panels');
  await T.act('panels-select', GID);
  const GK = `wg|tab|demo|${GID}`;
  if (web) {
    await T.until('panels: its approval line and "approve" badge', (p) => mine(p).widgets.find((w) => w.id === GID)?.needsGrant && view(p, GK)?.grant && view(p, GK)?.grantItems > 0, 30000);
    await T.snap('panels-grant');
    await T.act('panels-approve', GK);
    await T.until('panels: approved, said in the line', (p) => (view(p, GK)?.approved || view(p, GK)?.grant === false) && !mine(p).widgets.find((w) => w.id === GID)?.needsGrant, 20000);
    await T.until('panels: the line goes once it loads again', (p) => view(p, GK)?.grant === false && !view(p, GK)?.approved && view(p, GK)?.state === 'ready');

    // ── The inline card (as the chat log draws it under widget_open, slot inline) ──
    // While the widget is in a pane its card says so and holds no page (the web's widget-inline-pane).
    await T.act('panels-card', 'demo', ID, 'chat-x');
    const IK = `wg|inline:chat-x|demo|${ID}`;
    await t.sleep(800);
    t.check('panels: in a pane, the inline card has no page of its own', !view(await T.props(), IK), view(await T.props(), IK));
    await T.act('panels-more', ID, 'cell', 'slot:tab');
    await T.until('panels: out of the pane, to the tab', (p) => mine(p).widgets.find((w) => w.id === ID)?.slot === 'tab');
    await T.until('panels: the inline card sizes to its content', (p) => view(p, IK)?.painted && view(p, IK)?.measured && view(p, IK)?.height > 0, 30000);
    await T.snap('panels-inline');
    // One that cannot be loaded: the server's words, with Retry.
    await T.act('panels-card', 'demo', 'no-such-widget', 'chat-x');
    await T.until('panels: failed: "This widget could not be loaded"', (p) => view(p, 'wg|inline:chat-x|demo|no-such-widget')?.state === 'error', 20000);
    await T.snap('panels-failed');
    await T.act('panels-card', '', '', '');

    // ── A page that is not ready in 8 s did not start; ready later, the line goes ──
    const SID = 'slow-start';
    await mcp('widget_open', { alias: 'demo', id: SID, title: 'Slow start', slot: 'tab', html: '<script>var e=Date.now()+12000;while(Date.now()<e){}</script><div style="padding:12px">At last</div>' });
    await T.until('panels: the slow one listed', (p) => mine(p).widgets.some((w) => w.id === SID));
    await T.act('panels-select', SID);
    const SK = `wg|tab|demo|${SID}`;
    await T.until('panels: "This widget did not start" after 8 s', (p) => view(p, SK)?.stalled === true, 20000);
    await T.snap('panels-stalled');
    await T.until('panels: …and gone once it says ready', (p) => view(p, SK)?.ready === true && view(p, SK)?.stalled === false, 20000);
    await T.act('panels-delete', SID);
    await T.until('panels: the slow one: Delete asks', (p) => !!p.dialog);
    await T.dialog(true);
    await T.until('panels: the slow one deleted', (p) => !mine(p).widgets.some((w) => w.id === SID));
  } else {
    await T.until('panels: its "approve" badge', (p) => mine(p).widgets.find((w) => w.id === GID)?.needsGrant, 30000);
  }

  // ── Close, reopen, delete ──
  await T.act('panels-select', ID);
  await T.act('panels-close', ID);
  await T.until('panels: closed', (p) => mine(p).widgets.find((w) => w.id === ID)?.state === 'closed');
  await T.snap('panels-closed');
  await T.act('panels-reopen', ID);
  await T.until('panels: reopened', (p) => mine(p).widgets.find((w) => w.id === ID)?.state === 'open');
  await T.act('panels-delete', GID);
  await T.until('panels: Delete asks first, in the web\'s words', (p) => p.dialog && p.dialog.title === 'Delete “Disk gauge”?' && String(p.dialog.message || '') === 'Its source files go too. This cannot be undone.');
  await T.snap('panels-delete');
  await T.dialog(true);
  await T.until('panels: deleted', (p) => !mine(p).widgets.some((w) => w.id === GID));

  if (web) await lifetimes(T, t, { mcp, mine, view, drawn, ID });
}

// ── Web pages' lifetimes (93a92872) ──
async function lifetimes(T, t, { mcp, mine, view, drawn, ID }) {
  const prefs = (p) => mine(p).prefs;
  const clientJson = () => { try { return JSON.parse(readFileSync(join(T.configDir, 'client.json'), 'utf8')); } catch { return {}; } };

  // A global widget: one copy per place, the same page in another project.
  const GW = 'clock';
  const made = await mcp('widget_open', { alias: 'demo', id: GW, title: 'Clock', slot: 'tab', html: '<div style="padding:12px">Clock</div>' });
  t.check('lifetimes: a second widget', made.ok !== false, made);
  await T.ui('tab', 'panels');
  await T.until('lifetimes: listed', (p) => mine(p).widgets.some((w) => w.id === GW));
  await T.act('panels-scope', GW, 'true');
  await T.until('lifetimes: made global', (p) => mine(p).widgets.find((w) => w.id === GW)?.global === true);
  await T.act('panels-select', GW);
  const GK = `wg|tab|_global|${GW}`;
  let p = await T.until('lifetimes: a global widget\'s copy is keyed _global, not the project', (p) => drawn(view(p, GK)), 30000);
  const loads = p ? view(p, GK).loads : -1;
  const other = await T.api.http('POST', '/api/projects', { alias: 'other', name: 'Other', path: `${T.projDir}-other`, create: true });
  t.check('lifetimes: a second project', other.status < 300, other.body);
  await T.ui('select-project', 'other');
  await T.until('lifetimes: the other project open', (p) => p.project === 'other' && mine(p).project === 'other');
  await T.ui('tab', 'panels');
  await T.until('lifetimes: the global widget is listed there too', (p) => mine(p).loaded && mine(p).widgets.some((w) => w.id === GW));
  await T.act('panels-select', GW);
  p = await T.until('lifetimes: in the other project the same page, not loaded again', (p) => view(p, GK)?.painted && view(p, GK)?.loads === loads, 30000);
  t.check('lifetimes: …and no second copy of it', p && !Object.keys(mine(p).views).some((k) => k.endsWith(`|${GW}`) && k !== GK), p && Object.keys(mine(p).views));
  await T.ui('select-project', 'demo');
  await T.until('lifetimes: back in demo', (p) => p.project === 'demo' && mine(p).project === 'demo');
  await T.ui('tab', 'panels');

  // The settings: the defaults, then a change applied at once and kept in client.json.
  p = await T.props();
  t.check('lifetimes: by default 10 minutes, 5 pages, no warm browser', prefs(p)?.minutes === 10 && prefs(p)?.pages === 5 && prefs(p)?.warm === false, prefs(p));
  let r = await T.act('panels-prefs', '2', '3', '-');
  t.check('lifetimes: 2 minutes and 3 pages, at once', r.prefs?.graceSecs === 120 && r.prefs?.cap === 3, r);
  if (!process.env.CRUNDI_BROWSER_IDLE_SECS) t.check('lifetimes: …the browser\'s idle end never shorter', r.prefs?.hostIdleSecs >= 120, r);
  let cj = clientJson();
  t.check('lifetimes: …kept in client.json beside its other keys', cj.widgetPageMinutes === 2 && cj.widgetPages === 3 && cj.warmBrowser === false, cj);

  // The cap: at 1, the page seen longest ago (the clock, now off screen) is freed; never the one on screen.
  await T.act('panels-select', GW);
  await T.until('lifetimes: the clock on screen', (p) => view(p, GK)?.painted, 30000);
  await T.act('panels-select', ID);
  const TK = `wg|tab|demo|${ID}`;
  await T.until('lifetimes: the board on screen', (p) => view(p, TK)?.painted, 30000);
  await T.act('panels-prefs', '-', '1', '-');
  p = await T.until('lifetimes: past the cap the oldest off-screen page is freed, the one on screen kept', (p) => mine(p).live === 1 && view(p, TK)?.live && !view(p, GK)?.live, 15000);
  if (!p) { const q = await T.props(); console.log('     live', JSON.stringify(Object.entries(mine(q).views).filter(([, v]) => v.live).map(([k]) => k))); }
  await T.act('panels-select', GW);
  await T.until('lifetimes: shown again, it loads again', (p) => view(p, GK)?.painted && view(p, GK)?.loads > loads, 30000);
  r = await T.act('panels-prefs', '10', '5', '-');
  t.check('lifetimes: back to 10 minutes and 5 pages', r.prefs?.minutes === 10 && r.prefs?.pages === 5, r);

  // The rows, in Settings › Desktop App (drawn by the part, after today's rows).
  await T.ui('tab', 'settings');
  const r0 = ((await T.state()).renders || {})['widget-prefs'] || 0;
  await T.act('settings-open', 'desktop');
  await T.until('lifetimes: Settings › Desktop App shows the widget pages rows', (p) => (p.renders?.['widget-prefs'] || 0) > r0, 15000);
  await T.snap('settings-widget-pages');
  await T.act('settings-open', 'desktop', 'false');
  await T.ui('tab', 'panels');

  // The warm browser: kept in client.json; at the next start the browser is up with no page open.
  r = await T.act('panels-prefs', '-', '-', 'true');
  t.check('lifetimes: the warm browser on', r.prefs?.warm === true && r.prefs?.hostWarm === true && clientJson().warmBrowser === true, r);
  for (const id of [ID, GW]) {
    await T.act('panels-delete', id);
    await T.until(`lifetimes: ${id}: Delete asks first`, (p) => !!p.dialog);
    await T.dialog(true);
    await T.until(`lifetimes: ${id} deleted`, (p) => !mine(p).widgets.some((w) => w.id === id));
  }
  await T.ui('tab', 'workbench');
  const withNames = (s) => ({ ...s, currentTab: s.tab, currentProject: s.project });
  await relaunch(T, t);
  const u = T.until;
  T.until = (what, test, ms) => u(what, (s) => test(withNames(s)), ms);
  const BH = (p) => p.areas?.desktop?.browserHost || {};
  p = await T.until('lifetimes: with the warm browser on, the browser starts by itself after the window is up', (p) => BH(p).state === 'up' && BH(p).warm === true, 30000);
  t.check('lifetimes: …with no page open', p && Object.keys(mine(p).views || {}).length === 0, p && mine(p).views);
  r = await T.act('panels-prefs', '-', '-', 'false');
  t.check('lifetimes: the warm browser off again (as today: started for the first page, stopped when idle)', r.prefs?.warm === false && r.prefs?.hostWarm === false && clientJson().warmBrowser === false, r);

  const sleep = t.sleep;
  const of = (s, id) => (s.areas?.nativeWidgets || []).find((w) => w.id === id);
  const calm = async () => { await T.mouse('move', 5, 890); await T.ui('toasts-clear'); await T.settle(1200, 9000); };
  /** A control by its words, pressed as a person does. */
  const press = async (words) => {
    const b = await T.ui('find', words);
    if (!t.check(`"${words}" is on the screen`, b?.ok, b)) return null;
    await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2);
    await sleep(250);
    return b;
  };
  // ── The camera field (P1g), on the browser host's fake device (CRUNDI_TEST_PORT
  // gives it Chrome's own: a moving test picture, never this PC's camera) ──
  {
    const BH = (s) => s.areas?.desktop?.browserHost || {};
    /** All these words on the screen within `ms`. */
    const showing = async (what, words, ms = 20000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { let all = true; for (const w of words) all = all && !!(await T.ui('find', w))?.ok; if (all) return t.check(what, true) ?? true; await sleep(200); }
      return t.check(what, false, words) ?? false;
    };
    const m = { title: 'Shots', slot: 'tab', sources: {}, view: { type: 'stack', children: [
      { type: 'camera', id: 'pic', label: 'Photo' },
      { type: 'camera', id: 'clip', label: 'Clip', mode: 'video', maxSeconds: 3 },
    ] } };
    const r = await mcp('widget_open', { alias: 'demo', id: 'shots', title: 'Shots', slot: 'tab', manifest: m });
    t.check('a widget with two camera fields', r.ok !== false, r);
    await T.ui('tab', 'panels');
    await T.until('camera: listed', (p) => mine(p).widgets.some((w) => w.id === 'shots'));
    await T.act('panels-select', 'shots');
    await T.until('camera: it is read and on the screen', (s) => of(s, 'shots')?.loaded && of(s, 'shots')?.onScreen >= 1, 20000);
    await calm();
    await T.snap('operations', 'camera-before');
    const views0 = BH(await T.state()).views ?? 0;
    // A photo: the camera opens live, the shutter takes it, it is shown, Use keeps it.
    await press('Take a photo');
    await T.until('the camera is live: its page is open', (s) => of(s, 'shots')?.cameras === 1, 20000);
    await showing('…and its shutter stands over the picture', ['Take the photo']);
    await sleep(1200);
    await T.mouse('move', 5, 890);
    await T.snap('operations', 'camera-live');
    await press('Take the photo');
    await showing('taken: Retake and Use', ['Use', 'Retake'], 10000);
    await T.until('…and the light is off: no camera page open', (s) => of(s, 'shots')?.cameras === 0, 5000);
    await T.mouse('move', 5, 890);
    await T.snap('operations', 'camera-taken');
    await press('Use');
    let st = await T.until('Use: the photo is on the server', (s) => of(s, 'shots')?.store?.pic?.ref, 15000);
    const pic = st && of(st, 'shots').store.pic;
    t.check('a JPEG named photo.jpg', pic?.name === 'photo.jpg' && pic?.mime === 'image/jpeg', pic);
    await calm();
    await T.snap('operations', 'camera-used');
    // Opened, then Cancel: the light goes off.
    await press('Take a photo');
    await T.until('opened again', (s) => of(s, 'shots')?.cameras === 1, 20000);
    await showing('live again: Cancel', ['Cancel']);
    await press('Cancel');
    await T.until('Cancel: the light is off', (s) => of(s, 'shots')?.cameras === 0, 5000);
    // A clip: Record, Stop, Use; its length said.
    await press('Record a video');
    await T.until('the video camera is live', (s) => of(s, 'shots')?.cameras === 1, 20000);
    await showing('…with Record', ['Record']);
    await sleep(800);
    await press('Record');
    await sleep(1800);
    await T.mouse('move', 5, 890);
    await T.snap('operations', 'camera-recording');
    await press('Stop');
    await showing('recorded: Use', ['Use'], 15000);
    await press('Use');
    st = await T.until('Use: the clip is on the server', (s) => of(s, 'shots')?.store?.clip?.ref, 20000);
    const clip = st && of(st, 'shots').store.clip;
    t.check('a video with its length', /^video\.(webm|mp4)$/.test(clip?.name || '') && /^video\//.test(clip?.mime || '') && clip?.seconds >= 1 && clip?.seconds <= 4, clip);
    t.check('no camera page is left open', of(await T.state(), 'shots')?.cameras === 0);
    // Open, then another tab: hidden, its light goes off.
    await press('Take a photo');
    await T.until('opened for the tab change', (s) => of(s, 'shots')?.cameras === 1, 20000);
    await T.ui('tab', 'workbench');
    await T.until('another tab: the camera page closed', (s) => of(s, 'shots')?.cameras === 0, 10000);
    await T.ui('tab', 'panels');
    await T.act('panels-select', 'shots');
    await sleep(1500);
    // Open while the widget closes: its page goes with it.
    await press('Take a photo');
    await T.until('open once more', (s) => of(s, 'shots')?.cameras === 1, 20000);
    const views1 = BH(await T.state()).views ?? 0;
    await mcp('widget_close', { alias: 'demo', id: 'shots' });
    await T.until('the widget closed: the camera page closed with it', (s) => (BH(s).views ?? 0) < views1, 15000);
    t.check('as many browser views as before the camera', (BH(await T.state()).views ?? 0) <= views0, { views0, now: BH(await T.state()).views });
  }

  // ── A widget's upload and download through the system's dialogs, answered by
  // the driver (pick-next: the dialog's answer, as the person's choice) ──
  {
    const { writeFileSync, mkdirSync: mk } = await import('node:fs');
    const m = { title: 'Papers', slot: 'tab', sources: {}, view: { type: 'stack', children: [
      { type: 'file', id: 'doc', label: 'Document' },
      { type: 'download', label: 'Get the notes', from: { path: './notes.txt' } },
    ] } };
    const r = await mcp('widget_open', { alias: 'demo', id: 'papers', title: 'Papers', slot: 'tab', manifest: m });
    t.check('dialogs: a widget with a file field and a download', r.ok !== false, r);
    const own = join(T.projDir, '.crundi/widgets/papers');
    mk(own, { recursive: true });
    writeFileSync(join(own, 'widget.json'), JSON.stringify(m, null, 2));
    writeFileSync(join(own, 'notes.txt'), 'the notes, whole');
    const mine2 = join(T.configDir, 'dialogs');
    mk(mine2, { recursive: true });
    writeFileSync(join(mine2, 'upload.txt'), 'chosen by the person');
    await T.ui('tab', 'panels');
    await T.until('dialogs: listed', (p) => mine(p).widgets.some((w) => w.id === 'papers'));
    await T.act('panels-select', 'papers');
    await T.until('dialogs: read and on the screen', (s) => of(s, 'papers')?.loaded && of(s, 'papers')?.onScreen >= 1, 20000);
    await sleep(800);
    // Upload: the dialog answers upload.txt; the file goes to the server and into the store.
    await T.ui('pick-next', join(mine2, 'upload.txt'));
    await press('Choose a file');
    const st = await T.until('dialogs: the chosen file is uploaded', (s) => of(s, 'papers')?.store?.doc?.ref || of(s, 'papers')?.store?.doc?.[0]?.ref, 20000);
    const doc = st && of(st, 'papers').store.doc;
    t.check('dialogs: …under its name', JSON.stringify(doc || {}).includes('upload.txt'), doc);
    await T.snap('operations', 'dialogs-uploaded');
    // Download: the dialog answers where; the file is written there whole.
    const to = join(mine2, 'saved-notes.txt');
    await T.ui('pick-next', to);
    await press('Get the notes');
    let saved = '';
    for (let i = 0; i < 50 && saved !== 'the notes, whole'; i++) { await sleep(200); try { saved = readFileSync(to, 'utf8'); } catch { /* not yet */ } }
    t.check('dialogs: the download is saved where the dialog said, whole', saved === 'the notes, whole', saved);
    // …through the client's one Download: its row in the tray, as Media's and Files'.
    t.check('dialogs: …with its row in the downloads tray', !!(await T.until('dialogs: the tray says it is saved', (s) => s.downloads?.rows?.some((r) => r.state === 'saved'), 5000)));
    await mcp('widget_close', { alias: 'demo', id: 'papers' });
  }
}
