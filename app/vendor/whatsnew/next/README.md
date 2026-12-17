# Steps waiting for their version

Phases 2 and 3 of the redesign. These are the tour steps for the release that ships them:
phase 2's shell (docs/build/redesign-2.md, Q21: the meters and shell together, the jump
search, your own project icon) and phase 3's chat panel (docs/build/redesign-3.md, section 8:
the chat panel, permission modes and the default, the model menu, agents in the header, what a
chat waits on, pull up for a side question, Send later, chat icons, homepool requests in the
chat). The folder name is not a version, so the tour does not read it. When the version is
set, move `steps.json` and the `.html` files into `app/vendor/whatsnew/<version>/` (bump
`package.json` first) and delete this folder.
