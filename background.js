// Service worker: fetches remote GLB models (bypasses page CSP / CORS) and
// returns them to the content script as base64.

function abToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "fakecam:fetchModel") {
    const url = msg.url === "__BUNDLED__"
      ? chrome.runtime.getURL("models/homme-adulte.glb")
      : msg.url;
    fetch(url, { credentials: "omit" })
      .then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.arrayBuffer();
      })
      .then((buf) => sendResponse({ ok: true, b64: abToBase64(buf) }))
      .catch((e) => sendResponse({ ok: false, error: String(e && e.message || e) }));
    return true; // keep the message channel open for async response
  }
});
