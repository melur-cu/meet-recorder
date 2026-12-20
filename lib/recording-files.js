// Builds the files for one recording (media + transcripts) from IndexedDB.
// Browser only: the PDF is drawn on a canvas.
import { getRecording, getChunks, getTranscript } from "./db.js";
import { transcriptToText, transcriptToDocxBytes, transcriptToPdfBytes, DOCX_MIME } from "./transcript-export.js";
import { mediaType, localFilePaths } from "./local-files.js";

export async function buildRecordingFiles(id, settings) {
  const recording = await getRecording(id);
  if (!recording) throw new Error("Recording not found.");
  const chunks = await getChunks(id);
  if (!chunks.length) throw new Error("No recording data was found.");
  const entries = await getTranscript(id);
  const paths = localFilePaths(recording, settings, { withTranscript: entries.length > 0 });

  const files = [{
    kind: "media",
    filename: paths.media,
    blob: new Blob(chunks.map(c => c.blob), { type: mediaType(recording) })
  }];
  if (paths.txt) {
    files.push({ kind: "txt", filename: paths.txt, blob: new Blob([transcriptToText(recording, entries)], { type: "text/plain;charset=utf-8" }) });
  }
  if (paths.docx) {
    files.push({ kind: "docx", filename: paths.docx, blob: new Blob([transcriptToDocxBytes(recording, entries)], { type: DOCX_MIME }) });
  }
  if (paths.pdf) {
    files.push({ kind: "pdf", filename: paths.pdf, blob: new Blob([await transcriptToPdfBytes(recording, entries)], { type: "application/pdf" }) });
  }
  return { recording, files, transcriptLines: entries.length };
}
