# Skybound

Skybound is a desktop browser platformer built with JavaScript, Three.js, and Vite. It has four levels:

1. **The Drifting Isles** — climb six floating islands to a golden portal 7.3 units above the start.
2. **The Spire** — climb 17 islands spiralling about a lap and a half around a solid stone spire to a portal 26.8 units up. Platforms are smaller (down to 1.4 units), rises reach 1.9 units against a jump apex of about 2.3, and several jumps need timing: a lift that bobs 0.9 units, platforms sliding up to 1.1 units, and a long gap. The spire hides the far side of each lap from the default camera, and the route back toward the camera is out of view, so you need Q/E to find the way.
3. **The Jelly Drift** — a dusk level of 14 small islands zigzagging left and right up to a portal 19.6 units high. Ten glowing sky jellies patrol on fixed, learnable paths: some sweep across gaps, some bob up and down through jump arcs, and some circle islands. Touching one sends you back to the first island.
4. **The Storm Crown** — the final climb, in a dark storm with rain and lightning. Twenty islands spiral about two and a half laps around a dark spire to a portal 30 units up, combining the earlier challenges: moving and bobbing platforms, small ledges, jellies, and jumps hidden behind the spire. Three violet shortcuts each climb a whole lap straight up the outside on storm lifts (islands that rise and fall several units), skipping 8 jumps with 4. Each shortcut's hardest jump is harder than any jump on the main-route section it skips. Four main-route islands are storm-charged: corner coils flicker as a warning, then the island glows blue and crackles with sparks for 1 second in every 3. Touching one while it is live electrocutes you back to the start, so the long route asks you to wait out the charge rather than make harder jumps.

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

Each level has gold coins: some on islands (rarely dead centre), some hanging in the air just off an edge, and some between islands where you grab them mid-jump. The HUD counts coins collected this run. Coins you collect stay collected when you fall, get stung, or get electrocuted, but **R** puts them all back. The Storm Crown has coins on both the main route and its shortcuts, so collecting them all means dropping back to the start and climbing the other way. The most coins you have collected in one run is saved as you pick them up (`skybound.bestCoins`, never from autoplay), and a coin appears next to the level number as soon as you have collected them all, whether or not you then finish the level.

Movement changes direction instantly, but the character's body turns smoothly to face the new direction along the shortest arc. Adjust `TURN_RATE` in [`src/avatar.js`](src/avatar.js) to make him turn faster or slower.

Moving islands drift and bob, carrying you while you stand on them. Starting and finish islands stay still. Restarting or falling resets the movement cycle.

## Make it yours

- Edit the `levels` array in [`src/game.js`](src/game.js) to change routes or add levels. Each level has `islands`, a `portal` (with `facing` in radians), an optional solid `tower`, optional `enemies`, an optional `sky` theme (colours, `fog` distances, and `storm: true` for rain and lightning), and an `intro` shown before the level starts (all levels except the first). The game uses the same data for rendering, collision, and landing detection.
- Each moving island's `motion` sets its horizontal (`x`, `z`) and vertical (`y`) amplitudes in world units, cycle `period` in seconds, and `phase` in radians. Omit `motion` to keep an island stationary.
- Each enemy has a centre (`x`, `y`, `z`), a hit `radius`, and a `path` with amplitudes, `period`, and `phase`. Paths move back and forth along each axis, or circle the centre when `orbit: true`. The player counts as a capsule for contact, so touching an enemy with the head or feet both count.
- Mark an island `shortcut: true` and list it after the main route: it gets a glowing violet rim, and the portal sits on the last non-shortcut island. A level's `shortcuts` list (`from`, `via`, `to`) documents each alternative path for the tests.
- Add `coins` to a level: `{ on, x, y, z }` rides island `on` at that offset from its centre and surface, and `{ x, y, z, between: [from, to] }` hangs at a fixed point on the jump between two islands. The tests check that every coin can be collected without dying and that coins between islands need a jump.
- Give an island `shock: { period, duration, offset }` (seconds) to charge it: it is live for `duration` seconds of every `period`, starting `offset` seconds into the run.
- Tweak `SPEED`, `GRAVITY`, and `JUMP_SPEED` in [`src/game.js`](src/game.js) to change how movement feels.
- Change camera offsets and turn timing in [`src/camera.js`](src/camera.js), or edit the scenery in [`src/main.js`](src/main.js). Trees and markers are decorative; only island tops have collision.
- Edit [`src/avatar.js`](src/avatar.js) to adjust the explorer's model, run cycle, or airborne pose. The run cycle follows movement input, so standing still on a moving island keeps the explorer idle.

Run `npm test` to check movement, camera, and level logic. A jump solver in [`src/solver.js`](src/solver.js) checks that every jump can be made, and the level tests check that the Spire hides several jumps from the default camera and that the Jelly Drift's difficulty comes from its jellies, that each Storm Crown shortcut is shorter but harder than the route it skips, and that its charged islands slow the main route while leaving a long, regular safe window. The full suite takes about 40 seconds because the solver tries many jump timings. Run `npm run build` to produce a static site in `dist/`.

Pushing to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which tests, builds, and publishes `dist/` to GitHub Pages. [`vite.config.js`](vite.config.js) uses relative asset paths so the site works from the repository's Pages URL.
