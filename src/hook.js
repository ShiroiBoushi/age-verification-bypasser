// MAIN world, document_start. Installs the getUserMedia override BEFORE the
// page can grab the real camera, and exposes window.__fakecam for the renderer.
(function () {
  if (window.__fakecam) return;

  const DEFAULT_W = 1280;
  const DEFAULT_H = 720;

  // The canvas the fake video is captured from. Three.js (renderer.js) attaches
  // its WebGL context to THIS element, so we must NOT grab a 2D context here.
  const canvas = document.createElement("canvas");
  canvas.width = DEFAULT_W;
  canvas.height = DEFAULT_H;

  const fc = {
    canvas: canvas,
    width: DEFAULT_W,
    height: DEFAULT_H,
    enabled: true, // when false -> real camera passes through
    ready: false, // set true once renderer has a model drawn
    fps: 30,
    // Disguise as a real physical webcam so anti-virtual-camera filters accept it.
    camLabel: "Integrated Camera",
    camDeviceId: "e8f2a1c0b7d4439a8c21d0e5f6a7b8c9", // realistic-looking hex id
    camGroupId: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
    hideVirtualCams: true, // drop OBS/Logi/etc. from the device list
    // Live control state, read every frame by the renderer:
    state: {
      blink: 0, // 0..1 eyelids closed
      mouth: 0, // 0..1 jaw open
      yaw: 0, // head turn L/R (radians)
      pitch: 0, // head up/down (radians)
      roll: 0, // head tilt (radians)
      autoBlink: true,
      idle: true,
      zoom: 1.0, // camera distance multiplier
      offsetY: 0.1 // vertical framing offset (~55% slider, tuned for bundled homme-adulte model)
    },
    _listeners: [],
    onResize: function (fn) { this._listeners.push(fn); },
    setSize: function (w, h) {
      if (!w || !h) return;
      w = w | 0; h = h | 0;
      if (w === this.width && h === this.height) return;
      this.width = w; this.height = h;
      this._listeners.forEach((fn) => { try { fn(w, h); } catch (e) {} });
    },
    // Fire a quick natural blink (used by auto-blink and the Blink button).
    pulseBlink: function (ms) {
      ms = ms || 130;
      const s = this.state;
      const t0 = performance.now();
      const dur = ms;
      const anim = () => {
        const t = (performance.now() - t0) / dur;
        if (t >= 1) { s.blink = 0; return; }
        // close then open
        s.blink = t < 0.5 ? t * 2 : (1 - t) * 2;
        requestAnimationFrame(anim);
      };
      requestAnimationFrame(anim);
    }
  };
  window.__fakecam = fc;

  // ---- silent audio (only if a site asks for audio alongside video) ----
  let silentDest = null;
  function silentAudioTrack() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ac = new AC();
      if (ac.state === "suspended") ac.resume().catch(() => {});
      const dst = ac.createMediaStreamDestination();
      const osc = ac.createOscillator();
      const g = ac.createGain();
      g.gain.value = 0.0; // silent
      osc.connect(g).connect(dst);
      osc.start();
      silentDest = dst;
      return dst.stream.getAudioTracks()[0];
    } catch (e) {
      return null;
    }
  }

  function parseDim(v, fallback) {
    if (v == null) return fallback;
    if (typeof v === "number") return v;
    return v.ideal || v.exact || v.min || v.max || fallback;
  }

  // Make a canvas-capture track look like a real camera track.
  function disguiseTrack(vt) {
    const w = canvas.width, h = canvas.height;
    try { Object.defineProperty(vt, "label", { value: fc.camLabel, configurable: true }); } catch (e) {}
    const settings = {
      deviceId: fc.camDeviceId,
      groupId: fc.camGroupId,
      width: w,
      height: h,
      frameRate: fc.fps,
      aspectRatio: Math.round((w / h) * 1000) / 1000,
      facingMode: "user",
      resizeMode: "none"
    };
    const caps = {
      deviceId: fc.camDeviceId,
      groupId: fc.camGroupId,
      width: { min: 1, max: Math.max(w, 1920) },
      height: { min: 1, max: Math.max(h, 1080) },
      frameRate: { min: 1, max: 60 },
      aspectRatio: { min: 0.0005, max: 2000 },
      facingMode: ["user"],
      resizeMode: ["none", "crop-and-scale"]
    };
    try { vt.getSettings = function () { return Object.assign({}, settings); }; } catch (e) {}
    try { vt.getCapabilities = function () { return Object.assign({}, caps); }; } catch (e) {}
    // applyConstraints is a no-op that resolves (real tracks accept it).
    try { vt.applyConstraints = function () { return Promise.resolve(); }; } catch (e) {}
  }

  function buildStream(constraints) {
    const stream = new MediaStream();
    const c = constraints || {};
    if (c.video) {
      let w = DEFAULT_W, h = DEFAULT_H;
      if (typeof c.video === "object") {
        w = parseDim(c.video.width, DEFAULT_W);
        h = parseDim(c.video.height, DEFAULT_H);
      }
      fc.setSize(w, h);
      const cs = canvas.captureStream(fc.fps);
      const vt = cs.getVideoTracks()[0];
      if (vt) {
        disguiseTrack(vt);
        stream.addTrack(vt);
      }
    }
    if (c.audio) {
      const at = silentAudioTrack();
      if (at) stream.addTrack(at);
    }
    return stream;
  }

  // ---- install overrides ----
  const md = navigator.mediaDevices;

  function fakeGetUserMedia(constraints) {
    try {
      if (fc.enabled && constraints && constraints.video) {
        return Promise.resolve(buildStream(constraints));
      }
    } catch (e) {
      return Promise.reject(e);
    }
    // not spoofing -> real device
    if (md && origGUM) return origGUM.call(md, constraints);
    return Promise.reject(new DOMException("Requested device not found", "NotFoundError"));
  }

  let origGUM = null;
  if (md && md.getUserMedia) {
    origGUM = md.getUserMedia.bind(md);
    try {
      md.getUserMedia = function (constraints) { return fakeGetUserMedia(constraints); };
    } catch (e) {}

    // Advertise a virtual camera in the device list.
    const origEnum = md.enumerateDevices ? md.enumerateDevices.bind(md) : null;
    try {
      const VIRTUAL_RE = /obs|virtual|capture|manycam|snap\s*cam|snapcamera|droidcam|xsplit|streamlabs|epoccam|ndi|v4l2loopback/i;
      md.enumerateDevices = async function () {
        let list = [];
        if (origEnum) { try { list = await origEnum(); } catch (e) { list = []; } }
        if (fc.enabled) {
          // hide obvious virtual cameras so ours is the only "real" videoinput
          if (fc.hideVirtualCams) {
            list = list.filter((d) => !(d && d.kind === "videoinput" && VIRTUAL_RE.test(d.label || "")));
          } else {
            list = list.slice();
          }
          // our camera, disguised as a built-in webcam, listed first
          list.unshift({
            deviceId: fc.camDeviceId,
            kind: "videoinput",
            label: fc.camLabel,
            groupId: fc.camGroupId,
            toJSON() { return this; }
          });
        }
        return list;
      };
    } catch (e) {}
  }

  // Legacy navigator.getUserMedia
  const legacyName = "getUserMedia";
  const legacyOrig = navigator[legacyName] ||
    navigator.webkitGetUserMedia || navigator.mozGetUserMedia;
  const legacyFake = function (constraints, onSuccess, onError) {
    fakeGetUserMedia(constraints).then(onSuccess, onError);
  };
  try { navigator.getUserMedia = legacyFake; } catch (e) {}
  try { navigator.webkitGetUserMedia = legacyFake; } catch (e) {}
  try { navigator.mozGetUserMedia = legacyFake; } catch (e) {}

  console.log("[CTF Virtual Face] getUserMedia hook installed.");
})();
