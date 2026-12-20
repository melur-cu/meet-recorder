# Meet Recorder — User Guide

Meet Recorder is a Chrome extension that records your **Google Meet** and **Microsoft Teams** calls: video, the other participants' audio, and your own voice. It also captures a written transcript from the meeting's live captions. Recordings stay on your computer, are saved into your Downloads folder automatically, and you can download them or upload them to Google Drive.

**Contents**

1. [Before you start](#1-before-you-start)
2. [Install](#2-install)
3. [First-time setup: microphone](#3-first-time-setup-microphone)
4. [Record a meeting](#4-record-a-meeting)
5. [Choose what to record (switches)](#5-choose-what-to-record-switches)
6. [Transcripts](#6-transcripts)
7. [Recording history: play, download, delete](#7-recording-history-play-download-delete)
8. [File formats](#8-file-formats)
9. [Upload to Google Drive (optional)](#9-upload-to-google-drive-optional)
10. [Update to a new version](#10-update-to-a-new-version)
11. [Troubleshooting](#11-troubleshooting)
12. [Privacy and consent](#12-privacy-and-consent)

---

## 1. Before you start

You need:

- **Google Chrome on a computer** (Mac, Windows, Linux or ChromeOS), version **116 or newer**. Version **126 or newer** is needed to save MP4 files. Check your version at `chrome://settings/help`.
- A **microphone**, if you want your own voice recorded.
- For **Microsoft Teams**: join the meeting **in Chrome** (teams.microsoft.com), not in the Teams desktop app. Meet Recorder can only record Chrome tabs. See [Teams meetings](#teams-meetings) below.
- Enough **free disk space**. An hour of video is roughly 1.2 GB; audio only is about 60 MB.

> **Ask before you record.** Tell everyone in the meeting that you are recording. See [Privacy and consent](#12-privacy-and-consent).

---

## 2. Install

Meet Recorder is not in the Chrome Web Store yet, so you install it in "developer mode". This is safe and takes about two minutes.

### Step 1: download

1. Go to the latest release: **<https://github.com/melur-cu/meet-recorder/releases/latest>**
2. Under **Assets**, click **`meet-recorder-<version>.zip`** to download it.
3. Unzip it: double-click the file on Mac, or right-click → **Extract All** on Windows.
4. **Move the unzipped folder somewhere permanent**, for example `Documents/meet-recorder`.
   Chrome loads the extension from this folder every time it starts. If you delete or move the folder, the extension stops working.

### Step 2: load it into Chrome

1. Open a new tab and go to **`chrome://extensions`**.
2. Turn on **Developer mode** (switch in the top-right corner).
3. Click **Load unpacked** (top-left).
4. Select the folder from Step 1: the one that **contains `manifest.json`**. Click **Select** (or **Open**).
5. **Meet Recorder** appears in the list. If Chrome shows an error instead, check that you chose the folder with `manifest.json` directly inside it.

### Step 3: pin it to the toolbar

1. Click the **puzzle-piece icon** (Extensions) to the right of the address bar.
2. Click the **pin** next to **Meet Recorder**.

The Meet Recorder icon now stays visible next to the address bar.

> Chrome may sometimes show a banner about extensions in developer mode. That is normal; click **Keep** or close it.

---

## 3. First-time setup: microphone

Chrome must allow Meet Recorder to use your microphone. You only do this **once**.

1. Click the Meet Recorder icon, then **Microphone settings ↗** at the bottom of the popup.
   (It also opens automatically the first time you press **Start recording**.)
2. Click **Allow microphone**, then choose **Allow** in Chrome's prompt.
3. Speak: the **green level bar** should move.
4. If you have more than one microphone (e.g. a headset and the laptop mic), **pick the one you use** from the list. Your choice is remembered.
5. Close the tab.

**On a Mac**, also check that Chrome may use the microphone: **System Settings → Privacy & Security → Microphone → Google Chrome** must be on.

---

## 4. Record a meeting

1. **Join the meeting** in Chrome: Google Meet as usual, or Microsoft Teams [in the browser](#teams-meetings).
2. *(Recommended)* **Turn on captions** if you want a transcript:
   - **Google Meet:** press **C**, or click the **CC** button.
   - **Microsoft Teams:** **More (…)** → **Language and speech** → **Show live captions**.
3. With the meeting tab open and selected, **click the Meet Recorder icon**.
4. Check the **switches** (Microphone, Meeting audio, Video, Transcript) and the **File format**. See [section 5](#5-choose-what-to-record-switches).
5. Click **Start recording**.
   - The status changes to **RECORDING** and the **timer** starts.
   - The popup confirms what is being recorded, e.g. *"Recording video, meeting audio and your microphone."*
   - The transcript line shows *"capturing captions · N lines"* when captions are being read.
6. **You can close the popup.** Recording continues in the background. Click the icon again at any time to see the timer and controls.
7. Use **Pause** and **Resume** to skip parts you don't want. Paused time is not recorded and isn't counted in the timer.
8. Click **Stop** when you're done. After a moment the popup shows *"Recording saved in local history."*
9. Click **Open recording history ↗** to play or download it.

**Press Stop before you leave the call or close the meeting tab.** Keep Chrome open while recording: quitting Chrome or closing the Meet tab while recording can leave an incomplete file.

### Teams meetings

Meet Recorder works with Microsoft Teams **in the Chrome browser**: work/school accounts at `teams.microsoft.com` or `teams.cloud.microsoft`, and personal accounts at `teams.live.com`.

- **Joining from a meeting link:** when the link opens a page offering the app, choose **Continue on this browser** (or **Use the web app instead**). Don't choose **Open Microsoft Teams**: that opens the desktop app, which can't be recorded.
- **Already using the Teams desktop app?** Open [teams.microsoft.com](https://teams.microsoft.com) in Chrome, sign in, and join the meeting from the calendar there.
- **Captions for the transcript:** Teams doesn't let other programs turn captions on, so turn them on yourself: **More (…)** → **Language and speech** → **Show live captions**. Change the spoken language in the same menu under **Language settings**.
- Everything else (switches, Pause, Stop, history, exports) works the same as for Google Meet.
- Your organisation's Teams admin may turn off live captions. In that case recording still works, but there won't be a transcript.

---

## 5. Choose what to record (switches)

The **RECORD** section of the popup has four on/off switches. Green means on.

| Switch | What it records | Change during a recording? |
|---|---|---|
| **Microphone** | Your own voice | ✅ Yes, instantly |
| ↳ **Match meeting mute** | When on, your voice is recorded **only while you're unmuted** in Meet/Teams, and silenced while you're muted there | ✅ Yes |
| **Meeting audio** | Everyone else in the meeting | ✅ Yes, instantly (you still hear them either way) |
| **Video** | Participants' cameras and shared screens, as shown in your meeting tab | ❌ No, set before you press Start |
| **Transcript** | Text from Meet's captions | ✅ Yes |

Common setups:

| You want… | Microphone | Meeting audio | Video | Transcript |
|---|:-:|:-:|:-:|:-:|
| Full meeting recording (default) | On | On | On | On |
| Audio only (smaller file, e.g. for a podcast or notes) | On | On | **Off** | On |
| Only the speakers, not you | **Off** | On | On | On |
| You, but only when you speak in the meeting (default) | On + Match meeting mute | On | On | On |

**Good to know**

- **Match meeting mute** (on by default) makes the recording follow your mute button in Meet or Teams: unmute to be recorded, mute to be silent. The popup shows live which one applies: *"You're muted in the meeting: your voice is not being recorded"* or *"You're unmuted: your voice is being recorded"*.
  - It reacts within about a quarter of a second, so the first syllable after unmuting may be cut slightly.
  - If the popup says *"Can't see the meeting's mute button"*, Meet Recorder couldn't read the button (e.g. after a Meet or Teams update) and **records your voice** to be safe. Switch **Microphone** off to stop it.
- With **Match meeting mute** off, your voice is recorded whenever **Microphone** is on, even while you're muted in the meeting.
- The switches **only control the recording**. They don't change anything in the meeting: your camera and mic there stay as they are.
- Your choices are remembered for the next recording.
- You can't start with Microphone, Meeting audio and Video all off, because there would be nothing to record.

---

## 6. Transcripts

Meet Recorder writes down what the meeting's **live captions** show (Google Meet or Microsoft Teams), with the **speaker's name** and the **time** in the recording:

```text
[00:01:23] Asha: Let's go through the agenda first.
[00:01:31] You: Sounds good.
```

**To get a transcript**

1. Keep the **Transcript** switch on.
2. **Turn on captions:**
   - **Google Meet:** press **C**. Meet Recorder also tries to turn them on for you when recording starts.
   - **Microsoft Teams:** **More (…)** → **Language and speech** → **Show live captions**.

   If captions are off, the popup says *"captions are off"* and tells you how to turn them on.
3. Pick the **caption language** if needed. In Meet: **⋮ More options → Settings → Captions**. In Teams: **More (…) → Language and speech → Language settings**.

**Download the transcript**

In **Recording history**, next to the recording:

| Button | You get | Best for |
|---|---|---|
| **Transcript .txt** | Plain text file | Copying into notes, emails, AI tools |
| **Transcript .docx** | Word document | Editing, sharing, printing (opens in Word, Google Docs, Pages) |
| **Transcript .pdf** | PDF document | Sharing a fixed copy. Shows every language correctly; text can't be selected |

**Limits:** the transcript is only as accurate as the meeting's captions. Only speech while recording **and** while captions are on is captured. The transcript buttons are greyed out when a recording has no transcript.

---

## 7. Recording history: play, download, delete

Open it from the popup (**Open recording history ↗**), or right-click the Meet Recorder icon → **Options**.

Each recording shows its title, platform (Google Meet or Microsoft Teams), date, length, file format, whether your microphone was included, and how many transcript lines it has.

| Button | What it does |
|---|---|
| **Play** | Plays the recording in a new tab (allow pop-ups if asked) |
| **Save to folder** | Saves the video and its transcripts together into your folder (see below) |
| **Download** | Saves the video/audio file to your Downloads folder |
| **Transcript .txt / .docx / .pdf** | Saves the transcript (see [section 6](#6-transcripts)) |
| **Upload to Drive** | Copies the recording to your Google Drive (see [section 9](#9-upload-to-google-drive-optional)) |
| **Delete** | Permanently deletes the recording **and its transcript** from this computer. Copies already downloaded or in Drive are not affected |

Use the **search box** to find meetings by title, and **Refresh** to update the list.

### Save everything to a folder on your computer

By default, when you press **Stop**, Meet Recorder saves the files into **Downloads/Meet Recorder**:

```
Downloads/Meet Recorder/
  2026-12-18 09-05 Weekly sync.mp4
  2026-12-18 09-05 Weekly sync transcript.txt
  2026-12-18 09-05 Weekly sync transcript.docx
  2026-12-18 09-05 Weekly sync transcript.pdf
```

The popup shows **Saved 4 files to Downloads/Meet Recorder** when it's done. Transcript files are only made if captions were captured.

- **Turn it on or off:** use the **Save to computer** switch in the popup.
- **Change the folder or formats:** go to **Recording history → Save to a folder on this computer**. Type a folder name (for example `Work/Meetings`), pick which transcript formats you want (.txt, .docx, .pdf), and click **Save settings**.
- **Older recordings:** click **Save all recordings to folder** to copy every recording and its transcripts, or **Save to folder** next to one.
- **Open the folder:** click **Open Downloads folder**.

Chrome only lets extensions save inside your **Downloads** folder. To keep the files somewhere else, such as an external drive or a synced folder, change Chrome's download location in `chrome://settings/downloads`. If Chrome is set to **Ask where to save each file**, Meet Recorder still saves without asking.

> **Back up important recordings.** Recordings are stored inside Chrome. Clearing browsing data for extensions, removing the extension, or loading it from a different folder can delete them. Keep **Save to computer** on (it is by default), or use **Save to folder** for anything you want to keep.

---

## 8. File formats

Choose under **File format** in the popup, before starting.

| Setting | Video on | Video off (audio only) | Plays in |
|---|---|---|---|
| **MP4** (default) | `.mp4` | `.m4a` | Almost everything: Windows, Mac, phones, PowerPoint, WhatsApp |
| **WebM** | `.webm` | `.webm` | Chrome, VLC, YouTube upload; not always in QuickTime or Windows Media Player |

MP4 needs **Chrome 126 or newer**. On older Chrome, Meet Recorder automatically saves WebM and tells you. To convert an existing WebM file, use the free **VLC** or **HandBrake**.

---

## 9. Upload to Google Drive (optional)

Drive upload needs a one-time Google Cloud setup, usually done by whoever maintains your copy of the extension. Until then, **Connect Drive** shows a message asking for the OAuth client ID.

**Once it's set up:**

1. Open **Recording history** and click **Connect Drive**. Sign in and allow access. Meet Recorder can only see files it creates itself, not the rest of your Drive.
2. *(Optional)* To upload into a specific folder: open the folder in Drive and copy the ID from the address bar (the part after `/folders/`). Paste it into the folder box and click **Save folder**.
3. Click **Upload to Drive** next to a recording. When it's done, an **Open Drive file** link appears.

Very long recordings (several GB) may fail to upload. Download them and upload through drive.google.com instead.

**For the maintainer:** see [Google Drive setup in the README](../README.md#google-drive-setup-optional), or add an `OAUTH_CLIENT_ID` repository secret so release builds include it.

---

## 10. Update to a new version

1. Download the new zip from **<https://github.com/melur-cu/meet-recorder/releases/latest>** and unzip it.
2. **Replace the contents of your existing Meet Recorder folder** with the new files. Keep the **same folder in the same place**.
3. Go to `chrome://extensions` and click the **reload ↻** button on Meet Recorder.
4. Reload any open Google Meet tabs.

> ⚠️ **Keep the same folder.** Chrome identifies an unpacked extension by its folder location. If you load the new version from a different folder, Chrome treats it as a different extension and **your existing recordings won't show up**. Download any recordings you need before changing folders.

---

## 11. Troubleshooting

| Problem | What to do |
|---|---|
| **"Open a Google Meet or Microsoft Teams meeting tab in Chrome first"** | Click the meeting tab so it's the one you're looking at, then click the Meet Recorder icon. The address must start with `https://meet.google.com/`, `https://teams.microsoft.com/`, `https://teams.cloud.microsoft/` or `https://teams.live.com/`. |
| **My Teams meeting opened in the Teams app** | The desktop app can't be recorded. Rejoin in Chrome and choose **Continue on this browser**; see [Teams meetings](#teams-meetings). |
| **A tab opens asking for the microphone when I press Start** | That's the one-time setup in [section 3](#3-first-time-setup-microphone). Allow it, then press **Start recording** again. Or switch **Microphone** off to record without your voice. |
| **My voice isn't in the recording** | Check the **Microphone** switch is on, and that you were **unmuted** in the meeting (with **Match meeting mute** on, muted moments are silent). Open **Microphone settings ↗**: does the level bar move when you speak? Is the right microphone selected? On a Mac, check **System Settings → Privacy & Security → Microphone → Google Chrome**. |
| **Popup says "Can't see the meeting's mute button"** | Meet or Teams may have changed their page. Your voice is still recorded; switch **Microphone** off when you need privacy, and please [report it](https://github.com/melur-cu/meet-recorder/issues). |
| **"Your microphone is blocked"** | In the **Microphone settings** tab, click the icon at the left of the address bar, set **Microphone** to **Allow**, reload that tab and click **Allow microphone**. |
| **The recording stopped by itself** | It stops and saves automatically if the meeting tab is closed or reloaded, or if the computer runs out of disk space. The popup says which. Everything recorded up to then is kept. |
| **A recording says "Recovered"** | Chrome closed or crashed while it was recording. The part recorded before that is kept and can be played, saved or uploaded; its length is approximate. |
| **"A recording is already running in another tab"** | Only one meeting can be recorded at a time. Stop the other recording first. |
| **Other people aren't in the recording** | Check **Meeting audio** is on, and that the meeting tab isn't muted (right-click the tab: is **Unmute site** shown?). |
| **No transcript / "captions are off"** | Turn captions on (Meet: press **C**; Teams: **More (…) → Language and speech → Show live captions**) and check the **Transcript** switch is on. Only speech after captions were turned on is captured. |
| **Transcript stays at 0 lines even with captions on** | Reload the meeting tab (rejoin the call), then start a new recording. If it still doesn't work, Google or Microsoft may have changed their page; please [open an issue](https://github.com/melur-cu/meet-recorder/issues) saying which platform. |
| **"Transcript capture could not attach to the meeting tab"** | Reload the meeting tab, then start recording again. |
| **Teams: no "Show live captions" option** | Your organisation may have turned live captions off. Recording still works; ask your IT admin about captions. |
| **Saved as WebM although I chose MP4** | Your Chrome is older than version 126. Update Chrome (`chrome://settings/help`). |
| **The recording won't play on my computer** | Use MP4 for new recordings, or open WebM files with VLC. |
| **Stop button is greyed out / timer not moving** | Close and reopen the popup. If it persists, reload the extension at `chrome://extensions` and start a new recording. The part recorded so far usually still appears in history, but may be incomplete. |
| **Play does nothing** | Allow pop-ups for the history page (icon at the right of the address bar). |
| **My recordings disappeared** | They are stored in Chrome for this extension only. Removing the extension, clearing extension data, using another Chrome profile, or loading the extension from a different folder hides or deletes them. See the back-up tip in [section 7](#7-recording-history-play-download-delete). |
| **Drive: "Set your Chrome Extension OAuth client ID…"** | Drive upload hasn't been set up for your copy yet; see [section 9](#9-upload-to-google-drive-optional). |
| **Something else** | Go to `chrome://extensions`, find Meet Recorder, click **Errors** or **service worker** to see messages, and include them when you [report an issue](https://github.com/melur-cu/meet-recorder/issues). |

---

## 12. Privacy and consent

- **Recordings stay on your computer.** They are stored inside Chrome and are only sent anywhere when you click **Upload to Drive**.
- Meet Recorder doesn't send data to anyone else and has no analytics.
- **Always tell participants before you record**, and follow your organisation's policy and local law. In many places, recording people without their consent is illegal.
- Google Meet and Microsoft Teams show no "recording" notice for this extension: it's up to you to announce it.
- With **Match meeting mute** on (the default), your voice is not recorded while you're muted in the meeting. If you turn it off, your microphone is recorded even while you're muted, unless you switch **Microphone** off.
