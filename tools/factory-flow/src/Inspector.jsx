import { genId, MANAGER_ID, PERMISSION_PRESETS, branchesOf, rosterOfNode, shownName, shownLabel } from '../../../src/factory-model.js';
import { Field, Text, Num, Select, Toggle, SkillText, ChoiceList } from './fields.jsx';
import { Icon } from './icons.jsx';
import { handleLabel, isFixed, isManagerNode, makeManager, unmakeManager, cannotUnmanage, modelOptions, managerChoices } from './convert.js';
import { CrTemplateEditor } from './CrTemplate.jsx';

/**
 * Where someone's chat runs: '' = this server, or a worker PC by name (or
 * id). workers: [{ id, name, online }] offered as suggestions, null when the
 * editor was given none (not the owner, or an older server).
 */
export function RunsOnField({ value, onChange, workers, hint, placeholder = 'This server', listId }) {
  const known = (workers || []).find(w => value && (w.id === value || w.name.toLowerCase() === String(value).toLowerCase()));
  const note = value && workers && !known ? 'No PC of yours is called that; it runs on this server until one is.'
    : known && !known.online ? `${known.name} is offline now; its steps wait for it.` : '';
  return (
    <Field label="Runs on" hint={[hint, note].filter(Boolean).join(' ')}>
      <input className="ff-input" list={workers ? listId : undefined} value={value || ''} placeholder={placeholder} maxLength={80}
        onChange={e => onChange(e.target.value)} />
      {workers && (
        <datalist id={listId}>
          {workers.map(w => <option key={w.id} value={w.name}>{w.online ? 'online' : 'offline'}</option>)}
        </datalist>
      )}
    </Field>
  );
}

const KIND_LABEL = { start: 'Start', manager: 'Director', employee: 'Employee', decision: 'Decision', join: 'Join', ask: 'Ask me', wait: 'Wait', end: 'End' };
/** What a node is called: the Director's node and a manager's are both of type manager. */
const kindOf = (n) => (isManagerNode(n) ? 'Manager' : KIND_LABEL[n.type]);

function IssueList({ issues, onPick }) {
  if (!issues.length) return null;
  return (
    <div className="ff-issues-inline">
      {issues.map((it, i) => (
        <div key={i} className={'ff-issue ' + it.level} onClick={onPick ? () => onPick(it) : undefined}>
          <Icon name="alert" size={13} />
          <div><div>{it.message}</div>{it.fix && <div className="ff-hint">{it.fix}</div>}</div>
        </div>
      ))}
    </div>
  );
}

export function NodeInspector({ f, node, issues, skills, mutate, remove, openRoster, workers = null, canBranch = true }) {
  const set = (fn, key) => mutate(d => { const n = d.nodes.find(x => x.id === node.id); if (n) fn(n, d); }, key);
  const employees = f.roster.filter(r => r.id !== MANAGER_ID);
  const forks = f.nodes.filter(n => n.type === 'decision' && n.decision.kind === 'many');
  const dropHandles = (d, keep) => { d.edges = d.edges.filter(e => !(e.source === node.id && e.kind === 'flow' && !keep.includes(e.sourceHandle))); };
  return (
    <div className="ff-pane">
      <div className="ff-pane-title"><span className="ff-kind">{kindOf(node)}</span>
        {!isFixed(node) && <button className="ff-iconbtn danger" title="Delete" onClick={remove}><Icon name="trash" size={15} /></button>}
      </div>
      <IssueList issues={issues} />
      <Field label="Label" hint="Shown on the canvas; also how the team refers to this step.">
        <Text value={shownLabel(node)} placeholder={kindOf(node)} onChange={v => set(n => { n.label = v; }, 'label:' + node.id)} />
      </Field>

      {node.type === 'employee' && (
        <Field label="Who does this step">
          <Select value={node.employeeId || ''} onChange={v => { if (v === '__new') return openRoster('new', node.id); set(n => { n.employeeId = v; }); }}
            options={[{ value: '', label: 'Choose someone…' }, ...employees.map(r => ({ value: r.id, label: r.name || 'Unnamed' })), { value: '__new', label: '+ Add someone to the team…' }]} />
        </Field>
      )}
      {isManagerNode(node) && canBranch && (
        <Field label="Who manages here" hint="A manager sits on one node; its branches start here and come back here.">
          <Select value={node.employeeId || ''} onChange={v => set((n, d) => {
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
            <button className="ff-btn ghost" onClick={() => mutate(d => makeManager(d, node.employeeId, genId, node.id))}><Icon name="crown" size={14} />Make {who.name || 'them'} a manager</button>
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
      {(node.type === 'employee' || isManagerNode(node)) && node.employeeId && <button className="ff-btn ghost" onClick={() => openRoster(node.employeeId)}><Icon name="user" size={14} />Edit their persona</button>}
      {node.type === 'manager' && !node.employeeId && <button className="ff-btn ghost" onClick={() => openRoster(MANAGER_ID)}><Icon name="crown" size={14} />Edit the Director's persona</button>}

      {node.type === 'decision' && (
        <>
          <Field label="Question" hint="Answered at handoff. You can name skills with /skill-name.">
            <SkillText skills={skills} rows={2} value={node.decision.question} onChange={v => set(n => { n.decision.question = v; }, 'q:' + node.id)} placeholder="Does it need a UI change?" />
          </Field>
          <Field label="Kind of answer">
            <Select value={node.decision.kind} options={[{ value: 'yesno', label: 'Yes or no' }, { value: 'one', label: 'Pick one' }, { value: 'many', label: 'Pick any (runs them in parallel)' }]}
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
            <Select value={node.decision.answeredBy || ''} onChange={v => set(n => { n.decision.answeredBy = v || null; })}
              options={[{ value: '', label: 'Whoever arrives' }, ...f.roster.map(r => ({ value: r.id, label: shownName(r) || r.id }))]} />
          </Field>
        </>
      )}

      {node.type === 'ask' && (
        <>
          <Field label="What you are asked" hint="You get a notification and the run waits for your reply.">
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
            <Select value={node.wait.kind} onChange={v => set((n, d) => {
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
          {node.wait.kind === 'until' && <Field label="Until (this server's time)" hint="The next time the clock says this; tomorrow if it has passed today."><Text value={node.wait.at} placeholder="07:30" onChange={v => set(n => { n.wait.at = v; }, 'wa:' + node.id)} /></Field>}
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
              <Field label="Give up after (minutes)" hint="Then it goes down Timed out, so the run never waits forever."><Num value={node.wait.timeout} min={1} max={10080} onChange={v => set(n => { n.wait.timeout = v || 60; }, 'wt:' + node.id)} /></Field>
            </>
          )}
          <p className="ff-hint">What came in (the last summary, any note) goes on to whoever is next, with what happened during the wait. Waits survive a restart.</p>
        </>
      )}

      {node.type === 'join' && (
        <Field label="Joins the branches of" hint="The pick-any decision whose parallel branches meet here.">
          <Select value={node.join.forkId || ''} onChange={v => set(n => { n.join.forkId = v; })}
            options={[{ value: '', label: 'Choose a decision…' }, ...forks.map(x => ({ value: x.id, label: x.label || x.decision.question || 'Decision' }))]} />
        </Field>
      )}

      {node.type === 'start' && <p className="ff-hint">The task you give when starting the factory enters here and goes to the Director.</p>}
      {node.type === 'end' && <p className="ff-hint">Only the Director's Finish reaches here. The Director then presents the result and you decide whether to merge it.</p>}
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
  if (!canBranch) return (list.length || node.employeeId) ? <p className="ff-note">This server does not support managers and branches.</p> : null;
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
          <button className="ff-btn ghost" disabled={!!whyNot} onClick={() => mutate(d => unmakeManager(d, person.id))}><Icon name="user" size={14} />Make {person.name || 'them'} an ordinary employee again</button>
          {whyNot && <p className="ff-note">To switch the manager role off: {whyNot}</p>}
        </>
      )}
    </>
  );
}

export function EdgeInspector({ f, edge, issues, mutate, remove }) {
  const set = (fn, key) => mutate(d => { const e = d.edges.find(x => x.id === edge.id); if (e) fn(e); }, key);
  const src = f.nodes.find(n => n.id === edge.source), dst = f.nodes.find(n => n.id === edge.target);
  const name = n => n ? (shownLabel(n) || (n.employeeId ? f.roster.find(r => r.id === n.employeeId)?.name : '') || kindOf(n)) : '?';
  const note = edge.kind === 'note';
  return (
    <div className="ff-pane">
      <div className="ff-pane-title"><span className="ff-kind">{note ? 'Note' : 'Connection'}</span>
        {edge.sourceHandle !== 'finish' && <button className="ff-iconbtn danger" title="Delete" onClick={remove}><Icon name="trash" size={15} /></button>}
      </div>
      <p className="ff-hint">{name(src)}{!note && src && edge.sourceHandle !== 'out' ? ` (${handleLabel(src, edge.sourceHandle)})` : ''} → {name(dst)}</p>
      <IssueList issues={issues} />
      {note ? (
        <>
          <p className="ff-hint">A note carries a message, not control: it waits in {name(dst)}'s inbox until the flow reaches them.</p>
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
          <Toggle key={x.id} checked={chosen.includes(x.id)} label={<span className="ff-secret"><Icon name="key" size={13} /> {x.name}{x.description ? <span className="ff-hint"> · {x.description}</span> : null}</span>} onChange={v => toggle(x.id, v)} />
        ))}
        {gone.map(id => (
          <div key={id} className="ff-issue warning"><Icon name="alert" size={13} /><div>
            <div>A secret this factory lists no longer exists.</div>
            <button className="ff-btn" style={{ marginTop: 6 }} onClick={() => toggle(id, false)}>Remove it</button>
          </div></div>
        ))}
      </div>
    </Field>
  );
}

export function FactorySettings({ f, mutate, skills, secretList = null }) {
  const s = f.settings;
  const set = (fn, key) => mutate(d => fn(d), key);
  return (
    <div className="ff-pane">
      <div className="ff-pane-title"><span className="ff-kind">Factory</span></div>
      <Field label="Name"><Text value={f.name} onChange={v => set(d => { d.name = v; }, 'name')} /></Field>
      <Field label="Description" hint="What this factory is for. /skill-name works here too.">
        <SkillText skills={skills} rows={3} value={f.description} onChange={v => set(d => { d.description = v; }, 'desc')} />
      </Field>
      <CrTemplateEditor f={f} mutate={mutate} />
      <Field label="Director's permissions" hint={s.managerMode === 'bypass' ? 'The Director runs unchecked and approves its team\'s requests itself. Choose this only if you trust it. Some things stay refused: sudo, restarting Crundi, pushing, the server\'s ports.' : 'The Director\'s own actions ask you. It still decides its team\'s permission requests.'}>
        <Select value={s.managerMode} onChange={v => set(d => { d.settings.managerMode = v; })} options={[{ value: 'normal', label: 'Normal: ask me for the Director\'s own actions' }, { value: 'bypass', label: 'Bypass: I trust the Director' }]} />
      </Field>
      <Field label="The team's permissions" hint={s.teamMode === 'bypass' ? 'The team runs unchecked too: nobody asks for anything, which is fastest. The fixed refusals still apply, but nothing stops them writing outside their worktree, so only for projects you trust them with.' : (s.gatekeeper.enabled ? 'Requests go to the Gatekeeper, which passes the unclear ones to the Director.' : 'Requests go to the Director, whose decision is final.')}>
        <Select value={s.teamMode} onChange={v => set(d => { d.settings.teamMode = v; })} options={[{ value: 'ask', label: 'Ask the Director' + (s.gatekeeper.enabled ? ' (through the Gatekeeper)' : '') }, { value: 'bypass', label: 'Bypass too' }]} />
      </Field>
      {s.managerMode === 'bypass' && s.teamMode !== 'bypass' && (
        <div className="ff-issue warning"><Icon name="alert" size={13} /><div>
          <div>You trust the Director with bypass, and it would approve most of its team's requests anyway. Giving the team bypass too saves every one of those round trips.</div>
          <button className="ff-btn" style={{ marginTop: 6 }} onClick={() => set(d => { d.settings.teamMode = 'bypass'; })}>Give the team bypass too</button>
        </div></div>
      )}
      {s.teamMode !== 'bypass' && (
        <>
          <Field label="Everyone may, without asking" hint="Each person can have more in the Team panel.">
            <div className="ff-checks">
              {Object.entries(PERMISSION_PRESETS).map(([k, p]) => (
                <Toggle key={k} checked={s.presets.includes(k)} label={p.label} onChange={v => set(d => { d.settings.presets = v ? [...new Set([...d.settings.presets, k])] : d.settings.presets.filter(x => x !== k); })} />
              ))}
            </div>
          </Field>
          <Field label="More rules for everyone" hint="One per line, Claude Code style: Bash(docker compose up:*), WebFetch(domain:docs.example.com). Too broad or forbidden rules are ignored.">
            <textarea className="ff-input mono" rows={3} value={s.rules.join('\n')} onChange={e => set(d => { d.settings.rules = e.target.value.split('\n').map(x => x.trim()).filter(Boolean); }, 'rules')} />
          </Field>
          <Toggle checked={s.managerRules} label="The Director may set standing rules" onChange={v => set(d => { d.settings.managerRules = v; })} />
          <p className="ff-hint">{s.managerRules ? 'So it is not asked the same thing again and again: a rule it grants applies to that person (or everyone, if it says so) for the rest of the run.' : 'It answers every request on its own.'}</p>
          <Toggle checked={s.gatekeeper.enabled} label="A Gatekeeper answers requests first" onChange={v => set(d => { d.settings.gatekeeper.enabled = v; })} />
          {s.gatekeeper.enabled && (
            <Field label="Gatekeeper model" hint="A small, cheap model is enough: it follows the Director's policy and passes the unclear requests on, so the Director's own conversation stays on the work.">
              <Select value={s.gatekeeper.model} onChange={v => set(d => { d.settings.gatekeeper.model = v; })} options={[{ value: 'haiku', label: 'Haiku' }, { value: 'sonnet', label: 'Sonnet' }, { value: 'opus', label: 'Opus' }, { value: 'fable', label: 'Fable' }, ...(s.gatekeeper.model && !['haiku', 'sonnet', 'opus', 'fable'].includes(s.gatekeeper.model) ? [{ value: s.gatekeeper.model, label: s.gatekeeper.model }] : [])]} />
            </Field>
          )}
        </>
      )}
      {secretList && <SecretsPicker s={s} list={secretList} set={set} />}
      <Field label="When the work is done" hint="Either way it is a single squash commit, and nothing is ever pushed.">
        <Select value={s.mergeMode} onChange={v => set(d => { d.settings.mergeMode = v; })} options={[{ value: 'ask', label: 'Show me first, I decide' }, { value: 'auto', label: 'Merge automatically (with Undo)' }]} />
      </Field>
      <Toggle checked={s.autoRecover} label="Recover by itself after a crash" onChange={v => set(d => { d.settings.autoRecover = v; })} />
      <Field label="Setup command" hint="Runs in each new worktree before the team starts, e.g. npm ci.">
        <Text mono value={s.setupCommand} placeholder="npm ci" onChange={v => set(d => { d.settings.setupCommand = v; }, 'setup')} />
      </Field>
      <div className="ff-grid2">
        <Field label="Max handoffs"><Num value={s.caps.maxHandoffs} min={1} max={10000} onChange={v => set(d => { d.settings.caps.maxHandoffs = v || 1; }, 'caps1')} /></Field>
        <Field label="Max minutes"><Num value={s.caps.maxMinutes} min={1} max={10080} onChange={v => set(d => { d.settings.caps.maxMinutes = v || 1; }, 'caps2')} /></Field>
      </div>
      <p className="ff-hint">When a limit is reached the run waits for you; you can let it carry on.</p>
      <Field label="Director check-in every (minutes)" hint={s.tickMinutes ? `A wake-up every ${s.tickMinutes} minutes, only while the Director is idle; skipped otherwise. Each one is a short Director turn.` : 'Blank: the Director chooses at the start of each run (5 minutes to 24 hours). A wake-up only while it is idle, so it can check on things.'}>
        <Num value={s.tickMinutes || ''} min={0} max={1440} placeholder="The Director chooses" onChange={v => set(d => { d.settings.tickMinutes = v ? Math.min(1440, Math.max(5, v)) : 0; }, 'tick')} />
      </Field>
      <Field label="PC offline: offer to move to this server after (minutes)" hint={(s.workerOfflineMinutes ?? 30) === 0 ? '0: steps on a PC that goes offline wait for it however long it takes.' : `When a PC holding steps has been offline ${s.workerOfflineMinutes ?? 30} minutes, you are told and can move its steps to this server (the run's Details). Only matters for people who run on a PC.`}>
        <Num value={s.workerOfflineMinutes ?? 30} min={0} max={1440} onChange={v => set(d => { d.settings.workerOfflineMinutes = Math.min(1440, Math.max(0, v || 0)); }, 'pcAway')} />
      </Field>
      <div className="ff-subtitle">Usage</div>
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
      <p className="ff-hint">{s.limits.pauseAt5h < 100 || s.limits.pauseAtWeek < 100 ? 'It pauses there and carries on by itself after the window resets, leaving the rest for you.' : 'At 100% it pauses only when a window is full, and carries on by itself after the reset.'}</p>
      <div className="ff-grid2">
        <Field label="People at once" hint="0: no limit"><Num value={s.limits.maxParallel} min={0} max={20} onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, maxParallel: v || 0 }; }, 'lim3')} /></Field>
        <Field label="One at a time above %" hint="Of the 5-hour. 0: off"><Num value={s.limits.oneAtATimeAbove} min={0} max={100} onChange={v => set(d => { d.settings.limits = { ...d.settings.limits, oneAtATimeAbove: v || 0 }; }, 'lim4')} /></Field>
      </div>
      <p className="ff-hint">Parallel steps beyond the limit wait their turn instead of all running together, which spreads the load. Each person's model is in the Team panel: a cheaper model for routine roles stretches usage too.</p>
    </div>
  );
}

export function IssuesPane({ validation, onPick }) {
  const all = [...validation.errors.map(x => ({ ...x, level: 'error' })), ...validation.warnings.map(x => ({ ...x, level: 'warning' }))];
  return (
    <div className="ff-pane">
      <div className="ff-pane-title"><span className="ff-kind">{validation.ok ? 'Ready to run' : `${validation.errors.length} to fix`}</span></div>
      {validation.ok && !all.length && <p className="ff-ok"><Icon name="check" size={14} /> Every path can finish, every loop has a limit, every answer is wired.</p>}
      {validation.ok && all.length > 0 && <p className="ff-hint">It can run. The warnings below are worth a look.</p>}
      {!validation.ok && <p className="ff-hint">It is saved as a draft and cannot run until these are fixed. Tap one to go to it.</p>}
      <IssueList issues={all} onPick={onPick} />
    </div>
  );
}
