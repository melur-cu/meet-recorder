// Supported meeting platforms: where recording is allowed and how to read
// each platform's live captions.
//
// Loaded as a classic content script (before content/captions.js) and also
// imported for its side effect by extension pages and tests, so it exposes a
// global instead of using ES module exports.
//
// Caption markup is undocumented and changes from time to time. If
// transcripts stop appearing on a platform, update its selector lists here.
(() => {
  const PLATFORMS = [
    {
      id: "meet",
      name: "Google Meet",
      hosts: ["meet.google.com"],
      captionsHowTo: "Turn on captions in Meet (press C).",
      captions: {
        region: [
          'div[role="region"][aria-label*="aption" i]', // "Captions" (English UI)
          ".a4cQT"                                     // older layout
        ],
        block: [".nMcdL", ".TBMuR"],
        speaker: [".NWpY1d", ".KcIKyf", ".zs7s8d"],
        text: [".ygicle", ".bh44bd", ".iTTPOb"],
        enableButton: 'button[aria-label*="turn on captions" i]'
      }
    },
    {
      id: "teams",
      name: "Microsoft Teams",
      hosts: ["teams.microsoft.com", "teams.cloud.microsoft", "teams.live.com"],
      captionsHowTo: "Turn on live captions in Teams: More (…) → Language and speech → Show live captions.",
      captions: {
        region: [
          '[data-tid="closed-caption-v2-window-wrapper"]',
          '[data-tid="closed-captions-renderer"]',
          '[data-tid="closed-caption-renderer-wrapper"]'
        ],
        block: ['[data-tid="closed-caption-message"]', ".fui-ChatMessageCompact"],
        speaker: ['[data-tid="author"]'],
        text: ['[data-tid="closed-caption-text"]'],
        enableButton: null // Captions sit in a menu in Teams; the user turns them on.
      }
    }
  ];

  function platformForUrl(url) {
    let host;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:") return null;
      host = parsed.hostname;
    } catch {
      return null;
    }
    return PLATFORMS.find(p => p.hosts.some(h => host === h || host.endsWith(`.${h}`))) || null;
  }

  function platformById(id) {
    return PLATFORMS.find(p => p.id === id) || null;
  }

  globalThis.MeetRecorderPlatforms = { PLATFORMS, platformForUrl, platformById };
})();
