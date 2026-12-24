# Level

A mirror that dresses you. Turn on your camera, pick something off the rail, and it is fitted to your body in 3D as you move and turn around.

![Three mannequins in Level clothes](assets/lookbook.webp)

It is a static site: plain HTML, CSS and JavaScript, with no build step and no server needed. Open `index.html` in Chrome or Edge, or host the folder anywhere with HTTPS (browsers only allow the camera on `https://`, `localhost` or a local file).

## How the clothes are made

The garments are not drawn. They are cut, sewn and draped, once, by the scripts in `tools/drape`:

1. **Pattern** (`pattern.py`). Front, back, sleeves and collar are drafted flat, in centimetres.
2. **Body** (`body.py`). A 182 cm body with a 102 cm chest, built from MakeHuman's CC0 base mesh.
3. **Sew and drape** (`drape.py`, `solver.c`). A cloth solver joins the seams on the body and lets gravity find the folds: at rest, then with the arms down, out, up, forward and bent.
4. **Pack** (`export.py`). Each drape becomes one file in `js/data`: the mesh, its bone weights, the change in shape for each pose, baked soft shadow, and the outline of every pattern piece.
5. **Photograph** (`textures.js`, `shoot.py`, `extras.py`, `scene.py`). The same files are rendered with Blender's Cycles for the product pictures in `assets/shop`.

In the browser:

| File | Role |
| --- | --- |
| `js/catalog.js` | The product list. Edit this to change the collection |
| `js/cloth.js` | Paints fabric, stripes, stitching, plackets, buttons, zips and ribs onto the flat pattern pieces, as colour and as relief |
| `js/extras.js` | Hats and glasses, as 3D models |
| `js/wear3d.js` | The fitting engine: bends each drape to the tracked skeleton and blends its folds between the simulated poses |
| `js/mirror.js` | Camera, body tracking, smoothing, the idle mannequin and the live picture |
| `js/scan.js` | The guided 360° tracking scan and its report |
| `js/photo.js` | Turns a photo of a garment into the front of a 3D one |
| `js/shots.js` | Finds product pictures, or renders them for uploaded garments |
| `js/garments.js` | Flat drawings, used only if 3D can't start |
| `js/app.js` | The page |

## How it follows you

[MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) finds 33 points on the body, both in the picture and in metres. x and y come from the first, depth from the second.

- **Bones.** Shoulders, elbows, wrists and hips place ten bones. Raising an arm lifts the collarbone, as it does on a person.
- **Folds.** Each arm's direction and bend decide how much of each simulated pose to mix in.
- **Swing.** Loose cloth lags behind, overshoots a little and settles.
- **Hidden body.** An invisible body moves inside the garment, so your neck, arms and hands hide the right parts of it and cast shadows on it.
- **Cover.** The person mask measures how wide you are at the waist in what you have on, and the garment widens to cover it.
- **Head.** Ears and eyes give the head's turn and nod for hats and glasses.
- **Light.** The room's brightness and colour are sampled from the camera and applied to the lights.
- **Back view.** Trackers often report a back view as a mirrored front; with no face in sight, left and right are swapped back.

"Measure me" takes medians over four seconds to suggest a size. Settings and measurements stay in the browser's local storage. The libraries and the tracking model come from `cdn.jsdelivr.net` and `storage.googleapis.com`; camera frames and photos never leave the page. Adding `#camera` to the address opens the mirror straight away.

## Adding a product

Add an entry to `PRODUCTS` in `js/catalog.js`:

```js
{ id: 'plum-tee', name: 'Plum tee', line: 'Level Core', category: 'tees', slot: 'top',
  kind: 'tee', color: '#5b2a4a', accent: '#4a213c', price: 32,
  material: 'Combed cotton', blurb: 'A short description.' }
```

- `slot` is `top`, `eyewear` or `hat`.
- `kind` picks the cut: `tee`, `polo`, `rugby`, `long`, `shirt`, `sweater`, `quarterzip`, `jacket` (with `rib: true` for a bomber); `square`, `round`, `aviator`; `beanie`, `cap`, `bucket`.
- `pattern` is `stripe`, `pinstripe`, `plaid`, `cable`, `gingham`, `hoop` or `chambray`, in `accent`.
- `trim` colours the collar and cuffs, `tipping` adds fine stripes to them, `emblem` is the thread colour of a small crest.
- `family` groups the colours of one style, and `colorName` names each.

It can be worn at once. For its pictures, run `textures.js` and then `shoot.py`; until then the page shows a flat drawing.

## Rebuilding the clothes

```sh
pip install bpy==5.1.2 scipy pillow fast-simplification
git clone --depth 1 https://github.com/makehumancommunity/makehuman
export MAKEHUMAN=$PWD/makehuman DRAPE_OUT=/tmp/drape && mkdir -p $DRAPE_OUT
cd tools/drape
gcc -O3 -march=native -ffast-math -shared -fPIC solver.c -o $DRAPE_OUT/solver.so -lm
python drape.py polo && python export.py polo
```

## Limits

The catalogue is sample data with placeholder names and prices. The folds come from a simulation on one body and are carried over to yours, so it shows how a cut hangs, not whether a size fits.

One camera has to guess at depth, and it sees least when your back is turned. What you are wearing is covered, not removed, so close-fitting clothes work best underneath. An uploaded photo supplies the front only; the rest takes its colour.
