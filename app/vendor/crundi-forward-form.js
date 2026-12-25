/**
 * crundi-forward-form.js — the one add-forward form (phase 7c, 3.12), shared by Info, Services and Docker.
 *
 * The same form as Android's AddForward.kt: the port on this machine (shown, not typed, for a service's or a
 * container's own port), a name, the address (a name of its own, greyed with the server's reason when this server
 * cannot make one, or a path here), the project it serves, Public (asked about first) and "Warn me if it goes
 * down". A CrundiDS.form, so a sheet on the phone and a 560 card from 641; no native select, confirm or prompt.
 *
 *   CrundiForwardForm.open({
 *     apiFetch,              // the page's fetch, as every tab has it
 *     options,               // what GET /api/forwards/options answered, or null (asked here then)
 *     port, fixedPort,       // the port at first; fixedPort: it is the service's own
 *     name, nameRequired,    // the name at first; a service's address needs one, else the server picks one
 *     mode,                  // 'subdomain' or 'path' at first (a subdomain where one can be made)
 *     project, projects,     // the project at first; projects: [[alias, name]] to pick from (none: no field)
 *     description,           // the forward's words ("Container web-1")
 *     public, watch,         // Public at first; watch: false leaves "Warn me if it goes down" out (a service's address)
 *     title, okLabel,
 *     before,                // async (name, public), before it is added; { replace: true } asks the server to change the forward of
 *                            // that name in one step; { undo } is called when the server refuses it, or asks the owner first
 *     after,                 // async (answer), once it is there (Services: take the other way down); not while the owner is asked
 *     done,                  // (answer, what was asked) after it is added, or sent to the owner (answer.pendingApproval)
 *   })
 *
 * Uses only the server's own routes and fields (POST /api/forwards, PATCH /api/forwards/<host> {watch}).
 */
(function () {
  'use strict';

  var NAME = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;
  var INTRO = 'A forward reaches a port on this machine by name, through Crundi.';

  async function json(apiFetch, path, method, body) {
    var o = {};
    if (method) o.method = method;
    if (body !== undefined) { o.headers = { 'Content-Type': 'application/json' }; o.body = JSON.stringify(body); }
    try {
      var r = await apiFetch(path, o), d = await r.json().catch(function () { return null; });
      if (!d) return { ok: false, error: r.status === 404 ? 'This server does not support forwards.' : 'The server answered ' + r.status, status: r.status };
      if (r.status === 404 && !d.error) d.error = 'This server does not support forwards.';
      return d;
    } catch (e) { return { ok: false, error: (e && e.message) || 'No answer' }; }
  }

  /** "myapp.dev.example.com" or "/tunnel/myapp/": where the address will be. */
  function address(mode, name, domain) {
    var n = String(name || '').trim().toLowerCase() || 'myapp';
    return mode === 'subdomain' ? n + '.' + domain : '/tunnel/' + n + '/';
  }
  /** What is wrong with a name as typed ('' when nothing is). */
  function nameWhy(v, required) {
    var n = String(v || '').trim().toLowerCase();
    if (!n) return required ? 'A name is required' : '';
    return NAME.test(n) ? '' : 'Small letters, digits and hyphens, at most 32';
  }
  /** What the server's options say about a subdomain: { ok, domain, why }. */
  function subdomainOf(options) {
    var sub = ((options && options.choices) || []).filter(function (c) { return c.id === 'subdomain'; })[0];
    var ok = !!(sub && sub.available);
    return { ok: ok, domain: (sub && sub.suggestedDomain) || (options && options.domain) || '', why: ok ? '' : (sub && sub.setup) || 'Needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN.' };
  }

  async function open(o) {
    o = o || {};
    var DS = window.CrundiDS;
    if (!DS || !o.apiFetch) return;
    var options = o.options;
    if (!options) { var got = await json(o.apiFetch, '/api/forwards/options'); options = got && got.ok !== false ? got : { choices: [] }; }
    var sub = subdomainOf(options);
    var mode = o.mode === 'path' || !sub.ok ? 'path' : 'subdomain';
    var port = Number(o.port) || 0;
    var fields = [];
    if (o.fixedPort && port) fields.push({ kind: 'note', text: 'Port on this machine: ' + port });
    else fields.push({ name: 'port', label: 'Port on this machine', kind: 'number', min: 1, max: 65535, placeholder: '3000', value: port ? String(port) : '' });
    fields.push({ name: 'name', label: o.nameRequired ? 'Name' : 'Name (optional)', mono: true, placeholder: 'myapp', value: o.name || '', check: function (v) { return nameWhy(v, o.nameRequired); } });
    fields.push({ name: 'mode', label: 'Address', kind: 'radio', value: mode, options: [
      ['subdomain', 'A name of its own', sub.ok ? address('subdomain', o.name, sub.domain) + '. Anything works there.' : sub.why],
      ['path', 'A path here', address('path', o.name) + '. For APIs and simple servers; a dev server may not load.'],
    ] });
    if (o.projects && o.projects.length) {
      fields.push({ name: 'project', label: 'Project', kind: 'select', value: o.project || '', options: [['', 'None']].concat(o.projects) });
      fields.push({ kind: 'note', hint: true, text: 'Its outside collaborators can open it.' });
    }
    fields.push({ name: 'public', kind: 'check', label: 'Public', value: !!o.public, desc: 'Anyone with the address can open it, without signing in to Crundi.' });
    if (o.watch !== false) fields.push({ name: 'watch', kind: 'check', label: 'Warn me if it goes down', value: false });
    DS.form({
      title: o.title || (port && o.fixedPort ? 'Add a forward to port ' + port : 'Add a forward'),
      intro: INTRO, okLabel: o.okLabel || 'Add', okIcon: o.okLabel && o.okLabel !== 'Add' ? 'check' : 'plus', required: o.nameRequired ? 'name' : undefined,
      fields: fields,
      onOk: async function (v) {
        var p = o.fixedPort && port ? port : Number(v.port);
        if (!(p >= 1 && p <= 65535)) return { ok: false, error: 'Give the port to forward, 1 to 65535', field: 'port' };
        var name = String(v.name || '').trim().toLowerCase(), why = nameWhy(name, o.nameRequired);
        if (why) return { ok: false, error: why, field: 'name' };
        var m = v.mode === 'subdomain' && sub.ok ? 'subdomain' : 'path';
        if (v.public) {
          var yes = await DS.ask({ title: 'Publish ' + (name || 'it') + '?', body: 'Anyone who knows the address reaches it without signing in to Crundi. Only do this for something that has its own sign-in.', confirm: 'Publish', danger: true }, { icon: 'globe' });
          // Not published: the form stays as it was, and says why nothing happened.
          if (yes !== true) return { ok: false, error: 'Not published. Untick Public to add it for signed-in people only.', field: 'public' };
        }
        var first = (o.before ? await o.before(name, !!v.public) : null) || {};
        var body = { name: name, port: p, mode: m, public: !!v.public, project: o.projects && o.projects.length ? (v.project || '') : (o.project || '') };
        if (o.description) body.description = o.description;
        if (first.replace) body.replace = true;
        var d = await json(o.apiFetch, '/api/forwards', 'POST', body);
        var refused = !d.pendingApproval && (!d.ok || d.error);
        if (first.undo && (refused || d.pendingApproval)) await first.undo();
        if (refused) {
          return { ok: false, error: d.error || 'Could not add the forward', field: /name|reserved/i.test(d.error || '') ? 'name' : /port/i.test(d.error || '') && !o.fixedPort ? 'port' : undefined };
        }
        if (o.after && !d.pendingApproval) await o.after(d);
        // The forward is made; a refused "Warn me" is said, not dropped (the forward stays, the rest can be done in its menu).
        if (v.watch && d.forward && d.forward.host) {
          var w = await json(o.apiFetch, '/api/forwards/' + encodeURIComponent(d.forward.host), 'PATCH', { watch: true });
          if (!w || w.ok === false || w.error) d.watchError = 'Added, but it could not be watched: ' + ((w && w.error) || 'no answer') + '. Try "Warn me if it goes down" in its menu.';
        }
        if (o.done) o.done(d, body);
        if (d.watchError && window.CrundiToast) window.CrundiToast.show(d.watchError, 'error');
        return true;
      },
    });
    // A subdomain this server cannot make is greyed, with its reason (the shared tiles have no "off" of their own).
    var dlg = document.querySelectorAll('.ds-dlg.is-open'), f = dlg[dlg.length - 1];
    if (f && !sub.ok) {
      Array.prototype.forEach.call(f.querySelectorAll('.ds-opt'), function (b) {
        if (b.__v !== 'subdomain') return;
        b.disabled = true; b.setAttribute('aria-disabled', 'true'); b.title = sub.why;
      });
    }
    // The address follows the name as it is typed.
    var input = f && f.querySelector('input[name="name"]');
    if (input) input.addEventListener('input', function () {
      Array.prototype.forEach.call(f.querySelectorAll('.ds-opt'), function (b) {
        var d = b.querySelector('.ds-opt__d');
        if (!d) return;
        var t = b.__v === 'subdomain' ? (sub.ok ? address('subdomain', input.value, sub.domain) + '. Anything works there.' : sub.why) : address('path', input.value) + '. For APIs and simple servers; a dev server may not load.';
        if (d.textContent !== t) d.textContent = t;
      });
    });
  }

  // The forwards by what is behind each (GET /api/docker/forwards' state), as Docker's Forwards view, Info and
  // Android's FwdGroup: their words, their help and their dot. Running is the one group with nothing to explain.
  var GROUPS = [
    { state: 'orphaned', title: 'Nothing behind it', help: 'No container publishes this port and nothing answers on it. Left over from something that is gone, most likely.', dot: 'warn' },
    { state: 'stopped', title: 'Container stopped', help: 'The container that publishes this port is not running.', dot: 'bad' },
    { state: 'container', title: 'Running container', help: '', dot: 'ok' },
    { state: 'other', title: 'Another program', help: 'Something on this machine answers on the port, but not a container.', dot: 'idle' },
  ];

  window.CrundiForwardForm = { GROUPS: GROUPS, open: open, _: { address: address, nameWhy: nameWhy, subdomainOf: subdomainOf } };
})();
