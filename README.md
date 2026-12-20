# Meet Recorder — Chrome Extension

[![CI](https://github.com/melur-cu/meet-recorder/actions/workflows/ci.yml/badge.svg)](https://github.com/melur-cu/meet-recorder/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/melur-cu/meet-recorder)](https://github.com/melur-cu/meet-recorder/releases/latest)

A Manifest V3 Chrome extension that records the active **Google Meet** or **Microsoft Teams** (web) tab (rendered video + tab audio), optionally mixes in the user's microphone, captures a transcript from Meet's captions, stores recordings in IndexedDB, and can upload a selected recording to Google Drive.

> 📖 **New here? Read the [User Guide](docs/USER_GUIDE.md)**: install in 2 minutes, record your first meeting, export transcripts, troubleshooting.
>
> 🛠️ **Developers:** see the [Developer Guide](docs/DEVELOPER.md) for architecture, message protocol, storage, testing and releases.

## Features

- Start / pause / resume / stop from the extension popup
- **Match meeting mute** (default on): your microphone is recorded only while you're unmuted in Meet/Teams
- On/off switches for **Microphone**, **Meeting audio**, **Video** and **Transcript**. Microphone, meeting audio and transcript can be switched during a recording; turning Video off before starting makes an audio-only recording (`.m4a` or `.webm`)
- Works with Google Meet (`meet.google.com`) and Microsoft Teams in the browser (`teams.microsoft.com`, `teams.cloud.microsoft`, `teams.live.com`). The Teams desktop app can't be recorded
- Captures the active meeting tab's rendered video and tab audio
- Requests microphone permission and mixes the microphone into the recording
- Continues recording when the popup closes (capture runs in an offscreen document)
- Stores media chunks in IndexedDB to avoid holding the entire meeting in memory
- Recording history with playback, download, search and delete
- Automatic save to a folder on the computer: when a recording stops, its video and transcripts (`.txt`, `.docx`, `.pdf`) are written to `Downloads/Meet Recorder` (folder and formats configurable; "Save all recordings to folder" copies older ones)
- Transcript captured from Meet's or Teams' live captions (speaker names + timestamps), exported as `.txt`, Word `.docx` or `.pdf`
- Optional Google Drive upload using the `drive.file` OAuth scope

## Important limitations

1. This records what Chrome renders in the selected Meet tab. It does not provide separate original video/audio tracks for each participant.
2. Your own voice is not part of the Meet tab's audio, so it comes from the microphone. The recorder runs in a hidden offscreen page where Chrome cannot show a permission prompt, so the first time you press Start the extension opens a **Microphone access** tab: click **Allow microphone** there once. You can choose which microphone to use on the same page (popup → *Microphone settings*). The microphone is recorded directly by the extension, not through the meeting. With **Match meeting mute** on (the default), the recorder watches the meeting's mic button and silences your microphone while you're muted there; if the button can't be read, it records to be safe and the popup says so.
3. Recordings are saved as **MP4** by default (choose MP4 or WebM in the popup). MP4 recording needs Chrome 126 or newer; older Chrome versions automatically fall back to WebM. Existing WebM recordings are not converted; use a tool such as VLC or HandBrake if you need them as MP4.
4. Local recordings are stored in this Chrome profile's IndexedDB. Browser storage can be cleared and has quota limits. Download important recordings as a backup.
5. Google Drive upload requires the extension owner to configure a Google Cloud OAuth client. The included placeholder client ID will not work until replaced.
6. The extension cannot record after Chrome is closed. Keep the Meet tab and Chrome running.
7. Transcripts come from the platform's live captions, so **captions must be on** (Meet: press `C`, and the extension also tries to turn them on; Teams: More → Language and speech → Show live captions). Only speech spoken while recording and while captions are on is captured. Caption accuracy is the platform's, and the caption reader depends on each platform's page markup: if Google or Microsoft change it, update the selector lists in `lib/platforms.js`.
8. Use recording only with appropriate participant notice/consent and in accordance with applicable law, workplace policy and Google Meet terms.

## Install

Quick version (full walkthrough in the [User Guide](docs/USER_GUIDE.md#2-install)):

1. Download `meet-recorder-<version>.zip` from the [latest release](https://github.com/melur-cu/meet-recorder/releases/latest) and unzip it to a permanent folder (or clone this repo).
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`.
3. Pin the extension, open a Google Meet tab, click the icon and press **Start recording**. Allow the microphone once when asked.

Chrome 116 or newer is required; MP4 recording needs Chrome 126 or newer.

## Google Drive setup (optional)

Drive upload is deliberately opt-in. The extension requests only `https://www.googleapis.com/auth/drive.file`.

1. Create or select a project in the Google Cloud Console.
2. Enable **Google Drive API** for that project.
3. Configure the OAuth consent screen. Add your account as a test user while the app is in testing.
4. Create an OAuth client ID of type **Chrome Extension**.
5. Enter the extension ID shown on `chrome://extensions` in the OAuth client's application ID field.
6. Copy the generated client ID.
7. Replace `REPLACE_WITH_YOUR_CHROME_EXTENSION_OAUTH_CLIENT_ID` in `manifest.json` with that client ID.
8. Reload the extension on `chrome://extensions`.
9. Open the extension's Recording history page and click **Connect Drive**.
10. Optionally paste a Drive folder ID and click **Save folder**. The folder must already exist and be accessible to the connected Google account.
11. Click **Upload to Drive** beside a saved recording.

The first upload uses the Drive multipart upload endpoint. Large recordings may need a resumable-upload implementation; this starter uses multipart upload and is best suited to modest file sizes.

If you change the extension ID (for example, by loading it from a different folder or publishing a different package), update the OAuth client configuration.

## Project structure

```text
meet-recorder/
├── manifest.json
├── background.js
├── README.md
├── docs/
│   ├── DEVELOPER.md
│   └── USER_GUIDE.md
├── content/
│   └── captions.js
├── lib/
│   ├── platforms.js
│   ├── caption-merge.js
│   ├── db.js
│   ├── downloads.js
│   ├── local-files.js
│   ├── recording-files.js
│   └── transcript-export.js
├── permission/
│   ├── permission.html
│   └── permission.js
├── offscreen/
│   ├── offscreen.html
│   └── offscreen.js
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── dashboard/
│   ├── dashboard.html
│   ├── dashboard.css
│   └── dashboard.js
└── icons/
    ├── icon16.png
    ├── icon32.png
    ├── icon48.png
    └── icon128.png
```

## Testing checklist

Run each item on Google Meet **and** on Microsoft Teams in the browser.

- [ ] Extension loads without manifest errors.
- [ ] Start is rejected when the active tab is not `https://meet.google.com/`.
- [ ] Start works from a Meet tab after a user click.
- [ ] Meet audio remains audible while recording.
- [ ] Microphone permission prompt appears; recording still works without microphone permission.
- [ ] Popup can close while recording continues.
- [ ] Pause and resume change the recording state.
- [ ] Stop finalizes the recording and adds it to history.
- [ ] Playback and download produce a playable WebM file.
- [ ] Refreshing the history page preserves recordings.
- [ ] Deleting a local recording removes its IndexedDB media chunks.
- [ ] With captions on, the popup shows "Transcript: capturing captions · N lines".
- [ ] With captions off, the popup asks you to turn on captions.
- [ ] After stopping, history shows "Transcript · N lines"; .txt and .docx downloads open correctly.
- [ ] Drive connection works after OAuth setup.
- [ ] Drive upload appears in the connected account.

## Troubleshooting

### "Open a Google Meet meeting tab first"
The active tab must be a Google Meet URL beginning with `https://meet.google.com/`.

### No microphone in the recording
Check Chrome site/extension microphone permissions and operating-system microphone privacy settings. The UI reports whether microphone capture succeeded.

### Recording is silent
Check that the Meet tab is not muted and that the tab is producing audio. The offscreen recorder routes captured tab audio back to the output and into the recording mix.

### Offscreen document / stream errors
Use Chrome 116 or newer. Reload the extension and the Meet tab, then retry. Inspect the extension service worker console from `chrome://extensions`.

### Drive OAuth error
Confirm that the OAuth client type is **Chrome Extension**, its application ID matches the current extension ID, the Drive API is enabled, the OAuth consent screen has the correct test user, and the manifest client ID is exact.

## Development notes

Full details: [Developer Guide](docs/DEVELOPER.md).

- `background.js` creates the offscreen document and forwards recorder commands.
- `offscreen/offscreen.js` owns the MediaStreams and MediaRecorder.
- `lib/db.js` stores metadata and media chunks in IndexedDB.
- `dashboard/dashboard.js` assembles chunks for playback/download and uploads to Drive.
- `lib/platforms.js` lists the supported meeting sites and their caption selectors; add a platform there to support another site.
- `content/captions.js` runs in the meeting tab and reads live captions while recording; `background.js` stores each speaker turn in the IndexedDB `transcript` store.
- `lib/transcript-export.js` builds the `.txt` and `.docx` files (the `.docx` is a minimal Word package, with no external libraries).

## Development and CI/CD

Requires Node.js 20 or newer (no npm dependencies).

```bash
npm run check   # JavaScript syntax + manifest consistency
npm test        # unit tests (transcript export, caption merging)
npm run build   # dist/meet-recorder-<version>.zip
npm run ci      # all of the above
```

**CI** (`.github/workflows/ci.yml`) runs on every push to `main` and every pull request, on Node 22 and 24. The built zip is attached to each run as an artifact.

**Release** (`.github/workflows/release.yml`) runs when a version tag is pushed:

1. Bump `version` in both `manifest.json` and `package.json` (for example to `1.0.1`).
2. Commit, then tag and push: `git tag v1.0.1 && git push origin main v1.0.1`.
3. The workflow checks the tag matches the manifest, runs the checks and tests, builds the zip and publishes a GitHub Release with the zip attached.

Optional repository secrets (Settings → Secrets and variables → Actions):

| Secret | Purpose |
| --- | --- |
| `OAUTH_CLIENT_ID` | Google Drive OAuth client ID, injected into the released manifest |
| `CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN` | Upload and publish each release to the Chrome Web Store. The store job is skipped when these are not set. |
