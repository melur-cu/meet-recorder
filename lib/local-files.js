// File naming and settings for saving recordings into a folder on the computer.
// Chrome extensions can only write inside the Downloads folder, so the "local
// folder" is a sub-folder of Downloads (default: Downloads/Meet Recorder).

export const TRANSCRIPT_FORMATS = ["txt", "docx", "pdf"];

export const DEFAULT_LOCAL_SAVE = {
  autoSave: true,
  folder: "Meet Recorder",
  transcriptFormats: [...TRANSCRIPT_FORMATS]
};

export function normalizeLocalSave(value = {}) {
  const formats = Array.isArray(value.transcriptFormats)
    ? TRANSCRIPT_FORMATS.filter(f => value.transcriptFormats.includes(f))
    : DEFAULT_LOCAL_SAVE.transcriptFormats;
  return {
    autoSave: typeof value.autoSave === "boolean" ? value.autoSave : DEFAULT_LOCAL_SAVE.autoSave,
    folder: sanitizeFolder(value.folder ?? DEFAULT_LOCAL_SAVE.folder),
    transcriptFormats: formats
  };
}

export function mediaType(recording) {
  return (recording.mimeType || "video/webm").split(";")[0];
}

export function mediaExtension(recording) {
  return { "video/mp4": "mp4", "audio/mp4": "m4a" }[mediaType(recording)] || "webm";
}

export function isAudioOnly(recording) {
  return mediaType(recording).startsWith("audio/");
}

// One path segment that is safe on Windows, macOS and Linux.
export function sanitizeSegment(value = "", maxLength = 80) {
  return String(value)
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\u0000-\u001F\u007F]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, maxLength)
    .trim();
}

// A folder inside Downloads, e.g. "Meet Recorder" or "Work/Meetings".
export function sanitizeFolder(value = "") {
  const parts = String(value)
    .split(/[\\/]+/)
    .map(part => sanitizeSegment(part, 60))
    .filter(part => part && part !== "." && part !== "..");
  return parts.length ? parts.join("/") : DEFAULT_LOCAL_SAVE.folder;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

// "2026-12-18 14-05 Weekly sync" (local time, sorts by date).
export function baseFileName(recording) {
  const d = new Date(recording.startedAt || Date.now());
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}`;
  const title = sanitizeSegment(recording.title || "Meeting recording", 70) || "Meeting recording";
  return `${stamp} ${title}`;
}

// Paths relative to Downloads for the video and each transcript format.
export function localFilePaths(recording, settings = DEFAULT_LOCAL_SAVE, { withTranscript = true } = {}) {
  const { folder, transcriptFormats } = normalizeLocalSave(settings);
  const base = `${folder}/${baseFileName(recording)}`;
  const paths = { media: `${base}.${mediaExtension(recording)}` };
  if (withTranscript) {
    for (const format of transcriptFormats) paths[format] = `${base} transcript.${format}`;
  }
  return paths;
}
