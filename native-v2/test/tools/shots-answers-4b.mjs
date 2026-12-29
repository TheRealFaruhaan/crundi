// What the server says in delivery 4b's pictures, where it is not its own
// (shots-front-4b.mjs says how a scene looks and what answers it). One invented
// server for all of them: harbour-server, reached at harbour.example.com. No name,
// address or key of a real machine, and nothing of the machine it runs on.

import { readFileSync } from 'node:fs';
import { picture } from './shots-kit.mjs';
import { toSvg as qrSvg } from '../../../src/qr.js';

// ─── Said by an answer ───
export const NEVER = Symbol('never');
export class Said { constructor(status, body, type = '') { Object.assign(this, { status, body, type }); } }
export const say = (status, body, type) => new Said(status, body, type);
export class Over { constructor(fn) { this.fn = fn; } }
/** The server's own answer, changed. */
const over = (fn) => new Over(fn);
const refused = (error, status = 200) => say(status, { ok: false, error });

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, MB = 1024 ** 2, GB = 1024 ** 3;
const iso = (t) => new Date(t).toISOString();
/** The hour `h` (9.5: 09:30) `days` before today, never later than now. */
const at = (now, days, h = 9) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return Math.min(now - MIN, d.getTime() - days * DAY + h * HOUR); };

/** An answer made with the time the scene began at. */
const of = (fn) => (sent, { now }) => fn(now);

// ═══ Settings ═══
const update = (now, more = {}) => ({ ok: true, canRestart: true, embedded: false, log: '', update: { current: '1.23.0', latest: '1.23.0', notesUrl: 'https://example.com/crundi/notes', available: false, checkedAt: at(now, 0, 9), error: '', applying: false, failure: null, blocker: '', channel: 'production', latestKind: 'production', currentIsDev: false, ...more } });
const claude = (now, more = {}) => ({ ok: true, claude: { installed: '2.1.354', latest: '2.1.354', tested: '2.1.354', available: false, beyondTested: false, runningBeyondTested: false, canUpdate: true, needsSudo: false, blocker: '', applying: false, lastResult: '', checkedAt: at(now, 0, 9), error: '', ...more } });
const PREFS = { finished: 'away', needsInput: 'away', kanbanTask: 'never', kanbanSubtask: 'never', scheduleRun: 'away', serviceDown: 'always', serviceUp: 'away', forwardDown: 'always', forwardUp: 'away', mindmapAdd: 'never', mindmapDelete: 'never', browserLaunch: 'never', browserStop: 'never', secretRequest: 'always', updateAvailable: 'away', scheduledChat: 'always', limitReset: 'always', collabPermission: 'away', factory: 'always' };
const settings = (now) => ({ ok: true, settings: { PROJECTS_DIR: '/srv/projects', WEB_PORT: '0', CLOUDFLARE_TUNNEL_TOKEN: '', CLOUDFLARE_TUNNEL_URL: '', DATA_DIR: '' }, envPath: '/srv/crundi/.env', chatId: '', notifyPrefs: PREFS,
  limitWarmup: { enabled: true, lastKnownReset: iso(now + HOUR + 23 * MIN), lastWarmAt: at(now, 0, 7), lastWarmResult: 'started a window', suspended: false }, queuedLimitReset: 1, systemPrompt: 'Answer in the language of the question. Say what you changed, then how you checked it.', systemPromptMax: 8000, autoParkMinutes: 60, autoParkMin: 10 });
const oauth = (more = {}) => ({ configured: false, clientId: '', secretSet: false, allowed: '', verified: false, verifiedAs: '', ...more });
const signin = { ok: true, telegram: false, password: true, google: true, github: false, anyConfigured: true, passwordFromEnv: false, passwordSet: true, telegramAvailable: false,
  oauth: { google: oauth({ configured: true, clientId: 'harbour-web', secretSet: true, allowed: 'aisha@example.com', verified: true, verifiedAs: 'aisha@example.com' }), github: oauth({ idPinned: false }) },
  callbackUrls: { google: 'https://harbour.example.com/api/auth/oauth/google/callback', github: 'https://harbour.example.com/api/auth/oauth/github/callback' },
  telegramBot: { tokenSet: false, allowedUsername: '', botUsername: '', status: 'not-set-up', restartRequired: false, chatId: '' } };
const STORAGE = { endpoint: 'https://storage.example.com', region: 'auto', bucket: 'harbour-backups', prefix: 'crundi/', accessKeyId: 'EXAMPLE-KEY-ID', secretAccessKey: '', pathStyle: true, hasSecret: true };
const backup = (now, more = {}) => ({ ok: true, storage: STORAGE, hasPassphrase: true, schedule: { enabled: true, frequency: 'weekly', time: '03:00', weekday: 0, everyHours: 12 }, keep: 14, configured: true, running: null, waiting: null,
  last: { ok: true, at: at(now, 2, 3), size: 148 * MB, files: 2314, reason: 'scheduled' }, nextAt: at(now, 2, 3) + 7 * DAY, timezone: 'Indian/Maldives', restored: null, staged: false, restoreAttempt: null, restartMode: 'systemd', ...more });
const CHANNELS = { ok: true, channels: [
  { id: 'inbox', label: 'Crundi inbox', describe: 'Always on. Messages, pictures, files, questions and reports for you are kept here first.', available: true, enabled: true, alwaysOn: true },
  { id: 'telegram', label: 'Telegram', describe: 'Messages to your Telegram chat.', available: false, unavailableReason: 'No Telegram bot is configured.', enabled: false, telegram: { chatId: '', botStatus: 'not-set-up', tokenSet: false, botUsername: '', restartRequired: false } },
  { id: 'desktop', label: 'Desktop app', describe: 'Native notifications on the machine running the desktop app.', available: true, enabled: true },
  { id: 'webpush', label: 'Browser notifications', describe: 'For browsers. The desktop app cannot do Web Push - use the Desktop app channel.', available: false, unavailableReason: 'No browser has been allowed to receive notifications yet.', enabled: false },
  { id: 'mobile', label: 'Phone app', describe: 'Notifications in the Crundi app on your phone.', available: true, enabled: true }] };
const sessions = (now) => ({ ok: true, sessions: [
  { id: 'a', current: true, device: null, username: 'crundi', createdAt: at(now, 3, 10), lastSeenAt: now - MIN, userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0 Safari/537.36', ip: '192.0.2.14' },
  { id: 'b', current: false, device: { name: 'Pixel 9' }, username: 'crundi', createdAt: at(now, 12, 18), lastSeenAt: at(now, 0, 8.25), userAgent: 'okhttp', ip: '192.0.2.31' },
  { id: 'c', current: false, device: { name: 'Studio PC' }, username: 'crundi', createdAt: at(now, 20, 11), lastSeenAt: at(now, 1, 21.5), userAgent: 'Crundi/1.23.0', ip: '192.0.2.40' }] });
const push = (now) => ({ ok: true, hasKey: true, keyHint: '…demo', relayUrl: 'https://relay.example.com', customRelay: false, relayName: '', contact: {}, keyHelp: 'Ask for one, then enter it in Settings.', devices: [{ id: 'd1', name: 'Pixel 9', platform: 'android', addedAt: at(now, 12, 18), lastSeenAt: at(now, 0, 8.25) }], lastError: '' });

// Skills: the project's two of the seed read like these; one comes with Crundi, one from a link.
const sk = (now, scope, name, description, more = {}) => ({ scope, name, title: name, description, files: 1, more: false, size: 1800, modifiedAt: at(now, 4, 15), origin: 'user', readOnly: false, problem: '', ...more });
const skillList = (now) => [
  sk(now, 'global', 'crundi', 'Build, run and test a project on a machine running Crundi, through its own tools: services, forwards, the browser, secrets, the board and the mind map.', { files: 4, origin: 'bundled', readOnly: true, size: 21400 }),
  sk(now, 'global', 'house-style', 'How we write: short sentences, plain words, dates in full.', { files: 2 }),
  sk(now, 'global', 'tide-tables', 'Read a tide table and say when a boat can leave.', { source: { repo: 'example/skills', path: 'tide-tables', url: 'https://example.com/skills/tide-tables', ref: 'main', commit: '0a1b2c3d4e5f' }, files: 3 }),
  sk(now, 'project:harbour', 'release-notes', 'Write the release notes from the merged changes since the last tag.', { files: 3, size: 4100 }),
  sk(now, 'project:harbour', 'berth-map', 'Draw the berths and who is in them.', {}),
];
const skills = (now) => ({ ok: true, skills: skillList(now), limits: { upload: 50 * MB, editable: MB, file: 25 * MB }, scopes: [{ id: 'global', label: 'All projects', path: '/srv/crundi/.claude/skills' }, { id: 'project:harbour', label: 'Harbour', path: '/srv/projects/harbour/.claude/skills' }, { id: 'project:atlas', label: 'Atlas', path: '/srv/projects/atlas/.claude/skills' }] });
const SKILL_MD = '---\nname: release-notes\ndescription: Write the release notes from the merged changes since the last tag.\n---\n\n# Release notes\n\n1. Read the merged changes since the last tag.\n2. Group them: new, better, repaired.\n3. One line each, in the words of the person who uses it.\n\nUse `template.md` for the headings. Leave out what nobody sees.\n';
const skillDetail = (sent, { now, q }) => { const s = skillList(now).find((x) => x.name === q.get('name')); return s ? { ok: true, skill: s, path: `/srv/projects/harbour/.claude/skills/${s.name}`, files: [{ path: 'SKILL.md', size: SKILL_MD.length, mtime: at(now, 4, 15) }, { path: 'template.md', size: 640, mtime: at(now, 9, 11) }, { path: 'examples/1.22.md', size: 2210, mtime: at(now, 9, 11) }] } : refused('No such skill', 404); };

// Cru.
const MODELS = ['Haiku 5.5', 'Sonnet 5.5', 'Opus 5.5'].map((n) => ({ id: 'claude-' + n.toLowerCase().replace(/[ .]/g, '-'), label: 'Claude ' + n, efforts: ['low', 'medium', 'high', 'xhigh', 'max'], apiDefaultEffort: 'medium' }));
const voice = (now, more = {}) => ({ ok: true, model: MODELS[1].id, models: MODELS, brain: 'claude-code', billingDay: 1, periodStart: '2026-12-01', nextReset: iso(now + 9 * DAY).slice(0, 10), deepgramBillingDay: 1, deepgramPeriodStart: '2026-12-01', deepgramNextReset: iso(now + 9 * DAY).slice(0, 10), pauseMs: 2000, speechRate: 1, effort: 'low', efforts: MODELS[0].efforts, volume: 85,
  adminMode: false, adminCapable: true, ownerOnly: true, away: { on: true, allow: ['chats', 'kanban', 'notes'] }, awayClasses: [
    { id: 'chats', label: 'Message, start, park, resume and close Claude chats' }, { id: 'kanban', label: 'Add, change and move kanban cards (never to To do)' }, { id: 'notes', label: 'Write notes and mindmap nodes' },
    { id: 'services', label: 'Start, stop and restart services' }, { id: 'jobs', label: 'Take on cards: a Claude chat in bypass mode sees each through' }, { id: 'schedules', label: 'Schedule and cancel messages into chats' }],
  screenCloseSeconds: 60, cliIdleMinutes: 30, anthropicKeySet: true, deepgramKeySet: true, anthropicAdminKeySet: false, ttsVoice: 'demo-draco-en', monthlyLimitUsd: 50, deepgramLimitUsd: 200, limitReached: false, deepgramLimitReached: false,
  spend: { month: '2026-12-01', deepgramMonth: '2026-12-01', claudeUsd: 4.2, deepgramUsd: 11.35, turns: 212, totalUsd: 15.55 }, kidMode: { on: false, since: 0, pinSet: true, by: '' }, kidVoice: 'flux-gemma-en', kidSpeechRate: 1.05, kidReflex: true, kidChattiness: 'normal', kidPauseMs: 3200, kidGames: { improve: true, from: '01:00', to: '05:00' }, ...more });
const STATS = { ok: true, brain: 'claude-code', stats: [{ brain: 'claude-code', model: MODELS[1].id, turns: 148, failed: 2, p90Ms: 4100, medianMs: 1900, cacheReadShare: 0.91, costPerTurnUsd: 0.0142 }, { brain: 'api', model: MODELS[0].id, turns: 64, failed: 0, p90Ms: 1700, medianMs: 900, cacheReadShare: 0.84, costPerTurnUsd: 0.0031 }] };
const VOICES = { ok: true, voices: [['draco', 'British', 'male'], ['pandora', 'British', 'female'], ['arcas', 'American', 'male'], ['hyperion', 'Australian', 'male'], ['thalia', 'American', 'female'], ['orion', 'British', 'male']].map(([n, accent, gender]) => ({ model: `demo-${n}-en`, name: n[0].toUpperCase() + n.slice(1), accent, gender })) };
const wakeups = (now, some = true) => ({ ok: true, kinds: ['cpu_above', 'chat_waiting', 'service_stopped', 'at'], limits: { perHour: 12, firedLastHour: 2, minEvery: 5, defaultCooldown: 30 },
  tickers: !some ? [] : [
    { id: 'heartbeat', type: 'ticker', builtin: true, name: 'Heartbeat', purpose: 'Your regular look round: go through your checklist, your jobs and what is waiting; act where you may, and say nothing unless something needs the owner.', every: 30, days: [], window: { from: '08:00', to: '22:00' }, enabled: true, createdBy: 'owner', createdAt: at(now, 30), lastFiredAt: at(now, 0, 9), fires: 412, summary: 'every 30 minutes, between 08:00 and 22:00' },
    { id: 'tk1', type: 'ticker', builtin: false, name: 'Morning briefing', purpose: 'What changed overnight and what is planned, in five lines.', enabled: true, createdBy: 'owner', createdAt: at(now, 12), lastFiredAt: at(now, 1, 7.5), fires: 9, summary: 'at 07:30, Monday to Friday' }],
  triggers: !some ? [] : [
    { id: 'tg1', type: 'trigger', builtin: false, name: 'A service stopped', purpose: 'Say which one, and the last line of its log.', enabled: true, createdBy: 'cru', createdAt: at(now, 8), lastFiredAt: at(now, 2, 16.2), fires: 3, summary: 'when a service stops, at most every 30 minutes' },
    { id: 'tg2', type: 'trigger', builtin: false, name: 'The server is busy', purpose: 'Look for what uses it, before it is in the way.', enabled: false, createdBy: 'owner', createdAt: at(now, 6), lastFiredAt: 0, fires: 0, summary: 'when the processor is above 90% for 10 minutes' }] });
const memory = { ok: true, entries: 214, meaning: 'on', files: [{ path: '/memories/heartbeat.md', text: '# Heartbeat checklist\n- Any service that has stopped?\n- Any chat waiting for more than 15 minutes?\n- The tide page: is it up?\n', size: 120 }, { path: '/memories/owner.md', text: '# The owner\nLikes short answers.\nWorks from the harbour office on weekdays.\n', size: 80 }, { path: '/memories/kid-mode.md', text: '# Kid mode\n- Name: Sara\n- Age: 4\n', size: 30 }] };
const speaker = { ok: true, available: true, model: 'loaded', enrolled: true, phrases: 6, seconds: 31, enrolledAt: '2026-12-02T09:00:00Z', threshold: 0.4, minSeconds: 1.5, minPhrases: 5, enrolling: null, prompts: ['Hey Cru, what is running on the server right now?'], shortWords: { trained: true, words: 6, clips: 18, at: '2026-12-02T09:10:00Z' }, wordPrompts: ['Yes', 'No', 'Stop'], wordRepeats: 3, minWords: 5, ownerOnly: true };

// Kid mode.
const kid = (now, more = {}) => ({ ok: true, on: false, since: 0, pinSet: true, by: '', paused: false, extraMinutes: 0, playing: '', asks: [], fails: 0, lockouts: 0, lockedUntil: 0, parentName: 'Mummy', instructions: '# Kid mode: parent instructions\n\n- Name: Sara\n- Age: 4\n- She likes boats, cats and counting stairs.\n\n## Rules\n- No videos after 7 pm.\n- Letters first, then numbers.\n', ...more });
const GAMES = [['a-is-for', 'A is for apple', ['letters', 'letter-sounds'], '3-4', {}], ['count-the-boats', 'Count the boats', ['counting'], '3-5', { createdBy: 'workshop', isNew: true }], ['big-little', 'Big and little letters', ['letters', 'matching'], '4-5', { version: 3, changedByWorkshop: true, hasPrev: true }], ['drawing-pad', 'Drawing pad', ['drawing', 'colours'], '2-3', {}], ['memory-cards', 'Memory cards', ['memory'], '3-5', { enabled: false }]];
const games = (now) => ({ ok: true, games: GAMES.map(([id, title, skills, ageRange, more]) => ({ id, title, skills, ageRange, version: 1, builtinVersion: 1, createdBy: 'builtin', enabled: true, uses: [], hasPrev: false, isNew: false, ...more })), workshop: { runs: [{ at: at(now, 0, 2.6), created: ['count-the-boats'], updated: ['big-little'], failed: [], summary: 'Counting was what she played most.' }] } });
const progress = (now) => ({ ok: true, range: 'week', notes: ['Knows ten letters by sight, two more than last week.'], areas: [
  { id: 'language', label: 'Language and literacy', about: 'Knowing letters, their sounds, and first words.', level: 3, trend: 'up', series: [0.2, 0.28, 0.35, 0.33, 0.45, 0.52, 0.6].map((mastery) => ({ mastery })), learning: ['K', 'Q'], mastered: ['A', 'B', 'S'] },
  { id: 'numbers', label: 'Numbers and maths', about: 'Counting things, knowing numbers, more and less.', level: 2, trend: 'steady', series: [0.3, 0.32, 0.3, 0.34, 0.33].map((mastery) => ({ mastery })), learning: ['Counting to ten'], mastered: ['Counting to five'] },
  { id: 'memory', label: 'Memory and attention', about: 'Remembering where things are, and staying with a game.', level: 2, trend: 'down', series: [0.5, 0.46, 0.44, 0.4].map((mastery) => ({ mastery })), learning: ['Six cards'], mastered: [] }],
  playTime: [12, 0, 18, 25, 9, 14, 21].map((minutes, i) => ({ date: iso(now - (6 - i) * DAY).slice(0, 10), minutes })) });
const FRIEND = { ok: true, text: 'Her name is Sara. She likes boats, and a cat called Miso.\nLast time we counted the stairs.' };

// Phase 2: kid mode on, with where its screen runs (said on the event stream too, as the server does when it starts).
export const KID_PAGE = 'shots-pc-page';
const KID_SCREENS = {
  'this-pc': { page: KID_PAGE, device: 'harbour-desk', kind: 'pc' },
  'other-pc': { page: 'shots-other-page', device: 'Studio PC', kind: 'pc' },
  'browser': { page: 'shots-web-page', device: 'Chrome on Linux', kind: 'web' },
  'unknown': { page: '', device: '', kind: '' },
};
const kidOn = (screen) => {
  const st = (now) => kid(now, { on: true, since: now - 18 * MIN, by: 'cru', playing: 'Count the boats', screen });
  return { calls: { '/api/voice/kid': of(st) }, events: [['voice-kid', st(Date.now())]] };
};
const lock = (now, more = {}) => ({ ok: true, on: false, mode: 'full', since: 0, by: '', pinSet: true, auto: { on: false, minutes: 10, mode: 'full' }, autoMinutes: [1, 2, 5, 10, 15, 30, 60], ...more });

const UPDATING = 'Downloading Crundi 1.23.1\nChecking its signature: good\nUnpacking to /srv/crundi/next\nStopping the service\n';
const FAILED = 'Downloading Crundi 1.23.1\nChecking its signature: good\nUnpacking to /srv/crundi/next\ntar: write error: No space left on device\nStopped. The version that runs was not touched.\n';

// ═══ Info: the machine, who works here with you, the ways in ═══
const wave = (n, base, by, step) => Array.from({ length: n }, (_, i) => Math.round((base + by * Math.sin(i / step) + (by / 2) * Math.sin(i / 2.3)) * 10) / 10);
const stats = (sent, { now }) => ({ system: {
  at: now, cpu: { overall: 34.2, cores: [12, 40, 71, 93, 5, 8, 22, 31] }, mem: { total: 32 * GB, available: 19.6 * GB, used: 12.4 * GB, cached: 8 * GB, swapTotal: 4 * GB, swapUsed: 0.4 * GB }, disk: { path: '/', total: 468 * GB, free: 66 * GB, used: 402 * GB },
  net: { rxPerSec: 1572864, txPerSec: 209715 }, load: { one: 2.41, five: 1.9, fifteen: 1.72 }, interfaces: [{ name: 'eth0', addresses: [{ address: '203.0.113.24', family: 'IPv4' }, { address: '2001:db8:85a3::7348', family: 'IPv6' }] }],
  uptimeSec: 86400 * 12 + 3600 * 4, processUptimeSec: 3600 * 7 + 120, processRssBytes: 412 * MB, host: { hostname: 'harbour-server', platform: 'linux', release: '6.8.0', arch: 'x64', cpuModel: 'Example 8-Core Processor', cores: 8, nodeVersion: 'v22.20.0' },
  history: { cpu: wave(90, 36, 18, 9), mem: wave(90, 39, 3, 14) } }, services: USE, named: true, tunnel: null });
const task = (id, label, description, more = {}) => ({ id, label, description, elevated: false, danger: false, available: true, details: [], bytes: 0, ...more });
const TASKS = [
  task('docker-build-cache', 'Docker build cache', 'Layers kept to make rebuilds fast. Removing them frees the most space; the next build is slower.', { bytes: 6.4 * GB }),
  task('docker-images', 'Unused Docker images', 'Image layers no longer referenced by a tag or a container. Running containers are untouched.', { bytes: 2.1 * GB }),
  task('docker-system-prune', 'Stopped containers and networks', 'A full docker system prune. Removes every stopped container on this machine, other projects\u2019 included, plus unused networks. Running containers are untouched.', { danger: true, details: ['tide-db', 'old-proxy'] }),
  task('npm-cache', 'npm cache', 'Packages npm keeps so it does not fetch them again.', { bytes: 1.2 * GB }),
  task('apt-cache', 'Package archives', 'Installer files apt already unpacked.', { elevated: true, available: false, reason: 'Needs sudo without a password' }),
];
const person = (now, id, name, project, more = {}) => ({ id, name, project, telegram: '', branch: `collab/${name.toLowerCase()}/${project}`, expiresAt: now + 3 * DAY + MIN, tokensUsed: 0, tokenLimit: 0, allowedDomains: [], ...more });
const people = (now) => ({ ok: true, staleWorktrees: [], sandbox: { ok: true, supported: true, problems: [], canAutoFix: false }, collaborators: [
  person(now, 'a', 'Sam', 'harbour', { telegram: 'sam_example', tokensUsed: 1_400_000, tokenLimit: 2_000_000, allowedDomains: ['registry.npmjs.org', 'tides.example.com'] }), person(now, 'b', 'Sam', 'atlas', { telegram: 'sam_example', tokenLimit: 2_000_000, tokensUsed: 1_400_000, revoked: true }),
  person(now, 'd', 'Ines', 'harbour', { expiresAt: now + 5 * HOUR + MIN, tokensUsed: 310_000 })] });
const team = (sent, { now }) => ({
  mergePreview: () => (sent.id === 'd' ? { ok: true, clean: false, conflicts: ['src/harbour.js', 'docs/tides.md'], commits: 4, target: 'main', branch: 'collab/ines/harbour' } : { ok: true, clean: true, conflicts: [], commits: 3, target: 'main', branch: 'collab/sam/harbour' }),
  create: () => ({ ok: true, passcode: 'brave-otter-41', collaborators: (sent.projects || ['harbour']).map((p) => person(now, 'n' + p, sent.name || 'Ibrahim', p, { expiresAt: now + (sent.hours || 168) * HOUR })) }),
}[sent.action] || (() => ({ ok: true })))();
const forward = (host, port, more = {}) => ({ host, port, mode: 'subdomain', url: `https://${host}.harbour.example.com`, public: false, project: '', watch: false, ...more });
/** The forwards as Info and Services show them: those Docker's view has. */
const FORWARDS = () => docker['/api/docker/forwards'].forwards.map(({ container, listening, state, ...f }) => f);
const OPTIONS = { ok: true, domain: 'harbour.example.com', choices: [
  { id: 'path', label: 'A path on this server', example: 'https://harbour.example.com/tunnel/myapp/', available: true, setup: 'None. Works immediately, including through a tunnel.', caveat: 'The app is not at the root of its origin. Fine for APIs, webhooks and simple servers; dev servers that emit root-absolute asset URLs (Vite, CRA) will not load correctly.' },
  { id: 'subdomain', label: 'Its own subdomain', example: 'https://myapp.harbour.example.com', available: true, setup: 'A wildcard DNS record for *.harbour.example.com.', caveat: 'The app is at the root of its own hostname, so anything works. Needs DNS, and certificate coverage for the name you choose.', suggestedDomain: 'harbour.example.com' }] };
const LINES = [['info', '[crundi] Listening on https://harbour.example.com'], ['info', '[tls] Certificate for harbour.example.com is good for 61 days'], ['info', '[services] tides started, port 4310'], ['warn', '[services] mailer stopped with code 1, starting it again in 5 s'], ['error', '[services] mailer: the mail server at 192.0.2.60:25 does not answer'], ['info', '[schedule] "Morning summary" ran, 41 s'], ['info', '[backup] Backup finished: 148 MB, 2314 files'], ['info', '[chat] Tides page: turn ended, 38 s']];
const serverLog = (now) => ({ logs: Array.from({ length: 60 }, (_, i) => ({ time: now - (60 - i) * 47_000, level: LINES[i % 8][0], text: LINES[i % 8][1] })) });
/** A message on the socket that is not passed on: the log of the machine the pictures are taken on. */
export const unheard = (m, send) => m.type === 'subscribe-logs' || engine(m, send) || shell(m, send);

// ═══ Services: one that runs, one in containers, one that crashed, one that is off ═══
const ramp = (a, b) => Array.from({ length: 30 }, (_, i) => a + (b - a) * (i / 29) + (b - a) * 0.12 * Math.sin(i / 2));
const service = (alias, name, more) => ({ key: `${alias}:${name}`, name, alias, command: 'npm start', projectPath: `/srv/projects/${alias}`, status: 'running', pid: 4242, memory: 240 * MB, cpuPct: 12.5, containers: null, uptime: '2h 3m', tunnelPort: 0, tunnelEnabled: false, tunnelStatus: null, tunnelUrl: null, byCollaborator: false, createdByName: '', ...more });
const OFF = { status: 'stopped', pid: null, memory: null, cpuPct: null, uptime: null };
const SERVICES = [
  service('harbour', 'tides', { command: 'npm run dev -- --port 4310', tunnelPort: 4310 }),
  service('harbour', 'api', { command: 'docker compose up', pid: 4300, memory: 700 * MB, cpuPct: 91, uptime: '15m', tunnelPort: 4320, tunnelEnabled: true, tunnelStatus: 'active', tunnelUrl: 'https://quiet-lake-example.trycloudflare.com', containers: [{ name: 'harbour-api-1' }, { name: 'harbour-db-1' }], byCollaborator: true, createdByName: 'Sam' }),
  service('harbour', 'mailer', { ...OFF, command: 'node mailer.js', status: 'crashed' }),
  service('harbour', 'nightly-report', { ...OFF, tunnelPort: 4330, command: 'node report.js --at 02:00' }),
  service('atlas', 'docs', { ...OFF, command: 'npx serve -l 4400' }),
];
/** As a collaborator gets them: the ones they added are theirs to change. */
const HERS = { services: SERVICES.filter((s) => s.alias === 'harbour').map((s) => (s.byCollaborator ? { ...s, mine: true } : s)) };
const USE = { 'harbour:tides': { status: 'running', pid: 4242, cpuPct: 12.5, memory: 240 * MB, cpuHistory: ramp(2, 12.5), memHistory: ramp(190 * MB, 240 * MB) },
  'harbour:api': { status: 'running', pid: 4300, cpuPct: 91, memory: 700 * MB, containers: [{ name: 'harbour-api-1', cpuPct: 80, memory: 480 * MB }, { name: 'harbour-db-1', cpuPct: 11, memory: 220 * MB }], cpuHistory: ramp(40, 91), memHistory: ramp(590 * MB, 700 * MB) } };
const SVC_LOGS = {
  tides: ['> tides@1.4.0 dev', '> vite --port 4310', '', '  Local:   http://localhost:4310/', '  ready in 412 ms', 'GET / 200 3 ms', 'GET /tides?day=today 200 11 ms', '[err] (node:4242) Warning: a deprecated option is used', 'GET /tides?day=tomorrow 200 9 ms'],
  mailer: ['mailer 0.8.2', 'reading 3 letters from the queue', '[err] Error: the mail server at 192.0.2.60:25 does not answer', '[err]     at connect (mailer.js:41:11)', '[err]     at send (mailer.js:88:9)', 'stopped with code 1', 'starting it again in 5 s', 'mailer 0.8.2', '[err] Error: the mail server at 192.0.2.60:25 does not answer', 'stopped with code 1'],
};
const svcLog = (sent, { path }) => ({ logs: SVC_LOGS[decodeURIComponent(path.split('/')[3]).split(':')[1]] || ['Nothing yet.'] });

// ═══ Docker: an engine nobody has ═══
const secs = (t) => Math.floor(t / 1000);
const dkPort = (pub, priv) => ({ ip: pub ? '127.0.0.1' : '', public: pub, private: priv, type: 'tcp' });
const container = (now, id, name, image, state, status, more = {}) => ({ id, fullId: id + 'f'.repeat(52), name, image, imageId: 'sha256:' + id, command: '', created: secs(now - 3 * DAY), state, status, health: '', running: state === 'running', project: '', service: '', ports: [], networks: [], mounts: [], ...more });
const containers = (now) => [
  container(now, 'a1b2c3d4e5f6', 'atlas-web-1', 'nginx:alpine', 'running', 'Up 3 hours', { project: 'atlas', service: 'web', ports: [dkPort(8080, 80), dkPort(0, 443)], networks: [{ name: 'atlas_default', ip: '172.20.0.2' }] }),
  container(now, 'b2c3d4e5f6a1', 'atlas-api-1', 'node:22-slim', 'running', 'Up 3 hours (unhealthy)', { project: 'atlas', service: 'api', health: 'unhealthy', ports: [dkPort(3000, 3000)] }),
  container(now, 'c3d4e5f6a1b2', 'atlas-db-1', 'postgres:16', 'running', 'Up 3 hours (healthy)', { project: 'atlas', service: 'db', health: 'healthy', ports: [dkPort(0, 5432)], mounts: [{ type: 'volume', name: 'atlas_pgdata', destination: '/var/lib/postgresql/data' }] }),
  container(now, 'd4e5f6a1b2c3', 'harbour-app-1', 'registry.example.com/harbour/app:2.4.1', 'exited', 'Exited (0) 2 days ago', { project: 'harbour', service: 'app' }),
  container(now, 'e5f6a1b2c3d4', 'redis', 'redis:7', 'paused', 'Up 5 days (Paused)', { ports: [dkPort(6379, 6379)] }),
  container(now, 'f6a1b2c3d4e5', 'nightly-backup', 'busybox:1.36', 'exited', 'Exited (1) 9 hours ago'),
  container(now, 'a7b8c9d0e1f2', 'scratch-tester', 'alpine:3.20', 'created', 'Created'),
];
const FIGURES = { 'atlas-web-1': [2.4, 24], 'atlas-api-1': [61.2, 310], 'atlas-db-1': [0.8, 182] };
const figures = (now, c, i = 0) => (c.running ? { at: now, cpuPct: Math.max(0.1, FIGURES[c.name][0] * (1 + 0.3 * Math.sin(i))), cpus: 8, memory: (FIGURES[c.name][1] + 6 * Math.sin(i / 2)) * MB, memoryLimit: 8 * GB, pids: 4, netRx: 9 * MB + i * 24576 + 32768 * Math.sin(i / 2), netTx: 2 * MB + i * 8192 + 10240 * Math.cos(i / 2), blkRead: 40 * MB + i * 4096, blkWrite: 12 * MB + i * 12288 + 16384 * Math.sin(i / 3) } : null);
let asks = 0;   // how often a container's figures were asked for: the charts grow with it
const image = (now, id, tags, size, usedBy, days) => ({ id, fullId: 'sha256:' + id + '0'.repeat(52), tags, name: tags[0] || 'registry.example.com/old/thing (untagged)', size, created: secs(now - days * DAY), dangling: !tags.length, usedBy });
const net = (id, name, driver, more = {}) => ({ id, fullId: id + '0'.repeat(52), name, driver, scope: 'local', subnet: '', gateway: '', internal: false, builtin: false, project: '', usedBy: [], ...more });
const dkForward = (host, port, state, more = {}) => ({ ...forward(host, port, { ...(more.mode === 'path' ? { url: `https://harbour.example.com/tunnel/${host}/` } : {}), ...more }), description: more.description || '', container: more.container || null, listening: state !== 'orphaned', state });
const ENGINE = { version: '27.3.1', apiVersion: '1.47', compose: '2.29.7', os: 'Ubuntu 24.04.1 LTS', kernel: '6.8.0-49-generic', arch: 'x86_64', cpus: 8, memory: 32 * GB, storageDriver: 'overlay2', cgroup: 'systemd v2', rootDir: '/var/lib/docker', name: 'harbour-server', containers: 7, running: 3, paused: 1, stopped: 3, images: 6, warnings: ['WARNING: No swap limit support'] };
const DISK = { images: { count: 6, size: 1.5 * GB, reclaimable: 0.7 * GB }, containers: { count: 7, size: 50 * MB, reclaimable: MB }, volumes: { count: 3, size: 2 * GB, reclaimable: 100 * MB }, build: { count: 12, size: 300 * MB, reclaimable: 300 * MB } };
const DK_LINES = (now) => Array.from({ length: 14 }, (_, i) => `${iso(now - (14 - i) * 21_000)} ${['\u001b[32mINFO\u001b[0m listening on :80', 'GET /health 200 1ms', 'GET /routes/north 200 8ms', '\u001b[31mERROR\u001b[0m upstream atlas-api-1:3000 timed out', 'GET /health 200 2ms'][i % 5]}`).join('\n') + '\n';
const detail = (sent, { now, q }) => {
  const c = containers(now).find((x) => x.id === q.get('id') || x.name === q.get('id')), since = iso(now - 3 * HOUR);
  return !c ? refused('No such container', 404) : { ok: true, container: c, overview: { id: c.fullId, name: c.name, image: c.image, imageId: c.imageId, created: iso(now - 3 * DAY), startedAt: since, finishedAt: '0001-01-01T00:00:00Z', state: c.state, exitCode: 0, error: '', oomKilled: false, health: c.health, restartCount: 1, restartPolicy: 'unless-stopped', tty: false, entrypoint: '/docker-entrypoint.sh', cmd: 'nginx -g daemon off;', workingDir: '/', user: '', hostname: c.id, ports: c.ports, networks: [{ name: 'atlas_default', ip: '172.20.0.2', gateway: '172.20.0.1', mac: '02:42:ac:14:00:02' }], mounts: [{ type: 'bind', name: '', source: '/srv/projects/atlas/nginx.conf', destination: '/etc/nginx/nginx.conf', rw: false }], env: [{ key: 'NGINX_PORT', value: '80', hidden: false }, { key: 'API_TOKEN', value: '', hidden: true }], labels: { 'com.docker.compose.project': c.project, 'com.docker.compose.service': c.service }, project: c.project, service: c.service,
    ...(c.running ? {} : { startedAt: iso(now - 9 * HOUR - 4 * MIN), finishedAt: iso(now - 9 * HOUR), exitCode: Number((/\((\d+)\)/.exec(c.status) || [])[1]) || 0, restartCount: 0, restartPolicy: 'no', entrypoint: '', cmd: 'sh /backup/run.sh', networks: [], mounts: [{ type: 'bind', name: '', source: '/srv/backup', destination: '/backup', rw: true }], env: [] }) },
    inspect: { Id: c.fullId, Name: '/' + c.name, State: { Status: c.state, StartedAt: since }, Config: { Image: c.image, Env: ['NGINX_PORT=80'] } } };
};
const docker = {
  '/api/docker/status': { ok: true, installed: true, reachable: true, error: '', version: '27.3.1', apiVersion: '1.47', os: 'linux', arch: 'amd64' },
  '/api/docker/containers': (sent, { now, q }) => ({ ok: true, containers: containers(now).map((c) => (q.get('stats') === '1' ? { ...c, stats: figures(now, c) } : c)) }),
  '/api/docker/containers/detail': detail, '/api/docker/containers/logs': of((now) => ({ ok: true, name: 'atlas-web-1', text: DK_LINES(now) })),
  '/api/docker/containers/stats': (sent, { now, q }) => { const c = containers(now).find((x) => x.id === q.get('id')); return { ok: true, running: !!(c && c.running), stats: c ? figures(Date.now(), c, ++asks) : null }; },
  '/api/docker/stacks': of((now) => { const l = containers(now); return { ok: true, stacks: [{ name: 'atlas', directory: '/srv/projects/atlas', files: ['/srv/projects/atlas/compose.yml'], filesPresent: true, live: 3, total: 3, containers: l.slice(0, 3) }, { name: 'harbour', directory: '/srv/projects/harbour', files: ['/srv/projects/harbour/docker-compose.yml'], filesPresent: false, live: 0, total: 1, containers: [l[3]] }] }; }),
  '/api/docker/images': of((now) => ({ ok: true, images: [image(now, '11aa22bb33cc', ['nginx:alpine', 'nginx:1.27-alpine'], 50 * MB, ['atlas-web-1'], 12), image(now, '22bb33cc44dd', ['node:22-slim'], 230 * MB, ['atlas-api-1'], 30), image(now, '33cc44dd55ee', ['postgres:16'], 431 * MB, ['atlas-db-1'], 40), image(now, '44dd55ee66ff', ['redis:7'], 116 * MB, ['redis'], 60), image(now, '55ee66ff7788', [], 700 * MB, [], 90), image(now, '66ff77889900', ['busybox:1.36'], 4.2 * MB, ['nightly-backup'], 200)] })),
  '/api/docker/volumes': of((now) => ({ ok: true, volumes: [['atlas_pgdata', 'atlas', ['atlas-db-1'], 50], ['9f3c1a2b'.repeat(8), '', [], 80], ['build-cache', '', [], 110]].map(([name, project, usedBy, days]) => ({ name, driver: 'local', mountpoint: `/var/lib/docker/volumes/${name}/_data`, created: iso(now - days * DAY), project, anonymous: name.length > 60, usedBy })) })),
  '/api/docker/networks': { ok: true, networks: [net('n1n1n1n1n1n1', 'atlas_default', 'bridge', { subnet: '172.20.0.0/16', gateway: '172.20.0.1', project: 'atlas', usedBy: ['atlas-web-1', 'atlas-api-1', 'atlas-db-1'] }), net('n2n2n2n2n2n2', 'old_backend', 'bridge', { subnet: '172.21.0.0/16', internal: true }), net('n3n3n3n3n3n3', 'bridge', 'bridge', { builtin: true, subnet: '172.17.0.0/16', gateway: '172.17.0.1', usedBy: ['redis'] }), net('n4n4n4n4n4n4', 'host', 'host', { builtin: true }), net('n5n5n5n5n5n5', 'none', 'null', { builtin: true })] },
  '/api/docker/forwards': { ok: true, domain: 'harbour.example.com', forwards: [
    dkForward('tides', 4310, 'other', { public: true, project: 'harbour', watch: true, description: 'The tides page' }), dkForward('atlas', 8080, 'container', { project: 'atlas', description: 'Container atlas-web-1', watch: true, container: { name: 'atlas-web-1', running: true, health: '' } }),
    dkForward('atlas-api', 3000, 'container', { project: 'atlas', container: { name: 'atlas-api-1', running: true, health: 'unhealthy' } }), dkForward('hook', 4500, 'other', { mode: 'path' }), dkForward('old-preview', 9999, 'orphaned', { mode: 'path', description: 'Last week’s preview' })] },
  '/api/docker/system': { ok: true, engine: ENGINE }, '/api/docker/system/df': { ok: true, disk: DISK },
  'POST /api/docker/images/pull': { ok: true, job: 'j1' }, 'POST /api/docker/stacks/action': { ok: true, job: 'j1', command: 'docker compose up -d' }, // A clean-up answers what it removed and freed, as the real server's docker.prune does.
  'POST /api/docker/prune': { ok: true, removed: 2, reclaimed: 1048576 },
  'POST /api/docker/*': { ok: true, name: 'atlas-web-1' },
  '/api/docker/job': (sent, { q }) => (Number(q.get('from')) ? { ok: true, title: 'docker pull nginx:alpine', text: '', next: 240, done: false, code: null } : { ok: true, title: 'docker pull nginx:alpine', text: 'alpine: Pulling from library/nginx\n4abcf2066143: Already exists\nfe2f1a9d2b27: Downloading 11.4 MB of 31.6 MB\nd0e1f2a3b4c5: Waiting\n', next: 240, done: false, code: null }),
};
/** What a socket says for a container's log and its shell: nothing of a real engine. */
const engine = (m, send) => {
  if (m.type === 'docker-logs-follow') { send({ type: 'docker-logs', ref: m.ref, frames: [{ stream: 'stdout', text: DK_LINES(Date.now()) }] }); return true; }
  if (m.type === 'docker-shell-open') { send({ type: 'docker-shell-data', ref: m.ref, data: '/ # ls /etc/nginx\r\nconf.d          mime.types      nginx.conf\r\nfastcgi_params  modules         scgi_params\r\n/ # nginx -v\r\nnginx version: nginx/1.27.3\r\n/ # ' }); return true; }
  return /^docker-/.test(m.type);
};

// ═══ Homepool: two networks of the owner's, a friend's laptop away, a phone over its cap ═══
const hpNode = (now, id, name, network, more = {}) => ({ id, name, network, kind: 'crundi-app', enabled: true, up: true, paused: false, connectedAt: now - 7 * HOUR, streams: 2, slots: 3, usage: { bytes: 120 * MB, conns: 40 }, lastSeenAt: now, ...more });
const AWAY = { up: false, info: null, connectedAt: 0, streams: 0, slots: 0, usage: { bytes: 0, conns: 0 } };
const hpUse = (id, block) => ({ socks: `socks5h://${id}:<secret>@127.0.0.1:4380`, http: `http://${id}:<secret>@127.0.0.1:4381`, status: `http://${id}:<secret>@127.0.0.1:4381/status`, login: `user ${id} (add @<network> to pin a network, #<n> for slot n), password: the key's secret`, fromDocker: 'host.docker.internal (with extra_hosts: ["host.docker.internal:host-gateway"]) or 172.17.0.1',
  ...(block ? { block: { any: 'socks5://host.docker.internal:4400', slots: '4401-4408 (slot N = 4400 + N)', status: 'http://host.docker.internal:4409/', from: ['homepool'], compose: ['PROXY_URL: socks5://host.docker.internal:4400', 'PROXY_STATUS_URL: http://host.docker.internal:4409/', 'extra_hosts: ["host.docker.internal:host-gateway"]'] } } : {}) });
const hpKey = (id, name, more) => ({ id, name, kind: 'software', networks: ['home'], enabled: true, slots: 4, expiresAt: null, dailyCapMb: 0, fallbackToServer: false, refusal: '', open: 0, use: hpUse(id, more.portBlock), ...more, usage: { bytes: 0, conns: 0, refused: 0, lastUsedAt: 0, ...more.usage }, status: { egressAvailable: false, fallbackInUse: false, refusal: '', slots: [], ...more.status } });
const homepool = (now, more = {}) => ({ ok: true, ports: { socks: 4380, http: 4381, blocks: [4400, 4600], hosts: ['127.0.0.1', '172.17.0.1'] },
  networks: [{ id: 'server', name: 'Server', builtin: true, live: 1 }, { id: 'pool', name: 'Standalone homepool', builtin: true, live: 2, enabled: true, pool: { up: true, liveCount: 2, nodes: [{ id: 'p1', name: 'The harbour office' }, { id: 'p2', name: 'The boat shed' }], error: '' } }, { id: 'home', name: 'Home', live: 2 }, { id: 'ines', name: 'Ines’s place', live: 0 }],
  nodes: [
    hpNode(now, 'n-phone', 'Pocket phone', 'home', { streams: 3, slots: 4, info: { platform: 'Android 16', network: 'mobile', publicIp: '203.0.113.7', mobileCapMb: 500, mobileBytesToday: 540 * MB }, usage: { bytes: 540 * MB, conns: 120 } }),
    hpNode(now, 'n-desk', 'Desk PC', 'home', { info: { platform: 'Windows 11', network: 'wifi', publicIp: '203.0.113.7', mobileCapMb: 0 } }),
    hpNode(now, 'n-spare', 'Spare phone', 'home', { paused: true, streams: 0, slots: 0, info: { platform: 'Android 14', network: 'mobile', publicIp: '198.51.100.20', pauseReason: 'on mobile data', mobileCapMb: 1000, mobileBytesToday: 120 * MB } }),
    hpNode(now, 'n-ines', 'Ines’s laptop', 'ines', { ...AWAY, kind: 'standalone', lastSeenAt: at(now, 2, 18.7) }), hpNode(now, 'n-box', 'Box in the shed', '', { ...AWAY, kind: 'standalone', enabled: false, lastSeenAt: 0 })],
  keys: [
    hpKey('k-tides', 'tide-reader', { networks: ['home', 'pool'], slots: 8, expiresAt: now + 7 * DAY, dailyCapMb: 2048, portBlock: true, ports: { base: 4400, status: 4409 }, allowFrom: ['homepool'], open: 2, usage: { bytes: 774 * MB, conns: 340, refused: 2, lastUsedAt: now - 10 * MIN }, status: { egressAvailable: true, slots: [{ slot: '1', node: 'n-phone', boundAt: iso(now - 50 * MIN) }, { slot: '2', node: 'n-desk', boundAt: iso(now - 40 * MIN) }] } }),
    hpKey('k-atlas', 'atlas', { kind: 'project', project: 'atlas', networks: ['ines'], fallbackToServer: true, usage: { bytes: 61 * MB, conns: 12, lastUsedAt: now - 90 * MIN }, status: { egressAvailable: true, fallbackInUse: true } }),
    hpKey('k-chat', 'Read the notices', { kind: 'chat', chatId: 'c0ffee12a9', chatTitle: 'Read the harbour notices', project: 'atlas', networks: ['ines'], slots: 2, expiresAt: now + DAY, dailyCapMb: 200, usage: { refused: 5 }, status: { refusal: 'no node of network "Ines’s place" is up' } }),
    hpKey('k-old', 'old-bot', { networks: ['server'], enabled: false, slots: 1, portBlock: false, refusal: 'switched off by the owner', usage: { refused: 1, lastUsedAt: at(now, 2, 11) }, status: { refusal: 'switched off by the owner' } })],
  requests: [
    { id: 'r-old', status: 'approved', kind: 'chat', name: 'Read the notices', chatId: 'c0ffee12a9', chatTitle: 'Read the harbour notices', project: 'atlas', networks: ['ines'], createdAt: now - 200 * MIN, decidedBy: 'chat', decidedAt: now - 190 * MIN },
    { id: 'r-no', status: 'refused', kind: 'project', chatId: 'c0ffee12a9', chatTitle: 'Read the harbour notices', project: 'atlas', networks: ['server'], createdAt: now - 400 * MIN, decidedBy: 'approvals', decidedAt: now - 380 * MIN }],
  settings: { poolBridge: { enabled: true }, bindTtlMs: HOUR }, usageDay: iso(now).slice(0, 10),
  log: [{ at: now - 10 * MIN, what: 'node-up', node: 'n-phone' }, { at: now - 60 * MIN, what: 'node-moved', node: 'n-ines', from: 'home', to: 'ines' }, { at: now - 120 * MIN, what: 'refused-login', user: 'k-old', from: '192.0.2.44' }, { at: now - 190 * MIN, what: 'request-approved', key: 'k-chat' }, { at: now - 191 * MIN, what: 'key-added', key: 'k-chat', networks: ['ines'] }, { at: now - 200 * MIN, what: 'request', project: 'atlas', kind: 'chat' }, { at: at(now, 1, 19), what: 'node-key-reissued', node: 'n-spare' }, { at: at(now, 1, 18.5), what: 'key-changed', key: 'k-old' }, { at: at(now, 3, 9), what: 'network-added', network: 'ines' }], ...more });
const asking = (now) => { const d = homepool(now); return { ...d, requests: [{ id: 'r-new', status: 'pending', kind: 'chat', name: 'chandler-prices', chatId: 'abcd1234ef', chatTitle: 'Compare the chandlers', project: 'harbour', networks: ['home'], reason: 'The shop refuses addresses of a data centre; its prices have to be read from a home line.', createdAt: now - 5 * MIN }, ...d.requests], log: [{ at: now - 5 * MIN, what: 'request', project: 'harbour', kind: 'chat' }, ...d.log] }; };
/** A square of dots that looks like a code and says nothing: no reader opens it. */
// The QR as the real server makes it (src/qr.js): the PC client reads its runs (homepool/rules.rs qr_runs), so a
// hand-made path with other commands would show no QR there and a false difference in the pair.
const NODE_QR = qrSvg('crundi-homepool://harbour.example.com/hpn_an-invented-node-key');
const NODE_CODE = 'crundi-homepool://harbour.example.com/hpn_an-invented-node-key';
const hpAct = (sent, { now }) => {
  const { ok, ...overview } = homepool(now), node = { id: 'n-new', key: 'hpn_an-invented-node-key', code: NODE_CODE, server: 'https://harbour.example.com', qr: NODE_QR, docker: `docker run -d --name crundi-homepool-node --restart unless-stopped -e HOMEPOOL_CODE='${NODE_CODE}' node:22-alpine` };
  return { ok: true, overview, ...(/^node-(add|reissue)$/.test(sent.action) ? { node } : {}), ...(/^key-(add|reissue)$/.test(sent.action) ? { key: { id: sent.id || 'k-new', name: sent.key?.name || 'buoy-watch' }, secret: 'hps_an-invented-secret', use: hpUse(sent.id || 'k-new', true) } : {}) };
};
const HP_BROWSER = { ok: true, key: { id: 'k-browser', enabled: true, networks: ['home', 'ines'], fallbackToServer: false }, refusal: '', networks: [{ id: 'home', name: 'Home', exit: { name: 'Desk PC', publicIp: '203.0.113.7' } }, { id: 'ines', name: 'Ines’s place', exit: null, refusal: 'no node is up' }],
  available: [{ id: 'server', name: 'Server' }, { id: 'pool', name: 'Standalone homepool' }, { id: 'home', name: 'Home' }, { id: 'ines', name: 'Ines’s place' }], chats: [{ id: 'c0ffee12a9', title: 'Read the harbour notices', project: 'atlas' }], projects: ['harbour'] };

// ═══ Workers: the fixture of the storage page, on machines nobody has, its times moved to now ═══
const FIXTURE = readFileSync(new URL('../../../scripts/fixtures/workers-storage-ui.json', import.meta.url), 'utf8')
  .replace(/"hostname": ?"[^"]*-RP-15"/g, '"hostname":"studio-pc"').replace(/(Users\\\\|\/home\/)[a-z]+/g, '$1sam');
const workers = (() => {
  const d = JSON.parse(FIXTURE);
  return (now) => {
    const move = (v) => (typeof v === 'number' && v > 1.7e12 && v < 1.9e12 ? v - d.now + now : typeof v === 'string' && /^20\d\d-\d\d-\d\dT[\d:.]+Z$/.test(v) ? iso(Date.parse(v) - d.now + now) : Array.isArray(v) ? v.map(move) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, move(x)])) : v);
    return move(d);
  };
})();
const jobs = (now) => [
  { job: 'j-run', command: 'cargo build --release', project: 'crundi', branch: 'dev', commit: '4f1c2ab90d', state: 'running', running: true, phase: 'running', createdAt: iso(now - 6 * MIN), durationMs: 6 * MIN },
  { job: 'j-ok', command: 'npm test', project: 'crundi', branch: 'dev', commit: '4f1c2ab90d', state: 'done', exitCode: 0, createdAt: iso(now - 3 * HOUR), durationMs: 94_000, artifacts: { count: 2, bytes: 1.4 * MB } },
  { job: 'j-bad', command: 'node scripts/make-installer.mjs', project: 'crundi', source: 'copy', state: 'failed', exitCode: 1, createdAt: iso(now - 26 * HOUR), durationMs: 41_000 }];
const JOB_LOG = ['   Compiling harbour-tides v0.4.0', '   Compiling harbour-client v0.4.0', 'warning: unused variable: `wind`', '  --> src/tides.rs:41:9', '    Building [=====================>   ] 412/471: harbour-client'].join('\n');
const HISTORY = (now) => [[1, 'terminal-closed'], [1, 'terminal-opened'], [12, 'renamed', { to: 'Studio PC' }], [40, 'joined', { kind: 'native' }]].map(([d, type, more], i) => ({ at: iso(at(now, d) - i * MIN), type, ...more }));
/** What is asked of a PC, with one of the fixture's states of the Studio PC in place of its storage. */
const worker = (state) => (sent, { now }) => {
  const d = workers(now);
  if (/^worker-storage(-status)?$/.test(sent.action)) return (state && sent.id === 'w-studio' && d.states[state]) || d.storage[sent.id] || { ok: true, worker: sent.id, online: false, supported: false, report: null, reportAt: null, scan: null, clean: null };
  if (sent.action === 'code') return { ok: true, code: 'B4RT-H9XX', expiresAt: iso(now + 15 * MIN) };
  if (sent.action === 'jobs') return { ok: true, jobs: sent.id === 'w-studio' ? jobs(now) : [] };
  if (sent.action === 'job-log') return { ok: true, job: { ...jobs(now)[0], notes: ['The code of dev at 4f1c2ab was sent.'], tail: JOB_LOG } };
  return sent.action === 'history' ? { ok: true, history: HISTORY(now) } : { ok: true };
};
const shell = (m, send) => {
  if (m.type === 'worker-term-open') setTimeout(() => send({ type: 'worker-term-data', ref: m.ref, data: 'Windows PowerShell\r\n\r\nPS C:\\Users\\sam\\crundi-work> git --version\r\ngit version 2.47.1.windows.1\r\nPS C:\\Users\\sam\\crundi-work> ' }), 200);
  return /^worker-term-/.test(m.type);
};

// ═══ Browsers: two on the server, one in a PC's app ═══
const BROWSERS = [
  { key: 'b-tides', alias: 'harbour', name: 'the tides page', url: 'http://localhost:4310/tides?day=today', width: 393, height: 852, consoleLogCount: 0, on: 'server' },
  { key: 'b-chart', alias: 'harbour', name: 'browser-1798000000000', url: 'https://tides.example.com/chart', width: 1280, height: 720, consoleLogCount: 3, on: 'desktop', hostName: 'Studio PC' },
  { key: 'b-form', alias: 'harbour', name: 'the berth form', url: 'http://localhost:4310/berths/new', width: 1280, height: 720, consoleLogCount: 1, on: 'server' }];
const shot = (sent, { path }) => { const b = BROWSERS.find((x) => path.includes(`/${x.key}/`)); return b.key === 'b-form' ? refused('It is still loading') : { ok: true, data: picture(b.width, b.height).toString('base64') }; };

// ═══ The PC app around the page: what only it has, said by a script before the page's own ═══
// "This PC" of Homepool and the browser drawer ask the PC app's bridge (`window.api`), which a browser has not.
// These stand in for it: the page, its code and its stylesheets are the web's own.
const stub = (body) => `<script>(() => { ${body} })();</script>`;
const NODE_PC = `{ configured: true, enabled: true, state: 'connected', name: 'desk-pc', deviceId: 'dev-1', node: { id: 'n-desk', name: 'Desk PC', network: 'home', networkName: 'Home' }, publicIp: '203.0.113.7', connectedAt: Date.now() - 7200e3, streams: 2, bytesUp: 1e8, bytesDown: 4e8, serverView: { slots: 3, bytesToday: 3e8, connsToday: 80, keys: ['tide-reader'] }, log: [[120, 'connected'], [115, 'slot 1 bound to Desk PC'], [40, 'slot 2 bound to Desk PC']].map(([m, t]) => new Date(Date.now() - m * 6e4).toTimeString().slice(0, 5) + ' ' + t) }`;
/** The PC is not the server's (the page is at 127.0.0.1 here, which says it is). */
const thisPc = (st) => stub(`const st = ${st}; window.api = { homepool: { status: async () => st, start: async () => ({ ok: true, status: st }), stop: async () => ({ ok: true, status: st }) } };
  let v; Object.defineProperty(window, 'CrundiHomepool', { configurable: true, get: () => v, set: (x) => { const mount = x.mount; v = { ...x, mount: (el, o) => mount(el, { ...o, localServer: false }) }; } });`);
/** Settings' own page of this PC: the app's update, and the PC as a worker. */
const deviceApp = stub(`const u = { enabled: true, available: true, downloading: false, downloaded: false, percent: 0, version: '4.9.0', latestKind: 'production', channel: 'production', current: '4.8.2', launch: true }, said = async () => u, w = { available: true, configured: true, enabled: true, server: location.origin, name: 'Desk PC', state: 'online', workDir: '/home/sam/crundi-work' };
  window.api = { getUpdateState: said, onUpdateStatus() {}, checkForUpdates: said, setUpdateChannel: said, setAutoUpdate: said, setStartup: said, installUpdate: said, worker: { status: async () => w, start: async () => w, enable: async () => ({ ok: true }), disable: async () => w, setDir: async () => ({ ok: true }), onStatus() {} } };`);
const SITE = `<!doctype html><body style="margin:0;font:15px/1.5 system-ui;color:#1c2733;background:#f4f7fa"><div style="background:#1d4e63;color:#fff;padding:18px 24px;font-size:19px">Harbour tides</div><div style="padding:24px;max-width:560px"><h1 style="font-size:26px;margin:0 0 8px">Today</h1><p>High water at 06:42 and 19:08. The wind turns north in the afternoon.</p><table style="width:100%;border-collapse:collapse">${[['06:42', 'High', '4.1 m'], ['12:55', 'Low', '0.9 m'], ['19:08', 'High', '4.3 m']].map((r) => `<tr>${r.map((c) => `<td style="border-bottom:1px solid #cfd9e2;padding:9px 0">${c}</td>`).join('')}</tr>`).join('')}</table><p><button style="font:inherit;padding:8px 16px;border:0;border-radius:6px;background:#1d4e63;color:#fff">Book a berth</button></p></div></body>`;
const DRAWER = stub(`const said = {}, on = (k) => (f) => { said[k] = f; }, ok = async () => ({ ok: true });
  const make = document.createElement.bind(document);
  document.createElement = (t, o) => { if (String(t).toLowerCase() !== 'webview') return make(t, o); const w = make('webview'); let n = 0; w.getWebContentsId = () => 7; const seen = new MutationObserver(() => { if (w.isConnected && !n++) { seen.disconnect(); setTimeout(() => w.dispatchEvent(new Event('dom-ready')), 50); } }); seen.observe(document, { childList: true, subtree: true }); return w; };
  const page = (tabId, url) => { const w = [...document.querySelectorAll('.brd-wv')].find((x) => x.dataset.tab === tabId); if (!w) return ok(); const f = make('iframe'); f.srcdoc = ${JSON.stringify(SITE)}; f.style.cssText = 'width:100%;height:100%;border:0;background:#fff'; w.replaceChildren(f); setTimeout(() => said.state && said.state({ tabId, url, title: 'Harbour tides', canGoBack: true, canGoForward: false, loading: false, logins: 1 }), 80); return ok(); };
  const items = [['Harbour tides', '', 4], ['Book a berth', 'berths/new', 26], ['The week ahead', 'week', 95], ['Wind and waves', 'wind', 1500], ['Harbour notices', 'notices', 3100]].map(([title, p, m]) => ({ title, url: 'https://tides.example.com/' + p, at: Date.now() - m * 60000 }));
  window.api = { wbrowser: { drawer: { attach: ok, detach: ok, navigate: page, nav: ok, emulate: ok, visible: ok, devtools: ok, reply() {}, ready() {}, capture: async () => ({ ok: false }), describe: async () => ({ elements: [] }), clear: async () => ({ ok: true, cleared: ['history', 'cache'] }),
    info: async () => ({ mode: 'remote', status: 'tunnel', labels: { client: 'This PC', server: 'Server' } }), history: async (q) => ({ items: items.filter((h) => (h.title + h.url).toLowerCase().includes(String(q).toLowerCase())) }), onState: on('state'), onInfo: on('info'), onRequest: on('request'),
    pw: { onOffer: on('offer'), onFillOffer: on('fill'), answer: ok, dismissFill: ok, fill: ok, list: async () => ({ ok: true, available: true, logins: [{ id: 'l1', origin: 'https://tides.example.com', username: 'sam@example.com' }, { id: 'l2', origin: 'https://berths.example.org', username: 'harbour' }], never: ['https://bank.example.net'] }), reveal: async () => ({ ok: true, password: 'an-invented-password' }), remove: ok, unnever: ok, clear: ok } } } };`);

// ═══ Secrets a chat asks for ═══
const wanted = (id) => [
  { id: 'rq1', secretId: id('DEPLOY_SSH_KEY'), secretName: 'DEPLOY_SSH_KEY', project: 'harbour', reason: 'To publish the tides page', kind: 'run', command: 'ssh -i "$KEY_FILE" deploy@tides.example.com ./publish.sh', envName: 'KEY_FILE', lock: 'passphrase', needsUpgrade: false, sessionId: '' },
  { id: 'rq2', secretId: id('GRAFANA_WEBHOOK_SECRET'), secretName: 'GRAFANA_WEBHOOK_SECRET', project: 'harbour', reason: 'To check that an alert is really theirs', kind: 'get', command: '', envName: '', lock: 'pin', needsUpgrade: true, sessionId: '' }];
const asked = over((d) => ({ ...d, requests: wanted((n) => (d.secrets.find((s) => s.name === n) || {}).id) }));
// Phase 2 (next-2.md E): a request whose command is 20 lines long, the first of the two.
const CMD20 = ['set -e', ...Array.from({ length: 18 }, (_, i) => `scp -i "$KEY_FILE" dist/tide-${i + 1}.json deploy@tides.example.com:/srv/tides/day-${i + 1}.json`), 'ssh -i "$KEY_FILE" deploy@tides.example.com ./publish.sh --all'].join('\n');
const wantedLong = (id) => wanted(id).map((r, i) => (i === 0 ? { ...r, command: CMD20 } : r));
const askedLong = over((d) => ({ ...d, requests: wantedLong((n) => (d.secrets.find((s) => s.name === n) || {}).id) }));

// ═══ In every scene of this delivery ═══
// What is typed in a picture stays in it: the next one, and the PC client's, find the page as it was.
const kept = (sent) => (sent.action === 'save' ? { ok: true, version: (Number(sent.baseVersion) || 0) + 1 } : null);
/** The map with some of its ideas; never those of another delivery's projects. */
const ideas = (is) => over((d) => ({ ...d, mindmap: { ...d.mindmap, nodes: d.mindmap.nodes.filter(is) } }));
/** The schedules as if some had run, their keys plainly invented. */
const schedules = over((d, { now }) => ({ ...d, schedules: (d.schedules || []).map((s) => ({ ...s, webhook: s.webhook ? { ...s.webhook, key: 'an-invented-key-for-a-picture', secret: 'an-invented-secret-for-a-picture' } : s.webhook, lastRun: { 'Look at the lines': iso(at(now, 2, 7.5)), 'A boat calls ahead': iso(at(now, 0, 7.1)), 'Tests every weekday': iso(at(now, 1, 7.5)) }[s.name] || s.lastRun })) }));
export const everywhere = {
  'POST /api/notes': kept, '/api/mindmap': ideas((n) => !n.effectiveProject || ['harbour', 'quay'].includes(n.effectiveProject)), '/api/schedules': schedules, 'POST /api/inbox/read': { ok: true },
  '/api/services': { services: SERVICES }, '/api/services/*': svcLog, 'POST /api/services': { ok: true }, 'POST /api/services/*': { ok: true }, ...docker,
  '/api/homepool': of(homepool), 'POST /api/homepool': hpAct, '/api/homepool/browser': HP_BROWSER, '/api/workers': of((now) => workers(now).list), 'POST /api/workers': worker(),
  '/api/browsers': { browsers: BROWSERS, places: { server: true, desktop: true } }, '/api/browsers/*': shot, 'POST /api/browsers/*': { ok: true },
  '/api/media/list': over((d) => ({ ...d, items: (d.items || []).filter((i) => ['harbour', 'quay'].includes(i.project)) })),
  '/api/stats': stats, '/api/maintenance': { tasks: TASKS }, 'POST /api/maintenance': { ok: true, freed: GB }, '/api/collaborators': of(people), 'POST /api/collaborators': team, '/api/server-logs': of(serverLog),
  '/api/forwards': () => ({ ok: true, forwards: FORWARDS(), domain: 'harbour.example.com' }), '/api/forwards/options': OPTIONS, 'POST /api/forwards': { ok: true }, '/api/tunnel': { tunnelUrl: 'https://harbour.example.com', tunnels: { main: { status: 'active' } }, named: true, target: '127.0.0.1:8080' },
  '/api/update/status': of(update), '/api/claude-update/status': of(claude), '/api/settings': of(settings), '/api/auth/config': signin, '/api/backup': of(backup),
  '/api/backup/list': of((now) => ({ ok: true, items: [2, 9, 16].map((d, i) => ({ key: `crundi/${d}.bak`, at: at(now, d, 3), size: (148 - i * 3) * MB, reason: i === 1 ? 'manual' : 'scheduled', host: 'harbour-server' })) })),
  '/api/claude-autocompact': { ok: true, env: null, sizes: [200000, 300000, 400000, 600000, 800000, 1000000], models: [['fable', 'Fable 5.2', 'auto'], ['opus', 'Opus 5.5', 400000], ['sonnet', 'Sonnet 5.5', 'auto'], ['haiku', 'Haiku 5.5', 200000]].map(([id, name, value]) => ({ id, full: `claude-${id}`, name, window: 1000000, value, from: value === 'auto' ? 'none' : 'settings' })) },
  '/api/chat-defaults': { ok: true, permissionMode: 'acceptEdits', autocompact: '' },
  '/api/notify/channels': CHANNELS, '/api/auth/sessions': of(sessions), '/api/push/mobile': of(push),
  '/api/skills': of(skills), '/api/skills/detail': skillDetail, '/api/skills/file': (sent, { q }) => ({ ok: true, path: q.get('path'), text: SKILL_MD, size: SKILL_MD.length, editable: true }),
  '/api/voice/settings': of(voice), '/api/voice/brain-stats': STATS, '/api/voice/voices': VOICES, '/api/voice/wakeups': of(wakeups), '/api/voice/memory': memory, '/api/voice/speaker': speaker,
  '/api/voice/kid': of(kid), '/api/voice/kid/games': of(games), 'POST /api/voice/kid/games': { ok: true }, '/api/voice/kid/progress': of(progress), '/api/voice/kid/friend': FRIEND, '/api/lock': of(lock),
};

// ═══ The scenes ═══
export const scenes = {
  '4b-plain': {},
  // ─── Settings ───
  '4b-update': { calls: { '/api/update/status': of((now) => update(now, { latest: '1.23.1', available: true })), '/api/claude-update/status': of((now) => claude(now, { latest: '2.1.357', available: true, beyondTested: true })) } },
  '4b-updating': { calls: { '/api/update/status': of((now) => ({ ...update(now, { latest: '1.23.1', available: true, applying: true }), log: UPDATING })) } },
  '4b-update-failed': { calls: { '/api/update/status': of((now) => ({ ...update(now, { latest: '1.23.1', available: true, failure: { reason: 'The update stopped: there was no room left on the disk. The version that runs was not touched.' } }), log: FAILED })) } },
  '4b-backup-running': { calls: { '/api/backup': of((now) => backup(now, { running: { reason: 'manual', phase: 'uploading', done: 96 * MB, total: 148 * MB, startedAt: now - 40_000 } })) } },
  '4b-backup-due': { calls: { '/api/backup': of((now) => backup(now, { waiting: { slot: now - HOUR, since: now - HOUR } })) } },
  '4b-backup-new': { calls: { '/api/backup': of((now) => backup(now, { storage: { ...STORAGE, endpoint: '', bucket: '', accessKeyId: '', hasSecret: false }, hasPassphrase: false, configured: false, last: null, nextAt: null, schedule: { enabled: false, frequency: 'daily', time: '03:00', weekday: 0, everyHours: 12 } })) } },
  '4b-no-wakeups': { calls: { '/api/voice/wakeups': of((now) => wakeups(now, false)) } },
  '4b-kid-on': { calls: { '/api/voice/kid': of((now) => kid(now, { on: true, since: now - 18 * MIN, by: 'settings', playing: 'Count the boats' })) } },
  // Phase 2 (next-2.md D, capability 'voice-kid-screen'): where the kid screen runs. KID_PAGE is the page id the
  // PC client of the pictures is given (CRUNDI_TEST_PAGE_ID, test/kid-shots.mjs): there it is this client's own.
  ...Object.fromEntries(Object.entries(KID_SCREENS).map(([n, screen]) => [`4b-kid-${n}`, kidOn(screen)])),
  '4b-no-pin': { calls: { '/api/voice/kid': of((now) => kid(now, { pinSet: false })), '/api/lock': of((now) => lock(now, { pinSet: false })) } },
  '4b-pin-refused': { calls: { 'POST /api/voice/kid/pin': refused('Too many wrong tries. Wait 58 seconds, then try again.', 423) } },
  '4b-locked': { calls: { '/api/lock': of((now) => lock(now, { on: true, mode: 'visible', since: at(now, 0, 8.5), by: 'settings', auto: { on: true, minutes: 10, mode: 'visible' } })) } },
  '4b-locked-full': { calls: { '/api/lock': of((now) => lock(now, { on: true, mode: 'full', since: at(now, 0, 8.5), by: 'keys' })) } },
  '4b-auto-lock': { calls: { '/api/lock': of((now) => lock(now, { auto: { on: true, minutes: 10, mode: 'visible' } })) } },
  // ─── Notes ───
  // The disk is full: nothing that is typed can be saved.
  '4b-notes-refused': { calls: { 'POST /api/notes': (sent) => (sent.action === 'save' ? refused('There is no room left on the disk') : null) } },
  // ─── The mind map and the schedules ───
  '4b-map': { calls: { '/api/mindmap': ideas((n) => !n.effectiveProject || n.effectiveProject === 'quay') } },
  '4b-map-refused': { calls: { '/api/mindmap': ideas((n) => !n.effectiveProject || n.effectiveProject === 'quay'), 'POST /api/mindmap': refused('There is no room left on the disk') } },
  '4b-map-empty': { calls: { '/api/mindmap': over((d) => ({ ...d, mindmap: { ...d.mindmap, nodes: [] } })) } },
  '4b-map-gone': { calls: { '/api/mindmap': say(500, { ok: false, error: 'The map’s file cannot be read' }) } },
  '4b-no-schedules': { calls: { '/api/schedules': over((d) => ({ ...d, schedules: [] })) } },
  '4b-schedule-refused': { calls: { 'POST /api/schedules': refused('There is no room left on the disk') } },
  // ─── Media, Inbox, Secrets ───
  '4b-uploads': { calls: { 'POST /api/media/upload': (sent) => (/^wait/.test(sent.name || '') ? NEVER : refused('It is larger than the 200 MB a file may have')) } },
  '4b-no-messages': { calls: { '/api/inbox/threads': { ok: true, unread: 0, threads: [] }, '/api/inbox': { ok: true, items: [], unread: 0 } } },
  '4b-inbox-gone': { calls: { '/api/inbox/threads': say(500, { ok: false, error: 'The inbox’s file cannot be read' }) } },
  '4b-secret-asked': { calls: { '/api/secrets': asked }, stream: { 'secret-requests': () => ({ requests: wanted((n) => n) }) } },
  '4b-secret-long': { calls: { '/api/secrets': askedLong }, stream: { 'secret-requests': () => ({ requests: wantedLong((n) => n) }) } },
  '4b-no-secrets': { calls: { '/api/secrets': over((d) => ({ ...d, secrets: [], requests: [] })) } },
  // ─── Services, Docker ───
  '4b-collaborator': { behind: '4b-collaborator', calls: { '/api/services': HERS } },
  '4b-asked-owner': { behind: '4b-collaborator', calls: { '/api/services': HERS, 'POST /api/services': say(202, { ok: false, pendingApproval: true, requestId: 'r1', error: 'Sent to the project owner.' }) } },
  '4b-no-services': { calls: { '/api/services': { services: [] }, '/api/forwards': { ok: true, forwards: [], domain: 'harbour.example.com' } } },
  '4b-no-engine': { calls: { '/api/docker/status': { ok: true, installed: true, reachable: false, error: 'The Docker socket /var/run/docker.sock does not answer.', version: '', apiVersion: '', os: '', arch: '' } } },
  // ─── Homepool, Workers, Browsers ───
  '4b-this-pc': { page: thisPc(NODE_PC) },
  '4b-device-app': { page: deviceApp },
  '4b-this-pc-not-shared': { page: thisPc(`{ configured: false, name: 'desk-pc', deviceId: 'dev-1' }`) },
  '4b-homepool-asked': { calls: { '/api/homepool': of(asking) } },
  '4b-no-homepool': { calls: { '/api/homepool': of((now) => homepool(now, { networks: homepool(now).networks.slice(0, 2).map((n) => (n.id === 'pool' ? { ...n, live: 0, enabled: false, pool: { up: false, liveCount: 0, nodes: [], error: '' } } : n)), nodes: [], keys: [], requests: [], log: [] })) } },
  ...Object.fromEntries(['cleaning', 'cleaned', 'partial', 'measuring'].map((s) => [`4b-worker-${s}`, { calls: { 'POST /api/workers': worker(`studio-${s}`) } }])),
  '4b-no-workers': { calls: { '/api/workers': { ok: true, workers: [], codes: [] } } },
  // A server from before it could say what a PC keeps.
  '4b-old-workers': { calls: { '/api/handshake': over((d) => ({ ...d, server: { ...d.server, capabilities: d.server.capabilities.filter((c) => c !== 'worker-storage') } })) } },
  '4b-drawer': { page: DRAWER },
  '4b-no-browsers': { calls: { '/api/browsers': { browsers: [], places: { server: true, desktop: false } } } },
};
