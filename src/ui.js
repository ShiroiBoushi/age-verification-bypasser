// MAIN world.
// The auto-pilot core runs in EVERY frame (the liveness check often lives in a
// cross-origin provider iframe, so that frame must drive its own face). The
// visible control panel is built ONLY in the top frame, so sub-frames don't
// spawn duplicate panels.
(function () {
  const fc = window.__fakecam;
  if (!fc) return;
  const s = fc.state;
  const isTop = (window === window.top);
  const LS_KEY = "ctf_fakecam_model_url";

  // Set by the panel (top frame) so auto actions can be displayed.
  let autoLogCb = null;

  // --------------------------- auto-pilot core (no DOM) ---------------------------
  function detectInstruction(t) {
    // distance cues first (they don't contain gauche/droite/haut/bas)
    if (/rapproch|approch|plus pr[èe]s|\bcloser\b|come.{0,6}close|move.{0,6}close|get.{0,6}close/.test(t)) return "closer";
    if (/[ée]loign|recul|plus loin|\bfurther\b|move.{0,6}(back|away)|step.{0,6}back|back\s*up/.test(t)) return "away";
    // eyes / mouth
    if (/ferm[ée]?[sz]?.{0,8}(les )?yeux|close.{0,8}eyes|keep.{0,8}eyes.{0,8}closed/.test(t)) return "eyesclose";
    if (/cligne|clignez|clignement|blink|battez des paupi/.test(t)) return "blink";
    if (/sourire|souriez|smile/.test(t)) return "smile";
    if (/ouvre[zr]?.{0,8}(la )?bouche|bouche.{0,6}ouvert|open.{0,8}mouth|mouth.{0,6}open/.test(t)) return "mouth";
    // head direction
    if (/(?:tourn\w*|regard\w*|pench\w*|incline\w*).{0,16}(gauche)|(?:turn|look|head|rotate).{0,10}left|[àa]\s*gauche|\bleft\b|\bgauche\b/.test(t)) return "left";
    if (/(?:tourn\w*|regard\w*|pench\w*|incline\w*).{0,16}(droite)|(?:turn|look|head|rotate).{0,10}right|[àa]\s*droite|\bright\b|\bdroite\b/.test(t)) return "right";
    if (/(?:regard\w*|lever|levez|l[èe]ve).{0,16}(haut)|look.{0,8}up|vers le haut|\bup\b|\bhaut\b/.test(t)) return "up";
    if (/(?:regard\w*|baiss\w*).{0,16}(bas)|look.{0,8}down|vers le bas|\bdown\b|\bbas\b/.test(t)) return "down";
    // facing the camera / centre (must beat the generic "turn" below)
    if (/cam[ée]ra|camera|face|devant|centre|center|tout droit|straight|regardez.{0,12}(objectif|[ée]cran)/.test(t)) return "center";
    if (/tourn\w*|turn|rotate|pivot/.test(t)) return "turn"; // generic
    return null;
  }

  function tweenHead(ty, tp, dur) {
    const sy = s.yaw, sp = s.pitch, t0 = performance.now();
    dur = dur || 350;
    (function step() {
      const k = Math.min(1, (performance.now() - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // easeInOutQuad
      s.yaw = sy + (ty - sy) * e;
      s.pitch = sp + (tp - sp) * e;
      if (k < 1) requestAnimationFrame(step);
    })();
  }

  function tweenZoom(tz, dur) {
    const sz = s.zoom, t0 = performance.now();
    dur = dur || 650;
    (function step() {
      const k = Math.min(1, (performance.now() - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      s.zoom = sz + (tz - sz) * e;
      if (k < 1) requestAnimationFrame(step);
    })();
  }

  function doAction(a) {
    if (a !== "eyesclose" && a !== "blink") s.blink = 0; // release held eyes for non-eye cues
    switch (a) {
      case "blink": fc.pulseBlink(140); setTimeout(() => fc.pulseBlink(140), 250); break;
      case "eyesclose": s.blink = 1; break;
      case "mouth": s.mouth = 0.9; setTimeout(() => { s.mouth = 0; }, 750); break;
      case "smile": s.mouth = 0.22; setTimeout(() => { s.mouth = 0; }, 800); break;
      case "left": tweenHead(0.55, s.pitch); break;
      case "right": tweenHead(-0.55, s.pitch); break;
      case "up": tweenHead(s.yaw, 0.4); break;
      case "down": tweenHead(s.yaw, -0.4); break;
      case "center": tweenHead(0, 0); break;
      case "closer": tweenZoom(1.7); break;   // "rapprochez-vous" -> face bigger
      case "away": tweenZoom(0.62); break;     // "éloignez-vous" -> face smaller
      case "turn": tweenHead(s.yaw >= 0 ? -0.55 : 0.55, s.pitch); break;
    }
  }

  let lastAction = "", lastActionAt = 0;
  function scan() {
    let txt = "";
    try { txt = ((document.body && document.body.innerText) || "").toLowerCase(); } catch (e) { return; }
    const act = detectInstruction(txt);
    if (!act) return;
    const now = performance.now();
    if (act === lastAction && now - lastActionAt < 1400) return; // dedup repeats
    lastAction = act; lastActionAt = now;
    if (autoLogCb) autoLogCb("→ " + act);
    console.log("[CTF Virtual Face] auto action:", act);
    doAction(act);
  }

  let scanTimer = null;
  function startAuto() {
    if (scanTimer) return;
    lastAction = ""; lastActionAt = 0;
    scanTimer = setInterval(scan, 220);
    if (autoLogCb) autoLogCb("auto ON — lecture de l'écran…");
  }
  function stopAuto() {
    if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
    if (autoLogCb) autoLogCb("—");
  }

  // Auto-pilot ON by default, in every frame.
  startAuto();

  // Only the real top page draws the panel. Sub-frames run the auto-pilot above
  // but draw no panel (avoids duplicate panels).
  if (!isTop) return;

  // Dedupe guard: if this document already has a panel (double script injection),
  // don't build another.
  if (document.documentElement.getAttribute("data-ctf-face-panel")) return;
  document.documentElement.setAttribute("data-ctf-face-panel", "1");

  // ------------------------------- control panel --------------------------------
  function whenBody(fn) {
    // document_start: <body> is usually not ready yet. We arm BOTH a observer and
    // a DOMContentLoaded listener; whichever fires first wins, and the `done`
    // latch makes sure fn runs exactly once (otherwise both fire -> two panels).
    let done = false;
    function go() { if (done) return; done = true; fn(); }
    if (document.body) return go();
    const obs = new MutationObserver(() => { if (document.body) { obs.disconnect(); go(); } });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("DOMContentLoaded", go, { once: true });
  }

  whenBody(function () {
    const host = document.createElement("div");
    host.id = "ctf-fakecam-host";
    host.style.cssText = "position:fixed;top:12px;right:12px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });
    document.documentElement.appendChild(host);

    root.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; font-family: ui-monospace, Menlo, Consolas, monospace; }
        .panel { width: 268px; background: #15181d; color: #e6e9ee; border: 1px solid #333a44;
          border-radius: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.5); font-size: 12px; overflow: hidden; }
        .hdr { display:flex; align-items:center; gap:6px; padding:8px 10px; background:#1d222a; cursor:move; user-select:none; }
        .hdr b { font-size:12px; letter-spacing:.3px; flex:1; white-space:nowrap; }
        .dot { width:8px;height:8px;border-radius:50%;background:#e05050; }
        .dot.on { background:#4ade80; }
        .body { padding:10px; display:flex; flex-direction:column; gap:9px; max-height:78vh; overflow:auto; }
        .row { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
        .grid { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
        button { background:#2a313b; color:#e6e9ee; border:1px solid #3a434f; border-radius:6px;
          padding:6px 8px; cursor:pointer; font-size:12px; }
        button:hover { background:#333c48; }
        button.act { background:#2f4a6b; border-color:#3f6392; }
        button.on { background:#2f6b3f; border-color:#3f9255; }
        input[type=text]{ flex:1; min-width:0; background:#0f1217; color:#e6e9ee; border:1px solid #3a434f;
          border-radius:6px; padding:5px 7px; font-size:11px; }
        input[type=file]{ font-size:10px; width:100%; color:#aab; }
        input[type=range]{ flex:1; }
        label.chk { display:flex; align-items:center; gap:5px; cursor:pointer; }
        .lbl { color:#8b95a3; font-size:10px; text-transform:uppercase; letter-spacing:.5px; margin-top:2px; }
        .status { font-size:10px; color:#9fb3c8; line-height:1.35; min-height:14px; }
        .status.err { color:#ff8a8a; }
        .mini { width:34px; text-align:center; color:#9fb3c8; font-size:10px; }
        .kb { font-size:9.5px; color:#6b7686; line-height:1.4; border-top:1px solid #272e37; padding-top:6px; }
        .hide { display:none !important; }
        .iconbtn{ background:transparent;border:none;color:#9fb3c8;padding:2px 4px;font-size:13px; }
      </style>
      <div class="panel">
        <div class="hdr" id="hdr">
          <span class="dot on" id="dot"></span>
          <b>Age Verif Bypasser v1.0</b>
          <button class="iconbtn" id="min" title="Reduce">—</button>
        </div>
        <div class="body" id="body">
          <div class="status" id="status">No model loaded.</div>

          <div class="lbl">Model (.glb / .gltf)</div>
          <input type="file" id="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json">
          <div class="row">
            <input type="text" id="url" placeholder="https://.../avatar.glb">
            <button id="loadurl">Load</button>
          </div>
          <div class="row">
            <button id="flip" style="flex:1">Flip 180°</button>
            <button id="toggle" class="on" style="flex:1" title="Toggle fake camera">Fake cam: ON</button>
          </div>

          <div class="lbl">Actions</div>
          <div class="grid">
            <button class="act" id="blink">Blink (b)</button>
            <button id="eyes">Eyes closed</button>
            <button id="mouth">Mouth (m)</button>
          </div>
          <div class="row">
            <span class="mini">Mouth</span>
            <input type="range" id="mouthr" min="0" max="1" step="0.01" value="0">
          </div>

          <div class="lbl">Head</div>
          <div class="grid">
            <button id="up">▲ Up</button>
            <button class="act" id="left">◀ Left</button>
            <button id="right">Right ▶</button>
          </div>
          <div class="grid">
            <button id="down">▼ Down</button>
            <button id="center" style="grid-column:span 2">● Center (c)</button>
          </div>
          <div class="row"><span class="mini">Yaw</span><input type="range" id="yawr" min="-0.8" max="0.8" step="0.01" value="0"></div>
          <div class="row"><span class="mini">Pitch</span><input type="range" id="pitchr" min="-0.6" max="0.6" step="0.01" value="0"></div>
          <div class="row"><span class="mini">Roll</span><input type="range" id="rollr" min="-0.6" max="0.6" step="0.01" value="0"></div>

          <div class="lbl">Framing</div>
          <div class="row"><span class="mini">Zoom</span><input type="range" id="zoomr" min="0.5" max="2.5" step="0.01" value="1"></div>
          <div class="row"><span class="mini">V-pos</span><input type="range" id="offr" min="-1" max="1" step="0.01" value="0"></div>

          <div class="row" style="gap:12px">
            <label class="chk"><input type="checkbox" id="autoblink" checked> auto-blink</label>
            <label class="chk"><input type="checkbox" id="idle" checked> idle move</label>
            <label class="chk"><input type="checkbox" id="keys" checked> keys</label>
          </div>

          <div class="lbl">Auto-pilote</div>
          <div class="row" style="gap:12px">
            <label class="chk"><input type="checkbox" id="auto" checked> lire l'écran &amp; agir</label>
          </div>
          <div class="status" id="autolog">—</div>

          <div class="kb">Keys: <b>b</b> blink · <b>m</b> mouth · <b>←/→</b> turn · <b>↑/↓</b> nod · <b>c</b> center</div>
        </div>
      </div>`;

    const $ = (id) => root.getElementById(id);

    // ---- status ----
    const statusEl = $("status");
    function setStatus(txt, err) { statusEl.textContent = txt; statusEl.classList.toggle("err", !!err); }
    window.addEventListener("fakecam:status", (e) => {
      const d = e.detail || {};
      if (!d.ok) { setStatus("Load error: " + (d.error || "unknown"), true); return; }
      const warn = [];
      if (!d.eyes) warn.push("no eye-blink morph");
      if (!d.mouth) warn.push("no mouth morph");
      setStatus("Model ready · eyes:" + d.eyes + " mouth:" + d.mouth + " head:" + (d.head || "root-rotate") +
        (warn.length ? "  ⚠ " + warn.join(", ") : ""), false);
    });

    // ---- model loading ----
    $("file").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      fc._userLoaded = true;
      setStatus("Reading " + f.name + " …");
      const fr = new FileReader();
      fr.onload = () => fc.loadModelFromArrayBuffer(fr.result);
      fr.onerror = () => setStatus("File read error", true);
      fr.readAsArrayBuffer(f);
    });
    const urlInput = $("url");
    try { urlInput.value = localStorage.getItem(LS_KEY) || ""; } catch (e) {}
    $("loadurl").addEventListener("click", () => {
      const u = urlInput.value.trim();
      if (!u) return;
      fc._userLoaded = true;
      try { localStorage.setItem(LS_KEY, u); } catch (e) {}
      setStatus("Fetching model …");
      waitReady(() => fc.loadModelFromURL(u));
    });
    $("flip").addEventListener("click", () => { if (fc.flip) fc.flip(); });

    // auto-load saved URL (user's own choice overrides the bundled model)
    const saved = (() => { try { return localStorage.getItem(LS_KEY); } catch (e) { return null; } })();
    if (saved) { fc._userLoaded = true; setStatus("Fetching saved model …"); waitReady(() => fc.loadModelFromURL(saved)); }

    function waitReady(fn) {
      if (typeof fc.loadModelFromURL === "function") return fn();
      setTimeout(() => waitReady(fn), 50);
    }

    // ---- fake cam toggle ----
    const toggleBtn = $("toggle"), dot = $("dot");
    toggleBtn.addEventListener("click", () => {
      fc.enabled = !fc.enabled;
      toggleBtn.textContent = "Fake cam: " + (fc.enabled ? "ON" : "OFF");
      toggleBtn.classList.toggle("on", fc.enabled);
      dot.classList.toggle("on", fc.enabled);
    });

    // ---- actions ----
    $("blink").addEventListener("click", () => fc.pulseBlink(150));
    const eyesBtn = $("eyes");
    eyesBtn.addEventListener("click", () => { s.blink = s.blink < 0.5 ? 1 : 0; });

    const mouthBtn = $("mouth"), mouthR = $("mouthr");
    mouthBtn.addEventListener("click", () => { s.mouth = s.mouth > 0.05 ? 0 : 0.9; });
    mouthR.addEventListener("input", () => { s.mouth = parseFloat(mouthR.value); });

    // ---- head ----
    const yawR = $("yawr"), pitchR = $("pitchr"), rollR = $("rollr");
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    $("left").addEventListener("click", () => { s.yaw = clamp(0.5, -0.8, 0.8); });
    $("right").addEventListener("click", () => { s.yaw = clamp(-0.5, -0.8, 0.8); });
    $("up").addEventListener("click", () => { s.pitch = clamp(0.35, -0.6, 0.6); });
    $("down").addEventListener("click", () => { s.pitch = clamp(-0.35, -0.6, 0.6); });
    $("center").addEventListener("click", () => { s.yaw = s.pitch = s.roll = 0; });
    yawR.addEventListener("input", () => { s.yaw = parseFloat(yawR.value); });
    pitchR.addEventListener("input", () => { s.pitch = parseFloat(pitchR.value); });
    rollR.addEventListener("input", () => { s.roll = parseFloat(rollR.value); });

    // ---- framing (remembered across reloads, per site) ----
    const zoomR = $("zoomr"), offR = $("offr");
    try {
      const z = parseFloat(localStorage.getItem("ctf_fakecam_zoom"));
      const o = parseFloat(localStorage.getItem("ctf_fakecam_offy"));
      if (!isNaN(z)) { s.zoom = z; zoomR.value = z; } else { zoomR.value = s.zoom; }
      if (!isNaN(o)) { s.offsetY = o; offR.value = o; } else { offR.value = s.offsetY; }
    } catch (e) {}
    zoomR.addEventListener("input", (e) => {
      s.zoom = parseFloat(e.target.value);
      try { localStorage.setItem("ctf_fakecam_zoom", String(s.zoom)); } catch (_) {}
    });
    offR.addEventListener("input", (e) => {
      s.offsetY = parseFloat(e.target.value);
      try { localStorage.setItem("ctf_fakecam_offy", String(s.offsetY)); } catch (_) {}
    });

    // ---- checkboxes ----
    $("autoblink").addEventListener("change", (e) => { s.autoBlink = e.target.checked; });
    $("idle").addEventListener("change", (e) => { s.idle = e.target.checked; });
    let keysOn = true;
    $("keys").addEventListener("change", (e) => { keysOn = e.target.checked; });

    // ---- auto-pilot UI (wired to the shared core already running) ----
    const autoChk = $("auto"), autoLog = $("autolog");
    autoLogCb = (t) => { autoLog.textContent = t; };
    autoChk.checked = !!scanTimer;
    autoLog.textContent = scanTimer ? "auto ON — lecture de l'écran…" : "—";
    autoChk.addEventListener("change", (e) => { if (e.target.checked) startAuto(); else stopAuto(); });

    // ---- keep sliders/buttons reflecting state (incl. auto-pilot tweens) ----
    const syncEls = [[yawR, "yaw"], [pitchR, "pitch"], [rollR, "roll"], [zoomR, "zoom"], [offR, "offsetY"], [mouthR, "mouth"]];
    setInterval(() => {
      for (const [el, key] of syncEls) if (root.activeElement !== el) el.value = s[key];
      mouthBtn.classList.toggle("on", s.mouth > 0.05);
      eyesBtn.classList.toggle("on", s.blink > 0.5);
    }, 140);

    // ---- collapse ----
    const body = $("body");
    $("min").addEventListener("click", () => body.classList.toggle("hide"));

    // ---- drag ----
    (function drag() {
      const hdr = $("hdr");
      let ox = 0, oy = 0, dragging = false;
      hdr.addEventListener("mousedown", (e) => {
        if (e.target.id === "min") return;
        dragging = true;
        const r = host.getBoundingClientRect();
        ox = e.clientX - r.left; oy = e.clientY - r.top;
        e.preventDefault();
      });
      window.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        host.style.left = (e.clientX - ox) + "px";
        host.style.top = (e.clientY - oy) + "px";
        host.style.right = "auto";
      });
      window.addEventListener("mouseup", () => { dragging = false; });
    })();

    // ---- keyboard shortcuts ----
    window.addEventListener("keydown", (e) => {
      if (!keysOn) return;
      const t = e.target;
      const tag = t && t.tagName;
      if (t && (t.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")) return;
      let handled = true;
      switch (e.key) {
        case "b": case "B": fc.pulseBlink(150); break;
        case "m": case "M": s.mouth = s.mouth > 0.05 ? 0 : 0.9; break;
        case "ArrowLeft": s.yaw = clamp(0.5, -0.8, 0.8); break;
        case "ArrowRight": s.yaw = clamp(-0.5, -0.8, 0.8); break;
        case "ArrowUp": s.pitch = clamp(0.35, -0.6, 0.6); break;
        case "ArrowDown": s.pitch = clamp(-0.35, -0.6, 0.6); break;
        case "c": case "C": s.yaw = s.pitch = s.roll = 0; break;
        default: handled = false;
      }
      if (handled) { e.preventDefault(); e.stopPropagation(); }
    }, true);

    console.log("[CTF Virtual Face] UI ready.");
  });
})();
