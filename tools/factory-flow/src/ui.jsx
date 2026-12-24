// The design system's components (src/design-system/ds.css, docs/design-system.md)
// as React pieces for the flow: the same classes CrundiDS draws on the page, so
// the editor, the run view and the run detail look like every other screen.
// Nothing here keeps a timer; a menu or a sheet is drawn only while open.
import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';
import { useHeld, heldOff } from './held.jsx';

export const cx = (...a) => a.filter(Boolean).join(' ');

/** A button: v '' (default), 'primary' or 'ghost'; sm; danger (ghost danger is the boxless Stop and Deny); live: it only opens something (held.jsx). */
export function Btn({ v = '', sm = false, danger = false, icon = '', children, className = '', type = 'button', disabled = false, title, live = false, ...rest }) {
  const cls = cx('ds-btn', v === 'primary' && 'ds-btn--primary', v === 'ghost' && 'ds-btn--ghost', danger && 'ds-btn--danger', sm && 'ds-btn--sm', className);
  return (
    <button type={type} {...rest} {...heldOff(useHeld(live), { disabled, title, className: cls })}>
      {icon ? <Icon name={icon} size={14} /> : null}{icon && children ? <span className="ff-btn__t">{children}</span> : children}
    </button>
  );
}

/** An icon button, its label as its title and name; row: the 24 one that sits in a row or a frame. */
export function IB({ icon, label, row = false, className = '', disabled = false, live = false, ...rest }) {
  return (
    <button type="button" aria-label={label} {...rest} {...heldOff(useHeld(live), { disabled, title: label, className: cx('ds-ib', row && 'ds-ib--row', className) })}>
      <Icon name={icon} size={row ? 13 : 14} />
    </button>
  );
}

/** A segmented control: items [{ id, label, icon?, n? }]; full shares the width. */
export function Seg({ items, value, onChange, full = false, label = '', className = '' }) {
  const held = useHeld();
  const keys = (e, i) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = items[(i + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length];
    onChange(next.id);
    const host = e.currentTarget.parentElement;
    requestAnimationFrame(() => { const b = host && host.querySelector('[aria-checked="true"]'); if (b) b.focus(); });
  };
  return (
    <div className={cx('ds-seg', full && 'ds-seg--full', className)} role="radiogroup" aria-label={label}>
      {items.map((it, i) => (
        <button key={it.id} type="button" role="radio" aria-checked={value === it.id} tabIndex={value === it.id ? 0 : -1}
          {...heldOff(held, { disabled: !!it.disabled, title: it.title || '', className: cx('ds-seg__item', !it.label && it.icon && 'ds-seg__item--icon') })}
          onClick={() => { if (value !== it.id) onChange(it.id); }} onKeyDown={(e) => keys(e, i)}>
          {it.icon ? <Icon name={it.icon} size={13} className="ds-seg__ic" /> : null}{it.label}
          {it.n != null ? <span className="ds-seg__n">{it.n}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** A section head: a title, a mono count, a right slot; it folds when onToggle is given. */
export function Sect({ title, n = null, open = true, onToggle = null, right = null, className = '' }) {
  const inner = (
    <>
      {onToggle ? <Icon name="chevron-down" size={12} className="ds-sect__chev" /> : null}
      <span className="ds-sect__t">{title}</span>
      {n != null ? <span className="ds-sect__n">{n}</span> : null}
    </>
  );
  return (
    <div className={cx('ds-sect', className)}>
      {onToggle ? <button type="button" className="ds-sect__tg" aria-expanded={open} onClick={onToggle}>{inner}</button> : <span className="ds-sect__tg">{inner}</span>}
      {right ? <span className="ds-sect__r">{right}</span> : null}
    </div>
  );
}

/** A labelled field: the label 12 --t2 over it, an optional hint line 12 --t3 under it. */
export function Field({ label, hint = '', children, className = '', id }) {
  return (
    <div className={cx('ff-f', className)}>
      {label ? <label className="ds-label" htmlFor={id}>{label}</label> : null}
      {children}
      {hint ? <p className="ff-hint">{hint}</p> : null}
    </div>
  );
}

export function TextField({ value, onChange, placeholder = '', mono = false, size = 32, note = '', id, className = '', readOnly = false, ...rest }) {
  const held = useHeld();
  return (
    <label className={cx('ds-field', size === 28 ? 'ds-field--28' : 'ds-field--32', className)}>
      <input id={id} className={cx('ds-field__input', mono && 'ds-mono')} value={value ?? ''} placeholder={placeholder} readOnly={readOnly || !!held} onChange={e => onChange(e.target.value)} {...rest} />
      {note ? <span className="ds-field__note">{note}</span> : null}
    </label>
  );
}

/**
 * A select field whose list is the design system's menu (O-2, never the browser's own list): the field's
 * width, a tick on the chosen one, arrow keys, Enter, Esc, typing the first letters, focus back on the field,
 * a scrolling list when long, and the sheet on the phone. options: [{ value, label, desc?, disabled? }];
 * onChange gets the value as a string, as a select's did.
 */
export function SelectField({ value, onChange, options, size = 32, id, label = '', className = '', disabled = false, placeholder = '' }) {
  const [anchor, setAnchor] = useState(null);
  const [typed, setTyped] = useState('');
  const cur = options.find(o => String(o.value) === String(value ?? ''));
  const close = useCallback(() => setAnchor(null), []);
  return (
    <>
      <MenuField id={id} value={cur ? cur.label : placeholder} size={size} label={label} disabled={disabled} open={!!anchor} className={className}
        onOpen={(el, key) => { setTyped(key && key.length === 1 ? key : ''); setAnchor(a => (a ? null : el)); }} />
      {anchor && (
        <Menu anchor={anchor} fit label={label || 'Choose'} onClose={close} typed={typed}
          items={options.map(o => ({ id: 'v:' + o.value, title: o.label, desc: o.desc || '', disabled: !!o.disabled, checked: String(o.value) === String(value ?? '') }))}
          onPick={(it) => { const el = anchor; setAnchor(null); onChange(it.id.slice(2)); if (el && el.focus) el.focus(); }} />
      )}
    </>
  );
}

/** A select field that opens a menu (the model, Auto-compact, Finish goes to): a button with its value. */
// keys false: a field that only jumps (Reports to, F251): Enter, Space or a press, never Down, Up or a letter.
export function MenuField({ value, icon = '', mono = false, size = 32, onOpen, open = false, label = '', disabled = false, className = '', id, keys = true }) {
  const off = heldOff(useHeld(!keys), { disabled, className: cx('ds-field', size === 28 ? 'ds-field--28' : 'ds-field--32', 'ds-field--select', className) });
  return (
    <button id={id} type="button" {...off} aria-haspopup={keys ? 'menu' : undefined} aria-expanded={keys ? open : undefined}
      aria-label={label ? (typeof value === 'string' || typeof value === 'number' ? label + ': ' + value : label) : undefined}
      onClick={(e) => onOpen(e.currentTarget)}
      onKeyDown={(e) => {
        // Closed, Down, Up or a letter opens it (design-system.md, Select; F241); a letter then goes to the first item it starts.
        if (!keys || open || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.key.length === 1 && /\S/.test(e.key))) { e.preventDefault(); onOpen(e.currentTarget, e.key); }
      }}>
      {icon ? <Icon name={icon} size={14} /> : null}
      <span className={cx('ds-field__v', mono && 'ds-mono')}>{value}</span>
      <Icon name="chevron-down" size={12} className="ds-field__chev" />
    </button>
  );
}

export function Check({ checked, onChange, label, disabled = false, className = '' }) {
  const { disabled: isOff, ...off } = heldOff(useHeld(), { disabled, className: cx('ds-check', className) });
  return (
    <label {...off}>
      <input className="ds-check__input" type="checkbox" checked={!!checked} disabled={isOff} onChange={e => onChange(e.target.checked)} />
      <span className="ds-check__box"><Icon name="check" size={12} /></span>
      <span className="ds-check__t">{label}</span>
    </label>
  );
}

/** A still pill with an edge: kind 'edge' (default), 'branch', 'off' (dashed, not given) or 'dash' (a factory's departments). */
export function Pill({ icon = '', kind = '', children, onClick = null, title = '', pressed, className = '' }) {
  const held = useHeld();
  const cls = cx('ds-pill', 'ds-pill--edge', kind === 'branch' && 'ds-pill--branch', kind === 'off' && 'ds-pill--off', kind === 'dash' && 'ds-pill--dash', onClick && 'ff-pill-btn', className);
  const body = <>{icon ? <Icon name={icon} size={12} /> : null}{children}</>;
  if (onClick) return <button type="button" {...heldOff(held, { title, className: cls })} aria-pressed={pressed} onClick={onClick}>{body}</button>;
  return <span className={cls} title={title}>{body}</span>;
}

export function Stat({ k, v, of = '', lg = false, bare = false, stack = false }) {
  return (
    <div className={cx('ds-stat', lg && 'ds-stat--lg', bare && 'ds-stat--bare', stack && 'ds-stat--stack')}>
      <span className="ds-stat__k">{k}</span>
      <span className="ds-stat__v">{v}{of ? <span className="ds-stat__of">{of}</span> : null}</span>
    </div>
  );
}

/** A meter line: pct 0..100, an optional mark (where it pauses), a tone only when the value is a status. */
export function MLine({ pct, mark = null, tone = '' }) {
  const w = Math.max(0, Math.min(100, pct || 0));
  return (
    <span className={cx('ds-mline', tone && 'ds-mline--' + tone)} role="img" aria-label={Math.round(w) + '%'}>
      <span className="ds-mline__fill" style={{ width: w + '%' }} />
      {mark != null ? <span className="ds-mline__mark" style={{ left: Math.max(0, Math.min(100, mark)) + '%' }} /> : null}
    </span>
  );
}

/** A loop of n rounds: done ones --t2, the current --t1. */
export function MSeg({ n, done, cur = -1, tone = '' }) {
  return (
    <span className={cx('ds-mline', 'ds-mline--seg', tone && 'ds-mline--' + tone)} role="img" aria-label={done + ' of ' + n}>
      {Array.from({ length: Math.max(1, n) }, (_, i) => <span key={i} className={cx('ds-mline__s', i < done && 'is-on', i === cur && 'is-cur')} />)}
    </span>
  );
}

/** One line that says something went wrong, or needs the person: tone 'bad' (default) or 'warn'; an action at its end. */
export function Alert({ tone = 'bad', icon = '', children, action = null, onClose = null, className = '' }) {
  return (
    <div className={cx('ds-alert', 'ff-alert', tone && 'ff-alert--' + tone, className)} role={tone === 'bad' ? 'alert' : 'status'}>
      <Icon name={icon || (tone === 'warn' ? 'alert-triangle' : tone === 'info' ? 'help-circle' : 'alert-circle')} size={14} className="ds-alert__ic" />
      <span className="ds-alert__t">{children}</span>
      {action ? <span className="ds-alert__act">{action}</span> : null}
      {onClose ? <IB live icon="x" label="Dismiss" onClick={onClose} className="ds-alert__x" /> : null}
    </div>
  );
}

/** The breadcrumb: earlier steps are buttons; the last is the screen's own (an id in mono). */
/** The breadcrumb; an item with keep ("Factories", the run's short id) is never cut, the others give way (F200). */
export function Crumbs({ icon = 'factory', items }) {
  return (
    <nav className="ds-crumbs" aria-label="Where you are">
      {icon ? <span className="ds-crumbs__ic"><Icon name={icon} size={15} /></span> : null}
      {items.map((it, i) => {
        const last = i === items.length - 1;
        const text = it.mono ? <span className="ds-mono">{it.text}</span> : it.text;
        return (
          <span key={i} className="ff-crumb">
            {i > 0 ? <span className="ds-crumbs__sep" aria-hidden="true">/</span> : null}
            {last || !it.onClick ? <span className={cx(last ? 'ds-crumbs__cur' : 'ds-crumbs__c', it.keep && 'ff-crumb-keep')} aria-current={last ? 'page' : undefined}>{text}</span>
              : <button type="button" className={cx('ds-crumbs__c', it.keep && 'ff-crumb-keep')} onClick={it.onClick}>{text}</button>}
          </span>
        );
      })}
    </nav>
  );
}

/** "2 errors, 1 warning": hidden when both are 0. */
export function IssuesPill({ errors, warnings, onClick, pressed = false }) {
  if (!errors && !warnings) return null;
  return (
    <button type="button" className="ds-issues" aria-pressed={pressed} onClick={onClick} title="The problems the factory has (checked by the server each time it saves)">
      {errors ? <span className="ds-issues__bad"><Icon name="alert-circle" size={13} /><span className="ds-mono">{errors}</span> <span className="ff-issues__w">{errors === 1 ? 'error' : 'errors'}</span></span> : null}
      {warnings ? <span className="ds-issues__warn"><Icon name="alert-triangle" size={13} /><span className="ds-mono">{warnings}</span> <span className="ff-issues__w">{warnings === 1 ? 'warning' : 'warnings'}</span></span> : null}
    </button>
  );
}

/** A two-line list row. */
export function LRow({ lead = null, name, id = '', sub = '', subTone = '', right = null, sel = false, quiet = false, off = false, onClick = null, title = '' }) {
  const body = (
    <>
      <span className="ds-lrow__lead">{lead}</span>
      <span className="ds-lrow__name">{name}{id ? <span className="ds-lrow__id">{id}</span> : null}</span>
      {sub ? <span className={cx('ds-lrow__sub', subTone && 'ds-lrow__sub--' + subTone)}>{sub}</span> : null}
      {right ? <span className="ds-lrow__rt">{right}</span> : null}
    </>
  );
  const cls = cx('ds-lrow', sel && 'ds-lrow--sel', quiet && 'ds-lrow--quiet', off && 'ds-lrow--off');
  return onClick ? <button type="button" className={cls} title={title} onClick={onClick}>{body}</button> : <div className={cls} title={title}>{body}</div>;
}

export function usePhone(q = '(max-width: 640px)') {
  const [phone, setPhone] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined;
    const m = matchMedia(q);
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return phone;
}

/**
 * A menu (a sheet on the phone), drawn only while open, over the page: anchor
 * is the element it opens from. items: [{ id, title, desc?, icon?, value?,
 * checked?, danger?, disabled?, sep? }]; onPick(item). Escape, a tap outside
 * or a pick closes it.
 */
// An item's words for type-ahead: its title.
const itemWords = (el) => (el.querySelector('.ds-mi__title, .ds-sheet__t > span') || el).textContent.trim().toLowerCase();

export function Menu({ anchor, title = '', desc = '', items, onPick, onClose, note = '', label = '', fit = false, typed: firstKey = '' }) {
  const ref = useRef(null);
  const phone = usePhone();
  const [at, setAt] = useState(null);
  useLayoutEffect(() => {
    if (phone || !anchor || !ref.current) return;
    const r = anchor.getBoundingClientRect(), m = ref.current.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    // fit (a select's list): at the field's width, under it (over it when there is more room there), scrolling when long.
    if (fit) {
      const below = vh - r.bottom - 12, above = r.top - 12;
      const up = m.height > below && above > below;
      const maxHeight = Math.max(120, Math.min(360, up ? above : below));
      const h = Math.min(m.height, maxHeight);
      setAt({ left: Math.min(Math.max(8, r.left), vw - r.width - 8), top: up ? r.top - h - 4 : r.bottom + 4, width: r.width, maxHeight });
      return;
    }
    let left = Math.min(Math.max(8, r.right - m.width), vw - m.width - 8);
    if (r.left + m.width <= vw - 8 && r.left >= 8 && r.right - m.width < 8) left = r.left;
    let top = r.bottom + 4;
    if (top + m.height > vh - 8) top = Math.max(8, r.top - m.height - 4);
    setAt({ left, top });
  }, [anchor, phone, items.length, fit]);
  useEffect(() => {
    // Esc closes and focus goes back to the field; so does Tab from the desktop's list (F228). In the phone's sheet
    // Tab (Shift+Tab back) moves among its rows and stays inside the sheet, as the design system's sheets do (F253).
    const onKey = (e) => {
      if (e.key === 'Tab' && phone) {
        e.preventDefault();
        const list = ref.current ? [...ref.current.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')] : [];
        if (!list.length) return;
        const i = list.indexOf(document.activeElement);
        const next = i < 0 ? list[0] : list[(i + (e.shiftKey ? list.length - 1 : 1)) % list.length];
        next.focus();
        if (next.scrollIntoView) next.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); if (anchor && anchor.focus) anchor.focus(); }
    };
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target) && !(anchor && anchor.contains(e.target))) onClose(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); };
  }, [onClose, anchor, phone]);
  // Focus starts on the chosen item (a select's), else the first, scrolled into the list's view.
  // Opened by a letter (F241): the first item that letter starts, after the chosen one.
  useEffect(() => {
    if (!ref.current) return;
    const chosen = ref.current.querySelector('[aria-checked="true"]:not([aria-disabled="true"])');
    let el = chosen || ref.current.querySelector('[role^="menuitem"]:not([aria-disabled="true"])');
    if (firstKey) {
      const list = [...ref.current.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')], from = list.indexOf(chosen) + 1;
      const hit = [...list.slice(from), ...list.slice(0, from)].find(x => itemWords(x).startsWith(firstKey.toLowerCase()));
      if (hit) el = hit;
    }
    if (el) { el.focus({ preventScroll: true }); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
  }, [at != null]);
  // Typing the first letters goes to the next item they start (a select's type-ahead); the letters are kept for 700 ms.
  const typed = useRef({ s: firstKey ? firstKey.toLowerCase() : '', at: firstKey ? Date.now() : 0 });
  const move = (e) => {
    const list = [...ref.current.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')];
    const i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length];
      if (next) next.focus();
      return;
    }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const x = e.key === 'Home' ? list[0] : list[list.length - 1]; if (x) x.focus(); return; }
    if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now(), t = typed.current;
      t.s = (now - t.at < 700 ? t.s : '') + e.key.toLowerCase(); t.at = now;
      const from = t.s.length === 1 ? i + 1 : i;
      const hit = [...list.slice(Math.max(0, from)), ...list.slice(0, Math.max(0, from))].find(el => itemWords(el).startsWith(t.s));
      if (hit) { e.preventDefault(); hit.focus(); }
    }
  };
  const rows = items.map((it, i) => it.sep ? <div key={'s' + i} className={phone ? 'ds-sheet__sep' : 'ds-menu__sep'} role="separator" /> : phone ? (
    <button key={it.id} type="button" role={it.checked != null ? 'menuitemradio' : 'menuitem'} aria-checked={it.checked != null ? !!it.checked : undefined}
      aria-disabled={it.disabled ? 'true' : undefined} className={cx('ds-sheet__row', it.desc && 'ds-sheet__row--2', it.danger && 'ds-sheet__row--danger', it.disabled && 'is-unavailable')}
      onClick={() => { if (!it.disabled) onPick(it); }}>
      {it.icon ? <Icon name={it.icon} size={18} /> : null}
      <span className="ds-sheet__t"><span>{it.title}</span>{it.desc ? <span className="ds-sheet__sub">{it.desc}</span> : null}</span>
      {it.checked ? <span className="ds-sheet__value"><Icon name="check" size={14} /></span> : it.value ? <span className="ds-sheet__value">{it.value}</span> : null}
    </button>
  ) : (
    <button key={it.id} type="button" role={it.checked != null ? 'menuitemradio' : 'menuitem'} aria-checked={it.checked != null ? !!it.checked : undefined}
      aria-disabled={it.disabled ? 'true' : undefined} className={cx('ds-mi', it.danger && 'ds-mi--danger')} onClick={() => { if (!it.disabled) onPick(it); }}>
      {it.checked != null ? <Icon name="check" size={16} className="ds-mi__tick" /> : it.icon ? <Icon name={it.icon} size={16} /> : null}
      <span className="ds-mi__body"><span className="ds-mi__title">{it.title}</span>{it.desc ? <span className="ds-mi__desc">{it.desc}</span> : null}</span>
      {it.value ? <span className="ds-mi__value">{it.value}</span> : null}
    </button>
  ));
  const body = phone ? (
    <div className="ds ff-portal">
      <div className="ds-scrim" onClick={onClose} />
      {/* The grab bar, the title and the closing line stay; only the list scrolls (F235). */}
      <div ref={ref} className="ds-sheet ff-msheet" role="menu" aria-label={label || title} onKeyDown={move}>
        <div className="ds-sheet__grab" />
        {title || fit ? <div className="ds-sheet__title">{title || label}</div> : null}
        {desc ? <div className="ds-sheet__info">{desc}</div> : null}
        <div className="ff-msheet__list">{rows}</div>
        {note ? <div className="ds-sheet__note">{note}</div> : null}
      </div>
    </div>
  ) : (
    <div className="ds ff-portal">
      <div ref={ref} className="ds-menu" role="menu" aria-label={label || title} onKeyDown={move}
        style={at ? { left: at.left, top: at.top, ...(at.width ? { width: at.width, minWidth: at.width, maxHeight: at.maxHeight } : {}) } : { left: -9999, top: 0 }}>
        {title ? <div className="ds-menu__title">{title}</div> : null}
        {desc ? <div className="ds-menu__desc">{desc}</div> : null}
        {rows}
        {note ? <div className="ds-menu__note">{note}</div> : null}
      </div>
    </div>
  );
  return createPortal(body, document.body);
}

/** Open a menu from a button: [menu element or null, open(anchor, spec), close]. spec.typed: the letter that opened it (F252). */
export function useMenu() {
  const [m, setM] = useState(null);
  const close = useCallback(() => setM(null), []);
  const open = useCallback((anchor, spec) => setM({ anchor, ...spec }), []);
  const el = m ? <Menu anchor={m.anchor} title={m.title} desc={m.desc} note={m.note} label={m.label} items={m.items} typed={m.typed || ''} onClose={close} onPick={(it) => {
    close();
    // Back to the field it opened from, as a select does; what the pick opens (a dialog, a panel) takes the focus after (F251).
    if (m.anchor && m.anchor.focus) m.anchor.focus({ preventScroll: true });
    m.onPick(it);
  }} /> : null;
  return [el, open, close, !!m];
}

/**
 * The tree (ds-tree): rows [{ id, parent, level, kind, icon, name, k, sub,
 * subTone, state, open }] as 1.5.3 has them. Folding is kept by the caller
 * (fold: Set of folded ids). Left and Right fold, Up and Down move.
 */
export function Tree({ rows, fold, onFold, onPick = null, label = 'Tree', rt = null, inFrame = null }) {
  const kids = new Map();
  for (const r of rows) { const p = r.parent || ''; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(r); }
  const shown = [];
  const walk = (p) => { for (const r of kids.get(p) || []) { shown.push(r); if (!fold.has(r.id)) walk(r.id); } };
  const ids = new Set(rows.map(r => r.id));
  for (const r of rows) if (!r.parent || !ids.has(r.parent)) { shown.push(r); if (!fold.has(r.id)) walk(r.id); }
  const [focus, setFocus] = useState(shown[0] ? shown[0].id : '');
  const ref = useRef(null);
  const go = (id) => { setFocus(id); requestAnimationFrame(() => { const el = ref.current && ref.current.querySelector('[data-id="' + CSS.escape(id) + '"]'); if (el) el.focus(); }); };
  const key = (e, r, i) => {
    const has = kids.has(r.id);
    if (e.key === 'ArrowDown' && shown[i + 1]) { e.preventDefault(); go(shown[i + 1].id); }
    else if (e.key === 'ArrowUp' && shown[i - 1]) { e.preventDefault(); go(shown[i - 1].id); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (has && !fold.has(r.id)) onFold(r.id, true); else if (r.parent && ids.has(r.parent)) go(r.parent); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (has && fold.has(r.id)) onFold(r.id, false); else if (has) { const k = kids.get(r.id); if (k && k[0]) go(k[0].id); } }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (onPick) onPick(r); else if (has) onFold(r.id, !fold.has(r.id)); }
  };
  return (
    <div ref={ref} className="ds-tree" role="tree" aria-label={label}>
      {shown.map((r, i) => {
        const has = kids.has(r.id);
        const st = r.state || {};
        const lvl = Math.min(4, Math.max(0, r.level || 0));
        return (
          <div key={r.id} data-id={r.id} role="treeitem" aria-level={lvl + 1} aria-expanded={has ? !fold.has(r.id) : undefined} tabIndex={focus === r.id ? 0 : -1}
            className={cx('ds-tn', lvl && 'ds-tn--l' + lvl, r.kind === 'director' && 'ds-tn--dir', r.kind === 'manager' && 'ds-tn--mgr', r.kind === 'department' && 'ds-tn--dept', inFrame && inFrame(r) && 'ds-tn--dframe', (st.dot === 'idle' || r.idle) && 'ds-tn--idle', onPick && 'ds-tn--click')}
            onClick={(e) => { setFocus(r.id); if (has && (!onPick || e.target.closest('.ds-tn__tg'))) { onFold(r.id, !fold.has(r.id)); return; } if (onPick) onPick(r); }} onKeyDown={(e) => key(e, r, i)}>
            <span className="ds-tn__tg">{has ? <Icon name="chevron-down" size={16} /> : null}</span>
            <span className="ds-tn__nm">{r.icon ? <Icon name={r.icon} size={14} /> : null}<span className="ds-tn__label">{r.name}</span>{r.k ? <span className="ds-tn__k">{r.k}</span> : null}</span>
            {r.sub ? <span className={cx('ds-tn__sub', r.subTone && 'ds-tn__sub--' + r.subTone)}>{r.sub}</span> : null}
            <span className="ds-tn__rt">{rt ? rt(r) : null}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The panel's head (ds-ph without its frame): icon, name, role word, then its tools. */
export function PanelHead({ icon, name, role = '', roleTone = 'accent', onCopy = null, onDelete = null, deleteLabel = 'Delete', onClose = null, onBack = null }) {
  return (
    <div className="ds-ph ff-ph">
      {onBack ? <IB live icon="chevron-left" label="Back" onClick={onBack} /> : null}
      <span className={cx('ds-ph__ic', 'ff-ph__ic--' + roleTone)}><Icon name={icon} size={15} /></span>
      <span className="ds-ph__title ff-ph__title">{name}</span>
      {/* The role word, unless the name already says it ("Director", not "Director Director", F30). */}
      {role && String(role).trim().toLowerCase() !== String(typeof name === 'string' ? name : '').trim().toLowerCase() ? <span className={cx('ff-ph__role', 'ff-ph__role--' + roleTone)}>{role}</span> : null}
      <span className="ds-ph__sp" />
      <span className="ds-ph__tools">
        {onCopy ? <IB live icon="copy" label="Copy as JSON" onClick={onCopy} /> : null}
        {onDelete ? <IB icon="trash" label={deleteLabel} onClick={onDelete} className="ff-ib--danger" /> : null}
        {onClose ? <IB live icon="x" label="Close" onClick={onClose} /> : null}
      </span>
    </div>
  );
}

export function copyJson(obj, flash) {
  const text = JSON.stringify(obj, null, 2);
  const done = () => flash && flash('Copied as JSON');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, () => flash && flash('Could not copy: the browser refused')); return; }
  } catch { /* fall through */ }
  flash && flash('Could not copy: the browser refused');
}


/** Option tiles (ds-opts, ds-opt): two choices side by side, as the run's permission modes (3.5). items: [{ id, title, desc }]. */
export function OptTiles({ label, value, items, onChange, disabled = false }) {
  return (
    <div className="ds-opts" role="radiogroup" aria-label={label}>
      {items.map(it => (
        <button key={it.id} type="button" role="radio" aria-checked={value === it.id} className="ds-opt" disabled={disabled} onClick={() => { if (value !== it.id) onChange(it.id); }}>
          <span className="ds-opt__t">{it.title}</span>{it.desc ? <span className="ds-opt__d">{it.desc}</span> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * Asks once in the design system's shared dialog (F201), never the browser's own:
 * the page's (CrundiFactories.kit.confirm / .prompt, the one the bench and the tab use)
 * when it is loaded, else the same markup drawn here. o: { title, body, yes, danger, icon,
 * input: true for one line of text (placeholder, value, max) }. Resolves true / the text,
 * or false / null when Cancel, Esc or the scrim closes it. ok: true is a notice with OK alone.
 */
export function ask(o) {
  const kit = typeof window !== 'undefined' && window.CrundiFactories && window.CrundiFactories.kit;
  if (kit && !o.ok && (o.input ? kit.prompt : kit.confirm)) return o.input ? kit.prompt({ ...o, max: o.max || 2000 }) : kit.confirm(o);
  return new Promise((resolve) => {
    const D = window.CrundiDS || null;
    const el = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); if (parent) parent.appendChild(e); return e; };
    const d = el('div', 'ds ds-sheet shl-sheet shl-sheet--dialog fac-dlg fac-ask ff-ask');
    d.hidden = true; d.setAttribute('role', o.input ? 'dialog' : 'alertdialog'); d.setAttribute('aria-modal', 'true');
    const t = el('div', 'ds-sheet__title fac-dlg__t', el('div', 'fac-dlg__head', d), o.title);
    t.id = 'ff-ask-' + Math.random().toString(36).slice(2, 8); d.setAttribute('aria-labelledby', t.id);
    const body = el('div', 'fac-dlg__body', d), foot = el('div', 'fac-dlg__foot', d);
    if (o.body) el('p', 'ds-t-desc fac-ask__body', body, o.body);
    let input = null;
    if (o.input) { input = el('input', 'ds-input', body); input.value = o.value || ''; input.placeholder = o.placeholder || ''; input.maxLength = o.max || 2000; input.setAttribute('aria-label', o.title); }
    let answer = o.input ? null : false, done = false;
    const finish = () => { if (done) return; done = true; mo.disconnect(); resolve(answer); setTimeout(() => d.remove(), 400); };
    const close = () => { if (D && D.closeSheet && !d.hidden) D.closeSheet(); else { d.hidden = true; } };
    const mo = new MutationObserver(() => { if (d.hidden) finish(); });
    mo.observe(d, { attributes: true, attributeFilter: ['hidden'] });
    if (!o.ok) { const no = el('button', 'ds-btn', foot, o.no || 'Cancel'); no.type = 'button'; no.addEventListener('click', close); }
    const yes = el('button', 'ds-btn ' + (o.danger ? 'ds-btn--danger' : 'ds-btn--primary'), foot, o.yes || 'OK'); yes.type = 'button';
    const go = () => { answer = o.input ? input.value : true; close(); };
    yes.addEventListener('click', go);
    if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    document.body.appendChild(d);
    if (D && D.openSheet) D.openSheet(d); else d.hidden = false;
    if (input) setTimeout(() => input.focus(), 30);
  });
}
