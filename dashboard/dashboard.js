import { getAllRecordings, getChunks, deleteRecordingData, getRecording, putRecording, getTranscript, countTranscriptEntries } from "../lib/db.js";
import "../lib/platforms.js";
import { transcriptToText, transcriptToDocxBytes, transcriptToPdfBytes, DOCX_MIME } from "../lib/transcript-export.js";
import { mediaType, mediaExtension, isAudioOnly, baseFileName, normalizeLocalSave } from "../lib/local-files.js";
import { buildRecordingFiles } from "../lib/recording-files.js";
import { downloadFiles } from "../lib/downloads.js";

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
  // Buttons that need a finished recording (not one still being written).
  const busy = item => item.status === "recording" ? "disabled title=\"Still recording\"" : "";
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
          <span>${escapeHtml(statusLabel(item))}</span>
          <span>${transcriptCounts[item.id] ? `Transcript · ${transcriptCounts[item.id]} line${transcriptCounts[item.id] === 1 ? "" : "s"}` : "No transcript"}</span>
        </div>
        ${item.savedToFolderAt ? `<div class="saved-link">Saved to Downloads/${escapeHtml(item.localFolder || "")} · ${escapeHtml(formatDate(item.savedToFolderAt))}</div>` : ""}
        ${item.driveFileId ? `<div class="drive-link">Uploaded to Google Drive · <a href="${escapeHtml(item.driveWebViewLink || `https://drive.google.com/file/d/${item.driveFileId}/view`)}" target="_blank" rel="noopener">Open Drive file</a></div>` : ""}
      </div>
      <div class="actions">
        <button class="secondary" data-action="play" data-id="${item.id}">Play</button>
        <button class="primary" data-action="save-folder" data-id="${item.id}" ${busy(item)} title="Save video and transcript into your Downloads folder">${item.savedToFolderAt ? "Save to folder again" : "Save to folder"}</button>
        <button class="secondary" data-action="download" data-id="${item.id}" ${busy(item)}>Download</button>
        <button class="secondary" data-action="transcript-txt" data-id="${item.id}" ${transcriptCounts[item.id] ? "" : "disabled"} title="Download transcript as plain text">Transcript .txt</button>
        <button class="secondary" data-action="transcript-docx" data-id="${item.id}" ${transcriptCounts[item.id] ? "" : "disabled"} title="Download transcript as a Word document">Transcript .docx</button>
        <button class="secondary" data-action="transcript-pdf" data-id="${item.id}" ${transcriptCounts[item.id] ? "" : "disabled"} title="Download transcript as a PDF">Transcript .pdf</button>
        <button class="secondary" data-action="upload" data-id="${item.id}" ${busy(item)}>${item.driveFileId ? "Upload again" : "Upload to Drive"}</button>
        <button class="danger" data-action="delete" data-id="${item.id}" ${busy(item)}>Delete</button>
      </div>
    </article>
  `).join("");
}

const STATUS_LABELS = {
  saved: "Saved locally",
  recovered: "Recovered (Chrome closed while recording; length is approximate)",
  failed: "Failed: no data was recorded",
  recording: "Recording now"
};
function statusLabel(item) {
  return STATUS_LABELS[item.status] || item.status;
}
function isFinished(item) {
  return item.status === "saved" || item.status === "recovered";
}

async function buildBlob(id) {
  const item = await getRecording(id);
  if (!item) throw new Error("Recording not found.");
  const chunks = await getChunks(id);
  if (!chunks.length) throw new Error("No recording data was found.");
  return { item, blob: new Blob(chunks.map(c => c.blob), { type: mediaType(item) }) };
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

// Runs a Drive request, refreshing the sign-in once if the token has expired.
async function driveFetch(makeRequest) {
  let token = await getDriveToken(true);
  let response = await makeRequest(token);
  if (response.status === 401) {
    await chrome.identity.removeCachedAuthToken({ token });
    token = await getDriveToken(true);
    response = await makeRequest(token);
  }
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Drive upload failed (${response.status}): ${detail.slice(0, 300)}`);
  }
  return response;
}

// Resumable upload: works for recordings of any size (multipart upload is
// only meant for files of a few megabytes).
async function uploadToDrive(id) {
  const { item, blob } = await buildBlob(id);
  const metadata = {
    name: `${baseFileName(item)}.${mediaExtension(item)}`,
    mimeType: mediaType(item)
  };
  if (settings.driveFolderId.trim()) metadata.parents = [settings.driveFolderId.trim()];

  const session = await driveFetch(token => fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mediaType(item),
        "X-Upload-Content-Length": String(blob.size)
      },
      body: JSON.stringify(metadata)
    }
  ));
  const uploadUrl = session.headers.get("Location");
  if (!uploadUrl) throw new Error("Drive did not return an upload address.");
  const response = await driveFetch(token => fetch(uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": mediaType(item) },
    body: blob
  }));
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
    if (action === "save-folder") {
      $("localStatus").textContent = "Saving to folder…";
      $("localStatus").textContent = describeSave(await saveRecordingToFolder(id));
      await load();
    }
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

// ---- Save to a folder inside Downloads --------------------------------------
let localSave = normalizeLocalSave();

function showLocalSave() {
  $("localFolder").value = localSave.folder;
  $("fmtTxt").checked = localSave.transcriptFormats.includes("txt");
  $("fmtDocx").checked = localSave.transcriptFormats.includes("docx");
  $("fmtPdf").checked = localSave.transcriptFormats.includes("pdf");
  $("localAutoSave").checked = localSave.autoSave;
}

function readLocalSave() {
  return normalizeLocalSave({
    folder: $("localFolder").value,
    autoSave: $("localAutoSave").checked,
    transcriptFormats: [["txt", "fmtTxt"], ["docx", "fmtDocx"], ["pdf", "fmtPdf"]]
      .filter(([, inputId]) => $(inputId).checked)
      .map(([format]) => format)
  });
}

async function saveRecordingToFolder(id) {
  const { recording, files } = await buildRecordingFiles(id, localSave);
  const urls = files.map(file => URL.createObjectURL(file.blob));
  try {
    const results = await downloadFiles(files.map((file, i) => ({ kind: file.kind, filename: file.filename, url: urls[i] })));
    const saved = results.filter(r => r.ok);
    if (saved.length) {
      await putRecording({ ...recording, savedToFolderAt: Date.now(), localFolder: localSave.folder, localFiles: saved.map(r => r.filename) });
    }
    return results;
  } finally {
    urls.forEach(url => URL.revokeObjectURL(url));
  }
}

function describeSave(results) {
  const saved = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok);
  const where = `Downloads/${localSave.folder}`;
  if (!failed.length) return `Saved ${saved} file${saved === 1 ? "" : "s"} to ${where}.`;
  return `Saved ${saved} file${saved === 1 ? "" : "s"} to ${where}; ${failed.length} failed (${failed.map(r => r.error).join(", ")}).`;
}

$("saveLocalBtn").addEventListener("click", async () => {
  localSave = readLocalSave();
  await chrome.storage.local.set({ localSave });
  showLocalSave();
  $("localStatus").textContent = `Settings saved. Files will go to Downloads/${localSave.folder}.`;
});

$("saveAllBtn").addEventListener("click", async event => {
  const button = event.currentTarget;
  const items = allItems.filter(isFinished);
  if (!items.length) {
    $("localStatus").textContent = "No saved recordings to copy.";
    return;
  }
  button.disabled = true;
  let ok = 0;
  const problems = [];
  try {
    for (const [i, item] of items.entries()) {
      $("localStatus").textContent = `Saving ${i + 1} of ${items.length}: ${item.title || "Meeting recording"}…`;
      try {
        const results = await saveRecordingToFolder(item.id);
        if (results.every(r => r.ok)) ok++;
        else problems.push(item.title || item.id);
      } catch (error) {
        problems.push(`${item.title || item.id} (${error.message})`);
      }
    }
    $("localStatus").textContent = `Saved ${ok} of ${items.length} recordings to Downloads/${localSave.folder}.` +
      (problems.length ? ` Problems: ${problems.join("; ")}` : "");
    await load();
  } finally {
    button.disabled = false;
  }
});

$("openFolderBtn").addEventListener("click", () => chrome.downloads.showDefaultFolder());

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
localSave = normalizeLocalSave((await chrome.storage.local.get("localSave")).localSave);
showLocalSave();
load().catch(error => alert(error.message || String(error)));
