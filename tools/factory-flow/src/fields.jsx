import { useState, useRef } from 'react';
import { typedStands, numberFrom, listFrom } from './typed.js';
import { findMentions } from '../../../src/factory-skills.js';
import { Icon } from './icons.jsx';
import { SelectField, TextField } from './ui.jsx';
import { useHeld, heldOff } from './held.jsx';

export function Field({ label, hint, children, row }) {
  return (
    <div className={'ff-f' + (row ? ' row' : '')}>
      <span className="ds-label">{label}</span>
      {children}
      {hint && <p className="ff-hint">{hint}</p>}
    </div>
  );
}

export function Text({ value, onChange, placeholder, mono }) {
  const held = useHeld();
  return (
    <label className="ds-field ds-field--32">
      <input className={'ds-field__input' + (mono ? ' ds-mono' : '')} value={value || ''} placeholder={placeholder} readOnly={!!held} onChange={e => onChange(e.target.value)} />
    </label>
  );
}

/**
 * A box whose value is cleaned as it is typed (a number held to its range, a
 * list split up): while it is typed in, what was typed stands and the model
 * has the clean value; on leaving, the box shows the clean one. A value that
 * comes from elsewhere (undo, another step) shows at once.
 */
function useTyped(value, { clean, show, onChange }) {
  const [typed, setTyped] = useState(null);
  return {
    value: typedStands(typed, value, clean) ? typed : show(value),
    onChange: (t) => { setTyped(t); onChange(clean(t)); },
    onBlur: () => setTyped(null),
  };
}

/** none: what an emptied box is; least: the smallest number above 0 (0 is "none" there). */
export function Num({ value, onChange, min = 0, max = 100000, none = 0, least = 0, placeholder }) {
  const held = useHeld();
  const box = useTyped(value === 0 || value ? value : '', { clean: (t) => numberFrom(t, { min, max, none, least }), show: (v) => v, onChange });
  return (
    <label className="ds-field ds-field--32">
      <input className="ds-field__input ds-mono" type="number" inputMode="numeric" min={min} max={max} value={box.value} placeholder={placeholder} readOnly={!!held}
        onChange={e => box.onChange(e.target.value)} onBlur={box.onBlur} />
    </label>
  );
}

/** A list in one box: one a line (rows given), else with commas between. slash: names, without their "/". */
export function ListField({ value, onChange, rows = 0, slash = false, mono = false, placeholder }) {
  const held = useHeld();
  const box = useTyped(value || [], { clean: (t) => listFrom(t, rows ? '\n' : ',', slash), show: (v) => v.join(rows ? '\n' : ', '), onChange });
  return rows
    ? <textarea className={'ds-area ds-area--side' + (mono ? ' ds-mono' : '')} rows={rows} value={box.value} placeholder={placeholder} readOnly={!!held} onChange={e => box.onChange(e.target.value)} onBlur={box.onBlur} />
    : <TextField mono={mono} value={box.value} placeholder={placeholder} onChange={box.onChange} onBlur={box.onBlur} />;
}

/** The inspector's select: the design system's menu, never the browser's list (O-2). */
export function Select({ value, onChange, options, label = '' }) {
  return <SelectField value={value} onChange={onChange} options={options} label={label} />;
}

export function Toggle({ checked, onChange, label }) {
  const { disabled, ...off } = heldOff(useHeld(), { className: 'ds-check ff-toggle' });
  return (
    <label {...off}>
      <input className="ds-check__input" type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span className="ds-check__box"><Icon name="check" size={12} /></span>
      <span className="ds-check__t">{label}</span>
    </label>
  );
}

/**
 * A text box where /skill-name can be written: typing "/" offers the skills
 * this machine has, and the skills named are shown underneath, marked when a
 * name is not installed for all projects.
 */
export function SkillText({ value, onChange, skills, rows = 3, placeholder }) {
  const held = useHeld();
  const ref = useRef(null);
  const [menu, setMenu] = useState(null);   // { start, query, items, at }
  const known = new Map((skills || []).map(s => [s.name, s]));
  const mentions = findMentions(value || '');

  function look(el) {
    if (held) return;
    const caret = el.selectionStart;
    const before = el.value.slice(0, caret);
    const m = before.match(/(^|[\s(\[{,;"'`])\/([a-z0-9:-]*)$/);
    if (!m) return setMenu(null);
    const q = m[2];
    const items = (skills || []).filter(s => s.name.startsWith(q)).slice(0, 8);
    if (!items.length) return setMenu(null);
    setMenu({ start: caret - q.length, query: q, items, at: 0 });
  }
  function pick(s) {
    const el = ref.current;
    const v = el.value;
    const caret = el.selectionStart;
    const next = v.slice(0, menu.start) + s.name + ' ' + v.slice(caret);
    onChange(next);
    setMenu(null);
    requestAnimationFrame(() => { el.focus(); const p = menu.start + s.name.length + 1; el.setSelectionRange(p, p); });
  }
  function key(e) {
    if (!menu) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setMenu({ ...menu, at: (menu.at + 1) % menu.items.length }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setMenu({ ...menu, at: (menu.at - 1 + menu.items.length) % menu.items.length }); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(menu.items[menu.at]); }
    else if (e.key === 'Escape') { e.preventDefault(); setMenu(null); }
  }
  return (
    <div className="ff-skilltext">
      <textarea ref={ref} className="ds-area ds-area--side" rows={rows} value={value || ''} placeholder={placeholder} readOnly={!!held}
        onChange={e => { onChange(e.target.value); look(e.target); }} onKeyDown={key}
        onClick={e => look(e.target)} onBlur={() => setTimeout(() => setMenu(null), 150)} />
      {menu && (
        <div className="ds-menu ff-skillmenu" role="listbox" aria-label="Skills">
          {menu.items.map((s, i) => (
            <div key={s.name} role="option" aria-selected={i === menu.at} className={'ds-mi' + (i === menu.at ? ' is-hover' : '')} onMouseDown={e => { e.preventDefault(); pick(s); }}>
              <span className="ds-mi__body"><span className="ds-mi__title ds-mono">/{s.name}</span>{s.description ? <span className="ds-mi__desc">{s.description}</span> : null}</span>
            </div>
          ))}
        </div>
      )}
      {mentions.length > 0 && (
        <div className="ff-skillchips">
          {mentions.map(n => (
            <span key={n} className={'ds-pill ds-pill--edge ff-skillchip' + (known.has(n) ? '' : ' warn')}
              title={known.has(n) ? known.get(n).description : 'Not installed for all projects. It will need to exist in the project you run this in.'}>
              <Icon name={known.has(n) ? 'check' : 'alert-triangle'} size={12} /><span className="ds-mono">/{n}</span>{known.has(n) ? null : <span className="ff-skillwhy">not installed for all projects</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** A list of labelled choices (decision options, Ask me replies). */
export function ChoiceList({ items, onChange, onRemove, onAdd, addLabel, min = 1 }) {
  const held = useHeld();
  return (
    <div className="ff-choices">
      {items.map((it, i) => (
        <div key={it.id} className="ff-choice">
          <label className="ds-field ds-field--32"><input className="ds-field__input" value={it.label} placeholder={'Choice ' + (i + 1)} readOnly={!!held}
            onChange={e => onChange(items.map(x => x.id === it.id ? { ...x, label: e.target.value } : x))} /></label>
          <button type="button" aria-label="Remove" {...heldOff(held, { disabled: items.length <= min, title: 'Remove', className: 'ds-ib' })} onClick={() => onRemove(it.id)}><Icon name="x" size={14} /></button>
        </div>
      ))}
      <button type="button" {...heldOff(held, { className: 'ds-btn ds-btn--ghost ds-btn--sm ff-add' })} onClick={onAdd}><Icon name="plus" size={14} />{addLabel}</button>
    </div>
  );
}

/**
 * Where someone's chat runs: '' = this server, or a worker PC by name (or
 * id). workers: [{ id, name, online }] offered as suggestions, null when the
 * editor was given none (not the owner, or an older server).
 */
export function RunsOnField({ value, onChange, workers, hint, placeholder = 'This server', listId, label = 'Runs on' }) {
  const held = useHeld();
  const known = (workers || []).find(w => value && (w.id === value || w.name.toLowerCase() === String(value).toLowerCase()));
  const note = value && workers && !known ? 'No PC of yours is called that; it runs on this server until one is'
    : known && !known.online ? `${known.name} is offline now; its steps wait for it` : '';
  return (
    <Field label={label} hint={[hint, note].filter(Boolean).join(' ')}>
      <label className="ds-field ds-field--32"><input className="ds-field__input" list={workers ? listId : undefined} value={value || ''} placeholder={placeholder} maxLength={80} readOnly={!!held}
        onChange={e => onChange(e.target.value)} /></label>
      {workers && (
        <datalist id={listId}>
          {workers.map(w => <option key={w.id} value={w.name}>{w.online ? 'online' : 'offline'}</option>)}
        </datalist>
      )}
    </Field>
  );
}

