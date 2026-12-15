import { getAllRecordings, getChunks, deleteRecordingData, getRecording, putRecording, getTranscript, countTranscriptEntries } from "../lib/db.js";
import "../lib/platforms.js";
import { transcriptToText, transcriptToDocxBytes, transcriptToPdfBytes, DOCX_MIME } from "../lib/transcript-export.js";

const $ = id => document.getElementById(id);
let allItems = [];
let transcriptCounts = {};
let settings = { driveFolderId: "" };

function formatDuration(ms = 0) {
  const sec = Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map(v => String(v).padStart(2, "0")).join(":");
}
function formatDate(value) {
  return new Date(value).toLocaleString();
}
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

async function load() {
  allItems = await getAllRecordings();
  transcriptCounts = await countTranscriptEntries(allItems.map(item => item.id));
  render();
}
function render() {
  const query = $("searchInput").value.trim().toLowerCase();
  const items = allItems.filter(item => (item.title || "").toLowerCase().includes(query));
  $("countLabel").textContent = `${items.length} recording${items.length === 1 ? "" : "s"}`;
  $("emptyState").hidden = items.length !== 0;
  $("recordings").innerHTML = items.map(item => `
    <article class="recording">
      <div>
        <h3>${escapeHtml(item.title || "Meeting recording")}</h3>
        <div class="meta">
          <span>${escapeHtml(globalThis.MeetRecorderPlatforms.platformById(item.platform)?.name || "Google Meet")}</span>
          <span>${escapeHtml(formatDate(item.startedAt))}</span>
          <span>${formatDuration(item.durationMs)}</span>
          <span>${mediaExtension(item).toUpperCase()}${isAudioOnly(item) ? " · audio only" : ""}</span>
          <span>${item.microphoneIncluded ? "Microphone included" : "No microphone"}</span>
          <span>${item.status === "saved" ? "Saved locally" : escapeHtml(item.status)}</span>
          <span>${transcriptCounts[item.id] ? `Transcript · ${transcriptCounts[item.id]} line${transcriptCounts[item.id] === 1 ? "" : "s"}` : "No transcript"}</span>
        </div>
        ${item.driveFileId ? `<div class="drive-link">Uploaded to Google Drive · <a href="${escapeHtml(item.driveWebViewLink || `https://drive.google.com/file/d/${item.driveFileId}/view`)}" target="_blank" rel="noopener">Open Drive file</a></div>` : ""}
      </div>
      <div class="actions">
        <button class="secondary" data-action="play" data-id="${item.id}">Play</button>
        <button class="secondary" data-action="download" data-id="${item.id}">Download</button>
        <button class="secondary" data-action="transcript-txt" data-id="${item.id}" ${transcriptCounts[item.id] ? "" : "disabled"} title="Download transcript as plain text">Transcript .txt</button>
        <button class="secondary" data-action="transcript-docx" data-id="${item.id}" ${transcriptCounts[item.id] ? "" : "disabled"} title="Download transcript as a Word document">Transcript .docx</button>
        <button class="secondary" data-action="transcript-pdf" data-id="${item.id}" ${transcriptCounts[item.id] ? "" : "disabled"} title="Download transcript as a PDF">Transcript .pdf</button>
        <button class="primary" data-action="upload" data-id="${item.id}">${item.driveFileId ? "Upload again" : "Upload to Drive"}</button>
        <button class="danger" data-action="delete" data-id="${item.id}">Delete</button>
      </div>
    </article>
  `).join("");
}

async function buildBlob(id) {
  const item = await getRecording(id);
  if (!item) throw new Error("Recording not found.");
  const chunks = await getChunks(id);
  if (!chunks.length) throw new Error("No recording data was found.");
  return { item, blob: new Blob(chunks.map(c => c.blob), { type: mediaType(item) }) };
}

function mediaType(item) {
  return (item.mimeType || "video/webm").split(";")[0];
}
function mediaExtension(item) {
  return { "video/mp4": "mp4", "audio/mp4": "m4a" }[mediaType(item)] || "webm";
}
function isAudioOnly(item) {
  return mediaType(item).startsWith("audio/");
}

function baseFileName(item) {
  return `${(item.title || "Meet-Recording").replace(/[^\w.-]+/g, "_")}-${new Date(item.startedAt).toISOString().replace(/[:.]/g, "-")}`;
}

function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function downloadRecording(id) {
  const { item, blob } = await buildBlob(id);
  saveBlob(blob, `${baseFileName(item)}.${mediaExtension(item)}`);
}

async function downloadTranscript(id, format) {
  const item = await getRecording(id);
  if (!item) throw new Error("Recording not found.");
  const entries = await getTranscript(id);
  if (!entries.length) throw new Error("No transcript was captured for this recording. Turn on captions in the meeting while recording.");
  if (format === "pdf") {
    saveBlob(new Blob([await transcriptToPdfBytes(item, entries)], { type: "application/pdf" }), `${baseFileName(item)}-transcript.pdf`);
  } else if (format === "docx") {
    saveBlob(new Blob([transcriptToDocxBytes(item, entries)], { type: DOCX_MIME }), `${baseFileName(item)}-transcript.docx`);
  } else {
    saveBlob(new Blob([transcriptToText(item, entries)], { type: "text/plain;charset=utf-8" }), `${baseFileName(item)}-transcript.txt`);
  }
}

async function playRecording(id) {
  const { item, blob } = await buildBlob(id);
  const url = URL.createObjectURL(blob);
  const win = window.open("", "_blank");
  if (!win) throw new Error("Allow pop-ups to play the recording.");
  win.document.write(`<!doctype html><title>${escapeHtml(item.title)}</title><body style="margin:0;background:#111;display:grid;place-items:center;min-height:100vh"><video controls autoplay style="max-width:100%;max-height:100vh" src="${url}"></video></body>`);
  win.addEventListener("beforeunload", () => URL.revokeObjectURL(url));
}

async function getDriveToken(interactive = true) {
  const manifest = chrome.runtime.getManifest();
  const clientId = manifest.oauth2?.client_id || "";
  if (!clientId || clientId.startsWith("REPLACE_")) {
    throw new Error("Set your Chrome Extension OAuth client ID in manifest.json, reload the extension, then connect Drive.");
  }
  const result = await chrome.identity.getAuthToken({ interactive });
  return result.token;
}

async function uploadToDrive(id) {
  const { item, blob } = await buildBlob(id);
  const token = await getDriveToken(true);
  const metadata = {
    name: `${(item.title || "Meeting recording").replace(/[\\/:*?"<>|]/g, "_")}.${mediaExtension(item)}`,
    mimeType: mediaType(item)
  };
  if (settings.driveFolderId.trim()) metadata.parents = [settings.driveFolderId.trim()];

  const boundary = "meet_recorder_" + crypto.randomUUID();
  const bodyStart = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${mediaType(item)}\r\n\r\n`
  ]);
  const bodyEnd = new Blob([`\r\n--${boundary}--`]);
  const body = new Blob([bodyStart, blob, bodyEnd]);

  const response = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`
      },
      body
    }
  );
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Drive upload failed (${response.status}): ${detail.slice(0, 300)}`);
  }
  const file = await response.json();
  await putRecording({ ...item, driveFileId: file.id, driveWebViewLink: file.webViewLink || "", driveUploadedAt: Date.now() });
  return file;
}

$("recordings").addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;
  button.disabled = true;
  try {
    if (action === "play") await playRecording(id);
    if (action === "download") await downloadRecording(id);
    if (action === "transcript-txt") await downloadTranscript(id, "txt");
    if (action === "transcript-docx") await downloadTranscript(id, "docx");
    if (action === "transcript-pdf") await downloadTranscript(id, "pdf");
    if (action === "upload") {
      $("driveStatus").textContent = "Uploading recording…";
      const file = await uploadToDrive(id);
      $("driveStatus").textContent = `Uploaded: ${file.name}`;
      await load();
    }
    if (action === "delete") {
      if (confirm("Permanently delete this local recording and its transcript? This does not delete any Google Drive copy.")) {
        await deleteRecordingData(id);
        await load();
      }
    }
  } catch (error) {
    alert(error.message || String(error));
    $("driveStatus").textContent = error.message || String(error);
  } finally {
    button.disabled = false;
  }
});

$("searchInput").addEventListener("input", render);
$("refreshBtn").addEventListener("click", () => load());
$("saveSettingsBtn").addEventListener("click", async () => {
  settings.driveFolderId = $("folderId").value.trim();
  const current = (await chrome.storage.local.get("meetRecorderSettings")).meetRecorderSettings || {};
  await chrome.storage.local.set({ meetRecorderSettings: { ...current, driveFolderId: settings.driveFolderId } });
  $("driveStatus").textContent = "Drive folder setting saved.";
});
$("connectDriveBtn").addEventListener("click", async () => {
  try {
    await getDriveToken(true);
    $("driveStatus").textContent = "Google Drive connected. Select Upload to Drive beside a recording.";
  } catch (error) {
    $("driveStatus").textContent = error.message || String(error);
    alert(error.message || String(error));
  }
});

const saved = await chrome.storage.local.get("meetRecorderSettings");
settings = saved.meetRecorderSettings || settings;
$("folderId").value = settings.driveFolderId || "";
load().catch(error => alert(error.message || String(error)));
