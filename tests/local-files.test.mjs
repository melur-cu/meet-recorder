import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeSegment, sanitizeFolder, baseFileName, localFilePaths, normalizeLocalSave,
  mediaExtension, DEFAULT_LOCAL_SAVE
} from "../lib/local-files.js";

const startedAt = new Date(2026, 11, 18, 9, 5).getTime(); // local time

test("defaults save video and all transcript formats into Downloads/Meet Recorder", () => {
  assert.deepEqual(normalizeLocalSave(), DEFAULT_LOCAL_SAVE);
  assert.deepEqual(normalizeLocalSave(undefined), DEFAULT_LOCAL_SAVE);
  assert.deepEqual(normalizeLocalSave({ transcriptFormats: ["pdf", "bogus", "txt"] }).transcriptFormats, ["txt", "pdf"]);
  assert.equal(normalizeLocalSave({ autoSave: false }).autoSave, false);
});

test("folder names stay inside Downloads and are safe on every OS", () => {
  assert.equal(sanitizeFolder("Meet Recorder"), "Meet Recorder");
  assert.equal(sanitizeFolder("Work\\Meetings/2026"), "Work/Meetings/2026");
  assert.equal(sanitizeFolder("../../etc"), "etc");
  assert.equal(sanitizeFolder("/abs/path/"), "abs/path");
  assert.equal(sanitizeFolder("  ..  "), "Meet Recorder");
  assert.equal(sanitizeFolder(""), "Meet Recorder");
  assert.equal(sanitizeFolder('a:b*c?"d<e>|f'), "a_b_c_d_e_f");
});

test("file names keep non-Latin titles and strip forbidden characters", () => {
  assert.equal(sanitizeSegment("অসমীয়া সভা"), "অসমীয়া সভা");
  assert.equal(sanitizeSegment("Q3: plan / review?"), "Q3_ plan _ review_");
  assert.equal(sanitizeSegment("...hidden."), "hidden");
  assert.equal(sanitizeSegment("x".repeat(200)).length, 80);
});

test("paths group the video and transcripts under one dated name", () => {
  const recording = { title: "Weekly sync - Google Meet", startedAt, mimeType: "video/mp4;codecs=avc1" };
  assert.equal(baseFileName(recording), "2026-12-18 09-05 Weekly sync - Google Meet");
  assert.deepEqual(localFilePaths(recording), {
    media: "Meet Recorder/2026-12-18 09-05 Weekly sync - Google Meet.mp4",
    txt: "Meet Recorder/2026-12-18 09-05 Weekly sync - Google Meet transcript.txt",
    docx: "Meet Recorder/2026-12-18 09-05 Weekly sync - Google Meet transcript.docx",
    pdf: "Meet Recorder/2026-12-18 09-05 Weekly sync - Google Meet transcript.pdf"
  });
  assert.deepEqual(
    localFilePaths(recording, { folder: "Calls", transcriptFormats: ["docx"] }, { withTranscript: true }),
    { media: "Calls/2026-12-18 09-05 Weekly sync - Google Meet.mp4", docx: "Calls/2026-12-18 09-05 Weekly sync - Google Meet transcript.docx" }
  );
  assert.deepEqual(Object.keys(localFilePaths(recording, undefined, { withTranscript: false })), ["media"]);
});

test("media extension follows the recorded type", () => {
  assert.equal(mediaExtension({ mimeType: "audio/mp4" }), "m4a");
  assert.equal(mediaExtension({ mimeType: "video/webm;codecs=vp9" }), "webm");
  assert.equal(mediaExtension({}), "webm");
});
