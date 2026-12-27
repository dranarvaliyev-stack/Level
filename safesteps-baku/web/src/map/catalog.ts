import type { LayerId } from "@/state/store";
import type { Text } from "@/lib/i18n";

/** How a layer came to be. Shown on every layer, chart and answer. */
export type Evidence = "measured" | "mapped" | "modelled" | "community";
export interface LayerInfo {
  id: LayerId;
  icon: string;
  name: Text;
  what: Text;
  source: { text: string; url: string }[];
  /** ISO date or period of the data itself, not of the download */
  updated: Text;
  resolution: Text;
  evidence: Evidence;
  /** 1 to 5 */
  reliability: 1 | 2 | 3 | 4 | 5;
  why: Text;
  legend: { kind: "ramp"; ramp: string; label: Text } | { kind: "keys"; items: { colour: string; shape: "line" | "fill" | "dot" | "ring" | "dash"; label: Text }[] } | { kind: "score" };
  group: "air" | "nature" | "streets" | "places" | "community";
}

const OSM = { text: "OpenStreetMap contributors, ODbL", url: "https://www.openstreetmap.org/copyright" };
const S2 = { text: "Copernicus Sentinel-2", url: "https://dataspace.copernicus.eu/" };
const LANDSAT = { text: "USGS Landsat 8/9 Collection 2", url: "https://www.usgs.gov/landsat-missions" };
const CHM = { text: "Meta and WRI CHMv2, CC BY 4.0", url: "https://registry.opendata.aws/dataforgood-fb-forestsv2/" };
const ACAG = { text: "ACAG SatPM2.5 V6.GL.02.02, CC BY 4.0", url: "https://sites.wustl.edu/acag/datasets/surface-pm2-5/" };

export const LAYERS: LayerInfo[] = [
  {
    id: "streets", icon: "steps", group: "streets", name: ["Pedestrian safety", "Piyada təhlükəsizliyi"],
    what: ["Every walkable block, coloured by the safety index or by one of its eight indicators. Zoomed out, neighbourhoods show the average.", "Hər piyada küçəsi təhlükəsizlik indeksi və ya səkkiz göstəricidən biri üzrə rənglənir. Uzaqdan baxanda məhəllə ortası görünür."],
    source: [OSM, S2, LANDSAT, ACAG], updated: ["Street data 3 Jul 2026", "Küçə məlumatı: 3 iyl 2026"], resolution: ["One block, junction to junction", "Bir məhəllə tini, yolayrıcından yolayrıcına"], evidence: "modelled", reliability: 3,
    why: ["Speeds on small streets come from bulk map edits, and most sidewalks and street lights are not mapped at all.", "Kiçik küçələrdə sürət məlumatı toplu redaktələrdən gəlir, səkilərin və işıqların çoxu isə xəritədə yoxdur."], legend: { kind: "score" },
  },
  {
    id: "air", icon: "air", group: "air", name: ["Air pollution", "Hava çirklənməsi"],
    what: ["Background: yearly average of fine particles (PM2.5). Near roads: relative exposure to exhaust, not a concentration.", "Fon: incə hissəciklərin (PM2.5) illik ortası. Yol kənarı: işlənmiş qazlara nisbi məruzqalma, konsentrasiya deyil."],
    source: [ACAG, OSM], updated: ["Average of 2020–2022", "2020–2022 ortası"], resolution: ["About 1 km (background), 10 m (road exposure model)", "Təxminən 1 km (fon), 10 m (yol modeli)"], evidence: "modelled", reliability: 3,
    why: ["The background grid agrees with the reference monitor in central Baku within about 2 µg/m³. Street-level concentrations are not measured anywhere.", "Fon xəritəsi Bakının mərkəzindəki etalon stansiya ilə təxminən 2 µq/m³ fərqlə üst-üstə düşür. Küçə səviyyəsində ölçmə yoxdur."], legend: { kind: "ramp", ramp: "pm25", label: ["PM2.5, yearly average. WHO guideline: 5", "PM2.5, illik orta. ÜST norması: 5"] },
  },
  {
    id: "traffic", icon: "traffic", group: "air", name: ["Traffic intensity", "Nəqliyyat sıxlığı"],
    what: ["Main roads by class. The movement shows the kind of road, not live cars: Baku has no open traffic feed.", "Yol dərəcəsinə görə əsas yollar. Hərəkət yolun növünü göstərir, canlı nəqliyyatı yox: Bakıda açıq trafik məlumatı yoxdur."],
    source: [OSM], updated: ["Road classes 3 Jul 2026", "Yol dərəcələri: 3 iyl 2026"], resolution: ["Road section", "Yol hissəsi"], evidence: "modelled", reliability: 2,
    why: ["Flows are assumed from the class of road. No traffic counts are published for Baku.", "Axınlar yolun dərəcəsinə görə fərz edilir. Bakı üzrə nəqliyyat sayımı dərc olunmur."],
    legend: { kind: "keys", items: [{ colour: "#5B2A86", shape: "line", label: ["Highway, assumed 3,500–4,000 vehicles/h", "Magistral, fərz edilən 3 500–4 000 avtomobil/saat"] }, { colour: "#C2467F", shape: "line", label: ["Main road, 2,200", "Əsas yol, 2 200"] }, { colour: "#F0893E", shape: "line", label: ["Secondary road, 1,200", "İkinci dərəcəli yol, 1 200"] }, { colour: "#F3C258", shape: "line", label: ["Local through road, 600", "Yerli tranzit yol, 600"] }] },
  },
  {
    id: "noise", icon: "noise", group: "air", name: ["Noise pollution", "Səs-küy"],
    what: ["Estimated daytime traffic noise. No noise map of Baku has been published, so this is a model with assumed traffic.", "Gündüz nəqliyyat səs-küyünün təxmini. Bakının səs xəritəsi dərc olunmayıb, bu, fərz edilən trafiklə qurulmuş modeldir."],
    source: [OSM, { text: "CRTN method (1988)", url: "https://www.leicestershire.gov.uk/sites/default/files/field/pdf/2021/9/7/TG15-Calculation-of-Road-Traffic-Noise.pdf" }], updated: ["Model on street data of 3 Jul 2026", "3 iyl 2026 küçə məlumatı ilə model"], resolution: ["10 m model grid", "10 m model şəbəkəsi"], evidence: "modelled", reliability: 2,
    why: ["Buildings are treated as an average screen and aircraft are not included. Expect errors of 5 dB or more on single streets.", "Binalar orta ekran kimi götürülür, təyyarələr daxil deyil. Tək küçədə 5 dB və daha çox xəta gözləyin."], legend: { kind: "ramp", ramp: "noise", label: ["Estimated level in the daytime", "Gündüz üçün təxmini səviyyə"] },
  },
  {
    id: "heat", icon: "heat", group: "air", name: ["Urban heat islands", "Şəhər istilik adaları"],
    what: ["Surface: how hot the ground and roofs are on clear summer mornings, not air temperature. Shade: where buildings and trees shade the street at school-run hours.", "Səth: açıq yay səhərlərində torpağın və damların istiliyi, hava temperaturu deyil. Kölgə: məktəb saatlarında bina və ağacların küçəyə saldığı kölgə."],
    source: [LANDSAT, CHM, { text: "Overture Maps buildings", url: "https://overturemaps.org" }], updated: ["June–August 2024–2026, about 11:20", "İyun–avqust 2024–2026, təxminən 11:20"], resolution: ["100 m thermal, shown at 30 m; shade 3 m model", "100 m termal, 30 m-də göstərilir; kölgə 3 m model"], evidence: "measured", reliability: 4,
    why: ["Surface temperature is measured by satellite. Shade is modelled, and only 5% of buildings have a recorded height.", "Səth temperaturu peyklə ölçülür. Kölgə modeldir, binaların yalnız 5%-nin hündürlüyü məlumdur."], legend: { kind: "ramp", ramp: "lst", label: ["Summer surface temperature", "Yay səth temperaturu"] },
  },
  {
    id: "green", icon: "leaf", group: "nature", name: ["Green spaces", "Yaşıl sahələr"],
    what: ["Parks and gardens, over the share of living vegetation seen from space in July and August. Change compares 2016–2018 with 2024–2026.", "Parklar və bağlar, üstəlik iyul–avqustda kosmosdan görünən canlı bitki payı. Dəyişmə 2016–2018 ilə 2024–2026-nı müqayisə edir."],
    source: [S2, OSM], updated: ["23 Jul – 22 Aug 2026", "23 iyl – 22 avq 2026"], resolution: ["10 m", "10 m"], evidence: "measured", reliability: 4,
    why: ["Measured from cloud-free images of the same season. Small changes can come from a wet or dry year.", "Eyni fəslin buludsuz görüntülərindən ölçülüb. Kiçik dəyişmələr yağışlı və ya quraq ildən yarana bilər."], legend: { kind: "ramp", ramp: "vegetation", label: ["Green vegetation, share of ground", "Yaşıl bitki örtüyü, sahə payı"] },
  },
  {
    id: "trees", icon: "tree", group: "nature", name: ["Tree coverage", "Ağac örtüyü"],
    what: ["Tree crowns taller than 2 m, down to single street trees.", "2 m-dən hündür ağac çətirləri, tək küçə ağaclarına qədər."],
    source: [CHM], updated: ["Images of Oct–Nov 2019", "Oktyabr–noyabr 2019 görüntüləri"], resolution: ["1.2 m", "1,2 m"], evidence: "measured", reliability: 3,
    why: ["Very detailed, but trees planted or lost after 2019 are not in it.", "Çox dəqiqdir, amma 2019-dan sonra əkilən və ya itən ağaclar yoxdur."], legend: { kind: "ramp", ramp: "canopy", label: ["Crown height", "Çətir hündürlüyü"] },
  },
  {
    id: "friendly", icon: "heart", group: "nature", name: ["Child-friendly areas", "Uşaq dostu ərazilər"],
    what: ["The best tenth of populated neighbourhoods: index of 58 or more and road safety of 65 or more. Better than the rest of the city, not a promise of safety.", "Yaşayış məhəllələrinin ən yaxşı onda biri: indeks 58+, yol təhlükəsizliyi 65+. Şəhərin qalanından yaxşıdır, amma təhlükəsizlik vədi deyil."],
    source: [OSM, S2], updated: ["Index of July 2026", "İyul 2026 indeksi"], resolution: ["Hexagons of 0.1 km²", "0,1 km² altıbucaqlılar"], evidence: "modelled", reliability: 3,
    why: ["Follows the index and shares its gaps in sidewalk and lighting data.", "İndeksə əsaslanır, səki və işıqlandırma boşluqları eynidir."], legend: { kind: "keys", items: [{ colour: "#16A578", shape: "fill", label: ["Relatively favourable neighbourhood", "Nisbətən əlverişli məhəllə"] }, { colour: "#0B5D43", shape: "fill", label: ["Park or garden", "Park və ya bağ"] }] },
  },
  {
    id: "schools", icon: "school", group: "places", name: ["School zones", "Məktəb zonaları"],
    what: ["School grounds, and the area reachable within a 250 m walk.", "Məktəb əraziləri və 250 m piyada məsafədə olan zona."],
    source: [OSM], updated: ["3 Jul 2026", "3 iyl 2026"], resolution: ["Building or grounds", "Bina və ya ərazi"], evidence: "mapped", reliability: 4,
    why: ["Courses and duplicates are taken out. Some schools may be missing or have an old name.", "Kurslar və təkrarlar çıxarılıb. Bəzi məktəblər çatışmaya və ya köhnə adla ola bilər."], legend: { kind: "keys", items: [{ colour: "#247BA0", shape: "fill", label: ["250 m walk from a school", "Məktəbdən 250 m piyada"] }, { colour: "#12506B", shape: "dot", label: ["School", "Məktəb"] }] },
  },
  {
    id: "crossings", icon: "crossing", group: "streets", name: ["Dangerous crossings", "Təhlükəli keçidlər"],
    what: ["Mapped crossings of fast or wide roads with no signal, and stretches where no crossing is mapped for more than 150 m each way.", "Sürətli və ya enli yollarda işıqforsuz keçidlər, eləcə də hər iki tərəfə 150 m-dən çox keçidi olmayan hissələr."],
    source: [OSM], updated: ["3 Jul 2026", "3 iyl 2026"], resolution: ["Single crossing", "Tək keçid"], evidence: "mapped", reliability: 3,
    why: ["Volunteers have mapped the centre well and the outer districts less so. A missing crossing may only be missing from the map.", "Könüllülər mərkəzi yaxşı, kənar rayonları zəif xəritələyib. Keçid yalnız xəritədə olmaya bilər."],
    legend: { kind: "keys", items: [{ colour: "#DC4545", shape: "dot", label: ["No signal, fast or wide road", "İşıqforsuz, sürətli və ya enli yol"] }, { colour: "#2FAE88", shape: "ring", label: ["Signal-controlled crossing", "İşıqforlu keçid"] }, { colour: "#DC4545", shape: "dash", label: ["More than 150 m to a mapped crossing", "Xəritədəki keçidə 150 m-dən çox"] }] },
  },
  {
    id: "access", icon: "wheel", group: "streets", name: ["Accessibility", "Əlçatanlıq"],
    what: ["Where the map knows about walking space: footways, tagged sidewalks, steps. Grey streets are unknown, not fine.", "Xəritənin piyada yeri haqqında bildikləri: piyada yolları, səkilər, pilləkənlər. Boz küçələr naməlumdur, yaxşı deyil."],
    source: [OSM, { text: "NASADEM elevation", url: "https://lpdaac.usgs.gov/products/nasadem_hgtv001/" }], updated: ["3 Jul 2026", "3 iyl 2026"], resolution: ["One block", "Bir tin"], evidence: "mapped", reliability: 2,
    why: ["Sidewalk information exists for 14% of the street length. Field audits are the way to fill this.", "Səki məlumatı küçə uzunluğunun 14%-i üçün var. Bunu sahə auditləri doldura bilər."],
    legend: { kind: "keys", items: [{ colour: "#247BA0", shape: "line", label: ["Footway or path", "Piyada yolu"] }, { colour: "#2FAE88", shape: "line", label: ["Sidewalk mapped", "Səki xəritədə var"] }, { colour: "#DC4545", shape: "line", label: ["Mapped as having none", "Səki yoxdur (qeyd olunub)"] }, { colour: "#9AA8A2", shape: "dash", label: ["Unknown", "Naməlum"] }] },
  },
  {
    id: "lighting", icon: "lamp", group: "streets", name: ["Street lighting", "Küçə işıqlandırması"],
    what: ["Streets that volunteers tagged as lit, and mapped lamps. Best on the dark map.", "Könüllülərin işıqlı kimi qeyd etdiyi küçələr və dirəklər. Tünd xəritədə daha yaxşı görünür."],
    source: [OSM], updated: ["3 Jul 2026", "3 iyl 2026"], resolution: ["One block, single lamps", "Bir tin, tək dirəklər"], evidence: "mapped", reliability: 1,
    why: ["Lighting is known for under 1% of the street length. An unlit street here usually means nobody has recorded it.", "İşıqlandırma küçə uzunluğunun 1%-dən azı üçün məlumdur. Burada işıqsız küçə adətən qeyd olunmamış küçədir."],
    legend: { kind: "keys", items: [{ colour: "#F2B632", shape: "line", label: ["Recorded as lit", "İşıqlı kimi qeyd olunub"] }, { colour: "#FFD877", shape: "dot", label: ["Street lamp", "Küçə lampası"] }] },
  },
  {
    id: "construction", icon: "cone", group: "places", name: ["Construction hazards", "Tikinti təhlükələri"],
    what: ["Mapped building sites, quarries and derelict land. Edited since 2023 in full colour, older ones faded: they may be finished.", "Xəritədəki tikinti sahələri, karxanalar və boş ərazilər. 2023-dən sonra yenilənənlər tam rəngdə, köhnələr solğun: bitmiş ola bilər."],
    source: [OSM], updated: ["3 Jul 2026", "3 iyl 2026"], resolution: ["Site outline", "Sahə sərhədi"], evidence: "mapped", reliability: 2,
    why: ["Sites come and go faster than the map is edited. Report new ones to keep this useful.", "Sahələr xəritədən tez dəyişir. Yenilərini bildirin."], legend: { kind: "keys", items: [{ colour: "#F59E42", shape: "fill", label: ["Construction site, edited since 2023", "Tikinti sahəsi, 2023-dən yenilənib"] }, { colour: "#C9A67A", shape: "fill", label: ["Older, may be finished", "Köhnə, bitmiş ola bilər"] }] },
  },
  {
    id: "waste", icon: "bin", group: "community", name: ["Waste and reported hazards", "Tullantı və bildirilən təhlükələr"],
    what: ["Reports from residents. A marker is public only after a moderator has checked it.", "Sakinlərin müraciətləri. İşarə yalnız moderator yoxladıqdan sonra açıq olur."],
    source: [{ text: "SafeSteps community reports", url: "#report" }], updated: ["Live", "Canlı"], resolution: ["Point placed by the reporter", "Bildirənin qoyduğu nöqtə"], evidence: "community", reliability: 2,
    why: ["Shows what people chose to report. An empty area has no reports, it is not proven clean.", "İnsanların bildirdiklərini göstərir. Boş ərazidə müraciət yoxdur, bu onun təmiz olduğunu sübut etmir."],
    legend: { kind: "keys", items: [{ colour: "#F59E42", shape: "dot", label: ["Verified", "Təsdiqlənib"] }, { colour: "#247BA0", shape: "dot", label: ["Referred to authorities", "Qurumlara göndərilib"] }, { colour: "#16A578", shape: "dot", label: ["Resolved", "Həll olunub"] }] },
  },
];
export const LAYER = Object.fromEntries(LAYERS.map((l) => [l.id, l])) as Record<LayerId, LayerInfo>;

export const EVIDENCE: Record<Evidence | "unknown", Text> = {
  measured: ["Measured", "Ölçülüb"], mapped: ["Mapped", "Xəritədən"], modelled: ["Modelled", "Model"], community: ["Community", "İcma"], unknown: ["Unknown", "Naməlum"],
};
