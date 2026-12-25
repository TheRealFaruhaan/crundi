// The widgets set of the browser self-check (docs/build/redesign-6.md 3.4 to 3.10, 3.15, 7): the five slot frames as
// /dev/style#widgets draws them with the real widgets.css and kit.css, in a real browser at 1440 and at 390 (touch).
// Run by scripts/ui-self-check.mjs <port> --widgets against a dev Crundi (the dev pages need no sign-in).
//
// It checks, at 1440: the chip 28 high, radius 8, at most 260, its value in mono; a hidden dot, value or badge is
// really hidden (its own display does not win); the card header 36; a collapsed dock is its header alone; the
// dock's menu has Move to, Collapse, Open in the Widgets tab and Keep; the inline card at most 460; the tab's list 232
// and its bar 40, with the buttons shown and "…" not; a widget already in the workbench greyed in the picker; the
// kit's frame drawn (c-card, c-btn primary off-white). At 390: the tab's list is a strip, its buttons in "…"; the
// inline card the column's width; the More sheet's value at most 200. At both: nothing in the section runs an
// animation (nothing drawn while idle), and nothing scrolls sideways out of its block.
/**
 * h: the browser module's handle wrapper. base: http://127.0.0.1:<port>.
 */
export async function runWidgetsSet({ h, base }) {
  const results = [];
  const push = (what, okv, detail) => { results.push([what, !!okv, detail]); console.log((okv ? '  PASS  ' : '  FAIL  ') + what + (okv || !detail ? '' : '\n        ' + JSON.stringify(detail))); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const open = async (key, width, height, mobile) => {
    const o = await h.handle({ type: 'browserOpen', key, url: base + '/dev/style#widgets', width, height, mobile, dpr: mobile ? 2 : 1 });
    if (!o.ok) throw new Error('could not open /dev/style: ' + o.error);
    await sleep(1200);
    return async (code) => { const r = await h.handle({ type: 'browserEval', key, code }); if (!r.ok) throw new Error(r.error); return JSON.parse(r.result); };
  };
  // What both widths measure.
  const COMMON = `const sec = document.getElementById('widgets');
    const px = (el, p) => el ? parseFloat(getComputedStyle(el)[p]) : NaN;
    const anim = document.getAnimations().filter((a) => { const t = a.effect && a.effect.target; return t && sec.contains(t) && a.playState === 'running'; }).map((a) => (a.effect.target.className || '') + ' ' + (a.animationName || ''));
    const wide = [...sec.querySelectorAll('.dsp-block')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.id);`;

  const d = await open('wf-desk', 1440, 900, false);
  try {
    const r = await d(`(() => { ${COMMON}
      const chip = sec.querySelector('#w-chip .wf-chip:not(.wf-chip--face)');
      const v = chip.querySelector('.wf-chip__v');
      const probe = chip.cloneNode(true); probe.querySelector('.wf-chip__v').hidden = true; const dot = probe.querySelector('.wf-chip__dot'); dot.hidden = true;
      const b = document.createElement('span'); b.className = 'wf-badge wf-badge--warn'; b.hidden = true; b.textContent = 'approve'; probe.appendChild(b);
      chip.parentNode.appendChild(probe);
      const hid = [probe.querySelector('.wf-chip__v'), dot, b].every((x) => getComputedStyle(x).display === 'none'); probe.remove();
      const head = sec.querySelector('#w-dock .wf-head');
      const col = sec.querySelector('#w-dock .wf-collapsed');
      const menu = [...sec.querySelectorAll('#w-dock .ds-menu')][0];
      const inl = sec.querySelector('#w-inline .wf-card--inline');
      const tab = sec.querySelector('#w-tab .wf-tab');
      const off = sec.querySelector('#w-empty .wf-pick > .ds-row[aria-disabled="true"] .ds-row__name');
      const t3 = getComputedStyle(document.body).getPropertyValue('--t3').trim();
      const kit = sec.querySelector('#w-cell iframe.wf-frame'); const kd = kit && kit.contentDocument;
      const prim = kd && kd.querySelector('.c-btn.primary');
      return JSON.stringify({
        chipH: px(chip, 'height'), chipR: px(chip, 'borderTopLeftRadius'), chipMax: getComputedStyle(chip).maxWidth, vMono: /mono|Mono/.test(getComputedStyle(v).fontFamily), hid,
        headH: px(head, 'height'), colH: Math.round(col.getBoundingClientRect().height), colBody: getComputedStyle(col.querySelector('.wf-body')).display,
        menu: [...menu.querySelectorAll('.ds-mi__title')].map((x) => x.textContent),
        inlW: Math.round(inl.getBoundingClientRect().width),
        listW: Math.round(tab.querySelector('.wf-tab__list').getBoundingClientRect().width), barH: Math.round(tab.querySelector('.wf-tab__bar').getBoundingClientRect().height),
        acts: getComputedStyle(tab.querySelector('.wf-tab__acts')).display, more: getComputedStyle(tab.querySelector('.wf-tab__more')).display, strip: getComputedStyle(tab.querySelector('.wf-tab__strip')).display,
        offGrey: !!off && getComputedStyle(off).color === getComputedStyle(document.querySelector('.wf-tab__group')).color, t3,
        kit: !!kd && !!kd.querySelector('.c-card') && !!prim && getComputedStyle(prim).backgroundColor,
        anim, wide,
      }); })()`);
    push('1440: the chip is 28 high, radius 8, at most 260, its value in mono', r.chipH === 28 && r.chipR === 8 && r.chipMax === '260px' && r.vMono, r);
    push('1440: a chip\'s hidden dot, value and approve badge are really hidden', r.hid, r);
    push('1440: the card header is 36; a collapsed dock is its header alone', r.headH === 36 && r.colBody === 'none' && r.colH <= 38, r);
    push('1440: the dock\'s "…" has Move to, Collapse, Open in the Widgets tab and Keep', r.menu.join('|') === 'Move to…|Collapse|Open in the Widgets tab|Keep', r.menu);
    push('1440: the inline card is at most 460 wide', r.inlW <= 460 && r.inlW > 300, r.inlW);
    push('1440: the tab\'s list is 232 and its bar 40, the buttons shown and "…" and the strip not', r.listW === 232 && r.barH === 40 && r.acts === 'flex' && r.more === 'none' && r.strip === 'none', r);
    push('1440: a widget already in the workbench is greyed in the picker', r.offGrey, r);
    push('1440: the kit\'s frame draws its card and an off-white primary button', !!r.kit && /rgb\((2[3-5]\d), (2[3-5]\d), (2[3-5]\d)\)/.test(String(r.kit)), r.kit);
    push('1440: nothing in the widgets section runs an animation (nothing drawn while idle)', !r.anim.length, r.anim);
    push('1440: nothing scrolls sideways out of its block', !r.wide.length, r.wide);
  } finally { await h.handle({ type: 'browserClose', key: 'wf-desk' }); }

  const m = await open('wf-phone', 390, 844, true);
  try {
    const r = await m(`(() => { ${COMMON}
      const tab = sec.querySelector('#w-tab .wf-tab');
      const inl = sec.querySelector('#w-inline .wf-card--inline'); const blk = sec.querySelector('#w-inline');
      const v = sec.querySelector('#w-sheet .wf-chip-row__v');
      return JSON.stringify({
        list: getComputedStyle(tab.querySelector('.wf-tab__list')).display, strip: getComputedStyle(tab.querySelector('.wf-tab__strip')).display,
        acts: getComputedStyle(tab.querySelector('.wf-tab__acts')).display, more: getComputedStyle(tab.querySelector('.wf-tab__more')).display,
        inlFill: Math.abs(inl.getBoundingClientRect().width - inl.parentNode.getBoundingClientRect().width) < 1, vMax: getComputedStyle(v).maxWidth,
        anim, wide,
      }); })()`);
    push('390: the tab\'s list is a strip of chips, its buttons in the bar\'s "…"', r.list === 'none' && r.strip === 'flex' && r.acts === 'none' && r.more !== 'none', r);
    push('390: the inline card takes the column\'s width', r.inlFill, r);
    push('390: a chip\'s value in the More sheet is at most 200', r.vMax === '200px', r);
    push('390: nothing in the widgets section runs an animation', !r.anim.length, r.anim);
    push('390: nothing scrolls sideways out of its block', !r.wide.length, r.wide);
  } finally { await h.handle({ type: 'browserClose', key: 'wf-phone' }); }
  return results;
}
