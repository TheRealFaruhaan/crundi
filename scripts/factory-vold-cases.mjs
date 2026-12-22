// The factories V-old holds: every factory of scripts/fixtures and factory-fixtures.mjs from before
// phase 7a, the provided templates, and broken variants whose errors do not involve a manager's Finish.
// Shared verbatim by the recorder (run on the base commit) and scripts/test-factory-branches.mjs.
export function voldCases({ standard, branched, factoryTemplates, v1Journal }) {
  const cases = [];
  const add = (name, f) => cases.push([name, f]);
  add('standard', standard());
  add('branched', branched());
  const notes = branched();
  notes.edges.push({ id: 'nLead', kind: 'note', source: 'dir', target: 'lead', noteLabel: 'For the lead' }, { id: 'nUir', kind: 'note', source: 'uir', target: 'lead', noteLabel: 'From the UI reviewer' });
  add('branched-with-notes', notes);
  for (const t of factoryTemplates()) { const { id: _i, template: _t, goodFor: _g, ...def } = t; add('template:' + t.id, def); }
  add('journal-v1-factory', v1Journal.events[0].factory);
  // Broken on purpose, away from any manager's Finish.
  const noLimit = branched(); noLimit.edges.find(e => e.id === 'eWebNo').maxRounds = 0; add('branched-loop-no-limit', noLimit);
  const shared = branched(); shared.edges.find(e => e.id === 'eWebRev').target = 'uir'; add('branched-branch-shared', shared);
  const open = branched(); open.edges = open.edges.filter(e => e.id !== 'eUiBack'); add('branched-branch-open', open);
  const unwired = branched(); unwired.edges = unwired.edges.filter(e => e.id !== 'eWebOk'); add('branched-output-unwired', unwired);
  const escapes = branched(); escapes.edges.find(e => e.id === 'eWebBack').target = 'lead'; add('branched-branch-escapes', escapes);
  const std = standard(); std.edges = std.edges.filter(e => e.id !== 'e22'); add('standard-output-unwired', std);
  const std2 = standard(); std2.edges.find(e => e.id === 'e21').maxRounds = 0; std2.edges.find(e => e.id === 'e4').maxRounds = 0; add('standard-loops', std2);
  return cases;
}
