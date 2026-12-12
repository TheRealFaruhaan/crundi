// The Android factory editor reads its persona templates, permission presets
// and default change request form from a JSON file made from the server's
// modules (android/tools/gen-factory-data.mjs). This fails when the file is
// out of step with them, so the phone never offers something the web does not.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { DATA_PATH, editorData, text, generated } from '../android/tools/gen-factory-data.mjs';

let have;
try { have = readFileSync(DATA_PATH, 'utf8'); } catch { assert.fail('missing ' + DATA_PATH + ': run node android/tools/gen-factory-data.mjs'); }
// A Windows checkout may turn the file's line endings into CRLF; the content is what matters.
assert.equal(have.replace(/\r\n/g, '\n'), text(editorData()), 'factory-editor-data.json is out of step with src/: run node android/tools/gen-factory-data.mjs');
const d = JSON.parse(have);
assert.ok(d.personas.length >= 10, 'personas');
assert.ok(d.presets.some(p => p.key === 'tests'), 'presets');
// The Android tests' fixtures made from the server's and the web editor's
// own code (the templates, the design's example, and the departments the web
// editor gives a list of factories): out of step, the app would be tested
// against yesterday's web.
for (const g of generated()) {
  let file;
  try { file = readFileSync(g.path, 'utf8'); } catch { assert.fail('missing ' + g.path + ': run node android/tools/gen-factory-data.mjs'); }
  assert.equal(file.replace(/\r\n/g, '\n'), g.text, g.path.split('/').pop() + ' is out of step with src/ or tools/factory-flow/: run node android/tools/gen-factory-data.mjs');
}
console.log('android factory data: ok (' + d.personas.length + ' personas, ' + d.presets.length + ' presets)');
