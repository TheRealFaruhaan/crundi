/**
 * side-scroll.mjs: what the web screen tests ask a page to find scrollers that move sideways by accident.
 *
 * A box with overflow-y: auto also gets overflow-x: auto (CSS makes `visible` auto beside it), so anything that
 * reaches past its right edge gives it a sideways scrollbar: a wide row, and the 44 px touch areas of ds.css
 * (a ::before that exists on touch only, so open the page with `mobile: true` or it is never there).
 *
 * SIDE_SCROLL is browser code: sideScroll(allow) answers one line per shown scroller whose scrollWidth is over its
 * clientWidth, with what reaches furthest. `allow` is a selector for the ones meant to scroll sideways.
 */
export const SIDE_SCROLL = `
  const sideScroll = (allow) => {
    const out = [];
    const named = (e) => e.nodeName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].join('.') : '');
    for (const e of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(e);
      if (!/auto|scroll/.test(cs.overflowX + ' ' + cs.overflowY) || !e.clientWidth || !e.checkVisibility()) continue;
      if (e.scrollWidth <= e.clientWidth || (allow && e.matches(allow))) continue;
      const edge = e.getBoundingClientRect().left + e.clientLeft + e.clientWidth;
      let far = null, by = 0;
      for (const x of e.querySelectorAll('*')) {
        const r = x.getBoundingClientRect();
        if (!r.width) continue;
        let right = r.right, what = '';
        for (const ps of ['::before', '::after']) {
          const b = getComputedStyle(x, ps);
          if (b.content === 'none' || b.position !== 'absolute') continue;
          const end = r.left + x.clientLeft + parseFloat(b.left) + parseFloat(b.width) + (b.transform === 'none' ? 0 : new DOMMatrix(b.transform).e);
          if (end > right) { right = end; what = ps; }
        }
        if (right - edge > by) { by = right - edge; far = named(x) + what; }
      }
      // Words can run past the box they are in.
      if (!far) for (const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); w.nextNode();) {
        const rg = document.createRange(); rg.selectNodeContents(w.currentNode);
        const right = rg.getBoundingClientRect().right;
        if (right - edge > by) { by = right - edge; far = named(w.currentNode.parentElement) + ' "' + w.currentNode.data.slice(0, 40) + '"'; }
      }
      out.push(named(e) + ' ' + e.scrollWidth + ' > ' + e.clientWidth + (far ? ' (' + far + ' by ' + Math.round(by) + ')' : ''));
    }
    return out;
  };
`;
