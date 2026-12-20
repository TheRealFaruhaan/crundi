---
name: crundi-widgets
description: Build live widgets inside Crundi — a dashboard, table, chart, progress board, form or log view that you describe with Crundi's own components (or write in HTML when it needs code), place beside the chat (docked, as a workbench pane, a full tab, an inline card or a top-bar chip), feed from pushed values, the chat's own activity, a file, a SQLite database, a command or a URL, and check yourself with screenshots on desktop and phone before the person sees it. Use when the crundi MCP server is connected and something would be better seen than read — showing progress on a long task, visualising data from a file or database, a build/test/service board, anything the person will glance at repeatedly — or when they say "widget", "dashboard", "panel", "show me live", "visualise", "chart this" or "keep an eye on".
---

# Crundi widgets

A widget is a small live UI you author and Crundi shows inside its own interface. A native one is a description Crundi draws with its own components; one in HTML runs in a sandboxed frame with no network and no access to the page around it. Either way, data reaches it through sources the Crundi server reads. Crundi draws the frame round it (the header with the title, the meta and the menu, or the chip in the top bar); you draw only the body.

The tools are `mcp__crundi__widget_*`. **Call `widget_guide` first**: it is the full reference (file layout, the `crundi` API in an HTML frame, the design tokens and kit classes for this install, source kinds, slots, a complete example, then every native component with its fields). This file is only the judgement around it.

## Decide whether to build one

Worth it:

- A task that runs for minutes, where the person wants to see where it is.
- Data they will look at more than once: a table from a database, a trend from a log, a board of services or tests.
- A choice they need to make from several options with detail.

Not worth it: a quick answer, one number, a list a sentence covers, a two-minute fix. A widget nobody needed is noise on a small screen.

If you open one without being asked, say so in one line, and close it (`widget_close`) when the work is done unless it is meant to stay (`lifecycle: "pinned"`, which the person sees as "Keep").

## Native first

Build a **native** widget unless it needs code. A native widget is only a `widget.json` with a `view`: a description built from Crundi's own components (layout, text, metrics, lists, tables, charts, progress, a calendar, a graph, inputs and forms that save to the widget's store, a camera, a drawing pad, a recorder, downloads). Crundi draws it with its own controls on the web, the compact chat page and Android, so it looks like the rest of Crundi, reflows by its own width and redraws only when its data changes. The server lints it against the schema and refuses anything outside it with the reason. Write HTML (`"complex": true` and an `index.html`) only for what the components cannot say: a map, generative art, Mermaid, a simulation, a library.

The native loop: write `widget.json` with `view` (and a fixture per state), `widget_open` it and fix every lint error in `problems` (it is not drawn until there are none), `widget_render` it (the report starts with the lint), then read what the person entered and captured with `widget_get` (`store`, `files` with their paths, events) and set values with `widget_set_data { id, store: { key: value } }`.

## The loop, every time

1. `widget_open` with an id and a slot. It returns `sourceDir`.
2. Write `widget.json` there (with its `view`; `index.html` too for a complex one) with your ordinary file tools. Saving reloads the widget.
3. `widget_render`. Read the report, then **look at each screenshot**. Lint finds overflow, clipped text, small tap targets and poor contrast; only you can tell whether it looks good. Include a phone frame: the person is often on one.
4. Fix and render again until it is clean and looks right. Then tell the person.

Do not report a widget as done without step 3.

## Picking the data source

- Showing your own progress: a `session` source. It follows this chat's todo list, running step and touched files with no pushing and no tokens. Keep your todo list current and the dashboard is good.
- A value only you know (a result you computed, a summary): `push`, updated with `widget_set_data`.
- Anything on disk: `file` or `sqlite`. These keep working after this chat ends, so a kept dashboard stays live at no cost.
- A `command` or `http` source when nothing else can produce the value. The owner must approve these once on the widget; say that you have asked.

## Picking the slot

- `dock` for live progress on this chat's task. Keep it short: it shares the pane with the conversation.
- `cell` (with `beside`) for something used alongside the work.
- `tab` for dense dashboards and wide tables.
- `inline` for a one-off result that belongs at this point in the conversation.
- `chip` for a status worth a glance from anywhere. It can be a plain label and value, or the widget's own live face in the top bar (a number, a sparkline, a meter, your own icon): in HTML mark one top-level element with `data-chip`; a native widget gives `chip.view`. Pick the face when the value moves or a graphic says it faster; leave it labelled otherwise. On a phone the chip is a row of the More sheet with its labelled value, never the face, so give a face a labelled value too.

The person can move, collapse or close a widget. `widget_get` tells you if they did; leave it as they put it.

## Design, briefly

A native widget gets all of this from its components. In HTML, use the tokens and the `c-` kit from the guide; do not hard-code colours. The kit is the design system's: sentence case, two weights (400 and 500), nothing under 11px, the accent only for focus and selection, `--ok` / `--warn` / `--bad` for status and nothing else, `--series-1` to `--series-8` in order for charts.

- Crundi draws the header in a dock, an inline card and the chip's popover: do not draw your own title row there. Put a short value beside the title with `meta` (`"{{task.progress.done}} of {{task.progress.total}}"`) or `crundi.meta(text)`.
- Design for a 380px-wide frame first. One clear thing at the top.
- In HTML, height fits the content: no `position: fixed`, no scroll inside (a wide table scrolls sideways only).
- No motion while nothing changes: a pulsing dot only while something is running, no appear animations.
- Draw the empty and error states, not only the full one, and write a fixture for each so `widget_render` can show them. Check required input with an inline error line.
- In HTML, escape any data you put into `innerHTML` with `crundi.esc`.
