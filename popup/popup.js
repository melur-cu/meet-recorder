import "../lib/platforms.js";
import { normalizeLocalSave } from "../lib/local-files.js";

const { platformForUrl, platformById } = globalThis.MeetRecorderPlatforms;
const $ = id => document.getElementById(id);
const statusPill = $("statusPill");
let currentStatus = "idle";
let startedAt = null;
let pausedAt = null;
let accumulatedPauseMs = 0;
let timerHandle = null;

function setNotice(message) {
  const el = $("notice");
  el.textContent = message;
  el.classList.toggle("show", Boolean(message));
}

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  const h = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function render(status, extra = {}) {
  currentStatus = status;
  const active = ["recording", "paused", "starting", "stopping"].includes(status);
  $("startBtn").disabled = active;
  $("pauseBtn").disabled = status !== "recording";
  $("resumeBtn").disabled = status !== "paused";
  $("stopBtn").disabled = !["recording", "paused"].includes(status);
  $("formatSelect").disabled = active;
  $("optVideo").disabled = active;
  $("videoHint").textContent = active ? "Set before starting" : "Cameras and shared screens";
  statusPill.textContent = status.toUpperCase().replace("_", " ");
  statusPill.classList.toggle("live", status === "recording");
  if (status === "recording") $("statusText").textContent = describeRecording(extra.options || readOptions());
  else if (status === "paused") $("statusText").textContent = "Recording paused.";
  else if (status === "saved") $("statusText").textContent = localSave.autoSave
    ? `Recording saved. Saving files to Downloads/${localSave.folder}…`
    : "Recording saved in local history.";
  else if (status === "error") $("statusText").textContent = extra.error || "Recording error.";
  else $("statusText").textContent = "Open a Google Meet or Microsoft Teams meeting tab to begin.";
}

// ---- Recording options (switches) ------------------------------------------
const OPTION_INPUTS = { mic: "optMic", followMute: "optFollowMute", meetingAudio: "optMeetingAudio", video: "optVideo", transcript: "optTranscript" };
const DEFAULT_OPTIONS = { mic: true, followMute: true, meetingAudio: true, video: true, transcript: true };
let meetingMuted = null; // user's mute state in the meeting, as last reported

function readOptions() {
  return Object.fromEntries(Object.entries(OPTION_INPUTS).map(([key, id]) => [key, $(id).checked]));
}

function showOptions(options) {
  for (const [key, id] of Object.entries(OPTION_INPUTS)) {
    if (typeof options?.[key] === "boolean") $(id).checked = options[key];
  }
  renderFollowMute();
}

// Shows whether the mic is live, based on the meeting's mute button.
function renderFollowMute() {
  const live = ["recording", "paused"].includes(currentStatus);
  const hint = $("followMuteHint");
  $("optFollowMute").disabled = !$("optMic").checked;
  hint.className = "";
  if (!$("optMic").checked) {
    hint.textContent = "Microphone is off";
  } else if (!$("optFollowMute").checked) {
    hint.textContent = live ? "Recording your voice even while muted in the meeting" : "Off: your voice is recorded even while muted in the meeting";
  } else if (!live) {
    hint.textContent = "Only record your voice while you're unmuted in the meeting";
  } else if (meetingMuted === true) {
    hint.textContent = "You're muted in the meeting: your voice is not being recorded";
    hint.className = "live-off";
  } else if (meetingMuted === false) {
    hint.textContent = "You're unmuted: your voice is being recorded";
    hint.className = "live-on";
  } else {
    hint.textContent = "Can't see the meeting's mute button: recording your voice";
    hint.className = "live-unknown";
  }
}

async function loadSavedOptions() {
  const { recordingOptions } = await chrome.storage.local.get("recordingOptions");
  showOptions({ ...DEFAULT_OPTIONS, ...recordingOptions });
}

function describeRecording(options) {
  const parts = [];
  if (options.video) parts.push("video");
  if (options.meetingAudio) parts.push("meeting audio");
  if (options.mic && !(options.followMute && meetingMuted === true)) parts.push("your microphone");
  if (!parts.length) return "Recording silence: every source is switched off.";
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return `Recording ${list}.`;
}

async function micPermissionGranted() {
  const mic = await navigator.permissions.query({ name: "microphone" });
  return mic.state === "granted";
}

function openMicSetup() {
  chrome.tabs.create({ url: chrome.runtime.getURL("permission/permission.html") });
}

for (const [key, id] of Object.entries(OPTION_INPUTS)) {
  $(id).addEventListener("change", async event => {
    const live = ["recording", "paused"].includes(currentStatus);
    if (key === "mic" && event.target.checked && !(await micPermissionGranted())) {
      event.target.checked = false;
      openMicSetup();
      setNotice("Allow microphone access in the tab that just opened, then switch Microphone on again.");
      return;
    }
    const options = readOptions();
    await chrome.storage.local.set({ recordingOptions: options });
    renderFollowMute();
    if (live) {
      await sendCommand("SET_OPTIONS", options);
      if (currentStatus === "recording") $("statusText").textContent = describeRecording(options);
      renderTranscript(transcriptState);
    }
  });
}

function elapsedMs() {
  if (!startedAt) return 0;
  const end = pausedAt ?? Date.now();
  return Math.max(0, end - startedAt - accumulatedPauseMs);
}

function updateTimer() {
  $("timer").textContent = formatTime(elapsedMs());
}

function startTimer() {
  if (timerHandle) clearInterval(timerHandle);
  if (!startedAt) startedAt = Date.now();
  updateTimer();
  timerHandle = setInterval(updateTimer, 500);
}

function stopTimer() {
  if (timerHandle) clearInterval(timerHandle);
  timerHandle = null;
}

function sendCommand(command, options) {
  return chrome.runtime.sendMessage({
    target: "background",
    type: "RECORDER_COMMAND",
    command,
    options
  });
}

$("startBtn").addEventListener("click", async () => {
  try {
    setNotice("");
    render("starting");
    renderTranscript(null);
    renderSaveState(null);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const platform = tab?.url ? platformForUrl(tab.url) : null;
    if (!tab?.id || !platform) {
      throw new Error("Open a Google Meet or Microsoft Teams meeting tab in Chrome first.");
    }

    const options = readOptions();
    if (!options.video && !options.meetingAudio && !options.mic) {
      throw new Error("Nothing to record: switch on Video, Meeting audio or Microphone.");
    }

    // The recorder runs in a hidden offscreen page, where Chrome cannot show
    // a microphone prompt. Permission must be granted once on a visible page.
    if (options.mic && !(await micPermissionGranted())) {
      openMicSetup();
      render("idle");
      setNotice("Allow microphone access in the tab that just opened, then press Start recording again. (Or switch Microphone off.)");
      return;
    }
    const { micDeviceId = "", recordingFormat = "mp4" } = await chrome.storage.local.get(["micDeviceId", "recordingFormat"]);

    // This call is made directly from the popup's user click.
    const streamId = await chrome.tabCapture.getMediaStreamId({
      targetTabId: tab.id
    });

    const result = await chrome.runtime.sendMessage({
      target: "background",
      type: "START_WITH_STREAM_ID",
      streamId,
      tabTitle: tab.title || platform.name,
      platform: platform.id,
      tabUrl: tab.url,
      tabId: tab.id,
      micDeviceId,
      format: recordingFormat,
      options
    });
    if (!result?.ok) throw new Error(result?.error || "Could not start recorder.");
    // Provisional values; the offscreen recorder's status message corrects them.
    startedAt = Date.now();
    pausedAt = null;
    accumulatedPauseMs = 0;
    startTimer();
  } catch (error) {
    render("error", { error: error.message });
    setNotice(error.message);
  }
});

$("pauseBtn").addEventListener("click", async () => {
  await sendCommand("PAUSE_RECORDING");
  if (pausedAt === null) pausedAt = Date.now();
  render("paused");
  updateTimer();
});
$("resumeBtn").addEventListener("click", async () => {
  await sendCommand("RESUME_RECORDING");
  if (pausedAt !== null) accumulatedPauseMs += Date.now() - pausedAt;
  pausedAt = null;
  render("recording");
  updateTimer();
});
$("stopBtn").addEventListener("click", async () => {
  render("stopping");
  await sendCommand("STOP_RECORDING");
});
// Recording file format (MP4 needs Chrome 126+; otherwise WebM is used).
const mp4Supported = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4"].some(t => MediaRecorder.isTypeSupported(t));
if (!mp4Supported) {
  $("formatSelect").querySelector('option[value="mp4"]').textContent = "MP4 (needs Chrome 126+)";
}
chrome.storage.local.get("recordingFormat").then(({ recordingFormat = "mp4" }) => {
  $("formatSelect").value = recordingFormat;
});
$("formatSelect").addEventListener("change", event => {
  chrome.storage.local.set({ recordingFormat: event.target.value });
  setNotice(event.target.value === "mp4" && !mp4Supported
    ? "This Chrome version can't record MP4, so recordings will be saved as WebM. Update Chrome to get MP4."
    : "");
});

$("micBtn").addEventListener("click", openMicSetup);
$("helpBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: "https://github.com/melur-cu/meet-recorder/blob/main/docs/USER_GUIDE.md" });
});
$("historyBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard/dashboard.html") });
});

function applyRecorderState(message) {
  if (!message?.status) return;
  if ("meetingMuted" in message) meetingMuted = message.meetingMuted;
  if (message.status === "recording" || message.status === "paused") {
    if (message.options) showOptions(message.options);
    startedAt = message.startedAt || startedAt || Date.now();
    if (typeof message.accumulatedPauseMs === "number") accumulatedPauseMs = message.accumulatedPauseMs;
    if ("pausedAt" in message) pausedAt = message.pausedAt;
    startTimer();
  }
  if (message.status === "saved" || message.status === "error") loadSavedOptions();
  if (message.status === "saved") {
    stopTimer();
    $("timer").textContent = formatTime(message.durationMs || 0);
    startedAt = null;
    pausedAt = null;
    accumulatedPauseMs = 0;
  }
  if (message.status === "error") {
    stopTimer();
    startedAt = null;
    pausedAt = null;
    accumulatedPauseMs = 0;
  }
  if (message.status === "error") setNotice(message.error || "Recording failed.");
  if (message.status === "saved" && message.warning) setNotice(message.warning);
  if (message.status === "recording" && message.mimeType && $("formatSelect").value === "mp4" && !message.mimeType.includes("/mp4")) {
    setNotice("MP4 isn't supported by this Chrome version, so this recording is being saved as WebM.");
  }
  if (message.status === "recording" && message.micError) {
    setNotice(message.micError === "NotAllowedError"
      ? "Your microphone is blocked, so your voice is not being recorded. Use “Microphone settings” below to allow it, then switch Microphone on."
      : "No microphone could be opened, so your voice is not being recorded. Check “Microphone settings” below.");
  }
  render(message.status, message);
  renderFollowMute();
}

let transcriptState = null;

function renderTranscript(state) {
  transcriptState = state;
  const el = $("transcriptText");
  if (!$("optTranscript").checked && currentStatus !== "saved") {
    el.textContent = "Transcript: off.";
    el.className = "transcript-line";
    return;
  }
  if (!state) {
    el.textContent = ["recording", "paused", "starting"].includes(currentStatus)
      ? "Transcript: waiting for meeting captions…"
      : "Transcript: captured from meeting captions while recording.";
    el.className = "transcript-line";
    return;
  }
  const lines = `${state.lines || 0} line${state.lines === 1 ? "" : "s"}`;
  if (state.error) {
    el.textContent = state.error;
    el.className = "transcript-line warn";
  } else if (currentStatus === "saved") {
    el.textContent = state.lines
      ? `Transcript saved · ${lines}. Export it from Recording history.`
      : "No transcript was captured (captions were off).";
    el.className = state.lines ? "transcript-line ok" : "transcript-line warn";
  } else if (!state.captionsOn) {
    const howTo = platformById(state.platform)?.captionsHowTo || "Turn on captions in the meeting.";
    el.textContent = `Transcript: captions are off. ${howTo}`;
    el.className = "transcript-line warn";
  } else {
    el.textContent = `Transcript: capturing captions · ${lines}`;
    el.className = "transcript-line ok";
  }
}

// ---- Save to a folder on the computer ---------------------------------------
let localSave = normalizeLocalSave();

function renderSaveHint() {
  $("optAutoSave").checked = localSave.autoSave;
  const what = localSave.transcriptFormats.length
    ? `Video and transcript (${localSave.transcriptFormats.map(f => "." + f).join(", ")})`
    : "Video";
  $("saveHint").textContent = localSave.autoSave
    ? `${what} go to Downloads/${localSave.folder} when you stop`
    : "Off: recordings stay in Recording history only";
}

function renderSaveState(state) {
  const el = $("saveText");
  if (!state) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  if (state.failed && !state.saved) {
    el.textContent = `Could not save to Downloads/${state.folder}: ${state.error || "unknown error"}`;
    el.className = "transcript-line warn";
  } else if (state.failed) {
    el.textContent = `Saved ${state.saved} file${state.saved === 1 ? "" : "s"} to Downloads/${state.folder}; ${state.failed} failed.`;
    el.className = "transcript-line warn";
  } else {
    el.textContent = `Saved ${state.saved} file${state.saved === 1 ? "" : "s"} to Downloads/${state.folder}.`;
    el.className = "transcript-line ok";
  }
}

$("optAutoSave").addEventListener("change", async event => {
  localSave = normalizeLocalSave({ ...localSave, autoSave: event.target.checked });
  await chrome.storage.local.set({ localSave });
  renderSaveHint();
});

chrome.storage.local.get("localSave").then(({ localSave: saved }) => {
  localSave = normalizeLocalSave(saved);
  renderSaveHint();
});

chrome.runtime.onMessage.addListener(message => {
  if (message?.target === "popup" && message.type === "RECORDER_STATUS") {
    applyRecorderState(message);
    renderTranscript(transcriptState);
  }
  if (message?.type === "TRANSCRIPT_STATUS") {
    renderTranscript(message);
  }
  if (message?.type === "LOCAL_SAVE_STATUS") {
    renderSaveState(message);
  }
});

// Restore controls when the popup is reopened while a recording is running.
loadSavedOptions()
  .then(() => chrome.storage.session.get(["recorderState", "transcriptState", "localSaveState"]))
  .then(async ({ recorderState, transcriptState, localSaveState }) => {
    // The hidden recorder can disappear (Chrome closed it or crashed) while the
    // saved state still says "recording": check before showing Stop.
    if (["recording", "paused"].includes(recorderState?.status)) {
      const alive = await chrome.runtime.sendMessage({ target: "background", type: "RECORDER_ALIVE" }).catch(() => null);
      if (alive && !alive.alive) {
        await chrome.storage.session.remove("recorderState");
        recorderState = null;
        setNotice("The last recording ended unexpectedly. What was recorded is in Recording history.");
      }
    }
    if (recorderState) applyRecorderState(recorderState);
    renderTranscript(transcriptState || null);
    if (recorderState?.status === "saved" && localSaveState?.recordingId === recorderState.recordingId) renderSaveState(localSaveState);
  });
