"""The rules the index promises to follow."""
import numpy as np
import pytest

from safesteps_pipeline.cesi import CFG, IDS, WEIGHTS, classify, combine, curve

FULL = np.full(8, 70.0)


def one(**known):
    s = np.full(8, np.nan)
    for k, v in known.items():
        s[IDS.index(k)] = v
    return s


def test_weights_sum_to_100():
    assert WEIGHTS.sum() == 100


def test_all_known_is_the_weighted_mean():
    s = np.array([10, 20, 30, 40, 50, 60, 70, 80.0])
    assert combine(s)["score"][0] == pytest.approx((s * WEIGHTS).sum() / 100)


def test_missing_data_never_raises_a_score():
    rng = np.random.default_rng(1)
    for _ in range(500):
        s = rng.uniform(0, 100, 8)
        known_mean = combine(s)
        drop = rng.choice([1, 2, 3, 4, 5, 6, 7], size=rng.integers(1, 4), replace=False)
        t = s.copy()
        t[drop] = np.nan
        r = combine(t)
        if np.isnan(r["score"][0]):
            continue
        k = np.isfinite(t)
        mean_of_known = (t[k] * WEIGHTS[k]).sum() / WEIGHTS[k].sum()
        assert r["score"][0] <= mean_of_known + 1e-9
        assert r["low"][0] - 1e-9 <= r["score"][0] <= r["high"][0] + 1e-9
        assert r["low"][0] - 1e-9 <= known_mean["score"][0] <= r["high"][0] + 1e-9  # the truth lies inside the range


def test_a_good_street_with_gaps_is_not_called_very_favourable():
    s = one(road=95, air=95, green=95, noise=95, heat=95)
    r = combine(s)
    assert r["coverage"][0] == 72
    assert classify(r["score"][0]) != "very_favourable"


def test_insufficient_data():
    assert np.isnan(combine(one(road=90, air=90))["score"][0])  # 45 % of the weight
    assert np.isnan(combine(one(air=90, walk=90, green=90, noise=90, light=90, heat=90))["score"][0])  # no road data
    assert classify(float("nan")) == "insufficient"


@pytest.mark.parametrize("score,name", [(100, "very_favourable"), (85, "very_favourable"), (84.9, "favourable"), (70, "favourable"), (55, "moderate"), (54.9, "high"), (40, "high"), (39.9, "very_high"), (0, "very_high")])
def test_classes(score, name):
    assert classify(score) == name


def test_curves_are_monotonic():
    up = [CFG["green"]["canopy_pct"], CFG["green"]["vegetation_pct"], CFG["heat"]["shade_pct"]]
    down = [CFG["road"]["speed"], CFG["air"]["pm25"], CFG["noise"]["db"], CFG["heat"]["surface_temp_c"], CFG["walk"]["slope_pct"]]
    x = np.linspace(0, 120, 500)
    assert all((np.diff(curve(p, x)) >= 0).all() for p in up)
    assert all((np.diff(curve(p, x)) <= 0).all() for p in down)


def test_confidence_reflects_evidence():
    s = FULL.copy()
    strong = combine(s, np.full(8, 0.9))["confidence"][0]
    weak = combine(s, np.full(8, 0.35))["confidence"][0]
    assert strong == pytest.approx(90) and weak == pytest.approx(35)
