# Delivery 2: the ported modules against the web's own functions

Read on `a108b88f`. `native-v2/crates/core/src/<module>.rs` beside the web's function; nothing was changed. No screen calls
these modules yet, so "real" means it will be seen once one does. Short names: ds = `app/vendor/crundi-ds.js`,
hp = `app/vendor/crundi-chat-homepool.js`, wh = `src/webapp-html.js`.

How: every module read line by line beside its web twin, the web's functions run in node for the edge cases. `plain_reason`,
the server-words path of `upload_error` and `project_initials` were copied by hand into JS and compared on 400,000 random
inputs: no difference. No Rust was compiled for this, so the Rust side is read, not run.

## Fix or decide before the screen is built

| # | Where | Web | Port |
|---|---|---|---|
| 1 | usage_chart.rs:178; wh:2445 | Day labels go on past a day whose midnight does not exist | `earliest()` is None on that day and the loop breaks: every later label is missing. Chile, Cuba, Egypt, Lebanon, the Azores, once a year (Santiago, the week round 6 Sep 2026: web 4 to 10 Sep, port 4 and 5 only). Take the first moment of the day after the gap instead |
| 2 | usage_chart.rs:407; wh:2462, 2535 | The read-out lists only the windows that have a line drawn | It lists every metric in `on` that has a figure. Pass it the metrics of the layers returned, not the switches |
| 3 | folds.rs:79; wh:303 | On a phone-wide chat (478 or less inside the header) the word "Working" goes, dot and timer stay | `phone` keeps the word (as Android does). The PC client has no phone form, so it matters only if the function is shared; the web and Android differ here today |
| 4 | folds.rs:46; wh:292 | The long title starts at a panel of 559 (`min-width: 541px`) | At 560, which is what the web's own comment says. The slip is the web's: it should read 542px |
| 5 | fit.rs:79; wh:8734 | Before the bar has a width nothing is folded | `room` 0 folds every tab but the open one. The caller must not call it before the first layout, or a first frame shows an empty bar |
| 6 | homepool.rs:145; hp:347, 181 | No network chosen and a bad cap, while typing: the cap's words, until the next redraw (then the network's) | Always "Pick at least one network". The port is steadier; the web disagrees with itself |
| 7 | head.rs:125 against project.rs:44 | One function | Two in the client: the older `head::project_dot` (used by shell/projects.rs:103 and desktop/cru.rs:816) matches the alias by exact case and has no parked state; `project::facts` ignores case and has it. Two screens can show different dots; move both callers to `facts` |
| 8 | jump.rs:106; wh:10198 | Only a space divides the query's words, so a pasted tab or no-break space finds nothing | Any white space divides them. The port is better; rare |
| 9 | folds.rs; `factory.css`:61, 190 | The docked Director chat keeps its kind to about 378 and never hides the word; the Factory panel folds Pin and Full screen under 564 | Not ported: `header()` gives them the plain chat's and panel's numbers |

## Left to the caller (the web does it, the module does not)

- homepool.rs: the words when the server cannot be reached (hp:268), and the answered line at once from `res.request.status` (hp:262).
- pace.rs: "no sample yet" when there was never a sample (wh:1515).
- jump.rs: keeping the chosen item when cards arrive late (ds:1442), and the row after "Show n more" (ds:1342).
- fit.rs: a second pass after the first fold is measured (wh:8767); `top_step` (36) gives the first step that fits, where the web goes one step at a time (wh:2903), so they agree as long as each step is narrower than the one before; the phone's step 0 (wh:2906).
- usage_chart.rs:443: the draw-in runs once as on the web (wh:2494) only if `take()` is not called for an empty chart.

## Only with input the server does not send today

- **Time** (pace.rs:72, time.rs:4; ds:714): fractions of a second are rounded, the web cuts them. A time without a zone is UTC in the port, local on the web. `2026-12-18`, `2026-12-18 10:00`, RFC 1123 and a lower-case t or z are read by the web, None in the port. `2026-13-45T25:99:00Z` is null on the web, a number in the port.
- **gauge.rs**: tokens as text "123900" (81; ds:1722): web 123.9k, port 0. A number as modelName. `to_fixed(-0.04, 1)` is "-0.0" on the web, "0.0" in the port (41). Counts past i64 (46, 58, 118).
- **days.rs**: a time past 8.64e15 ms (23; ds:1507); Samoa's skipped day is 1 or 2 days. The fixture's zones all have fixed offsets (fixtures.rs:37): a clock change is not tested in either.
- **upload_error.rs**: a status as text "413" (71; ds:1629); `{status: 400, error: {…}}` (69; ds:1630); the Kelvin sign for K (78; ds:1616); a byte-order mark or U+0085 as white space (17, 32; ds:1618).
- **parked.rs**: `gauge.tokens` null beside `row.tokens` 150000 (156; ds:1835); row.tokens as text (162); `long: []` with heavy (169; ds:1840); reason "toString" (93; ds:1830).
- **homepool.rs**: `expiresAt` as ISO or digits in text (98; hp:80); network ids as numbers (66; hp:58); the same network twice (134; hp:322); a cap "12.5" that reaches decide_body (169; hp:242); `ok: 1` (192; hp:260).
- **folds.rs**: a phone of exactly 640 (4; wh:767: the web includes it); fractional panel widths.
- **pace.rs**: `span: Some("")` (310; ds:811); halves of a segment; 0.49999999999999994 rounds to 0 on the web, 1 in the port (21).
- **jump.rs**: agentState "" (90; wh:10133); the same recent id twice (126; wh:10153); a limit of 0 (177; ds:1233).
- **crop.rs**: another `out` than 512 with an SVG without a size (101; ds:1156); `min` above `out` panics (250; ds:1172); `send` before layout with a square file (244; ds:1166). The one web caller (32 to 512, wh:3428) meets none.
- **usage_chart.rs**: a reset of 0 (137; wh:2414), a reset that cannot be read, an unknown range (38; wh:2407), gaps under a pixel (402; wh:2540).
- **project.rs**: a byte-order mark or U+0085 in a name (head.rs:140; wh:3049).
