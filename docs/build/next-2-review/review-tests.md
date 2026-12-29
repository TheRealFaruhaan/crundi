# How each promise of `docs/build/next-2.md` is proved or broken in review

Written 29 Dec at `2d5f33f4`, before the parts were built. For every part: read the whole diff first; the builder's
test that was red before must be shown red on the parent commit (I check out nothing: I read the test and the old
code, or the builder gives the red run's output); a test a builder ran on the same commit is not run again (named
with commit and whose). Web at 1440x900 and 390x844 in headless Chrome against a dev Crundi on the PC
(`docs/build/next-2-review/tour/cdp.mjs` is the driver: real mouse, keys and touch); PC client under Xvfb with
`tools/pc-run.sh` against the stub; Android by its Robolectric screen tests (no device on the PC). Every finding
names file:line, how to see it, and whether it blocks.

Always, on every part: nothing drawn while idle (frame meter idle = 0 on native; `document.getAnimations()` and a
30 s Performance trace with no frames on the web); design-system tokens and shared components only; no emoji as
icons; no bare newline in browser JS inside `src/webapp-html.js`; a new field is in `CAPABILITIES`; `MIN_SERVER` /
`MIN_CLIENT` untouched; Windows-safe tests (no exact `\n`, `USERPROFILE`).

## A. Android: Inbox stuck in Workbench

| Promise | Prove | Break |
| --- | --- | --- |
| Inbox, another tab, Workbench: each tap shows what was tapped | the builder's `NavHost` test with the real `Navigator`: Workbench, Inbox, Workbench; read that it asserts the current destination, not a flag | every pair of the bar's places in both orders (a table-driven test, or I add the missing pairs to the list); tapping the place one is on twice; fast double taps |
| Workbench keeps its panel and scroll | test: open a panel and scroll, go to Inbox, back: same panel, same offset | rotation between; process death (`saveState` survives `recreate()` in Robolectric) |
| The class of it: every route over a tab (App settings, an Inbox thread, a notification's link) | grep every `navigate(` / `Navigator.to(` that is not a bar place; each has a test or a reason | a notification link while on Inbox; App settings then a bar tap; tablet rail as well as phone bar |
| Thread back goes to the list; system back from Inbox to the tab one came from | tests with `OnBackPressedDispatcher` | back from Inbox opened by a notification with no tab before it (must not exit or loop) |
| `×` in the Inbox head, phone and tablet | screen test pictures at 412x915 and a tablet size | its touch target ≥ 48 dp; TalkBack label; it does not show where there is nothing to go back to |

## B. Android: the bubble's menu

| Promise | Prove | Break |
| --- | --- | --- |
| System back closes the menu, never the bubble; on Text size, back to the menu first | test in a bubble-sized window (Robolectric `@Config(qualifiers = "w320dp-h480dp")` or as the builder sized it) | back twice quickly; back while the sheet is animating in |
| Grab handle drags down | test with a drag gesture past the threshold, and a short drag that springs back | a drag up does nothing bad |
| ≥ 56 of scrim always above; rows scroll | measure the sheet's top in the smallest bubble and at the largest font scale | 12 rows at font scale 2.0; landscape bubble |
| `×` in the head (back arrow on Text size) | pictures | contrast, target size, label |
| The same for every `SheetOverlay` in `Chat.kt` | list each sheet in `Chat.kt`; each has the three ways out in a test | a sheet added later without them: is it one shared wrapper (preferred) or per sheet |

## C. Long messages fold, every client

Same fixtures on every client: messages of exactly 10 and 11 drawn lines at the test width, 40 lines, one long
unbroken word (a URL of 600 characters), one with a code block, one from a collaborator, one sent by Crundi.

| Promise | Prove | Break |
| --- | --- | --- |
| Only `kind: 'user'` bubbles; Claude's answers unchanged; not Cru's conversation | grep the renderers; pictures | a user message that is only an image; an empty one |
| Everywhere: panels, compact page, phone bubble, Director's chat, agent / parked chat log, PC panel window | one picture per place (compare.md rows 1-7) | a parked chat's Peek; a collaborator's view of the chat |
| > 10 drawn lines shows 6 + `Show more`; ≤ 10 whole | 10 stays, 11 folds, on each client; measured lines, not characters | resize the panel across the boundary (11 → 9 lines when wider: unfolds); text size changed live; a font that loads late (web: fold measured before the font, wrong count) |
| A shared control: quiet text button with chevron, 44 high, keyboard stop, `aria-expanded` (and the native/Android equivalents) | DOM and accessibility tree; Tab reaches it, Enter and Space toggle; Android semantics `stateDescription`/`expanded`; native: its focus ring | the sixth line is never cut in half (pixel row check at the fade); 200% zoom |
| Folded at first, a just-sent message too; opened stays open while the chat is open: new messages, scroll away and back, redraw, reconnect | web: open, stream 20 messages, scroll to top and back, kill the socket, reconnect: still open | close and reopen the panel (may fold again: it says "while the chat is open"); same chat in two panels; two devices: open on one does not open on the other |
| Opening keeps the bubble's top; `Show less` at the end keeps the bubble in view; a log following the end still does | measure the bubble's top before and after (± 1 px); `Show less` with the control at the screen bottom | open while Claude is streaming (following the end) |
| Nothing hidden for good: copy gives all; find in chat and jump to a message open the fold; Tab to a hidden link opens it | copy → clipboard has all 40 lines; find a word on line 30; jump from search / Inbox to it | Ctrl+F (the browser's own find): note what happens, it is not promised |
| Cheap: measured once per message and width, one pass for a history, nothing while idle, no jump as history loads, 500 messages as fast as before | web: Performance trace of opening a 500-message log before and after (the parent commit's numbers from a builder, or my one run each), forced layouts counted; native: frame meter; Android: no recomposition loop (layout inspector counts in test) | resize by dragging: no thrash; idle 30 s after: zero frames |
| Tests listed in next-2.md: 10 stays, 11 folds, wrap and resize, open kept through an update, copy, find | each test exists per client and fails on the parent | — |
| H. What's new step in `app/vendor/whatsnew/next/` with its animation, none for the fixes | `node scripts/test-whatsnew.mjs`; walk.mjs on the step at 1440x900 and 390x844; plays once, reduced-motion still; no step for A, B, D-G | its words match the control's real label (`Show more` / `Show less`) and the numbers (10 / 6) |

## D. Kid screen on the PC

| Promise | Prove | Break |
| --- | --- | --- |
| State gains `screen: { page, device, kind }` on GET, `/start`, `voice-kid`, `kid-mode` on `/ws`, voice socket `kid`; kept across a restart | server test on each path; restart a dev Crundi mid-kid-mode, GET again | an old `kidMode` file without `screen` loads (`kind: ''`) |
| Capability `voice-kid-screen` in `CAPABILITIES`; older client ignores it | grep; native `outdated.mjs` | — |
| PC client sends `page=<id>` on `/ws`, the same id as with a turn | read the code; stub log of the URL | two PC clients connected: each its own id |
| From a PC client → that one; from Cru elsewhere or the phone → the PC client used last of those connected; a browser's "Start here" → that browser | server tests with two fake PC sockets and a "last used" order | the last-used one disconnects between the ask and the start; both disconnect |
| None connected → not started, the exact sentence | test on `/start` and on Cru's tool | the tool's note names the device when it worked |
| A PC client that sent no page (older) → as today, `page: ''` | test | — |
| Parent's card: `On the PC` + device name, `In a browser` (web, Android, PC client) | pictures (compare.md row 9) | a long device name; unknown kind |
| PC client: on `screen.page` its own, marks itself, opens full screen and locked, over everything, panel windows close; started again: no second | the stub run Cru's turn → event → kid screen → window locked → PIN → out | the event arriving twice; arriving while a panel window has focus; the old server with no `screen` (as today) |

## E. PC client: text over text

| Promise | Prove | Break |
| --- | --- | --- |
| Secret prompt: the output box wraps, scrolls in its own height, pushes the rest down | measured bounds: no overlap with a 20-line command, narrow and wide, 100% and largest text | a single 2000-character line with no spaces |
| Folded Bash row: one line, ellipsis, line breaks as spaces | bounds test | tabs and `\r\n`; a command that is only newlines |
| One shared "one line" helper, used in approvals, questions, homepool and PC job cards, run steps, notices, kanban run line | grep for the helper and for the places still drawing raw multi-line text | — |
| Tests by measured bounds | the builder's tests fail on the parent | — |

## F. PC client: Cru's input centred

| Promise | Prove | Break |
| --- | --- | --- |
| Placeholder and text centred against the box and its buttons on one line; four lines: equal space above and below | measured: text's vertical centre vs. box's within 1 px, at 100% and the largest text size | a fifth line (scrolls, stays equal); an IME composition |
| The chat's composer and every other growing box checked | list of boxes and their measurements | — |

## G. PC client on Windows: held Ctrl or Shift

| Promise | Prove | Break |
| --- | --- | --- |
| Modifiers reported from the task after the message, not inside `handle_activate_msg`; `drop` releases the callbacks | read the diff against `native-v2/screens/redesign-8/windows/README.md`; the unit test where possible; `cargo check --target x86_64-pc-windows-msvc --tests` result from the Apps builder | in the VM (`tools/win-check.mjs`): Alt+Tab away with Ctrl held, release, come back, type: no stuck Ctrl; the same with Shift; close a window and open another |
| A Windows build without a push | the Apps builder's answer within the hour; if no, the Director asked the owner | — |
| VM down after | `docker ps` shows no `win11` running; said in the handoff | — |

## Checks at the end (next-2.md "Checks")

`npm run check` (Director), the Android suite, native-v2's full suites and the comparison (`compare.md`), the VM
check, the owner's try after a rebase on local `dev`.
