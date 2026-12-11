# Hollowmere

A first-person co-op puzzle game for two, played in the browser.

On a stormy night, siblings Mira and Theo Vane return to their late grandfather's house by the lake. The storm cuts the power and the old doors seal them apart: Mira upstairs in the study, Theo down in the cellar. Their only link is a pair of walkie-talkies. Somewhere in the static, their grandfather Elias's voice is still on the air.

Neither sibling can solve anything alone. One sees the clue and the other works the machine, so the game is played by talking: describe what you see, listen, try. Halfway through they find each other, and in the end they have to walk out into the garden together.

## Play

Hollowmere is a static web page. Open `public/index.html` from any web server, or run the bundled one:

```bash
npm install
```

```bash
npm start
```

Then open <http://localhost:3000> in Chrome, Edge or Firefox on a computer with a mouse and keyboard.

From the title screen:

- **Play with a friend** gives you a four-letter house code and an invite link to send.
- **Join a friend** takes that code (an invite link fills it in for you).
- **Play with a companion** puts a bot in the other sibling's shoes. It walks its half of the house, reads you its clues over the radio, and does what you tell it.

Then each of you clicks Mira or Theo by the library fire and presses Ready.

### Talking

Hold **V** to talk to a friend by voice, or to the companion (see below). Press **Enter** to bring up the radio. From there you can type, or use the reply buttons. They turn what you see into a clear sentence: you pick the fuse symbols, glyphs, pipes or valves and it sends something like "Sun up, moon down." Your partner's lines show as subtitles, and everything is kept in the radio log. The companion understands the same sentences, so you can also type plainly: "open red twice", "pipes 2, 5, 1, 3, 4", "eye, fish, key, waves".

### Talking with the companion out loud

With the companion the radio has an open mic: just talk. It hears when you start and stop speaking, writes down what you said, and your sibling answers out loud, a sentence at a time as the reply is written. You can talk over them to cut in. Press **M** to mute or unmute the mic, or hold **V** to talk only while the key is down. Settings → *Open mic* turns hands-free listening off.

The radio tries every way it has to hear you, best first, and moves on by itself when one fails:

1. **A voice service** (ElevenLabs Scribe or Fish Audio), when a key is set (see below).
2. **Your browser's own speech recognition** (Chrome, Edge, Safari).
3. **Whisper running inside the page** (works in any modern browser, with no account). The first time, it downloads a speech model of about 80 MB, then works offline. The progress shows on the mic line.

What your sibling says to you is screened against what you just heard, so the radio does not answer its own echo.

#### Real human voices

Mira, Theo and Grandpa Elias can speak with recorded human voices from [ElevenLabs](https://elevenlabs.io) or [Fish Audio](https://fish.audio): a warm woman's voice for Mira, a younger man's for Theo, and an old man's for Elias. Without a key, the game falls back to the best voice your browser has.

- **On the Node server**, set `ELEVENLABS_API_KEY` or `FISH_API_KEY`. The server speaks and listens for everyone who plays on it, and the key never reaches the browser. `HOLLOWMERE_VOICE=elevenlabs|fish|off` picks a provider. `HOLLOWMERE_VOICE_MIRA`, `HOLLOWMERE_VOICE_THEO` and `HOLLOWMERE_VOICE_ELIAS` swap in any voice ID from your voice library.
- **On a static host**, paste an ElevenLabs or Fish Audio key in Settings. It is kept only in that browser and sent only to that service.

ElevenLabs speech uses `eleven_v4_turbo` (falling back to `eleven_flash_v2_5`) and listens with `scribe_v3`. Fish Audio uses `s3-pro` and `transcribe-2-pro`. Both are told the game's own words (Mira, Theo, fuse, glyph, valve…) so they spell them right.

#### A companion you can talk to

How well it understands you depends on whether Claude is available:

- **With Claude**, it is a real conversation. Ask it anything ("who was Rose?", "are you scared?", "which pipe was it again?", "what are you doing right now?"), and it answers in character, remembers what you both said, and helps when you are stuck. When you tell it what to do ("uh, the sun one goes up, and so does the star, everything else down") it acts on it, several things in a row if you ask. The game's own rules carry out what it does, so Claude can neither solve your half for you nor break a puzzle. Claude only sees what your sibling can see on their side.
- **Without Claude**, the companion understands set phrases, the same ones the reply buttons write.

There are two ways to turn Claude on:

1. **On the Node server**, give it a Claude credential: `ant auth login` (a Claude Console sign-in), or set `ANTHROPIC_API_KEY`. The server prints whether the companion understands free speech, and everyone who plays on it gets it, with nothing to set up in the browser. The model is `claude-opus-5-5` at low effort, for quick replies. Set `HOLLOWMERE_MODEL` to use another one, `HOLLOWMERE_EFFORT` for another effort level, or `HOLLOWMERE_AI=off` to turn it off.
2. **On a static host** such as GitHub Pages, paste your own Claude API key in Settings. It is kept only in that browser and sent only to Anthropic. Use a key from a workspace with a spending limit: anyone who uses that browser can use it.

What goes where: the words you say and what your sibling knows in that moment go to Claude. Your recorded speech goes to the voice service if one is set, or to your browser's speech service (Chrome and Edge use their own servers), or nowhere at all with in-page Whisper.

### Putting it online

**Any static host (GitHub Pages, Netlify, itch.io, a plain web server).** Upload the `public/` folder. Online play then runs peer to peer. The host's browser runs the game and the friend connects to it directly over WebRTC. The free [PeerJS](https://peerjs.com) broker only introduces the two browsers. Nothing else is needed.

To turn on GitHub Pages for this repository:

1. In the repository's **Settings → Pages**, set **Source** to *GitHub Actions*.
2. In **Settings → Environments → github-pages**, allow the branch you deploy from (by default only the default branch may deploy).
3. Push, or run the *Pages* workflow by hand (`.github/workflows/pages.yml`). The game appears at `https://<you>.github.io/<repository>/hollowmere/`, next to whatever the root of the repository already publishes.

**The Node server (`npm start`).** It serves the page and also runs games itself over WebSockets. The page notices this and uses the server instead of peer to peer. Use it on a LAN (the server prints its addresses) or on any Node host that allows WebSockets. The server reads `PORT` from the environment.

Browsers only allow the microphone on `https://` or `localhost`. Without it, the typed radio and reply buttons still work. Voice goes directly between the two browsers. On very strict networks it may not connect, but the typed radio always does.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Shift / C | Run / crouch |
| E or left click | Use (right click turns a dial or valve back) |
| F | Torch |
| V (hold) | Talk by voice |
| M | Mute or unmute the open mic (companion) |
| Enter | Radio: type, or use the reply buttons |
| J / H | Journal / hint |
| Q | Skip a line of dialogue |
| Esc | Pause |

The settings cover graphics quality (Low, Medium, High, Ultra), subtitle size, mouse sensitivity, field of view, volumes and inverted look. *Keep the frame rate up* lowers the render resolution for a while when frames run long, then climbs back. Quality is picked automatically on first run. Add `?quality=low` to the URL to force a preset, or `?fps` to show the frame rate.

## The story

Six chapters:

1. **Static.** Theo is in the dark at the cellar fuse box. Mira has Grandpa's wiring sketch.
2. **Words Without Shapes.** Mira's door has a four-glyph lock. The code is chalked on Theo's workshop wall.
3. **Rose's Song.** A music box upstairs plays Grandma Rose's song. Theo has to play it back on a pipe organ.
4. **Pressure.** Theo turns the boiler valves. Only Mira can read the gauges.
5. **Resonance.** In the glass conservatory, both levers must be pulled at the same moment.
6. **Out.** The garden door opens. The night ends when both of you are outside.

Puzzle solutions are generated from a seed, so each game is different. Six cassette tapes hidden around the house fill in the family's story.

## How it is made

- **Rendering.** [three.js](https://threejs.org) (vendored in `public/vendor/three`) with physically based materials.
  - **Textures.** Wood, damask wallpaper, brick, stone, rugs, brass, fir needles and leaves are painted in code on canvases at load time.
  - **Trees.** Firs are instanced branch cards with a needle texture, drooping in whorls around the trunk and swaying in the wind. Bushes have a shell of leaf cards.
  - **Post-processing.** Ambient occlusion (GTAO), bloom, a film grade and SMAA.
  - **Shaders.** Custom shaders draw the sky, fire, rain, dust and light shafts.
- **Speed.** Static furniture is merged per material in 4 m cells. Shadow maps are redrawn on a schedule rather than every frame. The render resolution adapts to keep the frame rate up.
- **Characters.** Mira and Theo are the Mixamo *X Bot* rig (from the three.js examples) with mocap idle, walk and run, dressed in code. Coats, trousers and sleeves are fitted to the body and skinned to its bones. Gloves, boots and hair are cut from the body mesh, and scarves, hats and the backpack ride on bones. Simple two-bone IK makes them hold the radio to their mouth when they talk and point the torch where they look. In first person you see your own gloved hands holding the radio and the torch.
- **Sound.** Synthesised live with the Web Audio API: rain, thunder, footsteps, the organ, the music box and the score. A walkie-talkie filter chain colours the radio broadcasts and your partner's voice.
- **The companion.** `bot.js` plays a sibling through the same messages a person sends. It walks set routes, says its clues, and understands radio sentences with `parse.js`.
- **Networking.** One `Room` (`public/shared/room.js`) runs the rules (`logic.js`), wherever it lives: in the Node server, in the host's browser (peer to peer), or in your page with the companion. The Room is the authority, so both players always see the same house.

| Path | Role |
| --- | --- |
| `server/server.js` | Static files and WebSocket rooms |
| `public/shared/logic.js`, `room.js` | Rules, puzzle generation and state; a room of two players |
| `public/js/main.js` | Boot, menus, the lobby by the fire, game flow, input and the main loop |
| `public/js/net.js` | Transports: server, peer to peer, and the in-page room with the companion |
| `public/js/bot.js`, `parse.js` | The companion, and the radio-sentence parser it uses |
| `public/js/radiopad.js` | The radio's reply buttons |
| `public/js/characters.js` | Dressing, posing and animating Mira and Theo, and the first-person arms |
| `public/js/world.js`, `vegetation.js` | The house and garden, lights, weather, trees, collisions |
| `public/js/puzzles.js` | Interactive objects, doors and puzzle machines |
| `public/js/story.js` | Chapters, objectives, broadcasts, tapes and the ending |
| `public/js/player.js` | First-person movement, and your partner's avatar |
| `public/js/render.js` | Renderer, quality presets, post-processing and adaptive resolution |
| `public/js/textures.js`, `docs.js`, `props.js` | Procedural textures, in-game documents and furniture |
| `public/js/audio.js`, `voice.js` | Procedural sound; push-to-talk voice over WebRTC |
| `public/js/mic.js`, `whisper-worker.js`, `speech.js` | Open mic with speech detection, the three ways of hearing you, and the voices that answer |
| `public/shared/voicecloud.js` | ElevenLabs and Fish Audio speech and transcription, for the server and the browser |

`scripts/vendor.mjs` copies three.js and PeerJS from `node_modules` into `public/vendor`.

## Credits

- [three.js](https://threejs.org), MIT licence.
- [PeerJS](https://peerjs.com), MIT licence.
- *X Bot* character and animations by [Mixamo](https://www.mixamo.com), as shipped with the three.js examples.
- Hands built from [MakeHuman](http://www.makehumancommunity.org)'s base mesh and skin weights, CC0 (`tools/build-hands.mjs` makes `public/assets/models/hands.json` from a MakeHuman checkout).
- The radio and flashlight held in first person are modelled in Forma's pipe DSL (`tools/forma/props.forma`), exported to `public/assets/models/props.glb` with `npx forma-3d` (the engine is GPL-3; the model it produced is ours).
- [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript), Apache 2.0 licence, bundled for the browser in `public/vendor/anthropic/`.
- In-page speech recognition: [Transformers.js](https://github.com/huggingface/transformers.js) (Apache 2.0) running OpenAI's [Whisper](https://github.com/openai/whisper) base.en model (MIT licence) in its [ONNX export](https://huggingface.co/onnx-community/whisper-base.en), loaded from jsDelivr and Hugging Face on first use.
- Voices from the [ElevenLabs](https://elevenlabs.io) and [Fish Audio](https://fish.audio) libraries, when you bring a key.
- Fonts under the SIL Open Font License, via [Fontsource](https://fontsource.org): IM Fell English (Igino Marini), Courier Prime (Alan Dague-Greene), and Source Sans 3 (Adobe).

## Tests

```bash
npm test
```

This runs the unit tests for the game logic, the radio-sentence parser, the companion's requests to Claude (including replies streamed a sentence at a time), and the ElevenLabs and Fish Audio requests. All of them use stand-ins, so no key is needed.

Two browser playthroughs drive the real game in headless Chromium:

- `companion.cjs` plays all six chapters as Mira, telling the bot (Theo) what to do over the radio.
- `online.cjs` connects two players and checks the lobby, voice, chat, pose sync, permissions, every puzzle, the garden exit, restart and disconnects.

Start the server first, then:

```bash
npm i -D playwright && npx playwright install chromium
```

```bash
node test/e2e/companion.cjs
```

```bash
node test/e2e/online.cjs
```

To test peer-to-peer play instead, serve `public/` with any static server and run a local PeerServer:

```bash
npx peerjs --port 9000 --host 127.0.0.1
```

```bash
BASE='http://localhost:8124/?peer=127.0.0.1:9000/' node test/e2e/online.cjs
```
