/**
 * schedule-store.js — Scheduled tasks for Crundi.
 *
 * Each schedule belongs to a project (alias) and fires an ACTION when ALL of its
 * CONDITIONS are met (edge-triggered: fires once when conditions transition to
 * true, re-arms when they go false again).
 *
 * Stored in <dataDir>/schedules.json:
 *   { schedules: [ {
 *       id, project, name, enabled,
 *       action: { kind:'agent', agent:'claude', mode:'normal'|'skip',
 *                 prompt, session:'continue'|'new'|'resume', sessionId }
 *             | { kind:'chat', prompt, session:'new'|'resume', sessionId,
 *                 cwd, mode, model, effort }   — a chat that closes itself
 *             | { kind:'command', command }
 *             | { kind:'service', serviceKey, op:'start'|'stop'|'toggle' },
 *       conditions: [ { type:'time', at:'HH:MM' }
 *                   | { type:'usage', op:'below'|'above'|'equal', value }
 *                   | { type:'kanban', taskId, todoId?, status } ],
 *       when: { mode:'once'|'recurring', time, date, days }
 *           | { mode:'webhook' }   — fired by a POST to /api/schedule-hook/<id>
 *             (src/schedule-hooks.js); chat and service actions only
 *       webhook: { key, secret, auth:'key'|'signature', signatureHeader,
 *                  timestampHeader, idempotency }   — key and secret are made
 *                  here and never taken from input (only replaced by rotateHookKey)
 *       createdAt, updatedAt, lastRun, lastMet
 *   } ] }
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { normalizeTrigger } from './factory-triggers.js';
import { config } from './config.js';
import { baseAlias } from './project-store.js';

const FILE = () => join(config.dataDir, 'schedules.json');

function ensureDataDir() {
  if (!existsSync(config.dataDir)) mkdirSync(config.dataDir, { recursive: true });
}
function load() {
  const file = FILE();
  if (!existsSync(file)) return { schedules: [] };
  try {
    const d = JSON.parse(readFileSync(file, 'utf-8'));
    return { schedules: Array.isArray(d.schedules) ? d.schedules : [] };
  } catch { return { schedules: [] }; }
}
function save(store) {
  ensureDataDir();
  writeFileSync(FILE(), JSON.stringify(store, null, 2), { mode: 0o600 });
}
function genId() { return randomBytes(8).toString('hex'); }

/** All schedules, optionally filtered to one project (alias). */
export function listSchedules(project = null) {
  const all = load().schedules;
  if (!project) return all;
  const k = baseAlias(project);
  return all.filter(s => String(s.project || '').toLowerCase() === k);
}

export function getSchedule(id) {
  return load().schedules.find(s => s.id === id) || null;
}

/** Webhook settings, keeping the key and secret already made (callers cannot set them). */
function sanitizeHook(input, prev) {
  const n = normalizeTrigger({ kind: 'webhook', webhook: input || {} }, prev ? { webhook: prev } : null);
  return n.webhook;
}

function sanitize(data = {}, prevHook = null) {
  const action = { ...(data.action || {}) };
  // A chat job runs in a folder of its own choosing, defaulting to the project
  // root. Kept as a plain string here and checked for existence at launch: a
  // folder can be valid when the schedule is written and gone by the time it
  // fires, so the only check that means anything happens then.
  if (action.kind === 'chat') {
    action.cwd = typeof action.cwd === 'string' ? action.cwd.trim() : '';
    action.session = action.session === 'resume' ? 'resume' : 'new';
    // A session id only means anything for a resuming job; carrying one on a
    // 'new' job would be a lie waiting to confuse someone.
    if (action.session !== 'resume') action.sessionId = '';
    else action.sessionId = typeof action.sessionId === 'string' ? action.sessionId : '';
    action.prompt = typeof action.prompt === 'string' ? action.prompt : '';
  }
  // Time lives in `when` (singular, mandatory); only extra conditions stack.
  const conditions = (Array.isArray(data.conditions) ? data.conditions : []).filter(c => c && c.type !== 'time');
  const w = data.when && typeof data.when === 'object' ? data.when : {};
  const when = {
    mode: w.mode === 'once' ? 'once' : w.mode === 'webhook' ? 'webhook' : 'recurring',
    time: w.time || '09:00',
    date: w.date || '',                                   // for one-time
    days: Array.isArray(w.days) ? w.days.filter(d => d >= 0 && d <= 6) : [], // 0=Sun .. 6=Sat
  };
  // The IANA zone the time was written in. "09:00" means nine where the user
  // is, and the server may be in another country entirely - without this it is
  // matched against the host's clock. Absent on schedules written before this
  // existed, which keep the old host-clock behaviour rather than silently
  // moving when they fire.
  const tz = typeof data.tz === 'string' && /^[A-Za-z_+\-/0-9]{1,64}$/.test(data.tz) ? data.tz : '';
  return {
    name: (data.name || '').toString().slice(0, 120) || 'Scheduled task',
    project: baseAlias(data.project || ''),
    enabled: data.enabled !== false,
    tz,
    action,
    when,
    conditions,
    webhook: sanitizeHook(data.webhook, prevHook),
  };
}

export function addSchedule(data = {}) {
  if (!data.project) return { ok: false, error: 'project is required' };
  const store = load();
  const now = new Date().toISOString();
  const s = {
    id: genId(),
    ...sanitize(data),
    createdAt: now,
    updatedAt: now,
    lastRun: null,
    lastMet: false,
  };
  store.schedules.push(s);
  save(store);
  return { ok: true, schedule: s };
}

export function updateSchedule(id, updatesIn = {}) {
  // A field left out (or undefined, as the tools pass it) keeps its value.
  const updates = Object.fromEntries(Object.entries(updatesIn || {}).filter(([, v]) => v !== undefined));
  const store = load();
  const s = store.schedules.find(x => x.id === id);
  if (!s) return { ok: false, error: 'Schedule not found' };
  const clean = sanitize({ ...s, ...updates, webhook: { ...(s.webhook || {}), ...(updates.webhook || {}) } }, s.webhook || null);
  s.name = clean.name;
  s.enabled = clean.enabled;
  if (updates.action) s.action = clean.action;
  if (updates.conditions) s.conditions = clean.conditions;
  if (updates.when) s.when = clean.when;
  s.tz = clean.tz; // as sent; one that was not sent stays
  if (updates.project) s.project = clean.project;
  s.webhook = clean.webhook;
  s.updatedAt = new Date().toISOString();
  save(store);
  return { ok: true, schedule: s };
}

/** Replace a webhook schedule's key or secret: calls made with the old one stop working. */
export function rotateHookKey(id, which = 'key') {
  const store = load();
  const s = store.schedules.find(x => x.id === id);
  if (!s) return { ok: false, error: 'Schedule not found' };
  s.webhook = sanitizeHook(s.webhook || {}, s.webhook || null);
  s.webhook[which === 'secret' ? 'secret' : 'key'] = randomBytes(24).toString('base64url');
  s.updatedAt = new Date().toISOString();
  save(store);
  return { ok: true, schedule: s };
}

/** Toggle enabled without touching the rest. */
export function setEnabled(id, enabled) {
  const store = load();
  const s = store.schedules.find(x => x.id === id);
  if (!s) return { ok: false, error: 'Schedule not found' };
  s.enabled = !!enabled;
  s.updatedAt = new Date().toISOString();
  save(store);
  return { ok: true, schedule: s };
}

export function deleteSchedule(id) {
  const store = load();
  const before = store.schedules.length;
  store.schedules = store.schedules.filter(s => s.id !== id);
  if (store.schedules.length === before) return { ok: false, error: 'Schedule not found' };
  save(store);
  return { ok: true };
}

/** Scheduler-internal: persist runtime flags (lastMet / lastRun). */
export function setRuntime(id, { lastMet, lastRun } = {}) {
  const store = load();
  const s = store.schedules.find(x => x.id === id);
  if (!s) return;
  if (lastMet !== undefined) s.lastMet = lastMet;
  if (lastRun !== undefined) s.lastRun = lastRun;
  save(store);
}
