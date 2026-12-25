/**
 * chat-title.js — the title Claude gives its own chat.
 *
 * A chat starts as "Chat". Once the first request shows what the job is,
 * Claude calls rename_chat and the pane says what it is for, which matters
 * when four of them sit side by side on a phone. This is the one rule for
 * what such a title may be.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const MAX_AUTO_TITLE = 20;
/** The longer form, shown where a pane's header has the room for it. */
export const MAX_LONG_TITLE = 50;
// What is accepted is a little more than what Claude is told. A model counts
// in tokens, not letters, and lands a character or three over about as often
// as not; refusing that only costs a second call. The limits above are the
// ones every prompt and tool description states; these are the ones enforced.
const ACCEPT_AUTO_TITLE = MAX_AUTO_TITLE + 5;
const ACCEPT_LONG_TITLE = MAX_LONG_TITLE + 5;

function tidy(raw) {
  return String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // A title is not a sentence or a quotation: drop wrapping quotes and
    // closing punctuation, in whichever order they were stacked.
    .replace(/^["'`“”‘’\s]+|["'`“”‘’.:;,\s]+$/g, '');
}

/**
 * The short title: what every pane header and a phone shows.
 * @returns {{ok:true,title:string}|{ok:false,error:string}}
 */
export function cleanAutoTitle(raw) {
  const t = tidy(raw);
  if (!t) return { ok: false, error: 'Give a title: a few words naming the job.' };
  const length = [...t].length;
  if (length > ACCEPT_AUTO_TITLE) {
    // Refused rather than cut: a title chopped mid-word reads worse than "Chat".
    return { ok: false, error: `"${t}" is ${length} characters; the limit is ${MAX_AUTO_TITLE}. Shorten it and call again.` };
  }
  return { ok: true, title: t };
}

/**
 * The optional long title. Empty is fine (the short one is used everywhere).
 * @returns {{ok:true,title:string}|{ok:false,error:string}}
 */
export function cleanLongTitle(raw) {
  const t = tidy(raw);
  if (!t) return { ok: true, title: '' };
  const length = [...t].length;
  if (length > ACCEPT_LONG_TITLE) return { ok: false, error: `The long title is ${length} characters; the limit is ${MAX_LONG_TITLE}. Shorten it and call again.` };
  return { ok: true, title: t };
}

// ─── Who gave a chat or a terminal its title ───
//
// A title the person typed is theirs: no automatic path replaces it (Claude
// naming its chat, the title that follows the work, Claude Code's own
// session title on a terminal), until the person renames it again or says
// "Let Claude name it". That has to hold after a restart, a park and a
// resume too, so who named it is kept WITH the title wherever the title is
// kept (the session, the pane record in panes.js, the lists the clients get).
//
//   'person'   typed by the person. Held, and marked as theirs in the clients.
//   'auto'     given by Claude. Claude may change it again.
//   'unknown'  restored from a save made before this was recorded: it cannot
//              be told who typed it, so it is held like a person's (the safe
//              side), without the mark.
//   ''         nobody named it yet: a launch title, or one the caller gave
//              without saying. Not held.
export const TITLE_BY_PERSON = 'person';
export const TITLE_BY_AUTO = 'auto';
export const TITLE_BY_UNKNOWN = 'unknown';

/** A who-named-it value as one of the four above (anything else is ''). */
export function titleByOf(v) {
  return v === TITLE_BY_PERSON || v === TITLE_BY_AUTO || v === TITLE_BY_UNKNOWN ? v : '';
}

/** Is a title with this who-named-it left alone by every automatic path? */
export function titleHeld(by) {
  return by === TITLE_BY_PERSON || by === TITLE_BY_UNKNOWN;
}

/**
 * A title a chat or a terminal is launched with ("Chat", "Chat (skip
 * perms)", "Chat (resumed)", "Terminal", "Shell"): nobody chose it, so it is
 * never protected, whoever saved it and whenever.
 */
export function isLaunchTitle(title) {
  return /^(chat|terminal|shell|claude)( \((skip perms|compacted|new|resumed)\))?$/i.test(String(title || '').trim());
}

/**
 * Who named the title of a saved pane record. A record that says the person
 * typed it is believed first, whatever the title reads: someone who names a
 * chat "Chat" or a terminal "Shell" has named it. Otherwise a launch title
 * is nobody's (never held, whoever saved it). A record made before this was
 * recorded has no `titleBy`: its title is 'unknown' (held).
 */
export function restoredTitleBy(record) {
  const r = record || {};
  if (r.titleBy === TITLE_BY_PERSON) return TITLE_BY_PERSON;
  if (isLaunchTitle(r.title)) return '';
  if (typeof r.titleBy === 'string') return titleByOf(r.titleBy);
  return TITLE_BY_UNKNOWN;
}

/** What an automatic rename is told when the title is held. `what`: "chat" or "terminal". */
export function heldTitleError(what) {
  return `The person named this ${what} themselves. Leave their title.`;
}


// ─── A chat's icon (docs/build/redesign-3.md, 1.2, 2.5 and O8) ───
//
// The person picks a flat icon for a chat or a terminal; it shows before the
// title wherever the title shows. Kept with the title's other records, by the
// chat's own id, so a restart, a park and a resume keep it; Claude's renames
// never touch it and the automatic titler never sets one. A conversation
// picked up again from the chooser by a new chat takes the icon of the chat
// that last had it (carry).

/** The picker's ids (1.2): Work, Topics, Status. The clients' lists (CHAT_ICONS, ChatIcons.kt) are the same. */
export const CHAT_ICON_GROUPS = Object.freeze({
  work: Object.freeze(['code', 'bug', 'rocket', 'flask', 'book', 'pen-tool', 'database', 'server', 'tag', 'shield', 'git-branch', 'terminal', 'cpu', 'cloud', 'package', 'tool']),
  topics: Object.freeze(['message-square', 'lightbulb', 'music', 'film', 'image', 'dollar-sign', 'shopping-bag', 'home', 'send', 'heart', 'smile', 'gamepad', 'globe', 'calendar', 'users', 'mail']),
  status: Object.freeze(['star', 'flag', 'pin', 'alert-triangle', 'check', 'clock', 'eye', 'zap']),
});
export const CHAT_ICON_IDS = Object.freeze([...CHAT_ICON_GROUPS.work, ...CHAT_ICON_GROUPS.topics, ...CHAT_ICON_GROUPS.status]);
/**
 * Colours an icon may take besides the text's own (''). O8: no colour choice
 * (green, amber and red keep their meaning), so none. Were the owner to take
 * the tints, they are: #8b8ef5, #38bdf8, #c084fc, #2dd4bf, #f472b6, #a2a4ac.
 */
export const CHAT_ICON_COLORS = Object.freeze([]);

/**
 * An icon as given to the route: { name, color } checked, or an error.
 * name '' clears it.
 * @returns {{ok:true, icon:({name:string,color:string}|null)} | {ok:false, error:string}}
 */
export function cleanChatIcon(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const name = String(r.name == null ? '' : r.name).trim();
  const color = String(r.color == null ? '' : r.color).trim().toLowerCase();
  if (name && !CHAT_ICON_IDS.includes(name)) return { ok: false, error: `Unknown icon "${name}"` };
  if (color && !CHAT_ICON_COLORS.includes(color)) return { ok: false, error: `Unknown colour "${color}"` };
  return { ok: true, icon: name ? { name, color } : null };
}

const iconStores = new Map();
/**
 * The icons over a data folder (<dataDir>/chat-icons.json, 0600): one store per
 * folder in a process. `fresh` reads the file again (a test's restart).
 */
export function chatIconStore(dataDir, { fresh = false } = {}) {
  let s = iconStores.get(dataDir);
  if (s && !fresh) return s;
  const FILE = join(dataDir, 'chat-icons.json');
  const KEEP = 5000;
  let icons = {};
  try {
    const d = JSON.parse(readFileSync(FILE, 'utf8'));
    if (d && d.icons && typeof d.icons === 'object') {
      for (const [id, v] of Object.entries(d.icons)) {
        const c = cleanChatIcon(v);
        if (c.ok && c.icon && /^[A-Za-z0-9_-]{1,64}$/.test(id)) icons[id] = { ...c.icon, at: Number(v.at) || 0 };
      }
    }
  } catch { icons = {}; }
  const listeners = new Set();
  function save() {
    try {
      let ids = Object.keys(icons);
      if (ids.length > KEEP) { ids = ids.sort((a, b) => (icons[a].at || 0) - (icons[b].at || 0)).slice(-KEEP); icons = Object.fromEntries(ids.map((i) => [i, icons[i]])); }
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(FILE + '.tmp', JSON.stringify({ v: 1, icons }), { mode: 0o600 });
      renameSync(FILE + '.tmp', FILE);
    } catch { /* the live chat still shows it until a restart */ }
  }
  s = {
    file: FILE,
    /** { name, color } for a chat or terminal id, or null. */
    get(id) { const v = icons[String(id || '')]; return v ? { name: v.name, color: v.color || '' } : null; },
    /** Set (or clear, icon null) a chat's icon. Returns whether it changed. */
    set(id, icon) {
      id = String(id || '');
      if (!id) return false;
      const was = icons[id];
      if (!icon) { if (!was) return false; delete icons[id]; }
      else { if (was && was.name === icon.name && (was.color || '') === (icon.color || '')) return false; icons[id] = { name: icon.name, color: icon.color || '', at: Date.now() }; }
      save();
      for (const cb of listeners) { try { cb(id, this.get(id)); } catch { /* a listener's problem */ } }
      return true;
    },
    /** A new chat picked up a conversation another chat had: it takes that chat's icon, unless it has one. */
    carry(from, to) {
      const v = icons[String(from || '')];
      if (!v || !to || icons[String(to)] || String(from) === String(to)) return false;
      return this.set(String(to), { name: v.name, color: v.color || '' });
    },
    onChange(cb) { if (typeof cb === 'function') listeners.add(cb); return () => listeners.delete(cb); },
  };
  iconStores.set(dataDir, s);
  return s;
}
