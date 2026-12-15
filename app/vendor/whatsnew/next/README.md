# Steps waiting for their version

Phase 2 of the redesign (the shell). These are the tour steps for the release that ships it
(docs/build/redesign-2.md, Q21): the meters and shell together, the jump search, and your own
project icon. The folder name is not a version, so the tour does not read it. When the
version is set, move `steps.json` and the three `.html` files into
`app/vendor/whatsnew/<version>/` (bump `package.json` first) and delete this folder.
