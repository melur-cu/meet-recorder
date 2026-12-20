// Saves files into the Downloads folder with chrome.downloads and waits for
// each to finish. Usable from the service worker and extension pages.

const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

function waitForDownload(downloadId) {
  return new Promise(resolve => {
    let timer = null;
    const done = result => {
      chrome.downloads.onChanged.removeListener(listener);
      clearTimeout(timer);
      resolve(result);
    };
    const listener = delta => {
      if (delta.id !== downloadId || !delta.state) return;
      if (delta.state.current === "complete") done({ ok: true });
      else if (delta.state.current === "interrupted") done({ ok: false, error: delta.error?.current || "Download interrupted" });
    };
    chrome.downloads.onChanged.addListener(listener);
    timer = setTimeout(() => done({ ok: false, error: "Timed out" }), DOWNLOAD_TIMEOUT_MS);
    // It may already have finished before the listener was added.
    chrome.downloads.search({ id: downloadId }).then(([item]) => {
      if (item?.state === "complete") done({ ok: true });
      else if (item?.state === "interrupted") done({ ok: false, error: item.error || "Download interrupted" });
    }).catch(() => {});
  });
}

// files: [{ url, filename, kind }] with filename relative to Downloads.
export async function downloadFiles(files) {
  const results = [];
  for (const file of files) {
    try {
      const downloadId = await chrome.downloads.download({
        url: file.url,
        filename: file.filename,
        conflictAction: "uniquify",
        saveAs: false
      });
      const outcome = await waitForDownload(downloadId);
      results.push({ kind: file.kind, filename: file.filename, downloadId, ...outcome });
    } catch (error) {
      results.push({ kind: file.kind, filename: file.filename, ok: false, error: error.message || String(error) });
    }
  }
  return results;
}
