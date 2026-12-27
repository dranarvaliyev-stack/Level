"""Random cases scored by the Python code, so that the browser code can be held to the same numbers."""
import json

import numpy as np

from safesteps_pipeline.cesi import CFG, IDS, classify, combine, curve
from safesteps_pipeline.config import ROOT

rng = np.random.default_rng(11)
cases = []
for _ in range(300):
    s = np.round(rng.uniform(0, 100, 8), 1)
    s[rng.random(8) < 0.3] = np.nan
    r = combine(s)
    f = lambda v: None if not np.isfinite(v) else round(float(v), 6)
    cases.append({"s": {i: f(v) for i, v in zip(IDS, s)}, "score": f(r["score"][0]), "low": f(r["low"][0]), "high": f(r["high"][0]), "coverage": f(r["coverage"][0]), "klass": classify(r["score"][0])})
x = np.linspace(-5, 120, 60)
curves = {k: [round(float(v), 6) for v in curve(p, x)] for k, p in {"speed": CFG["road"]["speed"], "pm25": CFG["air"]["pm25"], "db": CFG["noise"]["db"], "canopy": CFG["green"]["canopy_pct"], "lst": CFG["heat"]["surface_temp_c"]}.items()}
(ROOT / "web" / "tests" / "cesi_reference.json").write_text(json.dumps({"cases": cases, "x": x.tolist(), "curves": curves}))
print(len(cases), "cases,", sum(c["score"] is None for c in cases), "insufficient")
