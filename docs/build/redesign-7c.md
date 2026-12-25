# Build spec: Redesign phase 7c, everything else

Base `469a68b5` on `dev`; line numbers are at that commit. W = `src/webapp-html.js`, V = `app/vendor/`, D = `src/design-system/`, A = `android/app/src/main/java/mv/obitech/crundi/`.

Sources: the change request; the cards `dd1c8cfb85b8a039`, `feaa334e544d5a9f`, `c7c5f92ecc324cf0`; `docs/design-system.md`; `redesign-7a.md` 1.2 and 1.3 and `redesign-7b.md` 1.1 (the shared parts); today's code on both clients, which the tables below were read from. No mockup is drawn: section 1 and the tab sections are the look.

Out of scope: Kanban, Factory, Git, Files, the PC client (phase 8), pushing, tagging, releasing.

In the tables: ✓ has it today; ◆ lacks it and gains it in this phase; "device" belongs to that device only. A row not named here but found in the code stays too. The tables of section 3 are part of `features-that-stay.md`.

## 0. Questions
Nobody waits: the recommendation is built unless the answer differs.

### 0.1 For the owner
| | Question | We build |
| --- | --- | --- |
| **O1** | Android's Settings also lists Homepool, Workers, This machine and Server logs. The first two are tabs in More, the last two are parts of Info; the web's Settings lists none of them | They leave the Settings list; the screens stay, opened from their tabs and from Info, and old links keep working. **Owner, 23 Dec: yes, drop them, match the web** |
| **O2** | The value in Add secret shows while typed on the web, and is hidden and one line on Android | Hidden with an eye to show it, several lines, on both. **Owner, 23 Dec: yes** |
| **O3** | A revealed secret hides itself after 30 s on Android; on the web only when the tab is left | 30 s on both. **Owner, 23 Dec: yes** |
| **O4** | The browser's own date and time pickers (Schedule, Backup, Kid mode, Homepool's expiry, a factory's schedule trigger) | **Owner, 23 Dec: our own style.** Section 1.4, on both clients: Android's system date and time dialogs go too, Send later's included |
| **O5** | The usage chart draws itself in on the web, not on Android | **Owner, 23 Dec: with the draw-in, on both.** Once each time the chart opens or its range changes, the line from left to right in about 600 ms, never on a refresh of the same data; it ends and nothing is left running; none under reduced motion. The keyframes go in `ds.css` (`ds-draw`), since a tab's own file has none |
| **O6** | Walking the mind map with a keyboard is web only | **Owner, 23 Dec: on the PC client as well**, in phase 8 (its card and the plan have it). Here: the web keeps every key it has; the phone has no keyboard, so Android gains none |

### 0.2 For the Director
| | Question | We build |
| --- | --- | --- |
| **D1** | Old-style screens in nobody's list: sign-in, first-run restore, start-up, add project, import, app sign-in, update notices, download tray, What's new, phone pairing, the PC lock screen, the browser drawer, Bring changes back. The aliases cannot go while they read them | In this phase, shared out in section 6 |
| **D2** | Info with collaborators and the usage chart: you gave it to Web shell | To Web chat. Web shell has Settings (about 4,000 lines), D1's screens and the aliases |
| **D3** | Android Info: you gave it to Android 1 | To Android 2: it is built from `OpsCommon.kt`, which Services, Docker and Homepool share |
| **D4** | Split 7c? | No. If time runs out, cut after step A of 6.3: it can be tried by itself |

## 1. The page frame (built first)
Every tab of this phase is built from this and nothing else. The panel root gets class `ds`.

### 1.1 Anatomy
| Part | Web | Android | Look |
| --- | --- | --- | --- |
| Bar | `ds-bar` | `DsScreenBar` | The first row of every tab, 48. Left: a segment (`ds-seg`) when the tab has views, else the filter or a one-line state ("3 of 7 running", mono figures). **No tab name on the web desktop**: the tab strip shows it. On the phone the name is the bar's title, 15/500. Right: search, then ghost icon buttons, then at most one primary ("Add", "New"). What does not fit goes in "…", never on a second row |
| Page | `ds-page` > `ds-page__col` (new) | `DsPage` (new) | One scroller under the bar. Column at most 880 (`--form` 720, `--wide` none), centred, padding 16 (phone 12, 0 for lists), 24 between sections |
| Section | `ds-sect` | `DsSectionHead` | A head only where the page has more than one section. Folds only where it folds today |
| List | `ds-lrow` | `DsListRow` | For things one opens. 44, phone 56. Dot or 14 icon, name, mono id, one line under it, figures at the right, then a 24 "…" |
| List in a card | `ds-card--list` | `DsListCard` | For settings, key and value lists, rows with a button |
| Setting row | `ds-set` (new) in a list card | `DsSettingRow` (new) | Label 13/500, one line 12.5 `--t2` under it only when the label does not say enough, the control at the right (switch, select, value with chevron). `--stack`: the control under the words, full width (a text field, an area). 48 high at least; phone 56 |
| Form | `CrundiDS.form`, or stacked fields with `ds-label` in a page | `DsAsk` form, or fields on a page | Up to five fields: a dialog, a sheet on the phone. More, or sections: a page. Fields 32, phone 40. The primary at the foot, right; a page's foot stays in view. An error under its field, a refusal over the foot |
| Two columns | `ds-cols` (new) | `DsTwoPane` (new) | List 300, a hairline, the detail. By the panel's own width: from 760 both; under it one at a time |
| Detail and Back | `ds-crumbs` in `ds-bar` | `DsBreadcrumb`, phone back arrow | The bar's left becomes Back and the thing's name (phone: `arrow-left` 44). Android's Back and the browser's (`backCloseTop`) go one step up before leaving the tab. The list keeps its scroll |
| Search | `ds-search` (new): `ds-field--28`, `search` 13, clear | `DsSearchField` (new) | 220 wide in the bar; phone: an icon that opens a full-width row under the bar. Filters on input, Esc clears. "Nothing matches "foo"" |
| Filter | `ds-seg` for 2 to 4, `CrundiDS.select` for more | `DsSegmented`, `DsSelectField` | |
| Row menu | `CrundiDS.menuAt` | `DsActionMenu` | "…", right-click and hold open the same menu; sheet on the phone; destructive last |
| Asking | `CrundiDS.ask` | `DsAsk` | Before anything that deletes, ends, publishes or restarts. The "press again" buttons of today become this. Never `confirm()`, `prompt()`, `alert()` |
| Empty | `CrundiDS.empty` (new, `ds-empty`; `fl-empty` and `gt-empty` are its model) | `DsEmpty` | Icon 20 `--t3`, a title, at most one line, the button that fills it |
| Loading | `ds-spin` centred, only after 200 ms and only the first time | `DsLoading` | A refresh keeps what is shown |
| Failed | `CrundiDS.failed` (new, on `ds-alert`) | `DsFailed` | Why, and Retry. What was loaded stays under it |
| Refused, older server | `CrundiDS.empty` with "This server does not support …" | `errorOrUnsupported` in `DsEmpty` | |
| Notice | `ds-alert--warn`, `--info`, `--done` (new tones, today's Android `DsAlertTone`) | `DsAlertLine` | One line at the top of the column, with its action |
| Output, log | `ds-pre` (new) | `DsOutputBox` (new) | Mono 12/1.5 on `--bg0`, `--line`, radius 8, padding 8 12, at most 320 high (or filling a detail page), follows its end until scrolled up. stderr `--bad`. Has Copy |
| Key and value | `ds-kv` (new) in a list card | `DsKeyValue` (new) | 32 a row; key 12.5 `--t2`, value mono 12.5 `--t1`, wraps, selectable. Copy where the value is an address, a path or a key |
| Tag, state | `ds-dot`, `ds-tag`, `ds-pill--edge` | twins | State is a dot and a word, not a coloured pill |
| Meter, trend | `ds-mline`, `ds-stat` | twins | Sparklines: a 1.5 line `--t2`, no fill, no glow |

Rules: one primary a view; no card inside a card; no text that repeats the bar, the row or the control; icon buttons have `title` and `aria-label`; hold rows' own state (open folds, typed text, selection, scroll) across a refresh: **patch what changed, never rebuild a page from a poll**.

### 1.2 New shared parts, and who builds them
Web shell, round 0, short, joined at once: in `D/ds.css` and `V/crundi-ds.js`, shown on `/dev/style`: `ds-page`, `ds-cols`, `ds-set`, `ds-empty`, `ds-search`, `ds-pre`, `ds-kv`, the `ds-alert` tones, and
`CrundiDS.empty({icon, title, body, actions:[{label, icon, primary, onClick}]})`, `CrundiDS.failed(text, onRetry)`, `CrundiDS.set({label, desc, control, stack})`, `CrundiDS.search({placeholder, onInput})`; each returns an element.
`CrundiDS.form` gains the kinds `secret` (hidden, with an eye), `number`, `date`, `time`, `datetime` (1.4), and `note` (a line of words).

Android 1, round 0, the twins in `A/ui/ds/DsPage.kt` (new): `DsPage`, `DsTwoPane`, `DsSettingRow`, `DsSearchField`, `DsOutputBox`, `DsKeyValue`, the hidden field. One picture of each.

Those already building (Workers, Inbox) carry on with what exists and take these at their next join; a local copy of one of them (`wk-empty` and so on) goes then.

### 1.3 CSS and idle
- CSS goes in `D/<tab>.css` under its prefix (`TAB_CSS_FILES`). The strings in `V/crundi-{notes,docker,homepool,workers,pc-pull,phone,secret-lock,whatsnew}.js` move there or, for a shared look, become `ds-`. `pc-pull`, on the compact page too, goes to `D/chat-log.css` (`cc-pcp`: `cc-pull` is taken). No tab CSS is left in W.
- Nothing drawn while idle. Found today, each to fix by its owner: Mindmap's endless `mmHold`, `mmWarn` (W 1696, 1707: a still ring); Backup's `bkSlide` (W 1997: the spinner, only while it runs); Homepool's 3 s and Workers' 15 s rebuild (V hp:579, wk:362); Notification rows' `ntfRise` on every render (W 1308); cards' hover lift (W 1970: gone); Android's 2 s stats loops that run in the background (`Info.kt:181`, `SettingsMore.kt:70`, `Services.kt:156`) and Docker's (`Docker.kt:203`, `DockerContainer.kt:159`): only while started and on screen (`repeatOnLifecycle`). A poll writes only what differs. A countdown or "12 min" writes when its text changes.

### 1.4 Date and time pickers (owner, 23 Dec)
One shared picker, never the browser's or the system's. Web `CrundiDS.when({ kind: 'date' | 'time' | 'datetime', value, min, max, optional, label, onChange })` in `V/crundi-ds.js`, an element with `.value` (`YYYY-MM-DD`, `HH:MM`, `YYYY-MM-DDTHH:MM`, local, as the native inputs gave, or `''`) and `.setValue(v)`; Android `DsWhenField` with the same three kinds. Built in round 0 by Web shell and Android 1; the kinds `date` and `time` of `CrundiDS.form` use it, and `datetime` is a kind too.

- **The field** is the select's: 32 (phone 40), a 14 `calendar` or `clock`, the value ("Wed 24 Dec 2026", "09:00" in mono), a 12 chevron. Not set: "Not set" in `--t3`; `optional` adds Clear to the picker's foot.
- **Opens** a popover as a menu does (`--bg2`, `--line-2`, radius 12, the shadow; the same rise), on the phone a sheet titled with the field's label. Esc, Back or outside closes it and keeps the old value where nothing was chosen; focus goes back to the field.
- **Date**: month and year 13/500 with `chevron-left` and `chevron-right` (28); weekday letters 12 `--t3`; a 7 × 6 grid of 32 cells (44 on touch), radius 8, 12.5 mono. Today: a 1 px `--line-2` edge. Chosen: `--t1` fill, `--bg0` text. Another month's days `--t3`; out of `min` and `max` 40% and not chosen. The week starts as the device's locale says. A press on a day chooses and closes (`date`), or moves on to the time (`datetime`). Keys: arrows a day or a week, Page Up and Down a month, Home and End the week, Enter chooses.
- **Time**, 24 hours: two columns, hours 00 to 23 and minutes by 5, rows 32 (44 on touch), the chosen one `--bg3` + `--t1`, each scrolled to its value once when opened; over them a field `HH:MM` one can type any minute into, with the numeric keyboard on the phone. `datetime` shows the calendar and the time side by side (phone: under each other) with Done.
- Nothing ticks: "today" is read when it opens.

## 2. Settings, the PIN, the kid card
### 2.1 Navigation, the same on both clients
Desktop, tablet: `ds-cols`: the list of pages at the left (240, `ds-row` 32 with a 15 icon under 12 `--t3` group names), the page at the right (`ds-page--form`). Phone: the list alone (`ds-lrow` with a chevron), a page over it with Back. The web's list replaces the folds, and its grouping by h4 text (W 16336 to 16390) becomes a table `SETTINGS_PAGES = [{ id, group, title, icon, when, render }]`. The page last open is remembered while the app is open. `openSettings(id)` (web) and the route `settings/<id>` (Android) open one. A second line only where it carries news ("1.22.0, 1.22.1 is available", "Not set").

| Group | Page (`id`) | Holds | Device |
| --- | --- | --- | --- |
| Server | Updates (`server`) | Crundi: version, Check, Update with its log, channel, release notes link, Restart. Claude Code: version, Check, Update | |
| | Configuration (`config`) | Projects folder, port, tunnel token and URL, data folder, Save. Telegram fields on an older server | |
| | Backup and restore (`backup`) | Status, storage with Test, passphrase, schedule, how many are kept, Save; backups with Restore and Delete; a run's progress; "waiting for you to leave" with Run now and Skip | |
| Claude | New chats (`chats`) | Permission mode, Auto-compact (per model) | |
| | System prompt (`prompt`) | Everywhere, This project | |
| | Skills (`skills`) | List by scope; Upload, New, Install from a link; a skill's page: Update, Rename, Copy or move, Download, Delete; its files: open, edit, new, upload, delete; synced ones shown or hidden | |
| | Usage and idle panes (`general`) | Keep the 5-hour window warm; close idle panes after | |
| Cru | Voice assistant (`voice`) | Sections of 2.2 | |
| | Kid mode (`kid`) | Everything of today's kid box. In place of a PIN field: "Uses your PIN", with Set or Change opening Access › PIN and PC lock | |
| Notifications | Notifications (`notifications`) | Channels: a switch each, Telegram chat ID, the browser's Allow and Test (web), the phone's check (Android). Then the 19 events (`factory` only when the server sends it): a row each with a select Always, When away, Never | |
| Access | Sign-in (`signin`) | Password and code, Telegram, Google, GitHub: each a row opening its form; test sign-in; copy the redirect address and the secret | |
| | PIN and PC lock (`pin`) | 2.3 | |
| | Signed-in devices (`sessions`) | This one first; Revoke, Sign out the others, Sign out | |
| | Phone app (`phone`) | Connect a phone (QR), push key: Save, Test, Remove; relay | |
| This device | This browser, This PC (`device`) | New line key; in the PC app: start with Windows or Linux, updates and channel, use as a worker with its folder | web, PC |
| | This phone (`device`) | Today's App settings: permissions, Voice assistant on this phone, fingerprint PINs, servers, notification check, about | Android |
| (last, no group) | What's new | Shows it again | |

A collaborator sees the pages the server lets them have, as today. An update waiting shows as a notice at the top of the list page and on `server`, and stays on the tab's mark.

### 2.2 Cru's page
One page with `ds-sect` heads, all setting rows: **Brain** (brain, model, effort, idle stop, brains compared) · **Voice** (voice with its filter, speed, volume, pause, screen closes after) · **Your voice** (enrol, test, forget) · **Admin mode** and **On its own** with Stop everything · **Spending limits** · **Keys** · **Tickers and triggers** · **Memory** (notebook with search, fresh conversation) · **On this device** (push to talk, Hey Cru with its training; Android: a row to This phone › Voice assistant). Kid mode and the PIN are pages of their own. Selects are `CrundiDS.select`; each of the vendor box ids (`#vs-…`) keeps its loader, only the markup it draws changes.

### 2.3 Access › PIN and PC lock
Same endpoints as today: `POST /api/voice/kid/pin`, `GET /api/lock`, `POST /api/lock/start`, `/unlock`, `/end`, `/auto`, event `pc-lock`. Shown when the server has kid mode, as today.

1. **PIN**: "Set" or "Not set"; Set or Change opens a form (4 to 8 digits, hidden, numeric). Off while kid mode runs, saying so. Under it, one line: "Opens the PC lock and ends kid mode".
2. **PC lock** (state as the row's line: "Unlocked", "Locked, screen visible", "Locked"): **Lock now** with a choice of two (Screen visible, Full), or **Unlock** when locked. Without a PIN both are off: "Set a PIN first".
3. **Auto lock**: a switch; on, two selects: after 1, 2, 5, 10, 15, 30, 60 min; Screen visible or Full.

Words that name the old place and change: W 5268, 5271, 5481, 5483; `src/webapp.js` 3768, 3795, 5971; `src/voice/settings.js:262`; `src/system-prompt` or guides if they name it (grep "PC lock"). Android's `settings/voice` link stays; the new route is `settings/pin`, used by Kid mode's row.

The lock screen itself (web, PC app, W 5438): `--bg0`, the time 64/300 Geist, a `ds-field` for the PIN, a 3 × 4 keypad of 64 × 48 default buttons, the reason in `--bad`; "screen visible": a strip at the foot, `--bg2`, `--line-2`. No gradients, no blur. The clock writes when the minute changes.

### 2.4 Kid mode card and Cru's kid note
One frame for both: `--bg2`, `--line-2`, radius 12, padding 12, `--shadow-float` (the card only), at most 460. First line: a 6 `--warn` dot (`--t3` when paused), "Kid mode is on" 13/500, and at the end a fold (`chevron-up` 24). Under it 12.5 `--t2`: "12 min, +15 added · Letters · paused". Then "Asking you: …" as a `ds-alert--info` when one waits, which opens it. Buttons `ds-btn--sm`: Pause or Resume, Add 15 min, End kid mode (danger; asks with `CrundiDS.ask` or `DsAsk`: "End kid mode on the kid screen now?"). A failure as a line in `--bad`. No yellow fill or edge.

| | Web | Android |
| --- | --- | --- |
| Card: 12 under the top bar, centred; not on the kid's device, not for collaborators | ✓ `kidCard` W 5373 | ✓ `KidCard.kt` |
| Folds to a pill (dot, "Kid mode", minutes) and back; kept while the app is open | ◆ | ✓ |
| First waiting question; the error in the card | ◆ | ✓ |
| Cru's note in Cru's own screen, because it covers the card | Cru floats or docks, the card stays over it: nothing to add; in Cru's full form on a phone the same note at the top ◆ | ✓ `KidOnNote` in `LiveScreen.kt:386` |

The "a note for you" message kid mode leaves in the inbox and its notification stay as they are.

### 2.5 Settings: what each client gains
| Feature | Web | Android |
| --- | --- | --- |
| All pages of 2.1 but those named here | ✓ | ✓ |
| Release notes link; the update's log | ✓ | ◆ |
| Phone app: QR for another phone, push key, relay | ✓ | ◆ (`QrCode.kt`) |
| Voice filter (All, British, Male) | ✓ | ◆ |
| Save for all spending limits, and for all keys, at once | ✓ | ◆ |
| Kid talk and overnight controls while kid mode runs: usable | ✓ | ◆ |
| Copy the authenticator secret, open the authenticator | ◆ | ✓ |
| Stop waiting on a sign-in test | ◆ | ✓ |
| Questions before Revoke, Sign out | ◆ (press again today) | ✓ |
| New line key, push to talk, Desktop app, PC as a worker | device | |
| Wake word plans, side key, phone voice, bubbles, live card, ring time, fingerprint PINs, paired servers | | device |

Native controls to replace on the web: `<select>` W 4764, 5221, 5222, 5272 to 5274, 15728, 15820, 16174; `confirm()` W 2900, 3167, 3295, 3320, 4887, 5112, 5349, 5351, 5392, 5507, 5706, 15635, 15949, 16012, 16018, 16068, 16288, 17517, 17547, 17602; `alert()` W 3991. Android: `AlertDialog` in `SettingsActivity.kt:186`.

## 3. The tabs
"Desktop" is the tab at its full width; a workbench panel follows its own width (1.1). Phone is 390.

### 3.1 Notes
**Desktop** `ds-cols`: pages (300) with search over them, New page, Trash at the foot; the page at the right in a 720 column. Bar over the page: its title as the crumb, saved state in words ("Saved", "Saving…", "Offline, kept here"), text size, "…" (Move to trash, Copy as Markdown). **Phone**: list, then page with Back; the format keys over the keyboard. In a pane: page picker in the panel's header, as today. Block handles and folds as today, in `--t3`, only on hover or focus. Text 14/1.6, headings 20, 16, 14 at 600; code `ds-pre`; a quote with a 2 `--line-2` bar. Trash: rows with Restore and Delete for good.

| Feature | Web | Android |
| --- | --- | --- |
| Search, new, trash, 11 kinds of block, Markdown shortcuts, inline marks, links, tables, code copy and wrap, autosave with offline retry, conflict copy, live reload, drop text in, one page a pane | ✓ | ✓ |
| **Nesting and folding.** Android's `NoteBlock` has no `level` or `folded`, so **saving a nested page on the phone flattens it**. First: keep both fields through a save (a test), then draw them, with Indent and Outdent in the block's menu | ✓ | ◆ |
| Reopens the last page | ✓ | ◆ |
| Move to trash from the page and from the row's menu | ◆ page | ✓ |
| Drag a block to its place; several blocks selected: copy, move, delete | ✓ | ◆ by hold; a selection bar |
| Block to a chat | drag | ◆ the menu's "Send to a chat", and a drag inside the workbench |
| Copy as Markdown | ✓ | ◆ |
| Slash menu filters while typing; the full language list | ✓ | ◆ |
| Marks shown while editing | ✓ | ◆ if the field can carry it without rewriting the editor; else Markdown source stays and the builder says so |
| Text size in the tab too | ✓ | ◆ |

Icons in place of glyphs (V notes 344 to 354, 539, 545, 576, 579, 656, 1174, 1326 to 1330, 1767); `ds-check`; `confirm` 1751.

### 3.2 Mindmap
Bar: search with its count, project filter (a button with a menu of ticks, one for each project; today's chips), "Show finished", Media, zoom out, zoom in, Fit, help (`?`), Add. Canvas `--bg0`, no dot pattern. A node: `--bg2`, `--line`, radius 8, 8 by 12, 13; selected `--line-2` with the 2 `--accent` outline; lines 1 `--line-2`; found by search `--accent` edge, the rest at 40%; about to be deleted `--bad` edge, still. Meta under a node: `ds-tag` and icons 12, never emoji. Details: desktop a 320 column at the right of the map; phone a sheet: the text, notes, links, media, scope, Move, Delete. Phone: tap selects, tap again edits, hold drags; the selected idea's actions in a 44 bar at the foot.

| Feature | Web | Android |
| --- | --- | --- |
| Add and edit in place, notes, link and unlink a task, scope, collapse, filter, pinch zoom, drag to nest or reorder | ✓ | ✓ |
| Keyboard walking (O6) | ✓ | device |
| Add several in a row; the add box under every open idea | ✓ | ◆ |
| Media: strip in the details, attach, the map's own media | ✓ | ◆ |
| Inherited project's mark; "3 hidden" | ✓ | ◆ |
| Drop on empty map for the top level | ✓ | ◆ |
| Help in the tab too, true on touch | ✓ | ◆ |
| Move picker; zoom buttons and Fit; open the linked card's board; child count and edited time; "and its 4 ideas" when deleting | ◆ | ✓ |
| Idea to a chat | drag | ◆ menu |
| Live update inside a workbench pane | ◆ (W 12365) | ✓ |

Native and glyphs: `<select>` W 2467; `confirm` 20455; emoji W 19456, 19575 to 19594, 20215, 20232, 20257, 20465 to 20473, 20506. The link picker becomes a `CrundiDS.form`-sized dialog with search and `ds-tree`.

### 3.3 Media
Bar: kind segment (All, Pictures, Videos, Audio, Files; a select under 560), search, scope (This project, All), Upload. Grid: tiles 160 at least, square picture on `--bg0`, radius 8, name 12.5 and size 12 mono under it; phone three across, 8 apart. No tile buttons: the tile opens the viewer, its menu has Download, Copy path, Go to the card or idea, Delete. Viewer: the one of Files (7b F10: zoom and pan) with name, size, where it is linked, previous, next. Dropping files uploads.

| Feature | Web | Android |
| --- | --- | --- |
| Many at once, search, kinds, scope, download, copy path, delete, live, pictures, PDF, video, audio | ✓ | ✓ |
| Go to the card or idea it is linked to | ✓ | ◆ |
| One card's or idea's media alone; upload onto an idea | ✓ | ◆ |
| Upload while All is shown: says which project, the open one | ✓ | ◆ |
| Zoom; size and link in the viewer; "Uploading 2 of 5" | ◆ | ✓ |

### 3.4 Widgets tab
Restyled in phase 6. Left: the Checks pictures (V widgets 82 to 84, 155, 1300 to 1326) on `wf-` classes; Android gains a check opened large and the words on how many project files a global widget still reads.

### 3.5 Schedule
Bar: project filter, Add. Rows: `ds-lrow` with a 6 dot (`--ok` on, `--t3` off), name, "Every weekday at 09:00", under it what it does and the prompt's first line, the project as a tag when all are shown, a switch, "…" (Edit, Delete; when called: Copy the address). Editor: a page (`--form`), not a modal, on both: Name · When (segment: Once, Repeats, When called) with its fields · Conditions as rows with "Add a condition" · Does (segment of four) with its fields · an "On" switch; Save in the foot, Cancel is Back.

| Feature | Web | Android |
| --- | --- | --- |
| Four actions, three kinds of when, model, effort, mode, session, folder, conditions, webhook with new address and secret, ongoing chat, checks before saving, live | ✓ | ✓ |
| The background chat's line (blank today: no `chat` in `schedActionSummary`, W 21034) | ◆ | ✓ |
| Prompt in the row; On in the editor; only the actions a webhook can do | ◆ | ✓ |
| Address and secret hidden, with an eye and Copy | ◆ | ✓ |
| "Start a new one" says "Starts when you save" and does so then | ◆ | ◆ |
| Project by its name; the folder's hint; system date and time dialogs | ✓ | ◆ |

Native: W 21159 to 21281 (`<select>`), 21415, 21445 (`confirm`). Android's form keeps `Webhooks.kt`, already new.

### 3.6 Services
Bar: "3 of 7 running", All projects (a segment when a project is open), Add. No machine strip: Info has it. Each service a `ds-lrow`: dot (`--ok`, `--warn` starting, `--bad` failed, `--t3`), name, command mono 12, at the right CPU and memory with their 48 wide lines, Start or Stop, "…" (Restart, Port, Logs, Delete). It opens its page (the right column from 760): figures, address, exposure as four options (Off, Tunnel, Subdomain, Path) with the name and Public, containers by name, log (last 100, stderr `--bad`), "Added by Ana" for a collaborator's. Under the list: Forwards, not tied to a service, each with address, Copy, project (select), Remove. Register: a form.

| Feature | Web | Android |
| --- | --- | --- |
| Start, stop, restart, delete, register, usage lines, port, exposure, open the address, log | ✓ | ✓ |
| All projects with one open; running count; state followed live; stderr marked | ◆ | ✓ |
| Containers by name; why Subdomain is off, on the greyed option; the other forwards here | ✓ | ◆ |
| Asks before removing a forward or making one public | ◆ remove | ◆ remove |
| Collaborator: "Sent to the owner" is a notice, not an error, for a service, a tunnel and a forward (202, `pendingApproval`) | ◆ service (W 14948) | ◆ tunnel, forward (`Rpc.kt:33`) |
| Who registered it (`byCollaborator`) | ◆ | ◆ |
| Open log, form and typed names kept through a refresh | ◆ | ✓ |

Server, small: a collaborator's `tunnelPort` is left out of the approval (`src/webapp.js` 7325); carry it and show it in the detail. Native: W 13739, 14805, 14898.

### 3.7 Docker
Bar: segment Containers, Stacks, Images, Volumes, Networks, Forwards, System (select under 700), filter, Prune in "…". Rows `ds-lrow`; a stack folds its containers (`ds-tree`). A container's page: Overview, Logs, Stats, Shell, Inspect as a segment; its actions in the bar. Jobs: a `ds-pre` drawer at the foot (phone: a sheet that can be put away while it runs).

| Feature | Web | Android |
| --- | --- | --- |
| All lists, disk use, prune, pull, job output, counts, filter; a container's overview, stats, inspect, start, stop, restart, pause, kill, rename, remove, shell | ✓ | ✓ |
| Not installed: no tab | ✓ | ◆ |
| Engine version | ◆ | ✓ |
| Refresh on System; forwards with filter and count; address chips on containers and ports; add a forward from a port; remove all orphaned; a name opens its container; a stack's images and ports; a volume's folder; the filter marks matches in a log; a log read once without a socket; output that does not block | ✓ | ◆ |
| A forward's project | ◆ | ✓ |
| Follow off only stops the scrolling | ✓ | ◆ |

Shell on Android stays by line with its key row (its terminal is the workbench's; use that view if it takes the socket as it is).

### 3.8 Homepool
Bar: segment Networks, Access, Activity (Requests first with a count when any wait), Add. Networks: a card each with its nodes as rows (dot, name, address, mobile data as `ds-mline` of its cap, switch, "…": Rename, Move to, New key, Remove). Access: rows with who, through which exit and its state ("up", "using the server", "none"), slots, expiry; "…" Edit, Off, Revoke. A request: `ds-card--warn` with Approve, Change, Refuse. Activity: `ds-pre`. This device as a node: the first card, with its switch.

| Feature | Web | Android |
| --- | --- | --- |
| Networks, nodes, keys, requests, activity, the pool bridge, this device as a node | ✓ | ✓ |
| Rename a node; mobile data of its cap; all three exit states; data today and waiting in the summary; an exact expiry | ✓ | ◆ |
| Opens on Requests when one waits; slots; quick expiries (1, 7, 30 days, never); Share the setup | ◆ (Share: Copy) | ✓ |
| Kind fixed after making; new secret and port block for software only; what a chat's or project's key is for | ✓ | ◆ |
| Start on boot, Wi-Fi only, mobile cap, permissions | | device |

Native: V homepool 224, 281, 422, 439, 442.

### 3.9 Workers with storage
The web's builder decides the details and writes them in `docs/design-system.md`; Android matches that. Its shape: **list** (dot, name, kind in words, what it is doing, labels as tags, "142 GB in 12 copies") and Add a PC; **a worker's page** with sections Now (jobs with log and Cancel), Storage, Settings (four switches, away minutes, labels), Tools, Log, History; "…" Terminal, Rename, Join again, Revoke, Remove.

**Storage** (capability `worker-storage`; `specs/workers-protocol.md` 1061 to 1417; owner only, `POST /api/workers`): opening it asks only for `worker-storage-status` and shows the last report at once with "Measured 3 min ago"; Measure again sends `worker-storage` (a scan); news arrives as `worker-storage` on the socket or SSE (W 11593 must pass it on). Disk free of total, Crundi's total. Copies by project, the biggest project first, in each the shared clone, the jobs' copy, then the chats by last use: title, project, kind, size (cache apart), last used, what holds it ("In use", "Has work not brought back", "Work unknown"); tick several. Clean: the chosen copies, stale ones (days, finished), caches, own temp. A copy with `work` `yes` or `unknown` asks for **its name typed** (`confirm`); several at once are each ticked by name instead (the Director's ruling 25); folders the server has no record of are among those. Results by item in the server's refusal words. States: never looked, looking, failed, offline with an old report, needs an update (`note`), cleaning, nothing to clean.

| Feature | Web | Android |
| --- | --- | --- |
| List, labels, join code, rename, switches, away minutes, jobs, tools, PC log, history, revoke, join again, remove, terminal | ✓ | ✓ |
| Storage and cleanup | ◆ | ◆ |
| Codes still waiting; Copy on a join-again code; online first; battery, idle, joined, cores, disk, Claude signed in | ◆ | ✓ |
| Kind in words; a terminal that stays when leaving the page | ✓ | ◆ |
| Typed names and labels kept through a push | ◆ | ✓ |

### 3.10 Browsers
Bar: address field, Runs on (when there are two places), device (select of 16), Open. Each browser a card with its picture (16:10, on `--bg0`), title, address, alias, size, console lines, a tag where it runs; opens the drawer or enlarges the picture; "…" Go to, Screenshot, Close. Desktop two or three across, 300 at least; phone one.

| Feature | Web | Android |
| --- | --- | --- |
| Open with a device, runs on, go to, screenshot, close | ✓ | ✓ |
| Device and address kept through a refresh; Enter opens; alias, size, console lines; asks before closing; loading and Retry; `localhost:3000/x` gets http | ◆ | ✓ |

The browser drawer (`V/crundi-browser-drawer.js`, desktop app): the same features, its bar on `ds-ib`, `ds-field--28`, `CrundiDS.select` (284, 286, 298, 1340), `CrundiDS.ask` (1111, 1442), its CSS (95 old reads) in `D/browsers.css`. Android's `Browser.kt` (the pane): its bar on `Ds`.

### 3.11 Secrets, the prompt, the lock
Bar: search from 8 secrets up, Add. Waiting requests first in a `ds-card--warn`. Rows: `key` icon, name mono, description, "2 days ago", tag "Old PIN" or "Old lock"; the eye, copy, "…" (Edit, Delete). Revealed: the value in a `ds-pre` under its row, hidden after 30 s and on leaving. Add and Edit: a form (name, value `secret` of several lines, description, PIN or passphrase). The floating request card: `--bg2`, `--line-2`, `--shadow-float`: who asks, the command in `ds-pre`, name and warning, PIN, "Allow for this chat" with a duration select, Reject and Allow. The PIN dialog: six dots that fill, one field, numeric; Esc and a press outside cancel (a request stays waiting). Lock and upgrade dialogs: `CrundiDS.form`.

| Feature | Web | Android |
| --- | --- | --- |
| Reveal, copy, edit, delete, old locks and their upgrade, requests, the tab's count, the floating card | ✓ | ✓ |
| A PIN for a new secret on an older server; age; the command and warning on the tab's card; dots; Esc | ◆ | ✓ |
| Several lines in a value | ✓ | ◆ |
| The card ready to answer at once (first one armed) | ✓ | ◆ |
| Fingerprint, in the tab's PIN dialog too | | device ◆ |

Native: W 19358; `V/crundi-chat-secrets.js` about 143. `V/crundi-secret-lock.js` keeps its functions.

### 3.12 Info
Sections: **Now** (tiles: CPU with cores as thin bars, memory, disk, swap, load, traffic, each with a line; uptime in the bar) · **This server** (`ds-kv`: project, status, tunnel, addresses, host, system, processor) · **Reclaim space** · **Collaborators** · **Forwards** (rows, "Add") · **Log** (`ds-pre`, live, Copy, "Open" full page). From 1100 two columns: Now and Log left, the rest right.

| Feature | Web | Android |
| --- | --- | --- |
| Live figures, project, tunnel, host, uptime; collaborators: sandbox and its set up, invite, passcode shown once, new passcode, revoke, restore, remove | ✓ | ✓ |
| Network addresses; what a reclaim removes, by name; tasks that cannot run, greyed with why | ✓ | ◆ (the model lacks the names) |
| System row; the Forwards section | ◆ | ✓ |
| Collaborator: extend, merge, limit and its reset, take away a site, set up Git where there is none | ✓ | ◆ |
| Ask before revoke, before sandbox set up | ◆ revoke | ◆ set up |
| Log: all of it, with times, live | ✓ | ◆ |

Remove says, on both: "Their access ends and their working copy is deleted: what they did not commit is lost. Commits not merged yet stay on their branch." Native: W 14127, 14233, 14244, 14315, 14321 and `prompt()` 14289, 14302. `×` 14194.

**Usage** (opened from the meters, W 5890 to 6259, 4204 to 4475): Android's is new; the web's modal becomes the same: `shl-usage` with `ds-seg` for window and range, chart lines 1.5 in `--series-*`, the legend. Android gains the read-out under a finger. The lines draw in on both clients (O5).

### 3.13 Inbox and approvals
Web layout and copying are Web chat's now; Android matches. `ds-cols` (threads, the open one); phone one at a time. A message: 13/1.6 as Markdown, kind and time over it 12 `--t3`, pictures, files. **Copy**: a button on each message (`copy` 24; phone: in its foot, always there) copies the whole message as plain text in reading order: marks removed, "• " and numbers kept, one line a row for tables, code as it is, links as words and address; toast "Copied". Long press selects text (Android: `SelectionContainer`; the message's menu moves to its "…"). Both follow one fixture, `scripts/fixtures/plain-text.json` (Markdown in, text out; Web chat writes it): headings, nested bullets, numbers, inline code, a code block, a table, a link, an emoji, CRLF.

| Feature | Web | Android |
| --- | --- | --- |
| Threads, unread, read one or all, delete a thread or message, open its chat, live, opened at a message | ✓ | ✓ |
| Copy; selecting text | ◆ copy | ◆ both |
| Markdown; Open for an item's link; pictures in the viewer with save; Refresh; failed with Retry; delete a thread from the list | ◆ | ✓ (swipe stays too) |
| "Not kept" on media that is gone | ✓ | ◆ |
| `stamp(at, now)` with now from outside, the today stamp drawn in the pictures (`Inbox.kt:481`) | | ◆ |
| Share a file, the bubble | | device |

Approvals (the shield; frame new since phase 2): Android's rows (`ui/chats/Approvals.kt`) and its question before Clear all when some would be declined ◆, and the result in words ("Merged") ◆.

## 4. Old screens around the tabs (D1)
Same behaviour, on `ds`: sign-in, first-run set up and restore, the collaborator's passcode (centred 360 column, the mark, `ds-field`, one primary, providers as default buttons; no glow); start-up (the mark on `--bg0`); add project, import, app sign-in (`CrundiDS.form` size); update and version notices (`ds-alert` in a float); download tray (`--bg2`, `ds-mline`); What's new (V whatsnew's frame only; the steps of released versions keep their own tokens from `src/whatsnew.js`); Connect a phone; Bring changes back (`pcp`, web and compact page; Android `PcPull.kt`). Android twins: `PairScreens.kt`, `ScanScreen.kt`, `WhatsNew.kt`, `AlertActivity.kt`, `VoiceSettingsActivity.kt`, `WakeTrainActivity.kt`, `CruSpeaker.kt`.

## 5. The old names go
### 5.1 Web
Reads today outside widgets: W 1,027 (CSS about 900, the rest inline styles), drawer 95, docker 130, notes 106, homepool 66, workers 57, pc-pull 38, widgets 36, whatsnew 26, phone 23, secret-lock 20, `src/chat-page.js` 6. Each part owner removes those of its files and ranges, **with the rules themselves**. Shared old classes go when their last reader does; the last one to leave deletes the rule, and Web shell sweeps:

`.svc-*` (Settings, collaborators, Services, Browsers) · `.kanban-btn`, `.kanban-toolbar` (Settings, Backup, Secrets, Mindmap, Schedule) · `.info-section`, `.info-row`, `.services-empty`, `.seg-pref` (Info, Settings, Browsers, Schedule, Services) · `.bk-in`, `.sm-*`, `.im-*`, `.stat-*`, `.docker-tab`, `button.primary` (Skills, Backup, Schedule, the text and link dialogs, Docker, Homepool, Workers).

**Last, Web shell, after every other web part is joined**, in this order:

1. `grep` for each name over W, V, D, `src/chat-page.js`; what is left is fixed or named to its owner.
2. `body`: `background: var(--bg0)`, Geist 13/1.5, `--t1`; the two glows, the sign-in and start-up glows (W 138, 159), the "polish pass" (W 1960 to 1985), `backdrop-filter`, `input:focus` ring and gradient primaries go. Scrollbars: `--line-2`, hover `--t3`.
3. `:root` loses the old block; `--accent` and `--mono` take the new values there; `.ds` keeps its type rules and loses the aliases. The class `ds` stays (removing it from every root gains nothing now); note it in `docs/design-system.md`.
4. **Widgets keep theirs**: `src/widget-runtime/kit.css` already sets the old names in a frame; add `--accent-deep: var(--brand-2)` and `--amber: var(--brand-warm)`, which today reach a frame only from the page's block. `guideTokenLines` must list the same names as before (`scripts/test-widgets.mjs`). `src/whatsnew.js` keeps its own list.
5. `scripts/test-design-system.mjs` T1, T2, T4, T7, T11: from "the old value stays" to "no old name on the page's block; a frame still has all 34 less the two layout sizes; no `var(--old)` in W, V (but released What's new steps) or D". `src/style-page.js` drops its old table.

### 5.2 Android
Read today: `CrundiColors`, `CrundiType` or `Dimens` in about 70 files, `ui/components` in about 80 (many only for `errorText` and its kin).

- **Stay, moved**: `ErrorText.kt`'s functions are already in `api`: change the imports. `Markdown.kt`, `Code.kt` (highlighter), `Motion.kt`, `OwnScroll.kt`, `ClaimTouches.kt` stay on `Ds` values, in `ui/ds` or where they are.
- **Go**: `Bars`, `Buttons`, `Dialogs`, `FadeEdges` (does nothing), `Inputs`, `States`, `Surfaces`; `PlanningLegacy.kt`; what is left of `OpsCommon.kt`; `ui/theme/Colors.kt`, `Type.kt`, `Dimens.kt`. `NotBuiltYet.kt` if nothing opens it.
- `Theme.kt`: `CrundiTheme` sets Material's scheme, type, selection and content colour from `DsColors` and `DsType`.
- `DsColors.kt` and `DsType.kt` read the old objects in two or three places: their own values first.
- A test like `PlanningSourceTest` over all of `A`: no import of the old objects or `ui.components` (but those that stay).
- The last step is Android 1's, after both Android parts are joined.

## 6. Parts
### 6.1 Who owns what
A range is of W at the base; markup and CSS lines go with their JS. The click switch (W 17320 to 18016) is edited by each for its own `case`s only. `package.json`'s `check:steps` is one line: at a join keep both sides.

| Part | Files and ranges | Then |
| --- | --- | --- |
| **WS** Web shell | Round 0 (1.2). `D/settings.css`, `kid.css`. W: 134 to 310, 1058 to 1067, 1082 to 1215, 1264 to 1282, 1295 to 1335, 1474 to 1483 (update notices), 1954 to 2114; markup 2116 to 2260, 2396 to 2430; JS 2875 to 3407, 3571 to 4190, 4489 to 5712, 12466 to 12595, 13451 to 13551, 15504 to 17190, 17502 to 17650 (Settings' cases). V: `crundi-phone.js`, `crundi-whatsnew.js`; the kid note in `crundi-voice.js`; words in 2.3 | 5.1, last |
| **WC** Web chat | Services sandbox, Inbox (now). `D/inbox.css`, `secrets.css`, `browsers.css`, `info.css`. W: 332 to 406, 527 to 619, 923 to 984, 1043 to 1057, 1068 to 1080, 1424 to 1473, 1484 to 1547, 1913 to 1952; markup 2433 to 2445, 2528 to 2567; JS 4204 to 4475, 5890 to 6259, 11700 to 11997, 13916 to 14581, 14962 to 15146, 15388 to 15503, 19049 to 19365, 20933 to 20983. V: `crundi-secret-lock.js`, `crundi-chat-secrets.js`, `crundi-browser-drawer.js`. `src/webapp.js` 7325; `src/chat-page.js` | |
| **PB1** PC builder 1 | Workers (now). `D/workers.css`, `services.css`, `docker.css`, `homepool.css`. W: 477 to 482, 842 to 922, 985 to 1041, 1229 to 1231, 1283 to 1294; JS 11588 to 11600 (worker news), 13693 to 13915, 14583 to 14961, 15147 to 15233. V: `crundi-workers.js`, `crundi-docker.js`, `crundi-homepool.js`, `crundi-pc-pull.js` | |
| **PB2** PC builder 2 | `D/notes.css`, `mindmap.css`, `media.css`, `schedule.css`. W: 821 to 836, 1337 to 1422, 1549 to 1911; markup 2392, 2447 to 2526; JS 8697 to 8836, 12344 to 12370 (their events), 18812 to 19048, 19366 to 20931, 21011 to 21480. V: `crundi-notes.js`, `crundi-widgets.js` (Checks) | |
| **A1** Android 1 | Round 0 (1.2). `ui/operations/{Settings,SettingsMore,Backup,Skills,SignIn,WhatsNew,Secrets,SecretLock,SecretPrompt}.kt`, `SettingsActivity.kt`, `ui/pair/*`, `ui/inbox/*`, `ui/browser/*`, `voice/{CruSettings,KidSettings,KidCard,LiveScreen,VoiceSettingsActivity,WakeTrainActivity,CruSpeaker,CruReplyMedia}.kt`, `AlertActivity.kt`, `ui/nav/*`, `ui/shell/*` | 5.2, last |
| **A2** Android 2 | `ui/operations/{Workers,Services,Forwards,Docker,DockerContainer,Homepool,HomepoolShare,Info,Usage,UsageChart,OpsCommon,Ansi,QrCode}.kt`, `ui/planning/{Notes,NoteText,MindMap,Schedules,PlanningLegacy}.kt`, `ui/workspace/media/*`, `ui/panels/*`, `ui/workspace/terminal/*`, `ui/workbench/*`, `ui/chats/*` (Approvals, PcPull, LiveEmbed, ImageViewer, AudioCard, MediaPlayer, Common, Chat, the rest), `api/{Operations,Workers,Homepool,Planning}Api.kt` and models, `Rpc.kt` | |

`SettingsMore.kt`'s MachineGroup and ReclaimGroup move to `Info.kt` (A2 first; A1 then deletes them with the two pages). Each web builder writes its tabs in `docs/design-system.md` under Patterns, a few lines each.

### 6.2 What waits for what
WS round 0 before PB2, and before WC's and PB1's second tab. A1 round 0 before A2. A2 takes Workers after PB1's is joined; A1 takes Inbox after WC's (fixture and layout), and Settings side by side with WS from section 2. 5.1 and 5.2 after everything.

### 6.3 Order
- **Step A**: round 0; Workers with storage; services sandbox and Inbox; Settings, PIN, kid card; Secrets; Notes; on both clients. The early look is here.
- **Step B**: Services, Docker, Homepool, Browsers, Info, Usage, Mindmap, Media, Schedule, the Checks; section 4; then the old names.
- UAT once over all of it, one fix round, the owner's try. The final check walks every tab, the sign-in and the drawer for anything left in the old style, and lists it.

## 7. The try's seed
`scripts/seed-tabs-try.mjs <dataDir> <alias> <tryFolder>` (new; PB2), run by `owner-try.sh up` with an alias, guarded by `try-guard.mjs`, before the server starts; a second run changes nothing. In the project `<alias>`:

- Notes: 5 pages (one nested three deep with folds, a table, code, a to-do list, a long one), one in the trash. Mindmap: 30 ideas over 4 levels, notes, links to seeded cards, one with a picture. Media: 6 files, two linked.
- Schedule: once, weekday, when called, a background chat; all **off**.
- Services: a small Node server on a free port 4700 to 4799 that also writes to stderr, one that fails, one stopped; none started, none exposed.
- Inbox: 4 threads, 12 messages; one with headings, nested bullets, code and a table for Copy; one with a picture, one "not kept", unread ones from today.
- Secrets: 3, with the PIN 123456 (said in the notes). Skills: 2. A worker: a record that is offline with a last storage report holding each kind of copy (in use, work, unknown, clean); the notes say how to add his own PC.
- Homepool, Docker, Browsers use what is there; the notes say so. Never the live server's data, tokens or services.

## 8. Tests
Only what a change touches; `npm run check` and the Android suite once, on the final tree. A result someone in the run has for the same code is reused and named.

| Test | Holds |
| --- | --- |
| `test-tabs-css` (there) | Prefix, no old name, no own colour, no animation in each `D/<tab>.css` |
| `test-design-system` | The new shared parts; 5.1 at the end |
| `test-tabs-ui` (new; WS makes the frame, each adds its tabs) | Headless Chrome, skipped loudly without one, on fixtures at 390, 700, 1280: no sideways scroll; no native `select`; `window.confirm`, `prompt`, `alert` never called; two polls with the same answer change nothing in the DOM; typed text and scroll survive a refresh; `getAnimations()` empty at rest; Back one step up |
| `test-inbox`, plain text | The fixture of 3.13; Android's `InboxTest` reads the same file (copied to its resources, line endings normalised) |
| `test-service-sandbox` | A collaborator's service cannot open the Docker socket (real, where bubblewrap is; skipped loudly elsewhere) |
| Settings | Every id of 2.1 opens; the PIN page calls only the endpoints of 2.3; nothing under Cru holds the PIN |
| `test-workers-storage` | The client's side: name typed for `yes` and `unknown`, each refusal's words |
| Android units | `level` and `folded` survive a save; `pendingApproval` is not an error; reclaim names; `stamp` today and yesterday; the new endpoints' shapes; the source test of 5.2 |
| Android pictures | Each page of 2.1 and each tab at 390 and 1280 dp: full, empty, failed |

Windows: normalise CRLF, set `USERPROFILE` beside `HOME`, no bubblewrap.

## 9. Done when
- Every todo of the three cards: tabs restyled (3), worker storage with the name typed for unknown folders (3.9), Inbox copy and `stamp()` (3.13), PIN in Access and kid mode pointing there (2.3), kid card and note framed (2.4), old names gone while widgets keep theirs (5.1, its test, and a widget of today looked at), services sandbox (its test).
- UAT, tab by tab at 1920 and 390, web beside Android; every ◆ is a row to check, every ✓ still there.
- Nothing drawn while idle (1.3), in review. The suites once on the final tree; Windows as in 8.

**What's new** (`V/whatsnew/next/`): worker storage and cleanup; copy in the Inbox; the PIN's place. Not the restyle, not the fixes.
