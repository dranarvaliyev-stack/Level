(function (Level) {
  'use strict';

  // Turn a photo of a garment into something the 3D mirror can wear.
  //
  // Works best with a front-on product shot or flat-lay on a plain background:
  // the background is keyed out from the photo's border colour, the torso is
  // cropped from the middle of the garment, and its average colour dresses the
  // sleeves, sides and back. Everything happens in the browser.

  const MAX = 900;

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('That file could not be read as an image.'));
      };
      img.src = url;
    });
  }

  const hex = (r, g, b) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

  /**
   * @param {File} file
   * @returns {Promise<{color: string, accent: string, panel: HTMLCanvasElement, cutout: HTMLCanvasElement}>}
   */
  async function readGarmentPhoto(file) {
    const img = await loadImage(file);
    const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;

    // Background: the average of an outer frame of pixels.
    const band = Math.max(2, Math.round(Math.min(w, h) * 0.03));
    let br = 0;
    let bg = 0;
    let bb = 0;
    let bn = 0;
    let transparent = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x >= band && x < w - band && y >= band && y < h - band) continue;
        const i = (y * w + x) * 4;
        if (px[i + 3] < 20) {
          transparent++;
          continue;
        }
        br += px[i];
        bg += px[i + 1];
        bb += px[i + 2];
        bn++;
      }
    }
    const useAlpha = transparent > bn;
    if (bn) {
      br /= bn;
      bg /= bn;
      bb /= bn;
    }

    // Foreground mask.
    const mask = new Uint8Array(w * h);
    let fg = 0;
    for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
      const on = useAlpha
        ? px[p + 3] > 40
        : px[p + 3] > 40 && Math.hypot(px[p] - br, px[p + 1] - bg, px[p + 2] - bb) > 38;
      mask[i] = on ? 1 : 0;
      fg += mask[i];
    }
    const keyed = fg > mask.length * 0.04 && fg < mask.length * 0.95;
    if (!keyed) mask.fill(1);

    // Bounding box, ignoring stray rows and columns.
    const rowCount = new Uint32Array(h);
    const colCount = new Uint32Array(w);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (mask[y * w + x]) {
          rowCount[y]++;
          colCount[x]++;
        }
      }
    }
    const firstAbove = (arr, min) => arr.findIndex((v) => v > min);
    const lastAbove = (arr, min) => {
      for (let i = arr.length - 1; i >= 0; i--) if (arr[i] > min) return i;
      return -1;
    };
    let x0 = firstAbove(colCount, h * 0.015);
    let x1 = lastAbove(colCount, h * 0.015);
    let y0 = firstAbove(rowCount, w * 0.015);
    let y1 = lastAbove(rowCount, w * 0.015);
    if (x0 < 0 || x1 <= x0 || y0 < 0 || y1 <= y0) {
      x0 = 0;
      x1 = w - 1;
      y0 = 0;
      y1 = h - 1;
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;

    // Torso: the middle of the garment, leaving the sleeves out.
    const cx = (x0 + x1) / 2;
    const tw = keyed ? Math.min(bw, Math.max(bw * 0.6, bh * 0.62)) : bw;
    const tx0 = Math.max(0, Math.round(cx - tw / 2));
    const tx1 = Math.min(w - 1, Math.round(cx + tw / 2));

    // Garment colour: average of the torso's foreground pixels.
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let y = y0 + Math.round(bh * 0.2); y <= y1 - Math.round(bh * 0.1); y += 2) {
      for (let x = tx0; x <= tx1; x += 2) {
        const i = y * w + x;
        if (!mask[i]) continue;
        r += px[i * 4];
        g += px[i * 4 + 1];
        b += px[i * 4 + 2];
        n++;
      }
    }
    if (!n) n = 1;
    const avg = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
    const color = hex(...avg);
    const accent = hex(...avg.map((v) => Math.round(v * 0.82)));

    // Cut-out (for the thumbnail) and front panel (background filled with the
    // garment colour, for the 3D texture).
    const cut = new ImageData(bw, bh);
    const panelData = new ImageData(tx1 - tx0 + 1, bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const si = (y + y0) * w + (x + x0);
        const di = (y * bw + x) * 4;
        cut.data[di] = px[si * 4];
        cut.data[di + 1] = px[si * 4 + 1];
        cut.data[di + 2] = px[si * 4 + 2];
        cut.data[di + 3] = mask[si] ? 255 : 0;
      }
      for (let x = 0; x < panelData.width; x++) {
        const si = (y + y0) * w + (x + tx0);
        const di = (y * panelData.width + x) * 4;
        const on = mask[si];
        panelData.data[di] = on ? px[si * 4] : avg[0];
        panelData.data[di + 1] = on ? px[si * 4 + 1] : avg[1];
        panelData.data[di + 2] = on ? px[si * 4 + 2] : avg[2];
        panelData.data[di + 3] = 255;
      }
    }
    const toCanvas = (imageData) => {
      const c = document.createElement('canvas');
      c.width = imageData.width;
      c.height = imageData.height;
      c.getContext('2d').putImageData(imageData, 0, 0);
      return c;
    };

    return { color, accent, panel: toCanvas(panelData), cutout: toCanvas(cut), keyed };
  }

  Level.photo = { readGarmentPhoto };
})((window.Level = window.Level || {}));
