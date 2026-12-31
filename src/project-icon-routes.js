// A project's icon over HTTP: serving it, and the owner's own one.
//
//   GET    /api/project-icon?project=<alias>&v=…      the picture (own, else found), as before
//   PUT    /api/project-icon/own?project=<alias>      body: the image bytes → { ok, icon, iconSource: 'own' }
//   DELETE /api/project-icon/own?project=<alias>      → { ok, icon: url | null, iconSource: 'found' | null }
//
// The order is your own > found in the folder > letters, and the folder is
// not searched while your own is set. Your own is kept in Crundi's data
// folder (project-icon.js saveOwnIcon); nothing here ever writes, moves or
// deletes anything in a project's folder, which is only ever read, and only
// to look for an icon. Kept apart from webapp.js so the test can drive every
// route with a fake request and a spy on the folder read.
//
// Backwards compatible both ways: an older client gets your own icon through
// the same GET address it always used, and never sees the new fields; a
// newer client on an older server finds no 'project-icon-own' capability
// (client-version.js) and says the server does not support it.

import { isConfined } from './access-policy.js';
import {
  findProjectIcon, storedIcon, readProjectIcon, ownIcon, ownIconUrl, saveOwnIcon, removeOwnIcon,
  checkOwnIcon, iconFieldsOf, MAX_BYTES, finishOwnIcon, sweepOwnIcons,
} from './project-icon.js';
import { getOwnIcon, setOwnIcon, getProjectIconFile, setProjectIconFile, clearProjectIconFile, baseAlias } from './project-store.js';

// The same headers webapp.js json() answers with, so these routes are no
// different to a client from every other JSON route.
const JSON_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Crundi-Client, X-Crundi-Web',
  'Cache-Control': 'no-store',
};
function send(res, status, body) {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(body));
}

// The upload, up to `max` bytes. Past that it stops keeping what arrives and
// says so, without destroying the request first: the 413 has to reach the
// person, so the connection is closed only once it has been sent.
function readUpTo(req, max) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers && req.headers['content-length']);
    if (Number.isFinite(declared) && declared > max) { resolve({ tooLarge: true }); return; }
    const parts = [];
    let n = 0, over = false;
    req.on('data', (c) => {
      if (over) return;
      n += c.length;
      if (n > max) { over = true; parts.length = 0; resolve({ tooLarge: true }); return; }
      parts.push(c);
    });
    req.on('end', () => { if (!over) resolve({ body: Buffer.concat(parts) }); });
    req.on('error', (e) => { if (!over) reject(e); });
  });
}

function tooLarge(req, res) {
  res.writeHead(413, { ...JSON_HEADERS, Connection: 'close' });
  res.end(JSON.stringify({ ok: false, error: 'The picture is over 2 MB' }));
  // Whatever is still coming is not read: the connection goes once the answer has.
  res.on('finish', () => { try { req.destroy(); } catch { /* gone */ } });
}

/** A project's own icon, checked, or null. */
export function ownIconOf(alias, dataDir) {
  // A worktree's icon is its project's (next-4.md A).
  return ownIcon(dataDir, baseAlias(alias), getOwnIcon(alias));
}

/**
 * Look in a project's folder for its icon and keep what is found. Skipped
 * while the project has its own icon: the folder is not read then.
 * @param {string} alias
 * @param {{ getProject: (a: string) => any, dataDir: string, find?: (root: string) => any }} opts
 * @returns {boolean} whether what is kept changed
 */
export function lookForIcon(alias, { getProject, dataDir, find = findProjectIcon }) {
  let p = alias ? getProject(alias) : null;
  // A worktree's icon is its project's, found in the project's folder.
  if (p && p.parent) p = getProject(p.parent);
  if (!p || !p.path) return false;
  const key = p.alias || alias;
  if (ownIconOf(key, dataDir)) return false;
  const found = find(p.path);
  return setProjectIconFile(key, found ? found.file : '');
}

/** Look once at projects never looked at, so their icons do not wait for a chat. */
export function lookOnceForIcons(list, opts) {
  let changed = false;
  for (const p of list) {
    if (getProjectIconFile(p.alias) !== undefined) continue;
    if (ownIconOf(p.alias, opts.dataDir)) continue;
    if (lookForIcon(p.alias, opts)) changed = true;
    p.iconFile = getProjectIconFile(p.alias) || '';
  }
  return changed;
}

/**
 * A project as a client is sent it: the stored paths of its icon out, its
 * address and source in. A collaborator is not told where in the folder the
 * found icon is, as they are not told its full path.
 */
export function projectForClient(p, dataDir, { confined = false } = {}) {
  const { iconFile, iconOwn, ...rest } = p;
  const fields = iconFieldsOf({ alias: p.alias, path: p.path, iconFile }, dataDir, iconOwn);
  if (confined) delete fields.iconFoundAt;
  return { ...rest, ...fields };
}

/** Narrow a project already sent to the owner to what a collaborator is told. */
export function stripForCollaborator(p) {
  if (!p || (!('iconFoundAt' in p) && !('worktrees' in p))) return p;
  // Nor how many worktrees it has: those are the owner's (next-4.md C).
  const { iconFoundAt, worktrees, ...rest } = p;
  return rest;
}

/**
 * GET /api/project-icon. Your own first, then the one found in the folder,
 * else 404. The address carries the picture's version, so what is fetched
 * under one address never changes and can be kept for good.
 * @param {{ getProject: (a: string) => any, rootOf?: (alias: string) => string, dataDir: string }} opts
 *   getProject as the caller may see it; rootOf the project's real folder (where its found icon is)
 */
export function serveProjectIcon(req, res, url, { getProject, rootOf, dataDir }) {
  const p = getProject(url.searchParams.get('project') || '');
  let icon = null;
  if (p) {
    // A worktree shows its project's picture, found in the project's folder.
    const a = p.parent || p.alias;
    icon = ownIconOf(a, dataDir);
    if (!icon && p.path) icon = storedIcon((rootOf && rootOf(a)) || p.path, getProjectIconFile(a));
  }
  if (!icon) { res.writeHead(404); res.end('Not found'); return; }
  try {
    const { body, type } = readProjectIcon(icon);
    res.writeHead(200, {
      // Every drawing served is UTF-8 (an upload is checked to be; a found one in any other encoding is not used,
      // project-icon.js usable), so it is said to be: the header overrides whatever its XML declaration claims.
      'Content-Type': type === 'image/svg+xml' ? 'image/svg+xml; charset=utf-8' : type,
      'Content-Length': body.length,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      // A drawing is a document, and one opened by itself could run
      // script as this site. It is only ever shown as a picture.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
}

/**
 * PUT and DELETE /api/project-icon/own. Owner only.
 * @param {{ principal: any, dataDir: string, getProject: (a: string) => any, broadcast?: () => void, find?: (root: string) => any }} opts
 * @returns {Promise<void>}
 */
export async function handleOwnIcon(req, res, url, opts) {
  const { principal, dataDir, getProject, broadcast = () => {} } = opts;
  if (req.method !== 'PUT' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'PUT, DELETE');
    return send(res, 405, { ok: false, error: 'Use PUT to upload and DELETE to remove' });
  }
  if (!principal || isConfined(principal)) return send(res, 403, { ok: false, error: "Only the owner can change a project's icon" });
  const p = getProject(url.searchParams.get('project') || '');
  if (!p) return send(res, 404, { ok: false, error: 'Unknown project' });
  const alias = String(p.parent || p.alias).toLowerCase();

  if (req.method === 'PUT') {
    let got;
    try { got = await readUpTo(req, MAX_BYTES); } catch { return send(res, 400, { ok: false, error: 'The upload did not arrive whole' }); }
    if (got.tooLarge) return tooLarge(req, res);
    const { type, error } = checkOwnIcon(got.body);
    if (error) return send(res, 400, { ok: false, error });
    // New file, then the record, then the old file goes (2.6). If the record
    // cannot be written, the new file goes again and the old one still stands.
    const prev = getOwnIcon(alias);
    let rec;
    try { rec = saveOwnIcon(dataDir, alias, got.body, type, prev); }
    catch { return send(res, 500, { ok: false, error: 'The picture could not be kept: the data folder refused it' }); }
    try { setOwnIcon(alias, rec); }
    catch { if (!prev || prev.file !== rec.file) removeOwnIcon(dataDir, rec); return send(res, 500, { ok: false, error: 'The picture could not be kept: the data folder refused it' }); }
    finishOwnIcon(dataDir, alias, rec, prev);
    broadcast();
    return send(res, 200, { ok: true, icon: ownIconUrl(alias, rec), iconSource: 'own' });
  }

  // DELETE: your own goes, and the folder is searched again at once, so the
  // answer (and every client, through the broadcast) shows what is found.
  const prev = getOwnIcon(alias);
  if (prev) {
    // The record first, then the file: a record that cannot be written leaves the icon as it was.
    try { setOwnIcon(alias, null); }
    catch { return send(res, 500, { ok: false, error: 'Your icon could not be removed: the data folder refused it' }); }
    removeOwnIcon(dataDir, prev);
    sweepOwnIcons(dataDir, alias, '');
    clearProjectIconFile(alias);
    lookForIcon(alias, opts);
    broadcast();
  }
  const now = getProject(alias) || p;
  const fields = iconFieldsOf({ alias, path: now.path, iconFile: getProjectIconFile(alias) || '' }, dataDir, null);
  // With where in the folder it was found (owner only, as this route is), so the sheet's source line is right at once.
  const reply = { ok: true, icon: fields.icon || null, iconSource: fields.iconSource || null };
  if (fields.iconFoundAt) reply.iconFoundAt = fields.iconFoundAt;
  return send(res, 200, reply);
}

/** Removing a project removes its own icon too: the file in the data folder, and its record. Nothing else. */
export function removeOwnIconOf(alias, dataDir) {
  const rec = getOwnIcon(alias);
  if (!rec) return false;
  setOwnIcon(alias, null);
  removeOwnIcon(dataDir, rec);
  sweepOwnIcons(dataDir, alias, '');
  return true;
}
