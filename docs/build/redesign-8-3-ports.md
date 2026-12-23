# Delivery 3: the ported modules against the web's own functions

**Director, 24 Dec.** The repairs are cloud job K (`redesign-8-cloud.md`). Rows 5 and 6: the port is right, the web follows later; row 7 the same, on every other client later; both on card a3b5ec5fe57f00f9, with the freeze of row 3. Cru stays above dialogs on the PC, as today: that pair of pictures differs on purpose. The server no longer cuts an Inbox text or a storage title through an emoji.

Read on `9dc81a6c` (groups 3 to 5): `nw_{view,bind,format,names,layout,chart,graph}`, `cru_rings`, `cru_forms`, `workers`,
`plain_text`, `day`, `sched_words`, `hp_words` in `native-v2/crates/core/src`, beside the web's function; nothing was changed. No
screen calls them yet, so "real" means it will be seen once one does. Short names: nw = `app/vendor/crundi-native-widgets.js`,
ds = `crundi-ds.js`, wk = `crundi-workers.js`, sc = `crundi-schedule.js`, wh = `src/webapp-html.js`.

How: every module read line by line beside its web twin; the web's functions run in node; the intricate Rust functions copied
by hand into JS and compared on random input (last section). No Rust was compiled, so the Rust side is read, not run. Known
and left out: words that say "undefined" on odd input, and the usage chart's two repaired faults.

## Fix or decide before the screen is built

| # | Where | Web | Port |
|---|---|---|---|
| 1 | nw_view.rs:241, 413; nw:631, 776 | A component is drawn again for any source it names | Only for sources in the manifest's `sources`. `/api/widgets/doc` sends no `sources` and names the chip's face `chipView`, not `chip.view` (widget-api.js:492): given that answer as it comes, **no** component ever hears new data and a chip has no face. A pushed source that is not declared, which the server allows (widget-sources.js:479), is missed even with the manifest. Drop the filter at 241 and read `chipView` too |
| 2 | nw_view.rs:391; nw:1633 | A table's `filter` moves the rows, and each `cell` is drawn again with its new row | `marked` gives the table, not its cells: rows depend on `items` only. Cells kept by place show the old row's words. Add the filter's reads to the rows', or have a marked table give its cells their rows again. The table fixture (`filter: "state.q"`) shows it |
| 3 | nw_chart.rs:61, 67; nw:2326 | **The page freezes**: two values almost equal (0.3 beside 0.1 + 0.2) make `k++` stand still past 2^53, and the loop never ends | Returns at once, with lo = hi: the caller needs the web's `\|\| 1` before it divides (nw:2539). The fault is the web's; Android returns too. For the port only a guard for a step of 0 (a range under 5e-308) |
| 4 | nw_chart.rs:29; nw:2319 | A tick exactly between two at 12 digits rounds up | To even: 100000000001 to 100000000012 gives the top 100000000012 instead of …013, so a point near it can fall outside. Values from 1e11 with a small range, and times in ms a few ms apart. Round half away from zero |
| 5 | nw_layout.rs:168; nw:1116 | A `span` wider than the class's columns makes a second column: with `columns: {wide: 4, medium: 2, narrow: 1}` and `span: 2` at 400 wide an item is 7.7 wide | Held to the row, as on Android. The port is right, the web's CSS has the fault; the guide's own examples combine the two |
| 6 | nw_layout.rs:93; nw:1175 | No `columns`, children with spans: two of `span: 2` stand side by side at 800 | They stack, as on Android and by the shared `gridColumns`. Follows from 5; decide with it |
| 7 | nw_names.rs:17; nw:3466, widget-store.js:786 | Vowel signs become `_`: `ދިވެހި ލިޔުން.pdf` is saved as `ދ_ވ_ހ__ލ_ޔ_ނ_.pdf` | Kept: `ދިވެހި_ލިޔުން.pdf` (Alphabetic takes them). The port's is the better name, but the server's rule and Android's are the web's. Best: `\p{M}` allowed on all of them, with a row in `safe-names.json` |
| 8 | nw_format.rs:241, sched_words.rs:81; nw:110, sc:65 | A time without an offset in a clock change: the skipped hour is read with the offset **before** the change, the repeated one is its first | With the offset after it, and on Linux chrono's `earliest()` gives the **second** (its pair is standard, summer). "29 Mar 02:30" in Berlin is 01:30 and not 03:30; in Cairo or Beirut, where the clock moves at midnight, a date alone shows the day before, once a year; a schedule says ", past" an hour early or late. One helper for both: try both offsets, take the smaller instant when repeated, the offset before the change when skipped |
| 9 | cru_forms.rs:106; wh:1874 | The splitter's most leaves room for the drawer too | `clamp_width` has no drawer: at 1440 with one of 480 it allows 560, and at 560 she floats; the web stops at 472. Pass rail + drawer + 6 as `rail` |
| 10 | cru_forms.rs; wh:1763 | The form is asked with the stored width as it is; a stored width outside 320 to 560 is 380 | If the caller clamps first she docks where the web floats (560 stored in a window of 1000). Ask the form first; do not clamp a bad stored width to the nearest end |
| 11 | nw_layout.rs:232; widget-native.css:83 | In a row, a child with **no** `width` shares the room if it is a card, section, chart, table or field, else keeps its own size | No width and `"auto"` are both `Auto`. The common case: two cards at 800 are 384 each on the web, and nothing with "auto". The caller must tell them apart |
| 12 | workers.rs:709; wk:616, 304 | The cleanup's rows keep every copy's name from earlier reports (`st.names`) | The module knows the report it is given. The server drops a removed copy from it at once, so "Shared clone (crundi)" turns into "A project's clone" on every removal. The caller keeps the names |

## Left to the caller (the web does it, the module does not)

- nw_view.rs: the view's `when` watchers (nw:1060); a row drawn again when its value or index changes (nw:1390); a table's own sort
  and "Show all" (nw:1618); `now` renewed on every change (nw:745).
- nw_chart.rs: stacked sums, reference lines, `yMin` and `yMax` in the range (nw:2522); a drawn pie takes only values above 0, its legend
  all of them (nw:2394, 2725).
- nw_layout.rs: `min` held to 80 to 480 (nw:1176); hidden children not in `count`.
- nw_graph.rs: the first 60 nodes and 120 edges, before repeated ids go (nw:2863).
- cru_rings.rs: an arc under 0.05 degrees is not drawn (crundi-voice.js:3009). cru_forms.rs: the PC lock floats her before the rule (wh:1769).
- workers.rs: the disk only when its total is not 0 (612; wk:565); the first 5 errors of up to 10 (554; wk:638).
- day.rs: a day alone is given as local noon in ms; as text without an offset it is UTC, a day off from UTC+12 on (44; wh:2239).
- sched_words.rs: an old schedule's time in a `time` condition (122; sc:114).

## The heatmap's key has no size anywhere

On the web the five cells of "Less … More" fill the width (each 106 × 106 at 600: `.wv-heat__cell { width: 100% }` inside
the flex row `.wv-heat__key`), beside cells of 28. Neither a module nor `redesign-8-3.md` 9.5 gives the key a size; the design
system says 12, 10 compact, 2 apart. The native one should draw that, and the web be put right.

## The PC client, met on the way

- **Half an emoji empties the Inbox.** `inbox-store.js:351` cuts a thread's last message at 300 UTF-16 units. A cut through an emoji is
  sent as `\ud83d`, which serde_json refuses; `api.rs:90` turns the whole answer into null, and `desktop/src/inbox.rs:80` shows no
  threads and nothing unread until another message comes. `workers-storage.js:85, 274` cut titles the same way, and `live.rs:309, 373`
  drop such an event. One repair in the client for every answer (a lone surrogate becomes U+FFFD before parsing), since older servers
  will go on sending them. Read in the code, not run.
- **Numbers**: serde_json without `float_roundtrip` reads about one in eleven numbers of 16 or 17 digits one step off
  (1.4000000000000001 is 1.4). A `{ "eq": … }` can then differ from the web's. No format showed a difference. The feature mends it.
- `plain_text.rs:200` calls itself for each level of nesting; a message of thousands of nested marks is thousands of frames deep. A
  test with one is worth having.

## Only with input the server does not send today

- **nw_format.rs**: a byte-order mark before a number or date (109, 228: the web skips it; only from a text file), U+0085 (the port
  skips it), a time past the year 262142 (250).
- **nw_bind.rs**: a key of 17 to 19 digits (87: the web rounds it and finds nothing), a byte-order mark inside `{{ }}` (185).
- **nw_view.rs**: a `kv` pair without `value` in a row template (383). **nw_names.rs**: a letter past U+FFFF at the 80th unit (23).
- **nw_layout.rs**: `stackBelow` by width or null (116), a chart's `height: true` (134). **nw_graph.rs**: objects as node ids (37).
- **pace.rs**: a reset's fraction of a second rounds, the web cuts: 1 ms (75). A byte-order mark or U+0085 in an error's words (193).
- **plain_text.rs**: a mark that touches a vowel sign (Thaana, Hindi) or a letter past U+FFFF stays, the web takes it away and joins the
  words (23). The port's is better.
- **hp_words.rs**: a chat titled `&amp;lt;` stays as written (252, 309), the web reads it twice. The port's is better.
- **workers.rs**: two projects of exactly the same size (336: by bytes, the web by the locale), a project named `constructor` (the web
  throws), a disk without `free` (203), `usedAt` or `reportAt` that is not a time (290, 629).
- **day.rs, time.rs**: a day alone or a time without a T (the web reads them), month 13 (the web does not).

## The same

No difference on random input beyond the rows above:

| Function | Cases |
|---|---|
| paths, templates, literals (nw_bind) | 1,000,000 paths, 500,000 templates |
| numbers and ISO times read (nw_format) | 500,000 and 1,000,000 |
| what each component reads, all 47 types, against the web's own tracker (nw_view) | every fixture, 46,000 views |
| `nice_ticks`, `x_label_indexes`, folding into "Other" | 600,000, 300,000, 40,000 |
| `layout_graph` with cycles, self loops, repeated and missing ids; node sizes; edge labels | 60,000; 770,000; 530,000 |
| classes, columns, heights, metric sizes; `grid_place` against Chrome's own grid | 600,000; 1,500 |
| `cru_rings` with `pace`; `cru_form` | 1,000,000; 300,000 |
| `plain` and `whole` | 1,000,000 and 250,000 |
| `date_text`, `when_words`, 14 zones | 280,000 and 175,000 a zone |
| sizes, ages, estimates, groups, cleanup rows (workers); sizes and reasons (hp_words) | 60,000 to 400,000 each |

By reading alone: values, conditions and tones (nw_bind), the split, tabs and gaps (nw_layout), label fit and bars (nw_chart),
`does_words` and `cond_words`, exits, nodes, log and names (hp_words), the rest of workers.
