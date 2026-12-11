// Meet Recorder — caption transcript capture.
// Runs in the Google Meet tab. While a recording is active it reads Meet's
// live captions (which must be turned on) and sends each speaker turn to the
// background worker, which stores it with the recording.
//
// Meet's caption markup is undocumented and changes from time to time. The
// selectors below cover the known layouts; if transcripts stop appearing,
// these lists are the place to update.
(() => {
  if (window.__meetRecorderCaptions) return;
  window.__meetRecorderCaptions = true;

  const REGION_SELECTORS = [
    'div[role="region"][aria-label*="aption" i]', // "Captions" (English UI)
    ".a4cQT"                                     // older layout
  ];
  const BLOCK_SELECTORS = [".nMcdL", ".TBMuR"];
  const SPEAKER_SELECTORS = [".NWpY1d", ".KcIKyf", ".zs7s8d"];
  const TEXT_SELECTORS = [".ygicle", ".bh44bd", ".iTTPOb"];
  const CAPTIONS_BUTTON_SELECTOR = 'button[aria-label*="turn on captions" i]';

  let active = false;
  let paused = false;
  let recordingId = null;
  let startedAt = 0;
  let accumulatedPauseMs = 0;
  let blockEntries = new WeakMap();
  let entryCount = 0;
  let seq = 0;
  let captionsOn = null;
  let triedEnableCaptions = false;
  const pending = new Map();

  let observer = null;
  let scanTimer = null;
  let intervalHandle = null;

  function send(message) {
    try {
      chrome.runtime.sendMessage(message).catch(() => {});
    } catch {
      // Extension was reloaded; this copy of the script is orphaned.
      stop(false);
    }
  }

  function queryFirst(root, selectors) {
    for (const selector of selectors) {
      const el = root.querySelector(selector);
      if (el) return el;
    }
    return null;
  }

  function findRegion() {
    return queryFirst(document, REGION_SELECTORS);
  }

  function findBlocks(region) {
    for (const selector of BLOCK_SELECTORS) {
      const blocks = region.querySelectorAll(selector);
      if (blocks.length) return Array.from(blocks);
    }
    // Fallback: each caption block shows the speaker's avatar; climb from it
    // to the nearest element that holds both a name and caption text.
    const blocks = new Set();
    for (const img of region.querySelectorAll("img")) {
      let el = img.parentElement;
      while (el && el !== region && (el.innerText || "").trim().split("\n").length < 2) {
        el = el.parentElement;
      }
      if (el && el !== region) blocks.add(el);
    }
    return Array.from(blocks);
  }

  function readBlock(block) {
    const speakerEl = queryFirst(block, SPEAKER_SELECTORS);
    const textEl = queryFirst(block, TEXT_SELECTORS);
    if (textEl) {
      return {
        speaker: (speakerEl?.innerText || "").trim(),
        text: (textEl.innerText || "").replace(/\s+/g, " ").trim()
      };
    }
    const lines = (block.innerText || "").split("\n").map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return { speaker: "", text: lines.join(" ") };
    return { speaker: lines[0], text: lines.slice(1).join(" ") };
  }

  // Meet rewrites the current caption as words are recognised and trims the
  // start of long turns. Keep everything said in this turn.
  // Comparison ignores case and punctuation, which Meet revises freely.
  const loose = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

  function mergeText(prev, next) {
    if (!prev) return next;
    if (next === prev) return prev;
    const a = loose(prev);
    const b = loose(next);
    const head = Math.min(20, a.length, b.length);
    // Same beginning: Meet extended or revised the same caption.
    if (a.slice(0, head) === b.slice(0, head)) return next;
    // Beginning was trimmed: find where the new text starts inside the old.
    const probe = next.slice(0, Math.min(25, next.length)).toLowerCase();
    const at = prev.toLowerCase().lastIndexOf(probe);
    if (at >= 0) return prev.slice(0, at) + next;
    return `${prev} ${next}`;
  }

  function currentOffsetMs() {
    return Math.max(0, Date.now() - startedAt - accumulatedPauseMs);
  }

  function reportStatus() {
    send({
      type: "TRANSCRIPT_STATUS",
      recordingId,
      captionsOn: Boolean(captionsOn),
      lines: entryCount
    });
  }

  function tryEnableCaptions() {
    if (triedEnableCaptions) return;
    triedEnableCaptions = true;
    const button = document.querySelector(CAPTIONS_BUTTON_SELECTOR);
    if (button) button.click();
  }

  function scan() {
    scanTimer = null;
    if (!active || paused) return;

    const region = findRegion();
    const nowOn = Boolean(region);
    if (nowOn !== captionsOn) {
      captionsOn = nowOn;
      reportStatus();
    }
    if (!region) {
      tryEnableCaptions();
      return;
    }

    for (const block of findBlocks(region)) {
      const { speaker, text } = readBlock(block);
      if (!text) continue;

      let entry = blockEntries.get(block);
      if (entry && speaker && entry.speaker && speaker !== entry.speaker) {
        entry = null; // Meet reused the element for another speaker.
      }
      if (!entry) {
        entry = {
          id: `${Date.now().toString(36)}-${(seq++).toString(36)}`,
          speaker,
          text: "",
          offsetMs: currentOffsetMs(),
          clock: Date.now()
        };
        blockEntries.set(block, entry);
        entryCount++;
        reportStatus();
      }

      const merged = mergeText(entry.text, text);
      if (merged !== entry.text || (speaker && !entry.speaker)) {
        entry.text = merged;
        entry.speaker = entry.speaker || speaker;
        pending.set(entry.id, entry);
      }
    }
  }

  function scheduleScan() {
    if (!scanTimer) scanTimer = setTimeout(scan, 300);
  }

  function flush() {
    if (!pending.size || !recordingId) return;
    const entries = Array.from(pending.values()).map(e => ({ ...e }));
    pending.clear();
    send({ type: "TRANSCRIPT_ENTRIES", recordingId, entries });
  }

  function start(state) {
    if (state.recordingId !== recordingId) {
      recordingId = state.recordingId;
      blockEntries = new WeakMap();
      entryCount = 0;
      captionsOn = null;
      triedEnableCaptions = false;
      pending.clear();
    }
    startedAt = state.startedAt || Date.now();
    accumulatedPauseMs = state.accumulatedPauseMs || 0;
    paused = false;
    if (active) return;
    active = true;

    observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    intervalHandle = setInterval(() => { scan(); flush(); }, 1000);
    scan();
  }

  function stop(finalFlush = true) {
    if (!active) return;
    if (finalFlush) {
      scan();
      flush();
      reportStatus();
    }
    active = false;
    observer?.disconnect();
    observer = null;
    clearInterval(intervalHandle);
    intervalHandle = null;
    clearTimeout(scanTimer);
    scanTimer = null;
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type !== "RECORDER_STATE") return;
    if (message.status === "recording") {
      start(message);
    } else if (message.status === "paused") {
      if (active) {
        scan();
        flush();
      }
      paused = true;
      if (typeof message.accumulatedPauseMs === "number") accumulatedPauseMs = message.accumulatedPauseMs;
    } else if (message.status === "saved" || message.status === "error") {
      stop(true);
    }
  });
})();
