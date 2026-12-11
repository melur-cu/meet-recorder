import { putRecording, putChunk, updateRecording } from "../lib/db.js";

let recorder = null;
let tabStream = null;
let micStream = null;
let audioContext = null;
let recordingId = null;
let chunkIndex = 0;
let pendingWrites = [];
let startedAt = 0;
let pausedAt = null;
let accumulatedPauseMs = 0;
let currentMimeType = "video/webm";
let tabId = null;
let microphoneIncluded = false;
let micError = null;

function sendStatus(status, extra = {}) {
  const state = {
    status,
    recordingId,
    tabId,
    mimeType: currentMimeType,
    microphoneIncluded,
    micError,
    startedAt,
    pausedAt,
    accumulatedPauseMs,
    updatedAt: Date.now(),
    ...extra
  };
  // Offscreen documents can only use chrome.runtime (no chrome.storage).
  // The background worker persists this state; the popup listens directly.
  try {
    chrome.runtime.sendMessage({
      target: "popup",
      type: "RECORDER_STATUS",
      ...state
    }).catch(() => {});
  } catch (error) {
    console.warn("Could not send recorder status", error);
  }
}

const MP4_TYPES = [
  "video/mp4;codecs=avc1.64001F,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4;codecs=avc1,opus",
  "video/mp4"
];
const WEBM_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm"
];

// MP4 recording needs Chrome 126+; older versions fall back to WebM.
function chooseMimeType(format = "mp4") {
  const choices = format === "webm" ? [...WEBM_TYPES, ...MP4_TYPES] : [...MP4_TYPES, ...WEBM_TYPES];
  return choices.find(type => MediaRecorder.isTypeSupported(type)) || "";
}

async function startRecording(streamId, tabTitle, tabUrl, sourceTabId, micDeviceId = "", format = "mp4") {
  if (recorder && recorder.state !== "inactive") {
    throw new Error("A recording is already active.");
  }

  tabStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId
      }
    },
    video: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId
      }
    }
  });

  // Tab audio is routed back to the speakers so the user can still hear Meet.
  audioContext = new AudioContext();
  const destination = audioContext.createMediaStreamDestination();
  const tabAudioTracks = tabStream.getAudioTracks();

  if (tabAudioTracks.length) {
    const tabAudioOnly = new MediaStream(tabAudioTracks);
    const tabSource = audioContext.createMediaStreamSource(tabAudioOnly);
    tabSource.connect(destination);
    tabSource.connect(audioContext.destination);
  }

  microphoneIncluded = false;
  micError = null;
  const micConstraints = deviceId => ({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    },
    video: false
  });
  try {
    try {
      micStream = await navigator.mediaDevices.getUserMedia(micConstraints(micDeviceId));
    } catch (error) {
      // The chosen device may have been unplugged; fall back to the default.
      if (!micDeviceId || error.name === "NotAllowedError") throw error;
      micStream = await navigator.mediaDevices.getUserMedia(micConstraints(""));
    }
    const micSource = audioContext.createMediaStreamSource(micStream);
    // Boost the mic slightly so the voice sits level with the meeting audio.
    const micGain = audioContext.createGain();
    micGain.gain.value = 1.5;
    micSource.connect(micGain).connect(destination);
    microphoneIncluded = true;
  } catch (error) {
    micError = error.name || "Error";
    console.warn("Microphone unavailable; recording tab audio only.", error);
  }

  const combined = new MediaStream([
    ...tabStream.getVideoTracks(),
    ...destination.stream.getAudioTracks()
  ]);

  recordingId = crypto.randomUUID();
  tabId = sourceTabId ?? null;
  chunkIndex = 0;
  pendingWrites = [];
  startedAt = Date.now();
  pausedAt = null;
  accumulatedPauseMs = 0;
  currentMimeType = chooseMimeType(format) || "video/webm";

  await putRecording({
    id: recordingId,
    title: tabTitle || "Google Meet",
    sourceUrl: tabUrl,
    startedAt,
    endedAt: null,
    durationMs: 0,
    mimeType: currentMimeType,
    chunkCount: 0,
    status: "recording",
    microphoneIncluded,
    driveFileId: null
  });

  recorder = new MediaRecorder(combined, currentMimeType ? {
    mimeType: currentMimeType,
    videoBitsPerSecond: 2_500_000,
    audioBitsPerSecond: 128_000
  } : undefined);

  recorder.ondataavailable = event => {
    if (event.data && event.data.size > 0) {
      const index = chunkIndex++;
      pendingWrites.push(
        putChunk(recordingId, index, event.data)
          .catch(error => {
            console.error("Could not store recording chunk", error);
            sendStatus("storage_error", { error: error.message });
          })
      );
    }
  };

  recorder.onerror = event => {
    console.error("MediaRecorder error", event.error);
    sendStatus("error", { error: event.error?.message || "MediaRecorder error" });
  };

  recorder.onpause = () => sendStatus("paused");
  recorder.onresume = () => sendStatus("recording");
  recorder.onstop = async () => {
    try {
      await Promise.all(pendingWrites);
      const endedAt = Date.now();
      const durationMs = Math.max(0, endedAt - startedAt - accumulatedPauseMs);
      await updateRecording(recordingId, {
        endedAt,
        durationMs,
        chunkCount: chunkIndex,
        status: "saved"
      });
      sendStatus("saved", { durationMs, chunkCount: chunkIndex });
    } catch (error) {
      sendStatus("error", { error: error.message || String(error) });
    } finally {
      cleanupMedia();
    }
  };

  recorder.start(2000);
  sendStatus("recording");
}

function pauseRecording() {
  if (recorder?.state === "recording") {
    pausedAt = Date.now();
    recorder.pause();
  }
}

function resumeRecording() {
  if (recorder?.state === "paused") {
    if (pausedAt !== null) accumulatedPauseMs += Date.now() - pausedAt;
    pausedAt = null;
    recorder.resume();
  }
}

function stopRecording() {
  if (recorder && recorder.state !== "inactive") {
    if (pausedAt !== null) {
      accumulatedPauseMs += Date.now() - pausedAt;
      pausedAt = null;
    }
    recorder.stop();
  }
}

function cleanupMedia() {
  [...(tabStream?.getTracks() || []), ...(micStream?.getTracks() || [])]
    .forEach(track => track.stop());
  tabStream = null;
  micStream = null;
  if (audioContext && audioContext.state !== "closed") {
    audioContext.close().catch(() => {});
  }
  audioContext = null;
  recorder = null;
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.target !== "offscreen") return;

  if (message.type === "START_RECORDING") {
    startRecording(message.streamId, message.tabTitle, message.tabUrl, message.tabId, message.micDeviceId || "", message.format || "mp4")
      .catch(error => {
        console.error(error);
        sendStatus("error", { error: error.message || String(error) });
        cleanupMedia();
      });
  } else if (message.type === "PAUSE_RECORDING") {
    pauseRecording();
  } else if (message.type === "RESUME_RECORDING") {
    resumeRecording();
  } else if (message.type === "STOP_RECORDING") {
    stopRecording();
  }
});
