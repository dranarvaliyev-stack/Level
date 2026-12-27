# Data sources

Written by `python -m safesteps_pipeline --only export` from `shared/datasets.json` and `shared/references.json`. Change those, not this file.

## Used

| Dataset | By | Date of the data | Resolution | Evidence | Licence | Used for |
|---|---|---|---|---|---|---|
| [OpenStreetMap, Azerbaijan extract](https://www.openstreetmap.org/copyright) | OpenStreetMap contributors, extract by Geofabrik | 2026-07-03 | one street block | mapped | ODbL 1.0 | Streets, speed limits, crossings, traffic lights, lamps, parks, schools, bus stops, construction sites, district borders |
| [Protomaps basemap tiles (OpenStreetMap)](https://protomaps.com/) | Protomaps, OpenStreetMap contributors | 2026-12-25 | zoom 0–15 | mapped | ODbL 1.0 | The background map. Not used for scoring |
| [Overture Maps buildings, release 2026-12-16.0](https://docs.overturemaps.org/guides/buildings/) | Overture Maps Foundation (OpenStreetMap and Microsoft footprints) | 2026-12-16 | single building | mapped | ODbL 1.0 | 468,684 outlines for the 3D view and the shade model. Only 5% have a recorded height, the rest are estimated from size and use |
| [Copernicus Sentinel-2 L2A, summer mosaics 2016 to 2026](https://dataspace.copernicus.eu/) | European Union, ESA, Copernicus | 2016-07 to 2026-08 | 10 m | measured | Copernicus free and open licence | Green cover and its change, satellite pictures of the time slider |
| [Landsat 8/9 Collection 2 surface temperature, 14 clear scenes](https://www.usgs.gov/landsat-missions/landsat-collection-2-surface-temperature) | NASA and US Geological Survey | 2016-06 to 2026-08 | 100 m sensor, 30 m grid | measured | Public domain | Summer ground heat at about 11:20, June to August 2016–2018 and 2024–2026 |
| [Canopy height map CHMv2](https://registry.opendata.aws/dataforgood-fb-forestsv2/) | World Resources Institute and Meta | 2019-10 to 2019-11 | 1 m | measured | CC BY 4.0 | Tree crowns taller than 2 m. Trees planted after 2019 are missing |
| [SatPM2.5 V6.GL.02.02, yearly means](https://sites.wustl.edu/acag/datasets/surface-pm2-5/) | Atmospheric Composition Analysis Group, Washington University in St. Louis | 2010 to 2022 | about 1 km | modelled | CC BY 4.0 | Background fine particles. The average of 2020–2022 goes into the index |
| [PM2.5 reference monitor at the US Embassy, Baku](https://explore.openaq.org/locations/353013) | US State Department and EPA (AirNow), delivered by OpenAQ, location 353013 | 2022-09-22 to 2026-12-23 | one point, hourly | measured | Open data | Hours of the day, seasons, days over the guideline, and the check of the satellite estimate |
| [WorldPop population under 18, R2025A, constrained, 2026](https://hub.worldpop.org/geodata/listing?id=141) | WorldPop, University of Southampton | 2026 | 100 m | modelled | CC BY 4.0 | Where children live. Counts are census-based estimates, no person is identified |
| [NASADEM elevation](https://www.earthdata.nasa.gov/data/catalog/lpcloud-nasadem-hgt-001) | NASA | 2000-02 | 30 m | measured | Public domain | Slope of streets and the hill shading |
| [ESA WorldCover 2021 v200](https://esa-worldcover.org/) | ESA, produced by VITO and partners | 2021 | 10 m | modelled | CC BY 4.0 | Land and sea, for the land area of the districts |
| [ERA5-Land and CAMS through Open-Meteo](https://open-meteo.com/) | Copernicus Climate Change and Atmosphere Monitoring Services | 2016 to 2026 | 9 km and 45 km | modelled | CC BY 4.0 | Hot days per summer, today's weather, and a comparison with the monitor. Not used for scoring |

**Credits that must stay visible:** © OpenStreetMap contributors (ODbL). © Overture Maps Foundation. Contains modified Copernicus Sentinel data. Landsat data courtesy of the US Geological Survey. Data derived from OpenStreetMap in `web/public/data` is offered under the ODbL as well.

## Checked and not used

* **[Google Maps Platform and Street View](https://developers.google.com/maps/terms)**: Needs a billing account, and its terms do not allow keeping its content or showing it on another map. The street card links out to Street View instead.
* **[Google Earth Engine](https://earthengine.google.com/)**: Needs a registered project. The same Sentinel-2 and Landsat scenes were read directly from their public archives.
* **[Mapbox](https://www.mapbox.com/)**: Needs a token and charges by use. MapLibre with open tiles does the same job and can be hosted anywhere.
* **[OpenWeather](https://openweathermap.org/api)**: Needs a key. Open-Meteo gives the same kind of data without one.
* **[Live traffic and traffic counts](https://opendata.az/en)**: No open live feed or published count was found for Baku. The moving lines on the map show the class of road, not cars.
* **[National open data portal](https://opendata.az/en)**: Opened and searched. No dataset on Baku's streets, air, trees or accident locations was found that could be used.
* **[Road accident locations](https://operativmm.az/en/post/21-pedestrians-killed-in-baku-traffic-accidents-in-q1/71044)**: Only city totals appear in the news. Without places they cannot enter the index, and they could not be used to test it.
* **[Copernicus DEM GLO-30](https://dataspace.copernicus.eu/)**: The tiles for Azerbaijan are withheld from the public release. NASADEM is used instead.
* **[CAMS air quality for scoring](https://atmosphere.copernicus.eu/)**: Its cells are 45 km wide, and it reads about half of what the monitor in Baku measures. Shown for comparison only.

## References

* Hussain Q, Feng H, Grzebieta R, Brijs T, Olivier J (2019). [The relationship between impact speed and the probability of pedestrian fatality during a vehicle-pedestrian crash: A systematic review and meta-analysis](https://doi.org/10.1016/j.aap.2019.05.033). Accident Analysis & Prevention 129, 241–249. *How the risk of death grows with speed: the road-safety curve.*
* World Health Organization (2021). [WHO global air quality guidelines](https://www.who.int/publications/i/item/9789240034228). ISBN 978-92-4-003422-8. *Yearly PM2.5 guideline of 5 µg/m³ and daily 15 µg/m³: the air-quality curve.*
* WHO Regional Office for Europe (2018). [Environmental noise guidelines for the European Region](https://www.who.int/europe/publications/i/item/9789289053563). ISBN 978-92-890-5356-3. *Road traffic noise below 53 dB Lden: the noise curve.*
* Karner A, Eisinger D, Niemeier D (2010). [Near-Roadway Air Quality: Synthesizing the Findings from Real-World Data](https://itspubs.ucdavis.edu/publication_detail.php?id=1419). Environmental Science & Technology 44(14), 5334–5344. *How fast exhaust thins out with distance from a road.*
* Shen S, Li C, van Donkelaar A, Jacobs N, Wang C, Martin R V (2024). [Enhancing Global Estimation of Fine Particulate Matter Concentrations by Including Geophysical a Priori Information in Deep Learning (SatPM2.5 V6)](https://doi.org/10.1021/acsestair.3c00054). ACS ES&T Air. *Yearly PM2.5 on a 1 km grid.*
* Konijnendijk C C (2023). [Evidence-based guidelines for greener, healthier, more resilient neighbourhoods: Introducing the 3–30–300 rule](https://doi.org/10.1007/s11676-022-01523-z). Journal of Forestry Research 34, 821–830. *30% tree canopy as the goal: it scores 90 of 100 points.*
* Brandt J, Yi S, Tolan J and others, World Resources Institute and Meta (2026). [CHMv2: Improvements in Global Canopy Height Mapping using DINOv3](https://arxiv.org/abs/2603.06382). arXiv 2603.06382. *Tree crowns at 1 m from satellite images.*
* Carlson T N, Ripley D A (1997). [On the relation between NDVI, fractional vegetation cover, and leaf area index](https://doi.org/10.1016/S0034-4257(97)00104-1). Remote Sensing of Environment 62(3), 241–252. *Turning the vegetation index into the share of green ground.*
* UK Department of Transport and Welsh Office (1988). [Calculation of Road Traffic Noise (CRTN)](https://www.leicestershire.gov.uk/sites/default/files/field/pdf/2021/9/7/TG15-Calculation-of-Road-Traffic-Noise.pdf). HMSO, ISBN 0-11-550847-3. *Traffic noise from flow, speed and heavy vehicles.*
* International Road Assessment Programme. [iRAP Star Rating methodology and road attribute risk factors](https://irap.org/methodology-fact-sheets/). Fact sheets on sidewalk provision, crossing facilities and speed. *Which street features matter for people on foot: sidewalks, crossings, lanes.*
* Global Designing Cities Initiative, NACTO (2020). [Designing Streets for Kids](https://nacto.org/publication/designing-streets-for-kids/). Design guide. *Protected cycle lanes, fewer and narrower lanes, lower speeds by design.*
* Greater London Authority, FIA Foundation, Bloomberg Philanthropies (2021). [School Streets: Air Quality Study](https://www.london.gov.uk/programmes-and-strategies/environment-and-climate-change/environment-publications/school-streets-air-quality-study). 30 sensors at 18 primary schools. *Timed closures outside schools cut traffic and NO2 at the gate. London measured up to 23% less NO2 in the morning.*
* Reported by APA (2026). [Draft law on road traffic of Azerbaijan, December 2026: distances between crossings and a 50 km/h urban limit](https://en.apa.az/infrastructure/azerbaijan-sets-proposed-distances-between-pedestrian-crossings-in-populated-areas-542845). A draft, not yet law. Planned to apply from 1 July 2027. *A crossing every 150 to 300 m on city streets as the yardstick.*
* OpenStreetMap contributors (2026). [OpenStreetMap](https://www.openstreetmap.org/copyright). Open Database Licence (ODbL). *Streets, crossings, signals, lamps, parks, schools, construction sites.*
* NASA and US Geological Survey (2026). [Landsat 8 and 9 Collection 2 Level-2 surface temperature](https://www.usgs.gov/landsat-missions/landsat-collection-2-surface-temperature). 100 m thermal band, delivered at 30 m. *Summer surface temperature.*
* SafeSteps Baku, pipeline/cooling.py (2026). Tree canopy and surface temperature across 147,138 street blocks of Baku. Regression with district effects, elevation, distance to the sea and traffic. *Cooling per percentage point of tree canopy. An association between places, not a measured effect of planting.*
* SafeSteps Baku, pipeline/rasters.py (2026). Street shade model for Baku on 1 June. Shadows of buildings and trees at 08:00, 14:00 and 17:00. *Share of a street that is in shade.*
