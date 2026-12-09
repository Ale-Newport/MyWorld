# /world · Archipiélago

`/world` is the island built in HelloWorld (source revision 4ccab18), served entirely by this site:

- **The runtime** lives in `public/archipelago/preview` and is plain ES modules with an import map:
  - the player and the world studio
  - physics, driving, terrain, car and plane modes
  - the World2 activities
- **The world the site ships** is two plain, compact JSON files in the repository: `content/world/editor-world.json` (the world document, about 33 MB) and `content/world/asset-definitions.json`. Plain text is deliberate: git stores a new version as a small difference (a typical edit adds a few hundred KB to the history), where a gzip would add about 7 MB per publish. `npm run world:seed` makes the seed from them (`public/archipelago/seed`, the world gzipped, and `src/server/world-seed.json`, their hashes); both are generated, ignored by git, and made by dev, build, test and the Cloudflare build.
- **In the editor** the world document and the asset definitions are stored as revisions in the local content store and served by `/api/world/release` and `/api/world/blob/<sha>`. The editor's **Publish** also writes the two files into `content/world`, commits and pushes them.
- **On the deployed site** `/api/world/release` and the blobs are the seed, served as static assets.

Nothing depends on HelloWorld's development server, on a path on this Mac or on a symbolic link. HelloWorld remains the upstream of the editor and the player; it is not modified by anything here.

## Changes made in the portfolio

The copied runtime was originally byte-identical to HelloWorld. It is no longer: the portfolio extends it (see the comments at the head of each file).

- **Readiness.** The player tells the host page how loading is going and when its first prepared frame is on screen. The leaf transition waits for that signal, never for a timer (`main.js`).
- **Placement.** One module decides where the car may be put down, and one method puts it there, for the spawn, map travel, <kbd>R</kbd> and every recovery (`runtime/placement.js`, `Driving.place` in `runtime/driving.js`). A place must be fixed drivable ground under the whole car, near level, dry, clear of buildings and props (with a wider margin for anything that moves) and inside the island.
- **Spawn.** The car starts in the Central Plaza, at the best validated spot of its paving: clear of the fountain, benches, palms, letters and crates, facing open ground with the camera behind it, and put down at its ride height so it settles without a drop. A spawn pinned in the studio wins.
- **Jump.** <kbd>Space</kbd> jumps with real physics: once per press, never in mid-air, never while typing or in the plane. Held, it keeps all four wheels extended, as it always has, and lets the car down when released (`runtime/jump.js`, `runtime/vehicle-input.js`).
- **Recovery.** Off the coast, into the void or stuck on its roof, the car comes back near where it went wrong: a few metres back along its recent trail, else on the nearest suitable recovery anchor on the same landmass, upright and still. <kbd>R</kbd> uses the same recovery. Races keep their own gate respawn (`runtime/recovery.js`).
- **Plane.** The propeller spins about its own axis with motion blur, and the plane banks into turns (`runtime/plane-visual.js`, `runtime/vehicle-mode.js`).
- **Ice props.** The penguins and cones are individual rigid bodies. The ice alone is slippery (`pushables.js`).
- **The M map.** It is a photograph of the real scene from above, framed by the world's bounds, with markers taken from the scene (`atlas.js`). Its places are buttons: selecting one, or any point of the island, travels there. The sea and other places a car cannot stand are refused with the reason, where they were clicked. A drag pans and never travels. <kbd>Tab</kbd> moves through the places and <kbd>Enter</kbd> travels.
- **Touch.** On a phone or a tablet the car is driven with the on-screen joystick on the ground: press on the world and drag. The distance from the car is the throttle, the bearing is the steering, and behind the car it reverses. A tap on the car jumps, and two fingers turn and zoom the camera (`portfolio/world/input/Nipple.js`, compiled from `src/world/input/Nipple.ts`; `runtime/touch-joystick.js`, wired in `Driving`). While the last input was a finger, short touch hints replace the key hints, and a column of buttons appears: **JUMP** (the same press, hold and release as <kbd>Space</kbd>), **BACK ON YOUR WHEELS** (the recovery <kbd>R</kbd> uses) and **CAR / PLANE** (<kbd>Space</kbd> twice). The interact button becomes <kbd>E</kbd> itself (`touch-controls.js`, `player.css`). In the plane, a finger held left or right of centre turns and above or below climbs or dives. The map, travel, every recovery, car ↔ plane, a run that holds the car, a blur and a hidden tab let go of a finger as they let go of a key. On a touch screen the speed readout and the activity HUD let a finger through to the world. A mouse, a key or a pad brings the keyboard HUD back. The studio never shows the touch HUD.
- **Saving into the portfolio.** The admin's studio saves and publishes through the content store (`cms-storage.js`, `world-storage.js`).
- **Activities.** The infield slalom and the penguin round-up (`activities.js`). Their four achievements are in `portfolio/world2/content/achievements.js`.
- **Daylight.** The island's sun runs a day that never reaches night: sunrise → morning → midday → afternoon → golden hour → sunset, then back the same way, for ever (`runtime/daylight.js` for the clock and the looks, `runtime/atmosphere.js` for the scene). Each way takes the day length (8 minutes by default). The clock eases in and out of both turns, so the sun slows to a stop at sunset and at sunrise and sets off again without a jump. The sun's height follows `16° + 46° · sin(πs)^1.5`: it is never lower than 16°. The sun's colour and intensity, the sky light, the exposure, a sky dome, the fog's colour and distance, the sea, the terrain and the foliage are mixed from six keyframes; the shadows follow the sun, re-aimed in small steps. Only uniforms and colours change: no shader is compiled by the time of day, and the fog stays one object. Floors keep the sun ≥ 1.4, the sky light ≥ 1.3 and the lit ground ≥ 45% of midday's at any time and any setting. The clock is wall time, so driving, the activities, the map and travel never stop it. This is separate from the page's light theme (`src/app/(site)/world/Daylight.tsx`), which only keeps the UI light.
- **Ground detail.** Fallen leaves (six shapes, a dozen colours, varied sizes and turns) under and downwind of the broadleaf trees, a bed of worn soil, twigs and tufts at their trunks; cones and needles under pines; flowers around the flower patches and in clusters across open meadows; clover; pebbles round the rocks; tufts, worn soil and pebbles where grass meets paving (`runtime/decor.js`). Placement is derived from the world document and is deterministic: a ground map (grass, soil, paving, blocked, by 1 m cell) is built from the terrain, the paving and roads and the footprints of everything solid, and nothing goes on blocked ground, off the island or in the air. At start the player reads the world for it before anything is compiled (its materials and an empty stand-in mesh per kind of piece go into the world's one compile, so it never compiles a shader later), rasterises the ground map's triangles in a worker while the drive is readied (`runtime/ground-worker.js`; the arithmetic is `runtime/ground-raster.js`, the same code the page falls back to, so the map is the same either way), and places the pieces while the GPU compiles. Everything is instanced (about 3.8k pieces in three instanced meshes for the whole island, so three draw calls: chunking it cost a phone more in draw calls than culling saved; one atlas drawn at load, no image files), faded out with distance in the vertex shader, never a shadow caster and never a physics body. The car pushes the leaves within reach (a small CPU set in a 4 m grid: they fly, tumble and settle on the ground again) and bends the tufts and flowers it passes. A few leaves fall from the trees near the car, butterflies keep to flowers near it and gulls circle overhead; these are animated on the GPU. The trees' foliage, the meadow grass and the ground detail sway in one shared wind. Birdsong (livelier at dawn and in the golden hour, only near trees) and the rustle of scattered leaves play through the drive's own audio, so the mute and volume apply; nothing plays while it is muted.
- **Every project.** The Projects board's focus bar has **All projects**: a list of every project of the portfolio, the handcrafted ones and those the daily GitHub synchronisation adds, from `GET /api/world/projects`, fetched the first time it is opened (`runtime/project-directory.js`, `focus-ui.js`). Projects that already have a place on the island are marked; each links to its page, `/projects/<slug>`, in a new tab. If the route cannot be reached, the list is the board's own projects. The board itself is unchanged.
- **Quality.** The decor has three tiers: the GPU governor's level, one lower on a touch screen. Tier 0: everything, fade 58–88 m. Tier 1: 60% of the detail, fade 46–70 m, fewer creatures. Tier 2: 35%, fade 34–52 m, no creatures and no leaf pushing. Under `prefers-reduced-motion` nothing flies and the wind is still. `?qa&atmos=off` runs the world without the cycle or the decor, for comparison; `?qa&daytime=sunset` (or a number from 0 to 1) holds the time of day.

## Editing the world

Use `/admin/world`. The editor is the HelloWorld studio, with a save and publish bar on top. See [ADMIN.md](ADMIN.md#world-editor).

The inspector's **Drive spawn · recovery** section has two tools:

- **Set drive spawn here** pins where `/world` and DRIVE start: at the selected object, or the centre of the view, on the nearest valid spot within 10 m. The pin is an undoable edit, saved with the world as `worldVariant.spawn` (`[x, north, height]`), `spawnHeading` and `spawnPinned: true`. **Use the plaza** removes it. Documents without the pin start in the Central Plaza.
- **Show recovery anchors** draws the anchors for the world as edited. Anchors are never stored: each drive derives them from the scene.

The inspector's **Environment · daylight** section (or the admin's **More → Environment & daylight**) holds the world's daylight and detail settings: the cycle on or off, the day length (1–60 minutes each way), the time of day it starts at (with the cycle off, the time it stays at), the strength of the light and atmosphere (0–150%), the fallen leaves, the wind and the ground detail (0–200% each), and the effects (falling leaves, butterflies, birds, ambient sound) on or off. **Restore defaults** puts them all back. Each change is one undoable edit, saved with the world as `worldVariant.environment` (only what differs from the defaults), so drafts, publishing and the history cover it. A world saved before these settings existed, or a value the runtime cannot read, is the defaults; **Validate World** warns about the latter. **Sunrise**, **Midday** and **Sunset** preview the light in the studio without storing anything; **Follow the clock** lets it run again. The studio grows the ground detail again when a test drive starts, from the world as edited.

To make a published world the one the repository ships (the editor's Publish does this for you):

```sh
node scripts/world/export-seed.mjs [base-url]                       # download a published release
node scripts/world/export-seed.mjs --world-file <f> --assets-file <f>
node scripts/world/export-seed.mjs --check                          # sources compact, seed made from them
```

The seed currently contains:

- the HelloWorld island
- the ice props as physics bodies
- four areas built through the studio by `scripts/world/author-areas.mjs`:
  - **Infield slalom** — the north infield of the circuit
  - **Penguin round-up** — the ice lake
  - **Paddock grove** — the north-west infield
  - **Coastal lookout** — the south-east pocket

Repeated static decoration is drawn through the player's instancing pass, which you can check with `scripts/qa/world-batching.mjs`.

## Checks

The scripts in `scripts/qa/` drive a real browser against the dev server on port 3210 (another port with `QA_BASE`, for example `QA_BASE=http://localhost:3404`):

| Script | What it checks |
| --- | --- |
| `world-spawn.mjs` | The spawn in the Central Plaza; a pinned spawn; a pinned spawn that is no longer valid |
| `world-jump.mjs` | Jumping, and holding <kbd>Space</kbd> to keep the wheels raised |
| `world-teleport.mjs` | Travel from the M map: places, points, the sea refused, drags, the keyboard, touch, the plane |
| `world-touch.mjs` | A phone held upright and on its side: driving and steering with the joystick, the tap jump, JUMP held, BACK ON YOUR WHEELS, CAR / PLANE and the plane by touch, map travel by tap, pinch zoom, a run letting go of a finger, a key or a pad taking over; the buttons clear of the rest of the HUD at five sizes; nothing of it with a mouse or in the studio |
| `world-recovery.mjs` | Recovery off three coasts, from the void, by <kbd>R</kbd>, and when overturned |
| `world-studio-drive.mjs` | The studio's drive spawn and recovery anchors (no admin session needed) |
| `world-plane.mjs` | The plane |
| `world-ice.mjs` | The ice props |
| `world-map.mjs` | The M map |
| `world-activities.mjs` | Both activities, start to finish |
| `world-terrain.mjs` | Land painted in the studio collides; erased land is sea again |
| `world-editor-e2e.mjs` | Save, publish and the map |
| `world-atmos.mjs` | The daylight cycle over a whole round trip (continuity, both turns, never night, no compiles, one picture per phase neither dark nor blown out), the ground detail (placement, leaves pushed and settled, determinism), reduced motion, a phone, `?atmos=off`, and driving, the map and travel with the cycle running |
| `world-atmos-directory.mjs` | The Projects board's directory: fetched only when opened, marks, links, the fallback when the route fails, a phone |
| `world-atmos-studio.mjs` | The studio's Environment panel: storage, undo and redo, previews, defaults, validation (no admin session needed) |
| `transition.mjs` | The leaf transition |
| `transition-edges.mjs` | Its edge cases |
