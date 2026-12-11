import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// lib/caption-merge.js is a classic content script that sets a global.
const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../lib/caption-merge.js", import.meta.url), "utf8"), context);
const { mergeText } = context.MeetRecorderCaptionMerge;

const feed = snapshots => snapshots.reduce((text, snap) => mergeText(text, snap), "");

test("growing caption keeps the latest snapshot", () => {
  assert.equal(feed(["so the", "so the plan for", "so the plan for this week"]), "so the plan for this week");
});

test("case and punctuation revisions do not duplicate text", () => {
  assert.equal(
    feed(["so the plan for this week is", "So, the plan for this week is to ship."]),
    "So, the plan for this week is to ship."
  );
});

test("trimmed start is stitched onto earlier text", () => {
  assert.equal(
    feed([
      "So the plan for this week is to ship the recorder. Then we test transcripts",
      "for this week is to ship the recorder. Then we test transcripts and fix bugs.",
      "is to ship the recorder. Then we test transcripts and fix bugs. Any questions?"
    ]),
    "So the plan for this week is to ship the recorder. Then we test transcripts and fix bugs. Any questions?"
  );
});

test("unrelated text is appended", () => {
  assert.equal(mergeText("First sentence here.", "Completely different words"), "First sentence here. Completely different words");
});

test("identical and empty inputs", () => {
  assert.equal(mergeText("", "hello"), "hello");
  assert.equal(mergeText("hello", "hello"), "hello");
});
