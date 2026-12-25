// The Browsers tab (app/vendor/crundi-browsers.js; R7c 3.10; 4b's BR1 to
// BR7): the browsers chats opened with browser_open (GET /api/browsers),
// opened from the bar (a form: Enter or Open, an address without a scheme
// completed, an empty one marked), each a card (the site's name, where it
// runs, its address, the project, size and console lines; a picture kept
// with its time), its menu (Go to, Screenshot, Open in the drawer, Close,
// which asks). The toasts "Browser opened" and "Browser closed" are gone:
// the card comes and goes. v2's own: the page is a cached leaf ("browsers")
// under the tab's layout view, drawn from its copy: it is not redrawn by a
// drawer page's frames beside it, nor while nothing changes.

import { pageServer, dr, mcpOf, rendersSince } from './drawer.mjs';

export async function run(T, t) {
  const PAGE = await pageServer();
  const B = (p) => T.D(p).browsers;
  const mcp = mcpOf(T);
  await T.until('registered as the server\'s native host', (p) => (T.D(p).host?.features || []).includes('browser-drawer'), 30000);

  await T.ui('tab', 'browsers');
  let p = await T.until('the tab shown: the list loaded', (p) => p.tab === 'browsers' && B(p).loaded && (p.renders || {}).browsers > 0);
  const before = (B(p)?.list || []).map((b) => b.key);

  // An empty address: the field is marked, nothing opens (BR1).
  await T.act('browsers-open', '');
  await T.until('Open with no address marks the field', (p) => B(p).badUrl === true, 5000);

  // Open: a browser at the address, then the list loads again; its card.
  const host = PAGE.replace('http://', '');
  await T.act('browsers-open', `${host}/opened`);
  p = await T.until('Open opens one (http:// added for this machine): its card', (p) => B(p).list.some((b) => !before.includes(b.key) && b.url === `${PAGE}/opened`), 60000);
  const key = (B(p)?.list || []).find((b) => !before.includes(b.key))?.key || 'none';
  const card = B(p).list.find((b) => b.key === key) || {};
  t.check('…named by its site, with its size (BR4)', card.title === host && /393×852/.test(card.meta || ''), card);
  t.check('…no toast: the card says it', !/Browser opened/.test(p.toast || ''), p.toast);
  t.check('…the field is no longer marked', B(p).badUrl === false, B(p));
  let r = await mcp('browser_eval', { key, code: 'document.title' });
  t.check('…it runs the page', r.ok && r.result === 'page /opened', r);

  // The picture: taken, kept with its time (BR3).
  await T.act('browsers-shot', key);
  p = await T.until('Screenshot takes its picture', (p) => B(p).shots[key] === 'ok', 30000);
  t.check('…with the time it was taken', /^\d\d:\d\d$/.test(B(p).shotAt?.[key] || ''), B(p).shotAt);
  await T.snap('desktop', 'browsers-card');

  // Go to: the menu's form, its address; OK goes there (BR5).
  await T.act('browsers-menu', key, 'go');
  p = await T.until('Go to opens its form with the address', (p) => p.dialog?.form && p.dialog?.title === 'Go to' && p.dialog.fields?.[0]?.value === `${PAGE}/opened`, 5000);
  await T.ui('dialog-answer', 'true', `${PAGE}/went`);
  let path = '';
  for (let i = 0; i < 30 && path !== '/went'; i++) { await t.sleep(300); r = await mcp('browser_eval', { key, code: 'location.pathname' }); path = r.result; }
  t.check('Go takes it to the address', path === '/went', r);
  await T.until('…the form closed', (p) => !p.dialog, 5000);
  // (As the web's goTo: a card that had a picture takes it again, dimmed with a spinner until it comes.)
  p = await T.until('…and its picture is taken again', (p) => B(p).shots[key] === 'ok', 30000);

  // Open in the drawer: the drawer opens on a new tab at the card's address, on its network (BR5).
  {
    const before = new Set(dr(T, await T.state()).tabs.map((x) => x.id));
    await T.act('browsers-menu', key, 'drawer');
    p = await T.until('Open in the drawer: the drawer opens on a new tab at its address', (p) => {
      const d = dr(T, p); const a = d.tabs.find((x) => x.id === d.active);
      return d.open && a && !before.has(a.id) && a.url === `${PAGE}/went`;
    }, 15000);
    if (p) {
      const d = dr(T, p); const a = d.tabs.find((x) => x.id === d.active);
      t.check('…on the card\'s network', a.network === (B(p).list.find((b) => b.key === key)?.on === 'server' ? 'server' : 'client'), a);
      await T.act('close-tab', a.id);
    }
    await T.act('drawer', 'false');
  }

  // v2: a drawer page's frames beside the tab redraw neither this page nor a bar.
  await T.act('drawer', 'true');
  const anim = (await T.act('new-tab', `${PAGE}/anim`)).id;
  await T.until('an animating drawer page beside the tab', (p) => (dr(T, p).tabs.find((x) => x.id === anim)?.frames || 0) > 5, 60000);
  {
    const a = await T.state();
    await t.sleep(1500);
    const b = await T.state();
    const d = rendersSince(a, b);
    t.check('…the page redraws; the Browsers page does not', d.page > 5 && !d.browsers, d);
  }
  await T.act('close-tab', anim);
  await T.act('drawer', 'false');

  // Still: nothing changes, nothing is drawn.
  await t.sleep(1000);
  {
    const a = await T.state();
    await t.sleep(3000);
    const b = await T.state();
    t.check('the tab untouched for 3 s draws nothing', !rendersSince(a, b).browsers, rendersSince(a, b));
  }

  // Close: asks first, then the card goes, no toast (BR5).
  await T.act('browsers-menu', key, 'close');
  p = await T.until('Close asks first, naming it', (p) => p.dialog?.title === 'Close this browser?' && p.dialog.danger && p.dialog.message.startsWith(host), 5000);
  await T.ui('dialog-answer', 'true');
  p = await T.until('…then the card goes', (p) => !B(p).list.some((b) => b.key === key), 15000);
  t.check('…no toast', !/Browser closed/.test(p?.toast || ''), p?.toast);
  t.check('…and its picture is let go (BR7)', p && B(p).shots[key] === undefined, p && B(p).shots);
  await T.ui('tab', 'workbench');
}
