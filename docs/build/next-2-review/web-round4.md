# Web round 4: the fold fixes (F23, F24, F25, F30, F31, F32) in a real browser

HEAD `63672c0b`. Headless Chrome on 4465, driven over CDP, on the real web page signed in to the pictures front
(`shots-server.mjs up 4460`, front 4464). It was not checked with `scripts/test-chat-fold.mjs`. The scripts are in
`/tmp/rv-web/` (`f23.mjs`, `f24.mjs`, `f25.mjs`, `f30.mjs`, `f31perf.mjs`, `f31reg.mjs`, `f31b.mjs`, `f32.mjs`, `hidden*.mjs`).
Where it made sense, the same case was also run with an older renderer swapped in through `Fetch.fulfillRequest`: the
pre-fix `2997e69b` (same file as `037b2582`) or `fa9dc7dd`. That checks that each case can fail.

The new scenes are in `native-v2/test/tools/shots-states-2.mjs`, all named `rv4-*`:

- `rv4-font`: 161 paragraphs, 60 to 220 words;
- `rv4-empty` and `rv4-empty-more`: an empty message first, then the same with a 15-line message added;
- `rv4-agent-long`: an agent with a 160-line prompt and 40 steps;
- `rv4-agent-short`: an agent with a 14-line prompt and 2 steps;
- `rv4-pics`: 300 entries, with show_image rows;
- `rv4-500`, `rv4-500-end` and `rv4-500-mid`: 500 entries with fixed ids, then 3 more at the end, then 1 more in the middle.

## Per finding

| | Verdict | Evidence |
|---|---|---|
| F23 | VERIFIED | The font files were held back, then let through, with no resize. A: real Geist; 2 paragraphs went from 11 to 10 lines and were unfolded. B: a wider font served in Geist's place; 19 went from 10 or fewer to 11 or more and were folded to 6. 0 wrong on the fix; 2 and 19 wrong on `2997e69b`. The case where the chat is hidden fails (N1). |
| F24 | VERIFIED | Agent panel, long prompt (the panel scrolls) and short prompt (it does not); chat log at its end and scrolled up. Show more, then Show less from the prompt's end: the prompt is at the top of the panel (+8 px). The log's scrollTop moved 0 px at each of 5 steps, including after the panel closed (1377 and 818 kept). |
| F25 | VERIFIED | Empty bubble first in the history. A new 15-line message folds to 6.00 lines. The paragraph is whole at a 630 px log and folds at 640, 580 and 520. Text size 1.25, 1.5, 0.85 and 1: folded bubbles show exactly 6.00 lines; the 10-line one stays whole. The largest page setting (24 px) also gives 6 lines. On `2997e69b` none of it folds. |
| F30 | VERIFIED (stand-in) | `scrollIntoView` on a span put round the match, with `block` center, nearest, start and end, in f40, f11 and fown, from the end, the top and the middle: 6 of 6 open, with the match in view at once and 1.2 s later. On `2997e69b`, 4 of 6 left it off screen. |
| F31 | VERIFIED | Medians of 9 opens of `probe-500` in the real page (below). Opens at the end, no button, no dot. Resyncs and a socket close behave as on `fa9dc7dd` (below). |
| F32 | REOPEN (part) | Fixed: "Show more" was not in the clipboard after a mouse drag across 3 bubbles and Ctrl+C (all lines were there); aria-labels name the message; ids are unique; aria-controls is inside its own bubble; the Director's dock and the workbench panel follow each other both ways. Broken: the other view loses the reader's place (N2). |

### F31 numbers (ms, medians; real page, 1440x900, cache off)

| renderer | applyHistory | open to painted | layouts inside applyHistory (trace, 3 runs) |
|---|---|---|---|
| fix `63672c0b` | 57.9 | 116.8 | 2 |
| `fa9dc7dd` (before the run) | 230.2 | 252.6 | 502 |
| `037b2582` (before the fix) | 274.5 | 323.3 | 503 |

What bulkAdd could break, checked on the fix and on `fa9dc7dd`, with the same results on both:

- `rv4-500` opens at the end, with no button and no dot.
- 3 new messages in a resync that reconciles: the place is kept and the dot is set.
- The page's `/ws` closed under it with 3 new messages meanwhile: it reconnects, the place is kept and the dot is set.
- A resync that rebuilds (one row in the middle): both move the reader about 40 px and set no dot. This was already the case before the run.
- `rv4-pics`: at the end, then still at the end 2.5 s later.
- The compact `/chat/<id>`: at the end (1 px off), and the label is drawn.

## New problems

- **N1. A long message, or a late font, that comes while the chat is hidden never folds (not blocking).** It stays
  whole until another message comes. The bug predates this round: it is in `2997e69b` too.
  - How to see it: open `chat`, go to the Settings tab, switch the scene to `chat-fold`, come back to the workbench.
    f11 shows 11 lines and f40 shows 40, with no Show more. A resize does not help while the reading column is capped,
    because the log's content box does not change. The same happens with F23's font arriving while on Settings: 19 wrong.
  - Cause: `app/vendor/claude-chat.js:1729`. The ResizeObserver returns when the width and line height are as before,
    and the bubbles left dirty at `:1597` are never measured.
- **N2. The other view of a chat loses the reader's place when a message is opened or closed in one view (blocking:
  yes, as a scroll rule of next-2.md C).**
  - How to see it: in orchard, give the Director's chat about 45 entries (14 messages sent to the stub). In the workbench, scroll to the
    middle (the reader was at entry `24ee…` +13). Go to Factories and open "Sell a crate of pears". In the dock, press
    Show more on the Director's prompt. Come back to the workbench.
  - Result: scrollTop is still 1345, but the content above grew by 449 px, so another entry `a302…` is at the top. The
    other way round (Show less in the workbench, then back to the dock) jumps 585 px.
  - Cause: `foldSync` (`claude-chat.js:1684`) runs while that view is hidden. `followingBottom()` is true there (a
    0-height log), so no anchor is taken. On show, `restoreScroll` (`:902`) puts back the old pixel `lastTop`.
- **N3. Minor: the aria-label snippet is cut mid-word (not blocking).** It reads "Show more: The lanes, in the order they
  light: 1. Grilled c", cut at 48 characters with no ellipsis (`claude-chat.js:1640`).

## Not tested

- The real Ctrl+F find bar. Headless has none, and `window.find` selects without scrolling (on the old code too), so F30 rests on the `scrollIntoView` stand-in.
- Two views shown at once: the dock and the workbench are on separate tabs.
- Touch phones, Safari and Firefox.
- A real text-size control: `--cc-fs` and the `crundi_font_default` setting stood in for it.
- Real pictures loading: the media 404, and their boxes have a fixed size.

## Round 6: F47 and F48 rechecked (HEAD `182df271`)

Headless Chrome on 4805, real page on the pictures front 4804 (`shots-server.mjs up 4800`), driven over CDP. The scripts
are in `/tmp/rv-web6/` (`f47.mjs`, `f48.mjs`, `f23.mjs H`, `mounthidden.mjs`, `size*.mjs`, `trace.mjs`, `f31perf.mjs`).
Each case was also run with the renderer of `583ffea8` (before the fix) served in its place.
`scripts/test-chat-fold.mjs` was not used. The Director's chat in orchard had 67 entries: the prompt (entry 2) and a 25-line message (entry 47) are folded.

| | Verdict | Evidence |
|---|---|---|
| F47 | VERIFIED | 13 cases, the dock and the workbench each hidden in turn: the reader at entry 30 (the prompt above, the long message below), at the top, just below the long message, and at the end; Show more, Show less, and 4 or 5 toggles while hidden. The anchored entry moved 0 or 1 px (rounding), and the end stayed at 0. Sampled every frame from the tab press: one painted state, no jump. On `583ffea8`, 5 of the 13 land on another entry (the 449 px shift of round 4). |
| F48 | VERIFIED | Came while on Settings, then shown with no resize: `chat-fold` (f11 and f40 folded, 6.00 lines, 0 of 8 wrong; 5 wrong before the fix), `rv4-empty-more` (rv-15 folded), a wider font released while hidden (0 of 161 wrong, 19 crossed 10 lines; 19 wrong before), real Geist while hidden (0 wrong), `--cc-fs` 1.5, 0.85 and 1.25 then 1.6 then 0.9 (0 wrong). Mounted while hidden (Settings pressed just before `mount`): 5 folded at 6.00, at the end, on the first painted frame. |

What the fix could break:

- Showing the chat: 4 layouts against 3 before the fix (6.4 against 7.6 ms), and 3 against 2 for the Director after 3 toggles. No burst.
- Idle for 3 s, visible, hidden with changes waiting, and after showing: 0 rAF, 0 layouts and 0 paints. Before the fix, hidden had 1 rAF and 1 layout.
- `probe-500`, 5 opens: 107.6 ms from open to painted, against 120.8 before the fix and 116.8 in round 4. 2 layouts in applyHistory. It opens at the end with 70 folded.
- The compact `/chat/<id>`: 5 folded at 6.00, at the end.

New:

- **N4. Text size changed while hidden, with the reader at the end (nit, not blocking).** With `chat-fold` at its end,
  set `--cc-fs` on the cell while on Settings, then show it again: the log is 105 px from the end at 1.3 and 59 px at 1 after 0.9.
  Before the fix it was 0. Cause: `foldShown` now runs after `restoreScroll` (`claude-chat.js:1236-1251`). The folded
  bubbles' new `--cc-fold-lh` then makes them taller, but `foldPass` scrolls down only when a fold state changed
  (`:1611-1622`). 105 px = 3 folded bubbles x 6 lines x 5.85 px. The real control did not show it: A+, A- and Reset
  in the Director's dock with the workbench hidden came back at 0 on both renderers. The same miss exists while the
  chat is shown, on both renderers: 117 px at 1.3, and 51 px after A+ twice in the dock. Worth one Backlog card:
  "a text-size change keeps a reader who is at the end at the end".

Not tested: two views shown at once, phones, Safari and Firefox, and a browser without ResizeObserver.
