(function (Level) {
  'use strict';

  // A guided 360° scan of the tracking. It talks the wearer through a full
  // turn and a few arm poses, records the raw tracker output, the smoothed
  // 3D body and how well the garment matches the person's outline at each
  // step, then saves a report (JSON) and a contact sheet (JPEG) to the
  // wearer's device. Nothing is uploaded.

  const STEPS = [
    { id: 'front', yaw: 0, title: 'Face the camera', hint: 'Arms relaxed at your sides', say: 'Face the camera, with your arms relaxed at your sides.', prep: 6 },
    { id: 'turn-45', yaw: 45, title: 'Turn ⅛ to your right', hint: 'About 45 degrees', say: 'Turn a little to your right, about an eighth of a turn.' },
    { id: 'turn-90', yaw: 90, title: 'Left side to the camera', hint: 'Keep turning right: a quarter turn', say: 'Keep turning right until your left side faces the camera.' },
    { id: 'turn-135', yaw: 135, title: 'Keep turning right', hint: 'Back half towards the camera', say: 'Keep turning, so your back is half towards the camera.' },
    { id: 'back', yaw: 180, title: 'Back to the camera', hint: 'Arms relaxed', say: 'Keep turning until your back faces the camera.' },
    { id: 'turn-225', yaw: 225, title: 'Keep turning right', hint: 'Right shoulder coming round', say: 'Keep turning the same way.' },
    { id: 'turn-270', yaw: 270, title: 'Right side to the camera', hint: 'Three quarters of the way round', say: 'Keep turning until your right side faces the camera.' },
    { id: 'turn-315', yaw: 315, title: 'Almost facing again', hint: 'Keep turning right', say: 'Keep turning, until you are almost facing the camera.' },
    { id: 'arms-out', yaw: 0, title: 'Arms out to the sides', hint: 'Face the camera', say: 'Face the camera and hold your arms straight out to the sides.' },
    { id: 'arms-up', yaw: 0, title: 'Both arms up', hint: 'Above your head', say: 'Now raise both arms above your head.' },
    { id: 'arms-crossed', yaw: 0, title: 'Cross your arms', hint: 'In front of your chest', say: 'Lower your arms and cross them in front of your chest.' },
    { id: 'spin', yaw: null, title: 'Turn slowly all the way round', hint: 'Take about ten seconds', say: 'Arms relaxed. Now turn slowly all the way round, taking about ten seconds. Start now.', prep: 1.5, record: 12, spin: true },
  ];

  const KEYS = ['ls', 'rs', 'le', 're', 'lw', 'rw', 'lh', 'rh'];
  const LEFT = [[11, 13], [13, 15], [11, 23], [23, 25]];
  const RIGHT = [[12, 14], [14, 16], [12, 24], [24, 26]];
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const r1 = (v) => Math.round(v * 10) / 10;
  const median = (arr) => {
    const v = arr.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : null;
  };
  const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);

  class Scan {
    /**
     * @param {InstanceType<Level.Mirror>} mirror
     * @param {{onStep?: Function, onDone?: Function, photos?: boolean, product?: string}} opts
     */
    constructor(mirror, opts = {}) {
      this.mirror = mirror;
      this.opts = opts;
      this.running = false;
      this.steps = [];
      this.small = document.createElement('canvas');
    }

    async run() {
      const m = this.mirror;
      this.running = true;
      this.cancelled = false;
      this.started = new Date();
      this.audio = this._audio();
      m.onTrack = (lms, wls, now) => this._onTrack(lms, wls, now);
      m.onAfterFrame = (gl, now) => this._onAfterFrame(gl, now);
      try {
        for (let i = 0; i < STEPS.length && !this.cancelled; i++) {
          await this._runStep(STEPS[i], i);
        }
      } finally {
        m.onTrack = null;
        m.onAfterFrame = null;
        this.current = null;
        this.running = false;
      }
      if (this.cancelled) {
        this.opts.onStep?.({ phase: 'cancelled' });
        return null;
      }
      this._say('Scan complete. Thank you.');
      this._tone(880, 0.12);
      setTimeout(() => this._tone(1320, 0.18), 160);
      return this._finish();
    }

    cancel() {
      this.cancelled = true;
      speechSynthesis?.cancel?.();
      clearTimeout(this.timer);
      this.wake?.();
    }

    _wait(ms) {
      return new Promise((resolve) => {
        this.wake = resolve;
        this.timer = setTimeout(resolve, ms);
      });
    }

    async _runStep(step, index) {
      const prep = step.prep ?? 4;
      const record = step.record ?? 2;
      this._say(step.say);
      for (let s = Math.ceil(prep); s > 0 && !this.cancelled; s--) {
        this.opts.onStep?.({ phase: 'prep', step, index, total: STEPS.length, count: s });
        if (s <= 3) this._tone(660, 0.07);
        await this._wait(Math.min(1, prep - (Math.ceil(prep) - s)) * 1000);
      }
      if (this.cancelled) return;
      this._tone(990, 0.1);
      const rec = {
        id: step.id,
        expectedYaw: step.yaw,
        frames: [],
        fit: [],
        shots: [],
        startedAt: performance.now(),
        shotTimes: step.spin ? [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => f * record * 1000) : [record * 500],
      };
      this.current = rec;
      this.opts.onStep?.({ phase: 'record', step, index, total: STEPS.length, seconds: record });
      await this._wait(record * 1000);
      this.current = null;
      this._tone(990, 0.06);
      this.steps.push(rec);
    }

    _onTrack(lms, wls, now) {
      const rec = this.current;
      if (!rec) return;
      const m = this.mirror;
      const frame = { t: Math.round(now - rec.startedAt) };
      if (lms) {
        frame.lm = lms.flatMap((p) => [r4(p.x), r4(p.y), r4(p.z ?? 0), r4(p.visibility ?? 1)]);
        if (wls) frame.wl = wls.flatMap((p) => [r4(p.x), r4(p.y), r4(p.z)]);
      }
      const b = m.body3d;
      if (b) {
        frame.body = {};
        for (const k of KEYS) if (b[k]) frame.body[k] = [r1(b[k].x), r1(b[k].y), r1(b[k].z)];
        frame.back = m.backFacing;
        frame.zCal = r4(m.zCal);
        frame.kPx = r1(m.kPx);
      }
      rec.frames.push(frame);
    }

    _onAfterFrame(gl, now) {
      const rec = this.current;
      if (!rec || !gl) return;
      const t = now - rec.startedAt;
      const wantShot = rec.shotTimes.length && t >= rec.shotTimes[0];
      // Fit is measured about five times a second, and for every picture.
      if (!wantShot && now - (this.lastFit || 0) < 190) return;
      this.lastFit = now;
      const fit = this._fitMetrics(gl);
      if (fit) {
        fit.t = Math.round(t);
        rec.fit.push(fit.metrics ? { t: fit.t, ...fit.metrics } : { t: fit.t });
      }
      if (wantShot) {
        rec.shotTimes.shift();
        rec.shots.push(this._shot(fit, rec, t));
      }
    }

    /** Compare the (unclipped) garment with the person mask, in a small grid. */
    _fitMetrics(gl) {
      const m = this.mirror;
      const v = m.view;
      const M = m.mask;
      const b = m.body3d;
      if (!v || !b) return null;
      const sw = 160;
      const sh = Math.max(1, Math.round((sw * v.H) / v.W));
      const c = this.small;
      c.width = sw;
      c.height = sh;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.clearRect(0, 0, sw, sh);
      ctx.drawImage(gl, 0, 0, sw, sh);
      const alpha = ctx.getImageData(0, 0, sw, sh).data;
      const sx = v.W / sw;
      const sy = v.H / sh;
      const person = new Uint8Array(sw * sh);
      const garment = new Uint8Array(sw * sh);
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          const i = y * sw + x;
          garment[i] = alpha[i * 4 + 3] > 128 ? 1 : 0;
          if (M?.raw) {
            const u = (v.W - (x + 0.5) * sx - v.ox) / v.dw;
            const w = ((y + 0.5) * sy - v.oy) / v.dh;
            if (u >= 0 && u < 1 && w >= 0 && w < 1) {
              person[i] = M.raw[Math.floor(w * M.h) * M.w + Math.floor(u * M.w)] > 0.5 ? 1 : 0;
            }
          }
        }
      }
      const out = { sw, sh, person, garment, hasMask: Boolean(M?.raw) };
      if (!M?.raw) return out;

      let g = 0;
      let over = 0;
      for (let i = 0; i < garment.length; i++) {
        if (garment[i]) {
          g++;
          if (!person[i]) over++;
        }
      }
      const shY = (b.ls.y + b.rs.y) / 2 / sy;
      const hpY = (b.lh.y + b.rh.y) / 2 / sy;
      const cx = (b.ls.x + b.rs.x + b.lh.x + b.rh.x) / 4 / sx;
      const S = Math.hypot(b.ls.x - b.rs.x, b.ls.y - b.rs.y) / sx;
      // Torso length (shoulder line to hip line) stays steady as you turn.
      const T = Math.hypot((b.ls.x + b.rs.x - b.lh.x - b.rh.x) / 2, (b.ls.y + b.rs.y - b.lh.y - b.rh.y) / 2) / sx;
      const x0 = Math.max(0, Math.floor(Math.min(b.ls.x, b.rs.x, b.lh.x, b.rh.x) / sx));
      const x1 = Math.min(sw - 1, Math.ceil(Math.max(b.ls.x, b.rs.x, b.lh.x, b.rh.x) / sx));
      let torsoPerson = 0;
      let torsoCovered = 0;
      for (let y = Math.max(0, Math.round(shY)); y <= Math.min(sh - 1, Math.round(hpY)); y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * sw + x;
          if (person[i]) {
            torsoPerson++;
            if (garment[i]) torsoCovered++;
          }
        }
      }
      // Widths across the body at chest, waist and hem height, as a share of
      // the person's width there (both include arms held at the sides).
      const span = (mask, y, fromCentre) => {
        const row = Math.round(y);
        if (row < 0 || row >= sh) return null;
        if (fromCentre) {
          let a = Math.round(cx);
          let z = a;
          if (a < 0 || a >= sw || !mask[row * sw + a]) return null;
          while (a > 0 && mask[row * sw + a - 1]) a--;
          while (z < sw - 1 && mask[row * sw + z + 1]) z++;
          return z - a + 1;
        }
        let a = -1;
        let z = -1;
        for (let x = 0; x < sw; x++) {
          if (mask[row * sw + x]) {
            if (a < 0) a = x;
            z = x;
          }
        }
        return a < 0 ? null : z - a + 1;
      };
      const rows = {};
      for (const [name, f] of [['chest', 0.25], ['waist', 0.65], ['hem', 0.98]]) {
        const y = shY + (hpY - shY) * f;
        const pw = span(person, y, true);
        const gw = span(garment, y, false);
        rows[name] = pw && gw ? Math.round((gw / pw) * 1000) / 1000 : null;
      }
      // Where does the garment end, compared with the person, below the hips?
      let hemRow = null;
      const hx0 = Math.max(0, Math.floor(cx - T * 0.15));
      const hx1 = Math.min(sw - 1, Math.ceil(cx + T * 0.15));
      for (let y = sh - 1; y >= 0; y--) {
        let any = false;
        for (let x = hx0; x <= hx1 && !any; x++) any = garment[y * sw + x] === 1;
        if (any) {
          hemRow = y;
          break;
        }
      }
      out.metrics = {
        overhang: g ? Math.round((over / g) * 1000) / 1000 : null,
        torsoCoverage: torsoPerson ? Math.round((torsoCovered / torsoPerson) * 1000) / 1000 : null,
        chestRatio: rows.chest,
        waistRatio: rows.waist,
        hemRatio: rows.hem,
        hemBelowHips: hemRow != null && T ? Math.round(((hemRow - hpY) / T) * 1000) / 1000 : null,
        shoulderPx: Math.round(S * sx),
        torsoPx: Math.round(T * sx),
      };
      return out;
    }

    /** One contact-sheet cell: the mirror (optional) and a fit diagram. */
    _shot(fit, rec, t) {
      const m = this.mirror;
      const v = m.view;
      const cw = 300;
      const ch = Math.round((cw * v.H) / v.W);
      const cell = document.createElement('canvas');
      const photos = this.opts.photos !== false;
      cell.width = photos ? cw * 2 : cw;
      cell.height = ch;
      const ctx = cell.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, cell.width, ch);
      const k = cw / v.W;
      const lmLast = [...rec.frames].reverse().find((f) => f.lm)?.lm;
      const px = (i) => [(v.W - (v.ox + lmLast[i * 4] * v.dw)) * k, (v.oy + lmLast[i * 4 + 1] * v.dh) * k];
      const bones = (dx) => {
        if (!lmLast) return;
        ctx.lineWidth = 2;
        for (const [list, colour] of [[LEFT, '#ff4d4d'], [RIGHT, '#4da3ff']]) {
          ctx.strokeStyle = colour;
          for (const [a, b] of list) {
            const [ax, ay] = px(a);
            const [bx, by] = px(b);
            ctx.beginPath();
            ctx.moveTo(ax + dx, ay);
            ctx.lineTo(bx + dx, by);
            ctx.stroke();
          }
        }
        ctx.strokeStyle = '#ffd24d';
        const [ax, ay] = px(11);
        const [bx, by] = px(12);
        ctx.beginPath();
        ctx.moveTo(ax + dx, ay);
        ctx.lineTo(bx + dx, by);
        ctx.stroke();
      };
      let dx = 0;
      if (photos) {
        ctx.drawImage(m.canvas, 0, 0, cw, ch);
        bones(0);
        dx = cw;
      }
      if (fit) {
        const img = new ImageData(fit.sw, fit.sh);
        for (let i = 0; i < fit.person.length; i++) {
          const p = fit.person[i];
          const g = fit.garment[i];
          const rgb = p && g ? [70, 170, 110] : g ? [235, 120, 40] : p ? [95, 95, 95] : [10, 10, 10];
          img.data.set([...rgb, 255], i * 4);
        }
        const tmp = document.createElement('canvas');
        tmp.width = fit.sw;
        tmp.height = fit.sh;
        tmp.getContext('2d').putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, dx, 0, cw, ch);
        bones(dx);
      }
      return { t: Math.round(t), canvas: cell, metrics: fit?.metrics || null };
    }

    _finish() {
      const steps = this.steps.map((rec) => this._summarise(rec));
      const report = {
        app: 'Level 360 scan',
        version: 1,
        when: this.started.toISOString(),
        product: this.opts.product || null,
        settings: { ...this.mirror.settings },
        fit: { ...this.mirror.fit },
        userAgent: navigator.userAgent,
        screen: { w: screen.width, h: screen.height, dpr: devicePixelRatio },
        video: { w: this.mirror.video.videoWidth, h: this.mirror.video.videoHeight },
        view: this.mirror.view,
        legend: {
          lm: 'MediaPipe image landmarks, 33 x [x, y, z, visibility], unmirrored video coordinates',
          wl: 'MediaPipe world landmarks, 33 x [x, y, z] metres, hip-centred',
          body: 'smoothed 3D body used to fit the garment, canvas pixels (mirrored), z towards camera',
          fit: 'overhang = share of garment outside the person; torsoCoverage = share of the torso covered; *Ratio = garment width / person width at that height (both include arms at the sides); hemBelowHips and jitter in torso lengths (jitter in %)',
          worldYaw: 'atan2(dz, dx) of the world shoulder line (12 minus 11), degrees, raw',
          sheet: 'left: mirror with raw tracking (red = tracker left, blue = tracker right, yellow = shoulders); right: grey = person only, orange = garment outside person, green = garment on person',
        },
        steps: steps.map((s) => s.summary),
        frames: Object.fromEntries(this.steps.map((rec) => [rec.id, { frames: rec.frames, fit: rec.fit }])),
      };
      const sheet = this._sheet(steps);
      return { report, sheet, steps: steps.map((s) => s.summary) };
    }

    _summarise(rec) {
      const tracked = rec.frames.filter((f) => f.lm);
      const vis = (f, i) => f.lm[i * 4 + 3];
      const yaws = tracked
        .filter((f) => f.wl)
        .map((f) => {
          // Torso yaw from world landmarks: the shoulder line seen from above.
          const dx = f.wl[12 * 3] - f.wl[11 * 3];
          const dz = f.wl[12 * 3 + 2] - f.wl[11 * 3 + 2];
          return (Math.atan2(dz, dx) * 180) / Math.PI;
        });
      // Frame-to-frame jitter (second differences), in % of torso length.
      const jitter = (get) => {
        const vals = [];
        for (let i = 2; i < tracked.length; i++) {
          const a = get(tracked[i - 2]);
          const b = get(tracked[i - 1]);
          const c = get(tracked[i]);
          if (!a || !b || !c) continue;
          vals.push(Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]));
        }
        return vals;
      };
      const shoulderPx = median(rec.fit.map((f) => f.torsoPx));
      const v = this.mirror.view;
      const raw = jitter((f) => [f.lm[11 * 4] * v.dw, f.lm[11 * 4 + 1] * v.dh]);
      const smooth = jitter((f) => f.body?.ls);
      const flips = tracked.reduce((n, f, i) => {
        if (!i) return n;
        const p = tracked[i - 1];
        const a = Math.sign(f.lm[11 * 4] - f.lm[12 * 4]);
        const b = Math.sign(p.lm[11 * 4] - p.lm[12 * 4]);
        return n + (a !== b ? 1 : 0);
      }, 0);
      const summary = {
        id: rec.id,
        expectedYaw: rec.expectedYaw,
        frames: rec.frames.length,
        trackedShare: rec.frames.length ? Math.round((tracked.length / rec.frames.length) * 100) / 100 : 0,
        worldYaw: median(yaws) != null ? Math.round(median(yaws)) : null,
        visibility: {
          shoulders: median(tracked.map((f) => Math.min(vis(f, 11), vis(f, 12)))),
          elbows: median(tracked.map((f) => Math.min(vis(f, 13), vis(f, 14)))),
          wrists: median(tracked.map((f) => Math.min(vis(f, 15), vis(f, 16)))),
          hips: median(tracked.map((f) => Math.min(vis(f, 23), vis(f, 24)))),
          face: median(tracked.map((f) => vis(f, 0))),
        },
        backFacingShare: tracked.length ? Math.round((tracked.filter((f) => f.back).length / tracked.length) * 100) / 100 : 0,
        leftRightOrderChanges: flips,
        jitterRaw: shoulderPx ? Math.round(((median(raw) ?? 0) / shoulderPx) * 1000) / 10 : null,
        jitterSmoothed: shoulderPx ? Math.round(((median(smooth) ?? 0) / shoulderPx) * 1000) / 10 : null,
        fit: {},
      };
      for (const key of ['overhang', 'torsoCoverage', 'chestRatio', 'waistRatio', 'hemRatio', 'hemBelowHips']) {
        summary.fit[key] = median(rec.fit.map((f) => f[key]));
      }
      for (const k of Object.keys(summary.visibility)) {
        const x = summary.visibility[k];
        summary.visibility[k] = x == null ? null : Math.round(x * 100) / 100;
      }
      return { summary, shots: rec.shots };
    }

    _sheet(steps) {
      const shots = steps.flatMap((s) => s.shots.map((shot, i) => ({ ...shot, id: s.summary.id + (s.shots.length > 1 ? ` ${i + 1}` : ''), s: s.summary })));
      const cols = 3;
      const cellW = shots[0]?.canvas.width || 600;
      const cellH = shots[0]?.canvas.height || 200;
      const label = 34;
      const rows = Math.ceil(shots.length / cols);
      const lines = steps.map((s) => s.summary);
      const tableH = 60 + lines.length * 22 + 70;
      const c = document.createElement('canvas');
      c.width = cols * cellW + (cols + 1) * 10;
      c.height = rows * (cellH + label + 10) + 10 + tableH;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#16201c';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.font = '600 14px system-ui, sans-serif';
      shots.forEach((shot, i) => {
        const x = 10 + (i % cols) * (cellW + 10);
        const y = 10 + Math.floor(i / cols) * (cellH + label + 10);
        ctx.drawImage(shot.canvas, x, y);
        ctx.fillStyle = '#f2efe6';
        const f = shot.metrics;
        ctx.fillText(
          `${shot.id}${shot.s.expectedYaw != null ? ` (${shot.s.expectedYaw}°)` : ''} · over ${pct(f?.overhang)} · cover ${pct(f?.torsoCoverage)} · chest ${f?.chestRatio ?? '—'} · waist ${f?.waistRatio ?? '—'}`,
          x + 4,
          y + cellH + 22,
        );
      });
      let y = rows * (cellH + label + 10) + 36;
      ctx.fillStyle = '#e8613a';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText(`Level 360 scan · ${this.started.toISOString()} · ${this.opts.product || ''} · model ${this.mirror.settings.model}`, 10, y);
      y += 30;
      ctx.font = '13px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillStyle = '#f2efe6';
      const head = 'step           exp  wYaw track  vis(sh/el/wr/hip/face)    back flips jitR jitS  over cover chest waist hem  hemBelow';
      ctx.fillText(head, 10, y);
      for (const s of lines) {
        y += 22;
        const V = s.visibility;
        const F = s.fit;
        const n = (x, w, d = 2) => String(x == null ? '—' : typeof x === 'number' ? x.toFixed(d) : x).padStart(w);
        ctx.fillText(
          s.id.padEnd(14) +
            n(s.expectedYaw, 4, 0) +
            n(s.worldYaw, 6, 0) +
            n(s.trackedShare, 6) +
            `  ${[V.shoulders, V.elbows, V.wrists, V.hips, V.face].map((x) => (x == null ? ' — ' : x.toFixed(2))).join('/')}` +
            n(s.backFacingShare, 6) +
            n(s.leftRightOrderChanges, 6, 0) +
            n(s.jitterRaw, 5, 1) +
            n(s.jitterSmoothed, 5, 1) +
            n(F.overhang, 6) +
            n(F.torsoCoverage, 6) +
            n(F.chestRatio, 6) +
            n(F.waistRatio, 6) +
            n(F.hemRatio, 5) +
            n(F.hemBelowHips, 8),
          10,
          y,
        );
      }
      return c;
    }

    _audio() {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        return AC ? new AC() : null;
      } catch {
        return null;
      }
    }

    _tone(freq, dur) {
      const a = this.audio;
      if (!a) return;
      const o = a.createOscillator();
      const g = a.createGain();
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, a.currentTime);
      g.gain.exponentialRampToValueAtTime(0.25, a.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
      o.connect(g).connect(a.destination);
      o.start();
      o.stop(a.currentTime + dur + 0.02);
    }

    _say(text) {
      if (!('speechSynthesis' in window)) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.02;
      speechSynthesis.speak(u);
    }
  }

  Scan.STEPS = STEPS;
  Level.Scan = Scan;
})((window.Level = window.Level || {}));
