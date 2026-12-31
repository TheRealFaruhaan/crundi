# Play Store listing

Text and pictures for the store page. The pictures in this folder were
rendered from the real pages (the compact chat, and Connect a phone in
Settings), with a sample conversation and a sample device name.

## App name

Crundi

## Short description (80 characters at most)

Your self-hosted Crundi server on your phone: chats, projects and notifications.

## Full description

Crundi for Android connects to your own Crundi server.

Crundi is a self-hosted workbench for your projects: Claude chats, terminals,
files, git, a kanban board, a mind map and schedules, reachable from anywhere.
This app puts that server on your phone.

Pairing takes a few seconds. On your server, open Settings, then Connect a
phone, and point your phone at the picture it shows. No password is typed on
the phone.

What you get:

• Everything your server's web page does, in an app
• Pairing by scanning a picture, with no password on the phone
• Notifications when Claude finishes or needs you, with a reply box, a
  suggested reply, and Approve and Deny for a request
• Chats that float as bubbles over whatever else you are doing
• A live card while Claude works, showing which chats are at it
• Files, photos and the camera, straight into a chat
• Your projects' own icons on bubbles and notifications
• A check that the app and your server are compatible, with a clear message
  when one of them needs updating

This app does nothing by itself. You need a Crundi server of your own, version
1.20 or newer. Crundi is open source: https://github.com/TheRealFaruhaan/crundi

## Pictures

| File | Use | Size |
|---|---|---|
| `play-icon-512.png` | App icon | 512 x 512 |
| `feature-graphic-1024x500.png` | Feature graphic | 1024 x 500 |
| `screenshot-1-chat.png` | Phone screenshot | 1080 x 1920 |
| `screenshot-2-connect.png` | Phone screenshot | 1080 x 1920 |
| `screenshot-3-connected.png` | Phone screenshot | 1080 x 1920 |

Screenshots 2 and 3 show the server's Settings in a phone-sized browser, not
the app's own screens. Replace them with captures from a real phone once the
app has been run on one.

## Category and contact

- Category: Tools (or Productivity)
- Privacy policy: https://crundi.faruhaan.com/privacy.html (the page is
  `docs/privacy.html`; it is live once that file is on `main`).
- The steps to a public release are in `PLAY_RELEASE.md`, beside this file.

## Release notes, 1.1.6-dev.2 (en-US)

Version code 80. Internal track, since 1.1.6-dev.1 (code 79). Server 1.21.12-dev.8 for worktrees; on an older one nothing extra shows.

```
<en-US>
- Worktrees: see each project's git worktrees under it, open one with its own chats and terminals, make, merge back or remove it.
- Git: stash only the staged part or only the rest.
</en-US>
```

## Release notes, 1.1.6-dev.1 (en-US)

Version code 79. Internal track, since 1.1.5 (code 78). Server 1.21.12-dev.4.

```
<en-US>
- Long messages in a chat fold up, with a tap to show the rest.
- Fixes to the Inbox and to the chat bubble's menu.
</en-US>
```

## Release notes, 1.1.5 (en-US)

Version code 78. Production (first on the Internal track, promoted to
production later), since 1.1.4 (code 76): everything in 1.1.5-dev.1. Server 1.21.11.

```
<en-US>
- A fresh look across the app: new Home, chat, panels and Settings.
- Cru: talk to Crundi hands-free, on its own screen.
- Git: see changes, commit, branch and push from the app.
- Widgets: live panels that draw right away and keep what you enter.
- Chats show their token use, with compact and resume from the card.
- Kanban list view and factory screens with each run's progress.
</en-US>
```

## Release notes, 1.1.5-dev.1 (en-US)

Version code 77. Internal track, since 1.1.4 (code 76): the redesign. Server 1.21.11-dev.1.

```
<en-US>
- A fresh look across the app: new Home, chat, panels and Settings.
- Cru: talk to Crundi hands-free, on its own screen.
- Git: see changes, commit, branch and push from the app.
- Widgets: live panels that draw right away and keep what you enter.
- Chats show their token use, with compact and resume from the card.
- Kanban list view and factory screens with each run's progress.
</en-US>
```

## Release notes, 1.1.4 (en-US)

Version code 76. Production (first on the Internal track, promoted to
production later), since 1.1.3 (code 73): everything from 1.1.4-dev.1 to
1.1.4-dev.2. Server 1.21.8.

```
<en-US>
- Workers: run chats, terminals and builds on your own PCs, with live job cards.
- Bring changes back from a PC: see the files and size first, leave big ones behind.
- Factories: managers with their own departments; branches run side by side.
- A chat title you type stays; the resume list shows each session's latest title.
</en-US>
```

## Release notes, 1.1.4-dev.2 (en-US)

Version code 75. Internal track. Since 1.1.4-dev.1 (code 74): factory
branches (Director, managers with departments, branches in the editor and
the run view); Bring changes back from a PC with a preview, ticks, progress
and Cancel; a typed chat title stays, "Let Claude name it"; the resume
chooser shows each session's last title; PC chat fixes. Server 1.21.8-dev.12.

```
<en-US>
- Factories: make someone a manager with their own department; branches run side by side.
- Bring changes back from a PC: see the files and size first, leave big ones, watch progress.
- A chat title you type stays; "Let Claude name it" gives it back to Claude.
- The resume list shows each session's latest title.
</en-US>
```

## Release notes, 1.1.4-dev.1 (en-US)

Version code 74. Internal track. Since 1.1.3 (code 73): Workers (your PCs
joined to the server: list, Add a PC, a PC's page with its terminal, jobs,
switches, "only when away" and "not on battery", versions); live job cards
in chats; chats, Terminal and Empty Shell on a PC (Runs on in the
launcher, PC badge, Bring changes back); factory Runs on, PC offline time
limit and Move to this server; factory pacing limits. Server 1.21.8-dev.6.

```
<en-US>
- Workers: your PCs joined to your server, with their specs, a terminal, and their jobs.
- Run a chat, a terminal or a shell on one of your PCs: pick it in Runs on.
- Builds on your PC show live in the chat, with Cancel and the files that come back.
- Factory steps can run on a PC; factories can pause only when ahead of your usage pace.
</en-US>
```

## Release notes, 1.1.3 (en-US)

Version code 73. Production (first on the Internal track, promoted to
production later), since 1.1.2 (code 31): everything from 1.1.3-dev.1 to
1.1.3-dev.41. Server 1.21.6.

```
<en-US>
Meet Cru, Crundi's assistant, on your phone.

- Talk or type to Cru about your projects; it can act for you, and wakes to "Hey Cru" in your voice.
- Cru floats as a bubble over other apps, and tells you when chats finish or need you.
- Talk to a chat by voice, and Crundi's inbox on the phone.
- Share this phone's connection with your server (Homepool).

Needs a Crundi server, version 1.21.6 or newer.
</en-US>
```

## Release notes, 1.1.3-dev.41 (en-US)

Version code 72. Internal track. Since 1.1.3-dev.40 (code 71): Cru's news no longer speaks when Android opens the bubble by itself (shown, said when the owner opens it); Cru's Deepgram voice, speed and volume are kept on the phone and used from the first word (news waits for the settings); in keyboard (chat) mode unprompted news is shown, never said. Server 1.21.6-dev.60.

```
<en-US>
- Cru no longer reads its news out when the bubble opens by itself: it is shown, and said when you open it.
- Cru speaks in your chosen voice from the first word.
- In chat mode, Cru's news is shown, not read out.
</en-US>
```

## Release notes, 1.1.3-dev.40 (en-US)

Version code 71. Internal track. Since 1.1.3-dev.39 (code 70): homepool (Settings: share this phone's network as an exit, with a foreground node service and boot start); Hey Cru wakes only for the owner's voice; Cru can speak more than once in a turn (say_now), finishes speaking before the answer or news, and a hum no longer wakes him; a chat no longer sticks mid-reply and "working" after a network switch (sockets remade on network change, stalled-reply catch-up); eye-off icon restored. Server 1.21.6-dev.53.

```
<en-US>
- Homepool: share this phone's connection as an exit for your server.
- Hey Cru now wakes only for your voice, and a hum no longer wakes him.
- Cru can speak more than once while he works, and finishes talking before the answer comes.
- Fixed: a chat stuck mid-reply after switching between Wi-Fi and mobile data.
</en-US>
```

## Release notes, 1.1.3-dev.39 (en-US)

Version code 70. Internal track. Since 1.1.3-dev.38 (code 69): Cru's bubble stays when folded (its activity no longer finishes itself); leaving the voice screen turns Cru into a folded bubble, as chats do; Cru's unheard news goes into its bubble (opens where Android allows, else a message beside it) and is said on opening. Server 1.21.6-dev.52 (pushes carry cruChat and the line to say).

```
<en-US>
Cru:
- Folding Cru's bubble keeps it on screen until you drag it away.
- Leaving Cru's screen turns it into a bubble, as chats do.
- Cru's news pops up in its bubble and is read out when you open it.
</en-US>
```

## Release notes, 1.1.3-dev.38 (en-US)

Version code 69. Internal track. Since 1.1.3-dev.37 (code 68): Cru's bubble stays open over the app you were in (the voice screen steps aside straight after posting, the main window moved behind first), and opens by itself as a chat's bubble does. Server 1.21.6-dev.51.

```
<en-US>
Cru:
- Cru's bubble opens by itself, as a chat's bubble does.
- It stays open over the app you were in, instead of closing as Crundi came to the front.
</en-US>
```

## Release notes, 1.1.3-dev.37 (en-US)

Version code 68. Internal track. Since 1.1.3-dev.36 (code 67): Cru's bubble is a conversation (not a bot) and can bubble, with diagnostics; no Cru launcher icon; media in Cru's replies; mute Cru's voice, typed input keeps replies text; drop a queued phrase; full view back from the panel; statuses take no space (the blob, a ring round Send); chat picture gallery. Server 1.21.6-dev.50.

```
<en-US>
Cru:
- Cru's bubble now floats over other apps.
- Pictures, players, files and cards inside Cru's replies.
- Mute Cru's voice from the menu; typed messages get text replies.
- Drop a queued phrase with its X.
- The expand button brings Cru's full view back.
- Status shows on the blob, or a ring round Send while typing.
Chats:
- A chat's pictures open as a gallery: swipe between them.
</en-US>
```

## Release notes, 1.1.3-dev.36 (en-US)

Version code 67. Internal track. Since 1.1.3-dev.35 (code 66): the Cru bubble checks it really bubbled and explains the bubble settings otherwise; the notification opens the normal voice screen; top bar in one menu (bubble, compact, chat view), admin as an icon, no status pill (the state on the blob, a word when needed); times on Cru's replies. Server 1.21.6-dev.49.

```
<en-US>
Cru:
- Float as a bubble now really floats. If bubbles are off for Cru, it shows where to turn them on.
- The top bar is tidier: everything but close is in one menu, and admin mode is an icon.
- The blob at the bottom shows Cru's state by colour, with a word only when needed.
- Cru's replies show their time.
</en-US>
```

## Release notes, 1.1.3-dev.35 (en-US)

Version code 66. Internal track. Since 1.1.3-dev.34 (code 65): Cru's full-area UI with Normal view; Cru as its own bubble; call audio kept on the loudspeaker; typed and queued messages shown at once; thinking effort setting; Cru's off order stops every wake listener; parked chat Peek; mic level moves for speech only; request ids on turns. Server 1.21.6-dev.49.

```
<en-US>
Cru:
- Cru can fill its whole screen with its own UI; Normal view takes you back.
- Float Cru as a bubble over any app.
- Clearer, louder replies on the loudspeaker.
- What you type shows at once; things said while Cru thinks show as queued.
- Choose Cru's thinking effort in Settings.
- "Stop listening" now stops every Hey Cru listener.
- Peek at a parked chat without resuming it.
- The mic moves only when you speak.
</en-US>
```

## Release notes, 1.1.3-dev.34 (en-US)

Version code 65. Internal track. Since 1.1.3-dev.33 (code 64): Cru's screen opens as a chat, typed replies are read not said, a speaker on each reply; background noise no longer cuts Cru off; Cru answers a chat's questions and permission prompts (cards say "by Cru"); admin mode wording. Server 1.21.6-dev.48.

```
<en-US>
Cru:
- Cru's screen opens as a chat. Replies to what you type are shown, not spoken: tap the speaker on a reply to hear it.
- Background noise no longer cuts Cru off mid-sentence.
- Cru can read out and answer a chat's questions and permission prompts; the card says "by Cru".
</en-US>
```

## Release notes, 1.1.3-dev.33 (en-US)

Version code 64. Internal track. Since 1.1.3-dev.32 (code 63): Cru's close button moved to the top bar; reports no longer shown as the owner's messages. Server 1.21.6-dev.44.

```
<en-US>
Cru:
- The close button is in the top bar now, so the typing box has room.
- Cru's own reports no longer show as if you had said them.
</en-US>
```

## Release notes, 1.1.3-dev.32 (en-US)

Version code 63. Internal track. Since 1.1.3-dev.31 (code 62): files for Cru (voice-attach: camera, gallery, file picker, share target), PIN moved to Your PIN and the PC lock, PC lock and auto lock controls (pc-lock), short-reply training without rejections. Server 1.21.6-dev.43.

```
<en-US>
Cru:
- Give Cru files: camera, photos and videos, any file, or share to Cru from other apps. Cru looks at pictures and reads documents.
- One PIN for kid mode and the PC lock, under Your PIN and the PC lock.
- Lock or unlock the PC from here, and set it to lock by itself when idle.
- Teaching short replies no longer rejects recordings.
</en-US>
```

## Release notes, 1.1.3-dev.31 (en-US)

Version code 62. Internal track. Since 1.1.3-dev.30 (code 61): Cru on its own settings and stop-everything (voice-away), Cru's approvals (source cru), built-in heartbeat ticker, short-reply voice training (voice-short-words). Server 1.21.6-dev.39.

```
<en-US>
Cru:
- Cru on its own: tick what Cru may do while you're away; anything else comes here to approve or decline. Stop everything pauses it all.
- Cru's questions in approvals, with Approve and Decline.
- The heartbeat ticker can be switched on and off, not deleted.
- Teach short replies: say yes, no, go ahead and a few more, so a one-word answer is recognised as you.
</en-US>
```

## Release notes, 1.1.3-dev.30 (en-US)

Version code 61. Internal track. Since 1.1.3-dev.29 (code 60): Cru live screen (voice-screen), kid mode parent controls, approvals and status card (voice-kid; kid screen itself stays PC-only), Compact confirmation. Server 1.21.6-dev.37.

```
<en-US>
Cru:
- Its live screen: lists, status and more, shown while you talk.
- Kid mode, for parents: PIN, start/pause/end, add time, approvals with buttons, progress by area, games list.
- Compact now asks first.
</en-US>
```

## Release notes, 1.1.3-dev.29 (en-US)

Version code 60. Internal track. Since 1.1.3-dev.28 (code 59): keyboard-mode inset fix (VoiceActivity adjustResize), Cru unread dot and cruChat pushes (server 1.21.6-dev.35).

```
<en-US>
Cru:
- Keyboard mode: the text box now sits right above the keyboard.
- A red dot on Cru's mark when it has unread messages; its notifications open Cru's chat view.
</en-US>
```

## Release notes, 1.1.3-dev.28 (en-US)

Version code 59. Internal track. Since 1.1.3-dev.27 (code 58): Cru parity with server 1.21.6-dev.33/34 (volume, compact, chat view, keyboard mode, new mark, tones, auto-scroll, admin mode, tickers and triggers, voice enrolment, usage in the top row) and the chat scroll fix.

```
<en-US>
Cru, the voice assistant:
- New mark, calm tones instead of spoken cues, reply scrolls as it is spoken.
- Chat view of the whole conversation, and a keyboard mode.
- Volume, compact, admin mode, tickers and triggers, and voice enrolment in its settings.
- Usage now in the top row.
Chats: scrolling up while Claude writes stays put.
</en-US>
```

## Release notes, 1.1.3-dev.27 (en-US)

Version code 58. Internal track. Since 1.1.3-dev.26 (code 57): agents panel scrolls; Dismiss finished takes effect at once (server 1.21.6-dev.31 sends the change).

```
<en-US>
- Dismiss finished in a chat's agents panel now clears them at once; running agents stay.
- The agents and background commands panels scroll when the list is long.
</en-US>
```

## Release notes, 1.1.3-dev.26 (en-US)

Version code 57. Internal track. Since 1.1.3-dev.25 (code 56): Telegram moved out of Configuration: bot under Sign-in > Telegram, chat ID and bot status under Notifications (servers with telegramBot); older servers as before.

```
<en-US>
Telegram is one method among the others.

- Its bot is set up under Settings, Sign-in, Telegram, and its chat under Notifications. Configuration no longer has Telegram fields.
</en-US>
```

## Release notes, 1.1.3-dev.25 (en-US)

Version code 56. Internal track. Since 1.1.3-dev.24 (code 55): Settings > Sign-in (AuthApi, SignIn.kt) and Backup and restore (BackupApi, Backup.kt); Sign out this phone; inbox channel first; Telegram optional.

```
<en-US>
Sign-in, backups and sign-out in the app.

- Settings has Sign-in (Telegram, password, Google, GitHub) and Backup and restore pages, as on the web.
- Signed-in devices can sign this phone out.
- Notifications lists Crundi's inbox first, always on.
</en-US>
```

## Release notes, 1.1.3-dev.24 (en-US)

Version code 55. Internal track. Since 1.1.3-dev.23 (code 54): LiveTranscript in the message box; talking over the reply pauses it (OwnerGate, call audio, pre-roll), resumes sentence by sentence; replies wait behind the owner; mic hand-over with Cru (ask to switch, pause/resume, wake word off).

```
<en-US>
Talk over the reply.

- In voice mode, talk while Claude speaks: the reply pauses and carries on after you. A reply that arrives while you talk waits for you.
- The message box shows your whole live transcript.
- Chat voice and Cru share the mic sensibly: it asks before taking over, and pauses and resumes.
</en-US>
```

## Release notes, 1.1.3-dev.23 (en-US)

Version code 54. Internal track. Since 1.1.3-dev.22 (code 53): hold-to-record composer (recording bar, mic as send, slide to cancel); inbox bubbles (InboxBubbleActivity, InboxNotify); notification opens the inbox thread; menu dot and NewMessageFlash; project icons in inbox rows.

```
<en-US>
Hold to talk, slide to cancel; inbox bubbles.

- Hold the mic in a chat to record: the Send button becomes a live recording bar, the mic becomes Send, and sliding onto the x cancels. In voice mode, tap the mic to send what you said straight away.
- With bubbles on, a message in Crundi's inbox opens as its own bubble. Tapping a message notification opens its inbox thread.
- A dot on the menu and a short "New message" in the top bar when a message arrives; project icons in the inbox.
</en-US>
```

## Release notes, 1.1.3-dev.22 (en-US)

Version code 53. Internal track. Since 1.1.3-dev.21 (code 52): KeyboardBackCloses: a top back callback while the IME shows (main window and bubble).

```
<en-US>
Back closes the keyboard.

- With the keyboard open, back now closes it, in the app and in chat bubbles, instead of being taken as "back to exit".
</en-US>
```

## Release notes, 1.1.3-dev.21 (en-US)

Version code 52. Internal track. Since 1.1.3-dev.20 (code 51): the inbox (capability inbox) in threads; back with the keyboard up only closes it.

```
<en-US>
Crundi's own inbox.

- Everything meant for you lands in Crundi's inbox, in threads: one per chat, per project, Cru and Crundi. Find it by the envelope next to App settings. Telegram is now optional.
- Pressing back to close the keyboard no longer counts as "back to exit".
</en-US>
```

## Release notes, 1.1.3-dev.20 (en-US)

Version code 51. Internal track. Since 1.1.3-dev.19 (code 50): per-chat voice mode (capability chat-voice): tap for voice mode, hold to talk; voice-say events spoken.

```
<en-US>
Talk to a chat.

- Each chat has a mic beside Send. Tap it for voice mode: whenever you pause, what you said goes to Claude, and it answers in the chat and says a short version aloud. Or hold it, talk, and let go.
- Shown once the voice assistant has a Deepgram key on your server.
</en-US>
```

## Release notes, 1.1.3-dev.19 (en-US)

Version code 50. Internal track. Since 1.1.3-dev.18 (code 49): decoy keywords (30 near phrases) in listening and the second opinion, the owner's own takes drop decoys, a worst-150-ms DTW check, level-normalised confirm.

```
<en-US>
Hey Cru wakes only for Hey Cru.

- Near phrases such as "hey you", "hey who" or "hey two" no longer wake Cru. Your real "Hey Cru" still does; retrain once if it seems harder to trigger.
</en-US>
```

## Release notes, 1.1.3-dev.18 (en-US)

Version code 49. Internal track. Since 1.1.3-dev.17 (code 48): cancel (voice-cancel): the x and the discard phrases; /api/voice/cancel while thinking.

```
<en-US>
Take back what you said.

- End with "scratch that" or "never mind", or tap the x by your words, and nothing is asked.
- Right after you have spoken it still works: Cru stops before answering, and tells you if it had already done something.
</en-US>
```

## Release notes, 1.1.3-dev.17 (en-US)

Version code 48. Internal track. Since 1.1.3-dev.16 (code 47): local own-voice gate (OwnerGate.kt) with pre-roll; Cru plays as speakerphone call audio (CallAudio.kt) so the AEC removes it; nothing is streamed while Cru speaks until the gate opens.

```
<en-US>
Cru no longer hears itself.

- The phone now tells Cru's own voice apart from yours before anything is sent: Cru plays as speakerphone call audio so the phone's echo cancelling removes it, and only your voice interrupts it.
- When you talk over Cru, it stops at once and keeps your first words.
</en-US>
```

## Release notes, 1.1.3-dev.16 (en-US)

Version code 47. Internal track. Since 1.1.3-dev.15 (code 46): barge-in on transcripts with the stream open while speaking (capability voice-barge-in), thinking cues (voice-cues).

```
<en-US>
Talk over Cru, and hear when it has your words.

- Start speaking while Cru is talking and it stops at once and answers what you just said. Its own voice, a cough or a clap does not count.
- The moment Cru has your words it says so with a short phrase like "One moment, Sir", in its own voice.
</en-US>
```

## Release notes, 1.1.3-dev.15 (en-US)

Version code 46. Internal track. Since 1.1.3-dev.14 (code 45): server voice settings moved to Settings > Voice assistant (CruSettings.kt, folded sections); Voice settings keeps device-only things; Settings front page regrouped.

```
<en-US>
Cru's settings in one place.

- Settings has a Voice assistant page with everything shared by your devices: brain, model, voice, talking speed, keys, spending and the notebook. Each section is folded until you open it.
- Voice settings now holds only what belongs to this phone: the side key, how long the microphone stays on, and Hey Cru.
- Settings is grouped more clearly.
</en-US>
```

## Release notes, 1.1.3-dev.14 (en-US)

Version code 45. Internal track. Since 1.1.3-dev.13 (code 44): the voice screen closes after the server's screenCloseSeconds of silence (Voice settings chips).

```
<en-US>
Cru closes when you go quiet.

- After a minute of silence the voice screen closes itself, even when the phone stays awake. "Hey Cru" opens it again. Change the time in Voice settings.
</en-US>
```

## Release notes, 1.1.3-dev.13 (en-US)

Version code 44. Internal track. Since 1.1.3-dev.12 (code 43): reports said unasked on the voice screen, close_voice.

```
<en-US>
Cru reports back, and closes when you're done.

- Chats Cru sets going, and any you ask it to follow, are reported on when they finish or need you: said aloud if the voice screen is open, otherwise a notification.
- Say "that's all" or "goodbye" and Cru closes its own screen.
</en-US>
```

## Release notes, 1.1.3-dev.12 (en-US)

Version code 43. Internal track. Since 1.1.3-dev.11 (code 42): call-mode microphone for Hey Cru (AEC, NS, AGC), noise subtraction, voicing and length checks, the model's second opinion; Try it judges like listening.

```
<en-US>
"Hey Cru" hears you, not the room.

- Training and listening record like a phone call: the phone's echo cancelling, noise suppression and level control, so how you hold it matters less.
- Background noise is taken out before your voice is compared, and noises and short words no longer wake it.
- Train Hey Cru again after updating.
</en-US>
```

## Release notes, 1.1.3-dev.11 (en-US)

Version code 42. Internal track. Since 1.1.3-dev.10 (code 41): Hey Cru learns from the owner's recordings (phrase match), never refuses a take the model missed.

```
<en-US>
"Hey Cru" learns your voice properly.

- Training no longer refuses a take because the built-in model didn't hear it: your five recordings are what it learns from.
- Said on its own, "Hey Cru" wakes when it matches your recordings, whatever your accent.
- Train again after updating.
</en-US>
```

## Release notes, 1.1.3-dev.10 (en-US)

Version code 41. Internal track. Since 1.1.3-dev.9 (code 40): Cru (rename, Sir, its name, persona, Docker), Cru's mark in the top bar, Hey Cru trained on the owner's voice.

```
<en-US>
Meet Cru, and train "Hey Cru" on your voice.

- The voice assistant is Cru (said like "crew") and calls you Sir. Say "Hey Cru" while it listens and it answers at once.
- Cru's mark replaces the mic in the top bar.
- "Hey Cru" listens only after you train it: say it five times in Voice assistant settings, then Try it.
- Cru learns how you like it to behave, and can see Docker containers.
</en-US>
```

## Release notes, 1.1.3-dev.9 (en-US)

Version code 40. Internal track. Since 1.1.3-dev.8 (code 39): a mid-turn message's card leaves when Claude reads it, in long chats too.

```
<en-US>
A fix for messages sent while Claude is working.

- In a long chat, a message Claude had already read stayed under the box as "Sending, not read yet" until the turn ended. It now leaves as soon as Claude reads it.
</en-US>
```

## Release notes, 1.1.3-dev.8 (en-US)

Version code 39. Internal track. Since 1.1.3-dev.7 (code 38): the mic in the top bar, the voice screen's microphone timeout, Hey Crundi on the sleeping voice screen, and the screen kept awake.

```
<en-US>
A mic in the top bar, and the voice screen winds down gently.

- Tap the mic next to the usage badge to talk to Crundi from anywhere in the app.
- The microphone turns off after a set time; noise in the room no longer keeps it on.
- Then the voice screen stays open, listening only for "Hey Crundi" to start again, before letting the phone sleep.
- Both times are in Voice assistant settings, under On the voice screen.
</en-US>
```

## Release notes, 1.1.3-dev.7 (en-US)

Version code 38. Internal track. Since 1.1.3-dev.6 (code 37): Hey Crundi (Phase 6), actions (Phase 4), memory (Phase 2), the Voice shortcut (Phase 5), the visualizer and liquid mic, pause before sending (D44), Claude and Deepgram apart (D46).

```
<en-US>
Crundi's voice assistant, complete for testing.

- "Hey Crundi": listen in the app, or in the background for 15 minutes to 2 hours.
- It acts: chats, cards, notes, schedules; asks first for weighty things, answer yes or no aloud.
- It remembers: a notebook, and anything said before.
- A live visualizer round the Crundi head; a liquid mic; your projects as cells.
- Speak slowly, it waits. Claude and Deepgram spend apart.

Needs Crundi server 1.21.6-dev.8.
</en-US>
```

## Release notes, 1.1.3-dev.6 (en-US)

Version code 37. Internal track. Since 1.1.3-dev.5 (code 36): the voice screen as a field of projects, streamed speech, the echo fix.

```
<en-US>
A new voice screen, and Crundi stops hearing itself.

- The Crundi head at the centre, voice lines that move as it listens and talks, your usage as arcs, and every project as a living cell showing its real state.
- Speech streams: Crundi starts talking almost at once.
- Crundi no longer takes its own voice for yours; talk over it to interrupt.

Needs Crundi server 1.21.6-dev.5 or newer for streamed speech.
</en-US>
```

## Release notes, 1.1.3-dev.5 (en-US)

Version code 36. Internal track. Since 1.1.3-dev.4 (code 35): billing days for Claude and Deepgram (D42).

```
<en-US>
Voice assistant: the spend limit follows your API billing month.

- App settings, Voice assistant: set the days Claude and Deepgram bill you; each part of the spend restarts on its own day.
- The Usage screen says when the voice spend restarts.

Needs Crundi server 1.21.6-dev.2 or newer for the voice assistant.
</en-US>
```

## Release notes, 1.1.3-dev.4 (en-US)

Version code 35. Internal track. Since 1.1.3-dev.3 (code 34): the voice
assistant (specs/voice-assistant.md, Phase 3) and its API spend on the
Usage screen.

```
<en-US>
Crundi's voice assistant, for testing.

- Hold the side key with Crundi as the digital assistant, or open Crundi Voice and keep Gemini.
- Live listening, spoken answers, talk over it to interrupt. Works on the lock screen.
- App settings, Voice assistant: setup, voice, model, monthly limit.
- The Usage screen shows the voice assistant's API spend.

Needs a Crundi server with the voice assistant; older servers say so.
</en-US>
```

## Release notes, 1.1.2 (en-US)

Version code 31. Production, since 1.1.1 (code 28): everything from
1.1.2-dev.1 and 1.1.2-dev.2.

```
<en-US>
Claude Code's own summaries in your chats.

- A recap when you come back to a chat that sat idle, or one you pick up again.
- Ask on the side: type /btw and a question, or use Ask on the side in the chat menu.
- Runs of tool calls fold into one line saying what they did; tap to open.
- Subagents show a line on where they have got to.
- An arrow back to the newest message when you scroll up a chat.

Needs a Crundi server, version 1.21.3 or newer, for recaps and asking on the side.
</en-US>
```

## Release notes, 1.1.2-dev.2 (en-US)

Version code 30. Since 1.1.2-dev.1 (code 29): the chat screen's actions
read the live chat (the recap's close button did nothing).

```
<en-US>
Fixes.

- The close button on a chat's recap now closes it.
- Sending a message hides the recap and the suggested reply at once.
- A message sent while Claude is busy leaves the Sending card once Claude reads it, even if you sent the same words before.
</en-US>
```

## Release notes, 1.1.2-dev.1 (en-US)

Version code 29. Since 1.1.1 (code 28): recaps (capability chat-recap),
side questions (chat-aside), folded tool batches and agent progress lines.

```
<en-US>
Claude Code's own summaries in your chats.

- A recap when you come back to a chat that sat idle, or one you pick up again.
- Ask on the side: type /btw and a question, or use Ask on the side in the chat menu. The answer is not added to the conversation.
- Runs of tool calls fold into one line saying what they did; tap to open.
- Subagents show a line on where they have got to.

Needs a Crundi server, version 1.21.3-dev.1 or newer, for recaps and asking on the side.
</en-US>
```

## Release notes, 1.1.1 (en-US)

Version code 28. Production, since 1.1.0 (code 18): everything from
1.1.1-dev.1 to 1.1.1-dev.9.

```
<en-US>
- Urgent alerts can take the screen and ring like an alarm: slide to attend or dismiss, snooze 5 to 60 minutes, ring 1 to 15 minutes.
- Approve secrets in one step, with a passphrase or your fingerprint.
- Allow chosen secrets for one chat, and revoke them.
- Edit a secret; old 6-digit PINs offer a passphrase on use.
- Secret requests in chat bubbles.
- What's new tour on the phone.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.9 (en-US)

Version code 27. Since 1.1.1-dev.8 (code 26): passphrases (capability
secret-passphrase), editing a secret (secret-edit), the upgrade prompt for
old locks (secret-upgrade), and refused saved locks forgotten everywhere.

```
<en-US>
Stronger secrets.

- Secrets are locked with a passphrase of 8+ characters, not only digits.
- A secret on an old 6-digit PIN offers to switch to a passphrase each time it is used.
- Edit a secret: change its passphrase, or its value, with the current one.
- A saved fingerprint passphrase the server refuses is forgotten, so the new one can be saved.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.8 (en-US)

Version code 26. Since 1.1.1-dev.7 (code 25): one-step secret approval
(PIN on the card, Approve and Reject, one height), save-with-fingerprint as
a tick box, and Secrets for this chat in a workbench pane's menu.

```
<en-US>
Approving a secret is one step now.

- The PIN box is on the request card straight away: Approve sends it, Reject refuses.
- With a saved PIN, the fingerprint sits in Approve's place until you type.
- Save PIN for fingerprint is a tick box on the card.
- Secrets for this chat is in a workbench chat's menu.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.7 (en-US)

Version code 25. Since 1.1.1-dev.6 (code 24): ring time and snooze for
urgent alerts (answers reported to alert_user), per-chat secret
pre-authorisation (server capability chat-secret-preauth), secret PINs
behind biometrics, and secret requests in chat bubbles.

```
<en-US>
Urgent alerts and secrets, made easier.

- Urgent alerts ring for 5 minutes (1 to 15 in App settings), with snooze for 5, 15, 30 min or 1 hour.
- Allow chosen secrets for one chat, for a time or until the chat ends; see and revoke them.
- Secret PINs behind your fingerprint: tap and the PIN goes in.
- Secret requests now show in chat bubbles.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.6 (en-US)

Version code 24. Since 1.1.1-dev.5 (code 23): the slider runs Attend or
Dismiss before it locks itself; each step of Attend goes in the
notification log.

```
<en-US>
Sliding a full-screen urgent alert to attend or dismiss now always acts.

- The slider no longer stops at the end without opening the chat.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.5 (en-US)

Version code 23. Since 1.1.1-dev.4 (code 22): Attend on the full-screen
alert no longer waits forever for the lock screen's answer.

```
<en-US>
Attending a full-screen urgent alert no longer gets stuck.

- After sliding to attend, the chat opens once you unlock, or waits behind the lock screen if you cancel the unlock.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.4 (en-US)

Version code 22. Since 1.1.1-dev.3 (code 21): each urgent alert is a
notification of its own, so the full-screen alert opens even when an
earlier alert is still in the shade.

```
<en-US>
Full-screen urgent alerts now open every time.

- A new alert no longer just updates an earlier one still in the notification shade, which kept it from taking the screen.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.3 (en-US)

Version code 21. Since 1.1.1-dev.2 (code 20): full-screen urgent alerts,
opt-in, with an attend/dismiss slider, and the one-time urgent alert setup.
Needs the Play Console's full-screen intent declaration (App content):
core function neither calling nor alarms.

```
<en-US>
Urgent alerts can now take the whole screen, like an alarm.

- Turn on Full-screen urgent alerts in App settings: a locked phone lights up with the alert.
- Slide right to attend, left to dismiss.
- A one-time setup after install offers full screen and ringing through Do Not Disturb.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.2 (en-US)

Version code 20. Since 1.1.1-dev.1 (code 19): urgent alerts keep ringing.
Server 1.21.2-dev.2 also stops sending a sounding "finished" right after a
chat's urgent alert.

```
<en-US>
Urgent alerts now keep ringing.

- An urgent alert is no longer cut short by the next notification: others arrive silently while it rings.
- A Dismiss button on the alert stops it without opening the app.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.1-dev.1 (en-US)

Version code 19. Everything new on the phone since 1.1.0 (code 18). Features
the server must also have (secrets, pause choices, skills from a link, urgent
alerts, the needs-cards option) appear only when the server lists them, so
the minimum server stays at 1.21.1-dev.12.

```
<en-US>
Build and watch factories from your phone, and much more.

- Create and edit factories, and follow a run live in a workbench pane.
- Skills in Settings, including install from a GitHub link.
- Webhooks for schedules and factory triggers.
- Urgent alerts that ring until you see them.
- Unsent text stays in the chat box; a sleeping chat wakes when you send.
- What's new after each update.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.1.0 (en-US)

Version code 18, the first native release. Same notes as 1.1.0-dev.2 (code 17),
which it replaces; it adds a note on each choice of a question from Claude.

Version code 17. Needs server 1.21.1-dev.12 or newer (the app's MIN_SERVER):
Docker, Factory and git history use routes older servers do not have. Code 16
(1.1.0-dev.1) was built with a 1.20 minimum and should not be released. The app is now native: every screen is drawn by the app
itself instead of the server's web page.

```
<en-US>
Crundi is now a native app.

- Every screen rebuilt for the phone: chats, workbench panes, files, git, board, mind map, schedules.
- Smoother scrolling, faster opening, full screen for any pane.
- Pictures and videos open with pinch to zoom; audio plays in the chat.
- Embeds, tables and code in replies, each with copy.
- Downloads show progress and where they were saved.
- Tap a path or link to open or copy it.

Needs a Crundi server, version 1.21.1 or newer.
</en-US>
```

## Release notes, 1.0.2-dev.3 (en-US)

Version code 15. The app's code is the same as 1.0.2-dev.2 (code 14); the
notes describe what is new since 1.0.1, the last release with notes.

```
<en-US>
Steadier connection and quieter notifications.

- The app stays connected while a bubble or live card is up, so a tap shows the chat at once instead of "Reconnecting".
- A renamed chat's live card follows the new name.
- No more being signed out when two windows renewed their login at the same moment.
- No bubble or buzz for the chat you already have open.

Needs a Crundi server, version 1.20 or newer.
</en-US>
```

## Release notes, 1.0.1 (en-US)

```
<en-US>
Fixes and improvements.

- Pair again when a phone's pairing has stopped working, replacing the old one.
- When a chat cannot open as a bubble, the app now says why.
- Chats that are already busy appear on the live card as soon as you open the app.

Needs a Crundi server, version 1.20 or newer.
</en-US>
```

The live-card catch-up needs server 1.20.1 or newer; against 1.20.0 the
app skips it without a word, so the requirement stays at 1.20.

## Release notes, 1.0.0 (en-US)

```
The first release of Crundi for Android.

- Pair with your own Crundi server by scanning a picture. No password on the phone.
- Notifications when Claude finishes or needs you, with reply, a suggested reply, and Approve or Deny.
- Chats that float as bubbles.
- A live card while Claude is working.
- Needs a Crundi server, version 1.20 or newer.
```
