// USERPROFILE as the tests set it (a temp folder): with no AppData in it, and with AppData\Local and Roaming made.
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
const [mode, base] = process.argv.slice(2);
const home = join(base, 'uprof-' + mode);
rmSync(home, { recursive: true, force: true });
mkdirSync(join(home, 'tmp'), { recursive: true });
if (mode === 'appdata') { mkdirSync(join(home, 'AppData', 'Local'), { recursive: true }); mkdirSync(join(home, 'AppData', 'Roaming'), { recursive: true }); }
process.env.USERPROFILE = home; process.env.HOME = home;
for (const k of ['TEMP', 'TMP', 'TMPDIR']) process.env[k] = join(home, 'tmp');
process.env.DATA_DIR = join(home, 'data'); process.env.DOTENV_PATH = join(home, 'no.env'); process.env.CRUNDI_DEV = '1';
process.env.CRUNDI_CHROME_START_MS = '40000';
const b = await import(new URL('file:///' + join(process.cwd(), 'src', 'browser-headless.js').replace(/\\/g, '/')).href);
const t0 = Date.now();
const r = await b.handle({ type: 'browserOpen', key: 'u', url: 'about:blank' });
console.log(mode, Date.now() - t0, 'ms', JSON.stringify(r).slice(0, 500));
await b.stopForExit(10000);
process.exit(0);
