// Flat line icons from the one set: the page's ICON_PATHS, which
// /vendor/crundi-icons.js puts on window.CRUNDI_ICONS, drawn on the 24 grid at
// the design system's stroke (1.5). A name the set does not have (an older
// page, a test without the page) is drawn from the copies below, the same
// drawings as the approved mockup (mockups/factory-redesign.html).
const P = {
  play: <path d="M7 4.5v15l12-7.5z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  crown: <path d="M4 18h16M5 15 3.5 7l5 3.5L12 5l3.5 5.5 5-3.5L19 15z" />,
  user: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  branch: <><path d="M12 4v5M12 9c0 4-6 3-6 8M12 9c0 4 6 3 6 8" /><circle cx="12" cy="4" r="1.5" /><circle cx="6" cy="19" r="1.5" /><circle cx="18" cy="19" r="1.5" /></>,
  decide: <path d="m12 3 9 9-9 9-9-9z" />,
  join: <path d="M6 4c0 5 6 4 6 9v7M18 4c0 5-6 4-6 9" />,
  ask: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01" /></>,
  wait: <path d="M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9" />,
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  flask: <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 15h9" />,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-4" /></>,
  redo: <><path d="m15 14 5-5-5-5" /><path d="M20 9H9a5 5 0 0 0 0 10h4" /></>,
  layout: <><rect x="9" y="2" width="6" height="5" rx="1" /><rect x="2" y="17" width="6" height="5" rx="1" /><rect x="16" y="17" width="6" height="5" rx="1" /><path d="M12 7v5M5 17v-2a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v2" /></>,
  fit: <><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><rect x="9" y="9" width="6" height="6" rx="1" /></>,
  max: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  min: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
  'zoom-in': <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4M8 11h6M11 8v6" /></>,
  'zoom-out': <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4M8 11h6" /></>,
  check: <path d="m5 12 4.5 4.5L19 7" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  'chevron-up': <path d="m6 15 6-6 6 6" />,
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  alert: <><path d="M12 4 2.5 20h19z" /><path d="M12 10v4M12 17h.01" /></>,
  'alert-triangle': <><path d="M12 4 2.5 20h19z" /><path d="M12 10v4M12 17h.01" /></>,
  'alert-circle': <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5M12 16h.01" /></>,
  'help-circle': <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01" /></>,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  note: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M15 8l2 2" /></>,
  loop: <><path d="M17 2l4 4-4 4" /><path d="M3 11V9a4 4 0 0 1 4-4h14" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v2a4 4 0 0 1-4 4H3" /></>,
  shield: <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" />,
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  'chevron-left': <path d="m15 6-6 6 6 6" />,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c.7-3.4 3-5 6-5s5.3 1.6 6 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c1.6.6 2.7 2.2 3 5" /></>,
  'message-square': <path d="M4 5h16v11H9l-5 4z" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  factory: <path d="M3 20V10l6 3V9l6 3V5h6v15zM7 16h2M12 16h2M17 16h2" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  terminal: <path d="m5 7 5 5-5 5M12 18h7" />,
  pencil: <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
};

// The bundle's names that the set calls otherwise.
const ALIAS = { alert: 'alert-triangle' };

function fromSet(name) {
  const set = typeof window !== 'undefined' ? window.CRUNDI_ICONS : null;
  const key = ALIAS[name] || name;
  return set && Object.prototype.hasOwnProperty.call(set, key) && typeof set[key] === 'string' ? set[key] : '';
}

export function Icon({ name, size = 16, className = '' }) {
  const shared = fromSet(name);
  const common = { className: 'ic ff-ic ' + className, width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' };
  // The set is the page's own constant (its markup is the page's), so it is drawn as it is.
  if (shared) return <svg {...common} dangerouslySetInnerHTML={{ __html: shared }} />;
  return <svg {...common}>{P[name] || null}</svg>;
}

