/**
 * voice/kid-screen.js — which device shows the kid screen (capability
 * 'voice-kid-screen', card a9fd5d4549e205bb, docs/build/next-2.md D).
 *
 * The native PC client shows the kid screen only when it is told the screen
 * is its own; nothing said so when Cru or the phone started kid mode. Now
 * kid mode's state carries screen: { page, device, kind }:
 *   kind   'pc' (a PC client), 'web' (a browser's own "Start kid mode here"),
 *          '' (not known: an older client started it, or an older state).
 *   page   the id of the page or window that is to show it ('' when it sent none).
 *   device its name, for the parent's card ('' when not known).
 *
 * Who shows it:
 *   - started from a PC client (a Cru turn carrying its page, or page in
 *     POST /api/voice/kid/start): that one;
 *   - started in a browser's Settings: that browser (it marks itself, as before);
 *   - anywhere else (Cru asked from the phone or the web, the phone's "Start
 *     kid mode on the PC"): the PC client the owner used last of those
 *     connected. None connected: not started, with NO_PC.
 *
 * A PC client says its page id on its socket: /ws?…&client=desktop/x&page=<id>
 * (and, optionally, &device=<the PC's name>). "Used last" is the latest of its
 * socket opening, a message on that socket, and a Cru turn from that page.
 * A connected PC client that sent no page (an older one) still counts: kid
 * mode starts as before, with page '', and the answer says old: true (Cru and
 * the phone add OLD_PC: if it does not appear, update the PC client).
 */

export const NO_PC = 'The kid screen runs in the Crundi PC client, and none is connected. Open it on the PC and try again.';
export const NONE = Object.freeze({ page: '', device: '', kind: '' });
/** Added when the PC client chosen is an older one (it sent no page): it may not open the kid screen by itself (F22). */
export const OLD_PC = 'If it does not appear, update the PC client.';

const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
/** A page id as clients make them (crundi-voice.js pageId, the PC client's window id). */
export const cleanPage = (p) => { const s = clip(p, 80); return /^[A-Za-z0-9._:-]+$/.test(s) ? s : ''; };

/** A stored or sent screen, cleaned: always the three fields. */
export function screenOf(x) {
  const o = x && typeof x === 'object' ? x : {};
  const kind = o.kind === 'pc' || o.kind === 'web' ? o.kind : '';
  return { page: cleanPage(o.page), device: clip(o.device, 60), kind };
}

/** The parent's card's words for where it runs: "On the PC, <name>", "On the PC", "In a browser", or ''. */
export function screenWhere(s) {
  const sc = screenOf(s);
  if (sc.kind === 'pc') return sc.device ? `On the PC, ${sc.device}` : 'On the PC';
  if (sc.kind === 'web') return 'In a browser';
  return '';
}

/**
 * The connected PC clients, and the choice.
 * @param {{ now?: () => number }} [o]
 */
export function createKidScreens({ now = () => Date.now() } = {}) {
  /** socket -> { page, device, usedAt } */
  const pcs = new Map();
  let seq = 0;
  const live = () => [...pcs.entries()].filter(([ws]) => !ws || ws.readyState === undefined || ws.readyState === 1);
  return {
    /** A PC client's socket opened (its query's page and device). */
    add(ws, { page = '', device = '' } = {}) { pcs.set(ws, { page: cleanPage(page), device: clip(device, 60), usedAt: now(), n: ++seq }); },
    remove(ws) { pcs.delete(ws); },
    /** Something came from that socket: the owner is using that PC client. */
    used(ws) { const e = pcs.get(ws); if (e) { e.usedAt = now(); e.n = ++seq; } },
    /** A Cru turn came from this page. */
    usedPage(page) { const p = cleanPage(page); if (!p) return; for (const [, e] of pcs) if (e.page === p) { e.usedAt = now(); e.n = ++seq; } },
    /** How many PC clients are connected. */
    count() { return live().length; },
    /** The connected PC client with this page, or null. */
    find(page) { const p = cleanPage(page); if (!p) return null; const hit = live().find(([, e]) => e.page === p); return hit ? hit[1] : null; },
    /**
     * Where the kid screen goes for a start from [from]:
     *   { kind: 'desktop'|'web'|'android'|…, page?, browser? (the web's label) }
     * Answers { ok: true, screen } or { ok: false, error: NO_PC }.
     */
    pick(from = {}) {
      const kind = String(from.kind || '');
      const page = cleanPage(from.page);
      if (kind === 'web' && from.here) return { ok: true, screen: { page, device: clip(from.browser, 60), kind: 'web' } };
      if (kind === 'desktop') {
        const e = page ? this.find(page) : null;
        // From a PC client: that one, connected or not (it asked, and it shows it when its socket is back).
        return { ok: true, screen: { page, device: e ? e.device : clip(from.device, 60), kind: 'pc' } };
      }
      const all = live().map(([, e]) => e);
      if (!all.length) return { ok: false, error: NO_PC };
      // The one used last; one that says its page before an older one that does not.
      const withPage = all.filter((e) => e.page);
      const pool = withPage.length ? withPage : all;
      const last = pool.reduce((a, b) => (b.usedAt > a.usedAt || (b.usedAt === a.usedAt && b.n > a.n) ? b : a));
      return { ok: true, screen: { page: last.page, device: last.device, kind: 'pc' }, ...(last.page ? {} : { old: true }) };
    },
  };
}

/** For Cru's note: where the kid screen shows ("in the Crundi PC client on <name>"). */
export function screenSaid(s) {
  const sc = screenOf(s);
  if (sc.kind === 'pc') return sc.device ? `in the Crundi PC client on ${sc.device}` : 'in the Crundi PC client';
  if (sc.kind === 'web') return 'in the browser it was started from';
  return '';
}
