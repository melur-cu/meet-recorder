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
  statusPill.textContent = status.toUpperCase().replace("_", " ");
  statusPill.classList.toggle("live", status === "recording");
  if (status === "recording") $("statusText").textContent = extra.microphoneIncluded === false
    ? "Recording Meet audio/video. Microphone NOT included."
    : "Recording Meet audio/video and microphone.";
  else if (status === "paused") $("statusText").textContent = "Recording paused.";
  else if (status === "saved") $("statusText").textContent = "Recording saved in local history.";
  else if (status === "error") $("statusText").textContent = extra.error || "Recording error.";
  else $("statusText").textContent = "Open a Google Meet tab to begin.";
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

function sendCommand(command) {
  return chrome.runtime.sendMessage({
    target: "background",
    type: "RECORDER_COMMAND",
    command
  });
}

$("startBtn").addEventListener("click", async () => {
  try {
    setNotice("");
    render("starting");
    renderTranscript(null);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith("https://meet.google.com/")) {
      throw new Error("Open a Google Meet meeting tab first.");
    }

    // The recorder runs in a hidden offscreen page, where Chrome cannot show
    // a microphone prompt. Permission must be granted once on a visible page.
    const mic = await navigator.permissions.query({ name: "microphone" });
    if (mic.state !== "granted") {
      chrome.tabs.create({ url: chrome.runtime.getURL("permission/permission.html") });
      render("idle");
      setNotice("Allow microphone access in the tab that just opened, then press Start recording again.");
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
      tabTitle: tab.title || "Google Meet",
      tabUrl: tab.url,
      tabId: tab.id,
      micDeviceId,
      format: recordingFormat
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

$("micBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("permission/permission.html") });
});
$("historyBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard/dashboard.html") });
});

function applyRecorderState(message) {
  if (!message?.status) return;
  if (message.status === "recording" || message.status === "paused") {
    startedAt = message.startedAt || startedAt || Date.now();
    if (typeof message.accumulatedPauseMs === "number") accumulatedPauseMs = message.accumulatedPauseMs;
    if ("pausedAt" in message) pausedAt = message.pausedAt;
    startTimer();
  }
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
  if (message.status === "recording" && message.mimeType && $("formatSelect").value === "mp4" && !message.mimeType.startsWith("video/mp4")) {
    setNotice("MP4 isn't supported by this Chrome version, so this recording is being saved as WebM.");
  }
  if (message.status === "recording" && message.microphoneIncluded === false) {
    setNotice(message.micError === "NotAllowedError"
      ? "Your microphone is blocked, so your voice is not being recorded. Use “Microphone settings” below to allow it, then start a new recording."
      : "No microphone could be opened, so your voice is not being recorded. Check “Microphone settings” below.");
  }
  render(message.status, message);
}

let transcriptState = null;

function renderTranscript(state) {
  transcriptState = state;
  const el = $("transcriptText");
  if (!state) {
    el.textContent = ["recording", "paused", "starting"].includes(currentStatus)
      ? "Transcript: waiting for Meet captions…"
      : "Transcript: captured from Meet captions while recording.";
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
    el.textContent = "Transcript: captions are off. Turn on captions in Meet (press C).";
    el.className = "transcript-line warn";
  } else {
    el.textContent = `Transcript: capturing captions · ${lines}`;
    el.className = "transcript-line ok";
  }
}

chrome.runtime.onMessage.addListener(message => {
  if (message?.target === "popup" && message.type === "RECORDER_STATUS") {
    applyRecorderState(message);
    renderTranscript(transcriptState);
  }
  if (message?.type === "TRANSCRIPT_STATUS") {
    renderTranscript(message);
  }
});

// Restore controls when the popup is reopened while a recording is running.
chrome.storage.session.get(["recorderState", "transcriptState"]).then(({ recorderState, transcriptState }) => {
  if (recorderState) applyRecorderState(recorderState);
  renderTranscript(transcriptState || null);
});
