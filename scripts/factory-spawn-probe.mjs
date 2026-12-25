/**
 * factory-spawn-probe.mjs — the command line a factory step's chat is
 * launched with, through the real path (factory-runner.js claudeUiAgents →
 * claudeUi.create) against the stand-in claude (fake-claude.mjs).
 *
 * Used by scripts/test-factory-autocompact.mjs, and run once on the base
 * commit (47bac06d) to record scripts/fixtures/factory-spawn-args.json: a
 * factory without autocompact must launch exactly as it did then.
 *
 * The caller sets DATA_DIR, HOME, USERPROFILE, PROJECTS_DIR (with a 'proj'
 * folder) and puts fake-claude on PATH before importing this module.
 */
import { join } from 'node:path';

/** The cases: what the runner asks for on a new chat, a resume, and the Director. */
export function spawnCases(tmp) {
  const base = {
    project: 'proj', title: 'Web lead', cwd: join(tmp, 'projects', 'proj'), model: 'sonnet', effort: 'low',
    skipPermissions: false, permissionMode: 'default', background: true, systemPromptExtra: 'You are Web lead in a factory.',
    runId: 'run_probe', role: 'employee', employeeId: 'weblead', addDirs: [], allowedTools: ['Bash(git status:*)'], disallowedTools: [],
  };
  return [
    ['new', { ...base }],
    ['resume', { ...base, resumeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }],
    ['director', { ...base, title: 'Director', role: 'manager', employeeId: 'manager', model: 'opus', effort: 'high' }],
  ];
}

/** One launch's argument list with the folder and the chat's id made plain. */
export function plainArgs(args, tmp) {
  const t = String(tmp);
  return args.map(a => String(a).split(t).join('<tmp>').replace(/[0-9a-f]{16}/g, '<id>').replace(/\\/g, '/'));
}

/**
 * Launch each case and return { name: args }. extra(o) may add to a case's
 * options (the autocompact test gives one person a size).
 */
export async function probe({ tmp, fake, extra = () => ({}), cases = spawnCases(tmp) }) {
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const { claudeUiAgents } = await import('../src/factory-runner.js');
  const ui = createClaudeUiSessions({});
  const agents = claudeUiAgents(ui, { dataDir: process.env.DATA_DIR });
  const out = {};
  for (const [name, o] of cases) {
    const n = fake.launches().length;
    const res = await agents.spawn({ ...o, ...extra(name, o) });
    const end = Date.now() + 20000;
    while (fake.launches().length <= n && Date.now() < end) await new Promise(r => setTimeout(r, 20));
    out[name] = res && res.ok ? plainArgs(fake.launches().at(-1) || [], tmp) : { error: res && res.error };
    if (res && res.ok) ui.close(res.id);
  }
  return { out, ui };
}
