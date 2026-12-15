// Meet Recorder — caption transcript capture.
// Runs in the meeting tab (Google Meet or Microsoft Teams). While a recording
// is active it reads the platform's live captions (which must be turned on)
// and sends each speaker turn to the background worker, which stores it with
// the recording. Per-platform selectors live in lib/platforms.js.
(() => {
  if (window.__meetRecorderCaptions) return;
  const platform = globalThis.MeetRecorderPlatforms?.platformForUrl(location.href);
  if (!platform) return;
  window.__meetRecorderCaptions = true;

  const {
    region: REGION_SELECTORS,
    block: BLOCK_SELECTORS,
    speaker: SPEAKER_SELECTORS,
    text: TEXT_SELECTORS,
    enableButton: CAPTIONS_BUTTON_SELECTOR
  } = platform.captions;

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
      stopMuteWatch();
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
    // Fallback: climb from each caption text to the element that also holds
    // the speaker's name.
    for (const selector of TEXT_SELECTORS) {
      const texts = region.querySelectorAll(selector);
      if (!texts.length) continue;
      return Array.from(texts, textEl => {
        let el = textEl.parentElement;
        while (el && el !== region && !queryFirst(el, SPEAKER_SELECTORS)) el = el.parentElement;
        return el && el !== region ? el : textEl;
      });
    }
    // Last resort: each caption block shows the speaker's avatar; climb from it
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

  const { mergeText } = globalThis.MeetRecorderCaptionMerge;

  function currentOffsetMs() {
    return Math.max(0, Date.now() - startedAt - accumulatedPauseMs);
  }

  function reportStatus() {
    send({
      type: "TRANSCRIPT_STATUS",
      recordingId,
      platform: platform.id,
      captionsOn: Boolean(captionsOn),
      lines: entryCount
    });
  }

  function tryEnableCaptions() {
    if (triedEnableCaptions) return;
    triedEnableCaptions = true;
    if (!CAPTIONS_BUTTON_SELECTOR) return;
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
        entry = null; // The page reused the element for another speaker.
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

  // ---- Follow the user's mute in the meeting ---------------------------------
  // Polls the meeting's own mic button and reports changes; the recorder
  // silences the microphone while the user is muted (if they chose that).
  const { micMutedFromElement } = globalThis.MeetRecorderPlatforms;
  let muteTimer = null;
  let muteRecordingId = null;
  let lastMuted;

  function readMeetingMuted() {
    for (const selector of platform.micButton?.selectors || []) {
      for (const el of document.querySelectorAll(selector)) {
        const muted = micMutedFromElement(platform, el);
        if (muted !== null) return muted;
      }
    }
    return null;
  }

  function startMuteWatch(id) {
    if (muteTimer && muteRecordingId === id) return;
    stopMuteWatch();
    muteRecordingId = id;
    lastMuted = undefined;
    const tick = () => {
      const muted = readMeetingMuted();
      if (muted !== lastMuted) {
        lastMuted = muted;
        send({ type: "MEETING_MUTE", recordingId: id, muted });
      }
    };
    tick();
    muteTimer = setInterval(tick, 250);
  }

  function stopMuteWatch() {
    clearInterval(muteTimer);
    muteTimer = null;
    muteRecordingId = null;
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type !== "RECORDER_STATE") return;
    if (message.status === "recording" || message.status === "paused") startMuteWatch(message.recordingId);
    else if (message.status === "saved" || message.status === "error") stopMuteWatch();
    const transcriptOff = message.options?.transcript === false;
    if (message.status === "recording" && !transcriptOff) {
      start(message);
    } else if (message.status === "paused" || (message.status === "recording" && transcriptOff)) {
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
