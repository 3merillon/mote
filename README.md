<p align="center"><img src="assets/logo/mote-gs-banner.png" alt="mote.gs" width="600"></p>

# mote.gs

mote.gs is a WebGPU engine that draws whole worlds as Gaussian splats made straight from a density field, with no training,
from orbit down to a pebble. It is written in TypeScript and WGSL, with no engine framework, no triangles for the ground and
no sorting.

**Live demo: [mote.gs](https://mote.gs)** · [Video on X](https://x.com/3merillon/status/2134029486584901721) · [Source on GitHub](https://github.com/3merillon/mote) · By [@3merillon](https://x.com/3merillon)

Community branch by [Ava](https://github.com/Ava14281) ([@AvaAutomatesAI](https://x.com/AvaAutomatesAI), sea, woods, clouds, Earth): [ava.mote.gs](https://ava.mote.gs)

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

Try `?at=sandstone` to see the bedding in the cliffs or `?at=basalt` for columns. Granite, gneiss, slate and limestone
each have their own pattern of fractures and loose rock. At `?at=alps`, move the date between winter and summer.
Snow changes the ground colour, sparkle and reflected light. The shape of the ground and your footing stay fixed.
The grey **Physical snow** switch is unavailable in this release.

For a guide to the code and the links between terrain, light and movement, see [Working on terrain](docs/terrain.md).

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
  compute shaders. The processor supplies the camera and settings and records the passes for the frame.
- **Nearest wins, no sort.** Each splat writes its nearness and its number in one 64-bit atomic, or in two 32-bit ones
  on cards that have no others, such as Apple's M1: the same picture, bit for bit, still in one pass. A hidden hull of solid
  cells hides what is behind it and catches the gaps; a filter blends neighbouring splats at their true positions.
- **Light every frame.** Sun shadows, sky light and light thrown back by the ground come for each pixel from nested charts
  of the ground, drawn a few at a time. The air gives the sky, the colour of the sun and the haze through a day of 24 minutes.
- **Smoothing over time and an upscaler**, after FidelityFX Super Resolution 2: anti-aliasing with every pixel drawn, or
  1440 lines shown at 4K.
- **Whole-number places.** A place is a whole number of steps of 1/256 m plus a small rest, so a world as large as the
  Earth holds still to 0.0003 of a pixel.
- **Checked against the truth.** `npm run check` compiles every shader in real Chrome on the real card and compares the
  picture, pixel by pixel, with exact spheres and with rays marched through the same ground.

For the 1.1 build in Chrome 159 on an RTX 3080 with 64-bit atomics, median GPU time at 1920 x 1080 was 4.1 ms at the start,
7.4 ms during a fast flight and 10.5 ms with the sun moving quickly over a ridge. Before the 1.1 optimisations,
the two standing views in `npm run bench` took 11.8 and 15.4 ms at native 4K or 6.3 and 8.3 ms drawing 1440 lines
with the ground prepared for 4K. [Measurement notes](docs/log.md) describe the views and limits of these comparisons.

Two ideas behind this are Yowshi's
([@HYowshi](https://github.com/HYowshi), [#5](https://github.com/3merillon/mote/pull/5)): the hull in merged cubes with
each brick's field made in one workgroup, and fields that are let go and made again when they are needed, which saves 0.75
GB. What was done and what it brought, piece by piece: [docs/performance-pass.md](docs/performance-pass.md).

The coloured light that ground throws back is Yowshi's too ([#12](https://github.com/3merillon/mote/pull/12)), and so are the
quicker way to make plain ground and shadow charts that hold twice as many bounds in the same room. The same pull request brought a sky computed in twelve bands of light and the AgX tone curve.
The twelve-band sky starts on. Key Y switches the sky, and the Lighting panel controls the tone curve.

Ava ([@Ava14281](https://github.com/Ava14281)) built a living planet on mote in [#13](https://github.com/3merillon/mote/pull/13):
seeded worlds and the real Earth, an open sea and breakers on the shore, forests, grass and flowers out to the horizon, clouds
that throw shadows, valley fog, stars, sound, cloth and a shovel. It lives on the [`ava`](https://github.com/3merillon/mote/tree/ava)
branch and at **[ava.mote.gs](https://ava.mote.gs)**, so that [mote.gs](https://mote.gs) stays the plain ground engine.

The plan behind mote is in [docs/plan.md](docs/plan.md), and every measurement and decision, dated, in [docs/log.md](docs/log.md).
Not built here on main yet: crisp solids such as houses, trees, water, digging, and characters.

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
- **GPU memory** at 1920 x 1080 with default settings was about 5.1 GB of WebGPU buffers and textures, including
  3.1 GB for terrain. The browser and driver need additional room. `?room=1` halves the terrain budget.
- **To build it:** Node 24.

## Run it

```powershell
npm install
npm run dev
```

Then open http://localhost:5200 for a world as large as the Earth, or http://localhost:5200/?scene=marbles for 10.5 million
splats of marbles. `npm run build` puts a static site in `dist/`, ready for any host.

## Controls

| Key | Does |
| --- | --- |
| Click, then mouse | Look around. Esc lets the mouse go. Dragging works too |
| W A S D or arrows | Move. When flying, Space goes up and C down. In free flight C goes straight down to the ground, wherever you look |
| Shift | Sprint on foot, up to 15 m/s. Fly faster in the air |
| Wheel | Set the speed for walking or flight independently. Walking tops out at 6 m/s. Flight speeds up with altitude |
| F | Walk or fly. Switching to walking in the air carries your momentum into the fall |
| Space / C | On foot, jump or crouch. Release C to stand when there is headroom |
| B | Fly with a level horizon, as you do at the start, or freely. Freely, nothing is up: the mouse turns the camera about its own axes, without end, and W A S D move it along them |
| Q E | Roll, in free flight |
| G | Takes the horizon level, softly |
| O | Go to orbit. R brings you back to the ground. Nobody flies further than 600,000 km out: from there the planet is still a small disc |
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

**Exploring the terrain.** Open the place picker in the panel to move from Boulder pasture to a mountain range, an arch, a cave, a coast or a dry ocean bed. The sixteen rock stops have their own viewpoints. R returns to the current stop. Direct links work too, for example `?at=ribs` and `?at=trench`. The basins and shorelines are exposed for exploration. There is no water simulation.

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
| `mote.quality('low')` | One of the sets `automatic`, `low`, `medium`, `high`, `ultra`, or single values: `mote.quality({ inside: 0.5, ground: 0.8, shadows: 'none', smooth: true })`, the first two a share of the usual. What the panel shows, and kept like it | high |
| `mote.height(1440)` | Lines drawn inside; the upscaler makes up the rest of the window's. 0: as the quality says | the window's |
| `mote.watch(true)` | Times each pass although no numbers are shown, for whoever reads `mote.renderer.timer` | false |
| `mote.show({ pops: true })` | Switches for looking at the engine itself, below | |
| `mote.upscale(true)` | Smoothing over time and the upscaler. Off: one frame, stretched. Kept, as with the key | true |
| `mote.sharpen(0.5)` | How far the shown picture is sharpened, 0 to 1. 0 is off | 0.5 |
| `mote.history(16)` | Frames the history holds at most. More: smoother at rest, slower to let go | 16 |
| `mote.ages(true)` | Red where the history is young (just uncovered, or let go), green where it is full | false |
| `mote.shownDetail(1)` | While upscaling, how far ground and splats are made for the pixels shown rather than those drawn, 0 to 1. 0 is cheaper and as soft as a stretch | 1 |
| `mote.time(15.5)` | Time of day where the walk begins, in hours | 15.5 |
| `mote.sun(-0.52, 0.66, -0.54)` | Direction of the sun, for a sun the clock does not put anywhere | |
| `mote.haze(1)` | Dust in the air, times what is usual. 0 is the clearest air there is | 1 |
| `mote.bounce(1)` | Light thrown back by the ground, times what is true | 1 |
| `mote.colouredBounce(true)` | That light takes on the colour of the ground around it (key Z). Kept, as with the key | true |
| `mote.bands(false)` | Twelve bands of light (key Y). Kept between visits | true |
| `mote.go('cliff')` | Start at a [named place](src/world/places.ts), or pass three numbers for a direction from the centre. R returns there | `pasture` |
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
| `mote.unstick()` | Recover a camera trapped in rock | |
| `mote.benchmark({quick: true})` | Run the short in-page benchmark | |
| `mote.reset()` | Reset the settings | |
| `mote.ground`, `mote.governor` | Inspect terrain streaming and how much work fits in a frame | |
| `mote.gpu`, `mote.errors` | Inspect the active device and any errors. `mote.gpu.atomics64` shows the active atomic path | |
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

- `npm run check` type-checks, compiles every shader in real Chrome on the real card, and compares the picture with exact
  spheres and with rays marched through the same ground, pixel by pixel. It also turns round, falls, flies low at
  full speed, runs out of room, and starts the page itself, which must say nothing in the console. `npm run check -- flight`
  runs only the checks with that word in their name. A check that fails on a picture saves it in `scratch/`: the splats,
  the exact picture, and where they differ. The full run takes about 10 minutes. One check, fast flight into rock, takes five
  minutes on its own and runs only when named: `npm run check -- "fast flight"`.
- `node scripts/hands.ts` runs the checks of flying, of the keys and of what is kept, in a minute and without a graphics card.
- `npm run bench` times the passes. It refuses when the card is busy with something else.
- `node scripts/shot.ts scratch/out.png "?scene=marbles" "window.mote.camera.look([0,2,-9],[0,2,0])"` takes a picture.

## How it fits together

[AGENTS.md](AGENTS.md) is the map of the code and its rules: the order of the passes, how a brick is made, how light and
the upscaler work, and the mistakes that were made once and must not be made again.

## Licence

MIT: see [LICENSE](LICENSE). The upscaler (`src/gpu/upscaler.ts`, `src/shaders/upscale.wgsl`, `src/shaders/sharpen.wgsl`)
is derived from [@pmndrs/upscaler](https://github.com/pmndrs/upscaler) and AMD FidelityFX Super Resolution, both MIT; their
notices are in [src/gpu/LICENSE-pmndrs-upscaler.txt](src/gpu/LICENSE-pmndrs-upscaler.txt).

Ideas borrowed, with thanks: thinning pages of splats to the density of pixels (Dreams, Media Molecule, 2015), sliding
between a parent and its children (Hierarchical 3D Gaussians, 2024), and nearest-wins 64-bit writes (Nanite).
