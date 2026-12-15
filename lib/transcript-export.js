// Transcript export: plain text and Word (.docx). No external libraries; the
// .docx is assembled as a minimal OOXML package inside a stored (uncompressed)
// zip archive.

export function formatOffset(ms = 0) {
  const sec = Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map(v => String(v).padStart(2, "0")).join(":");
}

const PLATFORM_NAMES = { meet: "Google Meet", teams: "Microsoft Teams" };

// Recordings made before Teams support have no platform; they were all Meet.
export function platformName(recording) {
  return PLATFORM_NAMES[recording.platform] || "Google Meet";
}

function defaultTitle(recording) {
  return `${platformName(recording)} recording`;
}

function headerLines(recording) {
  const lines = [];
  if (recording.startedAt) lines.push(`Recorded: ${new Date(recording.startedAt).toLocaleString()}`);
  if (recording.durationMs) lines.push(`Duration: ${formatOffset(recording.durationMs)}`);
  if (recording.sourceUrl) lines.push(`Meeting: ${recording.sourceUrl}`);
  lines.push(`Source: ${platformName(recording)} live captions (automatic, may contain errors)`);
  return lines;
}

export function transcriptToText(recording, entries) {
  const title = recording.title || defaultTitle(recording);
  const out = [title, "=".repeat(Math.min(title.length, 80)), ...headerLines(recording), ""];
  for (const entry of entries) {
    const speaker = entry.speaker ? `${entry.speaker}: ` : "";
    out.push(`[${formatOffset(entry.offsetMs)}] ${speaker}${entry.text}`);
  }
  return out.join("\r\n") + "\r\n";
}

// ---- .docx ----------------------------------------------------------------

function xmlEscape(value = "") {
  return String(value)
    // Characters that are not allowed in XML 1.0 documents.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function run(text, props = "") {
  const rPr = props ? `<w:rPr>${props}</w:rPr>` : "";
  return `<w:r>${rPr}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
}

function paragraph(runs, spacingAfter = 120) {
  return `<w:p><w:pPr><w:spacing w:after="${spacingAfter}"/></w:pPr>${runs}</w:p>`;
}

function documentXml(recording, entries) {
  const body = [];
  body.push(paragraph(run(recording.title || defaultTitle(recording), '<w:b/><w:sz w:val="36"/>'), 200));
  for (const line of headerLines(recording)) {
    body.push(paragraph(run(line, '<w:color w:val="666666"/><w:sz w:val="20"/>'), 40));
  }
  body.push(paragraph("", 200));
  if (!entries.length) {
    body.push(paragraph(run("No transcript was captured for this recording.", "<w:i/>")));
  }
  for (const entry of entries) {
    const runs = [run(`[${formatOffset(entry.offsetMs)}] `, '<w:color w:val="888888"/>')];
    if (entry.speaker) runs.push(run(`${entry.speaker}: `, "<w:b/>"));
    runs.push(run(entry.text));
    body.push(paragraph(runs.join("")));
  }
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body.join("") +
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>' +
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
    "</w:sectPr></w:body></w:document>";
}

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  "</Types>";

const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  "</Relationships>";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// Build a zip archive with stored (uncompressed) entries.
export function zipStore(files) {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  const parts = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true);      // stored
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, data);

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(10, 0, true);
    dir.setUint16(12, dosTime, true);
    dir.setUint16(14, dosDate, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, data.length, true);
    dir.setUint32(24, data.length, true);
    dir.setUint16(28, name.length, true);
    dir.setUint16(30, 0, true);
    dir.setUint16(32, 0, true);
    dir.setUint16(34, 0, true);
    dir.setUint16(36, 0, true);
    dir.setUint32(38, 0, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), name);

    offset += 30 + name.length + data.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const total = all.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of all) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function transcriptToDocxBytes(recording, entries) {
  return zipStore([
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "_rels/.rels", data: ROOT_RELS },
    { name: "word/document.xml", data: documentXml(recording, entries) }
  ]);
}

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// ---- .pdf -----------------------------------------------------------------
// Pages are drawn on a canvas with the browser's own fonts (so every script
// renders correctly) and embedded as JPEG images in a small hand-built PDF.

const PAGE_W = 595.28; // A4 in PDF points
const PAGE_H = 841.89;
const PDF_SCALE = 2;   // canvas pixels per point
const MARGIN = 54;
const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", "Noto Sans", "Nirmala UI", Arial, sans-serif';

function wrapWords(ctx, text, firstWidth, width) {
  const lines = [];
  let line = "";
  let limit = firstWidth;
  const push = () => { lines.push(line); line = ""; limit = width; };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= limit) {
      line = candidate;
      continue;
    }
    if (line) push();
    // A single word wider than the line (e.g. scripts without spaces): split it.
    let rest = word;
    while (ctx.measureText(rest).width > limit) {
      let cut = rest.length - 1;
      while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > limit) cut--;
      line = rest.slice(0, cut);
      push();
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

// Lay out the transcript into pages of draw operations (in points).
function layoutPdf(ctx, recording, entries) {
  const contentW = PAGE_W - MARGIN * 2;
  const bottom = PAGE_H - MARGIN - 18;
  const pages = [[]];
  let y = MARGIN;
  const page = () => pages[pages.length - 1];
  const ensure = height => {
    if (y + height > bottom) {
      pages.push([]);
      y = MARGIN;
    }
  };
  const font = (size, weight = 400) => `${weight} ${size}px ${FONT_STACK}`;

  ctx.font = font(18, 700);
  for (const line of wrapWords(ctx, recording.title || defaultTitle(recording), contentW, contentW)) {
    ensure(26);
    page().push({ x: MARGIN, y: y + 18, text: line, font: font(18, 700), color: "#182230" });
    y += 26;
  }
  y += 4;
  for (const line of headerLines(recording)) {
    ensure(15);
    page().push({ x: MARGIN, y: y + 10, text: line, font: font(10), color: "#6b7585" });
    y += 15;
  }
  y += 8;
  page().push({ rule: true, x: MARGIN, y, w: contentW });
  y += 16;

  const size = 11;
  const lineH = 16;
  for (const entry of entries) {
    const stamp = `[${formatOffset(entry.offsetMs)}] `;
    const speaker = entry.speaker ? `${entry.speaker}: ` : "";
    ctx.font = font(size);
    const stampW = ctx.measureText(stamp).width;
    ctx.font = font(size, 700);
    const speakerW = ctx.measureText(speaker).width;
    ctx.font = font(size);
    const prefixW = stampW + speakerW;
    const lines = prefixW > contentW * 0.6
      ? ["", ...wrapWords(ctx, entry.text, contentW, contentW)]
      : wrapWords(ctx, entry.text, contentW - prefixW, contentW);

    lines.forEach((line, i) => {
      ensure(lineH);
      const baseline = y + size;
      if (i === 0) {
        page().push({ x: MARGIN, y: baseline, text: stamp, font: font(size), color: "#8a93a3" });
        if (speaker) page().push({ x: MARGIN + stampW, y: baseline, text: speaker, font: font(size, 700), color: "#182230" });
        if (line) page().push({ x: MARGIN + prefixW, y: baseline, text: line, font: font(size), color: "#182230" });
      } else {
        page().push({ x: MARGIN, y: baseline, text: line, font: font(size), color: "#182230" });
      }
      y += lineH;
    });
    y += 5;
  }
  return pages;
}

function canvasToJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) return reject(new Error("Could not render PDF page."));
      blob.arrayBuffer().then(buf => resolve(new Uint8Array(buf)), reject);
    }, "image/jpeg", 0.88);
  });
}

function pdfTextString(value) {
  // UTF-16BE hex string with BOM: safe for any title.
  let hex = "FEFF";
  for (let i = 0; i < value.length; i++) hex += value.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return `<${hex}>`;
}

// Assemble a PDF whose pages are full-page JPEG images.
export function buildImagePdf(pages, title = "") {
  const encoder = new TextEncoder();
  const parts = [];
  const offsets = [];
  let length = 0;
  const write = chunk => {
    const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (num, body) => {
    offsets[num] = length;
    write(`${num} 0 obj\n`);
    for (const piece of [].concat(body)) write(piece);
    write("\nendobj\n");
  };

  // Objects: 1 catalog, 2 pages, 3 info, then 3 per page (page, content, image).
  const firstPageObj = 4;
  const kids = pages.map((_, i) => `${firstPageObj + i * 3} 0 R`).join(" ");
  write("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  object(3, `<< /Title ${pdfTextString(title)} /Producer (Meet Recorder) >>`);

  pages.forEach((pg, i) => {
    const pageNum = firstPageObj + i * 3;
    const content = `q ${PAGE_W} 0 0 ${PAGE_H} 0 0 cm /Im0 Do Q`;
    object(pageNum, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /XObject << /Im0 ${pageNum + 2} 0 R >> >> /Contents ${pageNum + 1} 0 R >>`);
    object(pageNum + 1, [`<< /Length ${content.length} >>\nstream\n`, content, "\nendstream"]);
    object(pageNum + 2, [
      `<< /Type /XObject /Subtype /Image /Width ${pg.width} /Height ${pg.height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`,
      pg.jpeg,
      "\nendstream"
    ]);
  });

  const objectCount = firstPageObj + pages.length * 3;
  const xrefAt = length;
  let xref = `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
  for (let n = 1; n < objectCount; n++) xref += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  write(xref);
  write(`trailer\n<< /Size ${objectCount} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

// Browser only (needs a DOM canvas).
export async function transcriptToPdfBytes(recording, entries) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(PAGE_W * PDF_SCALE);
  canvas.height = Math.round(PAGE_H * PDF_SCALE);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(PDF_SCALE, 0, 0, PDF_SCALE, 0, 0);

  const layout = layoutPdf(ctx, recording, entries);
  const rendered = [];
  for (let i = 0; i < layout.length; i++) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    for (const op of layout[i]) {
      if (op.rule) {
        ctx.fillStyle = "#e1e5ec";
        ctx.fillRect(op.x, op.y, op.w, 0.8);
        continue;
      }
      ctx.font = op.font;
      ctx.fillStyle = op.color;
      ctx.fillText(op.text, op.x, op.y);
    }
    ctx.font = `400 9px ${FONT_STACK}`;
    ctx.fillStyle = "#9aa3b2";
    const footer = `Page ${i + 1} of ${layout.length}`;
    ctx.fillText(footer, PAGE_W - MARGIN - ctx.measureText(footer).width, PAGE_H - MARGIN + 14);
    rendered.push({ jpeg: await canvasToJpeg(canvas), width: canvas.width, height: canvas.height });
  }
  return buildImagePdf(rendered, recording.title || `${platformName(recording)} transcript`);
}
