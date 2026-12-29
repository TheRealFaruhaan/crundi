# Part I: the What's new tour of 1.21.11, walked through (card `ea0ef800bcaf3413`)

29 Dec, at `2d5f33f4`, Reviewer. A dev Crundi on the PC (`--dev`, `CRUNDI_DEV=1`, its own `DATA_DIR`, `PROJECTS_DIR`
and `DOTENV_PATH`, 127.0.0.1:4780, homepool 7586/7587, a throwaway password login), production channel, a fresh
data folder: the tour opens by itself with the 1.21.11 edition, 41 steps and the recap. Walked in headless Chrome 159
by `tour/walk.mjs` (real mouse, keys and touch through the DevTools protocol), at **1440x900** and at **390x844**
(phone: mobile viewport, touch, scale 2).

Pictures:

(These pictures are now the final walk's, below: 42 steps and the recap.)

- `desktop.jpg`, `phone.jpg`: every step's whole screen, the animation seeked to 60% of its run.
- `art-1.jpg`, `art-2.jpg`, `art-3.jpg`: each step's art at 10%, 35%, 60% and its last frame (the frames are seeked,
  so a run again gives the same pictures).
- Run again: `node docs/build/next-2-review/tour/walk.mjs --size desktop|phone --url <dev> --key <API_KEY>
  --out <folder> --state <DATA_DIR>/whatsnew.json --cdp <port> [--next none]`, then `python3 -I docs/build/next-2-review/tour/sheets.py
  <folder> docs/build/next-2-review`. The walk resets the server's What's new record to a new install's first.

## What was done, and what held

| | Desktop 1440x900 | Phone 390x844 |
| --- | --- | --- |
| Opens by itself on a new install | yes, 1.6 s after load, focus on Next | yes |
| Forward through all 41 + recap | Next click, Right, Enter, PageDown in turn: each one step | tap Next and swipe left in turn: each one step |
| Back | Left from the recap, PageUp, Back button: each one step; Left on step 1 stays | swipe right, Back: each one step; on step 1 stays; a vertical drag does nothing |
| Back hidden on step 1; recap: Skip hidden, Next reads Done | yes | yes |
| Dots: first, last; a recap row opens its step | yes | yes |
| Closed | Escape | Skip |
| Not shown again after a reload; `/api/whatsnew` offers 0 steps | yes | yes |
| Open again | Settings → What's new: 41 steps from step 1 | More (bottom bar) → What's new: the same |
| Done closes | yes | yes |
| Nothing running after it closes | no animation left on the page | the same |
| Words cut or under the buttons, art under the bar or the buttons | none, on any step | none; no step needs scrolling to read |
| Each animation plays once and stops on its last frame (the rule now, `scripts/test-whatsnew.mjs`) | all 41 finite, 5 to 9 s | the same |
| Page errors | none | none |

## Problems, most serious first

Owners: the tour's frame (`app/vendor/crundi-whatsnew.js`, `src/design-system/whatsnew.css`) and the steps
(`app/vendor/whatsnew/1.21.11/`) are the **Web builder's**. Nothing here was changed by me.

The released steps keep their ids when their words or art change (README rule 3), so whoever has seen them is not
shown them again; the change reaches everyone who updates from 1.21.10 or older later, and the tour opened again from
Settings or More. None of these blocks phase 2; the Director decides whether they are done in this run (the rule says
nothing found is parked that can be fixed in the run). Words checked against today's code on web, Android and the PC
client: file:line for each below.

Order by how much they matter to a person: T13, T1, T2, T5, T6, T14, T7, T8, T3, T15, T16, T17, T9, T10, T19, T11,
T4, T12, T18 (the numbers below are grouped by file, for the builder).

### Animations (art), in `app/vendor/whatsnew/1.21.11/`

**T1. Step 6 `chat-model-menu`: the menu runs off the stage and its last line is drawn under the composer.**
From 60% on, the menu's note "Changing the model re-reads the whole conversation once (… tokens)" (`.nt`) is cut by
the stage's bottom and the composer row "Fable 5.2 | 136.0k" (`.a-c3o .bar`, top 368) is drawn over it. See
`art-1.jpg`, row 6, and both sheets. *Change:* in `chat-model-menu.html`, drop the `.nt` note and the second line
(`<i>…</i>`) of each model row and of Effort, Ultracode and Auto-compact (README: no text that needs reading beyond a
label or two); the menu then ends near 270, above the bar. Check: `walk.mjs` reports no `OVER` for step 6.

**T2. Step 5 `chat-modes`: the composer's red "Bypass checks" pill is drawn over the menu's last line.**
`.a-c3m .pl` (top 366) sits on "Use as default for new chats / New chats start in Bypass checks" (`i.dw`), and the
menu's bottom touches the stage's edge. `art-1.jpg`, row 5. *Change:* in `chat-modes.html`, drop the second line of
the five modes other than Bypass checks (`<i>` in each row), so the menu ends above 360 and the pill shows under it,
as the real menu opens above the pill.

**T3. Steps 20 `cru-hold` and 25 `widget-pane` move under reduced motion** (the other 39 stand still; checked with
`prefers-reduced-motion: reduce` on both sizes). The reduced-motion rule misses parts. *Change:*
`cru-hold.html`: add `.a-c5h .st .l,.a-c5h .st .t` to the `animation:none` list (`.st i` does not match them; `.t`
then needs its `opacity:1`, already there). `widget-pane.html`: add `.a-w6p .ch` to its `animation:none` list.

**T4 (nit). Step 9 `chat-pull-aside`: "Ship the hotfix" is cut at the top of the phone from 35% on.** The log moves
up (`.a-c3u .lg`, `ac3uL`) until the bubble `.me` is half outside `.ph`. *Change:* end `ac3uL` 14 px lower (so the
bubble stays whole), or start the log with the bubble 30 px further down.

### Words (`app/vendor/whatsnew/1.21.11/steps.json`)

**T5. Step 15 `chat-homepool`: "Answered there, in Settings or in Things waiting on you".** No client has homepool
requests in Settings: they are on the Homepool tab (web `src/webapp-html.js:595`, `app/vendor/crundi-homepool.js:5`;
`crundi-settings.js` has no homepool page; Android `ui/operations/Settings.kt:71` "Homepool and Workers are tabs of
their own"). *Change:* "Answered there, on the Homepool tab or in Things waiting on you, it shows as answered
everywhere at once, and the chat carries on at once."

**T6. Step 22 `widget-inputs`: "Switches, choices, text fields and forms in a widget save as you go".** A field inside
a form keeps a draft until the form's submit saves it (`app/vendor/crundi-native-widgets.js:3082` `if (form) return;`,
`:3240`; Android `ui/widgets/native/NativeInputs.kt:131`; schema `src/widget-runtime/native-schema.json:294` "Inputs
saved together by one submit"). *Change:* "Switches, choices and text fields in a widget save as you go, and a form
saves when you send it. Every copy of it, on every device, shows the same. Claude can read what you entered."

**T7. Step 13 `chat-compact-resume`: "for a long conversation it comes first" and "Every parked chat".** It becomes the
main button but stays after Resume (web `app/vendor/crundi-ds.js:1880`, `:1962`; Android `ui/ds/DsParked.kt:46`;
PC `native-v2/crates/chat/src/log/parked.rs:8`); a chat with no conversation yet, or a Claude terminal, has Resume only
(`crundi-ds.js:1862`). *Change:* "A parked chat with a conversation offers Compact and resume beside Resume, and for a
long one it is the main button: it summarises the chat once, so later turns stay small. Peek shows …" (rest as is).

**T8. Step 14 `chat-auto-compact`: "Settings, Chats" and "it applies at once".** The page is "New chats" (web
`app/vendor/crundi-settings.js:606`; Android `Settings.kt:77`; PC `native-v2/crates/operations/src/settings/pages.rs:88`).
While Claude works, the new size waits for the end of the turn (`app/vendor/claude-chat.js:3497`, server
`src/claude-ui.js:1721` `from: 'turn-end'`), and it covers terminals of that model too (`claude-chat.js:3531`).
*Change:* "Pick a size for Auto-compact in the model menu and it applies to every chat and terminal of that model,
from the end of the turn if Claude is working. Settings, New chats shows and sets it for each model."

**T9. Step 39 `settings-list`: "with what needs you shown beside its name".** It is a second line under the name on
all three clients (`crundi-settings.js:14`, `src/design-system/settings.css:14`; PC `settings/pages.rs:24`; Android
`Settings.kt:308`). *Change:* "… a page you pick from a list, with what needs you shown under its name."

**T10. Step 35 `factory-answer-requests`: "asks for something only you can allow"** contradicts its own next sentence
("Whoever answers first, you or the Director, decides") and the code (`src/factory-runner.js:2167`,
`src/factory-permissions.js:11`). *Change:* "When someone on the team asks for something the Director has to allow,
the request appears in the Director's chat too: Allow once, Allow for this run, or Deny. Whoever answers first, you or
the Director, decides."

**T11 (nit). Step 28 `git-several-repos`: "Branches, Pull and Push".** No control is called Branches on the web or the
PC client: it is the branch button, "Switch branch" (`app/vendor/crundi-git.js:1466`, `:1479`; PC
`native-v2/crates/workspace/src/git/head.rs:45`); only Android's sheet is titled Branches. *Change:* "Switching
branch, Pull and Push act on the one you choose."

**T12 (nits, optional).** Step 16: hover opens Cru only when it would float; docked or on a phone only a click does
(`app/vendor/crundi-voice.js:3446`): "Click the mark at the top left (or hover over it while Cru floats)". Step 38:
the sizes go up to the model's own window, 1M only where the model has it (`tools/factory-flow/src/convert.js:1184`):
"from Auto up to the model's whole window". Steps 1 and 17: past the tick the stretch goes from amber towards red
(`crundi-ds.js:732`); "amber" is fair enough.

Steps whose words fully match today's code: 1-12, 16-21, 23-27, 29-34, 36-38, 40, 41.

### The tour's frame (`app/vendor/crundi-whatsnew.js`, `src/design-system/whatsnew.css`)

**T13. A swipe to the right leaves Crundi.** With touch in Chrome (headless, desktop Chrome's touch: what a Windows
touch laptop has), swiping right to go back a step is also taken by the browser as Back (overscroll history
navigation): the page went to the one before it (`about:blank` in the test). Not checked on a real phone; Android
Chrome's own back swipe starts at the edge only. Proven: with `html { overscroll-behavior-x: none }` added the same
swipe steps back and the page stays; `touch-action: pan-y` or `overscroll-behavior: none` on `.wn-root` do not help
(the root is not the scroller). *Change:* in `whatsnew.css`, `html:has(.wn-root) { overscroll-behavior-x: none; }`.

**T14. Tab leaves the tour for the app under it.** The tour is `role=dialog aria-modal=true`, but Tab from Next goes
to `<body>`, then the top bar's mark, project, search, meters, the rail, the Inbox button… (12 presses, 10 outside;
`crundi-whatsnew.js` `onKey` returns on Tab). *Change:* while open, set `inert` on the body's other children (and
take it off in `close`), or keep Tab cycling between Skip, Back and Next in `onKey`.

**T15. Phone: the focus ring stays on Next for the whole tour.** `open()` focuses Next (`next.focus()` in the first
frame); it matches `:focus-visible` and keeps its 2 px outline after every tap (checked after taps). *Change:* focus
Next only where there is a keyboard: `if (!matchMedia('(hover: none)').matches) next.focus({ preventScroll: true })`.

**T16. Phone: an empty dark band under every animation.** The frame is `aspect-ratio: 640/440` at `height: 100%` of
its 43% row (358x303), but the stage (358x224) and its bar (40) take 264: 39 px of nothing under each step's art
(`phone.jpg`, every step). *Change:* in the `max-width: 820px` block, `.wn-frame { height: auto; max-height: 100%;
aspect-ratio: auto; }` (the stage box keeps its own `aspect-ratio: 640/400`). Check at 360x640 as well.

**T17. Phone: 42 dots in two ragged rows, too small for a finger.** Each dot is 6 px with a 12 px high hit area
(`.wn-dot::before { inset: -9px -3px }`), 42 of them wrap to two rows; the step count (`.wn-count`) is hidden on the
phone. *Change:* on the phone, when there are more than 12 steps, show `.wn-count` ("6 / 42") in place of the dots.

**T18 (nit). The phone shows the art at 0.56 of its size,** so the art's 11-13 px labels are 6-7 px. Nothing to
change in this run; worth knowing when the next step is drawn (H): big shapes, few words.

**T19. `app/vendor/whatsnew/README.md` says an animation "must loop (`animation: … infinite`)"**, while the rule
now is the opposite (`scripts/test-whatsnew.mjs:83`: plays once, stays on its last frame, a reduced-motion form with
no motion; all 41 steps of 1.21.11 already do). Part H's author will read the README first. *Change:* rewrite its
"An animation" bullets to the test's rule. (There is no `app/vendor/whatsnew/next/README.md` yet: `next/` does not
exist at `2d5f33f4`.)

## Final walk (29 Dec, `63672c0b`)

A test Crundi from `native-v2/tools/test-server.sh 4468 --bare` (its own `/tmp/crundi-devtest-4468`, production
channel, no homepool, no Telegram), with the password login and the Demo project then set up over the API as the
script does without `--bare`: the script's seeding also sends a message to a chat, and no model was to be called.
Headless Chrome on 4469, 1440x900 and 390x844 (touch, scale 2), every step pressed as a person would.

**How `next/` was shown.** The server cannot serve it without a product change: `listEditions` (`src/whatsnew.js:52`)
takes only folders named for a version, and `WHATSNEW_DIR` (`src/webapp.js:195`) is the tree's own
`app/vendor/whatsnew`, with no flag or environment variable; the test server's data folder holds only the seen
record. So `walk.mjs` adds the step itself: it intercepts the page's `GET /api/whatsnew` (DevTools Fetch) and appends
`next/`'s steps, built as `listEditions` builds one, labelled `1.21.12` (package version without `-dev.3`), when the
server offers steps or for `?all=1`. A new install so sees 1.21.11's 41 steps and then **step 42, Long messages fold**.

**F33, fixed in `walk.mjs`:** the step above; on the phone the count (`.wn-count`, "41 / 43") is checked in place of
the dots, and the first step and the recap are reached by Back, Next and a recap row; Settings and More are opened by
a real click or tap on what is on screen, the row scrolled to and pressed once it stops moving (the Settings list grows
as it loads, which is why the old walk missed); Tab is held to staying in the tour, with the page under it inert;
headless Chrome is told it has a mouse (`--blink-settings` hover types, through `cdp.mjs`), since without one the tour
rightly takes it for a touch screen and focuses nothing. The phone walk checks the tour's own `overscroll-behavior-x`
instead of injecting it.

| | Desktop 1440x900 | Phone 390x844 |
| --- | --- | --- |
| Opens by itself, 42 steps + recap | yes, focus on Next | yes, nothing focused (T15) |
| Forward, every step | Next, Right, Enter, PageDown: each one step | tap Next, swipe left: each one step |
| Back | Left, PageUp, Back; Left on step 1 stays | swipe right, Back; swipe right on step 1 stays; vertical drag does nothing |
| Dots / count | first and last dot | "N / 43" shown, dots hidden (T17) |
| Recap | Skip hidden, Done; 42 rows, row 3 opens step 3 | the same |
| Keys and focus | Tab goes Skip, Back, Next and the browser, never the app (all 4 body children inert); Ctrl K does nothing | - |
| Close; seen after; reload | Escape; `/api/whatsnew` 0 steps; not shown again; inert and overscroll given back | Skip; the same |
| Open again | Settings → What's new: 42 + recap from step 1, Done closes | More → What's new: the same |
| Words cut, under the buttons, art under the bar or buttons | none; no step needs scrolling | none; the art's window ends with its stage (T16) |
| A right swipe leaves Crundi (T13) | - | no: `overscroll-behavior-x: none` while up, `auto` after |
| Plays once, stops on its last frame | all 42, 5 to 9 s (step 42: 9 s) | the same |
| Reduced motion | nothing moves on any step (T3 fixed) | the same |
| Page errors, animations left running | none | none |

The art measured at 10%, 35%, 60% and its end: T1, T2 (steps 5, 6) and T4 (step 9) are gone. What the measure still
names was looked at, frame by frame, and is the art's meaning: step 1's tooltip over the tabs, step 12's card over the
faded chat, step 16's floating Cru over the Chat pane and the docked panel 10 px past the stage's right edge (clipped,
looks docked), step 29's context menu over the graph; 18, 22, 28 are text being typed; step 9's side sheet starts below
the stage and rises. Step 42 folds, opens ("Show less", the chevron turns), folds again and stays on "Show more";
its words match the code (web `src/design-system/chat-log.css:37`, Android `ui/chats/ChatFold.kt`, PC
`native-v2/crates/chat/src/log/long.rs`).

**Not blocking (nits):** at step 42's open moment the reply under the bubble reaches the stage's bottom and its third
grey bar is clipped (`next/chat-fold.html`, `.lg` at `top:20px` with the bubble's 232 px text: start the log ~16 px
higher or shorten the open text to 10 bars); the recap's line "open it again any time from Settings, under What's
new" is true on the phone too only through More → Settings (`app/vendor/crundi-whatsnew.js:85`).

**Result:** nothing that stops a person, at either size. The tour's walk (card `ea0ef800bcaf3413`) passes.
