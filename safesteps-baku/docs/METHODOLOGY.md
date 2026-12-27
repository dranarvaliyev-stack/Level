# Methodology

The site explains the method in both languages under *Research & Methodology*. This page is the short
technical version. All numbers below are read from `shared/cesi.json`; change them there and run
`python -m safesteps_pipeline --from indicators`.

## Unit

A *block* is a piece of walkable street between two junctions: 170,149 blocks, 13,563 km, twelve districts.

## Child Environmental Safety Index (CESI), 0 to 100

| Indicator | Weight | Made from | Evidence |
|---|---|---|---|
| Road and pedestrian safety | 25 | Speed limit curve, class of road, lanes, separate footway, distance to a mapped crossing | mapped |
| Air quality | 20 | Half: PM2.5 of the 1 km cell. Half: relative exposure to traffic, `exp(-d / 100 m)` | modelled |
| Sidewalk quality and accessibility | 15 | Sidewalk tag or parallel footway, surface, slope, steps | mapped |
| Greenery and tree coverage | 10 | 70% canopy within 25 m, 30% green ground within 50 m | measured |
| Noise | 10 | CRTN (1988) source level, distance loss, assumed flows | modelled |
| Street lighting | 8 | `lit` tag, mapped lamps | mapped |
| Heat exposure and shade | 7 | Half: summer surface temperature. Half: shade at 14:00 and 17:00 on 1 June | measured, modelled |
| Cleanliness and physical hazards | 5 | Building sites, waste and heavy industry nearby. Known only where a hazard is mapped | mapped |

Scores between two fixed points are interpolated in a straight line. Classes: 85 very favourable, 70 favourable,
55 moderate concern, 40 high concern, below that very high concern.

**Missing data.** An unknown indicator counts as `min(50, mean of the known ones)`. It can lower a score, never
raise it. Road safety must be known and at least 60% of the weight, otherwise the class is *insufficient data*.
`low` and `high` are the scores with every gap at 0 and at 100.

**Confidence** is the sum of weight × quality of evidence: measured 0.9, recorded by a person 0.8, inferred 0.55,
modelled 0.5, bulk edit 0.5, legal default 0.35. From 65 high, from 45 medium.

## Routes

Every block costs its walking time, multiplied by one plus the shortfalls that the mode cares about. Every road that is
crossed adds seconds for waiting, plus a risk charge that depends on the kind of crossing and the age of the child.

| Mode | Weighs most | Charge for crossing a through road without a crossing |
|---|---|---|
| Fastest | time only | none |
| Safest | road safety (3.0) | up to about 500 m of detour at age 10 to 13 on a 60 km/h road |
| Healthiest | exhaust (2.2), noise (1.4) | small |
| Greenest | greenery (2.6), shade (0.9) | small |

On warm days shade counts for more, after dark unlit and unrecorded lighting costs extra. A detour is capped at 1.8 times
the fastest way plus five minutes. With wheels, steps and slopes over 10% are excluded and unpaved ground is slower. The
numbers are in `shared/routing.json`.

## What-if

The simulator changes the inputs of real blocks and runs the same index again. "Before" is always the published
score; the modelled difference is added to it. Assumptions with references are in `shared/interventions.json`.
Trees change canopy, shade and surface temperature only. The cooling slope (−0.049 °C per percentage point of
canopy, 95% interval −0.052 to −0.045) comes from a regression over 147,138 blocks of Baku with district effects,
elevation, distance to the sea and traffic: an association between places, not a measured effect of planting.

## Checks

| Check | Result |
|---|---|
| Weights × random 0.5 to 1.5, 200 runs | rank correlation 0.91 at worst, 0.98 on average, 89% of blocks keep their class |
| SatPM2.5 at the embassy cell, 2022 | 20.2 µg/m³; the monitor averages 21.9 from September 2022 to December 2026 |
| CAMS against the monitor | 0.49 of the measured value, therefore not used |
| Python against TypeScript scoring | equal on 300 blocks |
| Router against SciPy Dijkstra | equal on 120 walks |

## Corrected on the way

* Vegetation seemed to double from 2016 to 2026. The processing baseline of Sentinel-2 had changed. Every year is
  now calibrated on the same bare ground and dense parks.
* A first count of hot days mixed two weather models. It was redone with ERA5-Land alone.
* The first noise model was too loud on quiet streets and in parks: local flows were lowered and ground attenuation added.

## Not done yet

* No comparison with field observations across the city. The field audit module exists for that.
* No comparison with accident locations, because none are published.
* No review of the weights by outside experts.
* No traffic counts: flows are assumed by class of road.

Until then CESI is a screening tool. It says where to look first. It does not say that a street is safe.
