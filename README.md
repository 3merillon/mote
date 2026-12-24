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
- **Smoothing over time and an upscaler**, after FidelityFX Super Resolution 2: anti-aliasing with every pixel drawn, or
  1440 lines shown at 4K.
- **Whole-number places.** A place is a whole number of steps of 1/256 m plus a small rest, so a world as large as the
  Earth holds still to 0.0003 of a pixel.
- **Checked against the truth.** `npm run check` compiles every shader in real Chrome on the real card and compares the
  picture, pixel by pixel, with exact spheres and with rays marched through the same ground.

On an RTX 3080 (10 GB) in Chrome 159 a frame at 1920 x 1080 takes about 3 ms standing at the start, and 5 to 6 ms in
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
Not built yet: crisp solids such as houses, trees, water, digging, and characters.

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

## Controls

| Key | Does |
| --- | --- |
| Click, then mouse | Look around. Esc lets the mouse go. Dragging works too |
| W A S D or arrows | Move. When flying, Space goes up and C down |
| C while walking | Kneel, to look at a pebble |
| F | Walk or fly. You start flying, 1.7 m above the ground |
| Shift | Five times faster |
| Wheel | Sets the speed. Up to a few hundred metres that is how fast you fly; higher up you go faster by yourself. Near the ground 600 m/s is the most, and a fall is braked |
| L held, mouse | Drags the sun through the day. The slider on the panel does the same |
| T | Lets the day run: 24 hours in 24 minutes |
| O | Go to orbit. R brings you back to the ground |
| R | Back to the start |
| X | Shadows, on or off |
| N | Slide detail in, or switch it at once |
| K | Pop meter: how much the picture jumps when detail changes, in patches of 4 x 4 pixels and in single ones. Draws everything twice |
| M | Magenta sky, so that a hole in the ground cannot hide |
| G | Close gaps, on or off |
| J | Blend neighbouring splats, on or off |
| B | Draw every splat, needed or not |
| Z | Coloured bounce, on or off: light thrown back by the ground takes on the ground's colour |
| Y | Light in twelve bands, on or off: a paler sky and softer colours, closer to what is measured |
| P | Colour by page |
| U | Smoothing over time, on or off: anti-aliasing, and the upscaler when fewer lines are drawn than shown. Off, a plain stretch |
| I | Draw two thirds of the window's lines (1440 of a 4K screen's 2160) and let the upscaler make up the rest, or every pixel again |
| H | Hides the panel, or shows it again; so does the round button with the mark. Nothing is timed while it is hidden |
| V | Frame rate in the bottom right corner, on or off |

The switches have buttons on the panel too.

By default mote draws every pixel of the window. Use `?height=1440` to draw fewer lines on a taller screen and upscale.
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
| `mote.height(1440)` | Lines drawn inside; the upscaler makes up the rest of the window's. 0 draws every pixel of the window | the window's |
| `mote.upscale(true)` | Smoothing over time and the upscaler. Off: one frame, stretched | true |
| `mote.sharpen(0.5)` | How far the shown picture is sharpened, 0 to 1. 0 is off | 0.5 |
| `mote.history(16)` | Frames the history holds at most. More: smoother at rest, slower to let go | 16 |
| `mote.ages(true)` | Red where the history is young (just uncovered, or let go), green where it is full | false |
| `mote.shownDetail(1)` | While upscaling, how far ground and splats are made for the pixels shown rather than those drawn, 0 to 1. 0 is cheaper and as soft as a stretch | 1 |
| `mote.time(15.5)` | Time of day where the walk begins, in hours | 15.5 |
| `mote.sun(-0.52, 0.66, -0.54)` | Direction of the sun, for a sun the clock does not put anywhere | |
| `mote.haze(1)` | Dust in the air, times what is usual. 0 is the clearest air there is | 1 |
| `mote.bounce(1)` | Light thrown back by the ground, times what is true | 1 |
| `mote.colouredBounce(true)` | That light takes on the colour of the ground around it (key Z) | true |
| `mote.bands(true)` | Air worked out in twelve bands of light, and the AgX curve (key Y) | false |
| `mote.exposure(1)` | Brightness, on top of what the eye gets used to | 1 |
| `mote.skyline(false)` | Lets every place see the whole sky, to see what the skyline does | true |
| `mote.splats(20)` | Marbles only: builds the scene again with this many million splats | 10.5 |

## Check it

- `npm run check` type-checks, compiles every shader in real Chrome on the real card, and compares the picture with exact
  spheres and with rays marched through the same ground, pixel by pixel. It also turns round, falls, flies low at
  full speed, runs out of room, and starts the page itself, which must say nothing in the console. `npm run check -- flight`
  runs only the checks with that word in their name. A check that fails on a picture saves it in `scratch/`: the splats,
  the exact picture, and where they differ. The full run takes about 8 minutes. One check, fast flight into rock, takes five
  minutes on its own and runs only when named: `npm run check -- "fast flight"`.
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
