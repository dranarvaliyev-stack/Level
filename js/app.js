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
    chosen: { top: 'heritage-polo-navy', eyewear: 'tortoise-square', hat: null },
    shown: { top: true, eyewear: false, hat: false },
    focus: 'heritage-polo-navy', // piece described in the side panel
    category: 'all',
    query: '',
    sort: 'featured',
    limit: PAGE_SIZE,
    size: null,
  };

  /* ----------------------------------------------------------------- mirror */

  const stage = $('stage');
  const statusEl = $('mirror-status');

  const mirror = new Mirror($('mirror-canvas'), ({ mode, message, tone }) => {
    statusEl.textContent = message;
    statusEl.dataset.tone = tone;
    stage.dataset.mode = mode;
    $('stage-idle').hidden = mode === 'live';
    $('stage-live').hidden = mode !== 'live';
    $('camera-on').disabled = mode === 'starting';
  });
  $('piece-camera').addEventListener('click', () => {
    if (mirror.mode === 'idle') mirror.start();
  });

  Level.mirror = mirror;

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

  const settingInputs = { model: $('set-model'), outline: $('set-outline'), light: $('set-light'), predict: $('set-predict') };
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
    const label = btn.lastChild;
    label.textContent = ' Saved to your device';
    setTimeout(() => { label.textContent = ' Capture still'; }, 1800);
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
    stage.classList.toggle('is-scanning', part === 'live');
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

  /* -------------------------------------------------------------- tabs */

  const tabs = [...document.querySelectorAll('.tab')];
  function selectTab(tab) {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    }
  }
  tabs.forEach((tab, i) => {
    tab.tabIndex = i ? -1 : 0;
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      const next = tabs[(i + d + tabs.length) % tabs.length];
      selectTab(next);
      next.focus();
    });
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

  // Image for an <img>, from the 3D renderer; falls back to the flat drawing.
  function setRender(img, product, view, urgent, onDone) {
    img.dataset.want = `${product.id}|${product._v || 0}|${view}`;
    if (product.slot !== 'top' || !shots) return onDone?.(false);
    shots.shot(product, view, urgent).then((url) => {
      if (img.dataset.want !== `${product.id}|${product._v || 0}|${view}`) return;
      if (url) {
        img.src = url;
        img.classList.add('is-on');
      }
      onDone?.(Boolean(url));
    });
  }

  let galleryView = 'front';
  const VIEW_NAMES = { front: 'Front', turn: 'Three-quarter', side: 'Side', back: 'Back' };

  function renderGallery(product) {
    const main = $('gallery-main');
    const box = main.parentElement;
    const thumbs = $('gallery-thumbs');
    thumbs.replaceChildren();
    box.classList.remove('has-render');
    main.removeAttribute('src');
    main.alt = `${product.name}, ${VIEW_NAMES[galleryView].toLowerCase()} view`;
    renderProduct($('piece-canvas'), product);
    if (product.slot !== 'top' || product.category === 'yours') {
      thumbs.hidden = true;
      return;
    }
    thumbs.hidden = false;
    setRender(main, product, galleryView, true, (ok) => box.classList.toggle('has-render', ok));
    for (const view of ['front', 'turn', 'side', 'back']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(view === galleryView));
      b.setAttribute('aria-label', `${VIEW_NAMES[view]} view`);
      const im = document.createElement('img');
      im.alt = '';
      b.append(im);
      setRender(im, product, view, false);
      b.addEventListener('click', () => {
        galleryView = view;
        renderGallery(product);
      });
      thumbs.append(b);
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
    $('size-note').textContent = recommended ? `· We suggest ${recommended} from your measurements` : '· Measure yourself in the mirror for a suggestion';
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
    $('piece-line').textContent = product.line;
    $('piece-name').textContent = product.style || product.name;
    $('piece-price').textContent = money.format(product.price);
    const tag = $('piece-tag');
    tag.hidden = !product.tag;
    tag.textContent = product.tag || '';
    $('piece-color').textContent = product.colorName || '';
    $('piece-blurb').textContent = product.blurb;
    $('piece-material').textContent = product.material;
    $('piece-cut').textContent = CUT_LABELS[product.kind] || product.kind;
    $('piece-line-2').textContent = product.line;

    const wearBtn = $('piece-wear');
    wearBtn.textContent = worn ? 'In your mirror ✓' : 'Try it on';
    wearBtn.setAttribute('aria-pressed', String(worn));
    wearBtn.onclick = () => wear(product, !worn);
    $('piece-slot').textContent = worn
      ? `Showing in the mirror as your ${SLOT_LABELS[product.slot].toLowerCase()}. Press again to take it off.`
      : `Not in the mirror yet. It will replace your current ${SLOT_LABELS[product.slot].toLowerCase()}.`;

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
    renderGallery(product);
    renderComplete(product);

    const top = state.shown.top && state.chosen.top ? byId(state.chosen.top) : null;
    const first = top || SLOTS.map((s) => (state.shown[s] && state.chosen[s] ? byId(state.chosen[s]) : null)).find(Boolean);
    $('stage-name').textContent = first ? first.name : 'nothing yet';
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
      const c = document.createElement('canvas');
      c.setAttribute('aria-hidden', 'true');
      const t = document.createElement('span');
      const small = document.createElement('small');
      small.textContent = on ? 'In your mirror' : `${money.format(p.price)} · Try on`;
      t.append(p.style || p.name, small);
      b.append(c, t);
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
      requestAnimationFrame(() => renderProduct(c, p));
    }
  }

  function wornProducts() {
    return SLOTS.filter((s) => state.shown[s] && state.chosen[s]).map((s) => byId(state.chosen[s]));
  }

  /* -------------------------------------------------------- category tiles */

  const TILES = [
    { category: 'polos', title: 'Polos & rugby', hero: 'rugby-navy-green', bg: '#dfe3dc' },
    { category: 'shirts', title: 'Shirting', hero: 'gingham-blue', bg: '#e1e6ee' },
    { category: 'sweaters', title: 'Knitwear', hero: 'cricket-cable', bg: '#ece4d4' },
    { category: 'jackets', title: 'Outerwear', hero: 'stone-harrington', bg: '#e6e0d6' },
  ];
  function renderTiles() {
    const row = $('tile-row');
    row.replaceChildren();
    for (const t of TILES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile';
      b.style.background = `radial-gradient(90% 70% at 50% 35%, #faf7f1, ${t.bg})`;
      const img = document.createElement('img');
      img.alt = '';
      const title = document.createElement('b');
      title.textContent = t.title;
      const n = PRODUCTS.filter((p) => p.category === t.category).length;
      const small = document.createElement('small');
      small.textContent = `${n} pieces`;
      b.append(img, title, small);
      b.addEventListener('click', () => {
        state.category = t.category;
        state.limit = PAGE_SIZE;
        renderCollection();
        $('collection').scrollIntoView({ behavior: 'smooth' });
      });
      row.append(b);
      const hero = byId(t.hero);
      if (hero) lazy(b, () => setRender(img, hero, 'turn', false));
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
      const n = document.createElement('span');
      n.className = 'chip-count';
      n.textContent = counts[c.id];
      btn.append(c.label, n);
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

    const figure = document.createElement('div');
    figure.className = 'card-figure';
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const front = document.createElement('img');
    front.className = 'view-front';
    front.alt = '';
    const turn = document.createElement('img');
    turn.className = 'view-turn';
    turn.alt = '';
    const tag = document.createElement('span');
    tag.className = 'card-tag';
    const tryBtn = document.createElement('button');
    tryBtn.type = 'button';
    tryBtn.className = 'btn btn-ink btn-sm card-try';
    figure.append(canvas, front, turn, tag, tryBtn);

    const line = document.createElement('p');
    line.className = 'card-line';
    const name = document.createElement('h3');
    const sub = document.createElement('p');
    sub.className = 'card-sub';
    const colour = document.createElement('span');
    const price = document.createElement('span');
    price.className = 'card-price';
    sub.append(colour, price);
    const dots = document.createElement('div');
    dots.className = 'card-dots';

    function paint(loadImages) {
      const worn = state.chosen[product.slot] === product.id && state.shown[product.slot];
      li.classList.toggle('is-worn', worn);
      line.textContent = product.line;
      name.textContent = product.style || product.name;
      colour.textContent = product.colorName || product.material;
      price.textContent = money.format(product.price);
      const label = worn ? 'In your mirror' : product.tag;
      tag.hidden = !label;
      tag.textContent = label || '';
      tag.classList.toggle('is-worn', worn);
      tryBtn.textContent = worn ? 'In your mirror ✓' : 'Try it on';
      tryBtn.title = worn ? 'Take it off' : '';
      tryBtn.setAttribute('aria-label', worn ? `${product.name}, in your mirror. Take it off` : `Try ${product.name} on in the mirror`);
      tryBtn.dataset.id = product.id;
      tryBtn.onclick = (e) => {
        e.stopPropagation();
        wear(product, !worn);
        document.querySelector(`.card-try[data-id="${product.id}"]`)?.focus();
      };
      figure.onclick = () => {
        state.focus = product.id;
        update();
        $('studio').scrollIntoView({ behavior: 'smooth' });
      };
      for (const d of dots.querySelectorAll('button')) d.setAttribute('aria-current', String(d.dataset.id === product.id));
      if (loadImages) loadImgs();
    }

    function loadImgs() {
      front.classList.remove('is-on');
      turn.classList.remove('is-on');
      figure.classList.remove('has-render');
      renderProduct(canvas, product);
      if (product.slot !== 'top' || product.category === 'yours') return;
      setRender(front, product, 'front', false, (ok) => {
        if (!ok) return;
        figure.classList.add('has-render');
        setRender(turn, product, 'turn', false, (ok2) => {
          front.classList.toggle('has-alt', ok2);
          turn.classList.remove('is-on');
        });
      });
    }

    if (family.length > 1) {
      for (const v of family.slice(0, 6)) {
        const d = document.createElement('button');
        d.type = 'button';
        d.style.background = swatchFill(v);
        d.dataset.id = v.id;
        d.setAttribute('aria-label', `${v.colorName || v.name}`);
        d.title = v.colorName || v.name;
        d.addEventListener('click', () => {
          product = v;
          paint(true);
        });
        dots.append(d);
      }
      if (family.length > 6) {
        const more = document.createElement('small');
        more.textContent = `+${family.length - 6}`;
        dots.append(more);
      }
    }

    li.append(figure, line, name, sub, dots);
    paint(false);
    // The flat drawing shows at once; the 3D render replaces it near the screen.
    requestAnimationFrame(() => renderProduct(canvas, product));
    lazy(li, () => loadImgs());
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

    const worn = wornProducts();
    $('now-list').textContent = worn.length ? worn.map((p) => p.name).join(' · ') : 'Nothing yet';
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
    renderCollection();
  }

  update();
  syncFit();
  renderMeasure();
  renderTiles();

  // Thumbnails are canvases sized from CSS, so redraw when the layout changes.
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      renderProduct($('piece-canvas'), byId(state.focus));
    }, 150);
  });
  document.fonts?.ready.then(() => renderPiece());
})((window.Level = window.Level || {}));
