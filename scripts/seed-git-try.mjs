#!/usr/bin/env node
/**
 * The Git seed of the owner's try (docs/build/redesign-7b.md 10).
 *
 *   node scripts/seed-git-try.mjs <dataDir> <alias> <tryFolder> [--again]
 *
 * Registers two projects in the try's data:
 *   <alias>-git  <tryFolder>/gitproj, with its linked worktree gitproj-fix, its bare
 *                gitproj-origin.git (two commits ahead) and gitproj-shared.git beside it;
 *   <alias>-two  <tryFolder>/twoproj, not a repository, holding web/ and api/.
 * The repositories come from scripts/git-fixture.mjs buildTry (fixed names and dates).
 *
 * Without --again an existing gitproj is left as it is (owner-try.sh up may run twice);
 * with --again (owner-try.sh git <name>) the folders are removed and made again from
 * nothing. Writes only inside the try's folder (scripts/try-guard.mjs), never into the
 * live server's data.
 */
import { existsSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { tryRootOf, insideTry, outsideTry } from './try-guard.mjs';

const FOLDERS = ['gitproj', 'gitproj-fix', 'gitproj-origin.git', 'gitproj-shared.git', 'twoproj'];

export async function seedGit({ dataDir, alias, tryFolder, again = false, log = () => {} }) {
  if (!dataDir || !tryFolder) return { ok: false, error: 'Give the try\'s data folder and its folder' };
  const data = resolve(String(dataDir));
  const h = homedir();
  for (const live of [join(h, '.config', 'crundi'), join(h, '.local', 'share', 'crundi')].map((p) => resolve(p))) {
    if (data === live || data.startsWith(live + sep)) return { ok: false, error: `${data} is the live server's data: seeds go only into a try's own data folder` };
  }
  if (!/^[a-z][a-z0-9-]{0,30}$/.test(String(alias || ''))) return { ok: false, error: 'Give the try\'s alias (lowercase letters, digits and -)' };
  const root = tryRootOf(data);
  const at = resolve(String(tryFolder));
  if (!insideTry(root, at)) return { ok: false, error: `${at} is outside this try's folder ${root}: seeds write only inside the try` };

  process.env.DATA_DIR = data;
  if (!process.env.DOTENV_PATH) process.env.DOTENV_PATH = join(data, '.env');
  process.env.CRUNDI_DEV ||= '1';
  mkdirSync(data, { recursive: true });
  const { config } = await import('../src/config.js');
  if (resolve(config.dataDir) !== data) return { ok: false, error: `This process already uses the data folder ${config.dataDir}: run the seed in a process of its own` };
  const { getProject, registerProject } = await import('../src/project-store.js');

  const projects = [[`${alias}-git`, join(at, 'gitproj'), 'Git try'], [`${alias}-two`, join(at, 'twoproj'), 'Two repositories']];
  for (const [name, dir] of projects) {
    const why = outsideTry(root, name, dir);
    if (why) return { ok: false, error: why };
    const known = getProject(name);
    if (known) { const w = outsideTry(root, name, known.path, { found: true }); if (w) return { ok: false, error: w }; }
  }

  const made = existsSync(join(at, 'gitproj', '.git'));
  if (made && !again) log(`${join(at, 'gitproj')} is there already: left as it is (owner-try.sh git makes it again)`);
  else {
    for (const f of FOLDERS) {
      const p = join(at, f);
      if (!insideTry(root, p)) return { ok: false, error: `${p} is outside the try` };
      if (existsSync(p)) rmSync(p, { recursive: true, force: true, maxRetries: 3 });
    }
    // The builder sets a fixed identity and no global config for its own git calls, in this process only.
    const keep = { ...process.env };
    const { buildTry } = await import('./git-fixture.mjs');
    try { buildTry(at, { tryRoot: root }); } finally {
      for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k];
      Object.assign(process.env, keep);
    }
    log(`made the repositories in ${at}`);
  }
  for (const [name, dir, title] of projects) {
    if (getProject(name)) continue;
    const r = registerProject(name, dir, title);
    if (r && r.ok === false) return { ok: false, error: r.error || `Could not add the project ${name}` };
    log(`added the project ${name} (${dir})`);
  }
  return { ok: true, projects: projects.map(([name, dir]) => ({ alias: name, dir })) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2).filter((a) => a !== '--again');
  const [dataDir, alias, tryFolder] = args;
  const r = await seedGit({ dataDir, alias, tryFolder, again: process.argv.includes('--again'), log: (s) => console.log('seed-git-try: ' + s) });
  if (!r.ok) { console.error('seed-git-try: ' + r.error); process.exit(1); }
  for (const p of r.projects) console.log(`seed-git-try: ${p.alias} → ${p.dir}`);
}
