// ISOLATED world. Relays model-fetch requests from the page (MAIN world)
// to the background service worker, then hands the bytes back via a DOM event.
(function () {
  window.addEventListener("fakecam:fetchModel", function (e) {
    const detail = e.detail || {};
    const reqId = detail.reqId;
    const url = detail.url;
    try {
      chrome.runtime.sendMessage({ type: "fakecam:fetchModel", url: url }, function (resp) {
        const err = chrome.runtime.lastError;
        window.dispatchEvent(
          new CustomEvent("fakecam:modelData", {
            detail: err
              ? { reqId: reqId, ok: false, error: err.message }
              : { reqId: reqId, ok: !!(resp && resp.ok), b64: resp && resp.b64, error: resp && resp.error }
          })
        );
      });
    } catch (ex) {
      window.dispatchEvent(
        new CustomEvent("fakecam:modelData", {
          detail: { reqId: reqId, ok: false, error: String(ex) }
        })
      );
    }
  });
})();
