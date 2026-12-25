# Native widgets

**Build native widgets first.** A native widget is a `widget.json` with a `view`: a description built from Crundi's own components, which every client draws with its own controls (the web page, the compact chat page, Android). No HTML, no script, no frame: it looks like the rest of Crundi, reflows by its own width, saves what the person enters, and is drawn only when its data changes.

Write HTML (`"complex": true` and an `index.html`, the guide above) only when the widget needs code: a map, generative art, Mermaid, a simulation, a library. Everything else is native.

## The loop

1. Write `.crundi/widgets/<id>/widget.json` with `view` (no `index.html`).
2. `widget_open` it. Its `problems` are the lint's: fix every error (the widget is not drawn until there are none) and read the warnings.
3. `widget_render` it with a fixture (`fixtures/<name>.json`, `{ "sourceName": value }`, plus `"$store": { … }` to set saved values or `"$check": "<form id>"` to show a form's errors). The report starts with the lint, then a picture per frame.
4. Read what the person did with `widget_get` (the store, captured files, events) and set values with `widget_set_data { id, store: { key: value } }`.

## widget.json

```json
{
  "title": "Server",
  "slot": "cell",
  "icon": "server",
  "density": "regular",
  "meta": "{{stats.cpu.pct|pct}}",
  "sources": { "stats": { "kind": "crundi", "what": "stats" } },
  "actions": { "note": { "kind": "file", "path": "./notes.jsonl", "write": "append-json" } },
  "store": { "threshold": 80 },
  "state": { "tab": 0 },
  "chip": { "view": [ { "type": "text", "text": "CPU", "tone": "meta" }, { "type": "text", "text": "{{stats.cpu.pct|pct}}", "mono": true } ] },
  "when": [ { "if": { "path": "stats.cpu.pct", "gt": 95 }, "do": { "kind": "sound", "sound": "warning" } } ],
  "view": { "type": "stack", "children": [ { "type": "metric", "label": "CPU", "value": "stats.cpu.pct", "format": "pct" } ] }
}
```

- `title`, `slot`, `icon`, `sources`, `actions`, `allow`, `background`, `meta`: as in the guide above.
- `view`: one component, usually a layout. At most 12 deep and 600 components.
- `density`: `regular` or `compact` (smaller rows and gaps).
- `store`: starting values of saved keys (used until a key is first saved).
- `state`: starting values of local keys (this copy only, never saved: the shown tab, a filter, an expanded part).
- `chip.view`: the chip's own face, one line of `text`, `icon`, `badge`, a `spark` chart or a `bar` progress.
- `when`: sounds or speech when a condition becomes true (below).

A component is `{ "type": "<name>", …its fields… }`. Every component also takes `id` (a unique name, needed to sort a table, export a chart or check an input), `show` / `hide` (a condition), `span` and `rowSpan` (in a grid), `width` and `minWidth` (in a row), and `label` (a name for assistive tech when nothing visible says it). A field that is not the component's is an error: the lint names the fields it has.

## Layout

Two levels: the widget's layout (these components) and each component's own options (its fields, below). Both reflow by **the width of the component's own container**, never the window: `narrow` under 480, `medium` 480 to 899, `wide` 900 and over. The phone is narrow, a dock and an inline card are narrow, a cell is narrow to medium, the tab is wide.

Any field marked *by width* takes one value or `{ "narrow": …, "medium": …, "wide": … }` (a missing class takes the next wider one given, then the next narrower):

```json
{ "type": "grid", "columns": { "wide": 4, "medium": 2, "narrow": 1 }, "children": [ … ] }
{ "type": "text", "text": "Notes", "span": { "wide": 2, "narrow": "full" } }
```

Gaps are on the scale only: 0, 4, 8, 12, 16, 20, 24, 32. Defaults need nothing: a grid with no `columns` auto-fits columns at least `min` (140) wide; a row wraps; a split stacks under 600, its sidebar first; a table of more than three columns becomes a list when narrow; tabs become a segmented control when narrow; a chart is shorter under 480. Use the space, wrap only when needed: for small items (metrics, cards, buttons) prefer an auto-fit grid (`min`) or a row that wraps over `narrow: 1` or `stackBelow`, so two fit side by side on a phone. Nothing is sticky or fixed, and nothing scrolls inside a widget (a wide table scrolls sideways).

**Worked examples** (complete files in Crundi's `scripts/fixtures/native-widgets/examples/`):

1. *A one-line status* as a chip:

```json
"chip": { "view": [ { "type": "badge", "dot": true, "tone": { "path": "ci.state", "map": { "passed": "ok", "failed": "bad", "running": "warn" } }, "text": "{{ci.state}}" },
                    { "type": "text", "text": "{{ci.duration|duration}}", "mono": true } ] }
```

2. *Task progress in a dock*: a `stack` of a `row` (a badge with the state, `info` while working, `text` "{{task.now}}", a badge "{{task.counts.tools}} steps", with "1 step" shown instead by `show`/`hide` on `{ "path": "task.counts.tools", "eq": 1 }`), a `progress` bar on `task.progress.pct`, and `progress` `kind: "steps"` from `task.todos`:

```json
{ "type": "progress", "kind": "steps", "live": true, "items": "task.todos", "text": "{{row.text}}",
  "status": { "path": "row.status", "map": { "completed": "done", "in_progress": "current" }, "else": "todo" } }
```

3. *Release builds inline*: a `list` from `builds.items` (a `dot` by status, `title` "{{row.name}}", `sub` "{{row.note}}", `value` "{{row.ms|duration}}"), then a `section` "Artefacts" whose list draws a `download` row per file.

4. *A dashboard with a sidebar*: a `split` whose sidebar is a `list` of hosts (pressing one runs `{ "kind": "set", "key": "state.host", "value": "{{row.id}}" }`, and `selected` marks it), and whose main is a `stack` of a `grid` of four `metric`s (`columns: { wide: 4, medium: 4, narrow: 2 }`), `tabs` (CPU, Memory, Disk) each a chart, and a `section` "Top processes" with a `table` (four columns shown when narrow, a fifth only when there is room). In the tab it is a sidebar beside the metrics: four metrics in a row whenever the grid is 480 or wider; in a cell of 560 it stacks, the metrics still four in a row; on the phone the metrics are two by two and the table a list. Width classes are the widget's own width, not the screen's: narrow under 480, medium to 900, wide from 900.

## Data

**Paths** read the data: `<source>.<key>.<key>[0]` (a source's value; `[-1]` is the last item, `.length` a list's length), `store.<key>` (saved), `state.<key>` (local), `row.<key>` and `index` (inside a row template: a list, table, grid, timeline, checklist, steps, heatmap, calendar marks, graph), `error.<source>` (why a source failed), `now` (when the view was drawn; it never ticks).

**Text** is a template: `"{{path|format}} of {{path}}"`. It is always text, never markup, so nothing a source says can become HTML. A missing value shows as "–". Or `{ "bind": "path", "format": "pct", "empty": "idle" }`.

**Formats**: `num` (1,234.5), `int` (1,235), `compact` (1.2k, 3.4M), `pct` (34%: give 0 to 100), `pct1` (34.6%), `money` ($1,234.57), `bytes` (47.1 KB), `duration` (milliseconds: 42s, 4m 12s, 1h 04m), `clock` (milliseconds: 0:42, 1:04:10), `ago` (just now, 5 minutes ago, yesterday, 14 Dec), `time` (14:00), `date` (19 Dec; the year when it is not this year), `datetime`. Times are epoch milliseconds or ISO 8601.

**Values** (a metric's `value`, a progress's `value`): a number as written, a path (`"stats.cpu.pct"`), a template, or a date written out (`"2026-12-24"`).

**Conditions** (`show`, `hide`, `disabled`, `selected`, `done`, `when`): a path (true unless it is missing, null, false, 0, "" or an empty list), or `{ "path": …, "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "empty": … }`, `{ "not": … }`, `{ "all": [ … ] }`, `{ "any": [ … ] }`. A comparison value may be a template (`"eq": "{{state.host}}"`).

**Tones from data**: `{ "path": "row.status", "map": { "passed": "ok", "failed": "bad" }, "else": "default" }`.

**Lists from data**: `items` is a path to a list; the row's fields are `row.*`. At most 500 rows are drawn. Give `key` (the field that names a row, default `id`) so a changed row is redrawn alone.

## Saving what the person enters

Every input saves to the widget's store, kept on the server and the same on every copy and client (the chip, the dock, the pane, the phone). `"bind": "store.<key>"` names the key; with no `bind`, an input with an `id` saves to `store.<id>`. `"bind": "state.<key>"` keeps it local (a filter box). Switches, choices, ratings, colours, dates and steppers save on change, a slider when let go, a text field on blur, on Enter or 800 ms after the last key. The person sees "Saving…" only when it takes long, and a failed save as the field's error with Retry. The last write wins.

**Checks**: `required`, `min`, `max`, `minLength`, `maxLength`, `pattern` (no look-behind, no named groups), `error` (your words). They run when a form submits or a button names the field in `check`.

**Forms** collect fields and save them in one write on submit (to `store.<form id>.<field>`), then run the submit's actions in order:

```json
{ "type": "form", "id": "order", "reset": true,
  "children": [ { "type": "input", "id": "name", "label": "Name", "required": true },
                { "type": "input", "id": "qty", "kind": "number", "label": "Quantity", "min": 1, "max": 10 } ],
  "submit": { "label": "Send", "icon": "send", "action": [ { "kind": "save" }, { "kind": "emit", "name": "order", "payload": { "name": "{{store.order.name}}" } } ] } }
```

## Actions

On a button, a clickable card, a list or table row, a graph node, a checklist tick, a form's submit, an alert or an empty state (one action or a list run in order, stopping at the first failure):

| kind | fields | what it does |
| --- | --- | --- |
| `prompt` | `text`, `attach` (store keys of captured files) | sends the text to this chat, each file's path on its own line; needs `"allow": ["prompt"]` and approval. Only the widget's own captures and uploads attach, never a project file |
| `link` | `url` | opens an http or https address |
| `set`, `toggle` | `key` (`state.…` or `store.…`), `value` | sets local state or saves a key |
| `save` | `keys` or `form` | saves fields now |
| `copy` | `text` | copies to the clipboard |
| `sort`, `filter` | `table` (its id), `by`, `order`; `value` | sorts or filters a table |
| `emit` | `name`, `payload` | a note for you, read with `widget_get` |
| `run` | `name` (an action of widget.json), `params` | runs a declared action: `command`, `tool`, `prompt`, `event`, or a write (below) |
| `download` | `from`, `name` | hands the person a file (below) |
| `sound` | `sound` (`chime`, `success`, `warning`, `error`, `tick`) or `src`, `maxSeconds` | plays a short sound, at most 10 s |
| `speak` | `text` | says it aloud (Crundi's voice when voice is set up) |

**Writing back** without a script: declare a write action in widget.json and `run` it.

```json
"actions": {
  "note":  { "kind": "sqlite", "path": "./notes.db", "sql": "insert into notes (text, at) values (:text, :at)" },
  "log":   { "kind": "file", "path": "./log.jsonl", "write": "append-json" },
  "line":  { "kind": "file", "path": "./log.txt", "write": "append-line", "line": "{{who}}: {{text}}" },
  "flag":  { "kind": "file", "path": "./config.json", "write": "set-json", "key": "flags.{{name}}" }
}
```

`sqlite` runs one `insert`, `update`, `delete` or `replace`, its `:name` parameters bound from the run's `params` (never pasted into the SQL). `file` appends a line or a JSON object (the params), or sets one key of a JSON file to `params.value`. Paths are the widget's own folder (`./`) or its project, never outside; 64 KB a write. Both need the owner's one approval, as a command does.

**Sounds on a change**: `"when": [ { "if": <condition>, "do": <sound or speak> } ]` plays when the condition becomes true, once per change, never on the first load, never while the person has muted the widget (its "…" menu). A browser plays it only after the person has pressed something on the page; a skipped sound shows in `widget_get` as the event `$sound-skipped`.

## Captures and files

`file`, `draw`, `camera` (photo or video) and `mic` keep what the person makes with the widget (on the server, deleted with it). The store key gets `{ ref, name, size, mime, at }` (a list when `multiple`), and a microphone recording also its length in `seconds`; `widget_get` lists every file with its full path. Use it: `{ "kind": "prompt", "text": "Describe this photo", "attach": ["store.photo"] }`, an `image` with `"src": "store.photo"`, or an `audio` with `"src": "store.memo"`. The camera and microphone are asked for only when the person starts them; where they cannot be used the widget says why and offers the device's picker.

**Downloads**: a `download` (a button, or `"style": "row"`) or the `download` action, `from` one of `{ "path": "./x" | "files/x" | "dir/x" }` (a file of the widget or its project, nothing outside), `{ "url": "https://…" }`, `{ "table": "<id>", "as": "csv" | "json" }` (its rows as shown), `{ "chart": "<id>", "as": "png" | "svg" }`, `{ "draw": "store.<key>" }` or `{ "file": "store.<key>" }` (a capture), `{ "data": "<path>", "as": "json" }`. At most 200 MB (20 MB for a made file).

**Pictures and sounds** come from the widget's folder (`./x.png`), its files (`files/x.jpg`), its project (a path with its folder, `docs/logo.png`), or a value naming one. Never from a web address (a sound may be `https`).

## Look

Every component is drawn the same on every client, in Crundi's dark look: flat, sentence case, two weights, mono figures. Colour means one thing: `ok` good or done, `warn` waiting, `bad` failed, `muted` and `meta` for quieter words; never decoration. A chart's series take the series colours in order (blue, orange, teal, magenta, violet, yellow, green, rose; a ninth is "Other"); a chart whose colours mean a status uses `ok`, `warn` and `bad` (`"tone"` on the series). One primary button per widget. Write the empty state (`empty` on lists and tables, the `empty` component), because data is sometimes missing.

## The components

{{COMPONENTS}}

## The lint's words

The lint refuses anything outside the format and says where and why, for example:

- `view.children[2].columns: 7 is more than 6 (1 to 6, or { narrow, medium, wide })`
- `view.type: "map" is not a native component. Native components: …. Set "complex": true to build this widget in HTML instead.`
- `view.children[0].colour: not a field of text (text, tone, size, …)`
- `view: an input needs "bind" (store.<key> or state.<key>) or "id" (kept as store.<id>)`
- `view.action.name: "retry" is not an action of widget.json (it has none)`
- `view.text: "stats" is not a declared source (it may be pushed with widget_set_data)` (a warning)

A widget with errors is not drawn: the person sees "This widget could not be drawn" and the first error, and you see them all in `widget_open`, `widget_render` and `widget_get`.
