# Level

A live 3D fitting room for the browser. Pick a piece from the collection and it is fitted onto you in a camera mirror as a 3D garment, following your shoulders, arms, hips and head as you move. Turn side-on and you see the side of the shirt; turn around and you see its back.

![The heritage polo from the front, three-quarter, side and back](assets/turnaround.png)

You can also try on a top from a photo: upload a front-on product shot, pick a cut (polo, T-shirt, shirt, sweater, jacket) and the photo becomes the front of a 3D garment in that cut.

It is a static site: plain HTML, CSS and JavaScript, with no build step and no server needed.

## Run it

Open `index.html` in Chrome or Edge. The page and the camera both work straight from the file, with no server.

To publish, host the folder on any static host with HTTPS (GitHub Pages, Netlify, Cloudflare Pages). Browsers only allow camera access on `https://`, `localhost`, or a local file.

## How it works

| File | Role |
| --- | --- |
| `index.html`, `css/styles.css` | Page structure and styling |
| `js/catalog.js` | The product list. Edit this to change the collection |
| `js/garments.js` | Draws every piece flat on a canvas: thumbnails, eyewear, hats, and the 2D fallback for tops |
| `js/wear3d.js` | The 3D garments: builds each top as a mesh (torso, sleeves, collar) from the tracked body every frame, with procedural fabric |
| `js/shots.js` | Product photography: renders each top with the 3D engine from the front, three-quarter, side and back, for the cards and the product panel |
| `js/scan.js` | The guided 360° tracking scan and its report |
| `js/photo.js` | Turns an uploaded garment photo into a texture: keys out the background and crops the torso |
| `js/mirror.js` | Camera, body tracking, smoothing, the idle 3D mannequin, and the live overlay |
| `js/app.js` | Search, filters, layer toggles and the rest of the UI |

The scripts are plain (non-module) files loaded in that order and share one `window.Level` namespace, which is what lets the page run from a local file.

Each piece is drawn procedurally from a pose (shoulders, elbows, wrists, hips, eyes, ears). The mirror passes in tracked landmarks; the catalogue thumbnails and the idle mannequin pass in fixed poses. That means a new product needs only a catalogue entry, not artwork.

Body tracking uses [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) (the "full" model). Each frame gives 33 landmarks twice over: image positions, which line up with the video, and metric 3D world positions. The mirror takes x and y from the first and depth from the second, scaled to pixels, so every joint has a depth. Which way is "towards the camera" is calibrated from the face (the nose sits in front of the ears) rather than assumed. A One Euro filter smooths each coordinate: steady when you stand still, quick when you move.

3D uses [three.js](https://threejs.org). Each top is rebuilt every frame from the body: a torso shell whose cross-sections follow the shoulder and hip lines (so it twists and turns with you), sleeves swept along the arms with a rounded sleeve head, and a collar (crew, polo, shirt or stand). Fabric, stripes, checks, cables, plackets, buttons, zips, pockets, crests and rib trims are painted procedurally from the catalogue entry, with a knit or weave normal map for texture. Invisible occluders for the head, neck, forearms and hands let your arms pass in front of the shirt.

Tracking extras, drawn from how other try-on mirrors work (Snap's 3D garment Lenses, Zeekit/Walmart's body-segmented overlays, the MediaPipe and three.js try-on demos):

- **Body outline clipping.** The tracker also returns a person segmentation mask, and the garment is clipped to your outline, softened at the edge, so it hugs your silhouette instead of floating past it.
- **Room lighting.** The camera image is sampled every few frames for brightness and colour cast, and the 3D lights follow it, so the shirt sits in the same light as you.
- **Motion prediction.** The One Euro filter leads by a few milliseconds along each joint's velocity, cutting visible lag when you move quickly.
- **Back-facing fix.** When you turn your back, the tracker often keeps left and right in their front-facing places; the mirror detects this from the body's orientation and swaps them back.
- **Accuracy setting.** Fastest, Balanced or Most accurate swaps between MediaPipe's lite, full and heavy models.
- **Measurements.** "Measure me" collects four seconds of world landmarks and takes the median shoulder width, torso length and arm length, estimates chest and height, and suggests a size. Numbers from a tape measure or a 3D body scan override the estimate. Settings and measurements are kept in the browser's local storage only.

If camera access was already allowed for the site, the mirror opens on its own; adding `#camera` to the URL does the same.

The libraries and model are downloaded from `cdn.jsdelivr.net` and `storage.googleapis.com` on first use, then run in the browser. Camera frames and uploaded photos stay on the page and are never uploaded. If the tracker cannot load, the mirror still opens and centres the piece so it can be placed with the fit sliders; if 3D cannot start, tops are drawn flat instead.

## Adding a product

Add an entry to `PRODUCTS` in `js/catalog.js`:

```js
{ id: 'plum-tee', name: 'Plum tee', line: 'Level Core', category: 'tees', slot: 'top',
  kind: 'tee', color: '#5b2a4a', accent: '#4a213c', price: 32,
  material: 'Combed cotton', blurb: 'A short description.' }
```

- `slot` is `top`, `eyewear` or `hat`. One piece per slot can be worn at a time.
- `kind` picks the cut: `tee`, `polo`, `rugby`, `long`, `shirt`, `sweater`, `quarterzip`, `jacket`; `square`, `round`, `aviator`; `beanie`, `cap`, `bucket`.
- `pattern` (tops only) is `stripe`, `pinstripe`, `plaid`, `cable`, `gingham`, `hoop` (rugby hoops) or `chambray`, drawn in `accent`.
- `emblem` (tops only) is the thread colour of a small embroidered chest crest; `emblemDot` colours its centre.
- `trim` colours the collar, cuffs and hem rib (for example a rugby shirt's white collar); `tipping` adds two fine stripes to them.
- `family` groups the colours of one style, and `colorName` names each one: the collection shows one card per style with colour dots, and the product panel shows swatches.
- `tag` puts a short label such as "New" on the card.

## Limits

The catalogue is sample data with placeholder names and prices. Each garment is a parametric model scaled to the tracked body, not a measured or physically simulated fit: it does not drape, fold or swing like cloth.

Tracking is single-camera, so depth is estimated. The tracker is strongest facing the camera and side-on; with your back fully to the camera it can confuse left and right. A shirt you are actually wearing is not removed from the image, so a close-fitting layer underneath looks best. Uploaded photos supply the front only: the sides, back and sleeves take the photo's average colour.
