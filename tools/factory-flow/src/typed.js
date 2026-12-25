// What a cleaned box holds while it is typed in (fields.jsx useTyped; plain JS,
// so scripts/test-factory-flow-convert.mjs runs it as it is). The rules are the
// PC client's (native-v2 factories/edit.rs number() and items()).

/** A number box's text as its value: emptied, `none`; else a whole number inside min to max, and at least `least` when above 0. */
export function numberFrom(text, { min = 0, max = 100000, none = 0, least = 0 } = {}) {
  if (String(text).trim() === '') return none;
  const n = Math.max(min, Math.min(max, Math.round(+text || 0)));
  return n > 0 ? Math.max(least, n) : n;
}

/** A list box's text as its items. */
export function listFrom(text, sep, slash = false) {
  return String(text).split(sep).map((x) => (slash ? x.trim().replace(/^\//, '') : x.trim())).filter(Boolean);
}

/** Whether what was typed still stands: the value is what the typing made it (nothing else changed it since). */
export function typedStands(typed, value, clean) {
  if (typed === null) return false;
  const v = clean(typed);
  return Array.isArray(v) ? JSON.stringify(v) === JSON.stringify(value) : v === (value || 0);
}
