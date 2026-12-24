(function (Level) {
  'use strict';

  // The live mirror: camera, on-device body tracking, and the garment overlay.
  //
  // Video frames are drawn to a canvas and never leave the page. Body tracking
  // uses MediaPipe Pose Landmarker, which is downloaded once and then runs
  // locally in the browser. Tops are drawn as 3D meshes (js/wear3d.js) that
  // follow the body's depth as well as its outline, so they turn with you;
  // if 3D can't start, the flat drawing in js/garments.js is used instead.

  const { POSES, posePx, drawTop, drawEyewear, drawHat, drawMannequin, fitCanvas } = Level.garments;

  const MP_VERSION = '0.10.14';
  const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
  // Three model sizes: "lite" is fastest, "full" is the balanced default,
  // "heavy" is the most accurate and wants a strong GPU.
  const modelUrl = (kind) =>
    `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${kind}/float16/1/pose_landmarker_${kind}.task`;

  // MediaPipe pose landmark indices. Left and right are the person's own.
  const LM = {
    nose: 0, eyeL: 2, eyeR: 5, earL: 7, earR: 8,
    ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16,
    lpinky: 17, rpinky: 18, lindex: 19, rindex: 20,
    lh: 23, rh: 24,
  };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let visionPromise = null;
  async function createTracker(kind = 'full') {
    visionPromise ??= import(`${MP_BASE}/vision_bundle.mjs`).then(async (vision) => ({
      vision,
      fileset: await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`),
    }));
    const { vision, fileset } = await visionPromise;
    const make = (delegate) =>
      vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl(kind), delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        // A person mask, used to keep the garment inside your outline.
        outputSegmentationMasks: true,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    try {
      return await make('GPU');
    } catch {
      return make('CPU');
    }
  }

  /**
   * One Euro filter: smooths jitter when still, follows quickly when moving.
   * (Casiez, Roussel & Vogel, CHI 2012.)
   */
  class OneEuro {
    constructor(minCutoff, beta, dCutoff = 1) {
      this.minCutoff = minCutoff;
      this.beta = beta;
      this.dCutoff = dCutoff;
      this.x = null;
      this.dx = 0;
      this.t = 0;
    }

    static alpha(cutoff, dt) {
      const tau = 1 / (2 * Math.PI * cutoff);
      return 1 / (1 + tau / dt);
    }

    /** Filtered value, optionally projected `lead` seconds ahead to hide latency. */
    filter(x, t, lead = 0) {
      if (this.x === null) {
        this.x = x;
        this.t = t;
        return x;
      }
      const dt = Math.max(1e-3, t - this.t);
      this.t = t;
      const dx = (x - this.x) / dt;
      this.dx += (dx - this.dx) * OneEuro.alpha(this.dCutoff, dt);
      const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
      this.x += (x - this.x) * OneEuro.alpha(cutoff, dt);
      return this.x + this.dx * lead;
    }
  }

  // A standing figure in metres (x to the viewer's right, y up, z towards the
  // viewer), as the mirror shows it: the figure's left is on the left.
  const SKELETON = {
    ls: [-0.198, 1.44, 0], rs: [0.198, 1.44, 0],
    le: [-0.25, 1.182, -0.03], re: [0.25, 1.182, -0.03],
    lw: [-0.262, 0.92, 0.05], rw: [0.262, 0.92, 0.05],
    lhand: [-0.26, 0.84, 0.075], rhand: [0.26, 0.84, 0.075],
    lh: [-0.106, 0.975, 0], rh: [0.106, 0.975, 0],
    eyeL: [-0.0287, 1.662, 0.118], eyeR: [0.0287, 1.662, 0.118],
    earL: [-0.0716, 1.649, 0.029], earR: [0.0716, 1.649, 0.029],
  };

  /**
   * The idle figure, turned by `yaw` and laid out in canvas pixels.
   * at: scale (canvas heights per metre), x and y of the shoulders (0 to 1).
   */
  function demoBody(W, H, t, yaw, animate, at = { scale: 0.62, x: 0.5, y: 0.34 }) {
    const k = Math.min(H * at.scale, W / 0.72);
    const cx = W * at.x;
    const shoulderY = H * at.y;
    const pts = {};
    for (const [name, [x, y, z]] of Object.entries(SKELETON)) pts[name] = { x, y, z };

    if (animate) {
      for (const side of ['l', 'r']) {
        const sh = pts[`${side}s`];
        const sign = side === 'l' ? -1 : 1;
        const swing = Math.sin(t * 1.1 + (side === 'l' ? 0 : Math.PI)) * 0.14;
        const spread = sign * (0.05 + 0.05 * Math.sin(t * 0.7));
        for (const j of [`${side}e`, `${side}w`, `${side}hand`]) {
          const p = pts[j];
          let dy = p.y - sh.y;
          let dz = p.z - sh.z;
          const y1 = dy * Math.cos(swing) - dz * Math.sin(swing);
          const z1 = dy * Math.sin(swing) + dz * Math.cos(swing);
          dy = y1;
          const dx = p.x - sh.x;
          p.x = sh.x + dx * Math.cos(spread) - dy * Math.sin(spread);
          p.y = sh.y + dx * Math.sin(spread) + dy * Math.cos(spread);
          p.z = sh.z + z1;
        }
      }
    }

    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const out = {};
    for (const [name, p] of Object.entries(pts)) {
      const x = p.x * c + p.z * s;
      const z = -p.x * s + p.z * c;
      out[name] = { x: cx + x * k, y: shoulderY + (1.44 - p.y) * k, z: z * k };
    }
    out.eyeRef = 0.064 * k;
    out.facing = c;
    return out;
  }

  class Mirror {
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {(state: {mode: string, tracking: string, message: string, tone: string}) => void} onState
     */
    constructor(canvas, onState) {
      this.canvas = canvas;
      this.onState = onState;
      // The camera feed is drawn to the canvas, but the <video> stays in the page
      // (invisible): some mobile browsers stop decoding one that is detached.
      this.video = document.createElement('video');
      this.video.muted = true;
      this.video.autoplay = true;
      this.video.playsInline = true;
      this.video.setAttribute('playsinline', '');
      this.video.setAttribute('aria-hidden', 'true');
      this.video.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none';
      canvas.parentElement.append(this.video);

      this.mode = 'idle'; // idle | starting | live
      this.tracking = 'off'; // off | loading | ready | failed
      this.tracker = null;
      this.trackerPromise = null;
      this.stream = null;

      this.layers = { top: null, eyewear: null, hat: null };
      this.fit = { width: 1, length: 1, lift: 0 };

      this.smooth = null; // smoothed 2D landmarks (eyewear, hats, flat fallback)
      this.body3d = null; // smoothed 3D body (3D tops)
      this.filters = {};
      this.zCal = 0.05; // depth sign calibration, see _body3d
      this.backFacing = false;
      this.faceMissing = 0;
      this.settings = { model: 'full', cover: true, outline: true, light: true, predict: true };
      this.mask = null; // low-res person mask, see _readMask
      this.layer = document.createElement('canvas'); // garment, before masking
      this.lightTick = 0;
      this.cover = 1; // see _coverWidth
      this.measure = null; // { until, samples, done }
      this.onMeasure = null;
      this.kPx = 0; // pixels per metre
      this.lastVideoTime = -1;
      this.lastSeen = 0;
      this.hasBody = false;
      this.message = '';

      // Idle figure: turns slowly; drag to turn it yourself.
      this.yaw = 0.4;
      this.idleLayout = undefined;
      this.lastNow = 0;
      this.lastDrag = -1e9;
      this.drag = null;
      this._bindDrag(canvas.parentElement);

      // 3D garments.
      this.wear = null;
      this.wearState = 'loading'; // loading | ready | failed
      if (Level.Wear3D) {
        Level.Wear3D.load()
          .then(() => {
            this.wear = new Level.Wear3D();
            this.setLayers(this.layers);
            this.wearState = 'ready';
          })
          .catch((err) => {
            console.warn('3D garments unavailable, using flat drawing', err);
            this.wearState = 'failed';
          });
      } else {
        this.wearState = 'failed';
      }

      this._frame = this._frame.bind(this);
      requestAnimationFrame(this._frame);
      this._emit('Your camera is off.', 'idle');
    }

    get is3d() {
      return Boolean(this.wear);
    }

    setLayers(layers) {
      this.layers = layers;
      this.wear?.setProduct(layers.top);
      this.wear?.setExtras(layers);
    }

    setFit(fit) {
      this.fit = fit;
    }

    /** Turn the idle figure by an angle in radians. */
    turn(delta) {
      this.yaw += delta;
      this.lastDrag = performance.now();
    }

    _bindDrag(stage) {
      stage.addEventListener('pointerdown', (e) => {
        if (this.mode !== 'idle' || e.button > 0 || e.target.closest('button, a, input, select, label')) return;
        this.drag = { x: e.clientX, yaw: this.yaw, id: e.pointerId };
        stage.setPointerCapture?.(e.pointerId);
        stage.classList.add('is-dragging');
      });
      stage.addEventListener('pointermove', (e) => {
        if (!this.drag || e.pointerId !== this.drag.id) return;
        this.yaw = this.drag.yaw + (e.clientX - this.drag.x) * 0.012;
        this.lastDrag = performance.now();
      });
      const end = (e) => {
        if (!this.drag || e.pointerId !== this.drag.id) return;
        this.drag = null;
        stage.classList.remove('is-dragging');
      };
      stage.addEventListener('pointerup', end);
      stage.addEventListener('pointercancel', end);
    }

    async start() {
      if (this.mode !== 'idle') return;
      if (!navigator.mediaDevices?.getUserMedia) {
        this._emit('This browser can’t open a camera here. Try a current browser over HTTPS.', 'error');
        return;
      }
      this.mode = 'starting';
      this._emit('Waiting for camera permission…', 'busy');
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (err) {
        this.mode = 'idle';
        const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        const missing = err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError');
        this._emit(
          denied
            ? 'Camera access was blocked. Allow it in your browser’s site settings, then try again.'
            : missing
              ? 'No camera was found on this device.'
              : 'The camera couldn’t start. Close other apps that may be using it and try again.',
          'error',
        );
        return;
      }
      this.video.srcObject = this.stream;
      try {
        await this.video.play();
      } catch {
        /* autoplay is allowed for muted inline video; ignore */
      }
      this.mode = 'live';
      this._resetTracking();
      this.lastVideoTime = -1;

      if (this.tracker) {
        this.tracking = 'ready';
        this._emit('Step back until your shoulders and hips are in frame.', 'busy');
      } else {
        this.tracking = 'loading';
        this._emit('Camera on. Loading body tracking…', 'busy');
        this.trackerPromise ??= createTracker(this.settings.model);
        try {
          this.tracker = await this.trackerPromise;
          if (this.mode === 'live') {
            this.tracking = 'ready';
            this._emit('Step back until your shoulders and hips are in frame.', 'busy');
          }
        } catch (err) {
          console.error('Body tracking failed to load', err);
          this.trackerPromise = null;
          if (this.mode === 'live') {
            this.tracking = 'failed';
            this._emit('Body tracking couldn’t load. The piece is centred instead — use Adjust fit to place it.', 'error');
          }
        }
      }
    }

    stop() {
      if (this.stream) {
        for (const track of this.stream.getTracks()) track.stop();
        this.stream = null;
      }
      this.video.srcObject = null;
      this.mode = 'idle';
      this.tracking = 'off';
      this._resetTracking();
      this.lightGain = 0;
      this.cover = 1;
      this.wear?.setLighting(1, null);
      this._emit('Your camera is off.', 'idle');
    }

    _resetTracking() {
      this.smooth = null;
      this.body3d = null;
      this.filters = {};
      this.hasBody = false;
      this.mask = null;
      this.backFacing = false;
    }

    /** Change tracking options: model ('lite' | 'full' | 'heavy'), outline, light, predict. */
    async configure(opts) {
      const model = opts.model && opts.model !== this.settings.model ? opts.model : null;
      Object.assign(this.settings, opts);
      if (!this.settings.light) this.wear?.setLighting(1, null);
      if (!model) return;
      const old = this.tracker;
      this.tracker = null;
      this.trackerPromise = null;
      old?.close?.();
      if (this.mode !== 'live') return;
      this.tracking = 'loading';
      this._emit(`Loading the ${model === 'heavy' ? 'most accurate' : model === 'lite' ? 'fastest' : 'balanced'} tracker…`, 'busy');
      this.trackerPromise = createTracker(model);
      try {
        this.tracker = await this.trackerPromise;
        this._resetTracking();
        if (this.mode === 'live') {
          this.tracking = 'ready';
          this._emit('Step back until your shoulders and hips are in frame.', 'busy');
        }
      } catch (err) {
        console.error(err);
        this.trackerPromise = null;
        this.tracking = 'failed';
        this._emit('That tracker couldn’t load. Try another accuracy setting.', 'error');
      }
    }

    /** Collect body measurements over the next few seconds. */
    startMeasure(seconds = 4) {
      this.measure = { until: performance.now() + seconds * 1000, samples: [] };
    }

    /** Sample the room's brightness and colour, to light the garment to match. */
    _sampleLight() {
      const c = (this._lightCanvas ??= Object.assign(document.createElement('canvas'), { width: 32, height: 18 }));
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(this.video, 0, 0, 32, 18);
      const d = ctx.getImageData(4, 2, 24, 14).data;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < d.length; i += 4) {
        r += d[i];
        g += d[i + 1];
        b += d[i + 2];
      }
      const n = d.length / 4;
      r /= n;
      g /= n;
      b /= n;
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const gain = Math.pow(lum / 0.42, 0.6);
      this.lightGain = this.lightGain ? this.lightGain + (gain - this.lightGain) * 0.3 : gain;
      this.wear?.setLighting(this.lightGain, [r, g, b]);
    }

    /**
     * Read MediaPipe's person mask into a small canvas, grown a little so a
     * looser garment isn't cut, and blended over time so its edge is steady.
     */
    _readMask(mpMask) {
      const w = mpMask.width;
      const h = mpMask.height;
      const data = mpMask.getAsFloat32Array();
      const mw = 160;
      const mh = Math.max(1, Math.round((mw * h) / w));
      const grid = new Float32Array(mw * mh);
      for (let y = 0; y < mh; y++) {
        const sy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / mh));
        for (let x = 0; x < mw; x++) {
          const sx = Math.min(w - 1, Math.floor(((x + 0.5) * w) / mw));
          grid[y * mw + x] = data[sy * w + sx];
        }
      }
      // Grow by a few cells (a max filter), then keep a running average.
      const grow = 6;
      const tmp = new Float32Array(mw * mh);
      for (let y = 0; y < mh; y++) {
        for (let x = 0; x < mw; x++) {
          let m = 0;
          for (let k = -grow; k <= grow; k++) {
            const xx = x + k;
            if (xx >= 0 && xx < mw) m = Math.max(m, grid[y * mw + xx]);
          }
          tmp[y * mw + x] = m;
        }
      }
      const prev = this.mask && this.mask.w === mw && this.mask.h === mh ? this.mask.values : null;
      const values = new Float32Array(mw * mh);
      for (let y = 0; y < mh; y++) {
        for (let x = 0; x < mw; x++) {
          let m = 0;
          for (let k = -grow; k <= grow; k++) {
            const yy = y + k;
            if (yy >= 0 && yy < mh) m = Math.max(m, tmp[yy * mw + x]);
          }
          const i = y * mw + x;
          values[i] = prev ? prev[i] * 0.4 + m * 0.6 : m;
        }
      }
      const c = this.mask?.canvas || document.createElement('canvas');
      c.width = mw;
      c.height = mh;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(mw, mh);
      for (let i = 0; i < values.length; i++) {
        img.data[i * 4 + 3] = Math.min(255, Math.max(0, (values[i] - 0.15) * 1.6 * 255));
      }
      ctx.putImageData(img, 0, 0);
      this.mask = { w: mw, h: mh, values, raw: grid, canvas: c };
    }

    /**
     * How much wider than the fitted garment you are in what you have on now,
     * read from the person mask at the waist. Eases towards each new reading.
     */
    _coverWidth(body) {
      const M = this.mask;
      const v = this.view;
      if (!this.settings.cover || !M || !v || !body.hipsSeen) return (this.cover = 1);
      const cx = (a, b) => (body[a].x + body[b].x) / 2;
      const cy = (a, b) => (body[a].y + body[b].y) / 2;
      const S = Math.hypot(body.ls.x - body.rs.x, body.ls.y - body.rs.y, body.ls.z - body.rs.z);
      const flat = Math.abs(body.ls.x - body.rs.x) / S;
      // Only when square to the camera, with both arms clear of the waist.
      if (flat < 0.9) return this.cover;
      const at = (x, y) => {
        const mx = Math.floor(((v.W - x - v.ox) / v.dw) * M.w);
        const my = Math.floor(((y - v.oy) / v.dh) * M.h);
        return mx >= 0 && my >= 0 && mx < M.w && my < M.h ? M.raw[my * M.w + mx] : 0;
      };
      const seen = [];
      for (const t of [0.45, 0.55, 0.65]) {
        const y = cy('ls', 'rs') + (cy('lh', 'rh') - cy('ls', 'rs')) * t;
        const x = cx('ls', 'rs') + (cx('lh', 'rh') - cx('ls', 'rs')) * t;
        if (at(x, y) < 0.5) continue;
        const reach = [-1, 1].map((d) => {
          let r = 0;
          while (r < S && at(x + d * r, y) > 0.5) r += S / 60;
          return r;
        });
        const w = (reach[0] + reach[1]) / S;
        // Wider than this and an arm has been counted in.
        if (w < 1.16 && Math.abs(reach[0] - reach[1]) < S * 0.2) seen.push(w);
      }
      if (seen.length) {
        seen.sort((a, b) => a - b);
        const want = Math.min(1.24, Math.max(1, seen[seen.length >> 1] / 0.9));
        this.cover += (want - this.cover) * 0.06;
      }
      return this.cover;
    }

    /** Draw the 3D garment, clipped to the (grown) person outline if there is one. */
    _drawGarment(ctx, gl, W, H, ox, oy, dw, dh) {
      if (!this.settings.outline || !this.mask) {
        ctx.drawImage(gl, 0, 0, W, H);
        return;
      }
      const L = this.layer;
      if (L.width !== W || L.height !== H) {
        L.width = W;
        L.height = H;
      }
      const lc = L.getContext('2d');
      lc.globalCompositeOperation = 'source-over';
      lc.clearRect(0, 0, W, H);
      lc.save();
      lc.filter = `blur(${Math.max(2, Math.round(W / 300))}px)`;
      lc.translate(W, 0);
      lc.scale(-1, 1);
      lc.drawImage(this.mask.canvas, ox, oy, dw, dh);
      lc.restore();
      // Hats and glasses may stick out past your outline.
      const b = this.body3d;
      if (b?.earL && (this.layers.hat || this.layers.eyewear)) {
        const y = (b.earL.y + b.earR.y) / 2;
        const r = Math.hypot(b.ls.x - (b.lh.x), b.ls.y - b.lh.y) * 0.62;
        lc.fillRect((b.earL.x + b.earR.x) / 2 - r, y - r, r * 2, r * 1.15);
      }
      lc.globalCompositeOperation = 'source-in';
      lc.drawImage(gl, 0, 0, W, H);
      lc.globalCompositeOperation = 'source-over';
      ctx.drawImage(L, 0, 0);
    }

    /** Body measurements from MediaPipe's metric world landmarks. */
    _sampleMeasure(lm, wl) {
      const M = this.measure;
      if (!M) return;
      const vis = (i) => lm[i].visibility ?? 1;
      const d = (a, b) => Math.hypot(wl[a].x - wl[b].x, wl[a].y - wl[b].y, wl[a].z - wl[b].z);
      const facing = vis(LM.nose) > 0.8 && vis(LM.ls) > 0.8 && vis(LM.rs) > 0.8 && vis(LM.lh) > 0.5 && vis(LM.rh) > 0.5;
      if (facing) {
        const arm = (s, e, w) => (vis(w) > 0.6 ? d(s, e) + d(e, w) : null);
        const mid = (a, b) => ({ x: (wl[a].x + wl[b].x) / 2, y: (wl[a].y + wl[b].y) / 2, z: (wl[a].z + wl[b].z) / 2 });
        const sm = mid(LM.ls, LM.rs);
        const hm = mid(LM.lh, LM.rh);
        M.samples.push({
          shoulders: d(LM.ls, LM.rs),
          hips: d(LM.lh, LM.rh),
          torso: Math.hypot(sm.x - hm.x, sm.y - hm.y, sm.z - hm.z),
          arm: arm(LM.ls, LM.le, LM.lw) ?? arm(LM.rs, LM.re, LM.rw),
          legs: vis(27) > 0.6 && vis(28) > 0.6 ? (d(LM.lh, 25) + d(25, 27) + d(LM.rh, 26) + d(26, 28)) / 2 : null,
        });
      }
      if (performance.now() < M.until) return;
      this.measure = null;
      const med = (key) => {
        const v = M.samples.map((x) => x[key]).filter((x) => x != null).sort((a, b) => a - b);
        return v.length ? v[Math.floor(v.length / 2)] : null;
      };
      if (M.samples.length < 8) {
        this.onMeasure?.(null);
        return;
      }
      this.onMeasure?.({
        shoulders: med('shoulders'),
        hips: med('hips'),
        torso: med('torso'),
        arm: med('arm'),
        legs: med('legs'),
        samples: M.samples.length,
      });
    }

    /** PNG of the current mirror frame, garments included. */
    capture() {
      return new Promise((resolve) => this.canvas.toBlob(resolve, 'image/png'));
    }

    _emit(message, tone) {
      if (message === this.message && tone === this.tone) return;
      this.message = message;
      this.tone = tone;
      this.onState({ mode: this.mode, tracking: this.tracking, message, tone });
    }

    _frame(now) {
      requestAnimationFrame(this._frame);
      const canvas = this.canvas;
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      const ctx = fitCanvas(canvas);
      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      if (this.mode === 'live' && this.video.readyState >= 2 && this.video.videoWidth) {
        this._drawLive(ctx, W, H, now);
      } else {
        this._drawIdle(ctx, W, H, now);
      }
      this.lastNow = now;
    }

    _drawHead(ctx, pose) {
      const { eyewear, hat } = this.layers;
      if (eyewear && (pose.facing ?? 1) > 0.25) drawEyewear(ctx, pose, eyewear);
      if (hat) drawHat(ctx, pose, hat);
    }

    _drawLayers(ctx, pose) {
      const { top } = this.layers;
      if (top) drawTop(ctx, pose, top, this.fit);
      this._drawHead(ctx, pose);
    }

    _drawIdle(ctx, W, H, now) {
      if (this.wear) {
        const dt = Math.min(100, now - (this.lastNow || now));
        if (!this.drag && now - this.lastDrag > 2500 && !reducedMotion.matches) this.yaw += dt * 0.00045;
        const body = demoBody(W, H, now / 1000, this.yaw, !reducedMotion.matches, this.idleLayout);
        const gl = this.wear.render(body, W, H, { mannequin: true, fit: this.fit, time: now });
        if (gl) ctx.drawImage(gl, 0, 0, W, H);
        return;
      }

      const wide = W / H > 0.95;
      const side = wide ? H * 1.12 : Math.min(H * 0.92, W * 1.02);
      const cx = wide ? W * 0.68 : W * 0.5;
      const pose = posePx(POSES.stand, cx - side / 2, wide ? -H * 0.04 : -H * 0.02, side, side);

      if (!reducedMotion.matches) {
        // A slow sway and reach, so the piece is seen moving.
        const t = now / 1000;
        const swing = (p, pivot, angle) => {
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          const dx = p.x - pivot.x;
          const dy = p.y - pivot.y;
          return { x: pivot.x + dx * c - dy * s, y: pivot.y + dx * s + dy * c };
        };
        const tilt = Math.sin(t * 0.7) * 0.035;
        const centre = { x: (pose.lh.x + pose.rh.x) / 2, y: (pose.lh.y + pose.rh.y) / 2 };
        for (const k of ['ls', 'rs', 'le', 're', 'lw', 'rw', 'eyeL', 'eyeR', 'earL', 'earR']) {
          pose[k] = swing(pose[k], centre, tilt);
        }
        const reachL = 0.22 + Math.sin(t * 0.9) * 0.2;
        const reachR = -0.14 - Math.sin(t * 0.9 + 1.8) * 0.12;
        pose.le = swing(pose.le, pose.ls, reachL);
        pose.lw = swing(swing(pose.lw, pose.ls, reachL), pose.le, reachL * 0.9);
        pose.re = swing(pose.re, pose.rs, reachR);
        pose.rw = swing(swing(pose.rw, pose.rs, reachR), pose.re, reachR * 0.9);
      }

      drawMannequin(ctx, pose, '#cbc2b1', H * 1.1);
      this._drawLayers(ctx, pose);
    }

    /**
     * 3D body points in canvas pixels from one tracking result.
     * x, y come from the image landmarks (they line up with the video); depth
     * comes from MediaPipe's metric world landmarks, scaled to pixels.
     */
    _body3d(lm, wl, W, ox, oy, dw, dh, t) {
      const vis = (i) => lm[i].visibility ?? 1;
      if (vis(LM.ls) < 0.5 || vis(LM.rs) < 0.5) return null;
      const img = (i) => ({ x: W - (ox + lm[i].x * dw), y: oy + lm[i].y * dh });
      const hipsSeen = vis(LM.lh) > 0.2 || vis(LM.rh) > 0.2;

      // Which way is "towards the camera" in world z? Calibrate it from the
      // face (the nose sits in front of the ears) whenever it is clearly seen,
      // rather than relying on a convention.
      if (vis(LM.nose) > 0.85 && vis(LM.earL) > 0.6 && vis(LM.earR) > 0.6) {
        const faceDepth = (wl[LM.earL].z + wl[LM.earR].z) / 2 - wl[LM.nose].z;
        this.zCal += (faceDepth - this.zCal) * 0.05;
      }
      const zSign = this.zCal >= 0 ? -1 : 1;

      // Pixels per metre, from the torso (shoulders when the hips are out of view).
      const m2 = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      let k;
      if (hipsSeen) {
        const si = m2(img(LM.ls), img(LM.rs));
        const hi = m2(img(LM.lh), img(LM.rh));
        const sw = m2(wl[LM.ls], wl[LM.rs]);
        const hw = m2(wl[LM.lh], wl[LM.rh]);
        k = Math.hypot(si.x - hi.x, si.y - hi.y) / Math.max(0.15, Math.hypot(sw.x - hw.x, sw.y - hw.y));
      } else {
        const a = img(LM.ls);
        const b = img(LM.rs);
        const wa = wl[LM.ls];
        const wb = wl[LM.rs];
        k = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(0.1, Math.hypot(wa.x - wb.x, wa.y - wb.y));
      }
      this.kPx = this.kPx ? this.kPx + (k - this.kPx) * 0.15 : k;

      const P = (i) => ({ ...img(i), z: zSign * wl[i].z * this.kPx });
      const avg = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

      // Facing away? The tracker is trained mostly on people facing it and
      // often reports a back view as a mirrored front view. With no face in
      // sight, make sure the body's forward points away from the camera.
      const faceVis = Math.max(vis(LM.nose), vis(LM.eyeL), vis(LM.eyeR));
      if (faceVis < 0.35) this.faceMissing++;
      else if (faceVis > 0.6) this.faceMissing = 0;
      const away = this.faceMissing > 4;

      const raw = { ls: P(LM.ls), rs: P(LM.rs) };
      const S = Math.hypot(raw.ls.x - raw.rs.x, raw.ls.y - raw.rs.y);
      const sm = avg(raw.ls, raw.rs);
      if (hipsSeen) {
        raw.lh = P(LM.lh);
        raw.rh = P(LM.rh);
      } else {
        for (const [h, s] of [['lh', raw.ls], ['rh', raw.rs]]) {
          raw[h] = { x: s.x + (sm.x - s.x) * 0.42, y: s.y + S * 1.4, z: s.z };
        }
      }
      for (const side of ['l', 'r']) {
        const s = raw[`${side}s`];
        const out = s.x < sm.x ? -1 : 1;
        const e = vis(LM[`${side}e`]) > 0.3 ? P(LM[`${side}e`]) : { x: s.x + out * S * 0.12, y: s.y + S * 0.8, z: s.z };
        const w = vis(LM[`${side}w`]) > 0.3 ? P(LM[`${side}w`]) : { x: e.x + out * S * 0.04, y: e.y + S * 0.75, z: e.z };
        raw[`${side}e`] = e;
        raw[`${side}w`] = w;
        if (vis(LM[`${side}index`]) > 0.3) raw[`${side}hand`] = avg(P(LM[`${side}index`]), P(LM[`${side}pinky`]));
      }
      if (Math.max(vis(LM.earL), vis(LM.earR)) > 0.5 && Math.min(vis(LM.earL), vis(LM.earR)) > 0.15) {
        raw.earL = P(LM.earL);
        raw.earR = P(LM.earR);
      }
      if (raw.earL && vis(LM.eyeL) > 0.5 && vis(LM.eyeR) > 0.5) {
        raw.eyeL = P(LM.eyeL);
        raw.eyeR = P(LM.eyeR);
      }

      if (away) {
        // forward = (right - left) × up, in a y-up frame. Towards the camera is +z.
        const sx = raw.rs.x - raw.ls.x;
        const sy = -(raw.rs.y - raw.ls.y);
        const ux = (raw.ls.x + raw.rs.x - raw.lh.x - raw.rh.x) / 2;
        const uy = -(raw.ls.y + raw.rs.y - raw.lh.y - raw.rh.y) / 2;
        if (sx * uy - sy * ux > 0) {
          for (const [a, b] of [['ls', 'rs'], ['le', 're'], ['lw', 'rw'], ['lhand', 'rhand'], ['lh', 'rh'], ['earL', 'earR'], ['eyeL', 'eyeR']]) {
            [raw[a], raw[b]] = [raw[b], raw[a]];
          }
        }
      }
      if (away !== this.backFacing) {
        // Left and right have swapped; don't smooth across the swap.
        this.backFacing = away;
        this.filters = {};
      }

      const lead = this.settings.predict ? 0.03 : 0;
      const body = {};
      for (const [name, p] of Object.entries(raw)) {
        if (!p) continue;
        const f = (this.filters[name] ??= [
          new OneEuro(1.5, 0.012),
          new OneEuro(1.5, 0.012),
          new OneEuro(0.8, 0.005),
        ]);
        body[name] = { x: f[0].filter(p.x, t, lead), y: f[1].filter(p.y, t, lead), z: f[2].filter(p.z, t) };
      }
      body.hipsSeen = hipsSeen;
      return body;
    }

    _drawLive(ctx, W, H, now) {
      const video = this.video;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const scale = Math.max(W / vw, H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const ox = (W - dw) / 2;
      const oy = (H - dh) / 2;
      this.view = { W, H, ox, oy, dw, dh };

      // Mirrored, cover-fitted video.
      ctx.save();
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, ox, oy, dw, dh);
      ctx.restore();

      if (this.tracking === 'failed') {
        const side = Math.min(W * 1.2, H * 1.05);
        this._drawLayers(ctx, posePx(POSES.stand, (W - side) / 2, H * 0.02, side, side));
        return;
      }
      if (this.tracking !== 'ready' || !this.tracker) return;

      if (video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = video.currentTime;
        let result = null;
        try {
          result = this.tracker.detectForVideo(video, now);
        } catch (err) {
          console.error('Tracking error', err);
        }
        const lms = result?.landmarks?.[0];
        const wls = result?.worldLandmarks?.[0];
        const seg = result?.segmentationMasks?.[0];
        if (seg) {
          try {
            if (lms && this.settings.outline) this._readMask(seg);
          } catch (err) {
            console.warn('Person mask unavailable', err);
            this.settings.outline = false;
          }
          seg.close?.();
        }
        if (this.settings.light && this.lightTick++ % 10 === 0) this._sampleLight();
        if (lms) {
          if (!this.smooth) {
            this.smooth = lms.map((p) => ({ x: p.x, y: p.y, v: p.visibility ?? 1 }));
          } else {
            const k = 0.55;
            lms.forEach((p, i) => {
              const s = this.smooth[i];
              s.x += (p.x - s.x) * k;
              s.y += (p.y - s.y) * k;
              s.v += ((p.visibility ?? 1) - s.v) * k;
            });
          }
          if (wls) {
            this.body3d = this._body3d(lms, wls, W, ox, oy, dw, dh, now / 1000);
            this._sampleMeasure(lms, wls);
          }
          this.lastSeen = now;
        } else if (now - this.lastSeen > 500) {
          this._resetTracking();
        }
        this.onTrack?.(lms || null, wls || null, now);
      }

      const lm = this.smooth;
      if (!lm) {
        this._setBody(false, false);
        this.onAfterFrame?.(null, now);
        return;
      }

      const px = (i) => ({ x: W - (ox + lm[i].x * dw), y: oy + lm[i].y * dh });
      const seen = (i, min = 0.45) => lm[i].v >= min;
      const pose = {};
      const shoulders = seen(LM.ls, 0.5) && seen(LM.rs, 0.5);

      if (shoulders) {
        pose.ls = px(LM.ls);
        pose.rs = px(LM.rs);
        const S = Math.hypot(pose.rs.x - pose.ls.x, pose.rs.y - pose.ls.y);
        const hipsSeen = seen(LM.lh, 0.35) && seen(LM.rh, 0.35);
        if (hipsSeen) {
          pose.lh = px(LM.lh);
          pose.rh = px(LM.rh);
        } else {
          // Hips out of frame: assume an upright torso.
          const mx = (pose.ls.x + pose.rs.x) / 2;
          const my = (pose.ls.y + pose.rs.y) / 2;
          pose.lh = { x: mx + (pose.ls.x - mx) * 0.62, y: my + S * 1.45 };
          pose.rh = { x: mx + (pose.rs.x - mx) * 0.62, y: my + S * 1.45 };
        }
        const down = (p, k) => ({ x: p.x, y: p.y + S * k });
        pose.le = seen(LM.le) ? px(LM.le) : down(pose.ls, 0.75);
        pose.re = seen(LM.re) ? px(LM.re) : down(pose.rs, 0.75);
        pose.lw = seen(LM.lw) ? px(LM.lw) : down(pose.le, 0.7);
        pose.rw = seen(LM.rw) ? px(LM.rw) : down(pose.re, 0.7);
        // Expected eye spacing for this body size, used when the head turns.
        const T = Math.hypot(
          (pose.lh.x + pose.rh.x - pose.ls.x - pose.rs.x) / 2,
          (pose.lh.y + pose.rh.y - pose.ls.y - pose.rs.y) / 2,
        );
        pose.eyeRef = Math.max(S, T * 0.6) * 0.14;
        this._setBody(true, hipsSeen);
      } else {
        this._setBody(false, false);
      }

      if (seen(LM.eyeL, 0.5) && seen(LM.eyeR, 0.5)) {
        pose.eyeL = px(LM.eyeL);
        pose.eyeR = px(LM.eyeR);
        pose.earL = px(LM.earL);
        pose.earR = px(LM.earR);
      }

      const { top } = this.layers;
      let gl = null;
      if (shoulders && this.wear?.dressed && this.body3d) {
        const fit = { ...this.fit, width: this.fit.width * this._coverWidth(this.body3d) };
        gl = this.wear.render(this.body3d, W, H, { fit, time: now });
      }
      if (gl) {
        this._drawGarment(ctx, gl, W, H, ox, oy, dw, dh);
      } else if (this.wearState === 'failed') {
        if (top && shoulders) drawTop(ctx, pose, top, this.fit);
        this._drawHead(ctx, pose);
      }
      // The WebGL canvas is only readable until this frame is shown.
      this.onAfterFrame?.(gl, now);
    }

    _setBody(hasBody, hasHips) {
      if (this.tracking !== 'ready') return;
      if (!hasBody) this._emit('Step back until your shoulders and hips are in frame.', 'busy');
      else if (!hasHips) this._emit('Tracking your shoulders. Step back a little to bring your hips into frame.', 'ok');
      else if (this.is3d) this._emit('Tracking in 3D. Turn side-on to see the cut from the side.', 'ok');
      else this._emit('Tracking. Turn, reach, move.', 'ok');
    }
  }

  Level.Mirror = Mirror;
  Level.demoBody = demoBody;
})((window.Level = window.Level || {}));
