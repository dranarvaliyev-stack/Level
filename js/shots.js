(function (Level) {
  'use strict';

  // Product pictures. The catalogue's tops were photographed once with a path
  // tracer (tools/drape/shoot.py) and are plain image files. A top made from a
  // visitor's own photo has no such picture, so it is rendered here on demand.

  const VIEWS = { front: 0.2, turn: 0.9, back: Math.PI + 0.2 };
  const SIZE = 720;
  const cache = new Map();
  let wear = null;
  let queue = Promise.resolve();

  function render(product, view) {
    const key = `${product.id}|${product._v || 0}|${view}`;
    if (!cache.has(key)) {
      const job = (queue = queue.catch(() => {}).then(async () => {
        await Level.Wear3D.load();
        wear ??= new Level.Wear3D({ texture: 2048, shadow: 1024 });
        await wear.setProduct(product);
        const body = Level.demoBody(SIZE, SIZE, 0, VIEWS[view], false, { scale: 0.92, x: 0.5, y: 0.2 });
        const gl = wear.render(body, SIZE, SIZE, { time: 0, hollow: true });
        const out = document.createElement('canvas');
        out.width = out.height = SIZE;
        out.getContext('2d').drawImage(gl, 0, 0);
        return out.toDataURL('image/webp', 0.9);
      }));
      job.catch(() => cache.delete(key));
      cache.set(key, job);
    }
    return cache.get(key);
  }

  /** A picture of `product` from 'front', 'turn' or 'back'; null if there is none. */
  function shot(product, view = 'front') {
    if (!product) return Promise.resolve(null);
    if (product.slot !== 'top') return Promise.resolve(`assets/shop/${product.id}-front.webp`);
    if (product.category !== 'yours') return Promise.resolve(`assets/shop/${product.id}-${view}.webp`);
    return render(product, view).catch(() => null);
  }

  Level.shots = { shot, VIEWS };
})((window.Level = window.Level || {}));
