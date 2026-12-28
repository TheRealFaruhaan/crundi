// Signing in to Claude from a chat, with Claude Code's own command.
//
// `claude auth login` prints a claude.ai address, waits for the code that page gives, and keeps the login
// itself. Crundi only carries the address to the person and the code to the command's stdin: it never sees
// a token, and the code is never logged or stored. (As 2.1.358 does it, without a terminal: the address on
// stdout; "That doesn't look like the full code" on stderr with the command still waiting; "Couldn't log
// in: ..." on stderr and exit 1 for a code claude.ai refuses; exit 0 once signed in.) On a server that is
// someone's own PC the command also opens the browser there, and may finish with no code at all.
//
// One sign-in at a time: the login is the server's, so every chat waiting for it shares the one address.

import { spawn } from 'node:child_process';
import { homedir } from 'node:os';

const URL_WAIT_MS = 30_000;
const CODE_WAIT_MS = 60_000;
const KEEP_MS = 30 * 60_000;   // an address nobody used: the command is ended

/* eslint-disable-next-line no-control-regex */
const plain = (t) => String(t).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

/** What signs Claude Code in ahead of a claude.ai login: with one of these set, signing in changes nothing. */
const OTHER_AUTH = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'];
export function signinApplies(env = process.env) { return !OTHER_AUTH.some((k) => env[k]); }

/**
 * @param {{ bin: () => string|null, onSignedIn?: () => void }} o  onSignedIn: also when the browser on this
 *   machine finished it without a code
 */
export function createClaudeSignin({ bin, onSignedIn = () => {} }) {
  let run = null;   // { proc, url, ready, err, checking }

  function end() {
    const r = run;
    run = null;
    if (!r) return;
    clearTimeout(r.keep);
    try { r.proc.kill(); } catch { /* already gone */ }
  }

  /** The address to sign in at: the running command's, or a new one's. */
  function start({ fresh = false } = {}) {
    if (run && !fresh) return run.ready;
    end();
    const exe = bin();
    if (!exe) return Promise.resolve({ ok: false, error: 'Claude Code is not installed on this server' });
    let proc;
    // A .cmd shim (npm on Windows) needs a shell; its path is ours, not anyone's input.
    const shim = /\.(cmd|bat)$/i.test(exe);
    try {
      proc = spawn(shim ? `"${exe}"` : exe, ['auth', 'login', '--claudeai'], {
        cwd: homedir(), stdio: ['pipe', 'pipe', 'pipe'], shell: shim, windowsHide: true,
      });
    } catch (e) { return Promise.resolve({ ok: false, error: e.message }); }
    const r = { proc, url: '', err: '', checking: null, keep: null };
    run = r;
    r.keep = setTimeout(() => { if (run === r) end(); }, KEEP_MS);
    r.keep.unref?.();
    proc.stdin.on('error', () => { /* it ended first: its exit says so */ });
    let out = '';
    r.ready = new Promise((resolve) => {
      const wait = setTimeout(() => { if (run === r) end(); resolve({ ok: false, error: 'Claude Code gave no sign-in address' }); }, URL_WAIT_MS);
      const settle = (v) => { clearTimeout(wait); resolve(v); };
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (d) => {
        if (r.url) return;
        out += d;
        // Whole only once something follows it: a piece of an address is not one.
        const m = /(https:\/\/\S+)\s/.exec(plain(out));
        if (m) { r.url = m[1]; settle({ ok: true, url: r.url }); }
      });
      proc.stderr.setEncoding('utf8');
      proc.stderr.on('data', (d) => {
        r.err = (r.err + plain(d)).slice(-2000);
        if (r.checking && /doesn.t look like the full code/i.test(r.err)) r.checking({ ok: false, retry: true, error: lastLine(r.err) });
      });
      proc.on('error', (e) => { if (run === r) run = null; clearTimeout(r.keep); settle({ ok: false, error: e.message }); r.checking?.({ ok: false, error: e.message }); });
      // 'close', not 'exit': its last words are read by then.
      proc.on('close', (code) => {
        const current = run === r;
        if (current) run = null;
        clearTimeout(r.keep);
        const error = lastLine(r.err) || 'The sign-in ended before it was finished';
        settle({ ok: false, error });
        r.checking?.(code === 0 ? { ok: true } : { ok: false, error });
        if (code === 0 && current) onSignedIn();
      });
    });
    return r.ready;
  }

  /** The code the person pasted. `retry`: the same address still stands. */
  function submit(code) {
    const r = run;
    if (!r) return Promise.resolve({ ok: false, error: 'That sign-in link had expired.' });
    if (r.checking) return Promise.resolve({ ok: false, retry: true, error: 'A code is already being checked.' });
    r.err = '';
    return new Promise((resolve) => {
      const wait = setTimeout(() => { if (run === r) end(); r.checking?.({ ok: false, error: 'Claude did not answer in time.' }); }, CODE_WAIT_MS);
      r.checking = (v) => { clearTimeout(wait); r.checking = null; resolve(v); };
      r.proc.stdin.write(String(code).replace(/\s+/g, '') + '\n');
    });
  }

  return { start, submit, cancel: end };
}

const lastLine = (t) => (String(t).split('\n').map((l) => l.trim()).filter(Boolean).pop() || '').replace(/^Couldn.t log in:\s*/i, '');
