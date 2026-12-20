import { getAllRecordings, getRecording, updateRecording, putTranscriptEntries, countChunks } from "./lib/db.js";
import { downloadFiles } from "./lib/downloads.js";
import { normalizeLocalSave } from "./lib/local-files.js";

const OFFSCREEN_URL = "offscreen/offscreen.html";

async function offscreenAlive() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
  });
  return contexts.length > 0;
}

async function recordingInProgress() {
  const { recorderState } = await chrome.storage.session.get("recorderState");
  return ["recording", "paused", "starting"].includes(recorderState?.status) && (await offscreenAlive());
}

// Only the extension's own pages (popup, history, offscreen) may control the
// recorder; content scripts in meeting pages may only report captions/mute.
function fromExtensionPage(sender) {
  return sender?.id === chrome.runtime.id && (sender.url || "").startsWith(chrome.runtime.getURL(""));
}

// After Chrome was closed or crashed (or the extension was reloaded) mid-way,
// recordings are left marked "recording". Their stored chunks are still
// playable: mark them recovered so they show up and can be saved.
async function recoverInterruptedRecordings() {
  if (await offscreenAlive()) return;
  const items = await getAllRecordings();
  for (const item of items.filter(r => r.status === "recording")) {
    const chunkCount = await countChunks(item.id);
    await updateRecording(item.id, {
      status: chunkCount ? "recovered" : "failed",
      chunkCount,
      durationMs: item.durationMs || chunkCount * 2000,
      endedAt: item.endedAt || item.startedAt + chunkCount * 2000
    });
  }
}

async function ensureOffscreenDocument() {
  const url = chrome.runtime.getURL(OFFSCREEN_URL);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [url]
  });

  if (contexts.length === 0) {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ["USER_MEDIA"],
      justification: "Capture the user-selected meeting tab and microphone for an explicitly started recording."
    });
  }
}

const CAPTIONS_SCRIPTS = ["lib/platforms.js", "lib/caption-merge.js", "content/captions.js"];

// Tell the meeting tab's caption script about recorder state changes. If the tab
// was open before the extension was installed or reloaded, inject the script.
async function notifyMeetTab(state) {
  if (!state.tabId) return;
  const message = { type: "RECORDER_STATE", ...state };
  try {
    await chrome.tabs.sendMessage(state.tabId, message);
  } catch {
    if (state.status !== "recording") return;
    try {
      await chrome.scripting.executeScript({ target: { tabId: state.tabId }, files: CAPTIONS_SCRIPTS });
      await chrome.tabs.sendMessage(state.tabId, message);
    } catch (error) {
      console.warn("Could not attach transcript capture to the meeting tab", error);
      chrome.storage.session.set({
        transcriptState: {
          recordingId: state.recordingId,
          captionsOn: false,
          lines: 0,
          error: "Transcript capture could not attach to the meeting tab. Reload the meeting tab before recording."
        }
      }).catch(() => {});
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Persist recorder state sent by the offscreen document (which has no
  // chrome.storage access) so the popup can restore it when reopened.
  if (message?.type === "RECORDER_STATUS") {
    const { target, type, ...state } = message;
    chrome.storage.session.set({ recorderState: state }).catch(() => {});
    notifyMeetTab(state);
    return;
  }

  // Caption transcript from the meeting tab's content script.
  if (message?.type === "TRANSCRIPT_ENTRIES") {
    putTranscriptEntries(message.recordingId, message.entries)
      .catch(error => console.error("Could not store transcript", error));
    return;
  }

  // Failure report from the offscreen recorder's automatic folder save.
  if (message?.type === "LOCAL_SAVE_STATUS") {
    const { type, ...state } = message;
    chrome.storage.session.set({ localSaveState: { ...state, updatedAt: Date.now() } }).catch(() => {});
    return;
  }

  if (message?.type === "TRANSCRIPT_STATUS") {
    const { type, ...state } = message;
    chrome.storage.session.set({ transcriptState: state }).catch(() => {});
    return;
  }

  if (message?.target === "background" && !fromExtensionPage(sender)) return;

  if (message?.target === "background" && message.type === "RECORDER_ALIVE") {
    offscreenAlive().then(alive => sendResponse({ alive }));
    return true;
  }

  if (message?.target === "background" && message.type === "START_WITH_STREAM_ID") {
    (async () => {
      try {
        if (await recordingInProgress()) {
          throw new Error("A recording is already running in another tab. Stop it first.");
        }
        await ensureOffscreenDocument();
        await chrome.storage.session.remove(["transcriptState", "localSaveState"]);
        const { localSave } = await chrome.storage.local.get("localSave");
        chrome.runtime.sendMessage({
          target: "offscreen",
          type: "START_RECORDING",
          streamId: message.streamId,
          tabTitle: message.tabTitle || "Meeting",
          platform: message.platform || "",
          tabUrl: message.tabUrl || "",
          tabId: message.tabId || null,
          micDeviceId: message.micDeviceId || "",
          format: message.format || "mp4",
          options: message.options || {},
          localSave: normalizeLocalSave(localSave)
        });
        sendResponse({ ok: true });
      } catch (error) {
        sendResponse({ ok: false, error: error.message || String(error) });
      }
    })();
    return true;
  }

  // The offscreen recorder finished a recording and wants its files saved into
  // the Downloads folder (offscreen documents cannot use chrome.downloads).
  if (message?.target === "background" && message.type === "SAVE_TO_DOWNLOADS") {
    saveRecordingFiles(message).then(sendResponse);
    return true;
  }

  if (message?.target === "background" && message.type === "RECORDER_COMMAND") {
    chrome.runtime.sendMessage({
      target: "offscreen",
      type: message.command,
      options: message.options
    });
    sendResponse({ ok: true });
    return;
  }

  if (message?.target === "background" && message.type === "GET_RECORDINGS") {
    getAllRecordings()
      .then(items => sendResponse({ ok: true, recordings: items }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.target === "background" && message.type === "GET_RECORDING") {
    getRecording(message.id)
      .then(item => sendResponse({ ok: true, recording: item }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.target === "background" && message.type === "DRIVE_UPLOAD_COMPLETE") {
    updateRecording(message.id, {
      driveFileId: message.fileId,
      driveWebViewLink: message.webViewLink || "",
      driveUploadedAt: Date.now()
    }).then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});

async function saveRecordingFiles({ recordingId, folder, files }) {
  const results = await downloadFiles(files);
  const saved = results.filter(r => r.ok);
  const failed = results.filter(r => !r.ok);
  const state = {
    recordingId,
    folder,
    saved: saved.length,
    failed: failed.length,
    mediaSaved: saved.some(r => r.kind === "media"),
    transcriptSaved: saved.filter(r => r.kind !== "media").map(r => r.kind),
    error: failed.length ? failed.map(r => `${r.filename}: ${r.error}`).join("; ") : "",
    updatedAt: Date.now()
  };
  if (saved.length) {
    await updateRecording(recordingId, {
      savedToFolderAt: Date.now(),
      localFolder: folder,
      localFiles: saved.map(r => r.filename)
    }).catch(() => {});
  }
  await chrome.storage.session.set({ localSaveState: state }).catch(() => {});
  chrome.runtime.sendMessage({ type: "LOCAL_SAVE_STATUS", ...state }).catch(() => {});
  return { ok: !failed.length, ...state };
}

chrome.runtime.onStartup.addListener(() => {
  recoverInterruptedRecordings().catch(error => console.error("Recovery failed", error));
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  recoverInterruptedRecordings().catch(error => console.error("Recovery failed", error));
  // Only on first install: an update must not wipe the saved Drive folder.
  if (reason !== "install") return;
  chrome.storage.local.set({
    meetRecorderSettings: {
      microphoneEnabled: true,
      driveFolderId: ""
    }
  });
});
