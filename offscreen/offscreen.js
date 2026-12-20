import { putRecording, putChunk, updateRecording } from "../lib/db.js";
import { buildRecordingFiles } from "../lib/recording-files.js";
import { normalizeLocalSave } from "../lib/local-files.js";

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
let platform = "";
let microphoneIncluded = false;
let micError = null;
let localSave = normalizeLocalSave();
// Why the recording was stopped automatically (shown to the user), if it was.
let stopReason = "";

function sendStatus(status, extra = {}) {
  const state = {
    status,
    recordingId,
    tabId,
    platform,
    mimeType: currentMimeType,
    microphoneIncluded,
    micError,
    options,
    meetingMuted,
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
const AUDIO_MP4_TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4"];
const AUDIO_WEBM_TYPES = ["audio/webm;codecs=opus", "audio/webm"];

// MP4 recording needs Chrome 126+; older versions fall back to WebM.
function chooseMimeType(format = "mp4", withVideo = true) {
  const [mp4, webm] = withVideo ? [MP4_TYPES, WEBM_TYPES] : [AUDIO_MP4_TYPES, AUDIO_WEBM_TYPES];
  const choices = format === "webm" ? [...webm, ...mp4] : [...mp4, ...webm];
  return choices.find(type => MediaRecorder.isTypeSupported(type)) || "";
}

const MIC_GAIN = 1.5; // Boost the mic slightly so the voice sits level with the meeting.
const DEFAULT_OPTIONS = { mic: true, followMute: true, meetingAudio: true, video: true, transcript: true };
// Mute state of the user's mic in the meeting itself: true, false or null (unknown).
let meetingMuted = null;

// Record the mic only when switched on and, if following the meeting's mute,
// while the user is not muted there. Unknown mute state records (fail open).
function micShouldRecord() {
  return Boolean(options.mic && micStream && !(options.followMute && meetingMuted === true));
}

function updateMicGain() {
  const on = micShouldRecord();
  setGain(micGain, on ? MIC_GAIN : 0);
  if (on) microphoneIncluded = true;
}
let options = { ...DEFAULT_OPTIONS };
let destination = null;
let tabGain = null;
let micGain = null;
let micDeviceIdInUse = "";

function setGain(node, value) {
  if (node && audioContext) node.gain.setTargetAtTime(value, audioContext.currentTime, 0.02);
}

// Opens the microphone and connects it to the recording through micGain.
async function attachMic() {
  if (micStream) return true;
  const constraints = deviceId => ({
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
      micStream = await navigator.mediaDevices.getUserMedia(constraints(micDeviceIdInUse));
    } catch (error) {
      // The chosen device may have been unplugged; fall back to the default.
      if (!micDeviceIdInUse || error.name === "NotAllowedError") throw error;
      micStream = await navigator.mediaDevices.getUserMedia(constraints(""));
    }
    micGain = audioContext.createGain();
    micGain.gain.value = 0; // updateMicGain() opens it when appropriate
    audioContext.createMediaStreamSource(micStream).connect(micGain).connect(destination);
    micError = null;
    return true;
  } catch (error) {
    micError = error.name || "Error";
    console.warn("Microphone unavailable; recording without it.", error);
    return false;
  }
}

async function applyOptions(next = {}) {
  options = { ...options, ...next, video: options.video }; // video is fixed once started
  setGain(tabGain, options.meetingAudio ? 1 : 0);
  if (options.mic && !micStream) {
    if (!(await attachMic())) options.mic = false;
  }
  updateMicGain();
  if (recorder) sendStatus(recorder.state === "paused" ? "paused" : "recording");
}

async function startRecording(streamId, tabTitle, tabUrl, sourceTabId, micDeviceId = "", format = "mp4", startOptions = {}, platformId = "", saveSettings = {}) {
  if (recorder && recorder.state !== "inactive") {
    throw new Error("A recording is already active.");
  }
  localSave = normalizeLocalSave(saveSettings);
  stopReason = "";
  options = { ...DEFAULT_OPTIONS, ...startOptions };
  platform = platformId;
  meetingMuted = null;
  micDeviceIdInUse = micDeviceId;
  const tabSourceConstraint = { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } };

  // Tab audio is always captured so it can be played back to the speakers;
  // tabGain decides whether it is part of the recording.
  tabStream = await navigator.mediaDevices.getUserMedia({
    audio: tabSourceConstraint,
    video: options.video ? tabSourceConstraint : false
  });

  audioContext = new AudioContext();
  destination = audioContext.createMediaStreamDestination();
  const tabAudioTracks = tabStream.getAudioTracks();
  if (tabAudioTracks.length) {
    const tabSource = audioContext.createMediaStreamSource(new MediaStream(tabAudioTracks));
    tabSource.connect(audioContext.destination); // keep the meeting audible
    tabGain = audioContext.createGain();
    tabGain.gain.value = options.meetingAudio ? 1 : 0;
    tabSource.connect(tabGain).connect(destination);
  }

  // The tab was closed, navigated away or capture was revoked: without this the
  // recorder would keep going on the never-ending mixed audio track.
  for (const track of tabStream.getTracks()) {
    track.addEventListener("ended", () => autoStop("The meeting tab was closed or stopped sharing, so the recording was stopped and saved."));
  }

  microphoneIncluded = false;
  micError = null;
  if (options.mic && !(await attachMic())) options.mic = false;
  updateMicGain();

  const combined = new MediaStream([
    ...(options.video ? tabStream.getVideoTracks() : []),
    ...destination.stream.getAudioTracks()
  ]);

  recordingId = crypto.randomUUID();
  tabId = sourceTabId ?? null;
  chunkIndex = 0;
  pendingWrites = [];
  startedAt = Date.now();
  pausedAt = null;
  accumulatedPauseMs = 0;
  currentMimeType = chooseMimeType(format, options.video) || (options.video ? "video/webm" : "audio/webm");

  await putRecording({
    id: recordingId,
    title: tabTitle || "Meeting",
    platform,
    sourceUrl: tabUrl,
    startedAt,
    endedAt: null,
    durationMs: 0,
    mimeType: currentMimeType,
    chunkCount: 0,
    status: "recording",
    microphoneIncluded,
    hasVideo: options.video,
    driveFileId: null
  });

  recorder = new MediaRecorder(combined, currentMimeType ? {
    mimeType: currentMimeType,
    ...(options.video ? { videoBitsPerSecond: 2_500_000 } : {}),
    audioBitsPerSecond: 128_000
  } : undefined);

  recorder.ondataavailable = event => {
    if (event.data && event.data.size > 0) {
      const index = chunkIndex++;
      pendingWrites.push(
        putChunk(recordingId, index, event.data)
          .catch(error => {
            console.error("Could not store recording chunk", error);
            // Nothing more can be saved: stop cleanly and keep what was stored.
            autoStop(`Recording stopped: the computer ran out of space for it (${error.name || error.message}). Everything up to this point was saved.`);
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
        microphoneIncluded,
        status: "saved"
      });
      sendStatus("saved", { durationMs, chunkCount: chunkIndex, warning: stopReason });
      if (localSave.autoSave) saveToFolder(recordingId, localSave);
    } catch (error) {
      sendStatus("error", { error: error.message || String(error) });
    } finally {
      cleanupMedia();
    }
  };

  recorder.start(2000);
  sendStatus("recording");
}

// Give the meeting tab a moment to send its last caption lines after Stop.
const TRANSCRIPT_SETTLE_MS = 3000;

async function saveToFolder(id, settings) {
  const urls = [];
  try {
    await new Promise(resolve => setTimeout(resolve, TRANSCRIPT_SETTLE_MS));
    const { files } = await buildRecordingFiles(id, settings);
    const items = files.map(file => {
      const url = URL.createObjectURL(file.blob);
      urls.push(url);
      return { kind: file.kind, filename: file.filename, url };
    });
    await chrome.runtime.sendMessage({
      target: "background",
      type: "SAVE_TO_DOWNLOADS",
      recordingId: id,
      folder: settings.folder,
      files: items
    });
  } catch (error) {
    console.error("Could not save recording to folder", error);
    chrome.runtime.sendMessage({
      type: "LOCAL_SAVE_STATUS",
      recordingId: id,
      folder: settings.folder,
      saved: 0,
      failed: 1,
      error: error.message || String(error)
    }).catch(() => {});
  } finally {
    urls.forEach(url => URL.revokeObjectURL(url));
  }
}

function autoStop(reason) {
  if (!recorder || recorder.state === "inactive" || stopReason) return;
  stopReason = reason;
  stopRecording();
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
  destination = null;
  tabGain = null;
  micGain = null;
  recorder = null;
}

chrome.runtime.onMessage.addListener((message) => {
  // Sent by the meeting tab's content script (reaches all extension pages).
  if (message?.type === "MEETING_MUTE") {
    if (recorder && message.recordingId === recordingId && message.muted !== meetingMuted) {
      meetingMuted = message.muted;
      updateMicGain();
      sendStatus(recorder.state === "paused" ? "paused" : "recording");
    }
    return;
  }
  if (message?.target !== "offscreen") return;

  if (message.type === "START_RECORDING") {
    startRecording(message.streamId, message.tabTitle, message.tabUrl, message.tabId, message.micDeviceId || "", message.format || "mp4", message.options || {}, message.platform || "", message.localSave || {})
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
  } else if (message.type === "SET_OPTIONS") {
    applyOptions(message.options);
  }
});
