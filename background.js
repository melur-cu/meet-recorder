import { getAllRecordings, getRecording, updateRecording, putTranscriptEntries } from "./lib/db.js";

const OFFSCREEN_URL = "offscreen/offscreen.html";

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

  if (message?.type === "TRANSCRIPT_STATUS") {
    const { type, ...state } = message;
    chrome.storage.session.set({ transcriptState: state }).catch(() => {});
    return;
  }

  if (message?.target === "background" && message.type === "START_WITH_STREAM_ID") {
    (async () => {
      try {
        await ensureOffscreenDocument();
        await chrome.storage.session.remove("transcriptState");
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
          options: message.options || {}
        });
        sendResponse({ ok: true });
      } catch (error) {
        sendResponse({ ok: false, error: error.message || String(error) });
      }
    })();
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

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({
    meetRecorderSettings: {
      microphoneEnabled: true,
      driveFolderId: ""
    }
  });
});
