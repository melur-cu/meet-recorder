// Merges successive snapshots of one Meet caption into a single text.
// Loaded as a classic content script before content/captions.js (and by the
// unit tests), so it exposes a global instead of using ES module exports.
(() => {
  // Comparison ignores case and punctuation, which Meet revises freely.
  const loose = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

  // Meet rewrites the current caption as words are recognised and trims the
  // start of long turns. Keep everything said in this turn.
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

  globalThis.MeetRecorderCaptionMerge = { mergeText };
})();
