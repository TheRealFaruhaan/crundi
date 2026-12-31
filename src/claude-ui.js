/**
 * claude-ui.js — Claude Code chat-session manager for Crundi.
 *
 * The UI counterpart to claude-terminals.js. Where terminal mode attaches a PTY
 * and streams raw bytes, UI mode spawns the SAME `claude` binary with the
 * newline-delimited JSON protocol and reconstructs a structured conversation:
 * assistant text, thinking, tool calls, permission prompts and multiple-choice
 * questions — everything the interactive CLI renders, as data.
 *
 * We deliberately drive the user's own installed CLI rather than
 * @anthropic-ai/claude-agent-sdk: Anthropic does not permit third-party products
 * to run the Agent SDK on claude.ai subscription auth (API-key only, unless
 * previously approved), whereas spawning the CLI the user already logged into is
 * exactly what terminal mode has always done. It also keeps the dependency count
 * at zero — the SDK ships a ~320 MB bundled CLI per platform.
 *
 * Wire protocol (captured from the SDK's own transport, all NDJSON):
 *
 *   spawn: claude --output-format stream-json --verbose --input-format stream-json
 *                 --permission-prompt-tool stdio --setting-sources=user,project,local
 *                 [--permission-mode M] [--model M] [--effort E] [--continue|--resume ID]
 *
 *   host -> cli   {"type":"control_request","request_id":R,"request":{"subtype":"initialize",...}}
 *                 {"type":"user","message":{"role":"user","content":[{"type":"text","text":"..."}]}}
 *                 {"type":"control_response","response":{"subtype":"success","request_id":R,"response":{...}}}
 *
 *   cli  -> host  {"type":"system","subtype":"init",...}            session_id, model, tools, slash_commands
 *                 {"type":"assistant","message":{...}}              text / thinking / tool_use blocks
 *                 {"type":"user","message":{...}}                   tool_result blocks
 *                 {"type":"stream_event",...}                       token deltas (--include-partial-messages)
 *                 {"type":"result",...}                             turn finished, cost, duration
 *                 {"type":"control_request","request":{"subtype":"can_use_tool",...}}   permission prompt
 *
 * `can_use_tool` is answered with a control_response carrying
 * {behavior:'allow'|'deny', updatedInput, toolUseID}. AskUserQuestion arrives on
 * the same channel with requires_user_interaction:true — the host renders the
 * choices and answers by injecting an `answers` map into updatedInput.
 */

import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import { existsSync, readdirSync, statSync, fstatSync, openSync, readSync, closeSync, mkdirSync, writeFileSync, readFileSync, renameSync, unlinkSync } from 'fs';
import { join, delimiter, resolve as resolvePath } from 'path';
import { homedir } from 'os';
import { randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import { COLLABORATOR_CLAUDE_TOOLS, collaboratorSettings } from './access-policy.js';
import { sandboxStatus, capDropLauncher, worktreeGitPaths, chatHomeRead } from './collab-sandbox.js';

/**
 * The environment a collaborator's Claude — and so their shell — starts with.
 *
 * NOT process.env. Crundi's own environment carries its internal API key and
 * whatever the owner configured it with (bot token, sign-in secrets), and a
 * collaborator's `env` would print all of it. Only what a shell and the CLI
 * need is passed through, and package caches point at their own folder.
 */
/**
 * Summaries Claude Code makes itself, on the person's own subscription, that
 * a headless (stream-json) session leaves off unless asked:
 *   CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES   a `tool_use_summary` frame after a
 *     batch of tool calls ("Read a.txt twice, listed files"), see
 *     handleToolUseSummary;
 *   CLAUDE_CODE_AGENT_PROGRESS_SUMMARIES  a model-written `summary` on a
 *     subagent's task_progress about every 30 seconds (with
 *     agentProgressSummaries in initialize).
 * Both are internal to Claude Code: a version without them sends nothing
 * extra, and nothing here depends on them arriving.
 */
const SUMMARY_ENV = { CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES: '1', CLAUDE_CODE_AGENT_PROGRESS_SUMMARIES: '1' };

/**
 * Claude Code's own recap instruction (the one its terminal shows when you
 * come back to a session), asked as a side question.
 */
export const RECAP_PROMPT = 'The user stepped away and is coming back. Recap in under 40 words, 1-2 plain sentences, no markdown. Lead with the overall goal and current task, then the one next action. Skip root-cause narrative, fix internals, secondary to-dos, and em-dash tangents.';
/** A chat left idle this long after a turn gets a recap of where it stands. */
export const RECAP_IDLE_MS = Number(process.env.CRUNDI_RECAP_IDLE_MS) > 0 ? Number(process.env.CRUNDI_RECAP_IDLE_MS) : 5 * 60_000;  // the env: for trying it out
const MAX_RECAP = 400;
const MAX_ASIDE_QUESTION = 2000;
const MAX_ASIDE_ANSWER = 8000;

function collaboratorEnv(collaborator) {
  const keep = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE',
    'TERM', 'TZ', 'TMPDIR', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'CLAUDE_CONFIG_DIR'];
  const env = {};
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k];
  env.CRUNDI_UI_SESSION = '1';
  Object.assign(env, SUMMARY_ENV);
  const c = collaborator && collaborator.cacheDir;
  if (c) {
    Object.assign(env, {
      XDG_CACHE_HOME: c,
      npm_config_cache: join(c, 'npm'),
      YARN_CACHE_FOLDER: join(c, 'yarn'),
      PIP_CACHE_DIR: join(c, 'pip'),
      GOCACHE: join(c, 'go-build'),
      GOMODCACHE: join(c, 'go-mod'),
      CARGO_HOME: join(c, 'cargo'),
      BUN_INSTALL_CACHE_DIR: join(c, 'bun'),
    });
  }
  return env;
}
import { config } from './config.js';
import { noteRateLimitEvent } from './usage.js';
import { getProject } from './project-store.js';
import { collaboratorHidden } from './worktree-roots.js';
import { hasExistingConversation, writeMcpConfig, skipPermissionsBlocker } from './claude-terminals.js';
import { systemPromptArgs, collaboratorPromptLayer } from './system-prompt.js';
import { attributionFor, attributionArgs } from './attribution.js';
import { claimSession, releaseSession, isSessionClaimed } from './claude-sessions.js';
import { chatToken } from './chat-token.js';
import { TITLE_BY_PERSON, TITLE_BY_AUTO, titleByOf, titleHeld, heldTitleError, isLaunchTitle, chatIconStore, cleanChatIcon } from './chat-title.js';
import { chatTitleStore } from './chat-title-store.js';
import { titlesFromChat } from './chat-autotitle.js';
import { modelStore, currentModelStore, windowOf, nameOf as modelNameOf, EFFORT_LEVELS } from './chat-models.js';
import { savedFor, readAutocompact, writeAutocompact, envWindow, ENV_WINDOW } from './claude-settings.js';
import { chatDefaults, normalAutocompact, autocompactArgs, launchPermissionArgs } from './chat-defaults.js';
import { waitingOf, waitingKey } from './chat-waiting.js';
import { createClaudeSignin, signinApplies } from './claude-signin.js';

const isWin = process.platform === 'win32';
const MAX_MESSAGES = 2000;      // conversation entries kept per session
const MAX_TEXT = 200_000;       // chars kept per streamed text block

/**
 * Resolve the `claude` executable to an absolute path.
 *
 * child_process.spawn() without a shell does not apply PATHEXT on Windows, so a
 * bare "claude" fails to launch even when it works in cmd. Terminal mode dodges
 * this by going through `cmd /c`; we need a real path because we own the pipes.
 */
let _claudeBin = null;
export function resolveClaudeBin() {
  if (_claudeBin) return _claudeBin;
  const names = isWin ? ['claude.exe', 'claude.cmd', 'claude.bat', 'claude'] : ['claude'];
  const dirs = [
    join(process.env.HOME || process.env.USERPROFILE || '', '.local', 'bin'),
    ...String(process.env.PATH || '').split(delimiter).filter(Boolean),
  ];
  for (const dir of dirs) {
    for (const n of names) {
      const p = join(dir, n);
      if (existsSync(p)) { _claudeBin = p; return p; }
    }
  }
  return null;
}

/** Directory Claude Code stores a project's transcripts in. */
function transcriptDir(projectPath) {
  const encoded = resolvePath(projectPath).replace(/[^a-zA-Z0-9]/g, '-');
  return join(homedir(), '.claude', 'projects', encoded);
}

// Only the tail of a huge transcript is read: replay shows the last few hundred
// entries anyway, and parsing a 100 MB file would stall the launch.
const TRANSCRIPT_REPLAY_TAIL_BYTES = 16 * 1024 * 1024;

/** A user turn's text, or '' when it is not something the user typed. */
function transcriptUserText(rec) {
  if (rec.isMeta || rec.isCompactSummary || rec.isVisibleInTranscriptOnly) return '';
  const c = rec.message && rec.message.content;
  let text = '';
  if (typeof c === 'string') text = c;
  else if (Array.isArray(c)) {
    if (c.some(b => b && b.type === 'tool_result')) return '';
    text = c.map(b => (b && b.type === 'text' ? b.text : (b && b.type === 'image' ? '[image]' : ''))).filter(Boolean).join('\n');
  }
  // trim() keeps a leading zero-width space (sendMessage's path guard).
  text = String(text || '').replace(/^\u200b/, '').trim();
  // Slash-command plumbing, injected reminders and a background task's
  // completion notice are the CLI talking to itself, not the user. The live
  // stream never carries a <task-notification>, so only a replay could show
  // one, as if the person had typed it.
  if (!text || /^<(command-name|command-message|local-command-stdout|local-command-stderr|system-reminder|task-notification)>/.test(text)) return '';
  return text;
}

/** The first line of an /autocompact's reply in a transcript's local_command record, else ''. */
function autocompactSaid(rec) {
  const c = typeof rec.content === 'string' ? rec.content : '';
  const isIt = (rec.commandRun && rec.commandRun.command === 'autocompact') || /<local-command-stdout>\s*Auto-compact window/.test(c);
  if (!isIt) return '';
  const m = /<local-command-stdout>([\s\S]*?)(<\/local-command-stdout>|$)/.exec(c);
  return (m ? m[1] : c).trim().split('\n')[0].trim().slice(0, 600);
}

/**
 * Rebuild chat entries for one conversation from Claude's own transcript.
 *
 * Crundi stores only the latest conversation per project, so picking any other
 * one from the session chooser had nothing to show. The transcript is the
 * source of truth and always exists for a resumable conversation. Entries come
 * back in the same shapes the live stream produces, so they render identically.
 *
 * @returns {{uuid:string, messages:object[], agents:object[]}|null}
 */
export function readTranscriptHistory(projectPath, uuid, {
  maxMessages = 200, maxBytes = 256 * 1024, genId = () => randomUUID(),
} = {}) {
  if (!projectPath || !/^[0-9a-f-]{8,}$/i.test(String(uuid || ''))) return null;
  const file = join(transcriptDir(projectPath), `${uuid}.jsonl`);
  let raw = '';
  try {
    const size = statSync(file).size;
    if (size <= TRANSCRIPT_REPLAY_TAIL_BYTES) raw = readFileSync(file, 'utf8');
    else {
      const fd = openSync(file, 'r');
      try {
        const buf = Buffer.alloc(TRANSCRIPT_REPLAY_TAIL_BYTES);
        readSync(fd, buf, 0, buf.length, size - buf.length);
        raw = buf.toString('utf8');
        raw = raw.slice(raw.indexOf('\n') + 1); // drop the partial first line
      } finally { closeSync(fd); }
    }
  } catch { return null; }

  const messages = [];
  const tools = new Map();
  const seenBlocks = new Set();
  for (const line of raw.split('\n')) {
    if (!line) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    if (!rec || rec.isSidechain) continue;
    // When it was said (capability 'chat-times'): the record's own timestamp.
    const t = Date.parse(rec.timestamp || '');
    const at = Number.isFinite(t) && t > 0 ? { at: t } : {};
    if (rec.type === 'system' && rec.subtype === 'compact_boundary') {
      messages.push({ id: genId(), kind: 'notice', text: 'Conversation compacted', ...at });
      continue;
    }
    // Claude Code's /autocompact, sent by Crundi or typed by the person: one
    // notice with its own words (docs/build/redesign-4.md, D5 and 2.8 item 9).
    // Its <command-name> user record is already left out as plumbing.
    if (rec.type === 'system' && rec.subtype === 'local_command') {
      const said = autocompactSaid(rec);
      if (said) messages.push({ id: genId(), kind: 'notice', text: said, command: 'autocompact', ...at });
      continue;
    }
    if (rec.type === 'user') {
      const text = transcriptUserText(rec);
      if (text) { messages.push({ id: genId(), kind: 'user', text: text.slice(0, MAX_TEXT), ...at }); continue; }
      const c = rec.message && rec.message.content;
      if (!Array.isArray(c)) continue;
      for (const block of c) {
        if (!block || block.type !== 'tool_result') continue;
        const target = tools.get(block.tool_use_id);
        if (!target) continue;
        const content = Array.isArray(block.content)
          ? block.content.map(x => (x.type === 'text' ? x.text : `[${x.type}]`)).join('\n')
          : (typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? ''));
        Object.assign(target, { status: 'done', result: String(content).slice(0, MAX_TEXT), isError: !!block.is_error });
      }
      continue;
    }
    if (rec.type !== 'assistant') continue;
    const c = rec.message && rec.message.content;
    if (!Array.isArray(c)) continue;
    for (const block of c) {
      if (!block) continue;
      // The CLI writes one record per content block and can repeat a block
      // when a message is re-emitted; the tool id or text dedupes it.
      if (block.type === 'tool_use') {
        if (!block.id || tools.has(block.id)) continue;
        const entry = { id: genId(), kind: 'tool', toolUseId: block.id, name: block.name,
          input: block.input || {}, status: 'unanswered', result: null, isError: false, ...at };
        tools.set(block.id, entry);
        messages.push(entry);
      } else if (block.type === 'text' || block.type === 'thinking') {
        const text = String((block.type === 'text' ? block.text : block.thinking) || '');
        // Thinking is often stored redacted: an empty body plus a signature.
        if (!text.trim()) continue;
        const k = `${rec.message.id || ''}:${block.type}:${text.length}:${text.slice(0, 64)}`;
        if (seenBlocks.has(k)) continue;
        seenBlocks.add(k);
        messages.push({ id: genId(), kind: block.type === 'text' ? 'assistant-text' : 'thinking', text: text.slice(0, MAX_TEXT), tokens: 0, ...at });
      }
    }
  }
  // A tool with no result in the transcript never finished; 'running' would
  // spin forever on a process that is gone.
  for (const t of tools.values()) if (t.status === 'unanswered') t.status = 'done';

  let msgs = messages.slice(-maxMessages);
  while (msgs.length > 1 && JSON.stringify(msgs).length > maxBytes) {
    msgs = msgs.slice(Math.max(1, Math.floor(msgs.length * 0.25)));
  }
  if (!msgs.some(m => m.kind !== 'notice')) return null;
  return { uuid: String(uuid), messages: msgs, agents: [] };
}

/**
 * Approximate a transcript's context size in tokens.
 *
 * Assistant messages record their own `usage`, and input + cache_read +
 * cache_creation on a late message is exactly the context the model was carrying
 * — the same number Claude Code quotes ("this session is … 180.6k tokens").
 * Only the file's tail is scanned, so this stays cheap on multi-MB transcripts.
 *
 * Take the LAST such record, never the largest. `/compact` keeps writing to the
 * same transcript, so the peak is a historical high-water mark that survives the
 * compaction that was supposed to clear it — a compacted session would stay
 * flagged as heavy forever. The final record is the context a resume inherits.
 *
 * Sidechain records are subagent turns carrying their own small contexts; they
 * would understate the main thread, so prefer the last main-thread record.
 */
function estimateTranscriptTokens(file, size) {
  return transcriptStats(file, size).tokens;
}

/**
 * The context a resume would inherit (see above) and the model that carried it, from the same one bounded
 * tail read (docs/build/redesign-4.md, 2.2). `model` is message.model of the last main-thread assistant
 * record with usage (never "<synthetic>"), else the last sidechain one's, else ''. A tail with no assistant
 * record at all (one huge tool result) gives '' rather than a second read.
 * @returns {{tokens:number, model:string}}
 */
export function transcriptStats(file, size) {
  try {
    const fd = openSync(file, 'r');
    let text;
    try {
      const len = Math.min(1024 * 1024, size);
      const buf = Buffer.alloc(len);
      const n = readSync(fd, buf, 0, len, Math.max(0, size - len));
      text = buf.toString('utf8', 0, n);
    } finally { closeSync(fd); }
    const lines = text.split('\n');
    if (size > 1024 * 1024) lines.shift(); // the tail's first line is probably cut mid-JSON
    let last = 0, lastMain = 0;
    let model = '', modelMain = '';
    for (const line of lines) {
      if (!line.includes('cache_read_input_tokens')) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      const u = o.message && o.message.usage;
      if (!u) continue;
      const ctx = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      const m = typeof o.message.model === 'string' && o.message.model && o.message.model !== '<synthetic>' ? o.message.model : '';
      last = ctx;
      if (m) model = m;
      if (!o.isSidechain) { lastMain = ctx; if (m) modelMain = m; }
    }
    return { tokens: lastMain || last, model: modelMain || model };
  } catch { return { tokens: 0, model: '' }; }
}

/**
 * What the parked card's gauge and the chooser's rows show of one conversation (2.2): its tokens, the model
 * that carried it, that model's window (0 unknown), where it will compact when it resumes (Claude Code's
 * saved window for the model now, less the learnt buffer; 0 unknown), and when it was last used.
 * `saved` gives Claude Code's saved window for a model (claude-settings.js savedFor). `stats` is a
 * transcriptStats answer already read (the pane manager's cache), so nothing is read twice.
 */
export function gaugeOf(stats, mtimeMs, saved = savedFor) {
  const tokens = (stats && stats.tokens) || 0;
  const model = (stats && stats.model) || '';
  const store = currentModelStore();
  const window = windowOf(model);
  let compactAt = 0;
  if (window && store) { try { compactAt = store.pointOf(model, saved(model)); } catch { compactAt = 0; } }
  if (compactAt > window) compactAt = 0;
  const lastUsedAt = Math.round(Number(mtimeMs) || 0);
  const ageHours = lastUsedAt ? (Date.now() - lastUsedAt) / 3600000 : 0;
  return {
    tokens, model, modelName: store ? store.nameOf(model) : modelNameOf(model), window, compactAt, lastUsedAt, ageHours,
  };
}

/** sessionGauge(cwd, uuid, saved) of 2.2: gaugeOf for a conversation on disk, or null. */
export function sessionGauge(cwd, uuid, saved = savedFor) {
  if (!cwd || !/^[0-9a-f-]{8,}$/i.test(String(uuid || ''))) return null;
  try {
    const full = join(transcriptDir(cwd), `${uuid}.jsonl`);
    const st = statSync(full);
    return gaugeOf(transcriptStats(full, st.size), st.mtimeMs, saved);
  } catch { return null; }
}

/** Long, by size only (the owner, 18 Dec: O2): past 100k, as the meters turn --warn (one comparison everywhere). */
export function longOf(tokens) { return { tokens: (Number(tokens) || 0) > HEAVY_TOKENS }; }

/**
 * The conversation `--continue` would pick up, with the numbers needed to decide
 * whether that is an expensive thing to do.
 *
 * Claude Code's interactive "this session is old and large — resume from a
 * summary?" prompt is NOT available over the stream-json protocol (verified: no
 * request_user_dialog is emitted at spawn or on the first turn, even with
 * supportedDialogKinds declared). A stream-json resume is therefore always a
 * FULL resume, so the host has to surface the cost itself — before spawning,
 * while it is still free to choose.
 */
export function latestTranscript(projectPath) {
  try {
    const dir = transcriptDir(projectPath);
    if (!existsSync(dir)) return null;
    let newest = null;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.jsonl')) continue;
      const full = join(dir, f);
      let st; try { st = statSync(full); } catch { continue; }
      if (!newest || st.mtimeMs > newest.mtime) newest = { id: f.slice(0, -6), full, mtime: st.mtimeMs, size: st.size };
    }
    if (!newest) return null;
    return {
      id: newest.id,
      title: sessionTitle(newest.id, newest.full),
      tokens: estimateTranscriptTokens(newest.full, newest.size),
      ageHours: (Date.now() - newest.mtime) / 3600000,
      sizeBytes: newest.size,
      updatedAt: new Date(newest.mtime).toISOString(),
    };
  } catch { return null; }
}

/**
 * How much one specific conversation carries: the context a resume would
 * inherit. For a parked pane, which names its conversation by id and must not
 * be measured by "whichever transcript is newest".
 * @returns {{tokens:number, model:string, mtimeMs:number, ageHours:number, sizeBytes:number}|null}
 */
export function transcriptWeight(projectPath, uuid) {
  if (!projectPath || !/^[0-9a-f-]{8,}$/i.test(String(uuid || ''))) return null;
  try {
    const full = join(transcriptDir(projectPath), `${uuid}.jsonl`);
    const st = statSync(full);
    const t = transcriptStats(full, st.size);
    // model and mtimeMs: the parked card's gauge (capability 'parked-gauge').
    return { tokens: t.tokens, model: t.model, mtimeMs: st.mtimeMs, ageHours: (Date.now() - st.mtimeMs) / 3600000, sizeBytes: st.size };
  } catch { return null; }
}

/** Mirrors Claude Code's own "old and large" heuristic for its summary prompt. */
export const HEAVY_TOKENS = 100_000;
export const HEAVY_AGE_HOURS = 24;
export function isHeavyResume(t) {
  return !!t && (t.tokens >= HEAVY_TOKENS || t.ageHours >= HEAVY_AGE_HOURS);
}

/**
 * List resumable Claude Code conversations for a project directory.
 *
 * Claude Code stores one transcript per session at
 * ~/.claude/projects/<encoded-cwd>/<session-uuid>.jsonl, where the path is
 * encoded by replacing every non-alphanumeric character with a dash. The file
 * name IS the session id that `--resume` takes.
 *
 * Each is labelled with the title its chat last had in Crundi (see
 * sessionTitle); only a conversation Crundi has no title for is labelled
 * from its transcript, and of that only the record types that matter are
 * read (`ai-title`, `last-prompt`, the first thing the person typed), not
 * whole transcripts, which can be tens of MB.
 *
 * @returns {{ id, title, updatedAt, sizeBytes }[]} newest first
 */
export function listResumable(projectPath, limit = 30) {
  try {
    const dir = transcriptDir(projectPath);
    if (!existsSync(dir)) return [];
    const all = readdirSync(dir)
      .filter(f => f.endsWith('.jsonl'))
      .map(f => {
        const full = join(dir, f);
        let st;
        try { st = statSync(full); } catch { return null; }
        return { id: f.slice(0, -6), full, mtime: st.mtimeMs, size: st.size };
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
    // What is on record for a conversation whose transcript is gone, goes too.
    try { chatTitleStore().prune(projectPath, new Set(all.map(f => f.id))); } catch { /* the list still stands */ }
    const files = all.slice(0, limit);

    return files.map(f => {
      // One tail read gives both the tokens and the model (capability 'parked-gauge').
      const g = gaugeOf(transcriptStats(f.full, f.size), f.mtime);
      return {
        id: f.id,
        title: sessionTitle(f.id, f.full),
        updatedAt: new Date(f.mtime).toISOString(),
        sizeBytes: f.size,
        tokens: g.tokens,
        ageHours: (Date.now() - f.mtime) / 3600000,
        model: g.model, modelName: g.modelName, window: g.window, compactAt: g.compactAt, lastUsedAt: g.lastUsedAt,
        long: longOf(g.tokens),
      };
    });
  } catch {
    return [];
  }
}

/**
 * What a conversation is called in the chooser. The title of the Crundi chat
 * (or Claude terminal) that last used it, as it last read: the person's own
 * title if they named it, else the automatic long title, else the short one
 * (chat-title-store.js, kept by session id, so it is there after a restart
 * and after the chat is closed). A conversation Crundi has nothing on is
 * labelled from its transcript.
 */
function sessionTitle(id, file) {
  let known = '';
  try { known = chatTitleStore().labelOf(id); } catch { known = ''; }
  return known || readTranscriptTitle(file) || '(untitled session)';
}

/** The summary Claude Code opens a continued conversation with: never a label. */
const CONTINUATION_SUMMARY = /^This session is being continued from a previous conversation/i;

/** A prompt as a label, or '' when the person did not type it. */
function promptLabel(text) {
  const t = String(text || '').replace(/^\u200b/, '').trim();
  if (!t || CONTINUATION_SUMMARY.test(t)) return '';
  // Slash-command plumbing, injected reminders, an interrupted turn's marker.
  if (/^<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat|system-reminder|task-notification|user-prompt-submit-hook)>/.test(t) || /^Caveat: The messages below were generated by the user while running local commands/i.test(t) || /^\[Request interrupted by user/.test(t)) return '';
  return t;
}

/** How much of a transcript is read for a label: this much of its head, and of its tail when the head says nothing. */
const TITLE_READ_BYTES = 262144;

/**
 * Best-effort title for a transcript Crundi has no title for. Reads at most
 * the first ~256 KB: the `ai-title` record is written early and rewritten as
 * the session evolves, so the head is enough for a picker label without
 * paying for a huge file. Claude Code's own title first; else the last
 * prompt; else the first thing the person typed. Never the summary a
 * continued conversation opens with, nor anything else the person did not
 * type (command wrappers, system notes, a subagent's turns): those are
 * skipped and the next real prompt is taken.
 *
 * A long conversation that was continued can open with nothing but the
 * summary and tool results for more than that. Then, and only then, the last
 * ~256 KB are read too (one bounded read from the end, never the whole file:
 * transcripts reach tens of MB) for the newest title or `last-prompt` there.
 */
function readTranscriptTitle(file) {
  let head = '';
  let size = 0;
  try {
    const fd = openSync(file, 'r');
    try {
      size = fstatSync(fd).size;
      const buf = Buffer.alloc(TITLE_READ_BYTES);
      const n = readSync(fd, buf, 0, buf.length, 0);
      head = buf.toString('utf8', 0, n);
    } finally { closeSync(fd); }
  } catch { return ''; }

  let fallback = '';
  // Drop the last (possibly truncated) line before parsing.
  const lines = head.split('\n');
  lines.pop();
  for (const line of lines) {
    if (!line || (!line.includes('ai-title') && !line.includes('last-prompt') && !line.includes('"user"'))) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.type === 'ai-title' && o.aiTitle && !CONTINUATION_SUMMARY.test(String(o.aiTitle).trim())) return String(o.aiTitle).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!fallback && o.type === 'last-prompt' && o.lastPrompt) fallback = promptLabel(o.lastPrompt);
    if (!fallback && o.type === 'user' && o.message && !o.isSidechain) fallback = promptLabel(transcriptUserText(o));
  }
  // The head was not the whole file and gave nothing: ask its tail.
  if (!fallback && size > TITLE_READ_BYTES) fallback = readTranscriptTailTitle(file, size);
  return fallback.replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** The newest `ai-title`, else the newest `last-prompt` of the person's, in the last ~256 KB of a transcript. */
function readTranscriptTailTitle(file, size) {
  let tail = '';
  try {
    const fd = openSync(file, 'r');
    try {
      const buf = Buffer.alloc(TITLE_READ_BYTES);
      const n = readSync(fd, buf, 0, buf.length, Math.max(0, size - buf.length));
      tail = buf.toString('utf8', 0, n);
    } finally { closeSync(fd); }
  } catch { return ''; }
  const lines = tail.split('\n');
  lines.shift(); // the first line is probably cut mid-JSON
  let prompt = '';
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line || (!line.includes('ai-title') && !line.includes('last-prompt'))) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.type === 'ai-title' && o.aiTitle && !CONTINUATION_SUMMARY.test(String(o.aiTitle).trim())) return String(o.aiTitle);
    if (!prompt && o.type === 'last-prompt' && o.lastPrompt) prompt = promptLabel(o.lastPrompt);
  }
  return prompt;
}

/** What a chat on a PC is told about where it is. */
function remotePromptLayer() {
  return 'Where this chat runs: on one of the owner\'s own PCs, a Crundi worker, not on the Crundi server. Your files, shell and commands are that PC\'s, in its copy of the project. '
    + 'The Crundi tools still work (they are run by the server for you). What you change here is brought back to the server at the end of each turn, '
    + 'into a branch of its own that the owner merges; the server\'s own checkout is never touched.';
}

/** 16-char hex id, matching claude-terminals.js's scheme. */
function genId() {
  let s = '';
  for (let i = 0; i < 16; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

let _seq = 0;
const nextSeq = () => ++_seq;

/**
 * Create the Claude UI-session manager.
 *
 * Sessions are keyed by id and carry the same {alias,title,order} shape as
 * terminals, so webapp.js can merge both lists into one workbench grid.
 */
export function createClaudeUiSessions({ apiUrl: initApiUrl, apiKey: initApiKey, launchRemote: initLaunchRemote = null, remoteStatus: initRemoteStatus = null } = {}) {
  const sessions = new Map();
  let apiUrl = initApiUrl;
  let apiKey = initApiKey;
  // Chats on a worker PC (where: 'worker:<id>', src/workers-chats.js): the
  // launcher starts claude THERE and hands back a ChildProcess-like object
  // (stdin, stdout, stderr, pid, kill, 'exit' / 'error'), so everything above
  // the process is the same as for a chat here. remoteStatus(where) says
  // what the UI shows: { name, online, branch? }.
  let launchRemote = typeof initLaunchRemote === 'function' ? initLaunchRemote : null;
  let remoteStatus = typeof initRemoteStatus === 'function' ? initRemoteStatus : null;
  function whereOf(s) {
    if (!s.where) return null;
    let st = null;
    try { st = remoteStatus ? remoteStatus(s.where, s.id) : null; } catch { st = null; }
    // pulling: a "bring back" is under way on the server (workers-chats.js
    // status()), whoever started it: a client that lists or opens the chat now
    // shows it, and asks chat-pull-status for how far it is.
    return { where: s.where, name: (st && st.name) || s.where.slice(7), online: !!(st && st.online), branch: (st && st.branch) || '', worktree: (st && st.worktree) || '', pulling: !!(st && st.pulling) };
  }
  // Notified on every session's agent-state transition, so webapp.js can drive
  // the shared status dots / Telegram pings without polling.
  let stateChangeCb = null;

  // ─── Titles kept outside a chat's own session (chat-title-store.js) ───
  // A chat's title lives in its session; a pane that is parked or restored
  // carries it in its own record (panes.js), with who typed it. The store
  // has two more things. titleHolds, by chat id, is for whoever else starts a
  // chat again under the same id with a name of its own (a factory run
  // restarting its Director or an employee): the title the person typed for
  // that chat comes back with it; only ever read for an id that is being
  // created without saying who named it. And by Claude session id, what the
  // session chooser shows for a conversation: the title of the chat that
  // last used it (noteSession below).
  const titles = chatTitleStore({ fresh: true });
  const titleHolds = titles.holds;
  // The account's models (from Claude Code's initialize answer) and what new
  // chats start with (Settings › Chats): one copy each for the server.
  const models = modelStore(config.dataDir);
  const defaults = chatDefaults(config.dataDir);
  // The icon the person picked for a chat, by its id (capability 'chat-icons').
  const icons = chatIconStore(config.dataDir);
  const iconField = (id) => { const i = icons.get(id); return i ? { icon: i } : {}; };

  /**
   * This chat is on conversation s.sessionId and its title reads as it does:
   * written down for the session chooser, under every session id the chat
   * has used. Called when the title, who named it or the session id may have
   * changed; the store writes nothing when nothing did. `from`: the id the
   * chat came from, when it has just moved to a new one.
   */
  function noteSession(s, from = '') {
    // A chat on a PC keeps its conversations there: this server lists none of them.
    if (!s || !s.sessionId || s.where) return;
    // A fork shows its parent's id until init gives it its own. The parent's
    // conversation stays the title of the chat that is on it.
    if (s.forking && s.sessionId === s.continueUuid) return;
    try {
      titles.note({ chat: s.id, uuid: s.sessionId, cwd: s.cwd, title: s.title, long: s.longTitle, by: s.titleBy, from });
    } catch { /* a label for the chooser, never worth failing a chat for */ }
  }

  /** Public listing, sorted by project then display order. */
  function list() {
    const out = [];
    for (const s of sessions.values()) {
      out.push({
        id: s.id,
        project: s.alias,
        title: s.title,
        longTitle: s.longTitle || '',
        // Who gave the title: 'person' (typed, held, marked in the clients),
        // 'auto' (Claude), 'unknown' (from an older save: held), '' (nobody yet).
        titleBy: s.titleBy || '',
        order: s.order,
        kind: 'ui',
        status: s.proc ? 'running' : 'exited',
        agentState: s.proc ? s.state : null,
        model: s.model || '',
        permissionMode: s.permissionMode,
        skipPermissions: !!s.skipPermissions,
        sessionId: s.sessionId || '',
        background: !!s.background,
        // Status only — the header just needs to know whether to show the pill
        // and what to call it. The markdown itself rides snapshot()/meta, so a
        // long plan does not get copied into every state broadcast.
        planStatus: s.plan ? s.plan.status : '',
        pending: [...s.pending.values()].map(p => p.entry),
        // Whose chat this is, when it is a collaborator's: the owner's tab is
        // labelled with it, and a collaborator is shown only chats carrying
        // their own key. Never the whole record — it holds their API key.
        collaborator: s.collaborator
          ? { id: s.collaborator.id, name: s.collaborator.name || '', key: s.collaborator.key || '' }
          : null,
        factory: s.factory || null,
        // Runs on a worker PC: '' here, else 'worker:<id>'; pc carries its
        // name and whether it is connected ("PC offline" in the header).
        where: s.where || '',
        pc: whereOf(s),
        ...iconField(s.id),
        // Whether Bypass checks can be switched on (capability 'chat-launch-bypass').
        bypass: bypassOf(s),
        // Since when it works, and what it waits on (the strip, the bubble).
        workingSince: s.proc && s.state === 'working' ? (s.workingSince || 0) : 0,
        waitingOn: s.proc ? waitingOnOf(s) : null,
      });
    }
    out.sort((a, b) => a.project === b.project ? (a.order - b.order) : a.project.localeCompare(b.project));
    return out;
  }

  const entriesForAlias = (key) => [...sessions.values()].filter(s => s.alias === key);

  // ─── Transcript persistence ───
  //
  // One transcript per project — the last UI conversation, nothing more. It
  // exists for a single job: when a chat reattaches to that conversation with
  // --continue, show what was already said before the user types.
  //
  // Writes are debounced and atomic (tmp + rename) so a crash mid-write can't
  // leave a truncated file that fails to parse.
  const HISTORY_DIR = join(config.dataDir, 'chat-history');
  const PERSIST_MS = 1500;
  // Interactive entries are dropped: replaying a permission prompt whose
  // decision the CLI already consumed would render buttons that do nothing.
  // Questions and permission prompts are persisted too. They were not, so a
  // conversation that ended WAITING on you replayed with no trace of the ask:
  // the transcript simply stopped, and nothing said why. The one entry that
  // explains where a conversation got to was the one being thrown away.
  const persisted = (m) => PERSIST_KINDS.has(m.kind) && !m.signin;   // a sign-in's link and card die with it
  const PERSIST_KINDS = new Set(['user', 'assistant-text', 'thinking', 'tool', 'result', 'error',
    'question', 'permission', 'homepool']);
  // Only a tail is kept. A long agentic session runs to thousands of entries
  // with large tool payloads; writing all of it on every patch would cost real
  // I/O and replaying it would stall the renderer. Bounded by count AND
  // serialized bytes, since a few big tool results blow the byte budget well
  // before the count fills.
  const PERSIST_MAX_MESSAGES = 200;
  const PERSIST_MAX_BYTES = 256 * 1024;
  // Subagent transcripts are stored too, so reopening a project still opens
  // the bubbles. They are the first thing sacrificed when the file overruns:
  // a subagent's working-out is the least valuable part of "what was said".
  const PERSIST_MAX_AGENTS = 6;
  const PERSIST_MAX_AGENT_MESSAGES = 40;

  function historyFile(alias) { return join(HISTORY_DIR, encodeURIComponent(alias) + '.json'); }

  /**
   * The stored-transcript key for a session.
   *
   * One file per PROJECT was fine with one person. A collaborator's chat on the
   * same project wrote into that same file, so the owner's stored history was
   * overwritten by the collaborator's (seen on sam-cv: its cwd became the
   * worktree). The uuid check stopped either side being replayed into the
   * other, so nothing leaked — but the owner lost their history. Collaborator
   * sessions now get a file of their own.
   */
  function historyKeyFor(s) {
    // A chat on a PC keeps its own copy: its conversation lives in the PC's
    // transcripts, which this server cannot read.
    if (s.where) return `${s.alias}@${s.where}`;
    return s.collaborator ? `${s.alias}@collab-${s.collaborator.id}` : s.alias;
  }

  function persistNow(s) {
    clearTimeout(s.persistTimer);
    s.persistTimer = null;
    if (!s.sessionId) return; // no conversation identity yet — nothing to pin it to
    // The chooser's label for this conversation (a no-op when it is already
    // written down; here so a chat whose transcript only appears with its
    // first message is on record by then).
    noteSession(s);
    // A freshly spawned session holds nothing but a startup notice. With one
    // file per project, writing that would wipe the transcript we are about to
    // replay, so hold off until there is something real to record.
    if (!s.messages.some(persisted)) return;
    try {
      mkdirSync(HISTORY_DIR, { recursive: true });
      const head = {
        uuid: s.sessionId, project: s.alias, title: s.title, cwd: s.cwd,
        model: s.model, savedAt: Date.now(),
      };
      let msgs = s.messages.filter(persisted).slice(-PERSIST_MAX_MESSAGES);
      let agents = [...s.agents.values()].slice(-PERSIST_MAX_AGENTS).map(a => ({
        ...a, messages: a.messages.slice(-PERSIST_MAX_AGENT_MESSAGES),
      }));
      let json = JSON.stringify({ ...head, messages: msgs, agents });
      // Shed the agent transcripts first, then trim conversation from the
      // front — oldest is the cheapest to lose.
      if (json.length > PERSIST_MAX_BYTES && agents.length) {
        agents = agents.map(a => ({ ...a, messages: [] }));
        json = JSON.stringify({ ...head, messages: msgs, agents });
      }
      while (json.length > PERSIST_MAX_BYTES && msgs.length > 1) {
        msgs = msgs.slice(Math.max(1, Math.floor(msgs.length * 0.25)));
        json = JSON.stringify({ ...head, messages: msgs, agents });
      }
      const tmp = historyFile(historyKeyFor(s)) + '.tmp';
      writeFileSync(tmp, json, { mode: 0o600 });
      renameSync(tmp, historyFile(historyKeyFor(s)));
    } catch { /* disk full / permissions — history is best-effort, never fatal */ }
  }

  function schedulePersist(s) {
    if (s.persistTimer) return;
    s.persistTimer = setTimeout(() => persistNow(s), PERSIST_MS);
    if (s.persistTimer.unref) s.persistTimer.unref();
  }

  function loadPersisted(alias) {
    try {
      const f = historyFile(alias);
      if (!existsSync(f)) return null;
      const d = JSON.parse(readFileSync(f, 'utf8'));
      return (d && d.uuid && Array.isArray(d.messages)) ? d : null;
    } catch { return null; }
  }

  /**
   * Forget a project's stored transcript.
   *
   * Called when a TERMINAL session starts on that project: the user is about to
   * continue the conversation somewhere we can't observe, so anything we replay
   * afterwards would be a stale prefix presented as the whole story. Better to
   * show nothing. The next UI message rewrites the file, so it self-heals.
   */
  function clearHistory(alias) { clearPersisted(alias); }

  function clearPersisted(alias) {
    try { const f = historyFile(alias); if (existsSync(f)) unlinkSync(f); } catch { /* ignore */ }
  }

  /**
   * Render the stored conversation into a chat that is continuing it, before
   * the user types anything.
   *
   * The stored copy is only trustworthy while nothing else has touched that
   * conversation. If the user has since worked in a TERMINAL session, Claude's
   * own transcript has moved on and ours is a stale prefix — so the check is
   * simply whether that transcript still matches what we recorded. That needs
   * no hook into terminal input, and it self-corrects: the next UI message
   * rewrites the file and it works again.
   *
   * @param {object} s      session
   * @param {string} uuid   conversation the process is attaching to
   */
  function replayForContinue(s, uuid, authoritative = false) {
    // Guard on having actually spliced, not on having tried. The first attempt
    // runs against a GUESSED uuid; when init reveals a different one we retry,
    // and that retry must be able to proceed — but must never splice a second
    // copy if the first one landed.
    if (s.replaySpliced || s.replayTriedFor === uuid) return;
    s.replayTriedFor = uuid;
    let d = loadPersisted(historyKeyFor(s));
    let source = 'stored';
    if (d && d.uuid !== uuid) {
      // A mismatch against a GUESS proves nothing — the guess is just "the
      // newest transcript on disk", and --continue may well have attached
      // somewhere else. Deleting here destroyed the stored transcript AND left
      // the post-init retry nothing to find, so the retry could never succeed.
      // Only the uuid the CLI itself reports is grounds for discarding it.
      if (authoritative) clearPersisted(historyKeyFor(s));
      d = null;
    }
    // Crundi keeps one conversation per project, and even that copy only holds
    // what happened in its own chat UI — a conversation also worked on from a
    // terminal, or before Crundi recorded it, is a short tail there (seen: 4
    // stored entries against 10 in the transcript). Claude's transcript is
    // complete, so use it unless the stored copy genuinely has more; the stored
    // copy still wins when it does, since it also carries question cards and
    // subagent bubbles.
    const fromTranscript = s.where ? null : readTranscriptHistory(s.cwd, uuid, { maxMessages: PERSIST_MAX_MESSAGES, maxBytes: PERSIST_MAX_BYTES, genId });
    const talk = (x) => (x && x.messages ? x.messages.filter(m => m.kind === 'user' || m.kind === 'assistant-text' || m.kind === 'tool').length : 0);
    if (fromTranscript && talk(fromTranscript) > talk(d)) { d = fromTranscript; source = 'transcript'; }
    if (!d || !d.messages.length) return;
    // A replayed ask can never be answered: the request id belonged to a
    // process that has exited. Showing live Allow/Deny buttons would be a lie,
    // so it comes back marked unanswered — visible, and honest about being
    // closed.
    const restored = d.messages.map((m) => (
      (m.kind === 'question' || m.kind === 'permission') && (!m.status || m.status === 'pending')
        ? { ...m, status: 'unanswered' }
        : { ...m, ...settledPatch(m) }   // its process is gone: a call saved while it ran never ends by itself
    ));
    // If the conversation STOPPED on one, say so where it happened. Otherwise
    // the only clue is a card partway up a long transcript.
    const lastAsk = [...restored].reverse().find((m) => PERSIST_KINDS.has(m.kind));
    const endedWaiting = lastAsk && (lastAsk.kind === 'question' || lastAsk.kind === 'permission')
      && lastAsk.status === 'unanswered';

    s.messages = [
      ...restored,
      ...(endedWaiting ? [{
        id: genId(), kind: 'notice', seq: nextSeq(),
        text: 'This conversation stopped waiting for an answer. That question closed with the previous session — say what you want done and Claude will pick it up again.',
      }] : []),
      { id: genId(), kind: 'notice', text: 'Earlier messages in this conversation', seq: nextSeq() },
      ...s.messages,
    ];
    for (const a of d.agents || []) {
      if (a && a.toolUseId && !s.agents.has(a.toolUseId)) {
        const rec = { ...a, messages: (a.messages || []).map(m => ({ ...m, ...settledPatch(m) })) };
        // The process that was running this agent or command is gone, so it
        // will never report an end. Left as 'running' it would sit on show,
        // spinning, and hold the chat "busy", for as long as the conversation
        // lives.
        if (rec.status === 'running') {
          rec.status = 'stopped';
          if (!rec.endedAt) rec.endedAt = d.savedAt || Date.now();
        }
        s.agents.set(a.toolUseId, rec);
        // Pick the countdown up where it was; one whose time ran out while
        // nothing was running is dismissed here, before the client sees it.
        scheduleAutoDismiss(s, rec);
      }
    }
    s.replaySpliced = true;
    // What was said before this chat was opened is not new: the title it
    // was opened with stands for it (see personText).
    markTitled(s);
    s.emitter.emit('event', { type: 'history', session: snapshot(s) });
    console.log(`[claude-ui] Replayed ${d.messages.length} ${source} entries for "${s.alias}"`);
  }

  // ─── Subagents ───
  //
  // When Claude launches a Task/Agent subagent, the CLI streams that agent's
  // OWN turns up the same pipe, tagged with `parent_tool_use_id` = the id of
  // the tool_use that spawned it. Verified on the wire: two parallel Explore
  // agents produced nine `assistant` messages and six `user` messages, all
  // carrying a parent id, interleaved with each other and with the main thread.
  //
  // Treating those as main-thread messages was wrong twice over. They rendered
  // in the transcript as if the user's own Claude had said them, and every
  // text/thinking block among them consumed a slot from streamedQueue — which
  // belongs to the MAIN thread — so a subagent's reasoning could overwrite the
  // text the user was watching stream in. Both faults are fixed by routing on
  // the parent id before any of that machinery runs.
  //
  // Partial-message deltas are always main-thread (parent id null on every
  // stream_event observed), so blocks/streamedQueue stay single-threaded and
  // need no partitioning — a subagent's text arrives only as complete messages.

  const MAX_AGENT_MESSAGES = 150;
  // A long session can spawn a great many subagents, and each one holds its own
  // transcript, so the count needs a ceiling of its own — MAX_AGENT_MESSAGES
  // only bounds a single agent. Finished agents are dropped oldest-first; a
  // running one is never dropped, since its bubble is still on screen.
  const MAX_AGENTS = 40;
  // Agent tool output is supporting detail, not the conversation, so it is kept
  // far tighter than the main transcript's MAX_TEXT (200k chars each, which
  // across 40 agents x 150 entries is a memory problem rather than a feature).
  const MAX_AGENT_TEXT = 20_000;
  // Labels are rendered in a small floating pill; a command line is not a label.
  const MAX_LABEL = 70;

  function trimAgents(s) {
    if (s.agents.size <= MAX_AGENTS) return;
    const drop = (id, a) => {
      s.agents.delete(id);
      if (a.taskId) s.agentsByTask.delete(a.taskId);
      cancelAutoDismiss(s, id);
    };
    for (const [id, a] of s.agents) {
      if (s.agents.size <= MAX_AGENTS) break;
      if (a.status === 'running') continue;
      drop(id, a);
    }
    // An agent whose terminal status never arrives (CLI killed mid-task) stays
    // 'running' forever and would otherwise be permanently exempt, so the cap
    // could be exceeded without limit. Past twice the cap, age wins.
    if (s.agents.size > MAX_AGENTS * 2) {
      for (const [id, a] of s.agents) {
        if (s.agents.size <= MAX_AGENTS) break;
        drop(id, a);
      }
    }
  }

  /** Get (or lazily create) the record for the subagent behind a tool_use id. */
  function getAgent(s, toolUseId, kind) {
    let a = s.agents.get(toolUseId);
    if (!a) {
      a = {
        toolUseId, kind: kind || 'agent',
        taskId: '', description: '', step: '', subagentType: '', prompt: '',
        status: 'running', summary: '', usage: null, lastTool: '',
        startedAt: Date.now(), endedAt: 0, lastAt: Date.now(), messages: [],
      };
      s.agents.set(toolUseId, a);
      trimAgents(s);
    }
    return a;
  }

  /** Strip the transcript down to what the client needs to draw a bubble. */
  function agentMeta(a) {
    const { messages, ...meta } = a;
    return { ...meta, count: messages.length };
  }

  function emitAgent(s, a) {
    s.emitter.emit('event', { type: 'agent', agent: agentMeta(a) });
    schedulePersist(s);
    if (s.state === 'waiting') noteWaiting(s);
  }

  // ─── Finished agents and commands put themselves away ───
  //
  // A finished agent stays on show for a few minutes — long enough to notice it
  // ended and open its transcript — and is then dismissed without being asked.
  // Left to the user, a session that fans out to a dozen agents ends with a
  // dozen things to close by hand, on every device that opens the chat.
  //
  // Done here rather than in the browser for the same reason dismissing is: it
  // is a fact about the conversation. A timer in one tab would leave the agent
  // on show everywhere else, and would not run at all with no tab open.
  //
  // Background commands and Monitors ("task") follow the same rule. Only ever
  // once one has ENDED: a Monitor reports each event it sees and stays armed,
  // and handleTaskEvent keeps it 'running' until it says otherwise.
  const AGENT_LINGER_MS = 5 * 60 * 1000;

  /** A timestamp from the CLI in ms: it has reported seconds, ms and ISO text. */
  function toMs(v) {
    if (typeof v === 'number' && isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
    const t = Date.parse(String(v || ''));
    return isFinite(t) ? t : Date.now();
  }

  function cancelAutoDismiss(s, toolUseId) {
    const t = s.agentTimers && s.agentTimers.get(toolUseId);
    if (t) { clearTimeout(t); s.agentTimers.delete(toolUseId); }
  }

  /**
   * Arrange for a finished agent to be dismissed AGENT_LINGER_MS after it
   * ended. Safe to call on every event: it does nothing for one that is still
   * running, already dismissed, or already counting down. Returns true if it
   * dismissed the agent on the spot (its time was already up).
   */
  function scheduleAutoDismiss(s, a) {
    if (!a) return false;
    if (a.dismissed || a.status === 'running') { cancelAutoDismiss(s, a.toolUseId); return false; }
    if (!a.endedAt) a.endedAt = Date.now();
    if (!s.agentTimers) s.agentTimers = new Map();
    if (s.agentTimers.has(a.toolUseId)) return false;
    const fire = () => {
      s.agentTimers.delete(a.toolUseId);
      if (sessions.get(s.id) !== s) return;   // the chat was closed meanwhile
      const cur = s.agents.get(a.toolUseId);
      if (!cur || cur.dismissed || cur.status === 'running') return;
      cur.dismissed = true;
      cur.autoDismissed = true;
      emitAgent(s, cur);
    };
    const wait = toMs(a.endedAt) + AGENT_LINGER_MS - Date.now();
    if (wait <= 0) { a.dismissed = true; a.autoDismissed = true; return true; }
    const t = setTimeout(fire, wait);
    if (t.unref) t.unref();
    s.agentTimers.set(a.toolUseId, t);
    return false;
  }

  /** A sign of life from an entry we had guessed was over: running again. */
  function revive(s, a) {
    if (!a.retired) return;
    a.retired = false; a.endedAt = 0; a.status = 'running'; a.dismissed = false; a.autoDismissed = false;
    cancelAutoDismiss(s, a.toolUseId);
    emitAgent(s, a);
  }

  function agentEntry(s, a, entry) {
    entry.seq = nextSeq();
    if (!entry.at) entry.at = Date.now();
    a.lastAt = Date.now();
    if (s.proc) revive(s, a);
    a.messages.push(entry);
    if (a.messages.length > MAX_AGENT_MESSAGES) {
      a.messages.splice(0, a.messages.length - MAX_AGENT_MESSAGES);
    }
    s.emitter.emit('event', { type: 'agent-entry', toolUseId: a.toolUseId, entry });
    schedulePersist(s);
    return entry;
  }

  function agentPatch(s, a, entry, patch) {
    Object.assign(entry, patch);
    s.emitter.emit('event', { type: 'agent-patch', toolUseId: a.toolUseId, id: entry.id, patch });
    schedulePersist(s);
  }

  /** A subagent's own assistant turn. */
  function handleAgentAssistant(s, msg, toolUseId) {
    const a = getAgent(s, toolUseId);
    for (const block of contentBlocks(msg)) {
      if (block.type === 'text' || block.type === 'thinking') {
        agentEntry(s, a, {
          id: genId(),
          kind: block.type === 'text' ? 'assistant-text' : 'thinking',
          text: (block.type === 'text' ? block.text : block.thinking) || '',
          tokens: 0,
        });
      } else if (block.type === 'tool_use') {
        agentEntry(s, a, {
          id: genId(), kind: 'tool', toolUseId: block.id, name: block.name,
          input: block.input || {}, status: 'running', result: null, isError: false,
        });
      }
    }
  }

  /** A subagent's tool results (and its opening prompt, which we skip). */
  function handleAgentUser(s, msg, toolUseId) {
    const a = getAgent(s, toolUseId);
    for (const block of contentBlocks(msg)) {
      if (block.type !== 'tool_result') continue;
      const target = [...a.messages].reverse().find(e => e.kind === 'tool' && e.toolUseId === block.tool_use_id);
      if (!target) continue;
      const content = Array.isArray(block.content)
        ? block.content.map(c => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
        : (typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? ''));
      agentPatch(s, a, target, {
        status: 'done', result: String(content).slice(0, MAX_AGENT_TEXT), isError: !!block.is_error,
      });
    }
  }

  /**
   * Agent lifecycle, reported as `system` messages alongside the transcript:
   * task_started (id, description, subagent_type, prompt), task_progress
   * (running commentary + token usage), task_updated (status patch, keyed by
   * task_id only) and task_notification (final status, summary, usage).
   */
  function handleTaskEvent(s, msg) {
    // One entry per task. An agent resumed with a message (SendMessage)
    // starts again under the new call's id, but its progress and its end
    // come under the first: everything of a task the chat already knows
    // goes to that task's entry, which is revived on a new start.
    const known = msg.task_id ? s.agentsByTask.get(msg.task_id) : '';
    const toolUseId = (known && s.agents.has(known) ? known : '') || msg.tool_use_id || known || '';
    if (!toolUseId) return;
    // These events cover every kind of background task the CLI tracks, not just
    // subagents — a background Bash command and a Monitor raise them too. Both
    // now get a bubble, because "what is still running?" is the same question
    // whichever spawned it, but they are NOT agents and must not be drawn as
    // one: a task has no transcript to drill into, so presenting it as an agent
    // is what produced a bubble stuck on "waiting for the agent's first step"
    // forever. Real subagents report a subagent_type; nothing else does.
    const kind = (msg.subagent_type || String(msg.task_type || '').includes('agent'))
      ? 'agent' : 'task';
    // A later event for a task we declined to track would resurrect it.
    if (msg.subtype !== 'task_started' && !s.agents.has(toolUseId)) return;
    const a = getAgent(s, toolUseId, kind);
    a.lastAt = Date.now();
    if (msg.subtype === 'task_progress' && s.proc) revive(s, a);
    if (msg.task_id) { a.taskId = msg.task_id; s.agentsByTask.set(msg.task_id, toolUseId); }

    if (msg.subtype === 'task_started') {
      // Started again (resumed): running once more, its name kept.
      if (a.endedAt) { a.endedAt = 0; a.retired = false; a.summary = ''; a.dismissed = false; a.autoDismissed = false; }
      // Long enough to identify the job, short enough that the bubble stays a
      // bubble. The full text is on the tool row in the transcript.
      a.description = String(msg.description || a.description).slice(0, MAX_LABEL);
      a.subagentType = msg.subagent_type || a.subagentType;
      a.prompt = String(msg.prompt || a.prompt).slice(0, MAX_TEXT);
      a.status = 'running';
    } else if (msg.subtype === 'task_progress') {
      // task_progress reuses `description` for the CURRENT STEP ("Reading
      // README.md"), not the agent's job. Overwriting the title with it left
      // every bubble showing the same passing detail and no way to tell the
      // agents apart, so the step is kept separately.
      if (msg.description) a.step = String(msg.description).slice(0, MAX_LABEL);
      // The model's own line on where the agent is (agentProgressSummaries),
      // about every 30 seconds. Kept apart from `step`, which changes with
      // every tool call; a client shows this one when it has it.
      if (msg.summary) a.progress = String(msg.summary).slice(0, MAX_LABEL);
      if (msg.subagent_type) a.subagentType = msg.subagent_type;
      if (msg.last_tool_name) a.lastTool = msg.last_tool_name;
      if (msg.usage) a.usage = msg.usage;
    } else if (msg.subtype === 'task_updated') {
      const patch = msg.patch || {};
      if (patch.status) a.status = patch.status;
      if (patch.end_time) a.endedAt = toMs(patch.end_time);
    } else if (msg.subtype === 'task_notification') {
      if (msg.status) a.status = msg.status;
      if (msg.summary) a.summary = String(msg.summary).slice(0, MAX_TEXT);
      if (msg.usage) a.usage = msg.usage;
      // For an agent the notification IS the end. A Monitor fires one per event
      // and stays armed, so a task only ends when it says so — otherwise the
      // first event would grey out a bubble that is still watching.
      const ends = a.kind !== 'task' || (msg.status && msg.status !== 'running');
      if (ends && !a.endedAt) a.endedAt = Date.now();
      if (a.kind === 'task' && !ends) a.status = 'running';
    }
    scheduleAutoDismiss(s, a);
    emitAgent(s, a);
    // An agent resumed with a message (SendMessage) gets a bubble of its own,
    // but its finish can arrive keyed by the call that first started it: end
    // every bubble of the same task, or the resumed one shows "running" for good.
    const done = msg.subtype === 'task_notification' || (msg.subtype === 'task_updated' && msg.patch && msg.patch.status && msg.patch.status !== 'running');
    if (done && msg.task_id && a.endedAt) {
      for (const other of s.agents.values()) {
        if (other === a || other.taskId !== msg.task_id || other.endedAt) continue;
        if (other.kind === 'task' && a.kind === 'task' && a.status === 'running') continue;
        other.status = a.status || other.status;
        if (a.summary && !other.summary) other.summary = a.summary;
        other.endedAt = a.endedAt;
        scheduleAutoDismiss(s, other);
        emitAgent(s, other);
      }
    }
    // The last thing a waiting chat waited on has ended: it is idle now.
    if (done && s.state === 'waiting' && !activeTriggers(s)) setState(s, 'idle');
  }

  /** Append a conversation entry and notify subscribers. */
  function emitEntry(s, entry) {
    entry.seq = nextSeq();
    // When it happened (capability 'chat-times'): the clients' day markers.
    if (!entry.at) entry.at = Date.now();
    s.messages.push(entry);
    if (s.messages.length > MAX_MESSAGES) {
      const cut = s.messages.length - MAX_MESSAGES;
      s.messages.splice(0, cut);
      s.dropped = (s.dropped || 0) + cut;   // keeps positions (titleMark) counting from the start
    }
    s.emitter.emit('event', { type: 'entry', entry });
    // A question is written NOW, not on the debounce.
    //
    // Everything else can afford to wait: losing the last few seconds of a
    // transcript to a crash costs you some scrollback. Losing the question
    // costs you the one entry that says the conversation is waiting on YOU,
    // and the crash window is exactly when it is most likely to be pending —
    // the session sits on a question for minutes at a time, doing nothing,
    // which is when a restart or a crash tends to land.
    if (entry.kind === 'question' || entry.kind === 'permission') persistNow(s);
    else schedulePersist(s);
    return entry;
  }

  /** Patch an existing entry in place (tool results, streamed text, answers). */
  function patchEntry(s, entry, patch) {
    const wasAsk = entry.kind === 'question' || entry.kind === 'permission';
    Object.assign(entry, patch);
    s.emitter.emit('event', { type: 'patch', id: entry.id, patch });
    // An answered question is written straight away for the same reason the
    // asking was: a crash between answering and the debounce would bring the
    // card back still unanswered, and you would be asked the same thing twice.
    if (wasAsk) persistNow(s);
    else schedulePersist(s); // streamed text lands via patch, not emitEntry
  }

  /**
   * A card Crundi itself puts in a chat (a factory's result, with its
   * buttons). It is an entry like any other, so it is drawn by the same
   * renderer on the full page and the phone's chat page, and survives a reload.
   */
  function addCard(id, card) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    const entry = { ...card, id: genId(), kind: String(card.kind || 'card') };
    emitEntry(s, entry);
    schedulePersist(s);
    return { ok: true, entryId: entry.id };
  }

  function patchCard(id, entryId, patch) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    const entry = s.messages.find(m => m.id === entryId);
    if (!entry) return { ok: false, error: 'That card is no longer in this chat' };
    patchEntry(s, entry, patch);
    return { ok: true };
  }

  /**
   * The plan, as clients see it.
   *
   * `status` is the plan's own lifecycle, not the session's permission mode:
   *   proposed  — Claude has put a plan up and is waiting on the approval card
   *   executing — the plan was approved and is being worked through
   *   rejected  — sent back for revision; a new proposal usually follows
   */
  function planSnapshot(s) {
    if (!s.plan) return null;
    return { text: s.plan.text, filePath: s.plan.filePath, at: s.plan.at, status: s.plan.status };
  }

  /**
   * Record a plan change and tell subscribers, in one place.
   *
   * Deliberately not persisted: a plan describes what THIS process is partway
   * through. Replaying "executing" into a chat that resumed the transcript
   * later would claim work is underway when nothing is running.
   */
  function setPlan(s, plan) {
    s.plan = plan;
    s.emitter.emit('event', { type: 'meta', plan: planSnapshot(s) });
    noteWaiting(s);
  }

  function setState(s, state) {
    if (s.ended) state = 'idle';   // no process: nothing starts working again
    if (s.state === state) return;
    if (state === 'idle') settleInjections(s);
    else clearSuggestion(s); // a turn started, so the guess at its prompt is moot
    // Since when it works (capability 'chat-working-since'): the header's
    // "Working 0:42" counts from the server's clock, the same on every client.
    if (state === 'working') { if (s.state !== 'working') s.workingSince = Date.now(); }
    else s.workingSince = 0;
    s.state = state;
    s.emitter.emit('event', { type: 'state', state, since: s.workingSince || 0 });
    s.onStateChange?.(s.id, state);
    noteWaiting(s);
    // An auto-compact pick made during the turn goes now (2.4, D4). After this
    // call stack, so the turn's own end (its context reading) comes first.
    if (s.pendingAutocompact !== undefined && !busy(s)) setImmediate(() => afterInternal(s));
  }

  // ─── What it waits on, model, effort, Ultracode, context (docs/build/redesign-3.md, 2.3 and 2.4) ───

  /**
   * The chat as waitingOf (chat-waiting.js) reads it: its background work is
   * the callbacks it armed plus the agents and commands still running.
   */
  function waitingView(s) {
    const waiting = new Map(s.waiting || []);
    for (const a of (s.agents ? s.agents.values() : [])) {
      if (!a || a.endedAt || a.dismissed || !(a.status === 'running' || !a.status)) continue;
      const what = { description: a.description || '', command: (a.input && a.input.command) || '', label: a.kind === 'agent' ? 'background agent' : 'background command' };
      // One piece of work, whether the turn armed it (by its task id) or the CLI reports it running.
      if (a.taskId && waiting.has(a.taskId)) waiting.set(a.taskId, { ...waiting.get(a.taskId), ...what });
      else if (!waiting.has(a.toolUseId)) waiting.set(a.toolUseId, what);
    }
    const limitResetsAt = s.limitResetsAt && s.limitResetsAt > Date.now() ? s.limitResetsAt : 0;
    // A factory's Director: what its run waits on the person for (D4), from the runner.
    let factory = null;
    if (s.factory && s.factory.role === 'manager' && factoryWaitsCb) { try { factory = factoryWaitsCb(s.id); } catch { factory = null; } }
    return { pending: s.pending, plan: s.plan, messages: s.messages, secrets: secretWaitsOf(s), pcWaiting: s.pcWaiting || null, state: s.state, waiting, limitResetsAt, factory };
  }
  /** The secrets this chat asked for and nobody has answered (the server's list), each with the call that asked. */
  let secretWaitsCb = null;
  function secretWaitsOf(s) {
    let names = [];
    if (secretWaitsCb) { try { names = secretWaitsCb(s.id) || []; } catch { names = []; } }
    if (!names.length) return names;
    const calls = (s.messages || []).filter((m) => m && m.kind === 'tool' && m.status === 'running' && /__secret_(get|run)$/.test(String(m.name || '')));
    return names.map((name, i) => ({ name, entryId: (calls[i] || calls[0] || {}).id || '' }));
  }
  function setSecretWaits(fn) { secretWaitsCb = typeof fn === 'function' ? fn : null; }
  function secretWaitsChanged(chatId) { const s = sessions.get(chatId); if (s) noteWaiting(s); }
  function waitingOnOf(s) {
    try { return waitingOf(waitingView(s)); } catch { return null; }
  }
  /** A `meta` event with waitingOn, only when it changed (capability 'chat-waiting-on'). */
  function noteWaiting(s) {
    if (!s || !s.emitter) return;
    const w = waitingOnOf(s);
    armWaitExpiry(s);
    const k = waitingKey(w);
    if (k === (s.waitingOnKey || '')) return;
    s.waitingOnKey = k;
    s.emitter.emit('event', { type: 'meta', waitingOn: w });
    for (const cb of waitingCbs) { try { cb(s.id, w); } catch { /* a view, never fatal */ } }
  }
  /**
   * A usage-limit wait and a background task's 'until' end by the clock, not
   * by an event, so an idle chat would keep showing them. One timer per chat,
   * at the earliest of them, looks again then (and re-arms for the next).
   */
  function armWaitExpiry(s) {
    const now = Date.now();
    let at = s.limitResetsAt && s.limitResetsAt > now ? s.limitResetsAt : 0;
    if (s.waiting && typeof s.waiting.values === 'function') {
      for (const w of s.waiting.values()) {
        if (w && w.until && w.until > now && (!at || w.until < at)) at = w.until;
      }
    }
    if (at && at === s.waitExpiryAt) return;
    if (s.waitExpiry) { clearTimeout(s.waitExpiry); s.waitExpiry = null; }
    s.waitExpiryAt = at;
    if (!at) return;
    s.waitExpiry = setTimeout(() => {
      s.waitExpiry = null; s.waitExpiryAt = 0;
      if (sessions.get(s.id) === s) noteWaiting(s);
    }, Math.min(at - now + 50, 0x7fffffff));
    if (s.waitExpiry.unref) s.waitExpiry.unref();
  }
  // Told when what a chat waits on changes (the bubble's state, the strip).
  const waitingCbs = [];
  function onWaitingChange(cb) { if (typeof cb === 'function') waitingCbs.push(cb); }

  /** A usage-limit event: a reset ahead while the account is held back is something to wait for. */
  function noteLimit(s, msg) {
    const info = msg && msg.rate_limit_info;
    if (!info || typeof info !== 'object') return;
    const r = Number(info.resetsAt);
    const at = Number.isFinite(r) && r > 0 ? (r < 1e12 ? r * 1000 : r) : 0;
    const held = /^(rejected|blocked|exceeded)$/i.test(String(info.status || ''));
    const next = held && at > Date.now() ? at : 0;
    if (next === (s.limitResetsAt || 0)) return;
    s.limitResetsAt = next;
    noteWaiting(s);
  }

  /**
   * A chat on a PC that only someone at that PC can move on (waitingOn 'pc').
   * Every prompt such a chat asks (permissions, questions, plans) comes over
   * stream-json and is answered in Crundi like any chat's
   * (specs/workers-protocol.md, "Permission prompts"), so the one wait that
   * only the PC can end is Claude Code there not being signed in: each turn
   * then gets a synthetic answer with error 'authentication_failed' ("Not
   * logged in · Please run /login", seen on 2.1.347) until someone signs in on
   * the PC. Cleared by the first real answer or a turn that did not fail.
   */
  const PC_ONLY_ERRORS = new Set(['authentication_failed']);
  function notePcWaiting(s, on) {
    const pc = /^worker:/.test(String(s.where || '')) ? String(s.where).slice(7) : '';
    const next = on && pc ? { pc, why: 'login' } : null;
    if (!next === !s.pcWaiting) return;
    s.pcWaiting = next;
    noteWaiting(s);
  }

  /** The model list, as the clients show it (GET /api/chat-models). */
  function modelsList() { return models.list(); }

  // ─── Signing in to Claude (claude-signin.js) ───
  //
  // Claude Code on this server signed out, or its login expired: the turn fails with 'authentication_failed'.
  // The chat then shows the sign-in link and a question card to paste the code into, both drawn by every
  // client as it is. A running Claude Code reads a new login at its next request (seen on 2.1.358), so
  // nothing is restarted: each waiting chat is told to carry on. The owner's own chats here only: a
  // collaborator cannot sign the server in, a PC has a login of its own, and nobody watches a factory's or a
  // scheduled job's chat.

  const SIGNIN_QUESTION = 'Paste the code Claude gave you into "Something else"';
  const SIGNIN_NEW_LINK = 'Get a new link';
  const signin = createClaudeSignin({ bin: resolveClaudeBin, onSignedIn: () => signedIn() });
  const canSignin = (s) => !!s.proc && !s.where && !s.collaborator && !s.factory && !s.background && signinApplies();
  const signinChats = () => [...sessions.values()].filter((s) => s.signin);

  /** A turn ended: signed out opens the card, a turn that worked closes one (signed in some other way). */
  function noteSignin(s, failed) {
    const out = failed && s.authFailed;
    s.authFailed = false;
    if (out && canSignin(s)) openSignin(s, { carryOn: true });
    else if (!failed && s.signin) closeSignin(s, 'Signed in to Claude.', { answer: 'Signed in' });
    if (s.signin && s.signin.requestId) setState(s, 'needs-input');
  }

  /**
   * Show the link and the card. `why`: what went wrong with the last try.
   * @param {{ carryOn?: boolean, why?: string }} [o]  carryOn: a turn failed, so it goes on once signed in
   */
  async function openSignin(s, { carryOn = false, why = '' } = {}) {
    if (s.signin) { s.signin.carryOn = s.signin.carryOn || carryOn; return; }
    const own = s.signin = { carryOn, requestId: '', card: null, link: null };
    const r = await signin.start();
    if (s.signin !== own || !s.proc) return;
    if (!r.ok) {
      s.signin = null;
      emitEntry(s, { id: genId(), kind: 'notice', text: `Could not start the Claude sign-in: ${r.error}. Send /login to try again, or run "claude auth login" on the server.` });
      return;
    }
    own.link = emitEntry(s, {
      id: genId(), kind: 'assistant-text', signin: true,
      text: `${why ? why + '\n\n' : ''}${carryOn ? 'Claude is signed out on this server. ' : ''}[Sign in to Claude](${r.url}), then copy the code it gives you and paste it below.`,
    });
    const input = { questions: [{ question: SIGNIN_QUESTION, header: 'Sign in', multiSelect: false, options: [{ label: SIGNIN_NEW_LINK, description: 'If the link does not open or has expired' }] }] };
    own.requestId = 'signin-' + genId();
    own.card = { id: genId(), kind: 'question', signin: true, requestId: own.requestId, toolUseId: '', toolName: 'AskUserQuestion', displayName: 'Sign in to Claude', description: '', title: '', input, suggestions: [], requiresUserInteraction: true, status: 'pending' };
    s.pending.set(own.requestId, { entry: own.card, request: { tool_name: 'AskUserQuestion', input } });
    setState(s, 'needs-input');
    emitEntry(s, own.card);
    pendingChanged(s);
  }

  /** Take the card and the link away; `said` stands in the link's place. */
  function closeSignin(s, said, { answer = '' } = {}) {
    const own = s.signin;
    if (!own) return;
    s.signin = null;
    if (own.link) patchEntry(s, own.link, { text: said });
    if (own.card) {
      s.pending.delete(own.requestId);
      patchEntry(s, own.card, answer
        ? { status: 'allowed', answeredInput: { ...own.card.input, answers: { [SIGNIN_QUESTION]: answer } } }
        : { status: 'denied' });
      pendingChanged(s);
      if (s.state === 'needs-input' && !s.pending.size) setState(s, 'idle');
    }
    if (!signinChats().length) signin.cancel();
  }

  /** The card was answered. The code itself is never put on the card, in the transcript or in a log. */
  function answerSignin(s, { behavior, updatedInput }) {
    const own = s.signin;
    if (!own) return { ok: false, error: 'That request is no longer pending' };
    if (behavior === 'deny') { closeSignin(s, 'Not signed in to Claude. Send /login to sign in.'); return { ok: true }; }
    const answer = String(Object.values((updatedInput && updatedInput.answers) || {})[0] || '').trim();
    const again = async (why, fresh) => {
      // A new link makes the old one useless, so every chat showing it gets the new one.
      const chats = (fresh ? signinChats() : [s]).map((c) => ({ c, carryOn: c.signin ? c.signin.carryOn : own.carryOn }));
      if (fresh) await signin.start({ fresh: true });
      for (const { c, carryOn } of chats) {
        if (!sessions.has(c.id)) continue;
        // Swapped in one go: closeSignin ends the sign-in when no chat is left waiting for it.
        const old = c.signin; c.signin = null;
        await openSignin(c, { carryOn, why: c === s ? why : '' });
        if (old) dropCard(c, old);
      }
    };
    if (!answer || answer === SIGNIN_NEW_LINK) { markCard(s, own, SIGNIN_NEW_LINK); again('', true); return { ok: true }; }
    markCard(s, own, 'Code sent');
    signin.submit(answer).then((r) => {
      if (r.ok || s.signin !== own) return;   // signed in: signedIn() has told every chat
      again(r.error, !r.retry);
    });
    return { ok: true };
  }

  /** The card as answered, with words that are not the code. */
  function markCard(s, own, answer) {
    s.pending.delete(own.requestId);
    patchEntry(s, own.card, { status: 'allowed', answeredInput: { ...own.card.input, answers: { [SIGNIN_QUESTION]: answer } } });
    pendingChanged(s);
    if (s.state === 'needs-input' && !s.pending.size) setState(s, 'idle');
  }
  /** A card and link a newer pair replaces. */
  function dropCard(s, old) {
    if (old.link) patchEntry(s, old.link, { text: 'That sign-in try did not finish.' });
    if (old.card && s.pending.delete(old.requestId)) {
      patchEntry(s, old.card, { status: 'denied' });
      pendingChanged(s);
    }
  }

  /** Signed in: every waiting chat says so, and the ones a turn failed in carry on. */
  function signedIn() {
    for (const s of signinChats()) {
      const { carryOn } = s.signin;
      closeSignin(s, 'Signed in to Claude.', { answer: 'Signed in' });
      if (carryOn) sendMessage(s.id, 'Claude is signed in again. Please carry on with my last message.', { by: 'system' });
    }
  }

  /** Whether a running chat can be told about a change now, or from its next request. */
  const busy = (s) => s.state === 'working' || s.state === 'needs-input';

  /**
   * Effort and Ultracode as Claude Code has them, asked with get_settings
   * (after initialize, a model change, and each change of either). A `meta`
   * event with what changed.
   */
  async function refreshSettings(s) {
    const r = await control(s, { subtype: 'get_settings' }, 15_000);
    if (!r.ok) return null;
    const ap = (r.response && r.response.applied) || {};
    const next = {
      effort: typeof ap.effort === 'string' ? ap.effort : (s.effort || ''),
      ultracode: !!ap.ultracode,
      ultracodeAvailable: !!ap.ultracodeAvailable,
      modelId: typeof ap.model === 'string' && ap.model ? ap.model : (s.modelId || ''),
    };
    const patch = {};
    for (const k of Object.keys(next)) if (next[k] !== s[k]) { s[k] = next[k]; patch[k] = next[k]; }
    s.settingsKnown = true;
    if (Object.keys(patch).length) s.emitter.emit('event', { type: 'meta', ...patch });
    return ap;
  }

  /**
   * How full the context is: get_context_usage (answered at once, no turn).
   * Asked after initialize, after each result and a compaction, and after a
   * model change; never while a turn runs, never on a timer. compactAt is
   * where Claude Code compacts: its window less the autocompact buffer.
   *
   * Phase 4 (docs/build/redesign-4.md, 2.4 and 2.8 item 9): `max` is the
   * window in force, `source` where it comes from ('settings', 'env', or
   * 'model-default' for Auto; Claude Code's 'experiment', Auto at a window its
   * own experiment sets, is reported as 'model-default': it IS Auto), and
   * `raisedFrom` the window Claude Code raised this conversation from, when it
   * names one. Before the first turn Claude Code reads Auto as the model's
   * full window and names the one to come as autoWindowAhead: that is used.
   * Each answer also teaches the model list the model's buffer and Auto window
   * (chat-models.js noteLimits), for the parked card's tick (D6).
   */
  async function refreshContext(s) {
    if (!s.proc || busy(s) || s.contextAsking) return null;
    s.contextAsking = true;
    let r;
    try { r = await control(s, { subtype: 'get_context_usage', detail: 'summary' }, 15_000); }
    finally { s.contextAsking = false; }
    if (!r || !r.ok) return null;
    const u = r.response || {};
    const tokens = Number(u.totalTokens) || 0;
    const rawMax = Number(u.maxTokens) || 0;
    const buffer = (Array.isArray(u.categories) ? u.categories : []).find((c) => c && c.id === 'autocompact_buffer');
    const bufferTokens = buffer ? Number(buffer.tokens) || 0 : 0;
    const window = windowOf(s.modelId) || windowOf(s.model) || Number(u.rawMaxTokens) || rawMax;
    const claudeSource = String(u.autocompactSource || '');
    const source = claudeSource === 'experiment' ? 'model-default' : claudeSource;
    const ahead = Number(u.autoWindowAhead) || 0;
    const firstTurn = !(s.turns > 0);
    const max = claudeSource === 'model-default' && ahead && firstTurn && rawMax ? Math.min(rawMax, ahead) : rawMax;
    const compactAt = max ? Math.max(0, max - bufferTokens) : 0;
    const raisedFrom = Number(u.raisedFrom) || Number(u.fromWindow) || 0;
    const context = { tokens, window, compactAt, max, source, ...(raisedFrom && raisedFrom < max ? { raisedFrom } : {}) };
    // What Auto is for this model, learnt for the parked card (only from a reading that says so: a
    // conversation Claude Code raised by itself reads 'model-default' at the full window after a turn).
    try {
      const full = String(u.model || s.modelId || '');
      const autoMax = Number(u.autoWindow) || ahead || (claudeSource === 'experiment' ? rawMax : 0)
        || (claudeSource === 'model-default' && firstTurn ? rawMax : 0);
      if (full) models.noteLimits(full, { buffer: bufferTokens, autoMax });
    } catch { /* the meter stands without it */ }
    if (JSON.stringify(context) !== JSON.stringify(s.context || null)) {
      s.context = context;
      s.emitter.emit('event', { type: 'meta', context });
    }
    return context;
  }

  /** refreshContext, after one already asking has answered (a turn's end asks too). */
  async function refreshContextAfter(s) {
    for (let i = 0; i < 40 && s.contextAsking; i++) await new Promise((r) => setTimeout(r, 50));
    return (await refreshContext(s)) || s.context || null;
  }

  /** After the chat's Claude Code is up: what it runs with, and how full it is. */
  function afterReady(s) {
    refreshSettings(s).catch(() => {}).finally(() => { refreshContext(s).catch(() => {}); });
  }

  /** POST /api/ui-sessions/<id>/effort (capability 'chat-effort'). */
  async function setEffort(id, effort) {
    const s = sessions.get(id);
    if (!s?.proc) return { ok: false, error: `No session "${id}"` };
    const e = String(effort || '');
    if (!EFFORT_LEVELS.includes(e)) return { ok: false, status: 400, error: `Unknown effort "${e}"` };
    const r = await control(s, { subtype: 'apply_flag_settings', settings: { effortLevel: e } }, 15_000);
    if (!r.ok) return { ok: false, error: 'Could not change the effort: ' + r.error };
    // What Claude Code reports wins (a model may cap the level); only when it
    // reports none is the level asked for kept.
    const ap = await refreshSettings(s);
    if (!(ap && typeof ap.effort === 'string') && s.effort !== e) { s.effort = e; s.emitter.emit('event', { type: 'meta', effort: e }); }
    return { ok: true, effort: s.effort, ...(busy(s) ? { nextTurn: true } : {}) };
  }

  /** POST /api/ui-sessions/<id>/ultracode (capability 'chat-ultracode'). */
  async function setUltracode(id, on) {
    const s = sessions.get(id);
    if (!s?.proc) return { ok: false, error: `No session "${id}"` };
    if (!s.settingsKnown) await refreshSettings(s);
    if (s.settingsKnown && !s.ultracodeAvailable) return { ok: false, status: 409, error: 'Not available on this model' };
    const want = !!on;
    const r = await control(s, { subtype: 'apply_flag_settings', settings: { ultracode: want } }, 15_000);
    if (!r.ok) return { ok: false, error: 'Could not change Ultracode: ' + r.error };
    await refreshSettings(s);
    return { ok: true, ultracode: !!s.ultracode, ultracodeAvailable: !!s.ultracodeAvailable, ...(busy(s) ? { nextTurn: true } : {}) };
  }

  /**
   * POST /api/ui-sessions/<id>/autocompact.
   *
   * Without `live` (a phase 3 client, capability 'chat-autocompact'): the
   * choice is stored on the chat (and its pane record) and answered
   * from: 'next-start', as before; since phase 4 nothing launches with it
   * (docs/build/redesign-4.md, D2), so an older client never writes the
   * owner's Claude settings without its words saying so.
   *
   * With `live: true` (capability 'chat-autocompact-live', 2.4): Claude Code's
   * own `/autocompact <size>` is sent to the chat. It applies at once and
   * Claude Code saves it as modelSettings[<model>].autoCompactWindow, so every
   * chat and terminal of that model takes it (A1). Idle: sent now, answered
   * from: 'now' with Claude Code's words (`said`) and the new context. Working:
   * held (the last pick wins) and sent when the turn ends, answered
   * from: 'turn-end' (D4). The owner check is the route's.
   */
  async function setAutocompact(id, value, { live = false } = {}) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    if (!live) {
      const v = value === '' ? '' : normalAutocompact(value);
      if (v === null) return { ok: false, status: 400, error: 'The window is auto, or 100000 to 1000000 tokens' };
      s.autocompact = v;
      s.emitter.emit('event', { type: 'meta', autocompact: v });
      return { ok: true, autocompact: v, from: 'next-start' };
    }
    const v = normalAutocompact(value);
    if (v === '' || v === null) return { ok: false, status: 400, error: 'The window is auto, or 100000 to 1000000 tokens' };
    if (!s.proc) return { ok: false, status: 409, error: 'Session is not running' };
    // Only a Claude Code that has the command (its initialize answer lists it): an older one, a PC's say,
    // would read the text as a prompt and start a turn.
    const lacks = noAutocompact(s);
    if (lacks) return { ok: false, status: 409, error: lacks };
    if ((s.context && s.context.source === 'env') || (!s.where && envWindow() !== null)) {
      return { ok: false, status: 409, error: ENV_WINDOW + ' is set and takes precedence. Unset it to change this setting.' };
    }
    if (busy(s) || s.internalCommand) {
      s.pendingAutocompact = v;
      return { ok: true, autocompact: v, from: 'turn-end' };
    }
    return runAutocompact(s, v);
  }

  /** Why this chat's Claude Code cannot take /autocompact, or '' when it can. */
  function noAutocompact(s) {
    if (s.canAutocompact === true) return '';
    if (s.canAutocompact === false) return 'This chat’s Claude Code has no /autocompact. Update Claude Code where the chat runs.';
    return 'Claude Code is still starting. Try again in a moment.';
  }

  /**
   * Send `/autocompact <v>` as an internal command (D5): no user entry, no
   * result line, no cost line; Claude Code's reply becomes one notice. Over
   * stream-json the command answers with a lone `result` (num_turns 0, no
   * replay of the message: 2.8 item 9), which handleMessage hands here.
   * v null: the command as typed (`raw`, no size or one Crundi does not read), shown, nothing changed here.
   */
  function runAutocompact(s, v, raw) {
    const cmd = raw || ('/autocompact ' + (v === 'auto' ? 'auto' : String(v)));
    return new Promise((resolve) => {
      let timer = null;
      const finish = async (said, error) => {
        if (s.internalCommand !== ic) return;
        s.internalCommand = null;
        clearTimeout(timer);
        // It ran with the chat idle, and starts no turn: anything that still marked the chat working meanwhile
        // (unless a real message went out since) is undone, so every client's "Working…" ends.
        if (s.state === 'working' && !(s.lastSendAt > ic.at)) setState(s, 'idle');
        if (error) {
          // Too late for this answer: when it comes it is still swallowed, and applied (F6).
          if (error === LATE) s.internalLate = { v, until: Date.now() + 120_000 };
          resolve({ ok: false, status: 502, error });
          afterInternal(s);
          return;
        }
        const r = await autocompactAnswered(s, v, said);
        resolve(r);
        afterInternal(s);
      };
      const ic = { cmd, finish, at: Date.now() };
      s.internalCommand = ic;
      s.internalLate = null;
      // 15 s; CRUNDI_AC_TIMEOUT_MS shortens it for a test of a late answer.
      timer = setTimeout(() => finish('', LATE), Number(process.env.CRUNDI_AC_TIMEOUT_MS) || 15_000);
      const ok = send(s, {
        type: 'user', session_id: s.sessionId || '', parent_tool_use_id: null, uuid: randomUUID(),
        message: { role: 'user', content: cmd },
      });
      if (!ok) finish('', 'Failed to write to the session');
    });
  }
  const LATE = 'Claude Code did not answer in time';

  /** Claude Code's answer to an /autocompact: the notice, the context, the meta, the listeners. */
  async function autocompactAnswered(s, v, said) {
    const text = String(said || '').trim();
    const first = text.split('\n')[0].trim();
    if (/takes precedence/i.test(text)) {
      if (first) emitEntry(s, { id: genId(), kind: 'notice', text: first.slice(0, 600), command: 'autocompact' });
      // Answered: a page holding the pick lets it go (nothing changed).
      s.emitter.emit('event', { type: 'meta', context: s.context || null, autocompact: s.autocompact || '' });
      return { ok: false, status: 409, error: first || (ENV_WINDOW + ' is set and takes precedence. Unset it to change this setting.') };
    }
    if (first) emitEntry(s, { id: genId(), kind: 'notice', text: first.slice(0, 600), command: 'autocompact' });
    // A command Crundi could not read (typed in a form it does not know) still changed the setting when Claude Code
    // says it did ("… set to 250k tokens", "… set to auto"): the listeners hear of it all the same (F71).
    if ((v === null || v === undefined) && /\bset to\b/i.test(text)) v = setToWindow(text);
    if (v !== null && v !== undefined) s.autocompact = v;
    const context = await refreshContextAfter(s);
    const changed = v !== null && v !== undefined;
    // Always with autocompact (the new value, or the one as it was): the page lets a held pick go on this meta (3.5).
    s.emitter.emit('event', { type: 'meta', context: s.context || context || null, autocompact: changed ? v : (s.autocompact || '') });
    // The server's own settings changed (Settings › Chats, parked cards follow); a PC's chat wrote its own PC's.
    if (changed && !s.where) for (const cb of autocompactCbs) { try { cb(s.id, v); } catch { /* a listener's problem */ } }
    return { ok: true, autocompact: changed ? v : (s.autocompact || ''), from: 'now', said: text, context: s.context || context || null };
  }

  // Claude Code's own answer to /autocompact (2.8 item 9): its window, or the environment variable's refusal.
  const AC_ANSWER = /Auto-compact window|takes precedence/i;

  /**
   * A typed window in the forms Claude Code takes (2.8): "auto", "500k", "1M", "1.5m", a count of tokens, and
   * 100 to 1000 read as thousands ("250" is 250k). null when it is not one, or is out of range.
   */
  function typedWindow(a) {
    const t = String(a || '').trim().toLowerCase();
    if (t === 'auto') return 'auto';
    let n = NaN;
    const m = /^(\d+(?:\.\d+)?)\s*([km])$/.exec(t);
    if (m) n = Math.round(Number(m[1]) * (m[2] === 'm' ? 1_000_000 : 1_000));
    else if (/^\d+$/.test(t)) { n = Number(t); if (n >= 100 && n <= 1000) n *= 1000; }
    if (!Number.isFinite(n)) return null;
    const v = normalAutocompact(n);
    return v === '' ? null : v;
  }

  /** The window Claude Code says it set ("… set to 300k tokens", "… set to auto"), or null. */
  function setToWindow(text) {
    const m = /\bset to\s+(auto\b|(\d+(?:\.\d+)?)\s*([km])?)/i.exec(String(text || ''));
    if (!m) return null;
    if (/^auto/i.test(m[1])) return 'auto';
    const unit = (m[3] || '').toLowerCase();
    let n = Number(m[2]) * (unit === 'm' ? 1_000_000 : unit === 'k' ? 1_000 : 1);
    if (!unit && n >= 100 && n <= 1000) n *= 1000;
    const v = normalAutocompact(Math.round(n));
    return v === '' ? null : v;
  }

  /**
   * The person typed /autocompact (2.4: it reads the same as the row's pick): run as the internal command,
   * so it shows as one notice (as history rebuilds it) and Settings and parked cards hear of it. While a turn
   * runs a size is held for its end, as the row's pick is. Anything else goes as typed.
   * @returns {object|null} sendMessage's answer, or null to send it as typed
   */
  function typedAutocompact(s, arg) {
    if (s.collaborator) return null;
    // Never sent as a prompt (F68). Claude Code has not answered initialize yet (a send from Peek right after the
    // resume): held, the last one wins, and run when the answer says the command is there (typedAfterInit).
    if (s.canAutocompact === undefined && s.initRequestId && s.proc) {
      s.typedHeld = { arg };
      return { ok: true, injected: false, uuid: randomUUID(), command: 'autocompact', from: 'now' };
    }
    const lacks = noAutocompact(s);
    if (lacks) {
      settleState(s);
      return { ok: false, status: 409, error: lacks, command: 'autocompact' };
    }
    const a = arg === undefined ? '' : String(arg).trim().toLowerCase();
    const v = a === '' ? null : typedWindow(a);
    const raw = '/autocompact' + (a ? ' ' + a : '');
    if (busy(s) || s.internalCommand) {
      // Held for the turn's end, the last one wins (a size as the row's pick; anything else as typed). The answer
      // says what is held, so the page shows it until it goes (F73).
      s.pendingAutocompact = v !== null ? v : { raw };
      return { ok: true, injected: false, uuid: randomUUID(), command: 'autocompact', from: 'turn-end', autocompact: v !== null ? v : '', text: raw };
    }
    // The page went busy on its own when it sent (it does for every message); no turn starts, so it is told the
    // chat's state again once Claude Code has answered.
    const settle = () => settleState(s);
    runAutocompact(s, v, v === null ? raw : '').then((r) => {
      if (r && !r.ok && r.error && r.status !== 409) emitEntry(s, { id: genId(), kind: 'notice', text: 'Auto-compact: ' + r.error, command: 'autocompact' });
      settle();
    }, settle);
    return { ok: true, injected: false, uuid: randomUUID(), command: 'autocompact', from: 'now' };
  }

  /** The chat's state, said again: a page that went busy on a send that started no turn settles. */
  function settleState(s) {
    try { s.emitter.emit('event', { type: 'state', state: s.state || 'idle', since: s.workingSince || 0 }); } catch { /* gone */ }
  }

  /**
   * Claude Code's initialize answer came (or failed): a typed /autocompact held for it runs now as the internal
   * command, or is answered with why it cannot (one notice; the page settles). Never sent as a prompt.
   */
  function typedAfterInit(s) {
    const held = s.typedHeld;
    if (!held) return;
    s.typedHeld = null;
    let why = '';
    if (!s.proc) why = 'The chat ended before Claude Code started';
    else if (s.canAutocompact !== true) why = s.canAutocompact === false ? noAutocompact(s) : 'Claude Code did not start';
    if (why) {
      emitEntry(s, { id: genId(), kind: 'notice', text: 'Auto-compact: ' + why, command: 'autocompact' });
      settleState(s);
      return;
    }
    const r = typedAutocompact(s, held.arg);
    if (r && !r.ok && r.error) emitEntry(s, { id: genId(), kind: 'notice', text: 'Auto-compact: ' + r.error, command: 'autocompact' });
    else if (!r) settleState(s);
  }

  /** After an internal command: a pick held meanwhile goes now (the last one wins). */
  function afterInternal(s) {
    if (s.pendingAutocompact === undefined || busy(s) || s.internalCommand || !s.proc) return;
    const v = s.pendingAutocompact;
    delete s.pendingAutocompact;
    // A typed command Crundi could not read goes as typed, still as the internal command.
    if (v && typeof v === 'object') runAutocompact(s, null, v.raw).catch(() => {});
    else runAutocompact(s, v).catch(() => {});
  }

  // Told when a chat's /autocompact has changed Claude Code's settings (the
  // server tells the Settings page: SSE 'claude-autocompact').
  const autocompactCbs = [];
  function onAutocompact(cb) { if (typeof cb === 'function') autocompactCbs.push(cb); }

  /** Whether this chat can be switched into Bypass checks, and if not, why (D7). */
  function bypassOf(s) {
    if (s.bypassOffered || s.skipPermissions) return { ok: true };
    return { ok: false, why: s.bypassWhy || 'This chat was started without the bypass option. Start a new chat to use it' };
  }

  /** Write one NDJSON frame to the CLI's stdin. */
  function send(s, obj) {
    if (!s.proc?.stdin?.writable) return false;
    try { s.proc.stdin.write(JSON.stringify(obj) + '\n'); return true; }
    catch { return false; }
  }

  // ─── Session creation ───

  /**
   * Start a Claude chat session for a project.
   *
   * @param {string} alias                project alias
   * @param {object} opts
   * @param {string} opts.title           display title
   * @param {string} opts.model           --model (e.g. 'opus'); '' omits
   * @param {string} opts.effort          --effort (low|medium|high|xhigh|max)
   * @param {string} opts.permissionMode  default|acceptEdits|plan|auto|dontAsk ('' = respect the user's configured defaultMode)
   * @param {boolean} opts.skipPermissions  launch with --dangerously-skip-permissions
   * @param {string} opts.sessionMode     'continue' | 'new' | 'resume'
   * @param {string} opts.resumeId        session id when sessionMode==='resume'
   * @param {boolean} opts.userLayers     include the user's Settings/project system prompts
   * @param {string} opts.systemPromptExtra  appended last (the scheduled-job briefing)
   * @param {boolean} opts.persistSession false adds --no-session-persistence
   * @param {object}  opts.factory        { runId, role:'manager'|'employee', employeeId } — a factory run owns this chat
   * @param {string[]} opts.addDirs       extra folders the tools may reach (--add-dir)
   * @param {object}  opts.extraEnv       added to the CLI's environment (and so its tool bridge's)
   * @param {string[]} opts.allowedTools  --allowedTools rules (pre-approved)
   * @param {string[]} opts.disallowedTools  --disallowedTools rules (removed)
   * @param {string}  opts.mcpConfigFile  give the Crundi tools through --mcp-config instead of writing
   *                                      .mcp.json into the working folder (a factory worktree: a new
   *                                      folder's project servers need approval, and the file must not
   *                                      land in the checkout)
   */
  async function create(alias, {
    title = '', model = '', effort = '', permissionMode = '',
    skipPermissions = false, sessionMode = null, resumeId = '',
    cwd = '', background = false,
    userLayers = true, systemPromptExtra = '', persistSession = true,
    collaborator = null,
    factory = null, addDirs = [], extraEnv = {}, allowedTools = [], disallowedTools = [], mcpConfigFile = '',
    // 'worker:<id>' runs this chat's claude on that PC (src/workers-chats.js);
    // '' (or 'server') here.
    where = '',
    // A parked pane coming back: same id and order, so it keeps its place in
    // the workbench layout (which is keyed by id). Ignored if already taken.
    id: wantId = '', order: wantOrder = null,
    // Who gave `title` (chat-title.js), and its long form: a pane coming back
    // (panes.js) says, so a title the person typed is still theirs. Not said
    // (undefined): nobody named it, unless this chat's id has a title the
    // person typed on record (titleHolds below).
    titleBy: givenTitleBy, longTitle: givenLongTitle = '',
    // The person said "Let Claude name it" before the pane was put away, and
    // Claude had not named it yet (panes.js keeps that too).
    titleWanted: givenTitleWanted = false,
    // The chat's stored auto-compact choice ('auto' or tokens; capability
    // 'chat-autocompact'), kept on the chat's meta for a phase 3 client only.
    // Since phase 4 nothing launches with it (docs/build/redesign-4.md, 2.3).
    autocompact: givenAutocompact,
    // A factory employee's own auto-compact size (phase 7a, 2.2): tokens, or
    // ''/'auto' for none. The one launch flag of its kind: only with
    // `factory` set, so every other chat launches as phase 4 has it.
    launchAutocompact = '',
  } = {}) {
    const key = String(alias || '').toLowerCase();
    const project = getProject(key);
    if (!project) return { ok: false, error: `Project "${alias}" not found` };
    // A worktree's alias is never a collaborator's (next-4.md, changed after the plan's review, 7): theirs is the
    // worktree their access made, under the project's alias. This getProject answers any alias.
    if (collaborator && (project.parent || key.includes('@'))) return { ok: false, error: `Project "${alias}" not found` };
    // Where the CLI actually runs. Everything below keys off this rather than
    // project.path: Claude stores transcripts per working directory, so a
    // session started elsewhere must look for its history there too, and the
    // .mcp.json giving it the Crundi tools has to be in the SAME folder or the
    // session comes up with none of them.
    const workdir = String(cwd || '').trim() || project.path;
    // On a PC: its own claude, its own folder (a copy of this one, made by the
    // worker), its own tool bridge. Owner chats only.
    const whereStr = String(where || '').trim();
    const remote = /^worker:[A-Za-z0-9_-]{1,40}$/.test(whereStr) ? whereStr : '';
    if (whereStr && whereStr !== 'server' && !remote) return { ok: false, error: `Unknown place to run a chat: "${whereStr}"` };
    if (remote && collaborator) return { ok: false, error: 'Chats on a PC are the owner\'s only.' };
    if (remote && !launchRemote) return { ok: false, error: 'This server cannot run chats on a PC.' };
    // Refuse before spawning: the CLI exits 1 on this and the user would get a
    // chat cell that dies on arrival with no explanation.
    if (skipPermissions && !remote) {
      const blocked = skipPermissionsBlocker();
      if (blocked) return { ok: false, error: blocked };
    }
    // Every chat may be switched into Bypass checks later (capability
    // 'chat-launch-bypass'): Claude Code allows it only for a session launched
    // with --allow-dangerously-skip-permissions, which on its own changes
    // nothing. Not where Claude Code refuses the skip flags (as root), D7.
    const bypassBlocked = remote ? '' : skipPermissionsBlocker();
    // The default for new chats (Settings › Chats, chat-defaults.js) when the
    // launch names no mode: not a collaborator's (forced below), a factory
    // step's (its runner sets its own) or a scheduled job's (unattended: a
    // mode that stops for a person would leave it waiting on nobody).
    // A pane coming back in Bypass checks, where it can no longer be given.
    if (permissionMode === 'bypassPermissions' && (bypassBlocked || collaborator)) permissionMode = '';
    if (!permissionMode && !skipPermissions && !collaborator && !factory && !background) {
      const d = defaults.get().permissionMode;
      if (d && !(d === 'bypassPermissions' && bypassBlocked)) permissionMode = d;
    }
    const autocompact = givenAutocompact === undefined
      ? (collaborator || factory || background ? '' : (normalAutocompact(defaults.get().autocompact) || ''))
      : (normalAutocompact(givenAutocompact) || '');
    if (!existsSync(workdir)) return { ok: false, error: `Folder does not exist: ${workdir}` };

    const bin = remote ? 'claude' : resolveClaudeBin();
    if (!bin) return { ok: false, error: 'Could not find the `claude` executable. Install Claude Code and make sure it is on your PATH.' };

    const args = [
      '--output-format', 'stream-json',
      '--verbose',
      '--input-format', 'stream-json',
      '--permission-prompt-tool', 'stdio',
      '--include-partial-messages',
      // Echo each stdin message back once the CLI has actually TAKEN it into
      // the turn. Writing to stdin is not the same as being received: measured
      // on this machine, a message written mid-turn sat in the CLI's buffer for
      // 14.8 seconds and surfaced only alongside the next tool result. Without
      // this the UI has no way to tell "handed over" from "picked up", and so
      // used to claim the second while only the first had happened.
      '--replay-user-messages',
      '--setting-sources=user,project,local',
    ];
    // --restricted ignores these three anyway; leaving the flag on would imply
    // a collaborator's project-level settings still counted, and they do not.
    if (collaborator) args.splice(args.indexOf('--setting-sources=user,project,local'), 1);
    // bypassPermissions can be switched on later only in a session LAUNCHED
    // with one of the skip flags (the CLI rejects set_permission_mode for it
    // otherwise). Tested on 2.1.347 (docs/build/redesign-3.md, 2.7): with the allow flag
    // set_permission_mode bypassPermissions succeeds in a running chat, and
    // --permission-mode bypassPermissions beside it starts the chat in it.
    // A collaborator's chat gets the allow flag too (O7, the owner's decision
    // of 15 Dec); only the owner can switch it into Bypass checks.
    // A chat on a PC gets it too: checked on the owner's PC (Claude Code
    // 2.1.345, 17 Dec), whose --help lists it, so no version gate.
    args.push(...launchPermissionArgs({ blocked: bypassBlocked, skipPermissions, collaborator: !!collaborator }));
    // Only pin a mode when one was actually chosen; otherwise let the CLI apply
    // the user's own permissions.defaultMode from settings.
    if (!skipPermissions && permissionMode && !collaborator) args.push('--permission-mode', permissionMode);
    // No --autocompact since phase 4 (docs/build/redesign-4.md, 2.3): the
    // window is Claude Code's own setting per model, shown as Claude uses it
    // and changed only through /autocompact or Settings › Chats. The one
    // exception is a factory employee given its own size in the factory
    // (phase 7a, docs/build/redesign-7a.md 2.2; launchAutocompact, after --effort below).

    // ─── Outside collaborator ───
    //
    // The boundary is these flags, not the system prompt. Verified against
    // 2.1.269 on this machine:
    //
    //   Read /etc/passwd  -> "outside <cwd>; --restricted confines the file
    //                         tools to the working directory"
    //   Bash head /etc/passwd -> blocked, same reason
    //   Bash eval $(...)      -> "Contains command_substitution" — REFUSED
    //                            rather than escalated, i.e. it fails closed
    //
    // --restricted also ignores user/project/local settings files, so a
    // collaborator cannot write themselves an allow-rule; --settings still
    // applies, which is why the deny list below is the one they cannot edit.
    // --tools under --restricted is an EXACT allowlist, not an addition, so
    // everything wanted has to be named.
    // A collaborator chat's id is needed BEFORE launch: it goes into that
    // chat's own tool config, so a request made from it (request_owner_command)
    // can be answered in the right chat.
    const collabChatId = collaborator ? genId() : '';
    let collabMcpFileForChat = '';
    if (collaborator) {
      args.push('--restricted');
      args.push('--tools', COLLABORATOR_CLAUDE_TOOLS.join(','));
      // The shell is confined by the OS sandbox, not by rules — rules alone let
      // Bash read and write other folders (verified). No sandbox, no chat.
      const sb = sandboxStatus();
      if (!sb.ok) {
        return {
          ok: false,
          error: `The collaborator sandbox is not ready on this machine (${(sb.problems || []).join('; ') || 'unknown problem'}). The owner can set it up in Info → Outside collaborators.`,
        };
      }
      const gitPaths = worktreeGitPaths(workdir) || {};
      if (collaborator.cacheDir) {
        try { mkdirSync(collaborator.cacheDir, { recursive: true }); } catch { /* the sandbox will say */ }
      }
      // One --settings only: the collaborator's sandbox and permissions, plus
      // Crundi's commit/PR attribution unless the owner set their own.
      const collabAttribution = attributionFor(workdir);
      args.push('--settings', JSON.stringify({
        ...(collabAttribution ? { attribution: collabAttribution } : {}),
        ...collaboratorSettings({
        root: resolvePath(workdir),
        gitDir: gitPaths.gitDir || '',
        commonDir: gitPaths.commonDir || '',
        branch: collaborator.branch || '',
        cacheDir: collaborator.cacheDir || '',
        worktreesRoot: collaborator.worktreesRoot || '',
        // Every other worktree root (Crundi's own, the factory's, the PCs'), by one list (worktree-roots.js).
        extraDenyRead: collaboratorHidden({ dataDir: config.dataDir, cacheRoot: collaborator.cacheRoot || '' }).filter((d) => d !== config.dataDir),
        extraDomains: collaborator.allowedDomains || [],
        projectsDir: config.projectsDir || '',
        dataDir: config.dataDir || '',
        home: homedir(),
        homeRead: chatHomeRead({ closed: collaboratorHidden({ projectsDir: config.projectsDir, dataDir: config.dataDir, cacheRoot: collaborator.cacheRoot || '' }) }),
      }),
      }));
      // --strict-mcp-config means "ONLY servers named by --mcp-config". It was
      // passed alone, so every collaborator session started with ZERO MCP
      // servers — verified: 0 crundi tools, and 93 once --mcp-config was added.
      // Their Claude reported the service tools as simply not connected.
      //
      // The config lives in the data dir, not in their worktree: a file in the
      // worktree is readable by their Claude and, if a project does not ignore
      // it, committable and pushable with their key inside. The owner's
      // user-level servers (connected accounts) stay excluded by --strict.
      const collabMcpDir = join(config.dataDir, 'collab-mcp');
      // One file per chat: it carries the chat's id. Removed when the chat
      // closes, and all of a collaborator's are removed with them.
      const collabMcpFile = join(collabMcpDir, `${collaborator.id}-${collabChatId}.json`);
      collabMcpFileForChat = collabMcpFile;
      try {
        mkdirSync(collabMcpDir, { recursive: true });
        writeFileSync(collabMcpFile, JSON.stringify({
          mcpServers: {
            crundi: {
              command: 'node',
              args: [resolvePath(fileURLToPath(new URL('./mcp-stdio.js', import.meta.url)))],
              env: {
                CRUNDI_API_URL: apiUrl,
                CRUNDI_API_KEY: collaborator.apiKey || '',
                CRUNDI_PROJECT: key,
                // Lets the bridge list only the tools this key may call.
                CRUNDI_TOOL_SCOPE: 'collaborator',
                // Which chat this bridge belongs to (see request_owner_command).
                CRUNDI_CHAT_ID: collabChatId,
              },
            },
          },
        }, null, 2), { mode: 0o600 });
      } catch (err) {
        return { ok: false, error: `Could not prepare the collaborator's tools: ${err.message}` };
      }
      args.push('--strict-mcp-config');
      args.push('--mcp-config', collabMcpFile);
      // Edits inside the worktree need nobody's approval: --restricted keeps the
      // file tools in it and the sandbox keeps the shell in it. In 'default'
      // mode every single edit was escalated to the owner (verified), which
      // left a collaborator unable to do anything on their own.
      // (Renames are pre-allowed with the rest of their permissions, in
      // collaboratorSettings: Claude Code 2.1.340 asks before every mv even
      // in accept-edits mode.)
      args.push('--permission-mode', 'acceptEdits');
    }
    if (model) args.push('--model', String(model));
    if (effort) args.push('--effort', String(effort));
    // A factory employee's auto-compact size (phase 7a): after --effort.
    const factoryAc = factory ? normalAutocompact(launchAutocompact) : '';
    if (typeof factoryAc === 'number') args.push(...autocompactArgs(factoryAc));
    // Factory employees: the run's other worktrees and its notes folder are
    // reachable, and the roster's tool rules apply. Never for a collaborator,
    // whose tool set is an exact allowlist decided above.
    if (!collaborator) {
      // These are this server's folders; a PC has none of them.
      if (!remote) for (const d of (Array.isArray(addDirs) ? addDirs : [])) if (d && existsSync(d)) args.push('--add-dir', String(d));
      const allow = (Array.isArray(allowedTools) ? allowedTools : []).filter(Boolean).map(String);
      const deny = (Array.isArray(disallowedTools) ? disallowedTools : []).filter(Boolean).map(String);
      if (allow.length) args.push('--allowedTools', allow.join(','));
      if (deny.length) args.push('--disallowedTools', deny.join(','));
      // Commits and PRs say they were made with Crundi (see attribution.js).
      // On a PC the settings go inline: the file is on this server.
      if (remote) { const at = attributionFor(workdir); if (at) args.push('--settings', JSON.stringify({ attribution: at })); }
      else args.push(...attributionArgs(workdir, config.dataDir));
    }
    // What this Claude is told about the machine it woke up on. Unattended runs
    // get Crundi's layer only — see system-prompt.js.
    // userLayers is forced off for a collaborator: the owner's global prompt is
    // their own notes about their own machine, and a guest has no business
    // reading it. They get Crundi's base layer plus the collaborator layer.
    args.push(...systemPromptArgs({
      project: key,
      userLayers: collaborator ? false : userLayers,
      extra: collaborator
        ? collaboratorPromptLayer({
          name: collaborator.name, project: collaborator.project,
          branch: collaborator.branch, root: workdir,
        })
        : [systemPromptExtra, remote ? remotePromptLayer(remote) : ''].filter(Boolean).join('\n\n'),
    }));
    // Same resume policy as terminal mode: only pass --continue when a prior
    // transcript exists, or the CLI exits immediately with "No conversation found".
    // Session continuity, mirroring claude-terminals.js: resume an explicit id,
    // or pick up the most recent conversation by default. Only the FIRST live
    // chat for a project continues — extra chats start fresh rather than two
    // processes clobbering the same transcript. `sessionMode: 'new'` opts out.
    // Make sure the project's Crundi MCP server is configured before spawning.
    // Terminal mode does this on every launch and index.js does it for every
    // project at boot, but chat mode did neither — so a project added AFTER
    // startup and only ever opened as a chat had no .mcp.json, and none of the
    // Crundi tools. Verified the tools do work once it exists. No-ops in dev.
    // A collaborator's worktree gets THEIR key, never the internal one: their
    // Claude can read files in its own working directory, and .mcp.json is one
    // of them. The internal key reaches secret_get; theirs does not.
    // Collaborators get their config via --mcp-config above; nothing is written
    // into their worktree, so no key sits where their Claude or git can reach it.
    // A chat on a PC gets its tools from the worker (its --mcp-config names the
    // worker program, which relays them here): nothing is written for it.
    if (remote) { /* see chat.spawn */ }
    else if (!collaborator && mcpConfigFile && existsSync(mcpConfigFile)) {
      args.push('--mcp-config', String(mcpConfigFile));
    } else if (!collaborator) {
      try { writeMcpConfig(workdir, apiUrl, apiKey, key); } catch { /* non-fatal */ }
    }

    const aliasHasLive = entriesForAlias(key).some(x => x.proc);
    // 'compact' resumes and then immediately runs /compact, so the heavy context
    // is summarised once instead of riding along on every later turn.
    const compacting = sessionMode === 'compact';
    // Work out WHICH conversation this process will attach to, before it runs.
    // The CLI only reveals its session uuid via system/init, which it emits
    // lazily on the first turn — far too late to show the user what was already
    // said. --resume names the uuid outright, and --continue attaches to the
    // newest transcript, which is exactly what latestTranscript() reports.
    let continueUuid = '';
    // The conversation this process is expected to land on — the same thing as
    // continueUuid for --continue, but also set for a plain --resume, which
    // does not replay and so has no continueUuid of its own.
    let attachedTo = '';
    let forking = false;
    // A chat on a PC cannot look at its transcripts: it continues only the
    // conversation this server last kept for that PC and project, and only
    // when asked to.
    const remoteLast = remote && (sessionMode === 'continue' || compacting) && !resumeId ? loadPersisted(`${key}@${remote}`) : null;
    if (remoteLast && remoteLast.uuid) {
      args.push('--resume', String(remoteLast.uuid));
      continueUuid = attachedTo = String(remoteLast.uuid);
      if (isSessionClaimed(continueUuid)) forking = true;
    } else if (remote && !((sessionMode === 'resume' || compacting) && resumeId)) { /* a new conversation */ }
    else if ((sessionMode === 'resume' || compacting) && resumeId) {
      // Every chat launch now goes through the session chooser, so picking a
      // conversation IS how you continue one. It is replayed like --continue
      // was: from Crundi's stored copy when that is this conversation, else
      // from Claude's transcript. (Not replaying it left every resumed chat
      // blank, even the most recent one.)
      args.push('--resume', String(resumeId));
      continueUuid = String(resumeId);
      attachedTo = String(resumeId);
      // Somebody else is already attached to this conversation. Both processes
      // would write to the same transcript and the loser's turns would simply
      // be gone. Forking gives the user what they asked for — this history,
      // continued — under a new id, and leaves the original alone.
      if (isSessionClaimed(String(resumeId))) forking = true;
    } else if (sessionMode === 'new') { /* explicit fresh session */ }
    else if ((sessionMode === 'continue' || compacting || !aliasHasLive) && hasExistingConversation(workdir)) {
      args.push('--continue');
      const t = latestTranscript(workdir);
      if (t) continueUuid = t.id;
      if (t) attachedTo = t.id;
      if (t && isSessionClaimed(t.id)) forking = true;
    }
    // --fork-session only means anything alongside --resume/--continue.
    if (forking) args.push('--fork-session');

    // A job told to start fresh every run has no use for the transcript it
    // leaves behind, and those accumulate one file per run forever. Only safe
    // when nothing is being resumed — the flag and --resume/--continue are
    // contradictory, and the CLI would be right to reject the pair.
    const resuming = args.includes('--resume') || args.includes('--continue');
    if (!persistSession && !resuming) args.push('--no-session-persistence');

    // Decided before the spawn, not after: the id goes into the process's
    // environment so its tool bridge can say which chat a call came from
    // (a widget docks beside the chat that opened it).
    // A collaborator chat already has its id: it is in that chat's tool config.
    const id = collabChatId
      || (/^[0-9a-f]{16}$/.test(String(wantId)) && !sessions.has(wantId) ? String(wantId) : genId());

    // Dev only. A project's .mcp.json names the PRODUCTION server (dev leaves
    // those files alone on purpose), so a chat started from a dev instance
    // would call production's tools and never reach the code being tested.
    // Point this one chat at this instance instead. --strict leaves out the
    // project's and the user's other servers for that chat: a fair trade for
    // a throwaway dev session, and never what production does.
    let devMcpFile = null;
    // A factory chat brings its own config, already pointed at this instance.
    if (!collaborator && !remote && !mcpConfigFile && process.env.CRUNDI_DEV === '1' && apiUrl) {
      try {
        const devDir = join(config.dataDir, 'dev-mcp');
        mkdirSync(devDir, { recursive: true });
        devMcpFile = join(devDir, `${id}.json`);
        writeFileSync(devMcpFile, JSON.stringify({
          mcpServers: {
            crundi: {
              command: 'node',
              args: [resolvePath(fileURLToPath(new URL('./mcp-stdio.js', import.meta.url)))],
              env: { CRUNDI_API_URL: apiUrl, CRUNDI_API_KEY: apiKey || '', CRUNDI_PROJECT: key, CRUNDI_CHAT_ID: id, CRUNDI_CHAT_TOKEN: chatToken(id, key) },
            },
          },
        }, null, 2), { mode: 0o600 });
        args.push('--strict-mcp-config', '--mcp-config', devMcpFile);
      } catch { devMcpFile = null; /* falls back to the project's own config */ }
    }

    let proc;
    if (remote) {
      // The PC's process: its environment has the chat's id (its bridge says
      // which chat it is) and never this server's API key or chat token; the
      // worker's link carries the tool calls and the server adds them.
      const resumeArg = args.indexOf('--resume');
      try {
        proc = await launchRemote(remote, {
          args, cwd: workdir, chatId: id, project: key,
          resumeSessionId: resumeArg >= 0 ? args[resumeArg + 1] : '',
          factory: factory && typeof factory === 'object' ? { ...factory } : null,
          env: {
            CRUNDI_UI_SESSION: '1', ...SUMMARY_ENV, CRUNDI_CHAT_ID: id, CRUNDI_PROJECT: key,
            ...(extraEnv && typeof extraEnv === 'object' ? extraEnv : {}),
          },
        });
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
      if (!proc || !proc.stdout || !proc.stdin) return { ok: false, error: 'The PC could not start the chat.' };
    }
    else try {
      // A collaborator's Claude starts without Crundi's inherited capability
      // to bind low ports: bubblewrap refuses to run with capabilities it did
      // not get from setuid, and the sandbox would never start.
      const launcher = collaborator ? capDropLauncher() : null;
      proc = spawn(launcher ? launcher.bin : bin, launcher ? [...launcher.prefix, bin, ...args] : args, {
        cwd: workdir,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: collaborator ? collaboratorEnv(collaborator) : {
          ...process.env,
          // Marks the session as Crundi-managed without giving the lifecycle
          // hooks a terminal id to report against — UI mode derives agent state
          // from the message stream, so the hooks intentionally no-op here.
          CRUNDI_UI_SESSION: '1',
          ...SUMMARY_ENV,
          // Inherited by the tool bridge: which chat its calls belong to, and
          // the proof of it for the calls that are granted per chat
          // (homepool; src/chat-token.js).
          CRUNDI_CHAT_ID: id,
          CRUNDI_CHAT_TOKEN: chatToken(id, key),
          ...(extraEnv && typeof extraEnv === 'object' ? extraEnv : {}),
          ...(apiUrl ? { CRUNDI_API_URL: apiUrl } : {}),
          ...(apiKey ? { CRUNDI_API_KEY: apiKey } : {}),
        },
      });
    } catch (err) {
      if (collabMcpFileForChat) { try { unlinkSync(collabMcpFileForChat); } catch { /* never written */ } }
      return { ok: false, error: `Failed to start claude: ${err.message}` };
    }

    const siblings = entriesForAlias(key);
    // The title, and who gave it. A caller that says (a pane coming back)
    // is believed. One that does not (a factory run starting its chat again
    // under the same id, with the name the run gives it) gets the title the
    // person typed for this chat, if they typed one: it is theirs until they
    // change it, whoever rebuilds the chat.
    const held = givenTitleBy === undefined ? titleHolds.get(id) : null;
    // A conversation that is picked up again (from the chooser, by
    // --continue, as a fork of one that is open elsewhere) comes with the
    // title it is recorded with, its long form and who named it, in place of
    // a launch title: the pane opens under the name its row in the chooser
    // shows, and a title the person typed for it is still theirs (held), so
    // Claude's next automatic title does not replace it. An automatic title
    // comes back as automatic. A new conversation, one with nothing on
    // record, and a caller that names the chat itself start as before.
    const carried = !held && givenTitleBy === undefined && continueUuid && !remote && isLaunchTitle((title && String(title).trim()) || 'Chat')
      ? titles.carried(continueUuid) : null;
    const s = {
      id,
      alias: key,
      title: held ? held.title : carried ? carried.title : ((title && String(title).trim()) || 'Chat'),
      titleBy: held ? TITLE_BY_PERSON : carried ? carried.by : titleByOf(givenTitleBy),
      longTitle: held ? '' : carried ? carried.long : (titleByOf(givenTitleBy) !== TITLE_BY_AUTO ? '' : String(givenLongTitle || '')),
      titleWanted: !held && !carried && !!givenTitleWanted && !titleHeld(titleByOf(givenTitleBy)),
      order: Number.isFinite(wantOrder) ? wantOrder : (siblings.length ? Math.max(...siblings.map(x => x.order)) + 1 : 0),
      proc,
      emitter: new EventEmitter(),
      messages: [],
      pending: new Map(),      // requestId -> { entry, request }
      // Messages written to the CLI's stdin mid-turn that it has not yet taken.
      // See takeInjectionAck: handed over is not the same as received.
      pendingInjections: [],
      // requestId -> (response, error) => void, for control requests we await
      pendingControls: new Map(),
      state: 'idle',
      sessionId: '',
      model,
      effort,
      // Provisional: the initialize response reports the mode actually in
      // effect (including one that came from the user's settings).
      permissionMode: skipPermissions ? 'bypassPermissions' : (collaborator ? 'acceptEdits' : (permissionMode || 'default')),
      skipPermissions: !!skipPermissions,
      // Launched with --allow-dangerously-skip-permissions (or the skip flag):
      // Bypass checks can be switched on. bypassWhy: why not, when it cannot.
      bypassOffered: !bypassBlocked || !!(skipPermissions && !collaborator),
      bypassWhy: bypassBlocked ? 'Claude Code refuses it while Crundi runs as root' : '',
      // The resolved model (system/init, get_settings), effort and Ultracode
      // as Claude Code has them, the auto-compact window this chat launches
      // with, and how full its context is (2.3).
      modelId: '',
      perTurnEffort: null,
      ultracode: false,
      ultracodeAvailable: false,
      settingsKnown: false,
      autocompact: typeof factoryAc === 'number' ? factoryAc : autocompact,
      // Nothing launches with --autocompact since phase 4 (2.3), except a
      // factory employee given its own size (phase 7a, 2.2).
      autocompactLaunched: typeof factoryAc === 'number' ? factoryAc : '',
      context: null,
      // When it started working ('working' only), and the usage limit's reset
      // while the account is held back (2.4).
      workingSince: 0,
      limitResetsAt: 0,
      // The plan Claude proposed via ExitPlanMode, kept so the header can show
      // it during execution — long after the permission card scrolled away.
      plan: null,
      suggestion: null, // { text, uuid } — the CLI's predicted next message, while idle
      recap: null,      // { text, at, why } — where the chat stands, after it sat idle or was resumed
      recapTimer: null,
      recapTurn: 0,     // the turn count the current recap (or one on its way) covers
      turns: 0,
      // Set when this chat belongs to an outside collaborator. Drives where
      // permission requests go: they cannot approve their own escalations.
      collaborator: collaborator || null,
      // Set when a factory run owns this chat (see factory-runner.js). The
      // run's employees are kept out of the workbench and never parked.
      factory: factory && typeof factory === 'object' ? { runId: String(factory.runId || ''), role: factory.role === 'manager' ? 'manager' : 'employee', employeeId: String(factory.employeeId || ''), ...(factory.short ? { short: String(factory.short) } : {}) } : null,
      // An unattended job the scheduler is running. Its runner reports the
      // outcome, so the generic "Claude finished" ping skips it (see
      // handleAgentState in webapp.js). Cleared by setBackground on handover.
      background: !!background,
      slashCommands: [],
      cwd: workdir,
      stdoutBuf: '',
      blocks: new Map(),       // streaming block index -> entry (partial messages)
      waiting: new Map(),      // taskId -> { label, expiresAt } outstanding background triggers
      streamedQueue: [],       // streamed text/thinking entries awaiting their final message
      agents: new Map(),       // Task tool_use_id -> subagent record (see handleTaskEvent)
      agentsByTask: new Map(), // CLI task_id -> tool_use_id (task_updated only carries task_id)
      onStateChange: stateChangeCb,
      totalCostUsd: 0,
      collabMcpFile: collabMcpFileForChat || devMcpFile || '',   // deleted when the chat closes
      where: remote,   // 'worker:<id>' when claude runs on a PC
    };
    s.emitter.setMaxListeners(50);
    sessions.set(id, s);
    // A conversation picked up again by a new chat: the icon of the chat that had it.
    if (continueUuid && !remote) { try { const had = titles.session(continueUuid); if (had && had.chat) icons.carry(had.chat, id); } catch { /* no icon then */ } }

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      s.stdoutBuf += chunk;
      let nl;
      while ((nl = s.stdoutBuf.indexOf('\n')) >= 0) {
        const line = s.stdoutBuf.slice(0, nl).trim();
        s.stdoutBuf = s.stdoutBuf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        try { handleMessage(s, msg); }
        catch (err) { console.error('[claude-ui] handler error:', err?.message || err); }
      }
      // Its last words can arrive after its exit: they are read, and nothing of them runs.
      if (s.ended) settleEnded(s);
    });

    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (d) => {
      const text = String(d).trim();
      if (text) console.warn(`[claude-ui] (${id}) stderr: ${text.slice(0, 500)}`);
      // An older Claude Code (a worker PC's) that does not know the flag a factory employee was given.
      if (s.autocompactLaunched && /unknown option '?--autocompact'?/i.test(text)) s.autocompactRefused = true;
    });

    proc.on('exit', (code) => {
      console.log(`[claude-ui] "${key}" (${id}) exited (code ${code})`);
      s.proc = null;
      // An auto-compact pick still waiting for the turn's end is dropped; one in flight fails now (2.4).
      delete s.pendingAutocompact;
      if (s.internalCommand) s.internalCommand.finish('', 'The chat ended before Claude Code answered');
      s.internalLate = null;
      if (s.typedHeld) typedAfterInit(s);
      // A copy to a PC that was still being shown is over, one way or the other.
      if (s.prepNotice) { patchEntry(s, s.prepNotice, { kind: 'gone', text: '' }); s.prepNotice = null; }
      // Ended before its first turn: "Starting Claude…" must not stand above the exit line.
      if (s.startupNotice) { patchEntry(s, s.startupNotice, { kind: 'gone', text: '' }); s.startupNotice = null; }
      // Fail-closed: nothing can answer a parked prompt once the CLI is gone.
      closeSignin(s, 'Not signed in to Claude.');
      for (const [, p] of s.pending) patchEntry(s, p.entry, { status: 'cancelled' });
      s.pending.clear();
      pendingChanged(s);
      // And the owner's inbox must not keep offering buttons that would answer
      // a process that has exited.
      if (s.collaborator) sessionGoneCb?.(s.id);
      chatEnded(s.id, 'exit');
      if (s.recapTimer) { clearTimeout(s.recapTimer); s.recapTimer = null; }
      settleEnded(s);
      s.exitCode = typeof code === 'number' ? code : null;
      s.emitter.emit('event', { type: 'exit', code, ...(s.autocompactRefused ? { autocompactRefused: true } : {}) });
      // The transcript is nobody's now, so a later resume of it need not fork.
      releaseSession('chat:' + id);
    });

    proc.on('error', (err) => {
      // A chat on a PC that never got as far as claude (its folder could not
      // be made ready there): the error is what there is to read, not a
      // "Starting Claude…" left standing above it.
      if (remote && s.startupNotice) { patchEntry(s, s.startupNotice, { kind: 'gone', text: '' }); s.startupNotice = null; }
      emitEntry(s, { id: genId(), kind: 'error', text: `Process error: ${err.message}` });
    });
    // A chat on a PC: what the PC says that is not an error (chat.notice), e.g.
    // "the PC did not have that conversation; starting fresh". A line in the
    // chat, nothing more: the new conversation's own id arrives with init, and
    // the chat carries on with it.
    if (remote) proc.on('notice', (text) => {
      // Started fresh there: init's new id is expected, not a sign the replay
      // went to the wrong conversation (which would redo it and drop the copy).
      s.continueUuid = '';
      emitEntry(s, { id: genId(), kind: 'notice', text: `${whereOf(s)?.name || 'The PC'}: ${String(text || '').slice(0, 600)}` });
    });
    // A chat on a PC, while its folder is made ready there: how far the copy
    // of the project is ("Copying the project to <PC>: 1,240 of 3,180 files,
    // 120 of 297 MB"). ONE line, rewritten in place about once a second and
    // taken away when the copy is over, like "Starting Claude…": a notice
    // every client already draws, patches and hides, so nothing new to learn.
    if (remote) proc.on('prep', (p) => {
      if (p && p.text && !p.done) {
        const text = String(p.text).slice(0, 300);
        if (s.prepNotice) patchEntry(s, s.prepNotice, { text });
        else s.prepNotice = emitEntry(s, { id: genId(), kind: 'notice', text });
      } else if (s.prepNotice) {
        patchEntry(s, s.prepNotice, { kind: 'gone', text: '' });
        s.prepNotice = null;
      }
    });
    // Something the server has to say about the chat's folder on the PC, as
    // it is (the files a copy left out, each with why). A line that stays.
    if (remote) proc.on('info', (text) => {
      const t = String(text || '').slice(0, 2000).trim();
      if (t) emitEntry(s, { id: genId(), kind: 'notice', text: t });
    });

    // Handshake. systemPrompt:[""] mirrors what the SDK sends for the default
    // preset. The response carries the slash commands, model list and effective
    // permission mode, and lands a couple of seconds after spawn — well before
    // the first turn — so we use it to mark the session ready.
    s.initRequestId = 'init-' + genId();
    s.resuming = args.includes('--resume') || args.includes('--continue');
    send(s, {
      type: 'control_request',
      request_id: s.initRequestId,
      // promptSuggestions: after each turn the CLI predicts the user's next
      // message and emits it as a `prompt_suggestion` frame (see
      // handlePromptSuggestion). Off unless asked for here.
      // agentProgressSummaries: a subagent's task_progress carries a short
      // model-written `summary` of where it is (see handleTaskEvent).
      request: { subtype: 'initialize', systemPrompt: [''], promptSuggestions: true, agentProgressSummaries: true },
    });

    // Spawning takes a moment, so say so rather than showing an empty cell.
    // This is retired the instant the initialize response arrives — it must
    // never read as an operation still in progress, because the CLI does no
    // work at all until the first message is sent.
    s.startupNotice = emitEntry(s, { id: genId(), kind: 'notice', text: 'Starting Claude…' });

    // ─── First-run orientation ───
    //
    // A collaborator arrives knowing nothing about this machine, and the most
    // useful thing to tell them is not what is forbidden but what to ASK FOR.
    // Someone who does not know the browser tools exist will describe a bug
    // instead of having Claude go and look at it.
    //
    // Once per person, not once per chat: repeating it every time they open a
    // window would train them to scroll past it.
    if (collaborator && onFirstChat) {
      const shown = onFirstChat(collaborator);
      if (shown) {
        emitEntry(s, {
          id: genId(),
          kind: 'notice',
          text: [
            `You are working on ${collaborator.project}, in your own copy of the project (a git worktree) on branch ${collaborator.branch}.`,
            'Claude edits files and runs commands here without waiting for approval. Commit as you go: the Push button at the top sends your branch up, and the merge button next to it asks the owner to merge it.',
            '',
            'Worth knowing:',
            '',
            '• Ask Claude to run things as a SERVICE. "Start the dev server as a service" gives you something named and',
            '  supervised that keeps running, which you can stop from the UI and read logs from. Anything started in the',
            '  background from the shell stops when Claude finishes its turn.',
            '',
            '• Ask Claude to USE THE BROWSER. It drives a real one: "open the app and click through checkout, tell me',
            '  what the console says". That is usually faster and more reliable than describing a bug in words.',
            '',
            '• Installing packages into the project works (npm install, pip into a virtualenv). Internet access is',
            '  limited to package registries and GitHub.',
            '',
            'Claude runs in a sandbox limited to this folder. It cannot read or change anything else on the machine, and',
            'has no access to secrets or other projects. It can also use the project board and mind map.',
            'Anything that needs special permission, such as reaching another website, is sent to the owner to approve;',
            'you can cancel the request if you would rather carry on without it. If a job needs a lot of approvals, ask the',
            'owner to send the message in this chat: while their message is the latest, nothing waits for approval. Your',
            'next message puts approvals back to normal.',
            'Your access has a time limit, and may have a token limit. Both show in the bar at the top. If the token',
            'limit is reached the chat stops until the owner raises it.',
          ].join('\n'),
        });
      }
    }

    // Show what was already said BEFORE the user types anything — the whole
    // point is to walk into a resumed conversation already knowing where it
    // left off. handleSystem re-runs this with the CLI's authoritative uuid in
    // case --continue landed somewhere other than the newest transcript.
    // A fork replays its PARENT's history; the new id init reports is expected,
    // not a sign --continue landed elsewhere, so it must not trigger the retry
    // (which would discard the parent's stored copy).
    s.forking = forking;
    if (continueUuid) { s.continueUuid = continueUuid; s.sessionId = continueUuid; replayForContinue(s, continueUuid); }
    // The conversation it picked up is this chat's now (not a fork's: see noteSession).
    noteSession(s);
    // Claim what we believe we attached to, without waiting for system/init —
    // otherwise two launches a second apart both find the id unclaimed and
    // neither forks, which is the exact collision this is here to prevent.
    // A fork gets a brand-new id we cannot know yet, so it claims nothing now:
    // the parent belongs to whoever already had it.
    if (!forking) claimSession('chat:' + id, s.sessionId || attachedTo);

    // Fired as the first turn once the CLI reports ready (see handleControlResponse).
    if (compacting) s.pendingFirstMessage = '/compact';

    console.log(`[claude-ui] Started chat "${s.title}" for "${key}" (${id}) in ${workdir}${remote ? ` on ${remote}` : ''}`);
    return { ok: true, id, project: key, title: s.title, order: s.order, kind: 'ui' };
  }

  // ─── Inbound message handling ───

  function handleMessage(s, msg) {
    switch (msg.type) {
      case 'system':      return handleSystem(s, msg);
      // Claude Code 2.1.347 run as Crundi runs it (--replay-user-messages) answers a local command with a
      // <synthetic> assistant message carrying local_command_run, then its replayed command record, then the lone
      // result (measured on a resumed chat and an idle one, owner's try 18 Dec). Our own /autocompact is one notice
      // from that result: its synthetic message is never drawn and never makes the chat 'working'.
      case 'assistant':
        if (msg.local_command_run && msg.local_command_run.command === 'autocompact' && (s.internalCommand || s.internalLate)) return;
        return handleAssistant(s, msg);
      case 'user':        return handleUser(s, msg);
      case 'stream_event': return handleStreamEvent(s, msg);
      // An internal command's answer (2.4, D5): a local command's lone result,
      // no turn (num_turns 0). Never a result line, never the cost line.
      case 'result':
        if (s.internalCommand && !msg.num_turns && !msg.duration_api_ms) { s.internalCommand.finish(msg.result || '', msg.is_error && !msg.result ? 'Claude Code refused it' : ''); return; }
        // One that answered after its 15 s (F6): still no result or cost line, and what it did still shows.
        // Only Claude Code's answer to it (its words), never another local command's (/context, /cost) (F72).
        if (s.internalLate && !msg.num_turns && !msg.duration_api_ms && AC_ANSWER.test(String(msg.result || ''))) {
          const late = s.internalLate;
          s.internalLate = null;
          if (Date.now() < late.until) { autocompactAnswered(s, late.v, msg.result || '').catch(() => {}); return; }
        }
        return handleResult(s, msg);
      case 'control_request':  return handleControlRequest(s, msg);
      case 'control_response': return handleControlResponse(s, msg);
      case 'command_lifecycle': return handleCommandLifecycle(s, msg);
      case 'prompt_suggestion': return handlePromptSuggestion(s, msg);
      case 'tool_use_summary': return handleToolUseSummary(s, msg);
      // The account's usage windows, as Claude Code saw them on this turn
      // (usage.js): a reading that needs no Usage API call. Not a
      // collaborator's, who may be signed in to an account of their own.
      case 'rate_limit_event': if (!s.collaborator) { try { noteRateLimitEvent(msg); } catch { /* best effort */ } } noteLimit(s, msg); return;
    }
  }

  /**
   * The CLI's guess at what the user will say next, emitted after a turn ends
   * (not on the first turns, in plan mode, near a rate limit, or while a
   * prompt is pending — the CLI decides). Shown as a tap-to-send bubble.
   *
   * Only kept while idle: one that lands after the user has already sent
   * something answers a turn that is no longer the latest.
   */
  function handlePromptSuggestion(s, msg) {
    const text = typeof msg.suggestion === 'string' ? msg.suggestion.trim() : '';
    if (!text || s.state !== 'idle') return;
    s.suggestion = { text, uuid: msg.uuid || genId() };
    s.emitter.emit('event', { type: 'suggestion', suggestion: s.suggestion });
    if (suggestionCb) { try { suggestionCb(s.id, text); } catch { /* the listener's problem */ } }
  }

  /** Drop the current suggestion and tell subscribers. */
  function clearSuggestion(s) {
    if (!s.suggestion) return;
    s.suggestion = null;
    s.emitter.emit('event', { type: 'suggestion', suggestion: null });
    if (suggestionCb) { try { suggestionCb(s.id, ''); } catch { /* the listener's problem */ } }
  }

  /** The user closed the suggestion bubble. */
  function dismissSuggestion(id) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: 'No such session' };
    clearSuggestion(s);
    return { ok: true };
  }

  function handleSystem(s, msg) {
    if (msg.subtype === 'init') {
      // The CLI is live — retire the "starting/resuming" placeholder.
      if (s.startupNotice) {
        patchEntry(s, s.startupNotice, { kind: 'gone', text: '' });
        s.startupNotice = null;
      }
      const guessed = s.sessionId;
      s.sessionId = msg.session_id || s.sessionId;
      // The chooser shows this chat's title for the conversation it is on: the
      // id it came from (a resume the CLI gave a new id, a fork's parent) keeps
      // its title and the new one takes it too.
      noteSession(s, guessed && guessed !== s.sessionId ? guessed : '');
      // Pre-spawn we can only infer which conversation --continue lands on. If
      // it went elsewhere, redo the replay against the real uuid.
      if (s.continueUuid && guessed && s.sessionId !== guessed && !s.forking) {
        replayForContinue(s, s.sessionId, true);
      }
      // The CLI is authoritative — this is where a fork's real id first appears.
      claimSession('chat:' + s.id, s.sessionId);
      if (msg.model) s.model = msg.model;
      // The resolved model, and whether effort rides inside the conversation
      // (a change then keeps the prompt cache; 2.7).
      const patch = {};
      if (msg.model && msg.model !== s.modelId) { s.modelId = msg.model; patch.modelId = s.modelId; }
      if (typeof msg.per_turn_effort_active === 'boolean' && msg.per_turn_effort_active !== s.perTurnEffort) { s.perTurnEffort = msg.per_turn_effort_active; patch.perTurnEffort = s.perTurnEffort; }
      if (Object.keys(patch).length) s.emitter.emit('event', { type: 'meta', ...patch });
      s.slashCommands = msg.slash_commands || [];
      if ((msg.slash_commands || []).some((c) => (typeof c === 'string' ? c : c && c.name) === 'autocompact')) s.canAutocompact = true;
      s.emitter.emit('event', {
        type: 'init',
        sessionId: s.sessionId,
        model: s.model,
        slashCommands: s.slashCommands,
        tools: msg.tools || [],
        mcpServers: msg.mcp_servers || [],
      });
    } else if (msg.subtype === 'per_turn_effort_changed') {
      // Claude Code fell back to sending effort the cache-rewriting way.
      if (s.perTurnEffort !== false) { s.perTurnEffort = false; s.emitter.emit('event', { type: 'meta', perTurnEffort: false }); }
    } else if (msg.subtype === 'compact_boundary') {
      emitEntry(s, { id: genId(), kind: 'notice', text: 'Context compacted.' });
      // How full it is now: asked at once when the chat is not mid-turn, else
      // with the turn's result.
      refreshContext(s).catch(() => {});
    } else if (msg.subtype === 'task_started' || msg.subtype === 'task_progress'
            || msg.subtype === 'task_updated' || msg.subtype === 'task_notification') {
      handleTaskEvent(s, msg);
    } else if (msg.subtype === 'status' && msg.permissionMode
               && msg.permissionMode !== s.permissionMode) {
      // The CLI changes mode on its own too — accepting a plan drops out of
      // plan mode. Without this the picker would keep showing the old one.
      const leftPlanMode = s.permissionMode === 'plan' && msg.permissionMode !== 'plan';
      s.permissionMode = msg.permissionMode;
      s.emitter.emit('event', { type: 'meta', permissionMode: s.permissionMode });
      // Dropping out of plan mode with a proposal outstanding means it was
      // approved — possibly somewhere other than our own card, so respond()
      // cannot be the only place that promotes it.
      if (leftPlanMode && s.plan && s.plan.status === 'proposed') {
        setPlan(s, { ...s.plan, status: 'executing' });
      }
    }
  }

  /**
   * The final `assistant` message repeats content already delivered as deltas.
   * Each text/thinking block streamed since the last assistant message sits in
   * streamedQueue in emission order, so we consume it in the same order the
   * blocks arrive and patch it to the authoritative text — never appending a
   * second copy. Anything not streamed (partial messages off, or a block that
   * produced no deltas) falls through to a fresh entry.
   */
  // ─── Pending cards ───
  //
  // The owner's approvals inbox lists every chat's open permission and question
  // cards, but it was only re-sent on unrelated events — answering a card in
  // the chat left it in the inbox until the page reconnected. Anything that
  // adds, answers or clears a card now says so.
  // Several may listen (the approvals inbox, the voice assistant's watches).
  const pendingChangeCbs = [];
  function onPendingChange(cb) { if (typeof cb === 'function') pendingChangeCbs.push(cb); }
  function pendingChanged(s) {
    noteWaiting(s);
    for (const cb of pendingChangeCbs) { try { cb(s.id); } catch { /* a view, never fatal */ } }
  }

  let escalationGoneCb = null;
  function onEscalationGone(cb) { escalationGoneCb = cb; }

  /**
   * The collaborator chat a request belongs to. The chat id its tool bridge
   * reports wins when that chat really is this person's; otherwise their chat
   * on that project that is doing something, then their most recent one.
   */
  function collaboratorSessionFor(key, hint, project) {
    const mine = (x) => x && x.collaborator && x.collaborator.key === key;
    const h = hint ? sessions.get(hint) : null;
    if (mine(h) && h.proc) return h.id;
    const list = [...sessions.values()]
      .filter(x => mine(x) && x.proc && (!project || x.alias === String(project).toLowerCase()));
    const busy = list.find(x => x.state === 'working' || x.state === 'needs-input');
    if (busy) return busy.id;
    return list.length ? list[list.length - 1].id : '';
  }

  /** Let this chat reach a host without asking again, until it closes. */
  function allowHostForSession(id, host) {
    const s = sessions.get(id);
    const h = String(host || '').trim().toLowerCase();
    if (!s || !h) return false;
    if (!s.allowedHosts) s.allowedHosts = new Set();
    s.allowedHosts.add(h);
    return true;
  }

  /**
   * Close permission questions the CLI has abandoned.
   *
   * The CLI does not withdraw a question when the thing waiting on it ends.
   * Verified: a sandbox network request (SandboxNetworkAccess) for a curl with
   * -m 8 stayed open after curl timed out and the turn produced its result —
   * no control_cancel_request, nothing. The card sat there, the owner approved
   * it later, respond() set the chat to 'working', and with no turn left to
   * run it stayed 'working' forever. A turn that has ended cannot be waiting
   * on anything, so whatever is still open at that point is stale.
   */
  function expireStalePending(s) {
    if (!s.pending || !s.pending.size) return;
    // Since 2.1.285 a BACKGROUND subagent's permission request reaches us too
    // (it used to be auto-denied), and that agent keeps running after the turn
    // ends, still waiting on the answer. Such a request is not stale: leave it
    // while a background task is running and the request is not one of the
    // main thread's own tool calls. Everything else is as before.
    const bgRunning = [...(s.agents?.values() || [])].some(a => a.status === 'running');
    const mainTools = new Set(s.messages.filter(e => e.kind === 'tool' && e.toolUseId).map(e => e.toolUseId));
    let changed = false;
    for (const [key, p] of [...s.pending]) {
      if (p.entry && p.entry.signin) continue;   // Crundi's own: it waits on the person, not on this turn
      const tid = p.entry && p.entry.toolUseId;
      if (bgRunning && tid && !mainTools.has(tid)) continue;
      patchEntry(s, p.entry, { status: 'cancelled' });
      if (p.entry && p.entry.approvalId) {
        try { escalationGoneCb?.(p.entry.approvalId); } catch { /* never fatal */ }
      }
      s.pending.delete(key);
      changed = true;
    }
    if (changed) pendingChanged(s);
  }

  // ─── Collaborator token usage ───
  //
  // Each API message reports its usage, and the CLI emits one assistant message
  // per content block with the same message id — so usage is tracked per id and
  // only the growth is counted. Subagent messages count too; they are spent on
  // the collaborator's behalf.
  let usageCb = null;
  function onCollaboratorUsage(cb) { usageCb = cb; }

  function noteUsage(s, msg) {
    if (!s.collaborator || !usageCb) return;
    const m = msg && msg.message;
    const u = m && m.usage;
    if (!u || !m.id) return;
    const total = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0);
    if (!s.usageSeen) s.usageSeen = new Map();
    const prev = s.usageSeen.get(m.id) || 0;
    if (total <= prev) return;
    s.usageSeen.set(m.id, total);
    if (s.usageSeen.size > 1000) s.usageSeen.delete(s.usageSeen.keys().next().value);
    let verdict = null;
    try { verdict = usageCb(s.collaborator, total - prev, s.id); } catch { return; }
    if (verdict && verdict.over) stopForLimit(s, verdict);
  }

  function fmtTokens(n) {
    n = Number(n) || 0;
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return Math.round(n / 1e3) + 'k';
    return String(n);
  }

  /** Over the limit: stop the turn now, and say why where they will see it. */
  function stopForLimit(s, v) {
    if (s.limitStopped) return;
    s.limitStopped = true;
    try { if (s.proc && s.state !== 'idle') interrupt(s.id); } catch { /* already stopped */ }
    emitEntry(s, {
      id: genId(), kind: 'error',
      text: `Token limit reached: ${fmtTokens(v.used)} of ${fmtTokens(v.limit)} used. This session has been stopped. Ask the owner to raise the limit.`,
    });
  }

  function handleAssistant(s, msg) {
    noteUsage(s, msg);
    // A subagent's own turn — never the main transcript, and crucially never
    // allowed near streamedQueue (see the Subagents section above).
    if (msg.parent_tool_use_id) return handleAgentAssistant(s, msg, msg.parent_tool_use_id);
    s.authFailed = String(msg.error || '') === 'authentication_failed';
    if (s.where) notePcWaiting(s, PC_ONLY_ERRORS.has(String(msg.error || '')));
    // Output means it is working, whoever started the turn.
    //
    // 'working' used to be set only when WE sent a message or answered a
    // permission prompt. The CLI also resumes on its own — a background task
    // finishing and re-invoking it, or the Stop hook that drives /goal — and
    // those turns produced output while the cell still showed idle. Promoting
    // only from idle leaves needs-input alone, which is a different question.
    if (s.state === 'idle' || s.state === 'waiting') setState(s, 'working');
    for (const block of contentBlocks(msg)) {
      if (block.type === 'text' || block.type === 'thinking') {
        const text = (block.type === 'text' ? block.text : block.thinking) || '';
        const prior = s.streamedQueue.shift();
        if (prior) patchEntry(s, prior, { text, streaming: false });
        else emitEntry(s, { id: genId(), kind: block.type === 'text' ? 'assistant-text' : 'thinking', text });
      } else if (block.type === 'tool_use') {
        emitEntry(s, {
          id: genId(), kind: 'tool', toolUseId: block.id, name: block.name,
          input: block.input || {}, status: 'running', result: null, isError: false,
        });
      }
    }
  }

  /**
   * A message's content blocks, whatever shape the CLI sent.
   *
   * `content` is EITHER an array of blocks OR a bare string, and the string
   * form is not an edge case: every task notification and every stop-hook
   * feedback message in the transcripts arrives that way (44 of 44 here).
   *
   * `for (const block of content)` over a string iterates CHARACTERS. Each one
   * has no .type, so every branch skipped it and the whole message vanished.
   * That is why a chat parked on a background command stayed on "waiting"
   * forever - the launch was seen (tool results really are arrays) but the
   * notification that should have cleared it never registered. It also ate the
   * goal-mode stop-hook feedback this code was written to surface.
   */
  function contentBlocks(msg) {
    const raw = msg?.message?.content;
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string' && raw) return [{ type: 'text', text: raw }];
    return [];
  }

  function handleUser(s, msg) {
    if (msg.parent_tool_use_id) return handleAgentUser(s, msg, msg.parent_tool_use_id);
    for (const block of contentBlocks(msg)) {
      if (block.type === 'text') {
        // --replay-user-messages echoes our own stdin back at the moment the
        // CLI takes it. That is the acknowledgement the queued-message drawer
        // waits on; it must be claimed here, or handleHookFeedback would treat
        // the user's own words as feedback from a hook.
        if (takeInjectionAck(s, block.text || '')) continue;
        handleHookFeedback(s, block.text || '');
        continue;
      }
      if (block.type !== 'tool_result') continue;
      const target = [...s.messages].reverse().find(e => e.kind === 'tool' && e.toolUseId === block.tool_use_id);
      const content = Array.isArray(block.content)
        ? block.content.map(c => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
        : (typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? ''));
      if (target) patchEntry(s, target, { status: 'done', result: String(content).slice(0, MAX_TEXT), isError: !!block.is_error });
      noteTriggerLaunch(s, content, target && target.input);
    }
  }

  /**
   * Match a replayed user message to something we handed over, and mark it
   * received. FIFO by text: the CLI takes messages in the order they were
   * written, so the oldest identical one is the one being acknowledged.
   *
   * @returns true when the text was ours, and has now been accounted for
   */
  function takeInjectionAck(s, text) {
    if (!s.pendingInjections?.length) return false;
    text = String(text).replace(/^\u200b/, '');   // see sendMessage: the path guard
    const i = s.pendingInjections.findIndex(p => p.text === text);
    if (i < 0) return false;
    const [p] = s.pendingInjections.splice(i, 1);
    // NOW it belongs in the conversation, at the point Claude actually read it.
    emitEntry(s, { id: genId(), kind: 'user', text: p.text, ...(p.by ? { by: p.by } : {}) });
    s.emitter.emit('event', { type: 'injected', text: p.text });
    return true;
  }

  /**
   * The CLI's own account of what happened to a message we queued.
   *
   * 'queued'  it is in the command queue and CAN still be recalled
   * 'started' it has drained into a turn — too late, Claude has it
   * terminal   cancelled / discarded / refused / completed
   *
   * This is the honest version of the drawer's state. It used to be inferred
   * from the replay alone, which arrives only once Claude has already taken the
   * message — so "can it still be taken back?" was never actually knowable and
   * the UI answered "no" by default.
   */
  function handleCommandLifecycle(s, msg) {
    const uuid = msg.command_uuid;
    if (!uuid || !s.pendingInjections?.length) return;
    const p = s.pendingInjections.find(x => x.uuid === uuid);
    if (!p) return;
    if (msg.state === 'queued' || msg.state === 'started') {
      p.state = msg.state;
      // Tell the UI the moment the recall window opens and the moment it shuts.
      s.emitter.emit('event', { type: 'queued-state', uuid, state: p.state, text: p.text });
      return;
    }
    if (msg.state === 'cancelled' || msg.state === 'discarded' || msg.state === 'refused') {
      const i = s.pendingInjections.indexOf(p);
      if (i >= 0) s.pendingInjections.splice(i, 1);
      s.emitter.emit('event', { type: 'queued-state', uuid, state: msg.state, text: p.text });
    }
  }

  /**
   * Give up waiting for acknowledgements.
   *
   * The turn is over, so anything still outstanding was either taken without a
   * replay (an older CLI, or a build where the flag is a no-op) or will never
   * be taken at all. Either way the drawer must not sit there forever claiming
   * a message is still in flight — a UI that waits indefinitely for a signal
   * that may not come is worse than the ambiguity it replaced.
   */
  function settleInjections(s) {
    if (!s.pendingInjections?.length) return;
    const pend = s.pendingInjections.splice(0, s.pendingInjections.length);
    for (const p of pend) {
      emitEntry(s, { id: genId(), kind: 'user', text: p.text, ...(p.by ? { by: p.by } : {}) });
      s.emitter.emit('event', { type: 'injected', text: p.text, assumed: true });
    }
  }

  // ─── Goal mode ───
  //
  // `/goal <condition>` puts the CLI into an autonomous loop. Verified on the
  // wire: it is NOT implemented as self-driven turns — the whole loop is a
  // single `result` (turns=7 in the probe), and the evaluator pushes Claude
  // onward through a STOP HOOK, which arrives as a plain `user` text message:
  //
  //     Stop hook feedback:
  //     [<the goal condition>]: <why it is not yet met>
  //
  // handleUser only ever looked at tool_result blocks, so these were dropped
  // outright: the user watched Claude carry on turn after turn with nothing on
  // screen explaining why. Surfacing them is what makes goal mode legible.

  const GOAL_FEEDBACK_RE = /^Stop hook feedback:\s*\n\[([\s\S]*?)\]:\s*([\s\S]*)$/;

  function goalSnapshot(s) {
    return s.goal ? { ...s.goal } : null;
  }

  function emitGoal(s) {
    s.emitter.emit('event', { type: 'goal', goal: goalSnapshot(s) });
  }

  /**
   * Read an outgoing user turn for goal commands so the banner appears the
   * moment the goal is set, rather than waiting for the first verdict.
   */
  function noteGoalCommand(s, text) {
    const t = String(text || '').trim();
    if (!/^\/goal\b/.test(t)) return;
    const arg = t.slice(5).trim();
    if (!arg) return;                       // bare `/goal` is a status query
    if (/^clear$/i.test(arg)) {
      if (s.goal) { s.goal = null; emitGoal(s); }
      return;
    }
    s.goal = { condition: arg.slice(0, 2000), verdicts: 0, lastVerdict: '', looping: true, startedAt: Date.now() };
    emitGoal(s);
  }

  /** A hook injected feedback mid-turn. Only goal verdicts are surfaced. */
  function handleHookFeedback(s, text) {
    const m = GOAL_FEEDBACK_RE.exec(String(text || '').trim());
    if (!m) return;   // some other Stop hook — not ours to interpret
    const condition = m[1].trim();
    const reason = m[2].trim();
    // Adopt the condition if the goal was set before this session was watching
    // (a resumed conversation still mid-goal).
    if (!s.goal) s.goal = { condition, verdicts: 0, lastVerdict: '', looping: true, startedAt: Date.now() };
    s.goal.verdicts += 1;
    s.goal.lastVerdict = reason.slice(0, MAX_TEXT);
    s.goal.looping = true;
    emitEntry(s, {
      id: genId(), kind: 'goal-verdict', text: reason.slice(0, MAX_TEXT),
      condition, n: s.goal.verdicts,
    });
    emitGoal(s);
  }

  /** Token-level deltas from --include-partial-messages. */
  function handleStreamEvent(s, msg) {
    const ev = msg.event;
    if (!ev) return;
    if (ev.type === 'content_block_start') {
      const b = ev.content_block;
      if (b?.type !== 'text' && b?.type !== 'thinking') return;
      // Seed from the block's initial content — usually empty, but not always.
      const entry = emitEntry(s, {
        id: genId(),
        kind: b.type === 'text' ? 'assistant-text' : 'thinking',
        text: (b.type === 'text' ? b.text : b.thinking) || '',
        streaming: true,
      });
      s.blocks.set(ev.index, entry);
      // Queued at START (not stop) so a block missing its stop event still
      // reconciles against the final assistant message instead of duplicating.
      s.streamedQueue.push(entry);
    } else if (ev.type === 'content_block_delta') {
      const entry = s.blocks.get(ev.index);
      if (!entry) return;
      const d = ev.delta || {};
      // Opus 4.7+ withholds reasoning text — `thinking.display` defaults to
      // "omitted", and on Opus 5 the raw chain of thought is never returned at
      // all. Those blocks arrive with `thinking: ""` but a populated
      // `estimated_tokens`, which is the only progress signal they carry.
      if (d.type === 'thinking_delta' && typeof d.estimated_tokens === 'number'
          && d.estimated_tokens > (entry.tokens || 0)) {
        patchEntry(s, entry, { tokens: d.estimated_tokens });
      }
      const add = d.type === 'text_delta' ? d.text : d.type === 'thinking_delta' ? d.thinking : '';
      if (!add) return;
      entry.text = (entry.text + add).slice(-MAX_TEXT);
      // Deltas are high-frequency; ship just the increment, not the whole block.
      s.emitter.emit('event', { type: 'delta', id: entry.id, text: add });
    } else if (ev.type === 'content_block_stop') {
      const entry = s.blocks.get(ev.index);
      if (entry) patchEntry(s, entry, { streaming: false });
      s.blocks.delete(ev.index);
    }
  }

  // ─── Waiting on a trigger ───
  //
  // A turn can end with work still outstanding: a background command, or a
  // Monitor armed on a condition. The CLI then resumes ON ITS OWN when that
  // fires, and a cell showing "idle" through all of it is simply wrong.
  //
  // Only the LAUNCH is observable, and this was verified by capturing a real
  // stream-json session rather than by reading transcripts:
  //
  //   assistant(tool_use) -> user(tool_result "Command running in background
  //   with ID: b42fon2a4") -> assistant("PARKED") -> result
  //   ...then, with NO user message in between...
  //   assistant("The background command completed") -> result
  //
  // The <task-notification> that announces completion is written to the CLI's
  // own transcript but is NEVER emitted over stream-json. An earlier version of
  // this code tried to retire triggers by parsing that notification, which is
  // why chats stuck on "waiting" for the rest of the session: nothing Crundi
  // can see was ever going to clear them.
  //
  // So "waiting" means what is actually knowable — this turn ended having
  // started background work — and it is cleared at every result. If the CLI
  // resumes and finishes another turn without starting anything new, that turn
  // ends idle. A long command still running then reads idle rather than
  // waiting, which under-reports by a little; the alternative is a badge that
  // never goes out, which is worse and was the bug.
  const BG_LAUNCH_RE = /(?:running in background with ID|moved to the background \(ID):\s*([a-z0-9]+)/i;
  const MONITOR_LAUNCH_RE = /Monitor started \(task ([a-z0-9]+), timeout (\d+)ms/i;

  const TASK_STOPPED_RE = /stopped task:?\s*([a-z0-9]+)/i;
  // A background agent (the Agent tool, run in the background): its finish
  // reaches the transcript as a <task-notification> with its agentId.
  const AGENT_LAUNCH_RE = /Async agent launched successfully[\s\S]{0,600}?agentId:\s*([a-z0-9]+)/i;
  /** A background agent can work for hours; past this it is no longer waited on. */
  const AGENT_MAX_MS = 6 * 60 * 60 * 1000;
  /** The longest a background command may run (Claude Code's own cap). */
  const BG_MAX_MS = 2 * 60 * 60 * 1000;

  /** Note that this turn started something that will call back later (or that Claude stopped one). */
  function noteTriggerLaunch(s, text, input = null) {
    const t = String(text || '');
    const now = Date.now();
    // What it is, for "Waiting for a background task: npm run build" (chat-waiting.js).
    const about = input && typeof input === 'object'
      ? { description: typeof input.description === 'string' ? input.description : '', command: typeof input.command === 'string' ? input.command : '' }
      : {};
    const mon = MONITOR_LAUNCH_RE.exec(t);
    if (mon) { s.waiting.set(mon[1], { label: 'monitor', ...about, until: now + Math.min(Number(mon[2]) || BG_MAX_MS, BG_MAX_MS) + 5000 }); return; }
    const bg = BG_LAUNCH_RE.exec(t);
    if (bg) { s.waiting.set(bg[1], { label: 'background command', ...about, until: now + BG_MAX_MS }); return; }
    const ag = AGENT_LAUNCH_RE.exec(t);
    if (ag) { s.waiting.set(ag[1], { label: 'background agent', ...about, until: now + AGENT_MAX_MS }); return; }
    const stopped = TASK_STOPPED_RE.exec(t);
    if (stopped) s.waiting.delete(stopped[1]);
  }

  /**
   * Which background tasks have finished, from the CLI's own transcript: the
   * completion is never sent over stream-json, but the CLI writes it there
   * (a queue-operation / queued_command carrying <task-notification> with the
   * <task-id>). null when the transcript cannot be read (an unknown session,
   * another HOME): then nothing is known, and "waiting" falls back to lasting
   * one turn.
   *
   * The whole file counts, not just its tail: a long chat's transcript runs
   * to tens of MB, and a completion written early in it is still a
   * completion (scanning only the last 512 KB left ids from earlier tasks in
   * s.waiting for hours, so finished chats read "waiting"). The file is only
   * ever appended to, so each look reads just the bytes added since the last
   * one and adds to a per-session set. A first look at a huge file is spread
   * over a few checks (TX_SCAN_MAX_BYTES each) rather than blocking at once.
   */
  const TX_SCAN_MAX_BYTES = 8 * 1024 * 1024;
  const TX_CHUNK_BYTES = 1024 * 1024;
  // Bytes kept from the end of one read and scanned again with the next, so a
  // notification split across the boundary is still matched (the pattern is
  // well under this).
  const TX_OVERLAP_BYTES = 512;
  const TASK_DONE_RE = /<task-notification>[\s\S]{0,40}?<task-id>([a-z0-9]+)<\/task-id>/g;
  function finishedTasks(s) {
    if (!s.sessionId || !s.cwd || s.where) return null;   // a PC's transcript is not here
    const file = join(transcriptDir(s.cwd), s.sessionId + '.jsonl');
    let fd;
    try {
      const size = statSync(file).size;
      let tx = s.txScan;
      // A new transcript (another session id) or one that shrank (rewritten):
      // start again from the top.
      if (!tx || tx.file !== file || size < tx.offset) tx = s.txScan = { file, offset: 0, carry: Buffer.alloc(0), done: new Set() };
      if (size > tx.offset) {
        fd = openSync(file, 'r');
        const stop = Math.min(size, tx.offset + TX_SCAN_MAX_BYTES);
        while (tx.offset < stop) {
          const len = Math.min(TX_CHUNK_BYTES, stop - tx.offset);
          const chunk = Buffer.alloc(len);
          const got = readSync(fd, chunk, 0, len, tx.offset);
          if (got <= 0) break;
          const buf = tx.carry.length ? Buffer.concat([tx.carry, chunk.subarray(0, got)]) : chunk.subarray(0, got);
          const text = buf.toString('latin1');   // the pattern is ASCII; no multibyte split to worry about
          TASK_DONE_RE.lastIndex = 0;
          let m;
          while ((m = TASK_DONE_RE.exec(text))) tx.done.add(m[1]);
          tx.carry = Buffer.from(buf.subarray(Math.max(0, buf.length - TX_OVERLAP_BYTES)));
          tx.offset += got;
        }
      }
      return tx.done;
    } catch { return null; }
    finally { if (fd !== undefined) { try { closeSync(fd); } catch { /* closed */ } } }
  }

  /**
   * Cross off what has finished, been stopped or timed out. Returns false
   * when finishing cannot be seen (no transcript): the caller then keeps the
   * old one-turn scope.
   */
  function retireTriggers(s) {
    if (!s.waiting.size) return true;
    // No CLI process, nothing of its can still be running: background
    // commands, monitors and agents all die with it.
    if (!s.proc) { s.waiting.clear(); return true; }
    const done = finishedTasks(s);
    if (!done) return false;
    const now = Date.now();
    for (const [id, w] of s.waiting) if (done.has(id) || (w && w.until && now > w.until)) s.waiting.delete(id);
    return true;
  }

  // A chat left "waiting" is looked at again now and then: its task may
  // finish while nothing else happens (the CLI only speaks again if Claude
  // decides to).
  const WAITING_RECHECK_MS = 15 * 1000;
  setInterval(() => {
    for (const s of sessions.values()) {
      retireAgents(s);
      if (s.state !== 'waiting') continue;
      retireTriggers(s);
      if (!activeTriggers(s)) setState(s, 'idle');
    }
  }, WAITING_RECHECK_MS).unref?.();

  // A working subagent reports every few seconds (each step, a progress line
  // about every 30 s). One silent this long has ended without the end
  // reaching us. Background commands may rightly be silent for hours, so
  // they are only ended by their notification, the transcript or the cap.
  const AGENT_SILENT_MS = 15 * 60 * 1000;
  const TASK_CAP_MS = 6 * 60 * 60 * 1000;

  function isStale(a, now = Date.now()) {
    if (now - (a.startedAt || now) >= TASK_CAP_MS) return true;
    return a.kind === 'agent' && now - (a.lastAt || a.startedAt || now) >= AGENT_SILENT_MS;
  }

  /** End every still-running entry that matches; returns how many. */
  function endRunning(s, which) {
    let n = 0;
    for (const a of (s.agents ? s.agents.values() : [])) {
      if (!a || a.endedAt || (a.status && a.status !== 'running') || !which(a)) continue;
      a.status = 'stopped';
      a.endedAt = Date.now();
      a.retired = true;   // our guess, not the CLI's word: a later sign of life undoes it
      scheduleAutoDismiss(s, a);
      emitAgent(s, a);
      n++;
    }
    return n;
  }

  /**
   * What an entry still under way becomes once the process behind it is gone:
   * a call nobody will answer is done, with no result (as the transcript reads
   * it), and a streamed block has said all it will. null: nothing to settle.
   */
  function settledPatch(m) {
    const p = {};
    if (m.kind === 'tool' && m.status === 'running') p.status = 'done';
    if (m.streaming) p.streaming = false;
    return Object.keys(p).length ? p : null;
  }

  /** Everything of the chat still under way ends here: its agents and commands, their calls, its own calls and blocks. */
  function settleWork(s) {
    endRunning(s, () => true);
    for (const a of s.agents.values()) {
      for (const m of a.messages || []) { const p = settledPatch(m); if (p) agentPatch(s, a, m, p); }
    }
    for (const m of s.messages) { const p = settledPatch(m); if (p) patchEntry(s, m, p); }
  }

  /**
   * The chat's Claude is gone, whatever ended it: what of the turn was still
   * running died with it, live and in what is saved, so no page keeps a
   * spinner or a timer going for it (UAT F242).
   */
  function settleEnded(s) {
    s.ended = true;
    settleWork(s);
    s.blocks.clear();
    s.streamedQueue.length = 0;
    s.waiting.clear();
    setState(s, 'idle');
  }

  /**
   * Entries whose end never reached us: finished per the CLI's transcript
   * (a <task-notification> carrying its task id), silent too long, or with
   * no process left to run them.
   */
  function retireAgents(s) {
    if (!s.agents || !s.agents.size) return 0;
    let running = false;
    for (const a of s.agents.values()) if (a && !a.endedAt && (!a.status || a.status === 'running')) { running = true; break; }
    if (!running) return 0;
    const done = finishedTasks(s);
    const now = Date.now();
    const n = endRunning(s, (a) => !s.proc || isStale(a, now) || !!(done && a.taskId && done.has(a.taskId) && a.kind !== 'task'));
    if (n && s.state === 'waiting' && !activeTriggers(s)) setState(s, 'idle');
    return n;
  }

  /**
   * What the chat is still waiting on: the callbacks it armed, plus every
   * agent and background task the CLI reports as still running (the same
   * list the chat's agent and task counts are drawn from: started agents,
   * agents resumed with a message, background commands, monitors).
   */
  function runningTasks(s) {
    let n = 0;
    const now = Date.now();
    // Past six hours an entry that never heard its end is not waited on (a
    // badge that never goes out was the old bug).
    for (const a of (s.agents ? s.agents.values() : [])) if (a && !a.endedAt && (a.status === 'running' || !a.status) && !isStale(a, now)) n++;
    return n;
  }
  function activeTriggers(s) {
    return s.waiting.size + runningTasks(s);
  }

  function handleResult(s, msg) {
    // The turn is over, so nothing can still be waiting on an answer.
    expireStalePending(s);
    s.blocks.clear();
    s.streamedQueue.length = 0;
    // The whole goal loop lives inside ONE result, so a result means the loop
    // has stopped — met, abandoned, or needing input. We deliberately do NOT
    // claim it was met: nothing on the wire says so, and inventing a verdict
    // we never observed is exactly the kind of lie that erodes trust in it.
    if (s.goal && s.goal.looping) { s.goal.looping = false; emitGoal(s); }
    if (s.pcWaiting && !msg.is_error) notePcWaiting(s, false);
    if (typeof msg.total_cost_usd === 'number' && msg.total_cost_usd !== s.totalCostUsd) {
      s.totalCostUsd = msg.total_cost_usd;
      // The "…" menu's info row follows each turn (D10).
      s.emitter.emit('event', { type: 'meta', totalCostUsd: s.totalCostUsd });
    }
    // A turn can fail under the subtype "success" (Claude Code 2.1.337: a run
    // ends with is_error: true when auto mode could not check an action). It
    // is never shown as done: the entry goes out as an error with the reason,
    // which every client already draws as a failed turn (subtype other than
    // "success" with a text), older ones included.
    const failedQuietly = !!msg.is_error && (!msg.subtype || msg.subtype === 'success');
    const subtype = failedQuietly ? 'error' : (msg.subtype || 'success');
    const reason = String(msg.result || '').trim();
    // A bare error subtype is said in words, never shown raw.
    const inWords = { error_during_execution: 'it was stopped or broke off before it finished', error_max_turns: 'it reached its turn limit', error_max_budget_usd: 'it reached its spending limit', error: 'it gave no reason' }[subtype]
      || 'it ended with an error (' + String(subtype).replace(/^error_?/, '').replace(/_/g, ' ') + ')';
    const text = failedQuietly ? 'This turn failed' + (reason ? ': ' + reason : ' and gave no reason.')
      : subtype !== 'success' ? (reason || 'This turn failed: ' + inWords + '.') : '';
    // For whoever watches the chat without reading it (a schedule, a factory).
    s.lastTurnFailed = msg.is_error || subtype !== 'success' ? (reason || inWords) : '';
    // A stop by the account's usage limit is not a failed turn in that sense:
    // it has its own handling (the usage pause, the limit's reset), as before.
    s.lastTurnLimited = !!s.lastTurnFailed && /usage limit|rate limit|limit reached|hit your (usage )?limit|out of (extra )?usage|reached your .{0,20}limit/i.test(reason);
    emitEntry(s, {
      id: genId(), kind: 'result', subtype,
      costUsd: msg.total_cost_usd || 0, durationMs: msg.duration_ms || 0,
      numTurns: msg.num_turns || 0, isError: !!msg.is_error,
      text,
    });
    // Background work is followed across turns: a message the owner sends
    // while a command runs must not make the chat read idle when its own turn
    // ends. Finished tasks are crossed off from the CLI's transcript; where
    // that cannot be read, the only honest scope is the turn that armed it.
    const known = retireTriggers(s);
    setState(s, activeTriggers(s) ? 'waiting' : 'idle');
    if (!known) s.waiting.clear();
    noteSignin(s, !!msg.is_error);
    s.turns = (s.turns || 0) + 1;
    scheduleIdleRecap(s);
    // How full the context is after this turn (never asked mid-turn).
    refreshContext(s).catch(() => {});
    if (!s.factory && !s.background) for (const cb of turnEndCbs) { try { cb(s.id, s.messages); } catch { /* the listener's problem */ } }
  }

  /**
   * The CLI asking US something. Today that is `can_use_tool` (permission
   * prompts and AskUserQuestion) plus MCP elicitation / blocking dialogs.
   * Each becomes a pending entry the UI renders and the user answers.
   */
  /**
   * Where a collaborator's permission requests go.
   *
   * Set by webapp.js. Returns an approval id, or '' if it could not be
   * recorded — in which case the card stays visible and unanswerable rather
   * than silently granting anything.
   */
  let escalateCb = null;
  function onEscalation(cb) { escalateCb = cb; }

  /**
   * Where a factory employee's permission requests go: its Director decides,
   * through the factory runner. Set by webapp.js. The card still shows in the
   * employee's chat, marked as waiting on the Director, and is answered with
   * respond() like any other.
   */
  let factoryPermissionCb = null;
  function onFactoryPermission(cb) { factoryPermissionCb = cb; }
  // D4: the runner says what a Director's run waits on the person for
  // (chatId -> { runId, items } | null), and pokes a Director's chat when that
  // changes, so its waitingOn follows the run and not only its own events.
  let factoryWaitsCb = null;
  function setFactoryWaits(fn) { factoryWaitsCb = typeof fn === 'function' ? fn : null; }
  function factoryWaitsChanged(chatId) { const s = sessions.get(chatId); if (s && s.factory && s.factory.role === 'manager') noteWaiting(s); }

  /**
   * Asked once per collaborator: should the orientation be shown?
   *
   * Returns true exactly once per person — the record that answers it lives in
   * collaborators.json, so it survives restarts and is not re-shown to someone
   * who has already read it.
   */
  let onFirstChat = null;
  function setFirstChatHandler(cb) { onFirstChat = cb; }

  /** Told when a collaborator's chat dies, so its escalations can be dropped. */
  let sessionGoneCb = null;
  function onSessionGone(cb) { sessionGoneCb = cb; }
  // Anyone who keeps something for the life of one chat (its pre-authorised
  // secrets): told when its Claude exits or the chat is closed.
  const chatEndedCbs = [];
  function onChatEnded(cb) { if (typeof cb === 'function') chatEndedCbs.push(cb); }
  function chatEnded(id, why) { for (const cb of chatEndedCbs) { try { cb(id, why); } catch { /* one listener must not stop the rest */ } } }
  // Told whenever a chat's suggested next message appears or goes ('' when it
  // goes). The server passes it on to phones, which offer it on the chat's
  // notification as something to tap.
  let suggestionCb = null;
  function onSuggestion(cb) { suggestionCb = cb; }
  // Told when a chat gets a recap (after sitting idle, or on being resumed).
  let recapCb = null;
  function onRecap(cb) { recapCb = cb; }
  // Told when one of the person's chats finishes a turn (not a factory's or
  // a scheduled job's): the moment to see whether its title still fits.
  // Several may listen: retitling, the voice assistant's watches. (One slot
  // here let the second silently replace the first.)
  // The second argument is the chat's messages, there also when it was closed
  // before its last turn's end was read.
  const turnEndCbs = [];
  function onTurnEnd(cb) { if (typeof cb === 'function') turnEndCbs.push(cb); }

  function handleControlRequest(s, msg) {
    const req = msg.request || {};
    const requestId = msg.request_id;
    if (req.subtype === 'can_use_tool') {
      const isQuestion = req.tool_name === 'AskUserQuestion';
      // ExitPlanMode is how a plan reaches us at all: the CLI sends the full
      // markdown as the tool input of its approval request (verified against
      // 2.1.269 — `plan` and `planFilePath`). Nothing else in the stream ever
      // carries it, so capture it here or lose it.
      if (req.tool_name === 'ExitPlanMode') {
        const text = String(req.input?.plan || '').slice(0, MAX_TEXT);
        if (text) {
          setPlan(s, {
            text,
            filePath: String(req.input?.planFilePath || ''),
            at: Date.now(),
            status: 'proposed',
          });
        }
      }
      const entry = {
        id: genId(),
        kind: isQuestion ? 'question' : 'permission',
        requestId,
        toolUseId: req.tool_use_id || '',
        toolName: req.tool_name,
        displayName: req.display_name || req.tool_name,
        description: req.description || '',
        title: req.title || '',
        input: req.input || {},
        suggestions: req.permission_suggestions || [],
        decisionReason: req.decision_reason || '',
        decisionReasonType: req.decision_reason_type || '',
        // When set, one-tap allow/deny is not offered — the card itself is the
        // interaction surface (AskUserQuestion) or the disclosure can't ride the wire.
        requiresUserInteraction: !!req.requires_user_interaction,
        suppressAlwaysAllow: !!req.suppress_always_allow_rule,
        status: 'pending',
      };
      // ─── Collaborator escalation ───
      //
      // A collaborator cannot answer their own permission prompt. --restricted
      // refuses the dangerous classes outright, so what reaches here is what
      // the CLI wanted a human for — and on a box with passwordless sudo, that
      // human is the owner. The card still appears in their chat, but as
      // "waiting", with a Cancel that withdraws it so they can carry on
      // without whatever it was.
      //
      // AskUserQuestion is exempt: that is Claude asking the person doing the
      // work a question about the work, not asking for permission.
      // A website the owner already allowed for this chat ("This session", or
      // "Always" while it was running): answer it here. The card still shows,
      // marked allowed, so nothing happens out of sight.
      // The owner typed the latest message in this collaborator's chat, so the
      // owner is the one asking: nothing to escalate to themselves. Approved on
      // the spot (the card shows as allowed). The sandbox and --restricted were
      // fixed at launch and still apply. The moment the collaborator sends a
      // message, prompts go back to the owner.
      const ownerTurn = !!s.collaborator && s.lastSender === 'owner' && !isQuestion;
      const sameAsAllowed = ownerTurn
        || (s.sessionAllowed && s.sessionAllowed.has(`${req.tool_name}:${JSON.stringify(req.input || {})}`));
      if ((s.collaborator && req.tool_name === 'SandboxNetworkAccess'
        && s.allowedHosts && s.allowedHosts.has(String(req.input?.host || '').toLowerCase())) || sameAsAllowed) {
        s.pending.set(requestId, { entry, request: req });
        emitEntry(s, entry);
        respond(s.id, { requestId, behavior: 'allow' });
        return;
      }
      // ─── Factory employee ───
      // Nobody watches an employee's chat. A question for "the user" has no
      // one to answer it, so it is declined with what to do instead; a
      // permission request goes to the run's Director.
      if (s.factory && s.factory.role === 'employee' && factoryPermissionCb) {
        s.pending.set(requestId, { entry, request: req });
        if (isQuestion) {
          emitEntry(s, entry);
          respond(s.id, { requestId, behavior: 'deny', message: 'Nobody is watching this step, so there is no one to answer. Decide yourself, or hand off with escalate and the question.' });
          return;
        }
        entry.escalated = true;
        entry.routedTo = 'manager';
        setState(s, 'needs-input');
        emitEntry(s, entry);
        pendingChanged(s);
        try {
          factoryPermissionCb({
            sessionId: s.id, factory: s.factory, requestId,
            toolName: req.tool_name, displayName: entry.displayName,
            description: entry.description || entry.title || '',
            input: req.input || {},
          });
        } catch (err) {
          respond(s.id, { requestId, behavior: 'deny', message: `Could not reach the Director: ${err.message}` });
        }
        return;
      }
      if (s.collaborator && !isQuestion) {
        entry.escalated = true;
        entry.approvalId = escalateCb?.({
          sessionId: s.id,
          collaborator: s.collaborator,
          requestId,
          toolName: req.tool_name,
          displayName: entry.displayName,
          description: entry.description || entry.title || '',
          input: req.input || {},
        }) || '';
      }

      // Register and flip to needs-input BEFORE emitting: a subscriber may answer
      // re-entrantly inside the emit, and a later setState here would then
      // clobber the 'working' that respond() correctly set.
      s.pending.set(requestId, { entry, request: req });
      setState(s, 'needs-input');
      emitEntry(s, entry);
      pendingChanged(s);
      return;
    }
    // Anything else we cannot render: decline so the CLI is never left parked.
    send(s, {
      type: 'control_response',
      response: { subtype: 'error', request_id: requestId, error: `Unsupported control request: ${req.subtype}` },
    });
  }

  function handleControlResponse(s, msg) {
    const r = msg.response;
    // Anything explicitly waiting on this request answers first, whatever the
    // outcome — a waiter that only hears about success hangs on every failure.
    const waiter = r?.request_id && s.pendingControls?.get(r.request_id);
    if (waiter) {
      s.pendingControls.delete(r.request_id);
      if (r.subtype === 'error') waiter(null, r.error || 'Request failed');
      else waiter(r.response || {}, null);
      return;
    }
    if (r?.subtype === 'error') {
      console.warn(`[claude-ui] (${s.id}) control error: ${r.error}`);
      // A rejected mode change used to fail silently server-side while the
      // dropdown kept showing the new mode — the UI then lied about what was
      // actually in effect. Roll back and say so.
      const pend = s.pendingModeChange;
      if (pend && pend.requestId === r.request_id) {
        s.pendingModeChange = null;
        s.permissionMode = pend.previous;
        emitEntry(s, { id: genId(), kind: 'error', text: 'Could not switch permission mode: ' + r.error });
        s.emitter.emit('event', { type: 'meta', permissionMode: s.permissionMode });
        return;
      }
      if (r.request_id === s.initRequestId) {
        s.initRequestId = null;
        if (s.startupNotice) { patchEntry(s, s.startupNotice, { text: 'Claude failed to start: ' + r.error, kind: 'error' }); s.startupNotice = null; }
        if (s.typedHeld) typedAfterInit(s);
      }
      return;
    }
    if (r?.subtype !== 'success') return;
    if (s.pendingModeChange && s.pendingModeChange.requestId === r.request_id) { s.pendingModeChange = null; return; }
    if (r.request_id !== s.initRequestId) return;

    // The session is up. The CLI stays completely idle until the first user
    // message (system/init, and therefore the session id, only arrive with that
    // first turn), so retire the "starting" line now instead of leaving a
    // placeholder that looks like a stalled operation.
    s.initRequestId = null;
    const resp = r.response || {};
    s.slashCommands = resp.commands || s.slashCommands;
    // Whether this Claude Code has /autocompact (phase 4, 2.4): its initialize answer lists it (2.1.347 does).
    // An answer without a list (an older Claude Code) has no such command either.
    s.canAutocompact = Array.isArray(resp.commands) && resp.commands.some((c) => (typeof c === 'string' ? c : c && c.name) === 'autocompact');
    if (s.typedHeld) setImmediate(() => typedAfterInit(s));
    // A mode asked for before this answer came (its own request is queued behind it, so still pending) stands:
    // the CLI's starting mode must not overwrite it, or the menu shows one mode while the next answer sets another.
    if (resp.current_permission_mode && !s.pendingModeChange) s.permissionMode = resp.current_permission_mode;
    // The account's models, kept for the model menu (capability 'chat-models').
    if (Array.isArray(resp.models)) { try { models.noteInit(resp.models); } catch { /* the last list stands */ } }
    if (s.startupNotice) {
      // Worth stating plainly: --continue/--resume restores Claude's context but
      // does NOT replay the old messages into this log, so the empty cell is
      // expected rather than a sign the resume failed.
      // replayForContinue() shows whatever we stored for this conversation; anything
      // older than that (or from before transcripts were kept) is still in
      // Claude's context even though it isn't rendered here.
      if (s.resuming) patchEntry(s, s.startupNotice, { text: 'Continuing your previous conversation. Claude has the full context; only recent messages are shown here.' });
      else patchEntry(s, s.startupNotice, { kind: 'gone', text: '' });
      s.startupNotice = null;
    }
    s.emitter.emit('event', {
      type: 'init',
      sessionId: s.sessionId,          // still empty until the first turn
      model: s.model,
      slashCommands: s.slashCommands,
      permissionMode: s.permissionMode,
      account: resp.account || null,
    });

    // A conversation picked up again: say where it stood, as Claude Code's
    // terminal does when you come back to one. Not for a fork (the parent's
    // story is not this chat's yet) or a /compact opener (it rewrites it).
    if (s.resuming && !s.forking && !s.pendingFirstMessage && !s.factory) makeRecap(s, 'resumed');
    // Effort, Ultracode, the resolved model and the context, before any turn.
    afterReady(s);

    // Auto-run the queued opener (currently only /compact) now that the CLI is
    // accepting input.
    if (s.pendingFirstMessage) {
      const text = s.pendingFirstMessage;
      s.pendingFirstMessage = null;
      sendMessage(s.id, text);
    }
  }

  // ─── Asking the chat's own Claude Code (side questions, titles) ───

  /**
   * One control request to the chat's CLI, answered or not within `timeoutMs`.
   * Never throws.
   * @returns {Promise<{ok:boolean, response?:object, error?:string}>}
   */
  function control(s, request, timeoutMs = 30_000) {
    if (!s?.proc) return Promise.resolve({ ok: false, error: 'Session is not running' });
    const requestId = 'cr-' + genId();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        s.pendingControls?.delete(requestId);
        resolve({ ok: false, error: 'The session did not answer in time' });
      }, timeoutMs);
      if (!s.pendingControls) s.pendingControls = new Map();
      s.pendingControls.set(requestId, (response, error) => {
        clearTimeout(timer);
        resolve(error ? { ok: false, error: String(error) } : { ok: true, response: response || {} });
      });
      if (!send(s, { type: 'control_request', request_id: requestId, request })) {
        clearTimeout(timer);
        s.pendingControls.delete(requestId);
        resolve({ ok: false, error: 'Failed to write to the session' });
      }
    });
  }

  /**
   * Ask the chat something on the side: Claude Code answers from the
   * conversation so far (its cache, no tools) and nothing is added to the
   * conversation itself. Works while a turn is running.
   * @returns {Promise<{ok:boolean, answer?:string, error?:string}>}
   */
  async function askAside(id, question, { timeoutMs = 60_000 } = {}) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    if (!s.proc) return { ok: false, error: 'Session is not running' };
    const q = String(question ?? '').trim().slice(0, MAX_ASIDE_QUESTION);
    if (!q) return { ok: false, error: 'Question is empty' };
    const r = await control(s, { subtype: 'side_question', question: q }, timeoutMs);
    if (!r.ok) return { ok: false, error: /unknown|unsupported|not supported/i.test(r.error || '') ? 'This version of Claude Code cannot answer side questions.' : r.error };
    const answer = typeof r.response.response === 'string' ? r.response.response.trim() : '';
    if (!answer) return { ok: false, error: 'No answer' };
    return { ok: true, answer: answer.slice(0, MAX_ASIDE_ANSWER) };
  }

  /**
   * Claude Code's own session title (two to five words, a noun phrase) for
   * `description`. null when it has none or cannot. Not persisted: once a
   * session has a saved title, asking with persist hands that one back
   * whatever the description says, so a retitle would never change it.
   * Crundi keeps the chat's title itself.
   */
  async function generateTitle(id, description, { timeoutMs = 30_000 } = {}) {
    const s = sessions.get(id);
    if (!s?.proc) return null;
    const r = await control(s, { subtype: 'generate_session_title', description: String(description || '').slice(0, 4000), persist: false }, timeoutMs);
    const t = r.ok && typeof r.response.title === 'string' ? r.response.title.trim() : '';
    return t || null;
  }

  /** The chat's title now stands for everything said so far. */
  function markTitled(s) { s.titleMark = (s.dropped || 0) + s.messages.length; }

  /**
   * What the person is asking for now, as one text to title: their latest
   * few messages, oldest first. Their own words say what the work is;
   * Claude's replies and a recap say where it is just now, which is the
   * wrong thing to name a chat after. The first message is left out on
   * purpose: it is what the chat was named from, and a title that follows
   * the work has to be free of it. Slash commands and Crundi's own posts
   * are left out too.
   */
  function personText(id, { latest = 3, max = 2000, all: whole = false } = {}) {
    const s = sessions.get(id);
    if (!s) return '';
    // Only what was said since the chat got the name it has: what came
    // before is what that name was made from (or, in a continued chat, the
    // conversation it was opened on), and counting it pulled the new title
    // back to the old work. `all`: everything kept of the chat, for a title
    // the person asked Claude for (the name it has was theirs, not made from
    // anything said).
    const from = whole ? 0 : Math.max(0, (s.titleMark || 0) - (s.dropped || 0));
    const all = s.messages.slice(from)
      .filter((e) => e.kind === 'user' && e.by !== 'system' && typeof e.text === 'string' && e.text.trim() && !e.text.trim().startsWith('/'))
      .map((e) => e.text.trim());
    // "Go", "Yes", "Tell me about 1": answers, not requests. They say
    // nothing about the job, so the latest messages with some substance are
    // taken; only when there are none do the short ones stand in.
    const meant = all.filter((t) => t.length >= 20);
    const said = (meant.length ? meant : all).slice(-latest);
    if (!said.length) return '';
    const each = Math.max(200, Math.floor(max / said.length));
    return said.map((t) => t.length > each ? t.slice(0, each) + '…' : t).join('\n\n').slice(0, max);
  }

  /**
   * Is what the person is working on now a different job from the one the
   * chat's title names? Asked of the chat's own Claude Code on the side, so
   * it judges from the conversation; nothing is added to it. It is shown the
   * title made from the latest requests, and judges those, not the whole
   * conversation: a long chat that has moved on would otherwise always be
   * "mainly" what it started as. The next step of the same work, a newer
   * version number, a fix or a detail of it is the same job. Anything but a
   * clear DIFFERENT (no answer, an older Claude Code) keeps the title.
   */
  async function isDifferentJob(id, title, proposed = '') {
    const r = await askAside(id, 'This chat is titled "' + String(title || '').slice(0, 80) + '". '
      + 'Going by the person\'s most recent requests (their last few messages), is what they are working on now a different job from the one that title names?'
      + (proposed ? ' A title for the recent work would be "' + String(proposed).slice(0, 80) + '".' : '')
      + ' The next step of the same work, a newer version number, a fix to it or a detail of it is the SAME job; a different feature, problem, project or topic is DIFFERENT. Answer with exactly one word: SAME or DIFFERENT.', { timeoutMs: 45_000 });
    return { different: !!(r.ok && /^\W*different\b/i.test(r.answer)), answer: r.ok ? String(r.answer).slice(0, 40) : 'no answer (' + (r.error || '') + ')' };
  }

  // ─── Recap: where the chat stands, for someone coming back to it ───

  function clearRecap(s) {
    if (s.recapTimer) { clearTimeout(s.recapTimer); s.recapTimer = null; }
    if (!s.recap) return;
    s.recap = null;
    s.emitter.emit('event', { type: 'recap', recap: null });
  }

  /** The person closed the recap. */
  function dismissRecap(id) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: 'No such session' };
    clearRecap(s);
    return { ok: true };
  }

  /**
   * After a turn: if the chat is still idle RECAP_IDLE_MS later, make a
   * recap. Once per turn; a new message cancels it (clearRecap). Factory
   * chats report to their run instead, and scheduled jobs to their runner.
   */
  function scheduleIdleRecap(s) {
    if (s.recapTimer) clearTimeout(s.recapTimer);
    s.recapTimer = null;
    if (s.factory || s.background || !s.proc) return;
    const turn = s.turns;
    s.recapTimer = setTimeout(() => {
      s.recapTimer = null;
      if (s.state === 'idle' && s.turns === turn && s.recapTurn !== turn) makeRecap(s, 'idle');
      else console.log(`[claude-ui] (${s.id}) no idle recap: state ${s.state}, turn ${s.turns} (was ${turn})`);
    }, RECAP_IDLE_MS);
    if (typeof s.recapTimer.unref === 'function') s.recapTimer.unref();
  }

  /** Ask the chat for a recap and show it. `why`: 'idle' or 'resumed'. */
  async function makeRecap(s, why) {
    const turn = s.turns;
    s.recapTurn = turn;
    const r = await control(s, { subtype: 'side_question', question: RECAP_PROMPT }, 60_000);
    // Gone, or the person spoke while it was being written: it is stale.
    if (!sessions.has(s.id) || !s.proc || s.turns !== turn || s.state !== 'idle') return;
    const text = r.ok && typeof r.response.response === 'string' ? r.response.response.trim().replace(/\s+/g, ' ') : '';
    // Nothing to say (a resumed chat with no history answers so).
    if (!text || r.response.synthetic) return;
    s.recap = { text: text.slice(0, MAX_RECAP), at: Date.now(), why };
    console.log(`[claude-ui] (${s.id}) recap (${why})`);
    s.emitter.emit('event', { type: 'recap', recap: s.recap });
    if (recapCb) { try { recapCb(s.id, s.recap); } catch { /* the listener's problem */ } }
  }

  // ─── Tool-use summaries ───

  /**
   * A one-line label for a batch of tool calls ("Read a.txt twice, listed
   * files"), from Claude Code (CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES). Put on
   * each tool entry it covers as `group` (the first one's id) and
   * `groupSummary`, so a client can fold the batch into one row. An older
   * client ignores both fields and shows the rows as before.
   */
  function handleToolUseSummary(s, msg) {
    const text = typeof msg.summary === 'string' ? msg.summary.trim().slice(0, MAX_LABEL) : '';
    const ids = Array.isArray(msg.preceding_tool_use_ids) ? msg.preceding_tool_use_ids : [];
    if (!text || !ids.length) return;
    const want = new Set(ids);
    const covered = [];
    for (let i = s.messages.length - 1; i >= 0 && covered.length < want.size; i--) {
      const e = s.messages[i];
      if (e.kind === 'tool' && want.has(e.toolUseId)) covered.unshift(e);
    }
    if (!covered.length) return;
    const group = covered[0].id;
    for (const e of covered) patchEntry(s, e, { group, groupSummary: text });
  }

  // ─── Outbound actions ───

  /**
   * Send a user turn.
   * opts.synthetic: the text is relayed, not typed by the person (a factory
   * manager's steering, Cru, a webhook, Crundi posting an answer). It goes
   * out marked isSynthetic: true, so Claude Code 2.1.332 and later do not
   * take a message that arrives mid-turn as the person's own word. The
   * person's own typing is never marked. An older Claude Code ignores the
   * field.
   */
  function sendMessage(id, text, opts = {}) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    if (!s.proc) return { ok: false, error: 'Session is not running' };
    const body = String(text ?? '');
    if (!body.trim()) return { ok: false, error: 'Message is empty' };
    if (s.collaborator && usageCb) {
      let v = null;
      try { v = usageCb(s.collaborator, 0, s.id); } catch { v = null; }
      if (v && v.over) {
        return { ok: false, error: `Token limit reached (${fmtTokens(v.used)} of ${fmtTokens(v.limit)}). Ask the owner to raise it.` };
      }
      // Raised since it tripped: the next crossing should stop it again.
      s.limitStopped = false;
    }
    if (/^\/login\s*$/i.test(body.trim()) && canSignin(s)) {
      openSignin(s);
      settleState(s);
      return { ok: true, injected: false, uuid: randomUUID(), command: 'login' };
    }
    // The code pasted into the message box instead of the card: it goes to the sign-in, never to Claude.
    if (s.signin && s.pending.has(s.signin.requestId) && /^[\w-]{8,}#[\w-]{8,}$/.test(body.trim())) {
      answerSignin(s, { behavior: 'allow', updatedInput: { answers: { code: body } } });
      settleState(s);
      return { ok: true, injected: false, uuid: randomUUID(), command: 'login' };
    }
    const ac = /^\/autocompact(?:\s+(\S+))?\s*$/i.exec(body.trim());
    if (ac) {
      const r = typedAutocompact(s, ac[1]);
      if (r) return r;
    }
    noteGoalCommand(s, body);
    // Any message going out retires the suggestion, sent from it or not.
    clearSuggestion(s);
    // and the recap: the person is back and has moved on.
    clearRecap(s);
    // Who is speaking, in a collaborator's chat. The owner's message lifts the
    // permission prompts (see ownerTurn); ANY collaborator input restores them
    // at once — set here, at send time, so even a message still queued behind
    // the running turn switches approvals back to the owner immediately. A send
    // that does not say who (a scheduled message) counts as the collaborator.
    // Crundi itself (the output of a command the owner ran) is labelled as such
    // and changes nobody's turn.
    const by = opts.by === 'system' ? 'system'
      : s.collaborator ? (opts.by === 'owner' ? 'owner' : 'collaborator') : '';
    if (s.collaborator && by !== 'system') s.lastSender = by;
    // Sent into a turn already in progress: the CLI holds it until it reaches
    // a pause, so it has NOT been received yet. Writing it into the transcript
    // now would put it in the wrong place — above the tool results Claude was
    // still working through when it was written — and would tell the user it
    // had landed while it had not. It goes in when the CLI says it took it.
    const injected = s.state !== 'idle';
    // Our own uuid on the way in. Without one the CLI emits no lifecycle events
    // at all for the message ("commands enqueued without a uuid emit no
    // lifecycle events"), which is why hand-over used to look irreversible:
    // there was nothing to name when asking for it back.
    const uuid = randomUUID();
    // The CLI reads a message whose first word starts with "/" as a slash
    // command, and holds commands until the turn ends — so a message that
    // began with a file path (an attachment) sat in the queue while anything
    // sent after it was read first. A zero-width space in front keeps it plain
    // text (ordinary spaces are trimmed off). Only a first word with a second
    // "/" in it, i.e. a path: /compact, /goal …, /plugin:cmd stay commands.
    // Tested on the trimmed text, as the CLI sees it: a message opening with a
    // blank line and then a path is held the same way. Later lines never count.
    const wire = /^\/[^\s/]*\/\S*/.test(body.replace(/^\s+/, '')) ? '\u200b' + body : body;
    if (injected) s.pendingInjections.push({ text: body, at: Date.now(), uuid, state: 'sent', ...(by ? { by } : {}) });
    else emitEntry(s, { id: genId(), kind: 'user', text: body, ...(by ? { by } : {}) });
    const ok = send(s, {
      type: 'user',
      session_id: s.sessionId || '',
      parent_tool_use_id: null,
      uuid,
      ...(opts.synthetic ? { isSynthetic: true } : {}),
      message: { role: 'user', content: [{ type: 'text', text: wire }] },
    });
    if (!ok) return { ok: false, error: 'Failed to write to the session' };
    // When anyone last sent into this chat: a turn that starts with nothing
    // sent just before it woke by itself (a background command finishing).
    s.lastSendAt = Date.now();
    setState(s, 'working');
    // Say which way it went. The browser decides to show its "Sending" drawer
    // from its own idea of the state, and that can be a moment out of date:
    // sent just as a turn ended, the message goes straight into the transcript
    // here and no 'injected' event will ever come to clear the drawer.
    return { ok: true, injected, uuid };
  }

  /**
   * Answer a pending permission prompt or question.
   *
   * @param {string} id        session id
   * @param {object} answer
   * @param {string} answer.requestId
   * @param {'allow'|'deny'} answer.behavior
   * @param {object} [answer.updatedInput]  edited tool input, or AskUserQuestion answers
   * @param {boolean} [answer.always]       also apply the CLI's permission suggestions
   * @param {string} [answer.message]       denial reason shown to Claude
   * @param {string} [answer.by]            'cru' when Cru (the voice assistant) answered it: the card says so
   */
  /**
   * The permission requests a chat is waiting on, for somewhere that can only
   * offer yes or no (a notification on a phone). Each is what Claude wants to
   * do, in a line: the tool, and the command, file or address it is for.
   *
   * Questions and plans are left out on purpose. They are answered with
   * words or a choice, and "allow" is not an answer to either.
   */
  function pendingFor(id) {
    const s = sessions.get(id);
    if (!s) return [];
    const out = [];
    for (const [requestId, p] of s.pending) {
      const req = p && p.request;
      const tool = String((req && req.tool_name) || '');
      if (!tool || tool === 'AskUserQuestion' || tool === 'ExitPlanMode') continue;
      const input = req.input || {};
      const detail = typeof input.command === 'string' ? input.command
        : typeof input.file_path === 'string' ? input.file_path
          : typeof input.url === 'string' ? input.url
            : typeof input.host === 'string' ? input.host
              : JSON.stringify(input);
      out.push({ requestId: String(requestId), tool, summary: String(detail).slice(0, 300) });
    }
    return out;
  }

  function respond(id, { requestId, behavior, updatedInput, always, message, by } = {}) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    const pending = s.pending.get(requestId);
    if (!pending) return { ok: false, error: 'That request is no longer pending' };
    const { entry, request } = pending;
    if (entry.signin) return answerSignin(s, { behavior, updatedInput });

    let response;
    if (behavior === 'deny') {
      response = { behavior: 'deny', message: message || 'The user declined this action.' };
    } else {
      response = {
        behavior: 'allow',
        updatedInput: updatedInput && typeof updatedInput === 'object' ? updatedInput : (request.input || {}),
        toolUseID: request.tool_use_id,
      };
      // "Always allow" replays the CLI's own suggestions verbatim, which is how
      // it wants the rule written (allow-rule, mode switch, or added directory).
      if (always && Array.isArray(request.permission_suggestions) && request.permission_suggestions.length) {
        // 'session' keeps the rule in this CLI process only. A collaborator's
        // chat is ALWAYS session-scoped: --restricted ignores their settings
        // files, and a rule written into the worktree would be a file they
        // could commit.
        const sessionOnly = always === 'session' || !!s.collaborator;
        response.updatedPermissions = sessionOnly
          ? request.permission_suggestions.map(p => ({ ...p, destination: 'session' }))
          : request.permission_suggestions;
      }
      // Nothing the CLI could write as a rule: remember this exact request so
      // the same thing is allowed without asking for the rest of the chat.
      if (always === 'session' && !(Array.isArray(request.permission_suggestions) && request.permission_suggestions.length)) {
        if (!s.sessionAllowed) s.sessionAllowed = new Set();
        s.sessionAllowed.add(`${request.tool_name}:${JSON.stringify(request.input || {})}`);
      }
    }

    const ok = send(s, { type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
    if (!ok) return { ok: false, error: 'Failed to write to the session' };

    s.pending.delete(requestId);
    pendingChanged(s);
    patchEntry(s, entry, {
      status: behavior === 'deny' ? 'denied' : 'allowed',
      answeredInput: response.updatedInput || null,
      always: !!always,
      ...(by === 'cru' ? { answeredBy: 'cru' } : {}),
    });
    // Approving ExitPlanMode is what turns a proposal into the plan being
    // worked through; denying it sends Claude back to revise.
    if (entry.toolName === 'ExitPlanMode' && s.plan) {
      setPlan(s, { ...s.plan, status: behavior === 'deny' ? 'rejected' : 'executing' });
    }
    if (!s.pending.size) setState(s, 'working');
    return { ok: true };
  }

  /**
   * Answer a question whose original request no longer exists.
   *
   * A restart orphans an in-flight AskUserQuestion: the control request
   * belonged to a process that has exited, so no control_response can ever
   * satisfy it. But the ANSWER is not lost work — Claude has the whole
   * transcript on resume, so telling it the choice as an ordinary message
   * carries exactly the same information, and it simply carries on.
   *
   * The card is marked here rather than only in the browser. Doing it client
   * side would leave the next reload — or the next restart — offering the same
   * question again as if it had never been answered, which is the bug this is
   * fixing, one level down.
   */
  function answerClosed(id, { entryId, answers = {}, text = '' } = {}) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    const entry = s.messages.find(m => m.id === entryId);
    if (!entry) return { ok: false, error: 'That question is no longer in this conversation' };
    if (entry.kind !== 'question' && entry.kind !== 'permission') {
      return { ok: false, error: 'That entry is not a question' };
    }
    if (entry.status === 'pending') {
      // Still live: it must go back as a real control response, or the CLI
      // stays blocked waiting for one.
      return { ok: false, error: 'That question is still live — answer it normally.' };
    }
    patchEntry(s, entry, {
      status: 'answered-late',
      answeredInput: { ...(entry.input || {}), answers },
    });
    if (text && text.trim()) {
      const sent = sendMessage(id, text);
      if (!sent.ok) return sent;
    }
    return { ok: true };
  }

  /** Stop the current turn without killing the session. */
  /**
   * Take back a message that has been handed over but not yet read.
   *
   * Race-safe by the CLI's own definition: cancelled=false means it was not in
   * the queue any more (already dequeued for execution, or never enqueued), so
   * there is no window where this could silently drop a message Claude was
   * about to read. That boolean is passed straight through, because "too late"
   * and "recalled" have to look different in the UI.
   */
  function cancelMessage(id, uuid) {
    const s = sessions.get(id);
    if (!s?.proc) return Promise.resolve({ ok: false, error: `No session "${id}"` });
    if (!uuid) return Promise.resolve({ ok: false, error: 'No message id' });
    const p = (s.pendingInjections || []).find(x => x.uuid === uuid);
    if (!p) return Promise.resolve({ ok: false, error: 'That message is no longer pending' });
    const requestId = 'cx-' + genId();
    return new Promise((resolve) => {
      // Never leave the caller hanging on a CLI that does not answer.
      const timer = setTimeout(() => {
        s.pendingControls?.delete(requestId);
        resolve({ ok: false, error: 'The session did not answer in time' });
      }, 10_000);
      if (!s.pendingControls) s.pendingControls = new Map();
      s.pendingControls.set(requestId, (response, error) => {
        clearTimeout(timer);
        if (error) return resolve({ ok: false, error });
        const cancelled = !!(response && response.cancelled);
        if (cancelled) {
          const i = s.pendingInjections.indexOf(p);
          if (i >= 0) s.pendingInjections.splice(i, 1);
        }
        resolve({ ok: true, cancelled });
      });
      const sent = send(s, {
        type: 'control_request',
        request_id: requestId,
        request: { subtype: 'cancel_async_message', message_uuid: uuid },
      });
      if (!sent) {
        clearTimeout(timer);
        s.pendingControls.delete(requestId);
        resolve({ ok: false, error: 'Failed to write to the session' });
      }
    });
  }

  function interrupt(id) {
    const s = sessions.get(id);
    if (!s?.proc) return { ok: false, error: `No session "${id}"` };
    send(s, { type: 'control_request', request_id: 'int-' + genId(), request: { subtype: 'interrupt' } });
    setState(s, 'idle');
    return { ok: true };
  }

  /**
   * Switch permission mode mid-session. `by`: 'owner' or 'collaborator', who
   * asked (the route says): only the owner can put a collaborator's chat into
   * Bypass checks (O7).
   */
  function setPermissionMode(id, mode, { by = 'owner' } = {}) {
    const s = sessions.get(id);
    if (!s?.proc) return { ok: false, error: `No session "${id}"` };
    // Claude Code 2.1.347 calls the first mode "manual"; the wire keeps "default".
    if (mode === 'manual') mode = 'default';
    // Verified at runtime: acceptEdits / plan / dontAsk / auto all switch fine,
    // INCLUDING out of and back into bypassPermissions. Only switching INTO
    // bypass is gated: to chats launched with the allow flag (every chat since
    // 'chat-launch-bypass', unless Claude Code refuses it), and in a
    // collaborator's chat to the owner.
    const valid = ['default', 'acceptEdits', 'plan', 'dontAsk', 'auto'];
    if (mode === 'bypassPermissions' && s.collaborator && by !== 'owner') {
      return { ok: false, status: 403, error: 'Only the owner can turn this on' };
    }
    if (mode === 'bypassPermissions' && !bypassOf(s).ok) {
      return { ok: false, error: bypassOf(s).why };
    }
    if (!valid.includes(mode) && mode !== 'bypassPermissions') return { ok: false, error: `Invalid permission mode "${mode}"` };
    const reqId = 'pm-' + genId();
    s.pendingModeChange = { requestId: reqId, mode, previous: s.permissionMode };
    send(s, { type: 'control_request', request_id: reqId, request: { subtype: 'set_permission_mode', mode } });
    s.permissionMode = mode;
    s.emitter.emit('event', { type: 'meta', permissionMode: mode });
    return { ok: true, permissionMode: mode };
  }

  /** Switch model mid-session. */
  function setModel(id, model) {
    const s = sessions.get(id);
    if (!s?.proc) return { ok: false, error: `No session "${id}"` };
    send(s, { type: 'control_request', request_id: 'mdl-' + genId(), request: { subtype: 'set_model', model: model || undefined } });
    s.model = model || '';
    s.emitter.emit('event', { type: 'meta', model: s.model });
    // Another model: its own effort levels, Ultracode and window.
    afterReady(s);
    return { ok: true, model: s.model, ...(busy(s) ? { nextTurn: true } : {}) };
  }

  // ─── Lifecycle / bookkeeping (mirrors claude-terminals.js) ───

  function close(id) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    if (s.proc) {
      try { s.proc.stdin.end(); } catch { /* ignore */ }
      try { s.proc.kill(); } catch { /* ignore */ }
    }
    closeSignin(s, 'Not signed in to Claude.');
    // A collaborator chat's own tool config holds their scoped key.
    if (s.collabMcpFile) { try { unlinkSync(s.collabMcpFile); } catch { /* already gone */ } }
    if (s.recapTimer) { clearTimeout(s.recapTimer); s.recapTimer = null; }
    if (s.waitExpiry) { clearTimeout(s.waitExpiry); s.waitExpiry = null; }
    s.emitter.removeAllListeners();
    // Closed in the middle of a turn: it is written down as it ends, not as still running.
    settleWork(s);
    // FLUSH, don't cancel. Writes are debounced by 1.5s, so cancelling here
    // threw away everything said in the last moment before the cell was
    // closed — and on a short exchange that is the entire conversation, which
    // is precisely what the stored transcript exists to keep.
    persistNow(s);
    if (s.agentTimers) { for (const t of s.agentTimers.values()) clearTimeout(t); s.agentTimers.clear(); }
    releaseSession('chat:' + id);
    sessions.delete(id);
    chatEnded(id, 'close');
    console.log(`[claude-ui] Closed "${s.alias}" (${id})`);
    return { ok: true };
  }

  /**
   * End a chat's Claude Code and keep the chat: it reads as exited, its
   * transcript stays where it is. A stopped or discarded factory run's
   * Director (UAT D-c): its team stops, its chat is still there to read.
   */
  function endProcess(id) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    if (!s.proc) return { ok: true, already: true };
    try { s.proc.stdin.end(); } catch { /* ignore */ }
    try { s.proc.kill(); } catch { /* ignore */ }
    return { ok: true };
  }

  function closeProject(alias) {
    const key = String(alias || '').toLowerCase();
    let closed = 0;
    for (const s of entriesForAlias(key)) { close(s.id); closed++; }
    return { ok: true, closed };
  }

  function closeAll() {
    for (const id of [...sessions.keys()]) close(id);
  }

  /**
   * `auto` is Claude naming its own chat (rename_chat). A title the person
   * typed is theirs: once they have renamed a chat, an automatic rename is
   * refused rather than quietly replacing what they chose.
   */
  function rename(id, title, { auto = false, long = '' } = {}) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    // Held: typed by the person, or restored from a save that did not say
    // who typed it (chat-title.js). Refused in words Claude can act on.
    if (auto && titleHeld(s.titleBy)) return { ok: false, error: heldTitleError('chat'), keptTitle: s.title };
    s.title = (title && String(title).trim()) || 'Chat';
    markTitled(s);
    // The long form belongs to the title it was given with. A title the
    // person typed has no long form: what they typed is shown everywhere.
    s.longTitle = auto ? String(long || '') : '';
    s.titleBy = auto ? TITLE_BY_AUTO : TITLE_BY_PERSON;
    s.titleWanted = false;
    if (auto) titleHolds.drop(id); else titleHolds.set(id, s.title);
    schedulePersist(s);
    titleChanged(id);
    return { ok: true, title: s.title, titleBy: s.titleBy, ...(s.longTitle ? { long: s.longTitle } : {}) };
  }

  // Told when a chat's title, or who named it, changes (a rename by anyone,
  // "Let Claude name it"): webapp.js writes the pane records down at once, so
  // the change survives a server that is killed before its next tick.
  let titleCb = null;
  function titleChanged(id) {
    const s = sessions.get(id);
    noteSession(s);
    // On the chat's own stream too (capability 'chat-rename-meta'): a page
    // showing only this chat (the compact page) follows a rename made elsewhere.
    if (s && s.emitter) s.emitter.emit('event', { type: 'meta', title: s.title, titleBy: s.titleBy || '', ...(s.longTitle ? { long: s.longTitle } : {}) });
    if (titleCb) { try { titleCb(id); } catch { /* the listener's problem */ } }
  }

  /**
   * "Let Claude name it": the person gives the title back. The hold is
   * cleared, and Claude names the chat again: at once when the chat is
   * running and the person has said something to name it from (`when: 'now'`,
   * with the new title), otherwise when its next turn ends (`'next-turn'`:
   * titleWanted tells the title watcher not to keep the old name for being
   * "the same job"). Until then the title stays as it reads.
   */
  async function letClaudeName(id) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    // A collaborator's chat is never named automatically (the namer and the
    // title watcher leave those alone): promising "at its next turn" would
    // not be true, so the title stays whoever's it is.
    if (s.collaborator) return { ok: false, error: 'A collaborator\'s chat is not named by Claude. Rename it instead.' };
    s.titleBy = TITLE_BY_AUTO;
    s.titleWanted = true;
    titleHolds.drop(id);
    schedulePersist(s);
    titleChanged(id);
    const said = personText(id, { all: true });
    if (s.proc && said) {
      let t = null;
      try { t = await generateTitle(id, said, { timeoutMs: 20_000 }); } catch { t = null; }
      const named = t ? titlesFromChat(t) : null;
      // The person may have typed a title, or closed the chat, while it was thinking.
      if (named && sessions.get(id) === s && s.titleWanted && !titleHeld(s.titleBy)) {
        const r = rename(id, named.title, { auto: true, long: named.long });
        if (r.ok) return { ok: true, when: 'now', title: s.title, titleBy: s.titleBy, ...(s.longTitle ? { long: s.longTitle } : {}) };
      }
    }
    return { ok: true, when: 'next-turn', title: s.title, titleBy: s.titleBy };
  }

  function setOrder(alias, ids) {
    const key = String(alias || '').toLowerCase();
    if (!Array.isArray(ids)) return { ok: false, error: 'ids must be an array' };
    let n = 0;
    for (const id of ids) {
      const s = sessions.get(id);
      if (s && s.alias === key) s.order = n++;
    }
    for (const s of entriesForAlias(key)) if (!ids.includes(s.id)) s.order = n++;
    return { ok: true };
  }

  /** Full conversation for a session (used when a client subscribes). */
  function history(id) {
    const s = sessions.get(id);
    return s ? snapshot(s) : null;
  }

  /**
   * What the pane manager needs to park a chat and bring it back: how it was
   * launched, which conversation it holds, and whether anything is still going
   * on in it. busyTasks counts background tasks still running that the user has
   * not dismissed — a dismissed one is the user saying it no longer matters,
   * and some never report that they ended.
   */
  function meta(id) {
    const s = sessions.get(id);
    if (!s) return null;
    let busyTasks = 0;
    for (const a of s.agents.values()) if (a.status === 'running' && !a.dismissed) busyTasks++;
    return {
      id: s.id, alias: s.alias, title: s.title, order: s.order,
      sessionId: s.sessionId || '', model: s.model || '', effort: s.effort || '',
      permissionMode: s.permissionMode, skipPermissions: !!s.skipPermissions,
      background: !!s.background, collaborator: !!s.collaborator, cwd: s.cwd || '', longTitle: s.longTitle || '',
      // Who gave the title; held: no automatic path may change it; wanted: the person asked Claude to name it and it has not yet.
      titleBy: s.titleBy || '', titleByUser: s.titleBy === TITLE_BY_PERSON, titleHeld: titleHeld(s.titleBy), titleWanted: !!s.titleWanted,
      factory: s.factory || null, where: s.where || '', pc: whereOf(s),
      running: !!s.proc, state: s.state, busyTasks,
      pendingInjections: (s.pendingInjections || []).length,
      lastSendAt: s.lastSendAt || 0,
      ...chatInfo(s),
    };
  }

  /** The fields of 2.2 to 2.4, the same in meta(), snapshot() and list(). */
  function chatInfo(s) {
    return {
      bypass: bypassOf(s),
      modelId: s.modelId || '', effort: s.effort || '', perTurnEffort: s.perTurnEffort,
      ultracode: !!s.ultracode, ultracodeAvailable: !!s.ultracodeAvailable,
      autocompact: s.autocompact === undefined ? '' : s.autocompact,
      context: s.context || null,
      workingSince: s.state === 'working' ? (s.workingSince || 0) : 0,
      waitingOn: waitingOnOf(s),
      ...iconField(s.id),
    };
  }

  /**
   * This project's scheduled messages changed (added, cancelled, sent or dropped): every live chat of it is
   * told, `mine` when one of its own changed, so its composer refreshes its rows on the event (capability
   * 'chat-schedule-events'). Nothing is kept: the rows are asked for again.
   */
  function emitSchedule({ projects = [], chats = [] } = {}) {
    const ps = new Set(projects.map((p) => String(p || '').toLowerCase()));
    const cs = new Set(chats.map(String));
    for (const s of sessions.values()) {
      if (!s.proc || !(ps.has(String(s.alias || '').toLowerCase()) || cs.has(s.id))) continue;
      s.emitter.emit('event', { type: 'schedule', mine: cs.has(s.id) });
    }
  }

  /**
   * A homepool request of this chat, as a card in it (capability
   * 'homepool-in-chat', docs/build/redesign-3.md 2.6): a new request adds the
   * entry, a decision patches it (status, decided). Kept with the chat's
   * messages, so a reload shows it and waitingOn sees it.
   * @param {object} entry  { requestId, req, networks, status, decided? }
   */
  function emitHomepool(id, entry) {
    const s = sessions.get(id);
    if (!s || !entry || !entry.requestId) return { ok: false, error: `No session "${id}"` };
    const had = s.messages.find((m) => m.kind === 'homepool' && m.requestId === entry.requestId);
    if (had) {
      const patch = {};
      for (const k of ['status', 'decided', 'req', 'networks']) if (entry[k] !== undefined && JSON.stringify(entry[k]) !== JSON.stringify(had[k])) patch[k] = entry[k];
      if (Object.keys(patch).length) patchEntry(s, had, patch);
    } else {
      emitEntry(s, { id: genId(), kind: 'homepool', requestId: String(entry.requestId), req: entry.req || {}, networks: entry.networks || [], status: entry.status || 'pending', ...(entry.decided ? { decided: entry.decided } : {}) });
    }
    noteWaiting(s);
    return { ok: true };
  }

  /**
   * POST /api/ui-sessions/<id>/icon (capability 'chat-icons'): the person's
   * choice, or '' to clear it. Never set by anything automatic.
   */
  function setIcon(id, raw) {
    const s = sessions.get(id);
    if (!s) return { ok: false, status: 404, error: `No session "${id}"` };
    const c = cleanChatIcon(raw);
    if (!c.ok) return { ok: false, status: 400, error: c.error };
    icons.set(id, c.icon);
    s.emitter.emit('event', { type: 'meta', icon: c.icon });
    return { ok: true, icon: c.icon };
  }

  /** The full client-facing view of a session. */
  function snapshot(s) {
    return {
      id: s.id, project: s.alias, title: s.title, kind: 'ui',
      factory: s.factory || null, where: s.where || '', pc: whereOf(s),
      status: s.proc ? 'running' : 'exited',
      // How its Claude ended, for the transcript's "has ended (code 1)" line (capability 'chat-exit-code').
      ...(s.proc ? {} : { exitCode: typeof s.exitCode === 'number' ? s.exitCode : null }),
      state: s.state, sessionId: s.sessionId, model: s.model,
      permissionMode: s.permissionMode, skipPermissions: !!s.skipPermissions,
      slashCommands: s.slashCommands,
      totalCostUsd: s.totalCostUsd, cwd: s.cwd,
      messages: s.messages,
      agents: [...s.agents.values()],
      goal: goalSnapshot(s),
      plan: planSnapshot(s),
      suggestion: s.suggestion || null,
      recap: s.recap || null,
      // So a client that reloads mid-turn puts the drawer back rather than
      // losing sight of a message that has not landed yet.
      pendingInjections: (s.pendingInjections || []).map(p => ({ text: p.text, uuid: p.uuid, state: p.state || 'sent' })),
      ...chatInfo(s),
    };
  }

  /**
   * The final assistant message of the turn that just finished, for the
   * Telegram ping — "Claude finished" says nothing you could act on, whereas
   * what it actually concluded usually does.
   *
   * Scoped to the CURRENT turn by walking back only as far as the last user
   * entry. A turn that ended without saying anything (interrupted, or pure tool
   * work) must report nothing rather than re-sending text from an earlier turn,
   * which would read as a fresh answer to the message you just sent.
   */
  function lastTurnOutput(id) {
    const s = sessions.get(id);
    if (!s) return '';
    for (let i = s.messages.length - 1; i >= 0; i--) {
      const m = s.messages[i];
      if (m.kind === 'user') return '';   // turn boundary — nothing was said
      if (m.kind === 'assistant-text') {
        const t = String(m.text || '').trim();
        if (t) return t;
      }
    }
    return '';
  }

  /** Why the chat's last turn failed ('' when it did not): the reason Claude Code gave with is_error. */
  function lastTurnFailed(id) {
    const s = sessions.get(id);
    return (s && s.lastTurnFailed) || '';
  }

  /** Whether the chat's last turn was stopped by the account's usage limit (not a failure of the work). */
  function lastTurnLimited(id) {
    const s = sessions.get(id);
    return !!(s && s.lastTurnLimited);
  }

  /** Mark a session as an unattended job, or hand it back as an ordinary chat. */
  function setBackground(id, on) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: `No session "${id}"` };
    s.background = !!on;
    return { ok: true };
  }

  /**
   * Close every running collaborator chat whose access no longer holds.
   *
   * Expiry and revocation stop a collaborator's REQUESTS at once, but a chat
   * they already had open is a process no request touches, and it kept
   * running — one was found open three hours after its access expired.
   * `stillAllowed(collaborator)` decides. If it throws, the chat is closed:
   * unsure is not a reason to leave access running.
   */
  function closeCollaboratorSessions(stillAllowed) {
    const closed = [];
    for (const s of [...sessions.values()]) {
      if (!s.collaborator || !s.proc) continue;
      let allowed = false;
      try { allowed = !!stillAllowed(s.collaborator); } catch { allowed = false; }
      if (allowed) continue;
      close(s.id);
      closed.push(s.id);
    }
    return closed;
  }

  const has = (id) => sessions.has(id);
  /**
   * The speak tool: Claude says [text] aloud to whoever is listening to this
   * chat in voice mode. An event only (not part of the conversation), so a
   * screen not in voice mode, or one opened later, never plays it.
   */
  function voiceSay(id, text) {
    const s = sessions.get(id);
    if (!s) return { ok: false, error: 'No such chat' };
    const t = String(text || '').trim().slice(0, 2000);
    if (!t) return { ok: false, error: 'Nothing to say' };
    s.emitter.emit('event', { type: 'voice-say', id: genId(), text: t, at: Date.now() });
    return { ok: true };
  }
  const on = (id, handler) => { const s = sessions.get(id); if (s) s.emitter.on('event', handler); };
  const off = (id, handler) => { const s = sessions.get(id); if (s) s.emitter.off('event', handler); };

  /**
   * Mark agent bubbles dismissed, for good.
   *
   * Server-side because dismissing one is a fact about the CONVERSATION, not
   * about the browser that happened to be looking at it. This lived in
   * localStorage, which is scoped to an origin and a device - so the same
   * conversation opened on a phone, in another browser, or (as happened here)
   * moved to a different hostname, brought every dismissed bubble back.
   *
   * The flag rides along in the persisted agent record and the replay payload,
   * so nothing else has to know about it.
   */
  function dismissAgents(sessionId, toolUseIds) {
    const s = sessions.get(sessionId);
    if (!s) return { ok: false, error: 'No such session' };
    // "All" is "Dismiss finished": a running agent stays on show.
    const ids = toolUseIds === 'all'
      ? [...s.agents.entries()].filter(([, a]) => a && a.status !== 'running').map(([id]) => id)
      : (Array.isArray(toolUseIds) ? toolUseIds : []);
    let n = 0;
    for (const id of ids) {
      const a = s.agents.get(id);
      cancelAutoDismiss(s, id);
      if (!a || a.dismissed) continue;
      a.dismissed = true; n++;
      // Every open view (this phone, other tabs, the PC) takes it away now,
      // not on its next reload.
      s.emitter.emit('event', { type: 'agent', agent: agentMeta(a) });
    }
    if (n) persistNow(s);   // survive a restart, not just this process
    return { ok: true, dismissed: n };
  }

  /** Register a callback fired whenever any session's agent state changes. */
  function onAnyStateChange(cb) {
    stateChangeCb = cb;
    for (const s of sessions.values()) s.onStateChange = cb;
  }

  return {
    voiceSay,
    list, create, close, endProcess, closeProject, closeAll, rename, letClaudeName, setOrder, clearHistory,
    /** A chat's title or who named it changed: cb(id). */
    onTitle(cb) { titleCb = typeof cb === 'function' ? cb : null; },
    sendMessage, cancelMessage, respond, pendingFor, answerClosed, interrupt, setPermissionMode, setModel,
    setEffort, setUltracode, setAutocompact, onAutocompact, modelsList, onWaitingChange, setIcon, emitHomepool, emitSchedule,
    history, has, on, off, onAnyStateChange, onEscalation, onFactoryPermission, setFactoryWaits, factoryWaitsChanged, setSecretWaits, secretWaitsChanged, addCard, patchCard, setFirstChatHandler, onSessionGone, onChatEnded, onSuggestion, setBackground, closeCollaboratorSessions, lastTurnOutput, dismissAgents, dismissSuggestion, meta,
    askAside, generateTitle, dismissRecap, onRecap, onTurnEnd, personText, isDifferentJob, lastTurnFailed, lastTurnLimited,
    onCollaboratorUsage, onPendingChange, onEscalationGone, allowHostForSession, collaboratorSessionFor,
    set apiUrl(v) { apiUrl = v; },
    get apiUrl() { return apiUrl; },
    set apiKey(v) { apiKey = v; },
    /** Chats on a worker PC: the launcher and the status the UI shows (src/workers-chats.js). */
    setRemote({ launch, status } = {}) { if (typeof launch === 'function') launchRemote = launch; if (typeof status === 'function') remoteStatus = status; },
    /** Tell the open chats on a PC that it came or went (the header's "PC offline"). */
    remoteChanged(where) {
      let n = 0;
      for (const s of sessions.values()) {
        if (!s.where || (where && s.where !== where)) continue;
        const pc = whereOf(s); const k = JSON.stringify(pc);
        if (k !== s.lastPc) { s.lastPc = k; n++; s.emitter.emit('event', { type: 'meta', pc }); }
      }
      return n;   // how many chats changed (the caller re-sends the chat list then)
    },
    sessionInfo(id) { const s = sessions.get(id); return s ? { id: s.id, project: s.alias, where: s.where || '', factory: s.factory || null, collaborator: !!s.collaborator, sessionId: s.sessionId || '', cwd: s.cwd, running: !!s.proc } : null; },
    get apiKey() { return apiKey; },
  };
}
