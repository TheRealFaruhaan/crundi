#!/usr/bin/env node
/**
 * test-project-icon.mjs: a project's own icon is found, and only a real one.
 *
 * Run: node scripts/test-project-icon.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { findProjectIcon, looksLikeIcon, pngFromIco, pngFromIcoBitmap, readProjectIcon, storedIcon, projectIconUrl, isProjectIconUrl } from '../src/project-icon.js';

let failures = 0;
const ok = (cond, label) => { if (!cond) failures++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); };

// The start of a PNG is enough to tell its size: signature, then IHDR.
function png(w, h) {
  const b = Buffer.alloc(64);
  b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
}
function ico(inner) {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head[6] = 64; head[7] = 64;
  head.writeUInt32LE(inner.length, 14); head.writeUInt32LE(22, 18);
  return Buffer.concat([head, inner]);
}

const root = mkdtempSync(join(tmpdir(), 'crundi-icon-'));
try {
  ok(findProjectIcon(root) === null, 'a project with no icon has none');
  ok(projectIconUrl('p', root, '') === '', 'and is given no address, so its letters are drawn');

  // Not just any picture.
  mkdirSync(join(root, 'public'), { recursive: true });
  writeFileSync(join(root, 'public', 'screenshot.png'), png(512, 512));
  writeFileSync(join(root, 'public', 'hero.png'), png(512, 512));
  ok(findProjectIcon(root) === null, 'a picture that is not named as an icon is not taken for one');
  writeFileSync(join(root, 'public', 'logo.png'), png(900, 240));
  ok(findProjectIcon(root) === null, 'a wide wordmark called logo.png is passed over');
  writeFileSync(join(root, 'favicon.png'), png(16, 16));
  ok(findProjectIcon(root) === null, 'so is one too small to draw');
  writeFileSync(join(root, 'icon.png'), Buffer.from('this is not a picture at all, only a name'));
  ok(findProjectIcon(root) === null, 'and a file that is not a picture, whatever it is called');

  writeFileSync(join(root, 'public', 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>');
  let found = findProjectIcon(root);
  ok(found && found.rel === 'public/favicon.svg', 'a square drawing named favicon is an icon');
  writeFileSync(join(root, 'public', 'favicon.ico'), ico(png(64, 64)));
  found = findProjectIcon(root);
  ok(found && found.rel === 'public/favicon.ico', 'a .ico is preferred to a drawing: a phone can draw what is inside it');
  const served = readProjectIcon(found);
  ok(served.type === 'image/png' && served.body.readUInt32BE(0) === 0x89504e47, 'and it is served as the PNG it holds');
  ok(pngFromIco(Buffer.from('nonsense that is long enough to read')) === null, 'something that is not a .ico yields nothing');
  writeFileSync(join(root, 'public', 'apple-touch-icon.png'), png(180, 180));
  writeFileSync(join(root, 'public', 'icon-512.png'), png(512, 512));
  found = findProjectIcon(root);
  ok(found && found.rel === 'public/icon-512.png', 'a big square PNG named as an icon wins');

  // Stored, checked, and kept up to date.
  const url1 = projectIconUrl('My Project', root, found.file);
  ok(isProjectIconUrl(url1) && url1.startsWith('/api/project-icon?project=My%20Project&v='), 'the address names the project and a version');
  writeFileSync(found.file, Buffer.concat([png(512, 512), Buffer.from('changed')]));
  utimesSync(found.file, new Date(), new Date(Date.now() + 5000));
  const url2 = projectIconUrl('My Project', root, found.file);
  ok(url2 && url2 !== url1, 'a changed file has a new address, so everything fetches it again');
  rmSync(found.file);
  ok(storedIcon(root, found.file) === null && projectIconUrl('My Project', root, found.file) === '', 'a stored icon that has gone falls back to the letters');
  ok(storedIcon(root, join(root, 'public', 'hero.png')) !== null, 'a stored path is trusted for its name, having been chosen once');
  writeFileSync(join(root, 'public', 'logo.png'), png(900, 240));
  ok(storedIcon(root, join(root, 'public', 'logo.png')) === null, 'but not when it has stopped being an icon');

  // Never a file outside the project.
  const outside = mkdtempSync(join(tmpdir(), 'crundi-icon-out-'));
  try {
    writeFileSync(join(outside, 'secret.png'), png(256, 256));
    const bare = mkdtempSync(join(tmpdir(), 'crundi-icon-bare-'));
    try {
      // Windows without Developer Mode may not make links (EPERM): that case is then skipped, not failed.
      let linked = true;
      try { symlinkSync(join(outside, 'secret.png'), join(bare, 'icon.png')); } catch (e) { if (e && (e.code === 'EPERM' || e.code === 'EACCES')) linked = false; else throw e; }
      if (linked) ok(findProjectIcon(bare) === null, 'a link out of the project is not its icon');
      else console.log('SKIP  a link out of the project is not its icon (this system cannot make links)');
      ok(storedIcon(bare, join(outside, 'secret.png')) === null, 'nor is a stored path that points outside it');
    } finally { rmSync(bare, { recursive: true, force: true }); }
  } finally { rmSync(outside, { recursive: true, force: true }); }

  ok(!isProjectIconUrl('/api/secrets?project=x&v=1') && !isProjectIconUrl('https://evil.example/api/project-icon?project=x&v=1'), 'only this address is ever sent to a phone');
  // An old-style .ico: a 2 by 2 bitmap, 24 bits, bottom row first, with a mask.
  {
    const dib = Buffer.alloc(40 + 16 + 8);
    dib.writeUInt32LE(40, 0); dib.writeInt32LE(2, 4); dib.writeInt32LE(4, 8); dib.writeUInt16LE(1, 12); dib.writeUInt16LE(24, 14);
    // bottom row: blue, green.  top row: red, white (masked out).
    Buffer.from([255, 0, 0, 0, 255, 0, 0, 0]).copy(dib, 40);
    Buffer.from([0, 0, 255, 255, 255, 255, 0, 0]).copy(dib, 48);
    dib[56] = 0;            // mask, bottom row: both drawn
    dib[60] = 0b01000000;   // mask, top row: the second one is see-through
    const out = pngFromIcoBitmap(ico(dib));
    ok(out && out.readUInt32BE(0) === 0x89504e47 && out.readUInt32BE(16) === 2 && out.readUInt32BE(20) === 2, 'an old-style .ico is turned into a PNG of the same size');
    const idat = out.indexOf('IDAT', 0, 'latin1');
    const raw = inflateSync(out.subarray(idat + 4, idat + 4 + out.readUInt32BE(idat - 4)));
    const px = (x, y) => [...raw.subarray(y * 9 + 1 + x * 4, y * 9 + 5 + x * 4)].join(',');
    ok(px(0, 0) === '255,0,0,255' && px(1, 0).endsWith(',0') && px(0, 1) === '0,0,255,255' && px(1, 1) === '0,255,0,255', 'with its rows the right way up, its colours in order and its mask as see-through');
    ok(looksLikeIcon(out, 'image/png') === false && pngFromIcoBitmap(Buffer.from('not an icon, just some bytes here')) === null, 'and nonsense yields nothing');
  }
  ok(looksLikeIcon(png(64, 70), 'image/png') && !looksLikeIcon(png(64, 90), 'image/png'), 'near enough square counts, an oblong does not');
} finally {
  rmSync(root, { recursive: true, force: true });
}

// A mark made for a dark background comes first: Crundi is dark.
const dark = mkdtempSync(join(tmpdir(), 'crundi-icon-dark-'));
try {
  const svg = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="${fill}" d="M0 0h100v100z"/></svg>`;
  mkdirSync(join(dark, 'public', 'brand'), { recursive: true });
  writeFileSync(join(dark, 'public', 'icon-512.png'), png(512, 512));
  ok(findProjectIcon(dark).rel === 'public/icon-512.png', 'dark: with no dark version, the usual pick stands');
  writeFileSync(join(dark, 'public', 'brand', 'logo-dark.svg'), svg('#20272f'));
  ok(findProjectIcon(dark).rel === 'public/icon-512.png', 'dark: a "dark" SVG drawn in dark colours is not a dark-mode mark');
  writeFileSync(join(dark, 'public', 'brand', 'mark.svg'), svg('#e1604b'));
  writeFileSync(join(dark, 'public', 'brand', 'mark_dark.svg'), svg('#e1604b'));
  ok(findProjectIcon(dark).rel === 'public/icon-512.png', 'dark: a dark copy identical to the plain file is passed over');
  writeFileSync(join(dark, 'public', 'brand', 'acme-mark-white.svg'), svg('#ffffff'));
  ok(findProjectIcon(dark).rel === 'public/brand/acme-mark-white.svg', 'dark: a white mark in a brand folder is used before the usual icon');
  writeFileSync(join(dark, 'public', 'logo-inverse.png'), png(900, 240));
  ok(findProjectIcon(dark).rel === 'public/brand/acme-mark-white.svg', 'dark: an oblong dark logo is still not an icon');
  writeFileSync(join(dark, 'public', 'icon-white.png'), png(256, 256));
  ok(findProjectIcon(dark).rel === 'public/icon-white.png', 'dark: a dark-mode PNG beats a dark-mode SVG');
} finally {
  rmSync(dark, { recursive: true, force: true });
}

// ─── T15: your own icon (phase 2, the project icon card I1 to I5) ───
// Uploaded by the owner, kept in Crundi's data folder, first in the order,
// and never a single byte written, moved or deleted in the project's folder.
// Everything runs in temp folders, passed as HOME and USERPROFILE (and the
// rest of what config.js reads) so nothing of a real install is touched.
{
  const tmp = mkdtempSync(join(tmpdir(), 'crundi-own-icon-'));
  const home = join(tmp, 'home'), dataDir = join(tmp, 'data'), projectsDir = join(tmp, 'projects');
  for (const d of [home, dataDir, projectsDir]) mkdirSync(d, { recursive: true });
  writeFileSync(join(tmp, 'empty.env'), '');
  Object.assign(process.env, {
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'), APPDATA: join(home, 'AppData'),
    DOTENV_PATH: join(tmp, 'empty.env'), DATA_DIR: dataDir, PROJECTS_DIR: projectsDir,
  });
  try {
    const { config } = await import('../src/config.js');
    ok(config.dataDir === dataDir && config.projectsDir === projectsDir, 'T15: the test runs on temp data and project folders');
    const routes = await import('../src/project-icon-routes.js');
    const store = await import('../src/project-store.js');
    const icon = await import('../src/project-icon.js');
    const { ROLE_OWNER, ROLE_COLLABORATOR } = await import('../src/access-policy.js');
    const cv = await import('../src/client-version.js');
    const { EventEmitter } = await import('node:events');
    const { createHash } = await import('node:crypto');
    const { readdirSync, statSync, readFileSync, existsSync, lstatSync } = await import('node:fs');

    // Real pictures of each kind, as small as they come.
    const realPng = (w, h, shade = 200) => icon.pngFromRgba(Buffer.alloc(w * h * 4, shade), w, h);
    const jpeg = (w, h) => Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
      0xff, 0xd9]);
    const webpLossless = (w, h) => {
      const b = Buffer.alloc(40);
      b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(32, 4); b.write('WEBP', 8, 'latin1'); b.write('VP8L', 12, 'latin1');
      b.writeUInt32LE(20, 16); b[20] = 0x2f; b.writeUInt32LE(((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14), 21);
      return b;
    };
    const webpLossy = (w, h) => {
      const b = Buffer.alloc(40);
      b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(32, 4); b.write('WEBP', 8, 'latin1'); b.write('VP8 ', 12, 'latin1');
      b.writeUInt32LE(20, 16); b[23] = 0x9d; b[24] = 0x01; b[25] = 0x2a; b.writeUInt16LE(w, 26); b.writeUInt16LE(h, 28);
      return b;
    };
    const webpExtended = (w, h) => {
      const b = Buffer.alloc(40);
      b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(32, 4); b.write('WEBP', 8, 'latin1'); b.write('VP8X', 12, 'latin1');
      b.writeUInt32LE(10, 16); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3);
      return b;
    };
    const svgOf = (inner = '<rect width="64" height="64" fill="#e1604b"/>', box = '0 0 64 64') => Buffer.from(`<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>`);
    const icoOf = ico(realPng(64, 64));

    ok(icon.sniffIconType(realPng(64, 64)) === 'image/png' && icon.sniffIconType(jpeg(64, 64)) === 'image/jpeg'
      && icon.sniffIconType(webpLossless(64, 64)) === 'image/webp' && icon.sniffIconType(svgOf()) === 'image/svg+xml'
      && icon.sniffIconType(icoOf) === 'image/x-icon' && icon.sniffIconType(Buffer.from('GIF89a, which is not one of ours')) === '',
      'T15: the kind of a picture is read from its bytes');
    ok(icon.svgHasScript(Buffer.from('<svg viewBox="0 0 9 9"><text>&#x110000;&#99999999;</text><a href="java&#x09;script:x"/></svg>')) === true
      && icon.svgHasScript(Buffer.from('<svg viewBox="0 0 9 9"><text>&#x110000; one</text></svg>')) === false,
      'T15: an SVG with character references past Unicode is read, not thrown on');
    ok(!icon.svgHasScript(Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org" viewBox="0 0 64 64" inkscape:version="1.3"><rect fill="#e1604b" width="64" height="64"/><text>&#0065;&#x0042;</text></svg>')),
      'T15: an ordinary drawing, with an XML declaration, a prefixed attribute and padded references, is not taken for a script');
    ok(icon.checkOwnIcon(Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 64 64"><sodipodi:namedview inkscape:zoom="1"/><metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></metadata><style>.a{fill:#e1604b;font-family:"Open Sans"}</style><use xlink:href="#r"/><rect id="r" class="a" width="64" height="64"/></svg>')).error === '',
      'T15: an ordinary editor export (public DOCTYPE, xlink, editor namespaces, metadata, a style) is taken');
    ok(icon.looksLikeIcon(jpeg(128, 128), 'image/jpeg') && !icon.looksLikeIcon(jpeg(300, 200), 'image/jpeg'), 'T15: a JPEG is measured from its frame header');
    ok(icon.looksLikeIcon(webpLossless(96, 96), 'image/webp') && icon.looksLikeIcon(webpLossy(96, 96), 'image/webp')
      && icon.looksLikeIcon(webpExtended(96, 96), 'image/webp') && !icon.looksLikeIcon(webpExtended(300, 96), 'image/webp'),
      'T15: a WebP is measured, of all three kinds');

    // The projects: Atlas has an icon in its folder, Plain has none, and
    // Gone is registered so that it can be removed.
    const atlas = join(projectsDir, 'Atlas');
    mkdirSync(join(atlas, 'public'), { recursive: true });
    mkdirSync(join(atlas, 'src'), { recursive: true });
    writeFileSync(join(atlas, 'public', 'icon-512.png'), realPng(512, 512, 90));
    writeFileSync(join(atlas, 'README.md'), '# Atlas\r\n');
    writeFileSync(join(atlas, 'src', 'index.js'), 'export {};\n');
    mkdirSync(join(projectsDir, 'Plain'), { recursive: true });
    writeFileSync(join(projectsDir, 'Plain', 'notes.txt'), 'no picture here');
    const gone = join(tmp, 'gone-project');
    mkdirSync(gone, { recursive: true });
    writeFileSync(join(gone, 'favicon.svg'), svgOf());
    ok(store.registerProject('gone', gone, 'Gone').ok, 'T15: a registered project to remove later');

    // Every file and folder of the project folders: name, size, time, sha1.
    // A folder's own time changes when anything is created in it, even if
    // it is deleted again, so "nothing was created" is checked too.
    const snapshot = (root) => {
      const out = [];
      const walk = (dir, rel) => {
        const st = lstatSync(dir);
        out.push(`${rel || '.'}/ ${st.mtimeMs}`);
        for (const name of readdirSync(dir).sort()) {
          const full = join(dir, name), r = rel ? `${rel}/${name}` : name;
          const s2 = lstatSync(full);
          if (s2.isDirectory()) walk(full, r);
          else out.push(`${r} ${s2.size} ${s2.mtimeMs} ${createHash('sha1').update(readFileSync(full)).digest('hex')}`);
        }
      };
      walk(root, '');
      return out.join('\n');
    };
    const roots = [atlas, join(projectsDir, 'Plain'), gone];
    const before = roots.map(snapshot);
    const untouched = (when) => ok(roots.every((r, i) => snapshot(r) === before[i]), `T15: the project folders are exactly as they were (${when})`);

    const owner = { role: ROLE_OWNER };
    const collaborator = { role: ROLE_COLLABORATOR, projects: ['atlas'], roots: {} };
    const getProject = (a) => store.getProject(a);
    let folderReads = 0;
    const spyFind = (root) => { folderReads++; return icon.findProjectIcon(root); };
    let broadcasts = 0;
    const opts = (extra = {}) => ({ principal: owner, dataDir, getProject, broadcast: () => { broadcasts++; }, find: spyFind, ...extra });

    function fakeReq(method, body, headers = {}) {
      const req = new EventEmitter();
      req.method = method; req.headers = { ...headers }; req.destroyed = false;
      req.destroy = () => { req.destroyed = true; };
      if (body !== undefined) {
        process.nextTick(() => {
          for (let at = 0; at < body.length; at += 256 * 1024) req.emit('data', body.subarray(at, at + 256 * 1024));
          req.emit('end');
        });
      } else process.nextTick(() => req.emit('end'));
      return req;
    }
    function fakeRes() {
      const res = new EventEmitter();
      res.status = 0; res.headers = {}; res.body = Buffer.alloc(0);
      res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
      res.writeHead = (status, h = {}) => { res.status = status; for (const [k, v] of Object.entries(h)) res.headers[k.toLowerCase()] = v; };
      res.end = (b) => { res.body = b === undefined ? Buffer.alloc(0) : Buffer.from(b); process.nextTick(() => res.emit('finish')); };
      res.json = () => { try { return JSON.parse(res.body.toString('utf8')); } catch { return null; } };
      return res;
    }
    const u = (path, alias) => new URL(`http://x${path}?project=${encodeURIComponent(alias)}`);
    async function put(alias, body, o = {}, headers = { 'content-type': 'image/png' }) {
      const res = fakeRes();
      await routes.handleOwnIcon(fakeReq('PUT', body, headers), res, u('/api/project-icon/own', alias), opts(o));
      return res;
    }
    async function del(alias, o = {}) {
      const res = fakeRes();
      await routes.handleOwnIcon(fakeReq('DELETE'), res, u('/api/project-icon/own', alias), opts(o));
      return res;
    }
    function get(alias) {
      const res = fakeRes();
      routes.serveProjectIcon(fakeReq('GET'), res, u('/api/project-icon', alias), { getProject, rootOf: (a) => store.getProject(a)?.path || '', dataDir });
      return res;
    }
    const fieldsOf = (alias, o) => routes.projectForClient(store.listProjects().find((p) => p.alias === alias), dataDir, o);

    // Found, before anything is uploaded.
    store.listProjects();
    ok(routes.lookForIcon('atlas', { getProject, dataDir, find: spyFind }) === true && folderReads === 1, 'T15: with no own icon, the folder is searched');
    let f = fieldsOf('atlas');
    ok(f.iconSource === 'found' && f.iconFoundAt === 'public/icon-512.png' && /&v=[0-9a-z]+-[0-9a-z]+$/.test(f.icon) && !('iconFile' in f) && !('iconOwn' in f),
      'T15: found in the folder: iconSource found, iconFoundAt its path with forward slashes, no stored paths sent');
    const foundUrl = f.icon;
    ok(!('iconFoundAt' in fieldsOf('atlas', { confined: true })) && !('iconFoundAt' in routes.stripForCollaborator(f)) && routes.stripForCollaborator(f).iconSource === 'found',
      'T15: a collaborator is not told where in the folder it was found');
    routes.lookForIcon('plain', { getProject, dataDir, find: spyFind });
    f = fieldsOf('plain');
    ok(f.icon === '' && !('iconSource' in f) && !('iconFoundAt' in f), 'T15: with nothing found, no source: the letters');
    ok(get('plain').status === 404, 'T15: and the icon address answers 404');

    // Refused uploads, each with its reason.
    let r = await put('atlas', realPng(300, 200));
    ok(r.status === 400 && r.json().error === 'Not a square picture (300 × 200)', 'T15: a picture that is not square: 400, and says its size');
    r = await put('atlas', realPng(16, 16));
    ok(r.status === 400 && /^Too small \(16 × 16\)/.test(r.json().error), 'T15: a tiny one: 400');
    r = await put('atlas', Buffer.from('GIF89a, which is not a kind this takes at all'));
    ok(r.status === 400 && r.json().error === 'Not a PNG, JPEG, WebP, SVG or ICO file', 'T15: a file of another kind: 400');
    r = await put('atlas', realPng(64, 64), {}, { 'content-type': 'image/svg+xml' });
    ok(r.status === 200 && r.json().iconSource === 'own', 'T15: the kind is taken from the bytes, not from what the upload says');
    await del('atlas');
    for (const [what, svg] of [
      ['a script element', svgOf('<script>alert(1)</script>')],
      ['an onload attribute', svgOf('<rect width="64" height="64"/>').toString().replace('<svg ', '<svg onload="alert(1)" ')],
      ['a javascript: link', svgOf('<a href="javascript:alert(1)"><rect width="64" height="64"/></a>')],
      ['a javascript: link spelled in character references', svgOf('<a href="&#106;avascript:alert(1)"><rect width="64" height="64"/></a>')],
      ['a foreignObject', svgOf('<foreignObject width="64" height="64"><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>')],
      // Review round 1, F1: namespaced elements.
      ['a prefixed script in a prefixed svg', '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><svg:script>alert(1)</svg:script></svg:svg>'],
      ['an XHTML script by its prefix', svgOf('<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script>')],
      ['a prefixed foreignObject', svgOf('<s:foreignObject xmlns:s="http://www.w3.org/2000/svg" width="9" height="9"/>')],
      ['a prefixed event handler', svgOf('<rect x:onclick="alert(1)" width="64" height="64"/>')],
      ['an animation that sets a handler', svgOf('<set attributeName="onmouseover" to="alert(1)"/>')],
      // F2: character references with any number of leading zeros.
      ['a decimal reference padded with zeros', svgOf('<a href="java&#0000000115;cript:alert(1)"><rect width="64" height="64"/></a>')],
      ['a hex reference padded with zeros', svgOf('<a href="&#x00000006a;avascript:alert(1)"><rect width="64" height="64"/></a>')],
      ['a reference padded with very many zeros', svgOf(`<a href="java&#${'0'.repeat(40)}115;cript:x"/>`)],
      // F3: a stylesheet (XSLT) before the drawing, or any other instruction.
      ['an xml-stylesheet', `<?xml version="1.0"?>\n<?xml-stylesheet type="text/xsl" href="data:,x"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"/>`],
      ['another processing instruction', `<?php echo 1; ?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"/>`],
      // Review round 2, F16: a prefix in any letters.
      ['a script with a non-ASCII prefix', svgOf('<é:script xmlns:é="http://www.w3.org/1999/xhtml">alert(1)</é:script>')],
      ['a foreignObject with a non-ASCII prefix', svgOf('<é:foreignObject xmlns:é="http://www.w3.org/2000/svg" width="9" height="9"/>')],
      ['a handler with a non-ASCII prefix', svgOf('<rect é:onclick="alert(1)" width="64" height="64"/>')],
      // Review round 3, F18: HTML of any kind, and srcdoc.
      ['an XHTML iframe with an escaped srcdoc script', svgOf(`<h:iframe xmlns:h="http://www.w3.org/1999/xhtml" srcdoc="&lt;script&gt;parent.document.documentElement.setAttribute('x',document.domain)&lt;/script&gt;"/>`)],
      ['an iframe in the default XHTML namespace', svgOf('<iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="&lt;b&gt;hi&lt;/b&gt;"/>')],
      ['an XHTML embed', svgOf('<h:embed xmlns:h="http://www.w3.org/1999/xhtml" src="data:text/html,x"/>')],
      ['an XHTML object', svgOf('<h:object xmlns:h="http://www.w3.org/1999/xhtml" data="data:text/html,x"/>')],
      ['an XHTML meta refresh', svgOf('<h:meta xmlns:h="http://www.w3.org/1999/xhtml" http-equiv="refresh" content="0;url=data:text/html,x"/>')],
      ['the XHTML namespace in character references', svgOf('<h:iframe xmlns:h="&#104;ttp://www.w3.org/1999/&#x78;html" src="data:text/html,x"/>')],
      ['the XHTML namespace in capitals', svgOf('<h:iframe xmlns:h="HTTP://WWW.W3.ORG/1999/XHTML"/>')],
      ['a srcdoc on anything', svgOf('<g srcdoc="x"/>')],
      ['a handler escaped twice', svgOf('<text>&amp;lt;img src=x &amp;#x6f;nerror=alert(1)&amp;gt;</text>')],
      ['a handler after a NEL', svgOf('<rect\u0085onload="alert(1)" width="64" height="64"/>')],
    ]) {
      r = await put('atlas', Buffer.from(svg), {}, { 'content-type': 'image/svg+xml' });
      ok(r.status === 400 && /scripts in it/.test(r.json().error), `T15: an SVG with ${what}: 400`);
    }
    // Review round 2, F17: only UTF-8. ISO-2022-JP drops ESC ( B, so these
    // read as <script> and onload= to a browser that honours the declaration.
    {
      const esc = '\x1b(B';
      const jp = (inner) => Buffer.from(`<?xml version="1.0" encoding="ISO-2022-JP"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${inner}</svg>`, 'latin1');
      for (const [what, body] of [
        ['a script split by ISO-2022-JP escapes', jp(`<scr${esc}ipt>alert(1)</scr${esc}ipt>`)],
        ['a handler split by ISO-2022-JP escapes', jp(`<rect o${esc}nload="alert(1)" width="64" height="64"/>`)],
        ['a declared ISO-2022-JP encoding with nothing hidden', jp('<rect width="64" height="64"/>')],
        ['a declared Shift_JIS encoding', Buffer.from(svgOf().toString().replace('<?xml version="1.0"?>', '<?xml version="1.0" encoding="Shift_JIS"?>'))],
        ['a NUL byte', Buffer.from(svgOf('<rect width="64" height="64"/>\u0000').toString())],
        ['an escape byte with no declaration', Buffer.from(svgOf(`<scr${esc}ipt>alert(1)</scr${esc}ipt>`).toString())],
      ]) {
        r = await put('atlas', body, {}, { 'content-type': 'image/svg+xml' });
        ok(r.status === 400 && /UTF-8/.test(r.json().error), `T15: an SVG with ${what}: 400, "save it as UTF-8"`);
      }
      const utf8 = Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\r\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">\t<text>é</text></svg>');
      ok(icon.checkOwnIcon(utf8).error === '' && icon.checkOwnIcon(Buffer.from(utf8.toString().replace('UTF-8', 'us-ascii'))).error === '',
        'T15: a drawing declared UTF-8 or US-ASCII, with tabs and CRLF, is taken');
    }
    r = await put('atlas', Buffer.alloc(2 * 1024 * 1024 + 1, 7));
    ok(r.status === 413 && r.json().error === 'The picture is over 2 MB' && r.headers.connection === 'close', 'T15: a body of 2 MB + 1: 413, said before the connection is closed');
    r = await put('atlas', Buffer.alloc(16), {}, { 'content-length': String(2 * 1024 * 1024 + 1) });
    ok(r.status === 413, 'T15: and one that says it is that big is refused before it is read');
    r = await put('atlas', realPng(64, 64), { principal: collaborator });
    ok(r.status === 403, 'T15: a collaborator may not upload: 403');
    r = await del('atlas', { principal: collaborator });
    ok(r.status === 403, 'T15: nor remove: 403');
    r = await put('nobody-has-this', realPng(64, 64));
    ok(r.status === 404 && r.json().error === 'Unknown project', 'T15: an unknown project: 404');
    r = fakeRes();
    await routes.handleOwnIcon(fakeReq('POST', realPng(64, 64)), r, u('/api/project-icon/own', 'atlas'), opts());
    ok(r.status === 405 && /PUT/.test(r.headers.allow), 'T15: any other method: 405, saying which are taken');
    const ownRecords = () => (existsSync(join(dataDir, 'project-icons-own.json')) ? JSON.parse(readFileSync(join(dataDir, 'project-icons-own.json'), 'utf8')) : {});
    ok(store.getOwnIcon('atlas') === undefined && Object.keys(ownRecords()).length === 0
      && (!existsSync(join(dataDir, 'project-icons')) || readdirSync(join(dataDir, 'project-icons')).length === 0),
      'T15: nothing refused was kept');
    untouched('after the refused uploads');

    // Every kind is taken; each replaces the last.
    const urls = new Set();
    for (const [kind, body, type] of [
      ['PNG', realPng(64, 64), 'image/png'], ['JPEG', jpeg(128, 128), 'image/jpeg'], ['WebP', webpLossless(96, 96), 'image/webp'],
      ['SVG', svgOf(), 'image/svg+xml'], ['ICO', icoOf, 'image/x-icon'],
    ]) {
      const before2 = broadcasts;
      r = await put('atlas', body, {}, { 'content-type': type });
      const j = r.json();
      ok(r.status === 200 && j.ok === true && j.iconSource === 'own' && icon.isProjectIconUrl(j.icon) && /&v=o[0-9a-z]+-[0-9a-z]+-[0-9a-f]{8}$/.test(j.icon) && broadcasts === before2 + 1,
        `T15: a ${kind} is taken: 200 { ok, icon, iconSource: 'own' } and the state is sent`);
      urls.add(j.icon);
      const rec = store.getOwnIcon('atlas');
      ok(rec && rec.type === type && rec.size === body.length && rec.sha1 === createHash('sha1').update(body).digest('hex'), `T15: its record says what it is (${kind})`);
      const files = readdirSync(join(dataDir, 'project-icons'));
      ok(files.length === 1 && files[0] === rec.file && /^atlas-[0-9a-f]{8}(-b)?\.(png|jpg|webp|svg|ico)$/.test(rec.file), `T15: one file in the data folder, the latest (${kind}: ${files.join(', ')})`);
      ok(fieldsOf('atlas').icon === j.icon && fieldsOf('atlas').iconSource === 'own' && !('iconFoundAt' in fieldsOf('atlas')), `T15: the project carries the new address (${kind})`);
      const g = get('atlas');
      if (type === 'image/x-icon') ok(g.status === 200 && g.headers['content-type'] === 'image/png', 'T15: an own .ico is served as the PNG in it, as a found one is');
      else ok(g.status === 200 && g.headers['content-type'] === (type === 'image/svg+xml' ? 'image/svg+xml; charset=utf-8' : type) && g.body.equals(body), `T15: the icon address serves your own (${kind}${type === 'image/svg+xml' ? ', said to be UTF-8 so no declaration can change how it is read' : ''})`);
      ok(g.headers['x-content-type-options'] === 'nosniff' && /sandbox/.test(g.headers['content-security-policy'] || '') && /immutable/.test(g.headers['cache-control'] || ''),
        `T15: with nosniff, the sandbox CSP and the long cache (${kind})`);
      untouched(`after uploading a ${kind}`);
    }
    ok(urls.size === 5 && !urls.has(foundUrl), 'T15: the address changed with every picture');
    // Review round 1, F4: whatever was left in the folder for this project
    // (another type, a save that never finished) goes with the next save,
    // and another project's file is never touched.
    writeFileSync(join(dataDir, 'project-icons', icon.ownIconFileName('atlas', 'image/png')), realPng(64, 64));
    writeFileSync(join(dataDir, 'project-icons', `.${icon.ownIconFileName('atlas', 'image/webp')}.1.x.tmp`), 'half');
    writeFileSync(join(dataDir, 'project-icons', icon.ownIconFileName('plain', 'image/png')), realPng(64, 64));
    r = await put('atlas', jpeg(64, 64), {}, { 'content-type': 'image/jpeg' });
    ok(r.status === 200 && JSON.stringify(readdirSync(join(dataDir, 'project-icons')).sort()) === JSON.stringify([store.getOwnIcon('atlas').file, icon.ownIconFileName('plain', 'image/png')].sort()),
      'T15: a save leaves one file for the project, and other projects\' files alone');
    rmSync(join(dataDir, 'project-icons', icon.ownIconFileName('plain', 'image/png')));
    // F5: the same headers as every other JSON answer.
    ok(r.headers['access-control-allow-origin'] === '*' && /Authorization/.test(r.headers['access-control-allow-headers'] || '') && r.headers['content-type'] === 'application/json',
      'T15: the answers carry the CORS headers json() sends');
    r = await put('atlas', realPng(64, 64, 10));
    const a1 = r.json().icon;
    r = await put('atlas', realPng(64, 64, 11));
    ok(r.json().icon !== a1, 'T15: a replace of the same kind and size is a new address too (the sha1 is in it)');
    untouched('after replacing');

    // Own first, and the folder left alone.
    folderReads = 0;
    ok(routes.lookForIcon('atlas', { getProject, dataDir, find: spyFind }) === false && folderReads === 0, 'T15: while your own is set, the folder is not searched');
    store.clearProjectIconFile('atlas');
    routes.lookOnceForIcons(store.listProjects(), { getProject, dataDir, find: spyFind });
    ok(folderReads === 1, 'T15: not even on the first look at the projects (only Atlas was skipped; Gone was looked at)');
    folderReads = 0;
    ok(/[?&]v=o/.test(routes.projectForClient(store.getProject('atlas'), dataDir).icon), 'T15: the order is own > found > letters');

    // Remove yours: the folder is searched again, and the found one comes back.
    const ownFile = join(dataDir, 'project-icons', store.getOwnIcon('atlas').file);
    const b0 = broadcasts;
    r = await del('atlas');
    let j = r.json();
    ok(r.status === 200 && j.ok === true && j.iconSource === 'found' && j.icon === foundUrl && folderReads === 1 && broadcasts === b0 + 1,
      'T15: removing yours: 200 { icon: the found one, iconSource: found }, the folder searched again, the state sent');
    ok(!existsSync(ownFile) && store.getOwnIcon('atlas') === undefined && readdirSync(join(dataDir, 'project-icons')).length === 0, 'T15: the file and the record are gone');
    ok(get('atlas').status === 200 && get('atlas').body.equals(readFileSync(join(atlas, 'public', 'icon-512.png'))), 'T15: the icon address serves the found one again');
    r = await del('atlas');
    j = r.json();
    ok(r.status === 200 && j.iconSource === 'found' && j.icon === foundUrl, 'T15: removing again is harmless and answers the same');
    r = await del('plain');
    j = r.json();
    ok(r.status === 200 && j.icon === null && j.iconSource === null, 'T15: with nothing in the folder, removing answers { icon: null, iconSource: null }');
    untouched('after removing');

    // An own icon whose file has gone is not used.
    await put('plain', realPng(64, 64));
    rmSync(join(dataDir, 'project-icons', store.getOwnIcon('plain').file));
    ok(fieldsOf('plain').icon === '' && get('plain').status === 404, 'T15: an own icon whose file has gone falls back');
    ok(icon.ownIcon(dataDir, 'plain', { ...store.getOwnIcon('plain'), file: '../projects-icons-own.json' }) === null, 'T15: a record can never point out of the icon folder');
    await del('plain');

    // Removing a project removes its own icon, and nothing in its folder.
    r = await put('gone', svgOf(), {}, { 'content-type': 'image/svg+xml' });
    ok(r.status === 200, 'T15: Gone has its own icon');
    const goneFile = join(dataDir, 'project-icons', store.getOwnIcon('gone').file);
    ok(store.removeProject('gone').ok && routes.removeOwnIconOf('gone', dataDir) === true, 'T15: the project is removed, and its own icon with it');
    ok(!existsSync(goneFile) && store.getOwnIcon('gone') === undefined, 'T15: its file and record are gone');
    untouched('after removing the project');
    ok(existsSync(join(gone, 'favicon.svg')), 'T15: the project folder itself is still there');

    // The server routes are wired as tested.
    const webapp = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'webapp.js'), 'utf8').replace(/\r\n/g, '\n');
    const delRoute = webapp.slice(webapp.indexOf('const projDelMatch'), webapp.indexOf('// ─── Kanban (project-scoped) ───'));
    ok(delRoute.indexOf('removeProject(alias)') > 0 && delRoute.indexOf('removeOwnIconOf(alias') > delRoute.indexOf('if (!removal.ok)'),
      'T15: DELETE /api/projects/:alias removes the own icon once the project is removed');
    ok(/path === '\/api\/project-icon\/own'[\s\S]{0,200}handleOwnIcon\(req, res, url, \{ principal,/.test(webapp) && /path === '\/api\/project-icon' && req\.method === 'GET'[\s\S]{0,200}serveProjectIcon\(/.test(webapp),
      'T15: the routes are served by project-icon-routes.js');
    // F209: behaviour, not spelling. The access policy, called as the server calls it.
    const { mayAccess } = await import('../src/access-policy.js');
    const collab = { role: ROLE_COLLABORATOR, projects: ['atlas'], roots: {} };
    ok(mayAccess(collab, 'PUT', '/api/project-icon/own') === false && mayAccess(collab, 'DELETE', '/api/project-icon/own') === false && mayAccess({ role: ROLE_OWNER }, 'PUT', '/api/project-icon/own') === true,
      'T15: a collaborator may not reach the upload or the removal (mayAccess), the owner may');
    // filterStateFor, the server's own function (webapp.js), run on a state whose project carries iconFoundAt.
    {
      const at = webapp.indexOf('  function filterStateFor(principal, state) {');
      const src = webapp.slice(at, webapp.indexOf('\n  }\n', at) + 4);
      const { isConfined } = await import('../src/access-policy.js');
      const filterStateFor = new Function('isConfined', 'ROLE_OWNER', 'ROLE_COLLABORATOR', 'collaborators', 'stripForCollaborator', src + '\nreturn filterStateFor;')(
        isConfined, ROLE_OWNER, ROLE_COLLABORATOR, { usageOf: () => null }, routes.stripForCollaborator);
      const state = { projects: [{ alias: 'atlas', path: '/srv/atlas', icon: '/api/project-icon?project=atlas&v=1-2', iconSource: 'found', iconFoundAt: 'public/icon.png' }], services: [], terminals: [] };
      const forCollab = filterStateFor({ ...collab, name: 'Ana', invitations: [], collabKey: 'k' }, state);
      const forOwner = filterStateFor(null, state);
      ok(at > 0 && forCollab.projects.length === 1 && !('iconFoundAt' in forCollab.projects[0]) && forCollab.projects[0].iconSource === 'found' && forOwner.projects[0].iconFoundAt === 'public/icon.png',
        'T15: the state a collaborator is sent has no iconFoundAt (filterStateFor, run); the owner\'s has it');
    }

    // ─── UAT round 1 (F204 to F208) ───
    {
      // F206: an .ico is only taken when every picture in it is square, lies inside the file and decodes.
      const icoEntry = (w, h, inner, offset) => {
        const head = Buffer.alloc(22);
        head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
        head[6] = w & 255; head[7] = h & 255;
        head.writeUInt32LE(inner.length, 14); head.writeUInt32LE(offset === undefined ? 22 : offset, 18);
        return Buffer.concat([head, inner]);
      };
      const good = realPng(64, 64);
      ok(icon.checkOwnIcon(icoEntry(64, 64, good)).error === '', 'T15: a square .ico with a PNG inside is taken');
      ok(/damaged/.test(icon.checkOwnIcon(icoEntry(64, 16, good)).error), 'T15: an .ico whose picture is 64 × 16 is refused (its height is read, 0 meaning 256)');
      ok(/damaged/.test(icon.checkOwnIcon(icoEntry(64, 64, good, 5000)).error), 'T15: an .ico whose picture lies outside the file is refused');
      ok(/damaged/.test(icon.checkOwnIcon(icoEntry(64, 64, Buffer.alloc(200, 7))).error), 'T15: an .ico whose picture does not decode is refused');
      // F267: the PNG inside is held to what a PNG upload is, whatever the .ico's directory says of it.
      const innerBig = Buffer.from(realPng(64, 64)); innerBig.writeUInt32BE(60000, 16); innerBig.writeUInt32BE(60000, 20);
      ok(/Too large \(60000 × 60000\)/.test(icon.checkOwnIcon(icoEntry(64, 64, innerBig)).error), 'T15: an .ico whose entry says 64 × 64 but whose PNG says 60000 × 60000 is refused (F267)');
      ok(/Not a square picture \(200 × 32\)/.test(icon.checkOwnIcon(icoEntry(64, 64, realPng(200, 32))).error), 'T15: so is one whose PNG is 200 × 32 (F267)');
      ok(/Too small \(16 × 16\)/.test(icon.checkOwnIcon(icoEntry(64, 64, realPng(16, 16))).error), 'T15: and one whose PNG is 16 × 16 (F267)');
      // F319: a found icon is held to the same checks; one that fails is not used (the letters are drawn).
      {
        const huge = join(tmp, 'found-huge');
        mkdirSync(join(huge, 'public'), { recursive: true });
        const bigFound = Buffer.from(realPng(64, 64)); bigFound.writeUInt32BE(60000, 16); bigFound.writeUInt32BE(60000, 20);
        writeFileSync(join(huge, 'public', 'icon-512.png'), bigFound);
        ok(icon.looksLikeIcon(bigFound, 'image/png') === false && icon.findProjectIcon(huge) === null, 'T15: a found PNG that says it is 60000 × 60000 is not used (F319)');
        ok(icon.looksLikeIcon(jpeg(9000, 9000), 'image/jpeg') === false && icon.looksLikeIcon(webpExtended(9000, 9000), 'image/webp') === false && icon.looksLikeIcon(realPng(64, 64), 'image/png') === true,
          'T15: nor a found JPEG or WebP over 8192 a side, while an ordinary square one still is (F319)');
        const icoBig = join(tmp, 'found-ico-big');
        mkdirSync(icoBig, { recursive: true });
        writeFileSync(join(icoBig, 'favicon.ico'), icoEntry(64, 64, innerBig));
        ok(icon.findProjectIcon(icoBig) === null, 'T15: a found .ico whose PNG says 60000 × 60000 is not used (F319)');
        const icoOblong = join(tmp, 'found-ico-oblong');
        mkdirSync(icoOblong, { recursive: true });
        writeFileSync(join(icoOblong, 'favicon.ico'), icoEntry(64, 64, realPng(200, 32)));
        ok(icon.findProjectIcon(icoOblong) === null, 'T15: nor one whose PNG is 200 × 32 (F319)');
        writeFileSync(join(icoOblong, 'icon.ico'), icoEntry(64, 64, realPng(64, 64)));
        ok(icon.findProjectIcon(icoOblong)?.rel === 'icon.ico', 'T15: a sound .ico beside it is used (F319)');
        // F336: a found .ico is judged by the size its header gives, never decoded (a list is built often). A
        // plain-bitmap .ico whose header says 64 × 64 but carries no pixels passes by size, though decoding it
        // would fail; one whose header says 64 × 16 does not.
        const bmpIco = (w, h) => {
          const dib = Buffer.alloc(40);
          dib.writeUInt32LE(40, 0); dib.writeInt32LE(w, 4); dib.writeInt32LE(h * 2, 8); dib.writeUInt16LE(1, 12); dib.writeUInt16LE(32, 14);
          const head = Buffer.alloc(22);
          head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
          head[6] = w & 255; head[7] = w & 255;
          head.writeUInt32LE(dib.length, 14); head.writeUInt32LE(22, 18);
          return Buffer.concat([head, dib]);
        };
        const bmpDir = join(tmp, 'found-ico-bitmap');
        mkdirSync(bmpDir, { recursive: true });
        writeFileSync(join(bmpDir, 'favicon.ico'), bmpIco(64, 64));
        ok(icon.pngFromIcoBitmap(bmpIco(64, 64)) === null && icon.findProjectIcon(bmpDir)?.rel === 'favicon.ico', 'T15: a found bitmap .ico is judged by its header alone, not decoded (it would not decode) (F336)');
        writeFileSync(join(bmpDir, 'favicon.ico'), bmpIco(64, 16));
        ok(icon.findProjectIcon(bmpDir) === null, 'T15: and one whose header says 64 × 16 is not used (F336)');
      }
      let accepted = 0, broken = 0;
      for (let i = 0; i < 3000; i++) {
        const b = Buffer.alloc(22 + (i % 300));
        for (let k = 0; k < b.length; k++) b[k] = Math.floor(Math.random() * 256);
        b.writeUInt16LE(0, 0); b.writeUInt16LE(1, 2); b.writeUInt16LE(1 + (i % 3), 4);
        if (icon.checkOwnIcon(b).error === '') { accepted++; let png = null; try { png = icon.pngFromIco(b) || icon.pngFromIcoBitmap(b); } catch { png = null; } if (!png) broken++; }
      }
      ok(broken === 0, `T15: of 3000 random buffers with an .ico head, every one taken decodes (${accepted} taken)`);
      const bigPng = Buffer.from(realPng(64, 64)); bigPng.writeUInt32BE(9000, 16); bigPng.writeUInt32BE(9000, 20);
      ok(/Too large \(9000 × 9000\)/.test(icon.checkOwnIcon(bigPng).error) && /Too large/.test(icon.checkOwnIcon(webpExtended(9000, 9000)).error), 'T15: a PNG or WebP that says it is over 8192 a side is refused, before anything decodes it');
      // F207: a separate word for an old export's DOCTYPE; found drawings pass the same filter.
      ok(/DOCTYPE with its own definitions/.test(icon.checkOwnIcon(Buffer.from(`<?xml version="1.0"?>\n<!DOCTYPE svg [ <!ATTLIST svg xmlns:h CDATA #FIXED "x"> ]>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"/>`)).error), 'T15: an SVG with a DOCTYPE of its own definitions is refused with its own reason, not "scripts"');
      const scripted = join(tmp, 'scripted');
      mkdirSync(scripted, { recursive: true });
      writeFileSync(join(scripted, 'icon.svg'), svgOf('<rect width="64" height="64" onload="alert(1)"/>'));
      ok(icon.findProjectIcon(scripted) === null, 'T15: a drawing with scripts found in a project folder is not used (the letters are drawn)');
      writeFileSync(join(scripted, 'favicon.svg'), svgOf());
      ok(icon.findProjectIcon(scripted)?.rel === 'favicon.svg', 'T15: the next clean one is');
      // F208: only an uploaded drawing is said to be UTF-8.
      const found = { file: join(scripted, 'favicon.svg'), type: 'image/svg+xml', size: 1, mtimeMs: 1 };
      store.setProjectIconFile('scripted', found.file);
      const fres2 = fakeRes();
      routes.serveProjectIcon(fakeReq('GET'), fres2, u('/api/project-icon', 'scripted'), { getProject: () => ({ alias: 'scripted', path: scripted }), rootOf: () => scripted, dataDir });
      ok(fres2.status === 200 && fres2.headers['content-type'] === 'image/svg+xml; charset=utf-8' && fres2.headers['x-content-type-options'] === 'nosniff' && /sandbox/.test(fres2.headers['content-security-policy'] || ''), 'T15: a found drawing is served said to be UTF-8 (every one served is: F266), with nosniff and the sandbox');
      // F266: a found drawing in another encoding is not used: a browser honouring its declaration could read a
      // script the filter cannot see (ISO-2022-JP drops ESC ( B, so o<ESC>(Bnload= reads as onload=).
      const enc = join(tmp, 'encoded');
      mkdirSync(enc, { recursive: true });
      writeFileSync(join(enc, 'icon.svg'), Buffer.from('<?xml version="1.0" encoding="ISO-2022-JP"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" o\x1b(Bnload="alert(document.domain)"/></svg>', 'latin1'));
      ok(icon.svgHasScript(readFileSync(join(enc, 'icon.svg'))) === false && icon.findProjectIcon(enc) === null, 'T15: a found drawing declared in another encoding (script split by its escapes) is not used, though the script filter alone cannot see it (F266)');
      writeFileSync(join(enc, 'favicon.svg'), svgOf());
      ok(icon.findProjectIcon(enc)?.rel === 'favicon.svg', 'T15: a clean UTF-8 one beside it is');
      // F205: new file, record, old file gone, in that order; a replace never overwrites the file the record names.
      const r1 = await put('atlas', realPng(64, 64, 20));
      const recA = store.getOwnIcon('atlas');
      const r2 = await put('atlas', realPng(64, 64, 21));
      const recB = store.getOwnIcon('atlas');
      const files = readdirSync(join(dataDir, 'project-icons'));
      ok(r1.status === 200 && r2.status === 200 && recA.file !== recB.file && files.length === 1 && files[0] === recB.file, `T15: a replace in the same format is written under the other name, then the record, then the old file goes (${recA.file} then ${recB.file})`);
      const onDisk = JSON.parse(readFileSync(join(dataDir, 'project-icons-own.json'), 'utf8'));
      ok(onDisk.atlas && onDisk.atlas.file === recB.file && !readdirSync(dataDir).some((f) => f.endsWith('.tmp')), 'T15: the record on disk names the new file, written whole (no temporary file left)');
      // A record that cannot be written: the old icon stands, the new file goes again, memory and disk agree.
      const recFile = join(dataDir, 'project-icons-own.json');
      const { chmodSync } = await import('node:fs');
      let blocked = false;
      try { chmodSync(dataDir, 0o500); try { writeFileSync(join(dataDir, '.probe'), 'x'); rmSync(join(dataDir, '.probe')); } catch { blocked = true; } } catch { blocked = false; }
      if (blocked) {
        const r3 = await put('atlas', realPng(64, 64, 22));
        chmodSync(dataDir, 0o700);
        const after = store.getOwnIcon('atlas');
        ok(r3.status === 500 && r3.json().ok === false && after.file === recB.file && existsSync(join(dataDir, 'project-icons', recB.file)) && readdirSync(join(dataDir, 'project-icons')).length === 1,
          'T15: when the record cannot be written, the upload says so (500, JSON) and the icon stays as it was, in memory and on disk');
      } else { try { chmodSync(dataDir, 0o700); } catch { /* as it was */ } console.log('SKIP  a record that cannot be written (this system lets a read-only folder be written)'); }
      // F204: the removal's reply says where in the folder the found icon is.
      const d1 = await del('atlas');
      ok(d1.status === 200 && d1.json().iconSource === 'found' && d1.json().iconFoundAt === 'public/icon-512.png', 'T15: removing yours answers with iconFoundAt (owner only, as the route is)');
      ok(JSON.parse(readFileSync(recFile, 'utf8')).atlas === undefined && readdirSync(join(dataDir, 'project-icons')).length === 0, 'T15: the record goes first, then the file');
    }
    ok(/'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'/.test(webapp), 'T15: the preflight allows PUT');
    ok(cv.CAPABILITIES.includes('project-icon-own'), 'T15: the server says it takes your own icons (capability project-icon-own)');
    untouched('at the end');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(failures ? `\n${failures} failed` : '\nAll passed');
process.exit(failures ? 1 : 0);
