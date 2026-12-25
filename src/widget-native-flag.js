/**
 * The one switch for native widgets (docs/build/redesign-6.md, delivery 6b). On since 6b's hook round: the
 * server opens, lints, serves and draws native widgets (a widget.json with a view), answers the upload and
 * file routes, names widgets-native in the handshake, and widget_guide serves GUIDE-native.md after GUIDE.md.
 * Switched off (a test, or a server that must behave as before 6b), it does none of that: a widget.json with a
 * view is refused with NATIVE_OFF_ERROR, and every route and tool answers as it did before 6b
 * (scripts/test-widgets-native-off.mjs holds both ways to scripts/fixtures/widgets-before-6b.json).
 *
 * Re-exported by src/widget-native.js; an ES live binding, so a test that calls setNativeWidgetsForTests
 * is seen at once by every module that imported NATIVE_WIDGETS.
 */
export let NATIVE_WIDGETS = true;

/** Tests only: switch native widgets off (or back on) for this process. */
export function setNativeWidgetsForTests(on) { NATIVE_WIDGETS = !!on; }

/** What widget_open, syncSource and the doc route say about a native widget while the switch is off. */
export const NATIVE_OFF_ERROR = 'Native widgets are not switched on in this server yet';
