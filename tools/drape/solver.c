// Small-step XPBD cloth solver. Units: cm, seconds.
#include <math.h>
#include <stdlib.h>
#include <string.h>

typedef double R;

static void dist_pass(int m, const int *e, const R *L, const R *comp, R *x, const R *w, R idt2, int unilateral) {
  for (int k = 0; k < m; k++) {
    int i = e[2 * k], j = e[2 * k + 1];
    R ws = w[i] + w[j];
    if (ws == 0) continue;
    R d[3] = {x[3 * i] - x[3 * j], x[3 * i + 1] - x[3 * j + 1], x[3 * i + 2] - x[3 * j + 2]};
    R l = sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
    if (l < 1e-9) continue;
    R c = l - L[k];
    if (unilateral && c > 0) continue;
    R s = -c / (ws + comp[k] * idt2) / l;
    for (int a = 0; a < 3; a++) {
      x[3 * i + a] += w[i] * s * d[a];
      x[3 * j + a] -= w[j] * s * d[a];
    }
  }
}

// pn: n x k planes per particle (point, normal, velocity), on: which are live.
void cloth_step(int n, R *x, R *v, const R *w, int ne, const int *e, const R *L, const R *ce, int nb, const int *b,
                const R *LB, const R *cb, int ns, const int *s, const R *LS, const R *cs, const R *pp, const R *pnn,
                const R *pv, const R *thick, R dt, int sub, R g, R damp, R mu) {
  R h = dt / sub, idt2 = 1 / (h * h);
  R *p = malloc(sizeof(R) * 3 * n);
  R kd = exp(-damp * h);
  for (int it = 0; it < sub; it++) {
    R t = h * (it + 1);
    for (int i = 0; i < n; i++) {
      for (int a = 0; a < 3; a++) p[3 * i + a] = x[3 * i + a];
      if (w[i] == 0) continue;
      v[3 * i + 1] -= g * h;
      R sp = 0;
      for (int a = 0; a < 3; a++) { v[3 * i + a] *= kd; sp += v[3 * i + a] * v[3 * i + a]; }
      sp = sqrt(sp);
      R lim = sp > 250 ? 250 / sp : 1;
      for (int a = 0; a < 3; a++) x[3 * i + a] += h * v[3 * i + a] * lim;
    }
    dist_pass(nb, b, LB, cb, x, w, idt2, 0);
    dist_pass(ne, e, L, ce, x, w, idt2, 0);
    if (ns) dist_pass(ns, s, LS, cs, x, w, idt2, 1);
    for (int i = 0; i < n; i++) {
      if (w[i] == 0 || thick[i] < 0) continue;
      const R *q = pp + 3 * i, *nn = pnn + 3 * i, *bv = pv + 3 * i;
      R d = 0;
      for (int a = 0; a < 3; a++) d += (x[3 * i + a] - (q[a] + bv[a] * (t - dt))) * nn[a];
      if (d < thick[i]) {
        R c = thick[i] - d;
        if (c > .6) c = .6;
        for (int a = 0; a < 3; a++) x[3 * i + a] += c * nn[a];
        R dx[3], dn = 0;
        for (int a = 0; a < 3; a++) { dx[a] = x[3 * i + a] - p[3 * i + a] - bv[a] * h; dn += dx[a] * nn[a]; }
        R tl = 0;
        for (int a = 0; a < 3; a++) { dx[a] -= dn * nn[a]; tl += dx[a] * dx[a]; }
        tl = sqrt(tl);
        if (tl > 1e-12) {
          R f = mu * c / tl;
          if (f > 1) f = 1;
          for (int a = 0; a < 3; a++) x[3 * i + a] -= f * dx[a];
        }
      }
    }
    for (int i = 0; i < 3 * n; i++) v[i] = (x[i] - p[i]) / h;
  }
  free(p);
}
