// The native host: the server's browser tools reach this client's drawer
// tabs and hidden browsers (native-gpui/test/desktop.mjs "The native host…").
// v2's own: a chat's tools on a drawer tab redraw the page, not the bars
// (only the tab's title or address moving redraws the tabs row and the
// address bar).

import { pageServer, dr, panelOf, mcpOf, rendersSince, BARS } from './drawer.mjs';

export async function run(T, t) {
  const PAGE = await pageServer();
  const D = (p) => dr(T, p);
  const mcp = mcpOf(T);

  // ─── The native host: the server's browser tools reach this client ───
  await T.until('registered as the server\'s native host', (p) => Array.isArray(T.D(p).host?.features) && T.D(p).host.features.includes('browser-drawer'), 30000);
  let r = await mcp('browser_list');
  t.check('browser_list: the drawer is available', r.ok && r.drawer === 'available', r);
  r = await mcp('browser_drawer_open', { url: `${PAGE}/host` });
  t.check('browser_drawer_open opens a drawer tab', r.ok && /^drawer:/.test(r.key || ''), r);
  const key = r.key || 'drawer:none';
  const tab = key.slice('drawer:'.length);
  await T.until('…a tab in the project\'s drawer', (p) => D(p).tabs.some((x) => x.id === tab));
  r = await mcp('browser_eval', { key, code: 'document.title' });
  t.check('browser_eval on the drawer tab', r.ok && r.result === 'page /host', r);
  r = await mcp('browser_read_page', { key });
  t.check('browser_read_page: text, title, console', r.ok && /Click me/.test(r.text || '') && r.title === 'page /host' && (r.consoleLogs || []).some((l) => /hello from \/host/.test(l.text)), r);
  r = await mcp('browser_click', { key, selector: '#b' });
  r = await mcp('browser_eval', { key, code: 'document.getElementById("b").textContent' });
  t.check('browser_click by selector', r.result === 'clicked 1', r);
  r = await mcp('browser_mouse', { key, x: 120, y: 105, action: 'click' });
  t.check('browser_mouse click answers where the pointer is', r.ok && r.x === 120 && r.y === 105, r);
  r = await mcp('browser_eval', { key, code: 'document.getElementById("b").textContent' });
  t.check('…a real click on the page', r.result === 'clicked 2', r);
  r = await mcp('browser_fill', { key, selector: '#b', value: 'x' });
  t.check('browser_fill answers', r.ok !== undefined, r);
  r = await mcp('browser_view_source', { key });
  t.check('browser_view_source', r.ok && /<button id="b"/.test(r.html || ''), r);
  r = await mcp('browser_elements', { key });
  t.check('browser_elements lists the button and the link', r.ok && (r.elements || []).some((e) => e.tag === 'button') && (r.elements || []).some((e) => e.tag === 'a'), r);
  r = await mcp('browser_snapshot', { key });
  t.check('browser_snapshot', r.ok && /button/.test(JSON.stringify(r)), r);
  r = await mcp('browser_console', { key });
  t.check('browser_console', r.ok && (r.logs || []).some((l) => /hello/.test(l.text)), r);
  r = await mcp('browser_wait', { key, selector: '#b', timeout: 2000 });
  t.check('browser_wait finds what is there', r.ok, r);
  r = await mcp('browser_wait', { key, selector: '#nothing', timeout: 500 });
  t.check('browser_wait times out on what is not', !r.ok && /Timeout waiting for #nothing/.test(r.error || ''), r);
  r = await mcp('browser_screenshot', { key });
  t.check('browser_screenshot', r.ok && (r.data || '').length > 1000, r.error);
  // (The state before the tab is shown: its bars' first draw for this tab is counted from here.)
  const shown0 = await T.state();
  await T.act('activate', tab);
  await T.until('the tab shown', (p) => T.D(p).drawerActive === panelOf(T, p, tab));
  // (Loaded and drawn too: its title and the end of its loading redraw the tabs row and the address.)
  const seen = await T.until('…its page loaded and drawn', (p) => { const x = D(p).tabs.find((x) => x.id === tab); return x?.title === 'page /host' && !x.loading && x.frames > 0; }, 20000);
  {
    // Every frame its page texture took reached the panel's count too, in either mode (the Windows VM's drawer tab, 24 Dec: drawn, counted 0).
    // (The texture takes a frame a step before the panel counts it: a read between the two sees one more drawn; read again.)
    const met = (p) => { const x = D(p).tabs.find((x) => x.id === tab); return !!x && x.view != null && x.drawn > 0 && x.frames >= x.drawn; };
    let p = seen;
    for (let i = 0; p && i < 10 && !met(p); i++) { await t.sleep(100); p = await T.state(); }
    const x = p && D(p).tabs.find((x) => x.id === tab);
    const mode = (p && T.D(p).browserHost?.gpu?.mode) || 'mode not said';
    t.check(`…counted where the page took it (${mode} path: frames ${x?.frames}, drawn ${x?.drawn})`, !!p && met(p), x);
  }
  // (And the drawer open: browser_point opens it unless show is false, and
  // a drawer opening draws its bars for the first time, the workbench round
  // it too. The check below is about a pin on a drawer already shown.)
  await T.act('drawer', 'true');
  await T.until('…the drawer open', (p) => T.D(p).drawer?.open === true);
  // Settled first: showing the tab redraws its bars (the address follows it;
  // on the CPU path the page's first frame after it was hidden can come past
  // 500 ms). The check below is about the pin alone. Waited for, not a fixed
  // time (card 9eb48e45726df8d5: a quiet 400 ms was not settled, and the
  // address's late draw landed inside the pin's 600 ms, phase 2): the
  // address's draw for this tab (up to 3 s, if it showed this tab already),
  // then the window at rest (no frame for 1.5 s).
  for (const end = Date.now() + 3000; Date.now() < end && !(rendersSince(shown0, await T.state())['drawer-address'] > 0);) await t.sleep(100);
  t.check('…the drawer at rest before the pin', await T.settle(1500, 15000));
  {
    // A chat's pin: drawn on the page alone (the bars keep their caches).
    const a = await T.state();
    const pinned = Date.now();
    r = await mcp('browser_point', { key, selector: '#b', label: 'This one' });
    t.check('browser_point drops a pin on the element', r.ok, r);
    // Until the page has drawn it (not a fixed time); then on, until at least 600 ms after the pin and the
    // window at rest, so a bar that draws late is counted too (F4: stopping at the page's first draw, often
    // within 300 ms, missed one); then everything that drew since a.
    const b = await T.until('…the page redrawn with the pin', (p) => rendersSince(a, p).page > 0, 10000);
    const rest = 600 - (Date.now() - pinned);
    if (rest > 0) await t.sleep(rest);
    const rested = await T.settle(1000, 10000);
    const d = b ? rendersSince(a, await T.state()) : {};
    t.check('…the pin redraws the page, no bar', rested && d.page > 0 && ['drawer-tabs', 'drawer-address', 'drawer-pw', 'drawer-body'].every((k) => !d[k]), { ...d, rested, ms: Date.now() - pinned });
  }
  await T.snap('desktop', 'drawer-claude-pin');
  r = await mcp('browser_annotations', { key, image: true });
  t.check('browser_annotations reads the marks back, with the picture', r.ok && (r.annotations || []).some((a) => a.by === 'claude' && a.kind === 'pin' && a.text === 'This one') && (r.image || '').length > 1000, { ...r, image: (r.image || '').length });
  r = await mcp('browser_resize', { key, width: 800, height: 600 });
  await t.sleep(1000);
  r = await mcp('browser_eval', { key, code: 'innerWidth+"x"+innerHeight' });
  t.check('browser_resize: the tab is 800x600 (a custom size)', r.result === '800x600', r);
  await T.until('…the Device button says so', (p) => JSON.stringify(D(p).tabs.find((x) => x.id === tab)?.custom) === '[800,600]');
  {
    // A chat's mouse on the page: its cursor, drawn on the page only.
    const a = await T.state();
    r = await mcp('browser_mouse', { key, x: 60, y: 60, action: 'move' });
    await t.sleep(400);
    const b = await T.state();
    const d = rendersSince(a, b);
    t.check('a chat\'s pointer moves on the page: no bar redraws', BARS.every((k) => !d[k]), d);
  }
  {
    // Claude's cursor in the drawer (read until round 13): drawn where it points, a ripple where it presses, gone 1.8 s after.
    const T0 = (p) => D(p).tabs.find((x) => x.id === tab) || {};
    let p = await T.until('the chat\'s cursor is drawn where it points', (p) => JSON.stringify(T0(p).cursor) === '[60,60]', 3000);
    const rip = p ? T0(p).ripples : 0;
    r = await mcp('browser_mouse', { key, x: 120, y: 105, action: 'click' });
    p = await T.until('…a press: there, with its ripple', (p) => JSON.stringify(T0(p).cursor) === '[120,105]' && T0(p).ripples === rip + 1, 3000);
    await T.snap('desktop', 'drawer-chat-cursor');
    await T.until('…gone 1.8 s after it last moved', (p) => T0(p).cursor == null, 4000);
    r = await mcp('browser_eval', { key, code: 'document.getElementById("b").textContent = "clicked 2"' });
  }
  r = await mcp('browser_navigate', { key, url: `${PAGE}/next` });
  t.check('browser_navigate answers once loaded', r.ok, r);
  r = await mcp('browser_eval', { key, code: 'location.pathname' });
  t.check('…on the new page', r.result === '/next', r);
  await T.until('…the tab follows (its title)', (p) => /page \/next/.test(D(p).tabs.find((x) => x.id === tab)?.title || ''));
  r = await mcp('browser_go_back', { key });
  r = await mcp('browser_eval', { key, code: 'location.pathname' });
  t.check('browser_go_back', r.result === '/host', r);
  r = await mcp('browser_tab_network', { key, network: 'server' });
  t.check('browser_tab_network moves it to the server\'s network', r.ok && r.network === 'server', r);
  r = await mcp('browser_eval', { key, code: 'location.pathname' });
  t.check('…and it still answers there', r.ok && r.result === '/host', r);
  r = await mcp('browser_eval', { key: 'drawer:nosuchtab', code: '1' });
  t.check('an unknown drawer tab is refused', !r.ok && /No such drawer tab/.test(r.error || ''), r);

  // A hidden browser (on: "desktop": this client runs it, out of sight).
  r = await mcp('browser_open', { name: 'hid', url: `${PAGE}/hidden`, on: 'desktop', width: 1000, height: 700 });
  t.check('browser_open on the desktop app', r.ok, r);
  const hk = r.key || 'demo:hid';
  await T.until('a hidden browser, not a drawer tab', (p) => T.D(p).hidden.some((h) => h.key === hk));
  r = await mcp('browser_eval', { key: hk, code: 'document.title + " " + innerWidth' });
  t.check('it runs the page at its size', r.ok && r.result === 'page /hidden 1000', r);
  r = await mcp('browser_network', { key: hk, action: 'start' });
  r = await mcp('browser_navigate', { key: hk, url: `${PAGE}/net` });
  r = await mcp('browser_network', { key: hk, action: 'log' });
  t.check('browser_network records the requests', r.ok && (r.requests || []).some((q) => /\/net$/.test(q.url) && q.statusCode === 200), r);
  r = await mcp('browser_cookies', { key: hk, action: 'set', cookie: { name: 'c1', value: 'v1', url: `${PAGE}/` } });
  r = await mcp('browser_cookies', { key: hk, action: 'get' });
  t.check('browser_cookies set and get', r.ok && (r.cookies || []).some((c) => c.name === 'c1' && c.value === 'v1'), r);
  r = await mcp('browser_pdf', { key: hk });
  t.check('browser_pdf', r.ok && (r.data || '').length > 500, r.error);
  // The Browsers tab lists it.
  await T.ui('tab', 'browsers');
  await T.until('the Browsers tab lists the hidden browser', (p) => T.D(p).browsers.list.some((b) => b.key === hk));
  await T.act('browsers-shot', hk);
  await T.until('…and takes its screenshot', (p) => T.D(p).browsers.shots[hk] === 'ok');
  await T.snap('desktop', 'browsers-tab');
  await T.act('browsers-close', hk);
  await T.until('Close closes it', (p) => !T.D(p).hidden.some((h) => h.key === hk), 10000);
  await T.ui('tab', 'workbench');
  await T.act('close-tab', tab);
  await T.until('(its drawer tab closed)', (p) => !D(p).tabs.some((x) => x.id === tab));
}
