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

// ---------------------------------------------------------------------------
// Click-to-activate: the extension no longer runs on every page. Clicking the
// toolbar icon toggles it ON for the current site (origin), then reloads the
// tab so the camera hook installs at document_start. Clicking again turns it off.
// ---------------------------------------------------------------------------

const MAIN_FILES = [
  "src/hook.js",
  "vendor/three.min.js",
  "vendor/GLTFLoader.js",
  "src/renderer.js",
  "src/ui.js"
];
const BRIDGE_FILES = ["src/bridge.js"];

function idsFor(origin) {
  const key = origin.replace(/[^A-Za-z0-9]/g, "_");
  return { main: "ctfface_main_" + key, bridge: "ctfface_bridge_" + key };
}

async function setBadge(tabId, on) {
  try {
    await chrome.action.setBadgeText({ tabId, text: on ? "ON" : "" });
    if (on) await chrome.action.setBadgeBackgroundColor({ tabId, color: "#2e7d32" });
  } catch (e) {}
}

chrome.action.onClicked.addListener(async (tab) => {
  try {
    if (!tab || !tab.id || !tab.url) return;
    let url;
    try { url = new URL(tab.url); } catch (e) { return; }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      // Can't inject into chrome://, edge://, extension pages, etc.
      await setBadge(tab.id, false);
      return;
    }
    const origin = url.origin;
    const ids = idsFor(origin);

    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [ids.main, ids.bridge]
    });

    if (existing && existing.length) {
      // Toggle OFF for this origin.
      await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
      await setBadge(tab.id, false);
    } else {
      // Toggle ON for this origin.
      const matches = [origin + "/*"];
      await chrome.scripting.registerContentScripts([
        {
          id: ids.bridge,
          matches,
          js: BRIDGE_FILES,
          runAt: "document_start",
          allFrames: true,
          world: "ISOLATED",
          persistAcrossSessions: false
        },
        {
          id: ids.main,
          matches,
          js: MAIN_FILES,
          runAt: "document_start",
          allFrames: true,
          world: "MAIN",
          persistAcrossSessions: false
        }
      ]);
      await setBadge(tab.id, true);
    }

    await chrome.tabs.reload(tab.id);
  } catch (e) {
    console.error("[CTF Virtual Face] toggle failed:", e);
  }
});

// Keep the ON badge in sync as tabs navigate (per-tab badges reset on reload).
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (!info.status || !tab || !tab.url) return;
  let url;
  try { url = new URL(tab.url); } catch (e) { return; }
  if (url.protocol !== "http:" && url.protocol !== "https:") { setBadge(tabId, false); return; }
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [idsFor(url.origin).main] });
    setBadge(tabId, !!(existing && existing.length));
  } catch (e) {}
});
