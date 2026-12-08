# Hollowmere

A first-person co-op puzzle game for two players, played in the browser.

On a stormy night, siblings Mira and Theo Vane return to their late grandfather's house by the lake. The storm cuts the power and the old doors seal them apart: Mira upstairs in the study, Theo down in the cellar. Their only link is a pair of walkie-talkies. Somewhere in the static, their grandfather Elias's voice is still on the air.

Neither sibling can solve anything alone. One sees the clue and the other works the machine, so the game is played by talking: describe what you see, listen, try.

## Play

```bash
npm install
```

```bash
npm start
```

Open <http://localhost:3000> in Chrome or Edge on a desktop or laptop (it needs a mouse and keyboard).

- **Host a game** gives you a four-letter house code and an invite link.
- **Join a friend** takes that code.
- **Play alone** lets you control both siblings and switch between them with Tab.

Each player picks a sibling in the lobby and presses *I'm ready*. The game starts when both are ready.

### Playing with a friend

The server prints its LAN addresses on start, for example `http://192.168.1.20:3000`. A friend on the same network opens that address and joins with the code.

Over the internet, either host it or tunnel it:
- Host the folder on any Node host that allows WebSockets (Render, Railway, Fly.io, a VPS). The server reads `PORT` from the environment.
- Or expose your local server with a tunnel such as `cloudflared tunnel --url http://localhost:3000`.

The page and the game traffic go through the server. Voice chat is peer to peer over WebRTC, using public STUN servers to find a route. On most home networks this just works. On strict corporate or mobile networks voice may fail to connect; the typed radio (Enter) always works.

Browsers allow the microphone only on `https://` or `localhost`. Over plain `http://` on a LAN, voice is unavailable but typed chat still works. A tunnel or a host with HTTPS gives you voice.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Shift / C | Run / crouch |
| E or left click | Use (right click turns a dial or valve back) |
| F | Torch |
| V (hold) | Talk on the radio |
| Enter | Type on the radio |
| J / H | Journal / hint |
| Q | Skip a line of dialogue |
| Tab | Switch sibling (solo only) |
| Esc | Pause |

The settings cover graphics quality (Low, Medium, High, Ultra), mouse sensitivity, field of view, volumes, inverted look and spoken dialogue. Quality is picked automatically on first run. Add `?quality=low` to the URL to force a preset.

## The story

Five chapters, each a puzzle split between the two siblings:

1. **Static.** Theo is in the dark at the cellar fuse box. Mira has Grandpa's wiring sketch.
2. **Words Without Shapes.** Mira's door has a four-glyph lock. The code is chalked on Theo's workshop wall.
3. **Rose's Song.** A music box upstairs plays Grandma Rose's song. Theo has to play it back on a pipe organ.
4. **Pressure.** Theo turns the boiler valves. Only Mira can read the gauges.
5. **Resonance.** In the glass conservatory, both levers must be pulled at the same moment.

Puzzle solutions are generated from a seed, so each game is different. Six cassette tapes hidden around the house fill in the family's story.

## How it is made

Everything is generated in code: there are no image, model or audio files.

- **Rendering.** [three.js](https://threejs.org) with physically based materials.
  - Textures (wood, damask wallpaper, brick, stone, rugs, brass, copper, iron) are painted procedurally on canvases at load time, with normal and roughness maps.
  - Post-processing: ambient occlusion (GTAO), bloom, a film grade (vignette, grain, split tone) and SMAA.
  - Custom shaders draw the sky with moon, clouds and lightning, the fire, GPU rain, dust motes and light shafts.
- **Sound.** Synthesised live with the Web Audio API: rain, thunder, footsteps, the organ, the music box, the score, and a band-pass and distortion "walkie-talkie" chain that both the radio broadcasts and your partner's voice pass through.
- **Networking.** A small Node server with WebSocket rooms. It runs the same game logic as solo play (`public/shared/`). The server is the authority on puzzle state, so both players always see the same house.

| Path | Role |
| --- | --- |
| `server/server.js` | Static files, WebSocket rooms, health check at `/health` |
| `public/shared/logic.js` | Rules, puzzle generation and state (shared by server and client) |
| `public/shared/room.js` | A room: players, lobby, relaying actions, poses, chat and voice signalling |
| `public/js/main.js` | Boot, menus, lobby, game flow, input and the main loop |
| `public/js/world.js` | The house: rooms, furniture, lights, weather, collisions |
| `public/js/puzzles.js` | Interactive objects, doors and puzzle machines |
| `public/js/story.js` | Chapters, objectives, radio broadcasts, tapes and the ending |
| `public/js/player.js` | First-person movement, hands and radio, the partner's avatar |
| `public/js/render.js` | Renderer, quality presets and post-processing |
| `public/js/textures.js`, `docs.js` | Procedural textures and in-game documents |
| `public/js/audio.js` | Procedural sound and music |
| `public/js/voice.js` | Push-to-talk voice over WebRTC |
| `public/js/net.js` | Online connection, and the in-page room used for solo play |

## Tests

```bash
npm test
```

This runs the game-logic unit tests.

There are also two browser playthroughs that drive the real game in headless Chromium. One plays solo from start to finish. The other connects two players and checks the lobby, voice, chat, pose sync, permissions, every puzzle, the ending, restart and disconnects. Start the server first, then:

```bash
npm i -D playwright && npx playwright install chromium
```

```bash
node test/e2e/solo.cjs
```

```bash
node test/e2e/online.cjs
```
