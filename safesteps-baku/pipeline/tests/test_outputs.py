"""Sanity checks on the real outputs: skipped until the pipeline has run."""
import json

import geopandas as gpd
import numpy as np
import pytest

from safesteps_pipeline.config import WORK

pytestmark = pytest.mark.skipif(not (WORK / "scored2.parquet").exists(), reason="pipeline has not run")


@pytest.fixture(scope="module")
def e():
    return gpd.read_parquet(WORK / "scored2.parquet")


def test_twelve_districts():
    d = json.loads((WORK / "districts.json").read_text())
    assert len(d) == 12
    assert 450_000 < sum(r["u18"] for r in d.values()) < 750_000


def test_scores_in_range(e):
    s = e.score.dropna()
    assert s.between(0, 100).all() and len(s) > 0.95 * len(e)
    assert (e.low.dropna() <= e.score.dropna() + 0.11).all() and (e.high.dropna() + 0.11 >= e.score.dropna()).all()


def test_unknown_stays_unknown(e):
    # no tag, no lamps: lighting must be empty, not a guess
    quiet = e[e.lit.isna() & (e.lamps == 0)]
    assert quiet.s_light.isna().all()
    # a road without sidewalk tags or a mapped footway alongside has no sidewalk score
    road = e[(e.cls <= 8) & (e.parallel < 0.5) & e[["sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right"]].isna().all(axis=1)]
    assert road.s_walk.isna().all()


def test_index_orders_places_sensibly(e):
    w = e.length
    mean = lambda m: np.average(e.score[m].dropna(), weights=w[m][e.score[m].notna()])
    foot, main = e.cls.isin([9, 10]), e.cls.isin([1, 2])
    local = e.cls == 7
    assert mean(foot) > mean(local) > mean(main)


def test_motorways_are_not_walkable(e):
    assert (e.cls != 0).mean() > 0.999
