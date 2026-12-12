/**
 * chat-title-store.js — the titles Crundi remembers outside a chat's own session.
 *
 * One small file, <data>/chat-titles.json, with two things in it:
 *
 *   holds     by CHAT id: the title the person typed for that chat. For
 *             whoever starts a chat again under the same id with a name of
 *             its own (a factory run restarting its Director or an employee):
 *             the typed title comes back with it. Read only for an id that is
 *             being created without saying who named it.
 *
 *   sessions  by Claude SESSION id (the uuid `--resume` takes, the name of
 *             the transcript file): the title of the Crundi chat or terminal
 *             that last used that conversation, its long form and who named
 *             it. The session chooser labels a conversation with this instead
 *             of text from its transcript, so a renamed chat shows its name
 *             and a continued one does not show its continuation summary.
 *
 * A chat that goes on under a new session id (a resume, a fork, a compaction
 * that starts a new transcript) keeps both ids here, both with its title:
 * every entry carries the chat's id, and a title change is written to all of
 * that chat's entries.
 *
 * Written when something changes (a rename, an automatic title, "Let Claude
 * name it", a new session id), never on a timer and never when nothing did.
 *
 * Bounds. holds: 2000 entries, a year. sessions: SESSIONS_KEEP entries
 * (oldest change first out), titles cut to TITLE_MAX / LONG_MAX characters,
 * so the file stays under about 1.5 MB at the very worst and is a few hundred
 * KB in practice. An entry whose transcript file is gone is dropped: when the
 * store is opened (a server starting), and when the chooser lists that
 * project's conversations.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve as resolvePath } from 'node:path';
import { config } from './config.js';
import { TITLE_BY_PERSON, isLaunchTitle, titleByOf } from './chat-title.js';

const HOLDS_KEEP = 2000;
const HOLDS_MAX_AGE_MS = 365 * 24 * 3600e3;
export const SESSIONS_KEEP = 3000;
const TITLE_MAX = 200;
const LONG_MAX = 300;
// A conversation's transcript appears with its first message, not when the
// chat opens: an entry is not called "gone" before it had the time to.
const GONE_GRACE_MS = 3600e3;

/** Where Claude Code keeps the transcripts of conversations held in `cwd`. */
export function transcriptDirOf(cwd) {
  return join(homedir(), '.claude', 'projects', resolvePath(String(cwd || '')).replace(/[^a-zA-Z0-9]/g, '-'));
}

const UUID = /^[0-9a-f-]{8,64}$/i;

/**
 * What the chooser shows for a recorded session, or '' when the record has
 * nothing to show (the transcript is asked next). The person's own title when
 * they named the chat (a typed title has no long form); else the automatic
 * long title; else the short one, unless it is only a launch title.
 */
export function sessionLabel(entry) {
  const e = entry || {};
  const title = String(e.title || '').trim();
  if (!title) return '';
  if (e.by === TITLE_BY_PERSON) return title;
  const long = String(e.long || '').trim();
  if (long) return long;
  return isLaunchTitle(title) ? '' : title;
}

/**
 * Does a title say what the conversation is? One the person typed always
 * does; a launch title ("Chat", "Terminal") nobody chose does not.
 */
function says(title, by) {
  return !!title && (by === TITLE_BY_PERSON || !isLaunchTitle(title));
}

function openStore(dataDir) {
  const FILE = join(dataDir, 'chat-titles.json');
  // The typed titles were first kept in a file of their own (holds only).
  const OLD_FILE = join(dataDir, 'chat-title-holds.json');
  let holds = {};
  let sessions = {};

  function save() {
    try {
      const cut = Date.now() - HOLDS_MAX_AGE_MS;
      let ids = Object.keys(holds).filter(id => (holds[id].at || 0) >= cut);
      if (ids.length > HOLDS_KEEP) ids = ids.sort((a, b) => holds[a].at - holds[b].at).slice(-HOLDS_KEEP);
      holds = Object.fromEntries(ids.map(id => [id, holds[id]]));
      let sids = Object.keys(sessions);
      if (sids.length > SESSIONS_KEEP) {
        sids = sids.sort((a, b) => (sessions[a].at || 0) - (sessions[b].at || 0)).slice(-SESSIONS_KEEP);
        sessions = Object.fromEntries(sids.map(id => [id, sessions[id]]));
      }
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(FILE + '.tmp', JSON.stringify({ v: 2, holds, sessions }), { mode: 0o600 });
      renameSync(FILE + '.tmp', FILE);
      try { unlinkSync(OLD_FILE); } catch { /* there was none */ }
    } catch { /* best effort: the live chat still has its title */ }
  }

  /** Read the file again (a server starting; a test's restart). Entries whose transcript is gone are dropped. */
  function load() {
    holds = {}; sessions = {};
    let d = null;
    try { d = JSON.parse(readFileSync(FILE, 'utf8')); } catch {
      try { d = JSON.parse(readFileSync(OLD_FILE, 'utf8')); } catch { d = null; }
    }
    if (d && d.holds && typeof d.holds === 'object') holds = d.holds;
    if (d && d.sessions && typeof d.sessions === 'object') {
      for (const [uuid, e] of Object.entries(d.sessions)) {
        if (UUID.test(uuid) && e && typeof e === 'object' && typeof e.cwd === 'string' && e.cwd) sessions[uuid] = e;
      }
    }
    if (dropGone()) save();
  }

  const fileOf = (uuid, e) => join(transcriptDirOf(e.cwd), `${uuid}.jsonl`);
  const settled = (e, now) => now - (e.at || 0) > GONE_GRACE_MS;

  /**
   * Drop every entry whose transcript file is no longer there. Returns how
   * many went. Nothing is dropped when Claude Code's projects folder itself
   * is not there (a HOME that is not the usual one says nothing about what
   * was deleted).
   */
  function dropGone() {
    if (!existsSync(join(homedir(), '.claude', 'projects'))) return 0;
    const now = Date.now();
    let gone = 0;
    for (const [uuid, e] of Object.entries(sessions)) {
      if (!settled(e, now) || existsSync(fileOf(uuid, e))) continue;
      delete sessions[uuid]; gone++;
    }
    return gone;
  }

  /**
   * The chooser is listing the conversations of `cwd` and found these ids on
   * disk: entries for that folder that are not among them are dropped.
   */
  function prune(cwd, presentIds) {
    const dir = transcriptDirOf(cwd);
    const present = presentIds instanceof Set ? presentIds : new Set(presentIds || []);
    const now = Date.now();
    let gone = 0;
    for (const [uuid, e] of Object.entries(sessions)) {
      if (present.has(uuid) || !settled(e, now) || transcriptDirOf(e.cwd) !== dir) continue;
      delete sessions[uuid]; gone++;
    }
    if (gone) save();
    return gone;
  }

  /**
   * A chat or terminal (`chat`, its Crundi id) is on conversation `uuid`,
   * held in `cwd`, and its title reads like this now. Called whenever any of
   * that may have changed; nothing is written when nothing did.
   *
   * A title that says something (typed, automatic, given by whoever made the
   * chat) is written to every session id this chat has used. A launch title
   * ("Chat", "Terminal") says nothing: the conversation keeps the title it is
   * recorded with (a chat picked again from the chooser is still that
   * conversation), and a NEW id the chat moves to takes the title of the one
   * it came from (`from`), or of the chat's other ids. Either way the id is
   * linked to this chat, so the title it gets later reaches it.
   */
  function note({ chat, uuid, cwd, title = '', long = '', by = '', from = '' } = {}) {
    chat = String(chat || ''); uuid = String(uuid || '');
    if (!chat || !UUID.test(uuid) || !cwd) return false;
    by = titleByOf(by);
    title = String(title || '').trim().slice(0, TITLE_MAX);
    long = by === TITLE_BY_PERSON ? '' : String(long || '').trim().slice(0, LONG_MAX);
    const now = Date.now();
    const had = sessions[uuid];
    let changed = false;
    const put = (id, e) => {
      const o = sessions[id];
      if (o && o.chat === e.chat && o.cwd === e.cwd && o.title === e.title && (o.long || '') === e.long && (o.by || '') === e.by) return;
      sessions[id] = { ...e, at: now };
      changed = true;
    };
    if (says(title, by)) {
      put(uuid, { chat, cwd: String(cwd), title, long, by });
      for (const [id, e] of Object.entries(sessions)) {
        if (id !== uuid && e.chat === chat) put(id, { chat, cwd: e.cwd, title, long, by });
      }
    } else if (had) {
      // The same conversation, picked up by this chat: it keeps its title.
      if (had.chat !== chat) put(uuid, { chat, cwd: String(cwd), title: had.title || '', long: had.long || '', by: had.by || '' });
      // Its own launch-like title, given back ("Let Claude name it" on a chat the person had named "Chat"): no longer theirs.
      else if ((had.title || '') === title && (had.by || '') !== by) put(uuid, { chat, cwd: String(cwd), title, long, by });
    } else {
      let src = from && UUID.test(String(from)) ? sessions[String(from)] : null;
      if (!src || !src.title) {
        src = Object.values(sessions).filter(e => e.chat === chat && e.title).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;
      }
      put(uuid, { chat, cwd: String(cwd), title: src ? src.title : '', long: src ? (src.long || '') : '', by: src ? (src.by || '') : '' });
    }
    if (changed) save();
    return changed;
  }

  /**
   * What is known elsewhere about conversations the store has nothing on:
   * the saved panes, when a server starts (panes.js). A store that is new
   * (the first start after the update that brought it) would otherwise label
   * every parked pane's conversation from its transcript until the pane is
   * resumed. Each of `list` ({ chat, uuid, cwd, title, long, by }) is
   * written only when its title says something, its transcript is on this
   * server, and there is NO entry for that session id: one that exists is
   * never overwritten. Returns how many were added.
   */
  function seed(list) {
    const now = Date.now();
    let n = 0;
    for (const x of (Array.isArray(list) ? list : [])) {
      const chat = String((x && x.chat) || ''), uuid = String((x && x.uuid) || '');
      if (!chat || !UUID.test(uuid) || !x.cwd || sessions[uuid]) continue;
      const by = titleByOf(x.by);
      const title = String(x.title || '').trim().slice(0, TITLE_MAX);
      if (!says(title, by)) continue;
      const e = { chat, cwd: String(x.cwd), title, long: by === TITLE_BY_PERSON ? '' : String(x.long || '').trim().slice(0, LONG_MAX), by, at: now };
      if (!existsSync(fileOf(uuid, e))) continue;
      sessions[uuid] = e; n++;
    }
    if (n) save();
    return n;
  }

  /**
   * The title a chat or terminal that picks conversation `uuid` up again
   * starts with: the recorded one, with its long form and who named it, when
   * it says something; else null (it starts with its launch title, as a new
   * conversation does).
   */
  function carried(uuid) {
    const e = sessions[String(uuid || '')];
    if (!e || !sessionLabel(e)) return null;
    const by = titleByOf(e.by);
    return { title: e.title, long: by === TITLE_BY_PERSON ? '' : (e.long || ''), by };
  }

  load();

  return {
    file: FILE,
    load,
    holds: {
      get: (id) => { const h = holds[id]; return h && typeof h.title === 'string' && h.title ? h : null; },
      set: (id, title) => { holds[id] = { title: String(title), at: Date.now() }; save(); },
      drop: (id) => { if (holds[id]) { delete holds[id]; save(); } },
    },
    note,
    seed,
    carried,
    prune,
    /** The recorded entry for a session id ({ chat, cwd, title, long, by, at }), or null. */
    session: (uuid) => sessions[String(uuid || '')] || null,
    /** What the chooser shows for a session id, or '' when nothing is recorded. */
    labelOf: (uuid) => sessionLabel(sessions[String(uuid || '')]),
    size: () => Object.keys(sessions).length,
  };
}

const stores = new Map();
/**
 * The store over a data folder: one per folder in a process, since chats and
 * terminals write the same file. `fresh` reads the file again, as a server
 * that starts does.
 */
export function chatTitleStore({ dataDir = config.dataDir, fresh = false } = {}) {
  let s = stores.get(dataDir);
  if (!s) { s = openStore(dataDir); stores.set(dataDir, s); } else if (fresh) s.load();
  return s;
}
