import numpy as np


def inside(P, B):
    x, y = P[:, 0][:, None], P[:, 1][:, None]
    a, b = B, np.roll(B, -1, 0)
    c = (a[:, 1] > y) != (b[:, 1] > y)
    with np.errstate(divide='ignore', invalid='ignore'):
        xi = (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0]
    return ((c & (x < xi)).sum(1) % 2).astype(bool)


def edge_dist(P, B):
    a, b = B, np.roll(B, -1, 0)
    d = b - a
    t = ((P[:, None] - a) * d).sum(2) / np.maximum((d * d).sum(1), 1e-12)
    q = a + np.clip(t, 0, 1)[..., None] * d
    return np.sqrt(((P[:, None] - q) ** 2).sum(2)).min(1)
