import { useState } from 'react';
import { genId, MANAGER_ID, PERMISSION_PRESETS, branchesOf, rosterOfNode, shownName, shownLabel } from '../../../src/factory-model.js';
import { Field, Text, Num, Select, Toggle, SkillText, ChoiceList, RunsOnField } from './fields.jsx';
import { Btn, Sect, Alert, PanelHead, copyJson } from './ui.jsx';
import { stepName } from './convert.js';
import { Icon } from './icons.jsx';
import { handleLabel, isFixed, isManagerNode, makeManager, unmakeManager, cannotUnmanage, managerChoices } from './convert.js';
import { CrTemplateEditor } from './CrTemplate.jsx';

const KIND_LABEL = { start: 'Start', manager: 'Director', employee: 'Employee', decision: 'Decision', join: 'Join', ask: 'Ask me', wait: 'Wait', end: 'End' };
/** What a node is called: the Director's node and a manager's are both of type manager. */
const kindOf = (n) => (isManagerNode(n) ? 'Manager' : KIND_LABEL[n.type]);

const KIND_ICON = { start: 'play', manager: 'crown', employee: 'user', decision: 'decide', join: 'join', ask: 'ask', wait: 'wait', end: 'flag' };

/** Every inline warning of a node or an edge, as alert lines. */
function IssueList({ issues }) {
  if (!issues.length) return null;
  return <div className="ff-alerts">{issues.map((it, i) => <Alert key={i} tone={it.level === 'warning' ? 'warn' : 'bad'}>{it.message}{it.fix ? ' ' + it.fix : ''}</Alert>)}</div>;
}

export function NodeInspector({ f, node, issues, skills, mutate, remove, openRoster, workers = null, canBranch = true, onClose = null, flash = null }) {
  const set = (fn, key) => mutate(d => { const n = d.nodes.find(x => x.id === node.id); if (n) fn(n, d); }, key);
  const employees = f.roster.filter(r => r.id !== MANAGER_ID);
  const forks = f.nodes.filter(n => n.type === 'decision' && n.decision.kind === 'many');
  const dropHandles = (d, keep) => { d.edges = d.edges.filter(e => !(e.source === node.id && e.kind === 'flow' && !keep.includes(e.sourceHandle))); };
  return (
    <div className="ff-pane">
      <PanelHead icon={KIND_ICON[node.type] || 'user'} name={stepName(f, node) || kindOf(node)} role={kindOf(node)} roleTone={node.type === 'manager' ? (node.employeeId ? 'accent' : 'warn') : 'muted'}
        onCopy={() => copyJson(node, flash)} onDelete={isFixed(node) ? null : remove} onClose={onClose} />
      <div className="ff-pbody">
      <IssueList issues={issues} />
      <Field label="Label" hint="Shown on the canvas; also how the team refers to this step">
        <Text value={shownLabel(node)} placeholder={kindOf(node)} onChange={v => set(n => { n.label = v; }, 'label:' + node.id)} />
      </Field>

      {node.type === 'employee' && (
        <Field label="Who does this step">
          <Select label="Who does this step" value={node.employeeId || ''} onChange={v => { if (v === '__new') return openRoster('new', node.id); set(n => { n.employeeId = v; }); }}
            options={[{ value: '', label: 'Choose someone…' }, ...employees.map(r => ({ value: r.id, label: r.name || 'Unnamed' })), { value: '__new', label: '+ Add someone to the team…' }]} />
        </Field>
      )}
      {isManagerNode(node) && canBranch && (
        <Field label="Who manages here" hint="A manager sits on one node; its branches start here and come back here">
          <Select label="Who manages here" value={node.employeeId || ''} onChange={v => set((n, d) => {
            // Always someone: a manager's node without a person would read as a second Director.
            if (!v) return;
            const prev = n.employeeId;
            n.employeeId = v;
            makeManager(d, v, genId);
            // Whoever sat here before manages nothing now: an ordinary employee again.
            const p = prev && prev !== v ? d.roster.find(x => x.id === prev) : null;
            if (p && !d.nodes.some(x => isManagerNode(x) && x.employeeId === prev)) { delete p.role; delete p.department; }
          })}
            options={managerChoices(f, node).map(r => ({ value: r.id, label: (r.name || 'Unnamed') + (r.role === 'manager' ? '' : ' (becomes a manager)') }))} />
        </Field>
      )}
      {node.type === 'manager' && <ManagerBits f={f} node={node} mutate={mutate} canBranch={canBranch} />}
      {node.type === 'employee' && node.employeeId && canBranch && (() => {
        const who = f.roster.find(r => r.id === node.employeeId);
        if (!who || who.role === 'manager') return null;
        return (
          <>
            <Btn v="ghost" sm icon="crown" onClick={() => mutate(d => makeManager(d, node.employeeId, genId, node.id))}>Make {who.name || 'them'} a manager</Btn>
            <p className="ff-hint">A manager runs a department: branches that start at this step and come back to it. It keeps its memory (recommended for managers: keeps the context of the department).</p>
          </>
        );
      })()}
      {(node.type === 'employee' || node.type === 'manager') && (() => {
        const who = f.roster.find(r => r.id === rosterOfNode(node));
        return (
          <RunsOnField value={node.runsOn || ''} workers={workers} listId={'ff-pcs-' + node.id}
            placeholder={who && who.runsOn ? `As the person: ${who.runsOn}` : 'As the person: this server'}
            hint="Leave empty to run where the person runs (their Team setting). A worker PC's name runs this step there."
            onChange={v => set(n => { n.runsOn = v.slice(0, 80); }, 'ro:' + node.id)} />
        );
      })()}
      {(node.type === 'employee' || isManagerNode(node)) && node.employeeId && <Btn v="ghost" sm icon="user" onClick={() => openRoster(node.employeeId)}>Edit their persona</Btn>}
      {node.type === 'manager' && !node.employeeId && <Btn v="ghost" sm icon="crown" onClick={() => openRoster(MANAGER_ID)}>Edit the Director's persona</Btn>}

      {node.type === 'decision' && (
        <>
          <Field label="Question" hint="Answered at handoff. You can name skills with /skill-name.">
            <SkillText skills={skills} rows={2} value={node.decision.question} onChange={v => set(n => { n.decision.question = v; }, 'q:' + node.id)} placeholder="Does it need a UI change?" />
          </Field>
          <Field label="Kind of answer">
            <Select label="Kind of answer" value={node.decision.kind} options={[{ value: 'yesno', label: 'Yes or no' }, { value: 'one', label: 'Pick one' }, { value: 'many', label: 'Pick any (runs them in parallel)' }]}
              onChange={k => set((n, d) => {
                n.decision.kind = k;
                if (k === 'yesno') { n.decision.options = []; dropHandles(d, ['yes', 'no']); }
                else {
                  if (n.decision.options.length < 2) n.decision.options = [{ id: genId('o_'), label: 'Option 1' }, { id: genId('o_'), label: 'Option 2' }];
                  dropHandles(d, [...n.decision.options.map(o => o.id), ...(k === 'many' ? ['none'] : [])]);
                }
              })} />
          </Field>
          {node.decision.kind !== 'yesno' && (
            <Field label="Options">
              <ChoiceList items={node.decision.options} min={2} addLabel="Add option"
                onChange={items => set(n => { n.decision.options = items; }, 'opts:' + node.id)}
                onRemove={id => set((n, d) => { n.decision.options = n.decision.options.filter(o => o.id !== id); d.edges = d.edges.filter(e => !(e.source === node.id && e.sourceHandle === id)); })}
                onAdd={() => set(n => { n.decision.options.push({ id: genId('o_'), label: 'Option ' + (n.decision.options.length + 1) }); })} />
            </Field>
          )}
          {node.decision.kind === 'yesno' && (
            <Toggle checked={node.decision.review} label="This is a review gate (approval)" onChange={v => set(n => { n.decision.review = v; })} />
          )}
          {node.decision.kind === 'yesno' && node.decision.review && <p className="ff-hint">"No" needs at least one open blocking finding saying what must change; "yes" needs none left open. Findings carry over between rounds, so reviewers check last round's requests first, and nits become follow-ups instead of blocking.</p>}
          <Field label="Who answers" hint="Usually whoever arrives here. After a Join or an Ask me, someone has to be named.">
            <Select label="Who answers" value={node.decision.answeredBy || ''} onChange={v => set(n => { n.decision.answeredBy = v || null; })}
              options={[{ value: '', label: 'Whoever arrives' }, ...f.roster.map(r => ({ value: r.id, label: shownName(r) || r.id }))]} />
          </Field>
        </>
      )}

      {node.type === 'ask' && (
        <>
          <Field label="What you are asked" hint="You get a notification and the run waits for your reply">
            <SkillText skills={skills} rows={2} value={node.ask.prompt} onChange={v => set(n => { n.ask.prompt = v; }, 'ask:' + node.id)} placeholder="Ship it?" />
          </Field>
          <Field label="Replies">
            <ChoiceList items={node.ask.replies} min={1} addLabel="Add reply"
              onChange={items => set(n => { n.ask.replies = items; }, 'rep:' + node.id)}
              onRemove={id => set((n, d) => { n.ask.replies = n.ask.replies.filter(o => o.id !== id); d.edges = d.edges.filter(e => !(e.source === node.id && e.sourceHandle === id)); })}
              onAdd={() => set(n => { n.ask.replies.push({ id: genId('o_'), label: 'Reply ' + (n.ask.replies.length + 1) }); })} />
          </Field>
        </>
      )}

      {node.type === 'wait' && (
        <>
          <Field label="Wait for">
            <Select label="Wait for" value={node.wait.kind} onChange={v => set((n, d) => {
              const two = (k) => k === 'command' || k === 'signal';
              // Switching between one route and Done / Timed out: the old routes no longer fit.
              if (two(v) !== two(n.wait.kind)) d.edges = d.edges.filter(e => e.source !== node.id || e.kind === 'note');
              n.wait.kind = v;
            })} options={[
              { value: 'command', label: 'A command to succeed (CI, a deploy, a health check)' },
              { value: 'signal', label: 'A signal (a URL called by CI or a hook, or you)' },
              { value: 'time', label: 'A length of time' },
              { value: 'until', label: 'A time of day' },
            ]} />
          </Field>
          {node.wait.kind === 'time' && <Field label="Minutes"><Num value={node.wait.minutes} min={1} max={10080} onChange={v => set(n => { n.wait.minutes = v || 1; }, 'wm:' + node.id)} /></Field>}
          {node.wait.kind === 'until' && <Field label="Until (this server's time)" hint="The next time the clock says this; tomorrow if it has passed today"><Text value={node.wait.at} placeholder="07:30" onChange={v => set(n => { n.wait.at = v; }, 'wa:' + node.id)} /></Field>}
          {node.wait.kind === 'command' && (
            <>
              <Field label="Command" hint="Run in the run's worktree; the wait is over when it exits 0. E.g. gh run watch --exit-status, curl -fs localhost:4310/health, npm test.">
                <Text mono value={node.wait.command} placeholder="gh run watch --exit-status" onChange={v => set(n => { n.wait.command = v; }, 'wc:' + node.id)} />
              </Field>
              <Field label="Try every (seconds)"><Num value={node.wait.every} min={15} max={3600} onChange={v => set(n => { n.wait.every = v || 60; }, 'we:' + node.id)} /></Field>
            </>
          )}
          {node.wait.kind === 'signal' && (
            <>
              <Field label="Waiting for" hint="Shown on the live graph. Each run gets a secret URL to POST to; you can also end the wait from the run."><Text value={node.wait.what} placeholder="The staging deploy to finish" onChange={v => set(n => { n.wait.what = v; }, 'ww:' + node.id)} /></Field>
            </>
          )}
          {(node.wait.kind === 'command' || node.wait.kind === 'signal') && (
            <>
              <Field label="Give up after (minutes)" hint="Then it goes down Timed out, so the run never waits forever"><Num value={node.wait.timeout} min={1} max={10080} onChange={v => set(n => { n.wait.timeout = v || 60; }, 'wt:' + node.id)} /></Field>
            </>
          )}
          <p className="ff-hint">What came in (the last summary, any note) goes on to whoever is next, with what happened during the wait. Waits survive a restart.</p>
        </>
      )}

      {node.type === 'join' && (
        <Field label="Joins the branches of" hint="The pick-any decision whose parallel branches meet here">
          <Select label="Joins the branches of" value={node.join.forkId || ''} onChange={v => set(n => { n.join.forkId = v; })}
            options={[{ value: '', label: 'Choose a decision…' }, ...forks.map(x => ({ value: x.id, label: x.label || x.decision.question || 'Decision' }))]} />
        </Field>
      )}

      {node.type === 'start' && <p className="ff-hint">The task you give when starting the factory enters here and goes to the Director</p>}
      {node.type === 'end' && <p className="ff-hint">Only the Director's Finish reaches here. The Director then presents the result and you decide whether to merge it.</p>}
      </div>
    </div>
  );
}

/**
 * What a manager node has beyond a step: its branches (the Director's node
 * too) and, for a manager, its department and the role switch.
 */
function ManagerBits({ f, node, mutate, canBranch }) {
  const set = (fn, key) => mutate(d => { const n = d.nodes.find(x => x.id === node.id); if (n) fn(n, d); }, key);
  const person = f.roster.find(r => r.id === node.employeeId);
  const list = branchesOf(node);
  const whyNot = person ? cannotUnmanage(f, person.id) : '';
  if (!canBranch) return (list.length || node.employeeId) ? <Alert tone="warn">This server does not support managers and branches</Alert> : null;
  return (
    <>
      {isManagerNode(node) && person && (
        <Field label="Department" hint="The name on its frame. The frame holds this node and every step of its branches.">
          <Text value={person.department || ''} placeholder={person.name || 'Department'}
            onChange={v => mutate(d => { const p = d.roster.find(x => x.id === person.id); if (p) p.department = v.slice(0, 80); }, 'rd:' + person.id)} />
        </Field>
      )}
      <Field label="Branches" hint={list.length
        ? 'Each branch is an output of this node: connect it to the branch\'s first step, and the last step back to this node. Branches run at the same time, each its own loop; ' + (isManagerNode(node) ? 'only this node\'s Finish leaves the department, to its own manager.' : 'the Director\'s Finish ends the run.')
        : 'None: this node has one way out, as before. Add branches to run several lines of work at the same time, each coming back here.'}>
        <div className="ff-branches">
          <ChoiceList items={list.map(b => ({ id: b.id, label: b.name }))} min={0} addLabel="Add branch"
            onChange={items => set(n => { n.branches = items.map(i => ({ id: i.id, name: i.label })); }, 'br:' + node.id)}
            onRemove={id => set((n, d) => {
              const left = branchesOf(n).filter(b => b.id !== id);
              // The last branch gone: what it led to is the node's one way out again.
              if (!left.length) { for (const e of d.edges) if (e.source === n.id && e.sourceHandle === id) e.sourceHandle = 'out'; delete n.branches; }
              else { d.edges = d.edges.filter(e => !(e.source === n.id && e.sourceHandle === id)); n.branches = left; }
            })}
            onAdd={() => set((n, d) => {
              const b = { id: genId('b_'), name: 'Branch ' + (branchesOf(n).length + 1) };
              // The first branch takes over what the node's one way out led to.
              if (!branchesOf(n).length) for (const e of d.edges) if (e.source === n.id && e.kind !== 'note' && e.sourceHandle === 'out') e.sourceHandle = b.id;
              n.branches = [...branchesOf(n), b];
            })} />
        </div>
      </Field>
      {isManagerNode(node) && person && (
        <>
          <Btn v="ghost" sm icon="user" disabled={!!whyNot} onClick={() => mutate(d => unmakeManager(d, person.id))}>Make {person.name || 'them'} an ordinary employee again</Btn>
          {whyNot && <Alert tone="warn">To switch the manager role off: {whyNot}</Alert>}
        </>
      )}
    </>
  );
}

export function EdgeInspector({ f, edge, issues, mutate, remove, onClose = null, flash = null }) {
  const set = (fn, key) => mutate(d => { const e = d.edges.find(x => x.id === edge.id); if (e) fn(e); }, key);
  const src = f.nodes.find(n => n.id === edge.source), dst = f.nodes.find(n => n.id === edge.target);
  const name = n => n ? (shownLabel(n) || (n.employeeId ? f.roster.find(r => r.id === n.employeeId)?.name : '') || kindOf(n)) : '?';
  const note = edge.kind === 'note';
  return (
    <div className="ff-pane">
      <PanelHead icon={note ? 'note' : edge.sourceHandle === 'finish' ? 'flag' : 'arrow-down'} name={note ? 'Note' : edge.sourceHandle === 'finish' ? 'Finish' : 'Connection'} role={note ? 'a message, not control' : ''} roleTone="muted"
        onCopy={() => copyJson(edge, flash)} onDelete={edge.sourceHandle !== 'finish' ? remove : null} onClose={onClose} />
      <div className="ff-pbody">
      <p className="ff-hint">{name(src)}{!note && src && edge.sourceHandle !== 'out' ? ` (${handleLabel(src, edge.sourceHandle)})` : ''} → {name(dst)}</p>
      <IssueList issues={issues} />
      {note ? (
        <>
          <p className="ff-hint">A note carries a message, not control: it waits in {name(dst)}'s inbox until the flow reaches them</p>
          <Field label="What the note is for"><Text value={edge.noteLabel} placeholder="Instructions for reviewers" onChange={v => set(e => { e.noteLabel = v; }, 'nl:' + edge.id)} /></Field>
        </>
      ) : (
        <>
          <Field label="Round limit" hint="Set it on the connection that goes back round a loop. When it runs out, the Director takes over. Empty means no limit.">
            <Num value={edge.maxRounds} min={0} max={100} placeholder="No limit" onChange={v => set(e => { e.maxRounds = v; }, 'mr:' + edge.id)} />
          </Field>
          <Toggle checked={edge.requireNote} label="Require a note on this route" onChange={v => set(e => { e.requireNote = v; })} />
          {edge.requireNote && <Field label="What the note says"><Text value={edge.noteLabel} placeholder="What to change" onChange={v => set(e => { e.noteLabel = v; }, 'nl:' + edge.id)} /></Field>}
        </>
      )}
      </div>
    </div>
  );
}

/**
 * The secrets a run may use without a PIN at every use: chosen by name, kept
 * as ids. Their values are never fetched; the PINs are asked when a run starts.
 */
function SecretsPicker({ s, list, set }) {
  const chosen = s.secrets || [];
  const known = new Set(list.map(x => x.id));
  const gone = chosen.filter(id => !known.has(id));
  const toggle = (id, on) => set(d => { const cur = d.settings.secrets || []; d.settings.secrets = on ? [...new Set([...cur, id])] : cur.filter(x => x !== id); });
  return (
    <Field label="Secrets the run may use" hint="Their PINs are asked when you start a run and kept in memory for that run only, so it does not stop at every use. Values are never shown. The Director and the Gatekeeper use them directly; anyone else asks them first. Any other secret asks you each time.">
      <div className="ff-checks">
        {!list.length && <span className="ff-hint">No secrets on this machine yet. Add them under Secrets.</span>}
        {list.map(x => (
          <Toggle key={x.id} checked={chosen.includes(x.id)} label={<span className="ff-secret"><Icon name="key" size={13} /> {x.name}{x.description ? <span className="ff-secret__d"> · {x.description}</span> : null}</span>} onChange={v => toggle(x.id, v)} />
        ))}
        {gone.map(id => (
          <Alert key={id} tone="warn" action={<Btn sm onClick={() => toggle(id, false)}>Remove it</Btn>}>A secret this factory lists no longer exists</Alert>
        ))}
      </div>
    </Field>
  );
}

export function FactorySettings({ f, mutate, skills, secretList = null, onClose = null, flash = null }) {
  const s = f.settings;
  const set = (fn, key) => mutate(d => fn(d), key);
  // Which sections are open: General and Permissions to start with, kept while the panel stays.
  const [open, setOpen] = useState(() => new Set(['general', 'perm']));
  const sect = (id, title, body, n = null) => (
    <div className="ff-sect" key={id}>
      <Sect title={title} n={n} open={open.has(id)} onToggle={() => setOpen(o => { const x = new Set(o); if (x.has(id)) x.delete(id); else x.add(id); return x; })} />
      {open.has(id) ? <div className="ff-sect__body">{body}</div> : null}
    </div>
  );
  return (
    <div className="ff-pane">
      <PanelHead icon="factory" name={f.name || 'Untitled factory'} role="Factory settings" roleTone="muted" onCopy={() => copyJson(f, flash)} onClose={onClose} />
      <div className="ff-pbody">
      {sect('general', 'General', <>
      <Field label="Name"><Text value={f.name} onChange={v => set(d => { d.name = v; }, 'name')} /></Field>
      <Field label="Description" hint="What this factory is for. /skill-name works here too.">
        <SkillText skills={skills} rows={3} value={f.description} onChange={v => set(d => { d.description = v; }, 'desc')} />
      </Field>
      <Field label="Setup command" hint="Runs in each new worktree before the team starts, e.g. npm ci">
        <Text mono value={s.setupCommand} placeholder="npm ci" onChange={v => set(d => { d.settings.setupCommand = v; }, 'setup')} />
      </Field>
      </>)}
      {sect('cr', 'Change request form', <CrTemplateEditor f={f} mutate={mutate} />)}
      {sect('perm', 'Permissions', <>
      <Field label="Director's permissions" hint={s.managerMode === 'bypass' ? 'The Director runs unchecked and approves its team\'s requests itself. Choose this only if you trust it. Some things stay refused: sudo, restarting Crundi, pushing, the server\'s ports.' : 'The Director\'s own actions ask you. It still decides its team\'s permission requests.'}>
        <Select label="Director's permissions" value={s.managerMode} onChange={v => set(d => { d.settings.managerMode = v; })} options={[{ value: 'normal', label: 'Normal: ask me for the Director\'s own actions' }, { value: 'bypass', label: 'Bypass: I trust the Director' }]} />
      </Field>
      <Field label="The team's permissions" hint={s.teamMode === 'bypass' ? 'The team runs unchecked too: nobody asks for anything, which is fastest. The fixed refusals still apply, but nothing stops them writing outside their worktree, so only for projects you trust them with.' : (s.gatekeeper.enabled ? 'Requests go to the Gatekeeper, which passes the unclear ones to the Director' : 'Requests go to the Director, whose decision is final')}>
        <Select label="The team's permissions" value={s.teamMode} onChange={v => set(d => { d.settings.teamMode = v; })} options={[{ value: 'ask', label: 'Ask the Director' + (s.gatekeeper.enabled ? ' (through the Gatekeeper)' : '') }, { value: 'bypass', label: 'Bypass too' }]} />
      </Field>
      {s.managerMode === 'bypass' && s.teamMode !== 'bypass' && (
        <Alert tone="warn" action={<Btn sm onClick={() => set(d => { d.settings.teamMode = 'bypass'; })}>Give the team bypass too</Btn>}>You trust the Director with bypass, and it would approve most of its team's requests anyway. Giving the team bypass too saves every one of those round trips.</Alert>
      )}
      {s.teamMode !== 'bypass' && (
        <>
          <Field label="Everyone may, without asking" hint="Each person can have more in the Team panel">
            <div className="ff-checks">
              {Object.entries(PERMISSION_PRESETS).map(([k, p]) => (
                <Toggle key={k} checked={s.presets.includes(k)} label={p.label} onChange={v => set(d => { d.settings.presets = v ? [...new Set([...d.settings.presets, k])] : d.settings.presets.filter(x => x !== k); })} />
              ))}
            </div>
          </Field>
          <Toggle checked={s.gatekeeper.enabled} label="A Gatekeeper answers requests first" onChange={v => set(d => { d.settings.gatekeeper.enabled = v; })} />
          {s.gatekeeper.enabled && (
            <Field label="Gatekeeper model" hint="A small, cheap model is enough: it follows the Director's policy and passes the unclear requests on, so the Director's own conversation stays on the work">
              <Select label="Gatekeeper model" value={s.gatekeeper.model} onChange={v => set(d => { d.settings.gatekeeper.model = v; })} options={[{ value: 'haiku', label: 'Haiku' }, { value: 'sonnet', label: 'Sonnet' }, { value: 'opus', label: 'Opus' }, { value: 'fable', label: 'Fable' }, ...(s.gatekeeper.model && !['haiku', 'sonnet', 'opus', 'fable'].includes(s.gatekeeper.model) ? [{ value: s.gatekeeper.model, label: s.gatekeeper.model }] : [])]} />
            </Field>
          )}
        </>
      )}
      </>)}
      {s.teamMode !== 'bypass' && sect('rules', 'Rules', <>
        <Field label="More rules for everyone" hint="One per line, Claude Code style: Bash(docker compose up:*), WebFetch(domain:docs.example.com). Too broad or forbidden rules are ignored.">
            <textarea className="ds-area ds-area--side ds-mono" rows={3} value={s.rules.join('\n')} onChange={e => set(d => { d.settings.rules = e.target.value.split('\n').map(x => x.trim()).filter(Boolean); }, 'rules')} />
          </Field>
        <Toggle checked={s.managerRules} label="The Director may set standing rules" onChange={v => set(d => { d.settings.managerRules = v; })} />
        <p className="ff-hint">{s.managerRules ? 'So it is not asked the same thing again and again: a rule it grants applies to that person (or everyone, if it says so) for the rest of the run' : 'It answers every request on its own'}</p>
      </>)}
      {secretList && sect('secrets', 'Secrets', <SecretsPicker s={s} list={secretList} set={set} />, (s.secrets || []).length || null)}
      {sect('done', 'When done', <>
      <Field label="When the work is done" hint="Either way it is a single squash commit, and nothing is ever pushed">
        <Select label="When the work is done" value={s.mergeMode} onChange={v => set(d => { d.settings.mergeMode = v; })} options={[{ value: 'ask', label: 'Show me first, I decide' }, { value: 'auto', label: 'Merge automatically (with Undo)' }]} />
      </Field>
      <Toggle checked={s.autoRecover} label="Recover by itself after a crash" onChange={v => set(d => { d.settings.autoRecover = v; })} />
      </>)}
      {sect('limits', 'Limits', <>
      <div className="ff-grid2">
        <Field label="Max handoffs"><Num value={s.caps.maxHandoffs} min={1} max={10000} onChange={v => set(d => { d.settings.caps.maxHandoffs = v || 1; }, 'caps1')} /></Field>
        <Field label="Max minutes"><Num value={s.caps.maxMinutes} min={1} max={10080} onChange={v => set(d => { d.settings.caps.maxMinutes = v || 1; }, 'caps2')} /></Field>
      </div>
      <p className="ff-hint">When a limit is reached the run waits for you; you can let it carry on</p>
      <Field label="Director check-in every (minutes)" hint={s.tickMinutes ? `A wake-up every ${s.tickMinutes} minutes, only while the Director is idle; skipped otherwise. Each one is a short Director turn.` : 'Blank: the Director chooses at the start of each run (5 minutes to 24 hours). A wake-up only while it is idle, so it can check on things.'}>
        <Num value={s.tickMinutes || ''} min={0} max={1440} placeholder="The Director chooses" onChange={v => set(d => { d.settings.tickMinutes = v ? Math.min(1440, Math.max(5, v)) : 0; }, 'tick')} />
      </Field>
      <Field label="PC offline: offer to move to this server after (minutes)" hint={(s.workerOfflineMinutes ?? 30) === 0 ? '0: steps on a PC that goes offline wait for it however long it takes' : `When a PC holding steps has been offline ${s.workerOfflineMinutes ?? 30} minutes, you are told and can move its steps to this server (the run's Details). Only matters for people who run on a PC.`}>
        <Num value={s.workerOfflineMinutes ?? 30} min={0} max={1440} onChange={v => set(d => { d.settings.workerOfflineMinutes = Math.min(1440, Math.max(0, v || 0)); }, 'pcAway')} />
      </Field>
      </>)}
      {sect('usage', 'Usage', <>
      <p className="ff-hint">Your Claude usage is shared with your own chats. These keep a run inside what you choose; each can also be changed on a running run.</p>
      <div className="ff-grid2">
        <Field label="5-hour, pause at %"><Num value={s.limits.pauseAt5h} min={50} max={100} onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, pauseAt5h: v || 100 }; }, 'lim1')} /></Field>
        <Field label="Weekly, pause at %"><Num value={s.limits.pauseAtWeek} min={50} max={100} onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, pauseAtWeek: v || 100 }; }, 'lim2')} /></Field>
      </div>
      <Toggle checked={!!s.limits.paceOnly} label="Pause only when ahead of pace" onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, paceOnly: v }; }, 'lim5')} />
      {s.limits.paceOnly ? (
        <div className="ff-grid2">
          <Field label="Always pause at %" hint="The hard ceiling, whatever the pace"><Num value={s.limits.paceCeiling ?? 100} min={50} max={100} onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, paceCeiling: v || 100 }; }, 'lim6')} /></Field>
          <Field label="Resume when behind pace by" hint="Points. 0: wait for the reset"><Num value={s.limits.paceResumeBehind || 0} min={0} max={50} onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, paceResumeBehind: v || 0 }; }, 'lim7')} /></Field>
        </div>
      ) : null}
      {s.limits.paceOnly ? <p className="ff-hint">Past the line above, it keeps going while the window's use is behind the time passed in it (say 85% used with 90% of the 5 hours gone), and pauses once it gets ahead. Paused that way, it carries on at the reset, or sooner once it is as many points behind pace as you set.</p> : null}
      <p className="ff-hint">{s.limits.pauseAt5h < 100 || s.limits.pauseAtWeek < 100 ? 'It pauses there and carries on by itself after the window resets, leaving the rest for you' : 'At 100% it pauses only when a window is full, and carries on by itself after the reset'}</p>
      <div className="ff-grid2">
        <Field label="People at once" hint="0: no limit"><Num value={s.limits.maxParallel} min={0} max={20} onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, maxParallel: v || 0 }; }, 'lim3')} /></Field>
        <Field label="One at a time above %" hint="Of the 5-hour. 0: off"><Num value={s.limits.oneAtATimeAbove} min={0} max={100} onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, oneAtATimeAbove: v || 0 }; }, 'lim4')} /></Field>
      </div>
      <p className="ff-hint">Parallel steps beyond the limit wait their turn instead of all running together, which spreads the load. Each person's model is in the Team panel: a cheaper model for routine roles stretches usage too.</p>
      </>)}
      </div>
    </div>
  );
}
