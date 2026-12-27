"""Shortest distances by SciPy, as an independent check of the browser router. Writes web/tests/route_reference.json."""
import json

import geopandas as gpd
import numpy as np
import pandas as pd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

from safesteps_pipeline.config import ROOT, WORK

e = gpd.read_parquet(WORK / "scored2.parquet", columns=["u", "v", "main", "cls", "geometry"])
N = pd.read_parquet(WORK / "nodes.parquet")
ok = (e.main & (e.cls != 0)).values
L = np.maximum(1, np.round(e.length.values * 4)) / 4  # the precision that the browser file keeps
u, v, L = e.u.values[ok], e.v.values[ok], L[ok]
order = np.lexsort((L, np.minimum(u, v) * len(N) + np.maximum(u, v)))  # parallel edges: keep the shortest
key = (np.minimum(u, v).astype("int64") * len(N) + np.maximum(u, v))[order]
first = np.r_[True, key[1:] != key[:-1]]
u, v, L = u[order][first], v[order][first], L[order][first]
m = coo_matrix((np.r_[L, L], (np.r_[u, v], np.r_[v, u])), shape=(len(N), len(N))).tocsr()
rng = np.random.default_rng(3)
nodes = np.unique(np.r_[u, v])
out = []
for s in rng.choice(nodes, 12, replace=False):
    d = dijkstra(m, indices=s, limit=9000)
    near = np.where(np.isfinite(d) & (d > 300))[0]
    for t in rng.choice(near, min(10, len(near)), replace=False):
        out.append([round(float(N.lon[s]), 6), round(float(N.lat[s]), 6), round(float(N.lon[t]), 6), round(float(N.lat[t]), 6), round(float(d[t]), 2)])
(ROOT / "web" / "tests" / "route_reference.json").write_text(json.dumps(out))
print(len(out), "pairs, longest", max(r[4] for r in out))
