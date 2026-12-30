/**
 * settle.mjs: one wait for the browser tests, for "the page has done what it was doing".
 * Not a test (not named test-*): it is imported, as side-scroll.mjs is.
 *
 * Checks of a page at rest (nothing drawn, no timer, no frame) waited a fixed time first, as if
 * every answer, timer and animation of the step before were over by then. On a loaded PC they are
 * not, and the check went red for nothing (3ce09ff7720bb492, 9eb48e45726df8d5). These wait for the
 * things themselves:
 *
 *   PAGE_WATCH  a <script> for the top of the page's <head>, before any of the page's own: it keeps
 *               count of the page's requests (until their bodies are read), its timers that have not
 *               fired, and its frames asked for. window.__st is the browser's own setTimeout, for the
 *               test's own waits, which are never the page's.
 *   SETTLE      browser code that defines settle(ms = 300, max = 10000): it returns once no request is
 *               on its way, no timer of up to [ms] waits to fire, no frame is asked for and no animation
 *               with an end is running. It never makes a check looser: what it waits for is what a
 *               fixed wait of [ms] waited out on an idle machine, and a page that never settles is
 *               still checked after [max], and fails there as it should.
 *
 * Use: put PAGE_WATCH in the page, SETTLE in the code run in it, and `await settle()` where a fixed
 * idle() was waited before a check.
 */

export const PAGE_WATCH = '<script>(function(){'
  + 'var P=window.PEND={fetch:0,timers:new Map(),frames:new Set()};'
  + 'var st=window.__st=window.setTimeout,ct=window.clearTimeout,rf=window.requestAnimationFrame,cf=window.cancelAnimationFrame,f=window.fetch;'
  + 'var less=function(){P.fetch--;};'
  + "if(f)window.fetch=function(){P.fetch++;var p;try{p=f.apply(window,arguments);}catch(e){less();throw e;}return p.then(function(res){['json','text','arrayBuffer','blob'].forEach(function(k){var g=res[k];if(typeof g==='function')res[k]=function(){P.fetch++;return g.apply(res,arguments).finally(less);};});less();return res;},function(e){less();throw e;});};"
  + "window.setTimeout=function(fn,ms){if(typeof fn!=='function')return st.apply(window,arguments);var a=[].slice.call(arguments,2),id=st(function(){P.timers.delete(id);return fn.apply(this,a);},ms);P.timers.set(id,Number(ms)||0);return id;};"
  + 'window.clearTimeout=function(id){P.timers.delete(id);return ct(id);};'
  + 'window.requestAnimationFrame=function(fn){var id=rf(function(t){P.frames.delete(id);return fn(t);});P.frames.add(id);return id;};'
  + 'window.cancelAnimationFrame=function(id){P.frames.delete(id);return cf(id);};'
  + '})();<\/script>';

export const SETTLE = `
  const settle = async (ms = 300, max = 10000) => {
    const P = window.PEND; if (!P) return { settled: false, why: 'no PAGE_WATCH on this page' };
    const later = (r) => (window.__st || setTimeout)(r, 20);
    const running = () => document.getAnimations().filter((a) => a.playState === 'running' && isFinite(a.effect && a.effect.getComputedTiming().endTime));
    const busy = () => P.fetch > 0 || P.frames.size > 0 || [...P.timers.values()].some((d) => d <= ms) || running().length > 0;
    const t0 = Date.now();
    while (busy() && Date.now() - t0 < max) await new Promise(later);
    return busy() ? { settled: false, fetch: P.fetch, frames: P.frames.size, timers: [...P.timers.values()].filter((d) => d <= ms), anims: running().length } : { settled: true, ms: Date.now() - t0 };
  };
`;
