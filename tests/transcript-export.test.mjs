import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import {
  formatOffset, transcriptToText, transcriptToDocxBytes, buildImagePdf, zipStore
} from "../lib/transcript-export.js";

const recording = {
  title: "Weekly sync <test> & ünïcode",
  startedAt: Date.UTC(2026, 11, 11, 10, 0, 0),
  durationMs: 3_723_000,
  sourceUrl: "https://meet.google.com/abc-defg-hij"
};
const entries = [
  { speaker: "You", text: "Hello everyone, let's start.", offsetMs: 4_000 },
  { speaker: "Asha", text: 'Q3 numbers < plan & "on track".', offsetMs: 12_500 },
  { speaker: "", text: "অসমীয়া লিপি", offsetMs: 3_700_000 }
];

// Minimal reader for stored (uncompressed) zip archives.
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  assert.equal(view.getUint32(eocd, true), 0x06054b50, "end of central directory");
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(pos, true), 0x02014b50, "central directory header");
    const crc = view.getUint32(pos + 16, true);
    const size = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const localAt = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    assert.equal(view.getUint32(localAt, true), 0x04034b50, `local header for ${name}`);
    const dataAt = localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true);
    const data = bytes.subarray(dataAt, dataAt + size);
    assert.equal(crc32(data) >>> 0, crc, `CRC of ${name}`);
    files[name] = new TextDecoder().decode(data);
    pos += 46 + nameLen;
  }
  return files;
}

test("formatOffset pads hours, minutes and seconds", () => {
  assert.equal(formatOffset(0), "00:00:00");
  assert.equal(formatOffset(3_723_999), "01:02:03");
});

test("plain text transcript lists each line with time and speaker", () => {
  const text = transcriptToText(recording, entries);
  assert.match(text, /^Weekly sync <test> & ünïcode\r\n/);
  assert.match(text, /\[00:00:04\] You: Hello everyone, let's start\./);
  assert.match(text, /\[00:00:12\] Asha: Q3 numbers < plan & "on track"\./);
  assert.match(text, /\[01:01:40\] অসমীয়া লিপি/);
  assert.match(text, /Duration: 01:02:03/);
});

test("zipStore output has valid headers and checksums", () => {
  const files = readZip(zipStore([{ name: "a.txt", data: "hello" }, { name: "dir/b.txt", data: "wörld" }]));
  assert.deepEqual(files, { "a.txt": "hello", "dir/b.txt": "wörld" });
});

test("docx package contains the required parts with escaped text", () => {
  const files = readZip(transcriptToDocxBytes(recording, entries));
  assert.deepEqual(Object.keys(files).sort(), ["[Content_Types].xml", "_rels/.rels", "word/document.xml"]);
  const doc = files["word/document.xml"];
  assert.match(doc, /Weekly sync &lt;test&gt; &amp; ünïcode/);
  assert.match(doc, /Q3 numbers &lt; plan &amp; &quot;on track&quot;\./);
  assert.match(doc, /অসমীয়া লিপি/);
  assert.doesNotMatch(doc, /<test>/);
  assert.match(files["[Content_Types].xml"], /wordprocessingml\.document\.main\+xml/);
});

test("docx with no entries says so", () => {
  const doc = readZip(transcriptToDocxBytes(recording, []))["word/document.xml"];
  assert.match(doc, /No transcript was captured/);
});

test("image PDF has correct structure and xref offsets", () => {
  // Smallest valid baseline JPEG is not needed: the PDF only wraps the bytes.
  const fakeJpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]);
  const pdf = buildImagePdf(
    [{ jpeg: fakeJpeg, width: 10, height: 10 }, { jpeg: fakeJpeg, width: 10, height: 10 }],
    "Tïtle"
  );
  const text = Buffer.from(pdf).toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  assert.match(text, /\/Type \/Pages \/Kids \[4 0 R 7 0 R\] \/Count 2/);
  assert.match(text, /\/Title <FEFF005400EF0074006C0065>/);

  const xrefAt = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.startsWith("xref", xrefAt), "startxref points at xref table");
  const offsets = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]));
  assert.equal(offsets.length, 9);
  offsets.forEach((offset, i) => {
    assert.ok(text.startsWith(`${i + 1} 0 obj`, offset), `object ${i + 1} offset`);
  });
});
