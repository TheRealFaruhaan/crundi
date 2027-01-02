# Device drawer (PC client)

A phone in the PC client (`native-v2/`, GPUI): a real Android phone, an Android emulator or an iOS simulator, live in a drawer beside the workbench, used by hand or by Claude. Drawn by the client itself, never a web page in a browser tab (owner, 2 Jan 2027).

**When:** after Code mode, phase 8 (owner, 2 Jan).

**Status:** research done 2 Jan 2027, nothing built or measured. What is not proven is marked *to test*.

## Decisions so far

- Built in, not in a browser tab (owner, 2 Jan).
- One drawer for both systems, with one connector per kind of device (proposed with iOS in mind, 2 Jan).
- Android first, iOS as a later step, once there is a PC client for the Mac.
- Part of the PC client on the computer it runs on, like the browser drawer. Never through a worker, and no device on another computer (owner, 2 Jan).
- Tinydroid is not built in. See "Tinydroid".

## Devices

| Device | Runs on | Good for | Cost and limits |
| --- | --- | --- | --- |
| The owner's Android phone | USB or wireless debugging to a PC | Google services, push, real behaviour | Almost no PC memory. Claude needs approval |
| Android emulator (Google's) | Linux, Windows or Mac with hardware virtualization | Clean tests, newer Android, Claude on its own | About 3 GB. From API 37 a phone image needs at least 4 GB |
| iOS simulator | A Mac with Xcode only | The owner's own apps | Simulator builds only: no App Store apps, no normal `.ipa`. No camera |
| Tinydroid, installed by the owner | A real Windows or Linux PC | A quick look at simple apps, debug builds | Only if its author agrees |

The server cannot host an emulator: it is a virtual machine without `/dev/kvm`. The owner's PC (`farhan-RP-15`) has `/dev/kvm`, adb and the SDK, but no emulator or system image yet. Its 14 GB is tight beside a Rust build.

Real iPhones are out of scope: they need Apple developer signing.

## How it connects

| | Android | iOS |
| --- | --- | --- |
| Install, open, logs | adb | idb (`simctl` for the simulator's own state) |
| Live video and touch | the scrcpy server, over adb | idb |
| Reading the screen | `uiautomator` | idb's accessibility calls |
| Licence | scrcpy Apache-2.0 | idb MIT |

- **scrcpy.** Crundi ships its server file (Apache-2.0, with its notice), pushes it to the device and speaks its protocol. That protocol is internal to scrcpy and changes between versions, so the server file and our side are pinned together and updated as one. Video can be H.264, H.265, AV1, VP8 or VP9, as far as the device can encode it.
- **A screen of its own on a phone.** scrcpy can open an app on a separate virtual display, so the phone need not mirror what the owner is doing. Some phones limit this: *to test* on his.
- **The emulator.** Started without its window and reached through adb like a phone. It also has a gRPC interface with screen pictures and input, a second way if video is too slow. That port has no sign-in by default: bind 127.0.0.1 only. It is downloaded from Google when first wanted, with Google's terms accepted by the user; Crundi does not ship it.
- **idb.** Its companion runs on the Mac. It uses private parts of Xcode, so a new Xcode can break it: pin a version and say plainly when the Xcode is too new.
- **Not taken:** Waydroid and redroid (Linux only), ws-scrcpy and Tango (made for web pages; worth reading for the protocol).

### Where the device is

On the computer the client runs on, always. The client starts and talks to adb, scrcpy, the emulator and idb itself, and the picture never leaves that computer. So an iOS simulator shows only in the client on a Mac.

Claude's chats run on the server, so its tools reach the device through the connected client, the way the browser drawer's do: a command goes down, and the answer (a list of elements, a picture, log lines) comes back. No video goes through the server. With no client connected, the tools say so; with several, the one used last or the one named.

## The drawer

- Opens and closes like the browser drawer, in the same place. Whether the two can be open at once is to be drawn in the mockup.
- **Picker:** the devices that are there, each with its name, system version and where it runs; start an emulator or simulator; connect a phone.
- **Controls:** Back, Home and Recents (Android), Home (iOS), rotate, screenshot, keep on top. An icon where an icon is enough, no labels that repeat the screen.
- **By hand:** mouse as touch, wheel as scroll, the PC's keyboard, copy and paste both ways, drop an APK (or an iOS simulator app) to install it, drop another file to send it.
- **Logs** of the open app, on demand.
- **Screenshot to chat:** the picture goes into the message box of the chat beside it.
- **Nothing drawn while idle.** A new picture only when the device sends one; streaming stops when the drawer is closed, hidden or the window is minimised.
- All sizes and colours from the theme, the shared components, flat icons.

The web page, the compact page and Android do not get the drawer itself, as with the browser drawer. What they show instead (at least Claude's screenshots in the chat) is a question below.

## Claude's tools

One set for both systems:

| Tool | Does |
| --- | --- |
| `device_list`, `device_start`, `device_stop` | What is there; start or stop an emulator or simulator |
| `device_install`, `device_open`, `device_close_app` | Put an app on it, open it, end it |
| `device_screen` | The screen as a list of elements with their text and place, and a picture when asked |
| `device_tap`, `device_swipe`, `device_type`, `device_key` | Use it, by element or by place |
| `device_logs` | The app's log since a moment |

- The owner sees Claude's touches in the drawer, as with the cursor in the browser drawer.
- [mobile-mcp](https://github.com/mobile-next/mobile-mcp) (Apache-2.0) does this part for both systems. Use it or borrow from it: decide when building step 3.

### Safety

- **A real phone:** each chat asks before it uses it, as for a homepool browser, and the owner can end it at once from the drawer. It holds his messages, bank and sign-in codes, so a picture or screen list is private data.
- **An emulator or simulator** Crundi made: no asking.
- Collaborators never see or reach devices.
- adb gives full control of a device to whoever reaches its port. It stays on 127.0.0.1 and is never forwarded or exposed.
- APKs come from anywhere: installing on a real phone always shows the app's name and asks.

## Tinydroid

[Tinydroid](https://github.com/zhinea/tinydroid) runs Android 11 apps without an emulator: 6 MB idle against 2,962 MB for Google's emulator, by its own figures. Not run by us.

Why it is not built in:

- **Licence.** PolyForm Noncommercial, plus an allowance for solo developers' own apps. Its README asks for a paid licence when it "becomes a part or a feature of another product".
- **It blocks automation of released apps**, on purpose: adb and scripts can tap and read only debuggable apps. Clicks on its own page count as a person; Claude must not use that to get round the rule.
- One app at a time, no background work, no Google services, no push, arm64 native code only, and one per computer, never in a virtual machine.
- Created on 28 December 2026, and it changes daily.

If the owner wants it: write to the author (fadla@biome.id) about a licence, or about Crundi connecting to a copy the user installed. scrcpy probably does not work with it, so it would need a connector of its own. Its statistics can be turned off with `--no-stats`.

## Steps

1. **Test first, on the owner's PC.** A phone and an emulator live in a bare GPUI window. The client has no video decoder today, so this decides whether the plan holds. Measure on Linux: delay from touch to picture, frames per second, memory and CPU of client and emulator, and CPU with a still screen. On Windows check that it builds and shows a picture (the VM is not for speed). Compare decoding on the graphics card with decoding on the processor, and the licences and patent terms of each decoder. End with a written recommendation and the owner's decision.
2. **The drawer by hand, Android.** Mockup first, seen by the owner. Then the picker, the controls, install by drop, logs, screenshot to chat, emulator download and start.
3. **Claude's tools, Android.** With approval for a real phone.
4. **iOS simulator.** Needs a Mac with Xcode and a released PC client for the Mac, which does not exist today: CI compiles the client on macOS, but no package is made and nobody has seen it run there. That is work of its own, before this step.
5. **Tinydroid**, only if its author agrees.

Each step can ship on its own.

## Later and optional: network tools

A card of its own, not part of the steps above (owner, 2 Jan). The drawer is finished without it. Order when it is built: web pages inside apps and a slow or offline network, then the request list for our own debug builds, then the emulator, then the iOS simulator.

Asked for by the owner, 2 Jan. From general knowledge of adb, the emulator and `simctl`, not yet checked against the versions we would use: *to test*.

**See what an app sends.** A list of requests like a browser's network panel: method, address, status, size, time, and for each its headers and body, with filter, copy as cURL, clear and export (HAR). Crundi runs a local proxy and points the device at it for as long as the panel is on.

What can be read depends on the app and the device, and the panel says which case it is:

| Case | What shows |
| --- | --- |
| Our own debug builds that trust Crundi's certificate (a few lines in the app's debug config) | Everything |
| Other apps on an emulator image that allows root (not the Play Store images) | Most things, with the certificate in the system's store |
| iOS simulator, certificate added with `simctl` | Most things, but the proxy is the Mac's own setting, so it can catch the Mac's traffic too |
| Released apps on a real phone | Host names, sizes and times only: Android apps do not trust certificates a user adds unless they say so |
| Apps that pin their certificate, or go past the proxy | Host names at best, or nothing. Crundi does not break pinning |

**Crundi's certificate is an optional step** (owner, 2 Jan): "Read encrypted traffic" in the panel, off by default, with one button to put it on the device and one to take it off. Without it the panel shows hosts, sizes and times. Where it goes decides what it opens:

- **Emulator with a root image:** the system store, set up by Crundi, so apps trust it with no change. From Android 14 the system's certificates sit in a read-only module, so it has to be laid over at each start: *to test*.
- **Real phone:** the user store. Android makes the owner confirm it himself in Settings and then shows that the network may be monitored. Since Android 7 apps ignore that store unless they opt in; our own apps do so in their debug build, Chrome does by itself.
- **Rooted phone:** the system store is possible. Crundi never roots a phone.
- **iOS simulator:** `simctl` adds it as trusted.

**Where it can be read.** An app encrypts inside its own process, before Android or the network sees anything, so there is no point further out where the traffic is plain. Two places work: the proxy, when the app trusts the certificate; and the app itself, before it encrypts:

- **Our own apps:** a small debug-only piece in the app hands its requests to the panel. No certificate or proxy needed. *To test* whether it is worth it beside the certificate.
- **Emulator with root:** a tool on the emulator can read from the system's encryption library as apps use it, without a certificate. Apps that bring their own library (Flutter, some browsers) need more. Later, *to test*.
- **Real phone, released apps:** neither, without root.

**Catching apps that ignore the proxy.** A local VPN on the phone (the Crundi app could be it) sees all its traffic, whatever the app does. It makes more connections visible, not more of them readable: that still depends on the certificate. Later, if the proxy turns out to miss much.

Never: changing and re-signing other people's apps to get round this.

**Web pages inside apps.** For a WebView whose app allows debugging, Chrome's own developer tools connect over adb: requests, console and elements, with no certificate. This can come first, as the client already speaks to Chromium.

**Change the network.** On an emulator: speed, delay, offline. On a phone: Wi-Fi and mobile data on or off, and only after asking. On an iOS simulator nothing per device is built in, so only what the proxy can slow or refuse.

**Choose the way out**, as in the browser drawer: this PC, the server or homepool, through the same proxy. It also lets an app reach a dev server on `127.0.0.1` of the PC or the server (`adb reverse` for the PC; the emulator's `10.0.2.2`).

**For Claude:** `device_network` (the requests since a moment, one in full, filter), `device_network_set` (on, off, speed, offline, way out).

**Rules**
- Off by default, started by hand or by a chat that has the device. On a real phone it asks on its own, apart from using the phone: it can show sign-ins and messages.
- Passwords, cookies and tokens are hidden in the list and from Claude until the owner shows them.
- Requests stay in memory on the PC with the device and go when the panel closes, unless exported.
- The proxy setting is always put back: when the panel closes, the client ends, the cable is pulled (at the next connection) and after a crash. A phone left pointing at a proxy that is gone has no internet.
- Each installation makes its own certificate; its key never leaves the PC. It is removed with the device's setup.

## Open questions for the owner

1. Is there a Mac to build and test the Mac client on? Step 4 waits for it.
2. Should the phone app and the web page see a device too, watching or also touching? It adds a video path to both.
3. Which phone is the first to test with, and is wireless debugging fine, or USB only?

## Sources

Read 2 Jan 2027: [scrcpy](https://github.com/Genymobile/scrcpy) (v5.2; `doc/develop.md`, `doc/video.md`), [its virtual displays](https://github.com/Genymobile/scrcpy/blob/master/doc/virtual_display.md), [emulator release notes](https://developer.android.com/studio/releases/emulator), [emulator gRPC and web samples](https://github.com/google/android-emulator-container-scripts), [idb](https://github.com/facebook/idb), [serve-sim](https://github.com/EvanBacon/serve-sim), [mobile-mcp](https://github.com/mobile-next/mobile-mcp), [Tinydroid's README, usage and privacy pages](https://github.com/zhinea/tinydroid). The emulator notes, its gRPC interface and serve-sim were read as search summaries, not in full.
