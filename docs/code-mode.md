# Code mode (PC client)

A code editor inside the PC client (`native-v2/`, the GPUI app), with Crundi beside it: the editor on the left, Crundi's compact layout on the right, and Claude aware of what you are looking at, as with the Claude Code plugin in VS Code. The editor comes from [RSCode](https://github.com/rokartur/rscode) (VS Code 1.151 rebuilt in Rust on GPUI, Apache-2.0).

**When:** after the redesign ships, as its own project, not a phase of it (owner, 18 Dec). Nothing here is planned into the redesign phases.

**Mockup:** `mockups/code-mode.html` (states `#enter`, `#context`, `#diff`, `#point`, `#lang`, `#remote`, `#exit`, `#places`). A first draft that will be refined; where it and this file differ, this file wins. Everything follows `docs/design-system.md`.

## Turning it on and off

- Right-click Cru (the mark in the top bar) or a project in the rail: the menu gains **Code mode**. In code mode the same menu has **Exit code mode** in its place. Every other item of those menus stays as it is.
- From a project's menu, code mode opens on that project.
- Proposed shortcut: Ctrl Shift E toggles it (to confirm).

## Layout

- **One header across the whole width**, as the redesign's top bar: Cru, the project, search, the usage meters and the status badge. Nothing is repeated below it: no second Cru, project picker or meters in the right column.
- **Left: the editor**, as RSCode draws it: the project rail, the explorer, tabs, breadcrumbs, line numbers, the status bar (branch, problems, line and column, indentation, language).
  - File and folder icons are RSCode's (VS Code's default Seti icon theme), in the explorer, the tabs, the breadcrumbs and every list of files.
  - The explorer adds a **Changes by Claude** list: the files Claude changed in this chat, with their +/- counts.
- **Right: Crundi's compact layout**, the phone's layout docked as a column: the open-panels strip, the chat (or whatever panel is chosen), the message box with its pills, and the bottom tabs (Workbench, Kanban, Git, Inbox, More; whether the tabs stay is to confirm). It uses the desktop's colours (the panel surface, `--bg1`), not the phone's floor.
- **Edges meet**: the editor's tab strip and the panel strip have the same height, so their bottom edges are one line; every border between the two sides lines up.
- **No text that states the obvious**: no "Claude sees: selection", no "Local", no hints that only describe what is on screen. Every label must tell something the screen does not already show.

## Claude and the editor

Claude Code's own IDE bridge, the one the VS Code plugin uses: the editor writes a lock file under `~/.claude/ide/` and serves a small MCP WebSocket, and Claude Code connects to it. The Claude Code CLI installed on the server has it (`openDiff`, `getDiagnostics`, `selection_changed`, `at_mentioned`, `DIFF_REJECTED`, `FILE_SAVED`). Chats Crundi starts over stream-json also get the same context with each message, and their edit approvals stay the `can_use_tool` requests Crundi already answers.

- **It sees your editor.** The selection (file, line range, text) becomes a chip above the message box as you select; the open files can be added the same way. A chip can be removed with its ×.
- **Claude points.** File and line references in Claude's replies (`kanban-store.js:94`, `:101`, a symbol) are links: one click opens the file at that line. When Claude opens a file, the editor goes there and marks the lines with a sky bar and a small pointer where Claude is reading. Several chats can point at different files.
- **Approving edits.** With edits needing approval, Claude's edit opens as an inline diff in the editor (removed lines struck through, added lines green), with **Accept**, **Reject** and **Edit first** for each change, and a tab "file ↔ Claude" for the whole diff. The chat shows the same request (Accept, Accept all edits this chat, Reject); answering either answers both. Edit first lets you change the proposed lines before accepting.
- **Errors reach Claude.** Problems from the language servers and linters are what Claude gets when it asks the editor for diagnostics.

## Language support

From RSCode's VS Code extension host (VS Code's own, run on Bun), so it is the real VS Code behaviour:

- Go to definition, find references, peek, hover, autocomplete, rename, signature help, code actions and quick fixes, formatting, folding, multiple cursors, find and replace.
- Problems: errors and warnings from the language servers and linters, underlined in the code and counted in the status bar.
- TypeScript and JavaScript are built in. Other languages and linters (Rust, Python, Go, Kotlin, ESLint, Prettier, Ruff) come as extensions from Open VSX.
- Not available: Microsoft-only extensions (Pylance, C# Dev Kit, Copilot); open alternatives exist (basedpyright, for example).

## Where the files live

One window, three places. The editor talks to one workspace interface (read, write, watch, search, terminals, git, the extension host); each place implements it.

| Place | How | Status badge |
| --- | --- | --- |
| This PC | The client reads and writes the files itself; the extension host, the language servers and Claude Code run here | Just the dot |
| WSL or an SSH machine | Like VS Code Remote: a small `crundi-agent` (one Rust binary, copied over once) runs next to the files: files, watching, search, terminals, git, the extension host and the language servers. Reached over `wsl.exe` or an SSH tunnel; the IDE bridge goes through it | "● WSL: Ubuntu", "● build-box" |
| A Crundi server | The existing connection: the server serves files, search and git, runs the chats, and runs the extension host and language servers next to the files | "● dev.faruhaan.com" |

- The place is shown only when it is not this PC, as text added to the existing status badge in the header, never as a separate pill.
- RSCode left remote work out on purpose (no SSH, WSL or containers), so this part is ours to build.

## How it is built

- **One GPUI.** Our client uses `gpui-pre 0.3.12` (as gpui-component 0.10 pins it); RSCode uses `gpui-fast`, Longbridge's fork of Zed's GPUI, pinned to a commit with a few vendored patches. One app can hold only one, so the client moves to gpui-fast. It is meant as a drop-in (loaded under the name `gpui`). The unknown is gpui-component 0.10 on it (gpui-component is now 1.0 on GPUI 0.3.0, so it may move in the same step).
- **First step: a test build** of the client on gpui-fast that counts what breaks, before anything is planned in detail.
- **Take RSCode's crates**: the GPUI-free ones as they are (`textmate`, `treesitter`, `diff`, `files`, `search`, `config`, `storage`, `exthost`, `ghostty_vt`), and the editor, explorer, tabs and language-feature views from its `app` crate, adapted to our shell and tokens. Keep RSCode's licence and NOTICE.
- **Rules that hold**: nothing drawn while idle (gpui-fast redraws only views that notify, so every view must notify when what it draws changes); compiled screens only (the extension host is a separate Bun process for extensions, not a way to load screens); builds on the shared lock, one at a time, with the memory limits of the native builds.
- **Clients:** code mode is for the PC client. The web page, the compact chat page and Android keep working with the same chats; they do not get an editor.

## Open questions

- Do the bottom tabs stay in the right column?
- Ctrl Shift E as the shortcut?
- Does code mode remember the open tabs and layout per project?
