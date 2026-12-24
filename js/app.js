(function (Level) {
  'use strict';

  const { CATEGORIES, PRODUCTS, SLOT_LABELS, byId } = Level.catalog;
  const { renderProduct } = Level.garments;
  const { Mirror } = Level;

  const PAGE_SIZE = 16;
  const SLOTS = ['top', 'eyewear', 'hat'];
  const $ = (id) => document.getElementById(id);
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const money = { format: (n) => (n == null ? '—' : currency.format(n)) };

  const state = {
    // Which product sits in each mirror slot, and whether that layer is shown.
    chosen: { top: 'rugby-navy-green', eyewear: 'tortoise-square', hat: null },
    shown: { top: true, eyewear: false, hat: false },
    focus: 'rugby-navy-green', // piece described on the page
    rail: 'polos',
    category: 'all',
    query: '',
    sort: 'featured',
    limit: PAGE_SIZE,
    size: null,
  };

  /* ----------------------------------------------------------------- mirror */

  const stage = $('stage');
  const room = $('studio');
  const statusEl = $('mirror-status');

  const mirror = new Mirror($('mirror-canvas'), ({ mode, message, tone }) => {
    statusEl.textContent = message;
    statusEl.dataset.tone = tone;
    stage.dataset.mode = mode;
    room.dataset.mode = mode;
    $('stage-idle').hidden = mode === 'live';
    $('cta-idle').hidden = mode === 'live';
    $('stage-live').hidden = mode !== 'live';
    $('camera-on').disabled = mode === 'starting';
  });

  Level.mirror = mirror;
  const narrow = window.matchMedia('(max-width: 860px)');
  const layStage = () => (mirror.idleLayout = narrow.matches ? { scale: 0.52, x: 0.5, y: 0.44 } : { scale: 0.72, x: 0.5, y: 0.4 });
  narrow.addEventListener('change', layStage);
  layStage();

  function syncMirror() {
    const layers = {};
    for (const slot of SLOTS) {
      layers[slot] = state.shown[slot] && state.chosen[slot] ? byId(state.chosen[slot]) : null;
    }
    mirror.setLayers(layers);
  }

  $('camera-on').addEventListener('click', () => mirror.start());
  $('camera-off').addEventListener('click', () => {
    mirror.stop();
    $('camera-on').focus();
  });

  /* ----------------------------------------------------------- tracking */

  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem(`level:${k}`);
        return v == null ? d : JSON.parse(v);
      } catch {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(`level:${k}`, JSON.stringify(v));
      } catch {
        /* storage may be unavailable */
      }
    },
  };

  const settingInputs = { model: $('set-model'), cover: $('set-cover'), outline: $('set-outline'), light: $('set-light'), predict: $('set-predict') };
  const saved = store.get('tracking', {});
  for (const [k, el] of Object.entries(settingInputs)) {
    if (saved[k] != null) {
      if (el.type === 'checkbox') el.checked = saved[k];
      else el.value = saved[k];
    }
  }
  function syncTracking() {
    const opts = {};
    for (const [k, el] of Object.entries(settingInputs)) opts[k] = el.type === 'checkbox' ? el.checked : el.value;
    store.set('tracking', opts);
    mirror.configure(opts);
  }
  for (const el of Object.values(settingInputs)) el.addEventListener('change', syncTracking);
  syncTracking();

  // Camera already allowed for this site? Open the mirror straight away.
  navigator.permissions?.query({ name: 'camera' })
    .then((st) => {
      if (st.state === 'granted' || location.hash === '#camera') mirror.start();
    })
    .catch(() => {
      if (location.hash === '#camera') mirror.start();
    });

  /* -------------------------------------------------------- measurements */

  const SIZES = [['XS', 86], ['S', 94], ['M', 102], ['L', 110], ['XL', 118], ['XXL', Infinity]];
  const FIT_WIDTH = { slim: 0.96, regular: 1, relaxed: 1.07 };
  const cm = (m) => (m == null ? '—' : `${Math.round(m * 100)} cm`);
  let measured = store.get('measured', null);
  const inChest = $('in-chest');
  const inHeight = $('in-height');
  const inFit = $('in-fit');
  inChest.value = store.get('chest', '');
  inHeight.value = store.get('height', '');
  inFit.value = store.get('fitStyle', 'regular');

  function renderMeasure() {
    const m = measured;
    const chestEst = m ? m.shoulders * 2.7 : null;
    const heightRaw = m && m.legs ? m.legs / 0.47 : null;
    const heightEst = heightRaw > 1.3 && heightRaw < 2.15 ? heightRaw : null;
    $('m-shoulders').textContent = m ? cm(m.shoulders * 1.2) : '—';
    $('m-chest').textContent = chestEst ? cm(chestEst) : '—';
    $('m-sleeve').textContent = m && m.arm ? cm(m.arm) : '—';
    $('m-torso').textContent = m ? cm(m.torso) : '—';
    $('m-height').textContent = inHeight.value ? `${Math.round(inHeight.value)} cm` : heightEst ? cm(heightEst) : '—';
    const chest = Number(inChest.value) || (chestEst ? chestEst * 100 : 0);
    const size = chest ? SIZES.find(([, max]) => chest < max)[0] : null;
    const fitStyle = inFit.value;
    $('m-size').textContent = size ? `${size}${fitStyle === 'slim' && size !== 'XS' ? ' (slim)' : fitStyle === 'relaxed' ? ' (relaxed)' : ''}` : '—';
    if (size && size !== recommended) {
      recommended = size;
      state.size = size;
      const focus = byId(state.focus);
      if (focus) renderSizes(focus);
    }
    fitInputs.width.value = FIT_WIDTH[fitStyle];
    syncFit();
  }
  for (const [el, key] of [[inChest, 'chest'], [inHeight, 'height'], [inFit, 'fitStyle']]) {
    el.addEventListener('input', () => {
      store.set(key, el.value);
      renderMeasure();
    });
  }

  mirror.onMeasure = (m) => {
    $('measure-btn').disabled = false;
    if (!m) {
      $('measure-status').textContent = 'Couldn’t see you clearly enough. Face the camera with shoulders and hips in view, then try again.';
      return;
    }
    measured = m;
    store.set('measured', m);
    $('measure-status').textContent = `Measured from ${m.samples} frames. These are estimates from a single camera.`;
    renderMeasure();
  };
  $('measure-btn').addEventListener('click', () => {
    if (mirror.mode !== 'live' || mirror.tracking !== 'ready') {
      $('measure-status').textContent = 'Turn on the camera first, then step back into view.';
      return;
    }
    $('measure-btn').disabled = true;
    $('measure-status').textContent = 'Hold still, facing the camera…';
    mirror.startMeasure(4);
  });

  $('turn-left').addEventListener('click', () => mirror.turn(-Math.PI / 4));
  $('turn-right').addEventListener('click', () => mirror.turn(Math.PI / 4));

  /* ----------------------------------------------------- your own photo */

  const uploadStatus = $('upload-status');
  const CUT_NAMES = { rugby: 'rugby shirt', polo: 'polo', tee: 'T-shirt', long: 'long-sleeve tee', shirt: 'button shirt', sweater: 'sweater', jacket: 'jacket' };
  let uploads = 0;

  $('upload-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    uploadStatus.dataset.tone = 'busy';
    uploadStatus.textContent = 'Reading your photo…';
    try {
      const look = await Level.photo.readGarmentPhoto(file);
      uploads += 1;
      const kind = $('upload-cut').value;
      const label = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 40) || `Photo ${uploads}`;
      const product = {
        id: `upload-${Date.now()}`,
        name: label,
        line: 'Your upload',
        category: 'yours',
        slot: 'top',
        kind,
        color: look.color,
        accent: look.accent,
        panel: look.panel,
        cutout: look.cutout,
        price: null,
        material: 'From your photo',
        blurb: `Your photo, fitted to a 3D ${CUT_NAMES[kind]}. The front shows your photo; the sides, back and sleeves take its colour.`,
      };
      PRODUCTS.unshift(product);
      state.chosen.top = product.id;
      state.shown.top = true;
      state.focus = product.id;
      state.rail = 'yours';
      update();
      uploadStatus.dataset.tone = 'ok';
      uploadStatus.textContent = look.keyed
        ? `“${label}” is in your mirror as a ${CUT_NAMES[kind]}. Change the cut above to try another shape.`
        : `“${label}” is in your mirror. The background couldn’t be separated, so the whole photo is used; a plain background works best.`;
    } catch (err) {
      console.error(err);
      uploadStatus.dataset.tone = 'error';
      uploadStatus.textContent = err.message || 'That photo couldn’t be read. Try a JPEG or PNG.';
    }
  });

  $('upload-cut').addEventListener('change', (e) => {
    // Re-cut the uploaded piece that is in the mirror, if there is one.
    const top = byId(state.chosen.top);
    if (!top || top.category !== 'yours') return;
    top.kind = e.target.value;
    top._v = (top._v || 0) + 1;
    top.blurb = top.blurb.replace(/3D [a-z -]+\./, `3D ${CUT_NAMES[top.kind]}.`);
    update();
  });

  $('capture').addEventListener('click', async () => {
    const blob = await mirror.capture();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `level-look-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const btn = $('capture');
    const label = btn.querySelector('span');
    label.textContent = 'Saved';
    setTimeout(() => { label.textContent = 'Take a photo'; }, 1800);
  });

  /* ------------------------------------------------------------ 360 scan */

  const scanUI = {
    overlay: $('scan-overlay'),
    intro: $('scan-intro'),
    live: $('scan-live'),
    done: $('scan-done'),
  };
  let scan = null;
  const scanUrls = [];
  function showScan(part) {
    scanUI.overlay.hidden = !part;
    for (const k of ['intro', 'live', 'done']) scanUI[k].hidden = k !== part;
    room.classList.toggle('is-scanning', part === 'live');
  }
  $('scan-start').addEventListener('click', () => showScan('intro'));
  $('scan-cancel').addEventListener('click', () => showScan(null));
  $('scan-close').addEventListener('click', () => showScan(null));
  $('scan-stop').addEventListener('click', () => scan?.cancel());
  $('scan-go').addEventListener('click', async () => {
    const top = byId(state.chosen.top);
    scan = new Level.Scan(mirror, {
      photos: $('scan-photos').checked,
      product: top?.name,
      onStep: ({ phase, step, index, total, count, seconds }) => {
        if (phase === 'cancelled') return;
        $('scan-progress').textContent = `Step ${index + 1} of ${total}`;
        $('scan-title').textContent = step.title;
        $('scan-hint').textContent = step.hint;
        $('scan-count').textContent = phase === 'prep' ? String(count) : `Hold still… recording${seconds > 4 ? ' — keep turning' : ''}`;
        scanUI.live.dataset.phase = phase;
      },
    });
    showScan('live');
    const result = await scan.run();
    scan = null;
    if (!result) {
      showScan(null);
      return;
    }
    while (scanUrls.length) URL.revokeObjectURL(scanUrls.pop());
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const json = new Blob([JSON.stringify(result.report)], { type: 'application/json' });
    const sheet = await new Promise((r) => result.sheet.toBlob(r, 'image/jpeg', 0.88));
    const save = (id, blob, name) => {
      const url = URL.createObjectURL(blob);
      scanUrls.push(url);
      const a = $(id);
      a.href = url;
      a.download = name;
      return a;
    };
    const sheetLink = save('scan-dl-sheet', sheet, `level-scan-${stamp}.jpg`);
    const jsonLink = save('scan-dl-json', json, `level-scan-${stamp}.json`);
    const s = result.steps;
    const tracked = s.filter((x) => x.trackedShare > 0.6).length;
    const front = s.find((x) => x.id === 'front');
    $('scan-summary').textContent =
      `Tracked in ${tracked} of ${s.length} steps.` +
      (front?.fit.chestRatio ? ` From the front, the garment is ${Math.round(front.fit.chestRatio * 100)}% of your width at the chest.` : '') +
      ' Send both files to whoever is tuning the fit.';
    showScan('done');
    sheetLink.click();
    setTimeout(() => jsonLink.click(), 400);
  });

  const fitInputs = { width: $('fit-width'), length: $('fit-length'), lift: $('fit-lift') };
  function syncFit() {
    mirror.setFit({
      width: Number(fitInputs.width.value),
      length: Number(fitInputs.length.value),
      lift: Number(fitInputs.lift.value),
    });
  }
  for (const input of Object.values(fitInputs)) input.addEventListener('input', syncFit);
  $('fit-reset').addEventListener('click', () => {
    fitInputs.width.value = 1;
    fitInputs.length.value = 1;
    fitInputs.lift.value = 0;
    syncFit();
  });

  /* -------------------------------------------------------------- tools */

  const tools = [...document.querySelectorAll('.tool')];
  function openTool(tool) {
    for (const t of tools) {
      const on = t === tool && t.getAttribute('aria-expanded') !== 'true';
      t.setAttribute('aria-expanded', String(on));
      $(t.getAttribute('aria-controls')).hidden = !on;
    }
  }
  for (const t of tools) t.addEventListener('click', () => openTool(t));
  $('tools').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = tools.find((t) => t.getAttribute('aria-expanded') === 'true');
    if (!open) return;
    openTool(null);
    open.focus();
  });

  /* ------------------------------------------------------- layers and piece */

  const { familyOf } = Level.catalog;
  const shots = Level.shots;
  const CUT_LABELS = {
    polo: 'Polo', rugby: 'Rugby shirt', tee: 'T-shirt', long: 'Long-sleeve tee', shirt: 'Button shirt',
    sweater: 'Crew sweater', quarterzip: 'Quarter-zip', jacket: 'Jacket',
    square: 'Square frame', round: 'Round frame', aviator: 'Aviator', beanie: 'Beanie', cap: 'Cap', bucket: 'Bucket hat',
  };
  const SIZE_LIST = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

  function wear(product, on = true) {
    if (on) {
      state.chosen[product.slot] = product.id;
      state.shown[product.slot] = true;
      state.focus = product.id;
    } else {
      state.shown[product.slot] = false;
    }
    update();
  }

  function renderLayers() {
    const list = $('layer-list');
    list.replaceChildren();
    for (const slot of SLOTS) {
      const product = state.chosen[slot] ? byId(state.chosen[slot]) : null;
      const label = document.createElement('label');
      label.className = 'layer';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = Boolean(product) && state.shown[slot];
      box.disabled = !product;
      box.addEventListener('change', () => {
        state.shown[slot] = box.checked;
        if (box.checked) state.focus = state.chosen[slot];
        update();
      });
      const text = document.createElement('span');
      const kind = document.createElement('small');
      kind.textContent = SLOT_LABELS[slot];
      text.append(kind, product ? product.name : `No ${SLOT_LABELS[slot].toLowerCase()} chosen`);
      label.append(box, text);
      if (product) {
        const sw = document.createElement('span');
        sw.className = 'layer-swatch';
        sw.style.background = swatchFill(product);
        label.append(sw);
      }
      list.append(label);
    }
  }

  function swatchFill(p) {
    if (p.pattern === 'stripe' || p.pattern === 'hoop') return `repeating-linear-gradient(0deg, ${p.color} 0 4px, ${p.accent} 4px 7px)`;
    if (p.pattern === 'pinstripe') return `repeating-linear-gradient(90deg, ${p.color} 0 4px, ${p.accent} 4px 5px)`;
    if (p.pattern === 'gingham' || p.pattern === 'plaid') {
      return `repeating-linear-gradient(0deg, ${p.accent}88 0 3px, transparent 3px 6px), repeating-linear-gradient(90deg, ${p.accent}88 0 3px, ${p.color} 3px 6px)`;
    }
    if (p.trim) return `conic-gradient(from 200deg, ${p.trim} 0 25%, ${p.color} 25%)`;
    return p.color;
  }

  /* A backdrop for each piece, mixed from its own colour: a quiet version of
     the shade opposite it, so navy sits on sand and cream sits on slate. */
  const hexHsl = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    if (!d) return [210, 0, l];
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
  };
  function field(p) {
    const base = p.pattern === 'stripe' || p.pattern === 'hoop' || p.pattern === 'pinstripe' ? p.accent : p.color;
    const [h, s, l] = hexHsl(base);
    const pale = hexHsl(p.color)[2] > 0.68;
    const grey = s < 0.08;
    const hue = grey ? 205 : (h + 180) % 360;
    // Pale cloth needs a deeper wall behind it.
    return pale ? [hue, grey ? 14 : 20, 70] : [hue, grey ? 16 : 26, l < 0.3 ? 80 : 84];
  }
  const css = ([h, s, l], up = 0) => `hsl(${Math.round(h)} ${s}% ${Math.min(96, l + up)}%)`;

  /** Fill `img` with a product picture, or `canvas` with the drawing if there is none. */
  function setPhoto(img, canvas, product, view) {
    const want = (img.dataset.want = `${product.id}|${product._v || 0}|${view}`);
    const flat = () => {
      img.hidden = true;
      if (canvas) {
        canvas.hidden = false;
        requestAnimationFrame(() => renderProduct(canvas, product));
      }
      return false;
    };
    return shots.shot(product, view).then((url) => {
      if (img.dataset.want !== want) return false;
      if (!url) return flat();
      img.onerror = flat;
      img.hidden = false;
      if (canvas) canvas.hidden = true;
      img.src = url;
      return true;
    });
  }
  function picture(product, view, alt = '') {
    const img = document.createElement('img');
    img.alt = alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    const canvas = document.createElement('canvas');
    canvas.hidden = true;
    canvas.setAttribute('aria-hidden', 'true');
    setPhoto(img, canvas, product, view);
    return [img, canvas];
  }

  const VIEW_NAMES = { front: 'front', turn: 'three-quarter', back: 'back' };
  function renderPhotos(product) {
    const wrap = $('piece-photos');
    wrap.style.setProperty('--tint', css(field(product), 5));
    const views = product.slot === 'top' ? ['front', 'turn', 'back'] : ['front'];
    wrap.replaceChildren(...views.map((v) => {
      const f = document.createElement('figure');
      f.append(...picture(product, v, `${product.name}, ${product.colorName || ''} ${VIEW_NAMES[v]} view`));
      return f;
    }));
  }

  /* The flat pattern of the top being worn, painted by the same code that
     dresses you, with each piece cut out along its seams. */
  let patternKey = '';
  async function renderPattern() {
    const top = byId(state.chosen.top);
    const cv = $('pattern-canvas');
    if (!top || patternKey === `${top.id}|${top._v || 0}`) return;
    patternKey = `${top.id}|${top._v || 0}`;
    const key = patternKey;
    try {
      await Level.Wear3D.load();
      const src = await Level.Wear3D.garment(top);
      if (key !== patternKey) return;
      const { meta } = src;
      const art = Level.cloth.paint(top, meta, 2048);
      const s = art.color.width / meta.size[0];
      const P = meta.panels;
      const pieces = [['sleeveL', 1], ['front', 1], ['back', 1], ['sleeveL', -1]];
      const gap = 5;
      const tall = P.front.box[3] - P.front.box[1];
      const cw = pieces.reduce((a, [n]) => a + P[n].box[2] - P[n].box[0] + gap, gap);
      const collar = P.fall || P.band;
      const ch = tall + (collar.box[3] - collar.box[1]) + gap * 3;
      const k = 2000 / cw;
      cv.width = 2000;
      cv.height = Math.round(ch * k);
      const c = cv.getContext('2d');
      c.scale(k, k);
      const lay = (name, x, y, flip) => {
        const p = P[name];
        const [x0, y0, x1, y1] = p.box;
        const w = x1 - x0;
        const h = y1 - y0;
        c.save();
        c.translate(x + (flip < 0 ? w : 0), y);
        c.scale(flip, 1);
        c.beginPath();
        if (p.segs) {
          let first = true;
          for (const seg of Object.values(p.segs)) for (const [px, py] of seg) (first ? c.moveTo(px - x0, y1 - py) : c.lineTo(px - x0, y1 - py), (first = false));
        } else {
          c.rect(0, 0, w, h);
        }
        c.closePath();
        c.save();
        c.shadowColor = 'rgba(0,0,0,0.45)';
        c.shadowBlur = 1.6 * k;
        c.shadowOffsetY = 0.7 * k;
        c.fillStyle = top.color;
        c.fill();
        c.restore();
        c.clip();
        c.drawImage(art.color, (p.x + x0) * s, (p.y - y1) * s, w * s, h * s, 0, 0, w, h);
        c.restore();
      };
      let x = gap;
      for (const [n, f] of pieces) {
        lay(n, x, gap, f);
        x += P[n].box[2] - P[n].box[0] + gap;
      }
      const cwid = collar.box[2] - collar.box[0];
      lay(P.fall ? 'fall' : 'band', (cw - cwid) / 2, tall + gap * 2, 1);
      $('pattern-name').textContent = `your ${(top.name || '').toLowerCase()}`;
    } catch (err) {
      console.warn('Pattern unavailable', err);
      patternKey = '';
    }
  }

  let recommended = null;
  function renderSizes(product) {
    const wrap = $('sizes');
    wrap.replaceChildren();
    const apparel = product.slot === 'top';
    $('size-option').hidden = !apparel;
    if (!apparel) return;
    if (!state.size) state.size = recommended || 'M';
    $('size-note').textContent = recommended ? `We suggest ${recommended} from your measurements` : '';
    for (const size of SIZE_LIST) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'size';
      if (size === recommended) b.classList.add('is-rec');
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(size === state.size));
      b.textContent = size;
      b.addEventListener('click', () => {
        state.size = size;
        renderSizes(product);
      });
      wrap.append(b);
    }
  }

  function renderPiece() {
    const product = byId(state.focus);
    if (!product) return;
    const worn = state.chosen[product.slot] === product.id && state.shown[product.slot];
    const f = field(product);
    room.style.setProperty('--field', css(f));
    room.style.setProperty('--field-hi', css(f, 9));
    for (const id of ['piece-name', 'piece-title']) $(id).textContent = product.style || product.name;
    $('piece-price').textContent = product.price == null ? 'From your photo' : money.format(product.price);
    $('piece-color').textContent = product.colorName || '';
    $('piece-blurb').textContent = product.blurb;
    $('piece-material').textContent = product.material;
    $('piece-cut').textContent = CUT_LABELS[product.kind] || product.kind;
    $('piece-line').textContent = product.line;

    const wearBtn = $('piece-wear');
    wearBtn.textContent = worn ? 'Take it off' : 'Put it on';
    wearBtn.onclick = () => wear(product, !worn);

    // Colour swatches
    const sw = $('swatches');
    sw.replaceChildren();
    for (const v of familyOf(product)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = swatchFill(v);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(v.id === product.id));
      b.setAttribute('aria-label', v.colorName || v.name);
      b.title = v.colorName || v.name;
      b.addEventListener('click', () => {
        // Switching colour swaps what is worn when this style is in the mirror.
        if (worn) wear(v);
        else {
          state.focus = v.id;
          update();
        }
      });
      sw.append(b);
    }

    renderSizes(product);
    renderPhotos(product);
    renderComplete(product);
  }

  /* --------------------------------------------------------------- the rail */

  const railTabs = CATEGORIES.filter((c) => c.id !== 'yours');
  function renderRail() {
    const mine = PRODUCTS.some((p) => p.category === 'yours');
    $('rail-tabs').replaceChildren(...[...railTabs, ...(mine ? [CATEGORIES.find((c) => c.id === 'yours')] : [])].map((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rail-tab';
      b.textContent = c.label;
      b.setAttribute('aria-pressed', String(c.id === state.rail));
      b.addEventListener('click', () => {
        state.rail = c.id;
        renderRail();
        $('rail-list').scrollLeft = 0;
      });
      return b;
    }));
    const list = $('rail-list');
    if (list.dataset.rail !== `${state.rail}${mine ? PRODUCTS.length : ''}`) {
      list.dataset.rail = `${state.rail}${mine ? PRODUCTS.length : ''}`;
      list.replaceChildren(...PRODUCTS.filter((p) => p.category === state.rail).map((p) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'rail-item';
        b.dataset.id = p.id;
        b.style.setProperty('--tint', css(field(p), 6));
        b.setAttribute('aria-label', `${p.name}, ${p.colorName || ''}`);
        b.title = `${p.name}, ${p.colorName || ''}`;
        b.append(...picture(p, 'front'));
        b.addEventListener('click', () => wear(p, !(p.slot !== 'top' && state.chosen[p.slot] === p.id && state.shown[p.slot])));
        li.append(b);
        return li;
      }));
    }
    for (const b of list.querySelectorAll('.rail-item')) {
      const p = byId(b.dataset.id);
      b.setAttribute('aria-pressed', String(Boolean(p) && state.chosen[p.slot] === p.id && state.shown[p.slot]));
    }
  }

  // Two pairs of glasses and two hats that suit the piece's colour.
  function renderComplete(product) {
    const list = $('complete-list');
    list.replaceChildren();
    const pick = (slot) => {
      const options = PRODUCTS.filter((p) => p.slot === slot);
      const seed = [...product.id].reduce((a, c) => a + c.charCodeAt(0), 0);
      const first = seed % options.length;
      return [options[first], options[(first + 1 + (seed % (options.length - 1))) % options.length]];
    };
    const picks = product.slot === 'top' ? [...pick('eyewear').slice(0, 2), ...pick('hat').slice(0, 2)] : PRODUCTS.filter((p) => p.slot === 'top' && p.tag).slice(0, 4);
    for (const p of picks) {
      const on = state.chosen[p.slot] === p.id && state.shown[p.slot];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini';
      b.setAttribute('aria-pressed', String(on));
      const t = document.createElement('span');
      const small = document.createElement('small');
      small.textContent = on ? 'Wearing now' : money.format(p.price);
      t.append(p.style || p.name, small);
      const pic = picture(p, 'front');
      b.append(...pic, t);
      b.addEventListener('click', () => {
        if (on) {
          state.shown[p.slot] = false;
          update();
        } else {
          state.chosen[p.slot] = p.id;
          state.shown[p.slot] = true;
          update();
        }
      });
      list.append(b);
    }
  }

  /* ------------------------------------------------------------- collection */

  // Start work for an element only once it is near the screen.
  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        e.target._onView?.();
      }
    }, { rootMargin: '400px 0px' })
    : null;
  function lazy(el, fn) {
    if (!io) return fn();
    el._onView = fn;
    io.observe(el);
  }

  const styleKey = (p) => p.family || p.id;

  function matches() {
    const q = state.query.trim().toLowerCase();
    const hit = (p) => {
      if (!q) return true;
      const cat = CATEGORIES.find((c) => c.id === p.category).label;
      return `${p.name} ${p.colorName || ''} ${p.line} ${p.material} ${cat} ${p.pattern || ''}`.toLowerCase().includes(q);
    };
    // One card per style; a search picks the colour that matched.
    const seen = new Map();
    for (const p of PRODUCTS) {
      if (!hit(p)) continue;
      const key = styleKey(p);
      if (!seen.has(key)) seen.set(key, p);
    }
    let list = [...seen.values()];
    const counts = { all: list.length };
    for (const c of CATEGORIES) counts[c.id] = list.filter((p) => p.category === c.id).length;
    if (state.category !== 'all') list = list.filter((p) => p.category === state.category);
    if (state.sort === 'new') list = [...list].sort((a, b) => (familyOf(b).some((x) => x.tag === 'New') ? 1 : 0) - (familyOf(a).some((x) => x.tag === 'New') ? 1 : 0));
    if (state.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (state.sort === 'price-asc') list = [...list].sort((a, b) => a.price - b.price);
    if (state.sort === 'price-desc') list = [...list].sort((a, b) => b.price - a.price);
    return { list, counts };
  }

  function renderChips(counts) {
    const chips = $('chips');
    chips.replaceChildren();
    for (const c of [{ id: 'all', label: 'All' }, ...CATEGORIES]) {
      if (!counts[c.id] && c.id === 'yours' && state.category !== 'yours') continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.setAttribute('aria-pressed', String(state.category === c.id));
      btn.textContent = c.label;
      btn.addEventListener('click', () => {
        state.category = c.id;
        state.limit = PAGE_SIZE;
        renderCollection();
      });
      chips.append(btn);
    }
  }

  function card(initial) {
    // If a colour of this style is worn or in focus, show that one.
    const family = familyOf(initial);
    let product = family.find((p) => state.chosen[p.slot] === p.id && state.shown[p.slot]) || family.find((p) => p.id === state.focus) || initial;
    const li = document.createElement('li');
    li.className = 'card';
    li.innerHTML = `<div class="card-figure"><canvas hidden aria-hidden="true"></canvas><img class="view-front" alt="" loading="lazy" decoding="async"><img class="view-turn" alt="" loading="lazy" decoding="async">
      <button class="card-open" type="button"></button><span class="card-tag"></span><button class="btn btn-solid card-try" type="button"></button></div>
      <h3></h3><p class="card-sub"><span></span><span></span></p><div class="card-dots"></div>`;
    const q = (sel) => li.querySelector(sel);
    const [figure, canvas, front, turn, open, tag, tryBtn, name, sub, dots] =
      ['.card-figure', 'canvas', '.view-front', '.view-turn', '.card-open', '.card-tag', '.card-try', 'h3', '.card-sub', '.card-dots'].map(q);

    function paint() {
      const worn = state.chosen[product.slot] === product.id && state.shown[product.slot];
      figure.style.setProperty('--tint', css(field(product), 5));
      name.textContent = product.style || product.name;
      sub.children[0].textContent = product.colorName || product.material;
      sub.children[1].textContent = money.format(product.price);
      tag.textContent = worn ? 'Wearing now' : product.tag || '';
      open.setAttribute('aria-label', `See ${product.name}, ${product.colorName || ''}`);
      open.onclick = () => {
        state.focus = product.id;
        update();
        $('piece').scrollIntoView({ behavior: 'smooth' });
      };
      tryBtn.textContent = worn ? 'Take off' : 'Put on';
      tryBtn.setAttribute('aria-label', worn ? `Take ${product.name} off` : `Put ${product.name} on in the mirror`);
      tryBtn.dataset.id = product.id;
      tryBtn.onclick = () => {
        wear(product, !worn);
        if (!worn) $('studio').scrollIntoView({ behavior: 'smooth' });
        else document.querySelector(`.card-try[data-id="${product.id}"]`)?.focus();
      };
      setPhoto(front, canvas, product, 'front');
      if (product.slot === 'top') setPhoto(turn, null, product, 'turn').then((ok) => front.classList.toggle('has-alt', ok));
      else turn.hidden = true;
      for (const d of dots.querySelectorAll('button')) d.setAttribute('aria-current', String(d.dataset.id === product.id));
    }

    if (family.length > 1) {
      for (const v of family.slice(0, 7)) {
        const d = document.createElement('button');
        d.type = 'button';
        const dot = document.createElement('i');
        dot.style.background = swatchFill(v);
        d.append(dot);
        d.dataset.id = v.id;
        d.setAttribute('aria-label', v.colorName || v.name);
        d.title = v.colorName || v.name;
        d.addEventListener('click', () => {
          product = v;
          paint();
        });
        dots.append(d);
      }
      if (family.length > 7) {
        const more = document.createElement('small');
        more.textContent = `+${family.length - 7}`;
        dots.append(more);
      }
    }
    paint();
    return li;
  }

  function renderCollection() {
    const { list, counts } = matches();
    renderChips(counts);

    const visible = list.slice(0, state.limit);
    const grid = $('grid');
    grid.replaceChildren(...visible.map(card));

    const total = list.reduce((n, p) => n + familyOf(p).length, 0);
    $('result-count').textContent = `${list.length} ${list.length === 1 ? 'style' : 'styles'} · ${total} pieces`;
    $('empty').hidden = list.length > 0;
    const more = $('show-more');
    const rest = list.length - visible.length;
    more.hidden = rest <= 0;
    more.textContent = `Show ${Math.min(rest, PAGE_SIZE)} more`;
  }

  $('search').addEventListener('input', (e) => {
    state.query = e.target.value;
    // A search looks across the whole collection, not just the open category.
    if (state.query.trim()) state.category = 'all';
    state.limit = PAGE_SIZE;
    renderCollection();
  });
  $('sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderCollection();
  });
  $('show-more').addEventListener('click', () => {
    state.limit += PAGE_SIZE;
    renderCollection();
  });
  $('clear-search').addEventListener('click', () => {
    state.query = '';
    state.category = 'all';
    $('search').value = '';
    renderCollection();
    $('search').focus();
  });

  /* ------------------------------------------------------------------- boot */

  function update() {
    syncMirror();
    renderLayers();
    renderPiece();
    renderRail();
    renderCollection();
    if (patternSeen) renderPattern();
  }

  let patternSeen = false;
  update();
  syncFit();
  renderMeasure();
  lazy($('pattern-canvas'), () => {
    patternSeen = true;
    renderPattern();
  });

})((window.Level = window.Level || {}));
