<p align="center"><img src="assets/logo/mote-gs-banner.png" alt="mote.gs" width="600"></p>

# mote.gs

mote.gs is a WebGPU engine that draws whole worlds as Gaussian splats made straight from a density field, with no training,
from orbit down to a pebble. It is written in TypeScript and WGSL, with no engine framework, no triangles for the ground and
no sorting.

**Live demo: [mote.gs](https://mote.gs)** · [Video on X](https://x.com/3merillon/status/2134029486584901721) · [Source on GitHub](https://github.com/3merillon/mote) · By [@3merillon](https://x.com/3merillon)

> Needs desktop Chrome or Edge 157 or newer and a GPU that meets the [WebGPU requirements](#requirements).
> Firefox, Safari and phones cannot run it yet.

<p align="center"><img src="assets/media/orbit-to-pebble.webp" width="960" alt="One flight from far out in space, past the curve of the planet and through the air, down to boulders and stones on a meadow at sunset"></p>
<p align="center"><em>From orbit down to the stones in six seconds, in one flight. The whole film is <a href="https://x.com/3merillon/status/2134029486584901721">on X</a>.</em></p>

<table>
  <tr>
    <td><img src="assets/media/overhang.jpg" alt="A rock that leans out over a valley, lit low by the sun, with loose stones at its foot"></td>
    <td><img src="assets/media/snowy-peak.jpg" alt="A snowy summit in evening light above bare brown hills"></td>
    <td><img src="assets/media/dusk.jpg" alt="Dusk over a mountain range: a purple sky over an orange horizon, a snowy peak in shadow below"></td>
  </tr>
  <tr>
    <td><img src="assets/media/from-space.jpg" alt="The curve of the planet from high above, under a thin blue band of air"></td>
    <td><img src="assets/media/planet.jpg" alt="The planet from orbit: brown land with snow on its heights, half in light"></td>
    <td><img src="assets/media/boulders.jpg" alt="Boulders and stones of every size on a green meadow at sunset"></td>
  </tr>
</table>

## What is new

Splat renderers usually draw a scene that was captured and trained beforehand. mote has nothing to capture: every splat is
made on the graphics card, from the field that defines the world, at the moment it is needed.

- **Made, not trained.** A splat's place, the way it faces, its colour and its roughness are worked out once, when its brick
  is made, never per pixel per frame. What is too small to show is averaged into the colour rather than left out.
- **One world, from orbit to a pebble.** A planet the size of the Earth (6,371 km in radius) in 29 levels, from 60,000 km
  away down to grit 1.4 mm in radius. Each brick of 16 x 16 x 16 cells is made from its parent's field plus new detail, so
  a mountain range far away and a pebble at your feet cost the same. Boulders, stones and gravel all come from one rule.
- **No pops, no cracks.** Every splat knows its parent's look and slides from it to its own. The eight children of a brick
  open together, and only once their parent has finished sliding, so fine and coarse ground meet on the same surface.
- **The card decides.** Which bricks exist, which are made next, which are drawn and which are let go is all worked out in
  compute shaders. The processor only writes a few small blocks of uniforms and records 13 to 19 passes a frame.
- **Nearest wins, no sort.** Each splat writes its nearness and its number in one 64-bit atomic, or in two 32-bit ones
  on cards that have no others, such as Apple's M1: the same picture, bit for bit, still in one pass. A hidden hull of solid
  cells hides what is behind it and catches the gaps; a filter blends neighbouring splats at their true positions.
- **Light every frame.** Sun shadows, sky light and light thrown back by the ground come for each pixel from nested charts
  of the ground, drawn a few at a time. The air gives the sky, the colour of the sun and the haze through a day of 24 minutes.
- **Clouds with a body.** Rays walk through a layer of them over the seeded worlds, and the shadows on land and sea come from the
  same clouds. You can fly up through them and look down. The sun's rays show in the air between their shadows.
- **Valley fog and a true night sky.** Cold air runs downhill, so fog gathers over rivers and in hollows through the night, lights up at sunrise and burns off in the
  morning. By night 8,079 real stars stand where they truly stand, with the Milky Way among them: find the Plough, and the pole star is as high as the place is north.
- **Flowers, ferns and bushes that grow where they would.** Twenty-three kinds, each with its span of warmth, rain and shade: poppies and daisies in
  mild meadows, bluebells under trees, cotton grass in the tundra, sagebrush where it is dry.
- **Woods to the horizon.** Close by a tree is leaves and boughs. From some 900 m the same tree is one splat with its own picture on it, and
  past 9 km the hills take on the colour of the wood that stands there. All three ask one rule where trees grow.
- **Smoothing over time and an upscaler**, after FidelityFX Super Resolution 2: anti-aliasing with every pixel drawn, or
  1440 lines shown at 4K.
- **Whole-number places.** A place is a whole number of steps of 1/256 m plus a small rest, so a world as large as the
  Earth holds still to 0.0003 of a pixel.
- **Checked against the truth.** `npm run check` compiles every shader in real Chrome on the real card and compares the
  picture, pixel by pixel, with exact spheres and with rays marched through the same ground.

On an RTX 3080 (10 GB) in Chrome 159 a frame of the original engine at 1920 x 1080 takes about 3 ms standing at the start, and 5 to 6 ms in
flight, while it makes ground: a screen with 120 pictures a second gets each of them. At 2560 x 1440 it takes 5 ms, and 6
to 8 ms in flight. At 4K it takes 9 to 13 ms with every pixel drawn, and 5 to 6 ms with 1440 lines drawn and the upscaler
making up the rest (key I), the ground at rest. Two ideas behind that are Yowshi's
([@HYowshi](https://github.com/HYowshi), [#5](https://github.com/3merillon/mote/pull/5)): the hull in merged cubes with
each brick's field made in one workgroup, and fields that are let go and made again when they are needed, which saves 0.75
GB. What was done and what it brought, piece by piece: [docs/performance-pass.md](docs/performance-pass.md).

The coloured light that ground throws back is Yowshi's too ([#12](https://github.com/3merillon/mote/pull/12)), and so are the
quicker way to make plain ground and shadow charts that hold twice as many bounds in the same room. Key Y shows another sky
of the same pull request: air worked out in twelve bands of light, with the AgX curve.

The plan behind it is in [docs/plan.md](docs/plan.md), and every measurement and decision, dated, in [docs/log.md](docs/log.md).
The [beach](http://localhost:5200/) opens on foot in the bay. Ridges, boulders and
the bed still come from the same splats. Seeded worlds also grow trees from procedural branch patterns and leaf sprays. Houses and characters remain to be built.

## Requirements

- **Browser:** Chrome or Edge 157 or newer, on a desktop computer. No slower path is built for others.
- **WebGPU features:** `subgroups`, `texture-formats-tier1` and `float32-filterable`. `atomic-vec2u-min-max` (64-bit atomics)
  is used when it is there, and so is `timestamp-query`, to time the passes on the panel. `?atomics=32` draws without the
  64-bit ones on a card that has them.
- **No 64-bit atomics needed.** diesdaas ([@diesdaas](https://github.com/diesdaas)) found how a splat can win its pixel in two
  32-bit words, in the same pass and with the same picture, in [#10](https://github.com/3merillon/mote/pull/10), and brought
  mote to Apple's M1.
- **No `shader-f16` needed.** The ground's fields are 16-bit floats kept two to a 32-bit word, so every card gets the
  same world and the same store. Gerry ([@gerrywastaken](https://github.com/gerrywastaken)) made half precision optional
  in [#1](https://github.com/3merillon/mote/pull/1) and ran mote on a GTX 1080 Ti.
- **WebGPU limits:** 25 KB of workgroup memory (`maxComputeWorkgroupStorageSize`), above the default of 16 KB. No shader
  binds more than the default 8 storage buffers. To see what your browser offers, paste
  `(await navigator.gpu.requestAdapter()).limits` into its console.
- **GPU memory:** about 4.2 GB at 1920 x 1080, of which the ground store takes 3.1; `?room=1` halves the store.
- **To build it:** Node 24.

## Run it

```powershell
npm install
npm run dev
```

Then open http://localhost:5200 for a world as large as the Earth, or http://localhost:5200/?scene=marbles for 10.5 million
splats of marbles. `npm run build` puts a static site in `dist/`, ready for any host.

## Explore a seeded planet

The default world is **Peregrine**. Press **F2** or choose **Tab → Atlas** to travel.
Choose **Randomise** or type a name, then **Generate** to build another world. The
seed is case sensitive. Copy the address to return to that terrain. Generating or
reloading clears temporary edits. Visiting a region within the same world keeps them.

- Start on [Peregrine](http://localhost:5200/?seed=Peregrine) and press **O** to see the continents.
  Try [Pacific](http://localhost:5200/?seed=Pacific) from the same orbit. Press **R** to return.
- Visit **Lagoon** for pale sand and limestone, **Lava coast** for dark sand and angular basalt,
  **Savanna** for dry bunchgrass, **Dunes** for rust-coloured ridges and **Tundra** for low grass and granite.
- Walk into the [maple grove](http://localhost:5200/?biome=grove&autumn=0.85). Open **H** and move
  **Autumn leaves** from green to red. Drag the sun with **L** held to move the dappled light.
  Press **N** to hold the wind. Look across the highland lake for conifers or visit the savanna for
  broad, flat crowns. Trees follow the seed, height, slope and soil. Walk into a leaning trunk and
  slide around it, or fly into an outer bough and back away to see it spring back. Hold **L** and
  drag to see how the shadows of the distant crowns follow the sun.
- Compare [Highland lake](http://localhost:5200/?biome=lake) with [Reed lake](http://localhost:5200/?biome=fen).
  Look for rocky islands at 168 m above sea level and silty wetlands at 32 m.
- Visit [Highland river](http://localhost:5200/?biome=river) or [Marsh creek](http://localhost:5200/?biome=creek).
  Press **F** to fly, then **Space** to rise. Follow the bends downhill to the lake.
  Descend into the channel and press **1** in flight. Stop paddling to feel the current.
  Compare the middle with the shallows. Press **N** to pause the water.
- The [original terrain](http://localhost:5200/?world=classic) remains available for earlier surveyed views.
  Use the atlas to generate a seeded world from there.

The graphics card builds the field as you move. The [seed](src/world/atlas.ts) changes
the noise used for continents, mountains, shorelines, stones and plant placement.
[Regional rules](src/shaders/biome.wgsl) blend latitude, elevation, moisture and geology
with landmarks placed in suitable climate belts. Every world keeps a starting bay at
the same coordinates so the local sand, rock breaking and shore simulation tools still
have a home. These tools currently work in that bay.

The seed sets the bends in two inlet valleys. The same channel profile shapes the stored
terrain, steers the current and slows it towards each bank.
Fast reaches expose gravel while fine silt colours the marsh bed. The water falls 1.2 m per km
on the highland reach and 0.42 m per km in the marsh before levelling out at the lakes.
The nearby water volume carries that flow around submerged rocks. Swimming and cloth
use the local current. Ocean tide leaves both lakes alone. These are prescribed water
levels and inflows. Rainfall, catchment runoff and changes to lake storage are unmodelled.

Run `npm run check -- atlas` to test travel, the shovel on the new beach, lake levels, river currents
and repeatability at three fixed locations across seed changes.

## The real Earth

Open [`?world=earth`](http://localhost:5200/?world=earth), or press **F2** and choose **The real Earth**. Coasts, mountains and sea floor come from a map of heights, and what
grows where follows from measured rain and warmth. Everything finer than the map, some 11 km, is made as in the other worlds, so the Alps stand where they do and about as high as they are,
but no single peak is the real one. The walk begins on Maui. Press **O** to see the globe, **R** to return, and **F2** for sixteen places from Skye to the Himalaya.

The map is one file of 5 MB, fetched for this world only. Heights: [ETOPO 2022](https://www.ncei.noaa.gov/products/etopo-global-relief-model), NOAA National Centers for Environmental
Information, CC0. Rain (PREC/L) and temperature (GHCN-CAMS): data provided by the NOAA PSL, Boulder, Colorado, USA, from their website at <https://psl.noaa.gov>. `scripts/earth.py` makes it.

## Grounds

Away from the landing beach the ground has shapes of its own: basalt columns and broken rock on the lava coast, cracked clay and
river stones by the reed lake, ripples on the dunes, wind-packed snow on the snowfield, cracked slabs on bare high ground. Each gives way
underfoot in its own manner, and the shovel works on all that is soft. Snow packs deep and keeps a sharp edge, wet clay
comes up around the foot, dry clay hardly takes a mark. See [Grounds of the wider world](docs/ground-materials.md#grounds-of-the-wider-world).

## A walk along the beach

You start on the sand with water to your left. Hold **C** and look down to see the ripple crests
between pebbles. Hold **L** and drag to move the light across them. Walk down the slope until the
wash reaches the dark sand. Walk a few metres and look back. Recent footprints soften in moving wash.

Choose **Shovel** with **Tab** or press **9**. Aim the dot at sand within 5 m. Hold the left button to
dig. Turn aside and hold the right button to pour the collected litres. Empty hands cannot add sand.
Near the start, look down about 45 degrees and dig for a second or two. Press **7** and give
the water several seconds to run up the beach. Watch the low side of the lip and the bottom of
the hole. Press **7** again to see backwash and a pool that slowly seeps away. Dig a channel
through the low side towards the sea to let it out sooner.

Stand just to one side of the channel and look along the beach. Watch a stream leave
the rim or turn upwards against a stone. **N** freezes both the wave and the airborne
water. The beach uses 3D particles for water leaving and rejoining the shallow flow.
The open ocean has depth-dependent wave motion. A 40 × 40 × 17.5 m volume follows
the eye, solving local pressure, currents and entrained air. The top follows breaking
waves and the base moves down with a deep dive. [How the ocean works](docs/ground-materials.md#ocean-volume).

Press **,** (comma) to reach the waterline. Press **1** in flight to swim, dive with **C** and
look back at a breaking wave. Watch air trail behind the crest and rise. Compare **3D currents**
at zero and full strength, letting several waves pass after each change. Pause with **N**.
Look for grid lines, bubbles inside rock or the current moving with the camera.

For the low slab ahead, turn slightly left and walk about 3.5 m. Aim down until the hint says
**Tap left to strike rock**. Tap four times in the same place to break off six pieces. Look
across the new face, then keep tapping until the boulder splits. The slab takes eight
taps in total at the usual setting. Hits anywhere on the same boulder count towards the
split. Aim around loose chips if the hint disappears. Larger stones take more blows.
Try walking across the rubble and digging under a piece. Press **9** to stow the shovel.

Open `/?sdfCache=1` to try 3D contact at the starting beach. Look along the side of a rock in
the wash. Set `mote.swell(1.7)` and `mote.liquid(2)` for a stronger test. Compare several waves
with `mote.sdfCache(false)` and `mote.sdfCache(true)`, then dig beside the rock and split it.
Look for spray sliding along the face or clearing an opening below it. Watch for drops jumping
to the top, crossing a solid face or bouncing off an empty space after a split. **N** pauses the waves.
The free liquid trial covers the starting 32 m square, from 1.5 m below mean sea level
to 2.5 m above it. The shallow grid still handles pools and their spill levels.

The same URL also enables fractional rock boundaries for the moving ocean volume.
Press **H** to open the panel. Switch **Ocean SDF boundaries** off and on while looking
across a partly submerged rock. Let several waves pass after each change. Dive with
**C** in flight and watch the bubbles and suspended particles along the wall. Look for
flow through solid faces, abrupt changes as you move, or a wave that keeps changing
with **N** paused. This switch leaves the free liquid trial alone.

The editable layer covers the sandy part of a 32 m square at the start. Each cell can rise or fall
by about 48 cm. Dry banks slump further than damp ones. Water moves between neighbouring 5 cm
cells. One session supports eight cuts and four whole boulders, up to 96 pieces in total.
Reloading clears the edits.
See [how the beach works](docs/ground-materials.md).

Press **Tab**, point or scroll to a fabric and click or press **Enter**. One 2.14 m sheet
drops just ahead. Aim at a fold and hold the right mouse button to lift it, then scroll to
move it closer or further away. Press **Tab** again to replace the sheet or choose **Remove**.
The other half of the wheel takes you to the beach, the meadow, the waterline, the bay rocks or the hills
without reloading. Walk with a raised corner to carry the cloth. A fast sprint can outpace its grip.
The sheet pauses when you are beyond 40 m from both its drop and the last drag.

## Controls

| Key | Does |
| --- | --- |
| Click, then mouse | Look around. Esc lets the mouse go. Dragging works too |
| W A S D or arrows | Move. When flying, Space goes up and C down. In free flight C goes straight down to the ground, wherever you look |
| Shift | Faster: five times, and in free flight two and a half times far out, where you go faster by yourself |
| Wheel | Sets the speed; walking and flying each keep their own. Up to a few hundred metres that is how fast you fly; higher up you go faster by yourself, and slow down again before you arrive. In free flight 700 m/s is the most near the ground: fly at it at a slant and you glide along it at the speed you set, fly at it steeply and you come to rest at the place you looked at |
| F | Walk or fly. You start walking, 1.7 m above the sand. On foot C kneels, to look at a pebble |
| B | Fly with a level horizon, as you do at first, or freely. Freely, nothing is up: the mouse turns the camera about its own axes, without end, and W A S D move it along them |
| Q E | Roll, in free flight |
| G | Takes the horizon level, softly |
| O | Go to orbit. R brings you back to the ground. Nobody flies further than 600,000 km out: from there the planet is still a small disc |
| Tab or 6 | Open the item wheel. Point, scroll or use arrow keys. Click or press Enter to confirm. Esc cancels |
| F2 | Open or close the world atlas, travel between biomes or generate another seed |
| 0 | Stand in the coastal meadow looking out across the beach |
| 9 | Equip or stow the shovel. Hold left to dig, right to pour. Four left taps on one spot chip a rock |
| Right drag on cloth | Lift the fabric. With mouse look on, aim the centre dot at a fold and hold the right button. Scroll to change reach |
| 2 | Drop the current fabric again, or place it ahead if there is no sheet nearby |
| 3, 4, 5 with cloth | Toggle the support sphere and drop, change fabric in place, pause or resume |
| J | Switch the sea on or off in place |
| 7 | Raise the tide to 1.39 m (0.96 m in the classic world) or return to mean sea level |
| 8 | Calm the sea to isolate cloth wakes. Press again to restore the previous waves |
| , (comma) | Move to the waterline and slow to 0.65 m/s |
| 1 | In flight, switch swimming on or off. C dives, Space rises, the current carries you and you float towards the surface |
| N | Pause or resume the waves, clouds, surf sound, grass gusts, tree motion and recovery underfoot |
| M | Mute or restore world sound. Click or press a key to start listening. The panel has the volume |
| R | Back to the start |
| T | Lets the day run: 24 hours in 24 minutes |
| L held, mouse | Drags the sun through the day. The slider on the panel does the same |
| Y | Light in twelve bands, on or off: a paler sky and softer colours, closer to what is measured |
| Z | Coloured bounce, on or off: light thrown back by the ground takes on the ground's colour |
| X | Shadows, on or off |
| U | Smoothing over time, on or off: anti-aliasing, and the upscaler when fewer lines are drawn than shown. Off, a plain stretch |
| I | Draw two thirds of the window's lines (1440 of a 4K screen's 2160) and let the upscaler make up the rest, or every pixel again |
| V | Frame rate in the bottom right corner, on or off |
| H | Shuts the panel to a circle, or opens it again; so does a click on its title bar |
| K | The list of all keys, and the place to change them |

Every key can be another one: open the list with K, click a key and press the one it shall be. If that did something else, the two change
places, and the list says so. A key is its place on the keyboard, shown as your layout calls it, so W A S D lie under the same fingers
everywhere. Y and Z are the exception: on a German keyboard, where they have changed places, the key with a Y on it is the one for the
twelve bands. A browser that does not say what is printed on the keys learns it as you press them.

The panel has a section each for flight, for place and time, for the light, for quality and performance, for keys and mouse, and for the
numbers. The passes on the card are timed only while the numbers are shown, and for a few seconds until mote knows what making ground costs on your card. What you set there is kept in your browser: which sections are
open, the keys, the light, the quality, the way to fly. The place and the time begin anew with each visit.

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
walk somewhere else: any name in [src/world/places.ts](src/world/places.ts), or three numbers, a direction from the middle of the world.
`?room=2.5` gives the ground 2.5 times 1.5 GB (2 unless asked, at most 4.2, and less on a card whose buffers stop below 2 GB).
Use `?scene=marbles&splats=20` to make 20 million splats of marbles.

## Levers

In the browser's console. Without an argument each one tells you its value.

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
| `mote.aspect(0.1)` | Static snow trial, also `?aspect=0.1`. Favour pole-facing slopes near the snow line, from 0 to 0.2. Restarts the page to rebuild both levels of colour. Stone placement stays the same | 0 |
| `mote.quality('low')` | One of the sets `automatic`, `low`, `medium`, `high`, `ultra`, or single values: `mote.quality({ inside: 0.5, ground: 0.8, shadows: 'none', smooth: true })`, the first two a share of the usual. What the panel shows, and kept like it | high |
| `mote.height(1440)` | Lines drawn inside; the upscaler makes up the rest of the window's. 0: as the quality says | the window's |
| `mote.reticle(false)` | Hides or shows the centre aiming dot (`#aim`), as on the panel, and kept like it | true |
| `mote.clean(true)` | Hides all controls, hints and the panel circle for recording, leaving only the frame rate when shown (`V`). Call again or pass `false` to bring them back | false |
| `mote.watch(true)` | Times each pass although no numbers are shown, for whoever reads `mote.renderer.timer` | false |
| `mote.show({ pops: true })` | Switches for looking at the engine itself, below | |
| `mote.upscale(true)` | Smoothing over time and the upscaler. Off: one frame, stretched. Kept, as with the key | true |
| `mote.sharpen(0.5)` | How far the shown picture is sharpened, 0 to 1. 0 is off | 0.5 |
| `mote.history(16)` | Frames the history holds at most. More: smoother at rest, slower to let go | 16 |
| `mote.directHistory(false)` | Use filtered history even with the camera fixed. Turn back on with `true` to fetch one colour and depth at rest | true |
| `mote.roundHistory(false)` | Disable rounding of the running mean on cards whose half texture writes truncate. Cards that round already are unchanged | true |
| `mote.ages(true)` | Red where the history is young (just uncovered, or let go), green where it is full | false |
| `mote.shownDetail(1)` | While upscaling, how far ground and splats are made for the pixels shown rather than those drawn, 0 to 1. 0 is cheaper and as soft as a stretch | 1 |
| `mote.seed()` | Name of the current world. Also `?seed=Pacific` | Peregrine |
| `mote.newWorld("Pacific")` | Reload with a named seed. Omit the name for a random seed. Clears temporary edits | |
| `mote.visit("fen")` | Travel to `beach`, `meadow`, `grove`, `hills`, `rocks`, `water`, `lagoon`, `basalt`, `lake`, `fen`, `river`, `creek`, `savanna`, `dunes`, `tundra` or `snow`. Also `?biome=fen` | beach |
| `mote.sound(true)` | Wind, rustling, daytime birds and, at the coast, surf and underwater sounds. Starts after a click or keypress | on |
| `mote.volume(0.68)` | World volume from 0 to 1. Gain follows the square of the slider | 0.68 |
| `mote.warmup()` | Loading screen report with `?warmup=1`. Returns `null` when skipped or unfinished | off |
| `mote.tracks()` | Litres carried, footprint count and the last measured pool volume | |
| `await mote.poolVolume()` | Read the water grid and estimate litres below the spill level in surveyed hollows | |
| `mote.swash(true)` | Run the local shallow water simulation. False shows the underlying ocean and freezes the grid | on |
| `mote.broken()` | Count cuts, destroyed boulders and loose rock fragments | |
| `mote.sdfCache(true)` | Experimental 3D shore collisions. First activation reloads the page and clears edits. Start with `?sdfCache=1` to switch off and on live | off |
| `mote.liquid(1)` | Rate of transfer into the 3D shore solver, 0 to 2. At zero the last water in flight can still land | 1 |
| `mote.sdfOcean(false)` | With `?sdfCache=1`, switch the pressure solve between binary and fractional rock boundaries. Use `?sdfCache=1&sdfOcean=0` to start with just the parcel trial | on with cache |
| `mote.seep(1)` | Pool drainage into sand, 0 to 20. At 1 exposed pools lose up to 1.8 mm per second. Zero stops seepage | 1 |
| `mote.rocks(1)` | Bay rock facets, mineral colours, veins and surface roughness, 0 to 1. Reloads the world. Also `?rocks=0` | 1 |
| `mote.fracture(1)` | Crack intensity and size of future chips, 0 to 1.5. Zero hides cracks and prevents new hits | 1 |
| `mote.footprint(1)` | Pressure depth multiplier for new footprints, from 0 to 1.5 | 1 |
| `mote.repose(0.64)` | Dry slope limit as rise over run, from 0.5 to 0.9. Moisture adds up to 0.32 | 0.64 |
| `mote.soil("snow", { sink: [0.1, 0.05] })` | How a ground gives way, for prints and cuts to come. `sand`, `dune sand`, `black sand`, `snow`, `clay` or `damp soil`; alone, the name tells what it is set to. Pairs are dry and soaked | see [soils.ts](src/world/soils.ts) |
| `mote.grounds("-wind")` | Which grounds with a shape of their own there are: `columns`, `blocks`, `shingle`, `pebbles`, `clay`, `wind`, `soil`. `"0"` leaves all out, `"columns,clay"` keeps those two, `"-wind"` leaves one out. The page starts again. Also `?grounds=-wind` | all |
| `mote.trail()` | The last footprints: in what, how deep, and where | |
| `mote.washTracks(1)` | Wash smoothing of recent footprints, from 0 to 2 | 1 |
| `mote.sand(1)` | Bay deposit strength from 0 to 1. Sets sand cover, ripple relief, mineral grains and pebble thinning together. Reloads to rebuild cached terrain. Also `?sand=0` | 1 |
| `mote.water(true)` | Show the sea in the current world | on |
| `mote.level(0)` | Ocean tide in metres from -5 to 5. The panel has the same slider. Lakes keep their own levels | 0 |
| `mote.runWaves(true)` | Advance the waves even if the sun is still | on |
| `mote.port(0.36)` | Radius of the camera dome in metres, 0 to 0.8. Larger values keep the split view for longer on a dive. Zero returns to a point camera | 0.36 |
| `mote.rim(1)` | Width of the wet edge at the waterline, 0 to 2. Zero hides the film but keeps the split view | 1 |
| `mote.waves(1)` | Ripple strength from 0 to 3. Below 1 it also scales down the swell. Zero leaves only local cloth wakes | 1 |
| `mote.swell(1)` | Wave height from 0 to 2.5 times the default. Zero keeps only ripples in the light | 1 |
| `mote.openSea(1)` | The open sea as a whole spectrum of waves where the water is deep. Zero brings back the sea as it was, a few long waves and ripples. Also `?openSea=0` and the slider on the panel | 1 |
| `mote.seaWind(7.5)` | The wind that raises the open sea, metres a second, 0 to 20. Sets how high and steep the waves are and how much of it is white. Also on the panel | 7.5 |
| `mote.seaFetch(70)` | Kilometres of water that wind has blown over, 1 to 2000. More makes the waves longer and higher. Lakes take a part of it | 70 |
| `mote.seaSwell(0.7)` | Height in metres of the long waves that come from a storm far away, 0 to 4 | 0.7 |
| `mote.seaSwellLength(95)` | Their length in metres, 30 to 300 | 95 |
| `mote.seaChop(1)` | How far crests are pinched, 0 to 1.3. Zero leaves them round, and nothing breaks | 1 |
| `mote.whitecaps(1)` | Times the white water that belongs to the wind, 0 to 10 | 1 |
| `mote.whitecapsFor(3.2)` | Seconds until the film a breaker leaves has faded, 0.3 to 20 | 3.2 |
| `mote.openFrom(2.5)` | Depth of water in metres from which the open sea begins to take over from the shore's waves, 0 to 60 | 2.5 |
| `mote.openWhole(9)` | Depth at which it has taken over wholly, 1 to 200 | 9 |
| `mote.foam(1)` | Strength of broken foam rims, whitewater and trailing strands, 0 to 2 | 1 |
| `mote.breakers(1)` | Forward curl, spilling foam and spray in the shallows, 0 to 1.5. Needs swell and wave rebound | 1 |
| `mote.interaction(1)` | Wave rebound from the nearby terrain, 0 to 1. Zero clears the local simulation | 1 |
| `mote.cullSpray(true)` | Skip wave tests for faded or off-screen mist. Use `false` to compare the full draw | true |
| `mote.spray(1)` | Visibility of free liquid and offshore mist, 0 to 2. The simulation keeps running at zero | 1 |
| `mote.lagoon(1)` | Underwater lighting, from the original coast at 0 to blue water, moving shafts and mottled rock at 1 | 1 |
| `mote.swim(true)` | Let the waves carry the flying camera and apply buoyancy and drag. Also available with `?water=1&swim=1` | off |
| `mote.kelpRange(60)` | Radius of the kelp bed in metres, 10 to 60. The outer fade starts at 45.6 m by default. Haze can hide plants much sooner | 60 |
| `mote.drop()` | Drop the selected fabric again or place it ahead | |
| `mote.sphere(true)` | Toggle the steel sphere and drop again when it changes | on |
| `mote.runCloth(true)` | Run or pause the simulation. Grabbing the sheet resumes it | on |
| `mote.fabric(0)` | Switch to velvet (0), light wool tartan (1) or heavy cotton denim (2). Keeps the folds and moisture | 0 |
| `mote.highTide(true)` | Enable the sea and set its level to 1.39 m, 0.96 m in the classic world. False returns it to 0 m. Start high with `?cloth=1&wash=1` | off |
| `mote.clothWake(1)` | Strength of water displacement and local foam from cloth and drops, 0 to 2 | 1 |
| `mote.clothSplash(1)` | Spray from cloth striking water, 0 to 2 | 1 |
| `mote.drips(1)` | Visible drops from the water draining out of the fabric, 0 to 2 | 1 |
| `mote.textile({ mass: 0.32 })` | Tune the selected sample. Call without arguments to see its properties. Reload to restore the presets | per fabric |
| `mote.clothWind(0)` | Gust strength, 0 to 12 | 0 |
| `mote.bend(0.024)` | Resistance to bending, 0 to 0.09 | 0.024 |
| `mote.weave(1)` | Thread density multiplier, 0.1 to 3 | 1 |
| `mote.sheen(1)` | Strength of the sheen at grazing angles, 0 to 3 | 1 |
| `mote.lens(1)` | Underwater distortion and colour separation towards the rim, 0 to 2 | 1 |
| `mote.compactParticles(true)` | Draw sediment and bubbles from the 19 × 19 columns that cover their 17 m range. Use `false` to compare with all 64 × 64 columns. | true |
| `mote.silt(1)` | Sediment in the wash, drifting grains and seabed plumes along the sight line, 0 to 2 | 1 |
| `mote.bubbles(1)` | Rising bubbles and aerated water below breaking waves, 0 to 2 | 1 |
| `mote.ocean(1)` | 3D current and pressure response from 0 to 1. At zero the local volume stops and the original wave motion remains. Wave rebound must be on | 1 |
| `mote.oceanAt()` | Incident flow at the eye or a supplied world point in metres. Reports depth below the local mean water surface in metres, gauge pressure in Pa and horizontal and vertical speeds in m/s. Excludes solid contact and local disturbances | eye |
| `mote.current(1)` | How strongly currents carry particles, kelp, cloth and a swimmer, 0 to 2 | 1 |
| `mote.kelp(1)` | Opacity of kelp seen from above and below the water, 0 to 1. Fades with lagoon | 1 |
| `mote.fastKelp(true)` | Share the seabed search along each column and skip stems entirely behind the eye. Open `?kelpSamples=4` to switch back to the full search with `false` | true |
| `mote.layeredKelp(false)` | Open `?kelpSamples=4` to start with four samples for overlapping leaves. Switch between four and one with `true` and `false`. The trial reserves about 141 MiB extra at 1440p until reload | false |
| `mote.flecks(1)` | Drifting particles below the troughs, 0 to 2. Fades with lagoon | 1 |
| `mote.caustics(1)` | Moving light patterns on submerged stones and shafts of sunlight, 0 to 2 | 1 |
| `mote.wind(1)` | Coastal wind, 0 to 2. Drives gusts across grass and trees, short ripples, distant roughness and crests | 1 |
| `mote.trees(1)` | Tree density on seeded worlds, 0 to 1.5. Zero hides trees and their shadows. Also `?trees=0` | 1 |
| `mote.bark(1)` | Strength of bark grooves, lichen and moss, 0 to 1.5 | 1 |
| `mote.branchResponse(1)` | Nearby bough flex from gusts and body contact, 0 to 1.5. Zero keeps the general sway | 1 |
| `mote.treeShade(1)` | Tree shadow strength, 0 to 1.5. Zero turns off tree shadows | 1 |
| `mote.treeCrowns(900)` | How far trees are drawn as whole models, in metres, 300 to 1300. Beyond, each of the same trees is one splat with a picture of itself. The change comes tree by tree, from 0.58 of this distance on | 900 |
| `mote.farTrees(9000)` | How far those pictures reach, in metres, 0 to 10000. Beyond them the ground takes on the colour of the wood. Zero leaves only the models, on bare hills | 9000 |
| `mote.treeRange(1300)` | How far trees throw shadows and models may reach, in metres, 100 to 1300 | 1300 |
| `mote.autumn(0.85)` | Maple colour and falling leaves, 0 to 1. Also `?autumn=0.85` | 0.16 |
| `mote.leafGlow(1)` | Light that comes through leaves, seen with the sun ahead, 0 to 3 | 1 |
| `mote.leafSheen(1)` | Light thrown back by the wax on leaves, 0 to 3 | 1 |
| `mote.grass(1)` | Meadow density, 0 to 1.5. Zero hides the grass and its shadows | 1 |
| `mote.grassHeight(1)` | Blade and seed head height multiplier, 0.3 to 1.5 | 1 |
| `mote.grassRange(1800)` | Upper limit for individual tufts and nested sward rings in metres, 25 to 2400. Distant cover follows the terrain to the horizon | 1800 |
| `mote.bushReach(3000)` | How far bushes are drawn, in metres, 300 to 3400. They thin out ring by ring, those that stay spread a little, and the ground takes on the colour of those that are gone. Seeded worlds only | 3000 |
| `mote.flowers(1)` | How many flowers, ferns and bushes, 0 to 1.5. Which grow where is a table of warmth, rain, shade and wet feet in `src/world/flora.ts`. Zero takes them away, and their cost. Also `?flowers=0`. Seeded worlds only | 1 |
| `mote.straw(0.18)` | How dry and golden the grass looks, 0 to 1 | 0.18 |
| `mote.offshore(1)` | How much to soften distant reflections and let longer ripples travel faster, 0 to 1. Set to 0 for the original sea | 1 |
| `mote.rollers(1)` | Strength of the long swell and offshore whitecaps from 0 to 2. Zero restores the shorter wave range | 1 |
| `mote.damp(1)` | Darkening of submerged and recently exposed stones, 0 to 1 | 1 |
| `mote.clarity(1)` | Distance light travels through water, 0.1 to 4 times the default. Affects kelp, rock and suspended particles together | 1 |
| `mote.reflections(1)` | Strength of reflected terrain, 0 to 1. The sky still reflects at 0 | 1 |
| `mote.glint(1)` | Brightness of reflected sunlight, 0 to 4 | 1 |
| `mote.seaRough(1)` | How far waves too small to see roughen the sea's mirror, 0 to 2. At zero the far sea is flat glass, brighter than the sky after sunset | 1 |
| `mote.refraction(1)` | How much ripples bend the view of the bed, 0 to 2 | 1 |
| `mote.tint(0.005, 0.083, 0.108)` | Deep water colour in linear light, 0 to 1 for each channel | as shown |
| `mote.time(15.5)` | Time of day where the walk begins, in hours | 15.5 |
| `mote.sun(-0.52, 0.66, -0.54)` | Direction of the sun, for a sun the clock does not put anywhere | |
| `mote.fog(1)` | Fog in the valleys, 0 to 1.5 times what the hour brings: it gathers after sunset, is deepest at sunrise and gone by mid morning. Zero takes it away, and its cost. Also `?fog=0`. Seeded worlds only | 1 |
| `mote.stars(1)` | How bright the stars are, 0 to 4. They are the real ones, each in its place for the hour and the latitude. Zero takes them away, the Milky Way as well. Also `?stars=0`. Seeded worlds only | 1 |
| `mote.milkyWay(1)` | How bright the Milky Way is, 0 to 4 | 1 |
| `mote.clouds(0.45)` | How much of the sky has clouds, 0 to 1; from 1 to 2 the last gaps shut, until at 2 it is overcast: grey light from all of the sky and no shadow of the sun. Zero takes clouds away, shadows and all. Also `?clouds=2` and the slider on the panel. Seeded worlds only, like the levers below | 0.45 |
| `mote.cloudShade(1)` | How dark their shadows are, 0 to 1 | 1 |
| `mote.cloudBase(1.35)` | Height of their undersides in kilometres, 0.3 to 8 | 1.35 |
| `mote.cloudDepth(1.9)` | How far they can tower above that in kilometres, 0.3 to 6 | 1.9 |
| `mote.cloudFollow(1)` | How far the layer rises with the land below it, by its broad shape, not hill by hill. Zero keeps it level over the sea, and clouds lie on high plains | 1 |
| `mote.cloudThick(42)` | How much light a kilometre of cloud stops, 2 to 200 | 42 |
| `mote.cloudWisps(0.6)` | Thin ice cloud high above, 0 to 2. Throws no shadow | 0.6 |
| `mote.sunRays(7)` | How strongly the sun's rays show in the air below the clouds, 0 to 12. Zero takes them away | 7 |
| `mote.cloudFrames(14)` | How many frames a cloud's picture is gathered over, 1 to 64. Fewer: grain. More: trails | 14 |
| `mote.haze(1)` | Dust in the air, times what is usual. 0 is the clearest air there is | 1 |
| `mote.bounce(1)` | Light thrown back by the ground, times what is true | 1 |
| `mote.colouredBounce(true)` | That light takes on the colour of the ground around it (key Z). Kept, as with the key | true |
| `mote.bands(true)` | Air worked out in twelve bands of light, and the AgX curve (key Y). Kept, as with the key | false |
| `mote.go('cliff')` | Begins the walk in another place, and R comes back to it: `start`, `valley`, `cliff`, `lowland`, `snowfield`, or a direction from the middle of the world as three numbers | `start` |
| `mote.exposure(1)` | Brightness, on top of what the eye gets used to | 1 |
| `mote.skyline(false)` | Lets every place see the whole sky, to see what the skyline does | true |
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

Run `npm run check -- "liquid crosses"` to check flight, landing, a raised ledge, an angled wall and volume in a closed basin.
Run `npm run check -- "water stays"` for matched pressure projections at the shore and underwater, closed faces, wave response and pause stability.
Run `npm run check -- "shore sdf"` to repeat the beach edit test with the 3D field and compare it with the flooded bank.

Run `npm run check -- special` for the grounds with a shape of their own: nothing missing against the exact picture, no stone in the air,
and colour and shape that hold while cells grow sixteen times. `npm run check -- special grounds=0` must fail: the shapes are gone.
Run `npm run check -- "every soft ground"` for footprints: litres accounted for in each material, and the ground drawn as far down as
the print is deep, also once the square of 32 m has gone along with the walker.

Run `npm run check -- "sand moves"` for shovel volume, slope settling, heel wash, rendered depth, progressive flooding, backwash, seepage, steps, rigid rock beside a pile, chip depth, full boulder removal, lighting during edits and fragment motion.

- `npm run check` type-checks, compiles every shader in real Chrome on the real card, and compares the picture with exact
  spheres and with rays marched through the same ground, pixel by pixel. It also turns round, falls, flies low at
  full speed, runs out of room, and starts the page itself, which must say nothing in the console. `npm run check -- flight`
  runs only the checks with that word in their name. A check that fails on a picture saves it in `scratch/`: the splats,
  the exact picture, and where they differ. The full run takes about 10 minutes. One check, fast flight into rock, takes five
  minutes on its own and runs only when named: `npm run check -- "fast flight"`.
- `npm run check -- trees` checks tree depth, shadows, the autumn palette, movement in the wind,
  stillness on pause and distant trees across the lake.
- `npm run check -- "far forest"` draws the same trees as models and as pictures and compares place, cover and light, holds the ground
  beyond 5 km to the light of the trees on it, and asks that they stand still while the eye does.
- `npm run check -- smears` flies past the globe and looks for clouds where the sky is empty, then stands over two high plains and a low one and looks for clouds below the eye.
- `npm run check -- flowers` reads the plants back from the card at four places: none in water, none where the table says it is too warm or too
  cold, and after five metres each still in its place.
- `npm run check -- "never brighter"` holds the sea under the light of the sky above it from afternoon to after sunset, and the sun's rays to
  the air below the clouds and the side of the sun.
- `npm run check -- "sum of its waves"` adds up the waves of the open sea one by one in 64 bits and compares them with what the card makes of them, holds their height,
  steepness and white water to what was measured at sea, and asks that a place keeps its water while the eye moves.
- `npm run check -- "real earth"` reads the ground under eleven places and seven seas from the picture and holds it against their heights in an atlas; the Sahara must be sand, the Congo green and Greenland white.
- `npm run check -- "closed sky"` compares sand and grass under full cloud with a clear noon, and asks that the light is grey, that no sun throws a shadow and that the sky is much the same on every side.
- `npm run check -- "fog lies|stars stand"` asks that fog covers the valley floor and not the hills or the desert, and is gone by day; and looks for thirteen well-known stars where
  a sailor's reckoning puts them, over two latitudes.
- `npm run check -- "clouds hang"` asks under sixty skies whether each shadow has its cloud, whether the clouds hold still while
  the eye does, and whether they cover the sea seen from above.
- `node scripts/hands.ts` runs the checks of flying, of the keys and of what is kept, in a minute and without a graphics card.
- `npm run bench` times the passes. It refuses when the card is busy with something else.
  `npm run bench -- meadow` measures grass and the whole frame at 2560 × 1440 from the beach,
  the meadow and facing inland. Each view runs twice with grass and twice without, with the same waves.
  `npm run bench -- grounds sites=basalt,fen kinds=columns` prices the grounds off and on where they lie: making a place, standing,
  turning and a walk of six seconds. `hz=144` walks at another frame rate, `arms=0/1/-clay` prices the making alone.
  `npm run bench -- kelp` repeats a dive and an overhead view at 2560 × 1440 with the original search, the faster
  search and the faster search with four coverage samples. Canopy includes the plant list, draw and resolve.
  Garden includes the seabed search and the surf simulation that shares its pass.
  `npm run bench -- raster` compares spray culling on and off from the ledge and the waterline at 2560 × 1440.
  It replays the same swell and reports the spray pass separately from the whole frame.
  `npm run bench -- particles` compares the full and compact underwater draws at 2560 × 1440.
  It holds the ground still and repeats the same waves through kelp and over the seabed.
  Each path gets three blocks of 144 frames per view after 48 frames of warm-up.
  `npm run bench -- history` compares filtered and direct history at rest on a 4K screen, drawn at 2160 and 1440 lines.
  Each path gets three blocks of 144 frames after 72 frames of warm-up with the same ground and shifts.
  Times include the median and p95 for the upscaler and the whole GPU frame. The rounding correction stays on where needed.
  `npm run bench -- cloth` repeats the high tide drop three times at 2560 × 1440 and reports median and p95 GPU times for cloth, water and the frame.
  `npm run bench -- emission` times finding cells and fitting splats together during arrival, four half turns and 2 km of flight.
  Each stage draws 240 frames at 1440p without presentation. The family count tracks how much ground was made.
  `npm run bench -- spikes` follows splat rasterisation, shading and whole GPU time from the first ground frame, then for 1,500 frames
  standing at 1440p with presentation. It reports the worst 16 consecutive samples as well as single-frame peaks.
  `npm run bench -- spikes warmup` repeats the same run with extra shade passes between building and standing.
  The combined run skips first use, can span both phases and reports filter, splat and chart costs during the slowest 16 shade samples.
- `node scripts/shot.ts scratch/out.png "?scene=marbles" "window.mote.camera.look([0,2,-9],[0,2,0])"` takes a picture.

## Experiments

Use `npm run dev` and open these paths on the development server.

- [Cloth on the bay rocks](http://localhost:5200/?cloth=1) starts with the inspection camera facing a velvet sheet on a steel sphere.
  Left drag to lift, right drag to orbit and scroll to zoom. Choose a destination or fabric in the wheel to leave inspection.
  Pull the crown to one side, release and watch the folds settle. Press **3** to drop it straight onto the pebbles.
  Try tartan and zoom in to follow the weave as you drag. **H** opens the wind and bending controls. **R** restores the view and drops again.
  The sheet uses the stored ground field and the overhead chart for small stones. It pauses beyond 40 m.
  Press **7** or start [in the wash](http://localhost:5200/?cloth=1&wash=1). Lift a corner above a wave,
  then lower the tide to see water drain. Press **2** for a fresh dry sheet. With the sphere off, try
  `mote.waves(0)` to separate buoyancy from wave motion. Restore waves with `mote.waves(1)`.
  In [calm water](http://localhost:5200/?cloth=1&wash=1&calm=1), press **3** to drop straight into the bay.
  Drag a wet fold sideways and up. Look for a bow wave, a wake behind the hem and drops striking the surface.
  **8** restores the swell. The fine waves fade near the edge of an 8 m square that follows the drag. Dropping a fresh
  sheet or changing sea level clears these waves and airborne drops. Fast pulls can still push folds through each other.
  Run `npm run check -- cloth` to check contact, lifting, wind response, wetting, buoyancy, sinking, wakes and drops.
  The [trial settings](src/world/textiles.ts) use dry mass in kg/m², `flex` for bending resistance,
  `stretch` for warp and weft stiffness, `shear`, `grip`, `damping`, `drag` in water, `capacity` in kg of
  retained water per dry kg and `soak` and `drain` rates per second. These are estimates for this scene.
- `/?meadow` starts on the grassy bank. From the beach press **0** or choose **Meadow** in **Tab**.
  Walk inland past the rocks and look back down at your track. The blades should part and spring upright
  over a few seconds. Kneel with **C** to see seed heads. Use **H** to change **Coastal wind** and
  hold **L** while dragging the sun to check the shadows. Fly up with **F** then **Space** and check
  for floating roots, sudden rings of detail or grass on the wet sand. Add `?grass=0` to the home URL
  to start with the meadow hidden. On seeded worlds, curved blades give way to smaller groups, then two
  overlapping grids of wider bundles. Terrain splats carry the remaining cover, dryness and shading
  as far as the ground is visible. `npm run check -- meadow` checks depth, wind, recovery underfoot
  and the change in the distant hillside beyond 400 m with grass switched off.
- `/?warmup=1` runs the settled scene’s shade pass behind the loading screen in batches of up to four.
  The trial stops after a sustained slowdown recovers, at 1,200 total dispatches or at the 2.5 second budget.
  A batch already submitted can finish after that budget. `/?warmup=900` asks for a smaller total.
  Use `mote.warmup()` to see why it stopped. Its times include waiting for the queue and browser scheduling.
  The experiment stays off by default. Use `/?water=1&warmup=1` to try it at the bay.
- `/?water=1` starts 8 m above a rocky bay. Press **H** for Sea level, Swell, Foam, Breaking waves, Wave rebound, Spray and World volume.
  Try **Swell** at 1.8× and watch a crest curl over the rocks. Pause with **N** and compare **Breaking waves** at 0 and 1.
  With the waves paused, press **,** (comma) to see the shore and the submerged rocks together. Press **N** again to let the waterline move across the lens.
  From **,** (comma), turn left about 120 degrees, hold **Space** for eight seconds and look down through the water.
  Compare `mote.kelp(0)` and `mote.kelp(1)`. Hold **C** to dive through the same bed and look along it.
  Pause with **N** and compare `mote.clarity(0.25)`, `mote.clarity(1)` and `mote.clarity(4)` without moving.
  Look for distant leaves and rock losing contrast together. At 4, compare `mote.kelpRange(20)` and `mote.kelpRange(60)`.
  Restore `mote.clarity(1)` and resume with **N**.
  Press **1** to swim. Pass close over the stones, look back at the disturbed water and let go of the controls.
  Press **1** again to hold a fixed view. Try `mote.silt(0)` and `mote.silt(1)` under a steep wave.
  Press **N** to freeze the blades, specks and light together. Compare `mote.lagoon(0)` and `mote.lagoon(1)`.
  Rise a few metres with **Space** and look towards the open bay. Compare `mote.wind(0)` and `mote.wind(1)` while paused to see how gusts break up the rows of ripples.
  From the start turn left about 54 degrees and lift your gaze to the mountains across the bay. Compare `mote.offshore(0)`
  and `mote.offshore(1)` as the swell rolls past, then pause with **N** to check for flashes just below the skyline.
  Compare `mote.rollers(0)` with `mote.rollers(1)` to isolate the [long swell across the bay](docs/ocean-visibility.md).
  To fly offshore from the start instead, hold **W** for four seconds, then **A** for two seconds.
  Descend with **C**, look up and rise with **Space**. Listen for the high wash of the surf to fade and return.
  Keep climbing to see how the highlights break up across the bay. Hold **L** and drag to move the sun. Try **O** for orbit and
  **R** to return. `npm run check -- "water|sound"` checks folded crests, coverage, interaction, underwater depth and audio controls.
  `npm run bench -- water` times dry ground, ripples and full swell at the bay. It then runs three consecutive
  high-tide blocks on the playable beach with the shallow grid and 3D liquid active. The parcel count is a snapshot
  after each block, outside the measured frames. Water time includes both simulation and drawing. See [the coast trial](docs/motion.md#the-live-coast).
- [Drainage](docs/drainage.md) compares local terrain with connected streams. For the pilot, export
  [the eight sites](docs/drainage-sites.json) with `node scripts/drainage-export.ts sites docs/drainage-sites.json --coarser 4`.
  Run `node scripts/drainage.ts e0` then `node scripts/drainage-survey.ts` to make an offline blind test.
- `/?aspect=0.1` favours snow on pole-facing slopes. Use `mote.aspect(0)` to restore the original colour.
  `npm run check -- snow` compares opposite slopes and both levels of the material.
  `npm run check -- "snow returns"` rebuilds one alpine view four times.
- `/motion.html` compares a moving patch (**1**) and a shallow pool (**2**). Press **U** for smoothing,
  **I** for two-thirds resolution and **.** to step. The inspector runs on the CPU, with a separate GPU
  test for the patch. `moteMotion.waves(0)` stops the waves, `moteMotion.extinction(1.6)` increases absorption
  and `moteMotion.reset()` returns to the first frame. `npm run check -- "moving patch"` checks the GPU path.
  See [motion and water](docs/motion.md) for measurements.
- `/grove.html` shows a clearing over 24 years. Try year 3 with and without the removal, then year 11.
  Drag the gust slider to follow the wind across both plots. `npm run check -- clearing` checks the replay.

## How it fits together

[AGENTS.md](AGENTS.md) is the map of the code and its rules: the order of the passes, how a brick is made, how light and
the upscaler work, and the mistakes that were made once and must not be made again.

## Licence

MIT: see [LICENSE](LICENSE). The upscaler (`src/gpu/upscaler.ts`, `src/shaders/upscale.wgsl`, `src/shaders/sharpen.wgsl`)
is derived from [@pmndrs/upscaler](https://github.com/pmndrs/upscaler) and AMD FidelityFX Super Resolution, both MIT; their
notices are in [src/gpu/LICENSE-pmndrs-upscaler.txt](src/gpu/LICENSE-pmndrs-upscaler.txt).
The way whitecaps are told and kept on the open sea (`src/shaders/open-foam.wgsl`) follows [NVIDIA WaveWorks](https://github.com/NVIDIA-RTX/WaveWorks), MIT, though none of its code is used; its notice is in
[src/gpu/LICENSE-nvidia-waveworks.txt](src/gpu/LICENSE-nvidia-waveworks.txt).

Ideas borrowed, with thanks: thinning pages of splats to the density of pixels (Dreams, Media Molecule, 2015), sliding
between a parent and its children (Hierarchical 3D Gaussians, 2024), and nearest-wins 64-bit writes (Nanite).
