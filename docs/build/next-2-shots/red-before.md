# Phase 2: the tests that failed before the fixes (Web and server builder)

Each test was run once on the code before the change: a copy of HEAD `2d5f33f4` (`git archive`) with only the
new test added, and then on the change. The lines below are what the old code gave.

## D: the kid screen shows where it is (server)

`node --no-warnings scripts/test-kid-screen.mjs` on HEAD with only `src/voice/kid-screen.js` added (the rest of the
test needs it to load). Then it crashed on the missing `screen`. On the change: all passed.

```
FAIL start_kid_mode with no PC client: says so, not started
FAIL its note says which device shows it {"ok":true,"started":true,"note":"Kid mode is on. Say a short goodbye to the owner; the kid screen takes over."}
FAIL the phone's "Start kid mode on the PC" with no PC client: refused, with the words {"status":200,"d":{"ok":true,"on":true,"since":1798504442253,"pinSet":true,"by":"settings","paused":false,"extraMinutes":0,"playing":"","asks":[]}}
FAIL and kid mode is not on
FAIL from the phone: the PC client used last shows it, named
FAIL the PC clients hear it on /ws (kid-mode) with screen
FAIL GET /api/voice/kid has it
FAIL kept with kidMode on disk, so a restart keeps it
```

## A: tabs show their own page (Android) and B: the bubble's menu has ways out (Android)

`./gradlew :app:testGithubDebugUnitTest --tests '*NavigatorTabsTest' --tests '*ChatMenuWaysOutTest'` on HEAD's
`android/`. The navigator test there uses only the old API (`to`, `area`, `chat`). 11 tests, 10 failed; on the change:
all passed.

```
FAIL ChatMenuWaysOutTest > systemBackClosesTheMenuNotTheBubble
     java.lang.AssertionError: back closes the menu expected:<1> but was:<0>
FAIL ChatMenuWaysOutTest > itsCloseInTheHeadClosesIt
     java.lang.AssertionError: Failed to inject touch input.
FAIL ChatMenuWaysOutTest > backFromTextSizeGoesToTheMenuFirst
     java.lang.AssertionError: Failed: assertExists.
FAIL ChatMenuWaysOutTest > aStripOfScrimIsLeftAboveToTap
     java.lang.AssertionError: at least 56 of scrim above the sheet, was 9.0.dp
PASS ChatMenuWaysOutTest > theRowsScrollToTheLast
FAIL ChatMenuWaysOutTest > theChatsOtherSheetsHaveTheSameWaysOut
     java.lang.AssertionError: a strip of scrim above it, was 16.0.dp
FAIL ChatMenuWaysOutTest > theGrabHandleDraggedDownClosesIt
     java.lang.AssertionError: expected:<1> but was:<0>
FAIL NavigatorTabsTest > kanbanInboxKanbanShowsKanban
     org.junit.ComparisonFailure: expected:<[kanban]> but was:<[inbox]>
FAIL NavigatorTabsTest > appSettingsOverTheWorkbench
     org.junit.ComparisonFailure: expected:<[workbench]> but was:<[settings/device]>
FAIL NavigatorTabsTest > aNotificationsChatOverKanban
     org.junit.ComparisonFailure: expected:<[kanban]> but was:<[chats/chat/{chatId}?card={card}]>
FAIL NavigatorTabsTest > workbenchInboxWorkbenchShowsTheWorkbench
     org.junit.ComparisonFailure: the Workbench tab shows the Workbench expected:<[workbench]> but was:<[inbox]>
```

## The What's new tour (T1 to T17 of docs/build/next-2-review/tour.md)

`node --no-warnings scripts/test-whatsnew-tour.mjs` on HEAD's frame and art. On the change: 16 of 16 passed. (The
pointer check of the new step came later, so it is not in this list.)

```
PASS  the page opens at 1440
FAIL  T13: while the tour is up a sideways swipe cannot take the browser Back, and after it closes the page scrolls as before
FAIL  T14: the page under the tour is inert while it is up: focus cannot reach it
PASS  T14: closing gives the page back, and what was inert before stays inert
FAIL  Next has the focus when the tour opens where there is a pointer that hovers (here: none, so no focus)
PASS  the desktop keeps its dots beside the count
FAIL  T1, T2: in the art of chat-modes, chat-model-menu, chat-long-messages-fold no text is drawn over other text or out of the stage, from 10% of its run to its end
FAIL  T4: step 9's first bubble stays whole inside the phone through the run (its top below the phone's)
FAIL  T3: under reduced motion no step's art moves
PASS  the page opens at 390 (touch)
FAIL  T15: on a touch screen the tour opens with no focus ring on Next
FAIL  T16: on a phone the art's window ends where its stage does (no empty band under it)
FAIL  T17: a phone shows the count ("3 / 42") over the buttons in place of more than 12 dots
PASS  T17: a short tour on a phone keeps its dots
PASS  360 x 640: the art's window fits its row, its stage whole and no band under it

9 FAILED, 6 passed
```


# Round 2: findings F21 to F34

As before: each new test was run on the code before the fix, then on the fix. This time that code is HEAD `037b2582`,
copied with `git archive` and given only the new tests.

## F26, F27, F28, F29: Android (NavigatorLinksTest, SheetWaysOutTest, ChatFoldTest)

`./gradlew :app:testGithubDebugUnitTest` on HEAD's `android/`, with only the new tests added. The new tests leave
out `projectChanged`, which is new, and their link goes through `nav.to`, as HEAD's links did. 19 tests, 10 failed.
On the fix, every one passes.

```
PASS ChatFoldTest > openedItStaysOpenThroughAnUpdate
PASS ChatFoldTest > claudesAnswersNeverFold
FAIL ChatFoldTest > itFoldsExactlyWhenDrawnOnMoreThanTenLines
     java.lang.AssertionError: folded exactly when drawn on more than 10 lines; wrong in 18 of 1053: [w=306dp words=63 drawn=10 folded=true, w=306dp words=64 drawn=10 folded=true, w=326dp words=65 drawn=10 folded=true, w=326dp words=66 drawn=10 folded=true,...
PASS ChatFoldTest > theWholeTextIsThereToCopy
PASS ChatFoldTest > drawnLinesNotCharacters
PASS ChatFoldTest > tenLinesStayWholeElevenFoldToSix
PASS ChatFoldTest > theControlIsAButtonToAFinger
FAIL SheetWaysOutTest > aSheetWithCancelOfItsOwnHasNoSecondClose
     java.lang.AssertionError: 56 of scrim above it, was 9.0.dp
FAIL SheetWaysOutTest > aPopoverOnAPhoneLeavesAStripAndHasAnX
     java.lang.AssertionError: 56 of scrim above it, was 9.0.dp
PASS SheetWaysOutTest > theSharedSheetFollowsTheFinger
FAIL SheetWaysOutTest > aMenuSheetLeavesAStripToo
     java.lang.AssertionError: 56 of scrim above it, was 9.0.dp
FAIL SheetWaysOutTest > aTallFormSheetLeavesAStripAndHasAnX
     java.lang.AssertionError: 56 of scrim above the sheet, was 9.0.dp
FAIL SheetWaysOutTest > theChatsMenuFollowsTheFingerAsTheSharedSheetDoes
     java.lang.AssertionError: the menu moves with the finger: 120 px less the touch slop, was 54.0
FAIL NavigatorLinksTest > afterALinkToAnyTabFromAnyTabEveryTabShowsItself
     java.lang.AssertionError: 288 wrong: [on git, link files, then tab git showed files ([workbench, git, workbench, git, files]), on git, link kanban, then tab git showed kanban ([workbench, git, workbench, git, files, kanban]), on git, link notes, then t...
PASS NavigatorLinksTest > aChatLinkOpensOverTheTabAndTheTabStillShowsItself
PASS NavigatorLinksTest > aLinkToAPageOfAnotherTabPutsItOnThatTab
FAIL NavigatorLinksTest > aNotificationsInboxOverAThreadIsOneInbox
     java.lang.AssertionError: expected:<[workbench, kanban, inbox]> but was:<[workbench, kanban, inbox, inbox/thread?key={key}&open={open}, inbox]>
FAIL NavigatorLinksTest > theDesktopsOwnLinksToATab
     org.junit.ComparisonFailure: after /?tab=git, Kanban shows Kanban expected:<[kanban]> but was:<[git]>
FAIL NavigatorLinksTest > whatIsOverATabCountsFromTheLowestTabPage
     java.lang.AssertionError: expected:<1> but was:<0>
```

Later, `SheetWaysOutTest > anAgentsOwnViewLeavesAStripAndHasAnX` was added. It was run on the fix with only
`closeButton = true` taken out of `ChatAgentView`, and failed:

```
SheetWaysOutTest > anAgentsOwnViewLeavesAStripAndHasAnX FAILED
    java.lang.AssertionError at SheetWaysOutTest.kt:100   (an x in its head: it has no Cancel or Close of its own)
```

With `closeButton = true` put back, it passes.

## F23, F24, F25, F30, F32: the web's fold (`scripts/test-chat-fold.mjs`)

On HEAD's `app/vendor/claude-chat.js` and `src/design-system/chat-log.css`: 23 passed, 9 failed. On the fix: 32 of
32 passed.

```
FAIL  F30: the browser's find opens the fold and its match stays where the find showed it, in view
FAIL  F25: with an empty message in the history, a new 15-line message folds
FAIL  F25: and a bigger text size measures it again: exactly 6 lines of the new size
FAIL  F32: a selection across a folded message holds all its lines and never "Show more"
FAIL  F32: the control says which message it opens
FAIL  F32: two views of one chat on the page: every fold id unique, each control naming its own text
FAIL  F32: opened in one view, it is open in the other at once
FAIL  F24: "Show less" at the end of an agent's long prompt: the prompt comes into view in its panel, the chat behind does not move
FAIL  F23: once the font has come, every message is folded exactly when it is drawn on more than 10 lines
```

On the run's parent `fa9dc7dd` (before there was a fold): 5 passed, 27 failed. Its renderer and CSS were put into
today's tree. The 5 that pass are:

- the page opening at 1440, at 720 and at 390;
- nothing moving at rest;
- the control being 44 high to a finger, which passes because there is no control to measure.

The 27
that failed:

```
10 drawn lines: shown whole, no control
11 lines: folded to exactly 6 (never half a line), "Show more", aria-expanded false
a factory's prompt (Crundi's, by system) folds too
Claude's answers never fold, however long
925 characters in one paragraph that fits in 10 drawn lines at this width: whole (drawn lines, not characters)
the control: a button with a chevron under the text, inside the bubble, a keyboard stop, aria-controls its text
folded, the whole text is still there: selecting it and copying gives every line
opening keeps the bubble's top where it was
open: every line, "Show less", aria-expanded true
it stays open through a new message, a remount and a reconnect's history; the others stay folded
"Show less" from the end of a long one whose top was above the view: that bubble whole in view, never somewhere else in the log
find in the page (the folded text scrolled inside itself to the match): it opens, at its top
a Tab to a link in the hidden part opens it, the link focused
F30: the browser's find opens the fold and its match stays where the find showed it, in view
a bigger text size: measured again, still exactly 6 lines of the new size
resized: the paragraph folds when the log is narrow enough to wrap it past 10 lines, and is whole again when wide; short ones never fold
F25: with an empty message in the history, a new 15-line message folds
F25: and a bigger text size measures it again: exactly 6 lines of the new size
F32: a selection across a folded message holds all its lines and never "Show more"
F32: the control says which message it opens
F32: two views of one chat on the page: every fold id unique, each control naming its own text
F32: opened in one view, it is open in the other at once
F24: "Show less" at the end of an agent's long prompt: the prompt comes into view in its panel, the chat behind does not move
500 messages: every long one folded in the same pass as the history (226 ms), landing on the end with no jump
F23 (the test itself): the late font changes some messages from 10 to 11 drawn lines or back (undefined)
F23: once the font has come, every message is folded exactly when it is drawn on more than 10 lines
390: folded to 6 lines of the phone's text size; the paragraph that was whole at 1440 wraps past 10 here and folds
```

## F21, F22: the kid screen (`scripts/test-kid-screen.mjs`)

On HEAD's `src/`: 8 failed. On the fix: all passed.

- The second PC sends its own `subscribe-ui` and `presence` after the desk PC's message to a chat, and on HEAD that
  made it "used last".
- The sentence is checked word for word.

```
FAIL only an older one connected: started as before, page '', marked old
FAIL F22: only an older PC client to show it: the note says to update it if it does not appear {"ok":true,"started":true,"where":"in the Crundi PC client","note":"Kid mode is on. The kid screen shows ...
FAIL from the phone: the PC client used last shows it, named {"page":"win-lap","device":"farhan-lap","kind":"pc"}
FAIL the PC clients hear it on /ws (kid-mode) with screen {"type":"kid-mode","kid":{"on":true,"since":1798516344974,"pinSet":true,"by":"settings","screen":{"page":"win-lap","device":"farhan-lap","kind...
FAIL GET /api/voice/kid has it {"page":"win-lap","device":"farhan-lap","kind":"pc"}
FAIL kept with kidMode on disk, so a restart keeps it
FAIL started again while on: the same screen, no second one
FAIL F22: and the answer says to update the PC client if it does not appear
8 failed
```

## F31: opening a chat of 500 messages on the web

Measured in headless Chrome at 1440 wide. A page mounts `CrundiChat` and is given a history of 500 messages: user
messages, some of them long, plus answers and tools. The figures are milliseconds, each the median of 9 opens.
There were 3 rounds, run one after another on the same PC. "applyHistory" is the history being put in; "painted"
runs from the open to the first frame after it.

| renderer | applyHistory, 3 rounds | open to painted, 3 rounds |
|---|---|---|
| `fa9dc7dd`, before this run | 369, 450, 258 | 382, 463, 275 |
| `2d5f33f4` (same file as above) | 569, 366, 317 | 585, 378, 330 |
| `037b2582`, HEAD before the fix | 376, 386, 393 | 395, 402, 409 |
| the fix | 77, 77, 82 | 94, 93, 97 |

- **The cause:** `addEntry` called `scrollDown` for every message. Each call read `scrollHeight` after a write, which
  forced a layout for every message.
- **The fix:** while a history is put in (`bulkAdd`), `addEntry` does not scroll or note what is below. The view is
  scrolled once, at the end.
- **The result:** about 4 times faster than before the run.


# Round 3: findings F46 to F54

As before, each new test ran on the code before the fix, then on the fix. That code is HEAD `3f3be570`, copied with
`git archive` and given only the new tests.

## F46, F51, F52: Android

`./gradlew :app:testGithubDebugUnitTest` on HEAD's `android/` with only the new tests added. NavigatorLinksTest calls
`projectChanged()` there, since HEAD's takes no argument, and HEAD has no `stackChanged()`, so the test does nothing in
its place. 27 tests, 10 failed. On the fix, all pass.

Two of the new shell tests already passed on HEAD: a notification's chat, and its card (a chat with `card=`), with
the app closed. A chat opens over the Workbench, which HEAD never popped. They stay as guards. The plain project
switch with a file open passes on both, as it should: the file is still dropped.

```
FAIL SheetWaysOutTest > aShortWindowLeavesA24StripAndFiveRowsFit
     java.lang.AssertionError: about 24 of scrim above it, was 65.0.dp
PASS SheetWaysOutTest > aSheetWithCancelOfItsOwnHasNoSecondClose
PASS SheetWaysOutTest > aPopoverOnAPhoneLeavesAStripAndHasAnX
PASS SheetWaysOutTest > theSharedSheetFollowsTheFinger
PASS SheetWaysOutTest > anAgentsOwnViewLeavesAStripAndHasAnX
PASS SheetWaysOutTest > aMenuSheetLeavesAStripToo
PASS SheetWaysOutTest > aTallFormSheetLeavesAStripAndHasAnX
PASS SheetWaysOutTest > theChatsMenuFollowsTheFingerAsTheSharedSheetDoes
PASS NavigatorLinksTest > afterALinkToAnyTabFromAnyTabEveryTabShowsItself
FAIL NavigatorLinksTest > aPageALinkOpenedStaysThroughItsProjectChange
     org.junit.ComparisonFailure: expected:<files[/view?path={path}]> but was:<files[]>
PASS NavigatorLinksTest > aChatLinkOpensOverTheTabAndTheTabStillShowsItself
PASS NavigatorLinksTest > aLinkToAPageOfAnotherTabPutsItOnThatTab
PASS NavigatorLinksTest > aNotificationsInboxOverAThreadIsOneInbox
PASS NavigatorLinksTest > theDesktopsOwnLinksToATab
FAIL NavigatorLinksTest > aLinkAsksTheLeaveCheckOnce
     java.lang.AssertionError: expected:<1> but was:<2>
PASS NavigatorLinksTest > whatIsOverATabCountsFromTheLowestTabPage
PASS NavigatorLinksTest > anotherProjectLeavesNoOldFileInFiles
FAIL NavigatorLinksTest > aProjectChangeNeverDropsWhatIsOverTheTab
     java.lang.AssertionError: over chats/chat/c1 expected:<[workbench, kanban, files/view?path={path}, chats/chat/{chatId}?card={card}]> but was:<[workbench, kanban]>
FAIL NavigatorLinksTest > theFirstProjectDropsNothing
     org.junit.ComparisonFailure: expected:<files[/view?path={path}]> but was:<files[]>
FAIL ProjectChangeShellTest > theJumpListsChatOfAnotherProjectStaysOnFiles
     java.lang.AssertionError: on files, the chat stays open expected:<[workbench, files, chats/chat/{chatId}?card={card}]> but was:<[workbench, files]>
FAIL ProjectChangeShellTest > theJumpListsChatOfAnotherProjectStaysOnKanban
     java.lang.AssertionError: on kanban, the chat stays open expected:<[workbench, kanban, chats/chat/{chatId}?card={card}]> but was:<[workbench, kanban]>
PASS ProjectChangeShellTest > aNotificationsCardStaysWhenTheSavedProjectArrives
PASS ProjectChangeShellTest > aPlainSwitchWithAFileOpenStillDropsIt
FAIL ProjectChangeShellTest > aNotificationsFactoryRunStaysWhenTheSavedProjectArrives
     org.junit.ComparisonFailure: /factories/run/r1 stays: [workbench, factories] expected:<factories[/run/{id}?view={view}]> but was:<factories[]>
FAIL ProjectChangeShellTest > theJumpListsChatOfAnotherProjectStaysOnGit
     java.lang.AssertionError: on git, the chat stays open expected:<[workbench, git, chats/chat/{chatId}?card={card}]> but was:<[workbench, git]>
FAIL ProjectChangeShellTest > aLinksPageStaysThroughItsProjectChange
     org.junit.ComparisonFailure: expected:<factories[/run/{id}?view={view}]> but was:<factories[]>
PASS ProjectChangeShellTest > aNotificationsChatStaysWhenTheSavedProjectArrives
```

## F47, F48, F49: the web's fold (`scripts/test-chat-fold.mjs`)

On HEAD's `app/vendor/claude-chat.js`: 32 passed, 4 failed. On the fix: 36 of 36 passed.

The view the tests hide is a second mount of the same chat, set to `display: none` and then shown again. Each place
is measured as the entry at the top of the view and how far into it the view starts.

```
FAIL  F47: "Show more" above the place in one view while the other is hidden: shown again, the other is open and the reader is where they were
      {"before":{"id":"m12","off":20},"opened":{"id":"m6","off":14},"before2":{"id":"m7","off":41},"closed":{"id":"m13","off":47},"otherOpen":true,"otherFolded":true}
FAIL  F47: and "Show less" the other way: shown again, folded, and the reader where they were
      {"before":{"id":"m12","off":20},"opened":{"id":"m6","off":14},"before2":{"id":"m7","off":41},"closed":{"id":"m13","off":47},"otherOpen":true,"otherFolded":true}
FAIL  F48: a long message that came while the view was hidden folds when it is shown again, at the same width
      {"folded":false,"btn":false,"place":{"id":"m12","off":20},"before":{"id":"m12","off":20}}
FAIL  F49: the label is cut at a word, with an ellipsis
      {"label":"Show more: The lanes, in the order they light: 1. Grilled c"}
32 passed, 4 failed
```

## F53, F54: the tour (`scripts/test-whatsnew-tour.mjs`)

On HEAD's `crundi-whatsnew.js`, `whatsnew/next/chat-fold.html` and `webapp-html.js`: 3 failed. On the fix: 19 of 19
passed.

```
FAIL  F53: the fold step, open: the reply's last line is whole inside the stage
      [{"f":0.56,"over":2},{"f":0.6,"over":2},{"f":0.66,"over":2},{"f":0.72,"over":2},{"f":0.78,"over":2}]
FAIL  F54: the last page says where to open it again: Settings, or More, then Settings
      {"desk":"This shows once after each update. You can open it again any time from Settings, under What's new.","phone":"This shows once after each update. You can open it again any time from Settings, under What's new."}
FAIL  F54: the page tells it where its row is, by its own phone layout
3 FAILED, 16 passed
```

## F50: secrets waiting at start (`TABS_UI_ONLY='Secrets waiting at start' node scripts/test-tabs-ui.mjs`)

This is the whole page, signed in, with one secret request already waiting. On HEAD's `webapp-html.js` the dock never
comes up. On the fix: 18 of 18 passed.

```
tabs ui: Secrets waiting at start
  FAIL Secrets waiting at start at 1280: it draws what the server answered
  FAIL Secrets waiting at start at 700: it draws what the server answered
  FAIL Secrets waiting at start at 390: it draws what the server answered
tabs ui: 0 passed, 3 failed
```

## F60: a factory result's follow-ups keep their line breaks (`scripts/test-chat-fold.mjs`)

On HEAD's `src/design-system/chat-log.css` it fails; on the fix, it passes (37 of 37).

```
FAIL  F60: a factory result's follow-up keeps its line breaks
      {"ws":"normal","lines":1,"text":"F9 First line Second line Third line (a.js)"}
```

This is the web side only. The Android suite had already started on the final `android/` tree when F60 came, so
Android's result card was left as it is, as the Director allowed.

## 479bbbd8bfca876e: a folder of worktrees of repositories kept elsewhere (`scripts/test-git-fixes.mjs`)

F16's check turned round, and the owner's layout added (a plain folder with a worktree of each of two repositories
and a second of the first, in a folder of the same name; a bare repository's worktree; one whose main repository was
deleted; a folder that is itself a worktree). On 665fcf48's `src/git/discover.js` it fails 11; on the fix, all 186
pass.

```
FAIL  the project a repository: a worktree in a sub-folder of a repository outside is listed, nested, linkedTo its main working copy
FAIL  a plain folder of worktrees: each is a repository of the project, the second of the same repository too
FAIL  all three nested, none above
FAIL  each linkedTo its main working copy, with its branch and a short place
FAIL  each on its own branch
FAIL  each lists the other worktrees of its repository (not itself), neither under the other
FAIL  two of the same folder name: told apart by their path
FAIL  and it is one behind; the other worktree is not
FAIL  odd ones beside a good one: all three listed, the list not broken
FAIL  a worktree of a bare repository: listed, linkedTo null
FAIL  the good one as ever
git fixes (UAT 7b): 11 failed, 175 passed
```

The routes themselves (info, diff, stage, commit, log, branches, checkout, stash, fetch, pull, push, discard with
`repo` = the worktree's path) passed before as well: only the list left the worktrees out.
