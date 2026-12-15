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
