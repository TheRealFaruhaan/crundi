/**
 * webapp.js — Always-on web server for Crundi.
 *
 * Serves the terminal UI, handles WebSocket connections for terminal I/O,
 * authenticates via Telegram Login Widget, and provides REST API for
 * projects, services, and file downloads.
 *
 * Unlike the old dashboard, this server never shuts down on idle.
 * It's the primary user interface — Telegram is only for login + notifications.
 */

import { Readable } from 'node:stream';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import * as tls from './tls.js';
import { promises as fsPromises } from 'node:fs';
import { createReadStream, readFileSync, writeFileSync, readdirSync, statSync, lstatSync, existsSync, mkdirSync, renameSync, appendFileSync, unlinkSync, rmSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { basename, join, dirname, resolve, isAbsolute, sep, relative } from 'node:path';
import { homedir, tmpdir, cpus as osCpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { getWebappHtml } from './webapp-html.js';
import { getAllServiceStatus, startService, stopService, restartService, getServiceLogs, deleteService, getServiceHistory } from './services.js';
import { getSystemStats, startStatsSampler, stopStatsSampler } from './stats.js';
import { listTasks as listMaintenanceTasks, runTask as runMaintenanceTask } from './maintenance.js';
import * as collaborators from './collaborators.js';
import * as approvals from './approvals.js';
import {
  mayAccess, isConfined, browserKeyIn, isWebAddress, collaboratorChatOptions, ROLE_OWNER, ROLE_COLLABORATOR,
  COLLABORATOR_MCP_TOOLS,
} from './access-policy.js';
import * as dockerMod from './docker.js';
import { runWithSecret, isValidEnvName } from './secret-run.js';
import * as claudeUpdate from './claude-update.js';
import { registerService, listRegisteredForProject, updateRegistered, getRegistered, checkRegistration, listAllRegistered } from './service-registry.js';
import { startTunnel, startNamedTunnel, stopTunnel, getTunnelInfo, getAllTunnelInfo, waitForTunnel } from './tunnel.js';
import * as browserMod from './browser.js';
import { listProjects, getProject as getProjectUnscoped, registerProject, removeProject, getProjectMode, importFromOldData, importServicesFromOldData, setProjectOrder, setProjectSystemPrompt, baseAlias, isWorktreeAlias, splitWorktreeAlias, projectWorktreeCount, newAliasProblem, seenAtProject, folderWords } from './project-store.js';
import { createWorktrees, wtFailure, runHolds, aliasCache, withoutToken } from './worktrees.js';
import { collaboratorHidden } from './worktree-roots.js';
import { processesIn } from './proc-cwd.js';
import { globalPrompt, clampLayer, MAX_LAYER } from './system-prompt.js';
import { claimedSessionIds } from './claude-sessions.js';
import * as kanban from './kanban-store.js';
import * as factoryStore from './factory-store.js';
import { validateFactory, normalizeFactory } from './factory-model.js';
import { definitionTree, cardRun } from './factory-view.js';
import { dryRunStep } from './factory-dryrun.js';
import { createFactoryRunner, claudeUiAgents, factoryLiveCard, UNFINISHED as FACTORY_UNFINISHED } from './factory-runner.js';
import { authoriseSecretUse } from './factory-secrets.js';
import { createChatSecretVault, grantChatSecrets, preauthorisedAsk, parseDuration, PREAUTH_PRESETS } from './chat-secrets.js';
import * as factoryCleanup from './factory-cleanup.js';
import { createTriggerStore, createTriggerDispatcher, publicTrigger } from './factory-triggers.js';
import { FACTORY_GUIDE } from './factory-guide.js';
import { factoryTemplates } from './factory-templates.js';
import { inspectRepo as inspectFactoryRepo } from './factory-git.js';
import * as notes from './notes-store.js';
import * as secrets from './secrets-store.js';
import { writePrivateFile } from './private-fs.js';
import * as mindmap from './mindmap-store.js';
import * as media from './media-store.js';
import * as schedule from './schedule-store.js';
import * as usage from './usage.js';
import { getOldAppDataDir, isFreshInstall, envPath } from './config.js';
import { ensureGitignore } from './claude-terminals.js';
import { listResumable, latestTranscript, isHeavyResume, HEAVY_TOKENS, HEAVY_AGE_HOURS, readTranscriptHistory, resolveClaudeBin, transcriptWeight } from './claude-ui.js';
import { createPanes, MIN_TIMEOUT_MIN, DEFAULT_TIMEOUT_MIN } from './panes.js';
import { createLimitWarmer } from './limit-warmer.js';
import { createLimitResetNotifier } from './limit-reset-notify.js';
import * as authConfig from './auth-config.js';
import { createOAuth, PROVIDERS as OAUTH_PROVIDERS, NOT_ALLOWED as OAUTH_NOT_ALLOWED, callbackPath as oauthCallbackPath, oauthPage } from './auth-oauth.js';
import telegramify from 'telegramify-markdown';
import * as channels from './notify-channels.js';
import { createInboxStore } from './inbox-store.js';
import { createOwnerMessenger, INBOX_EVENTS } from './inbox-send.js';
import { createBackups } from './backup.js';
import * as skills from './skills-store.js';
import * as skillsGithub from './skills-github.js';
import { sandboxStatus, setupSandbox } from './collab-sandbox.js';
import { COLLAB_FORWARD_COOKIE, mintCollabForwardToken, readCollabForwardToken, collabMayReachForward } from './forward-access.js';
import { spawn as spawnOwnerCommand } from 'node:child_process';
import * as serverUpdate from './server-update.js';
import * as whatsNew from './whatsnew.js';
import * as clientVersion from './client-version.js';
import { createPairing, pairingLink, cleanDevice } from './pairing.js';
import { createAppLogins } from './app-login.js';
import { createGitRoutes, confineCollaborator } from './git-routes.js';
import { git as runGit, confineGit } from './git/run.js';
import { findRepos } from './git/discover.js';
import { toSvg as qrSvg } from './qr.js';
import { toSvg as crundiCodeSvg, doneClass as crundiCodeDoneClass, DONE_MS as CRUNDI_CODE_DONE_MS } from './crundi-code.js';
import * as forwards from './forwards.js';
import * as webPush from './web-push.js';
import * as mobilePush from './mobile-push.js';
import { createAlerter, describeAnswer } from './alert-user.js';
import { getChatPageHtml } from './chat-page.js';
import { DS_CSS, DS_FONT_DIR, DS_FONT_NAME, CHAT_CSS, WIDGETS_CSS, iconsScript } from './design-system.js';
import { stylePageEnabled, getStylePageHtml } from './style-page.js';
import { iconPathsFromPage } from './icons.js';
import { plainFile, sendFile } from './vendor-file.js';
import { getLayoutPreviewHtml } from './style-layout.js';
import { chatMark } from './project-mark.js';
import { projectIconUrl } from './project-icon.js';
import {
  handleOwnIcon, serveProjectIcon, ownIconOf, lookForIcon as lookForProjectIcon, lookOnceForIcons as lookOnceForProjectIcons,
  projectForClient, stripForCollaborator, removeOwnIconOf,
} from './project-icon-routes.js';
import { createChatSchedule } from './chat-schedule.js';
import { createWidgetApi } from './widget-api.js';
import { publicBaseUrl } from './public-url.js';
import { cleanAutoTitle, cleanLongTitle, chatIconStore } from './chat-title.js';
import { chatTitleStore } from './chat-title-store.js';
import { createAutoTitler, titlesFromChat, isDefaultTitle } from './chat-autotitle.js';
import * as chatMedia from './chat-media.js';
import * as voiceSettings from './voice/settings.js';
import { makeTools as makeVoiceTools, pendingLine as cruPendingLine, answerable as cruAnswerable } from './voice/tools.js';
import { createVoiceAgent } from './voice/agent.js';
import { createWatchStore as createVoiceWatchStore } from './voice/watches.js';
import { createChatReports, reportWords, turnWords } from './voice/chat-reports.js';
import { makeActionTools as makeVoiceActionTools, createPending as createVoicePending } from './voice/actions.js';
import { makeCruBrowserTools } from './voice/browser-tools.js';
import { gateBrowserCall } from './browser-gate.js';
import { createVoiceMemory } from './voice/memory.js';
import { voiceDevice } from './voice/device.js';
import { createCliVoiceAgent } from './voice/agent-cli.js';
import { createVoiceBrain } from './voice/brain.js';
import { transcribe as voiceTranscribe } from './voice/stt.js';
import { accountUsage as voiceAccountUsage } from './voice/account-usage.js';
import { relay as voiceRelay } from './voice/stream.js';
import { fixNames } from './voice/names.js';
import { makeAdminTools as makeVoiceAdminTools } from './voice/admin.js';
import { selfNote as voiceSelfNote, capCheck as voiceCapCheck, ROUTINES_DIR as VOICE_ROUTINES_DIR } from './voice/reflect.js';
import { createSpeaker as createVoiceSpeaker, decodeAudio as decodeVoiceAudio, turnPolicy as voiceTurnPolicy, ADMIN_FOLLOW_MS as VOICE_ADMIN_FOLLOW_MS, trimSilence as trimVoiceSilence } from './voice/speaker.js';
import { createWakeupStore, createWakeupEngine, wakeupToolDefs, listProcessNames, cpuPercent, memoryPercent, KINDS as WAKE_KINDS } from './voice/wakeups.js';
import { createTurnGate } from './voice/turns.js';
import { createOwnerAsks, createDailyLog, createChatReads, HEARTBEAT_ID, HEARTBEAT_FILE, HEARTBEAT_DEFAULT, checklistEmpty } from './voice/autonomy.js';
import { createJobStore, jobToolDefs } from './voice/jobs.js';
import { createAttachmentStore, attachmentToolDefs, attachmentLine, passOn as passOnAttachments, MAX_FILE as CRU_ATTACH_MAX } from './voice/attachments.js';
import { listVoices as voiceListVoices, speak as voiceSpeak, speakStream as voiceSpeakStream } from './voice/tts.js';
import { listCues as voiceListCues, readClip as voiceReadClip } from './voice/cues.js';
import { createScreen as createVoiceScreen, makeScreenTools as makeVoiceScreenTools, screenDoc as voiceScreenDoc } from './voice/screen.js';
import { makeReplyMediaTools } from './voice/reply-media.js';
import { makeUiNavTools, createUiTarget, createAcks as createUiAcks } from './voice/ui-nav.js';
import { makeSayNowTools, createSayAcks, foldUpdates } from './voice/say-now.js';
import { parseYoutubeLine, parseInstructions as parseKidInstructions, KID_FILE, KID_SYSTEM_PROMPT, kidIntro, kidContextLine, makeKidTools, makeStartKidTool, createPinGuard, hashPin, PIN_RE as KID_PIN_RE, createHandleResolver, createGameWatch, splitMood, GAME_EVENTS, createParentNotes, createParentAsks } from './voice/kid.js';
import { createKidScreens, screenSaid as kidScreenSaid, OLD_PC as KID_OLD_PC } from './voice/kid-screen.js';
import { createSkills as createKidSkills, TAXONOMY as KID_TAXONOMY } from './voice/kid-skills.js';
import { createGameLibrary } from './voice/kid-games.js';
import { createWorkshop as createKidWorkshop } from './voice/kid-workshop.js';
import { createReflex as createKidReflex, clipKey as kidClipKey } from './voice/kid-reflex.js';
import { speakKidStream, MOOD_EXPRESSIVITY } from './voice/tts.js';
import { startHostWatch as startDeepgramHostWatch } from './voice/deepgram-host.js';
import { checkInSandbox } from './widget-render.js';
import { isLocalDesktopRequest, fileManagerName, runShell } from './local-shell.js';
import { transfer as transferFiles, listableDir, makeFolder, renameItem, insideReal, gitTarget } from './file-transfer.js';
import { createTunnelEndpoint } from './net-tunnel.js';
import { createHomepoolService, HOMEPOOL_MCP_TOOLS } from './homepool-service.js';
import { createWorkersService } from './workers.js';
import { chatDefaults, normalAutocompact, AUTOCOMPACT_SIZES } from './chat-defaults.js';
import { readAutocompact, writeAutocompact, savedFor, sourceFor, envWindow, ENV_WINDOW } from './claude-settings.js';
import { modelStore, nameOf as modelNameOf, windowOf } from './chat-models.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Single per-project folder for uploads/screenshots/pasted images.
export const ATTACHMENTS_DIRNAME = 'crundi_attachments';
/**
 * A Content-Disposition header for a file name of any letters (F75). Node refuses a header
 * with characters beyond Latin-1, so the plain filename="…" carries an ASCII stand-in and
 * filename*=UTF-8''… (RFC 6266 / 5987) the real name, which every browser and Android prefer.
 */
export function contentDisposition(kind, name) {
  const n = String(name || 'download');
  const ascii = n.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'download';
  const star = encodeURIComponent(n).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `${kind === 'inline' ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${star}`;
}

/** The rev of a file's bytes, as /api/files/read answers it and /api/files/write takes it as `base` (files-guard). */
export function fileRev(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

function ensureAttachmentsDir(projectPath) {
  const dir = join(projectPath, ATTACHMENTS_DIRNAME);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  ensureGitignore(projectPath); // keep the attachments folder (and .mcp.json) out of git
  return dir;
}

// ─── Vendor files (xterm.js, addon-fit) ───
const VENDOR_DIR = join(__dirname, '..', 'app', 'vendor');
// What's new: one folder per version that has something to show. It lives
// under app/vendor because that is the folder every way of installing Crundi
// already copies whole.
const WHATSNEW_DIR = join(VENDOR_DIR, 'whatsnew');
let whatsNewDataDir = '';      // set at startup (initWhatsNew): the server's config is not in scope up here
const WHATSNEW_STATE = () => join(whatsNewDataDir, 'whatsnew.json');
/**
 * Decide, once, at the first start that knows about "what's new", whether
 * this is a new install (it will be shown the latest edition only) or one
 * already in use (everything it has not seen). The tell is the data folder:
 * on a new install nothing in it is more than a few minutes old.
 */
function initWhatsNew(dataDir) {
  whatsNewDataDir = dataDir;
  try {
    if (whatsNew.hasState(WHATSNEW_STATE())) return;
    let oldest = Date.now();
    for (const n of readdirSync(dataDir)) { try { oldest = Math.min(oldest, statSync(join(dataDir, n)).mtimeMs); } catch { /* skip it */ } }
    whatsNew.loadState(WHATSNEW_STATE(), { usedBefore: Date.now() - oldest > 5 * 60 * 1000 });
  } catch { /* decided on the first request instead, as an install in use */ }
}
const VENDOR_MIME = {
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.map': 'application/json',
};

// ─── PWA assets (icons) ───
// Dev: <repo>/assets (../assets from src). Packaged: electron-builder copies
// assets to resources/assets via extraResources, which is ../../assets from
// the unpacked src dir. Pick whichever exists.
const ASSETS_DIR = [
  join(__dirname, '..', 'assets'),
  join(__dirname, '..', '..', 'assets'),
].find(p => existsSync(p)) || join(__dirname, '..', 'assets');
const ASSET_MIME = {
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

// App version (drives the SW cache name so each release is detected as an update).
const APP_VERSION = (() => {
  try { return JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')).version || '0'; }
  catch { return '0'; }
})();

// Web app manifest — makes Crundi installable as a PWA.
const WEB_MANIFEST = JSON.stringify({
  name: 'Crundi',
  short_name: 'Crundi',
  description: 'Claude Code terminal in your browser',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  // No `orientation` key: a standalone PWA that declares an orientation (even
  // 'any') overrides the device's auto-rotate lock. Omitting it makes Crundi
  // follow the OS rotation setting like every other app.
  background_color: '#0e0f11',
  theme_color: '#0e0f11',
  // 'any' icons are the rounded tile on a transparent ground. The maskable one
  // is full-bleed with the robot inside the safe zone, so a launcher that cuts
  // its own shape does not cut the robot.
  icons: [
    { src: '/assets/icon_128x128.png?v=2', sizes: '128x128', type: 'image/png', purpose: 'any' },
    { src: '/assets/icon_192x192.png?v=2', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/assets/icon_256x256.png?v=2', sizes: '256x256', type: 'image/png', purpose: 'any' },
    { src: '/assets/icon_512x512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/assets/icon_maskable_512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
});

// Minimal service worker — registers a fetch handler (required for
// installability) and serves the cached app shell when offline. API, MCP,
// WebSocket, SSE, and download routes are always passed straight to the
// network so live data is never stale.
const SERVICE_WORKER = `
const VERSION = '${APP_VERSION}';
const CACHE = 'crundi-shell-' + VERSION;
const SHELL = ['/', '/manifest.webmanifest', '/assets/icon_128x128.png', '/assets/icon_256x256.png'];

self.addEventListener('install', (e) => {
  // Precache the shell but do NOT skipWaiting: let the new worker wait so the
  // page can prompt the user, then apply on demand (or auto on next launch).
  // add() each, NOT addAll(): addAll is all-or-nothing, so one 404 in the
  // shell list rejects the whole install and the worker NEVER activates. That
  // is not a degraded cache, it is a dead service worker - no push, no offline,
  // and navigator.serviceWorker.ready hanging forever with nothing logged. A
  // missing icon must not be able to do that.
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(
    SHELL.map((u) => c.add(u).catch((err) => {
      console.warn('[sw] could not precache ' + u + ': ' + (err && err.message));
    })),
  )));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The page tells a waiting worker to take over (user clicked Update, or a fresh
// launch with a pending update).
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// ─── Push ───
// Same worker serves an ordinary browser tab and the desktop app; both are
// Chromium, so one implementation covers both.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  if (!d.body) return;
  e.waitUntil(self.registration.showNotification(d.title || 'Crundi', {
    body: d.body,
    icon: '/assets/icon_256x256.png',
    badge: '/assets/icon_128x128.png',
    // Same tag replaces rather than stacks, so a busy session does not bury
    // the phone in near-identical lines.
    tag: d.tag || 'crundi',
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || '/';
  // Focus an existing window rather than opening yet another one.
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if ('focus' in c) { c.navigate ? c.navigate(target) : null; return c.focus(); }
    }
    return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
  }));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache live/dynamic endpoints.
  if (/^\\/(api|ws|dl|vendor|dev)\\b/.test(url.pathname) || url.pathname.startsWith('/auth/')) return;

  if (req.mode === 'navigate') {
    // App shell: network-first, fall back to cached '/'.
    e.respondWith(
      fetch(req).then((res) => {
        caches.open(CACHE).then((c) => c.put('/', res.clone()));
        return res;
      }).catch(() => caches.match('/'))
    );
    return;
  }
  // Static assets: cache-first.
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
`;

const TUNNEL_KEY = '__webapp__';
// Short-lived access token + long-lived rotating refresh token, so a session
// survives indefinitely while it is being used but a stolen access token is
// only useful for minutes. Previously a single 24h token expired on an absolute
// timer with no renewal path, which silently bricked the Electron window (it
// authenticates once from ?key= at load and cannot re-run that flow).
const ACCESS_TTL_MS = 15 * 60 * 1000;               // 15 minutes
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;    // 30 days, sliding

const startedAt = Date.now();

/**
 * Create the Crundi web app server.
 *
 * @param {{ config: object, claudeTerminals: object, claudeUi?: object, bot?: object, mcpDispatch?: function }} deps
 *   claudeUi — Claude chat-session manager (UI mode); optional
 *   bot — grammy Bot instance (for Telegram notifications from MCP tools)
 *   mcpDispatch — optional handler for MCP tool calls from stdio servers
 */
export function createWebApp({ config, claudeTerminals, claudeUi, bot, mcpDispatch, serverLogs, onServerLog, getChatId, setChatId }) {
  let server = null;
  let acmeServer = null;
  let wss = null;
  let voiceWss = null;
  let port = null;
  // Plain-HTTP loopback listener, only when TLS has taken the main port.
  let localPort = null;
  let localServer = null;
  let tunnelUrl = null;

  // Internal API key for MCP stdio servers — persisted so it survives restarts
  // (otherwise .mcp.json files in project dirs become stale)
  const keyFile = join(config.dataDir, '.api-key');
  let internalApiKey;
  try {
    if (existsSync(keyFile)) {
      internalApiKey = readFileSync(keyFile, 'utf-8').trim();
    }
  } catch { /* ignore */ }
  if (!internalApiKey) {
    internalApiKey = randomBytes(32).toString('hex');
    try { writePrivateFile(keyFile, internalApiKey); } catch { /* ignore */ }
  }

  // Access tokens: token → { username, familyId, expiresAt }
  const tokens = new Map();
  // Refresh tokens: token → { username, familyId, expiresAt, used }
  // A "family" is one login. Rotation issues a new refresh token per use and
  // marks the old one used; presenting a used token means it leaked, so the
  // whole family is revoked rather than just that token.
  const refreshTokens = new Map();

  // Refresh tokens outlive the process, or every restart logs everyone out -
  // which on a server you reach from a phone means finding a terminal. Only the
  // REFRESH tokens are persisted: access tokens last 15 minutes and the client
  // renews on a 401 by itself, so this restores the login without putting a
  // long-lived bearer token on disk. 0600, same as the credentials themselves.
  const sessionFile = join(config.dataDir, 'sessions.json');
  let forwardKey = '';   // signs the forward cookie; persisted with the sessions
  const families = new Map();   // familyId -> { username, createdAt, lastSeenAt, userAgent, ip, device? }
  // One-time codes that let a phone become a signed-in device. See pairing.js.
  const pairing = createPairing();
  // Apps signing in through the browser (src/app-login.js).
  const appLogins = createAppLogins();

  /**
   * Would anything bring this process back if it stopped?
   *
   * systemd sets INVOCATION_ID for the processes it starts. Without a manager,
   * "restart" would just be "stop", so the button is not offered at all rather
   * than taking the server down on someone who cannot reach a terminal - which
   * is the exact situation the button exists for.
   */
  function canRestart() {
    return !!process.env.INVOCATION_ID && !process.versions.electron;
  }

  function saveSessions() {
    try {
      const now = Date.now();
      const out = [];
      for (const [t, e] of refreshTokens) if (now < e.expiresAt) out.push([t, e]);
      const tmp = sessionFile + '.tmp';
      writeFileSync(tmp, JSON.stringify({ refreshTokens: out, forwardKey, families: [...families] }), { mode: 0o600 });
      renameSync(tmp, sessionFile);
    } catch (err) {
      // Not fatal: the worst case is the old behaviour, a logout on restart.
      console.warn('[webapp] Could not save sessions:', err.message);
    }
  }

  function loadSessions() {
    try {
      if (!existsSync(sessionFile)) return;
      const d = JSON.parse(readFileSync(sessionFile, 'utf-8'));
      // Same key across restarts, or every forward cookie already out there
      // would stop verifying — which is the bug this replaced.
      if (typeof d.forwardKey === 'string' && /^[a-f0-9]{64}$/.test(d.forwardKey)) forwardKey = d.forwardKey;
      for (const [fid, meta] of (d.families || [])) if (fid && meta) families.set(fid, meta);
      const now = Date.now();
      let restored = 0;
      for (const [t, e] of (d.refreshTokens || [])) {
        if (e && e.expiresAt > now) { refreshTokens.set(t, e); restored++; }
      }
      if (restored) console.log(`[webapp] Restored ${restored} sign-in(s) across the restart`);
    } catch (err) {
      console.warn('[webapp] Could not read stored sessions:', err.message);
    }
  }
  loadSessions();

  // Temporary file shares: token → { filePath, filename, expiresAt }
  const sharedFiles = new Map();
  let shareCleanupTimer = null;

  function cleanExpiredShares() {
    const now = Date.now();
    for (const [tok, entry] of sharedFiles) {
      if (now >= entry.expiresAt) sharedFiles.delete(tok);
    }
  }

  function shareFile(filePath, ttlMinutes = 30) {
    const tok = randomBytes(32).toString('hex');
    sharedFiles.set(tok, {
      filePath,
      filename: basename(filePath),
      expiresAt: Date.now() + ttlMinutes * 60 * 1000,
    });
    if (!shareCleanupTimer) {
      shareCleanupTimer = setInterval(cleanExpiredShares, 60_000);
      shareCleanupTimer.unref?.();
    }
    return tok;
  }

  /** A link that opens one inbox item on the page, or '' with no public URL. */
  function inboxWebLink(id) {
    const base = publicBaseUrl({ tunnelUrl, tlsMode: config.tlsMode, tlsDomain: config.tlsDomain, tlsPort: config.tlsPort, port });
    return base ? `${base}/#inbox/${encodeURIComponent(id)}` : '';
  }

  function getFileShareUrl(token) {
    const base = publicBaseUrl({ tunnelUrl, tlsMode: config.tlsMode, tlsDomain: config.tlsDomain, tlsPort: config.tlsPort, port });
    if (!base) return null;
    return base + '/dl/' + token;
  }

  // ─── Google / GitHub sign-in (src/auth-oauth.js) ───
  // The callback URL has to match what the owner registered at the provider
  // exactly, so it is built from the one public address, never from whatever
  // host a request happened to arrive on.
  const oauth = createOAuth();
  function oauthCallbackUrl(provider) {
    const base = publicBaseUrl({ tunnelUrl, tlsMode: config.tlsMode, tlsDomain: config.tlsDomain, tlsPort: config.tlsPort, port });
    return base ? base + oauthCallbackPath(provider) : '';
  }

  let htmlCache = getWebappHtml(config.botUsername || '', APP_VERSION);
  // The compact chat page borrows the main page's palette, so it is built
  // from the main page and rebuilt whenever that is.
  let chatPageCache = '';
  function chatPageHtml() {
    if (!chatPageCache) {
      const root = /:root\s*\{[^}]*\}/.exec(htmlCache);
      chatPageCache = getChatPageHtml({
        version: APP_VERSION,
        rootCss: root ? root[0] : '',
        dsCss: DS_CSS,
        // The chat's own stylesheet (src/design-system/chat-*.css), which the chat body no longer injects.
        chatCss: CHAT_CSS,
        // The main page's icon set, so the header and its "…" list draw the same flat icons.
        icons: iconPathsFromPage(htmlCache),
        tag: (file) => {
          if (file === 'crundi-icons.js') return iconsJs().tag;
          try { const st = statSync(join(VENDOR_DIR, file)); return Math.floor(st.mtimeMs).toString(36) + '-' + st.size.toString(36); } catch { return APP_VERSION; }
        },
      });
    }
    return chatPageCache;
  }

  // /vendor/crundi-icons.js (src/design-system.js iconsScript): the main page's icon set as a script, built
  // once per page build and named by a hash of what it holds.
  let iconsJsCache = null;
  function iconsJs() {
    if (!iconsJsCache || iconsJsCache.from !== htmlCache) {
      const body = iconsScript(iconPathsFromPage(htmlCache));
      iconsJsCache = { from: htmlCache, body, tag: createHash('sha256').update(body).digest('hex').slice(0, 12) };
    }
    return iconsJsCache;
  }

  // The design system's dev pages share the main page's first token block and
  // its icon set, so they are built from the main page as the chat page is.
  let devStyleCache = '';
  function devStyleHtml() {
    if (!devStyleCache) {
      const root = /:root\s*\{[^}]*\}/.exec(htmlCache);
      devStyleCache = getStylePageHtml({
        rootCss: root ? root[0] : '', dsCss: DS_CSS, widgetsCss: WIDGETS_CSS, icons: iconPathsFromPage(htmlCache), version: APP_VERSION,
        tag: (file) => { try { const st = statSync(join(VENDOR_DIR, file)); return Math.floor(st.mtimeMs).toString(36) + '-' + st.size.toString(36); } catch { return APP_VERSION; } },
      });
    }
    return devStyleCache;
  }
  let devLayoutCache = '';
  function devLayoutHtml() {
    if (!devLayoutCache) {
      const root = /:root\s*\{[^}]*\}/.exec(htmlCache);
      devLayoutCache = getLayoutPreviewHtml({ rootCss: root ? root[0] : '', dsCss: DS_CSS, icons: iconPathsFromPage(htmlCache), version: APP_VERSION });
    }
    return devLayoutCache;
  }

  // ─── Auth: Telegram Login Widget ───

  /**
   * Validate Telegram Login Widget data.
   * https://core.telegram.org/widgets/login#checking-authorization
   */
  function validateTelegramLogin(data) {
    if (!data || !data.hash) return { valid: false, error: 'Missing hash' };

    const { hash, ...rest } = data;
    // Build check string: sorted key=value pairs
    const checkString = Object.keys(rest).sort()
      .map(k => `${k}=${rest[k]}`).join('\n');

    // secret = SHA256(bot_token)
    const secret = createHash('sha256').update(config.botToken).digest();
    const computed = createHmac('sha256', secret).update(checkString).digest('hex');

    if (computed !== hash) return { valid: false, error: 'Invalid hash' };

    // Check auth_date not too old (1 hour)
    const authDate = parseInt(data.auth_date, 10);
    if (authDate && (Date.now() / 1000 - authDate) > 3600) {
      return { valid: false, error: 'Auth data expired' };
    }

    // Check authorized user.
    //
    // The signature above proves Telegram vouched for this username; this
    // decides what the username is worth here. Two answers now: the owner, or
    // a current collaborator. A lapsed collaborator falls through to the same
    // refusal a stranger gets, which is the point of checking the record
    // rather than a list of names.
    const who = data.username?.toLowerCase();
    const allowed = config.allowedUsername.replace(/^@/, '').toLowerCase();
    if (who && who === allowed) return { valid: true, user: data, collab: null };

    const collabKey = who ? collaborators.identityByTelegram(who) : null;
    if (collabKey) return { valid: true, user: data, collabKey };

    return { valid: false, error: 'Unauthorized user' };
  }

  /** Drop every token belonging to one login. Used on logout and on reuse detection. */
  function revokeFamily(familyId, why = '') {
    // Logged, with the reason, because "why was I signed out?" is otherwise
    // unanswerable: a sign-out, a revocation from another device and a
    // refresh token taken for stolen all used to read the same here.
    const m = families.get(familyId);
    console.log(`[webapp] Revoked session ${String(familyId).slice(0, 8)}`
      + (m?.device?.name ? ` on paired device "${m.device.name}"` : '')
      + (m?.ip ? ` (${m.ip})` : '') + (m?.userAgent ? ` ${m.userAgent.slice(0, 40)}` : '')
      + (why ? `: ${why}` : ''));
    // A paired device holds more than one login (the page and the background
    // code each have their own, see pairDevice). Cutting off the device means
    // all of them: leaving one behind would leave the phone signed in.
    const gone = new Set([familyId]);
    if (m?.device?.id) for (const [fid, f] of families) if (f.device?.id === m.device.id) gone.add(fid);
    for (const [t, e] of tokens) if (gone.has(e.familyId)) tokens.delete(t);
    for (const [t, e] of refreshTokens) if (gone.has(e.familyId)) refreshTokens.delete(t);
    for (const fid of gone) families.delete(fid);
    saveSessions();   // a revoked login must not come back on restart
    // What it has open was let in once, when it connected, and would go on hearing everything and typing in terminals.
    for (const client of [...sseClients]) if (gone.has(client.family)) { sseClients.delete(client); try { client.res.end(); } catch { /* gone */ } }
    for (const ws of [...(wss ? wss.clients : []), ...(voiceWss ? voiceWss.clients : [])]) if (gone.has(ws.family)) { try { ws.close(1008, 'Signed out'); } catch { /* closing */ } }
    // A phone that has been cut off must stop being told things as well.
    if (m?.device?.id) mobilePush.removeDevice(m.device.id);
  }

  /** Every sign-in still able to authenticate, newest activity first. */
  function listSessions(currentFamilyId, collabKey = '') {
    const live = new Set();
    // A collaborator sees, and can end, only their own sign-ins: the owner's devices, addresses and browsers are not
    // theirs to read, and "sign out everywhere else" must not sign the owner out. The owner sees every one, as before.
    const theirs = (e) => !collabKey || (e.collabKey || '') === collabKey;
    for (const [, e] of tokens) if (theirs(e)) live.add(e.familyId);
    for (const [, e] of refreshTokens) if (theirs(e)) live.add(e.familyId);
    const out = [];
    // A paired device is ONE row however many logins it holds: its page login
    // stands for it, unless only another is left, or the caller is one of them.
    const shown = new Map();   // device id -> family id
    for (const fid of live) {
      const d = families.get(fid)?.device;
      if (!d?.id) continue;
      const have = shown.get(d.id);
      const better = !have || fid === currentFamilyId
        || (have !== currentFamilyId && d.role === 'page' && families.get(have)?.device?.role !== 'page');
      if (better) shown.set(d.id, fid);
    }
    for (const fid of live) {
      const m = families.get(fid) || {};
      if (m.device?.id && shown.get(m.device.id) !== fid) continue;
      out.push({
        id: fid,
        current: fid === currentFamilyId,
        device: m.device ? { id: m.device.id, name: m.device.name, platform: m.device.platform } : null,
        username: m.username || '',
        createdAt: m.createdAt || 0,
        lastSeenAt: m.lastSeenAt || 0,
        userAgent: m.userAgent || '',
        ip: m.ip || '',
      });
    }
    out.sort((a, b) => (b.current - a.current) || (b.lastSeenAt - a.lastSeenAt));
    return out;
  }

  /**
   * Mint an access/refresh pair. `familyId` continues an existing login (on
   * rotation); omitting it starts a new one.
   *
   * @returns {{ token: string, refreshToken: string, expiresIn: number }}
   */
  function createSession(username, familyId = randomBytes(16).toString('hex'), req = null, collabKey = '', device = null, parent = '') {
    const now = Date.now();
    const token = randomBytes(32).toString('hex');
    const refreshToken = randomBytes(32).toString('hex');
    // collabKey rides on BOTH tokens so a refresh cannot quietly promote a
    // collaborator to an owner session: the new access token is minted from
    // the refresh record, and the record remembers which it was.
    // `parent` is the refresh token this pair was renewed from, when it was.
    // The first time either of the pair is used, the parent learns that its
    // answer arrived (see answerArrived and the replay rule in rotateRefresh).
    tokens.set(token, { username, familyId, expiresAt: now + ACCESS_TTL_MS, collabKey, ...(parent ? { parent } : {}) });
    refreshTokens.set(refreshToken, { username, familyId, expiresAt: now + REFRESH_TTL_MS, used: false, collabKey, ...(parent ? { parent } : {}) });
    // Remember enough about the sign-in to recognise it in a list later. "A
    // session" tells you nothing; "Chrome on Android, from this address, last
    // seen an hour ago" is something you can decide about.
    const prev = families.get(familyId);
    families.set(familyId, {
      username,
      createdAt: prev?.createdAt || now,
      lastSeenAt: now,
      userAgent: req ? String(req.headers['user-agent'] || '').slice(0, 200) : (prev?.userAgent || ''),
      ip: req ? clientIp(req) : (prev?.ip || ''),
      // Carried across every rotation, or a paired phone would turn back into
      // an anonymous session the first time it renewed.
      ...((device || prev?.device) ? { device: device || prev.device } : {}),
    });
    saveSessions();
    return { token, refreshToken, expiresIn: Math.floor(ACCESS_TTL_MS / 1000) };
  }

  /**
   * Turn a claimed pairing code into a signed-in device.
   *
   * Two logins, not one. Refresh tokens rotate, and replaying a spent one
   * cuts the login off (rotateRefresh). The page inside the app and the code
   * that answers a notification with no page open would each hold a copy and
   * each rotate it, which is exactly that replay. So each gets its own, tied
   * together by the device id so they are listed and revoked as one.
   */
  function pairDevice(who, deviceInfo, req) {
    const d = cleanDevice(deviceInfo);
    const id = randomBytes(8).toString('hex');
    const login = (role) => createSession(who.username, undefined, req, who.collabKey || '', { id, name: d.name, platform: d.platform, role });
    console.log(`[webapp] Paired device "${d.name}"${d.platform ? ` (${d.platform})` : ''} for ${who.username}`);
    return { device: { id, name: d.name, platform: d.platform }, sessions: { page: login('page'), background: login('background') } };
  }

  /** Best guess at who is calling, honouring the proxy header Crundi sits behind. */
  function clientIp(req) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return (fwd || req.socket?.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 45);
  }

  /**
   * Who is renewing, in a few words, for the log: address, what kind of
   * client, and which page of ours it was on. A web page's renewal carries a
   * Referer, which tells the phone's main window ("/") from a bubble
   * ("/chat/…"); the phone app's own renewals say so in X-Crundi-Page.
   */
  function renewer(req) {
    if (!req) return 'unknown';
    const c = clientVersion.identifyClient(req);
    let page = String(req.headers['x-crundi-page'] || '').slice(0, 20);
    if (!page) {
      try { page = new URL(String(req.headers.referer || '')).pathname.startsWith('/chat/') ? 'bubble page' : 'main page'; } catch { page = ''; }
    }
    return [clientIp(req), c.kind ? c.kind + (c.version ? ' ' + c.version : '') : 'browser', page].filter(Boolean).join(', ');
  }

  /** Back-compat shim: callers that only need an access token. */
  function createToken(username) { return createSession(username).token; }

  /**
   * Exchange a refresh token for a fresh pair, rotating it.
   *
   * @returns {{ ok: true, token, refreshToken, expiresIn } | { ok: false, error: string }}
   */
  /** A token from a renewal has been used: whoever renewed did get the answer. */
  function answerArrived(entry) {
    if (!entry.parent) return;
    const spent = refreshTokens.get(entry.parent);
    if (spent) spent.answered = true;
    delete entry.parent;   // said once; nothing more to say
  }

  function rotateRefresh(rt, req = null) {
    const entry = rt && refreshTokens.get(rt);
    if (!entry) return { ok: false, error: 'Invalid refresh token' };
    if (entry.used) {
      // A replay is EITHER a leaked token being exercised, OR two tabs racing.
      // The second is common and innocent: each tab holds its own copy of the
      // refresh token, so when one rotates, the other's copy is instantly
      // stale — and returning to that tab replays it. Revoking the family
      // there logs the user out of everything for doing nothing.
      //
      // So a replay moments after the rotation is treated as the race it
      // almost certainly is: issue a fresh pair for the same login. A replay
      // later — the shape an actually-stolen token has — still cuts the login.
      const age = Date.now() - (entry.usedAt || 0);
      const sid = String(entry.familyId).slice(0, 8);
      // Every replay is logged with who spent the token and who brought it
      // back, so a phone signed out "for nothing" can be traced to its cause
      // (two pages of the app, a lost answer, a network handover) instead of
      // guessed at.
      const story = `spent ${(age / 1000).toFixed(1)}s earlier by ${entry.spentBy || 'unknown'}, presented again by ${renewer(req)}`;
      if (entry.usedAt && age <= REPLAY_GRACE_MS) {
        console.log(`[webapp] Renewal race in session ${sid}: ${story}; answered with a fresh pair`);
        return { ok: true, ...createSession(entry.username, entry.familyId, req, entry.collabKey || '', null, rt) };
      }
      // A third case, and the one that signed a phone out for nothing: the
      // renewal was asked for and the ANSWER never arrived (the network went
      // as it was sent; a phone moving between Wi-Fi and mobile data does
      // this). The client still holds the spent token, because it was never
      // given another, and offers it again whenever it is next online, which
      // can be long after the grace above. What tells this from a theft is
      // that nothing the renewal issued has ever been used. If the pair had
      // reached its owner it would have been used at once; an unused pair
      // means there is no second holder to protect. So the login carries on.
      // The moment a pair IS used, the spent token is marked answered, and
      // any later replay of it is cut off as before.
      if (entry.answered === false) {
        console.log(`[webapp] A renewal for session ${sid} was asked for again (${story}); its first answer was never used, so it is answered again`);
        return { ok: true, ...createSession(entry.username, entry.familyId, req, entry.collabKey || '', null, rt) };
      }
      revokeFamily(entry.familyId, `a spent refresh token was presented again (${story}; ${entry.answered ? 'the pair it was swapped for had been used' : 'from before answers were tracked'})`);
      return { ok: false, error: 'Refresh token reused' };
    }
    if (Date.now() >= entry.expiresAt) {
      refreshTokens.delete(rt);
      return { ok: false, error: 'Refresh token expired' };
    }
    // Kept (not deleted) with used=true so a later replay is distinguishable
    // from an unknown token and can trip the revocation above. Swept once it
    // passes expiresAt.
    entry.used = true;
    entry.usedAt = Date.now();   // how the grace above tells a race from a theft
    entry.spentBy = renewer(req);   // for the log, if it is ever presented again
    // Not yet known to have arrived. Written out as false, not left unset:
    // tokens spent before this rule existed carry no such field, and those
    // keep the strict treatment rather than being taken for unanswered.
    entry.answered = false;
    answerArrived(entry);
    // createSession saves, which also records this one as spent - so a replay
    // after a restart is still caught and still revokes the family.
    // A collaborator whose time ran out must not be able to refresh their way
    // into another 15 minutes; active() is the same check the request gate makes.
    if (entry.collabKey && !collaborators.liveByIdentity(entry.collabKey).length) {
      revokeFamily(entry.familyId, 'the collaborator access ended');
      return { ok: false, error: 'That collaborator access has ended' };
    }
    return { ok: true, ...createSession(entry.username, entry.familyId, req, entry.collabKey || '', null, rt) };
  }

  /** Spent refresh tokens are retained for replay detection; drop them at expiry. */
  function sweepTokens() {
    const now = Date.now();
    for (const [t, e] of tokens) if (now >= e.expiresAt) tokens.delete(t);
    for (const [t, e] of refreshTokens) if (now >= e.expiresAt) refreshTokens.delete(t);
    saveSessions();
  }
  const tokenSweepTimer = setInterval(sweepTokens, 60 * 60 * 1000);
  if (tokenSweepTimer.unref) tokenSweepTimer.unref();

  /**
   * Resolve a bearer token to a PRINCIPAL, or null.
   *
   * This used to return a boolean, which is why nothing downstream could tell
   * one caller from another. It now returns who is calling, because outside
   * collaborators need a different answer to "may I" than the owner does.
   */
  function checkAccess(tok) {
    const entry = tok && tokens.get(tok);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) { tokens.delete(tok); return null; }
    // A collaborator's access is time-boxed, and the box is checked HERE —
    // every request — rather than only at login. Otherwise revoking someone
    // would not take effect until their 15-minute access token happened to
    // lapse, and "revoked" has to mean now.
    //
    // The session is bound to the PERSON, not to one invitation, and their
    // invitations are re-read on every request. So a project granted after
    // they signed in appears without a new login, and one revoked disappears
    // without waiting for anything.
    let who = null;
    if (entry.collabKey) {
      who = collaboratorPrincipal(entry.collabKey, entry.username);
      if (!who) { tokens.delete(tok); return null; }
    }
    // In memory only. "Last seen" is worth having in the session list, but not
    // worth a disk write per request; the periodic refresh persists it.
    const fam = families.get(entry.familyId);
    if (fam) fam.lastSeenAt = Date.now();
    answerArrived(entry);
    return who || { username: entry.username, role: ROLE_OWNER, collabKey: '', projects: [], roots: {} };
  }

  /** A collaborator as their accesses stand now, or null once they have none. */
  function collaboratorPrincipal(collabKey, username) {
    const invitations = collaborators.accessesOf(collabKey);   // one for each project, whatever old data holds
    if (!invitations.length) return null;
    const roots = {};
    for (const c of invitations) roots[c.project] = c.worktreePath;
    return {
      username,
      role: ROLE_COLLABORATOR,
      collabKey,
      name: invitations[0].name,
      projects: invitations.map(c => c.project),
      roots,
      // Soonest expiry across their invitations — what the UI counts down to.
      expiresAt: Math.min(...invitations.map(c => c.expiresAt || Infinity)),
      invitations: invitations.map(c => ({
        id: c.id, project: c.project, branch: c.branch,
        root: c.worktreePath, expiresAt: c.expiresAt,
        // When the access began, so their topbar can show how much of the
        // window has gone.
        createdAt: c.createdAt || 0,
      })),
    };
  }

  // ─── Forward cookie ───
  //
  // A forward lives on its own hostname, so the browser has no access token for
  // it: localStorage belongs to Crundi's origin, not to myapp.crundi.example.com.
  // A cookie scoped to the parent domain is the only thing that travels there.
  //
  // Deliberately a SEPARATE credential from the access token, and one the API
  // never looks at. validateToken reads the Authorization header and the token
  // query parameter and nothing else, so this cookie cannot be used to make an
  // authenticated Crundi API call from a forwarded page — which matters, since
  // those pages are running code we do not control.
  const FORWARD_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  // Long enough for a woken tab to replay a just-rotated token; far too
  // short to be a useful window for a stolen one.
  const REPLAY_GRACE_MS = 30 * 1000;

  // The forward cookie used to be a random string looked up in an in-memory
  // Map, minted only at sign-in. Two consequences, and between them they made
  // private forwards look broken to someone who was plainly signed in:
  //
  //   A restart emptied the Map. Sign-ins now survive restarts, so nobody signs
  //   in again — the browser kept sending a cookie the server no longer knew,
  //   and every private forward answered "sign in first" to a signed-in user
  //   with no way to fix it short of signing out and back in.
  //
  //   And it was never refreshed. Stay signed in past the 7 days and forwards
  //   stopped working while the app carried on fine.
  //
  // It is now signed rather than remembered: "<expiry>.<hmac>", verified by
  // recomputing. No server-side state, so a restart cannot invalidate it, and
  // it is re-issued below on any authenticated request.
  function forwardSecret() {
    if (!forwardKey) {
      forwardKey = randomBytes(32).toString('hex');
      saveSessions();
    }
    return forwardKey;
  }

  function signForward(expiresAt) {
    return createHmac('sha256', forwardSecret()).update(String(expiresAt)).digest('hex');
  }

  function mintForwardToken() {
    const exp = Date.now() + FORWARD_TTL_MS;
    return `${exp}.${signForward(exp)}`;
  }

  /** Attach the forward cookie to a successful sign-in response. */
  function setForwardCookie(res) {
    const base = forwards.baseDomain();
    if (!base) return;                     // no forward domain configured
    const token = mintForwardToken();
    const secure = tls.enabled() ? '; Secure' : '';
    res.setHeader('Set-Cookie',
      `crundi_fwd=${token}; Domain=.${base}; Path=/; Max-Age=${Math.floor(FORWARD_TTL_MS / 1000)}`
      + `; HttpOnly; SameSite=Lax${secure}`);
  }

  function hasForwardCookie(req) {
    const raw = req.headers.cookie;
    if (!raw) return false;
    const m = /(?:^|;\s*)crundi_fwd=(\d+)\.([a-f0-9]{64})/.exec(raw);
    if (!m) return false;                       // absent, or the old opaque form
    const exp = Number(m[1]);
    if (!Number.isFinite(exp) || Date.now() >= exp) return false;
    const want = Buffer.from(signForward(exp), 'utf8');
    const got = Buffer.from(m[2], 'utf8');
    // Compared in constant time: this is the check that decides whether a
    // stranger reaches an app that never expected to be public.
    return want.length === got.length && timingSafeEqual(want, got);
  }

  /** Add a Set-Cookie without clobbering one already on the response. */
  function appendSetCookie(res, cookie) {
    const prev = res.getHeader('Set-Cookie');
    const list = prev ? (Array.isArray(prev) ? prev : [String(prev)]) : [];
    res.setHeader('Set-Cookie', [...list, cookie]);
  }

  /**
   * A collaborator's forward cookie. Names the person and is signed; what it
   * opens is decided per request from their live invitations (see
   * forward-access.js), so it is safe to hand out for as long as the owner's.
   */
  function setCollabForwardCookie(res, collabKey) {
    const base = forwards.baseDomain();
    if (!base || !collabKey) return;
    const token = mintCollabForwardToken(forwardSecret(), collabKey, FORWARD_TTL_MS);
    const secure = tls.enabled() ? '; Secure' : '';
    appendSetCookie(res,
      `${COLLAB_FORWARD_COOKIE}=${token}; Domain=.${base}; Path=/; Max-Age=${Math.floor(FORWARD_TTL_MS / 1000)}`
      + `; HttpOnly; SameSite=Lax${secure}`);
  }

  // Forward requests come in bursts (a dev server's page pulls dozens of
  // assets), so a collaborator's projects and the service ports are looked up
  // at most every few seconds rather than per request. Short enough that a
  // revocation still takes effect almost at once.
  const FORWARD_LOOKUP_TTL_MS = 5000;
  const collabProjectsCache = new Map();   // person key -> { at, projects }
  let forwardServicesCache = { at: 0, list: [] };

  function projectsForCollab(key) {
    const hit = collabProjectsCache.get(key);
    if (hit && Date.now() - hit.at < FORWARD_LOOKUP_TTL_MS) return hit.projects;
    let projects = [];
    try { projects = collaborators.accessesOf(key).map(c => String(c.project || '').toLowerCase()); } catch { projects = []; }
    collabProjectsCache.set(key, { at: Date.now(), projects });
    if (collabProjectsCache.size > 200) collabProjectsCache.delete(collabProjectsCache.keys().next().value);
    return projects;
  }

  function servicesForForwards() {
    if (Date.now() - forwardServicesCache.at < FORWARD_LOOKUP_TTL_MS) return forwardServicesCache.list;
    let list = [];
    try { list = getAllServiceStatus().map(s => ({ alias: s.alias, tunnelPort: s.tunnelPort })); } catch { list = []; }
    forwardServicesCache = { at: Date.now(), list };
    return list;
  }

  /** Is this forward a collaborator's own: on the port of a service they created, and not in another project's name? */
  function theirForward({ collabKey, projects }, f) {
    return (projects || []).some(pj => (!f.project || f.project === pj)
      && listRegisteredForProject(pj).some(sv => Number(sv.tunnelPort) === Number(f.port) && sv.createdBy === collabKey));
  }

  /**
   * May a collaborator's forward ({ name, port, project }, the port of a service of theirs) take that name? A free
   * one, or their own: one on the same port and in the same project, or on another service of theirs.
   */
  function mayReplaceForward(who, { name, port, project }) {
    const had = forwards.list().find(f => f.host === name);
    return !had || ((!had.project || had.project === project) && Number(had.port) === Number(port)) || theirForward(who, had);
  }

  /**
   * May this request open this forward?
   *
   * The owner — by their forward cookie or any owner token — reaches every
   * forward, as before. A collaborator, whether by their own cookie or by
   * their access token, reaches only private forwards of their own projects.
   * The token case matters as much as the cookie: the old check accepted ANY
   * valid token, so a collaborator appending ?token= to a forward URL reached
   * every private forward on the machine.
   */
  function mayReachForward(req, fwd) {
    if (!fwd) return false;
    if (fwd.public) return true;
    if (hasForwardCookie(req)) return true;
    const p = validateToken(req);
    if (p && !isConfined(p)) return true;
    let projects = p && isConfined(p) ? (p.projects || []) : null;
    if (!projects) {
      const key = readCollabForwardToken(forwardSecret(), req.headers.cookie || '');
      if (key) projects = projectsForCollab(key);
    }
    if (!projects || !projects.length) return false;
    return collabMayReachForward({ fwd, projects, services: servicesForForwards() });
  }

  /**
   * The caller behind a request, or null.
   *
   * Returns a principal rather than a boolean. Every existing `!validateToken(req)`
   * still reads correctly, and the gate now has something to authorise against.
   */
  function validateToken(req) {
    // Authorization header (normal API calls)
    const auth = req.headers['authorization'];
    if (auth?.startsWith('Bearer ')) {
      const p = checkAccess(auth.slice(7));
      if (p) return p;
    }
    // Query param (WebSocket/SSE, which can't set headers). Long-lived sockets
    // are only authorized at connect; the client reconnects with a fresh token.
    const url = new URL(req.url, 'http://localhost');
    return checkAccess(url.searchParams.get('token'));
  }

  function extractToken(req) {
    const auth = req.headers['authorization'];
    if (auth?.startsWith('Bearer ')) return auth.slice(7);
    const url = new URL(req.url, 'http://localhost');
    return url.searchParams.get('token');
  }

  // ─── SSE ───
  const sseClients = new Set();

  // ─── Crundi's inbox (inbox-store.js, inbox-send.js) ───
  // Everything meant for the owner lands here first; copies then go to the
  // notification channels that are on. Created this early because factory
  // runs and schedules can have something to say as soon as they load.
  // convOf: a chat's Claude conversation id, so a chat that comes back under
  // a new id (resumed) keeps its inbox thread. claudeUi is a parameter of
  // createWebApp, so it is there already.
  const inbox = createInboxStore({ dataDir: config.dataDir, convOf: (id) => { try { return (claudeUi && claudeUi.meta && claudeUi.meta(id) || {}).sessionId || ''; } catch { return ''; } } });
  const ownerMsg = createOwnerMessenger({
    inbox,
    deliver: (text, meta, opts) => channels.deliver(text, meta, opts),
    labelOf: (id) => (channels.list().find((c) => c.id === id) || {}).label || id,
  });
  // Live to the owner's pages (never a collaborator's): the unread count, and
  // the new item when one was added.
  inbox.onChange((ev) => { try { broadcastOwnerSSE('inbox', ev); } catch { /* not up yet */ } });
  setTimeout(() => { inbox.sweepOrphans(); inbox.prune(); }, 20_000).unref?.();
  setInterval(() => inbox.prune(), 6 * 60 * 60 * 1000).unref?.();

  // ─── Homepool: the shared exit (src/homepool-service.js, docs/homepool.md) ───
  // Built here, started with the server (startHomepool), so a test that only
  // builds the app binds nothing. Requests from chats reach the owner like an
  // alert: in the inbox and on his channels.
  const homepool = createHomepoolService({
    dataDir: config.dataDir,
    // A dev instance: 7600-7699, outside the live server's 7480-7599
    // (docs/homepool.md), from config.js alone, which refuses an inherited
    // HOMEPOOL_PORT reaching the live range.
    basePort: Number(config.homepoolPort || (process.env.CRUNDI_DEV === '1' ? 0 : process.env.HOMEPOOL_PORT)) || (process.env.CRUNDI_DEV === '1' ? 7600 : 7480),
    publicUrl: () => publicBaseUrl({ tunnelUrl, tlsMode: config.tlsMode, tlsDomain: config.tlsDomain, tlsPort: config.tlsPort, port }) || '',
    notifyOwner: ({ title, body, chat }) => {
      // A chat waiting on this request: the channels get the needs-input line in the chat's own words
      // (waitingOn, 'chat-waiting-on'), then the details; the inbox keeps the title and the details.
      let w = null, t = null;
      try { t = chat && chat.id && claudeUi ? claudeUi.list().find((x) => x.id === chat.id) : null; w = t && t.waitingOn && t.waitingOn.kind === 'homepool' && t.waitingOn.words ? t.waitingOn : null; } catch { /* no chat: the alert as it was */ }
      const head = w ? `⏳ ${t.title || 'Claude'}${t.project ? ` (${folderWords(t.project)})` : ''}: ${w.words}` : '';
      return ownerMsg.tell({ kind: 'alert', title, text: body, chat: chat && chat.id ? chat : null, ...(head ? { channelText: head + '\n' + body } : {}), meta: { url: '/#homepool', ...(w ? { waitingOn: w } : {}) } });
    },
    chatInfo: (id) => {
      const t = claudeUi ? claudeUi.list().find((x) => x.id === id) : null;
      return t ? { title: t.longTitle || t.title || '', ...chatProject(t.project) } : null;
    },
  });
  // A homepool request from a chat is a card in that chat (capability
  // 'homepool-in-chat'): added when asked, patched when decided, wherever it
  // was decided; and an item in the approvals inbox while it waits.
  homepool.store.onChange((r) => {
    try { if (claudeUi && r && r.chatId && claudeUi.has(r.chatId)) claudeUi.emitHomepool(r.chatId, homepool.chatEntryOf(r)); } catch { /* the request still stands in Homepool */ }
    try { broadcastApprovals(); } catch { /* the inbox follows on its next change */ }
  });
  // With an Electron parent (the all-in-one install), its browser drawer's
  // homepool tabs reach us over IPC rather than a websocket.
  browserMod.setParentTunnel(createTunnelEndpoint({
    send: (b) => browserMod.sendParentTunnel(b),
    connectVia: (spec) => homepool.browserConnect({ ...spec, deviceId: process.env.CRUNDI_DEVICE_ID || '' }),
  }));
  // ─── Workers: PCs that join as workers (src/workers.js, specs/workers-protocol.md) ───
  // Owner only. Every change is pushed to the owner's pages (SSE "workers",
  // and {type:"workers"} on their websockets) so they refetch.
  const ownerSockets = new Set();
  // A job a chat started (worker_run) shows as a live card in that chat:
  // job id -> { chatId, entryId, last, timer }. Updated at most once a second;
  // its end at once.
  const jobCards = new Map();
  function jobCardView(id) {
    const v = workers && workers.jobs.view(id, 4096);
    return v ? { ...v, kind: 'worker-job' } : null;
  }
  function onJobUpdate(id, final) {
    const c = jobCards.get(id);
    if (!c || !claudeUi) return;
    const put = () => {
      c.timer = null; c.last = Date.now();
      const v = jobCardView(id);
      if (v) { const { kind, ...patch } = v; claudeUi.patchCard(c.chatId, c.entryId, patch); }
      if (final) jobCards.delete(id);
    };
    if (final) { clearTimeout(c.timer); put(); return; }
    if (c.timer) return;
    c.timer = setTimeout(put, Math.max(0, 1000 - (Date.now() - (c.last || 0))));
    c.timer.unref?.();
  }
  const workers = createWorkersService({
    dataDir: config.dataDir,
    serverVersion: APP_VERSION,
    log: (m) => console.log(m),
    onJob: (id, final) => onJobUpdate(id, final),
    // "Bring changes back" from a chat on a PC, as it goes and when it ends:
    // to every page and app of the owner (the chat page takes the one whose id
    // is its chat). What a dropped request missed, chat-pull-status answers.
    onPull: (chat, pull) => {
      try { broadcastOwnerSSE('pc-pull', { chat, pull }); } catch { /* not up yet */ }
      const text = JSON.stringify({ type: 'pc-pull', id: chat, pull });
      for (const s of ownerSockets) { try { if (s.readyState === 1) s.send(text); } catch { /* closing */ } }
    },
    // What Crundi keeps on a PC (a fresh report, a cleanup moving on): to every
    // page and app of the owner. What a dropped request missed,
    // worker-storage-status answers.
    onStorage: (id, storage) => {
      try { broadcastOwnerSSE('worker-storage', { id, storage }); } catch { /* not up yet */ }
      const text = JSON.stringify({ type: 'worker-storage', id, storage });
      for (const s of ownerSockets) { try { if (s.readyState === 1) s.send(text); } catch { /* closing */ } }
    },
    // What the rest of the server knows of a chat (or Claude terminal) whose
    // folder is on a PC: its title, whether it is open, parked or closed,
    // and the factory run that holds it.
    describeChat: (chat) => {
      const m = (claudeUi && claudeUi.meta(chat)) || (claudeTerminals && claudeTerminals.meta(chat)) || null;
      const parked = !m && panes.has(chat) ? panes.listParked().find(p => p.id === chat) : null;
      const out = { title: (m && (m.longTitle || m.title)) || (parked && (parked.longTitle || parked.title)) || '', state: m ? 'running' : (parked ? 'parked' : 'closed') };
      // A factory run's chat, open or not: a step that is parked or waits for
      // its PC is started again under the same id, in the same folder there.
      const f = m && m.factory && typeof m.factory === 'object' ? m.factory : null;
      const held = f && f.runId ? f : (factoryRunner && factoryRunner.runOfChat ? factoryRunner.runOfChat(chat) : null);
      if (held && held.runId) {
        const run = factoryRunner && factoryRunner.getRun(held.runId);
        out.factory = { run: held.runId, name: (run && run.cr && run.cr.title) || '', alive: !!(run && FACTORY_UNFINISHED.has(run.status)) };
      }
      return out;
    },
    // A cleanup the owner confirmed for a folder whose chat is running: the
    // chat is closed here first, the same way its close button does.
    endChat: async (chat) => {
      if (claudeUi && claudeUi.meta(chat)) await claudeUi.close(chat);
      else if (claudeTerminals && claudeTerminals.meta(chat)) await claudeTerminals.close(chat);
      try { panes.forget(chat); } catch { /* not a pane */ }
      broadcastState();
    },
    // A chat on a PC calls its tools here, as that chat (src/workers-chats.js).
    mcpApi: () => ({ url: (claudeUi && claudeUi.apiUrl) || '', key: internalApiKey }),
    onChange: () => {
      try { broadcastOwnerSSE('workers', {}); } catch { /* not up yet */ }
      for (const s of ownerSockets) { try { if (s.readyState === 1) s.send('{"type":"workers"}'); } catch { /* closing */ } }
      // A chat on a PC shows when its PC comes and goes ("PC offline").
      try { if (claudeUi?.remoteChanged?.()) broadcastState(); } catch { /* best effort */ }
      // And a terminal on a PC, the same way.
      try { if (claudeTerminals?.remoteChanged?.()) broadcastState(); } catch { /* best effort */ }
    },
  });
  // Chats on a PC (where: 'worker:<id>'): claude-ui starts them through the
  // worker launcher, and their work comes back at each turn end.
  claudeUi?.setRemote?.({ launch: (where, o) => workers.chats.launch(where, o), status: (where, id) => workers.chats.status(where, id) });
  claudeUi?.onTurnEnd?.((id) => workers.chats.onTurnEnd(id));
  // Terminal mode on a PC (and an Empty Shell there): the same chats underneath,
  // in a pseudo-terminal; brought back on demand only (chat-pull).
  claudeTerminals?.setRemote?.({ launch: (where, o) => workers.chats.launchPty(where, o), status: (where, id) => workers.chats.status(where, id) });

  let homepoolStarted = false;
  function startHomepool() {
    if (homepoolStarted || process.env.HOMEPOOL_DISABLE === '1') return;
    homepoolStarted = true;
    try { homepool.start(); } catch (err) { console.warn('[homepool] could not start:', err.message); }
  }

  // ─── Claude agent state (driven by Claude Code lifecycle hooks) ───
  // terminalId → 'working' | 'needs-input' | 'idle'. Liveness is the source of
  // truth: states are reconciled against the live terminal list (see
  // broadcastState), so a crash/force-close that never fires a Stop hook can't
  // leave a stale state.
  const agentStates = new Map();
  // Last event timestamp applied per terminal, so out-of-order hook deliveries
  // (independent short-lived processes under load) can't let a stale state win.
  const agentStateTs = new Map();
  const termWorkingSince = new Map();   // Claude terminal id -> when it last started working (the state's workingSince)
  // Per-event Telegram notification policy: 'always' | 'away' | 'never'.
  //   always → notify on every occurrence
  //   away   → notify only when no client is focused (see anyClientPresent)
  //   never  → don't notify
  // Persisted in .crundi-state.json under `notifyPrefs`; migrated from the old
  // boolean notifyAgentStatus and the interim notifyFinished/notifyNeedsInput.
  const NOTIFY_MODES = ['always', 'away', 'never'];
  const NOTIFY_DEFAULTS = {
    finished: 'away', needsInput: 'away',
    kanbanTask: 'never', kanbanSubtask: 'never',
    scheduleRun: 'away',
    serviceDown: 'always', serviceUp: 'away',
    // A watched forward whose port stopped answering, and came back.
    forwardDown: 'always', forwardUp: 'away',
    mindmapAdd: 'never', mindmapDelete: 'never',
    browserLaunch: 'never', browserStop: 'never',
    secretRequest: 'always',
    updateAvailable: 'away',
    scheduledChat: 'always',
    limitReset: 'always',
    // A collaborator's Claude waiting on the owner to allow something. "away"
    // by default: if the owner is looking at Crundi the inbox badge already
    // says so; if not, the collaborator is sitting blocked.
    collabPermission: 'away',
    // A factory run started, needs you (a question, a cap), finished or crashed.
    factory: 'always',
  };
  const notifyPrefs = { ...NOTIFY_DEFAULTS };
  try {
    const sf = join(config.dataDir, '.crundi-state.json');
    if (existsSync(sf)) {
      const st = JSON.parse(readFileSync(sf, 'utf-8')) || {};
      const saved = (st.notifyPrefs && typeof st.notifyPrefs === 'object') ? st.notifyPrefs : {};
      for (const k of Object.keys(NOTIFY_DEFAULTS)) {
        if (NOTIFY_MODES.includes(saved[k])) notifyPrefs[k] = saved[k];
      }
      // Migrate interim flat keys, then the original boolean (off → never).
      if (NOTIFY_MODES.includes(st.notifyFinished)) notifyPrefs.finished = st.notifyFinished;
      if (NOTIFY_MODES.includes(st.notifyNeedsInput)) notifyPrefs.needsInput = st.notifyNeedsInput;
      if (st.notifyAgentStatus === false && !st.notifyPrefs && !('notifyFinished' in st)) {
        notifyPrefs.finished = 'never'; notifyPrefs.needsInput = 'never';
      }
    }
  } catch { /* defaults */ }

  function persistNotifyPrefs() {
    try {
      const sf = join(config.dataDir, '.crundi-state.json');
      let st = {};
      try { if (existsSync(sf)) st = JSON.parse(readFileSync(sf, 'utf-8')) || {}; } catch { st = {}; }
      st.notifyPrefs = { ...notifyPrefs };
      delete st.notifyAgentStatus; delete st.notifyFinished; delete st.notifyNeedsInput; // superseded
      writeFileSync(sf, JSON.stringify(st), { mode: 0o600 });
    } catch { /* non-fatal */ }
  }

  // ─── Factories: runs of a workflow template (factory-runner.js) ───
  const lastFactoryStatus = new Map();
  const lastCardRun = new Map();
  // Created here because it needs the chat manager, notifications and the
  // event stream. Runs still going when Crundi stopped come back 'crashed'.
  const factoryRunner = claudeUi ? createFactoryRunner({
    dataDir: config.dataDir,
    agents: claudeUiAgents(claudeUi, { dataDir: config.dataDir }),
    // Steps on a PC (phase 5): pull a chat's work, find a PC, hear it come and go.
    workersApi: workers.workersApi,
    getProject: (alias) => getProjectUnscoped(alias),
    getFactory: (id) => factoryStore.getFactory(id),
    // The factory's secrets: a PIN typed at the start is checked here and its
    // value dropped at once; only the PIN is kept, in the runner's memory.
    unlockSecret: async (id, pin) => { const r = await secrets.decryptSecret(id, pin); return r.ok ? { ok: true, name: r.name, needsUpgrade: !!r.needsUpgrade } : { ok: false, error: r.error }; },
    secretMeta: (id) => secrets.getSecretMeta(id),
    // What a project can see: global, synced, and that project's own skills.
    listSkills: (project) => {
      const key = 'project:' + String(project || '').toLowerCase();
      try { return (skills.list().skills || []).filter(x => x.scope === 'global' || x.scope === 'synced' || x.scope === key).map(x => ({ name: x.name, description: x.description || '' })); }
      catch { return []; }
    },
    // Preview services the Director started from the run's worktree go with it.
    services: {
      under: (root) => {
        const r = resolve(root) + sep;
        return (listAllRegistered() || []).filter(x => x && x.cwd && (resolve(x.cwd) + sep).startsWith(r)).map(x => x.key);
      },
      remove: async (key) => { try { await deleteService(key); } catch { /* gone */ } setTimeout(broadcastState, 200); },
    },
    // Filed under the Director's chat on the phone (its bubble), and opening it.
    notify: (kind, run, text) => {
      try {
        const id = run && run.managerChatId;
        const meta = id ? { url: `/chat/${id}`, title: `Factory: ${run.factoryName}`, chat: { id, title: `Factory: ${run.factoryName}`, project: run.project || '', mark: markOf(run.project || '', run.factoryName) } } : {};
        notifyEvent('factory', text, meta);
        // A PC away too long holding a run's steps needs the owner's choice
        // (move them here, or wait): in the inbox even with factory pings off.
        if (kind === 'worker-away' && notifyPrefs.factory === 'never') ownerMsg.post({ kind: 'system', text, channelText: text, project: (run && run.project) || '', meta: { tag: 'factory-worker-away', ...(id ? { url: `/chat/${id}` } : {}) } });
      } catch { /* best effort */ }
      // A run started from a kanban card: the card follows the work.
      try {
        const card = run && run.trigger && run.trigger.cardId;
        if (card && kind === 'started') kanban.moveTask(run.project, card, 'in_progress');
        if (card && kind === 'merged') kanban.moveTask(run.project, card, 'done');
      } catch { /* the card may be gone */ }
    },
    onChange: (run) => {
      try { broadcastSSE('factoryRun', { id: run.id, project: run.project, status: run.status }); } catch { /* not up yet */ }
      try { tellPhonesFactory(run); } catch { /* the phone is a nicety */ }
      // The Director chat's waitingOn follows what the run waits on the person for (D4).
      try { if (run && run.managerChatId && claudeUi && claudeUi.factoryWaitsChanged) claudeUi.factoryWaitsChanged(run.managerChatId); } catch { /* a view */ }
      // Status changes reach the project badges through the state push.
      if (run && lastFactoryStatus.get(run.id) !== run.status + '|' + run.waitingOn) {
        lastFactoryStatus.set(run.id, run.status + '|' + run.waitingOn);
        try { setTimeout(broadcastState, 50); } catch { /* not up yet */ }
      }
      // A card's run line (capability 'kanban-card-run'): its board hears of a change to it.
      if (run && run.trigger && run.trigger.cardId) {
        const c = cardRun(run);
        const key = c.status + '|' + c.line + '|' + c.tone;
        if (lastCardRun.get(run.id) !== key) {
          lastCardRun.set(run.id, key);
          try { broadcastKanban(run.project); } catch { /* not up yet */ }
        }
      }
    },
  }) : null;
  try { factoryRunner && factoryRunner.load(); } catch (err) { console.error('[factory] could not load runs:', err.message); }
  // A full usage window pauses running factories; they carry on after it resets.
  try { factoryRunner && factoryRunner.watchUsage(() => usage.getUsage()); } catch { /* usage is optional */ }
  // Leftovers: forget worktrees whose folders are gone; delete old leftovers
  // if the person turned that on. At boot and every six hours.
  const factoryHousekeeping = async () => {
    if (!factoryRunner) return;
    try { const runs = factoryRunner.listRuns(); await factoryCleanup.prune(runs); await factoryCleanup.autoDelete({ runs, dataDir: config.dataDir }); }
    catch (err) { console.error('[factory] housekeeping:', err.message); }
  };
  setTimeout(factoryHousekeeping, 30_000).unref?.();
  // The provided factory templates, keeping only the skills this machine has.
  const providedTemplates = () => {
    let available = null;
    try { available = new Set((skills.list().skills || []).filter(x => x.scope === 'global' || x.scope === 'synced').map(x => x.name)); } catch { available = null; }
    return factoryTemplates({ available });
  };
  // Triggers: schedules, kanban cards, webhooks start runs by themselves.
  const factoryTriggers = createTriggerStore(config.dataDir);
  // A run a card starts is the owner's: it works as him, outside every sandbox, on the card's words. So only a card he
  // (or his own Claude) moves starts one; a collaborator's change to the board is a change to the board. The store calls
  // its listeners before it returns, so this is set for exactly that long.
  let collaboratorOnBoard = false;
  const onBoard = (isCollaborator, change) => { collaboratorOnBoard = isCollaborator; try { return change(); } finally { collaboratorOnBoard = false; } };
  // Scheduled chats started by a webhook; set by index.js (setScheduleHooks).
  let scheduleHooks = null;
  /** Is this browser one a collaborator with these projects may use? */
  const theirBrowser = (who, projects, key) => browserKeyIn(projects, key) && browserMod.openedBy(String(key), who) && browserMod.isOnServer(String(key));
  const triggerDispatch = factoryRunner ? createTriggerDispatcher({
    store: factoryTriggers,
    startRun: (a) => factoryRunner.startRun(a),
    activeRunFor: (p) => factoryRunner.activeRunFor(p),
    tellRun: (runId, x) => factoryRunner.tellFromTrigger(runId, x),
    cardsIn: (p, column) => kanban.getColumn(p, column).tasks.length,
    cardStatus: (p, id) => { const r = kanban.getTask(p, id); return r.ok && !r.task.deleted ? r.task.status : ''; },
    notify: (text) => { try { notifyEvent('factory', text, {}); } catch { /* best effort */ } },
  }) : null;
  if (triggerDispatch) {
    setInterval(() => { triggerDispatch.tick().catch(err => console.error('[factory] triggers:', err.message)); }, 20_000).unref?.();
    kanban.onStatusChange((project, card, status) => {
      if (collaboratorOnBoard) return;
      // Not from inside the kanban call: the move finishes first.
      setTimeout(() => triggerDispatch.onKanban(project, card, status).catch(err => console.error('[factory] kanban trigger:', err.message)), 0);
    });
  }
  setInterval(factoryHousekeeping, 6 * 3600_000).unref?.();

  // WebSocket connections that have reported the user is actively at the window
  // (window focused AND page visible). Used to skip the agent-status Telegram
  // ping when the user is already looking — they don't need a phone alert. Each
  // entry carries an expiry: the client refreshes it on a heartbeat, so a
  // silently-dropped socket's presence lapses instead of muting alerts forever.
  // A window left open on a LOCKED PC reports not-present (the OS lock drops
  // window focus → document.hasFocus() is false), so those still get the ping.
  const presentClients = new Map(); // ws → expiry epoch ms
  // Generous TTL vs the client's heartbeat (~25s): during a busy session the
  // client main thread janks (timers slip) and the WS flaps, so heartbeats get
  // delayed/dropped. A tight TTL would expire presence and leak "away" pings
  // while the user is actually here. ~6 missed beats of slack avoids that.
  const PRESENCE_TTL = 150_000;
  function anyClientPresent() {
    const now = Date.now();
    for (const [ws, exp] of presentClients) {
      if (ws.readyState === 1 && exp > now) return true;
      if (ws.readyState !== 1) presentClients.delete(ws); // tidy dead sockets
    }
    return false;
  }

  // ─── Parked panes (panes.js) ───
  // When someone was last at Crundi (a focused, visible window). Starts at boot:
  // a server that just came up has not seen anyone leave yet.
  let lastPresentAt = Date.now();
  // When someone was last AT each project: its page focused, visible, and
  // touched within the last few minutes. This is what parking goes by.
  //
  // "A focused window" alone is not somebody being there. A desktop app left
  // in front on a machine nobody is using kept every chat awake for a day
  // (reported with the laptop locked, which was supposed to drop focus and
  // evidently does not always). And one project being in use is no reason to
  // keep another project's idle chats running.
  const projectSeenAt = new Map();   // alias -> epoch ms
  let legacySeenAt = 0;              // pages from before this, which report no project
  const panesBootAt = Date.now();    // a server that just started has not seen anyone leave
  // Auto-park timeout in minutes: 0 = off, otherwise at least MIN_TIMEOUT_MIN.
  // Kept in the state file; absent means the default.
  function readAutoParkMinutes() {
    try {
      const f = join(config.dataDir, '.crundi-state.json');
      const st = existsSync(f) ? JSON.parse(readFileSync(f, 'utf-8')) || {} : {};
      if (st.autoParkMinutes === undefined) return DEFAULT_TIMEOUT_MIN;
      const n = Number(st.autoParkMinutes);
      return n === 0 ? 0 : Math.max(MIN_TIMEOUT_MIN, Number.isFinite(n) ? Math.round(n) : DEFAULT_TIMEOUT_MIN);
    } catch { return DEFAULT_TIMEOUT_MIN; }
  }
  let autoParkMinutes = readAutoParkMinutes();
  const panes = createPanes({
    dataDir: config.dataDir, claudeTerminals, claudeUi, readTranscriptHistory,
    getProject: (a) => getProjectUnscoped(a),
    timeoutMinutes: () => autoParkMinutes,
    // Heavy by size alone. A parked chat is old by definition; its age says
    // nothing about what resuming it costs.
    sessionWeight: (cwd, sid) => { const w = transcriptWeight(cwd, sid); return w ? { tokens: w.tokens, heavy: w.tokens >= HEAVY_TOKENS, model: w.model, mtimeMs: w.mtimeMs } : null; },
    // Per project, and by what the person is DOING, not only by a focused
    // window (see projectSeenAt). A page that predates this reports neither a
    // project nor activity, and counts for every project, as before.
    // A worktree's chat shows in its project's workbench too (next-4.md E): being at the project counts for it.
    awayFor: (ms, project) => Date.now() - Math.max(seenAtProject(projectSeenAt, project), legacySeenAt, panesBootAt) >= ms,
    terminalState: (id) => agentStates.get(id) || 'idle',
    onChange: () => broadcastState(),
    // Declared further down; only called from the tick, long after.
    keepAwake: (id) => { try { return !!chatSchedule.hasPendingFor(id); } catch { return false; } },
  });
  panes.start();
  // A pane's title, or who named it, changed (a rename by the person, an
  // automatic title, "Let Claude name it"): its record is written down now,
  // not at the next 30 s tick. A server killed three seconds after a rename
  // came back with Claude's older title, free to be renamed again.
  const saveTitles = () => { try { panes.snapshot(); } catch (err) { console.warn('[panes] could not save a title change:', err.message); } };
  claudeUi?.onTitle?.(saveTitles);
  claudeTerminals?.onTitle?.(saveTitles);

  // ─── Backups (backup.js) ───
  // Skills are files under the home directory and under each project; the store
  // only needs to know where the projects are. Unscoped on purpose: these
  // routes are the owner's, and a collaborator's worktree is not a project here.
  skills.configure({ getProject: getProjectUnscoped, projects: listProjects });

  // A scheduled backup that falls due while you are here waits (and says so)
  // until you have left; progress and results go to the owner's open pages.
  const backups = createBackups({
    isPresent: () => anyClientPresent(),
    awayFor: (ms) => {
      if (anyClientPresent()) { lastPresentAt = Date.now(); return false; }
      return Date.now() - lastPresentAt >= ms;
    },
    broadcast: (st) => broadcastOwnerSSE('backup', st),
    notify: (text) => { ownerMsg.post({ kind: 'system', text, channelText: text, meta: { tag: 'backup' } }); },
  });
  backups.start();

  /**
   * How this process gets started again, if anything will: systemd, pm2, or
   * the desktop app (which restarts its server when asked over IPC). Wider
   * than canRestart(), which predates the desktop app's support for it.
   */
  function restartMode() {
    // The native desktop client's own server (it restarts it on this message, as Electron does).
    if (process.env.CRUNDI_NATIVE_RUN === '1' && typeof process.send === 'function') return 'desktop';
    if (process.env.INVOCATION_ID && !process.versions.electron) return 'systemd';
    if (process.env.ELECTRON_RUN && typeof process.send === 'function') return 'desktop';
    if (process.env.pm_id !== undefined) return 'pm2';
    return '';
  }
  function restartSelf(why) {
    const mode = restartMode();
    if (!mode) return false;
    setTimeout(() => {
      console.log('[crundi] Restarting: ' + why);
      if (mode === 'desktop') { try { process.send({ type: 'restart-server' }); } catch { /* ignore */ } return; }
      if (mode === 'pm2') { process.kill(process.pid, 'SIGTERM'); return; }
      const child = spawn('sh', ['-c',
        'systemctl restart crundi 2>/dev/null || systemctl --user restart crundi 2>/dev/null || kill -TERM ' + process.pid],
        { detached: true, stdio: 'ignore' });
      child.unref();
    }, 1200);
    return true;
  }
  /** Start a restore in the background; once staged, restart to apply it. */
  function startRestore(args) {
    backups.restore(args).then((r) => {
      if (r.ok && restartSelf('applying a restored backup')) broadcastOwnerSSE('backup', { ...backups.status(), restarting: true });
    }).catch((err) => console.warn('[backup] Restore failed:', err.message));
  }

  // Telegram's hard limit. MarkdownV2 escaping ADDS characters, so a body that
  // fit before conversion can overflow after it.
  const TG_HARD_MAX = 4096;

  // telegramify-markdown double-escapes inside TABLE CELLS: it emits two
  // backslashes before a reserved character where it means one. Telegram
  // consumes backslashes in pairs, so the character is left bare and the whole
  // message is rejected with "Character '-' is reserved". Every other
  // construct escapes correctly; this is upstream and still in 1.3.3, the
  // current release.
  //
  // An EVEN run of backslashes before a reserved character is always wrong -
  // there is no valid MarkdownV2 in which it renders - so dropping one to make
  // the run odd is a safe repair, while a correct odd run is left alone.
  const TG_RESERVED = '_*[]()~`>#+-=|{}.!';
  const TG_ESCAPE_RUN = /(\\+)([_*[\]()~`>#+\-=|{}.!])/g;

  function repairDoubleEscapes(s) {
    return s.replace(TG_ESCAPE_RUN, (m, slashes, ch) =>
      (slashes.length % 2 === 0 ? slashes.slice(1) : slashes) + ch);
  }

  function toTelegramMarkdown(text) {
    let src = String(text);
    for (let i = 0; i < 4; i++) {
      const out = repairDoubleEscapes(telegramify(src, 'escape'));
      if (out.length <= TG_HARD_MAX) return out;
      src = src.slice(0, Math.floor(src.length * 0.7)) + '\n\n[…truncated, open Crundi for the rest]';
    }
    return repairDoubleEscapes(telegramify(src.slice(0, 1500), 'escape'));
  }

  // ─── Notification channels ───
  // Registered once here; notifyEvent fans out to whichever are enabled. Adding
  // another channel later means writing its send(), not touching call sites.
  //
  // Crundi's own inbox comes first and is always on. It is passive: things
  // are written to it (ownerMsg) BEFORE the copies go out, so deliver()
  // skips it. Listed so Settings shows where everything lands.
  channels.register({
    id: 'inbox',
    label: 'Crundi inbox',
    alwaysOn: true,
    passive: true,
    enabledByDefault: true,
    describe: () => 'Always on. Messages, pictures, files, questions and reports for you are kept here first.',
    send: async () => true,
  });
  channels.register({
    id: 'telegram',
    label: 'Telegram',
    enabledByDefault: true,
    available: () => !!(bot && getChatId && getChatId()),
    unavailableReason: () => (!bot
      ? 'No Telegram bot is configured.'
      : 'Send /start to your bot once so it knows where to reach you.'),
    describe: () => 'Messages to your Telegram chat.',
    send: async (text, meta = {}) => {
      const chatId = getChatId ? getChatId() : null;
      if (!chatId || !bot) return false;
      // Where the inbox copy can be opened, for the things Claude sent.
      const link = meta.inboxLink && meta.inboxId ? inboxWebLink(meta.inboxId) : '';
      if (link) text = `${text}\n\nIn Crundi's inbox: ${link}`;
      // A picture or a file kept in the inbox goes as itself; past Telegram's
      // bot limit (50 MB) or when the upload fails, as a line with a link.
      const att = meta.attach;
      if (att && (att.path || att.shareUrl)) {
        const caption = String(text).slice(0, 1024);
        try {
          const { InputFile } = await import('grammy');
          if (att.path && att.kind === 'photo') {
            await bot.api.sendPhoto(chatId, new InputFile(att.path, att.name), caption ? { caption } : undefined);
            return true;
          }
          if (att.path && att.size > 0 && att.size <= 49 * 1024 * 1024) {
            await bot.api.sendDocument(chatId, new InputFile(att.path, att.name), { caption: att.shareUrl ? `${caption}\nDownload (30 min): ${att.shareUrl}`.slice(0, 1024) : caption });
            return true;
          }
        } catch (err) {
          console.warn('[channels] Telegram could not attach the file, sending a line instead:', err.message);
        }
        await bot.api.sendMessage(chatId, att.shareUrl ? `${text}\nDownload (30 min): ${att.shareUrl}` : text);
        return true;
      }
      // Claude answers in markdown, which Telegram shows literally unless we
      // translate it into its own dialect. That parser is strict — one stray
      // character rejects the whole message — so a failure falls back to the
      // plain text rather than costing the user the notification.
      if (meta.markdown) {
        try {
          await bot.api.sendMessage(chatId, toTelegramMarkdown(text), { parse_mode: 'MarkdownV2' });
          return true;
        } catch (err) {
          console.warn('[channels] Telegram rejected the formatted message, sending plain:', err.message);
        }
      }
      await bot.api.sendMessage(chatId, text);
      return true;
    },
  });

  // The desktop app cannot receive Web Push: Electron's Chromium has no push
  // service behind it, so PushManager.subscribe never succeeds there. It does
  // hold a live socket to this server though, so the notification is simply
  // sent down that and shown natively by the app.
  channels.register({
    id: 'desktop',
    label: 'Desktop app',
    enabledByDefault: true,
    available: () => browserMod.hostSupports('notify'),
    unavailableReason: () => (browserMod.hasNativeHost()
      ? 'The attached desktop app is too old to show notifications. Update it.'
      : 'No Crundi desktop app is attached to this server.'),
    describe: () => 'Native notifications on the machine running the desktop app.',
    send: (text, meta = {}) => browserMod.notifyHost({
      title: meta.title || 'Crundi',
      body: String(text).slice(0, 400),
      // Where a click should take the app: the chat it is about. Only a chat
      // link is passed on; the app checks it again before using it.
      ...(typeof meta.url === 'string' && /^\/chat\/[A-Za-z0-9_-]{1,80}$/.test(meta.url) ? { url: meta.url } : {}),
    }),
  });

  channels.register({
    id: 'webpush',
    label: 'Browser notifications',
    enabledByDefault: false,
    available: () => webPush.subscriptions().length > 0,
    unavailableReason: () => 'No browser has been allowed to receive notifications yet.',
    describe: () => {
      const n = webPush.subscriptions().length;
      return n ? `${n} browser${n === 1 ? '' : 's'} subscribed.`
        : 'For browsers. The desktop app cannot do Web Push - use the Desktop app channel.';
    },
    send: (text, meta) => webPush.send(text, meta),
  });

  channels.register({
    id: 'mobile',
    label: 'Phone app',
    enabledByDefault: true,
    available: () => mobilePush.hasKey() && mobilePush.devices().length > 0,
    unavailableReason: () => (!mobilePush.hasKey()
      ? `This server has no push key yet. ${mobilePush.keyHelp()}`
      : 'No phone has been paired and allowed to receive notifications yet.'),
    describe: () => {
      const n = mobilePush.devices().length;
      return n ? `${n} phone${n === 1 ? '' : 's'} registered.` : 'Notifications in the Crundi app on your phone.';
    },
    send: (text, meta) => mobilePush.send(text, meta),
  });

  // The alert_user MCP tool: a push of its own kind that rings the phone, with
  // the server's limits on how often (see alert-user.js).
  const alerter = createAlerter({
    phone: () => {
      if (!mobilePush.hasKey()) return { ok: false, reason: `This server has no push key. ${mobilePush.keyHelp()}` };
      if (!mobilePush.devices().length) return { ok: false, reason: 'No phone is paired with this server and registered for notifications.' };
      if (!channels.isEnabled('mobile')) return { ok: false, reason: 'Phone notifications are turned off in Settings, Notifications.' };
      return { ok: true };
    },
    push: (text, meta) => mobilePush.send(text, meta),
    // No phone to ring: the alert lands in Crundi's inbox and goes out on
    // the other channels, so it always reaches the owner somewhere.
    deliver: async (text, meta, opts) => {
      const nl = String(text).indexOf('\n');
      const { results } = await ownerMsg.tell({
        kind: 'alert', title: nl < 0 ? text : String(text).slice(0, nl), text: nl < 0 ? '' : String(text).slice(nl + 1),
        chat: meta && meta.chat ? meta.chat : null, channelText: text, meta: meta || {}, deliverOpts: opts || {},
      });
      return [{ id: 'inbox', ok: true }, ...results];
    },
  });

  // Single entry point for every Telegram notification. Honors the per-event
  // policy ('always' | 'away' | 'never') and the presence gate for 'away'.
  function notifyEvent(key, message, meta = {}) {
    const mode = notifyPrefs[key];
    if (mode !== 'always' && mode !== 'away') return;   // 'never' / unknown
    // This chat just rang the phone with an urgent alert (alert_user). A
    // notification that sounds now, on the phone or in Telegram on the same
    // phone, would stop that ringing (Android plays one sound at a time), so
    // it goes to the phone app only, quietly: still listed, never heard.
    const hushed = meta.chat && meta.chat.id && alerter.hushing(meta.chat.id);
    // The ones that are for the owner rather than live state also land in
    // Crundi's inbox first (INBOX_EVENTS), whether or not anyone is here;
    // the copies follow the same rules as before.
    let kind = INBOX_EVENTS[key];
    if (kind === 'question' && meta.prompt) kind = 'permission';
    // A factory run's news belongs to its project, not to its Director's chat.
    const proj = String(meta.project || (meta.chat && meta.chat.project) || '').toLowerCase();
    const thread = key === 'factory' ? (proj ? 'project:' + proj : 'system') : '';
    const toInbox = (quiet) => ownerMsg.post({
      kind, text: message, chat: meta.chat || null, channelText: message, collapse: kind === 'system', thread, project: proj,
      meta: { tag: key, ...meta, ...(quiet ? { quiet: true } : {}) }, deliverOpts: quiet ? { only: ['mobile'] } : {},
    });
    if (hushed || (mode === 'away' && anyClientPresent())) {
      // The owner is here, so nothing needs to ping them. The phone app is
      // told all the same, marked quiet: its bubbles, its live card and its
      // list of what happened are kept from these, and a phone that only
      // heard of things while nobody was at a desk would have gaps in all
      // three. Quiet means shown without sound or vibration.
      if (kind) { toInbox(true); return; }
      channels.deliver(message, { tag: key, ...meta, quiet: true }, { only: ['mobile'] }).catch(() => { /* non-fatal */ });
      return;
    }
    if (kind) { toInbox(false); return; }
    // Fire and forget: a slow or dead channel must not hold up whatever was
    // being notified about.
    channels.deliver(message, { tag: key, ...meta }).catch(() => { /* non-fatal */ });
  }

  // Detect service start / crash-stop transitions, independent of any connected
  // UI (broadcastState early-returns when no SSE clients, but alerts matter most
  // when the user is away). Polled on an interval from start().
  const prevServiceStatus = new Map(); // key → last seen status
  function checkServiceTransitions() {
    let list;
    try { list = getAllServiceStatus(); } catch { return; }
    const seen = new Set();
    for (const s of list) {
      seen.add(s.key);
      const prev = prevServiceStatus.get(s.key);
      prevServiceStatus.set(s.key, s.status);
      if (prev === undefined || prev === s.status) continue; // baseline / no change
      const name = s.name || s.key;
      const proj = s.alias ? ` (${folderWords(s.alias)})` : '';
      if (s.status === 'running' && prev !== 'running') {
        notifyEvent('serviceUp', `▶️ Service "${name}"${proj} started.`);
      } else if (prev === 'running' && s.status !== 'running') {
        notifyEvent('serviceDown', `⏹️ Service "${name}"${proj} ${s.status === 'error' ? 'crashed' : 'stopped'}.`, s.alias ? { project: s.alias } : {});
      }
    }
    for (const k of [...prevServiceStatus.keys()]) if (!seen.has(k)) prevServiceStatus.delete(k);
  }

  // Watched forwards: the same warning a service gives when it stops. When a
  // container publishes the forward's port, Docker decides: down when that
  // container stops, or when its own health check says unhealthy. With no
  // container behind it (a dev server, a forward added by hand), down when
  // nothing answers on the port. Down only after two bad checks in a row, so
  // a restart does not set it off; up again on the first good one.
  const forwardHealth = new Map();   // host -> { up, fails }
  let forwardCheckBusy = false;
  async function checkForwardHealth(baseline = false) {
    if (forwardCheckBusy) return;
    forwardCheckBusy = true;
    try {
      const watched = forwards.list().filter((f) => f.watch);
      const keep = new Set(watched.map((f) => f.host));
      for (const h of [...forwardHealth.keys()]) if (!keep.has(h)) forwardHealth.delete(h);
      if (!watched.length) return;
      const owners = await dockerMod.portOwners().catch(() => null);
      await Promise.all(watched.map(async (f) => {
        const owner = owners && owners.get(Number(f.port));
        let answers, why;
        if (owner) {
          answers = owner.running && owner.health !== 'unhealthy';
          why = !owner.running ? `container ${owner.name} has stopped` : `container ${owner.name} is unhealthy (Docker health check)`;
        } else {
          answers = await dockerMod.isListening(f.port);
          why = `nothing is listening on port ${f.port}`;
        }
        const prev = forwardHealth.get(f.host);
        if (!prev || baseline) { forwardHealth.set(f.host, { up: answers, fails: answers ? 0 : 2 }); return; }
        if (answers) {
          if (!prev.up) console.log(`[forwards] ${f.host} is back${owner ? ` (container ${owner.name} running${owner.health ? ', ' + owner.health : ''})` : ` on port ${f.port}`}`);
          if (!prev.up) notifyEvent('forwardUp', `▶️ Forward "${f.host}" is back${owner ? `: container ${owner.name} is running${owner.health === 'healthy' ? ' and healthy' : ''}` : ` on port ${f.port}`}.`, { url: f.url });
          forwardHealth.set(f.host, { up: true, fails: 0 });
          return;
        }
        const fails = prev.fails + 1;
        if (prev.up && fails >= 2) {
          console.log(`[forwards] ${f.host} is down: ${why}`);
          notifyEvent('forwardDown', `⏹️ Forward "${f.host}" is down: ${why}.`, { url: f.url, ...(f.project ? { project: f.project } : {}) });
          forwardHealth.set(f.host, { up: false, fails });
          return;
        }
        forwardHealth.set(f.host, { up: prev.up, fails });
      }));
    } catch { /* checked again next round */ } finally { forwardCheckBusy = false; }
  }

  // Apply a hook-reported state for a terminal; notify on transitions to
  // done(idle)/needs-input. Unknown terminals are ignored.
  // Telegram's hard cap is 4096; leave room for the header and the notice.
  const TG_OUTPUT_MAX = 3500;

  /**
   * What to say when a session goes idle.
   *
   * For a CHAT session we can do better than "finished": the turn's final
   * assistant message is the answer itself, which is usually the whole reason
   * you wanted telling. Terminal cells are a PTY — there is no clean "final
   * message" to lift out of a screen buffer, so they keep the plain line.
   */
  function finishedMessage(term, name, proj) {
    if (term && term.kind === 'ui' && claudeUi && claudeUi.lastTurnOutput) {
      try {
        const out = claudeUi.lastTurnOutput(term.id);
        if (out) {
          const body = out.length > TG_OUTPUT_MAX
            ? out.slice(0, TG_OUTPUT_MAX) + '\n\n[…truncated, open Crundi for the rest]'
            : out;
          // Claude writes markdown, so say so and let each channel decide what
          // to do with it - Telegram renders it, plainer channels do not.
          return { text: `✅ ${name}${proj}\n\n${body}`, markdown: true };
        }
      } catch { /* fall through to the plain line */ }
    }
    // Nothing was said this turn (interrupted, or pure tool work) — the plain
    // line is honest; echoing an older message would read as a fresh answer.
    return { text: `✅ ${name} finished${proj}.`, markdown: false };
  }

  // ─── A chat's state, for the phone's live card ───
  // The phone shows a card for as long as Claude is working: a chip in the
  // status bar, a line per chat. For that it has to be told when a chat
  // STARTS working, which no notification says, and when it stops, even if
  // nobody is away to be pinged. So every change of a chat's state is sent to
  // the phones, sealed like any notification but marked silent: it draws the
  // card and makes no sound. It goes to phones only, never to Telegram or a
  // browser, which have nothing to draw it with.
  // A chat's mark, with the project's own icon where it has one. The letters
  // and colour are always there as well: they are what is drawn until the
  // picture has been fetched, and for ever where it cannot be.
  function iconUrlOf(project) {
    if (!project) return '';
    try { const p = getProjectUnscoped(project); return p && p.path ? projectIconUrl(p.alias || project, p.path, p.iconFile, ownIconOf(p.alias || project, config.dataDir)) : ''; } catch { return ''; }
  }
  // Look in the project's folder for its icon and keep the full path of what
  // is found. Done each time a chat is opened there: that is when somebody is
  // working in the project, so it is when an icon is most likely to have been
  // added or replaced, and it keeps the looking off every other path. A
  // project with its own icon (uploaded by the owner) is not looked in: its
  // own comes first, so there is nothing to find (project-icon-routes.js).
  const iconLookOpts = { getProject: (a) => getProjectUnscoped(a), dataDir: config.dataDir };
  function lookForIcon(project) {
    try { if (lookForProjectIcon(project, iconLookOpts)) broadcastState(); } catch { /* the letters are drawn */ }
  }
  // A project nobody has opened a chat in since this was added has never been
  // looked at. Look once, so its icon does not wait for a chat.
  function lookOnceForIcons(list) {
    try { if (lookOnceForProjectIcons(list, iconLookOpts)) broadcastState(); } catch { /* the letters are drawn */ }
    return list;
  }
  // A worktree's chat wears its project's colour and picture (docs/build/next-4.md A).
  const markAlias = (p) => (p && isWorktreeAlias(p) ? baseAlias(p) : p || '');
  function markOf(project, title) {
    const mark = chatMark(markAlias(project), title);
    const icon = iconUrlOf(markAlias(project));
    return icon ? { ...mark, icon } : mark;
  }

  const workingSince = new Map();   // chat id -> when this run of work began
  const onLiveCard = new Map();     // chat id -> the chat as last told to phones, while it is on a card
  function sendState(chat, state, since) {
    if (!channels.isEnabled('mobile')) return;
    mobilePush.send('', { tag: 'state', silent: true, state, since, url: `/chat/${chat.id}`, chat })
      .catch(() => { /* a missed card update is not worth a log line per turn */ });
  }
  function tellPhonesState(term, state, prev) {
    if (term.kind !== 'ui' || term.collaborator || term.background) return;
    // A factory's Director: its live card speaks for the whole run, so the
    // Director going idle while its team works does not take the card down.
    if (term.factory && term.factory.role === 'manager' && factoryRunner) {
      const run = factoryRunner.guardsChat(term.id);
      if (run) { tellPhonesFactory(run); return; }
    }
    if (state === prev) return;
    const active = state === 'working' || state === 'needs-input' || state === 'waiting';
    if (active && !workingSince.has(term.id)) workingSince.set(term.id, Date.now());
    const since = workingSince.get(term.id) || Date.now();
    const chat = liveChatOf(term);
    if (active) onLiveCard.set(term.id, chat); else { workingSince.delete(term.id); onLiveCard.delete(term.id); }
    sendState(chat, cardState(state, chat.waitingOn), since);
  }
  // The chat as a live card shows it. Optional fields, absent when there is
  // nothing (an older phone ignores them): icon, the chat's own { name, color }
  // ('chat-icons'); waitingOn, what it waits on in the chat's own words
  // ('chat-waiting-on'; the card's line ends with them).
  function liveChatOf(t) {
    return {
      id: t.id, title: t.longTitle || t.title || 'Chat', ...chatProject(t.project), mark: markOf(t.project || '', t.title),
      ...(t.icon ? { icon: t.icon } : {}),
      ...(t.waitingOn && t.waitingOn.words ? { waitingOn: t.waitingOn } : {}),
    };
  }
  // A chat that works but cannot go on without the owner (a homepool request
  // waiting for him, a PC that needs someone at it) is shown as needing him,
  // as the chat's own header shows the wait line in place of "Working".
  function cardState(state, w) {
    return state === 'working' && w && (w.kind === 'homepool' || w.kind === 'pc') ? 'needs-input' : state;
  }
  // A chat renamed, given an icon or waiting on something new while it is on
  // a card: the card was drawn with the old one and is redrawn only when the
  // state changes, which for a chat that works for hours is not soon. Tell the
  // phones again with what changed.
  function retitleLiveCards() {
    if (!onLiveCard.size || !claudeUi) return;
    let sessions = [];
    try { sessions = claudeUi.list(); } catch { return; }
    for (const [id, chat] of onLiveCard) {
      const t = sessions.find((x) => x.id === id);
      if (!t) continue;
      const next = liveChatOf({ ...t, project: t.project || chat.project });
      if (JSON.stringify(next) === JSON.stringify(chat)) continue;
      onLiveCard.set(id, next);
      const state = agentStates.get(id);
      if (state === 'working' || state === 'needs-input' || state === 'waiting') sendState(next, cardState(state, next.waitingOn), workingSince.get(id) || Date.now());
    }
  }
  // A chat closed while it was on a card never reports "idle": it is simply
  // gone. Say so for it, or its line would sit on the phone until it expired.
  function tellPhonesGone(sid) {
    const chat = onLiveCard.get(sid);
    workingSince.delete(sid);
    if (!onLiveCard.delete(sid) || !chat) return;
    sendState(chat, 'idle', Date.now());
  }

  function handleAgentState(tid, state, ts = 0) {
    // Terminal cells report via the lifecycle hook; UI (chat) cells report
    // straight off the stream-json message flow. Both land here so the status
    // dots and Telegram pings behave identically for either kind.
    const term = (claudeTerminals ? claudeTerminals.list().find(t => t.id === tid) : null)
      || (claudeUi ? claudeUi.list().find(s => s.id === tid) : null);
    if (!term) return;
    // Hook events come from independent, short-lived processes with no delivery
    // ordering. Under load (busy session + running services), Node startup jitter
    // can make a stale 'idle' arrive after a fresh 'working' and wrongly pin the
    // dot to idle. Ignore any report older than the last one applied here.
    const lastTs = agentStateTs.get(tid) || 0;
    if (ts && ts < lastTs) return;
    if (ts) agentStateTs.set(tid, ts);
    const prev = agentStates.get(tid);
    agentStates.set(tid, state);
    if (term.kind !== 'ui') { if (state !== 'working') termWorkingSince.delete(tid); else if (prev !== 'working') termWorkingSince.set(tid, ts || Date.now()); }
    if (state === 'working' || state === 'needs-input') limitWarmer.markActivity();
    tellPhonesState(term, state, prev);
    // 'waiting' (turn over, parked on a background trigger) is still a turn
    // ending, so it is normalised to 'idle' HERE ONLY — scheduling and pings
    // behave exactly as they did before the state existed. Normalising `prev`
    // too is what stops a later waiting -> idle from firing a second ping for
    // the same turn. The raw state is what gets broadcast to clients.
    const cur = state === 'waiting' ? 'idle' : state;
    const pv = prev === 'waiting' ? 'idle' : prev;
    // working -> idle is a turn ending. Edge-triggered off `prev` so a repeated
    // 'idle' report (hooks fire from independent processes) cannot fire twice.
    if (cur === 'idle' && pv === 'working' && term.project) {
      chatSchedule.onTurnEnd(term.project, term.id);
      if (term.kind !== 'ui' && isWorktreeAlias(term.project)) worktrees.changed(baseAlias(term.project), String(term.project).toLowerCase());
    }
    // A scheduled job reports through its own runner (scheduled-chat.js), which
    // already sends Claude's last reply when the run ends. Pinging here too sent
    // that same reply a second time. The runner clears the flag when it hands a
    // chat over to you, so a job left open pings normally from then on.
    // A collaborator's chat is their conversation, not the owner's: its turns
    // ending or waiting are not the owner's to be pinged about. What the owner
    // IS needed for arrives as its own message (collabPermission).
    if (cur !== pv && (cur === 'idle' || cur === 'needs-input') && !term.background && !term.collaborator) {
      const name = term.title || 'Claude';
      const proj = term.project ? ` (${folderWords(term.project)})` : '';
      // Which chat this is about, for a channel that can do something with
      // it: the phone app files the notification under that chat's bubble and
      // opens /chat/<id> from it. Only chats have that page; a terminal does not.
      const chat = term.kind === 'ui' ? liveChatOf(term) : null;
      const about = chat ? { chat, url: `/chat/${term.id}` } : {};
      // One permission request waiting: say what it is, so a phone can offer
      // Approve and Deny on the notification. With more than one the answer
      // would be ambiguous, so none is offered and the chat has to be opened.
      if (chat && cur === 'needs-input' && claudeUi && claudeUi.pendingFor) {
        const asks = claudeUi.pendingFor(term.id);
        if (asks.length === 1) about.prompt = asks[0];
      }
      // What it waits on, in the same words the chat shows (capability 'chat-waiting-on').
      const w = term.waitingOn && term.waitingOn.words ? term.waitingOn : null;
      if (cur === 'needs-input') notifyEvent('needsInput', w ? `⏳ ${name}${proj}: ${w.words}` : `⏳ ${name} needs your input${proj}.`, w ? { ...about, waitingOn: w } : about);
      else {
        const fin = finishedMessage(term, name, proj);
        notifyEvent('finished', fin.text, { markdown: fin.markdown, ...about });
      }
    }
    broadcastState();
  }

  // Pre-start the rolling 5-hour window while idle (opt-in). handleAgentState is
  // the single choke point every Claude session's activity passes through, so it
  // is the honest place to answer "has any real work happened lately?".
  // Constructed BEFORE the state subscription below: handleAgentState reads this
  // binding, and a session changing state in between would hit the const's
  // temporal dead zone.
  const limitWarmer = createLimitWarmer({
    getUsage: (opts) => usage.getUsage(opts || {}),
    isBusy: () => [...agentStates.values()].some(v => v === 'working' || v === 'needs-input'),
    // Declared below; only ever called from a ping, long after both exist.
    onMessage: (kind, text) => limitResets.offer(kind, text),
    onRollover: () => chatSchedule.onLimitReset(),
  });

  // Say something when a usage window rolls over. Polled rather than pushed:
  // nothing tells us a window reset, the timestamp simply passes.
  const limitResets = createLimitResetNotifier({
    getUsage: () => usage.getUsage({}),
    notify: (text, meta) => notifyEvent('limitReset', text, meta),
    // No point spending a usage request a minute on a message nobody has asked
    // for and nowhere to send it.
    // Detection is needed by more than the announcement now, so the poll is
    // skipped only when nothing at all is waiting on a rollover.
    enabled: () => (notifyPrefs.limitReset !== 'never' && channels.anyEnabled())
      || chatSchedule.hasPendingLimitReset(),
    // When the warmer is on it is about to write a line; hold the announcement
    // briefly for it. The ping can take up to 90s, so the wait has to cover
    // that — but it always ends, with the list.
    graceMs: () => (limitWarmer.status && limitWarmer.status().enabled ? 120_000 : 0),
    onRollover: (kind) => { if (kind === 'five') chatSchedule.onLimitReset(); },
  });

  // Deferred chat messages ("send this when the turn ends / the window resets").
  const chatSchedule = createChatSchedule({
    claudeUi,
    panes,
    getLatestUsage: () => usage.getLatestStored(),
    // Declared above, so this is only ever called long after both exist.
    // While the warmer is on it owns the limit-reset trigger and pushes through
    // onLimitReset(); the schedule's own detection is just the backstop for the
    // warmer being off or broken.
    warmerActive: () => !!(limitWarmer.status && limitWarmer.status().enabled),
  });

  // A scheduled message added, cancelled, sent or dropped: the owner's pages (the project's list) and every
  // live chat of that project (its composer's rows) hear of it at once (capability 'chat-schedule-events').
  chatSchedule.onChange((changed) => {
    const c = changed && typeof changed === 'object' ? changed : { projects: [], chats: [] };
    try { broadcastOwnerSSE('chat-schedule', { projects: c.projects || [], chats: c.chats || [] }); } catch { /* no page */ }
    try { if (claudeUi && claudeUi.emitSchedule) claudeUi.emitSchedule(c); } catch { /* a chat gone */ }
  });

  // Chat sessions push their agent state as it changes. These arrive in-order
  // from a single process, so no timestamp reordering guard is needed.
  if (claudeUi) claudeUi.onAnyStateChange((id, state) => handleAgentState(id, state, Date.now()));

  if (claudeUi) claudeUi.setFirstChatHandler((c) => collaborators.markBriefed(c.id));

  /**
   * Close collaborator chats whose invitation has been removed, revoked or has
   * expired. `alsoId` closes that invitation's chats even though its record
   * still exists — used just before removing it.
   */
  function closeLapsedCollaboratorChats(alsoId = '') {
    if (!claudeUi || !claudeUi.closeCollaboratorSessions) return 0;
    const closed = claudeUi.closeCollaboratorSessions(
      (c) => c.id !== alsoId && !!collaborators.active(c.id));
    if (closed.length) {
      console.log(`[crundi] Closed ${closed.length} chat(s) belonging to collaborator access that has ended`);
      broadcastState();
    }
    return closed.length;
  }

  // Expiry is a moment, not an event — nothing happens when a timestamp passes.
  // Checked each minute, so an open chat outlives its access by at most that.
  // A collaborator's services stop when their access does, like their chats.
  function stopLapsedCollaboratorServices() {
    for (const s of getAllServiceStatus()) {
      if (s.status !== 'running') continue;
      const reg = getRegistered(s.key);
      if (!reg || !reg.createdBy) continue;
      const stillIn = collaborators.liveByIdentity(reg.createdBy).some(c => c.project === reg.alias);
      if (stillIn) continue;
      console.log(`[crundi] Stopping ${s.key}: the collaborator who created it no longer has access`);
      try { stopService(s.key); } catch { /* next minute */ }
    }
  }

  // ─── A factory run on the phone's live card ───
  // The Director's chat carries the card: working while anyone on the team is,
  // "needs you" for a question, a limit, a crash, the result or the Director
  // talking to you, waiting while paused, gone when the run ends. Titled with
  // who is on it, so a glance says what the factory is doing.
  const factoryLiveSent = new Map();   // run id -> last state|title told to phones
  function tellPhonesFactory(run) {
    if (!run || !run.managerChatId || !channels.isEnabled('mobile')) return;
    const mgrState = (claudeUi && claudeUi.meta(run.managerChatId)?.state) || 'idle';
    const { state, title } = factoryLiveCard(run, mgrState);
    const key = state + '|' + title;
    if (factoryLiveSent.get(run.id) === key) return;
    factoryLiveSent.set(run.id, key);
    if (state === 'idle') factoryLiveSent.delete(run.id);
    const id = run.managerChatId;
    if (state !== 'idle' && !workingSince.has(id)) workingSince.set(id, Date.parse(run.createdAt) || Date.now());
    const since = workingSince.get(id) || Date.now();
    const chat = { id, title, project: run.project || '', mark: markOf(run.project || '', run.factoryName) };
    if (state !== 'idle') onLiveCard.set(id, chat); else { workingSince.delete(id); onLiveCard.delete(id); }
    sendState(chat, state, since);
  }

  const collabChatSweep = setInterval(() => {
    try { closeLapsedCollaboratorChats(); } catch { /* next minute */ }
    try { dropLapsedPush(); } catch { /* next minute */ }
    try { dropLapsedSignIns(); } catch { /* next minute */ }
    try { stopLapsedCollaboratorServices(); } catch { /* next minute */ }
  }, 60_000);
  if (collabChatSweep.unref) collabChatSweep.unref();
  if (claudeUi) claudeUi.onSessionGone((sid) => { approvals.dropSession(sid); broadcastApprovals(); tellPhonesGone(sid); });
  // A chat's suggested next message, for the phone: it is offered on that
  // chat's notification, where the chat page offers it above the message box.
  // Sent silently, like a change of state, and to phones only. An empty one
  // takes the offer away again (the suggestion was used or dismissed).
  if (claudeUi && claudeUi.onSuggestion) claudeUi.onSuggestion((sid, text) => {
    if (!channels.isEnabled('mobile')) return;
    const term = claudeUi.list().find((x) => x.id === sid);
    if (!term || term.collaborator || term.background) return;
    mobilePush.send('', {
      tag: 'suggestion', silent: true, suggestion: String(text || ''), url: `/chat/${sid}`,
      chat: { id: sid, title: term.longTitle || term.title || 'Chat', ...chatProject(term.project), mark: markOf(term.project || '', term.title) },
    }).catch(() => { /* not worth a log line */ });
  });

  // A card answered in the chat must leave the inbox at once, not whenever the
  // page next reconnects. Coalesced: one answer can clear several cards.
  // The chat abandoned a question it had escalated (its turn ended first).
  // Withdraw it from the inbox so a late Approve cannot wake a finished chat.
  if (claudeUi && claudeUi.onEscalationGone) claudeUi.onEscalationGone((approvalId) => {
    if (approvals.cancel(approvalId, 'system')) broadcastApprovals();
  });
  let apprBroadcastTimer = null;
  if (claudeUi && claudeUi.onPendingChange) claudeUi.onPendingChange(() => {
    if (apprBroadcastTimer) return;
    apprBroadcastTimer = setTimeout(() => { apprBroadcastTimer = null; broadcastApprovals(); }, 150);
  });

  // Token usage from collaborator chats. claude-ui stops the chat itself when
  // this reports "over"; here the count is recorded and the owner told once
  // per crossing (again only after the limit is raised or reset and crossed
  // again).
  const collabLimitNotified = new Set();
  let collabUsageStateTimer = null;
  const fmtTok = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n || 0));
  if (claudeUi && claudeUi.onCollaboratorUsage) claudeUi.onCollaboratorUsage((collab, tokens) => {
    const u = tokens > 0 ? collaborators.addUsage(collab.id, tokens) : collaborators.usageOf(collab.id);
    if (!u) return null;
    // Their topbar bar reads usage from state. Re-sent at most every 5s, not
    // on every message of a busy turn.
    if (tokens > 0 && !collabUsageStateTimer) {
      collabUsageStateTimer = setTimeout(() => { collabUsageStateTimer = null; broadcastState(); }, 5000);
      if (collabUsageStateTimer.unref) collabUsageStateTimer.unref();
    }
    if (u.over && !collabLimitNotified.has(u.identity)) {
      collabLimitNotified.add(u.identity);
      console.log(`[crundi] Collaborator ${u.name} reached their token limit (${u.used}/${u.limit})`);
      const said = `${u.name || 'A collaborator'} reached their token limit on ${collab.project} (${fmtTok(u.used)} of ${fmtTok(u.limit)}). Their chat was stopped. Raise it in Info → Outside collaborators.`;
      ownerMsg.post({ kind: 'system', text: said, channelText: said, project: collab.project || '', meta: { tag: 'collab-limit' } });
      broadcastState();
    } else if (!u.over) {
      collabLimitNotified.delete(u.identity);
    }
    return u;
  });

  // Permission prompts from a collaborator's chat become approvals for the
  // owner. The resolver closes the loop back to the CLI, which is still
  // blocked waiting on a control_response.
  if (claudeUi) claudeUi.onEscalation((e) => {
    const rec = approvals.add({
      kind: 'tool',
      collabId: e.collaborator?.id || '',
      collabKey: e.collaborator?.key || '',
      name: e.collaborator?.name || '',
      project: e.collaborator?.project || '',
      sessionId: e.sessionId,
      requestId: e.requestId,
      // A website request carries its host, so the inbox can offer to allow
      // it for the session or always, not just this once.
      payload: e.toolName === 'SandboxNetworkAccess' && e.input?.host ? { host: String(e.input.host).toLowerCase() } : null,
      title: e.toolName === 'SandboxNetworkAccess' && e.input?.host
        ? `Reach ${e.input.host} from ${e.collaborator?.project || 'a project'}`
        : `${e.displayName || e.toolName} in ${e.collaborator?.project || 'a project'}`,
      detail: [e.description, '', '```json', JSON.stringify(e.input, null, 2).slice(0, 4000), '```']
        .filter(x => x !== undefined).join('\n'),
      resolve: (approved, r) => {
        // Withdrawn by the collaborator reads differently from refused by the
        // owner: the first is "never mind", the second is a decision Claude
        // should take seriously and not simply retry.
        const withdrawn = r.decidedBy === 'collaborator';
        claudeUi.respond(e.sessionId, {
          requestId: e.requestId,
          behavior: approved ? 'allow' : 'deny',
          // "This session" / "Always" in the inbox: the CLI's own rule, kept for
          // this chat, so the same kind of command does not ask again.
          always: approved && (r.scope === 'session' || r.scope === 'always') ? 'session' : false,
          message: withdrawn
            ? 'The collaborator withdrew this request. Carry on without it, and do not ask again for the same thing.'
            : 'The project owner declined this. Do not retry it; find another way or say what you are blocked on.',
        });
      },
    });
    return rec.id;
  });

  // A collaborator asking for something is exactly the case where the owner is
  // not looking at the screen — that is why it needed asking rather than doing.
  approvals.onRequest((rec) => {
    broadcastApprovals();
    if (rec.kind === 'tool') {
      // A permission prompt from a collaborator's chat. It is answered only by
      // the owner, so the owner has to hear about it — governed by its own
      // setting (Settings → Notifications → Collaborators), default when away.
      const firstLine = String(rec.detail || '').split('\n').find(l => l.trim() && !l.startsWith('```')) || '';
      notifyEvent('collabPermission',
        `${rec.name || 'A collaborator'} needs your approval: ${rec.title}${firstLine ? `\n${firstLine.slice(0, 200)}` : ''}`);
      return;
    }
    // Delivered unconditionally rather than through notifyEvent: this is a
    // person sitting blocked, not an event about the machine, and "away" is
    // exactly when it matters most.
    const asks = `${rec.name} asks: ${rec.title}${rec.project ? ` (${folderWords(rec.project)})` : ''}`;
    ownerMsg.post({ kind: 'question', text: asks, channelText: asks, project: rec.project || '', meta: { tag: 'collabRequest' } });
  });

  /**
   * GET /api/claude-autocompact's answer: the plan's models (as the model menu lists them, Fable
   * first), each with Claude Code's saved window and where it comes from ('model', 'all', 'none'),
   * the server's own CLAUDE_CODE_AUTO_COMPACT_WINDOW (env; it then wins over every row) and the
   * sizes clients offer. A settings file that is not valid JSON: { ok: false, invalid: true, error }.
   */
  function claudeAutocompactAnswer() {
    const r = readAutocompact();
    if (r && r.error) return { ok: false, invalid: true, error: r.error };
    const l = claudeUi && claudeUi.modelsList ? claudeUi.modelsList() : modelStore(config.dataDir).list();
    const models = (l.models || []).map((m) => {
      const full = m.full || m.id;
      return { id: m.id, full, name: modelNameOf(full, l.models) || modelNameOf(m.id, l.models) || m.name, window: m.window || 0, value: savedFor(full), from: sourceFor(full) };
    });
    return { ok: true, models, env: envWindow(), sizes: [...AUTOCOMPACT_SIZES] };
  }

  /** Like broadcastSSE, to the owner's pages only (never a collaborator's). */
  function broadcastOwnerSSE(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      if (isConfined(client.principal)) continue;
      try { client.res.write(payload); } catch { sseClients.delete(client); }
    }
  }

  /**
   * The events a collaborator's pages are sent, each with whether this one is about a project of theirs. An allowlist,
   * like their routes: an event that is not here is the owner's alone. Their services, chats and access come with
   * `state`, which is narrowed for each of them (filterStateFor).
   */
  const COLLABORATOR_EVENTS = {
    kanban: (principal, data) => principal.projects.includes(data.project),
    mindmap: (principal, data, moved) => principal.projects.some(moved),
    media: (principal, data, moved) => principal.projects.some(moved),
  };
  // `mindmap` and `media` name no project (every page reads its own list again), so what a collaborator may see of
  // them is compared with the last look: they hear of a change to theirs, and not that somebody is at work elsewhere.
  const planSeen = new Map();   // 'mindmap mine' -> digest
  function planMoved(kind, project) {
    const now = createHash('sha256').update(JSON.stringify(kind === 'media' ? media.listMedia({ project }) : mindmap.getMindmap(project))).digest('hex');
    const was = planSeen.get(kind + ' ' + project);
    planSeen.set(kind + ' ' + project, now);
    return was !== now;
  }
  /**
   * Who this page is showing Crundi to, as their access stands now: a stream is authorised once and stays open for
   * hours. Null when a collaborator's access has ended (their stream ends with it).
   */
  function pagePrincipal(client) {
    if (!isConfined(client.principal)) return client.principal;
    const now = collaboratorPrincipal(client.principal.collabKey, client.principal.username);
    if (now) client.principal = now;
    else { sseClients.delete(client); try { client.res.end(); } catch { /* gone */ } }
    return now;
  }

  function broadcastSSE(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const looked = new Map();
    const moved = (project) => { if (!looked.has(project)) looked.set(project, planMoved(event, project)); return looked.get(project); };
    for (const client of [...sseClients]) {
      if (isConfined(client.principal)) {
        const may = Object.hasOwn(COLLABORATOR_EVENTS, event) && COLLABORATOR_EVENTS[event];
        const who = may && pagePrincipal(client);
        if (!who || !may(who, data, moved)) continue;
      }
      try { client.res.write(payload); } catch { sseClients.delete(client); }
    }
  }

  /** What git, run for a collaborator, does not see (the server's home is hidden whole): collab-sandbox.js gitSandboxArgs. */
  // One list (worktree-roots.js): the projects, every worktree root (Crundi's own too), the caches, the data.
  const hideFromCollaborators = () => collaboratorHidden({ projectsDir: config.projectsDir, dataDir: config.dataDir, cacheRoot: collaborators.cacheRoot() });
  // Every /api/git/* route; `git` and `git-op` go to the owner's pages only (spec 3.7). A worktree's `git` event
  // also tells its project's rows (next-4.md B).
  // A git op in a worktree tells that one (server review F50); one on the project itself that moved a branch or a
  // remote (a merge, commit, pull, fetch, switch) tells all its worktrees, whose ahead and behind it changes (F49).
  // The refs are compared, so staging a file in the project asks nobody to read anything.
  const projectRefs = new Map(); // project alias → its branches' and remotes' tips, as last seen
  const refsOf = (dir) => runGit(dir, ['for-each-ref', '--format=%(HEAD) %(refname) %(objectname)', 'refs/heads', 'refs/remotes'], { ok: [0, 128], timeout: 20000 }).then((r) => createHash('sha1').update(r.stdout).digest('hex'), () => null);
  const gitBroadcast = (event, data) => {
    broadcastOwnerSSE(event, data);
    if (event !== 'git' || !data) return;
    try {
      if (isWorktreeAlias(data.project)) { worktrees.changed(baseAlias(data.project), String(data.project).toLowerCase()); return; }
      if (data.repo) return;
      const k = String(data.project || '').toLowerCase();
      const p = getProjectUnscoped(k);
      if (!p || p.parent || !projectWorktreeCount(p)) return;
      refsOf(p.path).then((sig) => {
        const was = projectRefs.get(k);
        if (sig) projectRefs.set(k, sig);
        if (!sig || was !== sig) worktrees.changed(k);
      }).catch(() => {});
    } catch { /* not up yet */ }
  };
  const gitRoutes = createGitRoutes({ json, readBody, broadcastOwner: gitBroadcast, isConfined, dataDir: config.dataDir, hideFromCollaborators });

  // ─── Worktrees under each project (docs/worktrees.md, docs/build/next-4.md B, C) ───
  /** Is `p` the folder `dir` or inside it? */
  const within = (dir, p) => { if (!dir || !p) return false; const a = resolve(dir), b = resolve(String(p)); const x = process.platform === 'win32' ? [a.toLowerCase(), b.toLowerCase()] : [a, b]; return x[1] === x[0] || x[1].startsWith(x[0] + sep); };
  // The runs, read once for a list of many rows (a second), not once per row.
  let runsSeen = { at: 0, byId: new Map() };
  const runById = (id) => {
    if (Date.now() - runsSeen.at > 1000) {
      let all = [];
      try { all = factoryRunner ? factoryRunner.listRuns() : []; } catch { all = []; }
      runsSeen = { at: Date.now(), byId: new Map(all.map((r) => [r.id, r])) };
    }
    return runsSeen.byId.get(id) || null;
  };
  const worktrees = createWorktrees({
    getProject: (a) => getProjectUnscoped(a),
    listProjects: () => listProjects(),
    dataDir: config.dataDir,
    owners: {
      factoryRun: (id) => {
        const r = runById(id);
        // Its own until the run has an outcome (merged, kept or discarded): a stopped or failed run still holds
        // work its owner has not decided on (changed after the plan's review, 4). An unknown run holds nothing.
        if (!r) return null;
        return { name: r.factoryName || r.id, title: (r.cr && r.cr.title) || r.task || '', short: r.short || '', status: r.status, running: runHolds(r) };
      },
      collaborator: (dir) => {
        const c = collaborators.worktreeOwner ? collaborators.worktreeOwner(dir) : null;
        return c ? { name: c.name, live: c.live } : null;
      },
      workerChat: (dir) => {
        const all = workers && workers.chats && workers.chats.all ? workers.chats.all() : [];
        const c = all.find((x) => x && x.worktree && within(x.worktree, dir) && within(dir, x.worktree));
        if (!c) return null;
        const title = c.title || (claudeUi && claudeUi.meta && claudeUi.meta(c.chat) ? claudeUi.meta(c.chat).title : '') || '';
        return { pc: c.worker || 'PC', title, chat: c.chat, exists: true };
      },
    },
    // What runs in it: a chat, terminal or service by its alias, or by a folder inside it.
    busyIn: (alias, dir) => {
      const out = [];
      for (const s of (claudeUi ? claudeUi.list() : [])) {
        const m = claudeUi.meta ? claudeUi.meta(s.id) : null;
        if (s.project === alias || (m && within(dir, m.cwd))) out.push({ kind: 'chat', id: s.id, title: s.title || '' });
      }
      // A terminal runs in its project's folder: by its alias.
      for (const t of (claudeTerminals ? claudeTerminals.list() : [])) {
        if (t.status === 'running' && t.project === alias && !out.some((o) => o.id === t.id)) out.push({ kind: 'terminal', id: t.id, title: t.title || '' });
      }
      for (const v of getAllServiceStatus()) {
        if (v.status !== 'running') continue;
        if (v.alias === alias || within(dir, v.projectPath)) out.push({ kind: 'service', id: v.key, title: v.name || v.key });
      }
      // Nothing by its alias: a program of this server standing in its folder all the same, such as a terminal of
      // the project cd'd into it (server review F7). Linux only, from /proc; elsewhere by alias alone.
      if (!out.length) for (const p of processesIn(dir)) out.push({ kind: 'process', id: String(p.pid), title: `${p.comm} (pid ${p.pid})` });
      return out;
    },
    // Its parked panes and stopped services: listed in the preview, and gone with it.
    leftovers: (alias, dir, { drop }) => {
      const closed = panes.listParked().filter((r) => r.project === alias).map((r) => r.id);
      const svc = getAllServiceStatus().filter((v) => v.alias === alias && v.status !== 'running');
      if (drop) {
        for (const id of closed) { try { panes.forget(id); } catch { /* gone */ } }
        for (const v of svc) { try { deleteService(v.key); } catch { /* gone */ } }
        if (closed.length || svc.length) broadcastState();
      }
      return { closed, services: svc.map((v) => v.name || v.key) };
    },
    broadcast: (event, data) => { if (event === 'worktrees') wtFields.forget(); broadcastOwnerSSE(event, data); },
  });
  /**
   * Where a chat, terminal or service of a worktree is told (changed after the plan's review, 2): `project` is the
   * project's own alias, so an older client lists it under the project, and `worktree: { alias, id, branch }` says
   * which worktree (alias `<project>@<id>`, what a request that opens or makes something there sends).
   * → { parent, worktree } or null for anything else. No git: the record is read (project-store getProject).
   */
  // Read once a few seconds by alias, and forgotten on every worktrees change (server review F11: /api/state).
  const wtFields = aliasCache((key) => readWorktreeField(key));
  function worktreeField(alias) {
    if (!alias || !String(alias).includes('@')) return null;
    return wtFields.get(alias);
  }
  function readWorktreeField(key) {
    if (!splitWorktreeAlias(key)) return null;
    const p = getProjectUnscoped(key);
    if (p && p.parent) return { parent: p.parent, worktree: { alias: key, id: p.worktree.id, branch: p.worktree.branch } };
    if (!isWorktreeAlias(key)) return null;
    return { parent: baseAlias(key), worktree: { alias: key, id: splitWorktreeAlias(key).id, branch: null } };
  }
  /** A chat's `project` fields as clients are told them: { project } or { project: <parent>, worktree }. */
  function chatProject(alias) {
    const w = worktreeField(alias);
    return w ? { project: w.parent, worktree: w.worktree } : { project: alias || '' };
  }
  const withWorktree = (t) => { const w = t ? worktreeField(t.project) : null; return w ? { ...t, project: w.parent, worktree: w.worktree } : t; };
  /** A service of a worktree: `alias` the project's, `worktree` beside it; its key keeps the worktree's alias. */
  const serviceWithWorktree = (v) => { const w = v ? worktreeField(v.alias) : null; return w ? { ...v, alias: w.parent, worktree: w.worktree } : v; };
  /** A project as the owner's clients get it: with `worktrees`, the arrow's count (no git). */
  const ownerProjectRow = (p) => ({ ...projectForClient(p, config.dataDir), worktrees: projectWorktreeCount(p) });
  // Collaborators' worktrees are theirs to fill, nested repositories and their configs included: git, for
  // anyone, never goes into one inside them (F183), so nothing written there runs as this server's user.
  try { confineGit(collaborators.worktreesRoot()); } catch { /* no collaborators set up */ }

  /**
   * Narrow a built state to what one principal may know about.
   *
   * Crundi pushed the whole machine to every connected client: all projects,
   * all services, every terminal and chat. For an owner that is the point. For
   * a collaborator it would disclose the existence of work they were never
   * given, before they touched a single route — so the filtering has to happen
   * on the way out, not in the browser.
   */
  function filterStateFor(principal, state) {
    if (!isConfined(principal)) return { ...state, role: ROLE_OWNER };
    const mine = new Set(principal.projects);
    const projects = (state.projects || [])
      .filter(p => mine.has(String(p.alias || '').toLowerCase()))
      // Their checkout, not the original: every path the UI shows them should
      // be one they can actually reach.
      .map(p => ({ ...stripForCollaborator(p), path: principal.roots[String(p.alias || '').toLowerCase()] || p.path }));
    // Named one by one, never the whole state: what is added to it later is the owner's until it is given here.
    return {
      uptime: state.uptime,
      role: ROLE_COLLABORATOR,
      collab: {
        name: principal.name,
        projects: principal.projects,
        invitations: principal.invitations || [],
        expiresAt: Number.isFinite(principal.expiresAt) ? principal.expiresAt : 0,
        // Their own token count against their own limit — the only usage a
        // collaborator sees. The account's 5-hour and weekly figures are the
        // owner's business.
        usage: (principal.invitations || [])[0] ? collaborators.usageOf(principal.invitations[0].id) : null,
      },
      projects,
      // Their projects' services, with "mine" in place of who created each.
      services: (state.services || [])
        // A worktree's service names its project in `alias` now: never a collaborator's (theirs are not worktree aliases).
        .filter(x => !x.worktree && mine.has(String(x.alias || '').toLowerCase()))
        .map(({ createdBy, createdByName, byCollaborator, ...x }) => ({ ...x, mine: !!createdBy && createdBy === principal.collabKey })),
      // Chats belonging to them. Terminal cells are refused at the route level
      // anyway, but a collaborator must not even see that others are running.
      // Only THEIR OWN chats. Filtering by project alone showed them the
      // owner's chats on a shared project, and any other collaborator's.
      terminals: (state.terminals || []).filter(t =>
        t.kind === 'ui' && mine.has(String(t.project || '').toLowerCase())
        && !!t.collaborator && t.collaborator.key === principal.collabKey
        // A worktree's chat names its project now; never a collaborator's (theirs are not worktree aliases).
        && !t.worktree),
      scheduled: [],
      // Factories are the owner's.
      factoryRuns: [],
    };
  }

  /**
   * The open chat with this id, when it is this collaborator's own; null for anyone else's and for one that does not
   * exist, which must read alike. The project is not enough: the owner's chats and other people's are in it too, and
   * the owner's run outside every sandbox. Their accesses are read again each time, for a socket outlives a change.
   */
  function ownChatOf(principal, sid) {
    const sess = claudeUi ? claudeUi.list().find(x => x.id === sid) : null;
    if (!sess || !principal.collabKey || sess.collaborator?.key !== principal.collabKey) return null;
    const project = String(sess.project || '').toLowerCase();
    return collaborators.accessesOf(principal.collabKey).some(c => c.project === project) ? sess : null;
  }

  // On the way down every chat and terminal is closed (they come back parked). An open page must not be told of a
  // workbench emptying: it would take each panel out of its layout, and lose where it was and the sizes.
  let goingDown = false;
  function broadcastState() {
    if (goingDown || !sseClients.size) return;
    // Built once for the owner, then narrowed per collaborator. Memoised by
    // person so ten tabs of the same collaborator cost one filter, not ten.
    const full = buildState();
    const ownerPayload = `event: state\ndata: ${JSON.stringify(filterStateFor(null, full))}\n\n`;
    const perCollab = new Map();
    for (const client of [...sseClients]) {
      let payload = ownerPayload;
      const p = pagePrincipal(client);
      if (!p) continue;
      if (isConfined(p)) {
        if (!perCollab.has(p.collabKey)) {
          perCollab.set(p.collabKey, `event: state\ndata: ${JSON.stringify(filterStateFor(p, full))}\n\n`);
        }
        payload = perCollab.get(p.collabKey);
      }
      try { client.res.write(payload); } catch { sseClients.delete(client); }
    }
  }

  /**
   * The same payload the SSE 'state' event carries.
   *
   * Also served over HTTP, because a browser that has just loaded knows nothing
   * until the first push arrives - it renders an empty workbench, and someone
   * looking at a project whose chat is already running quite reasonably starts
   * a second one. Built in one place so the two can never disagree.
   */
  function buildState() {
    // With each project's icon address, as /api/projects gives it. Without it
    // every state push replaced the page's list with one that had no icons,
    // and the sidebar went back to letters on a desktop, where it redraws
    // from these pushes. The icon's file path stays here.
    const projects = lookOnceForIcons(listProjects()).map(ownerProjectRow);
    const services = getAllServiceStatus().map(s => ({
      key: s.key, name: s.name, alias: s.alias, command: s.command,
      projectPath: s.projectPath, status: s.status, pid: s.pid,
      memory: s.memoryBytes,
      uptime: s.startedAt ? formatUptime(Date.now() - new Date(s.startedAt).getTime()) : null,
      tunnelPort: s.tunnelPort || 0,
      tunnelEnabled: !!s.tunnelEnabled,
      tunnelStatus: s.tunnel?.status || null,
      tunnelUrl: s.tunnel?.url || null,
      // Same ownership facts /api/services gives. Without them every state
      // push replaced the list with one that had none, and a collaborator's
      // buttons flickered on and off.
      createdBy: (() => { try { return (getRegistered(s.key) || {}).createdBy || ''; } catch { return ''; } })(),
    })).map(x => ({ ...x, byCollaborator: !!x.createdBy, createdByName: collaborators.nameOfIdentity(x.createdBy) })).map(serviceWithWorktree);
    const liveTerms = claudeTerminals ? claudeTerminals.list() : [];
    // Chat sessions carry their own kind/agentState (derived from the message
    // stream), so they need no hook-state bookkeeping — only inclusion.
    // A factory's employees are not workbench panes: they are reached from the
    // run's live graph. Its Director is an ordinary chat and stays.
    const uiSessions = (claudeUi ? claudeUi.list() : []).filter(s => !s.factory || s.factory.role === 'manager');
    // Reconcile agent states against the live cells: drop states for cells that
    // are gone or no longer running (crash/force-close safety).
    const liveIds = new Set([...liveTerms.map(t => t.id), ...uiSessions.map(s => s.id)]);
    for (const k of [...agentStates.keys()]) if (!liveIds.has(k)) { agentStates.delete(k); agentStateTs.delete(k); }
    for (const t of liveTerms) if (t.status !== 'running') { agentStates.delete(t.id); agentStateTs.delete(t.id); }
    // A running terminal with no hook state yet is "idle" (alive → green).
    const terminals = [
      ...liveTerms.map(t => ({
        ...t, kind: 'terminal',
        agentState: t.status === 'running' ? (agentStates.get(t.id) || 'idle') : null,
        // Since when it works (capability 'chat-working-since'), from the hooks' reports.
        workingSince: t.status === 'running' && agentStates.get(t.id) === 'working' ? (termWorkingSince.get(t.id) || 0) : 0,
      })),
      ...uiSessions,
      // Parked panes keep their id, so the layout keeps their slot (and their icon).
      ...panes.listParked().map((p) => { const i = chatIconStore(config.dataDir).get(p.id); return i ? { ...p, icon: i } : p; }),
    ].map(withWorktree);
    // Project aliases that have at least one enabled schedule (for the sidebar
    // "upcoming schedule" clock indicator).
    const scheduled = [...new Set(schedule.listSchedules().filter(s => s.enabled).map(s => String(s.project || '').toLowerCase()))];
    // Unfinished factory runs, for the badges on projects and the Factories tab.
    let factoryRuns = [];
    try {
      factoryRuns = factoryRunner ? factoryRunner.listRuns().filter(r => ['starting', 'running', 'waiting', 'paused', 'finishing', 'crashed'].includes(r.status))
        .map(r => ({ id: r.id, project: r.project, status: r.status, waitingOn: r.waitingOn, factoryName: r.factoryName, managerChatId: r.managerChatId })) : [];
    } catch { factoryRuns = []; }
    return {
      uptime: formatUptime(Date.now() - startedAt),
      projects,
      services,
      terminals,
      scheduled,
      factoryRuns,
    };
  }

  try { chatMedia.sweep(); } catch { /* housekeeping only */ }
  initWhatsNew(config.dataDir);

  // ─── Chat titles (see chat-autotitle.js) ───
  const autoTitler = createAutoTitler({
    claudeBin: () => { try { return resolveClaudeBin(); } catch { return null; } },
    // Not a collaborator's chat, and not a title that is held: a person who names their chat "Chat" has named it.
    currentTitle: (id) => { const m = claudeUi && claudeUi.meta(id); return m && !m.collaborator && !m.titleHeld ? m.title : null; },
    apply: (id, title, long) => claudeUi.rename(id, title, { auto: true, long: long || '' }),
    // Claude Code's own title, asked of the chat itself; the one-off model
    // call is the fallback when it gives none.
    fromChat: (id, text) => claudeUi.generateTitle(id, text),
    onApplied: () => { broadcastState(); retitleLiveCards(); },
  });
  // A Claude terminal pane takes the title Claude Code shows for its session.
  if (claudeTerminals && claudeTerminals.onAutoTitle) claudeTerminals.onAutoTitle(() => { broadcastState(); retitleLiveCards(); });
  // What a chat waits on changed (a homepool request, a PC, a question answered): its live card says so.
  if (claudeUi && claudeUi.setSecretWaits) claudeUi.setSecretWaits((id) => [...pendingSecretRequests.values()].filter((r) => r.sessionId === id).map((r) => r.secretName));
  if (claudeUi && claudeUi.onWaitingChange) claudeUi.onWaitingChange(() => { try { retitleLiveCards(); } catch { /* the next change tells it */ } });
  // A terminal on a PC: no hooks reach from there, so its state comes from its
  // output (claude-terminals.js), and a notice from its PC shows in its bar.
  if (claudeTerminals && claudeTerminals.onRemoteState) claudeTerminals.onRemoteState((id, state) => handleAgentState(id, state, Date.now()));
  if (claudeTerminals && claudeTerminals.onMeta) claudeTerminals.onMeta(() => broadcastState());
  // Titles follow the work, mid-chat. At the end of a turn, in the
  // background (nothing waits for it), the chat is titled again from the
  // person's latest requests, and renamed only when its Claude Code judges
  // those a different job from the current title: the next step, a newer
  // version or a fix keeps the name. Checked only when they have said
  // something new with substance since the last check, and at most every
  // RETITLE_EVERY_MS per chat: the judging reads the whole conversation, so
  // a long chat pays for each one in usage. Not over a title that is held
  // (typed by the person, or restored from a save that did not say who typed
  // it: chat-title.js), and not a collaborator's chat. A chat whose person
  // said "Let Claude name it" (titleWanted) and could not be named at once
  // is named here, at its next turn end: whatever the old title was, since
  // it was not made from the work.
  const RETITLE_EVERY_MS = 10 * 60_000;
  const retitleSeen = new Map();   // chat id -> { at, said }
  const retitleLater = new Map();  // chat id -> timer for a check the window held back
  async function maybeRetitle(id) {
    const m = claudeUi.meta(id);
    if (!m || m.collaborator || m.titleHeld || isDefaultTitle(m.title)) return;
    if (m.titleWanted) {
      const all = claudeUi.personText(id, { all: true });
      const t = all ? await claudeUi.generateTitle(id, all) : null;
      const named = t ? titlesFromChat(t) : null;
      const now = claudeUi.meta(id);
      if (!named || !now || now.titleHeld || !now.titleWanted) return;
      const r = claudeUi.rename(id, named.title, { auto: true, long: named.long });
      console.log(`[retitle] (${id}) asked for by the person: "${m.title}" -> "${named.title}"${r && r.ok ? '' : ' refused'}`);
      if (r && r.ok) { broadcastState(); retitleLiveCards(); }
      return;
    }
    const said = claudeUi.personText(id);
    if (!said) return;
    const last = retitleSeen.get(id);
    if (last && last.said === said) return;
    // Something new, but checked too recently: look again when the window
    // opens, so a switch in the chat's last message is not left waiting for
    // a message that may never come.
    if (last && Date.now() - last.at < RETITLE_EVERY_MS) {
      if (!retitleLater.has(id)) {
        const t = setTimeout(() => { retitleLater.delete(id); maybeRetitle(id).catch(() => {}); }, RETITLE_EVERY_MS - (Date.now() - last.at) + 1000);
        if (typeof t.unref === 'function') t.unref();
        retitleLater.set(id, t);
      }
      return;
    }
    retitleSeen.set(id, { at: Date.now(), said });
    if (retitleSeen.size > 2000) retitleSeen.delete(retitleSeen.keys().next().value);
    const t = await claudeUi.generateTitle(id, said);
    const named = t ? titlesFromChat(t) : null;
    const was = m.longTitle || m.title;
    if (!named) return console.log(`[retitle] (${id}) no title from Claude Code; kept "${m.title}"`);
    if (named.title.toLowerCase() === String(m.title || '').toLowerCase()) return;
    const job = await claudeUi.isDifferentJob(id, was, named.long || named.title);
    if (!job.different) return console.log(`[retitle] (${id}) kept "${m.title}": same job as "${named.title}" (${job.answer})`);
    const now = claudeUi.meta(id);
    if (!now || now.titleHeld || now.title !== m.title) return;   // renamed meanwhile
    const r = claudeUi.rename(id, named.title, { auto: true, long: named.long });
    console.log(`[retitle] (${id}) "${m.title}" -> "${named.title}"${r && r.ok ? '' : ' refused'}`);
    if (r && r.ok) { broadcastState(); retitleLiveCards(); }
  }
  if (claudeUi && claudeUi.onTurnEnd) claudeUi.onTurnEnd((id) => { maybeRetitle(id).catch(() => {}); });
  // A chat in a worktree ending its turn may have changed its files: its project's rows are read again where shown.
  if (claudeUi && claudeUi.onTurnEnd) claudeUi.onTurnEnd((id) => { const m = claudeUi.meta(id); if (m && isWorktreeAlias(m.alias)) worktrees.changed(baseAlias(m.alias), String(m.alias).toLowerCase()); });
  // A chat's /autocompact saved a model's window in Claude Code's settings: Settings › Chats and the
  // parked cards follow (capability 'claude-autocompact-settings').
  if (claudeUi && claudeUi.onAutocompact) claudeUi.onAutocompact(() => {
    try { broadcastOwnerSSE('claude-autocompact', claudeAutocompactAnswer()); } catch { /* the next GET has it */ }
    broadcastState();
  });

  // ─── Widgets (Claude-authored UI; see widget-api.js) ───
  // Owner pages only: a widget event names a project and a widget, and a
  // collaborator has no route to either.
  const widgetApi = createWidgetApi({
    broadcast: (event, data) => broadcastOwnerSSE(event, data),
    claudeUi,
    baseUrl: () => `http://127.0.0.1:${localPort || port}`,
    // A widget's button reaches a Crundi tool the same way Claude does, so it
    // gets the same checks and the same live-update broadcasts for free.
    callTool: async (tool, args) => {
      try {
        const r = await fetch(`http://127.0.0.1:${localPort || port}/api/mcp/call`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': internalApiKey },
          body: JSON.stringify({ tool, args }),
        });
        return await r.json();
      } catch (err) { return { ok: false, error: err.message }; }
    },
    crundi: {
      kanban: (alias) => kanban.getBoard(alias),
      services: (alias) => getAllServiceStatus()
        .filter(x => String(x.alias || '').toLowerCase() === String(alias || '').toLowerCase())
        .map(x => ({ key: x.key, name: x.name, status: x.status, command: x.command, pid: x.pid || null, startedAt: x.startedAt || null })),
      schedules: (alias) => schedule.listSchedules(alias),
      // This machine, as the Info tab shows it. Trimmed to what a gauge needs:
      // no hostnames or addresses, which have no business in a panel's data.
      stats: async () => {
        const s = await getSystemStats();
        const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
        return {
          cpu: { pct: Math.round((s.cpu?.overall || 0) * 10) / 10, cores: (s.cpu?.cores || []).map(c => Math.round(c * 10) / 10) },
          mem: { pct: pct(s.mem?.used, s.mem?.total), used: s.mem?.used || 0, total: s.mem?.total || 0 },
          disk: { pct: pct(s.disk?.used, s.disk?.total), used: s.disk?.used || 0, total: s.disk?.total || 0 },
          net: { rxPerSec: Math.round(s.net?.rxPerSec || 0), txPerSec: Math.round(s.net?.txPerSec || 0) },
          load: s.load || null,
          history: { cpu: (s.history?.cpu || []).slice(-60), mem: (s.history?.mem || []).slice(-60) },
        };
      },
    },
  });

  // ─── Kanban live updates ───
  function broadcastKanban(projectAlias) {
    broadcastSSE('kanban', { project: String(projectAlias || '').toLowerCase() });
  }

  // Notes: lists refresh, and an editor on another device can reload a page it
  // has not touched since. `by` lets the saving client ignore its own echo.
  function broadcastNotes(projectAlias, info = {}) {
    broadcastSSE('notes', { project: String(projectAlias || '').toLowerCase(), ...info });
  }

  // ─── Mindmap live updates ───
  function broadcastMindmap() {
    broadcastSSE('mindmap', {});
  }

  // ─── Media live updates ───
  function broadcastMedia() {
    broadcastSSE('media', {});
  }

  /**
   * Public view of a media item, enriched with its link's live status so the UI
   * can render a "jump to source" button (and a "deleted" badge when the linked
   * task / subtask / node is gone). projectName is added for display.
   */
  function enrichMedia(item) {
    const proj = item.project ? getProjectUnscoped(item.project) : null;
    let linkStatus = 'none', linkLabel = null;
    const l = item.link;
    if (l) {
      linkStatus = 'deleted'; // assume gone until proven alive
      try {
        if (l.type === 'task' || l.type === 'todo') {
          const r = kanban.getTask(item.project, l.taskId, { includeDeleted: true });
          if (r.ok && !r.task.deleted) {
            if (l.type === 'task') { linkStatus = 'alive'; linkLabel = r.task.title; }
            else {
              const td = (r.task.todos || []).find(t => t.id === l.todoId);
              if (td && !td.deleted) { linkStatus = 'alive'; linkLabel = td.text; }
            }
          }
        } else if (l.type === 'node') {
          const n = mindmap.getNode(l.nodeId);
          if (n) { linkStatus = 'alive'; linkLabel = n.text; }
        }
      } catch { /* treat as deleted */ }
    }
    return {
      id: item.id, originalName: item.originalName, mime: item.mime, ext: item.ext,
      size: item.size, kind: item.kind, project: item.project,
      projectName: proj ? proj.name : (item.project || null),
      link: l || null, linkStatus, linkLabel, createdAt: item.createdAt,
      path: media.mediaFilePath(item), // absolute on-disk path (for drag-insert + copy-path)
    };
  }

  // ─── Claude usage (real account-wide limits) ───
  // Always fetch (so the usage HISTORY / graph keeps updating even with no
  // viewer); getUsage is cached (~1 real Anthropic call per minute). Push to SSE
  // clients only when some are connected.
  // A stale reading says so in words, for voice and the MCP tool.
  function withUsageNote(u) {
    if (!u || !u.stale) return u;
    const why = `The live usage could not be read (${u.error || 'unavailable'})`;
    return { ...u, note: u.fromClaude ? `${why}; these figures are from Claude Code's own report at ${u.fetchedAt}.` : `${why}; these are the last figures, from ${u.fetchedAt}.` };
  }
  async function broadcastUsage(force = false) {
    try {
      // The freshest known reading: a 429 pushes the last good one (marked
      // stale, with its real time) rather than nothing, so a client that has
      // just reconnected doesn't keep the figures it had hours ago.
      const u = await usage.getUsageView({ force });
      // Owners only. This is the ACCOUNT's 5-hour and weekly usage, and it was
      // reaching collaborators' topbars too.
      if (sseClients.size) {
        const payload = `event: usage\ndata: ${JSON.stringify(u)}\n\n`;
        for (const client of sseClients) {
          if (isConfined(client.principal)) continue;
          try { client.res.write(payload); } catch { sseClients.delete(client); }
        }
      }
    } catch { /* non-fatal */ }
  }

  /**
   * Attach to each task the mindmap nodes that link to it, so both the UI and
   * Claude (via kanban_list) can see a task's brainstorming nodes. The reverse
   * direction (a node's linked task details) is already on each mindmap node.
   */
  /**
   * A card whose kanban trigger started a run carries that run (the newest):
   * { id, short, status, line, tone } (capability 'kanban-card-run', O3).
   * Cards without one carry no run field.
   */
  function withCardRuns(alias, board) {
    if (!factoryRunner) return board;
    // Only the runs a card started, the newest per card, have their view worked out.
    let newest;
    try { newest = factoryRunner.cardRuns({ project: alias }); } catch { return board; }
    if (!newest.size) return board;
    for (const t of board.tasks || []) { const r = newest.get(t.id); if (r) t.run = cardRun(r); }
    return board;
  }

  function enrichBoardWithMindmap(alias, board) {
    const tag = (t) => { t.mindmapNodes = mindmap.getNodesForTask(alias, t.id); };
    (board.tasks || []).forEach(tag);
    (board.deletedTasks || []).forEach(tag);
    return board;
  }

  // ─── Secret access requests (Claude → user approval) ───
  // Each entry: reqId → { id, secretId, secretName, projectAlias, reason, createdAt, fulfill, reject, timer }
  const pendingSecretRequests = new Map();
  const SECRET_REQUEST_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes per request

  // ─── Secrets pre-authorised for one chat (src/chat-secrets.js) ───
  // PINs in memory only, per chat id; secret_run from that chat uses them,
  // secret_get never does. Gone when the time runs out, they are revoked, the
  // chat ends or the server stops. Owners only: the routes sit under
  // /api/secrets (refused to collaborators by access-policy.js), and the
  // event goes to owners' streams only. It carries names and times, never a PIN.
  const chatSecrets = createChatSecretVault({ onChange: (sid) => broadcastChatSecrets(sid) });
  function broadcastChatSecrets(sessionId) {
    const payload = `event: chat-secrets\ndata: ${JSON.stringify({ sessionId, grants: chatSecrets.list(sessionId) })}\n\n`;
    for (const client of sseClients) {
      if (isConfined(client.principal)) continue;
      try { client.res.write(payload); } catch { sseClients.delete(client); }
    }
  }
  if (claudeUi && claudeUi.onChatEnded) claudeUi.onChatEnded((sid) => { if (chatSecrets.revokeChat(sid)) broadcastChatSecrets(sid); });
  // Belt and braces: a chat that is gone without saying so loses its grants within a minute.
  const chatSecretSweep = setInterval(() => {
    if (!claudeUi) return;
    for (const sid of chatSecrets.chatIds()) {
      if (!claudeUi.has(sid)) { chatSecrets.revokeChat(sid); broadcastChatSecrets(sid); }
      else chatSecrets.list(sid);   // drops anything run out
    }
  }, 60_000);
  if (chatSecretSweep.unref) chatSecretSweep.unref();
  /** The chat a grant would be for: an owner's open chat, never a collaborator's. */
  function chatForSecrets(sessionId) {
    const sid = String(sessionId || '');
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(sid)) return { error: 'Name a chat.' };
    const t = claudeUi ? claudeUi.list().find((x) => x.id === sid) : null;
    if (!t) return { error: 'That chat is not open on this server.' };
    if (t.collaborator) return { error: "Secrets cannot be pre-authorised for a collaborator's chat." };
    return { sid };
  }

  function lockInfo(secretId) {
    const m = secrets.getSecretMeta(secretId);
    return m ? { lock: m.lock, needsUpgrade: m.needsUpgrade } : {};
  }

  /** Public-safe view of pending requests (never includes the secret value). */
  function publicSecretRequests() {
    return [...pendingSecretRequests.values()].map(r => ({
      id: r.id, secretId: r.secretId, secretName: r.secretName,
      project: r.projectAlias, reason: r.reason, createdAt: r.createdAt,
      // For a run request, the exact command and the variable it binds to.
      // Approving "give Claude this token" and approving "run THIS with the
      // token" are different decisions, and only one of them can be made
      // without seeing the command.
      kind: r.kind || 'get', command: r.command || '', envName: r.envName || '',
      // How to ask for it: 'pin' (6 digits) or 'passphrase'; needsUpgrade
      // when it is on an old lock. Optional: an older client ignores them.
      ...lockInfo(r.secretId),
      // The chat that asked, when one did: that chat shows the request.
      sessionId: r.sessionId || '',
    }));
  }

  let secretAskers = new Set();   // the chats that had a request waiting at the last look
  function broadcastSecretRequests() {
    broadcastOwnerSSE('secret-requests', { requests: publicSecretRequests() });
    // The chat that asked waits on the person until it is answered: its header, its line and the lists say so.
    const asking = new Set([...pendingSecretRequests.values()].map((r) => r.sessionId).filter(Boolean));
    for (const id of new Set([...secretAskers, ...asking])) { try { if (claudeUi && claudeUi.secretWaitsChanged) claudeUi.secretWaitsChanged(id); } catch { /* a view */ } }
    secretAskers = asking;
    // The indicator counts secrets too, so a new secret request has to move it.
    broadcastApprovals();
  }

  /**
   * Everything waiting on the owner, from all three sources at once.
   *
   * Assembled on read rather than maintained as a list: secrets and chat cards
   * are owned elsewhere and already know their own state, and a copy here
   * would eventually disagree with them about what is still pending.
   */
  /** The owner's answer to one of a collaborator's requests, in the browsers they subscribed. */
  function pushAnswerToCollaborator(rec, approved) {
    if (!rec.collabKey || !collaborators.liveByIdentity(rec.collabKey).length) return;
    webPush.send(`The owner ${approved ? 'approved' : 'declined'}: ${rec.title || 'your request'}`, { tag: 'collab-answer' }, rec.collabKey).catch(() => { /* the page shows it too */ });
  }
  /**
   * A collaborator's sign-ins end with their access. Left alone, one that is not used in between would be good again
   * once somebody is invited under the same name: a lost phone, or another person who had that name before.
   */
  function dropLapsedSignIns() {
    const ended = new Set();
    for (const e of [...tokens.values(), ...refreshTokens.values()]) if (e.collabKey && !collaborators.liveByIdentity(e.collabKey).length) ended.add(e.familyId);
    for (const fid of ended) revokeFamily(fid, 'the collaborator access ended');
    // What they had open on the server goes too: it would be there for the next invitation under the name.
    browserMod.closeLapsed((by, alias) => collaborators.accessesOf(by).some(c => c.project === String(alias || '').toLowerCase())).catch(() => { /* next minute */ });
  }
  /** A collaborator's push subscriptions go with their access. */
  const dropLapsedPush = () => webPush.dropLapsed((key) => collaborators.liveByIdentity(key).length > 0);
  /**
   * Tell a collaborator's chat how the owner answered one of their requests —
   * sent AS the collaborator, so their Claude simply carries on with it instead
   * of anyone having to check back. The chat that asked when known, otherwise
   * their chat on that project.
   */
  function postToCollaboratorChat(rec, text) {
    if (!claudeUi || !claudeUi.collaboratorSessionFor || !rec || !rec.collabKey) return;
    const hint = (rec.payload && rec.payload.sessionId) || rec.sessionId || '';
    const sid = claudeUi.collaboratorSessionFor(rec.collabKey, hint, rec.project || '');
    if (!sid) return;
    // Posted by Crundi, not typed by anyone in that chat: marked as relayed.
    const sent = claudeUi.sendMessage(sid, text, { by: 'collaborator', synthetic: true });
    if (!sent.ok) console.warn(`[crundi] Could not post the owner's answer to the chat: ${sent.error}`);
  }

  // A command the owner approved for a collaborator's chat. It runs OUTSIDE the
  // sandbox, as the server user, with a time limit — that is the point of it.
  // Crundi's own credentials are taken out of its environment, because the
  // output goes back into the collaborator's chat.
  const OWNER_COMMAND_TIMEOUT_MS = 10 * 60 * 1000;
  const OWNER_COMMAND_MAX_OUTPUT = 20000;
  function runOwnerCommand({ command, cwd }) {
    return new Promise((done) => {
      const env = { ...process.env };
      for (const k of Object.keys(env)) {
        if (/^(CRUNDI_|TELEGRAM_BOT_TOKEN$|CLOUDFLARE_TUNNEL_TOKEN$)/.test(k)) delete env[k];
      }
      let output = '';
      let truncated = false;
      let timedOut = false;
      let child;
      try {
        child = spawnOwnerCommand('bash', ['-lc', command], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        done({ code: -1, output: err.message, truncated: false, timedOut: false });
        return;
      }
      const add = (d) => {
        if (output.length >= OWNER_COMMAND_MAX_OUTPUT) { truncated = true; return; }
        output += d;
        if (output.length > OWNER_COMMAND_MAX_OUTPUT) { output = output.slice(0, OWNER_COMMAND_MAX_OUTPUT); truncated = true; }
      };
      child.stdout.on('data', add);
      child.stderr.on('data', add);
      child.on('error', (err) => add(`\n${err.message}`));
      const timer = setTimeout(() => { timedOut = true; try { child.kill('SIGKILL'); } catch { /* gone */ } }, OWNER_COMMAND_TIMEOUT_MS);
      child.on('close', (code) => { clearTimeout(timer); done({ code, output, truncated, timedOut }); });
    });
  }

  function approvalsSnapshot() {
    const secrets = publicSecretRequests().map(r => ({
      id: r.id, source: 'secret', title: r.secretName || 'A secret',
      detail: r.reason || '', project: r.projectAlias || '', createdAt: r.createdAt || 0,
      kind: r.kind || 'get', command: r.command || '',
    }));
    // A chat card is answered in the chat; the inbox exists so you can SEE it
    // from elsewhere, which is why each carries the session it belongs to.
    const chat = [];
    const liveChatIds = new Set();
    for (const sess of (claudeUi ? claudeUi.list() : [])) {
      for (const p of (sess.pending || [])) {
        // An escalated card is a collaborator's prompt, and it is already in
        // the list below as a collab request with Approve/Decline. Listing it
        // here too showed one decision twice — once with no detail at all.
        if (p.escalated) continue;
        liveChatIds.add(p.requestId);
        // Dismissed from the inbox; still waiting, and answerable, in its chat.
        if (dismissedChatCards.has(p.requestId)) continue;
        chat.push({
          id: p.requestId, source: 'chat', sessionId: sess.id,
          title: p.displayName || p.toolName || 'Permission',
          detail: p.description || p.title || '',
          ...chatProject(sess.project), createdAt: p.at || 0,
          isQuestion: p.kind === 'question',
        });
      }
    }
    const collab = approvals.pending().map(r => ({
      id: r.id, source: 'collab', kind: r.kind, title: r.title, detail: r.detail,
      project: r.project, name: r.name, sessionId: r.sessionId || '', createdAt: r.createdAt,
      host: (r.payload && r.payload.host) || '',
    }));
    // Forget dismissals for cards that no longer exist, so the set cannot grow.
    for (const id of dismissedChatCards) if (!liveChatIds.has(id)) dismissedChatCards.delete(id);
    // Kid Cru asking the parent (capability 'voice-kid'): answered with POST /api/voice/kid/ask.
    let kidItems = [];
    try { kidItems = kidAsks.pending().map((a) => ({ id: a.id, source: 'kid', kind: a.kind, title: a.title, detail: a.why || '', choices: a.choices, createdAt: a.createdAt })); } catch { kidItems = []; }
    // Cru asking from an unattended turn (capability 'voice-away'): answered with POST /api/voice/ask.
    let cruItems = [];
    try { cruItems = cruAsks.pending().map((a) => ({ id: a.id, source: 'cru', kind: a.tool, title: a.title, detail: a.detail || '', choices: a.choices, createdAt: a.createdAt })); } catch { cruItems = []; }
    // A chat's homepool request (capability 'homepool-in-chat'): approved with no changes, or refused, here.
    let hpItems = [];
    try {
      hpItems = homepool.store.requests().filter((r) => r.status === 'pending').map((r) => {
        const t = r.chatId && claudeUi ? claudeUi.list().find((x) => x.id === r.chatId) : null;
        return { id: r.id, source: 'homepool', sessionId: r.chatId || '', title: `Homepool: access for ${(t && (t.longTitle || t.title)) || 'a chat'}`, detail: r.reason || '', project: r.project || '', kind: r.kind, createdAt: r.createdAt || 0 };
      });
    } catch { hpItems = []; }
    const items = [...secrets, ...chat, ...collab, ...kidItems, ...cruItems, ...hpItems].sort((a, b) => a.createdAt - b.createdAt);
    return { items, count: items.length };
  }
  const dismissedChatCards = new Set();

  // ─── Requests that have been dealt with ───
  // A phone shows "Claude wants to run a command with a secret" until
  // somebody swipes it away, long after it was approved on a computer. Each
  // kind of request is counted here; when the last one of a kind is answered,
  // by anyone, anywhere, phones are told to take that notification down.
  const waitingKinds = { secretRequest: 0, collabPermission: 0 };
  let waitingSecretChats = new Set();   // chats with a secret request outstanding
  function tellPhonesAnswered() {
    let now;
    try { now = { secretRequest: pendingSecretRequests.size, collabPermission: approvals.pending().length }; } catch { return; }
    const cleared = Object.keys(now).filter((k) => waitingKinds[k] > 0 && now[k] === 0);
    Object.assign(waitingKinds, now);
    // A request raised by a chat is shown on that chat's own notification,
    // so it is taken down by chat: each chat that had one and now has none.
    const chatsNow = new Set([...pendingSecretRequests.values()].map((r) => r.sessionId).filter(Boolean));
    const chatsDone = [...waitingSecretChats].filter((id) => !chatsNow.has(id));
    waitingSecretChats = chatsNow;
    if ((!cleared.length && !chatsDone.length) || !channels.isEnabled('mobile')) return;
    mobilePush.send('', { tag: 'clear', silent: true, clear: cleared, chats: chatsDone }).catch(() => { /* not worth a log line */ });
  }

  function broadcastApprovals() {
    tellPhonesAnswered();
    // Owners only: a collaborator's own pending requests reach them through
    // /api/collab/me, and this list names other people's work.
    const payload = `event: approvals\ndata: ${JSON.stringify(approvalsSnapshot())}\n\n`;
    for (const client of sseClients) {
      if (isConfined(client.principal)) continue;
      try { client.res.write(payload); } catch { sseClients.delete(client); }
    }
  }

  /**
   * Register a pending secret access request and return a Promise that resolves
   * once the user approves (with the correct PIN), denies, or it times out.
   * The value is never cached — every request is independent and needs its own
   * PIN entry.
   */
  function waitForSecretApproval({ secretId, secretName, projectAlias, reason, kind = 'get', command = '', envName = '', sessionId = '', keepPin = false }) {
    return new Promise((resolve) => {
      const id = randomBytes(8).toString('hex');
      const timer = setTimeout(() => {
        pendingSecretRequests.delete(id);
        broadcastSecretRequests();
        resolve({ ok: false, error: 'Request timed out — the user did not approve within 3 minutes.' });
      }, SECRET_REQUEST_TIMEOUT_MS);

      pendingSecretRequests.set(id, {
        id, secretId, secretName, projectAlias, reason, kind, command, envName, sessionId,
        createdAt: new Date().toISOString(),
        timer,
        fulfill: (value, pin) => {
          clearTimeout(timer);
          pendingSecretRequests.delete(id);
          broadcastSecretRequests();
          // keepPin: a factory run keeps the PIN of a secret on its list for
          // the rest of the run. Never part of a response.
          resolve({ ok: true, name: secretName, value, ...(keepPin && pin ? { pin: String(pin) } : {}) });
        },
        reject: (error) => {
          clearTimeout(timer);
          pendingSecretRequests.delete(id);
          broadcastSecretRequests();
          resolve({ ok: false, error });
        },
      });

      broadcastSecretRequests();

      // Ping the user over Telegram so they know to come approve.
      const from = projectAlias ? ` (project: ${projectAlias})` : '';
      const why = reason ? `\nReason: ${reason}` : '';
      const what = kind === 'run'
        ? `🔐 Claude wants to RUN a command with secret "${secretName}"${from}.\n\n${command}\n\n(the value is bound to $${envName} and never shown to Claude)${why}`
        : `🔐 Claude is requesting access to secret "${secretName}"${from}.${why}`;
      // When a chat asked, the notification is that chat's: on a phone it
      // lands on the chat's own conversation and bubble, and opens the chat,
      // where the request is waiting with its PIN box.
      const asking = sessionId && claudeUi ? claudeUi.list().find((x) => x.id === sessionId) : null;
      const about = asking && !asking.collaborator
        ? { url: `/chat/${asking.id}`, chat: { id: asking.id, title: asking.longTitle || asking.title || 'Chat', ...chatProject(asking.project), mark: markOf(asking.project || '', asking.title) } }
        : {};
      notifyEvent('secretRequest', `${what}\n\nApprove it in Crundi — the prompt appears in the chat itself, or under Secrets.`, about);
    });
  }

  // ─── Scheduled chat jobs ───
  //
  // A job set to RESUME needs a conversation to resume into, and the CLI only
  // reveals a session's id once it has actually started one. So the id is
  // captured at setup: open the chat, say hello so a transcript exists, read
  // the id the CLI reports, and close it again. Every later run reattaches to
  // that same conversation and can therefore remember what it did last time.
  async function provisionChatSession(id) {
    const sch = schedule.getSchedule(id);
    if (!sch) return { ok: false, error: 'No such schedule' };
    const a = sch.action || {};
    if (a.kind !== 'chat') return { ok: false, error: 'That schedule is not a chat job' };

    lookForIcon(sch.project);
    const created = await claudeUi.create(sch.project, {
      title: (sch.name || 'Scheduled chat') + ' (setup)',
      cwd: a.cwd || '',
      model: a.model || '',
      skipPermissions: a.mode === 'skip',
      sessionMode: 'new',
      background: true,
    });
    if (!created.ok) return { ok: false, error: created.error };

    claudeUi.sendMessage(created.id,
      'hi — this conversation is the memory for a scheduled job. '
      + 'Reply with one short line confirming that, and nothing else.');

    // Poll for the id rather than racing it: system/init arrives on its own
    // schedule and there is nothing to await.
    let sessionId = '';
    for (let i = 0; i < 60 && !sessionId; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const entry = claudeUi.list().find((x) => x.id === created.id);
      sessionId = entry?.sessionId || '';
      if (entry && entry.status !== 'running') break;
    }
    try { await claudeUi.close(created.id); } catch { /* fine */ }

    if (!sessionId) return { ok: false, error: 'The chat never reported a session id, so there is nothing to resume.' };
    const upd = schedule.updateSchedule(id, { action: { ...a, session: 'resume', sessionId } });
    return upd.ok ? { ok: true, sessionId, schedule: upd.schedule } : upd;
  }

  // ─── Claude Code version watch ───
  //
  // Notifies once per version, not once per check: a six-hourly reminder about
  // the same release is a reminder you learn to ignore, and then you also
  // ignore the one that matters.
  let lastNotifiedClaude = '';
  let claudeWatchTimer = null;

  async function checkClaudeVersion() {
    try {
      const c = await claudeUpdate.status({ force: true });
      if (!c.available || !c.latest || c.latest === lastNotifiedClaude) return;
      lastNotifiedClaude = c.latest;
      const beyond = c.beyondTested
        ? `\n\nThat is newer than ${c.tested}, the version this Crundi build was tested with, so it will ask before installing.`
        : '';
      const how = c.canUpdate
        ? '\n\nUpdate it in Crundi → Settings.'
        : `\n\nIt cannot be updated from here: ${c.blocker}`;
      notifyEvent('updateAvailable',
        `⬆️ Claude Code ${c.latest} is available (you have ${c.installed}).${beyond}${how}`);
    } catch { /* a failed check is not worth waking anyone for */ }
  }

  function startClaudeVersionWatch() {
    if (claudeWatchTimer) return;
    // Not on the first tick — a server that has just started has enough to do.
    setTimeout(() => { checkClaudeVersion(); }, 60000).unref?.();
    claudeWatchTimer = setInterval(checkClaudeVersion, 6 * 60 * 60 * 1000);
    claudeWatchTimer.unref?.();
  }

  // ─── Request Handling ───

  function readBody(req) {
    return new Promise((resolve) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        // A collaborator's body names a project as the query does (changed after the plan's review, 7): one they
        // were not given is refused here, the same 403 as the query's, and the handler never goes on (this
        // promise is left unsettled; nothing holds it once the answer is sent).
        if (req.confinedTo && bodyDenied(body, req.confinedTo)) { try { json(req.confinedRes, { ok: false, error: 'Unknown project' }, 403); } catch { /* gone */ } return; }
        resolve(req.projectLevel ? projectLevelBody(body) : body);
      });
    });
  }

  /** Does this JSON body's `project` or `alias` (strings, not empty) name a project outside `allowed`? */
  function bodyDenied(raw, allowed) {
    let o;
    try { o = JSON.parse(raw); } catch { return false; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
    return ['project', 'alias'].some((k) => typeof o[k] === 'string' && o[k] !== '' && !allowed.includes(o[k].toLowerCase()));
  }

  /**
   * The routes of what belongs to a project rather than its folder (Kanban, the mind map, notes, media, schedules,
   * widgets, factories, secrets, homepool grants, the icon, the order, the system prompt): a worktree's alias in
   * `project` or `alias` is its project's there (docs/build/next-4.md A), so what they answer and the events they
   * send name the project. The stores map it too, so none ever holds a worktree's alias. The owner's only, after a
   * collaborator's alias was refused (aliasDenied): never before.
   */
  const PROJECT_LEVEL_ROUTE = /^\/api\/(kanban|mindmap|notes|media\/|schedules|widgets|factories|factory-|secrets|homepool|forwards|project-icon|projects\/(reorder|system-prompt))/;
  function projectLevelBody(raw) {
    let o;
    try { o = JSON.parse(raw); } catch { return raw; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return raw;
    let moved = false;
    for (const k of ['project', 'alias']) if (typeof o[k] === 'string' && isWorktreeAlias(o[k])) { o[k] = baseAlias(o[k]); moved = true; }
    return moved ? JSON.stringify(o) : raw;
  }

  function json(res, data, status = 200) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Crundi-Client, X-Crundi-Web',
    });
    res.end(JSON.stringify(data));
  }

  function html(res, content) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(content);
  }

  // ─── Telegram: one sign-in method and one notification channel ───
  // The bot (token + allowed username) is shared by both and lives in the
  // .env as always (TELEGRAM_BOT_TOKEN / ALLOWED_USERNAME), so existing
  // installs need nothing. It is read at start-up: a change needs a restart.
  const TOKEN_KEPT = '__crundi_token_kept__';
  /** A key's value as written in the .env file, or undefined if it is not there. */
  function envFileValue(key) {
    try {
      const content = existsSync(envPath) ? readFileSync(envPath, 'utf-8') : '';
      const m = content.match(new RegExp(`^${key}=(.*)$`, 'm'));
      return m ? m[1].trim() : undefined;
    } catch { return undefined; }
  }
  /**
   * The bot as Settings shows it. Never the token itself.
   * status: 'not-set-up' (no bot running), 'connected' (polling), 'offline'
   * (configured but not polling: bad token, network, another poller).
   */
  function telegramBotInfo() {
    const fileToken = envFileValue('TELEGRAM_BOT_TOKEN');
    const fileUser = envFileValue('ALLOWED_USERNAME');
    const savedToken = fileToken !== undefined ? fileToken : (config.botToken || '');
    const savedUser = (fileUser !== undefined ? fileUser : (config.allowedUsername || '')).replace(/^@/, '');
    const restartRequired = savedToken !== (config.botToken || '')
      || savedUser.toLowerCase() !== String(config.allowedUsername || '').replace(/^@/, '').toLowerCase();
    let running = false;
    try { running = !!(bot && typeof bot.isRunning === 'function' && bot.isRunning()); } catch { running = false; }
    const chatId = getChatId ? getChatId() : null;
    return {
      tokenSet: !!savedToken,
      allowedUsername: savedUser,
      botUsername: config.botUsername || '',
      status: !bot ? 'not-set-up' : running ? 'connected' : 'offline',
      restartRequired,
      chatId: chatId ? String(chatId) : '',
    };
  }
  /** Where the Telegram channel sends. Live, and kept across restarts. */
  function saveTelegramChatId(raw) {
    const s = String(raw ?? '').trim();
    if (s && !/^-?\d{1,20}$/.test(s)) return { ok: false, error: 'A Telegram chat ID is a number.' };
    const stateFile = join(config.dataDir, '.crundi-state.json');
    let state = {};
    try { if (existsSync(stateFile)) state = JSON.parse(readFileSync(stateFile, 'utf-8')) || {}; } catch { state = {}; }
    const newId = s ? Number(s) : null;
    state.chatId = newId;
    writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
    if (setChatId) setChatId(newId);
    return { ok: true };
  }

  /** Settings as GET /api/settings returns them (also read by the voice assistant, redacted). */
  function settingsView() {
    const content = existsSync(envPath) ? readFileSync(envPath, 'utf-8') : '';
    const settings = {};
    const KEYS = ['TELEGRAM_BOT_TOKEN', 'ALLOWED_USERNAME', 'PROJECTS_DIR', 'WEB_PORT', 'CLOUDFLARE_TUNNEL_TOKEN', 'CLOUDFLARE_TUNNEL_URL', 'DATA_DIR'];
    for (const key of KEYS) {
      const m = content.match(new RegExp(`^${key}=(.*)$`, 'm'));
      settings[key] = m ? m[1].trim() : '';
    }
    // The bot token is write-only now (Settings > Sign-in > Telegram). Older
    // clients still load this and post every field back, so they are given a
    // placeholder that the save path recognises and leaves alone; a blank
    // would wipe the token on their next save.
    if (settings.TELEGRAM_BOT_TOKEN) settings.TELEGRAM_BOT_TOKEN = TOKEN_KEPT;
    const chatId = getChatId ? getChatId() : '';
    return {
      settings, envPath, chatId: chatId ? String(chatId) : '', notifyPrefs,
      limitWarmup: limitWarmer.status(),
      // So the UI can warn before switching it off, not after.
      queuedLimitReset: chatSchedule.countPendingLimitReset(),
      systemPrompt: globalPrompt(),
      systemPromptMax: MAX_LAYER,
      autoParkMinutes, autoParkMin: MIN_TIMEOUT_MIN,
    };
  }

  // ─── Voice assistant (specs/voice-assistant.md) ───
  //
  // The owner's voice assistant: a Claude API conversation (its own key,
  // metered, separate from the subscription the chats use) with read-only
  // tools over this server's state. Owner only — collaborators never reach
  // /api/voice/* (not in their allowlist).
  const allProjects = () => Object.values(listProjects()).map(p => ({ alias: p.alias, name: p.name || p.alias, path: p.path }));
  // The chats Cru has read (read_chat): with "Cru on its own" chats ticked, it may close those without a yes.
  const cruChatReads = createChatReads();
  // The owner's turns: safe to send again, and they wait while Cru is busy (voice/turns.js).
  const cruTurnGate = createTurnGate();
  const voiceTools = makeVoiceTools({
    listProjects: allProjects,
    onReadChat: (id) => cruChatReads.mark(id),
    // Widgets (list_widgets, view_widget): the ones in each project and the
    // global ones once; a view is widget_render's screenshots and checks.
    widgets: {
      list: async (alias = '') => {
        const seen = new Set(), list = [];
        for (const a of alias ? [alias] : allProjects().map(p => p.alias)) {
          let r = null;
          try { r = await widgetApi.handleMcp('widget_list', { alias: a }); } catch { /* skip this project */ }
          for (const w of (r && r.widgets) || []) {
            const project = w.global ? '_global' : a;
            if (seen.has(project + '/' + w.id)) continue;
            seen.add(project + '/' + w.id);
            list.push({ project, id: w.id, title: w.title, slot: w.slot, state: w.state, faults: w.faults, needsApproval: w.needsApproval });
          }
        }
        return list;
      },
      view: (alias, id) => widgetApi.handleMcp('widget_render', { alias, id }),
    },
    settings: () => settingsView(),
    voiceSpend: () => voiceSettings.publicSettings(),
    services: () => getAllServiceStatus().map(sv => ({
      key: sv.key, name: sv.name, project: sv.alias, status: sv.status,
      cpuPct: sv.cpuPct, memoryMB: sv.memoryBytes ? Math.round(sv.memoryBytes / 1048576) : null,
      uptime: sv.startedAt ? formatUptime(Date.now() - new Date(sv.startedAt).getTime()) : null,
    })),
    serviceLogs: (key, lines) => getServiceLogs(key, lines),
    notes, kanban, mindmap,
    schedules: (project) => schedule.listSchedules(project),
    // Live when it can be had; otherwise the last good reading (what the top
    // bar shows), so a rate-limited usage API never leaves voice with nothing.
    usage: async () => withUsageNote(await usage.getUsageView()),
    secrets: () => secrets.listSecrets(),
    chats: () => (claudeUi ? claudeUi.list() : []).filter(c => !c.collaborator),
    // Parked (sleeping) chats: no process, so claudeUi does not list them.
    parkedChats: () => panes.listParked().filter(p => p.paneKind === 'ui'),
    terminals: () => (claudeTerminals ? claudeTerminals.list() : []),
    chatHistory: (id) => {
      const c = claudeUi && claudeUi.list().find(x => x.id === id);
      if (!c || c.collaborator) return null;
      return claudeUi.history(id);
    },
    terminalScrollback: (id) => (claudeTerminals && claudeTerminals.getScrollback ? claudeTerminals.getScrollback(id) : ''),
    docker: dockerMod,
  });
  // What voice may change (Phase 4, voice/actions.js): every action behind the
  // same gate: a locked phone waits for an unlock; anything that needs the owner's
  // yes is parked until their next message.
  const voicePending = createVoicePending();
  const voiceCtx = { pending: voicePending, locked: () => false, unrecognised: () => false, unattended: () => false, away: () => voiceSettings.getSettings().away || null };
  // Chats Cru reports on: those it set going (one turn), and those the owner
  // asked it to follow (every turn). Kept on disk (voice/watches.js), so a restart keeps a follow.
  const voiceWatches = createVoiceWatchStore({ file: join(config.dataDir, 'voice-watches.json') });
  // Where a report can be said: open voice screens (their listen sockets), and
  // the PC app, whose connection is always open even with the dropdown shut.
  const voiceListeners = new Set();
  const desktopSockets = new Set();
  // The PC clients connected, and which one shows the kid screen (capability 'voice-kid-screen').
  const kidScreens = createKidScreens();
  /** A person's own act from a PC client (by its sign-in, which its socket shares): that PC client is the one used last. */
  function kidUsedBy(req) {
    try {
      if (clientVersion.identifyClient(req).kind !== 'desktop') return;
      const fam = tokens.get(extractToken(req))?.familyId || '';
      if (!fam) return;
      for (const ws of desktopSockets) if (ws.family === fam) kidScreens.used(ws);
    } catch { /* not worth a failure */ }
  }
  const lastSaidBy = (id) => {
    const h = claudeUi && claudeUi.history ? claudeUi.history(id) : null;
    const m = (h && h.messages || []).filter(x => x.kind === 'assistant-text' && String(x.text || '').trim()).pop();
    return m ? String(m.text).replace(/\s+/g, ' ').trim().slice(0, 1500) : '';
  };
  /**
   * Something from Cru for the owner: said by Cru where a voice screen is
   * open, else by the PC (it opens its dropdown and says it), else kept in
   * Crundi's inbox; and a phone notification, since the owner may not be at
   * the PC.
   *
   * A report (a watched chat) always asks Cru too, whether or not a screen
   * is open: Cru may act on it (relay between chats it follows, a job's next
   * step), and its own words are said, or kept for the owner and pushed. Only
   * when Cru can't answer does the fixed [line] go out instead, so a report
   * is never lost. holdIfBusy: Cru still busy after the queue's wait gives
   * { busy } back for the caller to try again, rather than the fixed line.
   * A wake-up (wake: a ticker or a trigger) always asks Cru, and Cru may say
   * nothing: then nothing is said, kept or pushed. Answers { ok, quiet?, said?, busy? }.
   */
  // Cru's messages nobody has read yet: counted until the owner opens Cru's chat view.
  const voiceUnread = (() => {
    const file = join(config.dataDir, 'voice-memory', 'unread.json');
    let st = { count: 0, latestAt: 0, line: '' };
    try { st = { ...st, ...JSON.parse(readFileSync(file, 'utf-8')) }; } catch { /* none yet */ }
    const save = () => { try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(st), { mode: 0o600 }); } catch { /* best effort */ } broadcastSSE('voice-unread', { count: st.count, latestAt: st.latestAt }); };
    return {
      add(line) { st.count += 1; st.latestAt = Date.now(); st.line = String(line || '').slice(0, 200); save(); },
      seen() { if (st.count) { st.count = 0; save(); } },
      get state() { return { count: st.count, latestAt: st.latestAt, line: st.line }; },
    };
  })();
  // A report kept in Cru's history in the fixed words: a full note with what goes round it.
  const REPORT_KEEP = 4000;
  async function cruDeliver({ note, wake = false, line = '', detail = '', chatId = '', project = '', chatTitle = '', needsOwner = false, tag = 'cru', url = '/', holdIfBusy = false, fill = null }) {
    // A watched chat's report is put together when Cru's turn for it comes: what the chat did meanwhile is in it.
    let filled = !fill, kidLater = false;
    const take = () => {
      // Kid mode came on while it waited for her: not now, it goes the kid mode way when it is tried again.
      if (kidOn() && kidLater) return null;
      const f = fill();
      if (!f) return null;
      filled = true;
      ({ note, line, detail, needsOwner, wake } = f);
      return { note, wake };
    };
    let open = [...voiceListeners].filter(ws => ws.readyState === 1);
    let pcs = [...desktopSockets].filter(ws => ws.readyState === 1);
    let spoken = false;
    let r = null;
    // Kid mode: Cru's news for the owner is never said on the kid screen; it waits (a wake-up comes back later).
    if (kidOn()) {
      if (!filled && !take()) return { ok: true, quiet: true };
      // A step of one of her jobs is hers to handle: kept until kid mode is over (wait), however long that is.
      if (wake) return { ok: false, busy: true, wait: !!fill && !needsOwner, error: 'kid mode' };
      try { voiceMemory.remember({ said: `[Report for the owner, not said by them] ${String(note || line).slice(0, REPORT_KEEP)}`, speak: line, show: detail || '' }); voiceUnread.add(line); } catch { /* best effort */ }
      mobilePush.send(line, { title: 'Cru', url: '/?cru=chat', tag, cruChat: true, chatId: chatId || undefined }).catch(() => {});
      return { ok: true, said: 'push' };
    }
    { // Every report and wake-up asks Cru, a screen open or not.
      kidLater = true;
      r = await voiceAgent.report(fill ? take : note, wake ? { wake: true } : {}).catch(() => null);
      if (r && r.dropped) return kidOn() ? { ok: false, busy: true, wait: true, error: 'kid mode' } : { ok: true, quiet: true };
      // The server is stopping, and her with it: the report stays on disk for the next start.
      if (fill && goingDown && !(r && r.ok)) return { ok: false, busy: true, error: 'stopping' };
      if (!wake && holdIfBusy && r && r.ok === false && r.error === 'busy') return { ok: false, busy: true, error: 'busy' };
      if (!filled && !take()) return kidOn() ? { ok: false, busy: true, wait: true, error: 'kid mode' } : { ok: true, quiet: true };
      // It may have waited behind the owner's turn (brain.js queue): said where Cru is open now.
      open = [...voiceListeners].filter(ws => ws.readyState === 1);
      pcs = [...desktopSockets].filter(ws => ws.readyState === 1);
      if (wake) {
        if (!r || !r.ok) return { ok: false, busy: !!r && r.error === 'busy', error: (r && r.error) || 'Cru did not answer' };
        if (!String(r.speak || '').trim() && !String(r.show || '').trim() && !(r.media && r.media.length)) return { ok: true, quiet: true };
      }
      if (r && r.ok && (r.speak || r.show || (r.media && r.media.length))) {
        const media = Array.isArray(r.media) && r.media.length ? r.media : undefined;
        // What Cru said during this turn (say_now), each its own message, just before the report (the screens' news queue keeps the order).
        const before = (Array.isArray(r.updates) ? r.updates : []).map((u) => String((u && u.speak) || '').trim()).filter(Boolean);
        const msg = JSON.stringify({ type: 'report', speak: r.speak || '', show: r.show || '', chat: chatId, media });
        if (open.length) {
          for (const ws of open) { try { for (const b of before) ws.send(JSON.stringify({ type: 'report', speak: b, show: '', chat: chatId })); ws.send(msg); } catch { /* gone */ } }
          return { ok: true, said: 'screen' };
        }
        // No voice screen open: the PC says it (its connection stays open)…
        // A question or a permission brings the PC window forward; a finished turn doesn't.
        const pcMsg = JSON.stringify({ type: 'voice-report', speak: r.speak || '', show: r.show || '', chat: chatId, needsOwner, media });
        for (const ws of pcs) { try { for (const b of before) ws.send(JSON.stringify({ type: 'voice-report', speak: b, show: '', chat: chatId, needsOwner })); ws.send(pcMsg); } catch { /* gone */ } spoken = true; }
      }
    }
    // Cru answered (a wake-up always has by here): the words are its own.
    const answered = !!(r && r.ok && String(r.speak || r.show || '').trim());
    if (answered) {
      const said = String(r.speak || r.show).replace(/\s+/g, ' ').trim();
      line = said.slice(0, 200);
      detail = r.speak ? String(r.show || '') : (said.length > 200 ? said : '');
    }
    // Not said anywhere: kept in Cru's own history (its chat view) as unread,
    // not in the inbox; the Cru mark shows a dot until it is read.
    if (!spoken) {
      try {
        // Cru's answer is already in the history (its turn, onTurnDone); a report it couldn't take is put there now, in the fixed words.
        if (!wake && !answered) voiceMemory.remember({ said: `[Report for the owner, not said by them] ${String(note || line).slice(0, REPORT_KEEP)}`, speak: line, show: detail || '', updates: r && Array.isArray(r.updates) && r.updates.length ? r.updates : null });
        voiceUnread.add(line);
      } catch (err) { console.warn('[voice] could not keep the report:', err.message); }
    }
    // …and the phone, whose connection drops when Cru is closed, gets a
    // notification, since the owner may not be at the PC. It opens Cru's chat view.
    mobilePush.send(`${line}${detail ? ' ' + detail.slice(0, 120) : ''}`, { title: 'Cru', url: '/?cru=chat', tag, cruChat: true, speak: line, chatId: chatId || undefined }).catch(() => {});
    return { ok: true, said: spoken ? 'pc' : 'push' };
  }
  /**
   * What Cru may do about prompts a chat waits on: answer them itself (a chat
   * it runs; a permission in admin mode), or read them out to the owner and
   * answer as he says. '' when none can be answered from here.
   */
  function cruPromptHowTo(id, cards) {
    const ok = (cards || []).filter(cruAnswerable);
    if (!ok.length) return '';
    const own = cruRunsChat(id);
    const admin = voiceSettings.adminOn();
    const ids = ok.map(p => p.requestId).join(', ');
    if (own) return ` It is a chat you run: answer it yourself on your own judgement (answer_chat_prompt, requestId ${ids}) when the answer is plain and safe; it is logged. Ask the owner only when it really is his call.`;
    if (admin && ok.every(p => p.kind === 'permission')) return ` Admin mode is on: you may allow or deny it yourself on your own judgement (answer_chat_prompt, requestId ${ids}); it is logged. Tell the owner briefly what you answered.`;
    return ` Read it out to the owner in plain words (the choices, or what it wants to do) and answer as he says (answer_chat_prompt, requestId ${ids}; read_chat has it in full).${admin ? ' Admin mode is on: a permission you may allow or deny yourself.' : ''}`;
  }
  // A watched chat, only when it finishes its turn or needs the owner, never
  // at every step, so Cru doesn't chatter.
  // When it is told, and how several turns become one report: voice/chat-reports.js.
  function voiceReportFill(id, take, last) {
    const h = take();
    if (!h) return null;
    const term = claudeUi ? claudeUi.list().find((x) => x.id === id) : null;
    // What it asked, as it stands now: answered meanwhile, or gone with a restart, it waits no more.
    const cards = ((term && term.pending) || []).filter((p) => h.asks.some((a) => a.ids.includes(String(p.id))));
    const asks = h.asks.map((a) => ({ what: a.what, open: cards.some((p) => a.ids.includes(String(p.id))) }));
    const howTo = cards.length ? cruPromptHowTo(id, cards) : '';
    const words = reportWords({ ...h, asks, gone: !term && !panes.has(id), busy: !!term && term.agentState === 'working' });
    // One of Cru's jobs: what to do with it (jobs.js).
    const job = cruJobs.forChat(id);
    const jobLine = job ? ` This chat is your job ${job.id} on the card "${job.title}" (${job.project}): check what it did (read_chat if you need more than its last message). More to do: send_to_chat the next step. Finished and checked: finish_job done. Blocked on the owner: finish_job stuck and tell him what is needed. Say nothing to him for an ordinary step. All of this is your own work: it needs no yes from him.${cruJobs.queue().length ? ` Your queue from the owner has ${cruJobs.queue().length} card${cruJobs.queue().length === 1 ? '' : 's'} next (list_jobs): when this job is done, start the next with start_job, without asking him.` : ''}` : '';
    return {
      note: `${words.note}${jobLine}${howTo}`, line: words.line, detail: words.detail, needsOwner: cards.length > 0,
      // A job's ordinary turn is Cru's to handle (a wake-up: it may stay quiet);
      // one waiting on the owner is still told to him.
      // A prompt in a chat Cru runs is Cru's to answer (howTo says so): handled as a wake-up too.
      // The last try of a job's step is a plain report: told to the owner, never dropped.
      wake: !!job && !last && (!cards.length || !!howTo),
    };
  }
  const chatReports = createChatReports({
    store: voiceWatches,
    atOnce: (id) => !!cruJobs.forChat(id),
    working: (id) => { const c = claudeUi && claudeUi.list().find((x) => x.id === id); return !!c && c.agentState === 'working'; },
    deliver: (id, take, { last }) => cruDeliver({
      fill: () => voiceReportFill(id, take, last),
      chatId: id, tag: `voice-watch-${id}`, url: `/chat/${id}`,
      // Still busy after the queue's wait (10 min): tried again; the last try gives the fixed line.
      holdIfBusy: !last,
    }),
  });
  // What was held when the server stopped.
  chatReports.resume();
  const unwatchChat = (id) => { const had = voiceWatches.unwatch(id); chatReports.drop(id); return had; };
  if (claudeUi && claudeUi.onTurnEnd) claudeUi.onTurnEnd((id, messages) => { chatReports.turnEnded(id, turnWords(messages)); });
  // Its Claude Code ended in the middle of a turn: that turn has no end of its own, and is told as broken off.
  if (claudeUi && claudeUi.onChatEnded) claudeUi.onChatEnded((id, why) => {
    if (why !== 'exit' || goingDown || !voiceWatches.has(id)) return;
    const m = claudeUi.meta(id);
    if (!m || m.running || (m.state !== 'working' && m.state !== 'needs-input')) return;
    const h = claudeUi.history(id);
    const said = turnWords(h && h.messages, { ended: false });
    chatReports.turnEnded(id, `${said ? said.slice(0, 1200) + ' ' : ''}(broken off: its Claude Code ended before the turn was finished)`);
  });
  // Waiting on the owner (a permission or a question): said once per card.
  // Admin mode: a permission prompt in any of the owner's chats (not a
  // collaborator's, not a factory's) wakes Cru, who may answer it on its own
  // judgement or leave it to him. Once per card.
  const cruAdminTold = new Map();
  function cruAdminPrompt(id, tries = 0) {
    const c = claudeUi.list().find(x => x.id === id);
    const cards = ((c && c.pending) || []).filter(p => cruAnswerable(p) && p.kind === 'permission');
    if (!cards.length) { cruAdminTold.delete(id); return; }
    if (!voiceSettings.adminOn() || c.collaborator || c.factory || c.background) return;
    const told = cruAdminTold.get(id) || new Set();
    const fresh = tries ? cards : cards.filter(p => !told.has(p.id));
    for (const p of fresh) told.add(p.id);
    cruAdminTold.set(id, told);
    if (!fresh.length) return;
    const name = `the "${c.longTitle || c.title || 'untitled'}" chat in ${c.project}`;
    cruDeliver({
      note: `${name} is waiting on the owner: ${fresh.map(p => cruPendingLine(p)).join('; and ')}.${cruPromptHowTo(id, fresh)} If it is plainly safe and what the chat is there to do, allow it; if it is risky or not plainly what he wants, leave it to him (reply QUIET, or tell him briefly).`,
      wake: true, chatId: id, project: c.project, tag: `voice-admin-${id}`, url: `/chat/${id}`,
    }).then((r) => {
      // Cru was busy talking: tried again shortly, while it still waits.
      if (r && r.busy && tries < 6) setTimeout(() => cruAdminPrompt(id, tries + 1), 20000).unref?.();
    }).catch(() => {});
  }
  if (claudeUi && claudeUi.onPendingChange) claudeUi.onPendingChange((id) => {
    const w = voiceWatches.get(id);
    if (!w) { cruAdminPrompt(id); return; }
    const c = claudeUi.list().find(x => x.id === id);
    const cards = (c && c.pending) || [];
    const fresh = cards.filter(p => p && p.id && !(w.told || (w.told = new Set())).has(p.id));
    if (!fresh.length) return;
    for (const p of fresh) w.told.add(p.id);
    const what = fresh.map(p => cruPendingLine(p) || 'something').join('; and ');
    const h = claudeUi.history(id);
    // What it said before asking; the turn before's words only when that turn is not in the report itself.
    const text = turnWords(h && h.messages, { ended: false }) || (voiceWatches.held(id) ? '' : lastSaidBy(id));
    chatReports.asked(id, what, { ids: fresh.map(p => p.id), text });
  });
  // Cru's own tickers and triggers (voice/wakeups.js): built-in, read-only
  // reasons to wake Cru, each off until switched on. A wake-up asks Cru, who
  // may stay quiet, say something (cruDeliver) or alert the owner.
  const wakeStore = createWakeupStore({
    file: join(config.dataDir, 'voice-wakeups.json'), onChange: () => broadcastSSE('voice-wakeups', {}),
    // The heartbeat (autonomy.js): Cru's regular look round, off until switched on.
    builtins: [{ id: HEARTBEAT_ID, name: 'Heartbeat', every: 30, from: '08:00', to: '22:00', purpose: `Your regular look round: go through your checklist (${HEARTBEAT_FILE}), your jobs and what is waiting; act where you may, and say nothing unless something needs the owner.` }],
  });
  const wakeEngine = createWakeupEngine({
    store: wakeStore,
    prepare: (item) => (item.id === HEARTBEAT_ID ? heartbeatNote() : ''),
    overLimit: () => voiceAgent.which === 'api' && voiceSettings.overLimit(),
    report: async (note, item) => {
      const r = await cruDeliver({ note, wake: true, tag: `voice-wake-${item.id}`, url: '/' });
      if (!r.busy) console.log(`[voice] ${item.type} "${item.name}" woke Cru: ${r.quiet ? 'stayed quiet' : r.ok ? `said it (${r.said})` : (r.error || 'no answer')}`);
      return r;
    },
  });
  const wakeDefs = wakeupToolDefs({
    store: wakeStore, engine: wakeEngine,
    // Cru's alert: the alert_user path (its per-hour limits), without waiting for the answer.
    alert: async ({ title, body, urgent }) => {
      const r = await alerter.alert({ title, body, level: urgent ? 'urgent' : 'normal' }, { url: '/' });
      if (r.ok && r.delivered === 'phone') {
        try { inbox.add({ kind: 'alert', cru: true, title: String(title || 'Alert'), text: String(body || '') }); } catch (err) { console.warn('[inbox] could not keep the alert:', err.message); }
      }
      const { alertId, ...rest } = r;
      return rest;
    },
  });
  // Every usage reading, for the usage_above triggers: the Usage API ones
  // (broadcastUsage reads it each minute anyway) and Claude Code's own
  // rate_limit_event from any chat or Cru turn, which keeps coming while the
  // API answers 429. Pushed, not polled: a crossing wakes Cru at once.
  usage.onUsageReading((r) => { try { wakeEngine.usage(r); } catch (err) { console.warn('[voice] usage trigger check failed:', err.message); } });
  // Claude Code's report reaches the meters too, so they move with every
  // chat turn while the API is rate limited (at most every 15 s; an API
  // reading is already being broadcast by whoever fetched it).
  let ccUsagePushAt = 0;
  usage.onUsageReading((r) => {
    if (!r || r.source !== 'claude' || Date.now() - ccUsagePushAt < 15_000) return;
    ccUsagePushAt = Date.now();
    broadcastUsage();
  });
  // What chats do, for the chat_finished / chat_waiting / collaborator triggers.
  const wakeTold = new Map();   // chat id -> pending card ids already told
  if (claudeUi && claudeUi.onTurnEnd) claudeUi.onTurnEnd((id) => {
    const c = claudeUi.list().find(x => x.id === id);
    if (c) wakeEngine.event('chat_finished', { chat: c });
  });
  if (claudeUi && claudeUi.onPendingChange) claudeUi.onPendingChange((id) => {
    const c = claudeUi.list().find(x => x.id === id);
    const cards = ((c && c.pending) || []).filter(p => p && p.id);
    const told = wakeTold.get(id) || new Set();
    const fresh = cards.filter(p => !told.has(p.id));
    wakeTold.set(id, new Set(cards.map(p => p.id)));
    if (!cards.length) wakeTold.delete(id);
    if (!c || !fresh.length) return;
    wakeEngine.event('chat_waiting', { chat: c, what: `${fresh.map(p => cruPendingLine(p) || 'something').join('; and ')}.${cruPromptHowTo(id, fresh)}` });
  });
  // Every 30 s: the times, and a reading of the machine. Docker and the
  // process list are read only while a trigger needs them.
  let wakeCpus = osCpus();
  setInterval(async () => {
    try {
      wakeEngine.scan();
      const kinds = wakeEngine.kindsOn();
      const cur = osCpus();
      const sample = { cpuPct: cpuPercent(wakeCpus, cur), memPct: memoryPercent() };
      wakeCpus = cur;
      if (!kinds.size) return;
      sample.chats = (claudeUi ? claudeUi.list() : []).map(c => ({ id: c.id, title: c.longTitle || c.title || '', project: c.project, collaborator: c.collaborator || null }));
      sample.services = getAllServiceStatus().map(sv => ({ key: sv.key, name: sv.name, status: sv.status }));
      if (kinds.has('container_unhealthy')) {
        const d = await dockerMod.listContainers().catch(() => null);
        if (d && d.ok) sample.containers = d.containers.map(c => ({ name: c.name, health: c.health || '' }));
      }
      if (kinds.has('process_started') || kinds.has('process_stopped')) sample.processes = await listProcessNames().catch(() => null) || undefined;
      wakeEngine.sample(sample);
    } catch (err) { console.warn('[voice] wake-up check failed:', err.message); }
  }, 30 * 1000).unref();
  // Files the owner gives Cru (voice/attachments.js, capability 'voice-attach').
  const cruFiles = createAttachmentStore({ dir: join(config.dataDir, 'voice-memory', 'attachments') });
  // ─── Cru on its own (voice/autonomy.js, jobs.js) ───
  // The day's log (/memories/log/YYYY-MM-DD.md): what Cru did by itself.
  const cruLog = createDailyLog({ read: (p) => voiceMemory.notebook.read(p), save: (p, t) => voiceMemory.notebook.save(p, t), list: () => voiceMemory.notebook.list() });
  const cruJobs = createJobStore({ file: join(config.dataDir, 'voice-jobs.json'), onChange: () => broadcastSSE('voice-jobs', {}) });
  // The chats Cru started itself (start_chat): with its jobs' chats, the ones
  // it runs, whose prompts it may answer on its own judgement. Kept across
  // restarts (a chat keeps its id when resumed); the latest 200.
  const cruStartedFile = join(config.dataDir, 'voice-started-chats.json');
  const cruStarted = (() => { try { return new Set(JSON.parse(readFileSync(cruStartedFile, 'utf8')).chats || []); } catch { return new Set(); } })();
  function cruMarkStarted(id) {
    if (!id || cruStarted.has(id)) return;
    cruStarted.add(id);
    const keep = [...cruStarted].slice(-200);
    cruStarted.clear(); for (const x of keep) cruStarted.add(x);
    try { writePrivateFile(cruStartedFile, JSON.stringify({ chats: keep })); } catch (err) { console.warn('[voice] could not keep the chats Cru started:', err.message); }
  }
  const cruRunsChat = (id) => !!cruJobs.forChat(id) || cruStarted.has(id);
  // Every prompt Cru answers is written to the day's log; one it approved on
  // its own in admin mode, to the admin log as well.
  function cruLogPromptAnswer(r) {
    const answer = typeof r.answer === 'string' ? r.answer : Object.values(r.answer || {}).join('; ');
    cruLog.add(`Answered the "${r.title || 'untitled'}" chat in ${r.project} (${r.asked}): ${answer}${r.message ? ` ("${String(r.message).slice(0, 80)}")` : ''}, ${r.why}`);
    if (r.admin) {
      try { mkdirSync(join(config.dataDir, 'voice-memory'), { recursive: true }); appendFileSync(join(config.dataDir, 'voice-memory', 'admin-log.jsonl'), JSON.stringify({ at: new Date().toISOString(), tool: 'answer_chat_prompt', chat: r.chat, project: r.project, title: r.title, asked: r.asked, answer: r.answer }) + '\n', { mode: 0o600 }); } catch { /* best effort */ }
    }
  }
  // Questions from an unattended turn: Approve / Decline on every device.
  const cruAsks = createOwnerAsks({
    onAsk: (a) => {
      broadcastApprovals();
      mobilePush.send(a.title, { title: 'Cru asks', url: '/', tag: 'cru-ask' }).catch(() => {});
    },
    onDone: async (a, choice) => {
      broadcastApprovals();
      let note;
      if (choice === 'yes') {
        let r;
        try { r = await a.run(); } catch (e) { r = { ok: false, error: e.message }; }
        cruLog.add(`Owner approved: ${a.title} -> ${r && r.ok === false ? 'failed: ' + (r.error || '') : 'done'}`);
        note = `[The owner approved on his phone: "${a.title}"] It was carried out. Result: ${JSON.stringify(r || {}).slice(0, 600)}. Carry on with what it was for; say something only if he needs to know.`;
      } else {
        cruLog.add(`Owner ${choice === 'no' ? 'declined' : 'did not answer'}: ${a.title}`);
        note = `[The owner ${choice === 'no' ? 'declined' : 'did not answer, in 12 hours,'} on his phone: "${a.title}"] Nothing was done. Don't ask again for the same thing; leave it, or mention it when he is next talking to you.`;
      }
      setTimeout(() => { cruDeliver({ note, wake: true, tag: 'cru-ask-done', url: '/' }).catch(() => {}); }, 300);
    },
  });
  setInterval(() => cruAsks.expire(), 60 * 1000).unref();
  /** Switch Cru on its own off; everything: also pause the wake-ups, drop the asks, pause the jobs. */
  function cruAwayOff({ everything = false } = {}) {
    const was = voiceSettings.getSettings().away || {};
    voiceSettings.updateSettings({ away: { ...was, on: false } });
    let paused = 0, dropped = 0, jobs = 0;
    if (everything) {
      for (const x of wakeStore.enabled()) { try { wakeStore.setEnabled(x.id, false); paused++; } catch { /* gone */ } }
      dropped = cruAsks.clear();
      jobs = cruJobs.pauseAll();
      broadcastApprovals();
    }
    cruLog.add(everything ? `Stopped everything: on-my-own off, ${paused} wake-ups paused, ${dropped} questions dropped, ${jobs} jobs paused` : 'On-my-own switched off');
    for (const ws of voiceListeners) { try { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'settings' })); } catch { /* gone */ } }
    broadcastSSE('voice-settings', {});
    return { ok: true, away: false, ...(everything ? { wakeupsPaused: paused, questionsDropped: dropped, jobsPaused: jobs } : {}) };
  }
  // A routine of Cru's as a Claude skill (share_routine).
  function cruRoutineText(name) {
    const n = String(name || '').replace(/\.md$/, '').replace(/[^A-Za-z0-9._-]/g, '');
    return n ? voiceMemory.notebook.read(`/memories/routines/${n}.md`) : '';
  }
  function cruShareRoutine(name, alias = '') {
    const text = cruRoutineText(name);
    if (!text) return { ok: false, error: `No routine called "${name}"` };
    const n = ('cru-' + skills.slug(String(name).replace(/\.md$/, ''))).slice(0, 60);
    const scope = alias || 'global';
    const first = text.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) || n;
    const content = `---\nname: ${n}\ndescription: ${JSON.stringify(('Cru\'s routine: ' + first).slice(0, 300))}\n---\n\n${text.trim()}\n`;
    const have = skills.get(scope, n);
    if (!have || have.ok === false) { const c = skills.create(scope, { name: n, description: first.slice(0, 300) }); if (!c.ok) return c; }
    const w = skills.writeFile(scope, n, 'SKILL.md', { content });
    if (w && w.ok === false) return w;
    cruLog.add(`Shared the routine "${name}" as the skill ${n} (${alias || 'every project'})`);
    return { ok: true, skill: n, where: alias || 'every project' };
  }
  // The heartbeat: a built-in ticker that reads Cru's checklist; an empty one skips the call.
  function heartbeatNote() {
    const list = voiceMemory.notebook.read(HEARTBEAT_FILE);
    const open = cruJobs.list();
    if (checklistEmpty(list) && !open.length) return null;
    const chats = new Map((claudeUi ? claudeUi.list() : []).map((c) => [c.id, c]));
    const jobs = open.map((j) => { const c = chats.get(j.chatId); const last = (j.notes || []).slice(-1)[0]; return `- ${j.id} "${j.title}" (${j.project}), ${j.status}, ${Math.round((Date.now() - j.startedAt) / 60000)} min, chat ${c ? (c.status || 'open') : 'gone'}${last ? `; last note: ${last.text}` : ''}`; }).join('\n');
    const asks = cruAsks.pending().map((a) => `- ${a.title}`).join('\n');
    const log = cruLog.tail(10);
    return `\n[Your checklist, ${HEARTBEAT_FILE}:\n${String(list || '(empty)').trim().slice(0, 2500)}]${jobs ? `\n[Your open jobs:\n${jobs}]` : ''}${asks ? `\n[Waiting on the owner's phone:\n${asks}]` : ''}${log ? `\n[Today so far (/memories/log):\n${log}]` : ''}\nGo through the checklist now, quickly, with the fewest lookups that answer it. Act where you may. If nothing needs him (the usual case), reply with just QUIET: that word alone, nothing is said. Never report that all is well. Keep the checklist current: add what he asks you to keep an eye on, drop what is over.`;
  }
  // Routine nudges (after Hermes): a turn that took many steps, or found the
  // way past a failure, may be worth keeping as a routine.
  const cruSteps = { n: 0, failed: false, recovered: false, nudge: '' };
  function cruStepDone(name, out) {
    if (['memory', 'memory_search', 'list_wakeups', 'close_voice', 'cancel_action'].includes(name)) return;
    cruSteps.n++;
    const bad = !out || out.ok === false || !!out.error;
    if (bad) cruSteps.failed = true; else if (cruSteps.failed) cruSteps.recovered = true;
  }
  function cruTurnBegins() {
    const { n, recovered } = cruSteps;
    cruSteps.nudge = n >= 5 || recovered ? `[Your last turn took ${n} steps${recovered ? ', and found the way past a failure' : ''}. If it is something he may ask for again, save it as a routine in /memories/routines/ in this same turn (or patch the routine you followed where it fell short): when to use it, then the steps. Skip it if it was a one-off.]` : '';
    cruSteps.n = 0; cruSteps.failed = false; cruSteps.recovered = false;
  }
  // Cru and the browser drawer: every project's tabs (voice/browser-tools.js).
  const cruBrowser = makeCruBrowserTools({ call: (tool, args) => (mcpDispatch ? mcpDispatch(tool, args) : Promise.resolve({ ok: false, error: 'Browser tools are not available on this server.' })) });
  const voiceActions = makeVoiceActionTools({
    browserDefs: cruBrowser.actions,
    chats: () => (claudeUi ? claudeUi.list() : []).filter(c => !c.collaborator),
    // Cru passing something on: relayed, not the person typing in that chat.
    sendMessage: (id, text) => claudeUi.sendMessage(id, text, { by: 'owner', synthetic: true }),
    createChat: (alias, opts) => claudeUi.create(alias, opts),
    markStarted: cruMarkStarted,
    chatRead: (id) => cruChatReads.fresh(id),
    chatReadForget: (id) => cruChatReads.forget(id),
    // A chat's question or permission prompt, answered by Cru (the card says so).
    respondChat: (id, answer) => claudeUi.respond(id, answer),
    cruRuns: cruRunsChat,
    // A card Cru is working: one of its open jobs, or in the owner's queue (its housekeeping runs on a wake-up without asking).
    cruCard: (alias, taskId) => cruJobs.list().some(j => j.project === alias && j.taskId === String(taskId)) || cruJobs.queued(alias, taskId),
    // Admin mode, as the admin tools see it: on, a model that may hold it, and not another voice.
    adminOn: () => { const v = voiceOwnerVerdict; const owner = v && typeof v === 'object' ? v.owner : v; return voiceSettings.adminOn() && owner !== false; },
    logPromptAnswer: cruLogPromptAnswer,
    parkedChats: () => panes.listParked().filter(p => p.paneKind === 'ui'),
    closeChat: (id) => {
      // A parked chat has no process to close: discard its pane, as its Close button does.
      if (panes.has(id) && !(claudeUi.list() || []).some(c => c.id === id)) {
        try { chatSchedule.discardFor(id, panes.conversationOf(id)); } catch { /* best effort */ }
        panes.forget(id); broadcastState();
        return { ok: true };
      }
      const conv = (claudeUi.meta(id) || {}).sessionId || '';
      const r = claudeUi.close(id);
      if (r && r.ok !== false) { try { chatSchedule.discardFor(id, conv); } catch { /* best effort */ } panes.forget(id); }
      return r;
    },
    parkChat: (id) => { const r = panes.park(id, 'manual'); broadcastState(); return r; },
    resumeChat: async (id) => { const r = await panes.resume(id, {}); broadcastState(); return r; },
    // A chat Cru set going (auto) is reported on for its turn; one the owner
    // asked to follow keeps being reported on. Auto never turns a follow off.
    watch: (id, title, project, { follow = false } = {}) => voiceWatches.watch(id, title, project, { follow }),
    unwatch: unwatchChat,
    listProjects: allProjects,
    projectsDir: () => getProjectMode().projectsDir || '',
    registerProject: (alias, path, name) => { const r = registerProject(alias, path, name, { create: true }); broadcastState(); return r; },
    kanban, notes, mindmap, chatSchedule,
    // Cru compacting or restarting its own conversation (after the turn).
    conversation: { requestAfterTurn: (kind, summary) => voiceAgent.requestAfterTurn(kind, summary) },
    onSettingsChanged: () => { for (const ws of voiceListeners) { try { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'settings' })); } catch { /* gone */ } } },
    schedules: schedule,
    services: () => getAllServiceStatus().map(sv => ({ key: sv.key, name: sv.name })),
    voiceSettings,
    wakeupDefs: wakeDefs,
    jobDefs: jobToolDefs({
      jobs: cruJobs, kanban,
      project: (alias) => { const p = allProjects().find(x => x.alias === String(alias || '').toLowerCase()); if (!p) throw new Error(`No project called "${alias}". Use list_projects.`); return p; },
      createChat: (alias, opts) => claudeUi.create(alias, opts),
      sendMessage: (id, text) => claudeUi.sendMessage(id, text, { by: 'owner', synthetic: true }),
      watch: (id, title, project, { follow = false } = {}) => voiceWatches.watch(id, title, project, { follow }),
      unwatch: unwatchChat,
      chats: () => (claudeUi ? claudeUi.list() : []),
      log: (line) => cruLog.add(line),
    }),
    serviceOp: (key, op) => (op === 'start' ? startService(key) : op === 'stop' ? stopService(key) : restartService(key)),
    routineText: cruRoutineText,
    // Attachments passed on to a chat: copied into its project's attachments folder.
    passOn: (ids, alias) => { const p = allProjects().find(x => x.alias === String(alias || '').toLowerCase()); if (!p || !p.path) throw new Error(`No project folder for ${alias}`); return passOnAttachments(cruFiles, ids, p.path, ensureAttachmentsDir); },
    shareRoutine: cruShareRoutine,
    awayOff: cruAwayOff,
    askOwner: (q) => cruAsks.ask(q),
    // At a voice screen now (Cru's reply is said there): a wake-up's question is asked there first,
    // and goes to his phone only if he does not answer (actions.js ESCALATE_MS).
    ownerHere: () => [...voiceListeners].some((ws) => ws.readyState === 1),
    onAwayAct: (tool, input) => cruLog.add(`On my own: ${tool.replace(/_/g, ' ')} ${JSON.stringify(input).slice(0, 160)}`),
    broadcast: (tool, input = {}) => {
      // Background listening is the phone's: every open app is told, so the order reaches the
      // phone even when it was confirmed on the PC or the web (capability 'voice-phone-action-push').
      if (tool === 'set_background_listening') { broadcastOwnerSSE('voice-phone-action', { type: 'background-listening', minutes: input.minutes === undefined ? 30 : Number(input.minutes) || 0 }); return; }
      if (/kanban/.test(tool)) broadcastKanban(input.project);
      else if (/note/.test(tool)) broadcastNotes(input.project, {});
      else if (/mindmap/.test(tool)) broadcastMindmap();
      else if (/schedule/.test(tool)) broadcastSSE('schedule', {});
      else broadcastState();
    },
  }, voiceCtx);
  // Full admin mode (switched on by hand in Settings): run_command, write_file.
  // voiceOwnerVerdict is the speaker check of the turn being answered:
  // true (the owner), false (another voice), null (typed, or no check).
  let voiceOwnerVerdict = null;
  // Is it the owner speaking? (voice/speaker.js: his enrolled voice, each
  // utterance checked as it is heard, the verdict looked up by its turn.)
  const voiceSpeaker = createVoiceSpeaker({ dir: join(config.dataDir, 'voice-memory') });
  /**
   * The voice rules for one turn: sets the admin tools' verdict and says
   * whether changes are held back ("Only act on my voice").
   * @param verdict  { owner, reason } of what was heard, or null (none found)
   */
  // The last full-length turn in the owner's recognised voice (or typed): a
  // taught short reply just after it may answer in admin mode. Another voice resets it.
  let voiceOwnerFullAt = 0;
  function voiceTurnRules({ typed = false, verdict = null } = {}) {
    const recentOwner = Date.now() - voiceOwnerFullAt <= VOICE_ADMIN_FOLLOW_MS;
    const p = voiceTurnPolicy({ enrolled: voiceSpeaker.enrolled, ownerOnly: voiceSettings.getSettings().ownerOnly !== false, typed, verdict, answering: voicePending.verifiedWaiting(120_000), recentOwner });
    if (typed || (verdict && verdict.owner === true && !verdict.brief)) voiceOwnerFullAt = Date.now();
    else if (verdict && verdict.owner === false) voiceOwnerFullAt = 0;
    // admin: set as the turn starts (beforeTurn), never while another still runs.
    // Who spoke, in words for Cru's context line.
    const who = typed ? 'typed by the signed-in owner'
      : !voiceSpeaker.enrolled ? 'no voice enrolled yet, so you cannot tell voices apart (the owner can enrol in Settings, Voice assistant, Your voice)'
        : verdict && verdict.owner === true ? 'spoken in the owner\'s recognised voice'
          : verdict && verdict.owner === false ? 'spoken in a voice not recognised as the owner\'s'
            : 'spoken, too short (or not checkable) to tell whose voice';
    return { unrecognised: p.unrecognised, confirmOk: p.confirmOk, voice: p.admin, who, speaker: { owner: verdict ? verdict.owner ?? null : null, unrecognised: p.unrecognised } };
  }
  const voiceAdminTools = makeVoiceAdminTools({
    ownerVoice: () => voiceOwnerVerdict,
    locked: () => voiceCtx.locked(),
    logFile: join(config.dataDir, 'voice-memory', 'admin-log.jsonl'),
    unattended: () => !!voiceCtx.unattended(),
    onOwnAct: (tool, what, r) => cruLog.add(tool === 'run_command'
      ? `On my own (admin): ran a command (${r && r.timedOut ? 'stopped, took too long' : r && r.error ? `failed: ${String(r.error).slice(0, 80)}` : `exit ${r ? r.exitCode : '?'}`}) in ${what.cwd}: \`${String(what.command).replace(/\s+/g, ' ').slice(0, 200)}\``
      : `On my own (admin): ${what.append ? 'appended to' : 'wrote'} ${what.path} (${what.bytes} bytes)`),
    onChanged: () => { for (const ws of voiceListeners) { try { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'settings' })); } catch { /* gone */ } } },
  });
  // ─── Cru's live screen and kid mode (voice/screen.js, voice/kid*.js) ───
  // Something for every open voice screen, down its /api/voice/listen socket.
  const voiceListenSend = (msg) => { const t = JSON.stringify(msg); for (const ws of voiceListeners) { try { if (ws.readyState === 1) ws.send(t); } catch { /* gone */ } } };
  const kidDir = join(config.dataDir, 'kid-games');
  const kidPrivDir = join(config.dataDir, 'voice-memory', 'kid');
  const kidSkills = createKidSkills({ file: join(kidDir, 'skills.json'), historyFile: join(kidDir, 'progress.jsonl') });
  let kidWorkshop = null;
  const kidGames = createGameLibrary({
    dir: kidDir,
    initFor: (skills) => kidSkills.initFor(skills),
    onPlay: (p) => { kidSkills.addPlayTime(p.seconds); if (kidWorkshop) kidWorkshop.markKidUse(); },
  });
  const voiceScreen = createVoiceScreen({
    file: join(config.dataDir, 'voice-memory', 'screen.json'),
    onChange: (screen) => voiceListenSend({ type: 'screen', screen }),
    kid: () => voiceSettings.kidOn(),
    gameDoc: (id, o) => kidGames.doc(id, o),
  });
  // Kid Cru's own notes about its friend: written only in kid mode, by kid Cru.
  const kidFriendFile = join(kidPrivDir, 'friend.md');
  const kidFriend = {
    read: () => { try { return readFileSync(kidFriendFile, 'utf-8'); } catch { return ''; } },
    write: (t) => {
      if (!voiceSettings.kidOn()) throw new Error('Only in kid mode');
      mkdirSync(kidPrivDir, { recursive: true, mode: 0o700 });
      writeFileSync(kidFriendFile, t, { mode: 0o600 });
    },
    clear: () => { try { writeFileSync(kidFriendFile, '', { mode: 0o600 }); } catch { /* none */ } },
  };
  const kidFirstName = () => { const m = /^\s*-?\s*(?:first )?name:\s*([A-Za-z][A-Za-z' -]{0,30})\s*$/im.exec(kidFriend.read()); return m ? m[1].trim().split(/\s+/)[0] : ''; };
  const kidPins = createPinGuard();
  const kidHandles = createHandleResolver({ file: join(kidDir, 'youtube-handles.json') });
  const kidWatch = createGameWatch({ chattiness: () => voiceSettings.getSettings().kidChattiness || 'normal' });
  const kidReflex = createKidReflex({ dir: kidDir });
  const kidOn = () => voiceSettings.kidOn();
  let cruTapAt = 0;
  // A session's extras from the parent: time added, a pause, videos allowed once.
  const kidSession = { extraMinutes: 0, paused: false, onceVideos: [] };
  const kidPublic = () => ({ ...voiceSettings.kidState(), paused: kidSession.paused, extraMinutes: kidSession.extraMinutes, playing: (voiceScreen.get() || {}).title || '', asks: kidAsks.pending().map(({ id, kind, title, choices, createdAt }) => ({ id, kind, title, choices, createdAt })) });
  /** The server writes the parent's instructions (an "Always allow"): the only write allowed while kid mode is on. */
  let kidServerWrite = false;
  // The workshop's news for the owner, said at his next turn outside kid mode.
  const kidNewsFile = join(kidPrivDir, 'news.txt');
  const kidNews = () => {
    if (kidOn()) return '';
    let t = '';
    try { t = readFileSync(kidNewsFile, 'utf-8').trim(); } catch { return ''; }
    if (t) { try { writeFileSync(kidNewsFile, ''); } catch { /* next time */ } }
    return t ? `[News from the kid games workshop last night, not said by the owner: mention it briefly when it fits] ${t}` : '';
  };
  /** Kid mode changed: every screen, the web pages and the PC apps hear of it. */
  function kidBroadcast() {
    const st = kidPublic();
    broadcastSSE('voice-kid', st);
    voiceListenSend({ type: 'kid', kid: st });
    const m = JSON.stringify({ type: 'kid-mode', kid: st });
    for (const ws of desktopSockets) { try { if (ws.readyState === 1) ws.send(m); } catch { /* gone */ } }
  }
  /** Kid mode on, shown by [screen] (voice/kid-screen.js pick). */
  function kidStart(by, screen = null) {
    if (kidOn()) return { ok: true, ...kidPublic() };
    const r = voiceSettings.setKidOn(true, by, screen);
    if (!r.ok) return r;
    Object.assign(kidSession, { extraMinutes: 0, paused: false, onceVideos: [] });
    kidAsks.clear();
    try { voiceAgent.cancel({ all: true }); } catch { /* nothing running */ }
    kidGames.endPlay(false);
    voiceScreen.clear();
    kidWatch.reset();
    kidPicture = null;
    if (kidWorkshop) kidWorkshop.markKidUse();
    console.log(`[voice] kid mode on (${by || 'owner'})`);
    kidBroadcast();
    return { ok: true, ...kidPublic() };
  }
  function kidStop(how = 'PIN') {
    try { kidAgent.cancel(); } catch { /* nothing running */ }
    kidGames.endPlay(false);
    voiceScreen.clear();
    const r = voiceSettings.setKidOn(false);
    kidAsks.clear();
    broadcastApprovals();
    console.log(`[voice] kid mode off (${how})`);
    kidBroadcast();
    return r;
  }
  // ─── The PC lock (capability 'pc-lock'): the PC app's screen locked behind
  // the owner's PIN (the same PIN as kid mode), "visible" (the app shows
  // through a see-through overlay) or "full" (an opaque lock screen). Not a
  // lockdown of Cru: "Hey Cru" works as always, and the owner's voice check
  // decides what it may change. Kept across a restart, so a restarted app locks again.
  const pcLockFile = join(config.dataDir, 'pc-lock.json');
  let pcLock = { on: false, mode: 'full', since: 0, by: '' };
  // Auto lock (optional): the PC app locks itself after this many idle minutes, in this mode.
  const AUTO_MINUTES = [1, 2, 5, 10, 15, 30, 60];
  let pcAuto = { on: false, minutes: 10, mode: 'full' };
  try {
    const d = JSON.parse(readFileSync(pcLockFile, 'utf-8'));
    if (d && d.on) pcLock = { on: true, mode: d.mode === 'visible' ? 'visible' : 'full', since: d.since || Date.now(), by: String(d.by || '') };
    if (d && d.auto) pcAuto = { on: d.auto.on === true, minutes: AUTO_MINUTES.includes(d.auto.minutes) ? d.auto.minutes : 10, mode: d.auto.mode === 'visible' ? 'visible' : 'full' };
  } catch { /* unlocked */ }
  const pcLockPublic = () => ({ ...pcLock, pinSet: !!voiceSettings.kidPinHash(), auto: { ...pcAuto }, autoMinutes: AUTO_MINUTES });
  function pcLockBroadcast() {
    try { writeFileSync(pcLockFile, JSON.stringify({ ...pcLock, auto: pcAuto }), { mode: 0o600 }); } catch { /* best effort */ }
    const st = pcLockPublic();
    broadcastSSE('pc-lock', st);
    const m = JSON.stringify({ type: 'pc-lock', lock: st });
    for (const ws of desktopSockets) { try { if (ws.readyState === 1) ws.send(m); } catch { /* gone */ } }
  }
  function pcLockStart(mode = 'full', by = 'settings') {
    if (!voiceSettings.kidPinHash()) return { ok: false, error: 'Set your PIN first (Settings, PIN and PC lock): it is the only way to unlock.' };
    if (kidOn()) return { ok: false, error: 'Kid mode is on: the PC is already locked.' };
    pcLock = { on: true, mode: mode === 'visible' ? 'visible' : 'full', since: Date.now(), by: String(by || '').slice(0, 20) };
    console.log(`[lock] the PC is locked (${pcLock.mode}, ${pcLock.by || 'owner'})`);
    pcLockBroadcast();
    return { ok: true, ...pcLockPublic() };
  }
  function pcLockStop(how = 'PIN') {
    if (!pcLock.on) return { ok: true, ...pcLockPublic() };
    pcLock = { on: false, mode: pcLock.mode, since: 0, by: '' };
    console.log(`[lock] the PC is unlocked (${how})`);
    pcLockBroadcast();
    return { ok: true, ...pcLockPublic() };
  }
  const pcLockTool = {
    name: 'lock_computer',
    description: 'Lock the PC app\'s screen when the owner asks ("lock the PC", "lock my screen"): mode "full" (an opaque lock screen, the default) or "visible" (the screen stays in view behind a see-through "locked" overlay). Only the owner\'s PIN unlocks it, at the PC or from his phone; you can never unlock it. While it is locked you work as usual ("Hey Cru" still works; the voice check decides what you may change).',
    input_schema: { type: 'object', additionalProperties: false, properties: { mode: { type: 'string', enum: ['full', 'visible'] } } },
    run: ({ mode } = {}) => {
      if (pcLock.on) return { ok: true, already: true, mode: pcLock.mode };
      const r = pcLockStart(mode === 'visible' ? 'visible' : 'full', 'cru');
      return r.ok ? { ok: true, locked: true, mode: r.mode } : r;
    },
  };
  /** Is it the owner asking (typed, or his recognised voice when one is enrolled)? Set per turn in beforeTurn. */
  let voiceTurnOwner = false;
  /** Where this turn came from ({ kind, page }), for start_kid_mode's kid screen. Set per turn in beforeTurn. */
  let voiceTurnFrom = null;
  const kidStartTool = makeStartKidTool({
    canStart: () => (!voiceSettings.kidPinHash() ? 'No PIN is set yet. The owner sets it in Settings, PIN and PC lock; say so.'
      : kidOn() ? 'Kid mode is already on.'
        : voiceCtx.locked() ? 'The phone is locked: kid mode waits for an unlock.'
          : !voiceTurnOwner ? 'Only the owner can switch kid mode on: typed, or said in his recognised voice.' : ''),
    // Where the kid screen goes: the PC client this turn came from, else the one used last; none connected, not started.
    start: (by) => {
      const p = kidScreens.pick(voiceTurnFrom || {});
      if (!p.ok) return p;
      setTimeout(() => kidStart(by, p.screen), 1500);
      return { ok: true, where: kidScreenSaid(p.screen), ...(p.old ? { old: true } : {}) };
    },
  });
  /** How the child is doing, for the owner (read only). */
  const kidProgressTool = {
    name: 'kid_progress',
    description: 'How the child is doing in kid mode: per development area (language, numbers, shapes-colours, memory, logic, motor, feelings, creative, world) the level, the trend, what is mastered and being learnt, play time, notes; and the games, with any the overnight workshop added or changed. Read only. area: an area id or label; range: week, month or all.',
    input_schema: { type: 'object', additionalProperties: false, properties: { area: { type: 'string' }, range: { type: 'string', enum: ['week', 'month', 'all'] } } },
    run: ({ area = '', range = 'month' } = {}) => {
      const p = kidSkills.progress({ range, area });
      return {
        ...p, areas: p.areas.filter((a) => a.series.length || a.skills.length).map(({ series, ...a }) => ({ ...a, days: series.length, first: series[0] || null, latest: series[series.length - 1] || null })),
        summary: kidSkills.summary(),
        games: kidGames.list().map((g) => ({ id: g.id, title: g.title, skills: g.skills, enabled: g.enabled !== false, createdBy: g.createdBy, version: g.version, isNew: !!g.isNew })),
        playsLastWeek: kidGames.plays({ since: Date.now() - 7 * 86400000 }).length,
      };
    },
  };
  // One memory (Phase 2): the conversation on disk, the notebook, search.
  // Kid mode makes the parent's instructions read only.
  const voiceMemory = createVoiceMemory({ dataDir: config.dataDir, guard: (p) => (kidOn() && !kidServerWrite && p === KID_FILE ? 'Kid mode is on: the parent instructions (kid-mode.md) are read only until it is switched off.' : '') });
  // The heartbeat's checklist, written once; Cru and the owner keep it after that.
  try { if (!voiceMemory.notebook.read(HEARTBEAT_FILE) && !existsSync(join(config.dataDir, 'voice-memory', '.heartbeat-seeded'))) { voiceMemory.notebook.save(HEARTBEAT_FILE, HEARTBEAT_DEFAULT); writeFileSync(join(config.dataDir, 'voice-memory', '.heartbeat-seeded'), ''); } } catch (err) { console.warn('[voice] could not write the heartbeat checklist:', err.message); }
  // Kid Cru asking the parent (ask_parent): an approval on every signed-in device and the phone.
  const kidAsks = createParentAsks({
    onAsk: (a) => {
      // The wait: a message flying to the parent, bubbles to pop, a friendly line every ~9 s.
      const who = kidParent() || 'your grown-up';
      if (kidOn() && !(voiceScreen.get() && voiceScreen.get().video)) { try { voiceScreen.game('_waiting', { theme: 'message', line: 'Asking ' + who + '...', steps: ['Sending the message...', 'Flying to ' + who + '...', 'Waiting for ' + who + '...'], progress: 0.3 }, 'Asking your grown-up'); } catch { /* none */ } }
      clearInterval(kidAskTalk);
      kidAskTalk = setInterval(() => { if (kidOn() && kidAsks.pending().length) kidSay('ask-waiting'); else clearInterval(kidAskTalk); }, 9000);
      kidAskTalk.unref?.();
      broadcastApprovals();
      kidBroadcast();
      mobilePush.send(a.title, { title: 'Kid mode', url: '/', tag: 'kid-ask' }).catch(() => {});
    },
    onDone: (a, choice) => {
      broadcastApprovals();
      if (!kidOn()) return;
      clearInterval(kidAskTalk);
      { const sc = voiceScreen.get(); if (sc && sc.game && sc.game.id === '_waiting' && sc.title === 'Asking your grown-up') voiceScreen.clear(); }
      // The instant line first (kind, never blaming the parent), then kid Cru carries on.
      kidSay(!choice ? 'ask-timeout' : choice === 'no' ? 'ask-no' : 'ask-yes');
      const label = choice ? (a.choices.find((c) => c.id === choice) || {}).label || choice : '';
      if (choice === 'once' || choice === 'always') {
        const item = parseYoutubeLine(a.what) || { kind: 'handle', id: String(a.what).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 30), label: a.what };
        item.label = item.label || a.what;
        kidSession.onceVideos.push(item);
        if (choice === 'always') kidAlwaysAllow(a.what, item);
      }
      if (choice === 'add-15' || choice === 'add-30') kidSession.extraMinutes += choice === 'add-15' ? 15 : 30;
      kidBroadcast();
      const line = choice ? `[Parent answered: ${label} — to "${a.title}"] Not said by the child.` : `[Parent answered: no answer came — to "${a.title}"] Not said by the child: say kindly that the grown-up is busy, and offer something allowed.`;
      setTimeout(() => kidGameWake(line, { force: true }), 200);
    },
  });
  // Time asked for: an expired question still gets its friendly answer.
  setInterval(() => kidAsks.expire(), 30 * 1000).unref();
  /** "Always allow": the server adds the channel to the parent's instructions (never kid Cru). */
  function kidAlwaysAllow(what, item) {
    try {
      const text = (voiceMemory.notebook.list().find((f) => f.path === KID_FILE) || {}).text || '';
      const line = `- ${item.kind === 'handle' ? '@' + item.id : item.kind === 'channel' ? item.id : item.kind === 'video' ? 'https://youtu.be/' + item.id : 'playlist: ' + item.id} (${String(item.label || what).replace(/[()]/g, '').slice(0, 60)})`;
      const next = /^## Approved YouTube\s*$/m.test(text) ? text.replace(/^## Approved YouTube\s*$/m, (h) => `${h}\n${line}`) : `${text.trimEnd()}\n\n## Approved YouTube\n${line}\n`;
      kidServerWrite = true;
      try { voiceMemory.notebook.save(KID_FILE, next); } finally { kidServerWrite = false; }
    } catch (e) { console.warn('[voice] could not add the approved channel:', e.message); }
  }
  // What Cru shows inside its replies (voice/reply-media.js): files from the projects, the temporary folder or its own folder.
  const cruReplyMediaTools = makeReplyMediaTools({
    media: chatMedia,
    roots: () => [...allProjects().map((p) => p.path).filter(Boolean), tmpdir(), join(config.dataDir, 'voice-memory')],
  });
  // Cru moves the owner's Crundi page and rings things on it (voice/ui-nav.js):
  // the page he last talked from, web or PC; owner-only SSE, answered on /api/voice/ui/ack.
  const cruUiTarget = createUiTarget();
  const cruUiAcks = createUiAcks();
  const cruUiNavTools = makeUiNavTools({
    target: cruUiTarget,
    acks: cruUiAcks,
    send: (msg) => {
      const payload = `event: cru-ui\ndata: ${JSON.stringify(msg)}\n\n`;
      for (const client of sseClients) { if (!client.principal || isConfined(client.principal)) continue; try { client.res.write(payload); } catch { sseClients.delete(client); } }
    },
    projects: () => allProjects().map((p) => ({ alias: p.alias, name: p.name })),
    chats: () => (claudeUi ? claudeUi.list() : []).filter((c) => !c.collaborator).map((c) => ({ id: c.id, project: c.project, title: c.title })),
  });
  // Cru says something now, during its turn, as its own message (voice/say-now.js):
  // to the open voice screens (the one whose request it is shows it), with a ring through show_in_crundi.
  const cruSayAcks = createSayAcks();
  const cruSayTools = makeSayNowTools({
    acks: cruSayAcks,
    send: (msg) => {
      const m = JSON.stringify(msg);
      let n = 0;
      for (const ws of voiceListeners) { if (ws.readyState !== 1) continue; try { ws.send(m); n++; } catch { /* gone */ } }
      return n;
    },
    point: (args) => cruUiNavTools[0].run(args),
  });
  const voiceBrainOpts = {
    // Each step is counted for the routine nudge (cruStepDone). The turn's signals go through (say_now needs them).
    tools: [...voiceTools, ...cruBrowser.read, ...voiceActions, voiceMemory.notebook.tool, voiceMemory.searchTool, ...attachmentToolDefs(cruFiles), ...voiceAdminTools, ...makeVoiceScreenTools(voiceScreen), ...cruReplyMediaTools, ...cruUiNavTools, ...cruSayTools, kidStartTool, kidProgressTool, pcLockTool]
      .map((t) => ({ ...t, run: async (i, sig) => { let out; try { out = await t.run(i, sig); } catch (e) { cruStepDone(t.name, null); throw e; } try { cruStepDone(t.name, out); } catch { /* counting only */ } return out; } })),
    beforeTurn: ({ locked, unrecognised, voice, confirmOk, from }) => { voiceTurnFrom = from || null; voiceCtx.locked = () => !!locked; voiceCtx.unrecognised = () => !!unrecognised; voiceCtx.confirmOk = () => !!confirmOk; voiceCtx.verified = () => !unrecognised && !!(voice && voice.owner === true); voiceOwnerVerdict = voice || null; voiceTurnOwner = !locked && !unrecognised && !!(voice && voice.owner === true); voiceCtx.unattended = () => false; cruTurnBegins(); voicePending.newTurn(); },
    turnNote: () => [kidNews(), cruSteps.nudge].filter(Boolean).join('\n'),
    // Cru speaking up by itself: nobody spoke. Admin mode (when on) gives it full
    // access then too, to look after the server unattended (the owner, 10 Nov):
    // no voice to check; every command it runs is in the day's log (admin.js).
    beforeReport: () => { voiceTurnFrom = null; voiceCtx.unrecognised = () => false; voiceCtx.unattended = () => true; cruTurnBegins(); voiceTurnOwner = false; voiceOwnerVerdict = { owner: true, reason: 'nobody spoke: Cru on its own' }; },
    onTurnDone: (t) => voiceMemory.remember(t),
    // Each step of a turn, live (capability 'cru-workings'): the open Cru screens show the one under way.
    onStep: (e) => { try { broadcastOwnerSSE('voice-step', e); } catch { /* no page */ } },
    onCompacted: (summary, at) => voiceMemory.rememberSummary(summary, at),
    persona: () => (voiceMemory.notebook.list().find(f => f.path === '/memories/persona.md') || {}).text || '',
    // Who the owner is and Cru's routines go with the persona (reflect.js).
    selfNote: () => { const files = voiceMemory.notebook.list(); const at = (p) => (files.find(f => f.path === p) || {}).text || ''; return voiceSelfNote({ persona: at('/memories/persona.md'), owner: at('/memories/owner.md'), routines: files.filter(f => f.path.startsWith(VOICE_ROUTINES_DIR)) }); },
    selfFiles: () => { const files = voiceMemory.notebook.list(); const at = (p) => (files.find(f => f.path === p) || {}).text || ''; return { persona: at('/memories/persona.md'), owner: at('/memories/owner.md') }; },
    // What a compaction taught: the two files rewritten whole, within their limits.
    onReflected: ({ persona, owner }) => {
      const files = voiceMemory.notebook.list(); const at = (p) => (files.find(f => f.path === p) || {}).text || '';
      for (const [path, text] of [['/memories/persona.md', persona], ['/memories/owner.md', owner]]) {
        if (!text || !String(text).trim()) continue;
        if (voiceCapCheck(path, at(path), text)) { console.warn(`[voice] reflection left ${path} as it was (over its limit)`); continue; }
        try { voiceMemory.notebook.save(path, String(text).trim() + '\n'); console.log(`[voice] reflection updated ${path}`); } catch (e) { console.warn(`[voice] reflection could not write ${path}: ${e.message}`); }
      }
    },
  };
  // The experiment (brain setting): the same tools and rules, answered by the
  // owner's own Claude Code in JSON mode, running in Cru's notes folder.
  const voiceCli = createCliVoiceAgent({
    ...voiceBrainOpts,
    workdir: join(config.dataDir, 'voice-memory', 'memories'),
    stateDir: join(config.dataDir, 'voice-memory', 'cli'),
    apiUrl: () => `http://127.0.0.1:${localPort || port}`,
    claudeBin: () => resolveClaudeBin(),
  });
  // Speech goes to the nearer Deepgram region (a far one stutters mid-reply).
  startDeepgramHostWatch({ log: (m) => console.log(`[voice] ${m}`) });
  const voiceAgent = createVoiceBrain({
    api: createVoiceAgent({ ...voiceBrainOpts, store: voiceMemory.store }),
    cli: voiceCli,
    logFile: join(config.dataDir, 'voice-memory', 'brain-log.jsonl'),
  });
  // Compaction while idle: ten quiet minutes, at most once a minute's check.
  setInterval(() => {
    if (!kidOn() && Date.now() - voiceAgent.lastActivity > 10 * 60 * 1000) voiceAgent.compact().catch(() => {});
  }, 60 * 1000).unref();

  // ─── Kid Cru: the child's friend, a conversation of its own ───
  // Its own history, store and notes; the parent's instructions read only;
  // only the live screen, games, approved videos and its friend notes.
  const kidInstructions = () => (voiceMemory.notebook.list().find((f) => f.path === KID_FILE) || {}).text || '';
  // What the child last showed kid Cru (the drawing pad's "Show Cru"): kept in memory only, never saved.
  let kidPicture = null;
  const kidTools = makeKidTools({
    picture: () => kidPicture,
    screen: voiceScreen,
    instructions: kidInstructions,
    games: kidGames,
    resolveHandle: (h) => kidHandles.resolve(h),
    onGame: (id, o) => { kidGames.startPlay(id, o); kidWarmGame(id, o); },
    friend: kidFriend,
    watch: kidWatch,
    sendCommand: (cmd) => voiceListenSend({ type: 'game-command', command: cmd }),
    // Something worrying the child said: a short note for the parent (inbox and phone), never a recording.
    asks: kidAsks,
    makeGame: (idea, skill) => kidMakeGame(idea, skill),
    childName: () => kidFirstName(),
    extraApproved: () => kidSession.onceVideos,
    tellParent: createParentNotes({
      send: (note) => {
        console.log('[voice] kid Cru told the parent:', note);
        try { inbox.add({ kind: 'alert', cru: true, title: 'Kid mode: a note for you', text: note }); } catch (err) { console.warn('[inbox] could not keep the note:', err.message); }
        mobilePush.send(note, { title: 'Kid mode', url: '/', tag: 'kid-note' }).catch(() => {});
      },
    }),
  });
  const kidStore = (() => {
    const f = join(kidPrivDir, 'conversation.json');
    return {
      load() { try { const h = JSON.parse(readFileSync(f, 'utf-8')); return Array.isArray(h.history) ? h.history : []; } catch { return []; } },
      save(history) { mkdirSync(kidPrivDir, { recursive: true, mode: 0o700 }); writeFileSync(f, JSON.stringify({ savedAt: new Date().toISOString(), history }), { mode: 0o600 }); },
    };
  })();
  const kidBrainOpts = {
    tools: kidTools,
    systemPrompt: KID_SYSTEM_PROMPT,
    intro: () => kidIntro(kidInstructions(), { friend: kidFriend.read(), learning: kidSkills.summary() }),
    // What is on the kid screen right now, every turn: a fresh kid mode never thinks an old game is still up.
    context: ({ now }) => { const sc = voiceScreen.get(); return kidContextLine({ now, since: voiceSettings.kidState().since, extraMinutes: kidSession.extraMinutes, onScreen: sc ? String(sc.title || (sc.video ? 'a video' : 'a game')).slice(0, 80) : '' }); },
    noCompact: true,
    refusal: '[mood: gentle] Hmm, let\'s do something else! How about a game?',
    beforeTurn: () => { if (kidWorkshop) kidWorkshop.markKidUse(); },
  };
  const kidCli = createCliVoiceAgent({
    ...kidBrainOpts,
    workdir: join(kidPrivDir, 'cli-work'),
    stateDir: join(kidPrivDir, 'cli'),
    apiUrl: () => `http://127.0.0.1:${localPort || port}`,
    claudeBin: () => resolveClaudeBin(),
  });
  const kidAgent = createVoiceBrain({
    api: createVoiceAgent({ ...kidBrainOpts, store: kidStore }),
    cli: kidCli,
    logFile: join(kidPrivDir, 'brain-log.jsonl'),
  });
  /** Whichever Cru is answering now: the child's friend in kid mode, else the owner's. */
  const cru = () => (kidOn() ? kidAgent : voiceAgent);
  /** A kid turn: its mood marker taken off and turned into how lively it sounds. */
  // One kid turn at a time, in order: what the child says while kid Cru is
  // still answering (a game event, or their own last words) waits its turn
  // instead of being refused. Game events step aside while the child waits.
  let kidChain = Promise.resolve();
  let kidChildWaiting = 0;
  let kidLastChildAt = 0;
  function kidTurn(text, opts = {}, { child = false } = {}) {
    if (child) { kidChildWaiting++; kidLastChildAt = Date.now(); }
    const run = kidChain.then(() => { if (child) kidChildWaiting--; return kidTurnNow(text, opts); });
    kidChain = run.catch(() => {});
    return run;
  }
  async function kidTurnNow(text, opts = {}) {
    const r = await kidAgent.turn(text, opts);
    if (r && r.ok) {
      const m = splitMood(r.speak || '');
      r.speak = m.text.trim();
      r.show = splitMood(r.show || '').text.trim();
      r.mood = m.mood;
      r.expressivity = MOOD_EXPRESSIVITY[m.mood];
      r.kid = true;
    }
    return r;
  }
  /** Something from a game for kid Cru (a watched event): its answer goes to the open screens. */
  let kidEventBusy = false;
  async function kidGameWake(line, { force = false } = {}) {
    // The child is talking with Cru: a game's own nudges (idle, a cheer) wait, so Cru never answers out of turn.
    if (!line || (kidEventBusy && !force) || kidSession.paused || (!force && (kidChildWaiting || Date.now() - kidLastChildAt < 20000))) return;
    for (let i = 0; i < 40 && kidEventBusy; i++) await new Promise((ok) => setTimeout(ok, 500));
    kidEventBusy = true;
    try {
      const r = await kidTurn(line, { where: 'the game on the kid screen' });
      if (r && r.ok && (r.speak || r.show)) voiceListenSend({ type: 'report', speak: r.speak || '', show: r.show || '', kid: true, mood: r.mood, expressivity: r.expressivity });
    } finally {
      kidEventBusy = false;
      setTimeout(() => { const due = kidWatch.due({ busy: kidEventBusy }); if (due && kidOn()) kidGameWake(due); }, 3100).unref?.();
    }
  }

  // ─── A game made now, for the child (make_game) ───
  // The waiting scene (kid-games/waiting.html) shows meanwhile, moved on by
  // the build's real steps, with a cheerful line every ~9 s and bubbles to pop.
  let kidMakes = [];
  /** An instant line said on the kid screen (no model). */
  const kidParent = () => { try { return parseKidInstructions((voiceMemory.notebook.list().find((f) => f.path === KID_FILE) || {}).text || '').parent; } catch { return ''; } };
  const kidSay = (event) => { const l = kidReflex.pick(event, { name: kidFirstName(), parent: kidParent() }); if (l) voiceListenSend({ type: 'say', text: l.text, expressivity: l.expressivity }); return l; };
  let kidAskTalk = null;
  function kidMakeGame(idea, skill) {
    if (!idea) return { ok: false, error: 'Say what the game is about' };
    if (!kidWorkshop || kidWorkshop.building) return { ok: false, error: 'A game is already being made: wait for it.' };
    const t = Date.now();
    kidMakes = kidMakes.filter((x) => t - x < 3600 * 1000);
    if (kidMakes.length >= 3) return { ok: false, error: 'Enough new games this hour: offer one that is there already.' };
    kidMakes.push(t);
    kidGames.endPlay(false);
    voiceScreen.game('_waiting', { theme: idea, line: 'Cru is making your game!', progress: 0.05 }, 'Making your game');
    const talk = setInterval(() => { if (kidOn()) kidSay('making'); }, 9000);
    talk.unref?.();
    kidWorkshop.buildLive({
      idea, skill,
      onStep: (value, step) => voiceListenSend({ type: 'game-command', command: { action: 'progress', value, step } }),
    }).then((r) => {
      clearInterval(talk);
      if (!kidOn()) return;
      if (r.ok) {
        voiceListenSend({ type: 'game-command', command: { action: 'ready' } });
        setTimeout(() => {
          if (!kidOn()) return;
          try { voiceScreen.game(r.id, {}, r.title); kidGames.startPlay(r.id, {}); kidWatch.reset(); } catch { /* gone */ }
          kidGameWake(`[New game ready: "${r.title}" (id ${r.id}), about ${idea}. It is on the screen now: present it with a happy ta-da, in a sentence.]`, { force: true });
        }, 1800);
      } else {
        voiceScreen.clear();
        kidGameWake(`[New game failed: the ${idea} game could not be made this time. Cheerfully offer the closest game there is (list_games) and start it if they want.]`, { force: true });
      }
    }).catch(() => { clearInterval(talk); });
    return { ok: true, making: true, note: 'It is being made now (a minute or two). Say so excitedly; a waiting screen with bubbles is up meanwhile.' };
  }

  // Kid speech, kept on disk by voice + expressivity + text, so a line said once is instant.
  const kidClipDir = join(kidPrivDir, 'clips');
  const kidVoiceNow = () => voiceSettings.getSettings().kidVoice || voiceSettings.getSettings().ttsVoice || '';
  const kidClipFile = (text, ex) => join(kidClipDir, kidClipKey(kidVoiceNow(), ex, text) + '.pcm');
  /** Make (and keep) the clip for [text], quietly; a clip already made is left. */
  async function kidMakeClip(text, ex) {
    const f = kidClipFile(text, ex);
    if (existsSync(f) || !voiceSettings.getSettings().deepgramKey || voiceSettings.deepgramOverLimit()) return;
    const st = await speakKidStream(text, { expressivity: ex, rate: voiceSettings.getSettings().kidSpeechRate || 1 });
    if (!st.ok) return;
    const buf = Buffer.from(await new Response(st.body).arrayBuffer());
    if (buf.length > 2000) { mkdirSync(kidClipDir, { recursive: true, mode: 0o700 }); writeFileSync(f, buf, { mode: 0o600 }); }
  }
  // The instant lines for a game, made in the background as it starts (one at a time).
  let kidWarming = Promise.resolve();
  function kidWarmGame(id, o = {}) {
    if (voiceSettings.getSettings().kidReflex === false) return;
    const g = kidGames.get(id);
    const letters = typeof o.letters === 'string' ? o.letters.toUpperCase().replace(/[^A-Z]/g, '').split('') : [];
    const items = letters.length ? letters : (g && (g.skills || []).some((k) => /letter|upper/.test(k)) ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('') : []);
    const lines = kidReflex.warmLines({ name: kidFirstName(), items }).slice(0, 120);
    kidWarming = kidWarming.then(async () => { for (const l of lines) { if (!kidOn()) return; await kidMakeClip(l.text, MOOD_EXPRESSIVITY[l.mood]).catch(() => {}); } }).catch(() => {});
  }

  // The games workshop: on a night after kid mode was used, while nobody is about.
  kidWorkshop = createKidWorkshop({
    lib: kidGames,
    dir: kidDir,
    settings: () => { const g = voiceSettings.getSettings().kidGames || {}; return { enabled: g.improve !== false, from: g.from, to: g.to }; },
    kidOn,
    lastActivity: () => {
      const busy = (claudeUi ? claudeUi.list() : []).some((c) => c.agentState === 'working');
      return busy ? Date.now() : Math.max(voiceAgent.lastActivity || 0, kidAgent.lastActivity || 0);
    },
    claudeBin: () => { try { return resolveClaudeBin(); } catch { return null; } },
    render: async (id) => {
      const d = kidGames.doc(id, {});
      if (!d) return { ok: false, problems: ['could not be built (meta.json missing or broken?)'] };
      return checkInSandbox({ baseUrl: `http://127.0.0.1:${localPort || port}`, doc: voiceScreenDoc(d.html, { title: d.title, kid: true }) });
    },
    onDone: (r) => {
      kidReflex.reload();
      const titles = (ids) => ids.map((id) => (kidGames.get(id) || {}).title || id).join(', ');
      const bits = [];
      if (r.created.length) bits.push(`new game${r.created.length > 1 ? 's' : ''}: ${titles(r.created)}`);
      if (r.updated.length) bits.push(`improved: ${titles(r.updated)}`);
      if (r.failed.length) bits.push(`${r.failed.length} change${r.failed.length > 1 ? 's' : ''} refused by the safety checks`);
      if (bits.length) { try { mkdirSync(kidPrivDir, { recursive: true, mode: 0o700 }); writeFileSync(kidNewsFile, `${bits.join('; ')}. ${r.summary || ''}`.slice(0, 1500), { mode: 0o600 }); } catch { /* best effort */ } }
      broadcastSSE('voice-kid-games', {});
    },
  });
  setInterval(() => { try { kidWorkshop.tick(); } catch (e) { console.warn('[kid-workshop]', e.message); } }, 5 * 60 * 1000).unref();

  function readBodyBuffer(req, max) {
    return new Promise((resolve, reject) => {
      const parts = [];
      let n = 0;
      req.on('data', (c) => {
        n += c.length;
        if (n > max) { reject(new Error('Too large')); req.destroy(); return; }
        parts.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(parts)));
      req.on('error', reject);
    });
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;

    // ─── Subdomain forwards ───
    // Checked first: this hostname belongs to somebody else's app, so none of
    // Crundi's own routing applies to it.
    // Path mode: /tunnel/<name>/… . Checked before anything else for the same
    // reason as the subdomain case — this request belongs to another app.
    const pathFwd = forwards.matchPath(req.url);
    if (pathFwd) {
      if (!mayReachForward(req, pathFwd.forward)) {
        res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('This forward is private. Sign in to Crundi first, or recreate it as public.\n');
        return;
      }
      forwards.proxy(pathFwd.forward, req, res, pathFwd.upstreamPath);
      return;
    }

    const fwd = forwards.match(req.headers.host);
    if (fwd) {
      // Private by default. A quick tunnel is public by construction; a forward
      // is not, because "let me look at this on my phone" is the common case and
      // quietly publishing a dev database is not a default worth having.
      if (!mayReachForward(req, fwd)) {
        res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('This forward is private. Sign in to Crundi first, or recreate it as public.\n');
        return;
      }
      forwards.proxy(fwd, req, res);
      return;
    }

    // CORS preflight
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Crundi-Client, X-Crundi-Web',
      });
      res.end();
      return;
    }

    // ─── Client versions ───
    // Before anything that needs a login: an out-of-date client has to be able
    // to ask what is wrong with it. See client-version.js; the shape of this
    // answer is frozen.
    if (path === clientVersion.HANDSHAKE_PATH && req.method === 'GET') {
      return json(res, clientVersion.handshake(req, APP_VERSION));
    }
    if (clientVersion.isGated(path)) {
      const refusal = clientVersion.refusalFor(clientVersion.identifyClient(req));
      if (refusal) return json(res, clientVersion.refusalBody(refusal, APP_VERSION), 426);
    }
    // The phone app signs in by pairing and by nothing else: see
    // isUnpairedSignIn for what a password typed into it used to leave behind.
    if (clientVersion.isUnpairedSignIn(req, path)) {
      console.warn(`[crundi] Refused a sign-in from the phone app at ${path}: it has to be paired`);
      return json(res, clientVersion.PAIR_REQUIRED, 403);
    }

    // Serve web app
    if (path === '/' && req.method === 'GET') {
      html(res, htmlCache);
      return;
    }
    // One conversation by itself: what a chat bubble on a phone shows (see
    // chat-page.js). The page is the same for every chat and holds nothing
    // private; which chat, and whether the caller may see it, is settled by
    // the API calls it goes on to make.
    if (/^\/chat\/[A-Za-z0-9_-]{1,80}\/?$/.test(path) && req.method === 'GET') {
      html(res, chatPageHtml());
      return;
    }
    // The voice assistant's old test page: its settings are in Settings now.
    if (path === '/voice' && req.method === 'GET') {
      res.writeHead(302, { Location: '/' });
      res.end();
      return;
    }

    // What's new: one step's animation as a page of its own (whatsnew.js
    // artPage), what the native PC client's tour shows in its frame. Public
    // like the vendor files: it is shipped content, the fragment the web tour
    // inlines. Which steps someone is shown stays /api/whatsnew's (the owner's).
    const wnPage = path.match(/^\/whatsnew\/([^/]+)\/([^/]+)$/);
    if (wnPage && req.method === 'GET') {
      const file = whatsNew.artFile(WHATSNEW_DIR, wnPage[1], wnPage[2]);
      if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
      try {
        const nonce = randomBytes(12).toString('base64');
        const body = whatsNew.artPage(readFileSync(file, 'utf8'), { title: "What's new", nonce });
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'nonce-${nonce}'`,
        });
        res.end(body);
      } catch { res.writeHead(500); res.end('Error reading file'); }
      return;
    }

    // The design system's dev pages (src/style-page.js). Only on a dev Crundi:
    // anywhere else the condition is false and the request falls through to
    // the usual 404, as if these lines were not here. No sign-in: the pages
    // are the same for everyone, hold nothing private and call no API.
    if (stylePageEnabled() && path === '/dev/style' && req.method === 'GET') {
      html(res, devStyleHtml());
      return;
    }
    if (stylePageEnabled() && path === '/dev/style/layout' && req.method === 'GET') {
      html(res, devLayoutHtml());
      return;
    }

    // The design system's fonts (app/vendor/fonts): Geist and Geist Mono,
    // served by Crundi, never a CDN. Public like the other vendor files (the
    // sign-in screen will use them). Only .woff2 files: the licence and the
    // readme beside them are not served.
    const fontMatch = path.match(/^\/vendor\/fonts\/([^/]+)$/);
    if (fontMatch && req.method === 'GET') {
      const file = DS_FONT_NAME.test(fontMatch[1]) ? join(DS_FONT_DIR, fontMatch[1]) : '';
      const st = file ? plainFile(file) : null;
      if (!st) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
      res.writeHead(200, {
        'Content-Type': 'font/woff2',
        'Content-Length': st.size,
        // The page's addresses carry ?v=<size and time>, so a changed file has a new one.
        'Cache-Control': url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400',
      });
      sendFile(file, res);
      return;
    }

    // The icon set as a script (iconsJs above). Public like the other vendor files.
    if (path === '/vendor/crundi-icons.js' && req.method === 'GET') {
      const js = iconsJs();
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Content-Length': Buffer.byteLength(js.body),
        'Cache-Control': 'public, max-age=86400',
      });
      res.end(js.body);
      return;
    }

    // Serve vendor files (xterm.js, addon-fit.js, xterm.css)
    const vendorMatch = path.match(/^\/vendor\/([a-z0-9._-]+)$/i);
    if (vendorMatch && req.method === 'GET') {
      const filename = vendorMatch[1];
      const filePath = join(VENDOR_DIR, filename);
      // Only a plain file. A folder here (fonts, whatsnew) exists and has a size, but reading it
      // fails, and an unheard read error stops the whole server (src/vendor-file.js).
      const st = plainFile(filePath);
      if (!st) { res.writeHead(404); res.end('Not found'); return; }
      const ext = filename.substring(filename.lastIndexOf('.'));
      const mime = VENDOR_MIME[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': st.size,
        'Cache-Control': 'public, max-age=86400',
      });
      sendFile(filePath, res);
      return;
    }

    // ─── PWA: manifest + service worker ───
    if (path === '/manifest.webmanifest' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(WEB_MANIFEST);
      return;
    }
    if (path === '/sw.js' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-cache',
        // Allow the SW to control the whole origin.
        'Service-Worker-Allowed': '/',
      });
      res.end(SERVICE_WORKER);
      return;
    }

    // Serve PWA / app icons from assets/
    const assetMatch = path.match(/^\/assets\/([a-z0-9._-]+)$/i);
    if (assetMatch && req.method === 'GET') {
      const filename = assetMatch[1];
      const filePath = join(ASSETS_DIR, filename);
      if (!plainFile(filePath)) { res.writeHead(404); res.end('Not found'); return; }
      const ext = filename.substring(filename.lastIndexOf('.')).toLowerCase();
      const mime = ASSET_MIME[ext] || 'application/octet-stream';
      try {
        const st = statSync(filePath);
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': st.size,
          'Cache-Control': 'public, max-age=86400',
        });
        sendFile(filePath, res);
      } catch {
        res.writeHead(500); res.end('Error reading file');
      }
      return;
    }

    // Temporary file download — token in URL IS the auth
    const dlMatch = path.match(/^\/dl\/([a-f0-9]{64})$/);
    if (dlMatch && req.method === 'GET') {
      const entry = sharedFiles.get(dlMatch[1]);
      if (!entry || Date.now() >= entry.expiresAt) {
        res.writeHead(410, { 'Content-Type': 'text/plain' });
        res.end('This download link has expired.');
        return;
      }
      try {
        const st = plainFile(entry.filePath);
        if (!st) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
        // ?inline=1 lets the in-app viewer render images/PDFs in place instead of
        // forcing a download.
        const inline = url.searchParams.get('inline') === '1';
        const ext = entry.filename.slice(entry.filename.lastIndexOf('.')).toLowerCase();
        const CT = {
          '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
          '.webp': 'image/webp', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
          '.avif': 'image/avif', '.pdf': 'application/pdf',
        };
        res.writeHead(200, {
          'Content-Type': (inline && CT[ext]) ? CT[ext] : 'application/octet-stream',
          'Content-Length': st.size,
          'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', entry.filename),
          'Access-Control-Allow-Origin': '*',
        });
        sendFile(entry.filePath, res);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('File no longer available.');
      }
      return;
    }

    // ─── Auth endpoint ───
    if (path === '/api/auth' && req.method === 'POST') {
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body); } catch { /* ignore */ }

      if (parsed?.telegramLogin) {
        const result = validateTelegramLogin(parsed.telegramLogin);
        if (!result.valid) return json(res, { ok: false, error: result.error }, 403);
        if (result.collabKey) collaborators.markSeen(result.collabKey);
        const session = createSession(result.user.username, undefined, req, result.collabKey || '');
        return json(res, { ok: true, ...session, user: result.user });
      }

      return json(res, { ok: false, error: 'Missing auth data' }, 400);
    }

    // ─── Telegram Login redirect callback (data-auth-url flow) ───
    // The widget's JS callback (data-onauth) relies on a cross-site popup and
    // postMessage, which Microsoft Edge's tracking prevention blocks. The
    // redirect flow does a top-level navigation here with the auth fields as
    // query params and works in every browser. We validate, mint a token, and
    // bounce back to the app with the token in the URL fragment.
    if (path === '/auth/telegram/callback' && req.method === 'GET') {
      const data = Object.fromEntries(url.searchParams.entries());
      const result = validateTelegramLogin(data);
      if (!result.valid) {
        res.writeHead(302, { Location: '/?auth_error=' + encodeURIComponent(result.error) });
        res.end();
        return;
      }
      if (result.collabKey) collaborators.markSeen(result.collabKey);
      const session = createSession(result.user.username, undefined, req, result.collabKey || '');
      res.writeHead(302, {
        Location: '/#token=' + session.token + '&refresh=' + session.refreshToken,
      });
      res.end();
      return;
    }

    // ─── Telegram WebApp auth (opened inside Telegram) ───
    if (path === '/api/auth/webapp' && req.method === 'POST') {
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body); } catch { /* ignore */ }
      const initData = parsed?.initData;
      if (!initData) return json(res, { ok: false, error: 'Missing initData' }, 400);

      // Parse initData query string
      const params = new URLSearchParams(initData);
      const hash = params.get('hash');
      if (!hash) return json(res, { ok: false, error: 'Missing hash' }, 403);

      // Build check string: sorted key=value pairs (excluding hash)
      const entries = [];
      for (const [k, v] of params) { if (k !== 'hash') entries.push(`${k}=${v}`); }
      entries.sort();
      const checkString = entries.join('\n');

      // WebApp secret = HMAC_SHA256("WebAppData", bot_token)
      const secretKey = createHmac('sha256', 'WebAppData').update(config.botToken).digest();
      const computed = createHmac('sha256', secretKey).update(checkString).digest('hex');

      if (computed !== hash) return json(res, { ok: false, error: 'Invalid hash' }, 403);

      // Extract user
      let user;
      try { user = JSON.parse(params.get('user')); } catch { /* ignore */ }
      const username = user?.username?.toLowerCase() || '';
      const allowed = config.allowedUsername.replace(/^@/, '').toLowerCase();
      // Same two answers as the widget path: the owner, or a live
      // collaborator. Kept in step with validateTelegramLogin deliberately —
      // a check that exists in one Telegram entry point and not the others is
      // how the Mini App becomes the way in.
      const miniCollab = username && username !== allowed ? collaborators.identityByTelegram(username) : null;
      if (username !== allowed && !miniCollab) return json(res, { ok: false, error: 'Unauthorized user' }, 403);

      if (miniCollab) collaborators.markSeen(miniCollab);
      // The forward cookie reaches proxied apps on other hostnames, which is
      // not part of what a collaborator was given.
      if (!miniCollab) setForwardCookie(res);
      return json(res, { ok: true, ...createSession(username, undefined, req, miniCollab || ''), user });
    }

    // ─── Local auth (Electron / localhost only) ───
    if (path === '/api/auth/local' && req.method === 'POST') {
      const remoteAddr = req.socket.remoteAddress || '';
      const isLocal = remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';
      if (!isLocal) return json(res, { ok: false, error: 'Local auth only available from localhost' }, 403);
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body); } catch { /* ignore */ }
      if (parsed?.key !== internalApiKey) return json(res, { ok: false, error: 'Invalid key' }, 403);
      setForwardCookie(res);
      return json(res, { ok: true, ...createSession(config.allowedUsername || 'local', undefined, req) });
    }

    // ─── Password + TOTP login ───
    // The alternative to Telegram. Both factors are required: see config.js for
    // why a password alone is not offered as a login method.
    if (path === '/api/auth/password' && req.method === 'POST') {
      if (!authConfig.methods().password) {
        return json(res, { ok: false, error: 'Password login is not set up on this server' }, 400);
      }
      let parsed;
      try { parsed = JSON.parse(await readBody(req)); } catch { /* ignore */ }
      if (!authConfig.checkPasswordLogin(parsed?.password, parsed?.code)) {
        // Deliberately does not say WHICH was wrong: that would let someone
        // confirm a password using any six digits.
        await new Promise(r => setTimeout(r, 400 + Math.floor(Math.random() * 300)));
        console.warn(`[crundi] Failed password login from ${req.socket.remoteAddress || 'unknown'}`);
        return json(res, { ok: false, error: 'Incorrect password or code' }, 401);
      }
      console.log('[crundi] Password login succeeded');
      setForwardCookie(res);
      return json(res, { ok: true, ...createSession(config.localUsername, undefined, req) });
    }

    // ─── Google / GitHub sign-in ───
    // All above the auth gate: they ARE the way past it. See auth-oauth.js for
    // the two ways the session reaches the page (redirect, poll).
    if (path === '/api/auth/oauth/start' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse((await readBody(req)) || '{}') || {}; } catch { body = {}; }
      const provider = String(body.provider || '');
      const p = OAUTH_PROVIDERS[provider];
      if (!p) return json(res, { ok: false, error: 'Unknown sign-in method' }, 400);
      if (oauth.limited(clientIp(req))) {
        console.warn(`[crundi] Too many ${p.label} sign-in starts from ${clientIp(req)}`);
        return json(res, { ok: false, error: 'Too many sign-in attempts. Wait a few minutes and try again.' }, 429);
      }
      // A test runs the flow with what is saved, before it is turned on, so
      // only the signed-in owner may start one.
      const purpose = body.purpose === 'test' ? 'test' : 'login';
      if (purpose === 'test') {
        const who = validateToken(req);
        if (!who || who.role !== ROLE_OWNER) return json(res, { error: 'Unauthorized' }, 401);
      } else if (!authConfig.methods()[provider]) {
        return json(res, { ok: false, error: `${p.label} sign-in is not turned on here` }, 400);
      }
      const redirectUri = oauthCallbackUrl(provider);
      if (!redirectUri) return json(res, { ok: false, error: 'This server does not know its own address yet.' }, 409);
      // The redirect lands on the callback's origin, so it can only hand the
      // session to a page on that origin in an ordinary browser. Anything
      // else (the desktop app, another address, a test) waits by polling.
      let sameOrigin = false;
      try { sameOrigin = new URL(String(body.origin || '')).origin === new URL(redirectUri).origin; } catch { /* not same */ }
      const mode = (purpose === 'test' || body.desktop || !sameOrigin) ? 'poll' : 'redirect';
      const r = oauth.start(provider, { creds: authConfig.oauthCreds(provider), redirectUri, purpose, mode });
      if (!r.ok) return json(res, r, 400);
      return json(res, { ok: true, url: r.url, mode: r.mode, ...(r.pollId ? { pollId: r.pollId, confirmCode: r.confirmCode } : {}) });
    }

    {
      const m = /^\/api\/auth\/oauth\/(google|github)\/callback$/.exec(path);
      if (m && req.method === 'GET') {
        const provider = m[1];
        const label = OAUTH_PROVIDERS[provider].label;
        const page = (o, status = 200) => {
          res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
          res.end(oauthPage(o));
        };
        const r = await oauth.complete(provider, Object.fromEntries(url.searchParams.entries()), () => authConfig.oauthCreds(provider));
        const entry = r.entry;
        if (!r.ok) {
          const who = r.account ? (r.account.email || r.account.login || '?') : '';
          console.warn(`[crundi] ${label} sign-in${entry?.purpose === 'test' ? ' test' : ''} refused from ${clientIp(req)}: ${r.notAllowed ? `account not allowed (${who})` : r.error}`);
          // Never which part failed: the wrong account, an unverified email
          // and a changed id all read the same.
          const msg = r.notAllowed ? OAUTH_NOT_ALLOWED : r.error;
          if (r.notAllowed) await new Promise(rs => setTimeout(rs, 400 + Math.floor(Math.random() * 300)));
          if (entry && entry.mode === 'redirect') {
            res.writeHead(302, { Location: '/?auth_error=' + encodeURIComponent(msg), 'Cache-Control': 'no-store' });
            res.end();
            return;
          }
          return page({ title: entry?.purpose === 'test' ? `${label} test did not pass` : 'Not signed in', text: msg, ok: false }, 403);
        }
        if (entry.purpose === 'test') {
          authConfig.markOAuthVerified(provider, r.account);
          const as = r.account.email || r.account.login;
          console.log(`[crundi] ${label} sign-in test passed (${as})`);
          return page({ title: `${label} sign-in works`, text: `Signed in as ${as}. You can close this tab; ${label} sign-in can now be turned on in Settings.` });
        }
        // Turned off between the start and now: the switch wins.
        if (!authConfig.methods()[provider]) return page({ title: 'Not signed in', text: `${label} sign-in is not turned on here.`, ok: false }, 403);
        authConfig.noteOAuthAccount(provider, r.account);
        console.log(`[crundi] ${label} sign-in succeeded (${r.account.email || r.account.login}) from ${clientIp(req)}`);
        if (entry.mode === 'poll') {
          const rec = oauth.pollStatus(entry.pollId);
          return page({
            title: 'Sign in the Crundi app?',
            text: 'Continue only if Crundi on this computer is showing this code. If you did not just choose to sign in there, close this tab.',
            code: rec?.confirmCode || '',
            form: { action: '/api/auth/oauth/confirm', fields: { t: oauth.confirmTokenFor(entry.pollId) }, button: 'Yes, sign it in' },
          });
        }
        res.writeHead(302, { Location: '/#oauth=' + oauth.issueHandoff({ provider }), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        res.end();
        return;
      }
    }

    // The browser that signed in says the waiting app shows the same code.
    if (path === '/api/auth/oauth/confirm' && req.method === 'POST') {
      const t = new URLSearchParams(String(await readBody(req) || '')).get('t') || '';
      const ok = oauth.confirmPoll(t);
      res.writeHead(ok ? 200 : 410, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(oauthPage(ok
        ? { title: 'Signed in', text: 'Crundi is signed in. You can close this tab and go back to it.' }
        : { title: 'Not signed in', text: 'This sign-in has expired or was already used. Start again from Crundi.', ok: false }));
      return;
    }

    // The redirected page swaps its one-time code for a session.
    if (path === '/api/auth/oauth/exchange' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse((await readBody(req)) || '{}') || {}; } catch { body = {}; }
      const grant = oauth.redeemHandoff(body.code);
      if (!grant) return json(res, { ok: false, error: 'This sign-in has expired. Start again.' }, 401);
      setForwardCookie(res);
      return json(res, { ok: true, ...createSession(config.localUsername, undefined, req) });
    }

    // The desktop app (or a Settings test) waiting on a flow in another window.
    if (path === '/api/auth/oauth/poll' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse((await readBody(req)) || '{}') || {}; } catch { body = {}; }
      const peek = oauth.pollStatus(body.pollId);
      if (!peek) return json(res, { ok: true, status: 'expired' });
      if (peek.purpose === 'test') {
        // What account a test signed in as is for the owner's eyes only.
        const who = validateToken(req);
        if (!who || who.role !== ROLE_OWNER) return json(res, { error: 'Unauthorized' }, 401);
        const rec = oauth.collectPoll(body.pollId);
        const as = rec.account ? (rec.account.email || rec.account.login || '') : '';
        return json(res, { ok: true, status: rec.status, ...(rec.error ? { error: rec.error } : {}), ...(as ? { account: as } : {}) });
      }
      if (peek.status === 'waiting' || peek.status === 'confirm') return json(res, { ok: true, status: peek.status });
      const rec = oauth.collectPoll(body.pollId);
      if (rec.status === 'failed') return json(res, { ok: true, status: 'failed', error: rec.notAllowed ? OAUTH_NOT_ALLOWED : (rec.error || 'Sign-in failed') });
      if (!authConfig.methods()[rec.provider]) return json(res, { ok: true, status: 'failed', error: 'That sign-in method is not turned on here' });
      setForwardCookie(res);
      return json(res, { ok: true, status: 'done', ...createSession(config.localUsername, undefined, req) });
    }

    // ─── Collaborator sign-in ───
    //
    // Their own door, deliberately separate from the owner's. It grants a
    // session whose principal is confined, and it never reaches
    // authConfig — a collaborator has no password and no TOTP on this server,
    // only a name and a phrase that expires.
    if (path === '/api/auth/collab' && req.method === 'POST') {
      let parsed;
      try { parsed = JSON.parse(await readBody(req)); } catch { /* ignore */ }
      const key = collaborators.identityByPasscode(parsed?.name, parsed?.passcode);
      if (!key) {
        // Same shape of answer whether the name is unknown, the phrase is
        // wrong, or the access simply ran out: otherwise this endpoint
        // enumerates who has been given access and when it lapsed.
        await new Promise(r => setTimeout(r, 400 + Math.floor(Math.random() * 300)));
        console.warn(`[crundi] Failed collaborator login from ${clientIp(req)}`);
        return json(res, { ok: false, error: 'That name and passcode do not match, or the access has ended' }, 401);
      }
      collaborators.markSeen(key);
      const invites = collaborators.accessesOf(key);
      console.log(`[crundi] Collaborator "${invites[0].name}" signed in for ${invites.map(i => `"${i.project}"`).join(', ')}`);
      // No forward cookie: that credential exists to reach proxied apps on
      // other hostnames, which is not part of what is being shared.
      return json(res, {
        ok: true,
        ...createSession(`collab:${invites[0].name}`, undefined, req, key),
        collaborator: {
          name: invites[0].name,
          projects: invites.map(i => i.project),
          expiresAt: Math.min(...invites.map(i => i.expiresAt)),
        },
      });
    }

    // A factory run's Wait node, ended by its signal URL (CI, a deploy hook).
    // Outside the auth gate: the per-wait key in the URL is the credential.
    {
      const m = /^\/api\/factory-hook\/wait\/(run_[\w]+)\/(t\d+)$/.exec(path);
      if (m && req.method === 'POST') {
        let body = {};
        try { body = JSON.parse((await readBody(req)) || '{}') || {}; } catch { body = {}; }
        const r = factoryRunner ? await factoryRunner.endWait(m[1], m[2], { key: url.searchParams.get('key') || '', outcome: body.outcome === 'timeout' || body.outcome === 'failed' ? 'timeout' : 'done', note: typeof body.note === 'string' ? body.note : '' }) : { ok: false, error: 'Factories are not available.' };
        return json(res, r.ok ? { ok: true } : { ok: false, error: r.error }, r.ok ? 200 : r.forbidden ? 403 : 409);
      }
    }

    // A scheduled chat's webhook (src/schedule-hooks.js). Outside the auth
    // gate: the key or the signature is the credential.
    {
      const m = /^\/api\/schedule-hook\/([0-9a-f]{16})$/.exec(path);
      if (m && req.method === 'POST') {
        if (!scheduleHooks) return json(res, { ok: false, error: 'Not available yet.' }, 503);
        const raw = await new Promise((resolve) => {
          let b = ''; let over = false;
          req.on('data', (c) => { if (over) return; b += c; if (b.length > 1_000_000) { over = true; resolve(null); } });
          req.on('end', () => { if (!over) resolve(b); });
          req.on('error', () => resolve(null));
        });
        if (raw === null) return json(res, { ok: false, error: 'Too large (1 MB at most).' }, 413);
        let body;
        try { body = raw ? JSON.parse(raw) : {}; } catch { body = { text: raw.slice(0, 200000) }; }
        let r;
        try {
          r = await scheduleHooks.onWebhook(m[1], { raw, body, headers: req.headers, query: Object.fromEntries(url.searchParams), key: url.searchParams.get('key') || '', method: req.method });
        } catch (err) { console.error('[schedule] webhook:', err.message); r = { ok: false, status: 500, error: 'It could not be handled.' }; }
        if (r.ok) return json(res, { ok: true, ...(r.duplicate ? { duplicate: true } : {}), ...(r.skipped ? { skipped: true, reason: r.reason } : {}), ...(r.midRun ? { midRun: true } : {}), ...(r.started ? { started: true } : {}) });
        return json(res, { ok: false, error: r.error }, r.status || 400);
      }
    }

    // A factory trigger's webhook. Outside the auth gate: the key is the credential.
    {
      const m = /^\/api\/factory-hook\/trigger\/(trg_[0-9a-f]{12})$/.exec(path);
      if (m && req.method === 'POST') {
        if (!triggerDispatch) return json(res, { ok: false, error: 'Factories are not available.' }, 503);
        // Public: read at most 1 MB, and never let a bad call throw.
        const raw = await new Promise((resolve) => {
          let b = ''; let over = false;
          req.on('data', (c) => { if (over) return; b += c; if (b.length > 1_000_000) { over = true; resolve(null); } });
          req.on('end', () => { if (!over) resolve(b); });
          req.on('error', () => resolve(null));
        });
        if (raw === null) return json(res, { ok: false, error: 'Too large (1 MB at most).' }, 413);
        let body;
        try { body = raw ? JSON.parse(raw) : {}; } catch { body = { text: raw.slice(0, 200000) }; }
        let r;
        try {
          r = await triggerDispatch.onWebhook(m[1], { raw, body, headers: req.headers, query: Object.fromEntries(url.searchParams), key: url.searchParams.get('key') || '', method: req.method });
        } catch (err) { console.error('[factory] webhook:', err.message); r = { ok: false, status: 500, error: 'It could not be handled.' }; }
        return json(res, r.ok ? { ok: true, ...(r.duplicate ? { duplicate: true } : {}), queued: !!r.queued, toldManager: !!r.told, runId: r.runId || '' } : { ok: false, error: r.error }, r.ok ? 200 : r.status || 400);
      }
    }

    // Which sign-in methods this server offers. Read before login, so it is
    // deliberately outside the auth gate and says nothing a stranger could use.
    if (path === '/api/auth/methods' && req.method === 'GET') {
      const m = authConfig.methods();
      return json(res, {
        ok: true,
        telegram: m.telegram,
        password: m.password,
        // Only whether each is on: the client ID, secret and allowed account
        // are nothing a stranger needs before signing in.
        google: m.google,
        github: m.github,
        setupRequired: !m.anyConfigured,
        botUsername: m.telegram ? (config.botUsername || '') : '',
        // The bot's public numeric id (the part of the token before the
        // colon, which is not secret): the login page's Telegram button
        // goes straight to Telegram's sign-in page with it.
        telegramBotId: m.telegram ? (String(config.botToken || '').split(':')[0].replace(/\D/g, '') || '') : '',
      });
    }

    // First-run setup. Reachable unauthenticated ONLY while nothing is
    // configured; once a method exists it is the owner's alone. It runs before
    // the route policy, so it asks for the owner itself: this answers with an
    // OWNER session, and "somebody signed in" once let a collaborator take it.
    if (path === '/api/auth/setup' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      // Asked once the body is in: a request begun while nothing was set up
      // must not still count as the first run when it ends after somebody did.
      if (!authConfig.isOpen()) {
        const who = validateToken(req);
        if (!who) return json(res, { error: 'Unauthorized' }, 401);
        if (who.role !== ROLE_OWNER) return json(res, { ok: false, error: 'Only the owner can change how people sign in here.', collaborator: true }, 403);
      }
      if (!body) return json(res, { ok: false, error: 'Bad request body' }, 400);

      if (body.method === 'password') {
        const r = authConfig.setPassword(body.password);
        if (!r.ok) return json(res, r, 400);
        console.log('[crundi] Password sign-in configured');
        // Hand back a session so whoever just set it up is not locked out by
        // their own change, and the enrolment secret for their authenticator.
        return json(res, { ...r, ...createSession(config.localUsername, undefined, req) });
      }

      if (body.method === 'telegram') {
        const botToken = String(body.botToken || '').trim();
        const username = String(body.username || '').replace(/^@/, '').trim();
        if (!botToken || !username) return json(res, { ok: false, error: 'Both a bot token and a username are needed' }, 400);
        const r = writeEnvKeys({ TELEGRAM_BOT_TOKEN: botToken, ALLOWED_USERNAME: username });
        if (!r.ok) return json(res, r, 500);
        console.log('[crundi] Telegram sign-in configured — restart required');
        return json(res, { ok: true, restartRequired: true });
      }

      return json(res, { ok: false, error: 'Unknown method' }, 400);
    }

    // ─── Restore on first run ───
    // A new install can come back from a backup instead of being set up from
    // scratch. Like /api/auth/setup, reachable without signing in ONLY while
    // nothing is configured: the storage keys and the backup passphrase are
    // what stand in for a sign-in here, and the restore brings the backup's own
    // sign-in with it.
    if (path.startsWith('/api/backup/setup/')) {
      if (!authConfig.isOpen()) return json(res, { ok: false, error: 'This is only for a new install. Use Settings → Backup & restore.' }, 403);
      let body = {};
      if (req.method === 'POST') { try { body = JSON.parse(await readBody(req)) || {}; } catch { body = {}; } }
      if (path === '/api/backup/setup/status' && req.method === 'GET') {
        const st = backups.status();
        return json(res, { ok: true, running: st.running, restoreAttempt: st.restoreAttempt, staged: st.staged, restartMode: restartMode() });
      }
      if (path === '/api/backup/setup/list' && req.method === 'POST') {
        try { return json(res, { ok: true, items: await backups.list(body.storage || {}) }); }
        catch (err) { return json(res, { ok: false, error: err.message }, 400); }
      }
      if (path === '/api/backup/setup/restore' && req.method === 'POST') {
        if (!body.passphrase) return json(res, { ok: false, error: 'Enter the passphrase the backup was made with' }, 400);
        startRestore({ key: body.key, passphrase: body.passphrase, storage: body.storage || {} });
        return json(res, { ok: true, started: true, restartMode: restartMode() });
      }
      return json(res, { ok: false, error: 'Not found' }, 404);
    }

    // ─── Refresh ───
    // Deliberately above the auth gate below: the access token is expected to
    // be expired here, so requiring one would defeat the purpose.
    // Sign out. There was no way to do this at all: revokeFamily existed but
    // nothing user-facing called it, so a session could not be ended from the
    // browser — and since sign-ins now survive restarts, not even a restart
    // would end one. A lost phone had no answer short of changing the auth
    // config.
    if (path === '/api/auth/logout' && req.method === 'POST') {
      const tok = extractToken(req);
      const entry = tok && tokens.get(tok);
      // Revoke the whole family, not just this access token: the refresh token
      // beside it would mint a new one seconds later otherwise.
      if (entry?.familyId) revokeFamily(entry.familyId, 'signed out there');
      // And take the forward cookie with it. Leaving it behind would mean
      // signing out of Crundi while every private forward stayed reachable
      // from that browser for another week.
      const base = forwards.baseDomain();
      if (base) {
        const secure = tls.enabled() ? '; Secure' : '';
        res.setHeader('Set-Cookie', [
          `crundi_fwd=; Domain=.${base}; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
          `${COLLAB_FORWARD_COOKIE}=; Domain=.${base}; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
        ]);
      }
      return json(res, { ok: true });
    }

    // Who is signed in. Needs the caller's own family so the list can mark
    // which row is this device — revoking the wrong one is otherwise easy.
    if (path === '/api/auth/sessions' && req.method === 'GET') {
      if (!validateToken(req)) return json(res, { error: 'Unauthorized' }, 401);
      const me = tokens.get(extractToken(req));
      const mine = me?.familyId || '';
      return json(res, { ok: true, sessions: listSessions(mine, me?.collabKey || '') });
    }

    // Revoke one session, or every session except this one.
    if (path === '/api/auth/sessions/revoke' && req.method === 'POST') {
      if (!validateToken(req)) return json(res, { error: 'Unauthorized' }, 401);
      const me = tokens.get(extractToken(req));
      const mine = me?.familyId || '';
      const key = me?.collabKey || '';
      // If we cannot tell WHICH session is asking, "everything except mine"
      // has no meaning and the loop below would revoke every session including
      // the caller's — signing you out of the thing you are holding.
      if (!mine) return json(res, { ok: false, error: 'Could not identify this session. Reload and try again.' }, 409);
      const body = JSON.parse(await readBody(req));
      let revoked = 0;
      if (body.others === true) {
        // Deliberately spares this device: "sign out everywhere else" that also
        // signs YOU out is a good way to lock yourself out of a remote server.
        for (const sess of listSessions(mine, key)) {
          if (sess.id !== mine) { revokeFamily(sess.id, 'signed out everywhere else, from another session'); revoked++; }
        }
      } else {
        const id = String(body.id || '');
        if (!id) return json(res, { ok: false, error: 'No session given' }, 400);
        if (id === mine) return json(res, { ok: false, error: 'That is this device — use Sign out instead.' }, 400);
        if (!listSessions(mine, key).some((x) => x.id === id)) return json(res, { ok: false, error: 'No such session' }, 404);
        revokeFamily(id, 'revoked from another session');
        revoked = 1;
      }
      return json(res, { ok: true, revoked });
    }

    if (path === '/api/auth/refresh' && req.method === 'POST') {
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body); } catch { /* ignore */ }
      const result = rotateRefresh(parsed?.refreshToken, req);
      return json(res, result, result.ok ? 200 : 401);
    }

    // ─── Pairing a device ───
    // Deliberately NOT under /api/auth/: that prefix stays open to a client
    // too old for this server, and an app that old should be told to update
    // before it is given a login, not after.
    if (path === '/api/pair/start' && req.method === 'POST') {
      const principal = validateToken(req);
      if (!principal) return json(res, { error: 'Unauthorized' }, 401);
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* optional */ }
      // The address to pair with is the one this caller is using right now: it
      // is known to work from where they are, which a configured public URL is
      // not (a LAN address, a tunnel that has since moved).
      let base = '';
      let loopback = false;
      try {
        const u = new URL(String(body.origin || ''));
        if (/^https?:$/.test(u.protocol)) base = u.origin;
        // Except an address that means "this computer": on a phone it means
        // the phone. The desktop app shows Crundi at http://localhost:<port>,
        // and a link made from there sent the phone to itself.
        loopback = /^(localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/i.test(u.hostname);
      } catch { /* fall through */ }
      if (!base || loopback) base = publicBaseUrl({ tunnelUrl, tlsMode: config.tlsMode, tlsDomain: config.tlsDomain, tlsPort: config.tlsPort, port }) || '';
      // With no tunnel and no certificate the server's own idea of its address
      // is localhost too, which is no better.
      if (loopback && /^https?:\/\/(localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(base)) base = '';
      if (!base) {
        return json(res, {
          ok: false,
          error: loopback
            ? 'A phone cannot reach this computer at "localhost". Open Crundi at an address the phone can reach (its tunnel or network address) and connect the phone from there.'
            : 'This server does not know its own address yet.',
        }, 409);
      }
      const started = pairing.start({ username: principal.username, collabKey: principal.collabKey || '' });
      if (!started.ok) return json(res, started, 429);
      const link = pairingLink(base, started.code);
      // Two pictures of the same link. `mark` is the Crundi code, the one that
      // is shown; it is null for an address it cannot carry (too long, or not
      // a plain host name), and `qr` is what is shown then, and what a phone's
      // own camera can read.
      return json(res, {
        ok: true, code: started.code, link, mark: crundiCodeSvg(link), qr: qrSvg(link),
        // How the page plays the mark's ending once the phone is in.
        doneClass: crundiCodeDoneClass(), doneMs: CRUNDI_CODE_DONE_MS,
        expiresIn: started.expiresIn, server: base, insecure: base.startsWith('http://'),
      });
    }
    if (path === '/api/pair/cancel' && req.method === 'POST') {
      if (!validateToken(req)) return json(res, { error: 'Unauthorized' }, 401);
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* nothing to cancel */ }
      return json(res, { ok: true, cancelled: pairing.cancel(body.code) });
    }
    // Asked every second or two by the screen showing the code, so it can
    // play its ending the moment the phone is in. POST, not GET: a code that
    // is still good has no business in a query string, where access logs and
    // proxies keep it.
    if (path === '/api/pair/status' && req.method === 'POST') {
      const principal = validateToken(req);
      if (!principal) return json(res, { error: 'Unauthorized' }, 401);
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* reads as expired */ }
      return json(res, { ok: true, ...pairing.status(body.code, { username: principal.username, collabKey: principal.collabKey || '' }) });
    }
    // No login: the code IS the credential. One answer for every failure, so
    // it cannot be used to learn whether a code ever existed.
    if (path === '/api/pair/claim' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* treated as a bad code */ }
      const who = pairing.claim(body.code, body.device);
      if (!who) return json(res, { ok: false, error: 'This pairing code is not valid. It may have expired or been used already.' }, 403);
      // A collaborator whose access ended while the code was on screen. The
      // code is forgotten outright, or the screen showing it would be told it
      // had worked.
      if (who.collabKey && !collaborators.liveByIdentity(who.collabKey).length) {
        pairing.cancel(body.code);
        return json(res, { ok: false, error: 'This pairing code is not valid. It may have expired or been used already.' }, 403);
      }
      if (!who.collabKey) setForwardCookie(res);
      const paired = pairDevice(who, body.device, req);
      return json(res, { ok: true, username: who.username, ...paired, server: clientVersion.handshake(req, APP_VERSION).server });
    }

    // ─── An app signing in through the browser (src/app-login.js) ───
    // The native PC client opens this server's web page in the person's
    // browser; they sign in there with any method this server offers and
    // allow the app, which collects a device login of its own.
    if (path === '/api/auth/app/start' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* defaults */ }
      // The address the app reached this server at: known to work from there.
      let base = '';
      try { const u = new URL(String(body.origin || '')); if (/^https?:$/.test(u.protocol)) base = u.origin; } catch { /* below */ }
      if (!base) {
        const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
        base = proto + '://' + String(req.headers.host || 'localhost');
      }
      const started = appLogins.start(body.device);
      if (!started) return json(res, { ok: false, error: 'Too many sign-ins waiting. Try again in a few minutes.' }, 429);
      return json(res, { ok: true, url: base + '/?app=' + started.id, pollId: started.pollId, confirmCode: started.confirmCode, expiresIn: started.expiresIn });
    }
    if (path === '/api/auth/app/info' && req.method === 'POST') {
      if (!validateToken(req)) return json(res, { error: 'Unauthorized' }, 401);
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* reads as gone */ }
      const info = appLogins.info(body.id);
      return json(res, info ? { ok: true, ...info } : { ok: false, error: 'This sign-in request has expired or was already answered.' });
    }
    if ((path === '/api/auth/app/approve' || path === '/api/auth/app/deny') && req.method === 'POST') {
      const principal = validateToken(req);
      if (!principal) return json(res, { error: 'Unauthorized' }, 401);
      // Invitees use the web UI, not the client.
      if (principal.collabKey) return json(res, { ok: false, error: 'Only the owner can sign an app in.' }, 403);
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* reads as gone */ }
      const done = path.endsWith('/approve')
        ? appLogins.approve(body.id, (device) => ({ username: principal.username, ...pairDevice({ username: principal.username, collabKey: '' }, device, req), server: clientVersion.handshake(req, APP_VERSION).server }))
        : appLogins.deny(body.id);
      return json(res, done ? { ok: true } : { ok: false, error: 'This sign-in request has expired or was already answered.' });
    }
    if (path === '/api/auth/app/poll' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* reads as expired */ }
      return json(res, { ok: true, ...appLogins.poll(body.pollId) });
    }

    // A page login for a paired phone, asked for by the phone itself.
    //
    // The app used to hand its page the page's login once, after which every
    // page it showed (the main window, each bubble) kept its own copy of the
    // refresh token and renewed it. Two holders of one refresh token is the
    // shape of a theft, and the server cut the phone off for it. Now the app
    // keeps the page login and renews it for all of its pages, one renewal at
    // a time. A phone paired before that has no page login of its own to
    // keep, so it asks here, with the app's own (background) login, which
    // only that phone holds. Any page login that phone had is retired: it
    // lives in a web view that will not use it again.
    if (path === '/api/pair/page-login' && req.method === 'POST') {
      const principal = validateToken(req);
      if (!principal) return json(res, { error: 'Unauthorized' }, 401);
      const entry = tokens.get(extractToken(req));
      const fam = entry && families.get(entry.familyId);
      const dev = fam && fam.device;
      if (!dev || dev.role !== 'background') {
        return json(res, { ok: false, error: 'Only a paired phone\'s own login can ask for its page login' }, 403);
      }
      for (const [fid, f] of [...families]) {
        if (f.device?.id !== dev.id || f.device?.role !== 'page') continue;
        // This family only: revokeFamily would take the whole device, the
        // login asking included.
        for (const [t, e] of tokens) if (e.familyId === fid) tokens.delete(t);
        for (const [t, e] of refreshTokens) if (e.familyId === fid) refreshTokens.delete(t);
        families.delete(fid);
        console.log(`[webapp] Retired the page login ${String(fid).slice(0, 8)} of paired device "${dev.name}": the app now keeps that login itself`);
      }
      const login = createSession(entry.username, undefined, req, entry.collabKey || '', { id: dev.id, name: dev.name, platform: dev.platform, role: 'page' });
      console.log(`[webapp] Paired device "${dev.name}" was given a page login it keeps itself`);
      return json(res, { ok: true, ...login });
    }

    // ─── SSE endpoint ───
    if (path === '/api/events' && req.method === 'GET') {
      if (!validateToken(req)) {
        res.writeHead(401); res.end('Unauthorized');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      // Flush through Cloudflare buffering
      const padding = ':' + ' '.repeat(2048) + '\n';
      for (let i = 0; i < 24; i++) res.write(padding);
      // Captured at connect: a long-lived socket is authorised once, and the
      // filtering below has to know whose socket this is for its whole life.
      const client = { res, principal: validateToken(req), family: tokens.get(extractToken(req))?.familyId || '' };
      // What their map and media look like as they start listening, so the first change is told from none.
      if (isConfined(client.principal)) for (const p of client.principal.projects) { planMoved('mindmap', p); planMoved('media', p); }
      sseClients.add(client);
      req.on('close', () => sseClients.delete(client));
      broadcastState();
      broadcastUsage();
      broadcastApprovals();
      // A request that was already pending must reach a client that connects
      // afterwards. Without this, refreshing the page while Claude is blocked
      // waiting for approval loses the prompt and the call just times out.
      broadcastSecretRequests();
      return;
    }

    // A widget rendered for Claude's own check. The headless browser has no
    // session; the single-use ticket in the URL is the credential.
    if (path === '/api/widgets/harness' && req.method === 'GET') return widgetApi.handleHarness(req, res, url);

    // The standalone homepool node's code: public, it is code and no data.
    if (homepool.handlePublic(req, res, path)) return;
    // A PC joining as a worker with a one-time code (the code is the credential).
    if (await workers.handlePublic(req, res, path)) return;

    // All other API routes require auth
    if (!path.startsWith('/api/')) return json(res, { error: 'Not found' }, 404);

    // ─── Setup mode ───
    // With no sign-in method configured the server is unauthenticated, so it
    // does exactly ONE thing: let someone configure one. Everything else is
    // refused, authenticated or not. Without this the "open until set up" state
    // would be a fully open shell on the host, which is not a state worth
    // having however briefly.
    if (authConfig.isOpen()) {
      const setupAllowed = path === '/api/auth/methods' || path === '/api/auth/setup' || path.startsWith('/api/backup/setup/');
      if (!setupAllowed) {
        return json(res, {
          error: 'Set up a sign-in method first — nothing else is available until then.',
          setupRequired: true,
        }, 403);
      }
    }

    // MCP call + hook status endpoints use their own X-Api-Key auth (not tokens)
    const keyAuthed = path === '/api/mcp/call' || path === '/api/terminal-status' || path === '/api/voice/cli-tool';
    let principal = null;
    if (!authConfig.isOpen() && !keyAuthed) {
      principal = validateToken(req);
      if (!principal) return json(res, { error: 'Unauthorized' }, 401);
    } else if (!keyAuthed) {
      // Open (unconfigured) install: there is one notional owner and no way to
      // tell anyone apart yet. Nothing reaches here anyway — setup mode above
      // refuses every path but two — but the rest of the file expects a
      // principal to exist, so it gets the only one that makes sense.
      principal = { username: '', role: ROLE_OWNER, collabId: '', project: '', root: '' };
    }

    // ─── Authorisation ───
    //
    // Authentication said WHO. This says WHAT, and for a collaborator it is an
    // allowlist: a route nobody thought about is refused rather than exposed.
    // Owners are unaffected — mayAccess returns true for them without
    // consulting anything, so this cannot change the single-user install.
    if (principal && !mayAccess(principal, req.method, path)) {
      return json(res, {
        error: 'Not available to collaborator access.',
        collaborator: true,
      }, 403);
    }

    // ─── Homepool (owner only; src/homepool-service.js) ───
    if (path.startsWith('/api/homepool') && await homepool.handleApi(req, res, path, {
      principal, readBody, json,
      isOwner: (p) => !!p && p.role === ROLE_OWNER && !isConfined(p),
    })) return;

    // ─── Workers (owner only; src/workers.js) ───
    if (path === '/api/workers' && await workers.handleApi(req, res, path, {
      principal, readBody, json,
      isOwner: (p) => !!p && p.role === ROLE_OWNER && !isConfined(p),
    })) return;

    // ─── Media Claude showed in a chat (see chat-media.js) ───
    // Pictures, video, audio and their poster frames. Byte ranges are honoured:
    // a <video> seeks by asking for the part it needs, and without them it can
    // only play from the start. (/api/chat-images is the 1.19.19 name.)
    if ((path === '/api/chat-media' || path === '/api/chat-images') && req.method === 'GET') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available' }, 403);
      const m = chatMedia.locate(url.searchParams.get('session'), url.searchParams.get('name'));
      if (!m) return json(res, { ok: false, error: 'Not found' }, 404);
      const base = {
        'Content-Type': m.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      };
      const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
      if (range && (range[1] || range[2])) {
        let start = range[1] ? parseInt(range[1], 10) : Math.max(0, m.size - parseInt(range[2], 10));
        let end = range[1] && range[2] ? parseInt(range[2], 10) : m.size - 1;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= m.size) {
          res.writeHead(416, { 'Content-Range': `bytes */${m.size}` }); return res.end();
        }
        end = Math.min(end, m.size - 1);
        res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${m.size}`, 'Content-Length': end - start + 1 });
        return createReadStream(m.file, { start, end }).on('error', () => res.destroy()).pipe(res);
      }
      res.writeHead(200, { ...base, 'Content-Length': m.size });
      return createReadStream(m.file).on('error', () => res.destroy()).pipe(res);
    }

    // A file offered with show_file: the file as it is now, as a download.
    if (path === '/api/chat-media/file' && req.method === 'GET') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available' }, 403);
      const f = chatMedia.locateFile(url.searchParams.get('session'), url.searchParams.get('id'));
      if (!f) return json(res, { ok: false, error: 'Not found' }, 404);
      if (f.gone) return json(res, { ok: false, error: `${f.name} is no longer where it was.`, gone: true }, 410);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream', 'Content-Length': f.size,
        // RFC 5987, so a name with spaces, quotes or non-Latin letters survives.
        'Content-Disposition': contentDisposition('attachment', f.name),
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      });
      return createReadStream(f.file).on('error', () => res.destroy()).pipe(res);
    }

    // ─── Widgets ───
    if (path.startsWith('/api/widgets')) {
      if (await widgetApi.handleHttp(req, res, url, path, { json, readBody, confined: isConfined(principal) })) return;
    }

    // ─── Project scoping ───
    //
    // Deliberately SHADOWS the imported getProject for the rest of this
    // function. Narrowing 26 call sites by hand would work until someone adds
    // the 27th, and that one would be the hole. Here a new route inherits the
    // scope by default and has to work to escape it.
    //
    // For a collaborator this also swaps project.path for their WORKTREE, so
    // everything downstream that runs in "the project directory" — git,
    // chat cwd, file resolution — lands in their checkout instead.
    //
    // principal is null on the key-authenticated paths (/api/mcp/call,
    // /api/terminal-status); isConfined(null) is false, so those are unchanged
    // and are scoped separately where the collaborator key is recognised.
    /**
     * May this caller act on this project alias?
     *
     * getProject() narrows the routes that RESOLVE a project, but several take
     * the alias straight through to a store — kanban and mindmap never touch
     * project-store at all. Those were reachable for any alias a caller cared
     * to name, which is how a collaborator read a board they had never been
     * given. This is the check for that shape of route.
     */
    const aliasDenied = (alias) => isConfined(principal)
      && !principal.projects.includes(String(alias || '').toLowerCase());

    /** The project a service key belongs to. Keys are `alias:name` (makeKey). */
    const serviceAlias = (key) => String(key || '').split(':')[0].toLowerCase();

    /**
     * Commands mentioning a port this machine reserves. Not a block — a command
     * string cannot be parsed reliably — but the owner approving it should see
     * the warning rather than spot "80" themselves.
     */
    /** A service's port as asked for: a whole number a port can have, or 0 for none. */
    const servicePort = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 65536 ? n : 0; };
    const reservedPortNote = (cmd) => (/(^|[^0-9])(80|443|8888|22|53)([^0-9]|$)/.test(String(cmd || ''))
      ? 'Note: this command mentions a port this machine reserves (80, 443, 8888, 22 or 53).\n\n' : '');

    // Applied to QUERY parameters here, once, so a GET route added later
    // inherits it. Body parameters are checked in the handlers, because the
    // body has not been read yet at this point.
    if (isConfined(principal)) {
      for (const k of ['project', 'alias']) {
        const v = url.searchParams.get(k);
        if (v && aliasDenied(v)) return json(res, { ok: false, error: 'Unknown project' }, 403);
      }
      // And the body's, once it is read (readBody).
      req.confinedTo = principal.projects.map((x) => String(x).toLowerCase());
      req.confinedRes = res;
    } else if (PROJECT_LEVEL_ROUTE.test(path)) {
      // The owner, on a route of what belongs to the project: a worktree's alias is its project's (projectLevelBody).
      req.projectLevel = true;
      for (const k of ['project', 'alias']) {
        const v = url.searchParams.get(k);
        if (v && isWorktreeAlias(v)) url.searchParams.set(k, baseAlias(v));
      }
    }

    const getProject = (alias) => {
      const p = getProjectUnscoped(alias);
      if (!p) return null;
      if (!isConfined(principal)) return p;
      const key = String(p.alias || alias || '').toLowerCase();
      if (!principal.projects.includes(key)) return null;
      return { ...p, path: principal.roots[key] || p.path };
    };

    // Top the forward cookie up on any authenticated call. It used to be minted
    // only at sign-in, so a session that outlived its cookie — or a restart in
    // the old scheme — left private forwards refusing someone who was signed in
    // and had no reason to suspect a cookie. Now simply using Crundi fixes it.
    // Not for collaborators: this cookie is what reaches private forwards on
    // other hostnames — proxied apps that are nothing to do with the project
    // they were given. The login paths already withhold it; this is the other
    // place it is handed out, and it would have quietly undone that.
    if (!authConfig.isOpen() && path.startsWith('/api/') && !hasForwardCookie(req)
        && !isConfined(principal)) {
      try { setForwardCookie(res); } catch { /* never worth failing a request for */ }
    }
    // A collaborator gets THEIR forward cookie the same way — the first call
    // after signing in hands it out — which opens only their own projects'
    // private forwards, checked live on each request.
    if (!authConfig.isOpen() && path.startsWith('/api/') && isConfined(principal)
        && readCollabForwardToken(forwardSecret(), req.headers.cookie || '') !== principal.collabKey) {
      try { setCollabForwardCookie(res, principal.collabKey); } catch { /* never worth failing a request for */ }
    }

    // Claude Code lifecycle hooks report a terminal's agent state here.
    if (path === '/api/terminal-status' && req.method === 'POST') {
      if (req.headers['x-api-key'] !== internalApiKey) return json(res, { error: 'Invalid API key' }, 403);
      const body = JSON.parse(await readBody(req));
      const tid = String(body.terminal || '');
      const state = ['working', 'needs-input', 'idle'].includes(body.state) ? body.state : null;
      if (!tid || !state) return json(res, { ok: false, error: 'terminal and valid state required' }, 400);
      // The hook carries the conversation's real id on every event; a terminal
      // has no other way to learn it, and resuming a parked one needs it.
      if (body.sessionId && claudeTerminals?.setSessionId) claudeTerminals.setSessionId(tid, String(body.sessionId));
      handleAgentState(tid, state, Number(body.ts) || 0);
      return json(res, { ok: true });
    }

    // ─── Import (from old Claude Telegram Bot) ───
    if (path === '/api/import/check' && req.method === 'GET') {
      const oldDir = getOldAppDataDir();
      return json(res, { available: !!oldDir && isFreshInstall() });
    }

    if (path === '/api/import' && req.method === 'POST') {
      const oldDir = getOldAppDataDir();
      if (!oldDir) return json(res, { ok: false, error: 'No old app data found' });
      const projResult = importFromOldData(oldDir);
      const svcResult = importServicesFromOldData(oldDir);
      broadcastState();
      return json(res, {
        ok: true,
        projects: projResult.ok ? projResult.imported : 0,
        services: svcResult.ok,
      });
    }

    // ─── Status ───
    // Is this token still good? Nothing else. A page whose live connection
    // dropped (a phone moving between Wi-Fi and mobile data) asks this
    // instead of renewing its login on the off chance: a renewal there,
    // every few seconds while the network changed hands, was needless churn.
    // Refused here, the page renews as for any other refusal.
    if (path === '/api/session-check' && req.method === 'GET') {
      if (!validateToken(req)) return json(res, { ok: false, error: 'Unauthorized' }, 401);
      return json(res, { ok: true });
    }

    if (path === '/api/status' && req.method === 'GET') {
      const theirs = (alias) => !isConfined(principal) || principal.projects.includes(String(alias || '').toLowerCase());
      const services = getAllServiceStatus().filter(s => theirs(s.alias));
      const projects = listProjects().filter(p => theirs(p.alias));
      // A collaborator's: their own projects counted, and nothing of the owner's bot.
      if (isConfined(principal)) {
        return json(res, {
          uptime: formatUptime(Date.now() - startedAt),
          totalServices: services.length, runningServices: services.filter(s => s.status === 'running').length,
          projectCount: projects.length, botConnected: false, botUsername: '', botConfigured: false,
        });
      }
      return json(res, {
        uptime: formatUptime(Date.now() - startedAt),
        totalServices: services.length,
        runningServices: services.filter(s => s.status === 'running').length,
        projectCount: projects.length,
        botConnected: !!config.botUsername,
        botUsername: config.botUsername || '',
        // Telegram is one optional channel: a server without it is not "offline".
        botConfigured: !!config.botToken,
      });
    }

    // ─── Projects ───
    if (path === '/api/projects/config' && req.method === 'GET') {
      return json(res, getProjectMode());
    }

    if (path === '/api/projects/check-path' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const checkPath = body.path;
      if (!checkPath) return json(res, { exists: false });
      return json(res, { exists: existsSync(checkPath) });
    }

    if (path === '/api/projects' && req.method === 'GET') {
      // A collaborator is shown one project, pointed at their own checkout.
      // The sidebar is built from this, so anything else here is a disclosure.
      if (isConfined(principal)) {
        const mine = listProjects()
          .filter(p => principal.projects.includes(String(p.alias || '').toLowerCase()))
          .map(p => ({ ...p, path: principal.roots[String(p.alias || '').toLowerCase()] || p.path }));
        return json(res, { projects: lookOnceForIcons(mine).map(p => projectForClient(p, config.dataDir, { confined: true })) });
      }
      return json(res, { projects: lookOnceForIcons(listProjects()).map(ownerProjectRow) });
    }

    // ─── Worktrees (owner only; not in COLLABORATOR_ROUTES) ───
    if (path === '/api/worktrees' && req.method === 'GET') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available to collaborator access.' }, 403);
      try { return json(res, await worktrees.list(url.searchParams.get('project') || '', { since: url.searchParams.get('since') || '', worktree: url.searchParams.get('worktree') || '' })); }
      catch (e) { const f = wtFailure(e); return json(res, f.body, f.status); }
    }
    if (path === '/api/worktrees/remove' && req.method === 'GET') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available to collaborator access.' }, 403);
      try { return json(res, await worktrees.previewRemove(url.searchParams.get('alias') || '')); }
      catch (e) { const f = wtFailure(e); return json(res, f.body, f.status); }
    }
    if (path === '/api/worktrees/do' && req.method === 'POST') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available to collaborator access.' }, 403);
      let b;
      try { b = JSON.parse(await readBody(req) || '{}'); } catch { return json(res, { ok: false, error: 'That request is not complete', code: 'bad-input' }, 400); }
      try {
        if (b.act === 'create') return json(res, await worktrees.create({ project: b.project, branch: b.branch, from: b.from }));
        if (b.act === 'remove') {
          const r = await worktrees.remove({ alias: b.alias, force: b.force === true, token: String(b.token || ''), deleteBranch: b.deleteBranch === true ? true : b.deleteBranch === 'unmerged' ? 'unmerged' : false });
          return json(res, r);
        }
        // force: true (every one), or the aliases the person agreed to (server review F58); anything else is no force.
        if (b.act === 'prune') return json(res, await worktrees.prune({ project: b.project, force: b.force === true ? true : Array.isArray(b.force) ? b.force.filter((x) => typeof x === 'string').slice(0, 1000) : false }));
        return json(res, { ok: false, error: 'act is create, remove or prune', code: 'bad-input' }, 400);
      } catch (e) { const f = wtFailure(e); return json(res, f.body, f.status); }
    }

    // The project's icon: your own (uploaded, kept in the data folder), else
    // the one found in its folder (see project-icon.js), else 404 and the
    // letters. The address carries the picture's version, so what is fetched
    // under one address never changes and can be kept for good.
    if (path === '/api/project-icon' && req.method === 'GET') {
      serveProjectIcon(req, res, url, { getProject, rootOf: (a) => getProjectUnscoped(a)?.path || '', dataDir: config.dataDir });
      return;
    }
    // Your own icon for a project: PUT the picture's bytes to set or replace
    // it, DELETE to remove it. Owner only (not in COLLABORATOR_ROUTES, and
    // refused in the handler too). Capability 'project-icon-own'.
    if (path === '/api/project-icon/own') {
      await handleOwnIcon(req, res, url, { principal, dataDir: config.dataDir, getProject, broadcast: broadcastState });
      return;
    }

    // Persist the sidebar order (array of aliases).
    if (path === '/api/projects/reorder' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const result = setProjectOrder(body.order || []);
      if (result.ok) broadcastState();
      return json(res, result);
    }

    if (path === '/api/projects' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      let { alias, path: projectPath, name, create } = body;
      const { mode, projectsDir } = getProjectMode();

      // Single mode: construct path from projectsDir + alias if no path given
      if (mode === 'single' && !projectPath && alias && projectsDir) {
        projectPath = join(projectsDir, alias);
        create = true;
      }

      // Refused before a folder of that name is made (F6).
      const atProblem = alias ? newAliasProblem(String(alias)) : '';
      if (atProblem) return json(res, { ok: false, error: atProblem }, 400);
      if (!alias || !projectPath) return json(res, { ok: false, error: 'alias and path required' }, 400);
      const result = registerProject(alias.toLowerCase(), projectPath, name, { create: !!create });
      broadcastState();
      return json(res, result);
    }

    // A project's own system-prompt layer. Separate from POST /api/projects so
    // saving a prompt cannot accidentally re-register the project with a
    // half-filled path from whatever the form happened to hold.
    if (path === '/api/projects/system-prompt' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const alias = String(body.project || '').toLowerCase();
      if (!alias) return json(res, { ok: false, error: 'project is required' }, 400);
      const r = setProjectSystemPrompt(alias, clampLayer(body.text));
      if (r.ok) broadcastState();
      return json(res, r, r.ok ? 200 : 400);
    }

    // Remove a project reference (keeps files on disk). Closes its terminal and
    // stops + deletes all services registered to it. Only registered projects
    // can be removed — auto-discovered ones would just reappear.
    const projDelMatch = path.match(/^\/api\/projects\/([^/]+)$/);
    if (projDelMatch && req.method === 'DELETE') {
      const alias = decodeURIComponent(projDelMatch[1]).toLowerCase();

      const removal = removeProject(alias);
      if (!removal.ok) return json(res, removal, 400);

      // Its own icon goes with it: the file in Crundi's data folder and its
      // record. Nothing in the project's folder is touched.
      try { removeOwnIconOf(alias, config.dataDir); } catch { /* best effort */ }

      // Close any running Claude terminals / chat sessions for this project.
      if (claudeUi) {
        try { claudeUi.closeProject(alias); } catch { /* ignore */ }
      }
      if (claudeTerminals) {
        try { claudeTerminals.closeProject(alias); } catch { /* ignore */ }
      }

      // Stop and delete every service registered to this project.
      let servicesRemoved = 0;
      for (const svc of listRegisteredForProject(alias)) {
        try {
          stopService(svc.key);     // no-op if not running
          deleteService(svc.key);   // succeeds now that it's stopped
          servicesRemoved++;
        } catch { /* keep going */ }
      }

      setTimeout(broadcastState, 500);
      return json(res, { ok: true, servicesRemoved });
    }

    // ─── Kanban (project-scoped) ───
    if (path === '/api/kanban' && req.method === 'GET') {
      const project = url.searchParams.get('project');
      if (!project) return json(res, { ok: false, error: 'project is required' }, 400);
      const includeDeleted = url.searchParams.get('includeDeleted') === '1';
      const board = enrichBoardWithMindmap(project, kanban.getBoard(project, { includeDeleted }));
      // The factory run a card started is the owner's, like every run.
      return json(res, { ok: true, board: isConfined(principal) ? board : withCardRuns(project, board) });
    }

    if (path === '/api/kanban' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const { action, project } = body;
      if (!project) return json(res, { ok: false, error: 'project is required' }, 400);
      if (aliasDenied(project)) return json(res, { ok: false, error: 'Unknown project' }, 403);
      let result;
      const by = isConfined(principal);
      switch (action) {
        case 'addTask': result = onBoard(by, () => kanban.addTask(project, { title: body.title, description: body.description, status: body.status, todos: body.todos })); break;
        case 'updateTask': result = onBoard(by, () => kanban.updateTask(project, body.taskId, { title: body.title, description: body.description, status: body.status })); break;
        case 'moveTask': result = onBoard(by, () => kanban.moveTask(project, body.taskId, body.status, body.index)); break;
        case 'deleteTask': result = kanban.deleteTask(project, body.taskId); break;
        case 'restoreTask': result = onBoard(by, () => kanban.restoreTask(project, body.taskId)); break;
        case 'addTodo': result = kanban.addTodo(project, body.taskId, body.text); break;
        case 'updateTodo': result = kanban.updateTodo(project, body.taskId, body.todoId, { text: body.text, done: body.done }); break;
        case 'deleteTodo': result = kanban.deleteTodo(project, body.taskId, body.todoId); break;
        case 'restoreTodo': result = kanban.restoreTodo(project, body.taskId, body.todoId); break;
        default: return json(res, { ok: false, error: `Unknown kanban action: ${action}` }, 400);
      }
      if (result.ok) broadcastKanban(project);
      return json(res, result);
    }

    // ─── Factories (global library) and factory runs (per project) ───
    // Owner only: none of these are in COLLABORATOR_ROUTES.
    if (path === '/api/factories' && req.method === 'GET') {
      return json(res, { ok: true, factories: factoryStore.listFactories() });
    }
    // The provided templates, with the skills this machine has.
    if (path === '/api/factory-templates' && req.method === 'GET') {
      return json(res, { ok: true, templates: providedTemplates().map(t => ({ id: t.id, name: t.name, description: t.description, goodFor: t.goodFor, team: t.roster.filter(r => r.id !== 'manager').map(r => r.name), steps: t.nodes.length })) });
    }
    if (path === '/api/factories/get' && req.method === 'GET') {
      const r = factoryStore.getFactory(url.searchParams.get('id'));
      if (!r) return json(res, { ok: false, error: 'Factory not found' }, 404);
      // With the skills every project can see, so the editor can flag the rest.
      let known = null;
      try { known = new Set((skills.list().skills || []).filter(x => x.scope === 'global' || x.scope === 'synced').map(x => x.name)); } catch { known = null; }
      // And the worker PCs, so a "Runs on" naming none of them is flagged.
      let knownWorkers = null;
      try { knownWorkers = workers.list().workers.map(w => ({ id: w.id, name: w.name })); } catch { knownWorkers = null; }
      // Phase 7a (capability 'factory-run-view', 1.5.1): the Auto-compact sizes
      // the editor offers and each named model's window, so a client caps the
      // list per person without a table of its own; and the definition's tree
      // (1.5.3, factory-view.js), for the phone's read view and the Team tree.
      const modelWindows = {};
      try {
        const ml = claudeUi && claudeUi.modelsList ? claudeUi.modelsList() : modelStore(config.dataDir).list();
        for (const m of (ml.models || [])) { const w = m.window || windowOf(m.full) || windowOf(m.id); if (w) modelWindows[m.id] = w; }
      } catch { /* no model list: the roster's own below */ }
      for (const p of (r.factory.roster || [])) { if (p.model && !(p.model in modelWindows)) { const w = windowOf(p.model); if (w) modelWindows[p.model] = w; } }
      let tree;
      try { tree = definitionTree(normalizeFactory(r.factory)); } catch { tree = undefined; }
      return json(res, { ok: true, factory: r.factory, validation: validateFactory(r.factory, { skills: known, knownWorkers, models: { windowOf, nameOf: (m) => modelNameOf(m) } }), autocompactSizes: [...AUTOCOMPACT_SIZES], modelWindows, ...(tree ? { tree } : {}) });
    }
    if (path === '/api/factories/export' && req.method === 'GET') {
      return json(res, factoryStore.exportFactory(url.searchParams.get('id')));
    }
    // One pure step of the engine for the Dry run (capability 'factory-dry-run',
    // docs/build/redesign-7a.md 2.3.4): { definition, state?, log?, action } → { state, log, needs }.
    // No run, no disk, no chat (src/factory-dryrun.js).
    if (path === '/api/factories/dry-run' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'The request is not JSON' }, 400); }
      const r = dryRunStep({ definition: body.definition, state: body.state || null, log: body.log || [], action: body.action || {} });
      return json(res, r, r.ok ? 200 : 400);
    }
    if (path === '/api/factories' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      let result;
      switch (body.action) {
        case 'create': result = factoryStore.createFactory({ name: body.name, definition: body.definition }); break;
        // A roster entry's autocompact (capability 'factory-autocompact'): a size
        // from 100000 to 1000000 sets it, "auto" clears it, anything else is
        // refused with the reason; an entry with no autocompact key keeps the
        // stored size (an older client does not know the field).
        case 'save': result = factoryStore.saveFactory(body.id, body.definition, { baseVersion: body.baseVersion }); break;
        case 'duplicate': result = factoryStore.duplicateFactory(body.id, { name: body.name }); break;
        case 'delete': result = factoryStore.deleteFactory(body.id); break;
        case 'import': result = factoryStore.importFactory(body.data); break;
        case 'fromTemplate': {
          const t = providedTemplates().find(x => x.id === body.templateId);
          if (!t) { result = { ok: false, error: 'No such template.' }; break; }
          const { id: _i, template: _t, goodFor: _g, ...def } = t;
          result = factoryStore.createFactory({ definition: def, name: body.name || t.name });
          break;
        }
        default: return json(res, { ok: false, error: `Unknown factory action: ${body.action}` }, 400);
      }
      if (result.ok) broadcastSSE('factories', { id: body.id || (result.factory && result.factory.id), action: body.action });
      return json(res, result);
    }
    if (path === '/api/factory-runs' && req.method === 'GET') {
      if (!factoryRunner) return json(res, { ok: true, runs: [] });
      return json(res, { ok: true, runs: factoryRunner.listRuns({ project: url.searchParams.get('project') || '' }) });
    }
    // Before starting: which branch it will start from, and whether there is
    // uncommitted work that the run will not see.
    if (path === '/api/factory-runs/precheck' && req.method === 'GET') {
      const project = url.searchParams.get('project') || '';
      if (!project || aliasDenied(project)) return json(res, { ok: false, error: 'Unknown project' }, 403);
      const p = getProjectUnscoped(project);
      if (!p) return json(res, { ok: false, error: 'Unknown project' }, 404);
      const info = await inspectFactoryRepo(p.path);
      const active = factoryRunner ? factoryRunner.activeRunFor(project) : null;
      return json(res, { ...info, active: active ? { id: active.id, status: active.status, factoryName: active.factoryName } : null });
    }
    // Leftovers of finished and stopped runs, and auto-delete.
    // ─── Factory triggers ───
    if (path === '/api/factory-triggers' && req.method === 'GET') {
      const project = url.searchParams.get('project') || '';
      return json(res, { ok: true, triggers: factoryTriggers.list(project ? { project } : {}).map(publicTrigger) });
    }
    if (path === '/api/factory-triggers' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      let result;
      switch (body.action) {
        case 'save': result = factoryTriggers.upsert(body.trigger); break;
        case 'delete': result = factoryTriggers.remove(body.id); break;
        case 'rotate': result = factoryTriggers.rotateKey(body.id, body.which === 'secret' ? 'secret' : 'key'); break;
        case 'run': result = triggerDispatch ? await triggerDispatch.runNow(body.id) : { ok: false, error: 'Factories are not available.' }; break;
        case 'preview': result = triggerDispatch ? { ok: true, cr: triggerDispatch.preview(body.trigger || {}, body.sample || {}) } : { ok: false }; break;
        default: result = { ok: false, error: 'Unknown action.' };
      }
      if (result && result.trigger) result = { ...result, trigger: publicTrigger(result.trigger) };
      return json(res, result);
    }

    if (path === '/api/factory-cleanup' && req.method === 'GET') {
      if (!factoryRunner) return json(res, { ok: true, items: [], settings: { autoDeleteDays: 0 } });
      const items = await factoryCleanup.scan({ runs: factoryRunner.listRuns() });
      return json(res, { ok: true, items, settings: factoryCleanup.readSettings(config.dataDir) });
    }
    if (path === '/api/factory-cleanup' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (body.action === 'settings') return json(res, { ok: true, settings: factoryCleanup.writeSettings(config.dataDir, body) });
      if (body.action !== 'remove') return json(res, { ok: false, error: 'Unknown action' }, 400);
      const items = await factoryCleanup.scan({ runs: factoryRunner ? factoryRunner.listRuns() : [] });
      const want = new Set(Array.isArray(body.ids) ? body.ids : []);
      const results = [];
      for (const it of items.filter(x => want.has(x.id))) results.push({ id: it.id, ...(await factoryCleanup.remove(it)) });
      return json(res, { ok: results.every(r => r.ok), results, error: results.filter(r => !r.ok).map(r => r.error).join('; ') });
    }
    if (path === '/api/factory-runs/events' && req.method === 'GET') {
      if (!factoryRunner) return json(res, { ok: false, error: 'Run not found' }, 404);
      return json(res, factoryRunner.runEvents(url.searchParams.get('id'), url.searchParams.get('from') || 0));
    }
    if (path === '/api/factory-runs/diff' && req.method === 'GET') {
      if (!factoryRunner) return json(res, { ok: false, error: 'Run not found' }, 404);
      return json(res, await factoryRunner.runDiff(url.searchParams.get('id')));
    }
    if (path === '/api/factory-runs/get' && req.method === 'GET') {
      const r = factoryRunner && factoryRunner.getRun(url.searchParams.get('id'));
      return r ? json(res, { ok: true, run: r }) : json(res, { ok: false, error: 'Run not found' }, 404);
    }
    if (path === '/api/factory-runs' && req.method === 'POST') {
      if (!factoryRunner) return json(res, { ok: false, error: 'Chats are not available on this server.' }, 503);
      const body = JSON.parse(await readBody(req));
      let result;
      switch (body.action) {
        case 'start':
          if (!body.project || aliasDenied(body.project)) return json(res, { ok: false, error: 'Unknown project' }, 403);
          result = await factoryRunner.startRun({
            project: body.project, factoryId: body.factoryId, task: body.task, cr: body.cr, mergeMode: body.mergeMode, ignoreMissingSkills: !!body.ignoreMissingSkills,
            // Optional (capability 'factory-secrets'): { secretId: PIN } for the
            // factory's secrets, kept in memory for this run. Secrets are the
            // owner's alone, so a collaborator's are ignored (and the start
            // form cannot be used to try PINs).
            secretPins: !isConfined(principal) && body.secretPins && typeof body.secretPins === 'object' ? body.secretPins : null,
          });
          break;
        case 'stop': result = await factoryRunner.stopRun(body.id); break;
        case 'resume': result = await factoryRunner.resume(body.id); break;
        // Optional (capability 'factory-pause-options'): mode 'now' stops the
        // turns in progress; resumeOnReset carries on after the usage reset.
        case 'pause': result = await factoryRunner.pause(body.id, { mode: body.mode === 'now' ? 'now' : 'finish', resumeOnReset: !!body.resumeOnReset }); break;
        case 'recover': result = await factoryRunner.recover(body.id, { note: body.note || '' }); break;
        case 'ask': result = await factoryRunner.askReply(body.id, body.tokenId, body.replyId, body.note || ''); break;
        case 'limits': result = await factoryRunner.setLimits(body.id, body.limits || {}); break;
        // Capability 'factory-run-limits': this run's loop limits ({ edgeId: rounds, 0 = none })
        // and caps (maxMinutes, maxHandoffs), raised without touching the factory.
        case 'runLimits': result = await factoryRunner.setRunLimits(body.id, { edges: body.edges || null, maxMinutes: body.maxMinutes, maxHandoffs: body.maxHandoffs }); break;
        // A PC holding steps stayed away: run them here instead (the run's Details).
        case 'moveToServer': result = await factoryRunner.moveToServer(body.id, { worker: String(body.worker || '') }); break;
        // Capability 'factory-person-permission' (O11): the person decides a request that went up
        // to the Director: { id, runId, allow, scope: 'once' | 'run', note? }. Refused with the
        // reason when it is no longer waiting or was not sent to the top.
        // The person decides a request that reached the top (O11): { runId, id, allow: true | false, scope, note? }.
        case 'permission': result = await factoryRunner.personDecides(String(body.runId || ''), String(body.id || ''), body.allow === true, body.scope === 'run' ? 'run' : 'once', String(body.note || '')); break;
        case 'endWait': result = await factoryRunner.endWait(body.id, body.tokenId, { outcome: body.outcome, note: body.note || '' }); break;
        case 'managerMode': result = await factoryRunner.setManagerMode(body.id, body.mode); break;
        case 'teamMode': result = await factoryRunner.setTeamMode(body.id, body.mode); break;
        // The person's choice on the result card: merge | changes | keep | discard | undo.
        case 'finish': result = await factoryRunner.finishAction(body.id, String(body.choice || ''), { note: body.note || '' }); break;
        default: return json(res, { ok: false, error: `Unknown factory run action: ${body.action}` }, 400);
      }
      if (result.ok) setTimeout(broadcastState, 200);
      return json(res, result);
    }

    // ─── Notes (per project) ───
    if (path === '/api/notes' && req.method === 'GET') {
      const project = url.searchParams.get('project');
      if (!project) return json(res, { ok: false, error: 'project is required' }, 400);
      return json(res, { ok: true, pages: notes.listPages(project, { includeDeleted: url.searchParams.get('includeDeleted') === '1' }) });
    }
    if (path === '/api/notes/page' && req.method === 'GET') {
      const project = url.searchParams.get('project');
      if (!project) return json(res, { ok: false, error: 'project is required' }, 400);
      return json(res, notes.getPage(project, url.searchParams.get('id')));
    }
    if (path === '/api/notes' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const { action, project, id } = body;
      if (!project) return json(res, { ok: false, error: 'project is required' }, 400);
      if (aliasDenied(project)) return json(res, { ok: false, error: 'Unknown project' }, 403);
      let result;
      switch (action) {
        case 'create': result = notes.createPage(project, { title: body.title, blocks: body.blocks }); break;
        case 'save': result = notes.savePage(project, id, { title: body.title, blocks: body.blocks, baseVersion: body.baseVersion }); break;
        case 'delete': result = notes.deletePage(project, id); break;
        case 'restore': result = notes.restorePage(project, id); break;
        case 'purge': result = notes.purgePage(project, id); break;
        default: return json(res, { ok: false, error: `Unknown notes action: ${action}` }, 400);
      }
      if (result.ok) broadcastNotes(project, { id: id || (result.page && result.page.id), action, version: result.version || (result.page && result.page.version) || null, by: String(body.clientId || '') });
      return json(res, result);
    }

    // ─── Secrets pre-authorised for one chat (capability 'chat-secret-preauth') ───
    // Under /api/secrets, so a collaborator is refused before getting here;
    // refused again by name in case that ever widens.
    if (path === '/api/secrets/chat') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not allowed' }, 403);
      if (req.method === 'GET') {
        // No chat named: every chat's list, for a page drawing many chats.
        if (!url.searchParams.get('sessionId')) {
          const chats = {};
          for (const sid of chatSecrets.chatIds()) { const g = chatSecrets.list(sid); if (g.length) chats[sid] = g; }
          return json(res, { ok: true, chats, presets: PREAUTH_PRESETS });
        }
        const c = chatForSecrets(url.searchParams.get('sessionId'));
        if (c.error) return json(res, { ok: false, error: c.error });
        return json(res, { ok: true, sessionId: c.sid, grants: chatSecrets.list(c.sid), presets: PREAUTH_PRESETS });
      }
      if (req.method !== 'POST') return json(res, { ok: false, error: 'Method not allowed' }, 405);
      const body = JSON.parse(await readBody(req));
      const c = chatForSecrets(body.sessionId);
      if (c.error) return json(res, { ok: false, error: c.error });
      let r;
      switch (body.action) {
        case 'grant':
          r = await grantChatSecrets({
            vault: chatSecrets, chatId: c.sid, secrets: body.secrets,
            duration: { duration: body.duration, minutes: body.minutes, untilChatEnds: body.untilChatEnds },
            decrypt: async (id, pin) => { const d = await secrets.decryptSecret(id, pin); return d.ok ? { ok: true, name: d.name, needsUpgrade: !!d.needsUpgrade } : { ok: false, error: d.error }; },
          });
          break;
        case 'revoke': r = { ok: true, revoked: chatSecrets.revoke(c.sid, String(body.secretId || '')) ? 1 : 0 }; break;
        case 'revokeAll': r = { ok: true, revoked: chatSecrets.revokeChat(c.sid) }; break;
        default: return json(res, { ok: false, error: `Unknown action: ${body.action}` }, 400);
      }
      if (r.ok) broadcastChatSecrets(c.sid);
      return json(res, { ...r, grants: chatSecrets.list(c.sid) });
    }

    // ─── Secrets (global) ───
    if (path === '/api/secrets' && req.method === 'GET') {
      return json(res, { ok: true, secrets: secrets.listSecrets(), requests: publicSecretRequests() });
    }

    if (path === '/api/secrets' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const { action } = body;
      switch (action) {
        case 'add': {
          const r = await secrets.addSecret({ name: body.name, description: body.description, value: body.value, pin: body.pin });
          return json(res, r);
        }
        case 'edit': {
          // Capability 'secret-edit' (and 'secret-upgrade', which is this with
          // newPin only). Proven by the current lock (pin): newPin re-locks it
          // with a passphrase, value replaces the value under the same lock,
          // name/description as updateMeta. Never returns the value.
          const id = String(body.id || '');
          const r = await secrets.editSecret(id, {
            pin: body.pin, newPin: body.newPin, value: body.value, name: body.name, description: body.description,
          });
          if (r.ok && r.relocked) {
            // Whatever kept the old lock in memory keeps working with the new one.
            for (const sid of chatSecrets.replacePin(id, String(body.pin), String(body.newPin))) broadcastChatSecrets(sid);
            try { factoryRunner && factoryRunner.relockSecret && factoryRunner.relockSecret(id, String(body.pin), String(body.newPin)); } catch { /* the run asks again */ }
            broadcastSecretRequests();
          }
          return json(res, r);
        }
        case 'updateMeta': {
          const r = secrets.updateSecretMeta(body.id, { name: body.name, description: body.description });
          return json(res, r);
        }
        case 'delete': {
          const r = secrets.deleteSecret(body.id);
          if (r.ok) for (const sid of chatSecrets.forgetSecret(String(body.id || ''))) broadcastChatSecrets(sid);
          return json(res, r);
        }
        case 'check': {
          // Is this the secret's PIN? For the prompts at the start of a factory
          // run: says yes or no, never the value.
          const r = await secrets.decryptSecret(body.id, body.pin);
          return json(res, r.ok ? { ok: true, name: r.name, lock: r.lock, needsUpgrade: r.needsUpgrade } : { ok: false, error: r.error });
        }
        case 'reveal': {
          // The authenticated web user views a secret's value themselves.
          const r = await secrets.decryptSecret(body.id, body.pin);
          return json(res, r);
        }
        case 'approve': {
          // Approve a pending Claude request: decrypt with the supplied PIN and,
          // on success, hand the value to the waiting MCP call.
          const reqEntry = pendingSecretRequests.get(body.reqId);
          if (!reqEntry) return json(res, { ok: false, error: 'Request no longer pending (it may have timed out)' });
          const dec = await secrets.decryptSecret(reqEntry.secretId, body.pin);
          if (!dec.ok) return json(res, dec); // wrong PIN — keep request pending for retry
          // Optional (capability 'chat-secret-preauth'): allowForChat
          // { duration | minutes | untilChatEnds } also keeps this PIN for the
          // chat that asked, for its later secret_run calls.
          let preauthorised = false;
          if (body.allowForChat && typeof body.allowForChat === 'object' && reqEntry.sessionId && !isConfined(principal)) {
            const c = chatForSecrets(reqEntry.sessionId);
            const d = parseDuration(body.allowForChat);
            if (!c.error && d.ok) {
              preauthorised = chatSecrets.grant(c.sid, reqEntry.secretId, { name: dec.name || reqEntry.secretName, pin: body.pin, expiresAt: d.untilChatEnds ? null : Date.now() + d.ms });
              if (preauthorised) broadcastChatSecrets(c.sid);
            }
          }
          reqEntry.fulfill(dec.value, body.pin);
          // needsUpgrade: the lock just used is an old one; the client may offer
          // to re-lock it now (action 'edit' with this pin and a newPin).
          return json(res, { ok: true, ...(body.allowForChat ? { preauthorised } : {}), ...(dec.needsUpgrade ? { needsUpgrade: true } : {}) });
        }
        case 'deny': {
          const reqEntry = pendingSecretRequests.get(body.reqId);
          if (reqEntry) reqEntry.reject('The user denied this secret access request.');
          return json(res, { ok: true });
        }
        default:
          return json(res, { ok: false, error: `Unknown secrets action: ${action}` }, 400);
      }
    }

    // ─── Mindmap (global) ───
    if (path === '/api/mindmap' && req.method === 'GET') {
      // The web route passes no project, so the owner sees every project's
      // nodes — which is the point of a mind map. A collaborator gets theirs,
      // assembled per project because the store scopes one at a time.
      if (isConfined(principal)) {
        const maps = principal.projects.map(p => mindmap.getMindmap(p));
        const nodes = maps.flatMap(m => m.nodes || []);
        return json(res, { ok: true, mindmap: { ...(maps[0] || {}), nodes } });
      }
      return json(res, { ok: true, mindmap: mindmap.getMindmap() });
    }

    if (path === '/api/mindmap' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const { action } = body;
      // A node is reachable by id alone, so membership has to be checked
      // against every node named (the one changed and the one it goes under),
      // not just against whatever project the body names.
      let home = '';   // a collaborator's: the project this is in
      if (isConfined(principal)) {
        for (const id of [body.id, body.parentId]) if (id && aliasDenied(mindmap.projectOfNode(id))) return json(res, { ok: false, error: 'Unknown node' }, 403);
        // The clients name no project (the map is one map to the owner): it is the node's, or the only one they have.
        home = String(body.project || mindmap.projectOfNode(body.id || body.parentId) || (principal.projects.length === 1 ? principal.projects[0] : '')).toLowerCase();
        if (aliasDenied(home)) return json(res, { ok: false, error: 'Unknown project' }, 403);
      }
      let result;
      switch (action) {
        case 'addNode': result = mindmap.addNode({ text: body.text, parentId: body.parentId, note: body.note, notes: body.notes, project: body.project, taskId: body.taskId, todoId: body.todoId, scope: home }); break;
        case 'updateNode': result = mindmap.updateNode(body.id, { text: body.text, note: body.note, notes: body.notes }); break;
        case 'addNote': result = mindmap.addNote(body.id, body.text); break;
        case 'removeNote': result = mindmap.removeNote(body.id, body.index); break;
        case 'moveNode': result = mindmap.moveNode(body.id, body.parentId, body.index); break;
        case 'linkNode': result = mindmap.linkNode(body.id, { project: body.project, taskId: body.taskId, todoId: body.todoId }); break;
        case 'scopeProject': result = mindmap.setNodeProject(body.id, body.project); break;
        case 'unlinkNode': result = mindmap.unlinkNode(body.id); break;
        case 'deleteNode': result = mindmap.deleteNode(body.id); break;
        default: return json(res, { ok: false, error: `Unknown mindmap action: ${action}` }, 400);
      }
      if (home && result.ok) mindmap.keepInProject(body.id, home);
      if (result.ok) broadcastMindmap();
      return json(res, result);
    }

    // ─── Scheduled tasks ───
    if (path === '/api/schedules' && req.method === 'GET') {
      const project = url.searchParams.get('project');
      return json(res, { ok: true, schedules: schedule.listSchedules(project || null), services: getAllServiceStatus().map(s => ({ key: s.key, name: s.name, alias: s.alias, status: s.status })) });
    }
    if (path === '/api/schedules' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const { action } = body;
      let result;
      switch (action) {
        case 'add': result = schedule.addSchedule(body.schedule || {}); break;
        case 'update': result = schedule.updateSchedule(body.id, body.schedule || {}); break;
        // Give a resuming chat job the conversation it will come back to.
        case 'provisionChat': result = await provisionChatSession(body.id); break;
        case 'enable': result = schedule.setEnabled(body.id, body.enabled); break;
        case 'delete': result = schedule.deleteSchedule(body.id); break;
        case 'rotateHook': result = schedule.rotateHookKey(body.id, body.which === 'secret' ? 'secret' : 'key'); break;
        default: return json(res, { ok: false, error: `Unknown schedule action: ${action}` }, 400);
      }
      if (result.ok) broadcastSSE('schedule', {});
      return json(res, result);
    }

    // ─── Claude usage (real, account-wide) ───
    // ─── Voice assistant ───
    if (path === '/api/voice/settings' && req.method === 'GET') {
      return json(res, { ok: true, ...voiceSettings.publicSettings() });
    }
    if (path === '/api/voice/settings' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      if (kidOn()) return json(res, { ok: false, kidMode: true, error: 'Kid mode is on: settings wait until it is switched off with the PIN.' }, 423);
      const r = voiceSettings.updateSettings({
        model: body.model, monthlyLimitUsd: body.monthlyLimitUsd, deepgramLimitUsd: body.deepgramLimitUsd,
        anthropicKey: body.anthropicKey, deepgramKey: body.deepgramKey, anthropicAdminKey: body.anthropicAdminKey,
        ttsVoice: body.ttsVoice, billingDay: body.billingDay, deepgramBillingDay: body.deepgramBillingDay, pauseMs: body.pauseMs, speechRate: body.speechRate, volume: body.volume,
        brain: body.brain, screenCloseSeconds: body.screenCloseSeconds, cliIdleMinutes: body.cliIdleMinutes, effort: body.effort,
        adminMode: typeof body.adminMode === 'boolean' ? body.adminMode : undefined,
        ownerOnly: typeof body.ownerOnly === 'boolean' ? body.ownerOnly : undefined,
        kidVoice: body.kidVoice, kidSpeechRate: body.kidSpeechRate, kidGames: body.kidGames, kidChattiness: body.kidChattiness, kidPauseMs: body.kidPauseMs,
        kidReflex: typeof body.kidReflex === 'boolean' ? body.kidReflex : undefined,
        away: body.away && typeof body.away === 'object' ? body.away : undefined,
      });
      if (r.ok && body.away && typeof body.away === 'object') { cruLog.add(`Owner set on-my-own ${voiceSettings.getSettings().away.on ? 'on: ' + voiceSettings.getSettings().away.allow.join(', ') : 'off'}`); broadcastSSE('voice-settings', {}); }
      return json(res, r.ok ? { ok: true, ...voiceSettings.publicSettings() } : r, r.ok ? 200 : 400);
    }
    // ─── Cru on its own (capability 'voice-away') ───
    if (path === '/api/voice/ask' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      const a = cruAsks.answer(String(body.id || ''), String(body.choice || ''));
      return json(res, a ? { ok: true } : { ok: false, error: 'That question is no longer waiting' }, a ? 200 : 404);
    }
    if (path === '/api/voice/away/stop' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { body = {}; }
      return json(res, { ...cruAwayOff({ everything: body.everything !== false }), ...voiceSettings.publicSettings() });
    }
    if (path === '/api/voice/jobs' && req.method === 'GET') {
      const chats = new Map((claudeUi ? claudeUi.list() : []).map((c) => [c.id, c]));
      return json(res, { ok: true, jobs: cruJobs.list(true).map((j) => ({ ...j, chatOpen: chats.has(j.chatId) })) });
    }
    // ─── Cru's live screen (capability 'voice-screen') ───
    if (path === '/api/voice/screen' && req.method === 'GET') return json(res, { ok: true, screen: voiceScreen.get() });
    if (path === '/api/voice/screen/close' && req.method === 'POST') {
      kidGames.endPlay(false);
      voiceScreen.clear();
      return json(res, { ok: true, screen: null });
    }
    // The owner's top-bar button while Cru's UI has the whole content area
    // (capability 'voice-screen-full'): back to the normal view on every
    // screen, what Cru showed kept as the usual panel.
    // The panel's expand button (capability 'voice-screen-expand'): the full view again.
    if (path === '/api/voice/screen/full' && req.method === 'POST') {
      voiceScreen.expand();
      return json(res, { ok: true, screen: voiceScreen.get() });
    }
    if (path === '/api/voice/screen/normal' && req.method === 'POST') {
      voiceScreen.normal();
      return json(res, { ok: true, screen: voiceScreen.get() });
    }
    // Something tapped on Cru's own page (window.cru.tell): Cru hears it, as a
    // tap and never as the owner speaking, so it changes nothing.
    if (path === '/api/voice/screen/event' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      const what = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!what) return json(res, { ok: false, error: 'Nothing tapped' }, 400);
      const now = Date.now();
      if (now - cruTapAt < 2000) return json(res, { ok: false, skipped: 'too soon' });
      cruTapAt = now;
      const line = what.startsWith('[') ? what : `[${kidOn() ? 'Kid' : 'Owner'} tapped on the live screen: ${what}]`;
      const r = kidOn() ? await kidTurn(line, { where: 'the kid screen' }) : foldUpdates(await voiceAgent.turn(line, { where: 'the live screen', unrecognised: true, speaker: 'a tap on the live screen, not speech' }));
      if (r && r.ok) r.volume = voiceSettings.getSettings().volume ?? 100;
      return json(res, r, r.ok || r.cancelled ? 200 : 400);
    }
    // ─── Kid mode (capability 'voice-kid') ───
    if (path === '/api/voice/kid' && req.method === 'GET') {
      return json(res, { ok: true, ...kidPublic(), ...kidPins.state, instructions: kidOn() ? undefined : kidInstructions(), parentName: kidOn() ? undefined : kidParent() });
    }
    if (path === '/api/voice/kid/pin' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      if (kidOn()) return json(res, { ok: false, error: 'The PIN cannot change while kid mode is on' }, 423);
      const pin = String(body.pin ?? '');
      if (body.remove === true) { voiceSettings.setKidPinHash(''); return json(res, { ok: true, ...voiceSettings.kidState() }); }
      if (!KID_PIN_RE.test(pin)) return json(res, { ok: false, error: 'The PIN is 4 to 8 digits' }, 400);
      const r = voiceSettings.setKidPinHash(hashPin(pin));
      kidPins.reset();
      return json(res, r.ok ? { ok: true, ...voiceSettings.kidState() } : r, r.ok ? 200 : 400);
    }
    // ─── The PC lock (capability 'pc-lock') ───
    if (path === '/api/lock' && req.method === 'GET') return json(res, { ok: true, ...pcLockPublic() });
    if (path === '/api/lock/start' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { body = {}; }
      const r = pcLockStart(body.mode, ['settings', 'tray', 'shortcut', 'phone', 'auto'].includes(body.by) ? body.by : 'settings');
      return json(res, r, r.ok ? 200 : 400);
    }
    // At the PC: the PIN (the same tries and lockout as kid mode).
    if (path === '/api/lock/unlock' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      if (!pcLock.on) return json(res, { ok: true, ...pcLockPublic() });
      const r = kidPins.attempt(String(body.pin ?? ''), voiceSettings.kidPinHash());
      if (!r.ok) return json(res, { ok: false, ...r, error: r.locked ? `Too many tries. Try again in ${Math.ceil(r.retryInMs / 1000)} seconds.` : 'That is not the PIN' }, r.locked ? 429 : 403);
      return json(res, pcLockStop('PIN'));
    }
    // Check the owner's PIN without changing anything (the browser drawer
    // asks it before showing a saved password). The same tries and lockout.
    if (path === '/api/lock/check' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      if (!voiceSettings.kidPinHash()) return json(res, { ok: false, noPin: true, error: 'Set your PIN first (Settings, PIN and PC lock).' }, 400);
      const r = kidPins.attempt(String(body.pin ?? ''), voiceSettings.kidPinHash());
      if (!r.ok) return json(res, { ok: false, ...r, error: r.locked ? `Too many tries. Try again in ${Math.ceil(r.retryInMs / 1000)} seconds.` : 'That is not the PIN' }, r.locked ? 429 : 403);
      return json(res, { ok: true });
    }
    // Auto lock: { on, minutes (AUTO_MINUTES), mode }.
    if (path === '/api/lock/auto' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { body = {}; }
      if (body.on === true && !voiceSettings.kidPinHash()) return json(res, { ok: false, error: 'Set your PIN first: it is the only way to unlock.' }, 400);
      const minutes = Number(body.minutes);
      pcAuto = { on: body.on === undefined ? pcAuto.on : body.on === true, minutes: AUTO_MINUTES.includes(minutes) ? minutes : pcAuto.minutes, mode: body.mode === undefined ? pcAuto.mode : (body.mode === 'visible' ? 'visible' : 'full') };
      pcLockBroadcast();
      return json(res, { ok: true, ...pcLockPublic() });
    }
    // From the owner's other signed-in device (the phone): no PIN, as for kid mode.
    if (path === '/api/lock/end' && req.method === 'POST') return json(res, pcLockStop('remotely'));
    if (path === '/api/voice/kid/start' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { body = {}; }
      const by = ['settings', 'tray', 'screen'].includes(body.by) ? body.by : 'settings';
      if (kidOn()) return json(res, kidStart(by));
      // Which device shows it (voice/kid-screen.js): a PC client its own (page), a browser itself, else the PC client used last.
      const cl = clientVersion.identifyClient(req);
      const p = kidScreens.pick({ kind: cl.kind, page: body.page, here: by === 'settings' || by === 'screen', browser: voiceDevice({ kind: cl.kind, ua: req.headers['user-agent'] }).label });
      if (!p.ok) return json(res, p, 409);
      const r = kidStart(by, p.screen);
      // Only an older PC client to show it: say how to make it appear (F22).
      return json(res, p.old && r.ok ? { ...r, note: KID_OLD_PC } : r, r.ok ? 200 : 400);
    }
    // The only way out: the PIN, a few tries, then a lockout that grows.
    if (path === '/api/voice/kid/exit' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      if (!kidOn()) return json(res, { ok: true, on: false });
      const r = kidPins.attempt(String(body.pin ?? ''), voiceSettings.kidPinHash());
      if (!r.ok) return json(res, { ok: false, ...r, error: r.locked ? `Too many tries. Try again in ${Math.ceil(r.retryInMs / 1000)} seconds.` : 'That is not the PIN' }, r.locked ? 429 : 403);
      kidStop();
      return json(res, { ok: true, ...voiceSettings.kidState() });
    }
    // What a game reports: the play log and the child's levels, the instant
    // line to say now, and (when kid Cru watches that event) a word from Cru later.
    // The child showed kid Cru a picture (capability 'voice-kid'): kept in memory, then Cru is asked to look.
    if (path === '/api/voice/kid/picture' && req.method === 'POST') {
      let body;
      try { body = JSON.parse((await readBodyBuffer(req, 3 * 1024 * 1024)).toString('utf8')); } catch { return json(res, { ok: false, error: 'Too large or not a picture' }, 400); }
      const m = String(body.data || '').match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!m || m[2].length > 2.5 * 1024 * 1024) return json(res, { ok: false, error: 'Not a picture' }, 400);
      kidPicture = { mime: m[1], data: m[2], label: String(body.label || 'The child\'s drawing').slice(0, 80), at: Date.now() };
      return json(res, { ok: true });
    }
    if (path === '/api/voice/kid/play' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      const ev = String(body.event || body.kind || '');
      const e = { event: ev === 'wrong' ? 'miss' : ev === 'level' ? 'level-up' : ev, item: String(body.item ?? '').slice(0, 40), detail: String(body.detail ?? '').slice(0, 200), streak: Number(body.streak) || 0, game: (kidGames.playing || {}).game || '' };
      kidGames.event({ kind: ev === 'miss' ? 'wrong' : ev === 'level-up' ? 'level' : ev, detail: e.detail || e.item });
      if (ev === 'result' && body.skill) kidSkills.record(String(body.skill), String(body.item ?? ''), body.ok === true);
      if (kidWorkshop && kidOn()) kidWorkshop.markKidUse();
      const out = { ok: true };
      if (GAME_EVENTS.includes(e.event)) {
        const speaking = body.speaking === true || kidEventBusy;
        // The instant line (no model), unless Cru asked to say something itself.
        if (voiceSettings.getSettings().kidReflex !== false && !kidWatch.takeQuiet() && kidReflex.gate(e.event, { speaking })) {
          const line = kidReflex.pick(e.event, { name: kidFirstName(), item: e.item });
          if (line) out.reflex = { ...line, cached: existsSync(kidClipFile(line.text, line.expressivity)) };
        }
        if (kidOn()) { const wake = kidWatch.offer(e, { busy: speaking }); if (wake) kidGameWake(wake); }
      }
      return json(res, out);
    }
    // The parent's side, from any signed-in device (no PIN: the owner is signed in).
    if (path === '/api/voice/kid/ask' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      const a = kidAsks.answer(String(body.id || ''), String(body.choice || ''));
      return json(res, a ? { ok: true } : { ok: false, error: 'That question was already answered, or has expired' }, a ? 200 : 404);
    }
    // What the child calls the parent (Settings): a line of the parent's instructions.
    if (path === '/api/voice/kid/parent-name' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      if (kidOn()) return json(res, { ok: false, error: 'Not while kid mode is on' }, 423);
      const name = String(body.name || '').replace(/[^\p{L} ,'-]/gu, '').trim().slice(0, 60);
      const text = kidInstructions();
      const line = `- What the child calls you: ${name || '(not set, e.g. Daddy, Mummy, Baba, Mama)'}`;
      const next = /^-?\s*what the child calls you:.*$/im.test(text) ? text.replace(/^-?\s*what the child calls you:.*$/im, line)
        : /^## About the kid\s*$/m.test(text) ? text.replace(/^## About the kid\s*$/m, (h) => `${h}\n${line}`) : `${text.trimEnd()}\n\n## About the kid\n${line}\n`;
      try { voiceMemory.notebook.save(KID_FILE, next); } catch (e) { return json(res, { ok: false, error: e.message }, 400); }
      return json(res, { ok: true, parent: name });
    }
    if (path === '/api/voice/kid/end' && req.method === 'POST') {
      if (!kidOn()) return json(res, { ok: true, on: false });
      kidStop('the parent, remotely');
      return json(res, { ok: true, ...voiceSettings.kidState() });
    }
    if (path === '/api/voice/kid/pause' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { body = {}; }
      if (!kidOn()) return json(res, { ok: false, error: 'Kid mode is off' }, 409);
      kidSession.paused = body.paused !== false;
      if (kidSession.paused) { try { kidAgent.cancel(); } catch { /* none */ } }
      kidBroadcast();
      return json(res, { ok: true, ...kidPublic() });
    }
    if (path === '/api/voice/kid/time' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { body = {}; }
      if (!kidOn()) return json(res, { ok: false, error: 'Kid mode is off' }, 409);
      const m = Math.round(Number(body.minutes));
      if (!Number.isFinite(m) || m < 1 || m > 240) return json(res, { ok: false, error: 'minutes: 1 to 240' }, 400);
      kidSession.extraMinutes += m;
      kidBroadcast();
      setTimeout(() => kidGameWake(`[A grown-up added ${m} more minutes of time] Not said by the child: tell them happily, in a few words.`, { force: true }), 100);
      return json(res, { ok: true, ...kidPublic() });
    }
    if (path === '/api/voice/kid/progress' && req.method === 'GET') {
      const range = ['week', 'month', 'all'].includes(url.searchParams.get('range')) ? url.searchParams.get('range') : 'month';
      return json(res, { ok: true, ...kidSkills.progress({ range, area: String(url.searchParams.get('area') || '') }), taxonomy: KID_TAXONOMY.map((a) => ({ id: a.id, label: a.label, about: a.about, skills: a.skills.map(([id, label]) => ({ id, label })) })) });
    }
    if (path === '/api/voice/kid/progress/reset' && req.method === 'POST') {
      if (kidOn()) return json(res, { ok: false, error: 'Not while kid mode is on' }, 423);
      kidSkills.reset();
      return json(res, { ok: true });
    }
    if (path === '/api/voice/kid/games' && req.method === 'GET') {
      return json(res, { ok: true, games: kidGames.list(), workshop: kidWorkshop ? kidWorkshop.state : null });
    }
    if (path === '/api/voice/kid/games' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      if (kidOn()) return json(res, { ok: false, error: 'Not while kid mode is on' }, 423);
      const id = String(body.id || '');
      const r = body.action === 'enable' ? kidGames.setEnabled(id, true) : body.action === 'disable' ? kidGames.setEnabled(id, false)
        : body.action === 'rollback' ? kidGames.rollback(id) : body.action === 'seen' ? (kidGames.markSeen(), { ok: true }) : { ok: false, error: 'action: enable, disable, rollback or seen' };
      return json(res, r.ok ? { ok: true, games: kidGames.list() } : r, r.ok ? 200 : 400);
    }
    if (path === '/api/voice/kid/friend' && req.method === 'GET') return json(res, { ok: true, text: kidOn() ? '' : kidFriend.read() });
    if (path === '/api/voice/kid/friend' && req.method === 'DELETE') {
      if (kidOn()) return json(res, { ok: false, error: 'Not while kid mode is on' }, 423);
      kidFriend.clear();
      return json(res, { ok: true });
    }
    if (path === '/api/voice/turn' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      // Optional (capability 'voice-assistant'): locked, the phone is on its lock screen.
      // The phone's own recogniser (over the Deepgram limit) mishears the names too.
      // Kid mode: the child's friend answers, in its own conversation.
      if (kidOn()) {
        const r = await kidTurn(String(body.text || '').slice(0, 2000), { where: 'the kid screen' }, { child: true });
        if (r && r.ok) r.volume = voiceSettings.getSettings().volume ?? 100;
        return json(res, r, r.ok || r.cancelled ? 200 : (r.limitReached ? 402 : 400));
      }
      // Attached files and dragged items (capability 'voice-attach'): a line each, before what was said.
      const attached = (Array.isArray(body.attachments) ? body.attachments : []).slice(0, 10).map((x) => cruFiles.get(String((x && x.id) || x || ''))).filter(Boolean);
      const refs = (Array.isArray(body.refs) ? body.refs : []).slice(0, 20).map((x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 400)).filter(Boolean);
      const lead = [...attached.map(attachmentLine), ...refs.map((x) => `[The owner dropped in: ${x}]`)].join('\n');
      // Whose voice (capability 'voice-speaker'): typed turns say typed:true;
      // a spoken one finds the verdict its utterance got on /api/voice/listen.
      const typed = body.typed === true;
      // Misheard names are put right in speech only: what the owner typed is
      // exactly what he meant ("sent by" must not become a project called "sentiq").
      const spoken = typed ? String(body.text || '') : fixNames(String(body.text || ''), { projects: allProjects().flatMap(p => [p.alias, p.name]), services: getAllServiceStatus().map(sv => sv.name) });
      const said = lead ? `${lead}\n${spoken || '(nothing said: look at what was attached and respond to it)'}` : spoken;
      const rules = voiceTurnRules({ typed, verdict: typed ? null : (voiceSpeaker.recent.lookup(body.text) || voiceSpeaker.recent.lookup(said)) });
      // A resend of the same turn (requestId) gets that turn's result; a turn that finds Cru busy waits its turn (voice/turns.js).
      // Which device it came from (voice/device.js): in Cru's context line and kept with the turn.
      const where = String(body.where || '').slice(0, 200);
      const dev = voiceDevice({ kind: clientVersion.identifyClient(req).kind, where, ua: req.headers['user-agent'] });
      const device = dev.label;
      // The page Cru may move (capability 'voice-ui-nav'): the web/PC page this came from, or the phone.
      cruUiTarget.note({ page: body.page, deviceId: dev.id, device });
      // The PC client he talks from is the one in use (the kid screen goes to the one used last).
      const turnFrom = { kind: clientVersion.identifyClient(req).kind, page: String(body.page || '') };
      if (turnFrom.kind === 'desktop') kidScreens.usedPage(turnFrom.page);
      // sayNow (capability 'voice-say-now'): this screen shows what Cru says during the turn as its own messages; else it is put in front of the reply.
      const sayNow = body.sayNow === true && !!String(body.requestId || '').trim();
      let r = await cruTurnGate.run(body.requestId, () => voiceAgent.turn(said, { where, device, from: turnFrom, locked: body.locked === true, unrecognised: rules.unrecognised, confirmOk: rules.confirmOk, voice: rules.voice, speaker: rules.who, requestId: String(body.requestId || '').trim().slice(0, 100), sayNow }));
      if (!sayNow) r = foldUpdates(r);
      if (r && r.ok) r.speaker = rules.speaker;
      // The volume to say it at (Cru may have just changed it).
      if (r && r.ok) r.volume = voiceSettings.getSettings().volume ?? 100;
      return json(res, r, r.ok || r.cancelled ? 200 : (r.limitReached ? 402 : 400));
    }
    // A voice screen has said (or only shown) a line Cru said during its turn (voice/say-now.js): { id, how }.
    if (path === '/api/voice/update/ack' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      const how = ['said', 'shown', 'cut'].includes(body.how) ? body.how : 'said';
      return json(res, { ok: true, known: cruSayAcks.answer(body.id, { how }) });
    }
    // The owner's page answers a show_in_crundi move (voice/ui-nav.js): { id, ok, error?, found?, where? }.
    if (path === '/api/voice/ui/ack' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      const known = cruUiAcks.answer(body.id, { ok: body.ok !== false, error: String(body.error || '').slice(0, 300), found: body.found === false ? false : body.found === true ? true : undefined, where: String(body.where || '').slice(0, 200) });
      return json(res, { ok: true, known });
    }
    // A file for Cru (capability 'voice-attach'): { name, type, data (base64), preview? (base64 JPEG of an image) } -> { ok, id, name, kind, size }.
    if (path === '/api/voice/attach' && req.method === 'POST') {
      let body;
      try { body = JSON.parse((await readBodyBuffer(req, Math.ceil(CRU_ATTACH_MAX * 1.4) + 6 * 1024 * 1024)).toString('utf8')); } catch { return json(res, { ok: false, error: `Too large (files up to ${Math.round(CRU_ATTACH_MAX / 1048576)} MB)` }, 413); }
      try {
        const m = cruFiles.add({ name: body.name, mime: body.type, data: Buffer.from(String(body.data || ''), 'base64'), preview: body.preview ? Buffer.from(String(body.preview), 'base64') : null, from: String(body.from || '') });
        return json(res, { ok: true, id: m.id, name: m.name, kind: m.kind, size: m.size });
      } catch (e) { return json(res, { ok: false, error: e.message }, 400); }
    }
    if (path === '/api/voice/attach' && req.method === 'GET') {
      const id = String(url.searchParams.get('id') || '');
      const m = cruFiles.get(id);
      if (!m) return json(res, { ok: false, error: 'Not found' }, 404);
      const f = url.searchParams.get('preview') === '1' && m.previewFile ? m.previewFile : m.file;
      if (!plainFile(f)) return json(res, { ok: false, error: 'Not found' }, 404);
      res.writeHead(200, { 'Content-Type': url.searchParams.get('preview') === '1' && m.previewFile ? 'image/jpeg' : (m.mime || 'application/octet-stream'), 'Content-Disposition': contentDisposition('inline', m.name), 'Cache-Control': 'private, max-age=86400' });
      return sendFile(f, res);
    }
    // The owner's voice (capability 'voice-speaker', voice/speaker.js): its
    // status, enrolment one phrase at a time, and forgetting it.
    if (path === '/api/voice/speaker' && req.method === 'GET') {
      return json(res, { ok: true, ...(await voiceSpeaker.status()), ownerOnly: voiceSettings.getSettings().ownerOnly !== false });
    }
    if (path === '/api/voice/speaker' && req.method === 'DELETE') {
      return json(res, { ...voiceSpeaker.forget(), ...(await voiceSpeaker.status()) });
    }
    if (path === '/api/voice/speaker/enrol' && req.method === 'POST') {
      let audio;
      try { audio = await readBodyBuffer(req, 4 * 1024 * 1024); } catch { return json(res, { ok: false, error: 'Recording too large (4 MB at most)' }, 413); }
      let samples;
      try { samples = decodeVoiceAudio(audio, String(req.headers['content-type'] || '')); } catch (e) { return json(res, { ok: false, error: e.message }, 400); }
      if (samples.length > 16000 * 20) return json(res, { ok: false, error: 'One phrase at a time: 20 seconds at most' }, 400);
      const r = await voiceSpeaker.enrolPhrase(samples, { restart: url.searchParams.get('restart') === '1' });
      return json(res, r, r.ok ? 200 : 503);
    }
    // Short replies (capability 'voice-short-words'): one at a time, each said a few times.
    if (path === '/api/voice/speaker/words' && req.method === 'POST') {
      let audio;
      try { audio = await readBodyBuffer(req, 4 * 1024 * 1024); } catch { return json(res, { ok: false, error: 'Recording too large (4 MB at most)' }, 413); }
      let samples;
      try { samples = decodeVoiceAudio(audio, String(req.headers['content-type'] || '')); } catch (e) { return json(res, { ok: false, error: e.message }, 400); }
      if (samples.length > 16000 * 20) return json(res, { ok: false, error: 'One reply at a time: 20 seconds at most' }, 400);
      const r = await voiceSpeaker.enrolWord(samples, { word: url.searchParams.get('word'), restart: url.searchParams.get('restart') === '1' });
      return json(res, r, r.ok ? 200 : (/first|such/.test(r.error || '') ? 400 : 503));
    }
    if (path === '/api/voice/speaker/words/finish' && req.method === 'POST') {
      const r = voiceSpeaker.finishWords();
      return json(res, r.ok ? { ...r, ...(await voiceSpeaker.status()), ok: true } : r, r.ok ? 200 : 400);
    }
    if (path === '/api/voice/speaker/words' && req.method === 'DELETE') {
      return json(res, { ...voiceSpeaker.forgetWords(), ...(await voiceSpeaker.status()) });
    }
    if (path === '/api/voice/speaker/finish' && req.method === 'POST') {
      const r = voiceSpeaker.finish();
      return json(res, r.ok ? { ...r, ...(await voiceSpeaker.status()), ok: true } : r, r.ok ? 200 : 400);
    }
    // What Anthropic reports the whole account has cost this billing month
    // (needs an Admin API key; capability 'voice-account-usage').
    if (path === '/api/voice/account-usage' && req.method === 'GET') {
      return json(res, await voiceAccountUsage({ force: url.searchParams.get('force') === '1' }));
    }
    // The voice assistant's notebook (Phase 2): read and edited by the owner in Settings.
    if (path === '/api/voice/memory' && req.method === 'GET') {
      return json(res, { ok: true, files: voiceMemory.notebook.list(), entries: voiceMemory.index.count(), meaning: voiceMemory.index.embedder });
    }
    if (path === '/api/voice/memory' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      try { return json(res, voiceMemory.notebook.save(String(body.path || ''), body.text)); }
      catch (e) { return json(res, { ok: false, error: e.message }, 400); }
    }
    // Cru's tickers and triggers (capability 'voice-wakeups', contract at the
    // top of voice/wakeups.js): listed, switched on or off, or deleted by the owner.
    if (path === '/api/voice/wakeups' && (req.method === 'GET' || req.method === 'POST')) {
      if (req.method === 'POST') {
        let body;
        try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
        const id = String(body.id || '');
        if (!wakeStore.find(id)) return json(res, { ok: false, error: 'No ticker or trigger with that id' }, 404);
        try {
          if (body.action === 'enable' || body.action === 'disable') wakeStore.setEnabled(id, body.action === 'enable');
          else if (body.action === 'delete') wakeStore.remove(id);
          else return json(res, { ok: false, error: 'action must be enable, disable or delete' }, 400);
        } catch (e) { return json(res, { ok: false, error: e.message }, 400); }
      }
      return json(res, { ok: true, ...wakeStore.list(), kinds: WAKE_KINDS, limits: wakeEngine.limits() });
    }
    // Cru's conversation as chat bubbles (the voice screen's chat view): the
    // latest turns, oldest first, paged back with ?before=<ms>.
    // Cru's unread messages (the dot on its mark), and marking them read.
    if (path === '/api/voice/unread' && req.method === 'GET') return json(res, { ok: true, ...voiceUnread.state });
    if (path === '/api/voice/seen' && req.method === 'POST') { voiceUnread.seen(); return json(res, { ok: true, ...voiceUnread.state }); }
    // Kid mode: the owner's conversation is never shown on the kid screen.
    if (path === '/api/voice/history' && req.method === 'GET' && kidOn()) return json(res, { ok: true, turns: [], more: false, kid: true });
    if (path === '/api/voice/history' && req.method === 'GET') {
      const turns = voiceMemory.turns({ before: Number(url.searchParams.get('before')) || 0, limit: Number(url.searchParams.get('limit')) || 50 });
      // Cru's own reports and wake-ups are not something the owner said: shown as Cru's news only (report: true).
      const shown = turns.map((t) => (/^\s*(\(report\)|\[Report for the owner|\[Wake-up)/.test(String(t.said || '')) ? { ...t, said: '', report: true } : t));
      return json(res, { ok: true, turns: shown.reverse(), more: turns.length >= (Number(url.searchParams.get('limit')) || 50) });
    }
    if (path === '/api/voice/memory/search' && req.method === 'GET') {
      return json(res, { ok: true, ...(await voiceMemory.index.search(String(url.searchParams.get('q') || ''))) });
    }
    // The "one moment, Sir" cues (capability 'voice-cues', voice/cues.js):
    // the list for the voice in use, then each clip, made once and kept.
    if (path === '/api/voice/cues' && req.method === 'GET') {
      return json(res, voiceListCues());
    }
    if (path === '/api/voice/cues/clip' && req.method === 'GET') {
      const clip = voiceReadClip(url.searchParams.get('voice'), url.searchParams.get('rate'), url.searchParams.get('id'));
      if (!clip) return json(res, { ok: false, error: 'No such cue' }, 404);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': clip.length, 'Cache-Control': 'private, max-age=86400' });
      return res.end(clip);
    }
    // Deepgram's voices, for the picker.
    if (path === '/api/voice/voices' && req.method === 'GET') {
      return json(res, await voiceListVoices({ force: url.searchParams.get('force') === '1' }));
    }
    // Text in, speech out (audio/mpeg), with the chosen voice or ?voice=.
    if (path === '/api/voice/speak' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { ok: false, error: 'Bad request body' }, 400); }
      // ?stream=1 (capability 'voice-tts-stream'): raw PCM piped as Deepgram
      // makes it, so the phone starts playing after the first bytes.
      // Kid mode: kid Cru's voice (Flux, lively by mood), each line kept on disk so a repeat is instant.
      if (kidOn() && !body.voice) {
        const ex = Number.isFinite(Number(body.expressivity)) ? Math.max(-2, Math.min(2, Math.round(Number(body.expressivity)))) : (MOOD_EXPRESSIVITY[body.mood] ?? 2);
        const text = String(body.text || '').trim().slice(0, 2000);
        const f = kidClipFile(text, ex);
        if (plainFile(f)) {
          res.writeHead(200, { 'Content-Type': 'audio/L16; rate=24000; channels=1', 'Cache-Control': 'no-store', 'X-Sample-Rate': '24000', 'X-Clip': 'cached' });
          return sendFile(f, res);
        }
        const st = await speakKidStream(text, { expressivity: ex, rate: voiceSettings.getSettings().kidSpeechRate || 1 });
        if (!st.ok) return json(res, st, 400);
        res.writeHead(200, { 'Content-Type': `audio/L16; rate=${st.rate}; channels=1`, 'Cache-Control': 'no-store', 'X-Sample-Rate': String(st.rate) });
        // Kept as it streams; only a whole clip is saved.
        const parts = [];
        const src = Readable.fromWeb(st.body);
        src.on('data', (c) => parts.push(c));
        src.on('end', () => { if (text.length <= 200) { try { mkdirSync(kidClipDir, { recursive: true, mode: 0o700 }); writeFileSync(f, Buffer.concat(parts), { mode: 0o600 }); } catch { /* next time */ } } });
        src.on('error', () => { try { res.end(); } catch { /* gone */ } });
        req.on('close', () => { try { src.destroy(); } catch { /* done */ } });
        src.pipe(res);
        return;
      }
      if (url.searchParams.get('stream') === '1') {
        const st = await voiceSpeakStream(body.text, body.voice ? String(body.voice) : '');
        if (!st.ok) return json(res, st, 400);
        res.writeHead(200, { 'Content-Type': `audio/L16; rate=${st.rate}; channels=1`, 'Cache-Control': 'no-store', 'X-Sample-Rate': String(st.rate) });
        const src = Readable.fromWeb(st.body);
        src.on('error', () => { try { res.end(); } catch { /* gone */ } });
        req.on('close', () => { try { src.destroy(); } catch { /* done */ } });
        src.pipe(res);
        return;
      }
      const r = await voiceSpeak(body.text, body.voice ? String(body.voice) : '');
      if (!r.ok) return json(res, r, 400);
      res.writeHead(200, { 'Content-Type': r.mime, 'Content-Length': r.audio.length, 'Cache-Control': 'no-store' });
      return res.end(r.audio);
    }
    // A voice session just opened: warm the prompt cache while the owner speaks.
    // The brain experiment: turns, speed, cost and cache use per brain and model.
    if (path === '/api/voice/brain-stats' && req.method === 'GET') {
      return json(res, { ok: true, brain: voiceAgent.which, stats: voiceAgent.stats({ since: Date.parse(url.searchParams.get('since') || '') || 0 }) });
    }
    // The owner cancelled what they said ("scratch that", the x): the turn in
    // progress stops, unanswered; what it already did is listed (acted).
    if (path === '/api/voice/cancel' && req.method === 'POST') {
      return json(res, cru().cancel());
    }
    if (path === '/api/voice/warm' && req.method === 'POST') {
      return json(res, await cru().warm());
    }
    // The voice screen's Compact button: the conversation so far becomes a summary.
    if (path === '/api/voice/compact' && req.method === 'POST') {
      if (kidOn()) return json(res, { ok: false, error: 'Not in kid mode' }, 423);
      const r = await voiceAgent.compact({ force: true });
      return json(res, r.ok ? { ok: true } : { ok: false, error: r.skipped || 'Could not compact' });
    }
    if (path === '/api/voice/reset' && req.method === 'POST') {
      if (kidOn()) return json(res, { ok: false, error: 'Not in kid mode' }, 423);
      voiceAgent.reset();
      return json(res, { ok: true });
    }
    // Audio in (raw body, its own Content-Type), text out. ?turn=1 also answers it.
    if (path === '/api/voice/transcribe' && req.method === 'POST') {
      let audio;
      try { audio = await readBodyBuffer(req, 10 * 1024 * 1024); } catch { return json(res, { ok: false, error: 'Recording too large (10 MB at most)' }, 413); }
      const r = await voiceTranscribe(audio, String(req.headers['content-type'] || ''), {
        projects: allProjects().flatMap(p => [p.alias, p.name]),
        services: getAllServiceStatus().map(sv => sv.name),
      });
      if (!r.ok || url.searchParams.get('turn') !== '1') return json(res, r, r.ok ? 200 : 400);
      // Whose voice: a PCM recording is checked itself; anything else by what was heard.
      let verdict = null;
      if (r.text && voiceSpeaker.enrolled) {
        try {
          const sp = trimVoiceSilence(decodeVoiceAudio(audio, String(req.headers['content-type'] || '')));
          verdict = await voiceSpeaker.verify(sp.samples, { seconds: sp.seconds });
        } catch { verdict = voiceSpeaker.recent.lookup(r.text); }
      }
      const rules = voiceTurnRules({ typed: false, verdict });
      const answer = r.text && kidOn() ? await kidTurn(r.text, { where: 'the kid screen' }, { child: true }) : r.text ? foldUpdates(await voiceAgent.turn(r.text, { where: String(url.searchParams.get('where') || '').slice(0, 200), locked: url.searchParams.get('locked') === '1', unrecognised: rules.unrecognised, confirmOk: rules.confirmOk, voice: rules.voice, speaker: rules.who })) : { ok: false, error: 'Nothing was heard' };
      if (answer && answer.ok) answer.speaker = rules.speaker;
      if (answer && answer.ok) answer.volume = voiceSettings.getSettings().volume ?? 100;
      return json(res, { ...answer, heard: r.text, heardAlternatives: r.alternatives, heardConfidence: r.confidence }, answer.ok || answer.cancelled ? 200 : 400);
    }

    if (path === '/api/usage' && req.method === 'GET') {
      const force = url.searchParams.get('force') === '1';
      return json(res, await usage.getUsageView({ force }));
    }
    // Last stored sample — instant, no network call (shown on load).
    if (path === '/api/usage/latest' && req.method === 'GET') {
      return json(res, usage.getLatestStored());
    }
    // Time series for the chart. range = 5h | day | week | month | all
    if (path === '/api/usage/history' && req.method === 'GET') {
      const range = url.searchParams.get('range') || 'week';
      const spans = { '5h': 5 * 3600e3, day: 24 * 3600e3, week: 7 * 24 * 3600e3, month: 30 * 24 * 3600e3, all: 3650 * 24 * 3600e3 };
      const records = usage.getHistory(spans[range] || spans.week);
      return json(res, { ok: true, range, records });
    }

    // ─── Claude Terminals ───
    // What SSE would push, fetched once at startup so the first paint is right.
    // ─── Outside collaborators ───

    /** What a collaborator is allowed to know about their own access. */
    if (path === '/api/collab/me' && req.method === 'GET') {
      if (!isConfined(principal)) return json(res, { ok: false, error: 'Not a collaborator session' }, 400);
      return json(res, {
        ok: true,
        name: principal.name,
        invitations: principal.invitations || [],
        expiresAt: Number.isFinite(principal.expiresAt) ? principal.expiresAt : 0,
        requests: approvals.pendingForKey(principal.collabKey),
        usage: (principal.invitations || [])[0] ? collaborators.usageOf(principal.invitations[0].id) : null,
      });
    }

    /** Which invitation a request is about, or null if it is not theirs. */
    const invitationFor = (want) => (principal?.invitations || [])
      .find(i => i.project === String(want || '').toLowerCase()
        || i.id === String(want || '')) || null;

    /** Push their branch. The refspec is built from the record, never the body. */
    if (path === '/api/collab/push' && req.method === 'POST') {
      if (!isConfined(principal)) return json(res, { ok: false, error: 'Not a collaborator session' }, 400);
      const body = JSON.parse(await readBody(req));
      const inv = invitationFor(body.project || body.id);
      if (!inv) return json(res, { ok: false, error: 'Unknown project' }, 403);
      const r = await collaborators.pushBranch(inv.id);
      return json(res, r, r.ok ? 200 : 400);
    }

    /** Ask the owner for something the policy refuses to do unilaterally. */
    if (path === '/api/collab/request' && req.method === 'POST') {
      if (!isConfined(principal)) return json(res, { ok: false, error: 'Not a collaborator session' }, 400);
      const body = JSON.parse(await readBody(req));
      const kind = body.kind === 'merge' ? 'merge' : 'note';
      const inv = invitationFor(body.project || body.id);
      if (!inv) return json(res, { ok: false, error: 'Unknown project' }, 403);
      const rec = collaborators.get(inv.id);
      if (!rec) return json(res, { ok: false, error: 'That access has ended' }, 401);

      let detail = String(body.message || '').slice(0, 4000);
      let title = kind === 'merge' ? `Merge ${rec.branch} into the project` : 'A question';
      if (kind === 'merge') {
        // Checked at request time so the collaborator is told about conflicts
        // immediately, rather than after a round trip through someone's
        // evening. Checked AGAIN on approval, because the tree moves.
        const pre = await collaborators.mergePreview(rec.id);
        if (pre.ok && !pre.clean) {
          return json(res, {
            ok: false, conflicts: pre.conflicts,
            error: `This would conflict in ${pre.conflicts.length} file(s). Rebase onto ${pre.target} and resolve them first, then ask again.`,
          }, 409);
        }
        if (pre.ok && !pre.commits) return json(res, { ok: false, error: 'Nothing to merge yet — commit something first.' }, 400);
        if (pre.ok) detail = `${pre.commits} commit(s) into ${pre.target}, no conflicts.\n\n${detail}`;
      }
      const added = approvals.add({
        kind, collabId: rec.id, collabKey: principal.collabKey,
        name: rec.name, project: rec.project, title, detail,
      });
      broadcastApprovals();
      return json(res, { ok: true, request: added });
    }

    /**
     * Withdraw a request.
     *
     * A collaborator blocked on an approval should not have to wait for an
     * answer they have decided they no longer need — taking it back lets them
     * carry on without it, which is usually what they wanted.
     */
    if (path === '/api/collab/cancel' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const rec = approvals.get(String(body.id || ''));
      if (!rec) return json(res, { ok: false, error: 'No such request' }, 404);
      if (isConfined(principal) && rec.collabKey !== principal.collabKey) {
        return json(res, { ok: false, error: 'No such request' }, 404);
      }
      const r = approvals.resolve(rec.id, false, isConfined(principal) ? 'collaborator' : 'owner');
      broadcastApprovals();
      return json(res, r);
    }

    // ─── Managing collaborators (owner only; the gate refuses these already) ───

    if (path === '/api/collaborators' && req.method === 'GET') {
      return json(res, {
        ok: true,
        collaborators: collaborators.list(),
        staleWorktrees: collaborators.staleWorktrees(),
        sandbox: sandboxStatus(),
      });
    }

    if (path === '/api/collaborators' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      switch (body.action) {
        case 'create': {
          // No access is handed out that could not be used safely: without the
          // sandbox a collaborator's shell reaches the whole machine.
          if (!sandboxStatus().ok) {
            return json(res, { ok: false, needsSandbox: true, error: 'Set up the collaborator sandbox first (Info → Outside collaborators).' }, 400);
          }
          // Several projects at once, one invitation record each — so each
          // carries its own worktree, its own branch, and its own expiry.
          const projects = Array.isArray(body.projects) && body.projects.length
            ? body.projects : [body.project].filter(Boolean);
          const r = await collaborators.createMany({
            name: body.name, projects, days: body.days, hours: body.hours,
            telegram: body.telegram, withPasscode: body.withPasscode !== false,
            tokenLimit: body.tokenLimit,
          });
          broadcastState();
          return json(res, r, r.ok ? 200 : 400);
        }
        case 'sandboxStatus': return json(res, { ok: true, sandbox: sandboxStatus({ force: true }) });
        case 'sandboxSetup': {
          const r = await setupSandbox();
          return json(res, r, r.ok ? 200 : 400);
        }
        case 'setLimit': {
          const r = collaborators.update(body.id, { tokenLimit: body.tokenLimit });
          broadcastState();
          return json(res, r);
        }
        case 'removeDomain': {
          const r = collaborators.removeAllowedDomain(body.id, body.host);
          return json(res, r, r.ok ? 200 : 400);
        }
        case 'resetUsage': {
          const r = collaborators.resetUsage(body.id);
          broadcastState();
          return json(res, r);
        }
        case 'grant': {
          if (!sandboxStatus().ok) {
            return json(res, { ok: false, needsSandbox: true, error: 'Set up the collaborator sandbox first (Info → Outside collaborators).' }, 400);
          }
          // Adding a project to someone who already has access. They keep their
          // passcode; the new project gets its own worktree and expiry.
          const r = await collaborators.createMany({
            name: body.name, projects: [body.project], days: body.days, hours: body.hours,
            telegram: body.telegram, withPasscode: true,
          });
          broadcastState();
          return json(res, r, r.ok ? 200 : 400);
        }
        case 'update': return json(res, collaborators.update(body.id, body));
        case 'reissue': return json(res, collaborators.reissuePasscode(body.id));
        case 'revoke': {
          const r = collaborators.update(body.id, { revoked: true });
          // Their REQUESTS stop at once — checkAccess consults the record every
          // time — but a chat they already had open is a running process that no
          // request touches. Close it too.
          closeLapsedCollaboratorChats();
          dropLapsedPush();
          dropLapsedSignIns();
          broadcastState();
          return json(res, r);
        }
        case 'remove': {
          // Close their chats BEFORE the worktree goes: removing a folder out
          // from under a running Claude leaves it working in nothing.
          closeLapsedCollaboratorChats(body.id);
          const r = await collaborators.remove(body.id);
          dropLapsedPush();
          dropLapsedSignIns();
          broadcastState();
          return json(res, r);
        }
        // Sharing a folder that is not a repository yet: say what setting one
        // up would sweep into the first commit BEFORE doing it.
        case 'gitPreview': return json(res, collaborators.gitPreview(body.project));
        case 'initGit': {
          const r = await collaborators.initGit(body.project);
          if (r.ok) broadcastState();
          return json(res, r, r.ok ? 200 : 400);
        }
        case 'mergePreview': return json(res, await collaborators.mergePreview(body.id));
        case 'merge': {
          const r = await collaborators.mergeBranch(body.id);
          return json(res, r, r.ok ? 200 : 409);
        }
        default: return json(res, { ok: false, error: 'Unknown action' }, 400);
      }
    }

    // ─── The approvals inbox ───

    if (path === '/api/approvals' && req.method === 'GET') {
      return json(res, { ok: true, ...approvalsSnapshot() });
    }

    if (path === '/api/approvals' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      // Dismiss one item or many (Clear all). Nothing may be left waiting on an
      // answer that can no longer be given, so what lives only in the inbox is
      // declined; a chat card is just hidden here and stays answerable in chat.
      if (body.action === 'dismiss') {
        const list = Array.isArray(body.items) ? body.items.slice(0, 500) : [];
        let done = 0;
        for (const it of list) {
          const id = String((it && it.id) || '');
          if (!id) continue;
          const src = String((it && it.source) || '');
          if (src === 'chat') { dismissedChatCards.add(id); done++; continue; }
          if (src === 'kid') { if (kidAsks.answer(id, 'no')) done++; continue; }
          if (src === 'cru') { if (cruAsks.answer(id, 'no')) done++; continue; }
          // Dismissing a homepool request refuses it (nothing else could answer it from here).
          if (src === 'homepool') { try { homepool.store.decideRequest(id, { approve: false, by: 'approvals' }); done++; } catch { /* already decided */ } continue; }
          if (src === 'secret') {
            const entry = pendingSecretRequests.get(id);
            if (entry) { entry.reject('The owner dismissed this secret access request.'); done++; }
            continue;
          }
          const r = approvals.resolve(id, false, 'owner', 'Dismissed');
          if (r.ok) done++;
        }
        broadcastApprovals();
        return json(res, { ok: true, dismissed: done });
      }
      // A chat's homepool request: approved as asked, or refused.
      if (body.source === 'homepool') {
        try {
          const d = homepool.store.decideRequest(String(body.id || ''), { approve: !!body.approve, by: 'approvals' });
          if (d.key) homepool.engine.keyChanged(d.key.id);
          return json(res, { ok: true, request: d.request });
        } catch (err) { return json(res, { ok: false, error: err.message }, 409); }
      }
      // A website request approved beyond "once": remember the host BEFORE
      // answering, so a retry in the same turn already goes straight through.
      {
        const pre = approvals.get(String(body.id || ''));
        // A service that can no longer be registered (its name is invalid, or
        // one by that name appeared meanwhile) is refused BEFORE the approval is
        // recorded, and stays pending so it can be declined — it used to be
        // marked approved and then fail with nobody told.
        if (body.approve && pre && pre.status === 'pending' && pre.kind === 'service' && pre.payload) {
          const chk = checkRegistration(pre.payload);
          if (!chk.ok) return json(res, { ok: false, error: `Cannot register this service: ${chk.error}. Decline it and ask them to request it again.` }, 409);
        }
        // The scope rides on the record to the resolver, which answers the CLI.
        if (pre && pre.status === 'pending') pre.scope = body.approve ? String(body.scope || 'once') : 'once';
        const host = pre && pre.status === 'pending' && pre.payload && pre.payload.host;
        if (body.approve && host && (body.scope === 'session' || body.scope === 'always')) {
          if (claudeUi && pre.sessionId) claudeUi.allowHostForSession(pre.sessionId, host);
          if (body.scope === 'always' && pre.collabId) collaborators.addAllowedDomain(pre.collabId, host);
        }
      }
      const r = approvals.resolve(String(body.id || ''), !!body.approve, 'owner', body.note);
      if (r.ok) pushAnswerToCollaborator(r.request, !!body.approve);
      // A merge is approved here and performed here: approving it and then
      // having to go and do it would be two steps for one decision.
      if (r.ok && body.approve && r.request.kind === 'service' && r.request.payload) {
        const p = r.request.payload;
        const reg = registerService({
          alias: p.alias, name: p.name, command: p.command, cwd: p.cwd, stopCommand: p.stopCommand || '',
          tunnelPort: servicePort(p.tunnelPort),
          // The port is known; publishing it stays a request of its own.
          tunnelEnabled: false,
          // Recorded so the collaborator can later change or delete THIS one.
          createdBy: r.request.collabKey || '',
        });
        // Tell their chat: its Claude is waiting on this answer.
        postToCollaboratorChat(r.request, reg.ok
          ? `(from Crundi) The owner approved the service "${p.name}". It is registered as ${reg.key} but not started yet: start it with start_service.`
          : `(from Crundi) The owner approved the service "${p.name}", but it could not be registered: ${reg.error}`);
        broadcastApprovals();
        broadcastState();
        return json(res, { ...r, service: reg }, reg.ok ? 200 : 409);
      }
      // A decline reaches their chat too, whatever was asked for.
      if (r.ok && !body.approve && ['service', 'forward', 'tunnel', 'merge'].includes(r.request.kind)) {
        postToCollaboratorChat(r.request, `(from Crundi) The owner declined: ${r.request.title}`);
      }
      // A command the owner asked for in a collaborator's chat. Approving runs
      // it outside the sandbox and posts the output back into that chat.
      if (r.ok && r.request.kind === 'command' && r.request.payload) {
        const p = r.request.payload;
        if (!body.approve) {
          postToCollaboratorChat(r.request, `(from Crundi) The owner declined to run:\n$ ${p.command}`);
          broadcastApprovals();
          return json(res, r);
        }
        console.log(`[crundi] Owner approved a command for ${r.request.project || 'a collaborator chat'}: ${p.command}`);
        runOwnerCommand(p).then((out) => {
          const status = out.timedOut ? 'stopped after 10 minutes' : `exit code ${out.code}`;
          const text = `(from Crundi) The owner ran this command (${status}):\n$ ${p.command}\n(in ${p.cwd})\n\n`
            + (String(out.output || '').trim() || '(no output)')
            + (out.truncated ? '\n\n(output truncated)' : '');
          postToCollaboratorChat(r.request, text);
        });
        broadcastApprovals();
        return json(res, { ...r, running: true });
      }
      // A collaborator's public forward or tunnel for their own service.
      if (r.ok && body.approve && r.request.kind === 'forward' && r.request.payload) {
        const p = r.request.payload;
        // A replacement takes the old one's place now; until this yes, that one stood. Whose name it is, is asked again.
        const f = p.replace && !mayReplaceForward({ collabKey: r.request.collabKey, projects: [p.project] }, p)
          ? { ok: false, error: forwards.inUse(p.name) }
          : forwards.add({ name: p.name, port: p.port, mode: p.mode, isPublic: true, description: p.description, project: p.project, replace: !!p.replace });
        if (f.ok) forwardHealth.delete(f.forward.host);
        postToCollaboratorChat(r.request, f.ok
          ? `(from Crundi) The owner approved publishing port ${p.port}: it is now public at ${f.forward && f.forward.url}`
          : `(from Crundi) The owner approved publishing port ${p.port}, but it could not be created: ${f.error}`);
        broadcastApprovals();
        broadcastState();
        return json(res, { ...r, forward: f }, f.ok ? 200 : 409);
      }
      if (r.ok && body.approve && r.request.kind === 'tunnel' && r.request.payload) {
        const p = r.request.payload;
        const treg = getRegistered(p.key);
        let tunnelResult;
        if (!treg) tunnelResult = { ok: false, error: 'That service no longer exists' };
        else {
          const upd = updateRegistered(p.key, { tunnelPort: p.port, tunnelEnabled: true });
          if (!upd.ok) tunnelResult = upd;
          else {
            const isRunning = getAllServiceStatus().some(s => s.key === p.key && s.status === 'running');
            stopTunnel(p.key);
            if (isRunning) startTunnel(p.key, p.port);
            tunnelResult = { ok: true, enabled: true, port: p.port, running: isRunning };
          }
        }
        postToCollaboratorChat(r.request, tunnelResult.ok
          ? `(from Crundi) The owner approved a public tunnel for ${p.key} on port ${p.port}. ${tunnelResult.running ? 'It is starting; the address shows in the Services tab shortly.' : 'It starts when the service runs.'}`
          : `(from Crundi) The owner approved a public tunnel for ${p.key}, but it could not be turned on: ${tunnelResult.error}`);
        broadcastApprovals();
        setTimeout(broadcastState, 500);
        return json(res, { ...r, tunnel: tunnelResult }, tunnelResult.ok ? 200 : 409);
      }
      if (r.ok && body.approve && r.request.kind === 'merge') {
        const m = await collaborators.mergeBranch(r.request.collabId);
        postToCollaboratorChat(r.request, m.ok
          ? `(from Crundi) The owner merged ${m.merged || 'the branch'} into ${m.into || 'the project'}.`
          : `(from Crundi) The owner approved the merge, but it failed: ${m.error || 'unknown error'}`);
        broadcastApprovals();
        return json(res, { ...r, merge: m }, m.ok ? 200 : 409);
      }
      broadcastApprovals();
      return json(res, r, r.ok ? 200 : 400);
    }

    if (path === '/api/state' && req.method === 'GET') {
      return json(res, filterStateFor(principal, buildState()));
    }

    if (path === '/api/terminals' && req.method === 'GET') {
      return json(res, { terminals: (claudeTerminals ? claudeTerminals.list() : []).map(withWorktree) });
    }

    // Create a new terminal for a project (multiple per project allowed).
    if (path === '/api/terminals/create' && req.method === 'POST') {
      if (!claudeTerminals) return json(res, { ok: false, error: 'Terminal manager not available' });
      const body = JSON.parse(await readBody(req));
      if (!body.project) return json(res, { ok: false, error: 'project is required' }, 400);
      // Only a parked pane coming back picks its own id and slot (panes.js).
      delete body.id; delete body.order;
      // On a PC: the owner's only (as a chat there).
      if (body.where && body.where !== 'server' && isConfined(principal)) return json(res, { ok: false, error: 'Terminals on a PC are the owner\'s only.' }, 403);
      const result = await claudeTerminals.create(body.project, body);
      // A terminal continues the same conversation somewhere we can't observe,
      // so the transcript we stored for UI replay is about to become a stale
      // prefix. Drop it — a later UI message rewrites it. Shell-only terminals
      // don't run Claude, so they leave it alone.
      // (Not one on a PC: its conversation is the PC's, not this server's.)
      if (result?.ok && !body.shell && !(body.where && body.where !== 'server') && claudeUi?.clearHistory) claudeUi.clearHistory(body.project);
      broadcastState();
      // In a worktree: project the project's, worktree beside it, as the lists have it (server review F12).
      return json(res, result?.ok ? withWorktree(result) : result);
    }

    // Reorder a project's terminals: body { project, order: [id, …] }.
    if (path === '/api/terminals/reorder' && req.method === 'POST') {
      if (!claudeTerminals) return json(res, { ok: false, error: 'Terminal manager not available' });
      const body = JSON.parse(await readBody(req));
      const result = claudeTerminals.setOrder(body.project, body.order);
      broadcastState();
      return json(res, result);
    }

    // Per-terminal actions keyed by terminal id.
    // ─── Parked panes ───
    // resume: start it again in place. discard: close a parked pane for good.
    // park: park a live one now. preview: what it shows behind Resume.
    // The owner's alone — a collaborator's chats are never parked.
    // One parked pane's row, as the state broadcast carries it (capability 'parked-gauge'): the compact
    // chat page asks it when its chat is not running (docs/build/redesign-4.md, D8).
    const paneGet = path.match(/^\/api\/panes\/([0-9a-f]{16})$/);
    if (paneGet && req.method === 'GET') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available' }, 403);
      const row0 = panes.has(paneGet[1]) ? panes.listParked().find((p) => p.id === paneGet[1]) : null;
      const row = withWorktree(row0);
      if (!row) return json(res, { ok: false, error: 'This pane is not parked' }, 404);
      const i = chatIconStore(config.dataDir).get(row.id);
      // The project's display name, as /api/ui-sessions gives it (capability 'chat-project-name'): the compact page
      // names the project the same way parked and live (F58).
      let projectName = '';
      try { const p = getProjectUnscoped(String(row.project || '').toLowerCase()); projectName = p ? String(p.name || '') : ''; } catch { projectName = ''; }
      return json(res, { ok: true, pane: { ...row, ...(i ? { icon: i } : {}), ...(projectName ? { projectName } : {}) } });
    }
    const paneMatch = path.match(/^\/api\/panes\/([0-9a-f]{16})\/(resume|discard|park|preview)$/);
    if (paneMatch) {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available' }, 403);
      const pid = paneMatch[1], act = paneMatch[2];
      if (act === 'preview' && req.method === 'GET') return json(res, panes.preview(pid));
      if (req.method !== 'POST') return json(res, { ok: false, error: 'Method not allowed' }, 405);
      if (act === 'resume') {
        let how = {};
        try { how = JSON.parse(await readBody(req) || '{}') || {}; } catch { how = {}; }
        const r = await panes.resume(pid, { mode: how.mode });
        broadcastState();
        return json(res, r);
      }
      if (act === 'park') { const r = panes.park(pid, 'manual'); broadcastState(); return json(res, r); }
      if (act === 'discard') {
        // Closed for good: its scheduled messages have nowhere to go.
        try { chatSchedule.discardFor(pid, panes.conversationOf(pid)); } catch { /* best effort */ }
        panes.forget(pid); broadcastState(); return json(res, { ok: true });
      }
    }

    const termMatch = path.match(/^\/api\/terminals\/([^/]+)\/(close|resize|rename|auto-title|icon)$/);
    if (termMatch && req.method === 'POST') {
      const termId = decodeURIComponent(termMatch[1]);
      const action = termMatch[2];
      if (!claudeTerminals) return json(res, { ok: false, error: 'Terminal manager not available' });

      if (action === 'close') {
        const result = claudeTerminals.close(termId);
        panes.forget(termId);   // closed on purpose: nothing to bring back
        broadcastState();
        return json(res, result);
      }
      if (action === 'resize') {
        const body = JSON.parse(await readBody(req));
        const result = claudeTerminals.resize(termId, body.cols, body.rows);
        return json(res, result);
      }
      // A rename from a client is the person's: the title is theirs from
      // then on (no automatic path replaces it), and it has no long form.
      if (action === 'rename') {
        const body = JSON.parse(await readBody(req));
        const result = claudeTerminals.rename(termId, body.title);
        broadcastState();
        return json(res, result);
      }
      // "Let Claude name it" (capability 'title-by'): the person gives the
      // title back. Answers { ok, when: 'now' | 'next-turn', title }.
      // The terminal's icon (capability 'chat-icons'): { name, color }, name '' clears it.
      if (action === 'icon') {
        if (isConfined(principal)) return json(res, { ok: false, error: 'Only the owner can change this' }, 403);
        let body = {};
        try { body = JSON.parse(await readBody(req) || '{}'); } catch { return json(res, { ok: false, error: 'Bad JSON' }, 400); }
        const { status, ...out } = claudeTerminals.setIcon(termId, body) || {};
        if (out.ok) broadcastState();
        return json(res, out, status || 200);
      }
      if (action === 'auto-title') {
        // The owner's to give back: automatic titles are not made for a collaborator.
        if (isConfined(principal)) return json(res, { ok: false, error: 'Only the owner can give a title back to Claude. Rename it instead.' }, 403);
        const result = claudeTerminals.letClaudeName(termId);
        broadcastState();
        retitleLiveCards();
        return json(res, result);
      }
    }

    // ─── Claude UI (chat) sessions ───
    // The chat counterpart to /api/terminals. Same {project,title,order} shape,
    // but the conversation itself streams over the WebSocket rather than bytes.
    // ─── What new chats start with (capability 'chat-defaults') ───
    if (path === '/api/chat-defaults' && (req.method === 'GET' || req.method === 'POST')) {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Only the owner can change this' }, 403);
      const store = chatDefaults(config.dataDir);
      if (req.method === 'GET') return json(res, { ok: true, ...store.get() });
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { return json(res, { ok: false, error: 'Bad JSON' }, 400); }
      const result = store.set(body);
      if (!result.ok) return json(res, result, 400);
      broadcastOwnerSSE('chat-defaults', store.get());
      return json(res, result);
    }
    // Claude Code's own auto-compact window per model (capability 'claude-autocompact-settings',
    // docs/build/redesign-4.md 2.5 and O6): what Settings › Chats shows and sets. Owner only: it is
    // his Claude Code settings file.
    if (path === '/api/claude-autocompact' && (req.method === 'GET' || req.method === 'POST')) {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Only the owner can set this' }, 403);
      if (req.method === 'POST') {
        let body = {};
        try { body = JSON.parse(await readBody(req) || '{}'); } catch { return json(res, { ok: false, error: 'Bad JSON' }, 400); }
        if (envWindow() !== null) return json(res, { ok: false, error: 'Set on the server by ' + ENV_WINDOW }, 409);
        const full = modelStore(config.dataDir).fullOf(String(body.model || ''));
        const now = claudeAutocompactAnswer();
        // An invalid settings file is refused before anything else (2.5): it is never overwritten.
        if (now.invalid) return json(res, { ok: false, invalid: true, error: now.error }, 409);
        const known = now.models || [];
        if (!known.some((m) => m.full === full)) return json(res, { ok: false, error: 'Unknown model' }, 400);
        const v = body.value === 'auto' ? 'auto' : normalAutocompact(body.value);
        if (v === '' || v === null) return json(res, { ok: false, error: 'The window is auto, or 100000 to 1000000 tokens' }, 400);
        const w = writeAutocompact(full, v);
        if (!w.ok) return json(res, { ok: false, error: w.error }, w.status || 500);
        const answer = claudeAutocompactAnswer();
        broadcastOwnerSSE('claude-autocompact', answer);
        // A parked card's auto-compact tick follows the saved window.
        broadcastState();
        return json(res, answer);
      }
      const answer = claudeAutocompactAnswer();
      return json(res, answer, answer.ok ? 200 : 409);
    }
    // The models a chat can switch to (capability 'chat-models').
    if (path === '/api/chat-models' && req.method === 'GET') {
      const l = claudeUi && claudeUi.modelsList ? claudeUi.modelsList() : modelStore(config.dataDir).list();
      return json(res, { ok: true, models: l.models, source: l.source });
    }

    if (path === '/api/ui-sessions' && req.method === 'GET') {
      // `mark` is the chat's tile (project-mark.js): the project's colour,
      // the chat's initials. Worked out here so every client draws the same
      // one without carrying the recipe.
      // projectName (capability 'chat-project-name'): the project's display name, so a client that shows one chat
      // (the compact page) draws the project as the workbench does, its name and its letters. Looked up once per
      // project per request.
      const names = new Map();
      const nameOf = (alias) => {
        const k = String(alias || '').toLowerCase();
        if (!names.has(k)) { let n = ''; try { const p = getProject(k); n = p ? String(p.name || '') : ''; } catch { n = ''; } names.set(k, n); }
        return names.get(k);
      };
      // A worktree's chat: its project's name and colour (markOf), and `worktree` (next-4.md B).
      return json(res, { sessions: (claudeUi ? claudeUi.list() : []).map((s0) => {
        const s = withWorktree(s0);
        const projectName = nameOf(s.project);
        return projectName ? { ...s, mark: markOf(s.project, s.title), projectName } : { ...s, mark: markOf(s.project, s.title) };
      }) });
    }

    // ─── Deferred chat messages ───
    if (path === '/api/chat-schedule' && req.method === 'GET') {
      const alias = String(url.searchParams.get('project') || '').toLowerCase();
      if (!alias) return json(res, { ok: false, error: 'A project is required' }, 400);
      return json(res, {
        ok: true,
        items: chatSchedule.list(alias, String(url.searchParams.get('chat') || '')),
        recent: chatSchedule.recent(alias, 10, String(url.searchParams.get('chat') || '')),
        // The limit-reset trigger is only offered alongside the limit warmer,
        // which is what reliably notices a rollover and opens the next window.
        limitWarmup: !!(limitWarmer.status && limitWarmer.status().enabled),
      });
    }

    if (path === '/api/chat-schedule' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      if (!body) return json(res, { ok: false, error: 'Bad request body' }, 400);
      const alias = String(body.project || '').toLowerCase();
      if (!getProject(alias)) return json(res, { ok: false, error: 'Unknown project' }, 400);
      // Enforced here as well as in the UI: a greyed-out button is a hint, not
      // a guarantee, and this endpoint is reachable without one.
      const wantsReset = body.trigger && body.trigger.type === 'limit-reset';
      if (wantsReset && !(limitWarmer.status && limitWarmer.status().enabled)) {
        return json(res, { ok: false, error: 'Turn on the limit warmer in Settings to schedule a message for the limit reset.' }, 400);
      }
      const r = chatSchedule.add({ project: alias, text: body.text, trigger: body.trigger, chatId: typeof body.chat === 'string' ? body.chat : '' });
      return json(res, r, r.ok ? 200 : 400);
    }

    const schedDel = path.match(/^\/api\/chat-schedule\/([a-f0-9]+)$/i);
    if (schedDel && req.method === 'DELETE') {
      const r = chatSchedule.remove(schedDel[1]);
      return json(res, r, r.ok ? 200 : 404);
    }

    // Prior Claude Code conversations for a project, newest first, so the UI can
    // offer a "resume" picker. These are on-disk transcripts, not live sessions.
    if (path === '/api/ui-sessions/resumable' && req.method === 'GET') {
      const alias = String(url.searchParams.get('project') || '').toLowerCase();
      const project = alias ? getProject(alias) : null;
      if (!project) return json(res, { ok: false, error: 'Unknown project' }, 400);
      // Mark the ones a live chat or terminal is already attached to. Resuming
      // one of those is allowed — it forks rather than fights — but the picker
      // should say so before the user picks it, not after.
      const claimed = claimedSessionIds();
      // Each row with the icon of the chat or terminal that last had it (capability 'chat-icons').
      const titleRecs = chatTitleStore();
      const iconStore = chatIconStore(config.dataDir);
      const iconOfRow = (uuid) => { try { const e = titleRecs.session(uuid); const i = e && e.chat ? iconStore.get(e.chat) : null; return i ? { icon: i } : {}; } catch { return {}; } };
      const sessions = listResumable(project.path).map(x => ({ ...x, inUse: claimed.has(x.id), ...iconOfRow(x.id) }));
      return json(res, { ok: true, sessions });
    }

    // What would auto-continue pick up, and is loading it expensive? Answered
    // BEFORE spawning, because a stream-json resume always loads the whole
    // transcript and the CLI never offers its interactive "resume from summary"
    // choice over this protocol.
    if (path === '/api/ui-sessions/preflight' && req.method === 'GET') {
      const alias = String(url.searchParams.get('project') || '').toLowerCase();
      const project = alias ? getProject(alias) : null;
      if (!project) return json(res, { ok: false, error: 'Unknown project' }, 400);
      const latest = latestTranscript(project.path);
      return json(res, {
        ok: true,
        latest,
        heavy: isHeavyResume(latest),
        thresholds: { tokens: HEAVY_TOKENS, ageHours: HEAVY_AGE_HOURS },
      });
    }

    if (path === '/api/ui-sessions/create' && req.method === 'POST') {
      if (!claudeUi) return json(res, { ok: false, error: 'Chat manager not available' });
      let body = JSON.parse(await readBody(req));
      if (!body.project) return json(res, { ok: false, error: 'project is required' }, 400);
      delete body.id; delete body.order;   // see /api/terminals/create
      // Everything a collaborator could otherwise choose here is decided for
      // them: which project, which folder, and the restricted launch. A create
      // body is user input, and this one reaches a process spawn.
      if (isConfined(principal)) {
        const want = String(body.project).toLowerCase();
        const inv = (principal.invitations || []).find(i => i.project === want);
        if (!inv) return json(res, { ok: false, error: 'Unknown project' }, 403);
        const lim = collaborators.usageOf(inv.id);
        if (lim && lim.over) {
          return json(res, { ok: false, error: 'Your token limit has been reached. Ask the owner to raise it.' }, 403);
        }
        if (body.where && body.where !== 'server') return json(res, { ok: false, error: 'Chats on a PC are the owner\'s only.' }, 403);
        // What they may choose, named one by one: anything else a chat can be started with (a factory's employee,
        // a background job, a prompt, tools, folders, a permission mode) is the owner's, and so is the next such option.
        body = collaboratorChatOptions(body);
        body.cwd = inv.root;
        body.skipPermissions = false;
        // The launcher names a skip-permissions chat "Chat (skip perms)". The
        // flag is refused above, so the name would be a lie on the tab.
        if (!body.title || /skip perms/i.test(String(body.title))) body.title = 'Chat';
        body.collaborator = {
          id: inv.id,
          key: principal.collabKey,
          name: principal.name,
          project: want,
          root: inv.root,
          branch: inv.branch,
          apiKey: (collaborators.get(inv.id) && collaborators.apiKeyOf(inv.id)) || '',
          // Sandbox layout: their own package cache, and the roots holding
          // everyone else's worktrees and caches, which their shell may not read.
          cacheDir: collaborators.cacheDirOf(inv.id),
          worktreesRoot: collaborators.worktreesRoot(),
          cacheRoot: collaborators.cacheRoot(),
          // Websites the owner allowed "always" for this person.
          allowedDomains: collaborators.allowedDomainsOf(inv.id),
        };
      }
      const result = await claudeUi.create(body.project, body);
      lookForIcon(body.project);
      broadcastState();
      return json(res, result?.ok ? withWorktree(result) : result);
    }

    if (path === '/api/ui-sessions/reorder' && req.method === 'POST') {
      if (!claudeUi) return json(res, { ok: false, error: 'Chat manager not available' });
      const body = JSON.parse(await readBody(req));
      const result = claudeUi.setOrder(body.project, body.order);
      broadcastState();
      return json(res, result);
    }

    const uiMatch = path.match(/^\/api\/ui-sessions\/([^/]+)\/(send|cancel-queued|respond|answer-closed|interrupt|close|rename|permission-mode|model|effort|ultracode|autocompact|icon|history|dismiss-agents|dismiss-suggestion|dismiss-recap|aside|auto-title)$/);
    if (uiMatch) {
      const sid = decodeURIComponent(uiMatch[1]);
      const action = uiMatch[2];
      if (!claudeUi) return json(res, { ok: false, error: 'Chat manager not available' });

      // A session id names a conversation, not a permission. Without this a
      // collaborator could read or drive somebody else's chat simply by
      // holding its id — including its whole transcript, via `history`.
      if (isConfined(principal) && !ownChatOf(principal, sid)) return json(res, { ok: false, error: 'No such session' }, 404);
      // A message or an answer to a chat from a PC client: the owner is using that PC (the kid screen's "used last", F21).
      if (req.method === 'POST' && (action === 'send' || action === 'respond' || action === 'aside')) kidUsedBy(req);

      if (action === 'history' && req.method === 'GET') {
        // A worktree's chat: project the parent's, worktree beside it, as in every other list (server review F34).
        const h = withWorktree(claudeUi.history(sid));
        return h ? json(res, { ok: true, session: h }) : json(res, { ok: false, error: 'No such session' }, 404);
      }
      if (req.method !== 'POST') return json(res, { ok: false, error: 'Method not allowed' }, 405);

      if (action === 'interrupt') return json(res, claudeUi.interrupt(sid));
      if (action === 'close') {
        // A factory's chats live as long as its run: closing the Director (or an
        // employee) would end the run's work behind its back. Stop it first.
        const guard = factoryRunner && factoryRunner.guardsChat(sid);
        if (guard) return json(res, { ok: false, factoryGuard: true, runId: guard.id, error: `This chat belongs to the factory "${guard.factoryName}", which is still ${guard.status}. Stop the factory first.` }, 409);
        // Closed on purpose (a park closes too, but keeps them): its
        // scheduled messages go with it.
        const conv = (claudeUi.meta(sid) || {}).sessionId || panes.conversationOf(sid);
        const result = claudeUi.close(sid);
        if (result && result.ok !== false) { try { chatSchedule.discardFor(sid, conv); } catch { /* best effort */ } }
        panes.forget(sid);
        broadcastState();
        return json(res, result);
      }

      const body = JSON.parse(await readBody(req) || '{}');
      // Dismissing an agent bubble belongs to the conversation, not to the
      // browser that dismissed it — see claude-ui.dismissAgents.
      if (action === 'dismiss-suggestion') return json(res, claudeUi.dismissSuggestion(sid));
      // Capability 'chat-recap': the recap goes when the person closes it.
      if (action === 'dismiss-recap') return json(res, claudeUi.dismissRecap(sid));
      // Capability 'chat-aside': a question answered from the conversation
      // so far, without adding to it (Claude Code's side question).
      if (action === 'aside') return json(res, await claudeUi.askAside(sid, body.question));
      if (action === 'dismiss-agents') {
        return json(res, claudeUi.dismissAgents(sid, body.all ? 'all' : (body.toolUseIds || [])));
      }
      // Who sent it matters in a collaborator's chat: while the OWNER's message
      // is the latest, their permission prompts are approved without asking.
      if (action === 'send') {
        const sent = claudeUi.sendMessage(sid, body.text, { by: isConfined(principal) ? 'collaborator' : 'owner' });
        // A new chat is named from its first request, in the background.
        // Owner chats only: a collaborator's tokens are metered and theirs.
        if (sent && sent.ok && !sent.command && !isConfined(principal)) autoTitler.maybe(sid, body.text);
        return json(res, sent);
      }
      // Recall a message that was handed over but not yet read. The CLI answers
      // with cancelled true/false, and that distinction is the whole point:
      // "recalled" and "too late, Claude already has it" must not look alike.
      if (action === 'cancel-queued') return json(res, await claudeUi.cancelMessage(sid, body.uuid));
      if (action === 'respond') {
        // A collaborator answers Claude's questions. What Claude asks leave for in their chat is the owner's to allow
        // (it was sent to him, see onEscalation): they can take it back, never grant it to themselves.
        if (isConfined(principal) && body.behavior !== 'deny') {
          const ask = (ownChatOf(principal, sid)?.pending || []).find(p => p.requestId === body.requestId);
          if (ask && ask.kind !== 'question') return json(res, { ok: false, error: 'Only the owner can allow this. It was sent to them.' }, 403);
        }
        return json(res, claudeUi.respond(sid, body));
      }
      // Answering a question the CLI can no longer be told about directly.
      if (action === 'answer-closed') return json(res, claudeUi.answerClosed(sid, body));
      // A rename from a client is the person's (see /api/terminals/<id>/rename).
      if (action === 'rename') {
        const result = claudeUi.rename(sid, body.title);
        broadcastState();
        retitleLiveCards();
        return json(res, result);
      }
      // "Let Claude name it" (capability 'title-by'): the hold is cleared and
      // Claude names the chat, at once when it can ({ when: 'now', title }),
      // else when its next turn ends ({ when: 'next-turn' }).
      if (action === 'auto-title') {
        // Refused for a collaborator (and, in claude-ui, for any collaborator's
        // chat): the namer and the title watcher never run for those, so
        // "Claude will name it at its next turn" would not be true.
        if (isConfined(principal)) return json(res, { ok: false, error: 'Only the owner can give a title back to Claude. Rename it instead.' }, 403);
        const result = await claudeUi.letClaudeName(sid);
        broadcastState();
        retitleLiveCards();
        return json(res, result);
      }
      if (action === 'permission-mode') {
        // Who asks: only the owner can put a collaborator's chat in Bypass checks (O7).
        const result = claudeUi.setPermissionMode(sid, body.mode, { by: isConfined(principal) ? 'collaborator' : 'owner' });
        broadcastState();
        const { status, ...out } = result || {};
        return json(res, out, status || 200);
      }
      if (action === 'model') {
        const result = claudeUi.setModel(sid, body.model);
        broadcastState();
        return json(res, result);
      }
      // The chat's icon (capability 'chat-icons'): the owner's, or a
      // collaborator's on their own chat only (checked above for every action).
      if (action === 'icon') {
        const { status, ...out } = claudeUi.setIcon(sid, body) || {};
        if (out.ok) { broadcastState(); retitleLiveCards(); }
        return json(res, out, status || 200);
      }
      // Capabilities 'chat-effort', 'chat-ultracode', 'chat-autocompact', 'chat-autocompact-live'.
      if (action === 'effort' || action === 'ultracode' || action === 'autocompact') {
        // The auto-compact window is the owner's Claude Code setting (it is saved in his
        // settings.json, docs/build/redesign-4.md 2.4): never a collaborator's to change.
        if (action === 'autocompact' && isConfined(principal)) return json(res, { ok: false, error: 'Only the owner can change this' }, 403);
        const result = action === 'effort' ? await claudeUi.setEffort(sid, body.effort)
          : action === 'ultracode' ? await claudeUi.setUltracode(sid, !!body.on)
            : await claudeUi.setAutocompact(sid, body.window === undefined ? body.autocompact : body.window, { live: body.live === true });
        if (action === 'autocompact' && result && result.ok) { try { panes.snapshot(); } catch { /* the pane record follows at its next snapshot */ } }
        const { status, ...out } = result || {};
        return json(res, out, status || 200);
      }
    }

    // ─── Services ───
    if (path === '/api/services' && req.method === 'GET') {
      const all = getAllServiceStatus().map(s => ({
        key: s.key, name: s.name, alias: s.alias, command: s.command,
        projectPath: s.projectPath, status: s.status, pid: s.pid,
        memory: s.memoryBytes,
        cpuPct: s.cpuPct,
        containers: s.containers || null,
        uptime: s.startedAt ? formatUptime(Date.now() - new Date(s.startedAt).getTime()) : null,
        tunnelPort: s.tunnelPort || 0,
        tunnelEnabled: !!s.tunnelEnabled,
        tunnelStatus: s.tunnel?.status || null,
        tunnelUrl: s.tunnel?.url || null,
      })).map(serviceWithWorktree);
      // Who registered each one. Collaborators get only "is it mine" — never
      // anyone's identity; the owner gets whether a collaborator created it, and their name.
      const createdByOf = (k) => { try { return (getRegistered(k) || {}).createdBy || ''; } catch { return ''; } };
      // Every project's services, commands included, went to every caller.
      if (isConfined(principal)) {
        return json(res, {
          services: all
            .filter(x => !x.worktree && principal.projects.includes(String(x.alias || '').toLowerCase()))
            .map(x => ({ ...x, mine: !!createdByOf(x.key) && createdByOf(x.key) === principal.collabKey })),
        });
      }
      return json(res, { services: all.map(x => { const by = createdByOf(x.key); return { ...x, byCollaborator: !!by, createdByName: collaborators.nameOfIdentity(by) }; }) });
    }

    // Machine + per-service usage, polled by whichever tab is open. Kept apart
    // from /api/services so a 2s poll carries only numbers, not the tunnel and
    // forward config that never changes between ticks.
    if (path === '/api/stats' && req.method === 'GET') {
      // A collaborator gets the numbers for their own projects' services and
      // nothing about the machine. Refusing them outright made their Services
      // tab blank every card's stats strip on each poll — the flicker.
      const confinedStats = isConfined(principal);
      const system = confinedStats ? null : await getSystemStats();
      const svc = {};
      for (const s of getAllServiceStatus()) {
        if (s.status !== 'running') continue;
        if (confinedStats && !principal.projects.includes(String(s.alias || '').toLowerCase())) continue;
        const h = getServiceHistory(s.key);
        svc[s.key] = {
          status: s.status,
          pid: s.pid,
          cpuPct: s.cpuPct,
          memory: s.memoryBytes,
          // Compose services report the containers the numbers came from, so
          // the card can say what it measured instead of showing a pid that
          // owns none of it.
          containers: s.containers || null,
          cpuHistory: h.cpu,
          memHistory: h.mem,
        };
      }
      return json(res, { system, services: svc });
    }

    // Claude Code's own version. It cannot self-update when it is installed as
    // root and Crundi runs unprivileged, which is how it silently falls behind.
    if (path === '/api/claude-update/status' && req.method === 'GET') {
      const force = url.searchParams.get('force') === '1';
      return json(res, { ok: true, claude: await claudeUpdate.status({ force }) });
    }
    if (path === '/api/claude-update/apply' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const result = await claudeUpdate.apply({
        version: String(body.version || ''),
        // Going past the tested version is a separate decision, so it takes a
        // separate flag that only the confirm step sets.
        allowBeyondTested: body.allowBeyondTested === true,
      });
      return json(res, result, result.ok || result.needsConfirm ? 200 : 400);
    }

    // ─── Docker tab ───
    // Owner-only (access-policy refuses /api/docker for collaborators). Every
    // target the client names is resolved against the engine's live listing
    // inside docker.js before anything acts on it, so what arrives here is
    // only ever a lookup key.
    if (path.startsWith('/api/docker/')) {
      const sendResult = (r) => json(res, r, r.ok ? 200 : (r.status === 404 ? 404 : 400));
      const body = req.method === 'POST' ? JSON.parse((await readBody(req)) || '{}') : {};
      const q = (k) => url.searchParams.get(k) || '';
      switch (req.method + ' ' + path) {
        case 'GET /api/docker/status': return json(res, await dockerMod.status({ force: q('force') === '1' }));
        case 'GET /api/docker/containers': return sendResult(await dockerMod.listContainers({ stats: q('stats') === '1' }));
        case 'GET /api/docker/containers/detail': return sendResult(await dockerMod.containerDetail(q('id')));
        case 'GET /api/docker/containers/logs': return sendResult(await dockerMod.containerLogs(q('id'), q('tail') || 500));
        case 'GET /api/docker/containers/stats': return sendResult(await dockerMod.containerStats(q('id')));
        case 'POST /api/docker/containers/action': return sendResult(await dockerMod.containerAction(String(body.id || ''), String(body.action || '')));
        case 'POST /api/docker/containers/rename': return sendResult(await dockerMod.renameContainer(String(body.id || ''), body.name));
        case 'POST /api/docker/containers/remove': return sendResult(await dockerMod.removeContainer(String(body.id || ''), { force: body.force === true, volumes: body.volumes === true }));
        case 'GET /api/docker/stacks': return sendResult(await dockerMod.listStacks());
        case 'POST /api/docker/stacks/action': return sendResult(await dockerMod.stackAction(String(body.name || ''), String(body.action || '')));
        case 'GET /api/docker/images': return sendResult(await dockerMod.listImages());
        case 'POST /api/docker/images/remove': return sendResult(await dockerMod.removeImage(String(body.id || ''), { force: body.force === true }));
        case 'POST /api/docker/images/pull': return sendResult(dockerMod.pullImage(body.reference));
        case 'GET /api/docker/volumes': return sendResult(await dockerMod.listVolumes());
        case 'POST /api/docker/volumes/remove': return sendResult(await dockerMod.removeVolume(String(body.name || '')));
        case 'GET /api/docker/networks': return sendResult(await dockerMod.listNetworks());
        case 'POST /api/docker/networks/remove': return sendResult(await dockerMod.removeNetwork(String(body.id || '')));
        case 'GET /api/docker/system': return sendResult(await dockerMod.systemInfo());
        case 'GET /api/docker/system/df': return sendResult(await dockerMod.diskUsage());
        case 'POST /api/docker/prune': return sendResult(await dockerMod.prune(String(body.kind || '')));
        case 'GET /api/docker/job': return sendResult(dockerMod.jobOutput(q('id'), q('from')));
        // Crundi's forwards, each with what is behind its port: a container
        // (running or stopped), some other program, or nothing at all, which
        // makes it an orphan. Owner-only like the rest of /api/docker.
        case 'GET /api/docker/forwards': {
          const owners = await dockerMod.portOwners().catch(() => new Map());
          const out = await Promise.all(forwards.list().map(async (f) => {
            const owner = owners.get(Number(f.port)) || null;
            const listening = await dockerMod.isListening(f.port);
            const state = owner && owner.running ? 'container' : listening ? 'other' : owner ? 'stopped' : 'orphaned';
            return { ...f, container: owner, listening, state };
          }));
          return json(res, { ok: true, forwards: out, domain: forwards.baseDomain() });
        }
      }
      return json(res, { ok: false, error: 'Not found' }, 404);
    }

    // Disk maintenance. The catalogue is fixed in maintenance.js; the client
    // only ever names an id, never a command.
    if (path === '/api/maintenance' && req.method === 'GET') {
      return json(res, { tasks: await listMaintenanceTasks() });
    }
    if (path === '/api/maintenance' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const result = await runMaintenanceTask(String(body.id || ''));
      if (!result.ok) return json(res, result, 400);
      return json(res, result);
    }

    // Register a new service
    if (path === '/api/services' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (!body.name || !body.command) return json(res, { ok: false, error: 'name and command are required' }, 400);
      const alias = body.alias || currentProject || '';
      // A collaborator registering a service must attach it to a project they
      // hold, and its working directory must be inside their worktree —
      // otherwise "register a service" is a way to run a command anywhere.
      if (aliasDenied(alias)) return json(res, { ok: false, error: 'Unknown project' }, 403);
      if (isConfined(principal)) {
        const home = principal.roots[String(alias).toLowerCase()] || '';
        // Relative to THEIR worktree: "frontend" means <worktree>/frontend.
        // Resolved against the server's own directory, a subfolder was always
        // refused as "outside your working folder". `..` still cannot climb out.
        const want = body.cwd ? (home ? resolve(home, String(body.cwd)) : '') : home;
        if (!home || !(want === resolve(home) || want.startsWith(resolve(home) + sep))) {
          return json(res, { ok: false, error: 'A service must run inside your own working folder.' }, 403);
        }
        body.cwd = want;
        // Refuse now what the registry would refuse after approval.
        const chk = checkRegistration({ alias, name: body.name, cwd: want, command: body.command });
        if (!chk.ok) return json(res, { ok: false, error: chk.error }, 400);
        // A service's command runs as this server's user, OUTSIDE --restricted
        // and outside every deny rule their Claude has — it is simply the
        // server running a shell command. On a machine with passwordless sudo,
        // registering one is the whole machine. So it is asked, not done.
        const port = servicePort(body.tunnelPort);
        const rec = approvals.add({
          kind: 'service',
          collabKey: principal.collabKey,
          name: principal.name,
          project: String(alias).toLowerCase(),
          title: `Run a service in ${alias}: ${body.name}`,
          // The port it asked for is in the words the owner approves, and is what gets registered.
          detail: `${reservedPortNote(body.command)}command: ${body.command}\ncwd: ${want}${port ? `\nport: ${port}` : ''}`,
          payload: { alias: String(alias).toLowerCase(), name: body.name, command: body.command, cwd: want, stopCommand: body.stopCommand || '', tunnelPort: port },
        });
        broadcastApprovals();
        return json(res, {
          ok: false, pendingApproval: true, requestId: rec.id,
          error: 'Sent to the project owner. The service is registered once they approve it.',
        }, 202);
      }
      const result = registerService({
        alias,
        name: body.name,
        command: body.command,
        // cwd is optional in the UI — default to the project's directory
        cwd: body.cwd || getProject(alias)?.path || '',
        stopCommand: body.stopCommand || '',
        tunnelPort: body.tunnelPort || 0,
      });
      return json(res, result);
    }

    const svcMatch = path.match(/^\/api\/services\/([^/]+)\/(start|stop|restart|logs|delete|tunnel)$/);
    if (svcMatch) {
      const key = decodeURIComponent(svcMatch[1]);
      const action = svcMatch[2];
      // A key names ANY service on the machine. Without this a collaborator
      // could stop or restart the owner's services in other projects just by
      // naming them.
      if (aliasDenied(serviceAlias(key))) return json(res, { ok: false, error: 'No such service' }, 404);
      // Changing or deleting a service: a collaborator only for services they
      // registered themselves; the owner for any. Starting, stopping and logs
      // stay open for every service in their projects.
      if ((action === 'delete' || action === 'tunnel') && isConfined(principal)) {
        const owned = getRegistered(key);
        if (!owned || !owned.createdBy || owned.createdBy !== principal.collabKey) {
          return json(res, { ok: false, error: 'You can only change services you created.' }, 403);
        }
      }
      if (action === 'logs' && req.method === 'GET') {
        return json(res, { logs: getServiceLogs(key, 100) });
      }
      if (req.method === 'POST') {
        let result;
        if (action === 'start') result = startService(key);
        else if (action === 'stop') result = stopService(key);
        else if (action === 'restart') result = restartService(key);
        else if (action === 'tunnel') {
          // Tunnel PORT and ON/OFF are two separate states. Body may carry
          // { port } (set the port) and/or { enabled } (toggle). Enabling is
          // blocked unless a port is set. The tunnel only actually runs while the
          // service is running; the enabled flag persists and auto-applies on start.
          const body = JSON.parse(await readBody(req));
          const reg = getRegistered(key);
          // A tunnel publishes the service to the internet. Setting its port is
          // an edit of their own service; switching it on is the owner's call.
          // A tunnel is public. A collaborator asking for one on their own
          // service sends it to the owner to approve. So does another port for
          // one that is on: he approved that port, not whatever this names next.
          const port = body.port !== undefined ? (parseInt(body.port, 10) || 0) : ((reg && reg.tunnelPort) || 0);
          const isOn = !!reg && (reg.tunnelEnabled !== undefined ? !!reg.tunnelEnabled : reg.tunnelPort > 0);
          if (isConfined(principal) && (body.enabled || (body.enabled === undefined && isOn && port > 0 && port !== reg.tunnelPort))) {
            if (!reg || port <= 0) return json(res, { ok: false, error: 'Set a port before asking for a tunnel' }, 400);
            const rec = approvals.add({
              kind: 'tunnel',
              collabKey: principal.collabKey,
              name: principal.name,
              project: serviceAlias(key),
              title: `Open a public tunnel for ${reg.name} (${serviceAlias(key)})`,
              detail: `A trycloudflare.com address for port ${port}, reachable by anyone with the link, without signing in to Crundi.`,
              payload: { key, port },
            });
            broadcastApprovals();
            return json(res, { ok: false, pendingApproval: true, requestId: rec.id, error: 'Sent to the owner to approve: public tunnels need their OK.' }, 202);
          }
          if (!reg) { result = { ok: false, error: 'Not registered' }; }
          else {
            const updates = {};
            if (body.port !== undefined) updates.tunnelPort = parseInt(body.port, 10) || 0;
            const newPort = updates.tunnelPort !== undefined ? updates.tunnelPort : (reg.tunnelPort || 0);
            let newEnabled = reg.tunnelEnabled !== undefined ? reg.tunnelEnabled : (reg.tunnelPort > 0);
            if (body.enabled !== undefined) {
              if (body.enabled && newPort <= 0) {
                result = { ok: false, error: 'Set a tunnel port before turning the tunnel on' };
              } else {
                newEnabled = !!body.enabled; updates.tunnelEnabled = newEnabled;
              }
            }
            // Clearing the port also turns the tunnel off.
            if (updates.tunnelPort === 0) { updates.tunnelEnabled = false; newEnabled = false; }
            if (!result) {
              const upd = updateRegistered(key, updates);
              if (!upd.ok) result = upd;
              else {
                const isRunning = getAllServiceStatus().some(s => s.key === key && s.status === 'running');
                stopTunnel(key); // also restarts cleanly on a port change
                if (newEnabled && newPort > 0 && isRunning) startTunnel(key, newPort);
                result = { ok: true, enabled: newEnabled, port: newPort };
              }
            }
          }
        }
        else if (action === 'delete') {
          // Always stop the service before removing it so we never orphan a
          // running process. stopService is a no-op if it isn't running.
          stopService(key);
          result = deleteService(key);
        }
        setTimeout(broadcastState, 500);
        return json(res, result || { ok: false, error: 'Unknown action' });
      }
    }

    // ─── Browsers ───
    // A collaborator's are those they or their Claude opened, in their projects and on the server: never the owner's,
    // who may be signed in there, nor another's, nor one on the owner's PCs, from where a page reaches his network.
    if (path === '/api/browsers' && req.method === 'GET') {
      const alias = url.searchParams.get('alias') || '';
      const list = browserMod.listBrowsers(alias), places = browserMod.browserPlaces();
      // A collaborator's: their own, and not which PCs the owner has.
      if (isConfined(principal)) return json(res, { browsers: list.filter(b => theirBrowser(principal.collabKey, principal.projects, b.key)), places: { server: places.server, desktop: false } });
      return json(res, { browsers: list, places });
    }

    if (path === '/api/browsers/open' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (!body.url) return json(res, { ok: false, error: 'url is required' }, 400);
      if (aliasDenied(body.alias)) return json(res, { ok: false, error: 'Unknown project' }, 403);
      if (isConfined(principal) && !isWebAddress(body.url)) return json(res, { ok: false, error: 'Only a web address (http or https) can be opened here.' }, 403);
      const result = await browserMod.openBrowser({
        alias: body.alias || '',
        name: body.name || 'default',
        url: body.url,
        width: body.width || 1280,
        height: body.height || 720,
        on: isConfined(principal) ? 'server' : body.on === 'server' || body.on === 'desktop' ? body.on : undefined,
        by: isConfined(principal) ? principal.collabKey : '',
      });
      return json(res, result);
    }

    // The key names the browser and says whose it is (`alias:name`): another project's is answered as one that is not
    // open. The drawer's tabs (`drawer:<n>`) are the owner's own browser, never a collaborator's.
    const browserKeyMatch = path.match(/^\/api\/browsers\/([^/]+)\/(?:close|screenshot|navigate)$/);
    if (browserKeyMatch && isConfined(principal)) {
      const key = decodeURIComponent(browserKeyMatch[1]);
      if (!theirBrowser(principal.collabKey, principal.projects, key)) return json(res, { ok: false, error: `No browser found with key '${key}'.` }, 404);
    }

    const browserCloseMatch = path.match(/^\/api\/browsers\/([^/]+)\/close$/);
    if (browserCloseMatch && req.method === 'POST') {
      const key = decodeURIComponent(browserCloseMatch[1]);
      const result = await browserMod.closeBrowser(key);
      return json(res, result);
    }

    const browserScreenshotMatch = path.match(/^\/api\/browsers\/([^/]+)\/screenshot$/);
    if (browserScreenshotMatch && req.method === 'GET') {
      const key = decodeURIComponent(browserScreenshotMatch[1]);
      const result = await browserMod.screenshotBrowser(key);
      return json(res, result);
    }

    const browserNavMatch = path.match(/^\/api\/browsers\/([^/]+)\/navigate$/);
    if (browserNavMatch && req.method === 'POST') {
      const key = decodeURIComponent(browserNavMatch[1]);
      const body = JSON.parse(await readBody(req));
      if (isConfined(principal) && !isWebAddress(body.url)) return json(res, { ok: false, error: 'Only a web address (http or https) can be opened here.' }, 403);
      const result = await browserMod.navigateBrowser(key, body.url);
      return json(res, result);
    }

    // ─── Server Logs ───
    if (path === '/api/server-logs' && req.method === 'GET') {
      return json(res, { logs: serverLogs || [] });
    }

    // ─── Tunnel Status ───
    if (path === '/api/tunnel' && req.method === 'GET') {
      // `target`: where a named tunnel's Public Hostname has to send traffic,
      // shown on the Info page so a "Bad gateway" can be checked against it.
      return json(res, { tunnels: getAllTunnelInfo(), tunnelUrl, named: !!config.tunnelToken, target: `127.0.0.1:${localPort || port}` });
    }

    // ─── Settings ───

    // Write specific keys into .env without disturbing the rest. The settings
    // form rewrites the whole file from its own field list, which is fine when
    // it owns every field — this is for the setup path, which knows only two.
    function writeEnvKeys(pairs) {
      try {
        let content = existsSync(envPath) ? readFileSync(envPath, 'utf-8') : '';
        for (const [key, value] of Object.entries(pairs)) {
          const line = `${key}=${value}`;
          const re = new RegExp(`^${key}=.*$`, 'm');
          content = re.test(content) ? content.replace(re, line) : (content.replace(/\n*$/, '\n') + line + '\n');
        }
        writePrivateFile(envPath, content, { encoding: 'utf-8' });
        return { ok: true };
      } catch (err) { return { ok: false, error: err.message }; }
    }

    // ─── Subdomain forwards ───
    if (path === '/api/forwards' && req.method === 'GET') {
      // A collaborator sees the forwards that belong to their projects (their
      // Services tab shows those links), never anyone else's.
      if (isConfined(principal)) {
        const svcs = servicesForForwards();
        const mineFwd = forwards.list().filter(f =>
          collabMayReachForward({ fwd: { ...f, public: false }, projects: principal.projects, services: svcs }));
        return json(res, { ok: true, forwards: mineFwd, domain: forwards.baseDomain() });
      }
      return json(res, { ok: true, forwards: forwards.list(), domain: forwards.baseDomain() });
    }

    // What ways of exposing a port exist here, and what each costs. Read before
    // choosing, so the caller is not guessing.
    if (path === '/api/forwards/options' && req.method === 'GET') {
      return json(res, { ok: true, ...forwards.options() });
    }

    if (path === '/api/forwards' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      if (!body) return json(res, { ok: false, error: 'Bad request body' }, 400);
      // Path mode needs no domain at all — it hangs off whatever address Crundi
      // is already reached on.
      if (body.mode !== 'path' && !forwards.baseDomain()) {
        return json(res, {
          ok: false,
          error: 'No domain is configured for subdomain forwards. Use mode "path", or set TLS_DOMAIN / FORWARD_DOMAIN.',
        }, 400);
      }
      // replace: true (the capability forward-replace): the forward of that name, if there is one, becomes this one in
      // one step. While the owner is asked it stands as it is; his yes makes the change, his no leaves it.
      const replace = body.replace === true;
      // A collaborator may expose only a service they created, on its own port,
      // in their project. Private: straight away (reachable by the owner and
      // that project's collaborators). Public: the owner approves it first.
      if (isConfined(principal)) {
        const proj = String(body.project || '').toLowerCase();
        const port = Number(body.port);
        const ownsIt = !!proj && principal.projects.includes(proj)
          && listRegisteredForProject(proj).some(sv => Number(sv.tunnelPort) === port && sv.createdBy === principal.collabKey);
        if (!ownsIt) return json(res, { ok: false, error: 'You can only expose a service you created, on its port.' }, 403);
        // Never somebody else's forward of that name: refused here, before the owner is asked.
        const name = String(body.name || '').toLowerCase().trim();
        if (replace && !mayReplaceForward(principal, { name, port, project: proj })) return json(res, { ok: false, error: forwards.inUse(name) }, 400);
        if (body.public) {
          const old = replace && forwards.list().find(x => x.host === name);
          const where = body.mode === 'path'
            ? `/tunnel/${body.name || ''}/`
            : `${body.name || ''}.${forwards.baseDomain() || ''}`;
          const rec = approvals.add({
            kind: 'forward',
            collabKey: principal.collabKey,
            name: principal.name,
            project: proj,
            title: `Publish port ${port} for ${proj} as ${where}`,
            detail: `Makes it reachable WITHOUT signing in to Crundi. Anyone with the address can open it.${old ? ` It takes the place of ${old.url}, which stays until you approve.` : ''}`,
            payload: { name: replace ? name : body.name, port, mode: body.mode === 'path' ? 'path' : 'subdomain', project: proj,
              ...(body.description ? { description: String(body.description).slice(0, 200) } : {}), ...(replace ? { replace: true } : {}) },
          });
          broadcastApprovals();
          return json(res, { ok: false, pendingApproval: true, requestId: rec.id, error: 'Sent to the owner to approve: public forwards need their OK.' }, 202);
        }
        const rc = forwards.add({ name: body.name, port, mode: body.mode, isPublic: false, description: body.description, project: proj, replace });
        if (rc.ok) forwardHealth.delete(rc.forward.host);
        return json(res, rc, rc.ok ? 200 : 400);
      }
      const r = forwards.add({
        name: body.name, port: body.port, mode: body.mode,
        isPublic: !!body.public, description: body.description,
        // Not named in a replacement, the project stays as it is.
        project: body.project && getProjectUnscoped(String(body.project)) ? String(body.project) : replace && body.project === undefined ? undefined : '',
        replace,
      });
      if (r.ok) forwardHealth.delete(r.forward.host);
      return json(res, r, r.ok ? 200 : 400);
    }

    const fwdDel = path.match(/^\/api\/forwards\/([a-z0-9-]+)$/i);
    if (fwdDel && req.method === 'DELETE') {
      // A collaborator removes only forwards of services they created.
      if (isConfined(principal)) {
        const f = forwards.list().find(x => x.host === fwdDel[1]);
        if (!f || !theirForward(principal, f)) return json(res, { ok: false, error: 'You can only remove forwards for services you created.' }, 403);
      }
      const r = forwards.remove(fwdDel[1]);
      return json(res, r, r.ok ? 200 : 404);
    }
    // Which project a forward serves — decides which collaborators may open it.
    // Owner only: every /api/forwards route is closed to collaborators.
    if (fwdDel && req.method === 'PATCH') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Only the owner can change which project a forward serves.' }, 403);
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      if (!body) return json(res, { ok: false, error: 'Bad request body' }, 400);
      // Watching is set on its own, and leaves the project alone.
      if (Object.prototype.hasOwnProperty.call(body, 'watch')) {
        const rw = forwards.setWatch(fwdDel[1], body.watch === true);
        if (rw.ok) forwardHealth.delete(fwdDel[1]);   // a fresh baseline, no stale alert
        return json(res, rw, rw.ok ? 200 : 404);
      }
      const want = String(body.project || '').toLowerCase().trim();
      if (want && !getProjectUnscoped(want)) return json(res, { ok: false, error: 'Unknown project' }, 400);
      const r = forwards.setProject(fwdDel[1], want);
      return json(res, r, r.ok ? 200 : 404);
    }

    // ─── Crundi's inbox (contract at the top of inbox-store.js) ───
    // The owner's only: access-policy.js does not list these for
    // collaborators, and each one says no to a confined caller again.
    if (path === '/api/inbox' || path.startsWith('/api/inbox/')) {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available to collaborator access.', collaborator: true }, 403);
      if (path === '/api/inbox/threads' && req.method === 'GET') {
        return json(res, { ok: true, threads: inbox.threads((a) => (a && getProjectUnscoped(a) || {}).name || a), unread: inbox.unread() });
      }
      if (path === '/api/inbox' && req.method === 'GET') {
        const r = inbox.list({ limit: url.searchParams.get('limit'), before: url.searchParams.get('before'), thread: url.searchParams.get('thread') || '' });
        return json(res, { ok: true, items: r.items, unread: r.unread });
      }
      if ((path === '/api/inbox/read' || path === '/api/inbox/delete') && req.method === 'POST') {
        let body;
        try { body = JSON.parse(await readBody(req) || '{}'); } catch { return json(res, { ok: false, error: 'Bad JSON' }, 400); }
        const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 2000) : [];
        const thread = typeof body.thread === 'string' ? body.thread : '';
        if (path === '/api/inbox/read') {
          if (!body.all && !ids.length && !thread) return json(res, { ok: false, error: 'Give ids, thread, or all: true' }, 400);
          // read: false marks them unread again.
          const changed = inbox.markRead({ ids, thread, all: !!body.all, read: body.read !== false });
          return json(res, { ok: true, changed, unread: inbox.unread() });
        }
        if (!body.allRead && !ids.length && !thread) return json(res, { ok: false, error: 'Give ids, thread, or allRead: true' }, 400);
        const removed = inbox.remove({ ids, thread, allRead: !!body.allRead });
        return json(res, { ok: true, removed, unread: inbox.unread() });
      }
      // One item, so a notification can open it directly.
      const one = req.method === 'GET' && /^\/api\/inbox\/([a-z0-9]{6,40})$/.exec(path);
      if (one) {
        const it = inbox.get(one[1]);
        return it ? json(res, { ok: true, item: it, unread: inbox.unread() }) : json(res, { ok: false, error: 'No such inbox item' }, 404);
      }
      const mm = req.method === 'GET' && /^\/api\/inbox\/media\/([a-z0-9]{6,40})\/([^/]+)$/.exec(path);
      if (mm) {
        let name;
        try { name = decodeURIComponent(mm[2]); } catch { name = ''; }
        const f = name && inbox.mediaPath(mm[1], name);
        if (!f) { res.writeHead(404); res.end('Not found'); return; }
        try {
          const st = plainFile(f.path);
          if (!st) { res.writeHead(404); res.end('Not found'); return; }
          const download = url.searchParams.get('download') === '1';
          // Inline only for kinds a browser shows safely; anything else
          // (HTML, SVG, scripts) downloads, so it never runs on this origin.
          const inlineOk = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm)|audio\/|application\/pdf|text\/plain)/.test(f.mime);
          res.writeHead(200, {
            'Content-Type': inlineOk ? f.mime : 'application/octet-stream',
            'Content-Length': st.size,
            'Content-Disposition': contentDisposition(download || !inlineOk ? 'attachment' : 'inline', f.name),
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, max-age=3600',
          });
          sendFile(f.path, res);
        } catch (err) { res.writeHead(500); res.end(err.message); }
        return;
      }
      return json(res, { ok: false, error: 'Not found' }, 404);
    }

    // ─── Notification channels ───
    // GET /api/notify/channels -> { ok, channels: [ { id, label, describe, available,
    //   unavailableReason, enabled, ... } ] }. The 'telegram' entry also carries
    //   telegram: { chatId, botStatus: 'not-set-up'|'connected'|'offline',
    //               tokenSet, botUsername, restartRequired }
    //   (the bot itself is edited under Sign-in: /api/auth/config telegram-save).
    // POST /api/notify/channels { id, enabled } -> { ok }   (on/off, as before)
    // POST /api/notify/telegram/chat { chatId: '123' | '' } -> { ok }  (where it sends)
    if (path === '/api/notify/channels' && req.method === 'GET') {
      const tg = telegramBotInfo();
      return json(res, {
        ok: true,
        channels: channels.list().map((c) => (c.id === 'telegram'
          ? { ...c, telegram: { chatId: tg.chatId, botStatus: tg.status, tokenSet: tg.tokenSet, botUsername: tg.botUsername, restartRequired: tg.restartRequired } }
          : c)),
      });
    }

    if (path === '/api/notify/telegram/chat' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      if (!body || body.chatId === undefined) return json(res, { ok: false, error: 'Which chat ID?' }, 400);
      const r = saveTelegramChatId(body.chatId);
      return json(res, r, r.ok ? 200 : 400);
    }

    if (path === '/api/notify/channels' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      if (!body?.id) return json(res, { ok: false, error: 'Which channel?' }, 400);
      const r = channels.setEnabled(body.id, !!body.enabled);
      return json(res, r, r.ok ? 200 : 400);
    }

    // ─── Server updates ───
    // The desktop app has electron-updater; a server does not, so it asks
    // GitHub and reports here. Applying is a separate, explicit call because it
    // restarts the server and takes every running session with it.
    // Which releases this server follows: 'production' or 'dev'.
    if (path === '/api/update/channel' && req.method === 'POST') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available' }, 403);
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch { /* empty */ }
      const channel = serverUpdate.setChannel(body.channel);
      await serverUpdate.check({ force: true }).catch(() => {});
      return json(res, { ok: true, channel, update: serverUpdate.status() });
    }

    if (path === '/api/update/status' && req.method === 'GET') {
      const force = /[?&]force=1/.test(req.url || '');
      if (force) await serverUpdate.check({ force: true }).catch(() => {});
      // `embedded`: this server runs inside the desktop app, which updates them
      // both, so a desktop client talking to it has no separate server update.
      return json(res, { ok: true, update: serverUpdate.status(), log: serverUpdate.readLog(), canRestart: canRestart(), embedded: !!process.versions.electron });
    }

    // ─── Skills ───
    // The Claude skills on this machine: ~/.claude/skills for every project,
    // <project>/.claude/skills for one. Owner only, in both places — a skill is
    // instructions Claude follows with the user's permissions, so installing one
    // is closer to changing the system prompt than to uploading a file.
    if (path === '/api/skills' || path.startsWith('/api/skills/')) {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available' }, 403);
      const q = url.searchParams;
      const reply = (r) => json(res, r, r.ok ? 200 : (r.conflict ? 409 : 400));
      const attach = (r) => {
        if (!r.ok) return json(res, r, 404);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': r.data.length,
          'Content-Disposition': `attachment; filename="${r.filename.replace(/[^\w.-]+/g, '_')}"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        });
        return res.end(r.data);
      };
      if (req.method === 'GET') {
        if (path === '/api/skills') return json(res, { ...skills.list(), limits: skills.LIMITS });
        if (path === '/api/skills/detail') return reply(skills.get(q.get('scope'), q.get('name')));
        if (path === '/api/skills/file') return reply(skills.readFile(q.get('scope'), q.get('name'), q.get('path')));
        if (path === '/api/skills/file-download') return attach(skills.readFileRaw(q.get('scope'), q.get('name'), q.get('path')));
        if (path === '/api/skills/download') return attach(skills.exportZip(q.get('scope'), q.get('name')));
        return json(res, { ok: false, error: 'Not found' }, 404);
      }
      if (req.method !== 'POST') return json(res, { ok: false, error: 'Not found' }, 404);

      // The two uploads carry the file itself as the body, not JSON: an
      // archive read into a string and base64-decoded costs several times its
      // size in memory, and the size has to be capped while it is arriving.
      if (path === '/api/skills/upload' || path === '/api/skills/file-upload') {
        const max = path === '/api/skills/upload' ? skills.LIMITS.upload : skills.LIMITS.file;
        const chunks = [];
        let size = 0, over = false;
        await new Promise((done) => {
          req.on('data', (c) => { size += c.length; if (size > max) over = true; else chunks.push(c); });
          req.on('end', done);
          req.on('error', done);
          req.on('close', done);
        });
        if (over) return json(res, { ok: false, error: `That is too large (the limit is ${Math.round(max / 1048576)} MB)` }, 413);
        const data = Buffer.concat(chunks);
        if (path === '/api/skills/upload') {
          return reply(skills.install(q.get('scope'), { filename: q.get('filename') || '', data, name: q.get('name') || '', overwrite: q.get('overwrite') === '1' }));
        }
        return reply(skills.writeFile(q.get('scope'), q.get('name'), q.get('path'), { data }));
      }

      let body = {};
      try { body = JSON.parse(await readBody(req)) || {}; } catch { body = {}; }
      if (path === '/api/skills/create') return reply(skills.create(body.scope, { name: body.name, description: body.description }));
      if (path === '/api/skills/rename') return reply(skills.rename(body.scope, body.name, body.to));
      if (path === '/api/skills/delete') return reply(skills.remove(body.scope, body.name));
      if (path === '/api/skills/transfer') return reply(skills.transfer(body.scope, body.name, body.to, { move: !!body.move, overwrite: !!body.overwrite, as: body.as || '' }));
      if (path === '/api/skills/file') return reply(skills.writeFile(body.scope, body.name, body.path, { content: body.content }));
      if (path === '/api/skills/file-delete') return reply(skills.deleteFile(body.scope, body.name, body.path));
      // From a GitHub link (capability 'skills-install-link'). Only files are
      // copied: nothing from the repository is run. preview:true lists the
      // skills there and installs nothing; without it, a link to several
      // skills and no skill / all answers choose:true with the list.
      if (path === '/api/skills/install-from-link') {
        const link = String(body.url || '');
        if (body.preview) return reply(await skillsGithub.preview(link));
        return reply(await skillsGithub.installFromLink(body.scope, link, { skill: body.skill || '', all: !!body.all, name: body.name || '', overwrite: !!body.overwrite }));
      }
      if (path === '/api/skills/update-from-source') return reply(await skillsGithub.update(body.scope, body.name, { force: !!body.force }));
      return json(res, { ok: false, error: 'Not found' }, 404);
    }

    // ─── Backup & restore ───
    if (path.startsWith('/api/backup')) {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available' }, 403);
      let body = {};
      if (req.method === 'POST') { try { body = JSON.parse(await readBody(req)) || {}; } catch { body = {}; } }
      if (path === '/api/backup' && req.method === 'GET') return json(res, { ok: true, ...backups.status(), restartMode: restartMode() });
      if (path === '/api/backup/settings' && req.method === 'POST') { const r = backups.update(body); return json(res, r, r.ok ? 200 : 400); }
      if (path === '/api/backup/test' && req.method === 'POST') {
        try { return json(res, await backups.test(body.storage)); } catch (err) { return json(res, { ok: false, error: err.message }, 400); }
      }
      if (path === '/api/backup/run' && req.method === 'POST') {
        const st = backups.status();
        if (st.running) return json(res, { ok: false, error: 'A backup is already running' }, 409);
        if (!st.configured) return json(res, { ok: false, error: 'Set up the storage and a passphrase first' }, 400);
        (st.waiting ? backups.runWaitingNow() : backups.run('manual')).catch(() => {});
        return json(res, { ok: true, started: true });
      }
      if (path === '/api/backup/skip' && req.method === 'POST') return json(res, backups.skip());
      if (path === '/api/backup/list' && req.method === 'GET') {
        try { return json(res, { ok: true, items: await backups.list() }); } catch (err) { return json(res, { ok: false, error: err.message }, 400); }
      }
      if (path === '/api/backup/delete' && req.method === 'POST') {
        try { return json(res, await backups.remove(body.key)); } catch (err) { return json(res, { ok: false, error: err.message }, 400); }
      }
      if (path === '/api/backup/restore' && req.method === 'POST') {
        if (backups.status().running) return json(res, { ok: false, error: 'A backup is running; try again when it is done' }, 409);
        startRestore({ key: body.key, passphrase: body.passphrase || '' });
        return json(res, { ok: true, started: true, restartMode: restartMode() });
      }
      if (path === '/api/backup/cancel-restore' && req.method === 'POST') return json(res, backups.cancelStaged());
      if (path === '/api/backup/restart' && req.method === 'POST') {
        if (!restartSelf('applying a restored backup')) return json(res, { ok: false, error: 'Nothing here will start Crundi again on its own. Restart it the way you started it; the restore finishes as it starts.' }, 400);
        return json(res, { ok: true });
      }
      return json(res, { ok: false, error: 'Not found' }, 404);
    }

    // ─── Restart ───
    // Several settings only take effect on a restart (the Telegram token, TLS,
    // ports), and on a server reached from a phone there is otherwise no way to
    // do it. Offered only when something will actually bring the process back.
    if (path === '/api/restart' && req.method === 'POST') {
      if (!canRestart()) {
        return json(res, {
          ok: false,
          error: 'This install is not managed by a service manager, so stopping it would leave it stopped. Restart it the way you started it.',
        }, 400);
      }
      // Answer BEFORE going away, or the caller sees a dropped connection and
      // cannot tell a restart from a crash.
      json(res, { ok: true, message: 'Restarting. This page will reconnect on its own.' });
      setTimeout(() => {
        console.log('[crundi] Restart requested from Settings');
        // systemctl when it is permitted (the installer grants exactly this via
        // polkit); otherwise exit and let the unit's Restart=always do it.
        const child = spawn('sh', ['-c',
          'systemctl restart crundi 2>/dev/null || systemctl --user restart crundi 2>/dev/null || kill -TERM ' + process.pid],
          { detached: true, stdio: 'ignore' });
        child.unref();
      }, 250);
      return;
    }

    if (path === '/api/update/apply' && req.method === 'POST') {
      const r = await serverUpdate.apply();
      return json(res, r, r.ok ? 200 : 400);
    }

    // The browser needs this public key to subscribe. Public by design.
    if (path === '/api/push/key' && req.method === 'GET') {
      return json(res, { ok: true, key: webPush.publicKey() });
    }

    if (path === '/api/push/subscribe' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      // A collaborator's is kept as theirs: it gets the answers to their own requests, and neither joins the owner's
      // notifications nor turns that channel on.
      const theirs = isConfined(principal) ? principal.collabKey : '';
      const r = webPush.addSubscription(body?.subscription ? { ...body.subscription, label: body.label } : body, theirs);
      if (r.ok && !theirs) {
        // Subscribing is the act of asking for these, so turn the channel on
        // rather than making it a second, easily-missed step.
        channels.setEnabled('webpush', true);
        console.log(`[crundi] Browser subscribed to push (${r.count} total)`);
      }
      return json(res, r, r.ok ? 200 : 400);
    }

    if (path === '/api/push/unsubscribe' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      return json(res, webPush.removeSubscription(body?.endpoint));
    }

    // ─── Phone app push ───
    // All past the route policy, which lists none of these for collaborators:
    // what is sent through here is the owner's notifications, and a
    // collaborator's phone has no business receiving them.
    if (path === '/api/push/mobile' && req.method === 'GET') {
      return json(res, { ok: true, ...mobilePush.status() });
    }
    // For a custom build of the app, which has its own relay. Changing it
    // drops the key (see setRelay), and the relay is asked who runs it so
    // Settings can say who to get a key from.
    if (path === '/api/push/mobile/relay' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* reads as the published relay */ }
      const r = mobilePush.setRelay(body.relayUrl);
      if (!r.ok) return json(res, r, 400);
      const info = await mobilePush.refreshRelayInfo();
      return json(res, { ok: true, reachable: info.ok, error: info.ok ? '' : info.error, ...mobilePush.status() });
    }
    if (path === '/api/push/mobile/key' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* reads as no key */ }
      const r = mobilePush.setKey(body.key, body.relayUrl);
      if (!r.ok) return json(res, r, 400);
      if (body.relayUrl) await mobilePush.refreshRelayInfo();
      // Say straight away whether the relay accepts it, rather than letting
      // the first missed notification be how anyone finds out.
      const check = await mobilePush.checkKey();
      return json(res, { ok: true, accepted: check.ok, label: check.label || '', error: check.ok ? '' : check.error, ...mobilePush.status() });
    }
    if (path === '/api/push/mobile/key' && req.method === 'DELETE') {
      mobilePush.clearKey();
      return json(res, { ok: true, ...mobilePush.status() });
    }
    if (path === '/api/push/mobile/test' && req.method === 'POST') {
      const check = await mobilePush.checkKey();
      if (!check.ok) return json(res, { ok: false, error: check.error });
      if (!mobilePush.devices().length) return json(res, { ok: true, keyOk: true, sent: false, note: 'The key is good. No phone is registered yet, so nothing was sent.' });
      const sent = await mobilePush.send('Notifications are working.', { title: 'Crundi', tag: 'test' });
      return json(res, { ok: sent, keyOk: true, sent, error: sent ? '' : (mobilePush.status().lastError || 'The relay did not take the test notification.') });
    }
    // The phone itself, registering or withdrawing. WHICH phone is read off
    // the login making the request: one device cannot register as another.
    if ((path === '/api/push/mobile/register' || path === '/api/push/mobile/unregister') && req.method === 'POST') {
      const device = families.get(tokens.get(extractToken(req))?.familyId)?.device;
      if (!device?.id) return json(res, { ok: false, error: 'Only a paired device can register for push' }, 403);
      if (path.endsWith('/unregister')) return json(res, mobilePush.removeDevice(device.id));
      let body = {};
      try { body = JSON.parse(await readBody(req) || '{}'); } catch { /* reads as unusable */ }
      const r = mobilePush.registerDevice({ deviceId: device.id, name: device.name }, body);
      return json(res, r, r.ok ? 200 : 400);
    }

    // What is on the live cards right now, for a phone that was not told as
    // it happened: it was not paired yet, it was off, the message was lost.
    // A change of state is sent once, when it changes, so a phone that missed
    // "working" showed nothing for that chat until its state changed again.
    // The app asks this when it is opened and when it is paired. Each entry
    // has the shape of the message it stands in for.
    if (path === '/api/push/mobile/states' && req.method === 'GET') {
      const principal = validateToken(req);
      if (!principal) return json(res, { error: 'Unauthorized' }, 401);
      // The cards are the owner's chats; a collaborator's phone has none.
      if (principal.role !== ROLE_OWNER) return json(res, { ok: true, at: Date.now(), states: [] });
      const states = [];
      for (const [id, chat] of onLiveCard) {
        const state = agentStates.get(id);
        if (state !== 'working' && state !== 'needs-input' && state !== 'waiting') continue;
        states.push({ state: cardState(state, chat.waitingOn), since: workingSince.get(id) || 0, chat });
      }
      return json(res, { ok: true, at: Date.now(), states });
    }

    if (path === '/api/push/test' && req.method === 'POST') {
      const ok = await webPush.send('Notifications are working.', { title: 'Crundi', tag: 'test' });
      return json(res, ok
        ? { ok: true }
        : { ok: false, error: 'Nothing was delivered — no live subscription.' });
    }

    // ─── Sign-in methods (authenticated) ───
    //
    // GET /api/auth/config ->
    //   { ok, telegram, password, google, github, anyConfigured,      (bool: each method on)
    //     passwordFromEnv, telegramAvailable, passwordSet,
    //     oauth: { google|github: { configured, clientId, secretSet, allowed,
    //              verified, verifiedAs, idPinned (github only) } },
    //     callbackUrls: { google, github },
    //     telegramBot: { tokenSet, allowedUsername, botUsername,
    //                    status: 'not-set-up'|'connected'|'offline',
    //                    restartRequired, chatId } }
    //   Secrets (client secrets, the bot token) are never in it.
    //
    // POST /api/auth/config, by action:
    //   { action:'set-password', password }            -> { ok, totpSecret, uri }
    //   { action:'enable'|'disable', method:'telegram'|'password'|'google'|'github' } -> { ok }
    //   { action:'oauth-save', provider, clientId, clientSecret ('' keeps), allowed } -> { ok }
    //   { action:'oauth-clear', provider }               -> { ok }
    //   { action:'telegram-save', botToken ('' keeps), allowedUsername } -> { ok, restartRequired }
    //   { action:'telegram-clear' }                       -> { ok, restartRequired }
    //   Refusals are { ok:false, error } with 400.
    //
    // The old path still works: POST /api/settings { settings: { TELEGRAM_BOT_TOKEN,
    // ALLOWED_USERNAME, ... }, chatId }. GET /api/settings now gives the token as
    // a placeholder that the same POST recognises and keeps.
    if (path === '/api/auth/config' && req.method === 'GET') {
      // The exact address each provider must be told to send people back to.
      return json(res, { ok: true, ...authConfig.status(), callbackUrls: { google: oauthCallbackUrl('google'), github: oauthCallbackUrl('github') }, telegramBot: telegramBotInfo() });
    }

    if (path === '/api/auth/config' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { body = null; }
      if (!body) return json(res, { ok: false, error: 'Bad request body' }, 400);

      // The Telegram bot: shared by the sign-in method and the notification
      // channel. Written to the .env the way the Configuration form always
      // did, so it takes effect at the next restart.
      if (body.action === 'telegram-save') {
        const token = String(body.botToken || '').trim();
        const user = String(body.allowedUsername || '').trim().replace(/^@/, '');
        const haveToken = !!token || !!telegramBotInfo().tokenSet;
        if (token && !/^\d{3,20}:[A-Za-z0-9_-]{20,100}$/.test(token)) return json(res, { ok: false, error: 'That does not look like a bot token. It comes from @BotFather and looks like 123456:ABC-DEF...' }, 400);
        if (!/^[A-Za-z0-9_]{3,32}$/.test(user)) return json(res, { ok: false, error: 'Enter your Telegram username (letters, digits and _).' }, 400);
        if (!haveToken) return json(res, { ok: false, error: 'Enter the bot token from @BotFather.' }, 400);
        const w = writeEnvKeys(token ? { TELEGRAM_BOT_TOKEN: token, ALLOWED_USERNAME: user } : { ALLOWED_USERNAME: user });
        if (!w.ok) return json(res, { ok: false, error: `Could not save: ${w.error}` }, 500);
        console.log(`[crundi] Telegram bot settings saved${token ? ' (new token)' : ''}; restart to apply`);
        return json(res, { ok: true, restartRequired: telegramBotInfo().restartRequired });
      }
      if (body.action === 'telegram-clear') {
        // Taking the bot away takes the sign-in with it, so the last-method
        // rule applies here too.
        if (authConfig.methods().telegram) {
          const off = authConfig.setTelegramEnabled(false);
          if (!off.ok) return json(res, off, 400);
        }
        const w = writeEnvKeys({ TELEGRAM_BOT_TOKEN: '', ALLOWED_USERNAME: '' });
        if (!w.ok) return json(res, { ok: false, error: `Could not save: ${w.error}` }, 500);
        console.log('[crundi] Telegram bot removed; restart to apply');
        return json(res, { ok: true, restartRequired: telegramBotInfo().restartRequired });
      }

      // Setting a password always (re)mints the TOTP secret, so the response
      // carries the new one to enrol.
      if (body.action === 'set-password') {
        const r = authConfig.setPassword(body.password);
        return json(res, r, r.ok ? 200 : 400);
      }
      // Google / GitHub: the client ID, secret and allowed account. The
      // secret is write-only: never sent back, blank keeps the stored one.
      if (body.action === 'oauth-save') {
        const r = authConfig.setOAuthConfig(String(body.provider || ''), { clientId: body.clientId, clientSecret: body.clientSecret, allowed: body.allowed });
        if (r.ok) console.log(`[crundi] ${OAUTH_PROVIDERS[body.provider]?.label || body.provider} sign-in settings saved`);
        return json(res, r, r.ok ? 200 : 400);
      }
      if (body.action === 'oauth-clear') {
        const r = authConfig.clearOAuth(String(body.provider || ''));
        if (r.ok) console.log(`[crundi] ${OAUTH_PROVIDERS[body.provider]?.label || body.provider} sign-in removed`);
        return json(res, r, r.ok ? 200 : 400);
      }
      if (body.action === 'enable') {
        const r = body.method === 'telegram' ? authConfig.setTelegramEnabled(true)
          : (body.method === 'google' || body.method === 'github') ? authConfig.setOAuthEnabled(body.method, true)
          : authConfig.setPasswordEnabled(true);
        return json(res, r, r.ok ? 200 : 400);
      }
      // Refused when it would leave nothing to sign in with — the server must
      // never fall back to the open state once it has left it.
      if (body.action === 'disable') {
        const r = body.method === 'telegram' ? authConfig.setTelegramEnabled(false)
          : (body.method === 'google' || body.method === 'github') ? authConfig.setOAuthEnabled(body.method, false)
          : authConfig.setPasswordEnabled(false);
        return json(res, r, r.ok ? 200 : 400);
      }
      return json(res, { ok: false, error: 'Unknown action' }, 400);
    }

    if (path === '/api/settings' && req.method === 'GET') {
      try {
        return json(res, { ok: true, ...settingsView() });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    if (path === '/api/settings' && req.method === 'POST') {
      try {
        const body = JSON.parse(await readBody(req));
        // Only rewrite .env when env settings are actually supplied — this lets
        // lightweight callers (e.g. live notification-pref changes) POST without
        // wiping the env file with blanks.
        let restartRequired = false;
        // Reported back so the UI can say what turning the warmer off cost.
        let clearedLimitReset = 0;
        if (body.settings) {
          const settings = body.settings;
          // The keys this form owns. It does NOT own the file.
          //
          // This used to rebuild .env from exactly these seven keys, starting
          // from an empty string — so saving the Telegram token silently deleted
          // TLS_MODE, TLS_DOMAIN, TLS_EMAIL, TLS_WILDCARD and
          // CLOUDFLARE_DNS_TOKEN, along with anything else added by hand. The
          // running process still held the old values, so nothing looked wrong
          // until the next restart brought the server up with no TLS at all,
          // unreachable at its own domain and back on a random tunnel URL.
          //
          // Merge, like writeEnvKeys does: replace what the form manages, keep
          // everything else exactly as it was.
          const KEYS = ['TELEGRAM_BOT_TOKEN', 'ALLOWED_USERNAME', 'PROJECTS_DIR', 'WEB_PORT', 'CLOUDFLARE_TUNNEL_TOKEN', 'CLOUDFLARE_TUNNEL_URL', 'DATA_DIR'];
          const pairs = {};
          for (const key of KEYS) {
            if (settings[key] !== undefined) pairs[key] = settings[key];
          }
          // An older client posting back the placeholder it was given: keep
          // the stored token (see settingsView).
          if (pairs.TELEGRAM_BOT_TOKEN === TOKEN_KEPT) delete pairs.TELEGRAM_BOT_TOKEN;
          const w = writeEnvKeys(pairs);
          if (!w.ok) return json(res, { ok: false, error: `Could not save settings: ${w.error}` }, 500);
          restartRequired = true;
        }
        // Save chat ID to state file and update live
        if (body.chatId !== undefined) {
          const stateFile = join(config.dataDir, '.crundi-state.json');
          let state = {};
          try { if (existsSync(stateFile)) state = JSON.parse(readFileSync(stateFile, 'utf-8')); } catch {}
          const newId = body.chatId ? Number(body.chatId) : null;
          state.chatId = newId;
          writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
          if (setChatId) setChatId(newId);
        }
        // Live update (no restart): per-event notification policy.
        if (body.limitWarmup !== undefined) {
          const wasOn = !!(limitWarmer.status && limitWarmer.status().enabled);
          const nowOn = !!body.limitWarmup;
          limitWarmer.setEnabled(nowOn);
          // Turning the warmer off retires the limit-reset trigger with it: the
          // warmer is what notices the rollover and opens the window these run
          // into, so anything still queued on it would only look scheduled.
          // Cleared here rather than left to expire silently two hours later.
          if (wasOn && !nowOn) {
            const cleared = chatSchedule.clearLimitReset();
            if (cleared) {
              clearedLimitReset = cleared;
              console.log(`[chat-schedule] limit warmer off — cleared ${cleared} queued limit-reset message(s)`);
            }
          }
        }
        if (body.notifyPrefs && typeof body.notifyPrefs === 'object') {
          for (const k of Object.keys(NOTIFY_DEFAULTS)) {
            if (NOTIFY_MODES.includes(body.notifyPrefs[k])) notifyPrefs[k] = body.notifyPrefs[k];
          }
          persistNotifyPrefs();
        }
        // The system-wide system-prompt layer. Read fresh from disk on every
        // spawn, so this takes effect without a restart — but only for NEW
        // conversations; see the snapshot note in system-prompt.js.
        if (body.autoParkMinutes !== undefined) {
          const n = Math.round(Number(body.autoParkMinutes));
          if (!Number.isFinite(n) || n < 0 || (n > 0 && n < MIN_TIMEOUT_MIN) || n > 10080) {
            return json(res, { ok: false, error: `Use 0 to turn it off, or ${MIN_TIMEOUT_MIN} minutes or more.` }, 400);
          }
          const stateFile = join(config.dataDir, '.crundi-state.json');
          let state = {};
          try { if (existsSync(stateFile)) state = JSON.parse(readFileSync(stateFile, 'utf-8')) || {}; } catch { state = {}; }
          state.autoParkMinutes = n;
          writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
          autoParkMinutes = n;
        }
        if (body.systemPrompt !== undefined) {
          const stateFile = join(config.dataDir, '.crundi-state.json');
          let state = {};
          try { if (existsSync(stateFile)) state = JSON.parse(readFileSync(stateFile, 'utf-8')) || {}; } catch { state = {}; }
          const clean = clampLayer(body.systemPrompt);
          if (clean) state.systemPrompt = clean; else delete state.systemPrompt;
          writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
        }
        return json(res, { ok: true, restartRequired, clearedLimitReset });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    // ─── Clipboard Image Upload ───

    if (path === '/api/clipboard/paste-image' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      if (!body.data) return json(res, { ok: false, error: 'No image data' }, 400);
      try {
        const dir = ensureAttachmentsDir(project.path);
        const name = 'screenshot-' + Date.now() + '.png';
        const filePath = join(dir, name);
        writeFileSync(filePath, Buffer.from(body.data, 'base64'));
        return json(res, { ok: true, path: filePath, name });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    // ─── Attachment Upload (file picker → crundi_attachments) ───
    if (path === '/api/attachments/upload' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      if (!body.name || !body.data) return json(res, { ok: false, error: 'Missing name or data' }, 400);
      try {
        // A collaborator's worktree is theirs to change: its attachments folder may be a link
        // that leads out of it. Checked before anything is made there, and written with wx.
        if (isConfined(principal) && (!insideReal(project.path, join(project.path, ATTACHMENTS_DIRNAME)) || gitTarget(project.path, join(project.path, ATTACHMENTS_DIRNAME, 'x')))) {
          return json(res, { ok: false, error: 'Invalid path' }, 403);
        }
        const dir = ensureAttachmentsDir(project.path);
        // unique, filesystem-safe name: <ts>-<sanitized original>
        const safe = basename(String(body.name)).replace(/[^\w.\-]+/g, '_').slice(-80) || 'file';
        const name = Date.now() + '-' + safe;
        const filePath = join(dir, name);
        if (isConfined(principal) && !insideReal(project.path, filePath, { link: true })) return json(res, { ok: false, error: 'Invalid path' }, 403);
        const buf = Buffer.from(body.data, 'base64');
        writeFileSync(filePath, buf, { flag: 'wx' });
        return json(res, { ok: true, path: filePath, name, size: buf.length });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    // ─── Resolve dropped file path ───

    if (path === '/api/resolve-file-path' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const { name, size, project: projAlias } = body;
      if (!name) return json(res, { ok: false, error: 'name required' }, 400);
      const searchDirs = [];
      const proj = projAlias ? getProject(projAlias) : null;
      if (proj?.path) searchDirs.push(proj.path);
      const home = homedir();
      // A collaborator's file is looked for in their own folder only, never in the owner's home.
      const confined = isConfined(principal);
      const mine = (p) => !confined || (proj?.path && insideReal(proj.path, p));
      if (!confined) searchDirs.push(join(home, 'Desktop'), join(home, 'Downloads'), join(home, 'Documents'), home);
      for (const dir of searchDirs) {
        const candidate = join(dir, name);
        try {
          if (!mine(candidate)) continue;
          const st = statSync(candidate);
          if (st.isFile() && (size == null || st.size === size)) {
            return json(res, { ok: true, path: candidate });
          }
        } catch { /* not found */ }
      }
      // Shallow search (depth 1) in project dir
      if (proj?.path) {
        try {
          for (const entry of readdirSync(proj.path, { withFileTypes: true })) {
            if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
              const candidate = join(proj.path, entry.name, name);
              try {
                if (!mine(candidate)) continue;
                const st = statSync(candidate);
                if (st.isFile() && (size == null || st.size === size)) {
                  return json(res, { ok: true, path: candidate });
                }
              } catch { /* not found */ }
            }
          }
        } catch { /* ignore */ }
      }
      return json(res, { ok: true, path: null });
    }

    // ─── File Browser ───

    /**
     * The folder a caller's file operations are relative to, and confined to.
     *
     * For the owner this is the project, and "confined" is loose by design —
     * absolute paths are honoured so the browser can go above the root, which
     * the README documents as intended.
     *
     * For a collaborator it is their WORKTREE, and confinement is absolute.
     * Their project folder is not the boundary: that one holds .git, .env and
     * whatever else sits beside the code.
     */
    function fsRootFor(principal, project) {
      if (!isConfined(principal)) return project.path;
      const key = String(project.alias || '').toLowerCase();
      // getProject has already swapped project.path for the worktree, so that
      // is the fallback rather than a way out: a project they do not hold
      // never gets this far.
      return principal.roots[key] || project.path;
    }

    // Resolve a browse path: absolute paths are used as-is (lets the file
    // browser go above the project root); relative paths resolve under the
    // project. Used for read-only ops (list/read/download). Write & delete stay
    // jailed to the project (see those handlers).
    //
    // For a confined caller the path is refused HERE when it leaves their root,
    // by `..`, by a link that points outside, or by an absolute path: every
    // route that takes a path comes through this, so forgetting a check
    // afterwards is harmless. `/etc` is read as etc under their root, as the
    // chats write paths ("/assets/a.png"); a whole path is taken only when it
    // is already inside. link: the item itself is moved or deleted, not what
    // it points at.
    function resolveFsPath(project, p, principal = null, { link = false } = {}) {
      const root = fsRootFor(principal, project);
      if (!p || p === '.') return root;
      if (isConfined(principal)) {
        const raw = String(p);
        const full = isAbsolute(raw) && isInsideText(root, raw) ? resolve(raw) : resolve(root, '.' + sep + raw.replace(/^[/\\]+/, ''));
        if (!insideReal(root, full, { link })) throw Object.assign(new Error('Invalid path'), { outside: true });
        return full;
      }
      return isAbsolute(p) ? resolve(p) : resolve(root, p);
    }

    /**
     * Containment against whichever root applies to this caller.
     *
     * Normalises BOTH sides. A registered project path may use forward slashes
     * on Windows while resolve() returns backslashes — comparing them raw
     * silently reports "outside" for paths that are plainly inside. For a
     * collaborator the disk decides too, links followed.
     */
    function isInsideText(rootPath, fullPath) {
      const root = resolve(rootPath);
      const pth = resolve(fullPath);
      return pth === root || pth.startsWith(root + sep);
    }
    function isInsideRoot(principal, project, fullPath, { link = false } = {}) {
      const root = fsRootFor(principal, project);
      return isInsideText(root, fullPath) && (!isConfined(principal) || insideReal(root, fullPath, { link }));
    }
    /**
     * A path this person may change (write, upload, make, rename, move, delete): inside, as above, and for a
     * collaborator never a .git, in any case or through a link (F182). Their worktree's .git file is what holds
     * git to their branch; with another worktree's line in it they would act on that branch.
     */
    function mayChange(principal, project, fullPath, { link = false } = {}) {
      return isInsideRoot(principal, project, fullPath, { link })
        && (!isConfined(principal) || !gitTarget(fsRootFor(principal, project), fullPath, { link }));
    }

    if (path === '/api/files/list' && req.method === 'GET') {
      const alias = url.searchParams.get('project');
      const project = getProject(alias);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const wantedPath = resolveFsPath(project, url.searchParams.get('dir') || '', principal);
      // The folder being looked at can vanish under you (Claude deletes it, a
      // checkout removes it). Rather than an error with no way back, show the
      // project's folder, or the nearest one above it that still exists. A
      // collaborator is never taken above their own root (see listableDir).
      const fullPath = listableDir(wantedPath, fsRootFor(principal, project), isConfined(principal));
      if (!fullPath) return json(res, { ok: false, error: 'Directory not found' }, 404);
      const fellBack = resolve(fullPath) !== resolve(wantedPath);
      try {
        const entries = readdirSync(fullPath, { withFileTypes: true })
          .map(e => {
            // A link is listed as what it leads to (FI15): a link to a folder opens as a folder.
            // Opening it still goes through resolveFsPath, so a collaborator's link out is refused there.
            let st = null;
            const leadsOut = e.isSymbolicLink() && isConfined(principal) && !insideReal(fsRootFor(principal, project), join(fullPath, e.name));
            if (!leadsOut && (e.isSymbolicLink() || !e.isDirectory())) { try { st = statSync(join(fullPath, e.name)); } catch { st = null; } }
            const type = e.isDirectory() || (e.isSymbolicLink() && st?.isDirectory()) ? 'dir' : 'file';
            const size = type === 'file' && st ? st.size : 0;
            return { name: e.name, type, size, path: join(fullPath, e.name), ...(e.isSymbolicLink() ? { link: true } : {}) };
          })
          .sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1);
        const parent = dirname(fullPath);
        // Clickable breadcrumb segments with their absolute paths (built here so
        // the client doesn't have to do OS-specific path math).
        const winPath = fullPath.includes('\\');
        const psep = winPath ? '\\' : '/';
        const segs = fullPath.split(/[\\/]+/).filter(Boolean);
        const crumbs = [];
        let acc = '';
        for (let i = 0; i < segs.length; i++) {
          acc = i === 0 ? (winPath ? segs[i] + psep : psep + segs[i]) : acc.replace(/[\\/]+$/, '') + psep + segs[i];
          crumbs.push({ name: segs[i], path: acc });
        }
        return json(res, {
          ok: true, entries, crumbs, path: fullPath, root: project.path,
          parent: parent === fullPath ? null : parent,
          inside: isInsideRoot(principal, project, fullPath),
          ...(fellBack ? { fellBack: true } : {}),
          // Whether "Reveal" and "Open externally" mean anything for this
          // page: only when it is on the machine this server runs on.
          localShell: !isConfined(principal) && isLocalDesktopRequest(req) ? { fileManager: fileManagerName() } : null,
        });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    if (path === '/api/files/search' && req.method === 'GET') {
      const alias = url.searchParams.get('project');
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const project = getProject(alias);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      if (!q) return json(res, { ok: true, entries: [], truncated: false, gitignoreApplied: false });
      const CAP = 400;
      // The person's request gone (they typed on, or left): git and the walk stop (F199).
      const searchGone = new AbortController();
      res.once('close', () => { if (!res.writableFinished) searchGone.abort(); });
      try {
        // From the caller's root (a collaborator's worktree), git's own list with -z (names as
        // they are, accents and all), and every repository inside: the root one, nested ones,
        // submodules. Folders outside any repository are walked, skipping .git.
        const root = fsRootFor(principal, project);
        const roots = gitRoutes.worktreeRoots().filter((r) => { const rr = resolve(r); return !(resolve(root) === rr || resolve(root).startsWith(rr + sep)); });
        // A collaborator (F9): git only in their own worktree when its .git really is one of the
        // project's worktrees, and no walk for repositories inside it; else a plain walk, no git at all.
        let found;
        if (isConfined(principal)) {
          const owner = getProjectUnscoped(alias);
          const ok = !(await confineCollaborator(root, owner && owner.path ? owner.path : null, hideFromCollaborators()));
          found = { repos: ok ? [{ dir: root, kind: 'root', above: false }] : [] };
        } else found = await findRepos(root, { skip: roots, signal: searchGone.signal }).catch(() => ({ repos: [] }));
        if (searchGone.signal.aborted) return;
        const repoDirs = found.repos.filter((r) => !r.above).map((r) => resolve(r.dir));
        const isGit = found.repos.length > 0;
        // Matches are collected per source (each repository's own list, and the walk outside them),
        // up to CAP each, then shared out fairly (F22): a large root no longer crowds out the
        // repositories after it. truncated says when anything was left out.
        const seen = new Set(); // rel paths already looked at, files and their folders
        const sources = []; // [{ rel, type }] per source
        let cut = false;
        const collector = () => {
          const list = [];
          sources.push(list);
          return (rel, type) => {
            rel = rel.replace(/\\/g, '/').replace(/\/+$/, '');
            if (!rel) return;
            const parts = rel.split('/');
            let acc = '';
            for (let i = 0; i < parts.length; i++) {
              acc = acc ? acc + '/' + parts[i] : parts[i];
              if (seen.has(acc)) continue;
              seen.add(acc);
              if (!parts[i].toLowerCase().includes(q)) continue;
              if (list.length >= CAP) { cut = true; continue; }
              list.push({ rel: acc, type: i === parts.length - 1 ? type : 'dir' });
            }
          };
        };
        const repoAt = new Set(repoDirs);
        for (const r of found.repos) {
          // A repository above the root lists from the root down; the others from their own top.
          const cwd = r.above ? root : r.dir;
          let out = '';
          if (searchGone.signal.aborted) return;
          try { out = (await runGit(cwd, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { signal: searchGone.signal })).stdout; } catch { continue; }
          const add = collector();
          const names = out.split('\0');
          out = '';
          for (let ni = 0; ni < names.length; ni++) {
            // A repository of many files gives the server back now and then, and stops when nobody waits (F199).
            if (ni % 4096 === 4095) { await new Promise((r) => setImmediate(r)); if (searchGone.signal.aborted) return; }
            const name = names[ni];
            if (!name || name.endsWith('/')) continue;
            const full = resolve(cwd, name);
            if (full !== resolve(cwd) && repoAt.has(full)) continue; // a submodule's folder is its own repository
            const rel = relative(root, full).split(sep).join('/');
            if (rel && !rel.startsWith('..')) add(rel, 'file');
          }
        }
        if (!found.repos.some((r) => r.kind === 'root')) {
          // No repository at the root: walk what is outside the repositories (skip .git only), up to a limit.
          // Asynchronously, folder by folder and nearest first, giving the server back between folders, and
          // stopped as soon as the person's request is gone (F199): a big folder holds nobody else up.
          const add = collector();
          let visited = 0;
          const LIMIT = 200000;
          const queue = [[root, '']];
          for (let qi = 0; qi < queue.length; qi++) {
            if (searchGone.signal.aborted) return;
            if (qi % 64 === 63) await new Promise((r) => setImmediate(r));
            const [dir, rel] = queue[qi];
            queue[qi] = null;
            let ents = [];
            try { ents = await fsPromises.readdir(dir, { withFileTypes: true }); } catch { continue; }
            for (const e of ents) {
              if (++visited > LIMIT) { cut = true; break; }
              if (e.name === '.git') continue;
              const childRel = rel ? rel + '/' + e.name : e.name;
              const childAbs = join(dir, e.name);
              if (e.isDirectory()) {
                add(childRel, 'dir');
                if (!repoAt.has(resolve(childAbs))) queue.push([childAbs, childRel]);
              } else add(childRel, 'file');
            }
            if (cut && visited > LIMIT) break;
          }
        }
        // A fair share of CAP for each source, what one leaves unused going to the others.
        const take = sources.map(() => 0);
        let left = CAP;
        while (left > 0) {
          const open = sources.map((l, i) => i).filter((i) => take[i] < sources[i].length);
          if (!open.length) break;
          const share = Math.max(1, Math.floor(left / open.length));
          for (const i of open) { const n = Math.min(share, sources[i].length - take[i], left); take[i] += n; left -= n; if (!left) break; }
        }
        if (sources.some((l, i) => take[i] < l.length)) cut = true;
        const matches = sources.flatMap((l, i) => l.slice(0, take[i])).map((it) => ({ name: it.rel.split('/').pop(), rel: it.rel, type: it.type, path: join(root, it.rel) }));
        matches.sort((a, b) => a.type === b.type ? a.rel.localeCompare(b.rel) : a.type === 'dir' ? -1 : 1);
        return json(res, { ok: true, entries: matches, truncated: cut, gitignoreApplied: isGit });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    // Where a path written in a chat actually is. Claude writes paths three
    // ways: whole ("/home/me/proj/a.js"), from the project ("assets/a.png"),
    // and from the project with a slash in front ("/assets/a.png"), which
    // reads as a whole path and is not one. Each reading is tried in turn
    // and the first that exists is answered, in the form the other file
    // routes take.
    if (path === '/api/files/resolve' && req.method === 'GET') {
      const project = getProject(url.searchParams.get('project'));
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const raw = String(url.searchParams.get('path') || '').trim().replace(/:\d+(:\d+)?$/, '');
      if (!raw || raw.length > 1024) return json(res, { ok: false, error: 'File not found' }, 404);
      const tries = [raw];
      const fromProject = raw.replace(/^(\.\/)+/, '').replace(/^[/\\]+/, '');
      if (fromProject && fromProject !== raw) tries.push(fromProject);
      for (const t of tries) {
        try {
          const full = resolveFsPath(project, t, principal);
          if (!existsSync(full)) continue;
          const st = statSync(full);
          return json(res, { ok: true, file: t, dir: st.isDirectory(), size: st.size });
        } catch { /* try the next reading */ }
      }
      return json(res, { ok: false, error: 'File not found' }, 404);
    }

    if (path === '/api/files/read' && req.method === 'GET') {
      const alias = url.searchParams.get('project');
      const relFile = url.searchParams.get('file') || '';
      const project = getProject(alias);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const fullPath = resolveFsPath(project, relFile, principal);
      if (!existsSync(fullPath)) return json(res, { ok: false, error: 'File not found' }, 404);
      try {
        const st = statSync(fullPath);
        // Too large to send: code too-large, with its size and (up to 64 MB) its rev, so a save can still
        // be asked about and guarded (F208).
        if (st.size > 1024 * 1024) {
          let big = '';
          if (st.size <= 64 * 1024 * 1024) {
            big = await new Promise((done) => {
              const h = createHash('sha256');
              createReadStream(fullPath).on('data', (c) => h.update(c)).on('end', () => done(h.digest('hex').slice(0, 16))).on('error', () => done(''));
            });
          }
          return json(res, { ok: false, code: 'too-large', error: 'File too large (>1MB)', size: st.size, ...(big ? { rev: big } : {}) });
        }
        const buf = readFileSync(fullPath);
        // rev (files-guard): what a save sends back as `base`, so a newer copy on disk is never written over.
        return json(res, { ok: true, content: buf.toString('utf-8'), size: st.size, rev: fileRev(buf) });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    if (path === '/api/files/write' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      // Same helpers the READ side uses. Raw resolve() mishandles the absolute
      // paths the client actually sends when project.path is stored with
      // forward slashes, so saving failed outright; and a bare startsWith()
      // has no separator boundary, so a sibling directory sharing the project's
      // name as a prefix would pass.
      const fullPath = resolveFsPath(project, body.file || '', principal);
      if (!mayChange(principal, project, fullPath)) return json(res, { ok: false, error: 'Invalid path' }, 403);
      const bytes = Buffer.from(typeof body.content === 'string' ? body.content : '', 'utf-8');
      try {
        // base (files-guard): the rev the person's copy came from. Checked and written with no
        // await in between, so nothing on this server writes in the gap. 'none': only a new file.
        if (body.base === 'none') {
          try { writeFileSync(fullPath, bytes, { flag: 'wx' }); }
          catch (e) { if (e.code === 'EEXIST') return json(res, { ok: false, code: 'stale', error: 'A file of this name was made since you opened it' }, 409); throw e; }
          return json(res, { ok: true, rev: fileRev(bytes) });
        }
        if (typeof body.base === 'string' && body.base) {
          let now;
          try { now = readFileSync(fullPath); }
          catch (e) { if (e.code === 'ENOENT') return json(res, { ok: false, code: 'gone', error: 'The file was deleted since you opened it' }, 409); throw e; }
          if (fileRev(now) !== body.base) return json(res, { ok: false, code: 'stale', error: 'The file changed since you opened it', rev: fileRev(now) }, 409);
        }
        writeFileSync(fullPath, bytes);
        return json(res, { ok: true, rev: fileRev(bytes) });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    // "New file": an empty file in a folder, never over one that is there.
    // Its own route rather than a flag on /write, because an older server
    // would ignore a flag and overwrite; here it answers 404 "Not found",
    // which a client reads as "not supported by this server".
    if (path === '/api/files/create' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const name = String(body.name ?? '');
      if (!name.trim()) return json(res, { ok: false, error: 'Enter a name' }, 400);
      if (name.includes('/') || name.includes('\\')) return json(res, { ok: false, error: 'A name cannot contain / or \\' }, 400);
      if (name === '.' || name === '..' || name.includes('\0')) return json(res, { ok: false, error: 'That name is not allowed' }, 400);
      const dir = resolveFsPath(project, body.dir || '', principal);
      if (!isInsideRoot(principal, project, dir)) return json(res, { ok: false, error: 'Invalid path' }, 403);
      try { if (!statSync(dir).isDirectory()) return json(res, { ok: false, error: 'Folder not found' }, 404); }
      catch { return json(res, { ok: false, error: 'Folder not found' }, 404); }
      const fullPath = join(dir, name);
      if (!mayChange(principal, project, fullPath)) return json(res, { ok: false, error: 'Invalid path' }, 403);
      try {
        writeFileSync(fullPath, '', { flag: 'wx' });   // wx: fails if anything is there
        return json(res, { ok: true, path: fullPath });
      } catch (err) {
        if (err.code === 'EEXIST') return json(res, { ok: false, error: '“' + name + '” already exists' }, 409);
        return json(res, { ok: false, error: err.message });
      }
    }

    // A new folder { project, dir, name }, and another name for a file or folder { project, file, name } (capability
    // files-rename). Both answer { ok, path } and refuse a taken name (409).
    if (path === '/api/files/mkdir' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const dir = resolveFsPath(project, body.dir || '', principal);
      if (!isInsideRoot(principal, project, dir)) return json(res, { ok: false, error: 'Invalid path' }, 403);
      if (!mayChange(principal, project, join(dir, String(body.name ?? '')))) return json(res, { ok: false, error: 'Invalid path' }, 403);
      const { status, ...r } = makeFolder(dir, body.name);
      return json(res, r, status || 200);
    }

    if (path === '/api/files/rename' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const src = resolveFsPath(project, body.file || '', principal, { link: true });
      if (!mayChange(principal, project, src, { link: true })) return json(res, { ok: false, error: 'Invalid path' }, 403);
      if (!mayChange(principal, project, join(dirname(src), String(body.name ?? '')), { link: true })) return json(res, { ok: false, error: 'Invalid path' }, 403);
      const { status, ...r } = renameItem(src, body.name, { protect: [project.path, fsRootFor(principal, project)] });
      return json(res, r, status || 200);
    }

    if (path === '/api/files/download' && req.method === 'GET') {
      const alias = url.searchParams.get('project');
      const relFile = url.searchParams.get('file') || '';
      const project = getProject(alias);
      if (!project) { res.writeHead(404); res.end('Project not found'); return; }
      const fullPath = resolveFsPath(project, relFile, principal);
      if (!existsSync(fullPath)) { res.writeHead(404); res.end('File not found'); return; }
      try {
        const st = statSync(fullPath);
        if (st.isDirectory()) { res.writeHead(400); res.end('Cannot download directory'); return; }
        // A pipe or a device would never end, or never start.
        if (!st.isFile()) { res.writeHead(400); res.end('Not a plain file'); return; }
        const fname = basename(fullPath);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': contentDisposition('attachment', fname),
          'Content-Length': st.size,
        });
        sendFile(fullPath, res);
      } catch (err) { res.writeHead(500); res.end(err.message); }
      return;
    }

    if (path === '/api/files/download-link' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' });
      const fullPath = resolveFsPath(project, body.file || '', principal);
      if (!existsSync(fullPath)) return json(res, { ok: false, error: 'File not found' });
      const tok = shareFile(fullPath, 5); // 5 min expiry
      const dlUrl = '/dl/' + tok;
      return json(res, { ok: true, url: dlUrl });
    }

    if (path === '/api/files/upload' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const relDir = body.dir || '.';
      const targetDir = resolveFsPath(project, relDir, principal);
      if (!mayChange(principal, project, targetDir)) return json(res, { ok: false, error: 'Invalid path' }, 403);
      // An empty file is data '' (FI9); only a missing data is incomplete.
      if (!body.name || typeof body.data !== 'string') return json(res, { ok: false, error: 'Missing name or data' }, 400);
      try {
        if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true });
        const filePath = join(targetDir, basename(body.name));
        if (!mayChange(principal, project, filePath)) return json(res, { ok: false, error: 'Invalid path' }, 403);
        const buf = Buffer.from(body.data, 'base64');
        // A folder with that name is no file to replace: said as such, without code exists, so nobody is
        // asked to replace it (F210).
        let isFolder = false; try { isFolder = statSync(filePath).isDirectory(); } catch { /* not there */ }
        if (isFolder) return json(res, { ok: false, code: 'folder', error: `A folder is already called “${basename(body.name)}”` }, 409);
        // fresh (files-guard): never over a file that is there, even one the client has not listed (F69).
        if (body.fresh === true) {
          try { writeFileSync(filePath, buf, { flag: 'wx' }); }
          catch (e) { if (e.code === 'EEXIST') return json(res, { ok: false, code: 'exists', error: `“${basename(body.name)}” is already there` }, 409); throw e; }
        } else writeFileSync(filePath, buf);
        return json(res, { ok: true, size: buf.length });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    // Reveal a file in the machine's file manager, or open it with its default
    // program. Only for the owner, and only when the page is on the same
    // machine as this server (see local-shell.js): anywhere else the window
    // would open where nobody can see it.
    if (path === '/api/files/shell' && req.method === 'POST') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not available' }, 403);
      if (!isLocalDesktopRequest(req)) return json(res, { ok: false, error: 'Only available when Crundi runs on the computer you are using.' }, 403);
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const fullPath = resolveFsPath(project, body.file || '', principal);
      if (!existsSync(fullPath)) return json(res, { ok: false, error: 'Not found' }, 404);
      const act = body.act === 'open' ? 'open' : 'reveal';
      let isDir = false; try { isDir = statSync(fullPath).isDirectory(); } catch { /* treated as a file */ }
      return json(res, await runShell(act, fullPath, { isDir }));
    }

    // Move or copy files and folders into a folder (drag and drop, cut / copy
    // / paste in the Files tab). Every path, source and destination, has to be
    // inside what this caller may touch; what is safe to do to the disk is
    // decided in file-transfer.js (nothing overwritten, no folder into itself).
    // ─── What's new (see whatsnew.js, and app/vendor/whatsnew/<version>/) ───
    // The steps this install has not been shown, decided here so that a page
    // cannot ask for an edition it should not get (a dev one on production).
    // The owner only: a collaborator sees one project, not the app's news.
    if (path === '/api/whatsnew' && req.method === 'GET') {
      if (isConfined(principal)) return json(res, { ok: true, version: APP_VERSION, steps: [] });
      try {
        const editions = whatsNew.listEditions(WHATSNEW_DIR);
        const state = whatsNew.loadState(WHATSNEW_STATE(), { usedBefore: true });
        const p = whatsNew.plan({ editions, current: APP_VERSION, channel: serverUpdate.getChannel(), state, all: url.searchParams.get('all') === '1' });
        return json(res, { ok: true, version: APP_VERSION, steps: p.steps, palette: whatsNew.PALETTE });
      } catch (err) { return json(res, { ok: false, error: err.message, steps: [] }); }
    }
    // The phone says what happened to an urgent alert (alert-user.js answer):
    // ringing (with its ring time), attended, dismissed, snoozed. The owner's
    // phone only.
    if (path === '/api/alerts/answer' && req.method === 'POST') {
      if (isConfined(principal)) return json(res, { ok: false, error: 'Not allowed' }, 403);
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch { body = {}; }
      return json(res, { ok: true, waiting: alerter.answer(body.alertId, { action: body.action, ringMs: body.ringMs, minutes: body.minutes }) });
    }
    if (path === '/api/whatsnew/seen' && req.method === 'POST') {
      if (isConfined(principal)) return json(res, { ok: true });
      try {
        whatsNew.markSeen(WHATSNEW_STATE(), { editions: whatsNew.listEditions(WHATSNEW_DIR), current: APP_VERSION, channel: serverUpdate.getChannel() });
        return json(res, { ok: true });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    if (path === '/api/files/transfer' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const op = body.op === 'move' ? 'move' : body.op === 'copy' ? 'copy' : '';
      if (!op) return json(res, { ok: false, error: 'Unknown operation' }, 400);
      const destDir = resolveFsPath(project, body.to || '.', principal);
      if (!mayChange(principal, project, destDir)) return json(res, { ok: false, error: 'Invalid destination' }, 403);
      const asked = Array.isArray(body.items) ? body.items : [];
      // More than a batch is refused, never cut (F72): the clients send batches of 200.
      if (asked.length > 200) return json(res, { ok: false, code: 'too-many', error: 'At most 200 items at a time' }, 400);
      const items = asked.map((f) => resolveFsPath(project, String(f || ''), principal, { link: true }));
      if (!items.length) return json(res, { ok: false, error: 'Nothing to ' + op }, 400);
      if (items.some((f) => !mayChange(principal, project, f, { link: true }) || !mayChange(principal, project, join(destDir, basename(f)), { link: true }))) return json(res, { ok: false, error: 'Invalid path' }, 403);
      try { return json(res, transferFiles({ sources: items, destDir, op, protect: [resolve(project.path), resolve(fsRootFor(principal, project))] })); }
      catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    if (path === '/api/files/delete' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const project = getProject(body.project);
      if (!project) return json(res, { ok: false, error: 'Project not found' }, 404);
      const fullPath = resolveFsPath(project, body.file || '', principal, { link: true });
      if (!mayChange(principal, project, fullPath, { link: true })) return json(res, { ok: false, error: 'Invalid path' }, 403);
      if (fullPath === resolve(project.path)) return json(res, { ok: false, error: 'Cannot delete project root' }, 403);
      // lstat: a link whose target is gone is still there to delete (FI12); the link goes, never its target.
      let lst = null;
      try { lst = lstatSync(fullPath); } catch { lst = null; }
      if (!lst) return json(res, { ok: false, error: 'Not found' }, 404);
      try {
        if (lst.isSymbolicLink()) unlinkSync(fullPath);
        else rmSync(fullPath, { recursive: true, force: true });
        return json(res, { ok: true });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    // ─── Media library ───

    // List media, enriched with link liveness. Filters: project, kind
    // (kanban/mindmap/unlinked) or an exact target (type + ids), and
    // includeGeneral (also show unlinked general items when scoped to a project).
    if (path === '/api/media/list' && req.method === 'GET') {
      const sp = url.searchParams;
      const project = sp.get('project') || null;
      let linkFilter = null;
      const kind = sp.get('kind');
      if (kind) linkFilter = { kind };
      else if (sp.get('linkType')) {
        const type = sp.get('linkType');
        if (type === 'task') linkFilter = { type: 'task', taskId: sp.get('taskId') };
        else if (type === 'todo') linkFilter = { type: 'todo', taskId: sp.get('taskId'), todoId: sp.get('todoId') };
        else if (type === 'node') linkFilter = { type: 'node', nodeId: sp.get('nodeId') };
      }
      // A collaborator sees their own project's media only: never the general shelf or another project's.
      if (isConfined(principal) && !project) return json(res, { ok: true, items: [] });
      const items = media.listMedia({
        project,
        includeGeneral: !isConfined(principal) && sp.get('includeGeneral') === '1',
        linkFilter,
      }).map(enrichMedia);
      return json(res, { ok: true, items });
    }

    // Upload media (base64). Optional project + link { type, ... }.
    if (path === '/api/media/upload' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (!body.name || !body.data) return json(res, { ok: false, error: 'Missing name or data' }, 400);
      let project = body.project || null;
      if (isConfined(principal) && (!project || aliasDenied(project))) return json(res, { ok: false, error: 'Unknown project' }, 403);
      // A link to a kanban task/todo forces the item's project to that task's
      // project; a node link forces it to the node's effective project.
      const link = body.link || null;
      try {
        if (link && (link.type === 'task' || link.type === 'todo') && project) {
          const r = kanban.getTask(project, link.taskId, { includeDeleted: true });
          if (!r.ok) return json(res, { ok: false, error: 'Linked task not found' }, 404);
        } else if (link && link.type === 'node') {
          const n = mindmap.getNode(link.nodeId);
          if (!n) return json(res, { ok: false, error: 'Linked idea not found' }, 404);
          project = n.effectiveProject || null;
          if (isConfined(principal) && (!project || aliasDenied(project))) return json(res, { ok: false, error: 'Linked idea not found' }, 404);
        }
        const buf = Buffer.from(body.data, 'base64');
        const r = media.addMediaFromBuffer({ name: body.name, buffer: buf, project, link });
        if (!r.ok) return json(res, r);
        broadcastMedia();
        return json(res, { ok: true, item: enrichMedia(r.item) });
      } catch (err) { return json(res, { ok: false, error: err.message }); }
    }

    if (path === '/api/media/delete' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (isConfined(principal)) {
        const it = media.getMedia(body.id);
        if (!it || !it.project || aliasDenied(it.project)) return json(res, { ok: false, error: 'Not found' }, 404);
      }
      const r = media.deleteMedia(body.id);
      if (r.ok) broadcastMedia();
      return json(res, r);
    }

    // Serve a media file's bytes. Auth is the normal session token (header or
    // ?token= query — so <img>/<video>/<iframe> tags work). ?download=1 forces a
    // download; otherwise it's served inline for in-app preview.
    if (path.startsWith('/api/media/raw/') && req.method === 'GET') {
      const id = path.slice('/api/media/raw/'.length);
      const item = media.getMedia(id);
      const fp = item && media.mediaFilePath(item);
      if (!item || !fp || !existsSync(fp)) { res.writeHead(404); res.end('Not found'); return; }
      if (isConfined(principal) && (!item.project || aliasDenied(item.project))) { res.writeHead(404); res.end('Not found'); return; }
      try {
        const st = plainFile(fp);
        if (!st) { res.writeHead(404); res.end('Not found'); return; }
        const download = url.searchParams.get('download') === '1';
        res.writeHead(200, {
          'Content-Type': download ? 'application/octet-stream' : item.mime,
          'Content-Length': st.size,
          'Content-Disposition': contentDisposition(download ? 'attachment' : 'inline', item.originalName),
          'Cache-Control': 'private, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        });
        sendFile(fp, res);
      } catch (err) { res.writeHead(500); res.end(err.message); }
      return;
    }

    // ─── Git (src/git-routes.js, on the engine in src/git/) ───
    if (path.startsWith('/api/git/') && await gitRoutes.handle(req, res, { path, url, principal, getProject, ownerProject: (a) => getProjectUnscoped(a) })) return;

    // ─── Internal MCP dispatch (from stdio MCP servers) ───
    // Cru's tools, called by Claude Code through voice/mcp-cru.js (the Claude
    // Code brain). Its own token, made at start: it reaches these tools only.
    if (path === '/api/voice/cli-tool' && req.method === 'POST') {
      const tok = String(req.headers['x-cru-token'] || '');
      // The owner's Cru and kid Cru each have their own token, and reach only their own tools.
      const same = (t) => tok.length === t.length && timingSafeEqual(Buffer.from(tok), Buffer.from(t));
      const brain = tok && same(voiceCli.token) ? voiceCli : tok && same(kidCli.token) ? kidCli : null;
      if (!brain) return json(res, { error: 'Invalid token' }, 403);
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, { isError: true, content: 'Bad request body' }, 400); }
      return json(res, await brain.callTool(String(body.tool || '').replace(/^mcp__cru__/, ''), body.args || {}));
    }
    if (path === '/api/mcp/call' && req.method === 'POST') {
      // Auth via internal API key (not user token) — or a collaborator's own.
      //
      // The internal key reaches every tool here, including secret_get and
      // secret_run, and it is written into each project's .mcp.json. A
      // collaborator's Claude has file access to its own working directory, so
      // handing it that key would hand it the secrets too. It gets a separate
      // key, and that key answers to a narrower list.
      const apiKey = req.headers['x-api-key'];
      const mcpCollabKey = apiKey && apiKey !== internalApiKey
        ? collaborators.identityByApiKey(apiKey) : null;
      if (apiKey !== internalApiKey && !mcpCollabKey) return json(res, { error: 'Invalid API key' }, 403);
      const body = JSON.parse(await readBody(req));
      if (!body.tool) return json(res, { ok: false, error: 'Missing tool name' }, 400);
      const a = body.args = (body.args || {});

      // Workers: the owner's chats only, never a collaborator's.
      if (body.tool === 'worker_list' || body.tool === 'worker_run' || body.tool === 'worker_job') {
        if (mcpCollabKey) return json(res, { ok: false, error: 'Workers are not available to collaborator chats.' }, 403);
        if (body.tool === 'worker_list') return json(res, workers.mcpList());
        if (body.tool === 'worker_job') return json(res, await workers.mcpJob(a));
        const proj = a.alias ? getProjectUnscoped(String(a.alias)) : null;
        if (!proj || !proj.path) return json(res, { ok: false, error: 'worker_run needs a chat in a project.' });
        const chatId = String(a.sessionId || '');
        // The card goes in as soon as the job has an id, before worker_run waits.
        const onStarted = (jobId) => {
          if (!chatId || !claudeUi || !claudeUi.has || !claudeUi.has(chatId)) return;
          const v = jobCardView(jobId);
          const r = v && claudeUi.addCard(chatId, v);
          if (r && r.ok) jobCards.set(jobId, { chatId, entryId: r.entryId, last: 0, timer: null });
        };
        try { return json(res, await workers.mcpRun(a, { projectPath: proj.path, chatId, onStarted })); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }

      // Homepool: the owner's chats only, each within the key the owner gave
      // it (or approved). Which chat is asking is proven by its chat token.
      if (HOMEPOOL_MCP_TOOLS.includes(body.tool)) {
        if (mcpCollabKey) return json(res, { ok: false, error: 'Homepool is not available to collaborator chats.' }, 403);
        try { return json(res, await homepool.mcp(body.tool, a)); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }

      // The browser drawer's tabs on a homepool network go out through the
      // owner's PC browser key: a chat uses them only once he approved it
      // (browser-gate.js: asks him first, refuses this PC's own networks).
      if (String(body.tool).startsWith('browser_')) {
        const refused = await gateBrowserCall({ tool: body.tool, args: a, collaborator: !!mcpCollabKey, homepool, browser: browserMod });
        if (refused) return json(res, refused);
      }

      let mcpAllowedProjects = null;
      if (mcpCollabKey) {
        if (!COLLABORATOR_MCP_TOOLS.has(body.tool)) {
          return json(res, { ok: false, error: `"${body.tool}" is not available on this project.` }, 403);
        }
        // Their own projects, whatever alias the caller put in the args. The
        // alias is a client-supplied default from .mcp.json, never a check.
        const allowed = collaborators.accessesOf(mcpCollabKey).map(c => c.project);
        const want = String(a.alias || '').toLowerCase();
        if (!want) a.alias = allowed[0];
        else if (!allowed.includes(want)) {
          return json(res, { ok: false, error: 'Unknown project' }, 403);
        }
        // Services they register must belong to the project too, or a
        // collaborator could attach a process to somebody else's.
        if (a.project && !allowed.includes(String(a.project).toLowerCase())) {
          return json(res, { ok: false, error: 'Unknown project' }, 403);
        }
        mcpAllowedProjects = allowed;
        // The browser drawer is the owner's own browser in the desktop app,
        // signed in as them: not something a collaborator's Claude may drive.
        a._noDrawer = true;
        // On the server, wherever it asks: a page on one of the owner's PCs would be in his network, and at his desk.
        if (body.tool === 'browser_open') { a.on = 'server'; a.by = mcpCollabKey; }
        // Every browser tool but these two names its browser by key, and a key can name any project's.
        if (String(body.tool).startsWith('browser_') && !['browser_open', 'browser_list'].includes(body.tool) && !theirBrowser(mcpCollabKey, allowed, a.key)) {
          return json(res, { ok: false, error: `No browser found with key '${String(a.key || '')}'.` }, 403);
        }
        if ((body.tool === 'browser_open' || body.tool === 'browser_navigate') && a.url && !isWebAddress(a.url)) {
          return json(res, { ok: false, error: 'Only a web address (http or https) can be opened here.' }, 403);
        }
        // An idea is named by its id alone, whosever it is.
        if (String(body.tool).startsWith('mindmap_') && [a.id, a.parentId].some(id => id && !allowed.includes(mindmap.projectOfNode(id)))) {
          return json(res, { ok: false, error: 'No such idea in this project' }, 403);
        }
        // Service keys are `alias:name` and can name any project's service.
        if (['start_service', 'stop_service', 'restart_service', 'get_service_logs', 'delete_service'].includes(body.tool)
            && !allowed.includes(String(a.key || '').split(':')[0].toLowerCase())) {
          return json(res, { ok: false, error: 'No such service' }, 403);
        }
        // Deleting: only a service this person registered.
        if (body.tool === 'delete_service') {
          const owned = getRegistered(String(a.key || ''));
          if (!owned || !owned.createdBy || owned.createdBy !== mcpCollabKey) {
            return json(res, { ok: false, error: 'You can only delete services you created.' }, 403);
          }
        }
        // Registering runs a command outside every sandbox this session has.
        if (body.tool === 'register_service') {
          const inv = collaborators.accessesOf(mcpCollabKey).find(c => c.project === String(a.alias).toLowerCase());
          const home = inv ? resolve(inv.worktreePath) : '';
          // Their worktree or any folder inside it; a relative cwd ("frontend")
          // is taken from the worktree, not from the server's directory.
          const want = a.cwd ? (home ? resolve(home, String(a.cwd)) : '') : home;
          if (!home || !(want === home || want.startsWith(home + sep))) {
            return json(res, { ok: false, error: 'A service must run inside your own working folder.' }, 403);
          }
          if (!a.name || !a.command) return json(res, { ok: false, error: 'name and command are required' }, 400);
          // Refuse now, with the reason, what the registry would refuse after
          // the owner had already approved — so Claude can fix it and ask again.
          const chk = checkRegistration({ alias: inv.project, name: a.name, cwd: want, command: a.command });
          if (!chk.ok) return json(res, { ok: false, error: `${chk.error}. Nothing was sent to the owner; fix it and try again.` }, 400);
          // The chat that asked, so it hears the owner's answer.
          const askingChat = claudeUi && claudeUi.collaboratorSessionFor
            ? claudeUi.collaboratorSessionFor(mcpCollabKey, String(a.sessionId || ''), inv.project) : '';
          const rec = approvals.add({
            kind: 'service',
            collabKey: mcpCollabKey,
            name: inv.name,
            project: inv.project,
            title: `Run a service in ${folderWords(inv.project)}: ${a.name}`,
            detail: `${reservedPortNote(a.command)}command: ${a.command}\ncwd: ${want}`,
            payload: { alias: inv.project, name: a.name, command: a.command, cwd: want, stopCommand: a.stopCommand || '', sessionId: askingChat },
          });
          broadcastApprovals();
          return json(res, {
            ok: false, pendingApproval: true, requestId: rec.id,
            error: 'Sent to the project owner for approval. The service will be registered once they approve it; nothing runs until then. Tell the user this is waiting on the owner.',
          });
        }

        // ─── Ask the owner to run a command ───
        //
        // For the things the sandbox rightly refuses (sudo, system packages,
        // anything outside the worktree). Nothing runs here: it becomes an
        // approval showing the exact command and folder, and only the owner's
        // "Run" executes it. The owner reading the command is the safeguard, so
        // the request itself needs no further proof of who asked.
        if (body.tool === 'request_owner_command') {
          const command = String(a.command || '').trim();
          if (!command) return json(res, { ok: false, error: 'command is required' }, 400);
          const invs = collaborators.accessesOf(mcpCollabKey);
          const inv = invs.find(c => c.project === String(a.alias || '').toLowerCase()) || invs[0] || null;
          if (!inv) return json(res, { ok: false, error: 'Unknown project' }, 403);
          // The chat to post the output into: the one this request came from.
          const sessionId = claudeUi && claudeUi.collaboratorSessionFor
            ? claudeUi.collaboratorSessionFor(mcpCollabKey, String(a.sessionId || ''), inv.project) : '';
          if (!sessionId) return json(res, { ok: false, error: 'Could not tell which chat this came from.' }, 400);
          const base = resolve(inv.worktreePath);
          const cwd = a.cwd ? resolve(base, String(a.cwd)) : base;
          if (!existsSync(cwd)) return json(res, { ok: false, error: `No such folder: ${cwd}` }, 400);
          const reason = String(a.reason || '').slice(0, 500);
          const rec = approvals.add({
            kind: 'command',
            collabId: inv.id,
            collabKey: mcpCollabKey,
            name: inv.name,
            project: inv.project,
            sessionId,
            title: `Run a command for ${inv.project}`,
            detail: `$ ${command}\nin ${cwd}\n${reason ? `why: ${reason}\n` : ''}\nRuns OUTSIDE the sandbox as the server user (sudo works), for up to 10 minutes. Its output is posted into the collaborator's chat, so they will see it.`,
            payload: { command, cwd, sessionId },
          });
          broadcastApprovals();
          return json(res, {
            ok: true, pendingApproval: true, requestId: rec.id,
            message: 'Sent to the owner to review. If they run it, the output arrives in this chat as a new message starting with "[Crundi]". Tell the user it is waiting on the owner.',
          });
        }
      }

      // ─── A chat in a worktree (docs/build/next-4.md A) ───
      // Its alias is `<project>@<id>`. What belongs to the project (Kanban, the mind map, schedules, media,
      // widgets, secrets, factories, forwards) is asked under the project's alias; what belongs to the folder
      // (a service's folder, secret_run's, the project skills, the browser drawer's tabs, the worktree tools)
      // keeps it. The owner's only: a collaborator's alias was checked above and is never a worktree's.
      if (!mcpCollabKey) {
        const folderTool = ['register_service', 'secret_run', 'skill_list', 'skill_get', 'skill_install', 'skill_delete'].includes(body.tool)
          || String(body.tool).startsWith('browser_') || String(body.tool).startsWith('worktree_');
        if (!folderTool) {
          if (a.alias && isWorktreeAlias(a.alias)) a.alias = baseAlias(a.alias);
          if (a.project && typeof a.project === 'string' && isWorktreeAlias(a.project)) a.project = baseAlias(a.project);
        }
      }

      // ─── worktree_list / worktree_create / worktree_remove (docs/worktrees.md) ───
      // The owner's chats only: not in COLLABORATOR_MCP_TOOLS, so a collaborator's key was refused above.
      if (body.tool === 'worktree_list' || body.tool === 'worktree_create' || body.tool === 'worktree_remove') {
        if (mcpCollabKey) return json(res, { ok: false, error: `"${body.tool}" is not available on this project.` }, 403);
        const chatAlias = String(a.chatAlias || a.alias || '').toLowerCase();
        try {
          if (body.tool === 'worktree_list') return json(res, await worktrees.list(String(a.project || chatAlias)));
          if (body.tool === 'worktree_create') return json(res, await worktrees.create({ project: String(a.project || chatAlias), branch: a.branch, from: a.from }));
          const sess = a.sessionId && claudeUi && claudeUi.meta ? claudeUi.meta(String(a.sessionId)) : null;
          const base = (sess && sess.cwd) || (getProjectUnscoped(chatAlias) || {}).path || '';
          const target = a.path ? worktrees.byPath(base ? resolve(base, String(a.path)) : String(a.path)) : null;
          if (!target) return json(res, { ok: false, code: 'not-found', error: 'No worktree of a project here has that folder. worktree_list gives their folders.' });
          if (sess && within(target.dir, sess.cwd)) return json(res, { ok: false, code: 'own', error: 'A chat cannot remove the worktree it runs in' });
          // Never forced, and never an unmerged branch: with anything to lose it refuses and lists it.
          return json(res, await worktrees.remove({ alias: target.alias, force: false, deleteBranch: a.delete_branch === true, from: chatAlias }));
        } catch (e) { return json(res, withoutToken(wtFailure(e).body)); } // no token to a chat (server review F15)
      }

      // ─── show_image / show_video / show_audio / show_file: drawn in the chat ───
      // Owner chats only. The files are read as the Crundi user, which is why a
      // collaborator's sandboxed Claude is not offered these: they would be a
      // way to look at, or take, any file on the machine.
      if (['show_image', 'show_video', 'show_audio', 'show_file'].includes(body.tool)) {
        const kind = body.tool.slice(5);
        const sid = String(a.sessionId || '');
        if (!sid || !claudeUi || !claudeUi.has(sid)) {
          const instead = kind === 'image' ? 'send_photo_to_user' : 'send_file_to_user';
          return json(res, { ok: false, error: `${body.tool} only works in a Crundi chat (UI mode). Use ${instead} to reach the person on Telegram.` });
        }
        const items = [];
        if (a.path) items.push({ path: String(a.path), caption: a.caption });
        for (const p of (Array.isArray(a.paths) ? a.paths : [])) items.push(typeof p === 'string' ? { path: p } : { path: String((p && p.path) || ''), caption: p && p.caption });
        let r;
        try { r = chatMedia.addMedia(sid, kind, items); }
        catch (err) { r = { ok: false, error: err.message }; }
        if (!r.ok) return json(res, r);
        const NOTE = {
          image: 'Shown to the person in this chat, under this call. They can tap one to enlarge it. Do not describe it at length; say what to look at.',
          video: 'Shown to the person in this chat as a player, under this call. Say what to watch for; do not narrate it.',
          audio: 'Shown to the person in this chat as a player, under this call.',
          file: 'Offered to the person in this chat as a download, under this call. It downloads the file as it is when they take it, so do not delete or overwrite it. Say what it is in a line.',
        };
        return json(res, {
          ok: true, shown: r.items.length, items: r.items,
          ...(a.caption && items.length > 1 ? { caption: String(a.caption).slice(0, 300) } : {}),
          note: NOTE[kind],
        });
      }

      // ─── speak: said aloud to whoever listens to this chat in voice mode ───
      if (body.tool === 'speak') {
        const sid = String(a.sessionId || '');
        if (!sid || !claudeUi || !claudeUi.has(sid)) return json(res, { ok: false, error: 'speak only works in a Crundi chat (UI mode).' });
        const r = claudeUi.voiceSay(sid, a.text);
        return json(res, r.ok ? { ok: true, note: 'Said aloud where the person listens to this chat in voice mode. Keep the written answer in the chat as usual.' } : r);
      }

      // ─── show_embed: a web address or Claude's own HTML, framed in the chat ───
      // Nothing is read from disk, so there is no file to leak; what it frames
      // runs in a sandboxed frame that cannot reach the page around it.
      if (body.tool === 'show_embed') {
        const sid = String(a.sessionId || '');
        if (!sid || !claudeUi || !claudeUi.has(sid)) return json(res, { ok: false, error: 'show_embed only works in a Crundi chat (UI mode). Send the link as text instead.' });
        let r;
        try { r = chatMedia.addEmbed(sid, { url: a.url, html: a.html, title: a.title, caption: a.caption, height: a.height }); }
        catch (err) { r = { ok: false, error: err.message }; }
        if (!r.ok) return json(res, r);
        const it = r.items[0];
        const note = it.name && !it.url
          ? 'Shown to the person in this chat, in a sandboxed frame under this call. It runs by itself: it cannot read files or call Crundi. Say what it is in a line.'
          : it.known
            ? `Embedded from ${it.provider} in this chat, under this call. Some posts and videos cannot be embedded (private, age-restricted, or the owner turned it off); the person has an Open link either way.`
            : 'Framed in this chat, under this call. This site is not one Crundi knows how to embed, and many sites refuse to be framed: if it shows blank, the person still has an Open link. Do not claim it is visible.';
        return json(res, { ok: true, shown: 1, items: r.items, note });
      }

      // ─── rename_chat: Claude names the chat or terminal it is running in ───
      // Owner only (not in COLLABORATOR_MCP_TOOLS). The bridge says which
      // session it belongs to; a caller cannot name one it is not in, because
      // the id comes from the process's own environment, not from Claude.
      if (body.tool === 'rename_chat') {
        const t = cleanAutoTitle(a.title);
        if (!t.ok) return json(res, t);
        const l = cleanLongTitle(a.long);
        if (!l.ok) return json(res, l);
        // A long form that only repeats the short one adds nothing.
        const long = l.title && l.title.toLowerCase() !== t.title.toLowerCase() ? l.title : '';
        let r = null;
        if (a.sessionId && claudeUi && claudeUi.has(String(a.sessionId))) r = claudeUi.rename(String(a.sessionId), t.title, { auto: true, long });
        else if (a.terminalId && claudeTerminals) r = claudeTerminals.rename(String(a.terminalId), t.title, { auto: true, long });
        else return json(res, { ok: false, error: 'This session is not a Crundi chat or terminal, so there is nothing to rename. Carry on without it.' });
        if (r.ok) { broadcastState(); retitleLiveCards(); }
        return json(res, r);
      }

      // ─── factory_handoff: a factory employee finishing its step ───
      // Owner only (not in COLLABORATOR_MCP_TOOLS). Which chat is handing off
      // comes from the bridge's own environment, never from Claude.
      if (body.tool === 'factory_handoff') {
        if (!factoryRunner) return json(res, { ok: false, error: 'Factories are not available on this server.' });
        const { sessionId, ...payload } = a;
        try { return json(res, await factoryRunner.handoff(String(sessionId || ''), payload)); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }
      // The Director answering its team's permission requests.
      if (body.tool === 'factory_permission') {
        if (!factoryRunner) return json(res, { ok: false, error: 'Factories are not available on this server.' });
        try { return json(res, await factoryRunner.answerPermissions(String(a.sessionId || ''), a.decisions, { rules: a.rules, policy: a.policy })); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }
      if (body.tool === 'factory_tick') {
        if (!factoryRunner) return json(res, { ok: false, error: 'Factories are not available on this server.' });
        try { return json(res, await factoryRunner.tickFromManager(String(a.sessionId || ''), a.minutes)); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }
      if (body.tool === 'factory_message') {
        if (!factoryRunner) return json(res, { ok: false, error: 'Factories are not available on this server.' });
        try { return json(res, await factoryRunner.messageFromManager(String(a.sessionId || ''), a.employee, a.text, { interrupt: !!a.interrupt, hold: !!a.hold })); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }
      if (body.tool === 'factory_control') {
        if (!factoryRunner) return json(res, { ok: false, error: 'Factories are not available on this server.' });
        try { return json(res, await factoryRunner.controlFromManager(String(a.sessionId || ''), { action: a.action, reason: a.reason || '', limits: a.limits || null, mode: a.mode === 'now' ? 'now' : '', resumeOnReset: !!a.resumeOnReset, worker: String(a.worker || ''), edges: a.edges && typeof a.edges === 'object' ? a.edges : null, maxMinutes: a.maxMinutes, maxHandoffs: a.maxHandoffs })); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }
      if (body.tool === 'factory_status') {
        if (!factoryRunner) return json(res, { ok: false, error: 'Factories are not available on this server.' });
        try { return json(res, await factoryRunner.statusFor(String(a.sessionId || ''))); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }
      // The Director handing someone a one-off job, or acting on the person's word about the result.
      if (body.tool === 'factory_delegate' || body.tool === 'factory_result') {
        if (!factoryRunner) return json(res, { ok: false, error: 'Factories are not available on this server.' });
        try {
          return json(res, body.tool === 'factory_delegate'
            ? await factoryRunner.delegateJob(String(a.sessionId || ''), a.employee, a.task)
            : await factoryRunner.resultFromManager(String(a.sessionId || ''), a.action, a.note || ''));
        } catch (err) { return json(res, { ok: false, error: err.message }); }
      }

      // ─── Building factories from a chat or terminal (owner only) ───
      if (['factory_guide', 'factory_list', 'factory_get', 'factory_validate', 'factory_save', 'factory_start', 'factory_triggers'].includes(body.tool)) {
        try {
          switch (body.tool) {
            case 'factory_guide': return json(res, { ok: true, content: [{ type: 'text', text: FACTORY_GUIDE }] });
            case 'factory_list': return json(res, { ok: true, factories: factoryStore.listFactories(), templates: providedTemplates().map(t => ({ id: t.id, name: t.name, goodFor: t.goodFor, team: t.roster.map(r => r.name) })), note: 'Templates (tpl_…) are read-only starting points: factory_get one, change it, and factory_save it as a new factory.' });
            case 'factory_get': {
              const tpl = String(a.id || '').startsWith('tpl_') ? providedTemplates().find(x => x.id === a.id) : null;
              if (tpl) { const { id: _i, template: _t, ...def } = tpl; return json(res, { ok: true, template: true, factory: def, note: 'A provided template: save a changed copy with factory_save (no id).' }); }
              const r = factoryStore.getFactory(String(a.id || ''));
              return json(res, r ? { ok: true, factory: r.factory, validation: r.validation } : { ok: false, error: 'Factory not found. factory_list shows the ids.' });
            }
            case 'factory_validate': {
              if (!a.definition || typeof a.definition !== 'object') return json(res, { ok: false, error: 'Give the definition (see factory_guide).' });
              let knownWorkers = null;
              try { knownWorkers = workers.list().workers.map(w => ({ id: w.id, name: w.name })); } catch { knownWorkers = null; }
              const v = validateFactory(a.definition, { knownWorkers });
              return json(res, { ok: true, runnable: v.ok, errors: v.errors, warnings: v.warnings });
            }
            case 'factory_save': {
              if (!a.definition || typeof a.definition !== 'object') return json(res, { ok: false, error: 'Give the definition (see factory_guide).' });
              const r = a.id ? factoryStore.saveFactory(String(a.id), a.definition, { baseVersion: a.baseVersion }) : factoryStore.createFactory({ definition: a.definition });
              if (r.ok) { try { broadcastSSE('factories', { id: r.factory.id }); } catch { /* not up */ } }
              return json(res, r.ok ? { ok: true, id: r.factory.id, version: r.factory.version, runnable: r.validation.ok, errors: r.validation.errors, warnings: r.validation.warnings, note: 'Open it in the Factories tab to see and adjust the flow.' } : r);
            }
            case 'factory_start': {
              if (!factoryRunner) return json(res, { ok: false, error: 'Factories are not available on this server.' });
              const project = String(a.project || a.alias || '');
              if (!project) return json(res, { ok: false, error: 'Which project? Give project (its alias).' });
              const r = await factoryRunner.startRun({ project, factoryId: a.factoryId, cr: { title: a.title, sections: a.sections || {} }, mergeMode: a.mergeMode });
              return json(res, r.ok ? { ok: true, runId: r.run.id, managerChatId: r.run.managerChatId, note: 'Started. The person follows it in the project\'s Factory panel and the Director\'s chat.' } : { ok: false, error: r.error, ...(r.field ? { field: r.field } : {}), ...(r.missingSkills ? { missingSkills: r.missingSkills } : {}) });
            }
            case 'factory_triggers': {
              if (a.action === 'list') return json(res, { ok: true, triggers: factoryTriggers.list(a.project || a.alias ? { project: a.project || a.alias } : {}).map(publicTrigger) });
              if (a.action === 'delete') return json(res, factoryTriggers.remove(String(a.id || '')));
              if (a.action === 'save') {
                const t = { ...(a.trigger || {}) };
                if (!t.project) t.project = a.project || a.alias || '';
                const r = factoryTriggers.upsert(t);
                if (!r.ok) return json(res, r);
                const tr = publicTrigger(r.trigger);
                if (tr.kind !== 'webhook') return json(res, { ok: true, trigger: tr });
                const base = config.tlsDomain ? `https://${config.tlsDomain}` : '';
                const p2 = `/api/factory-hook/trigger/${tr.id}`;
                return json(res, { ok: true, trigger: tr, webhook: tr.webhook.auth === 'signature'
                  ? { url: base + p2, auth: 'signature', secret: tr.webhook.secret, header: tr.webhook.signatureHeader, timestampHeader: tr.webhook.timestampHeader || '', note: 'Sign the raw body with HMAC-SHA256 and this secret (hex, optionally "sha256=..."). With a timestamp header, sign "<timestamp>:<body>" (Grafana\'s form).' }
                  : { url: `${base}${p2}?key=${tr.webhook.key}`, auth: 'key', note: 'Or send the key as X-Crundi-Key or Authorization: Bearer <key>.' } });
              }
              return json(res, { ok: false, error: 'action is list, save or delete.' });
            }
          }
        } catch (err) { return json(res, { ok: false, error: err.message }); }
      }

      // ─── Widget tools (owner only: not in COLLABORATOR_MCP_TOOLS) ───
      if (body.tool.startsWith('widget_')) {
        try { return json(res, await widgetApi.handleMcp(body.tool, a) || { ok: false, error: `Unknown tool: ${body.tool}` }); }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }

      // ─── Kanban tools (project-scoped via args.alias) ───
      if (body.tool.startsWith('kanban_')) {
        const alias = a.alias;
        if (!alias) return json(res, { ok: false, error: 'No project context for kanban tool' });
        let r;
        switch (body.tool) {
          case 'kanban_list': r = { ok: true, board: enrichBoardWithMindmap(alias, kanban.getBoard(alias, { includeDeleted: !!a.includeDeleted })) }; break;
          case 'kanban_get_task': {
            r = kanban.getTask(alias, a.taskId, { includeDeleted: !!a.includeDeleted });
            if (r.ok) r.task.mindmapNodes = mindmap.getNodesForTask(alias, r.task.id);
            break;
          }
          case 'kanban_list_column': {
            r = kanban.getColumn(alias, a.status, { includeDeleted: !!a.includeDeleted });
            if (r.ok) r.tasks.forEach(t => { t.mindmapCount = mindmap.getNodesForTask(alias, t.id).length; });
            break;
          }
          case 'kanban_add_task': {
            const c = kanban.checkAddArgs(a);
            r = c.ok ? onBoard(!!mcpCollabKey, () => kanban.addTask(alias, c.task)) : c;
            break;
          }
          case 'kanban_update_task': r = onBoard(!!mcpCollabKey, () => kanban.updateTask(alias, a.taskId, { title: a.title, description: a.description, status: a.status })); break;
          case 'kanban_move_task':
            r = onBoard(!!mcpCollabKey, () => kanban.moveTask(alias, a.taskId, a.status, a.index));
            if (r.ok) { const gt = kanban.getTask(alias, a.taskId); notifyEvent('kanbanTask', `📋 Task "${gt.ok ? gt.task.title : a.taskId}" → ${a.status}${alias ? ` (${alias})` : ''}.`); }
            break;
          case 'kanban_delete_task': r = kanban.deleteTask(alias, a.taskId); break;
          case 'kanban_restore_task': r = onBoard(!!mcpCollabKey, () => kanban.restoreTask(alias, a.taskId)); break;
          case 'kanban_add_todo': r = kanban.addTodo(alias, a.taskId, a.text); break;
          case 'kanban_update_todo':
            r = kanban.updateTodo(alias, a.taskId, a.todoId, { text: a.text, done: a.done });
            if (r.ok && typeof a.done === 'boolean') notifyEvent('kanbanSubtask', `☑️ Subtask ${a.done ? 'completed' : 'reopened'}${alias ? ` (${alias})` : ''}.`);
            break;
          case 'kanban_delete_todo': r = kanban.deleteTodo(alias, a.taskId, a.todoId); break;
          case 'kanban_restore_todo': r = kanban.restoreTodo(alias, a.taskId, a.todoId); break;
          case 'kanban_history': r = { ok: true, history: kanban.getHistory(alias) }; break;
          default: return json(res, { ok: false, error: `Unknown kanban tool: ${body.tool}` }, 404);
        }
        const kanbanReadOnly = ['kanban_list', 'kanban_history', 'kanban_get_task', 'kanban_list_column'].includes(body.tool);
        if (r.ok && !kanbanReadOnly) broadcastKanban(alias);
        return json(res, r);
      }

      // ─── Mindmap tools (global; alias used as default project for links) ───
      if (body.tool.startsWith('mindmap_')) {
        let r;
        switch (body.tool) {
          case 'mindmap_list': r = { ok: true, mindmap: mindmap.getMindmap(a.alias || null, { compact: !!a.compact }) }; break;
          case 'mindmap_search': r = mindmap.searchMindmap(a.query, a.alias || null, a.limit); break;
          case 'mindmap_get_subtree': r = mindmap.getSubtree(a.id, a.alias || null); break;
          case 'mindmap_get_children': r = mindmap.getChildren(a.id || null, a.alias || null); break;
          case 'mindmap_get_ancestors': r = mindmap.getAncestors(a.id, a.alias || null); break;
          case 'mindmap_add_node':
            r = mindmap.addNode({ text: a.text, parentId: a.parentId, note: a.note, notes: a.notes, project: a.project || a.alias, taskId: a.taskId, todoId: a.todoId, scope: a.alias });
            if (r.ok) notifyEvent('mindmapAdd', `🧠 Idea added: "${String(a.text || '').slice(0, 60)}"${a.alias ? ` (${a.alias})` : ''}.`);
            break;
          case 'mindmap_update_node': r = mindmap.updateNode(a.id, { text: a.text, note: a.note, notes: a.notes }); break;
          case 'mindmap_add_note': r = mindmap.addNote(a.id, a.text); break;
          case 'mindmap_remove_note': r = mindmap.removeNote(a.id, a.index); break;
          case 'mindmap_move_node': r = mindmap.moveNode(a.id, a.parentId, a.index); break;
          case 'mindmap_link_node': r = mindmap.linkNode(a.id, { project: a.project || a.alias, taskId: a.taskId, todoId: a.todoId }); break;
          case 'mindmap_unlink_node': r = mindmap.unlinkNode(a.id); break;
          case 'mindmap_delete_node': {
            const gn = mindmap.getNode ? mindmap.getNode(a.id) : null;
            r = mindmap.deleteNode(a.id);
            if (r.ok) notifyEvent('mindmapDelete', `🧠 Idea deleted${gn && gn.text ? `: "${String(gn.text).slice(0, 60)}"` : ''}${a.alias ? ` (${a.alias})` : ''}.`);
            break;
          }
          default: return json(res, { ok: false, error: `Unknown mindmap tool: ${body.tool}` }, 404);
        }
        const mindmapReadOnly = ['mindmap_list', 'mindmap_search', 'mindmap_get_subtree', 'mindmap_get_children', 'mindmap_get_ancestors'].includes(body.tool);
        if (r.ok && !mindmapReadOnly && mcpCollabKey) mindmap.keepInProject(a.id, a.alias);
        if (r.ok && !mindmapReadOnly) broadcastMindmap();
        return json(res, r);
      }

      // ─── Schedule tools (strictly project-scoped via args.alias) ───
      if (body.tool.startsWith('schedule_')) {
        const alias = String(a.alias || '').toLowerCase();
        if (!alias) return json(res, { ok: false, error: 'No project context for schedule tool' });
        // For id-based ops, confirm the schedule belongs to THIS project.
        const ownsId = (id) => { const s = schedule.getSchedule(id); return s && String(s.project).toLowerCase() === alias ? s : null; };
        let r;
        switch (body.tool) {
          case 'schedule_list': r = { ok: true, schedules: schedule.listSchedules(alias) }; break;
          case 'schedule_get': r = ownsId(a.id) ? { ok: true, schedule: ownsId(a.id) } : { ok: false, error: 'Schedule not found in this project' }; break;
          case 'schedule_add':
            // project is forced to this project — agents can't target another.
            r = schedule.addSchedule({ name: a.name, when: a.when, action: a.action, conditions: a.conditions, enabled: a.enabled, webhook: a.webhook, project: alias });
            break;
          case 'schedule_update':
            if (!ownsId(a.id)) { r = { ok: false, error: 'Schedule not found in this project' }; break; }
            r = schedule.updateSchedule(a.id, { name: a.name, when: a.when, action: a.action, conditions: a.conditions, enabled: a.enabled, webhook: a.webhook });
            break;
          case 'schedule_set_enabled':
            r = ownsId(a.id) ? schedule.setEnabled(a.id, a.enabled !== false) : { ok: false, error: 'Schedule not found in this project' };
            break;
          case 'schedule_delete':
            r = ownsId(a.id) ? schedule.deleteSchedule(a.id) : { ok: false, error: 'Schedule not found in this project' };
            break;
          default: return json(res, { ok: false, error: `Unknown schedule tool: ${body.tool}` }, 404);
        }
        const schedReadOnly = ['schedule_list', 'schedule_get'].includes(body.tool);
        if (r.ok && !schedReadOnly) broadcastSSE('schedule', {});
        return json(res, r);
      }

      // ─── Media tools (strictly project-scoped via args.alias) ───
      if (body.tool.startsWith('media_')) {
        const alias = String(a.alias || '').toLowerCase();
        if (!alias) return json(res, { ok: false, error: 'No project context for media tool' });
        // MCP view: include the local on-disk path so an agent can open the file.
        const mcpView = (item) => {
          const e = enrichMedia(item);
          return { ...e, path: media.mediaFilePath(item) };
        };
        const ownsId = (id) => { const it = media.getMedia(id); return it && it.project === alias ? it : null; };
        let r;
        switch (body.tool) {
          case 'media_list':
            r = { ok: true, items: media.listMedia({ project: alias }).map(mcpView) };
            break;
          case 'media_get': {
            const it = ownsId(a.id);
            r = it ? { ok: true, item: mcpView(it) } : { ok: false, error: 'Media not found in this project' };
            break;
          }
          case 'media_add_path': {
            // Optional link to a task/todo/node in THIS project.
            let link = null;
            if (a.taskId && a.todoId) link = { type: 'todo', taskId: a.taskId, todoId: a.todoId };
            else if (a.taskId) link = { type: 'task', taskId: a.taskId };
            else if (a.nodeId) link = { type: 'node', nodeId: a.nodeId };
            if (link && (link.type === 'task' || link.type === 'todo')) {
              const t = kanban.getTask(alias, link.taskId, { includeDeleted: true });
              if (!t.ok) { r = { ok: false, error: 'Linked task not found in this project' }; break; }
            } else if (link && link.type === 'node') {
              const n = mindmap.getNode(link.nodeId);
              if (!n || (n.effectiveProject || null) !== alias) { r = { ok: false, error: 'Linked idea not found in this project' }; break; }
            }
            const add = media.addMediaFromPath({ path: a.path, name: a.name, project: alias, link });
            r = add.ok ? { ok: true, item: mcpView(add.item) } : add;
            break;
          }
          case 'media_delete':
            r = ownsId(a.id) ? media.deleteMedia(a.id) : { ok: false, error: 'Media not found in this project' };
            break;
          default: return json(res, { ok: false, error: `Unknown media tool: ${body.tool}` }, 404);
        }
        const mediaReadOnly = ['media_list', 'media_get'].includes(body.tool);
        if (r.ok && !mediaReadOnly) broadcastMedia();
        return json(res, r);
      }

      // ─── Claude usage (real, account-wide limits) ───
      if (body.tool === 'get_usage') {
        return json(res, withUsageNote(await usage.getUsageView({ force: !!a.force })));
      }

      // ─── Secret search (no approval — metadata only, never the value) ───
      if (body.tool === 'secret_search') {
        return json(res, { ok: true, results: secrets.searchSecrets(a.query || '') });
      }

      // ─── Secret access (requires user approval + PIN; blocks until then) ───
      // Both secret tools identify a secret the same way, so they resolve it the
      // same way rather than drifting apart.
      function resolveSecretMeta(args) {
        let meta = args.id ? secrets.getSecretMeta(args.id) : null;
        if (!meta && args.name) {
          const byName = secrets.searchSecrets(args.name)
            .filter(x => x.name.toLowerCase() === String(args.name).toLowerCase());
          if (byName.length > 1) {
            return { error: `Multiple secrets named "${args.name}" — pass the id instead.`, matches: byName };
          }
          meta = byName[0] || null;
        }
        if (!meta) return { error: 'Secret not found. Use secret_search to find the right name/id.' };
        return { meta };
      }

      if (body.tool === 'secret_get') {
        // Resolve which secret: by id, else by exact (case-insensitive) name.
        let meta = a.id ? secrets.getSecretMeta(a.id) : null;
        if (!meta && a.name) {
          const byName = secrets.searchSecrets(a.name)
            .filter(s => s.name.toLowerCase() === String(a.name).toLowerCase());
          if (byName.length > 1) {
            return json(res, { ok: false, error: `Multiple secrets named "${a.name}" — call secret_get with the id instead.`, matches: byName });
          }
          meta = byName[0] || null;
        }
        if (!meta) return json(res, { ok: false, error: 'Secret not found. Use secret_search to find the right name/id.' });

        const result = await waitForSecretApproval({
          secretId: meta.id,
          secretName: meta.name,
          projectAlias: a.alias || '',
          reason: a.reason || '',
          sessionId: String(a.sessionId || ''),
        });
        return json(res, result);
      }

      // ─── Run a command with a secret, without ever revealing it ───
      if (body.tool === 'secret_run') {
        const meta = resolveSecretMeta(a);
        if (meta.error) return json(res, { ok: false, error: meta.error, matches: meta.matches });
        const envName = a.envName || 'SECRET';
        if (!isValidEnvName(envName)) {
          return json(res, { ok: false, error: `"${envName}" is not a valid environment variable name.` });
        }
        const command = String(a.command || '').trim();
        if (!command) return json(res, { ok: false, error: 'No command given.' });

        // From a factory run's chat, a secret on the factory's list that the
        // person unlocked at the start runs without a PIN: for the Director and
        // the Gatekeeper at once, for anyone else once the Gatekeeper or the
        // Director approves. Anything else asks the person, as always.
        const sid = String(a.sessionId || '');
        const auth = await authoriseSecretUse({
          runner: factoryRunner, chatId: sid, secret: { id: meta.meta.id, name: meta.meta.name },
          command, envName, reason: a.reason || '',
          decrypt: (id, pin) => secrets.decryptSecret(id, pin),
          // A secret pre-authorised for this chat answers for the person
          // (after a factory's own team has had its say).
          askPerson: preauthorisedAsk({
            vault: chatSecrets, chatId: sid, secretId: meta.meta.id,
            decrypt: (id, pin) => secrets.decryptSecret(id, pin),
            onRevoked: (chatId) => broadcastChatSecrets(chatId),
            askPerson: ({ keepPin }) => waitForSecretApproval({
            secretId: meta.meta.id,
            secretName: meta.meta.name,
            projectAlias: a.alias || '',
            reason: a.reason || '',
            sessionId: sid,
            kind: 'run',
            command,
            envName,
            keepPin,
            }),
          }),
        });
        if (!auth.ok) return json(res, { ok: false, error: auth.error });
        const value = auth.value;

        // From here the plaintext exists only in this call frame and the child's
        // environment. It is never returned, logged, or put in the response.
        const cwd = a.cwd || (a.alias ? (getProject(a.alias)?.path || undefined) : undefined);
        const run = await runWithSecret({
          command, value, envName, cwd,
          timeoutMs: Math.min(Math.max(Number(a.timeoutMs) || 120000, 1000), 600000),
        });
        return json(res, {
          ok: run.ok, code: run.code, stdout: run.stdout, stderr: run.stderr,
          ...(run.error ? { error: run.error } : {}),
        });
      }

      // Built-in notification tools
      // alert_user: owner only (not in COLLABORATOR_MCP_TOOLS). The chat it is
      // about comes from the bridge's own environment, never from Claude.
      if (body.tool === 'alert_user') {
        const sid = String(a.sessionId || '');
        const term = sid && claudeUi ? claudeUi.list().find((x) => x.id === sid) : null;
        const chat = term && !term.collaborator
          ? { id: sid, title: term.longTitle || term.title || 'Chat', ...chatProject(term.project), mark: markOf(term.project || '', term.title) }
          : null;
        try {
          const r = await alerter.alert({ title: a.title, body: a.body, level: a.level }, chat ? { chat } : {});
          // Kept in Crundi's inbox too. (Without a phone it went through the
          // inbox already: see the alerter's deliver.)
          if (r.ok && r.delivered === 'phone') {
            try { inbox.add({ kind: 'alert', title: String(a.title || 'Alert'), text: String(a.body || ''), project: chat ? chat.project : '', chatId: chat ? chat.id : '', chatTitle: chat ? chat.title : '' }); }
            catch (err) { console.warn('[inbox] could not keep the alert:', err.message); }
          }
          // An alert that rings: wait for the person's answer (or the end of
          // the ring time) and give it to the caller.
          if (!r.ok || !r.alertId) return json(res, r);
          const { alertId, note, ...rest } = r;
          const w = await alerter.waitForAnswer(alertId);
          return json(res, { ...rest, ...w, note: describeAnswer(w) });
        }
        catch (err) { return json(res, { ok: false, error: err.message }); }
      }

      // Messages, pictures and files for the owner: Crundi's inbox first, then
      // copies to the channels that are on (Telegram attaches the picture or
      // the file itself). They used to go only to the Telegram bot, so without
      // it they reached nobody. The chat they come from is the bridge's own
      // (CRUNDI_CHAT_ID), never Claude's say.
      if (body.tool === 'send_message_to_user' || body.tool === 'send_photo_to_user' || body.tool === 'send_file_to_user'
          || body.tool === 'send_window_screenshot_to_user' || body.tool === 'send_display_screenshot_to_user') {
        const sid = String(a.sessionId || '');
        const term = sid && claudeUi ? claudeUi.list().find((x) => x.id === sid) : null;
        const chat = term && !term.collaborator
          ? { id: sid, title: term.longTitle || term.title || 'Chat', ...chatProject(term.project), mark: markOf(term.project || '', term.title) }
          : null;
        try {
          if (body.tool === 'send_message_to_user') return json(res, await ownerMsg.sendMessage(a, { chat }));
          if (body.tool === 'send_photo_to_user') return json(res, await ownerMsg.sendPhoto(a, { chat }));
          if (body.tool === 'send_file_to_user') return json(res, await ownerMsg.sendFile(a, { chat, shareUrl: (p) => getFileShareUrl(shareFile(p)) }));
          // A screenshot: captured by the machine's own tools, then sent as a picture.
          if (!mcpDispatch) return json(res, { ok: false, error: 'Screen capture is not available on this server.' });
          const cap = await mcpDispatch(body.tool === 'send_window_screenshot_to_user' ? 'capture_window' : 'capture_display', a);
          if (!cap || !cap.ok || !cap.data) return json(res, { ok: false, error: (cap && cap.error) || 'Could not capture the screen' });
          return json(res, await ownerMsg.sendPhoto({ data: cap.data, caption: body.tool === 'send_window_screenshot_to_user' ? 'Screenshot of a window' : 'Screenshot of the screen' }, { chat }));
        } catch (err) {
          return json(res, { ok: false, error: err.message });
        }
      }

      // Service tools
      if (body.tool === 'list_services') {
        const svcs = getAllServiceStatus();
        return json(res, { ok: true, services: mcpAllowedProjects
          ? svcs.filter(x => mcpAllowedProjects.includes(String(x.alias || '').toLowerCase()))
          : svcs });
      }
      if (body.tool === 'start_service') {
        return json(res, startService(body.args?.key));
      }
      if (body.tool === 'stop_service') {
        return json(res, stopService(body.args?.key));
      }
      if (body.tool === 'restart_service') {
        return json(res, restartService(body.args?.key));
      }
      if (body.tool === 'delete_service') {
        return json(res, deleteService(body.args?.key));
      }
      if (body.tool === 'get_service_logs') {
        return json(res, { ok: true, logs: getServiceLogs(body.args?.key, body.args?.lines || 50) });
      }
      if (body.tool === 'register_service') {
        const svcAlias = body.args?.alias || 'default';
        const r = registerService({
          alias: svcAlias,
          name: body.args?.name,
          command: body.args?.command,
          // As POST /api/services: no cwd means the project's folder (F13).
          cwd: body.args?.cwd || getProject(svcAlias)?.path || '',
          stopCommand: body.args?.stopCommand,
        });
        return json(res, r);
      }
      if (body.tool === 'enable_tunnel') {
        const r = startTunnel(body.args?.key, body.args?.port);
        return json(res, r);
      }
      if (body.tool === 'disable_tunnel') {
        stopTunnel(body.args?.key);
        return json(res, { ok: true });
      }

      // Asking the owner to run a command only makes sense from an outside
      // collaborator's chat; the owner's own chats can simply run it.
      if (body.tool === 'request_owner_command' && !mcpCollabKey) {
        return json(res, { ok: false, error: 'Only used in an outside collaborator\'s chat.' });
      }

      // ─── Forwards ───
      // A tunnel was the only way to expose a port from here, which meant the
      // one route that needs no extra process and serves on this server's own
      // certificate was unreachable to an agent.
      if (body.tool === 'list_forwards') {
        return json(res, { ok: true, forwards: forwards.list(), domain: forwards.baseDomain(), options: forwards.options() });
      }
      if (body.tool === 'add_forward') {
        const a = body.args || {};
        if (a.mode !== 'path' && !forwards.baseDomain()) {
          return json(res, {
            ok: false,
            error: 'No domain is configured for subdomain forwards. Use mode "path", or set TLS_DOMAIN / FORWARD_DOMAIN.',
          });
        }
        const r = forwards.add({
          name: a.name, port: a.port, mode: a.mode,
          // Public means no Crundi sign-in. Explicit, and never the default.
          isPublic: !!a.public, description: a.description,
          // The chat's project: collaborators on it may open this forward.
          project: a.alias && getProjectUnscoped(String(a.alias)) ? String(a.alias) : '',
        });
        return json(res, r);
      }
      if (body.tool === 'remove_forward') {
        return json(res, forwards.remove(body.args?.host));
      }

      // ─── Skills ───
      // Owner chats only: COLLABORATOR_MCP_TOOLS does not list these, so a
      // collaborator's key was turned away above. scope is "global" (every
      // project, the default), "project" (the chat's own), or a project alias.
      if (body.tool === 'skill_list' || body.tool === 'skill_get' || body.tool === 'skill_install' || body.tool === 'skill_delete') {
        const a = body.args || {};
        const want = String(a.scope || 'global').trim().toLowerCase();
        const scope = want === 'global' || want === 'synced' ? want
          : 'project:' + (want === 'project' ? String(a.alias || '').toLowerCase() : want.replace(/^project:/, ''));
        if (body.tool === 'skill_list') {
          const all = skills.list();
          const only = a.scope ? all.skills.filter(s => s.scope === scope) : all.skills;
          return json(res, {
            ok: true,
            skills: only.map(s => ({ name: s.name, scope: s.scope, description: s.description, files: s.files, kind: s.origin, readOnly: s.readOnly, problem: s.problem || undefined, source: s.source || undefined })),
            scopes: all.scopes.map(x => ({ scope: x.id, path: x.path })),
          });
        }
        if (!a.name && body.tool !== 'skill_install') return json(res, { ok: false, error: 'Missing skill name' });
        if (body.tool === 'skill_get') {
          if (a.path) return json(res, skills.readFile(scope, a.name, a.path));
          const d = skills.get(scope, a.name);
          if (!d.ok) return json(res, d);
          const md = skills.readFile(scope, a.name, 'SKILL.md');
          return json(res, { ...d, skillMd: md.ok ? md.text : undefined });
        }
        if (body.tool === 'skill_delete') return json(res, skills.remove(scope, a.name));
        // skill_install
        const opts = { name: a.name || '', overwrite: !!a.overwrite };
        if (a.url) {
          const r = await skillsGithub.installFromLink(scope, String(a.url), { ...opts, skill: a.skill || '', all: !!a.all });
          if (r.choose) r.error += ' Call skill_install again with skill set to one of the names in skills, or all:true.';
          return json(res, r);
        }
        if (a.update) return json(res, await skillsGithub.update(scope, String(a.update), { force: !!a.overwrite }));
        if (a.path) return json(res, skills.installFromPath(scope, String(a.path), opts));
        if (typeof a.content === 'string' && a.content) {
          return json(res, skills.install(scope, { ...opts, filename: (a.name || 'SKILL') + '.md', data: Buffer.from(a.content, 'utf8') }));
        }
        return json(res, { ok: false, error: 'Give url (a GitHub link or an npx skills add line), path (a skill folder, .zip, .skill or SKILL.md on this machine) or content (the text of a SKILL.md)' });
      }

      // Delegate to external dispatch handler (for browser, screenshots, etc.)
      if (mcpDispatch) {
        try {
          if (!mcpCollabKey) delete (body.args || {}).by;   // whose a browser is, is said here and not by the caller
          const result = await mcpDispatch(body.tool, body.args || {});
          // Which PCs the owner has is not told to a collaborator's Claude.
          // Nor what he has open on them: the list is the one their page gets (GET /api/browsers).
          if (mcpCollabKey && body.tool === 'browser_list' && result) {
            for (const k of Object.keys(result)) if (!['ok', 'error', 'browsers'].includes(k)) delete result[k];
            result.browsers = (result.browsers || []).filter(b => theirBrowser(mcpCollabKey, mcpAllowedProjects || [], b.key));
          }
          return json(res, result);
        } catch (err) {
          return json(res, { ok: false, error: err.message });
        }
      }

      return json(res, { ok: false, error: `Unknown tool: ${body.tool}` }, 404);
    }

    json(res, { error: 'Not found' }, 404);
  }

  // ─── WebSocket: Terminal I/O ───

  function setupWebSocket() {
    wss = new WebSocketServer({ noServer: true });
    voiceWss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

    server.on('upgrade', (req, socket, head) => {
      // A forward's own WebSocket — hot reload, dev tooling, whatever the app
      // uses. Without this every dev server's HMR dies at the first hop, which
      // is the sort of thing you notice ten minutes later and blame elsewhere.
      const pathFwd = forwards.matchPath(req.url);
      if (pathFwd) {
        if (!mayReachForward(req, pathFwd.forward)) { socket.destroy(); return; }
        forwards.proxyUpgrade(pathFwd.forward, req, socket, head, pathFwd.upstreamPath);
        return;
      }

      const fwd = forwards.match(req.headers.host);
      if (fwd) {
        if (!mayReachForward(req, fwd)) { socket.destroy(); return; }
        forwards.proxyUpgrade(fwd, req, socket, head);
        return;
      }

      // A homepool node (signed in with its node key, not a Crundi login).
      if (homepool.handleUpgrade(req, socket, head)) return;
      // A worker's link (signed in with its worker key).
      if (workers.handleUpgrade(req, socket, head)) return;

      const url = new URL(req.url, 'http://localhost');
      // Live speech to text (voice/stream.js): the owner only.
      if (url.pathname === '/api/voice/listen') {
        const who = validateToken(req);
        if (!who || isConfined(who)) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        voiceWss.handleUpgrade(req, socket, head, (ws) => {
          ws.family = tokens.get(extractToken(req))?.familyId || '';   // the sign-in it goes with (revokeFamily)
          // An open voice screen: reports are said here.
          voiceListeners.add(ws);
          ws.on('close', () => voiceListeners.delete(ws));
          // Keyboard mode: no microphone and no Deepgram, only Cru's reports
          // and settings changes come down this socket.
          if (url.searchParams.get('keyboard') === '1') {
            try { ws.send(JSON.stringify({ type: 'ready', keyboard: true })); } catch { /* gone */ }
            ws.on('message', (data, isBinary) => { if (!isBinary && /"stop"/.test(String(data))) { try { ws.close(); } catch { /* gone */ } } });
            return;
          }
          voiceRelay(ws, {
            projects: allProjects().flatMap(p => [p.alias, p.name]),
            services: getAllServiceStatus().map(sv => sv.name),
            // The phone streams raw 16-bit PCM and says so; a browser sends WebM.
            audio: { encoding: url.searchParams.get('encoding'), sample_rate: url.searchParams.get('sample_rate') },
            // Small children pause longer: kid mode waits longer before sending.
            pauseMs: kidOn() ? (voiceSettings.getSettings().kidPauseMs || 3200) : voiceSettings.getSettings().pauseMs,
            // Each utterance's voice checked against the owner's (voice/speaker.js).
            speaker: voiceSpeaker,
          });
        });
        return;
      }
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      // An out-of-date client is turned away here as well, or the socket
      // would be the way round the gate on the HTTP routes.
      if (clientVersion.refusalFor(clientVersion.identifyClient(req))) {
        socket.write('HTTP/1.1 426 Upgrade Required\r\n\r\n');
        socket.destroy();
        return;
      }
      // Auth check
      if (!validateToken(req)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    });

    // Stream server logs to all WebSocket clients that opt in
    const logSubscribers = new Set();
    if (onServerLog) {
      onServerLog((entry) => {
        const msg = JSON.stringify({ type: 'server-log', ...entry });
        for (const ws of logSubscribers) {
          if (ws.readyState === 1) ws.send(msg);
        }
      });
    }

    wss.on('connection', (ws, req) => {
      // Who opened this socket. Long-lived sockets are authorised once at
      // connect, and everything below has to keep asking — the HTTP route
      // policy does not run here, so without this the socket is a way around
      // it: `input` writes to ANY terminal id, and subscribe-logs streams the
      // whole server log.
      const principal = req ? validateToken(req) : null;
      const confined = isConfined(principal);
      ws.family = (req && tokens.get(extractToken(req))?.familyId) || '';   // the sign-in it goes with (revokeFamily)
      // The owner's pages hear about workers changing, and may open a
      // terminal on one of his PCs (relayed by src/workers.js).
      const workerTerms = confined ? null : workers.uiTerminals((m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); });
      if (!confined) { ownerSockets.add(ws); ws.on('close', () => { ownerSockets.delete(ws); workerTerms.closeAll(); }); }
      // The owner's PC app: its connection is always open, so Cru can speak there unasked.
      if (!confined && req && clientVersion.identifyClient(req).kind === 'desktop') {
        desktopSockets.add(ws);
        // Which window it is, for the kid screen (voice/kid-screen.js): &page=<id>, and &device=<the PC's name>.
        let q = null;
        try { q = new URL(req.url, 'http://localhost').searchParams; } catch { /* no query */ }
        kidScreens.add(ws, { page: q ? q.get('page') : '', device: q ? q.get('device') : '' });
        // "Used last" counts only what a person does there (F21): typing in a terminal (below), a message or an answer
        // to a chat (kidUsedBy), a Cru turn. What the client sends by itself (presence, subscribing again) does not.
        ws.on('close', () => { desktopSockets.delete(ws); kidScreens.remove(ws); });
      }
      // A collaborator's ends with their access, to the second, as their event stream does: one that asks for nothing
      // would hear their chat until the sweep closes it. A longer access is seen when the old end comes.
      if (confined) {
        let end = null;
        const arm = () => {
          const now = collaboratorPrincipal(principal.collabKey, principal.username);
          if (!now) { ws.close(); return; }
          if (Number.isFinite(now.expiresAt)) { end = setTimeout(arm, Math.min(2 ** 31 - 1, Math.max(0, now.expiresAt - Date.now()) + 50)); if (end.unref) end.unref(); }
        };
        arm();
        ws.on('close', () => clearTimeout(end));
      }
      /** A chat this caller is allowed to watch. */
      const ownsUiSession = (sid) => !confined || !!ownChatOf(principal, sid);
      // One socket can watch several terminals at once: id → output handler.
      const subs = new Map();
      // …and several chat sessions: id → event handler.
      const uiSubs = new Map();
      // Docker streams this socket opened, keyed by the client's own ref so
      // one page can follow several logs and hold several shells at once.
      const dockerLogs = new Map();     // ref -> stop()
      const dockerShells = new Map();   // ref -> pty
      // Refs stopped or closed while still opening: the open finishes after
      // the stop arrived, and must not leave a stream nobody will end.
      const dockerCancelled = new Set();
      const sendWs = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
      const handleDockerMessage = async (msg) => {
        const ref = String(msg.ref || '').slice(0, 64);
        if (!ref) return;
        switch (msg.type) {
          case 'docker-logs-follow': {
            if (dockerLogs.has(ref)) { dockerLogs.get(ref)(); dockerLogs.delete(ref); }
            const r = await dockerMod.followLogs(msg.id, { tail: msg.tail },
              (frames) => sendWs({ type: 'docker-logs', ref, frames }),
              () => { dockerLogs.delete(ref); sendWs({ type: 'docker-logs-end', ref }); });
            if (!r.ok) { sendWs({ type: 'docker-logs-error', ref, error: r.error }); return; }
            if (ws.readyState !== 1 || dockerCancelled.delete(ref)) { r.stop(); return; }
            dockerLogs.set(ref, r.stop);
            return;
          }
          case 'docker-logs-stop': {
            const stop = dockerLogs.get(ref);
            if (stop) { dockerLogs.delete(ref); stop(); } else dockerCancelled.add(ref);
            return;
          }
          case 'docker-shell-open': {
            if (dockerShells.has(ref)) { try { dockerShells.get(ref).kill(); } catch { /* gone */ } dockerShells.delete(ref); }
            if (dockerShells.size >= 8) { sendWs({ type: 'docker-shell-error', ref, error: 'Too many shells open on this page' }); return; }
            const r = await dockerMod.spawnShell(msg.id, { cols: msg.cols, rows: msg.rows });
            if (!r.ok) { sendWs({ type: 'docker-shell-error', ref, error: r.error }); return; }
            if (ws.readyState !== 1 || dockerCancelled.delete(ref)) { try { r.proc.kill(); } catch { /* gone */ } return; }
            dockerShells.set(ref, r.proc);
            r.proc.onData((data) => sendWs({ type: 'docker-shell-data', ref, data }));
            r.proc.onExit(({ exitCode }) => {
              if (dockerShells.get(ref) === r.proc) dockerShells.delete(ref);
              sendWs({ type: 'docker-shell-exit', ref, code: exitCode });
            });
            return;
          }
          case 'docker-shell-input': {
            const p = dockerShells.get(ref);
            if (p && typeof msg.data === 'string') p.write(msg.data);
            return;
          }
          case 'docker-shell-resize': {
            const p = dockerShells.get(ref);
            if (p && msg.cols > 0 && msg.rows > 0) { try { p.resize(Math.min(400, msg.cols | 0), Math.min(200, msg.rows | 0)); } catch { /* exited */ } }
            return;
          }
          case 'docker-shell-close': {
            const p = dockerShells.get(ref);
            if (p) { dockerShells.delete(ref); try { p.kill(); } catch { /* gone */ } } else dockerCancelled.add(ref);
            return;
          }
        }
      };
      // Set when this socket is acting as the server's native host (a desktop
      // app lending us its GUI for the browser panel).
      let detachHost = null;
      let hostRec = null;   // { id, deviceId } of that host, once registered
      // Its browser tabs on this server's network: streams carried as binary
      // frames on this same socket (see net-tunnel.js). Exists only once the
      // app has registered as a native host, which a collaborator cannot.
      let hostTunnel = null;

      ws.on('message', (raw, isBinary) => {
        if (isBinary) { if (hostTunnel) hostTunnel.handle(raw); return; }
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch { return; }

        // ─── Native host ───
        // A desktop app offering its GUI to this server. Only meaningful for a
        // server with no Electron parent of its own (a container, or a headless
        // install); browser.js prefers the parent channel when there is one, so
        // this cannot hijack an all-in-one desktop install.
        if (msg.type === 'register-native-host') {
          if (confined) return;                         // not a collaborator's to offer
          if (detachHost) return;                       // already registered
          // One of possibly several desktop apps: each keeps its own pages,
          // tunnel and homepool endpoint (all per socket, below).
          hostRec = { deviceId: typeof msg.deviceId === 'string' ? msg.deviceId.slice(0, 80) : '' };
          detachHost = browserMod.setRemoteHost({
            send: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'native-host', payload: m })); },
            // What this app version can do. Absent from older clients, which is
            // exactly what it is here to tell us.
            capabilities: Array.isArray(msg.capabilities) ? msg.capabilities : [],
            // This app's device (as its homepool node knows it), if it says.
            deviceId: hostRec.deviceId,
            // Newer clients say who they are (all optional; older ones do not).
            name: typeof msg.name === 'string' ? msg.name : '',
            kind: typeof msg.clientKind === 'string' ? msg.clientKind : '',
            version: typeof msg.version === 'string' ? msg.version : '',
          });
          hostRec.id = detachHost.hostId || null;
          hostTunnel = createTunnelEndpoint({
            send: (b) => { if (ws.readyState === 1) ws.send(b, { binary: true }); },
            buffered: () => ws.bufferedAmount,
            // Drawer tabs on a homepool network: through the PC browser key.
            connectVia: (spec) => homepool.browserConnect({ ...spec, deviceId: hostRec.deviceId }),
          });
          console.log('[crundi] Desktop app attached as native host');
          // features: what this server offers the app (absent on older servers).
          ws.send(JSON.stringify({ type: 'native-host-ready', features: ['net-tunnel', 'browser-drawer', 'browser-homepool'] }));
          return;
        }
        // A reply coming back from that desktop app.
        if (msg.type === 'native-host-result') {
          if (detachHost) browserMod.handleHostMessage(msg.payload, hostRec && hostRec.id);
          return;
        }
        // The person brought this desktop app to the front: new pages go to it.
        // Sent by newer clients only; with older ones the latest to connect wins.
        if (msg.type === 'native-host-active') {
          if (detachHost && hostRec && hostRec.id) browserMod.markHostUsed(hostRec.id);
          return;
        }

        // Server log subscription
        if (msg.type === 'subscribe-logs') {
          // The server log is every project's business scrolling past, which
          // is precisely what a collaborator must not be shown.
          if (confined) return;
          logSubscribers.add(ws);
          return;
        }

        // Presence: is the user actively at this window right now? Gates the
        // agent-status Telegram ping (see anyClientPresent / handleAgentState).
        if (msg.type === 'presence') {
          // Only the OWNER being here means "no need to ping the owner". A
          // collaborator's focused page counted too, so their being active
          // silenced the owner's "when away" notifications — including the
          // one telling the owner that collaborator is waiting on them.
          if (confined) return;
          if (msg.active) presentClients.set(ws, Date.now() + PRESENCE_TTL);
          if (msg.active) lastPresentAt = Date.now();   // backups: the away clock
          // panes.js: who is at which project. `engaged` is absent from a page
          // loaded before this existed.
          if (msg.active && msg.engaged === undefined) legacySeenAt = Date.now();
          else if (msg.active && msg.engaged && msg.project) projectSeenAt.set(String(msg.project).toLowerCase().slice(0, 120), Date.now());
          else presentClients.delete(ws);
          return;
        }

        // Chat-session stream: one socket can watch several chats at once, the
        // same way it can watch several terminals.
        if (msg.type === 'subscribe-ui' || msg.type === 'unsubscribe-ui') {
          if (!claudeUi) return;
          const sid = msg.id;
          if (!sid) return;
          if (uiSubs.has(sid)) { claudeUi.off(sid, uiSubs.get(sid)); uiSubs.delete(sid); }
          if (msg.type === 'unsubscribe-ui') return;
          // A chat id is guessable in a way a project alias is not, and this
          // socket replays the whole conversation to whoever asks.
          if (!ownsUiSession(sid)) return;
          // Replay the conversation so a reconnecting client re-renders it, and
          // so any prompt parked while the client was away is re-armed.
          // A collaborator's own view of their chat: Bypass checks is there,
          // greyed with why (O7); only the owner can switch it on (403).
          const forViewer = (o) => (confined && o && o.bypass && o.bypass.ok ? { ...o, bypass: { ok: false, why: 'Only the owner can turn this on' } } : o);
          // The snapshot of a worktree's chat: project the parent's, worktree { alias, id, branch } beside it (F34).
          const h = forViewer(withWorktree(claudeUi.history(sid)));
          if (h) ws.send(JSON.stringify({ type: 'ui-history', id: sid, session: h }));
          const handler = (ev) => {
            if (ev && ev.type === 'history' && ev.session) ev = { ...ev, session: forViewer(withWorktree(ev.session)) };
            else ev = forViewer(ev);
            if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ui-event', id: sid, event: ev }));
          };
          uiSubs.set(sid, handler);
          claudeUi.on(sid, handler);
          return;
        }

        // ─── Docker: live logs and a shell inside a container ───
        // Owner-only, like the routes: the daemon is shared and a shell in a
        // container is root on whatever it mounts.
        // ─── A terminal on one of the owner's worker PCs ───
        if (typeof msg.type === 'string' && msg.type.startsWith('worker-term-')) {
          if (!workerTerms) return;
          const op = msg.type.slice('worker-term-'.length);
          if (['open', 'input', 'resize', 'close'].includes(op)) workerTerms[op](msg);
          if (op === 'input') kidScreens.used(ws);
          return;
        }

        if (typeof msg.type === 'string' && msg.type.startsWith('docker-')) {
          if (confined) return;
          if (msg.type === 'docker-shell-input') kidScreens.used(ws);
          handleDockerMessage(msg);
          return;
        }

        if (!claudeTerminals) return;
        const id = msg.id;

        // Collaborators get chat and nothing else. Terminal traffic is not
        // merely hidden from their UI, it is refused at the socket.
        if (confined && (msg.type === 'subscribe' || msg.type === 'unsubscribe'
            || msg.type === 'input' || msg.type === 'resize')) return;

        switch (msg.type) {
          case 'subscribe': {
            if (!id) break;
            // Replace an existing subscription for this id (re-subscribe is safe).
            if (subs.has(id)) { claudeTerminals.off(id, subs.get(id)); subs.delete(id); }
            // Send existing scrollback
            const scrollback = claudeTerminals.getScrollback(id);
            if (scrollback) {
              ws.send(JSON.stringify({ type: 'output', id, data: scrollback }));
            }
            // Subscribe to new output
            const handler = (data) => {
              if (ws.readyState === 1) {
                ws.send(JSON.stringify({ type: 'output', id, data }));
              }
            };
            subs.set(id, handler);
            claudeTerminals.on(id, handler);
            break;
          }
          case 'unsubscribe': {
            if (id && subs.has(id)) { claudeTerminals.off(id, subs.get(id)); subs.delete(id); }
            break;
          }
          case 'input': {
            if (id && msg.data) { claudeTerminals.write(id, msg.data); kidScreens.used(ws); }
            break;
          }
          case 'resize': {
            if (id && msg.cols && msg.rows) claudeTerminals.resize(id, msg.cols, msg.rows);
            break;
          }
        }
      });

      ws.on('close', () => {
        if (hostTunnel) { hostTunnel.closeAll(); hostTunnel = null; }
        for (const [id, handler] of subs) claudeTerminals.off(id, handler);
        subs.clear();
        if (claudeUi) for (const [id, handler] of uiSubs) claudeUi.off(id, handler);
        uiSubs.clear();
        logSubscribers.delete(ws);
        presentClients.delete(ws);
        for (const stop of dockerLogs.values()) { try { stop(); } catch { /* gone */ } }
        dockerLogs.clear();
        for (const p of dockerShells.values()) { try { p.kill(); } catch { /* gone */ } }
        dockerShells.clear();
        dockerCancelled.clear();
        if (detachHost) {
          detachHost();
          detachHost = null;
          console.log('[crundi] Desktop app detached as native host');
        }
      });
    });
  }

  // ─── Lifecycle ───

  return {
    async start(listenPort = 0) {
      if (server) throw new Error('Web app already running');
      startHomepool();

      const onRequest = (req, res) => {
        handleRequest(req, res).catch(err => {
          if (err && err.outside) { try { json(res, { ok: false, error: err.message }, 403); } catch { /* ignore */ } return; }
          console.error('[webapp] Request error:', err.message);
          try { json(res, { error: 'Internal error' }, 500); } catch { /* ignore */ }
        });
      };

      // ─── TLS ───
      // Off by default: behind the Cloudflare tunnel, or any proxy that
      // terminates TLS, this machine only ever sees plain HTTP and should.
      const creds = tls.init();
      if (tls.enabled() && creds) {
        await new Promise((resolve, reject) => {
          server = createHttpsServer({ key: creds.key, cert: creds.cert }, onRequest);
          server.listen(config.tlsPort, '0.0.0.0', () => {
            port = server.address().port;
            console.log(`[webapp] HTTPS server on 0.0.0.0:${port}`);
            resolve();
          });
          server.on('error', reject);
        });
        // Everything on this machine that talks to the API speaks plain HTTP:
        // the MCP server Claude loads from .mcp.json, and the lifecycle hooks.
        // Once TLS owns the port, http://localhost:443 is a TLS socket being
        // fed an HTTP request, which is the "socket hang up" every MCP call
        // died with. Bind a loopback-only HTTP listener for them. 127.0.0.1,
        // never 0.0.0.0 — this is deliberately not reachable off the box.
        await new Promise((resolve) => {
          localServer = createServer(onRequest);
          localServer.listen(config.webPort, '127.0.0.1', () => {
            localPort = localServer.address().port;
            console.log(`[webapp] Local HTTP API on 127.0.0.1:${localPort} (for MCP and hooks)`);
            resolve();
          });
          localServer.on('error', (err) => {
            console.warn('[webapp] Could not bind the local HTTP API:', err.message);
            localServer = null;
            resolve();
          });
        });

        // Renewal swaps the certificate into the live server. setSecureContext
        // applies to connections made from then on, so nothing is dropped and
        // no restart is needed.
        tls.startRenewal((next) => {
          try {
            server.setSecureContext({ key: next.key, cert: next.cert });
            console.log('[webapp] Certificate reloaded without a restart.');
          } catch (err) {
            console.error('[webapp] Could not reload the certificate:', err.message);
          }
        });
      } else {
        if (tls.enabled() && !creds && tls.mode() === 'letsencrypt') {
          console.log('[webapp] Starting on HTTP while the first certificate is obtained.');
        }
        await new Promise((resolve, reject) => {
          server = createServer(onRequest);
          // A dev instance speaks plain HTTP and hands out owner sessions. On a
          // machine with a public address that must not be reachable from
          // outside: loopback unless its own .env's WEB_HOST or DEV_WEB_HOST says
          // otherwise (config.js; an inherited WEB_HOST never counts). Production
          // keeps every interface, which is how an install without TLS is reached.
          const devBind = process.env.CRUNDI_DEV === '1';
          const bindHost = config.webHost || (devBind ? '127.0.0.1' : (process.env.WEB_HOST || '0.0.0.0'));
          server.listen(listenPort, bindHost, () => {
            port = server.address().port;
            console.log(`[webapp] HTTP server on ${bindHost}:${port}`);
            if (stylePageEnabled()) console.log(`[crundi] DEV mode: style page at http://127.0.0.1:${port}/dev/style`);
            resolve();
          });
          server.on('error', reject);
        });
      }

      // The ACME listener. Separate from the main server because the CA fetches
      // the challenge over plain port 80 and will not follow a redirect — so
      // this has to answer there even when everything else is on 443.
      if (tls.mode() === 'letsencrypt') {
        try {
          acmeServer = createServer((req, res) => {
            if (tls.handleAcmeChallenge(req, res)) return;
            const host = req.headers.host ? String(req.headers.host).replace(/:\d+$/, '') : config.tlsDomain;
            res.writeHead(301, { Location: `https://${host}${req.url || '/'}` });
            res.end();
          });
          acmeServer.on('error', (err) => console.warn(`[webapp] Port ${config.tlsHttpPort} unavailable (${err.message}) — ACME renewal will fail.`));
          acmeServer.listen(config.tlsHttpPort, '0.0.0.0', () => {
            console.log(`[webapp] ACME challenge + redirect listener on 0.0.0.0:${config.tlsHttpPort}`);
          });
          // If HTTPS is not up yet the renewal loop has not been started above.
          if (!creds) {
            tls.startRenewal(() => {
              console.log('[webapp] Certificate obtained — restart to serve HTTPS.');
            });
          }
        } catch (err) {
          console.warn('[webapp] Could not start the ACME listener:', err.message);
        }
      }

      setupWebSocket();

      // Start Cloudflare tunnel (named if token configured, otherwise quick).
      // Set DISABLE_TUNNEL=1 to run localhost-only (no Cloudflare at all).
      if (process.env.DISABLE_TUNNEL === '1') {
        console.log('[webapp] Tunnel disabled (DISABLE_TUNNEL=1) — localhost only');
      } else if (config.tlsMode !== 'off' && config.tlsDomain) {
        // This server is already reachable at its own name over its own TLS.
        // A quick tunnel would publish a SECOND, unauthenticated-looking URL to
        // the same thing, which is both redundant and a wider door than the one
        // the user chose to open.
        console.log(`[webapp] Reachable at https://${config.tlsDomain} — not starting a tunnel`);
      } else {
        // A public tunnel to a server nobody has claimed yet would hand it to
        // whoever opens the URL first (no sign-in method: the first visitor
        // sets one up). So the tunnel waits until a sign-in method exists:
        // set up locally (the PC app's window, localhost), it opens then.
        const openTunnel = async () => {
          if (config.tunnelToken) {
            const tunnelResult = startNamedTunnel(TUNNEL_KEY, config.tunnelToken, config.tunnelUrl);
            if (!tunnelResult.ok) {
              console.warn('[webapp] Named tunnel failed:', tunnelResult.error, '— running on localhost only');
            } else {
              try {
                await waitForTunnel(TUNNEL_KEY, 30000);
                tunnelUrl = config.tunnelUrl || null;
                console.log(`[webapp] Named tunnel connected${tunnelUrl ? `: ${tunnelUrl}` : ''}`);
              } catch (err) {
                console.warn('[webapp] Named tunnel not ready:', err.message, '— running on localhost only');
                stopTunnel(TUNNEL_KEY);
              }
            }
          } else {
            const tunnelResult = startTunnel(TUNNEL_KEY, port);
            if (!tunnelResult.ok) {
              console.warn('[webapp] Tunnel failed:', tunnelResult.error, '— running on localhost only');
            } else {
              try {
                tunnelUrl = await waitForTunnel(TUNNEL_KEY, 30000);
                console.log(`[webapp] Tunnel ready: ${tunnelUrl}`);
              } catch (err) {
                console.warn('[webapp] Tunnel not ready:', err.message, '— running on localhost only');
                stopTunnel(TUNNEL_KEY);
              }
            }
          }
        };
        if (!authConfig.isOpen()) await openTunnel();
        else {
          console.log('[webapp] Tunnel waits until a sign-in method is set up (an unclaimed server is not published)');
          const wait = setInterval(() => {
            if (authConfig.isOpen()) return;
            clearInterval(wait);
            console.log('[webapp] A sign-in method is set up: opening the tunnel');
            openTunnel().catch((err) => console.warn('[webapp] Tunnel failed:', err.message));
          }, 3000);
          wait.unref?.();
        }
      }

      // SSE state broadcast every 5s
      setInterval(() => {
        if (sseClients.size) broadcastState();
      }, 5000);

      // Real Claude usage refresh every 60s (usage.js cache = 60s, error
      // backoff = 5 min, and a 15s anti-burst floor on forced fetches)
      setInterval(() => { broadcastUsage(); }, 60_000);

      // Service start / crash-stop notifications (independent of SSE clients).
      checkServiceTransitions(); // baseline current statuses (no alerts on first pass)
      setInterval(checkServiceTransitions, 7000);
      checkForwardHealth(true);  // the same for watched forwards
      setInterval(checkForwardHealth, 7000);
      limitResets.start();        // likewise: the first tick only takes a baseline

      // Ask GitHub whether there is a newer release, now and every six hours.
      // Only ever reports — applying is an explicit request from Settings.
      serverUpdate.start();

      // Claude Code rides along on the same schedule. It normally updates
      // itself, but it cannot when it is installed somewhere Crundi may not
      // write, and it says so only in a terminal nobody is reading. Checking it
      // here means a new version is something you are told about rather than
      // something you find out from a stale CLI weeks later.
      startClaudeVersionWatch();

      // Machine stats. CPU is a rate, so the sampler has to be running before
      // anyone asks — a cold /api/stats can only report memory and disk.
      startStatsSampler(2000);

      return { port, tunnelUrl, localPort };
    },

    /** Write down every open pane now, so a restart brings them back parked. */
    savePanes() { goingDown = true; chatReports.stop(); try { panes.snapshot(); } catch { /* best effort on the way down */ } },
    stop() {
      try { widgetApi.stop(); } catch { /* shutting down anyway */ }
      panes.stop();
      if (claudeWatchTimer) { clearInterval(claudeWatchTimer); claudeWatchTimer = null; }
      stopStatsSampler();
      for (const client of sseClients) {
        try { client.res.end(); } catch { /* ignore */ }
      }
      sseClients.clear();
      if (wss) { wss.close(); wss = null; }
      if (homepoolStarted) { try { homepool.stop(); } catch { /* shutting down anyway */ } homepoolStarted = false; }
      try { workers.dispose(); } catch { /* shutting down anyway */ }
      stopTunnel(TUNNEL_KEY);
      if (server) { server.close(); server = null; }
      if (localServer) { try { localServer.close(); } catch { /* ignore */ } localServer = null; }
      localPort = null;
      port = null;
      tunnelUrl = null;
      tokens.clear();
      refreshTokens.clear();
      console.log('[webapp] Stopped');
    },

    isRunning() { return server !== null; },
    getUrl() { return tunnelUrl || (port ? `http://localhost:${port}` : null); },
    getPort() { return port; },

    /** Register a file for temporary download via /dl/:token. */
    shareFile,
    getFileShareUrl,

    /** Internal API key for MCP stdio servers. */
    getInternalApiKey() { return internalApiKey; },
    /** index.js hands over the scheduled chats' webhooks once the scheduler is up. */
    setScheduleHooks(h) { scheduleHooks = h; },

    /** Regenerate the HTML cache with an updated bot username (call after bot.init). */
    refreshHtml(botUsername) { htmlCache = getWebappHtml(botUsername, APP_VERSION); chatPageCache = ''; devStyleCache = ''; devLayoutCache = ''; },

    /** Broadcast state update to all connected SSE clients. */
    broadcastState,

    /** Fire a Telegram notification for an event key, honoring its policy + presence. */
    notifyEvent,
  };
}

function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h + 'h ' + m + 'm';
}
