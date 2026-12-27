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
// Click-to-activate: the extension is OFF by default (runs on no page). Clicking
// the toolbar icon toggles it ON, which registers the scripts for every page AND
// every frame, then reloads the active tab so the camera hook installs at
// document_start. Clicking again turns it off everywhere.
//
// Why all_urls + allFrames and not just the clicked origin: browser liveness
// checks frequently run inside a provider iframe on a DIFFERENT origin, so the
// getUserMedia hook has to be present in those cross-origin frames too.
// ---------------------------------------------------------------------------

const MAIN_FILES = [
  "src/hook.js",
  "vendor/three.min.js",
  "vendor/GLTFLoader.js",
  "src/renderer.js",
  "src/ui.js"
];
const BRIDGE_FILES = ["src/bridge.js"];

const MAIN_ID = "ctfface_main";
const BRIDGE_ID = "ctfface_bridge";

async function isEnabled() {
  try {
    const r = await chrome.scripting.getRegisteredContentScripts({ ids: [MAIN_ID] });
    return !!(r && r.length);
  } catch (e) {
    return false;
  }
}

async function setBadge(tabId, on) {
  try {
    await chrome.action.setBadgeText({ tabId, text: on ? "ON" : "" });
    if (on) await chrome.action.setBadgeBackgroundColor({ tabId, color: "#2e7d32" });
  } catch (e) {}
}

chrome.action.onClicked.addListener(async (tab) => {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [MAIN_ID, BRIDGE_ID]
    });
    const turningOn = !(existing && existing.length);

    if (!turningOn) {
      // Toggle OFF everywhere.
      await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
    } else {
      // Toggle ON: every page, every frame (see header comment).
      const matches = ["<all_urls>"];
      await chrome.scripting.registerContentScripts([
        {
          id: BRIDGE_ID,
          matches,
          js: BRIDGE_FILES,
          runAt: "document_start",
          allFrames: true,
          world: "ISOLATED",
          persistAcrossSessions: false
        },
        {
          id: MAIN_ID,
          matches,
          js: MAIN_FILES,
          runAt: "document_start",
          allFrames: true,
          world: "MAIN",
          persistAcrossSessions: false
        }
      ]);
    }

    if (tab && tab.id) {
      await setBadge(tab.id, turningOn);
      await chrome.tabs.reload(tab.id);
    }
  } catch (e) {
    console.error("[CTF Virtual Face] toggle failed:", e);
  }
});

// Keep the ON badge in sync as tabs navigate (per-tab badges reset on reload).
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.status) return;
  setBadge(tabId, await isEnabled());
});
