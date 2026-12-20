/**
 * The one icon set, for the server's pages: read out of the rendered main page
 * (ICON_PATHS in its script), drawn as the page's own ic() draws it, and the
 * few icons the set does not have yet. Shared by the chat page, the widget
 * harness (widget-doc.js) and the dev pages (style-page.js, style-layout.js),
 * so none of them reaches into another page's module for it.
 */

/**
 * The one icon set (ICON_PATHS in the main page's script), read out of the
 * rendered main page by the marker android/tools/gen-icons.mjs uses, so the
 * dev pages draw the same icons without any edit to the page's script.
 * @returns {Record<string, string>} name -> the SVG's inner markup
 */
export function iconPathsFromPage(html) {
  const out = {};
  const text = String(html || '');
  const start = text.indexOf('const ICON_PATHS = {');
  if (start < 0) return out;
  const end = text.indexOf('};', start);
  if (end < 0) return out;
  const body = text.slice(start, end);
  // name: '<path …/>', with the name bare or quoted. No path holds a quote of its own kind.
  const re = /(?:^|[\s,{])(?:'([^']+)'|"([^"]+)"|([A-Za-z_][\w-]*))\s*:\s*'([^']*)'/g;
  let m;
  while ((m = re.exec(body))) out[m[1] || m[2] || m[3]] = m[4];
  return out;
}

/** An icon from the set, as the page's own ic() writes it. '' for a name the set does not have. */
export function icon(icons, name, cls = '') {
  const p = icons && icons[name];
  if (!p) return '';
  return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}

// Icons the page's ICON_PATHS does not have yet, used by both dev pages. search, shield,
// chevron-down, key and keyboard are the Android set's own extras (android/tools/icons-extra.json,
// same family and grid); homepool and workers are the drawings on today's tabs. A later phase adds
// them to ICON_PATHS; until then they are drawn from here and nowhere else.
export const EXTRA_ICONS = {
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  'chevron-down': '<polyline points="6 9 12 15 18 9"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M6 12.5h.01"/><path d="M18 12.5h.01"/><path d="M10 12.5h.01"/><path d="M14 12.5h.01"/><path d="M7 16h10"/>',
  homepool: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M9 16a4 4 0 0 1 6 0"/><path d="M11 19h2"/>',
  workers: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 9l2 2-2 2"/><path d="M12 13h4"/>',
};
