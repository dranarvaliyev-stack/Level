(function (Level) {
  'use strict';

  // Fabric. Every garment is painted flat, onto its own pattern pieces, before
  // it is worn: stripes run true along each piece and break at the seams, and
  // stitching follows the cut edges. All sizes here are real centimetres.
  //
  // Each paint job makes two canvases: colour, and height (what stands proud of
  // the cloth: ribs, seams, plackets, buttons), which becomes a normal map.

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shade(hex, amt) {
    const target = amt > 0 ? 255 : 0;
    const k = Math.min(1, Math.abs(amt));
    const [r, g, b] = hexToRgb(hex).map((v) => Math.round(v + (target - v) * k));
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  }
  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }
  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // What the cloth is made of: surface relief, and how it takes light.
  const CLOTH = {
    jersey: { rough: 0.92, sheen: 0.35, micro: 0.5 },
    pique: { rough: 0.9, sheen: 0.35, micro: 0.5 },
    weave: { rough: 0.78, sheen: 0.22, micro: 0.55 },
    flannel: { rough: 1, sheen: 0.8, micro: 0.5 },
    knit: { rough: 1, sheen: 0.75, micro: 1.1 },
    fine: { rough: 0.96, sheen: 0.55, micro: 0.7 },
    fleece: { rough: 1, sheen: 0.9, micro: 0.8 },
    twill: { rough: 0.84, sheen: 0.2, micro: 0.8 },
    waxed: { rough: 0.62, sheen: 0.1, micro: 0.45 },
    nylon: { rough: 0.42, sheen: 0.15, micro: 0.3 },
  };

  function clothOf(product) {
    const m = `${product.material || ''}`.toLowerCase();
    const k = product.kind;
    if (/fleece/.test(m) && k === 'jacket') return 'fleece';
    if (/nylon/.test(m)) return 'nylon';
    if (/waxed/.test(m)) return 'waxed';
    if (/flannel/.test(m)) return 'flannel';
    if (k === 'polo') return 'pique';
    if (k === 'jacket') return 'twill';
    if (k === 'shirt') return 'weave';
    if (k === 'sweater') return product.knit === 'fleece' ? 'jersey' : /merino|fine/.test(m) ? 'fine' : 'knit';
    if (k === 'quarterzip') return 'fine';
    return 'jersey';
  }

  const tiles = new Map();
  /** A seamless grey height tile; `cm` is the size it covers. */
  function reliefTile(kind, px) {
    const key = `${kind}|${Math.round(px * 10)}`;
    if (tiles.has(key)) return tiles.get(key);
    const spec = {
      jersey: [1.2, (x, y) => 0.5 + 0.5 * Math.cos(2 * Math.PI * (x * 8)) * (0.7 + 0.3 * Math.cos(2 * Math.PI * y * 10))],
      pique: [1.6, (x, y) => {
        const gy = y * 4;
        const r = Math.floor(gy);
        const dx = ((x * 4 + (r % 2) * 0.5) % 1) - 0.5;
        const dy = (gy % 1) - 0.5;
        return Math.min(1, Math.hypot(dx, dy) * 2);
      }],
      weave: [1, (x, y) => ((Math.floor(x * 10) + Math.floor(y * 10)) % 2 ? Math.sin(Math.PI * ((x * 10) % 1)) : Math.sin(Math.PI * ((y * 10) % 1)))],
      flannel: [1.4, (x, y) => 0.5 + 0.5 * Math.sin(2 * Math.PI * (x * 9 + y * 9))],
      knit: [2.4, (x, y) => {
        const gx = (x * 5) % 1;
        const v = ((y * 7) % 1) * 0.9 + Math.abs(gx - 0.5) * 1.1;
        const loop = Math.abs(((v % 1) + 1) % 1 - 0.5) * 2;
        return Math.pow(Math.sin(Math.PI * gx), 0.6) * (0.55 + 0.45 * loop);
      }],
      fine: [1.6, (x, y) => {
        const gx = (x * 7) % 1;
        const v = (y * 9) % 1;
        return Math.pow(Math.sin(Math.PI * gx), 0.7) * (0.75 + 0.25 * Math.abs(v - 0.5) * 2);
      }],
      fleece: [3, (x, y) => {
        const s = (a, b, c) => Math.sin(2 * Math.PI * (a * x + b * y) + c);
        return 0.5 + 0.17 * s(7, 3, 0) + 0.15 * s(-4, 9, 1) + 0.13 * s(11, -6, 2) + 0.1 * s(5, 14, 3);
      }],
      twill: [1.2, (x, y) => 0.5 + 0.5 * Math.sin(2 * Math.PI * (x * 8 + y * 8))],
      waxed: [2.5, (x, y) => 0.5 + 0.2 * Math.sin(2 * Math.PI * (x * 14 + y * 14)) + 0.2 * Math.sin(2 * Math.PI * (3 * x - 2 * y)) * Math.sin(2 * Math.PI * (2 * x + 3 * y))],
      nylon: [0.8, (x, y) => 0.5 + 0.5 * Math.sin(2 * Math.PI * (x * 7 + y * 7))],
    }[kind];
    const [cm, f] = spec;
    const size = Math.max(16, Math.round(cm * px));
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = 128 + (f(x / size, y / size) - 0.5) * 26 * CLOTH[kind].micro;
        const i = (y * size + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    tiles.set(key, cv);
    return cv;
  }

  let fleck = null;
  function fleckTile() {
    if (fleck) return fleck;
    fleck = document.createElement('canvas');
    fleck.width = fleck.height = 256;
    const c = fleck.getContext('2d');
    const r = rng(5);
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.055)' : 'rgba(255,255,255,0.055)';
      c.fillRect(r() * 256, r() * 256, 1 + r() * 2.2, 1);
    }
    return fleck;
  }

  /**
   * Paint `product` onto the pattern of `meta` (see tools/drape/export.py).
   * Returns { color, height, cloth }.
   */
  function paint(product, meta, texSize) {
    const [CW, CH] = meta.size;
    const s = texSize / Math.max(CW, CH);
    const W = Math.round(CW * s);
    const H = Math.round(CH * s);
    const make = () => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      return [c, c.getContext('2d')];
    };
    const [color, C] = make();
    const [height, Z] = make();
    const kind = clothOf(product);
    const sp = meta.spec;
    const base = product.color;
    const accent = product.accent || shade(base, -0.2);
    const trim = product.trim || null;
    const lum = luminance(base);
    const dark = lum < 0.35;
    const thread = product.contrastStitch || (dark ? shade(base, 0.28) : shade(base, -0.24));
    const P = meta.panels;
    const names = Object.keys(P).filter((n) => n !== 'sleeveR');

    // Work in panel centimetres: x to the wearer's left, y up.
    const on = (name, ctx, fn, clip = true) => {
      const p = P[name];
      if (!p) return;
      const [x0, y0, x1, y1] = p.box;
      ctx.save();
      ctx.setTransform(s, 0, 0, -s, p.x * s, p.y * s);
      if (clip) {
        ctx.beginPath();
        ctx.rect(x0 - 0.5, y0 - 0.5, x1 - x0 + 1, y1 - y0 + 1);
        ctx.clip();
      }
      fn(ctx, p, x0, y0, x1, y1);
      ctx.restore();
    };
    const both = (name, fn) => {
      on(name, C, (c, ...a) => fn(c, false, ...a));
      on(name, Z, (c, ...a) => fn(c, true, ...a));
    };
    const poly = (ctx, pts) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    };
    /** A cut edge moved `d` cm into the piece. */
    const inset = (seg, d) =>
      seg.map((q, i) => {
        const a = seg[Math.max(0, i - 1)];
        const b = seg[Math.min(seg.length - 1, i + 1)];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [q[0] - ((b[1] - a[1]) / l) * d, q[1] + ((b[0] - a[0]) / l) * d];
      });

    /* ------------------------------------------------ cloth and pattern */

    C.fillStyle = base;
    C.fillRect(0, 0, W, H);
    const rel = reliefTile(kind, s);
    Z.fillStyle = Z.createPattern(rel, 'repeat');
    Z.fillRect(0, 0, W, H);

    function pattern(c, x0, y0, x1, y1) {
      const horizontal = (period, w, off = 0) => {
        for (let y = Math.floor(y0 / period) * period + off; y < y1 + period; y += period) c.fillRect(x0 - 1, y, x1 - x0 + 2, w);
      };
      const vertical = (period, w, off = 0) => {
        for (let x = Math.floor(x0 / period) * period + off; x < x1 + period; x += period) c.fillRect(x - w / 2, y0 - 1, w, y1 - y0 + 2);
      };
      c.fillStyle = accent;
      switch (product.pattern) {
        case 'stripe': horizontal(product.kind === 'sweater' ? 3.4 : 2.9, product.kind === 'sweater' ? 1.5 : 1.15); break;
        case 'hoop': horizontal(15, 7.5, 2); break;
        case 'pinstripe': vertical(0.92, 0.3); break;
        case 'gingham': c.globalAlpha = 0.5; horizontal(1.3, 0.65); vertical(1.3, 0.65); break;
        case 'plaid':
          c.globalAlpha = 0.5;
          horizontal(9, 3.6);
          vertical(9, 3.6);
          c.globalAlpha = 0.38;
          horizontal(9, 0.5, 5.4);
          vertical(9, 0.5, 3.8);
          c.fillStyle = lum < 0.2 ? '#cfd6cf' : '#f3ead6';
          c.globalAlpha = 0.34;
          horizontal(9, 0.28, 6.6);
          vertical(9, 0.28, 4.6);
          break;
        case 'chambray': {
          // Indigo warp over a white weft.
          c.globalAlpha = 0.16;
          c.fillStyle = '#ffffff';
          const r = rng(9);
          for (let i = 0; i < (x1 - x0) * (y1 - y0) * 1.6; i++) {
            c.globalAlpha = 0.05 + r() * 0.13;
            c.fillRect(x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), 0.3 + r() * 1.4, 0.06);
          }
          break;
        }
        default:
      }
      c.globalAlpha = 1;
    }

    for (const n of names) {
      if (n === 'band' || n === 'fall') continue;
      on(n, C, (c, p, x0, y0, x1, y1) => pattern(c, x0, y0, x1, y1));
    }
    // Faded, uneven dye: no real cloth is one flat colour.
    C.fillStyle = C.createPattern(fleckTile(), 'repeat');
    C.fillRect(0, 0, W, H);

    if (product.pattern === 'cable') cables();
    if (product.panel) {
      // A visitor's photo, across the front piece, feathered into the cloth.
      on('front', C, (c, p, x0, y0, x1, y1) => {
        const img = product.panel;
        const t = document.createElement('canvas');
        t.width = Math.round((x1 - x0) * s);
        t.height = Math.round((y1 - y0) * s);
        const k = t.getContext('2d');
        k.translate(t.width, 0);
        k.scale(-1, 1);
        k.drawImage(img, 0, 0, t.width, t.height);
        k.setTransform(1, 0, 0, 1, 0, 0);
        k.globalCompositeOperation = 'destination-in';
        const g = k.createLinearGradient(0, 0, t.width, 0);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.1, '#000');
        g.addColorStop(0.9, '#000');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        k.fillStyle = g;
        k.fillRect(0, 0, t.width, t.height);
        c.scale(1, -1);
        c.drawImage(t, x0, -y1, x1 - x0, y1 - y0);
      });
    }

    function cables() {
      for (const n of ['front', 'back', 'sleeveL']) {
        on(n, Z, (z, p, x0, y0, x1, y1) => {
          const bot = n === 'sleeveL' ? -sp.sl + (sp.cuffrib?.[0] || 0) : -sp.len + (sp.hemrib?.[0] || 0);
          const cols = n === 'sleeveL' ? [0] : [-18, -9, 0, 9, 18];
          const rope = (cx, w, tw) => {
            for (const pass of [0, 1]) {
              for (let y = bot; y < y1; y += tw) {
                const flip = Math.round((y - bot) / tw) % 2;
                const a = (pass ^ flip) ? 1 : -1;
                z.lineCap = 'butt';
                const path = () => {
                  z.beginPath();
                  z.moveTo(cx - (a * w) / 4, y - 0.1);
                  z.bezierCurveTo(cx - (a * w) / 4, y + tw * 0.4, cx + (a * w) / 4, y + tw * 0.6, cx + (a * w) / 4, y + tw + 0.1);
                };
                z.strokeStyle = 'rgba(20,20,20,0.8)';
                z.lineWidth = w * 0.58;
                path();
                z.stroke();
                z.strokeStyle = pass ? 'rgb(240,240,240)' : 'rgb(205,205,205)';
                z.lineWidth = w * 0.42;
                path();
                z.stroke();
                z.strokeStyle = 'rgba(255,255,255,0.5)';
                z.lineWidth = w * 0.16;
                path();
                z.stroke();
              }
            }
          };
          for (const cx of cols) {
            z.fillStyle = 'rgba(40,40,40,0.75)';
            z.fillRect(cx - 2.4, bot, 4.8, y1 - bot);
            rope(cx, 3.5, 4.4);
          }
        });
        on(n, C, (c, p, x0, y0, x1, y1) => {
          const bot = n === 'sleeveL' ? -sp.sl + 7 : -sp.len + 6.5;
          for (const cx of n === 'sleeveL' ? [0] : [-18, -9, 0, 9, 18]) {
            for (const d of [-2.05, 2.05]) {
              const g = c.createLinearGradient(cx + d - 0.5, 0, cx + d + 0.5, 0);
              g.addColorStop(0, 'rgba(0,0,0,0)');
              g.addColorStop(0.5, 'rgba(30,20,0,0.2)');
              g.addColorStop(1, 'rgba(0,0,0,0)');
              c.fillStyle = g;
              c.fillRect(cx + d - 0.5, bot, 1, y1 - bot);
            }
          }
        });
      }
    }

    /* --------------------------------------------------- ribs and trims */

    function ribs(name, x0, y0, x1, y1, pitch, tint) {
      on(name, C, (c) => {
        if (tint) {
          c.fillStyle = tint;
          c.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
        c.fillStyle = 'rgba(0,0,0,0.13)';
        for (let x = x0; x < x1; x += pitch) c.fillRect(x, y0, pitch * 0.34, y1 - y0);
      });
      on(name, Z, (z) => {
        z.fillStyle = 'rgb(128,128,128)';
        z.fillRect(x0, y0, x1 - x0, y1 - y0);
        for (let x = x0; x < x1; x += pitch) {
          const g = z.createLinearGradient(x, 0, x + pitch, 0);
          g.addColorStop(0, 'rgb(88,88,88)');
          g.addColorStop(0.5, 'rgb(172,172,172)');
          g.addColorStop(1, 'rgb(88,88,88)');
          z.fillStyle = g;
          z.fillRect(x, y0, pitch, y1 - y0);
        }
      });
    }
    const groove = (name, pts, w = 0.3, a = 0.32, deep = 0.75) =>
      both(name, (c, z) => {
        poly(c, pts);
        c.lineWidth = w;
        c.lineJoin = 'round';
        c.strokeStyle = z ? `rgba(30,30,30,${deep})` : `rgba(0,0,0,${a})`;
        c.stroke();
      });
    const stitch = (name, pts, w = 0.075) => {
      both(name, (c, z) => {
        poly(c, pts);
        c.lineJoin = 'round';
        if (z) {
          c.lineWidth = 0.26;
          c.strokeStyle = 'rgba(70,70,70,0.55)';
          c.stroke();
          c.strokeStyle = 'rgba(210,210,210,0.8)';
        } else {
          c.strokeStyle = thread;
        }
        c.setLineDash([0.3, 0.13]);
        c.lineWidth = w;
        c.stroke();
        c.setLineDash([]);
      });
    };
    const raise = (name, x, y, w, h, up = 40, r = 0.15) => {
      on(name, Z, (z) => {
        z.fillStyle = `rgba(255,255,255,${up / 128})`;
        z.beginPath();
        z.roundRect(x, y, w, h, r);
        z.fill();
      });
      on(name, C, (c) => {
        c.strokeStyle = 'rgba(0,0,0,0.2)';
        c.lineWidth = 0.14;
        c.beginPath();
        c.roundRect(x, y, w, h, r);
        c.stroke();
      });
    };
    const button = (name, x, y, r = 0.56, col = product.button || (kind === 'twill' || kind === 'waxed' ? '#4a3a2a' : '#f3efe4')) => {
      on(name, C, (c) => {
        c.fillStyle = 'rgba(0,0,0,0.3)';
        c.beginPath();
        c.arc(x + 0.05, y - 0.1, r * 1.1, 0, 7);
        c.fill();
        const g = c.createRadialGradient(x - r * 0.3, y + r * 0.4, 0, x, y, r);
        g.addColorStop(0, shade(col, 0.4));
        g.addColorStop(1, shade(col, -0.08));
        c.fillStyle = g;
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.fill();
        c.fillStyle = 'rgba(0,0,0,0.45)';
        for (const [dx, dy] of [[-0.22, 0.22], [0.22, 0.22], [-0.22, -0.22], [0.22, -0.22]]) {
          c.beginPath();
          c.arc(x + dx * r, y + dy * r, r * 0.11, 0, 7);
          c.fill();
        }
      });
      on(name, Z, (z) => {
        z.fillStyle = 'rgb(225,225,225)';
        z.beginPath();
        z.arc(x, y, r, 0, 7);
        z.fill();
        z.fillStyle = 'rgb(188,188,188)';
        z.beginPath();
        z.arc(x, y, r * 0.68, 0, 7);
        z.fill();
      });
    };
    const zipLine = (name, y0, y1) => {
      on(name, C, (c) => {
        c.fillStyle = shade(base, dark ? -0.45 : -0.55);
        c.fillRect(-0.75, y0, 1.5, y1 - y0);
        for (let y = y0; y < y1; y += 0.3) {
          c.fillStyle = '#c9c6bd';
          c.fillRect(-0.3, y, 0.3, 0.17);
          c.fillStyle = '#aeaaa0';
          c.fillRect(0, y + 0.15, 0.3, 0.17);
        }
      });
      on(name, Z, (z) => {
        z.fillStyle = 'rgb(84,84,84)';
        z.fillRect(-0.75, y0, 1.5, y1 - y0);
        z.fillStyle = 'rgb(170,170,170)';
        for (let y = y0; y < y1; y += 0.3) {
          z.fillRect(-0.3, y, 0.3, 0.17);
          z.fillRect(0, y + 0.15, 0.3, 0.17);
        }
      });
      for (const x of [-1.15, 1.15]) stitch(name, [[x, y0], [x, y1]]);
    };
    const puller = (name, y) => {
      on(name, C, (c) => {
        c.fillStyle = 'rgba(0,0,0,0.35)';
        c.fillRect(-0.36, y - 3.1, 0.86, 3.3);
        c.fillStyle = '#d3d0c8';
        c.beginPath();
        c.roundRect(-0.45, y - 0.9, 0.9, 1.1, 0.2);
        c.roundRect(-0.3, y - 3, 0.6, 2.2, 0.2);
        c.fill();
      });
      on(name, Z, (z) => {
        z.fillStyle = 'rgb(225,225,225)';
        z.beginPath();
        z.roundRect(-0.45, y - 0.9, 0.9, 1.1, 0.2);
        z.roundRect(-0.3, y - 3, 0.6, 2.2, 0.2);
        z.fill();
      });
    };

    // Ribbed hems and cuffs.
    const pitch = kind === 'knit' ? 0.75 : 0.5;
    const ribTint = trim || (product.panel ? null : product.pattern && product.pattern !== 'cable' ? base : null);
    if (sp.hemrib) {
      const h = sp.hemrib[0];
      for (const n of ['front', 'back']) {
        const [x0, , x1] = P[n].box;
        ribs(n, x0, -sp.len - 0.5, x1, -sp.len + h, pitch, ribTint);
        if (product.tipping) {
          on(n, C, (c) => {
            c.fillStyle = product.tipping;
            c.fillRect(x0, -sp.len + h * 0.55, x1 - x0, 0.75);
            c.fillStyle = product.tipping2 || '#a8322a';
            c.fillRect(x0, -sp.len + h * 0.3, x1 - x0, 0.75);
          });
        }
        groove(n, [[x0, -sp.len + h], [x1, -sp.len + h]], 0.4, 0.28);
      }
    } else {
      for (const n of ['front', 'back']) {
        const seg = P[n].segs.hem;
        const d = sp.tail ? 0.7 : product.kind === 'jacket' ? 2.5 : 2;
        stitch(n, inset(seg, d));
        if (!sp.tail && product.kind !== 'jacket') stitch(n, inset(seg, d + 0.5));
        on(n, Z, (z) => {
          const e = [...seg, ...inset(seg, d).reverse()];
          poly(z, e);
          z.fillStyle = 'rgba(255,255,255,0.1)';
          z.fill();
        });
      }
    }
    {
      const [x0, , x1] = P.sleeveL.box;
      const L = -sp.sl;
      if (sp.cuffrib) {
        const h = sp.cuffrib[0];
        ribs('sleeveL', x0, L - 0.5, x1, L + h, pitch, ribTint);
        if (product.tipping) {
          on('sleeveL', C, (c) => {
            c.fillStyle = product.tipping;
            if (h > 4) {
              c.fillRect(x0, L + h * 0.5, x1 - x0, 0.75);
            } else {
              c.fillRect(x0, L + 0.5, x1 - x0, 0.35);
              c.fillRect(x0, L + 1.2, x1 - x0, 0.2);
            }
          });
        }
        groove('sleeveL', [[x0, L + h], [x1, L + h]], 0.35, 0.28);
      } else if (sp.cuffband) {
        const h = sp.cuffband[0];
        groove('sleeveL', [[x0, L + h], [x1, L + h]], 0.35, 0.3);
        stitch('sleeveL', [[x0, L + h - 0.6], [x1, L + h - 0.6]]);
        stitch('sleeveL', [[x0, L + 0.6], [x1, L + 0.6]]);
        if (product.kind === 'shirt') {
          // Cuff opening, its placket and two buttons, at the back of the wrist.
          groove('sleeveL', [[-7, L], [-7, L + h + 11]], 0.22, 0.35);
          stitch('sleeveL', [[-8.6, L + h + 0.3], [-8.6, L + h + 11], [-5.6, L + h + 11], [-5.6, L + h + 0.3]]);
          button('sleeveL', -8.2, L + h * 0.62, 0.5);
          button('sleeveL', -8.2, L + h * 0.3, 0.5);
          for (const x of [-3.5, -1.8]) groove('sleeveL', [[x, L + h], [x + 0.2, L + h + 7]], 0.35, 0.16, 0.45);
        }
      } else {
        stitch('sleeveL', inset(P.sleeveL.segs.hem, 2));
        stitch('sleeveL', inset(P.sleeveL.segs.hem, 2.5));
      }
    }

    // Seams: a pressed groove on every joined edge, and topstitching.
    for (const n of ['front', 'back', 'sleeveL']) {
      for (const [name, seg] of Object.entries(P[n].segs)) {
        if (name === 'hem') continue;
        groove(n, seg, 0.32, /^(side|s[fb]$)/.test(name) ? 0.2 : 0.3, 0.8);
      }
    }
    const woven = product.kind === 'shirt' || product.kind === 'jacket';
    for (const n of ['front', 'back']) {
      for (const e of ['armL', 'armR']) if (woven || product.kind === 'polo' || product.kind === 'rugby') stitch(n, inset(P[n].segs[e], 0.75));
      if (n === 'front') for (const e of ['shL', 'shR']) stitch(n, inset(P[n].segs[e], 0.7));
    }

    // Collar band.
    if (P.band) {
      const [x0, y0, x1, y1] = P.band.box;
      const ribbed = sp.neck === 'rib' || (sp.neck === 'stand' && kind !== 'twill' && kind !== 'waxed' && kind !== 'fleece');
      if (ribbed) {
        ribs('band', x0, y0, x1, y1, sp.neck === 'rib' ? 0.42 : pitch, trim || (product.panel ? null : product.pattern ? base : shade(base, -0.05)));
      } else if (trim) {
        on('band', C, (c) => {
          c.fillStyle = trim;
          c.fillRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
        });
      } else if (sp.neck === 'shirt') {
        on('band', C, (c) => pattern(c, x0, y0, x1, y1));
      }
      groove('band', [[x0, y0], [x1, y0]], 0.35, 0.3);
      if (sp.neck !== 'rib') {
        stitch('band', [[x0, y1 - 0.5], [x1, y1 - 0.5]]);
        // The front edges of the stand meet here.
        if (sp.neck === 'shirt' || sp.neck === 'polo') {
          groove('band', [[0.8, y0], [0.8, y1]], 0.14, 0.4);
          button('band', 0, (y0 + y1) / 2, 0.5);
        }
      }
    }

    // Turned-down collar.
    if (P.fall) {
      const [x0, y0, x1, y1] = P.fall.box;
      const knit = sp.neck === 'polo';
      on('fall', C, (c) => {
        if (trim) {
          c.fillStyle = trim;
          c.fillRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
        } else if (!knit) {
          pattern(c, x0, y0, x1, y1);
        }
      });
      // The outer edge is deeper at the points than at the back.
      const edge = (d) => {
        const pts = [];
        const L = x1 - x0;
        for (let i = 0; i <= 80; i++) {
          const t = i / 80;
          const e0 = Math.max(0, Math.min(1, 1 - Math.min(t, 1 - t) / 0.3));
          const e = e0 * e0 * (3 - 2 * e0);
          pts.push([x0 + t * L, -(knit ? 4.6 + 2.4 * e : 4.7 + 3 * e) + d]);
        }
        return pts;
      };
      if (knit) {
        ribs('fall', x0, y0 - 0.5, x1, y1 + 0.5, 0.3, trim || shade(base, -0.02));
        if (product.tipping) {
          both('fall', (c, z) => {
            if (z) return;
            c.strokeStyle = product.tipping;
            c.lineWidth = 0.4;
            poly(c, edge(0.75));
            c.stroke();
            c.lineWidth = 0.2;
            poly(c, edge(1.4));
            c.stroke();
          });
        }
        both('fall', (c, z) => {
          c.strokeStyle = z ? 'rgba(200,200,200,0.8)' : 'rgba(0,0,0,0.1)';
          c.lineWidth = 0.3;
          poly(c, edge(0.15));
          c.stroke();
        });
      } else {
        stitch('fall', edge(0.6));
        for (const x of [x0 + 0.6, x1 - 0.6]) stitch('fall', [[x, y0], [x, y1]]);
        if (/oxford/i.test(`${product.name} ${product.material}`)) {
          button('fall', x0 + 1.4, -6.5, 0.42);
          button('fall', x1 - 1.4, -6.5, 0.42);
        }
      }
    }

    /* ------------------------------------------------- front fastenings */

    const neckY = -sp.fd;
    // A visitor's photo already shows its own placket, pockets and buttons.
    if (product.panel) return { color, height, cloth: CLOTH[kind], kind };
    if (product.kind === 'polo' || product.kind === 'rugby') {
      const len = product.kind === 'polo' ? 14.5 : 17;
      const bot = neckY - len;
      raise('front', -1.7, bot, 3.4, len + 1, 24);
      if (product.kind === 'rugby' && trim) {
        on('front', C, (c) => {
          c.fillStyle = trim;
          c.fillRect(-1.6, bot + 0.1, 3.2, len + 1);
        });
      }
      stitch('front', [[-1.4, neckY + 0.5], [-1.4, bot + 0.3], [1.4, bot + 0.3], [1.4, neckY + 0.5]]);
      stitch('front', [[-1.4, bot + 2], [1.4, bot + 2]]);
      groove('front', [[1.7, neckY + 0.5], [1.7, bot]], 0.2, 0.34);
      const n = product.kind === 'polo' ? 2 : 3;
      for (let i = 0; i < n; i++) button('front', 0, neckY - 2.6 - (i * (len - 6)) / Math.max(1, n - 1) * (n === 2 ? 0.8 : 1), 0.55, product.kind === 'rugby' ? '#f0e8d6' : undefined);
    }
    if (product.kind === 'shirt') {
      raise('front', -1.75, -sp.len - 1, 3.5, sp.len + neckY + 2, 22, 0);
      for (const x of [-1.35, 1.35]) stitch('front', [[x, neckY + 0.5], [x, -sp.len]]);
      groove('front', [[1.75, neckY + 0.5], [1.75, -sp.len]], 0.2, 0.3);
      for (let i = 0; i < 7; i++) button('front', 0, neckY - 5.5 - i * 9, 0.54);
      // Chest pocket on the wearer's left; a yoke and box pleat behind.
      if (product.pocket !== false) pocket(9.5, neckY - 11, 11, 12.5, 'point');
      groove('back', [[-26, -9.5], [26, -9.5]], 0.35, 0.28);
      stitch('back', [[-26, -9.1], [26, -9.1]]);
      for (const x of [-1.8, 1.8]) groove('back', [[x, -9.7], [x * 1.05, -46]], 0.4, 0.14, 0.4);
    }
    if (product.kind === 'quarterzip') {
      const len = 17;
      zipLine('front', neckY - len, neckY + 1);
      stitch('front', [[-1.15, neckY - len], [1.15, neckY - len]]);
      if (P.band) zipLine('band', P.band.box[1], P.band.box[3]);
      puller('front', neckY - 1.5);
    }
    if (product.kind === 'jacket') {
      const chore = product.family === 'chore';
      if (chore) {
        raise('front', -2.2, -sp.len, 4.4, sp.len + neckY + 1, 26, 0);
        for (const x of [-1.8, 1.8]) stitch('front', [[x, neckY + 0.5], [x, -sp.len]]);
        groove('front', [[2.2, neckY + 0.5], [2.2, -sp.len]], 0.24, 0.36);
        for (let i = 0; i < 5; i++) button('front', 0, neckY - 4 - i * 11.5, 0.85, '#3d3026');
        if (P.band) button('band', 0, 2.6, 0.85, '#3d3026');
      } else {
        zipLine('front', -sp.len, neckY + 1);
        if (P.band) zipLine('band', P.band.box[1], P.band.box[3]);
        puller('front', neckY - 0.5);
      }
      if (product.pockets && chore) {
        pocket(12.5, -44, 17, 19, 'round');
        pocket(-12.5, -44, 17, 19, 'round');
        pocket(11.5, -22, 12, 13, 'round');
      } else if (product.pockets) {
        for (const d of [-1, 1]) {
          pocket(d * 12, -21, 13.5, 14.5, 'flap');
          pocket(d * 13, -46, 16.5, 17, 'flap');
        }
      } else {
        // Welt pockets, cut on the slant.
        for (const d of [-1, 1]) {
          groove('front', [[d * 10, -40], [d * 15.5, -53]], 1.9, 0.12, 0.35);
          groove('front', [[d * 10.6, -39.8], [d * 16.1, -52.8]], 0.25, 0.5);
          stitch('front', [[d * 9, -40.2], [d * 14.5, -53.4]]);
        }
      }
    }

    function pocket(cx, top, w, h, shape) {
      const l = cx - w / 2;
      const r = cx + w / 2;
      const b = top - h;
      const out = shape === 'point' ? [[l, top], [l, b + 1.4], [cx, b], [r, b + 1.4], [r, top]] : [[l, top], [l, b + 1], [l + 1, b], [r - 1, b], [r, b + 1], [r, top]];
      both('front', (c, z) => {
        poly(c, out);
        c.closePath();
        if (z) {
          c.fillStyle = 'rgba(255,255,255,0.17)';
          c.fill();
        } else {
          c.strokeStyle = 'rgba(0,0,0,0.3)';
          c.lineWidth = 0.18;
          c.stroke();
        }
      });
      stitch('front', out.map(([x, y]) => [x + (cx - x) * (0.6 / (w / 2)), y === top ? y : y + 0.35]));
      if (shape === 'flap') {
        const f = [[l - 0.3, top + 1], [l - 0.3, top - 4.4], [cx, top - 5.6], [r + 0.3, top - 4.4], [r + 0.3, top + 1]];
        both('front', (c, z) => {
          poly(c, f);
          c.closePath();
          if (z) {
            c.fillStyle = 'rgba(255,255,255,0.3)';
            c.fill();
          } else {
            c.shadowColor = 'rgba(0,0,0,0.5)';
            c.shadowBlur = 0.5 * s;
            c.fillStyle = base;
            c.fill();
            c.shadowColor = 'transparent';
            c.strokeStyle = 'rgba(0,0,0,0.3)';
            c.lineWidth = 0.18;
            c.stroke();
          }
        });
        stitch('front', f.map(([x, y]) => [x + (cx - x) * (0.7 / (w / 2)), y > top ? y - 0.6 : y + 0.6]));
        button('front', cx, top - 3.7, 0.7);
      } else {
        stitch('front', [[l, top - 2], [r, top - 2]]);
      }
    }

    /* ------------------------------------------------------------ crest */

    if (product.emblem) {
      const cx = 9.6;
      const cy = neckY - 11.5;
      both('front', (c, z) => {
        c.translate(cx, cy);
        const w = 3.7;
        const h = 1.65;
        c.lineCap = 'round';
        c.strokeStyle = z ? 'rgb(205,205,205)' : product.emblem;
        c.fillStyle = z ? 'rgb(205,205,205)' : product.emblemDot || product.emblem;
        c.lineWidth = 0.34;
        c.beginPath();
        c.roundRect(-w / 2, -h / 2, w, h, h / 2);
        c.moveTo(-w * 0.17, -h * 0.42);
        c.lineTo(-w * 0.17, h * 0.42);
        c.moveTo(w * 0.17, -h * 0.42);
        c.lineTo(w * 0.17, h * 0.42);
        c.stroke();
        c.beginPath();
        c.arc(0, 0, h * 0.24, 0, 7);
        c.fill();
        // Satin stitch.
        c.lineWidth = 0.05;
        c.strokeStyle = z ? 'rgba(90,90,90,0.6)' : 'rgba(255,255,255,0.3)';
        for (let x = -w / 2 + h / 2; x < w / 2 - h / 2; x += 0.15) {
          c.beginPath();
          c.moveTo(x, h / 2 + 0.15);
          c.lineTo(x + 0.08, h / 2 - 0.15);
          c.moveTo(x, -h / 2 + 0.15);
          c.lineTo(x + 0.08, -h / 2 - 0.15);
          c.stroke();
        }
      });
    }
    return { color, height, cloth: CLOTH[kind], kind };
  }

  Level.cloth = { paint, clothOf, CLOTH, shade, luminance };
})((window.Level = window.Level || {}));
