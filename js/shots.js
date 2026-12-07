(function (Level) {
  'use strict';

  // Product photography, rendered: each top is drawn by the same 3D engine the
  // mirror uses, on an invisible body (a "ghost mannequin" shot), from the
  // front, three-quarter and back. Renders are made lazily, one at a time in
  // idle moments, and cached as image URLs.

  const VIEWS = { front: 0.18, turn: 0.95, back: Math.PI + 0.18, side: Math.PI / 2 };
  const SIZE = 720; // render size
  const OUT = 640; // image size
  const scaleFor = {};
  const cache = new Map();
  const waiting = new Map();
  const queue = [];
  let wear = null;
  let loading = null;
  let busy = false;

  function ensure() {
    if (!Level.Wear3D || !Level.demoBody) return Promise.reject(new Error('3D unavailable'));
    loading ??= Level.Wear3D.load().then(() => {
      wear = new Level.Wear3D();
      wear.renderer.toneMappingExposure = 1.12;
    });
    return loading;
  }

  /** The idle skeleton, posed and framed for a square product shot. */
  function shotBody(yaw, kind) {
    const raw = Level.demoBody(1000, 1000, 0, yaw, false);
    const ys = (k) => raw[k].y;
    const top = Math.min(ys('ls'), ys('rs'));
    const hip = Math.max(ys('lh'), ys('rh'));
    const long = kind === 'jacket' || kind === 'shirt' || kind === 'long' || kind === 'sweater' || kind === 'quarterzip';
    const span = (hip - top) * (long ? 1.62 : 1.5);
    const k = (SIZE * 0.62) / span;
    const cx = (raw.ls.x + raw.rs.x + raw.lh.x + raw.rh.x) / 4;
    const cy = top + span * 0.36;
    const body = {};
    for (const [name, p] of Object.entries(raw)) {
      if (p && typeof p === 'object') {
        body[name] = { x: SIZE / 2 + (p.x - cx) * k, y: SIZE * 0.5 + (p.y - cy) * k, z: p.z * k };
      } else {
        body[name] = p;
      }
    }
    body.eyeRef = raw.eyeRef * k;
    body.hipsSeen = true;
    // Arms a touch away from the body, as a garment is laid out for a shoot.
    for (const side of ['l', 'r']) {
      const s = body[`${side}s`];
      const out = side === 'l' ? -1 : 1;
      for (const [j, f] of [[`${side}e`, 0.1], [`${side}w`, 0.2], [`${side}hand`, 0.22]]) {
        if (!body[j]) continue;
        const dy = body[j].y - s.y;
        body[j].x += Math.cos(yaw) * out * dy * f;
      }
    }
    return body;
  }

  function renderNow(product, view) {
    wear.setProduct(product);
    const body = shotBody(VIEWS[view] ?? 0, product.kind);
    const gl = wear.render(body, SIZE, SIZE, { time: 0, maxSize: SIZE });
    if (!gl) return null;
    // Crop to the garment and centre it with an even margin.
    const tmp = (renderNow.tmp ??= document.createElement('canvas'));
    tmp.width = tmp.height = SIZE;
    const tc = tmp.getContext('2d', { willReadFrequently: true });
    tc.clearRect(0, 0, SIZE, SIZE);
    tc.drawImage(gl, 0, 0);
    const a = tc.getImageData(0, 0, SIZE, SIZE).data;
    let x0 = SIZE;
    let y0 = SIZE;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < SIZE; y += 2) {
      for (let x = 0; x < SIZE; x += 2) {
        if (a[(y * SIZE + x) * 4 + 3] > 24) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    const out = document.createElement('canvas');
    out.width = out.height = OUT;
    const bw = x1 - x0 + 2;
    const bh = y1 - y0 + 2;
    // Same scale for every view of a product, so turning doesn't zoom.
    const fitScale = (scaleFor[product.id + (product._v || 0)] ??= Math.min((OUT * 0.8) / bw, (OUT * 0.84) / bh));
    const dw = bw * fitScale;
    const dh = bh * fitScale;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    // Soft contact shadow under the hem.
    const g = ctx.createRadialGradient(OUT / 2, OUT / 2 + dh / 2 + 4, 0, OUT / 2, OUT / 2 + dh / 2 + 4, dw * 0.55);
    g.addColorStop(0, 'rgba(40, 30, 20, 0.16)');
    g.addColorStop(1, 'rgba(40, 30, 20, 0)');
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(OUT / 2, OUT / 2 + dh / 2 + 4);
    ctx.scale(1, 0.12);
    ctx.translate(-OUT / 2, -(OUT / 2 + dh / 2 + 4));
    ctx.fillRect(0, 0, OUT, OUT * 2);
    ctx.restore();
    ctx.drawImage(tmp, x0, y0, bw, bh, (OUT - dw) / 2, (OUT - dh) / 2 - OUT * 0.01, dw, dh);
    return out.toDataURL('image/webp', 0.9);
  }

  function pump() {
    if (busy || !queue.length) return;
    busy = true;
    const run = () => {
      const job = queue.shift();
      busy = false;
      if (!job) return;
      const key = `${job.product.id}|${job.product._v || 0}|${job.view}`;
      let url = cache.get(key);
      if (url === undefined) {
        try {
          url = renderNow(job.product, job.view);
        } catch (err) {
          console.warn('Product render failed', err);
          url = null;
        }
        cache.set(key, url);
      }
      for (const resolve of waiting.get(key) || []) resolve(url);
      waiting.delete(key);
      pump();
    };
    (window.requestIdleCallback || ((f) => setTimeout(f, 16)))(run, { timeout: 120 });
  }

  /**
   * An image URL of `product` from `view` ('front' | 'turn' | 'back' | 'side'),
   * or null if 3D is unavailable. Urgent requests jump the queue.
   */
  function shot(product, view = 'front', urgent = false) {
    if (!product || product.slot !== 'top') return Promise.resolve(null);
    const key = `${product.id}|${product._v || 0}|${view}`;
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    return ensure().then(
      () =>
        new Promise((resolve) => {
          const list = waiting.get(key);
          if (list) {
            list.push(resolve);
            return;
          }
          waiting.set(key, [resolve]);
          const job = { product, view };
          if (urgent) queue.unshift(job);
          else queue.push(job);
          pump();
        }),
      () => null,
    );
  }

  Level.shots = { shot, VIEWS };
})((window.Level = window.Level || {}));
