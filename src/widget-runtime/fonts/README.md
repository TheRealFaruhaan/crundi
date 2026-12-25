# The widget frame's fonts

`Geist-Latin.woff2` and `GeistMono-Latin.woff2` are cut from `app/vendor/fonts/` (Geist v1.10.0, SIL Open Font License 1.1, `app/vendor/fonts/Geist-OFL.txt`): Latin only, and the weight axis narrowed to 400 to 500, the two weights the design system uses. A complex widget's frame may load fonts only as `data:` (its CSP), so `src/widget-doc.js` inlines these two into every frame document, read once and cached. Anything outside Latin falls back to the system's fonts.

Built by `scripts/build-widget-fonts.py` (the commands are at its top). Rebuild both when the files in `app/vendor/fonts/` change.
