# Skybound

Skybound is a desktop browser platformer built with JavaScript, Three.js, and Vite. It has four levels:

1. **The Drifting Isles** — climb six floating islands to a golden portal 7.3 units above the start, with the Spire's great tree looming ahead.
2. **The Spire** — climb 17 islands spiralling about a lap and a half around the trunk of a giant ancient tree to a portal 26.8 units up. Platforms are smaller (down to 1.4 units), rises reach 1.9 units against a jump apex of about 2.3, and several jumps need timing: a lift that bobs 0.9 units, platforms sliding up to 1.1 units, and a long gap. The trunk hides the far side of each lap from the default camera, and the route back toward the camera is out of view, so you need Q/E to find the way.
3. **The Jelly Drift** — you set off from the crown of the Spire's great tree and cross 14 small islands, zigzagging left and right up to a portal 19.6 units high, toward the burning tree on the horizon. The sky darkens from warm dusk into the storm as you go, with rain and distant lightning over the last stretch. Ten glowing sky jellies patrol on fixed, learnable paths: some sweep across gaps, some bob up and down through jump arcs, and some circle islands. Touching one sends you back to the first island.
4. **The Storm Crown** — the final climb, in a dark storm with rain and lightning. Twenty islands spiral about two and a half laps around the dead, burning tree from the Jelly Drift, and a final jump lands on its flat, smouldering top, where the portal stands 31.6 units up. It combines the earlier challenges: moving and bobbing platforms, small ledges, drifting fire motes (which follow the same kinds of patrols as the jellies), and jumps hidden behind the trunk. Fires smoulder in hollows up the trunk, and its cracks blaze when lightning strikes; they are scenery and do not hurt. Three violet shortcuts each climb a whole lap straight up the outside on storm lifts (islands that rise and fall several units), skipping 8 jumps with 4. Each shortcut's hardest jump is harder than any jump on the main-route section it skips. Four main-route islands are storm-charged: corner coils flicker as a warning, then the island glows blue and crackles with sparks for 1 second in every 3. Touching one while it is live electrocutes you back to the start, so the long route asks you to wait out the charge rather than make harder jumps.

Reaching a portal unlocks the next level. To jump straight to a level while testing, open the page with `?level=2`, `?level=3`, or `?level=4`. Add `?autoplay` (for example `?level=4&autoplay`) to watch the jump solver play: it plans the fastest route it can find, taking shortcuts when they are quicker, and replays it through the normal game loop. You can still turn the camera with Q / E, and autoplay times are never saved as best times. Jumps last about 0.62 seconds on level ground.

## Run locally

Use Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Open the URL Vite prints in a browser that supports WebGL 2. Select **Start exploring**, then use **WASD** or the **arrow keys** to move, **Space** to jump, and **R** to restart. Falling returns you to the first island of the current level.

Press **Q** or **E** to orbit the camera 90 degrees to the player's right or left (turning the view left or right) with a 0.35-second tween. Each press adds a quarter-turn; holding a key does not repeat it. Movement follows the current camera view, including during a turn. Restarting or falling restores the original camera angle.

The HUD shows the run **TIME** and your **BEST** for the current level. The clock counts physics time, so it pauses while a panel is open. Falling or being stung keeps the clock running, and **R** starts a fresh run. Fastest times are saved per level in `localStorage` under `skybound.bestTimes`, appear on the level's start panel, and are compared with your result on the finish panel.

Each level has gold coins: some on islands (rarely dead centre), some hanging in the air just off an edge, and some between islands where you grab them mid-jump. The coin counter next to the level number shows coins collected this run. Coins you collect stay collected when you fall, get stung, or get electrocuted, but **R** puts them all back. The Storm Crown has coins on both the main route and its shortcuts, so collecting them all means dropping back to the start and climbing the other way. The most coins you have collected in one run is saved as you pick them up (`skybound.bestCoins`, never from autoplay), and the counter's coin gets a gold ring as soon as you have collected them all, whether or not you then finish the level.

Movement changes direction instantly, but the character's body turns smoothly to face the new direction along the shortest arc. Adjust `TURN_RATE` in [`src/avatar.js`](src/avatar.js) to make him turn faster or slower.

Moving islands drift and bob, carrying you while you stand on them. Starting and finish islands stay still. Restarting or falling resets the movement cycle.

## Sound

All audio is synthesized in the browser with the Web Audio API ([`src/audio.js`](src/audio.js)); there are no audio files. Each level has its own chiptune (pulse, triangle, and noise voices), written in a small step notation in [`src/music.js`](src/music.js). The Jelly Drift's tune switches from a dreamy dusk theme to a tense minor one as the storm closes in. Jumps, landings, coins, falls, stings, burns, shocks, camera turns, and the finish all have their own sounds. Burning hollows, charged islands, jellies and fire motes, and the portal are placed in 3D: you hear them from the player's position, panned to match the camera, and they fade to silence beyond a few units (see `RANGES`). On the Storm Crown a low roar follows the burning hollow nearest you, so the blaze swells as you climb past it. Storm levels add rain, wind, and thunder that rolls in after each flash. Audio starts when you press Play; press **M** or the speaker button in the bottom-right corner to mute.

## Screen effect

A CRT look (on by default) from [three-crt-screen](https://github.com/fracturelabsgames/three-crt-screen) (MIT, vendored in [`src/vendor/three-crt-screen`](src/vendor/three-crt-screen) because it isn't on npm). The scene renders into a texture, which is drawn full-screen through the CRT material ([`src/crt.js`](src/crt.js)). The `skybound` look has soft scan lines and a slight curve, with no glitches or static that could hide a jump. Press **C** to turn it on or off; the choice is saved under `skybound.crt`, and `?crt=off` turns it off for one visit. The HUD is HTML, so it stays crisp on top.

## Make it yours

- Edit the `levels` array in [`src/game.js`](src/game.js) to change routes or add levels. Each level has `islands`, a `portal` (with `facing` in radians), an optional solid `tower` (a giant tree: `kind: 'tree'` or `'deadTree'`, with `radius`, `bottom`, and `top`; `summit: true` breaks it off flat so an island with `stump: true` can sit on top), optional `scenery` trees that are only for show, optional `enemies` (`foe: 'mote'` draws them as fire motes instead of jellies), an optional `sky` theme (colours, `fog` distances, and `storm: true` for rain and lightning) and `skyEnd` theme that the sky blends into as you near the portal, and an `intro` shown before the level starts (all levels except the first). The game uses the same data for rendering, collision, and landing detection.
- Islands are generated in [`src/terrain.js`](src/terrain.js): a grass cap with a wobbly rounded outline, a soil band, layered rock tapering to a tip, boulders, grass tufts, pebbles, and flowers. Each island has its own fixed seed, so it looks the same on every visit while no two islands match. A level's `terrain` sets its palette (`grass` and `rock` colour lists, `soil`, and `flowers`); leave it out for the default meadow colours. Shortcut islands keep their own `color` for the cap. The outline never strays more than a little from the island's collision rectangle.
- Giant trees are generated in [`src/tree.js`](src/tree.js). The trunk's shape comes from `trunkAt` in [`src/game.js`](src/game.js), which both collision and rendering use: it is wider at the roots, narrows as it climbs, bulges gently, and sways off-centre. Branches, leaves, and fires are placed only where they keep clear of the islands, coins, and the space above each island.
- The far-off world is drawn in [`src/backdrop.js`](src/backdrop.js): hazy mountain ranges and two rings of colossal archtrees, each with its own little floating islands, rising out of bands of mist. It is unlit and tinted from the sky colour every frame, so it follows each level's theme, the dusk-to-storm blend, and lightning flashes. It moves with the camera like a skybox, but stays at a fixed height so you climb past it.
- Each moving island's `motion` sets its horizontal (`x`, `z`) and vertical (`y`) amplitudes in world units, cycle `period` in seconds, and `phase` in radians. Omit `motion` to keep an island stationary.
- Each enemy has a centre (`x`, `y`, `z`), a hit `radius`, and a `path` with amplitudes, `period`, and `phase`. Paths move back and forth along each axis, or circle the centre when `orbit: true`. The player counts as a capsule for contact, so touching an enemy with the head or feet both count.
- Mark an island `shortcut: true` and list it after the main route: it gets a glowing violet rim, and the portal sits on the last non-shortcut island. A level's `shortcuts` list (`from`, `via`, `to`) documents each alternative path for the tests.
- Add `coins` to a level: `{ on, x, y, z }` rides island `on` at that offset from its centre and surface, and `{ x, y, z, between: [from, to] }` hangs at a fixed point on the jump between two islands. The tests check that every coin can be collected without dying and that coins between islands need a jump.
- Give an island `shock: { period, duration, offset }` (seconds) to charge it: it is live for `duration` seconds of every `period`, starting `offset` seconds into the run.
- Tweak `SPEED`, `GRAVITY`, and `JUMP_SPEED` in [`src/game.js`](src/game.js) to change how movement feels.
- Change camera offsets and turn timing in [`src/camera.js`](src/camera.js), or edit the scenery in [`src/main.js`](src/main.js). Trees and markers are decorative; only island tops have collision.
- Edit [`src/avatar.js`](src/avatar.js) to adjust the explorer's model, run cycle, or airborne pose. The run cycle follows movement input, so standing still on a moving island keeps the explorer idle.

Run `npm test` to check movement, camera, and level logic. A jump solver in [`src/solver.js`](src/solver.js) checks that every jump can be made, and the level tests check that the Spire hides several jumps from the default camera and that the Jelly Drift's difficulty comes from its jellies, that each Storm Crown shortcut is shorter but harder than the route it skips, and that its charged islands slow the main route while leaving a long, regular safe window. The full suite takes about 40 seconds because the solver tries many jump timings. Run `npm run build` to produce a static site in `dist/`.

Pushing to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which only builds and publishes `dist/` to GitHub Pages so deploys stay quick. It does not run the tests, so run `npm test` locally before pushing. [`vite.config.js`](vite.config.js) uses relative asset paths so the site works from the repository's Pages URL.
