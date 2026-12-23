// The editor's saves (plain JS, no React: scripts/test-factory-flow-convert.mjs runs it as it is).
//
// One save at a time. A save asked for while one is out waits for it and goes
// after it, on the version it brought: two at once carry the same version, and
// the second reads our own first as someone else's change.
//
// What the server refused stays unsaved (dirty), so leaving can ask about it.
// After a conflict nothing is saved, by itself or by hand, until the factory
// is read again: what is here is made of a version that is gone.
//
//   send(version)       posts the factory as it stands now; resolves the server's answer
//   told(state, more)   'saved' | 'saving' | 'dirty' | 'conflict' | 'error'; more: { factory } or { why }

export function saver({ version = 0, send, told = () => {} }) {
  let state = 'saved', dirty = false, again = false, out = null, why = '';
  const be = (s, more = {}) => { state = s; told(s, more); };

  async function once() {
    dirty = false; again = false;
    be('saving');
    let r;
    try { r = (await send(version)) || {}; } catch (err) { r = { error: 'The server could not be reached' + (err && err.message ? ' (' + err.message + ')' : '') }; }
    if (r.ok) {
      version = r.factory.version; why = '';
      be(dirty ? 'dirty' : 'saved', { factory: r.factory });
      return true;
    }
    dirty = true; why = r.conflict ? '' : String(r.error || '');
    be(r.conflict ? 'conflict' : 'error', { why });
    return false;
  }
  async function run() {
    let ok = await once();
    while (ok && again && dirty) ok = await once();
    out = null;
    return ok;
  }

  return {
    /** Something changed. */
    touch() { dirty = true; if (state !== 'conflict' && !out) be('dirty'); },
    /** Save now what is unsaved; force: even with nothing changed (the Save button, Retry). Resolves whether the server has it. */
    save(force = false) {
      if (state === 'conflict') return Promise.resolve(false);
      if (force) dirty = true;
      if (out) { again = true; return out; }
      if (!dirty) return Promise.resolve(true);
      out = run();
      return out;
    },
    /** Everything typed until now is with the server, what was typed while it went too. */
    async settle() { let ok = await this.save(); while (ok && dirty) ok = await this.save(); return ok; },
    /** The server's own factory is shown again (Reload). */
    reset(v) { version = v; dirty = false; why = ''; be('saved'); },
    /** What is unsaved is let go of. */
    drop() { dirty = false; },
    get dirty() { return dirty; },
    get state() { return state; },
    get why() { return why; },
  };
}

/** The question before leaving with something unsaved: the PC client's words. */
export function leaveQuestion(name, s) {
  const it = name ? '“' + name + '”' : 'this factory';
  const why = String(s.why || 'The server could not be reached').trim();
  return {
    title: 'Leave without saving?',
    body: s.state === 'conflict'
      ? (name ? it : 'This factory') + ' was changed elsewhere, so your last changes are not saved. Stay to look at them; Reload then shows the other version.'
      : 'Your last changes to ' + it + ' are not saved. ' + why + (/[.!?]$/.test(why) ? '' : '.'),
    yes: 'Leave without saving', no: 'Stay', danger: true, icon: '',
  };
}
