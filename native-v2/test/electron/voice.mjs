// T18: Settings › Voice assistant › "Your voice" (the web's speaker section, capability
// 'voice-speaker'), with real clicks and keys against the test server's own
// voice check (onnxruntime-node in its node_modules; without it the section
// says the check is not available, and only that is checked). The microphone
// is a WAV of real speech (test/fixtures/heycru, joined), played
// through the same recorder and cleaning as a real one (CRUNDI_TEST_MIC_WAV).

import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The fixtures joined (16 kHz mono PCM16): about 8 s of one voice. */
export function setup(ctx) {
  const dir = fileURLToPath(new URL('../fixtures/heycru/', import.meta.url));
  const names = ['draco-train1', 'draco-train2', 'draco-train3', 'draco-train4', 'draco-train5', 'draco-pos-heycru', 'draco-neg-heyyou'];
  const pcm = [];
  for (const n of names) {
    const b = readFileSync(join(dir, `${n}.wav`));
    let i = 12;
    while (i + 8 <= b.length) { const id = b.toString('ascii', i, i + 4), len = b.readUInt32LE(i + 4); if (id === 'data') { pcm.push(b.subarray(i + 8, i + 8 + len)); break; } i += 8 + len + (len & 1); }
    pcm.push(Buffer.alloc(16000 * 2 * 0.15));
  }
  const data = Buffer.concat(pcm);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  const f = join(tmpdir(), `crundi-v2-voice-${process.pid}.wav`);
  writeFileSync(f, Buffer.concat([h, data]));
  process.env.CRUNDI_TEST_MIC_WAV = f;
  ctx.drop.push(f);
}

export async function run(T, t) {
  const S = (p) => p.areas?.ops?.settings?.pages?.voice?.speaker || {};
  const at = async (words) => { const b = await T.ui('find', words); return b.ok ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : null; };
  // Scrolled into view with the wheel over the page, as a person would (down, then up).
  const reveal = async (words) => {
    for (const dy of [-240, 240]) for (let i = 0; i < 25; i++) {
      const b = await T.ui('find', words);
      if (b.ok && b.y > 90 && b.y + b.h < 820) return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      await T.mouse('wheel', 900, 500, { dy });
      await t.sleep(150);
    }
    return at(words);
  };
  const click = async (words) => { const p = await reveal(words); t.check(`"${words}" is on screen`, !!p); if (p) await T.mouse('click', p.x, p.y); return !!p; };
  const server = async () => (await T.api.http('GET', '/api/voice/speaker')).body || {};

  await T.ui('tab', 'settings');
  await T.ui('ops:settings-open', 'voice');
  let p = await T.until('Settings › Voice assistant: "Your voice" is there (the server has voice-speaker)', (p) => S(p).shown, 20000);
  if (!p) return;
  await t.sleep(400);
  if ((await server()).available !== true) {
    t.check('…without onnxruntime-node: nothing to enrol with (the part says the check is not available)', !await reveal('Not enrolled'));
    return;
  }
  t.check('…not enrolled yet', !S(p).enrolled && !!await reveal('Not enrolled'));
  await T.snap('electron', 'voice-speaker');
  // "Only act on my voice" cannot be pressed until there is one.
  const first = S(p).ownerOnly;
  if (await click('Only act on my voice')) { await t.sleep(600); t.check('…"Only act on my voice" does nothing until then', S(await T.state()).ownerOnly === first); }
  if (!await click('Enrol')) return;
  await T.until('enrolling: phrase 1', (p) => S(p).on && S(p).pos === 0 && !S(p).words, 5000);
  // Each phrase: Record, about 9 s of speech, Stop; the server checks it.
  for (let i = 0; i < 6; i++) {
    const before = S(await T.state()).got.length;
    if (!await click('Record')) break;
    await T.until(`phrase ${i + 1}: recording ("Listening")`, (p) => S(p).recording, 5000);
    await t.sleep(9000);
    if (!await click('Stop')) break;
    p = await T.until(`…phrase ${i + 1} checked by the server`, (p) => S(p).got.length > before && !S(p).busy, 180000);
    if (!p) break;
    console.log(`  ${S(p).got.at(-1).line}`);
    if (S(p).got.filter((x) => x.accepted).length >= 5) break;
  }
  p = await T.state();
  t.check('five phrases accepted', S(p).got.filter((x) => x.accepted).length >= 5, S(p).got);
  // Leaving now would lose them: it asks, and Stay goes on from there.
  await T.ui('ops:settings-open', 'server');
  await T.until('leaving in the middle asks', (p) => /Leave/.test(p.dialog?.title || ''), 5000);
  await T.ui('dialog-answer', 'false');
  await T.until('…Stay goes on', (p) => !p.dialog && S(p).on && S(p).got.length >= 5, 5000);
  // (The question's layer is gone a moment after it is answered.)
  await t.sleep(600);
  if (!await click(p && await at('Finish now') ? 'Finish now' : 'Finish')) return;
  await T.until('…finished: enrolled (then the optional short replies, or done)', (p) => S(p).enrolled && !S(p).busy, 60000);
  if (S(await T.state()).on) await click('Not now');
  await T.until('…the part back to its rows', (p) => !S(p).on, 5000);
  t.check('the server has the voice enrolled', (await server()).enrolled === true);
  t.check('…"Enrol again" offered now', !!await reveal('Enrol again'));
  // Only act on my voice: clicked off, then on again; the server keeps each.
  const ownerOnly = async () => (await T.api.http('GET', '/api/voice/settings')).body?.ownerOnly;
  const was = S(await T.state()).ownerOnly;
  if (await click('Only act on my voice')) {
    await T.until(`"Only act on my voice" clicked: ${was ? 'off' : 'on'}`, (p) => S(p).ownerOnly === !was && !S(p).hold.busy.length, 8000);
    t.check('…the server keeps it', await ownerOnly() === !was);
    await click('Only act on my voice');
    await T.until(`…clicked again: ${was ? 'on' : 'off'}`, (p) => S(p).ownerOnly === was && !S(p).hold.busy.length, 8000);
    t.check('…the server keeps that too', await ownerOnly() === was);
  }
  // Forget my voice: asked first. It loses something, so Enter alone is Cancel; Right, then Enter, is yes.
  await T.ui('ops:settings-do', 'speaker', 'forget');
  await T.until('Forget my voice asks', (p) => /^Forget your voice/.test(p.dialog?.title || ''), 5000);
  await T.key('Enter');
  await T.until('…Enter alone is Cancel', (p) => !p.dialog, 5000);
  t.check('…and the voice is still there', S(await T.state()).enrolled === true);
  await T.ui('ops:settings-do', 'speaker', 'forget');
  await T.until('…asked again', (p) => !!p.dialog, 5000);
  await T.key('Right');
  await T.key('Enter');
  await T.until('forgotten: not enrolled', (p) => !S(p).enrolled && !p.dialog, 10000);
  t.check('the server has no voice', (await server()).enrolled === false);
  await T.ui('tab', 'workbench');
}
