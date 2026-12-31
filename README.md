<p align="center"><img src="assets/logo/mote-gs-banner.png" alt="mote.gs" width="600"></p>

# mote.gs

**[Explore the planet](https://mote.gs)** · [Run locally](#run-it) · [Benchmark](#run-the-flight-benchmark) · [Change a material](#change-a-material) · [Engine guide](docs/engine.md) · [MIT](LICENSE)

mote.gs draws an Earth-sized planet in your browser. Fly from orbit to a pebble, then walk out along a
petrified branch **138 km above sea level**. The World Tree, the mountain under your feet and the loose
stones on it all come from the same density field.

[![First light. A pale stone tree rises out of the haze between two snow-dusted ridges.](assets/media/daybreak.webp)](https://mote.gs/?at=daybreak)

The GPU generates Gaussian splats as you move. Each carries its position, normal, colour and roughness.
The engine uses TypeScript, WGSL and WebGPU. There is no training step, terrain mesh or depth sort.

> Use desktop Chrome or Edge 157 or newer with a [compatible GPU](#requirements).
> The first visit can take a little while as the browser compiles the shaders.

## Explore

Click a picture to open that view. Click inside the scene to look around, use **W A S D** to fly
and **F** to walk. **R** returns to the selected place. **K** shows all the controls.

| [![The mineral branches of the World Tree spread over the curved horizon.](assets/media/canopy.webp)](https://mote.gs/?at=canopy) | [![A cross-section of a granite limb with concentric growth rings.](assets/media/sawcut.webp)](https://mote.gs/?at=sawcut) | [![The curve of the planet seen from the top of a branch.](assets/media/heavens.webp)](https://mote.gs/?at=heavens) |
| :---: | :---: | :---: |
| [The crown](https://mote.gs/?at=canopy) | [Growth rings](https://mote.gs/?at=sawcut) | [Edge of space](https://mote.gs/?at=heavens) |
| [![Low sunlight on the layered walls of a snowy mountain bowl.](assets/media/cirque.webp)](https://mote.gs/?at=cirque) | [![A natural rock bridge spans a gap between sunlit slopes.](assets/media/keystone.webp)](https://mote.gs/?at=keystone) | [![Ripples in the sand at sunrise and long shadows across the dunes.](assets/media/windward.webp)](https://mote.gs/?at=windward) |
| [Glacial bowl](https://mote.gs/?at=cirque) | [Sunlit arch](https://mote.gs/?at=keystone) | [Windward dunes](https://mote.gs/?at=windward) |

**Place, time and season** has ten stops at standing height. From **First light**, visit **Among the roots**,
then **Stone chapel** inside the trunk. At **Mineral ivy**, follow the iron seams into folded gneiss.
At **Edge of space**, press **F** to walk on the branch. The same field handles footing and shadows
all the way up. Compare the [cut](https://mote.gs/?at=sawcut) with the [fallen limb](https://mote.gs/?at=fallen) below.

Switch **World tree** off to reload [the landscape alone](https://mote.gs/?worldTree=0).
The seed stays the same. If your stop needs the tree, the tour opens at **Boulder meadow**.
The [exposed sea floor](https://mote.gs/?at=trench) is dry. For oceans, forests and clouds, try
[Ava’s community branch](https://ava.mote.gs).

Hold **L** and drag to move the sun under an arch. Press **Y** at **Glacial bowl** to watch the seasons
change. Snow affects colour, sparkle and reflected light. You keep the same footing through the thaw.
The **Physical snow** switch is disabled.

[Original orbit-to-pebble flight](assets/media/orbit-to-pebble.webp) · [Original film on X](https://x.com/3merillon/status/2134029486584901721) · [@3merillon](https://x.com/3merillon)

## Dig, build and blow up

Press **N** for the spade. A ball of glass shows what a bite would take, and the wheel makes it as small as a spade or, from
orbit, as large as a continent. The left button digs, the right button heaps up ground. Hold it to go deeper or draw a trench.
**1**, **2** and **3** choose how hard it bites: in rock with hard beds the ledges stay, and a boulder can be dug free.
**Z** takes the last of it back.

What lies inside is there: beds that fold and are broken, veins, caves of glowing rock further down, and the rings of the World
Tree. Shadows, sky light, snow and air follow the new shape. **Dig and build** in the panel also has craters and
a rain of rocks, and `mote.wreck('bits')` in the console shows a world that is already in pieces.

Every visit begins with whole ground. Switch **Save this world** on in the same section, and what you dug is there again at the next
visit. It stays in this browser, and nothing is sent anywhere. The switch asks before it writes over a world that was saved earlier. If two tabs are open, the
first that saves goes on saving, and the panel of the other one says that it does not. **Make the world whole again** deletes a saved world, and so does
resetting everything. `?whole` in the address shows the world untouched for one visit and keeps what was saved. The panel says when a world could not be saved.

How it works, what it costs and where it ends: [changing ground](docs/changing-ground.md).

## Change a material

Sixteen materials shape the cliffs and the loose rock below them. Try a change in the browser console.
Run each line separately and give the ground a moment to rebuild.

```js
mote.relocate('sandstone')
const original = mote.rock('sandstone')
mote.rock('sandstone', { light: [0.62, 0.25, 0.12], erosion: 1 })
mote.rock('sandstone', original)
```

`mote.relocate()` lists the outcrops. `mote.rocks()` shows which rocks occur together.
The GPU table has 32 slots, with 16 available for new materials. To use one, start with
[the catalogue](src/world/rocks.ts) and the [guide to adding a rock](docs/terrain.md#add-a-rock).

## How it works

- **Detail on demand.** The GPU chooses which bricks of terrain to build, draw and retire. Each brick has
  16 × 16 × 16 cells. Its eight children add finer detail to their parent’s field and open together.
  Each splat starts with its parent’s appearance and slides towards its own.
- **Visible surfaces.** A depth hull hides covered pages and catches holes. A splat competes for its
  pixel with a single 64-bit atomic operation or a pair of 32-bit words. A filter blends nearby splats
  at their projected positions.
- **Light.** One view from the sun, drawn in tiles as fine as the pixels that need them, gives every
  shadow, from a pebble's to a moon's. A 3D grid samples the visible sky in twelve directions,
  including under ledges and branches. The atmosphere models twelve bands of light. A day lasts 24 minutes.
- **Precision.** Positions use whole steps of 1/256 m plus a small remainder. Subtracting the camera’s
  position before converting to floating point keeps small details steady on a planet 6,371 km in radius.
- **Temporal smoothing.** The renderer combines successive views at the display resolution. It can also
  upscale a smaller frame, for example from 1440 lines to 4K.

At 1920 × 1080 the GPU needs about **3.9 ms for a frame at rest** and **10 to 16 ms in fast flight**, on an
RTX 3080 in Chrome 159 with 64-bit atomics. In flight most of that goes into making new ground, up to
a limit that follows your display. Frame rate also depends on the view, display and browser.
See [the measurements](docs/log.md) for the flights and for what a frame is spent on.

## Run the flight benchmark

Open **Quality and performance → Run benchmark**. Follow a dune crest into the sunrise, skim the
pebbles on a snowy slope, then climb above the valley. The third shot digs: three bites off the top
of a rock arch, a tunnel through its pier with the camera close behind, and one hole that takes the
rest. The last shot pulls back from the carved galleries inside the World Tree until the whole planet
comes into view. With the tree switched off, the last shot starts over Trench bend.

Everything you have dug is put aside for the benchmark, so all shots start from the same terrain. It
is back afterwards, undo included.

Allow about a minute on a desktop GPU. Keep the tab visible. **H** toggles the readouts and
**Esc** cancels. For a clean recording, run `mote.benchmark({ clean: true })` in the console.
The final view holds the globe and the mote.gs wordmark for three seconds before the report opens.

The two ten-second landscape shots, the twelve seconds of digging and the 24-second pullback all
render at **native 1920 × 1080**.
Preparation between shots and the final hold are untimed.
The report separates the frame rate on the page from the estimated rendering rate and includes
a reading for the part of the pullback above 1,000 km/s. If GPU timestamps are unavailable or
incomplete, all shots use wall time to queue completion. **Cuts** is the mean time from asking for a
piece of ground to be dug to the frame that shows it gone. Compare runs with the same
flight version, final scene and timing mode. The p99 column shows the time within which 99% of
measured frames finished rendering.

**Sharing is optional.** Nothing is posted automatically. Preview the text before choosing **Copy result**.
It includes the GPU family and browser when recognised, atomic width, terrain buffer size, frame rates,
render times and a breakdown of GPU work when available. You can opt in to include the GPU model when recognised,
browser major version and operating system family. These details may identify your setup.
You are responsible for what you share.

## Community

[@HYowshi](https://github.com/HYowshi) proposed merging hulls into cubes, building each brick's
field in a single workgroup and reconstructing unused fields on demand
([#5](https://github.com/3merillon/mote/pull/5)). Reconstruction saves 0.75 GB.
The [performance notes](docs/performance-pass.md) explain the changes and measurements.

Yowshi also contributed coloured ground bounce, faster terrain generation, a sky computed in
twelve bands of light and AgX tone mapping ([#12](https://github.com/3merillon/mote/pull/12)). Try the **Light**
panel to compare them. The denser shadow charts from the same pull request served until one view from the sun took
their place.

[@Ava14281](https://github.com/Ava14281) built a living planet on mote
([#13](https://github.com/3merillon/mote/pull/13)). Explore seeded worlds or Earth with oceans,
breaking waves, vegetation, cloud shadows, valley fog, stars, sound, cloth and a shovel.
Visit **[ava.mote.gs](https://ava.mote.gs)** or check out the [ava branch](https://github.com/3merillon/mote/tree/ava).

## Requirements

- **Browser** · Use desktop Chrome or Edge 157 or newer with WebGPU enabled.
- **Required features** · `subgroups`, `texture-formats-tier1` and `float32-filterable`.
  The renderer uses `atomic-vec2u-min-max` for 64-bit atomics and `timestamp-query` for GPU timing
  when available. Use `?atomics=32` to test the 32-bit path.
- **Compatibility** · [@diesdaas](https://github.com/diesdaas) introduced single-pass pixel selection
  with two 32-bit words in [#10](https://github.com/3merillon/mote/pull/10), bringing mote to Apple's M1.
  [@gerrywastaken](https://github.com/gerrywastaken) made `shader-f16` optional in
  [#1](https://github.com/3merillon/mote/pull/1) and ran mote on a GTX 1080 Ti. Terrain fields still
  use the same packed 16-bit values across devices.
- **Limits** · The engine needs 25 KiB of workgroup memory (`maxComputeWorkgroupStorageSize`)
  and uses up to eight storage buffers per shader. Inspect your browser's limits with
  `(await navigator.gpu.requestAdapter()).limits` in the console.
- **GPU memory** · At 1920 × 1080 with the tree enabled, WebGPU buffers and textures used
  about 3.54 GB, including 3.1 GB for terrain ([measured](docs/log.md) on 31 December).
  The browser and driver need additional room. `?room=1` halves the terrain budget.
- **Local build** · Install Node.js 24 or newer.

## Run it

```powershell
npm ci
npm run dev
```

Then open http://localhost:5200 for a world as large as the Earth, or http://localhost:5200/?scene=marbles for 10.5 million
splats of marbles. `npm run build` puts a static site in `dist/`, ready for any host.

## Controls

| Key | Does |
| --- | --- |
| Click, then mouse | Look around. Esc lets the mouse go. Dragging works too. With the spade in hand the mouse points instead |
| W A S D or arrows | Move. When flying, Space goes up and C down: up and down as you see it in free flight, and over the ground in level flight |
| Shift | Sprint on foot, up to 15 m/s. Fly faster in the air |
| Wheel | Set the speed for walking or flight independently. Walking tops out at 6 m/s. Flight speeds up with altitude |
| F | Walk or fly. Switching to walking in the air carries your momentum into the fall |
| Space / C | On foot, jump or crouch. Release C to stand when there is headroom |
| B | Fly freely, as you do at the start, or with a level horizon. Freely, nothing is up: the mouse turns the camera about its own axes, without end, and all keys move it along them. So you can fly right through a planet that has a hole |
| Q E | Roll, in free flight |
| G | Takes the horizon level, softly |
| O | Go to orbit. The outer limit is 600,000 km from the centre |
| R | Return to the selected place |
| J | Free a stuck camera |
| T | Lets the day run: 24 hours in 24 minutes |
| N | Takes the spade in hand, or puts it away. The ball of glass shows what it would take |
| Left button or comma, held | Digs where the cursor is, with the spade in hand |
| Right button or full stop, held | Heaps up ground there |
| Middle button or backquote, held | Turns the view, with the spade in hand |
| 1, 2, 3 | Dig what gives way, soft ground only, or everything. Hard beds stand out of the hole as ledges, and boulders can be dug free. Slash goes from one to the next |
| Middle button, clicked, or M | Breaks out a piece, which falls and rolls. On a piece that lies there already: gives it a push |
| Wheel, spade in hand | How much is dug at once, as a part of how far off it is. From orbit that is a continent |
| Z / P | Takes back what was dug or built last, or does it again |
| L held, mouse | Drags the sun through the day. The slider on the panel does the same |
| Y | Start or pause the seasons. A year takes two minutes |
| X | Shadows, on or off |
| U | Smoothing over time, on or off: anti-aliasing, and the upscaler when fewer lines are drawn than shown. Off, a plain stretch |
| I | Draw two thirds of the window's lines (1440 of a 4K screen's 2160) and let the upscaler make up the rest, or every pixel again |
| V | Frame rate in the bottom right corner, on or off |
| H | Shuts the panel to a circle, or opens it again; so does a click on its title bar |
| K | The list of all keys, and the place to change them |

Press **K**, select a binding and press the new key. If the key already has an action, the two swap.
Movement uses the same physical keys across layouts. On keyboards that swap Y and Z, use the key labelled Y
for the seasons.

The browser remembers panel sections, key bindings, lighting, quality and flight settings, and what you dug if you
switched **Save this world** on.
Place and time start afresh on each visit. Open **Numbers** for individual GPU pass times.

**Quality and performance.** High is what mote is made for, and what it starts with: every pixel of the window is drawn.

| | Lines drawn | Detail of the ground |
| --- | --- | --- |
| Low | 50 % | 60 % |
| Medium | 67 % | 80 % |
| High | 100 % | 100 % |
| Ultra | 100 % | 125 % |

Auto is High with as many lines as the card manages at 60 pictures a second. Only the lines follow the load: ground that grew coarser with
it would be seen changing. Room on the card is what the ground may hold; another one needs a new start. A start that did not come to its
end is followed by one with the usual settings, and if it happens twice in a row they stay, so nothing you choose can lock you out.

What the address says goes before what was kept. `?height=1440` draws fewer lines on a taller screen and upscales. `?at=cliff` begins the
walk somewhere else: choose a [tour stop](src/world/outlooks.ts), a [survey](src/world/places.ts) or three numbers for a direction from the centre.
`?room=2.5` gives the ground 2.5 times 1.5 GB (2 unless asked, at most 4.2, and less on a card whose buffers stop below 2 GB).
`?whole` shows the world without what was saved, which stays there. `?world=` and `?wreck=` start with a test world or a wreck ([levers](#levers)).
Use `?scene=marbles&splats=20` to make 20 million splats of marbles.

## Levers

Use these in the browser console. Call a setting without an argument to read its value.

| Lever | Means | Starts at |
| --- | --- | --- |
| `mote.radius(1.1)` | Size of a splat, in distances between splats | 1.1 |
| `mote.spacing(1)` | Pages are thinned until splats are this many pixels apart | 1 |
| `mote.detail(1.5)` | Ground cells may look this many pixels wide before they are split | 1.5 |
| `mote.build(384)` | Families of eight bricks made in one frame, at most | 384 |
| `mote.blend(0.35)` | Least reach of the filter that blends splats, in pixels | 0.35 |
| `mote.widest(96)` | Splats with a larger radius, in pixels, are drawn by the triangle hardware instead of a loop | 96 |
| `mote.govern(false)` | Lets the governor rest, which otherwise paces the making of ground to the time a frame has left | true |
| `mote.making(6)` | Milliseconds a frame spent making ground, at least, while ground on screen is too coarse. Less: smoother frames while moving, ground that comes later | 6 |
| `mote.room(2)` | Size of the ground store, times 1.5 GB, at most what the card's buffers hold. The page starts again with it | 2 |
| `mote.quality('low')` | One of the sets `automatic`, `low`, `medium`, `high`, `ultra`, or single values: `mote.quality({ inside: 0.5, ground: 0.8, shadows: 'none', smooth: true })`, the first two a share of the usual. What the panel shows, and kept like it | high |
| `mote.height(1440)` | Lines drawn inside; the upscaler makes up the rest of the window's. 0: as the quality says | the window's |
| `mote.cinematic(true)` | Smooth mouse pans and flight, hide the cursor and show only FPS. Pass seconds for the pan delay (0.02–0.5, default 0.16), or `false` to restore controls. Session only. | off |
| `mote.watch(true)` | Times each pass although no numbers are shown, for whoever reads `mote.renderer.timer` | false |
| `mote.show({ pops: true })` | Switches for looking at the engine itself, below | |
| `mote.upscale(true)` | Smoothing over time and the upscaler. Off: one frame, stretched. Kept, as with the key | true |
| `mote.sharpen(0.5)` | How far the shown picture is sharpened, 0 to 1. 0 is off | 0.5 |
| `mote.history(16)` | Frames the history holds at most. More: smoother at rest, slower to let go | 16 |
| `mote.ages(true)` | Red where the history is young (just uncovered, or let go), green where it is full | false |
| `mote.shownDetail(1)` | While upscaling, how far ground and splats are made for the pixels shown rather than those drawn, 0 to 1. 0 is cheaper and as soft as a stretch | 1 |
| `mote.time(15.5)` | Local time in hours | Varies by stop |
| `mote.sun(-0.52, 0.66, -0.54)` | Direction of the sun, for a sun the clock does not put anywhere | |
| `mote.haze(1)` | Dust in the air, times what is usual. 0 is the clearest air there is | 1 |
| `mote.bounce(1)` | Light thrown back by the ground, times what is true | 1 |
| `mote.colouredBounce(true)` | Use more of the surface colour in the estimate of reflected light. Saved between visits | true |
| `mote.bands(false)` | Use twelve bands of light for the atmosphere. Saved between visits | true |
| `mote.go('cliff')` | Start at a [named place](src/world/places.ts), or pass three numbers for a direction from the centre. R returns there | `daybreak` |
| `mote.world('bits', 1)` | Shows a [test world](src/world/broken.ts) in place of yours: `shaft`, `shell`, `craters`, `bits`, `stones`, `tree` or `whole`, from one of its places, 0 and up. Nothing of it is kept, and `mote.wreck('none')` brings yours back. Also in the address: `?world=bits&from=1` | |
| `mote.relocate(1)` | Visit a rock by number (1–16) or a landmark by name. Call `mote.relocate()` for the ordered list | |
| `mote.rocks()` | Inspect the common geology settings. Pass a partial object to rebuild with new values | [Rules](src/world/rocks.ts) |
| `mote.rock('granite')` | Inspect one rock. A second argument changes its shape or colour and rebuilds the ground | [Rock types](src/world/rocks.ts) |
| `mote.weather('rain')` | Pick weather by name. Use `'own'` to let it vary with place and time | own |
| `mote.season(0, 0)` | Set the fraction of the year and its pace. Zero is northern winter. A pace of zero holds the date | 0.5, 0 |
| `mote.snow(0.35)` | Paint snow as if 35 cm had fallen. Zero clears this adjustment. Use `mote.snow({falls: 0})` to turn off seasonal snow | 0 |
| `mote.wet('own')` | Surface wetness from 0 to 1, or let the weather set it | own |
| `mote.softness(1)` | Shadow softness relative to the apparent width of the sun | 1 |
| `mote.tone(1)` | Blend from the original tone curve to AgX | 0 |
| `mote.shade(0)` | Lift dark surfaces | 0 |
| `mote.punch(0.6)` | AgX contrast and saturation | 0.6 |
| `mote.play('crater')` | Something that happens where you look: `rock`, `crater`, `rain` or `great` (1,000 km wide) | |
| `mote.wreck('bits')` | A planet that is hardly there any more, seen whole: `crater`, `shaft`, `shell`, `third`, `bits` or `nothing`. It is not kept, and `mote.wreck('none')` brings your own world back. `?wreck=bits` starts with one | none |
| `mote.edits.add([{ at, radius: 40 }])` | Dig out a ball. `at` is a place in metres from the centre, `to` draws it out into a round bar, `ground: true` puts one in. `mote.edits.undo()` takes it back | |
| `mote.spade.inHand` | The spade as an object: `share` is its size as a part of the distance, `loosen()` breaks out a piece | false |
| `mote.pieces` | The pieces that lie about, at most three. `mote.pieces.free({ at, radius: 5 })` breaks one out | |
| `mote.lamp(1)` | A lamp beside the eye that shines where no daylight comes, as **Lamp** in the panel does, and how bright. 0 is off | 0 |
| `mote.unstick()` | Free a stuck camera (J) | |
| `mote.benchmark()` | Run the flight benchmark. Pass `{ clean: true }` to hide readouts or `{ quick: true }` for a brief smoke test | |
| `mote.reset()` | Reset the settings | |
| `mote.ground`, `mote.governor` | Inspect terrain streaming and how much work fits in a frame | |
| `mote.gpu`, `mote.errors` | Inspect the active device and any errors. `mote.gpu.atomics64` shows the active atomic path | |
| `mote.exposure(1)` | Brightness, on top of what the eye gets used to | 1 |
| `mote.skyline(false)` | Disable sky occlusion to inspect its effect | true |
| `mote.splats(20)` | Marbles only: builds the scene again with this many million splats | 10.5 |

`mote.show({...})` turns these on or off, several at once, and tells how they stand:

| Switch | Does | Starts at |
| --- | --- | --- |
| `everything` | Draws every page and every splat, needed or not | false |
| `pages` | Colours by page | false |
| `magenta` | A magenta sky, so that a hole in the ground cannot hide | false |
| `slide` | Detail slides in. Off: it switches at once | true |
| `pops` | Pop meter, among the numbers: how much the picture jumps when detail changes, in patches of 4 x 4 pixels and in single ones. Draws everything twice | false |
| `gaps` | Closes gaps | true |
| `blended` | Blends neighbouring splats | true |

`mote.camera` is the camera: `flight` is `'free'` or `'level'`, `mouse` how far the gaze turns, `inverted` for a mouse that works like a stick.
`mote.walker.gentle` says how softly a dive ends: the seconds that a fast one has to brake in, beyond the 0.3 of a slow one. It starts at 0.5.

## Check it

- `npm run check` type-checks, compiles every shader in real Chrome on the real card, and compares the picture with exact
  spheres and with rays marched through the same ground, pixel by pixel. It also turns round, falls, flies low at
  full speed, runs out of room, and starts the page itself, which must say nothing in the console. `npm run check -- flight`
  runs only the checks with that word in their name. A check that fails on a picture saves it in `scratch/`: the splats,
  the exact picture, and where they differ. The full run takes about 10 minutes. One check, fast flight into rock, takes five
  minutes on its own and runs only when named: `npm run check -- "fast flight"`.
- `node scripts/hands.ts` checks flight, walking, key bindings, saved settings and shader limits without a graphics card.
- `npm run bench` times the passes. It refuses when the card is busy with something else.
- `node scripts/shot.ts scratch/out.png "?scene=marbles" "window.mote.camera.look([0,2,-9],[0,2,0])"` takes a picture.

## Contributing

Start with the [contributor guide](CONTRIBUTING.md), [engine map](docs/engine.md) or [terrain guide](docs/terrain.md).
The [original design](docs/plan.md) and [engineering log](docs/log.md) record the trade-offs behind the renderer.

## Licence

MIT: see [LICENSE](LICENSE). The upscaler (`src/gpu/upscaler.ts`, `src/shaders/upscale.wgsl`, `src/shaders/sharpen.wgsl`)
is derived from [@pmndrs/upscaler](https://github.com/pmndrs/upscaler) and AMD FidelityFX Super Resolution, both MIT; their
notices are in [src/gpu/LICENSE-pmndrs-upscaler.txt](src/gpu/LICENSE-pmndrs-upscaler.txt).

Ideas borrowed, with thanks: thinning pages of splats to the density of pixels (Dreams, Media Molecule, 2015), sliding
between a parent and its children (Hierarchical 3D Gaussians, 2024), and nearest-wins 64-bit writes (Nanite).
