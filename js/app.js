(function (Level) {
  'use strict';

  const { CATEGORIES, PRODUCTS, SLOT_LABELS, byId } = Level.catalog;
  const { renderProduct } = Level.garments;
  const { Mirror } = Level;

  const PAGE_SIZE = 12;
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
  const CUT_NAMES = { polo: 'polo', tee: 'T-shirt', long: 'long-sleeve tee', shirt: 'button shirt', sweater: 'sweater', jacket: 'jacket' };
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

  /* ------------------------------------------------------- layers and piece */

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
      list.append(label);
    }
  }

  function renderPiece() {
    const product = byId(state.focus);
    if (!product) return;
    const worn = state.chosen[product.slot] === product.id && state.shown[product.slot];
    $('piece-slot').textContent = worn ? 'In the mirror' : 'Chosen, not shown';
    $('piece-name').textContent = product.name;
    $('piece-blurb').textContent = product.blurb;
    $('piece-material').textContent = product.material;
    $('piece-line').textContent = product.line;
    $('piece-price').textContent = money.format(product.price);
    renderProduct($('piece-canvas'), product);

    const top = state.shown.top && state.chosen.top ? byId(state.chosen.top) : null;
    const first = top || SLOTS.map((s) => (state.shown[s] && state.chosen[s] ? byId(state.chosen[s]) : null)).find(Boolean);
    $('stage-name').textContent = first ? first.name : 'Nothing selected yet';
  }

  function wornProducts() {
    return SLOTS.filter((s) => state.shown[s] && state.chosen[s]).map((s) => byId(state.chosen[s]));
  }

  /* ------------------------------------------------------------- collection */

  function matches() {
    const q = state.query.trim().toLowerCase();
    let list = PRODUCTS.filter((p) => {
      if (!q) return true;
      const cat = CATEGORIES.find((c) => c.id === p.category).label;
      return `${p.name} ${p.line} ${p.material} ${cat}`.toLowerCase().includes(q);
    });
    const counts = { all: list.length };
    for (const c of CATEGORIES) counts[c.id] = list.filter((p) => p.category === c.id).length;
    if (state.category !== 'all') list = list.filter((p) => p.category === state.category);
    if (state.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (state.sort === 'price-asc') list = [...list].sort((a, b) => a.price - b.price);
    if (state.sort === 'price-desc') list = [...list].sort((a, b) => b.price - a.price);
    return { list, counts };
  }

  function renderChips(counts) {
    const chips = $('chips');
    chips.replaceChildren();
    for (const c of [{ id: 'all', label: 'All pieces' }, ...CATEGORIES]) {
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

  function card(product) {
    const worn = state.chosen[product.slot] === product.id && state.shown[product.slot];
    const li = document.createElement('li');
    li.className = 'card';
    if (worn) li.classList.add('is-worn');

    const figure = document.createElement('div');
    figure.className = 'card-figure';
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    figure.append(canvas);

    const line = document.createElement('p');
    line.className = 'card-line';
    line.textContent = product.line;
    const name = document.createElement('h3');
    name.textContent = product.name;
    const meta = document.createElement('p');
    meta.className = 'card-meta';
    meta.textContent = product.material;

    const foot = document.createElement('div');
    foot.className = 'card-foot';
    const price = document.createElement('span');
    price.className = 'card-price';
    price.textContent = money.format(product.price);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = worn ? 'btn btn-worn' : 'btn btn-soft';
    btn.textContent = worn ? 'In your mirror ✓' : 'Try in mirror';
    btn.setAttribute('aria-pressed', String(worn));
    btn.setAttribute('aria-label', worn ? `${product.name}, in your mirror. Remove` : `Try ${product.name} in the mirror`);
    btn.dataset.id = product.id;
    btn.addEventListener('click', () => {
      if (worn) {
        state.shown[product.slot] = false;
      } else {
        state.chosen[product.slot] = product.id;
        state.shown[product.slot] = true;
        state.focus = product.id;
      }
      update();
      // Rendering rebuilds the grid; keep keyboard focus on the same card.
      document.querySelector(`.card button[data-id="${product.id}"]`)?.focus();
    });
    foot.append(price, btn);

    li.append(figure, line, name, meta, foot);
    return { li, canvas };
  }

  function renderCollection() {
    const { list, counts } = matches();
    renderChips(counts);

    const visible = list.slice(0, state.limit);
    const grid = $('grid');
    grid.replaceChildren();
    const drawings = [];
    for (const product of visible) {
      const { li, canvas } = card(product);
      grid.append(li);
      drawings.push([canvas, product]);
    }
    for (const [canvas, product] of drawings) renderProduct(canvas, product);

    $('result-count').textContent =
      `${list.length} ${list.length === 1 ? 'piece' : 'pieces'} · ${visible.length} shown`;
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

  // Thumbnails are canvases sized from CSS, so redraw when the layout changes.
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      renderPiece();
      renderCollection();
    }, 150);
  });
  document.fonts?.ready.then(() => renderPiece());
})((window.Level = window.Level || {}));
