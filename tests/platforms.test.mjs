import { test } from "node:test";
import assert from "node:assert/strict";
import "../lib/platforms.js";
import { transcriptToText, platformName } from "../lib/transcript-export.js";

const { platformForUrl, platformById, PLATFORMS } = globalThis.MeetRecorderPlatforms;

test("recognises Google Meet and Microsoft Teams meeting URLs", () => {
  assert.equal(platformForUrl("https://meet.google.com/abc-defg-hij")?.id, "meet");
  assert.equal(platformForUrl("https://teams.microsoft.com/v2/")?.id, "teams");
  assert.equal(platformForUrl("https://teams.cloud.microsoft/")?.id, "teams");
  assert.equal(platformForUrl("https://teams.live.com/v2/?meetingjoin=true")?.id, "teams");
});

test("rejects other sites, look-alike hosts and non-https URLs", () => {
  for (const url of [
    "https://www.google.com/",
    "https://zoom.us/j/123",
    "https://meet.google.com.evil.example/",
    "https://notteams.microsoft.com.example/",
    "http://meet.google.com/abc",
    "chrome://extensions",
    "not a url"
  ]) {
    assert.equal(platformForUrl(url), null, url);
  }
});

test("every platform has caption selectors and a how-to message", () => {
  for (const p of PLATFORMS) {
    assert.ok(p.name && p.captionsHowTo, p.id);
    for (const key of ["region", "block", "speaker", "text"]) {
      assert.ok(p.captions[key].length > 0, `${p.id}.${key}`);
      // Every selector must be valid CSS syntax for querySelector; a quick
      // sanity check is that brackets and quotes are balanced.
      for (const sel of p.captions[key]) {
        assert.equal((sel.match(/\[/g) || []).length, (sel.match(/\]/g) || []).length, sel);
        assert.equal((sel.match(/"/g) || []).length % 2, 0, sel);
      }
    }
  }
  assert.equal(platformById("teams").name, "Microsoft Teams");
  assert.equal(platformById("nope"), null);
});

test("transcripts name the platform they came from", () => {
  assert.equal(platformName({ platform: "teams" }), "Microsoft Teams");
  assert.equal(platformName({}), "Google Meet"); // recordings from before Teams support
  const text = transcriptToText({ platform: "teams", startedAt: Date.now() }, [
    { speaker: "Ravi", text: "Can everyone see my screen?", offsetMs: 2000 }
  ]);
  assert.match(text, /^Microsoft Teams recording\r\n/);
  assert.match(text, /Source: Microsoft Teams live captions/);
});

// Minimal stand-in for a DOM element: just attributes.
const fakeEl = attrs => ({
  hasAttribute: name => name in attrs,
  getAttribute: name => (name in attrs ? attrs[name] : null)
});

test("reads Google Meet mute state from the mic button", () => {
  const { micMutedFromElement } = globalThis.MeetRecorderPlatforms;
  const meet = platformById("meet");
  assert.equal(micMutedFromElement(meet, fakeEl({ "data-is-muted": "true", "aria-label": "Turn on microphone (ctrl + d)" })), true);
  assert.equal(micMutedFromElement(meet, fakeEl({ "data-is-muted": "false", "aria-label": "Turn off microphone (ctrl + d)" })), false);
  // Without data-is-muted, fall back to the label.
  assert.equal(micMutedFromElement(meet, fakeEl({ "aria-label": "Turn on microphone" })), true);
  assert.equal(micMutedFromElement(meet, fakeEl({ "aria-label": "Turn off microphone" })), false);
  // Unrelated buttons can't tell.
  assert.equal(micMutedFromElement(meet, fakeEl({ "aria-label": "Microphone settings" })), null);
});

test("reads Microsoft Teams mute state from the mic button", () => {
  const { micMutedFromElement } = globalThis.MeetRecorderPlatforms;
  const teams = platformById("teams");
  assert.equal(micMutedFromElement(teams, fakeEl({ "aria-label": "Unmute mic (Ctrl+Shift+M)" })), true);
  assert.equal(micMutedFromElement(teams, fakeEl({ "aria-label": "Mute mic (Ctrl+Shift+M)" })), false);
  assert.equal(micMutedFromElement(teams, fakeEl({ "data-state": "mic-off", "aria-label": "Mic" })), true);
  assert.equal(micMutedFromElement(teams, fakeEl({ "aria-label": "Dynamic view" })), null);
  assert.equal(micMutedFromElement(teams, null), null);
});
