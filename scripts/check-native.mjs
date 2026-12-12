#!/usr/bin/env node
/**
 * check-native.mjs: do the native modules in a Crundi tree load with this Node?
 *
 * A release tarball ships node_modules already built. Whether they work on
 * THIS machine is only known by loading them: a module built on a newer Linux
 * needs a newer glibc and fails at require() (1.21.8-dev.11's node-pty did, and
 * every terminal with it). install.sh runs this on the unpacked copy before it
 * touches the install, and the release job runs it on what it is about to pack.
 *
 *   node scripts/check-native.mjs [--root DIR] [--installed DIR] [--strict] [--porcelain]
 *
 *   --root DIR       the tree to check (default: the one this script is in)
 *   --installed DIR  the install being replaced: a module that works there but
 *                    not in --root is a loss, and counts as a failure
 *   --strict         every module that is present must load (release builds)
 *   --porcelain      one line per module for scripts: name, status, fatal, why
 *
 * Exits 1 when something that must load does not.
 *
 * Which must load: node-pty always (no terminals and no shells without it).
 * The others the server already runs without where they cannot work (screen
 * capture on a box with no display libraries, the voice models), so on their
 * own they are reported and do not stop an install. They do stop an UPDATE that
 * would take away one that works today.
 */
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Every native module the server ships, and what is lost without it. */
export const NATIVE_MODULES = Object.freeze([
  // `binary`: node-pty looks for its native file in several places and reports
  // the last miss ("Cannot find module ./prebuilds/..."), which hides why the
  // one that IS there did not load. Loading that file itself gives the reason.
  { name: 'node-pty', required: true, loses: 'terminals, shells and Claude sessions', binary: 'build/Release/pty.node' },
  { name: 'node-screenshots', required: false, loses: 'screen and window capture' },
  { name: 'onnxruntime-node', required: false, loses: 'voice check' },
  // Comes with @huggingface/transformers (optional), for the voice memory search.
  { name: 'sharp', required: false, loses: 'voice memory search' },
]);

/** The one line of a failed require() worth showing. */
export function loadError(stderr, fallback = 'it did not load') {
  const lines = String(stderr || '').split('\n').map(l => l.trim()).filter(Boolean);
  const err = lines.find(l => /^(\w*Error|Error \[\w+\]):/.test(l));
  return (err || lines[lines.length - 1] || fallback).replace(/^\w*Error(?: \[\w+\])?:\s*/, '').slice(0, 400);
}

/**
 * Load one module from a tree, in a process of its own: a broken binary can
 * take the process that loads it down, and that must not be this one.
 * Returns { status: 'ok' | 'failed' | 'absent', error }.
 */
export function loadModule(root, name, binary = '') {
  const dir = join(root, 'node_modules', name);
  if (!existsSync(dir)) return { status: 'absent', error: 'it is not in node_modules' };
  const tryLoad = (what) => {
    const r = spawnSync(process.execPath, ['-e', 'require(process.argv[1])', what], {
      cwd: root, encoding: 'utf8', timeout: 120000, windowsHide: true,
      // The tree's own modules only, wherever this was started from.
      env: { ...process.env, NODE_PATH: '' },
    });
    if (r.error) return { status: 'failed', error: r.error.message };
    if (r.status === 0) return { status: 'ok', error: '' };
    if (r.signal) return { status: 'failed', error: `loading it crashed Node (${r.signal})` };
    return { status: 'failed', error: loadError(r.stderr) };
  };
  const r = tryLoad(name);
  if (r.status === 'failed' && binary && existsSync(join(dir, binary))) {
    const direct = tryLoad(join(dir, binary));
    if (direct.status === 'failed') return direct;
  }
  return r;
}

/**
 * Check a tree. Returns { results: [{ name, required, loses, status, error,
 * fatal, lost }], ok }: `fatal` marks what must stop an install, `lost` a
 * module that loads in the installed tree and not in this one.
 */
export function checkNative({ root, installed = '', strict = false, modules = NATIVE_MODULES, load = loadModule } = {}) {
  const results = modules.map((m) => {
    const r = load(root, m.name, m.binary || '');
    const out = { name: m.name, required: !!m.required, loses: m.loses || '', status: r.status, error: r.error, fatal: false, lost: false };
    if (r.status === 'ok') return out;
    if (m.required) { out.fatal = true; return out; }
    if (r.status === 'absent') return out;
    if (strict) { out.fatal = true; return out; }
    if (installed && resolve(installed) !== resolve(root) && load(installed, m.name).status === 'ok') {
      out.fatal = true; out.lost = true;
      out.error += ' (it works in the installed version, and this would take it away)';
    }
    return out;
  });
  return { results, ok: !results.some(r => r.fatal) };
}

function main(argv) {
  const here = join(dirname(fileURLToPath(import.meta.url)), '..');
  const opt = { root: here, installed: '', strict: false };
  let porcelain = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') opt.root = resolve(argv[++i] || '');
    else if (argv[i] === '--installed') opt.installed = resolve(argv[++i] || '');
    else if (argv[i] === '--strict') opt.strict = true;
    else if (argv[i] === '--porcelain') porcelain = true;
    else { console.error('check-native: unknown option ' + argv[i]); return 2; }
  }
  const { results, ok } = checkNative(opt);
  for (const r of results) {
    if (porcelain) {
      // Tabs between fields, so the reason stays one field whatever it says.
      console.log([r.name, r.status, r.fatal ? 'fatal' : (r.status === 'ok' ? 'ok' : 'warn'), r.error.replace(/[\t\r\n]+/g, ' ')].join('\t'));
    } else if (r.status === 'ok') {
      console.log(`ok       ${r.name}`);
    } else if (r.status === 'absent' && !r.fatal) {
      console.log(`absent   ${r.name} (optional; without it there is no ${r.loses})`);
    } else {
      console.log(`${r.fatal ? 'FAILED ' : 'warning'}  ${r.name}: ${r.error}`
        + (r.fatal ? '' : ` (carrying on without ${r.loses})`));
    }
  }
  return ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(main(process.argv.slice(2)));
}
