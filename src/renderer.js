// MAIN world. Renders an animated 3D face into __fakecam.canvas using Three.js.
(function () {
  function start() {
    const THREE = window.THREE;
    const fc = window.__fakecam;
    if (!THREE || !fc) { setTimeout(start, 30); return; }
    if (fc._rendererStarted) return;
    fc._rendererStarted = true;

    const FOV = 28;
    const canvas = fc.canvas;

    const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(fc.width, fc.height, false);
    if ("outputEncoding" in renderer) renderer.outputEncoding = THREE.sRGBEncoding;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb9bfc6);

    const camera = new THREE.PerspectiveCamera(FOV, fc.width / fc.height, 0.01, 100);
    camera.position.set(0, 1.5, 1.2);

    // Lighting tuned for a front-lit "webcam" look.
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.05));
    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(0.5, 1.2, 2.0);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.45);
    fill.position.set(-1.5, 0.5, 1.0);
    scene.add(fill);

    const modelRoot = new THREE.Group();
    scene.add(modelRoot);

    let currentModel = null;
    let eyeMorphs = [];   // [{mesh, index}]
    let mouthMorphs = []; // [{mesh, index, weight}]
    let headBone = null;
    let headBaseRot = null;
    let anchor = null;    // {target: Vector3, span: number}

    const EYE_RE = /(eyeblink|eyesclosed|eye_?close|blink|fcl_eye_close)/i;
    const MOUTH_PRIMARY_RE = /(jawopen|mouthopen|mouth_?open|fcl_mth_a|a25_jaw_open)/i;
    const MOUTH_SECONDARY_RE = /(viseme_?aa|^aa$|viseme_?o|mouthfunnel)/i;
    const HEAD_RE = /^(head|mixamorig:?head|.*_head|bip.*head|j_bip_c_head)$/i;

    function fits(re, name) { return re.test(name); }

    function setupModel(root) {
      eyeMorphs = []; mouthMorphs = []; headBone = null; headBaseRot = null; anchor = null;

      root.traverse((obj) => {
        // Morph targets
        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
          const dict = obj.morphTargetDictionary;
          for (const name in dict) {
            const idx = dict[name];
            if (fits(EYE_RE, name)) eyeMorphs.push({ mesh: obj, index: idx });
            else if (fits(MOUTH_PRIMARY_RE, name)) mouthMorphs.push({ mesh: obj, index: idx, weight: 1.0 });
            else if (fits(MOUTH_SECONDARY_RE, name)) mouthMorphs.push({ mesh: obj, index: idx, weight: 0.6 });
          }
        }
        // Head bone (prefer exact-ish "head")
        if (obj.isBone || obj.type === "Bone") {
          if (!headBone && fits(HEAD_RE, obj.name) && !/wear|band|phone|set/i.test(obj.name)) {
            headBone = obj;
          }
        }
      });

      // Fallback head bone: any bone whose name contains "head"
      if (!headBone) {
        root.traverse((obj) => {
          if (!headBone && (obj.isBone || obj.type === "Bone") && /head/i.test(obj.name) && !/wear|band|phone|set/i.test(obj.name)) {
            headBone = obj;
          }
        });
      }
      if (headBone) headBaseRot = headBone.rotation.clone();

      // Framing anchor — robust for head-only models AND full-body avatars
      modelRoot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3(); box.getSize(size);
      const center = new THREE.Vector3(); box.getCenter(center);
      const maxHoriz = Math.max(size.x, size.z, 1e-6);
      const headOnly = (size.y / maxHoriz) < 1.6; // a head/bust is ~cubic; a body is tall

      let target, span;
      if (headBone) {
        // rigged / full-body: aim at the head bone
        span = Math.max(0.08, size.y * 0.30);
        target = new THREE.Vector3();
        headBone.getWorldPosition(target);
        target.y += span * 0.12;
      } else if (headOnly) {
        // the whole model is basically a head -> frame all of it, centered
        span = Math.max(0.08, size.y * 1.08);
        target = new THREE.Vector3(center.x, center.y + size.y * 0.05, center.z);
      } else {
        // full body with no named head bone -> head sits near the top
        span = Math.max(0.08, size.y * 0.30);
        target = new THREE.Vector3(center.x, box.max.y - size.y * 0.10, center.z);
      }
      anchor = { target: target, span: span };

      fc.ready = true;
      console.log("[CTF Virtual Face] model ready | eyeMorphs:", eyeMorphs.length,
        "| mouthMorphs:", mouthMorphs.length, "| headBone:", headBone ? headBone.name : "(none, rotating root)");
      window.dispatchEvent(new CustomEvent("fakecam:status", {
        detail: {
          ok: true,
          eyes: eyeMorphs.length, mouth: mouthMorphs.length,
          head: headBone ? headBone.name : null
        }
      }));
    }

    function clearModel() {
      if (currentModel) {
        modelRoot.remove(currentModel);
        currentModel.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach((m) => { for (const k in m) { if (m[k] && m[k].isTexture) m[k].dispose(); } m.dispose(); });
          }
        });
      }
      currentModel = null;
    }

    const loader = new THREE.GLTFLoader();

    function onGltf(gltf) {
      clearModel();
      currentModel = gltf.scene || (gltf.scenes && gltf.scenes[0]);
      modelRoot.add(currentModel);
      setupModel(currentModel);
    }
    function onErr(err) {
      console.error("[CTF Virtual Face] model load error:", err);
      window.dispatchEvent(new CustomEvent("fakecam:status", { detail: { ok: false, error: String(err && err.message || err) } }));
    }

    fc.loadModelFromArrayBuffer = function (buf) {
      try { loader.parse(buf, "", onGltf, onErr); } catch (e) { onErr(e); }
    };

    fc.loadModelFromURL = function (url) {
      const reqId = "r" + Date.now() + Math.random();
      function handler(e) {
        const d = e.detail || {};
        if (d.reqId !== reqId) return;
        window.removeEventListener("fakecam:modelData", handler);
        if (!d.ok) { onErr(d.error || "fetch failed"); return; }
        try {
          const bin = atob(d.b64);
          const len = bin.length;
          const bytes = new Uint8Array(len);
          for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
          fc.loadModelFromArrayBuffer(bytes.buffer);
        } catch (e) { onErr(e); }
      }
      window.addEventListener("fakecam:modelData", handler);
      window.dispatchEvent(new CustomEvent("fakecam:fetchModel", { detail: { url: url, reqId: reqId } }));
    };

    fc.flip = function () { modelRoot.rotation.y += Math.PI; };

    // ---- resize ----
    fc.onResize((w, h) => { renderer.setSize(w, h, false); });

    // ---- animation ----
    let autoBlinkTimer = 0;
    let nextBlinkIn = 2.5;
    const clock = new THREE.Clock();

    function updateCamera() {
      if (!anchor) return;
      const s = fc.state;
      const vh = anchor.span / Math.max(0.2, s.zoom);
      const dist = (vh / 2) / Math.tan((FOV * Math.PI / 180) / 2);
      const ty = anchor.target.y + s.offsetY * anchor.span * 0.5;
      camera.position.set(anchor.target.x, ty, anchor.target.z + dist);
      camera.lookAt(anchor.target.x, ty, anchor.target.z);
      camera.aspect = fc.width / fc.height;
      camera.updateProjectionMatrix();
    }

    function animate() {
      requestAnimationFrame(animate);
      const s = fc.state;
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime;

      // auto-blink
      if (s.autoBlink) {
        autoBlinkTimer += dt;
        if (autoBlinkTimer >= nextBlinkIn) {
          autoBlinkTimer = 0;
          nextBlinkIn = 2.5 + Math.random() * 3.5;
          fc.pulseBlink(130);
        }
      }

      // idle micro-motion
      let idleYaw = 0, idlePitch = 0;
      if (s.idle) {
        idleYaw = Math.sin(t * 0.5) * 0.03 + Math.sin(t * 1.3) * 0.008;
        idlePitch = Math.sin(t * 0.37) * 0.02;
      }

      // apply morphs
      const blink = Math.max(0, Math.min(1, s.blink));
      for (let i = 0; i < eyeMorphs.length; i++) eyeMorphs[i].mesh.morphTargetInfluences[eyeMorphs[i].index] = blink;
      const mouth = Math.max(0, Math.min(1, s.mouth));
      for (let i = 0; i < mouthMorphs.length; i++) mouthMorphs[i].mesh.morphTargetInfluences[mouthMorphs[i].index] = mouth * mouthMorphs[i].weight;

      // apply head rotation
      if (headBone && headBaseRot) {
        headBone.rotation.set(
          headBaseRot.x + s.pitch + idlePitch,
          headBaseRot.y + s.yaw + idleYaw,
          headBaseRot.z + s.roll
        );
      } else {
        modelRoot.rotation.x = s.pitch + idlePitch;
        // keep any 180 flip (multiples of PI) and add yaw
        const flipBase = Math.round(modelRoot.rotation.y / Math.PI) * Math.PI;
        modelRoot.rotation.y = flipBase + s.yaw + idleYaw;
        modelRoot.rotation.z = s.roll;
      }

      updateCamera();
      renderer.render(scene, camera);
    }
    animate();

    console.log("[CTF Virtual Face] renderer started.");

    // Auto-load a saved model URL if one exists (set by the UI panel).
    try {
      if (fc._pendingModelURL) { fc.loadModelFromURL(fc._pendingModelURL); fc._pendingModelURL = null; }
    } catch (e) {}

    // Auto-load the bundled default model unless the user/UI queued another.
    setTimeout(function () {
      try { if (!currentModel && !fc._userLoaded) fc.loadModelFromURL("__BUNDLED__"); } catch (e) {}
    }, 250);
  }
  start();
})();
