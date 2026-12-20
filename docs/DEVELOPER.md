# Meet Recorder — Developer Guide

This guide is for people who want to change, test or release Meet Recorder. For end-user instructions see the [User Guide](USER_GUIDE.md).

Meet Recorder is a Chrome **Manifest V3** extension written in plain JavaScript (ES modules), HTML and CSS. It has **no runtime or build dependencies**: no bundler, no framework, no `npm install`. Node.js is only used to run checks, tests and the packaging script.

---

## Contents

1. [Quick start](#1-quick-start)
2. [Repository layout](#2-repository-layout)
3. [Architecture](#3-architecture)
4. [Message protocol](#4-message-protocol)
5. [State and storage](#5-state-and-storage)
6. [How the main features work](#6-how-the-main-features-work)
7. [Adding or fixing a meeting platform](#7-adding-or-fixing-a-meeting-platform)
8. [Testing](#8-testing)
9. [Debugging](#9-debugging)
10. [Build, CI and releases](#10-build-ci-and-releases)
11. [Conventions](#11-conventions)
12. [Known limitations and ideas](#12-known-limitations-and-ideas)

---

## 1. Quick start

Requirements: Chrome 116+ (126+ to record MP4), Node.js 22+, `zip` on the PATH (for `npm run build`).

```bash
git clone https://github.com/melur-cu/meet-recorder.git
cd meet-recorder
npm run ci        # syntax/manifest checks + unit tests + build
```

Load it in Chrome:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the repository folder (not `dist/`).
3. After editing code, click reload ↻ on the extension card and reload any open meeting tabs (content scripts are only injected on page load).

| Command | What it does |
|---|---|
| `npm run check` | Parses every JS file (content scripts as classic scripts, everything else as modules), checks that files referenced by `manifest.json` exist, and that `package.json` and `manifest.json` versions match |
| `npm test` | Runs the unit tests in `tests/*.test.mjs` with Node's built-in test runner |
| `npm run build` | Writes `dist/meet-recorder/` and `dist/meet-recorder-<version>.zip`. If `OAUTH_CLIENT_ID` is set, it is injected into the packaged manifest |
| `npm run ci` | All three, in order |

---

## 2. Repository layout

```
manifest.json              Extension manifest (permissions, content scripts, OAuth)
background.js              Service worker: message hub, state persistence, downloads, recovery
offscreen/                 Hidden page that captures and records (getUserMedia, MediaRecorder)
popup/                     Toolbar popup: start/pause/stop, switches, status
dashboard/                 Recording history (options page): play, save, export, Drive, delete
permission/                One-time microphone permission page with level meter
content/captions.js        Runs in meeting tabs: reads live captions, watches the mute button
lib/
  platforms.js             Supported platforms: hosts, caption selectors, mic-button rules (classic script)
  caption-merge.js         Merges successive caption snapshots into one line (classic script)
  db.js                    IndexedDB access (recordings, chunks, transcript)
  transcript-export.js     .txt, .docx (hand-built OOXML zip) and .pdf (canvas → JPEG → PDF)
  local-files.js           File/folder naming and "save to folder" settings (pure, testable)
  recording-files.js       Builds the media + transcript Blobs for one recording
  downloads.js             chrome.downloads wrapper that waits for completion
scripts/check.mjs          Static checks used by CI
scripts/build.mjs          Packaging script
tests/                     Unit tests (node --test)
docs/                      User and developer guides
.github/workflows/         CI and Release pipelines
```

**Classic vs module scripts.** Content scripts cannot be ES modules, so `lib/platforms.js` and `lib/caption-merge.js` are IIFEs that set globals (`globalThis.MeetRecorderPlatforms`, `globalThis.MeetRecorderCaptionMerge`). Extension pages and tests load them with a bare side-effect import: `import "../lib/platforms.js";`. Every other file is an ES module.

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Meeting tab
    CS[content/captions.js<br/>captions + mute watch]
  end
  P[popup] -- START_WITH_STREAM_ID<br/>RECORDER_COMMAND --> BG[background.js<br/>service worker]
  BG -- START_RECORDING / PAUSE / STOP / SET_OPTIONS --> OFF[offscreen.js<br/>MediaRecorder]
  OFF -- RECORDER_STATUS --> BG
  OFF -- RECORDER_STATUS --> P
  BG -- RECORDER_STATE --> CS
  CS -- TRANSCRIPT_ENTRIES / STATUS --> BG
  CS -- MEETING_MUTE --> OFF
  OFF -- SAVE_TO_DOWNLOADS --> BG
  BG -- chrome.downloads --> DL[(Downloads/Meet Recorder)]
  OFF -- chunks --> DB[(IndexedDB)]
  BG -- transcript --> DB
  D[dashboard] --> DB
  D -- Drive API --> G[(Google Drive)]
```

### Why there are so many contexts

Each piece runs where Chrome allows it:

| Context | Can do | Cannot do |
|---|---|---|
| **Popup** (`popup/`) | Call `chrome.tabCapture.getMediaStreamId()` from a user click | Stay alive: it is destroyed as soon as it closes |
| **Service worker** (`background.js`) | `chrome.storage`, `chrome.downloads`, `chrome.scripting`, `chrome.offscreen` | Use `getUserMedia`, `MediaRecorder`, `URL.createObjectURL`, DOM/canvas. It can be stopped at any time when idle |
| **Offscreen document** (`offscreen/`) | `getUserMedia`, Web Audio, `MediaRecorder`, IndexedDB, canvas, Blob URLs. Lives until closed | Use any `chrome.*` API except `chrome.runtime`: **no `chrome.storage`, no `chrome.downloads`**. Cannot show a permission prompt |
| **Content script** (`content/captions.js`) | Read the meeting page's DOM | Access extension storage directly, record media |
| **Extension pages** (`dashboard/`, `permission/`) | Everything a normal extension page can; can show the mic permission prompt | — |

Consequences that shape the code:

- The offscreen document **only sends messages**. The service worker persists its state to `chrome.storage.session` and performs downloads for it. (An early bug, Stop not working, came from calling `chrome.storage` in the offscreen page.)
- **Microphone permission** must be granted on a visible extension page (`permission/permission.html`) before the offscreen page can open the mic. The popup checks `navigator.permissions.query({ name: "microphone" })` before starting.
- The service worker can be restarted at any time, so it keeps no important in-memory state.

---

## 4. Message protocol

All messages go through `chrome.runtime.sendMessage` (or `chrome.tabs.sendMessage` to the meeting tab). `target` routes a message; listeners ignore messages not meant for them.

| Type | From → to | Payload / purpose |
|---|---|---|
| `START_WITH_STREAM_ID` | popup → background | `streamId, tabTitle, tabUrl, tabId, platform, micDeviceId, format, options`. Background rejects it if a recording is already running, creates the offscreen document and forwards `START_RECORDING` with the `localSave` settings |
| `RECORDER_COMMAND` | popup → background | `command` (`PAUSE_RECORDING`, `RESUME_RECORDING`, `STOP_RECORDING`, `SET_OPTIONS`) and `options`; forwarded to offscreen |
| `RECORDER_ALIVE` | popup → background | Returns `{ alive }`: whether the offscreen document exists. Used to clear stale "recording" state |
| `START_RECORDING`, `PAUSE_RECORDING`, `RESUME_RECORDING`, `STOP_RECORDING`, `SET_OPTIONS` | background → offscreen | Recorder control |
| `RECORDER_STATUS` | offscreen → popup + background | Full recorder state (see below). Background saves it as `recorderState` and forwards it to the meeting tab |
| `RECORDER_STATE` | background → meeting tab | Same state; starts/stops caption capture and the mute watcher. If the tab has no content script (opened before install), background injects it |
| `TRANSCRIPT_ENTRIES` | content → background | `recordingId, entries[]`; stored in IndexedDB |
| `TRANSCRIPT_STATUS` | content → background + popup | `recordingId, platform, captionsOn, lines`; saved as `transcriptState` |
| `MEETING_MUTE` | content → offscreen (broadcast) | `recordingId, muted` (`true`/`false`/`null`); gates the mic gain |
| `SAVE_TO_DOWNLOADS` | offscreen → background | `recordingId, folder, files[{ kind, filename, url }]` with Blob URLs; background downloads them and replies when done |
| `LOCAL_SAVE_STATUS` | background (or offscreen on failure) → popup | `recordingId, folder, saved, failed, error`; saved as `localSaveState` |
| `GET_RECORDINGS`, `GET_RECORDING`, `DRIVE_UPLOAD_COMPLETE` | page → background | Legacy helpers; the dashboard now reads IndexedDB directly |

**Access control.** Messages with `target: "background"` are only accepted from extension pages (`fromExtensionPage(sender)` in `background.js`). Content scripts may only report captions, caption status and mute state.

**`RECORDER_STATUS` fields:** `status` (`recording`, `paused`, `saved`, `error`), `recordingId`, `tabId`, `platform`, `mimeType`, `microphoneIncluded`, `micError`, `options`, `meetingMuted`, `startedAt`, `pausedAt`, `accumulatedPauseMs`, `updatedAt`, plus `durationMs`, `chunkCount`, `warning` (why it stopped by itself) or `error` where relevant.

---

## 5. State and storage

### `chrome.storage.local` (persists)

| Key | Written by | Contents |
|---|---|---|
| `recordingOptions` | popup | `{ mic, followMute, meetingAudio, video, transcript }` |
| `recordingFormat` | popup | `"mp4"` or `"webm"` |
| `micDeviceId` | permission page | Chosen microphone (`""` = default) |
| `localSave` | popup, dashboard | `{ autoSave, folder, transcriptFormats[] }`, always read through `normalizeLocalSave()` |
| `meetRecorderSettings` | background (first install), dashboard | `{ driveFolderId, microphoneEnabled }` |

### `chrome.storage.session` (cleared when Chrome or the extension restarts)

| Key | Contents |
|---|---|
| `recorderState` | Last `RECORDER_STATUS`; lets the popup restore its controls and timer |
| `transcriptState` | Last `TRANSCRIPT_STATUS` |
| `localSaveState` | Result of the last automatic folder save |

### IndexedDB `meet-recorder-db` (version 2, `lib/db.js`)

| Store | Key | Index | Record |
|---|---|---|---|
| `recordings` | `id` | — | See below |
| `chunks` | `key` = `"<recordingId>:<index>"` | `recordingId` | `{ recordingId, index, blob }`, one per 2-second `MediaRecorder` slice |
| `transcript` | `key` = `"<recordingId>:<entryId>"` | `recordingId` | `{ recordingId, id, speaker, text, offsetMs, clock }` |

Recording record:

```js
{
  id, title, platform /* "meet" | "teams" */, sourceUrl,
  startedAt, endedAt, durationMs, mimeType, chunkCount, hasVideo,
  status,              // "recording" | "saved" | "recovered" | "failed"
  microphoneIncluded,
  driveFileId, driveWebViewLink, driveUploadedAt,
  savedToFolderAt, localFolder, localFiles
}
```

Records made before Teams support have no `platform`; treat that as Meet (`platformName()` does).

**Data lifetime.** All storage belongs to the extension ID. An unpacked extension's ID comes from its folder path, so loading the code from another folder starts with an empty history. If you change the schema, bump `DB_VERSION` and only add stores/indexes in `onupgradeneeded`; never drop user data.

---

## 6. How the main features work

### Recording pipeline (`offscreen/offscreen.js`)

1. The popup gets a tab stream ID from `chrome.tabCapture.getMediaStreamId()` (this must happen in the click handler).
2. The offscreen page opens the tab with `getUserMedia({ chromeMediaSource: "tab" })` and builds a Web Audio graph:

   ```
   tab audio ──┬──────────────► speakers (keeps the meeting audible)
               └─► tabGain ──┐
   microphone ──► micGain ───┴─► MediaStreamDestination ─► MediaRecorder (+ tab video)
   ```

   Switches change gains (0 = off) instead of adding or removing tracks, so `MediaRecorder` never restarts. `MIC_GAIN` is 1.5. Video cannot be toggled after start.
3. `MediaRecorder.start(2000)` emits a chunk every 2 s; each is written to IndexedDB at once, so long meetings never sit in memory.
4. On stop, pending writes are awaited, the record is finalized (`status: "saved"`, duration excluding pauses) and `RECORDER_STATUS: saved` is sent.

Format choice (`chooseMimeType`): MP4 (H.264/AAC) when supported (Chrome 126+), otherwise WebM (VP9/VP8 + Opus). With Video off the recording is audio-only (`audio/mp4` → `.m4a`, or `audio/webm`).

**Automatic stops** (`autoStop(reason)`): when a tab track ends (tab closed, reloaded, capture revoked) or when a chunk can't be stored (disk full). The reason is sent as `warning` and shown in the popup.

### Following the meeting's mute

`content/captions.js` polls the platform's mic button every 250 ms (`readMeetingMuted()` → `micMutedFromElement()` in `lib/platforms.js`) and sends `MEETING_MUTE` on changes. The offscreen page records the mic only when `micShouldRecord()`: mic on, stream open, and not (`followMute` and muted). An unknown state (`null`) records, so a changed page layout never silently drops the user's voice.

### Transcripts

`content/captions.js` finds the platform's caption region and blocks (selectors in `lib/platforms.js`, with fallbacks), uses a `MutationObserver` plus a 1 s interval, and keeps one entry per caption block (`WeakMap` block → entry). Meet and Teams rewrite captions as speech is recognized; `mergeText()` in `lib/caption-merge.js` merges snapshots, matching case- and punctuation-insensitively. Changed entries are flushed to the background every second and on pause/stop. Offsets exclude paused time.

### Exports (`lib/transcript-export.js`)

- **.txt**: header + `[hh:mm:ss] Speaker: text`, CRLF line endings.
- **.docx**: minimal OOXML package in a stored (uncompressed) zip built by `zipStore()` with CRC-32.
- **.pdf**: pages are laid out and drawn on a canvas, encoded as JPEG and wrapped by `buildImagePdf()`. Drawing text on a canvas means every script (including Assamese, Bengali, CJK) renders without embedding fonts; the trade-off is that PDF text isn't selectable.

### Save to a folder

When a recording stops and `localSave.autoSave` is on, the offscreen page waits 3 s for the last caption lines (`TRANSCRIPT_SETTLE_MS`), builds the files with `buildRecordingFiles()`, creates Blob URLs and asks the background to download them (`SAVE_TO_DOWNLOADS`), because offscreen pages can't use `chrome.downloads`. Paths come from `localFilePaths()`:

```
<folder>/<YYYY-MM-DD HH-mm> <title>.<mp4|m4a|webm>
<folder>/<YYYY-MM-DD HH-mm> <title> transcript.<txt|docx|pdf>
```

Chrome only allows extensions to write inside the Downloads directory, so `<folder>` is always relative to it; `sanitizeFolder()` strips `..`, absolute paths and characters Windows forbids. The dashboard's **Save to folder** and **Save all** buttons use the same code from a page context.

### Crash recovery

If Chrome closes, crashes or the extension is reloaded mid-recording, the record stays `status: "recording"`. On `runtime.onStartup` and `runtime.onInstalled`, `recoverInterruptedRecordings()` marks such records `recovered` (chunks exist; duration estimated at 2 s per chunk) or `failed` (no chunks). The popup also asks `RECORDER_ALIVE` and clears stale state.

### Google Drive (`dashboard/dashboard.js`)

`chrome.identity.getAuthToken()` with the `drive.file` scope (only files the app creates). Uploads use the **resumable** protocol: one POST with metadata returns an upload URL, then one PUT sends the Blob. A 401 removes the cached token and retries once. Needs a Chrome-extension OAuth client ID in `manifest.json` (see the README's Drive setup); `scripts/build.mjs` can inject one from `OAUTH_CLIENT_ID`.

---

## 7. Adding or fixing a meeting platform

Meeting sites change their markup without notice. Almost all platform knowledge is in **`lib/platforms.js`**.

To fix broken captions or mute detection:

1. Join a test meeting, turn captions on, and inspect the caption area with DevTools.
2. Update the selector lists (`region`, `block`, `speaker`, `text`, `micButton.selectors`, labels). Put the new selector first and keep old ones as fallbacks.
3. Add a case to `tests/platforms.test.mjs` if mute detection logic changed.
4. Reload the extension and the meeting tab, record a minute, check the transcript and the popup's mute hint.

To add a platform (for example, Zoom web):

1. Add an entry to `PLATFORMS` in `lib/platforms.js` (`id`, `name`, `hosts`, `captionsHowTo`, `captions`, `micButton`).
2. Add its origins to `host_permissions` **and** `content_scripts[0].matches` in `manifest.json`.
3. Add its display name to `PLATFORM_NAMES` in `lib/transcript-export.js`.
4. Update the popup/dashboard wording, the README and the User Guide.
5. Add tests for `platformForUrl()` and mute detection.

---

## 8. Testing

### Automated

`npm test` runs `tests/*.test.mjs` (Node test runner, no dependencies):

| File | Covers |
|---|---|
| `transcript-export.test.mjs` | Text output, .docx zip structure and CRCs, XML escaping, PDF structure |
| `caption-merge.test.mjs` | Merging of caption snapshots |
| `platforms.test.mjs` | URL matching and mute-button detection |
| `local-files.test.mjs` | Folder/file sanitizing, naming, settings normalization |

Keep logic that doesn't need Chrome in pure modules (like `local-files.js`) so it can be unit-tested. Code that needs Chrome APIs, `MediaRecorder` or a canvas is tested by hand.

### Manual checklist (before a release)

- [ ] Meet: record ~1 minute with all switches on; stop; play it back with sound from both sides
- [ ] Meet: mute/unmute in the meeting with **Match meeting mute** on; muted parts are silent
- [ ] Meet: captions on → transcript lines appear in the popup; .txt/.docx/.pdf open correctly
- [ ] Teams (browser): same as above
- [ ] Pause/resume: timer and transcript offsets skip the pause
- [ ] Video off → audio-only `.m4a`/`.webm`
- [ ] WebM format selected → `.webm`
- [ ] Auto-save: files appear in `Downloads/Meet Recorder`; popup reports the count
- [ ] Close the meeting tab while recording → stops and saves with a notice
- [ ] Quit Chrome while recording, reopen → recording shows as **Recovered** and plays
- [ ] Popup closed and reopened during recording → controls and timer restored
- [ ] Update over an existing install (same folder) → history kept

---

## 9. Debugging

| What | Where |
|---|---|
| Service worker logs | `chrome://extensions` → Meet Recorder → **Inspect views: service worker** |
| Recorder (offscreen) logs | Same place, **offscreen/offscreen.html** appears under *Inspect views* while it exists |
| Popup | Right-click the popup → **Inspect** |
| Caption / mute script | DevTools on the meeting tab → Console (select the extension's context in the context dropdown) |
| Stored data | DevTools on the dashboard page → **Application** → IndexedDB → `meet-recorder-db`; Storage → Extension storage |
| Session state | In the service worker console: `await chrome.storage.session.get()` |
| Downloads | `chrome://downloads` shows each saved file and errors such as `FILE_FAILED` |

Common problems:

- **Changes don't take effect**: reload the extension *and* the meeting tab.
- **Mic silent in recordings**: permission was never granted on the permission page, or the offscreen page logged `NotAllowedError`.
- **"Extension context invalidated" in a meeting tab**: the extension was reloaded; the old content script is orphaned. Reload the tab.
- **Transcript empty**: captions are off, or the platform changed its markup (see section 7).

---

## 10. Build, CI and releases

**CI** (`.github/workflows/ci.yml`): on every push to `main` and every pull request, runs `check`, `test` and `build` on Node 22 and 24 and uploads the zip as an artifact (14 days).

**Release** (`.github/workflows/release.yml`), triggered by pushing a `v*` tag:

1. Fails if the tag doesn't equal `manifest.json`'s version.
2. Runs checks and tests, builds the zip (injecting the `OAUTH_CLIENT_ID` secret if set).
3. Creates the GitHub Release with generated notes, or replaces the zip if the release already exists.
4. Optionally uploads and publishes to the Chrome Web Store when `CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET` and `CWS_REFRESH_TOKEN` secrets are set; otherwise that job is skipped.

To release:

```bash
# 1. bump "version" in BOTH manifest.json and package.json (npm run check enforces this)
npm run ci
git commit -am "Release 1.3.0"
git tag v1.3.0
git push origin main v1.3.0
```

Versioning: patch for fixes, minor for new features, major for breaking changes (for example, a storage change that can't migrate old data).

---

## 11. Conventions

- **No dependencies.** Prefer small, self-contained code (the .docx and .pdf writers are examples). Any new dependency must work without a bundler.
- **Fail open on privacy-neutral uncertainty, fail safe on data.** An unknown mute state still records the voice; storage errors stop the recording cleanly rather than losing it silently.
- **Never lose recordings.** Write chunks immediately, finalize on stop, recover on restart, and never drop IndexedDB data in migrations.
- **Least privilege.** Keep the `drive.file` scope; don't add host permissions beyond meeting sites and Google APIs. New permissions show a warning to existing users on update.
- **User-facing text** is plain and tells the user what to do next. Update the User Guide when behaviour changes.
- **Selectors** for third-party pages live only in `lib/platforms.js`.
- Run `npm run ci` before committing; keep commits focused with descriptive messages.

---

## 12. Known limitations and ideas

- Records what Chrome renders in the tab (one mixed video/audio track), not separate participant streams.
- WebM files from `MediaRecorder` have no duration header, so some players can't seek them. MP4 (default) is unaffected; a fix would rewrite the EBML header after recording.
- Caption and mute selectors are undocumented and may break when Meet or Teams update.
- PDF transcripts are images (text not selectable or searchable).
- Only one recording at a time.
- Files can only be saved inside the Downloads folder (Chrome restriction).
- Unpacked installs lose their history if moved to another folder. Ideas: a fixed `key` in the manifest for a stable ID (only for new installs, as it changes the current ID), and Backup/Restore of the whole history to a single file.
