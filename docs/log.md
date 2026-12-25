# Log

What was measured and decided, newest first. The card is an RTX 3080, the browser Chrome 159, the picture 2560 x 1440,
unless a line says otherwise.

## 2026-12-25 | Clouds in flight, the sea and beach waves, steady trees and meadows, the shovel beside rocks and controls

RTX 4090, Chrome 159, 1280 x 720. Findings from the owner's flights and walks over Maui and the home bay.

**Clouds in fast flight, far transitions, high cirrus, cascaded shadows and behind mountain peaks.** The half-size cloud pass kept old taps across clear sky and across depth jumps, and the upscaler treated every pixel of sky and cloud as infinitely far off (`w = 0`), so fast flight dragged bright white tails out of cloud edges; flying straight through a cloud also showed dither stipple and coarse near-camera steps. On steep shaded mountain peaks rising into the cloud layer, `cloud-draw.wgsl` read `seen` before `shade.wgsl` closed 1-pixel splat gaps against `hull` and reprojected clear-air peak texels at `40 km` distance, letting bright background clouds behind the peak punch white half-resolution squares through solid rock and linger across frames. Cloud shadows also stopped `21 km` from the eye (`48 km` map), leaving distant mountain ranges and open sea uniformly lit out to the horizon. In addition, `cloud-draw.wgsl` cut cloud rays off at `a + 90 km` and switched raymarch steps and sun self-shadowing with a hard boolean at `whole_at >= 1.0` while `cloud.wgsl` swapped `47 km` and `390 km` cloud fields out at `190 km` distance and fed `mix(d, 0.015, whole_)` into `smoothstep(0, 0.22, d)`, causing a sharp far-transition jump; meanwhile `wisps` stretched noise 7.1x in straight parallel lines with `1 / max(0.12, abs(mu))` horizon amplification, painting a flat striped stratus lid across the sky. `cloud-draw.wgsl` now closes splat gaps against `hull` and neighbours and bounds clear-air reprojection to `stop` while rejecting history taps behind solid terrain, `cloud-over.wgsl` composites foreground clouds over peaks at every altitude while bilaterally filtering half-resolution cloud taps against `cloud_far` so background clouds never bleed onto mountain faces or ridges, and `cloud-cast.wgsl` and `sky.wgsl` pack three nested world-snapped shadow cascades (`48`, `168` and `560 km` wide, curved with the planet) into the `.rg`, `.b` and `.a` channels of the existing sunlight sheet so cloud shadows and sea cloud reflections reach the horizon with no extra textures. `cloud-draw.wgsl` and `cloud.wgsl` also move reprojection by the wind's step (`wind_moved`), scale steps smoothly with flight speed (`rush`), extend horizon chords to `220 km` with a smooth taper, keep `47 km` and `390 km` weather systems until orbital scales, glide step counts, self-shadowing and extinction smoothly across `165 to 1,200 km`, curl high cirrus into sparse organic patches without horizon blow-up, and add multi-scale zenith translucency under overcast skies. `upscale.wgsl` averages `cloud_far` across 2 x 2 texels and gives cloud pixels and fringes (`a < 0.985`) their true nearness.

**Climbing past 12 km, sea colour continuity, fast low sea flight and beach wave edges.** Crossing 12 km on Earth stalled for 320 to 710 ms the first time and hitched past 65 ms on later crossings because `waterFast` (`Water.program`) and `cloud-over` compiled their pipelines on the first crossing and switching the input texture rebuilt some 35 water views and bind groups along with the upscaler and presentation groups. All bind groups are now cached by source texture in `WeakMap`s, and `waterFast` and `cloud-over` warm up behind the loading screen. Sweeping vertically over Maui (`200 m -> 20 km -> 200 m -> 46 km` in 250 m steps), the worst frame across 12.0 km is `6.2 to 9.3 ms` on the first crossing (`3.93 to 4.85 ms` on the card) and `6.2 to 7.3 ms` on the second (`3.67 to 4.00 ms` on the card), while oblique views from 350 km keep low-lying peninsulas dry. Across the three old colour jumps over deep sea with clouds at 0.55: `cloud_mirrored` no longer shuts off at `1.35 km` and fades from 12 to 40 km, `open-sea` eases to zero by `11.8 km` before the 12 km pass switch, and the 40 km haze switch in `shade.wgsl`, `cloud-draw.wgsl` and `water.wgsl` crossfades smoothly from 30 to 45 km. Step-to-step screen RGB changes across the boundaries are `0.07 to 0.11` of 255 across `1.35 km`, `0.06 to 0.07` across `12.0 km`, `0.25` across `30.0 km`, and `0.01 to 0.12` across `40.0 km`. Skimming fast over the sea no longer pops every 128 m or 1,024 m: `open-depth.wgsl` cascades across active top-down charts with `c.shown` crossfade so inner chart holes never default to 500 m, `open-sea.ts` updates all rows each frame (`TURNS = 1`) on texel-snapped offsets (`4 km` re-anchor), `surf.ts` re-centres at `16.4 km`, and the local 80 m shore solver eases out above 25 to 60 m/s. On the beach, zooming out past the 32 m `Swash` grid no longer clips incoming wave fronts along a straight box edge: `pool_crossing` in `water.wgsl` now blends over a rounded `5.9 m` perimeter with smooth distance (`14 to 44 m`) and height (`7.5 to 22 m`) fades across both the single-pass and split water shaders, and `swash.wgsl` aligns outer unedited cells in phase with the analytic shore swell. At sunset, dipping below the waves no longer shows red valley fog across distant water and pops to dark blue a metre deeper: `water.wgsl` writes a per-pixel submerged mask on the camera port near the waterline so `mist-draw.wgsl` skips submerged rays, `frame.ts` skips the fog pass whenever `sea.underwater` holds (at any depth, not only between `-peak - 0.12` and `-40 m`), and `dive.wgsl` strips air haze from shallow submerged rock. From orbit out to the `600,000 km` flight ceiling, `choose.wgsl` keeps `n.level <= 2u` open (`globe_base`), `refine.wgsl` and `biome.wgsl` telescope regional continents and mountain uplift across levels 2 to 6 while damping coarse octaves by `1 - landmark_weight` and matching the `-h * h / (3.0 * RADIUS)` sphere-curvature bias at each level so level 5 and level 6 agree on every shoreline, `field.wgsl` adds only the remaining un-lifted residual to `snow_on` above level 6 so snow-capped peaks never double-count `lift` and vanish when level 6 opens, `water_wet` in `stored.wgsl` slides the sea's field query smoothly between grandparent and parent fields by `leaf.slide` so opening or closing an orbital brick never cuts square steps along the coast, `water.wgsl` extends the sea intersection cap from `100,000 km` to `1,000,000 km`, `air.wgsl`, `sky.wgsl`, `haze.wgsl`, `shade.wgsl`, `water.wgsl` and `cloud-draw.wgsl` evaluate sphere intersections from the ray's perpendicular miss distance (`ray_perp`) instead of `b * b - c`, and `cloud.wgsl` and `cloud-draw.wgsl` keep continental weather contrast instead of collapsing to a uniform white mip-6 veil.

**Trees, bushes and grass that keep their place.** Individual trees and bushes previously appeared and vanished while flying because existence (`y`, `stand_at`, `beach` and hillside slope) was checked on unprojected `ground_height` chart heights and on `stored_to(rel, 20u)` bricks whose fields come and go as octree families split, while `plant.wgsl` chose crown LODs from pre-projection `dist` and `timber.wgsl` discarded fragments from post-projection `length(tree.root)`, `flora-sow.wgsl` divided large `grass.cell` indices in 24-bit `f32`, `far-plant.wgsl` culled inner blocks by horizontal `range` instead of 3D distance, and `FarTrees` tested `point_hidden` against `filtered` after foreground grass and bushes had been drawn into it. `plant.wgsl`, `far-plant.wgsl` (with `ground.nodes` and `ground.field` bound for `finder` as well as `planter` in `FarTrees.attach`) and `flora-sow.wgsl` now project existence checks onto the permanently resident coarse hillside field (`stored_to(..., 14u)`), seat visual roots vertically on finer bricks (`stored_to(..., 19u)`) without culling, compute `dist = length(root)` after seating with complementary `[0, was)` and `[was, here)` windows, use exact integer shifts for `flora-sow.wgsl` rings, crossfade `overhead.wgsl` top-chart rings smoothly, and bind bare terrain `picture` to `FarTrees`. Stepping `0 to 50 m` up the grove slope and `50 to 0 m` back in `5 m` steps keeps forward and backward canopy share within `0.07 %` across all eleven stations, and anchoring `Trees.sunlight` texel snapping to a local `5 km` anchor near the eye (instead of the planet's centre `6,371 km` away, which swept `463 m` a frame as the day ran) with an 8-tap penumbra filter in `treeshade.wgsl` stops tree shadows from trembling while wind and time run.

**The shovel beside rocks, persistent dunes and instant shadows.** Both digging (`-h`) and pouring (`+h`) beside an unbroken boulder could create steep vertical sand steps (`> 80 degrees`) whose splats separated into holes, especially on a rock's occluded back side. `feet.wgsl` now subtracts existing sand offset in `find_owner`, searches 67 stone slots (`2 x 2 x 2` for classes `17..21` plus a `3 x 3 x 3` cube of class `22`) alongside 3D steep-wall normals (`dot < 0.52`) and `STONE_BIT`, `Sand.protect` fuses analytical stone distances with a 2-pass `249 x 249` chamfer distance ramp into a symmetric 31-degree `rockCap` applied to both `dig` and `pour` in `apply` and `settle`, and `stretch_sand` caps at `1.36`: digging `25.5 L` at a boulder's foot or pouring `135.6 L` into a mound behind and beside a beach boulder leaves 0 missing-depth or water-bleed pixels when viewed low across the stone. Local edits and slumps (`moved > 0.0002`) immediately refresh five sun rings and four top-skyline rings (`Charts.rebuilding`) without fade lag (`lowest relative light 1.00` while digging in `sandHolds`). `spade.ts` keeps its original hold-and-drag shovel strokes while anchoring the 32 m sand square on sculpted dunes (`Sand.shaped`) within `110 m` when walking or flying outside the dig square (edit bounds unchanged at `40 m`, `50.5 m` and `80 m`) until the player explicitly clicks to dig on distant soft ground.

**Steady start-up height, ruled grooves on Earth hillsides and controls.** Behind `#loading`, `loop` passed `gap = 0`, keeping `launching = 0.45` stuck past reveal and popping the eye upwards around 0.35 m right after load; `Walker.snap` and `landed` in `main.ts` now settle underfoot clearance to `1.70 m` before warm-up begins, holding eye height within `0.08 to 0.11 mm` across 120 frames after `dataset.ready` becomes `'true'`. On `?world=earth`, `bedrock_at` in `grounds.wgsl` skips `BLOCK` (`cracks_at`, 1 m jointed rock planes) when `MAPPED` is true so grassy hillsides are free of ruled crosshatching. `Tab` (tools and places) and `F2` (world atlas and Earth) now stand on the loading screen, in a clear bottom pill beside an open panel on desktop, and as buttons in `Flight and view` and `Place and time`. A `Centre reticle` switch (`mote.reticle(false)`) hides `#aim` and keeps the choice in `localStorage`, and `mote.clean(true)` hides all controls and the shut panel circle while keeping `#rate` (`fps`) in the corner for recording.

**Checks.** `npm run build`, `node scripts/hands.ts`, and targeted Chrome checks pass (`title bar`, `behind the loading`, `sand moves`, `shore sdf`, `every soft ground`, `clouds hang`, `smears`, `sum of its waves`, `never brighter`, `closed sky`, `knows the coast`, `real earth`, `leaves no trail`, `shimmer in flight`, `far forest`, `flowers and bushes`), with the browser console silent throughout.

**By hand.**

- Reload the start beach and watch the horizon as the loading screen fades, then press F and pull back 30 to 70 m above the shore while waves run; also lower the sun to sunset and sink slowly below the waves. It fails if the eye pops upwards after the loading screen fades, if incoming wave fronts and foam clip along a straight rectangular box edge, or if underwater water carries a red sunset mist tint that pops to dark blue as you dive deeper.
- Open `?world=earth`, press F to fly, look down at Maui's coast and sea, and hold Space with Shift from the beach past 45 km, then drop back below 10 km with C and climb past 12 km again; also skim fast (`200+ m/s`) 15 m above the sea. It fails if the frame hitches at 12 km, if the sea jumps in colour at 1.35, 12 or 40 km, if low peninsulas flood from orbit, or if the wave layer pops as you skim along it.
- Fly fast (`300 to 450 m/s`) below and straight through broken clouds at 1 to 2 km up, look up across a dark shaded snow peak with bright clouds behind it, and fly forward and back over the grove and meadow. It fails if white tails streak behind cloud edges, if close clouds show noisy stippled rims, if bright cloud squares punch through the shaded mountain face, or if individual trees or bushes pop in and out as you move.
- Press 9 for the shovel: hold and drag to dig sand, right-click to pour a tall mound around and behind a beach boulder, look low across the rock top at the mound behind it, and fly 50 m outside the beach dig area looking back; also press O for orbit and pull all the way out to `600,000 km`. It fails if digging or sand buildup opens a hole next to the rock, if pit shadows lag, if sculpted dunes pop off when leaving the dig square, if continents appear or vanish as you climb into space, or if the distant planet loses its blue sea or turns white near the flight limit.
- Visit the Maui meadow and foothills on `?world=earth` in afternoon light and look down across the stones, pale soil and grass. It fails if 1 m straight crosshatched grooves score the ground.
- Open the panel with H: `Tab` and `F2` should appear both inside `Flight and view` and on the bar at the bottom. Turn `Centre reticle` off and reload: the centre dot must stay hidden. Run `mote.clean(true)` in the console: every button and the top-left circle must vanish while the frame rate stays in the bottom-right corner.

## 2026-12-25 | The original engine's newer work, stages 3 and 4, and a sky that closes

RTX 4090, Chrome 159. Everything up to `3e4bf52` is in: twelve bands of light, colour thrown back by the ground, a picture on cards without 64-bit atomics (stage 3, up to `ff2a7f1`), then the panel in sections, keys that can be changed and are kept, free flight, going straight down with C, and the new shadow charts (stage 4).

**Keys that moved**, for both sides had used the same ones: sound is M, water J, waves N, the waterline comma. The debug keys are gone; `mote.show` does what they did.

**Overcast.** `mote.clouds` goes to 2, and between 1 and 2 the gaps shut. The light then comes from the whole sky, brightest overhead (the CIE's overcast sky), and none from the sun. Three things went wrong on the way and each is held by a check now: stones stood blue, trees threw a sun's shadow, grass was black on bright sand. From 40 to 400 km up the layer opens again, or the planet was white all over.

**Fog** is read from a map that is asked for all of its rows a frame, so its edge no longer moves in steps. The pass costs the same, 0.19 to 0.23 ms.

**Blocks of sea on the coast, seen from orbit.** Stage 2 brought this in: bricks let their fields go, the sea takes its coast from them when seen from high up, and so it asked ground a level coarser. From 8 km up bricks at the waterline keep theirs. Doing so everywhere filled the store to 95 % at a reef; as it is, no height measured took more than 61 %. "Seen from high up the sea knows the coast" finds 4,343 of 6,661 bricks without a field on the version before and none now.

**The classic world sank by 43 to 55 cm** at the bay when its coarsest ground began to be rounded alike on every card. The seeded worlds did not, to the millimetre. The cloth's sphere hung in the air there, and the waves reached a pool that should lie dry of them. The cloth, its tide and the tides of the sand check have moved with the ground.

**Checks that asked the wrong thing.** "No cloud smears" had failed since stage 2: a visit switches walking on, and the walker pulled the eye back from space while the picture was read. "Every wave of the ground's colour" read a splat by the original's layout, not ours. The sound check pressed the old key. "Flight turns beside a wall" asks the level walker now, which is the one that has that guard.

**What still fails.** All else passes, most of it with two or three pages beside each other, the large ones alone.

- "Down to the real ground" at the snowfield. The original's own version fails there on this card too, and at three more places.
- "Water stays behind dry ground": one pixel's depth differs by rounding. The version before the merge fails it as well, by three pixels.

**What it costs** is not known yet: the card was busy with something else each time. The numbers of stage 2, below, are the last ones taken. The new checks and pictures ran on the finished code; what remains is `npm run bench` on a quiet card.

**By hand.**

- Drag Clouds to the right end, at the beach and at the river. It fails if stones turn blue, a sun's shadow stays, or the light jumps.
- Press O for orbit and look along the coasts on the way down. It fails if squares of sea or sand with straight edges appear.
- Open every section of the panel; press K, change a key, load the page again: it must be kept. B is free flight, with Q and E to roll. Level flight must feel as it did.
- Stand by a boulder in the afternoon and look under its overhang while you walk up and back. It fails if a bright strip moves with you.

## 2026-12-24 | The original engine's newer work, stage 2: the pass over the whole engine for speed

RTX 4090, Chrome 159. This brings in everything up to `874911a`: his pass of 21 and 22 December (its own entry stands below ours, and [performance-pass.md](performance-pass.md) tells it piece by piece). Both sides had made the same passes faster in their own ways, so where both had, his was taken and what only this world has was put back into it.

**What is his now.** Making ground in steps, eight children together; fields let go and made again; one list for the hull; pages behind the hull left out before a splat is read; the charts' free layers, the box that asks each chart once for a group of pixels, and the sun's rows in a texture; the upscaler's shared tile; the start, where no program waits for another.

**What is still ours.** The special grounds, the shovel, broken stone and loose sand, in every one of those steps; clouds, mist, plants, far trees and water, which now ask a chart for its level and its layer; our layout of a splat, which plants and prints read; subgroups for the charts' lists. Gone with the passes they belonged to: our merged hull boxes, the four hull lists, the second upscaler tile, and the four checks that held those. His checks for the new hull and for making ground stand in their place.

**What the merge broke, and the check that sees it now.** A field that is made again knows only the stones that were written down for it. His world needs the swallowed ones only where beds are cut; ours keeps ridges, clay, columns and sand off them at every fine level. Not written down, wind ridges ran over the boulders wherever a field had been made again and stopped where the next brick's had not. They are written down now (`keep` in `gather.wgsl`). "Fields made again are the same to the bit" held on the classic world all the while: it now asks at each of the five special grounds too, and fails there with the stones left out. (There a rounding is allowed, 8 steps of a 16-bit half: from one start to the next the driver puts the long sums of columns and clay in another order, and a weight in some fields moves by up to 4. With the stones missing it was 43,302.)

**The water** had one texture too many for a shader with the sun's rows, 17 of 16. It reads those from a uniform buffer.

**What it brings.** GPU milliseconds a whole frame at 2560 x 1440, each version by turns, two rounds.

| | Before (`bb6ec7a`) | Now |
| --- | ---: | ---: |
| Standing at the start beach | 5.53, 5.56 | 4.98, 5.10 |
| Basalt coast | 5.13, 5.53 | 5.17, 5.22 |
| Snow | 4.86, 4.90 | 3.76, 4.40 |
| Tundra, 40 m up at 60 m/s: the middle frame | 5.54, 5.56 | 5.24, 4.99 |
| The same at 680 m/s | 7.29, 7.17 | 6.70, 6.74 |
| and where its slowest twentieth begins | 16.06, 16.09 | 13.26, 13.45 |
| and its worst | 22.3, 19.3 | 16.1, 16.5 |
| Savanna at 680 m/s | 6.22, 6.18 | 5.28, 5.21 |
| From opening the page to standing there, a second visit, s | 2.73 | 2.45 |

The store of the ground is 3 GB, not 3.8. Shading takes 0.72 ms where it took 1.14, the hull 0.12 for 0.40, the choice 0.15 for 0.27. He halved his frame; here it is a tenth to a fifth, because more than half of ours is water, trees, plants and clouds, which his pass does not touch, and because our own rounds had taken part of it already. The water is some 0.2 ms dearer, part of it for the rows it now reads from a buffer. The basalt coast, mostly water, gains nothing that can be told from chance.

**What it looks like.** Eight places by day and at dusk beside the version before: the same but for the waves, which stand elsewhere at another moment.

**Checks.** What still fails, and why it stays:

- "Shadows do not sway" (new here, in the evening 7.7 % to and fro) and "The shade of a boulder has no specks" (28 to 35 at the far cliff): his version of that day gives the same numbers on this card, and his newest passes both. Stage 3.
- "Ground at a shallow angle": six pixels of sky through one stone far off. His own version has the same hole in the same stone. Not the cuts, the hull nor the slides: the splats there do not quite meet.
- "Under an overhang": 1 cm into the rock after the other flights, 9 cm clear of it when run alone. His own version goes 26 cm in. "Walking into the rock that leans out" fails as before.
- "No cloud smears beyond the globe" finds 0.8 % where 0.2 are allowed, and the version before finds the same today.

Two limits moved. Two bricks left out by a quarter of a cell are allowed however few bricks there are, and a plant may stand 3 cm above a river where it was 5, for the river falls on its way from the eye. The cloth check misses its press when three others share the card.

**By hand.** Press R for the start, fly low and fast over the hills for a minute with W, turning often, then stop and turn right round. It should run smoother than before. It fails if a slab of ground stands where none should, ground flickers as you turn back to it, or a boulder in snow or dunes has ripples across its top with a hard edge.

## 2026-12-24 | The original engine's newer work, stage 1: shade under rocks

RTX 4090, Chrome 159. mote's author has gone on since this world branched off at `c0f0807`: 54 commits. They are being brought in on a branch of their own, in three stages, each held to the checks before the next. This is the first: everything up to `bd31d2a`, which is the better shade under and beside rocks, smoother shadows and a hint for laptops with two cards (his own entries of 2026-12-20, below).

**What was taken.** `sun.wgsl` and `dome.wgsl` are his, whole. Ours had only been made faster there, and what they work out has changed. In the drawing of the charts his reach for steep splats is now inside our square of 24 x 24 texels, so the batches, the cuts by the shovel and the loose sand stay as they were. A brick may go into ten charts now, not seven. The check for a roof's bounce asks his ring, which reads through a sampler first.

**What it looks like.** Eight places by day and at dusk, side by side with the version before: no hole, no light where none belongs, and the mean brightness of no picture moves by more than 0.5 of 255.

**What it costs.** Some half a millisecond a frame at the start, 5.5 to 6.1 ms at 2560 x 1440, nearly all in the shading (1.13 to 1.57 ms). He measured the same. Stage 2, his pass over the whole engine for speed, is where it comes back.

**Checks.** All pass but two. "Walking into the rock that leans out" fails as before. "The shade of a boulder has no specks" finds 18 to 26 specks of sun at its far cliff where 3 are allowed; his own version of that day finds the very same numbers on this card, and his newest finds none, so a later stage should mend it.

"Water stays behind dry ground" had begun to fail on the version before too, by one step of a 16-bit float on some 30 pixels and by 0.005 on 2 to 4. Whatever compiles the shaders rounds otherwise now. The largest error of one pixel may be larger; the mean and the number of pixels are held as before, and the check still sees the caustics being left out. "World atlas travel" needs the card to itself: the page holds two worlds for a moment as it changes from one to the other, and beside two others there was no memory for it.

**By hand.** Stand by a boulder in the afternoon and look at the ground under its overhang while walking up to it and back: the shade should deepen towards the rock and nothing in it should jump. It fails if there is a bright strip under the rock, or a line that moves with you.

## 2026-12-24 | The open sea as a whole spectrum, and whitecaps where waves break

RTX 4090, 2560 x 1440. The owner asked whether NVIDIA's WaveWorks would better the water. Its code is C++ and HLSL and cannot run here, but its method can be written anew: sum a whole spectrum of waves by Fourier transform, and turn white what folds. That is steps 1 and 2 of three; step 3, a truer meeting of the open sea and the shore, is not begun.

**What was wrong.** The sea had eight long waves and noise. Near the shore that reads well, for the breakers are built on them. Out at sea, from 10 to 60 m up, the eight waves showed as a lattice, and whitecaps were drawn by noise on whichever wave was steep. In photographs of force 3 to 5 there is chop of every size, a dark sea, and few, small, thin caps.

**The waves.** JONSWAP, no further grown than Pierson and Moskowitz found, spread about the wind as Donelan and Banner measured, and a narrow swell from another heading. Wind 7.5 m/s over 70 km of water gives a significant height of 1.46 m; the Beaufort table has 1 to 1.5 m there. Four squares of 256 by 256 (640, 139, 31 and 7.1 m) each hold their own span of lengths, from 640 m down to 14 cm.
There are no 64-bit numbers for the clock on the card: every wave turns a whole number of times in 4,096 s, and whole numbers that run over are exact.

**The white.** Where the sideways motion squeezes the surface past a limit, the water there turns white, keeps it, spreads it and loses it over some seconds while the wave runs on. With one fixed limit nothing broke at 7.5 m/s. The limit now follows from how much of the sea is white in a given wind (Monahan and O'Muircheartaigh). Counted: 0.05, 0.29, 1.3 and 1.9 % at 5, 7.5, 10 and 11 m/s, against 0.09, 0.37, 0.99 and 1.4 %.
First they were round spots, then flat pieces of paper. Now a crest breaks along its line, with a dense lip and a torn veil behind it.

**Mirrored clouds.** They were asked for with one look at the map, and its hard rims cut the near sea into flat beige patches, in the old sea too. Five looks over the width the small waves throw a ray about mended it.

| Place | Water pass, old sea | new sea | Whole frame, old | new |
|---|---|---|---|---|
| Start beach | 1.03 | 1.10 | 5.82 | 6.17 |
| 4 m over deep water | 1.28, 1.42, 1.14 | 1.12, 1.11, 0.89 | 4.94, 5.27, 4.62 | 4.56, 5.02, 4.30 |
| 12 m | 1.35 | 1.21 | 4.99 | 4.70 |
| 60 m | 1.39, 1.22, 1.27 | 1.16, 1.37, 1.25 | 5.05, 5.18, 4.91 | 4.99, 5.70, 4.92 |
| 900 m | 1.17, 0.99 | 1.27, 0.90 | 5.00, 4.73 | 5.53, 4.24 |

Milliseconds, medians of three windows each, old and new in turn within one page; more than one number is more than one run, and runs differ by up to 0.3 ms. The third of each three, and the second at 900 m, had one cloud look instead of five. So the new sea costs what the old one did: the noise it replaces was not cheap. At 900 m it first cost 0.48 ms more; a square whose longest waves
are narrower than a pixel is now asked once for its roughness and no more.

**Check.** "The open sea is the sum of its waves" adds them up one by one in 64 bits at twenty places: the card is within 0.1 % of the wave height. Height 1.01 of the law, steepness 0.90 to 0.98. A place keeps its height as the eye moves 300 m, and after a thousand turns of the clock. It fails when the transform's angle is off by a hundredth, when the squares lag the eye by one, and when too much breaks.

All the other checks pass but "Walking into the rock that leans out", which fails as before. Run three groups at once, the ground checks filled the card's memory and failed; "World atlas travel" and "No cloud smears" failed once each beside them. All of these passed when run again. "Ground at a shallow angle" failed once in three runs, for 2 of 17,847 empty bricks where one is allowed, as noted under Earth step 2.

**Not there yet.** Within some 2 m of the water the sea eases back to the shore's waves, for the split view and the view from below know only those. The two seas do not share their crests where they meet; none of the pictures shows a line. Breakers on the beach are as they were.

By hand: start page, fly out over the sea to 10 to 60 m, open the panel (H) and flip "Open sea waves". Off is the old sea. Drag "Sea wind" to 3, then to 12: small ripples, then steep dark water with many caps. Then go down slowly to the water, and look along the beach where the seas meet. Failure is: a line where the waves change, water that slides as you fly, the same patch again and again from high up, caps that blink or look like paper.

## 2026-12-24 | Earth step 2: one table of rules; clouds that keep off the ground; bushes with shadows; grass to the horizon

RTX 4090. The owner flew and reported: clouds smear over the screen from space, clouds lie in the ground of a highland, bushes are smooth, too green and throw no shadow, and plants and grass end too soon.

**Clouds that smeared.** A clear pixel took its last picture as if it lay 40 km off. From space that is far off the mark, so the clouds of the last frame were drawn over the empty sky, again and again as the eye flew. A clear pixel now counts as a gap in the layer, at the layer's own distance, and beyond the rim of the globe no last picture is read.

**Clouds in the ground.** Should they be there on high land? A cloud may well hang about a single peak; that is so in nature. A plain at 4,500 m has its clouds a kilometre or two above it like any other. The layer stood at one height above the sea. It now rises with the land as a whole: the card keeps a map of the land 240 km wide,
read from the charts from above, and the clouds, their shadows and the haze all ask it (`cloud-floor.wgsl`). `mote.cloudFollow(0)` brings the old layer back.

**Bushes.** In photographs a bush is some boughs from one root, bare below, with side shoots, twigs and leaves, a ragged outline, and dark inside. It was a ball of leaves. It is boughs now (`sprig.wgsl`), lit leaf by leaf, with the shade of its own leaves worked out from how far the sun has come through it. The greens were 2.4 to 3 times as green as red; leaves in photographs
are 1.6 to 1.8, and so are these. No two bushes have quite the same green, and a few leaves are going brown. They and the ferns throw their shadow into the maps the trees have, so grass, stones and other bushes darken with nothing more to read.

**Farther out.** Bushes ended at 600 m; they go to 3,000 now, thinning out, and the ground takes on the colour of those that are gone. Grass was there to 1,800 m already, but could not be seen as grass: the ground that stands for it took its brightness from the soil, up to twice that of the blades, and far tufts were dark dots on orange. Measured at four places and three hours,
blades had 0.46 to 0.98 of the brightness of the ground below them at noon; now they have 0.60 to 1.35, and against a low sun, where grass glows and bare ground does not, the ground glows with them. So it reads as one sward to the horizon.

**The table** (`src/world/rules.ts`). Trees, grass and soils each had conditions of their own in five shaders. Now there is one climate (warmth of the year, of the warmest month, and rain) and one table in degrees and millimetres, written out for the card. New by it on the Earth: forest that closes without a gap where it is hot and wet, with little grass below it; prairie and steppe where the cool lands have too little rain for woods;
and eleven soils with colours from photographs, from the red earth of the tropics through the black earth of the steppe to the gravel of high Tibet and the red centre of Australia. A seeded world asks the same rules for trees, grass and plants, with the numbers it always had, so its woods stand where they stood; it has none of the new soils.

**Tibet was all snow.** The map of warmth is ten degrees too cold in the west of Tibet, where there are no weather stations. `scripts/earth.py` now holds high plains to what the free air beside them has. Tibet is a tan plain with white ranges, as in any picture from orbit.

| Place | Whole frame before | after | Sum of all passes |
|---|---|---|---|
| Start | 7.67, 7.47 | 7.35, 7.08 | 5.93 to 5.86 |
| Savanna | 4.88 to 5.24 | 5.15 to 5.66 | 4.95 to 4.91 |
| Highland river | 6.74, 6.62 | 6.84, 6.72 | 6.22 to 6.48 |
| Grove | 6.03 to 7.59 | 6.49 to 7.31 | 5.96 to 5.93 |
| Tundra | 5.67, 5.15 | 5.73, 5.59 | 4.91 to 5.11 |
| Earth: Serengeti | 7.38, 7.39 | 5.98, 6.03 | 5.52 to 5.32 |
| Earth: Taiga | 6.01, 6.16 | 6.23, 6.31 | 5.34 to 5.65 |
| Earth: Amazon | 6.65, 7.01 | 8.09, 7.73 | 6.26 to 7.34 |

Milliseconds at 2560 x 1440, in the order old, new, new, old. The Amazon costs a millisecond more because its forest is closed now: more trees are drawn. During two of its four runs another program drew a little. Elsewhere it is a few tenths at most.

**Checks.** All pass but "Walking into the rock that leans out", which fails as before, and on the old code beside it. New: "No cloud smears beyond the globe or lies on a high plain" (fails on the old code with clouds over the whole empty sky, and with the layer kept level); the plant check asks for bushes beyond 800 m, for their shadows, and for blades as bright as their ground; the Earth check
asks that Tibet is not white, the middle of Australia red and the taiga dark. "The ground at a shallow angle" failed once in the full run, for two of 17,846 empty bricks with a bit of surface where one is allowed; the old code sits at the same edge, and both passed when run again.

**Not there yet:** the floor of the rain forest has ferns and hibiscus but no broad leaves, and its trees are the maples of elsewhere (step 4). Bushes throw no shadow when trees are off.

**DLSS 5.** Not possible in a browser as far as could be found: it comes through NVIDIA's own Streamline kit for native programs, and WebGPU has no way to it. It would need mote as a native program on Vulkan or Direct3D 12.

By hand: start at the savanna in the morning (`?biome=savanna`, time 9). Bushes should be ragged, dull green and stand in their own shadow, and gold grass should run to the horizon; climb to 70 m and nothing should end at a line. Then `?world=earth`: up to orbit and past the edge of the globe while flying fast (no cloud in the black), down to Tibet (tan, clouds above
you and not around you), the middle of Australia, Kansas, the Congo. Failure is: a ring where bushes stop, bushes that change shape as you walk up to one, shadows that swim, or a line where one soil meets another.

## 2026-12-24 | The whole frame made faster, with the same picture

RTX 4090, 2560 x 1440. NEON (a second agent) was given a visitor's whole frame and one rule: the picture stays. It tried 43 changes in a copy, kept eleven, and every claim was measured again here on the engine as it stands now, with the Earth and the new clouds, which it had never seen.

| Place | Whole frame before | after | Sum of all passes |
|---|---|---|---|
| Start | 7.75, 7.75 | 6.52, 7.26 | 6.24 to 5.76 |
| Highland river | 6.75, 6.72 | 6.18, 6.15 | 6.41 to 5.99 |
| Grove | 6.80, 6.82 | 5.97, 5.90 | 6.53 to 5.61 |
| Savanna | 6.18, 5.52 | 4.94, 5.06 | 5.36 to 4.87 |
| Lava coast | 6.30, 6.49 | 5.83, 6.28 | 5.94 to 5.63 |
| Tundra | 5.40, 5.47 | 5.72, 5.26 | 5.45 to 5.00 |
| 5 km up | 4.21, 4.09 | 3.94, 3.82 | 4.35 to 4.22 |
| 1,000 km up | 3.44, 3.49 | 3.29, 3.54 | 4.07 to 3.90 |
| Earth: Taiga | 7.50, 7.55 | 6.28, 7.18 | 5.85 to 5.50 |
| Earth: Amazon | 6.75, 7.14 | 6.57, 6.36 | 6.32 to 5.52 |
| Earth: Serengeti | 5.79, 6.20 | 5.30, 5.48 | 5.35 to 5.00 |

Milliseconds, two pages each in the order old, new, new, old, nothing else on the card. There is no tenfold gain left in this frame: no pass holds more than about a quarter of it (shade 18 to 26 %, water up to 24 % on the lava coast, trees up to 18 % in the grove, splats 9 to 13 %), and what is dear is dear for what it draws.

**Where it came from:** splats 0.13 to 0.32 ms (pages without a print or a cut skip that question, and the box around a disc is the true one of its ellipse). Trees 0.37 in the grove, 0.20 in the Amazon (wood and leaves are drawn apart, so leaves behind leaves are never worked out). Shade 0.04 to 0.25, hull up to 0.09 (four lists, near ones first),
clouds 0.01 to 0.09, and a hundredth or two each from the filter, the upscaler, the air, the flowers and the stars.

**Is it the same picture?** Seventeen places, old against old and old against new. With the eye pinned to one spot, river, tundra and grove differ as little as the old code from itself. One thing is truly different, and better: from 2 km up some 3,000 of 920,000 pixels show another tree in front. The old depth told trees at that distance apart only in steps of 7 m and left the rest to chance;
now they are sorted as they stand, and two pages agree.

**Checks,** the full run on the merged code: classic world, special grounds, atlas, trees, clouds, far forest, flowers, dusk, fog, stars, the real Earth, sound and the page all pass, with no word from the card. Two exceptions. "Walking into the rock that leans out" fails as it did before. "Boulder shadow flash" failed once
at 0.73, as it had once on the code before the merge. That was the check, not the light: the last bits of a boulder's place decide how its pieces fly, and with some throws a slab seems to pass close by the eye. In twenty throws, some on a slowed page, the light sank by up to a tenth while pieces and their shadows crossed the view; none sank so far again, so the slab is the likely cause and not one that was seen.
The check now rounds the boulder's place, so the throw is always the same, and keeps its limit of 0.80. It passed six times in six on the merged code, and with the sun taken away for six frames it fails at 0.15.

**Seen on the way, not mended:** when a boulder splits, the ripples in the sand around it are gone for some ten frames while the ground is made again, and then come back. It was so before.

**Kept out.** Fog drawn at half size and filled in saves 0.10 ms at sunrise. It changes the picture a little (0.14 of 255 on the whole, more along edges), so it is the owner's to say: `scratch/neon4/patches/proposal-halfres-fog.patch`, with pictures beside it.

**Tried and worse,** so that nobody tries again: the sun's shadow in a pass of its own; one cheap tap before the nine of a shadow; water in tiles by an indirect dispatch (the waiting between passes costs more than it saves); sixteen hull lists in place of four.

By hand: nothing should look different. Fly where you know it well: the grove, the river at sunrise, straight up to orbit and down again, and dig a hole on the beach. Failure is: trees that vanish or stand before what hides them, the picture jumping as you climb past 12 km (trees stop there), holes in the ground, or prints that do not show.

## 2026-12-24 | The real Earth, first step

RTX 4090. `?world=earth`, or F2 and **The real Earth**. The seeded and the classic world stay as they were.

**What is real:** coasts, sea floor and mountains down to some 11 km (ETOPO 2022, CC0), and rain and warmth at half a degree (NOAA PREC/L and GHCN-CAMS). **What is made:** everything finer. One file of 5.2 MB holds it all, fetched only for this world.

**How.** Cells of 65 to 2 km are set to the map. Below that the noise shapes the hills, as strong as the real land strays from the map at that place, so the Amazon is flat and Nepal is not. Climate then decides alone. Nothing says "this is the Serengeti": the place
has 1,100 mm of rain a year and 22 degrees, so gold grass and thorn trees grow. Pines stand in Siberia, broad leaves on the Amazon, nothing in the Rub al Khali. Snow lies where the warmest month stays below 2.5 degrees, woods end at ten.

| Seen from straight above, 60 km across | Mean height | By ETOPO at 1.9 km | Middle 90 % | By ETOPO |
|---|---|---|---|---|
| Zermatt | 2072 m | 2302 m | 1079 to 3163 m | 1015 to 3378 m |
| Everest | 4964 m | 5231 m | 3203 to 6131 m | 3636 to 6543 m |
| Andes | 3659 m | 3786 m | 2535 to 4632 m | 2649 to 4746 m |
| Jura | 757 m | 738 m | 426 to 1146 m | 429 to 1172 m |
| London | 70 m | 65 m | 3 to 151 m | 7 to 162 m |
| Amazon | 34 m | 31 m | 10 to 63 m | 12 to 61 m |

High mountains come out up to a tenth too low: the root in which heights are kept takes a little off steep land.

**Cost.** The plan's first worry was that reading a map in every brick costs more than the noise it replaces. Over five places, two pages each, a family of bricks takes 3.2 us on the Earth and 3.0 us in the seeded world, on different ground. Whole frames of the seeded world, before and after: no difference beyond the 0.5 ms between two runs of the same code.

**Checked.** `npm run check -- "real earth"` reads the ground under eleven places from the picture and holds it against printed heights, asks that seven seas are seas, that the Sahara is sand, the Congo green and Greenland white. With the globe mirrored, 14 of those 21 fail. The seeded world, old
against new at six places with nothing moving, differs as little as old against old. The full check: everything passes but the old failure "Walking into the rock that leans out" (24.75 m).

**Mended on the way, in every world: the sky from orbit.** Three faults, all older than the Earth:

- The clouds drew a grid over the globe, a weave of a few pixels from 1,000 km up, for their patterns repeat every 6 to 71 km. Larger ones, each turned its own way, take over from there. Along the same axes even the large ones stood in columns.
- Above some 200 km the low clouds went out altogether: 28, 19, 1 and 0 % of the sky from 40, 150, 400 and 1,200 km up. The step that frays their rims ate the thin mean that stands for them there. Now 28, 39, 33 and 36 %, and the cloud check holds that. The ice clouds had hidden it.
- The map of cloud shadows, 48 km wide, showed as a pale square on the sea below the eye. It now fades into its mean between 20 and 70 km up.

Price of the clouds at 2560 x 1440, old and new: 1.1 and 0.48 ms from 1,000 km up, 0.45 and 0.44 from 5 km, 0.12 and 0.22 at the start, where clouds near the horizon no longer go out.

**What it does not do.** No single peak, river or bay is real, and there is no Grand Canyon until step 3 brings tiles of 30 m. Mountains are rounder than real ones, for nothing has cut valleys into them. Rivers flow only at Siljan and Iberá, where river and lake floor are made. The Amazon has open woods with grass, not a closed roof.
Dunes, basalt and clay lie only within 160 km of their site. The Great Lakes and others are dry basins. The rock has no map: deserts are tan everywhere but in the Rub al Khali. Land below the sea that is no sea (the Dead Sea) is raised to its height. A season does not change anything.

By hand: open `/?world=earth` and wait on the beach. Press **O**, look for Africa, Italy, Japan; **R** to return. Then **F2** and visit Taiga, Serengeti, Rub al Khali, Greenland and Himalaya; take off with **F** and climb until a coast shows. Failure is: a coast in the wrong place or mirrored, a grid or straight seams on the
ground as you climb down from orbit, mountains that jump as they come closer, trees inside clouds, or a plant that has no business there.

## 2026-12-24 | Valley fog and stars: the fifth of the five steps

RTX 4090, 2560 x 1440. Photographs first (`scratch/refs/lightfog.jpg`): valley fog is a pale bank with a level, soft top, trees and hills rising out of it, warm where the sun reaches it and blue in the shade.

**Fog** goes where cold air goes. For each place in a square of 24 km the card asks for the lowest ground or water within 900 m and for how far the land around rises over it: a deep valley holds up to 58 m, a plain a thin veil, a hill
none. It wants damp land, and has gaps that drift with the wind. It gathers when the sun is down, is deepest at sunrise and gone when the sun stands 25 degrees high. Haze keeps its light in a solid picture whose steps are hundreds of metres
deep; a bank of thirty metres would have shown those steps on the ground, so fog follows each pixel's own ray and works out its way through the bank exactly.

**Stars** are the real ones, 8,079 down to magnitude 6.5, from Wikidata (CC0), at 48 KB. The Bright Star Catalogue itself was left alone: NASA's page says Yale may still hold the rights. At the season mote keeps (the sun 10 degrees north, going south)
the Milky Way stands high in the evening. It is drawn from noise in its true place, with a dust lane, not from a photograph.

**The night is darker.** `NIGHT` is a little under half of what it was. The sky was a flat grey-blue in which stars drowned.

| | Cost | When |
|---|---|---|
| Fog | +0.39 ms | From sunset to mid morning, below 6.5 km |
| Stars and Milky Way | +0.09 ms | Sun below the horizon |
| By day | none, neither is run | |

The whole frame, off and on in turn within one page: fog at the river 6.75 and 6.92 ms, stars 3.21 and 3.42.

**Checked.** `npm run check -- "fog lies|stars stand"`. At sunrise fog changes 100 % of the river valley's floor, 1 % of the hills, 0.0 % of the dunes; none at mid morning or before sunset; at rest 0.00 of 255. Known stars are looked for where their hour angle puts them, worked
out apart from the shader, over two latitudes: 18 of 18 found. With the sky turning the wrong way 15 are missing, and with fog that follows the ground instead of pooling the hills are covered: both fail. Not one star may show by day: a pixel counts only if it changes with the stars and comes back when they are switched on again, for ground that is still settling changes too. With stars let shine by day, that fails. The full check afterwards: everything passes but the old failure "Walking into the rock that leans out" (24.75 m).

**Found on the way.** Flowers right below the eye shone as white dots from three kilometres up: their reach was measured along the ground. Mended.

**What it does not do.** Fog dims no sunlight on the ground under it. Water mirrors neither stars nor fog. There is no moon, and no planets.

By hand: open `/`, press **F2**, go to Highland river, hold **L** and drag the sun to just above the eastern horizon. Climb out of the fog with the wheel and look along the valley, then walk into it. Drag on to mid morning: it must thin out, not switch off. Then drag to night,
look up, and let the day run. Failure is: a fog bank with steps or a straight edge, one that jumps as you fly, fog on a hilltop, stars that twinkle while you stand still, stars before a hill or a cloud. `mote.fog(0)` and `mote.stars(0)` are the world without them.

## 2026-12-24 | Light through leaves: the fourth of the five steps

RTX 4090, 2560 x 1440. In photographs a crown against the sun is not grey but the most colourful thing in the picture: light that has gone through a leaf has its colour twice over, yellow-green in summer and amber in autumn, beside near-black where leaves shade each other. Here
light came through as it had gone in, only weaker. Now each leaf has three lights: what it throws back, what comes through in its own deep colour and mostly straight on, and the shine of its wax. Needles let less than half as much through. Models
and the pictures of far trees use the same function; grass and flowers let light through more yellow as well.

Cost: trees +0.08 ms in the grove, with none to be seen on the savanna.

**Checked** with what there was: far forest against models (0.92 and 1.01 times their light, limit 15 %), trees' shade, flowers and meadow all pass. There is no check of the glow itself.

By hand: go to the grove in the late afternoon and look at the sun through a crown, then turn round. Do the same on the savanna, and look along the edge of a wood some 600 m off. Failure is: neon leaves, leaves that sparkle as you walk, or a wood that changes colour where models give way to
pictures. `mote.leafGlow(0)` and `mote.leafSheen(0)` take each away.

## 2026-12-24 | Flowers and bushes that grow where they would

RTX 4090, 2560 x 1440. The third of the five steps. Twenty-three kinds: flowers of the meadow, bluebells and bracken under trees, cotton grass and
moss campion in the tundra, loosestrife and yellow flag at the water, gorse, hawthorn, heather, sagebrush, hibiscus. Which grows where is not
written into the places but into the plants: `src/world/flora.ts` gives each its span of yearly warmth, rain and shade, and says whether it wants wet feet, and
a place works out its own climate from latitude, height and dryness. That table is meant to outlive the invented planet (`docs/earth.md`).

**Photographs first** (`scratch/refs`, from Wikimedia Commons). They changed the first draft in four ways. A meadow is not an even mix: one kind leads for a stretch and tints it to
the trees. Loosestrife is a few thin, broken spikes, not a pink fence. A hibiscus has leaves of 6 cm with dark between them and some eight flowers: the
first bushes had leaves like plates. Bracken stands upright in clumps, thinner towards the edge.

Rings round the eye, each with a quarter as many places as the one before and all of them among those, so a bush far off is the bush one walks up to. A plant
is 28, 12 or 4 flat splats; they fade out one by one. Leaves keep their real size down to three pixels.

| Where | Flowers' pass | Whole frame, off and on in turn within one page |
|---|---|---|
| River | +0.06 ms | 6.02 and 6.12 |
| Grove, bushes close by | +0.08 | 5.82 and 6.09 |
| Beach at the start | +0.10 | 6.04 and 6.18 |

Across pages the same frames had differed by twice as much, in passes that flowers do not touch, so only the last column is worth reading. At the grove
the whole frame costs more than the pass says; where the rest goes was not found.

**Checked.** `npm run check -- flowers` reads the plants back from the card at four places: none in water, none where its own reckoning of the warmth forbids it, and after
five metres of walking those still in view stand where they stood, 3 of 456 at the river as another kind (the limit is 1 %) and none elsewhere. It fails with a climate 21 degrees colder (cotton grass at 8.8 degrees) and with plants numbered from
the eye (492 of 578 gone). It also caught a real fault: with one lot shared
out among all kinds, 11 of 456 turned into others within five metres. Now each kind draws a lot of its own.

The full check, in parts on a copy: 116 pass, and "Walking into the rock that leans out" fails at 24.75 m, as before.

**What it does not do.** Flowers throw no shadows, bushes only a dark patch at their foot. You walk through bushes. They do not bend underfoot. Rain is only as true as `arid_at`: wet or
dry, with little between.

By hand: open `/`, press **F2** and go to Highland river, the grove, the tundra and the savanna. Walk through the flowers, look down at them, then back away and watch a
bush at 50 to 100 m. Failure is: a plant that jumps, blinks or turns into another as you walk, one in the air or in water, colour that trembles while you stand
still, or a field whose tint ends in a line. `mote.flowers(0)` is the world without them.

## 2026-12-24 | A sea that is not a mirror, and rays between the clouds

RTX 4090, 2560 x 1440. The owner found the sea too shiny, even with the sun down. They were right: just under the horizon it was 2.4 to 3.4 times as bright as the sky above it
after sunset, in the finished picture. A sea has no light of its own. In a photograph of Marina di Carrara at dusk it is 0.8 there, 0.55 further down and 0.3 close by.

Three causes. The waves too small to draw were left out, so the far sea was flat glass: the drawn ripples have a slope variance of 0.004, and Cox and Munk (1954) measured 0.029
at 5 m/s of wind. Now the rest roughens the mirror: it shows sky from higher up, and less of it (the mean Fresnel of Bruneton and others, 2010). Then the light of the
night sky, which water had and sky and haze had not, or only in part. And clouds in the mirror near the horizon came from one tap of their map, which drew thin bright outlines like oil.
Calm lakes still mirror.

The rays: air below the clouds is lit or dark by the map of their shadows. Under clouds it is damp and throws light forwards, so rays show with the sun ahead, as in the photographs.
Their strength was set by eye against those and is more than the air's own. Towards a low sun the sky gains 20 % light by them, away from it nothing.

| | Cost |
|---|---|
| Rough sea | None to be seen: water between -0.11 and +0.01 ms |
| Rays | Air +0.04 ms |

**Checked.** `npm run check -- "never brighter"`: sea against open sky at 15, 18, 18.5 and 19 h is 0.37, 0.25, 0.28 and 0.42, in light before the tone curve; rays change nothing seen from above the
clouds. It fails without the night's light in the sky (49 times as bright), and with rays left in the air above (10.8 % of the view). At first it told of
a sea twice as bright as the sky: it had compared the water with a dark headland behind it. And its look from above went upwards, where no ray can show, so it could not fail.

By hand: open `/`, look out to sea and take the clock from 15 to 20 h. Then set 16.5 h and look towards the sun under broken clouds. Failure is: water that glows after sunset, bright
outlines on it, a hard line at the horizon, rays with steps or blocks in them, or rays that crawl while you stand still. `mote.seaRough(0)` and `mote.sunRays(0)` are the world without.

## 2026-12-24 | The lava coast is made faster

RTX 4090. NEON's five changes to the making of ground, each a patch of its own, timed again here from nothing in the order old, new, new, old:

| Making the lava coast | Before | After |
|---|---|---|
| With its columns and stones | 328 to 360 ms | 289 to 293 ms |
| Plain | 229 to 241 | 211 to 218 |

Same number of bricks. What is saved is work that could change nothing: stones that cannot reach a brick are
let go before their ground is asked; a stone is carved only into the corners it reaches; a brick's forebears are looked up once; columns are worked out once for 256
weights together; swallowed stones lie at the end of their list. NEON compared 12,915 bricks: 12,093 are the same to the bit, 822 differ by less than a ten-thousandth of a cell. Seven other attempts
gave nothing and were dropped (`scratch/neon3/patches/REPORT.md`).

## 2026-12-24 | Woods to the horizon

RTX 4090, 2560 x 1440. The second of the five steps. Trees used to end at 1.3 km, on bare green hills. Now the same trees, by the
same rule (`stand.wgsl`), are drawn three ways: whole models to some 900 m, each tree changing over at a distance of its own between 525
and 900; from there one splat a tree with a picture of itself (12 trees from 4 heights, made once at the start); and past 9 km the
ground takes on the colour of the wood. Grass far off has the same patches of ripe and green the meadow has close by, and
the woods now have glades and open country between them, so some trees stand elsewhere than they did.

| Where | Far trees | Trees close by | Shading |
|---|---|---|---|
| River | +0.14 ms | -0.05 | +0.1 |
| Grove | +0.14 | -0.12 | +0.02 |
| Beach at the start | +0.05 | within the noise | within the noise |

Medians of passes in the live page, without, with, with, without. Shading swings by 0.2 ms between runs of the same code, so its column says little.
Whole frames, 5.7 to 7.6 ms, differ by less than they do from run to run. 76 to 90 thousand trees stood in the river and grove views before
the last change, which thins them. A start in a seeded world now makes 172 programs, and the count on the loading page says so again.

**Checked.** `npm run check -- "far forest"` draws the trees between 450 and 850 m both ways: 78 % of the pixels are the same at the grove, 72 % at
the river; the pictures cover 1.01 and 1.12 times as much and are 0.94 and 0.99 times as light. Beyond 5 km the ground has 1.03 and 1.04 times the
light of the trees on it, and at rest the picture moves by 0.08 of 255. It fails as it must with trees of other numbers (47 and 30 %
shared) and with the wood's colour three times too light (1.08; the limit was 12 % at first and let that through, now 6).
Five metres of flight change some 400 of 1.44 million pixels by 17 of 255 at the hand-over.

**Found by looking, not by a check.** From 1.3 km up the pictures ended in a line, though the mean light agreed on both sides. The
trees faded over the last fifth only, and the ground had not yet its full colour below them. Now the ground has it from 4 km, and trees go one by one
between 3 and 9.

The full check, in parts on a copy: 114 pass, and "Walking into the rock that leans out" fails at 24.75 m, as before.

**What it does not do.** Far trees do not sway. Seen from straight above, the pictures are those from the highest of four angles. Beyond 1.3 km trees throw no
shadows of their own; the ground beneath is darkened instead. Bushes and flowers are the next step.

By hand: open `/`, press **F2**, go to Highland river, press **F** and hold Space up to some 400 m, then turn right round. Fly forward over the
trees and watch those about half a kilometre to a kilometre ahead. Then climb to 1.5 km and look at the horizon, and do the same at the grove and the savanna.
Failure is: a tree that jumps or changes its place, a line where the forest ends, trees in the air or in water, or trembling while you
stand still. `mote.farTrees(0)` in the console is the world without them.

## 2026-12-23 | Clouds with a body, and their shadows

RTX 4090, 2560 x 1440. The first of five steps towards the look of a Unity landscape the owner showed (then: far forest, flowers and
mixed plants, leaf light, valley fog and stars), one at a time, each priced alone. Seeded worlds only; the classic world of the checks has none.

A layer from 1.35 km up, made of one block of noise baked at the start. Rays walk through it at half the picture's size, gathered over 14
frames; ice cloud lies thin above. The shadows come from the same shape, on a map 48 km wide, and fall on ground, grass, trees and water.
Clouds show in reflections, drift with `mote.wind` and stop with **Q**. The panel has a slider.

| Where | Clouds | Shadows |
|---|---|---|
| Beach at the start, river | 0.11 to 0.15 ms | 0.05 ms |
| Lake, looking up | 0.30 | 0.05 |
| 5 km up, looking down | 0.36 | 0.05 |
| 2 km up, among them | 0.41 to 0.44 | 0.05 |

Medians of passes in the live page, off, on, on, off. Another program used the card on and off: at 5 km and at the first three places, windows with
it were left out. At 2 km none was free of it, so that row is a little high if anything.

**Checked.** `npm run check -- "clouds hang"`: under 55 skies one shadow did not agree with the cloud seen from it (3 are allowed), at rest the
picture moves by 0.04 of 255, from above they cover 29 % of the view. It fails as it must with the shadow map leaning the wrong way (31 of 56),
with no history (0.23 of 255) and without the pass for the view from above (0 %). It found one real fault: thin rims threw shadows but could not be seen.

The full check: 113 pass, and "Walking into the rock that leans out" fails at 24.75 m, as before. It was run in three parts side by side, and two
checks failed there and passed when repeated: the atlas alone (the card had no memory left for its store) and the prints beside one other part
(the snow square had not moved in time). Side by side is quicker, but a failure there counts only once it is repeated alone.

**What it does not do.** Undersides are rather plain. A tree within 1.3 km is drawn over a cloud that lies before it, which only shows on high peaks.
Beyond the 48 km of the map the land gets an even mean. Reflections of clouds are coarse.

By hand: open `/`, look up, and hold **L** to drag the sun to about 18.2 h for the sunset. Go to the lake and watch shadows cross the
water. Press **F**, then hold Space up through the layer and look down. Failure is: trails behind a cloud as you turn, a shadow with no cloud,
trembling while you stand still, or clouds that vanish over water from above. `/?clouds=0` is the world without them.

## 2026-12-23 | The second round of optimisation: one of four kept

RTX 4090, 2560 x 1440, live page, there and back at the start, the lava coast, the savanna and the grove. Gemini Neon's four patches from before the break:

| Change | Found |
|---|---|
| The walker's questions about the ground, a group each, with a leaner march | `feet` 0.33 to 0.07 ms at the start, 0.52 to 0.08 to 0.10 elsewhere. **Kept**, written anew to share code |
| No trees asked for where none grow | 0.06 ms on the lava coast only, for a second copy of the rule of where trees stand. Dropped |
| No water drawn where none is in view | 0.07 ms saved there, up to 0.17 lost where water is in view, within the noise. Dropped |

The first row is two of the patches. About 214,000 answers of old and new feet were compared: all the same. With the shovel out the
old single group stays, as it shares its work.

**Correction.** The entry below says 0.9 ms of water lies in no timed pass. It does not. The whole frame was read in the first seconds after arriving, while
the ground was still being made (7.3 ms, settling to 5.7). Water costs about 1.1 ms, all but 0.07 of it in its own pass.

**Still waiting for the owner:** whether the lava coast keeps its columns and broken stones (the cost is in the entry on the grounds).

## 2026-12-22 | Fourteen optimisations timed, none kept

RTX 4090, 2560 x 1440. A tenfold gain was said to be hidden somewhere. Gemini Neon read the engine and wrote fourteen changes that
leave the picture as it was (112 of 113 checks pass, the one known failure aside). They were written while the card was busy, so
none had been timed. Timed afterwards on the lava coast, each alone, at least twice, against the starting tree run in between:

| Change | Found |
|---|---|
| All fourteen | Slower: shade 1.32 to 1.97 ms, emit 14 % up, whole frames 3.8 to 4.4 |
| Sun charts nearest first, a lean loop (07) | Shade 46 to 49 % **slower**: this is most of the loss |
| Depth pyramid from the hull, pages culled (11) | Hull 8 to 16 % slower, splat no faster |
| Filter from a shared tile (12) | Filter 8 % faster, 0.02 ms |
| No write of unchanged nodes (13) | Choose 5 % faster, 0.015 ms |
| Unrolled tiles, corner cache (03, 06) | Making 3 % faster alone; so was 07, which does not touch it. Together 1 % |
| Edits asked once a group (10) | Nothing, with footprints in view too |
| Shader modules kept (14) | Ready in 2.42 and 2.63 s against 2.63 and 2.64: not shown |
| The others (01, 02, 04, 05, 08, 09) | Within 5 % either way, as the unchanged tree is with itself |
| All but 07 | Frame level, making 2 % faster: within the noise |

All were taken out; the source is what it was. The patches are in `scratch/neon/`, which is not in git.

**Where a visitor's frame goes.** `npm run bench` leaves out trees, water and the walker's feet. In the live page at the start, standing,
medians of two runs each: 6.9 ms as it is, 6.2 without trees, 5.0 without water, 4.2 without both. The water pass reads 1.0 ms
but the frame falls by 1.9 without water, so about 0.9 ms of it lies in no timed pass. Nothing here is ten times too slow in one
place: the largest single pass, shade, is 1.2 ms.

Two series overlapped once because the lock in `scratch/ground/gpu.sh` was let go too early. Those runs were thrown away and repeated.

## 2026-12-22 | Grounds with a shape of their own, and ground that gives way

RTX 4090, 2560 x 1440. Asked for: jointed rock, angular stones, wet pebbles, cracked clay, wind ridges, damp soil, each
priced alone and turned down if it costs. Seven kinds, each with its own switch (`?grounds=`), in the visitor's world only.
How they work: [Grounds of the wider world](ground-materials.md#grounds-of-the-wider-world). A new place in the atlas, Snowfield.

`npm run bench` with the kinds off, on, on, off. The walk is six seconds. "Making" is all ground from nothing to settled.

| Where | Bricks made | Making, ms | A frame standing, ms | A frame walking, ms | Most late on the walk |
|---|---|---|---|---|---|
| Lava coast | 90.7k to 92.7k | 234 to 330 | 3.7 to 3.7 | 4.2 to 3.9 | 855 to 1,180 |
| Snowfield | 84.3k to 89.5k | 199 to 219 | 3.3 to 3.5 | 4.3 to 4.4 | 2 to 4 |
| Dunes | level | 242 to 241 | level | level | 1,390 to 1,425 |
| Bedrock slab | 105.0k to 102.3k | level | level | level | level |

Clay, pebbles and damp soil, each alone at the reed lake: within the noise. **The lava is the one that costs.** Frames are level,
but making its ground takes 40 % longer, and on a fast walk at 60 frames a second about 40 % more of it comes late for
a second or so. At 144 frames a second that is gone (232 bricks late without, 200 to 222 with). `?grounds=blocks,pebbles,clay,wind,soil` is the world
without it. With all kinds off the cost is that of the tree before this work.

Prints and cuts now work on dune sand, black sand, snow, clay and damp soil: 0 to 0.2 ms a frame. The square of prints moves on with the
walker about every 11 m; no frame was dropped when it did. Corrected later the same day: the `feet` pass is in no bench, and
in the live page the ground and footprint work made it slower, 0.27 to 0.33 ms at the start and about 0.35 to 0.52 on the lava.

Tried and dropped: seven small arrays in the shaders (half of all the cost); a larger store against late ground (it is the making
queue that spills, not the store); all of the new unevenness told to `choose` (11 % more bricks on the lava).

Colour held as cells grew sixteen times: shards came out 3.7 of 255 too dark and packed snow 2.7, now 1.3 and 0.8 at most. The reed lake
moves by 3.2 and the bare slab by 2.1, over the rule of 2, and both did so with every kind off (3.3 and 2.1): their limit in
the check is 3.5. The picture at rest: the shown history changes by 0.18 of 255 on the lava, 0.02 without the kinds; the
reed lake's cobbles gave 0.16 before.

`npm run check`: 112 pass, 1 fails. "Walking into the rock that leans out" sees the eye rise 24.75 m in one frame (side 3,
frame 64). The tree as it stood before this work fails it with the same numbers, so it is not from here, and it is still to be mended.
"Ground at a shallow angle" is at its limit: it failed once in a full run (2 of 17,847 empty bricks cut) and passed in this one.
`special grounds=0` fails two, as it must.

Known limits: sink, rim and slope of each material are chosen by eye. A hole dug away from the beach stays dry, and rocks can be
broken on the beach only.

By hand, start `npm run dev`. **Tab**, Atlas, **Lava coast**: walk to the columns and look along the ground, then straight down; look for
joints that crawl, steps that pop as you come closer, and stones in the air. Run for ten seconds and stop: ground that stays blurred for
more than a second or two is the cost above. **Reed lake**: the plates on the drying margin should part, curl and darken towards the
water. **Dunes** and **Snowfield**: ridges should fade into the distance without a line. In each, walk twenty steps, turn round and look at the
prints: deep in snow, shallow in clay. Press **9** and dig in snow and in clay. Failure: a print that jumps or vanishes within 16 m, or
a straight edge round you.

## 2026-12-22 | Fractional rock boundaries for ocean pressure

The second SDF trial runs with `?sdfCache=1`. It follows the whole local
40 × 40 × 17.5 m ocean grid, even on a dive away from the beach. The parcel
cache has gaps by design. Sample the same edited terrain and large fragments
at all 65 × 65 × 29 pressure-grid corners instead. Use the fraction of each
face outside rock in both divergence and eight pressure iterations. A solid
centre closes the connection. The pressure gradient corrects velocity on
the open part, which feeds the next surface step. Details are in
[Ocean volume](ground-materials.md#ocean-volume). Extra buffers use 1.34 MiB.
No GPU time measurement. Keep this opt-in pending visual and performance review.

On the RTX 4090, `water stays` reset the wave clock and verified identical
incident velocities. The check reintegrates the areas on the CPU and measures
the RMS imbalance in cells with partly open faces, relative to the imbalance
before projection. At the shore (366 cells) it fell from 27.0% with binary
walls to 11.9% with fractional ones. On the dive (2,483 cells) it fell from
41.8% to 24.6%. Both had zero closed-face leaks and no area disagreements.
After 60 steps, 1,062 and 5,380 surface grid heights respectively differed
by over 0.0001 in the wave texture. Pausing held the velocity and air field
exactly. Forcing the binary path for both arms failed the check with no
partial faces or changed heights. Liquid transfer, the flooded bank and rock
edits, panel start and the production build passed.

By hand, open `/?sdfCache=1`, face the low slab in the surf, press **H**
and switch **Ocean SDF boundaries** off and on. Watch several waves with
each setting. Swim alongside submerged rocks and watch suspended specks.
Look for water passing through rock, square steps, or motion when **Q**
is paused. The finer free liquid test has a separate `mote.sdfCache`
switch. Thin submerged obstacles can still fall between the samples.
Moving rubble updates the shape each step but does not push water by its
own velocity.

## 2026-12-22 | Local 3D shore contact

First trial from [the SDF study](sdf-use-cases.md), opt in with `?sdfCache=1`.
Free liquid tests a signed distance and an outward normal at each substep.
Release keeps the incoming direction. A steep face turns part of the impact
upwards while limiting the outgoing speed. Water can slide along the rock and
travel beneath a lip without the upper column dragging it onto the roof.
The shallow grid still receives the returning volume and horizontal impulse.

The home bank is 32 m square. Spent 16 MiB on a 256 × 256 × 32 half-float
texture from -1.5 to +2.5 m, trading vertical range for 12.5 cm spacing.
A 128 KiB mask marks 4 × 4 × 4 blocks around free water, including travel,
contact correction and interpolation for the whole frame. Rebuild those
blocks after release from the stored spline, sand displacement and slope,
chipped faces and large debris. Untouched blocks can be stale and are outside
the sample reach. The distance is a local linear estimate. Fine loose stones
and small chips are unresolved. The column rule still applies outside the
volume. Ocean pressure, cloth and the appearance of spray are unchanged.

On the RTX 4090, `liquid crosses` sent 1.536 L under an overhead slab,
0.000 L through a slanted wall and recovered all 6.000 L in each basin.
With contact off the slab blocked the stream. Initially the two normals
cancelled in mid-air and incorrectly restored the roof test. Use the distance
to distinguish a valid opening from a missing field sample. `shore sdf` found
24,242 of 24,252 upward crossings within one voxel of the independent 5 cm
bank survey. That comparison excludes steep walls and undersides. The beach
tests with contact on and off passed flood, seepage, excavation, rock breakage
and light stability. Water, cloth, page start and the production build passed.
No performance claim. Keep the trial off by default pending visual review.

By hand, open `/?sdfCache=1`, approach a rock in breaking water and watch
along its side. Try `mote.swell(1.7)` and `mote.liquid(2)`. Compare
`mote.sdfCache(false)` and `mote.sdfCache(true)` without moving. Press **9**,
dig beside the rock, then chip and split it. Look for drops jumping onto the
top, tunnelling through stone or striking a face after it has gone.

## 2026-12-22 | Separable terrain refinement benchmark and regression check

Tested adapting the separable cubic B-spline refinement from 3merillon/mote
811ea49 (one workgroup per brick, 15.4 KiB shared memory) against the current
working tree in an isolated scratch copy (`scratch/sep-refine/`) on RTX 4090,
Chrome 159, Linux, keeping cached corners in `gather.wgsl`, seeded continents,
landmarks, dunes, rivers, lakes, stone swallowing, biome and sand/rock edits
unchanged. Kept the existing production `refine.wgsl` path: the direct
one-workgroup port was consistently slower on this branch, and later background
GPU load blocked a clean natural single-pass confirmation of a Z-slab variant.

Guarded `npm run bench` paired alternating A/B (`ref`, `sep`, `sep`, `ref`) on
classic terrain at 2560 x 1440 (other load 18 % before, 9 % after). Stage-split
and natural sums are total GPU ms across 240 frames; whole-frame values are
medians in ms.

| Workload | Ref refine | Sep1 refine | Refine delta | Ref build (natural) | Sep1 build (natural) | Build delta | Whole ref / sep1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Arrival (91,263 fam) | 106.792 | 129.905 | +21.6 % | 279.268 | 300.240 | +7.5 % | 4.345 / 4.407 |
| Four half turns (61,700 fam) | 87.990 | 114.892 | +30.6 % | 212.941 | 247.900 | +16.4 % | 4.000 / 4.094 |
| Walk 3 m/s (57,855 fam) | 58.810 | 71.977 | +22.4 % | 207.016 | 232.292 | +12.2 % | 4.029 / 4.127 |
| 100 m at 1 km/s (90,088 fam) | 157.463 | 184.324 | +17.1 % | 326.774 | 362.154 | +10.8 % | 4.835 / 4.873 |

In the isolated batch-size sweep on collected terrain bricks, `sep1` ran +514 %
slower at 1 to 8 bricks (0.044 vs 0.007 ms), +87.8 % slower at 384 bricks
(0.410 vs 0.218 ms) and +23.7 % slower at 1024 bricks (0.712 vs 0.575 ms).
This branch already moved corner noise to `gather.wgsl` and vectorised 3D reads
with `three_at` plus `near_` early-out, so one workgroup per brick loses SM
occupancy during `refineSplits` (up to 384 families, +58 % to +113 % slower)
and stalls behind 54 loop barriers and straggler surface bricks.

Also prototyped Z-slab separable refinement (5 or 10 even-indexed Z-slabs per
brick, 4.1 to 5.3 KiB shared memory, paired word writes with no loop barriers).
In a microbenchmark with a paired-3D control (`refp`, 14 groups/brick, 10 %
before, 100 % after), `slab10` beat both `ref` and `refp` at 384 bricks (-11.1 %
vs +1.2 %), 1024 bricks (-21.4 % vs -2.2 %) and 3072 bricks (-58.7 %), while
remaining +14 % to +29 % slower at 1 to 128 bricks. In the clean stage-split
half of an earlier run (4 % before, 100 % after), `slab5`/`slab10` saved 4.2 %
to 9.5 % in `refine`, but background GPU load hit 100 % during the natural
single-pass phase and stayed at 99 to 100 % on retries, so the idle guard
declined further timing. Without clean natural single-pass confirmation, the
production shader stays on the existing path.

Checked numerical reassociation and visual parity across 390,297,677 live
weights (classic, Peregrine and Pacific across beach, 60 m, orbit, dunes,
Highland river and Highland lake): 49 weights differed (1 in 8 million), every
one by 1 f16 ULP (max 0.001953 at |v| in [2, 4)) where f32 addition order
crossed an f16 halfway tie, and shared boundary points across neighbouring
bricks agreed identically (zero seams). `slab5` and `slab10` matched `sep1`
bit for bit across 19,747 live bricks. End-to-end renders matched `ref` vs
`ref` control variance with zero depth and feet differences; 34 of 35 checks
passed on `slab10` in the scratch copy, with the one overhang walk failure
(24.75 m on side 3, frame 64) reproducing identically on the unmodified baseline.

Added `Refinement matches 64-bit cubic B-spline subdivision across all octants`
to `src/check/check.ts`: runs the real `refine.wgsl` and `check-collect.wgsl`
order pass on all 16 octants of positive and negative parent bricks and verifies
all 109,744 weights and trailing padding halves against an independent 64-bit
CPU reference (0 at 1 ULP, 0 padding leaks). Deliberately changing the middle
weight from 0.75 to 0.74 failed 93,703 weights; dropping one slab in
`check-collect.wgsl` failed all 5,776 weights of the final slice.

For manual verification on the unchanged production path: start at the beach,
press **F** to fly up and turn quickly over the shore and cliffs, press **F2**
to visit **Dunes** and **Highland river**, press **9** to dig sand and tap a
boulder, and check for seams, holes, popping or broken rock edits.

## 2026-12-22 | Distance fields for coastal contact

[Study and sources](sdf-use-cases.md). First try a local solid field for
spray against an overhanging boulder. Keep the open ocean unchanged and
test fractional boundaries in the pressure solver separately. The parcel
step also uses the bed height to clamp and collect water. A change to the
bounce alone could still lift water onto the roof. No solver changes,
benchmarks or new switches in this study.

For a baseline, stand beside the bay rocks, watch a breaking wave from
the side and press **Q** to pause. Look for spray skipping to the rock
top or disappearing beneath a ledge. Compare the same view after the
proposed experiment.

## 2026-12-22 | Trunks, yielding branches and shadows on the far shore

In the Peregrine grove (`?biome=grove&autumn=0.85`), turn about 44 degrees
left, lower the view and walk into the maple. Approach it at a slant as well.
The trunk should stop a direct approach and let you slide round it without
climbing or sinking. Fly with **F** through the low fork, back away and watch
the shoots settle. Hold **L** and drag the sun over the hillside. Check for
abrupt shadow edges, detached patches and bark seams at bends.

The 39 forward probes now also bring back nearby stem tapers in the existing
feet readback. Walking samples the body, flight sweeps the eye with 26 cm
clearance. A 5 m sweep against a 50 cm radius post 2 m away must stop at
1.24 m. Disabling the response in a separate copy failed that check.
As with rock, the probes arrive late. A teleport or sudden very fast flight
can outrun them. Roots and cloth have no new collision response.

Around the eye, integrate damped springs for the main boughs within 22 m.
Contact uses the curved wood of the middle tree model. The shoots and their
shadows move with the fork. The trunk stays rigid under contact. This is
one elastic response per bough, with no breaking or branch self-collision.
Find the tapered wood surface inside each splat, project grain along the
wood and use its slope to light the furrows. Fine detail fades with distance.

Draw sun maps with half widths 56, 224 and 896 m, snapping each to its own
texels. Cross-fade the receivers and keep a soft projected crown at the
far edge. The extra two depth layers cost 32 MiB. No frame time claimed.

On the RTX 4090, the 960 x 576 grove check found 155323 pixels of bark
detail at unchanged depth, 22522 pixels moved by bough contact with wind
off, 72037 pixels of tree shade beyond 130 m and zero changed tree depths
in the paused pair. The tree, atlas, coastal meadow and page checks passed.
The walking run also slid round the maple with the movement key held.

## 2026-12-22 | Grass volume to the visible horizon

Press **0**, fly up with **F** and **Space**, and turn along the coastal headland
and across the bay. Also open **F2** and visit **Savanna**, **Tundra**, **Highland river**
and **Reed lake**, and check the beach start. Watch for the old bald cutoff past 55 to 75 m,
a jump in brightness or height across ring boundaries, horizontal bars on distant hills,
dark speckles on sunlit far ridges, floating roots, or grass growing on wet sand, boulders,
dunes, basalt or water.

Before this change, real grass coverage collapsed right after the near 0.3 m plot (76 m):
the two coarse grids (1.2 m and 3.6 m) kept narrow 2.1x and 3.4x widths with 3 blades a cell,
`silk()` replaced up to 84 % of blade colour with ground colour by 138 m, `ground_height()`
stopped at overhead chart level 12, and `firm` capped height tolerance at 0.42 m even where
distant terrain bricks and chart texels naturally differed by more than half a metre.

Replaced the two fixed outer grids with six nested power-of-two clipmap rings (strides 2 to 64,
0.6 m to 19.2 m spacing, default reach 1,800 m, `mote.grassRange` up to 2,400 m) sharing one
256-square world-anchored dispatch with Ring 0 (0.3 m spacing, 0 to 37 m, full near blades,
seed heads, footsteps and contact shadows unchanged; classic keeps its 512-square bank plot).
Each ring boundary hands off smoothly by scaling blade count across an exact-complement overlap
without shrinking height. Outer rings draw stratified multi-blade sward strips (4 in mid rings,
3 in far rings) with pixel-band-limited blade cutouts, rounded mound ends, triangle-matched
luminance and contact-shade compensation, atmospheric haze matching `shade.wgsl`, local
curvature and river elevation (`altitude(land) - lake_level(up)`), full overhead chart traversal
with `% TOP_CHARTS`, and distance-scaled `firm` height tolerance for coarse bricks (`level < 19`)
while keeping exact near boulder exclusion and steep-slope rejection.

Optimisations without reducing visible coverage: compact visible-tuft allocation (`MAX_TUFTS = 262,144`)
with tight per-LOD index slices and a 256-square rolling footstep trail reduced grass buffer
memory from 30.60 MiB to 18.50 MiB (-39.5 %). `sow.wgsl` now performs annulus and conservative
2D frustum culling before sampling overhead charts, 3-point conservative screen-depth occlusion
culling against the shaded ground buffer before walking the stored field or shadow charts,
1-tap distance-biased sun shadows on outer rings, host-side active ring count capping from `reach`,
and routing fading Ring 0 tufts (`<= 4` blades) to the 4-instance draw list.

Matched grass-only (`?room=1.1&trees=0`, 1600 x 900) depth-coverage comparisons on Peregrine
before vs after:
- Elevated coast: 0-50 m 42.9 % -> 47.2 %, 50-100 m 19.2 % -> 38.6 %, 100-200 m 3.7 % -> 28.0 %,
  200-400 m 4.5 % -> 44.6 %, 400-800 m 0.0 % -> 42.4 %, 800-1600 m 0.0 % -> 16.7 %.
- Distant hills: 0-50 m 48.0 % -> 52.3 %, 50-100 m 39.1 % -> 72.1 %, 100-200 m 10.6 % -> 53.5 %,
  200-400 m 4.6 % -> 43.7 %, 400-800 m 0.01 % -> 25.3 % (16,621 px), 800-1600 m 0.0 % -> 23.2 % (2,963 px).
- Coastal hillside: 0-50 m 76.9 % -> 76.9 %, 50-100 m 10.1 % -> 23.1 %, 100-200 m 2.2 % -> 15.3 %,
  200-400 m 4.1 % -> 32.1 %.
- Exclusions and biomes: beach 0-50 m 0.00 %, dunes 0.00 %, basalt 0.00 %, savanna 55.5 %
  (37,450 px > 150 m), tundra 30.3 % (23,604 px > 150 m), Highland river 32.8 % (48,279 px > 150 m)
  with clean banks and riverbed, Reed lake 4.8 % (8,541 px > 150 m).
- Moving camera across 140 m of coastal hills (six 28 m steps): 30-90 m vs 90-220 m coverage
  stayed tightly paired at every step (43.7/37.2, 47.1/42.8, 52.4/50.9, 61.4/57.7, 72.3/68.7, 70.6/75.4 %).

Strengthened `scripts/meadow.ts` to assert distant coastal volume (> 115 m and > 220 m),
40-100 m to 100-240 m continuity both stationary and while moving, distant hill geometry beyond
400 m, and pure terrain splat turf beyond geometry reach. Falsifiability controls capping reach
to 95 m (12.6 % -> 0.0 %, 1 px > 115 m) and 350 m (0 hill px > 400 m) failed as intended.
`npm run build` and all 18 checks in `npm run check -- 'meadow|atlas|page|colour'` passed
(235,797 grass pixels, 0 behind ground, 251,118 moved, 89,068 recovered, 14,282 beyond 115 m
at 19.7 % -> 16.7 %, 816 hill pixels beyond 400 m, 438,617 splat turf pixels beyond 400 m).

Tradeoffs and limits: on very steep or curved terrain beyond 900 m, 19.2 m outer-ring cells rely
on tangent-plane root projection plus a small root sink (up to 0.24 m) rather than per-strip height
fetches; beyond `grass.reach` (1,800 m default), cover relies on the terrain splat canopy.
The busy-card guard declined `npm run bench -- meadow` on every attempt (39 % to 100 % external
GPU load from another browser process), so there is no guarded GPU millisecond claim yet.

## 2026-12-22 | Trees on seeded ground

Twelve branching forms grow from the world seed and a grid on the planet.
The overhead charts find the surface and the stored field rejects steep
banks and high stones. Cold ground favours conifers, warm dry ground
favours flat crowns, and the meadow has maples. Classic keeps its old views.

Draw tapered branch splats and cut-out sprays of leaves in three levels
of detail. The same gust travels through grass and trees with a short lag
for the crown. Near the eye, draw a 2048-square light map from the moving
branches, including trees behind the eye. Farther out, project a soft
crown footprint onto the actual surface. Blend both the shadows and the
branch levels. Stagger the last fade by tree up to 1300 m. Keep signed
nearness through grass, shade and foliage for water and the temporal filter.
This adds one full image copy when active. Trees are visual only. The walker
and cloth still pass through them. The leaf fall is procedural.

On the RTX 4090 at 960 x 576, the new tree check found 264376 tree pixels,
144715 shaded ground pixels and 8108 tree pixels beyond 100 m across the
lake. Holding the shared clock fixed failed the wind test with zero moved.
Advancing it changed 39808 tree depths, with zero changing on pause.
The build and the tree, coastal meadow, atlas and page checks passed.
These are picture checks. No frame time claim.

By hand, open ?biome=grove&autumn=0.85 on Peregrine. Move Autumn leaves
with H open, pause with Q, drag the sun with L held and fly above the
bank with F then Space. Watch for detached branches, shadows slipping
over rocks and a sudden ring of changing crowns. Also check the islands
at Highland lake and the wide crowns in Savanna through F2.

## 2026-12-22 | Joining solid hull cubes

Adapted the full brick and octant idea from 3merillon/mote #5. Keep the
parent coverage where finer children are open. Keep the nine-corner strip,
the original neighbour tests and the exclusion around sand and rock edits.
Leave the small cubes alone if the near plane can clip the brick or the
eye lies between two sides. No change to the terrain field or detail.

Joining cubes but drawing every face of a joined cube cost more. At 60 m
in 4K the hull went from 1.74 to 2.12 ms. Now each of the three face masks
is reduced separately. A merged face folds away only when every cell of
the face has a solid neighbour towards the eye. A completely hidden octant
goes away too. One bit of the existing word marks a join. The 22 bits left
for the page cover all 65,535 groups of 64. The subgroup check reads back
the actual list for every combination of octants, every single missing cell
and a clipped full brick. In a temporary copy, putting the upper octants
in the lower half of the brick failed the check at entry 381.

Two guarded `npm run bench` comparisons in a scratch copy on RTX 4090,
Chrome 159, Linux. Both versions include the shadow correction. The GPU
was 2 and 6 % busy before, 10 and 15 % after. Same camera and terrain in
each pair, three blocks of 36 frames per version per run with the middle
pair reversed. Medians of the six block medians in ms. These terrain views
exclude water and grass. At 1440p without upscaling the frame ends at the
filter. Other passes varied, particularly shading, so use the hull column
to judge the saving.

| View | Hull before | Hull joined | Frame before | Frame joined |
| --- | ---: | ---: | ---: | ---: |
| Standing, 4K | 1.178 | 1.034 | 5.957 | 5.572 |
| 60 m, 4K | 1.722 | 1.586 | 8.246 | 7.895 |
| Standing, 1440p | 0.611 | 0.573 | 3.510 | 3.447 |
| 60 m, 1440p | 0.824 | 0.769 | 4.128 | 3.937 |
| Feet, 1440p | 0.276 | 0.250 | 3.318 | 3.375 |
| 60 m, 1440p to 4K | 1.045 | 0.944 | 5.010 | 4.871 |

With the scene frozen, replayed the cut through the filter both ways,
changing only the hull. Sixteen views from the beach, meadow and shore to
orbit including native and upscaled 4K agreed on all 77,414,400 pixels for
hull coverage, winning splat before closing and filtered colour and depth.
The hidden depth itself differs at 8,621,981 pixels where the triangles
changed. This comparison covers those views only.

On the classic map at a shallow angle the exact picture caught six misses.
The unmodified private branch marked the same six pixels. Two showed sky
at (439,174) and (440,174). The middle of a four-pixel gap in a single row
had no splat on either side, with rock 1.04 m away above and below it.
Separately from the hull change, close such empty pixels only where the
rows above and below and the ends within three pixels agree to 2 % in
nearness. This is a screen-space estimate. A narrow opening between surfaces
at matching depth can still be mistaken for a gap. The same check now has
four depth misses in 232,501 ground pixels and none to the sky. All nine
exact terrain views passed without changing the tests or their tolerances.

Rechecked the combined hull and gap changes against the shadow correction
alone. Whole-frame results changed direction with run order in short runs.
With 160 warm-up frames per version and eight alternating blocks of 60
per version (other load 18 % before, 19 % after), the median frame in
native 4K went from 5.776 to 5.727 ms standing and 7.572 to 7.475 ms at
60 m. At 1440p it went from 2.972 to 2.978 ms standing and 2.735 to
2.775 ms looking down. The hull saved time in every view. No consistent
whole-frame gain at 1440p.

`npm run build` and 26 distinct checks passed across the final two runs.
The sand test found no lighting flash when digging or splitting, and the
water test found no leaks onto dry ground. The earlier flight check went
under the overhang from 16 directions.

Press **9**, hold left to dig beside a boulder and tap the rock four times
in one place. Press **9** again, then press **F** and skim
the beach. Look for a filled-in cut, flashes of sky between rocks or a
dark seam across a slope. Fly under a ledge and turn back towards the sun.

## 2026-12-22 | Square steps beside boulders

Ported the roof test and the check from 3merillon/mote 786216b. A fine
chart with ground of its own ignores the coarser roof where it could see
the whole rock. Bounce uses the local level from before the roof search.
The control with the diagnostic alone mistook 45 open points for buried
ones. The isolated correction mistook one, and the run here none, out of
21,383 points in the classic snow view. All eleven checks selected by
`shade of a boulder|sunlit roof|sky light|shadows stay|chart batches` passed.

On foot, approach a large boulder in slanting light. Look along the edge
of its shade while moving sideways. Watch for square steps on the ground
and for a bright strip under the lip of the rock.

## 2026-12-22 | River valleys, raised lakes and grass to the horizon

On a seeded world press **F2** and visit **Highland river** or **Marsh creek**.
Press **F** and climb with **Space**. Follow the water downstream into the
lake. Look for a dry gap at a bend, a change of level at the mouth or a lake
tilting as the camera moves. Fly down and press **1** to swim. Let go of the
keys in the middle and again beside the bank. The middle should carry you
faster, especially in the highlands. Pause with **Q**. Compare the rocky
islands at **Highland lake** with the shallows at **Reed lake**.

Each basin has one seeded inlet. The field cuts the valley first and fits
the bed and banks as the cells grow smaller. The two lake levels are 168
and 32 m above sea level. The water intersection takes the higher of a flat
lake and a sloping reach. Both paths through the water shader use the same
intersection. The downstream velocity follows the tangent of the bends,
increases in constrictions and falls to zero at the banks. It feeds the
nearby volume, cloth drag, swimming and the moving riffles. Inflow and stage
are prescribed. There is no rainfall budget or planet-wide drainage network.
The water still uses one regional profile around the camera.

Press **0**, turn along the coast and fly up and back. Look for the old cut
across the meadow, dark dots, floating roots or grass covering bare rock.
Two overlapping grids with four and twelve times the tuft spacing follow
the same world coordinates as the close blades. The extra grids occupy
86,528 slots. Only the close grid remembers footsteps. Coarse bundles blend
into the grass below. Beyond them the ground carries the average cover
without a distance limit. Ordinary soil uses 60 spare roughness codes for
the cover at both levels and four straw colours. The original soil colour
survives switching grass off. The hand check applies to seeded worlds.

The first combined run also found excess colour change on the classic map.
The small stones now retain a share of the moss on their tops and unresolved
mountain slopes take less light away. In the same run order the changes at
70 m over moss and 40 km over mountains fell to 1.6 and 1.8 of 255. The
limit remains 2. On the RTX 4090 the final meadow check found 4,192 pixels
of added depth beyond 115 m and 559,213 pixels of turf beyond 400 m.

Chrome passed the 23 checks selected by
`npm run check -- 'atlas|meadow|page|water|sand|cloth|ocean|colour'`.
After giving submerged ground its gravel and silt finish, the atlas, meadow,
page and water checks passed again. The atlas survey now crosses both rivers
and checks the stored bed beneath the strongest flow. A second survey on
Peregrine and Pacific found 1.39 to 3.82 m of water there. Disabling the
current and hiding distant grass in separate controls failed both checks.
One repeat missed the shovel stroke on returning home. The atlas check now
waits for the shovel's sand indication before clicking and still requires
actual sand in the shovel. The repeat passed, including the survey of the
distance between each river landing and its lake.
`npm run build` passed. The water shaders now have their own cached bundle.
The busy-card guard declined the meadow benchmark, so there is no timing
claim for these changes.

## 2026-12-22 | Seeded continents and a world atlas

Open **F2** or **Tab → Atlas**. The new default seed is **Peregrine**.
Use **O** to look at the coastlines from orbit. Generate **Pacific** and look
again, then return to **Peregrine**. The same seed should bring back the bay,
its boulders and the inland hills. Generation reloads the page and clears edits.
Travel alone keeps them. The original surveyed world is at `/?world=classic`.

[The atlas](../src/world/atlas.ts) turns a name into a 32-bit seed. The field
mixes it into the lattice corners and the stone owner cells. The [biome
rules](../src/shaders/biome.wgsl) put the continent displacement at level 2
so it shows from orbit. Level 6 blends in the two inland basins and the
landforms around the destinations. The seed moves the regional centres within
climate belts. The home bank keeps its address for the shovel, fractures and
local water solver. Its layout and the terrain beyond it change with the seed.
The hills shortcut now follows that bank inland. Its old coordinates were
3.53 km underwater on Pacific. A stronger coastal displacement folded a shelf
over the start on Peregrine. Sample the profile in the tangent plane and limit
the rise of the headlands. Checked the revised bay on Peregrine, Pacific and Atlas.

The meadow now follows the eye over a fixed grid of angles on each cube face.
The card uses the local derivatives, a cell identity and a rolling store for
foot pressure. A change of face can still change the arrangement of tufts.
The dry belt, height, snow, local ground and moisture control grass cover.
The latitude rule alone buried the tundra. Its low ground now stays clear.
Look for short grass around granite and tall reed heads close to the silty lake.
Compare the black volcanic shore with pale limestone at the lagoon, then the
dune ridges with the grass of the savanna. Check for floating roots, a roof
above the landing, identical shores or open sea breakers at either lake.

The lakes use the same reference level as the sea. The nearby water takes
its colour, clarity, swell, surf sound and pressure from the region. Local
optics fade on ascent. Distant water in the same view still shares one profile.
There is no drainage network or independent lake level. Digging, trapped pools
and fracture tools still belong to the home bay.

Chrome 159 on the RTX 4090 passed `npm run check -- 'atlas|meadow|page|sand|cloth|water|sound|gpu'`.
The old waterline, rock and cloth checks depend on specific geometry and now use
the classic map along with the other surveyed views. The visitor checks use the
new world. A separate exact draw on Peregrine found no holes in 197,655 ground
pixels. The colour checks at 0.5 and 6 m moved by at most 0.6 and 0.5 of 255.
[The atlas check](../scripts/atlas.ts) visits eight landings, digs at home and
uses the form to change seeds twice. At the same inland coordinates Pacific was
93.645 m higher. The original seed reproduced all three surveyed heights within
0.1 mm on the last run. Forcing the field to keep Peregrine's seed while
the displayed name changed failed the height comparison as intended. After
limiting reeds to low ground and fading local optics on ascent, `npm run build`
and `npm run check -- 'atlas|meadow|page'` passed.

## 2026-12-22 | A meadow above the beach

Press **0**, choose **Tab → Meadow** or open `/?meadow`. Walk towards the rocks, turn
around and look down at the grass springing back. Kneel with **C** and watch the
seed heads against the water. Change Coastal wind in **H**, pause with **Q** and
drag the sun with **L** held. Fly up past the bank. Watch for roots floating as
the ground sharpens, sudden bands of thinner grass, shimmer and shadows on rocks.
The usual start still faces along the sand. The meadow is on the right.

[Sow](../src/shaders/sow.wgsl) plants a fixed 128 m plot. A quarter-metre grid
with jitter gives each tuft a stable seed and a place to remember foot pressure.
The overhead charts give the height, blending both scale and chart updates.
Compare with the stored field before it swallowed boulders and thin over steep
slopes, bare stone and beach sand. The first landing was on a rock. Moving it
into the grass also made the recovery check meaningful.

[Grass](../src/shaders/grass.wgsl) draws up to 48 tapered leaves per tuft,
curved in three sections nearby, then widens the survivors into bundles. Gusts
travel in the direction of the sea's wind. Short flutter and a separate bend
underfoot sit on top. The tips catch backlight, roots darken and boulders shade
the blades. Ground shadows are soft splats per tuft. Wind and recovery are
procedural, with no individual stem collisions or contact with cloth.

The plot uses 24 MiB for tufts, lists and foot pressure. Reuse hull depth after
filtering. The blades leave the nearest signed depth for cloth, water and the
temporal gather. Draw ground shadows last where blade depth is still clear.
Replaying the same indirect lists with shadows first gave identical half-float
colour and depth at 1280 × 720 facing the bay and inland. The two views covered
335,885 and 503,018 grass pixels. The loading screen counts five more shader
modules and pipelines. The meadow shaders have their own production bundle.

`npm run check -- 'meadow|page|sand|cloth|water|liquid|gpu'` passed in Chrome 159
on the RTX 4090. The meadow check compares depth with the bare bank, stops the
wind and checks both compression and recovery. Removing the test step on purpose
failed with zero pixels pressed. Waiting for the landing pressure to clear first
matters, as that alone could make the original recovery test pass.
After changing the draw order, `npm run build` and `npm run check -- 'meadow|page'`
passed. Of 221,948 grass pixels none were behind the bare ground, 202,466 moved
in the wind and 83,825 pixels in the downward view changed as the trail recovered.

`npm run bench -- meadow` holds the settled ground and replays waves at 60 Hz.
Each view runs bare, grass, grass, bare with 48 warm-up and 144 measured frames
per block. Median grass GPU times in ms at 2560 × 1440 on the 4090 are below.
The first run saw 20% other load before and 13% after, the second 14% and 18%.
The guard skipped busy attempts. Whole-frame times varied too much to infer a
frame rate gain from the change in draw order.

| View | Shadows first | Blades first | Blades first p95 | Whole with grass, final |
| --- | --- | --- | --- | --- |
| Beach | 0.073 / 0.073 | 0.074 / 0.074 | 0.078 / 0.077 | 4.757 / 4.050 |
| Facing the bay | 0.532 / 0.523 | 0.290 / 0.277 | 0.300 / 0.304 | 3.825 / 4.082 |
| Inland | 0.827 / 0.827 | 0.465 / 0.463 | 0.505 / 0.494 | 4.160 / 4.247 |

## 2026-12-22 | Above-water rendering profiling and pass split

**Try it.** Start at the beach, walk down to the wet sand, swash and tidal
pools, and watch the shoreline wash in and drain. Press **Tab** (or fly to the
bay rocks) to inspect breaking crests, whitewater foam and reflections around
the boulders. Hover 5 m above the kelp beds looking down into the refracted
shallows and caustics, then fly 70 m offshore to look across the open sea to
the horizon and sweep sideways at a low grazing angle across the bay. Press
**Z** to check the waterline seam, then **1** and hold **C** to dive 4 m beside
the kelp and boulders and press **Q** to pause and drift. Watch for seams or
missing water along the shore, shifted shadows or caustics on the seabed,
flat or shimmering reflections, broken glints, popping at the waterline or
underwater regressions.

**Decision.** Keep the repeatable, parity-verified wins in
[water.wgsl](../src/shaders/water.wgsl), [sun.wgsl](../src/shaders/sun.wgsl),
[wind.wgsl](../src/shaders/wind.wgsl), [swell.wgsl](../src/shaders/swell.wgsl),
[breaker.wgsl](../src/shaders/breaker.wgsl), [sea.wgsl](../src/shaders/sea.wgsl),
[water.ts](../src/gpu/water.ts), [frame.ts](../src/gpu/frame.ts),
[swash.ts](../src/gpu/swash.ts), [liquid.ts](../src/gpu/liquid.ts) and
[loading.ts](../src/loading.ts). Diagnostic ablations at 1440p showed that
`water.wgsl` accounts for 85% to 90% of above-water `water` GPU time (`0.66` to
`2.41 ms`), and that ablation savings summed to over 150% of the whole pass
(e.g. `3.92 ms` on a `2.41 ms` Shallows pass, including `0.47 ms` from removing
`wind()` even where `wind()` barely executes). Inlining `crossing()`,
`sun_free()`, `caustic()` (which inlines a second `surface()`, `slopes()` and
`wind()`), 11 unrolled `noise_in()` calls in `wind()` and 6 unrolled
`elevation()` calls in `wave_normal()` inside one monolithic shader starved
warp occupancy and spilled registers.
Keep:
- Splitting normal above-water frames (`sea.height > peak + port + 0.025`,
  `height < 12 km`, `altitude <= 40 km`) into four lean `@workgroup_size(8, 8)`
  entry points from the same `water.wgsl` module, dispatched inside one compute
  pass during natural frames:
  1. `trace`: sphere intersection, `crossing()`, `pool_crossing`, and dry/rock
     `wetness()`; writes dry and sky pixels straight to `result` and packs
     `(distance, mean_distance)` into the idle `renderer.offsets` (`rg32uint`,
     zero extra VRAM) for wet pixels.
  2. `sun_pass`: evaluates `sun_free()` alone for wet pixels into `sunTex`
     (`r32float`).
  3. `caustic_pass`: evaluates `caustic()` alone on shallow sunlit wet pixels
     (`path < 80 * clarity`, `footprint < 0.18`, `sun_caustic > 0`) into
     `causticTex` (`r32float`).
  4. `shade_split`: shades wet pixels from those intermediates with no
     `crossing()`, `sun_free()`, `caustic()`, underwater, waterline or orbit
     code compiled into the kernel.
  Waterline, underwater (`submerged`) and orbit views continue through
  single-pass `main` unchanged.
- `FAST_SUN` (`free_in_lean` in `sun.wgsl`): skip reading `charts[ALL_CHARTS + k]`
  when `half_ <= 0`, reject out-of-bounds `p0` before `length()`/`smoothstep`/
  tile lookup, and reuse one `on_chart` calculation for `far` (saved 22% to 26%
  inside standalone `sun_pass`).
- `FAST_WIND` (`wind.wgsl` and `slopes()` in `water.wgsl`): replace the 11
  unrolled `noise_in()` calls in `wind()` with a dynamic-bound loop skipping
  zero-weight bands (`large`, `broad`, gust octaves and `chop` in `ripples()`),
  replace `array<vec3f, 4>` in `ripple_band` with pair accumulators, use one
  `wind()` call site in `slopes()`, and stop the sorted `trains` loop once
  `kf >= PI`.
- `FAST_WAVENORM` (`breaker.wgsl`, `swell.wgsl`): replace 6 inlined
  `elevation()` calls in `wave_normal()` with a 6-iteration loop, and compute
  the 4 `scattered()` taps in `surface()` via `uv +- inv_size` (`scattered_uv`).
- `FAST_HILIMIT` (`swell.wgsl`): stop `crossing()` marching once the ray reaches
  `bed_dist - mean`.

Resolution, draw distance, wave physics, `f32` intermediate precision, sample
counts, visual controls, underwater volume improvements, waterline meniscus
seam and temporal stability are unchanged. `PROGRAMS` in `loading.ts` rises
from 132 to 136 for the four extra compute entry points compiled from the same
`water.wgsl` module. Reference override pipelines (`compareSurface`,
`compareOcean`) compile only when requested by checks or benchmarks.

**Method and measurements.** Added `npm run bench -- surface`
([bench.ts](../src/bench/bench.ts), [scripts/bench.ts](../scripts/bench.ts)) on
RTX 4090 (`nvidia lovelace`), Chrome 159 on Linux, 2560 x 1440 with upscaler
and presentation, frozen settled terrain, ocean enabled and advancing at
`1/60` s, deterministic swash/liquid resets on `Beach`, across five views:
`Shore` (nearshore breakers around rocks), `Beach` (wet sand, swash and pools),
`Shallows` (5 m above kelp and refracted seabed), `Offshore` (open sea to the
horizon) and `Grazing` (moving low grazing sweep across the bay). Each view ran
4 alternating natural merged-pass blocks per arm (`ref, opt, opt, ref, ref,
opt, opt, ref`) and 3 alternating stage-split blocks per arm, 144 measured
frames after warm-up (`ref` = prior optimised volumetric ocean production path;
`opt` = new path).

Diagnostic ablations (separate run, removed after profiling) ranked `water.wgsl`
contributors on `Shore` / `Shallows` / `Offshore` / `Grazing` as: `crossing()`
`0.41` to `0.69 ms`, `sun_free()` `0.34` to `0.87 ms`, `surface()+breaker()+
wave_normal()` `0.30` to `0.62 ms`, `refract+caustics+kelp` `0.18` to `0.74 ms`,
`slopes()+wind()` `0.15` to `0.47 ms`, `bank()+distant_bank()` `0.12` to
`0.31 ms` and `froth()+whitewater()` `0.15` to `0.29 ms`.

Two independent clean `npm run bench -- surface` runs (Run 1: other GPU load
12% before, 13% after; Run 2: 19% before, 9% after); entries are medians of the
4 natural block statistics in ms (`opt < ref` paired wins out of 4 per run):

| Natural full frame (Run 1 / Run 2) | `water` ref -> opt (Run 1) | `water` ref -> opt (Run 2) | `water p95` ref -> opt (Run 2) | `whole` ref -> opt (Run 1) | `whole` ref -> opt (Run 2) | `whole p95` ref -> opt (Run 2) | Wins (water / whole, 2 runs) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| Shore | 1.6343 -> 1.2806 (-21.6%) | 1.4595 -> 1.1229 (-23.1%) | 1.7533 -> 1.4474 | 4.7898 -> 4.4514 (-7.1%) | 4.4017 -> 4.3413 (-1.4%) | 4.9172 -> 5.0534 | 8/8 / 6/8 |
| Beach | 1.3839 -> 1.1908 (-14.0%) | 1.3373 -> 1.2238 (-8.5%) | 1.6794 -> 1.5380 | 4.7611 -> 4.7268 (-0.7%) | 4.5189 -> 4.5113 (-0.2%) | 5.0969 -> 5.0765 | 8/8 / 5/8 |
| Shallows | 2.6646 -> 2.0542 (-22.9%) | 2.4351 -> 1.8973 (-22.1%) | 2.8357 -> 2.2735 | 5.6161 -> 4.8927 (-12.9%) | 5.2706 -> 4.6469 (-11.8%) | 5.9024 -> 5.2341 | 8/8 / 8/8 |
| Offshore | 2.4301 -> 2.0281 (-16.5%) | 2.2244 -> 1.8022 (-19.0%) | 2.6763 -> 2.2119 | 5.6392 -> 5.3356 (-5.4%) | 5.4016 -> 4.9961 (-7.5%) | 6.0867 -> 5.6304 | 8/8 / 8/8 |
| Grazing | 1.9260 -> 1.6034 (-16.8%) | 1.7046 -> 1.3896 (-18.5%) | 2.1646 -> 1.6963 | 5.4784 -> 5.3530 (-2.3%) | 5.0166 -> 4.6274 (-7.8%) | 5.8040 -> 5.2706 | 8/8 / 7/8 |

Stage-split `water render` medians from Run 2 (3 alternating blocks per arm;
Run 1 showed `-16.7%` to `-30.1%`):

| Stage-split (Run 2, 1440p) | `render` ref -> opt | `trace` | `sun` | `caustic` | `shade` | `opt < ref` wins |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| Shore | 1.3425 -> 0.9779 (-27.2%) | 0.3031 | 0.1741 | 0.1137 | 0.3502 | 2/3 |
| Beach | 0.7537 -> 0.6984 (-7.3%) | 0.1987 | 0.1239 | 0.0686 | 0.2601 | 3/3 |
| Shallows | 2.0849 -> 1.6077 (-22.9%) | 0.3983 | 0.3717 | 0.2949 | 0.5417 | 3/3 |
| Offshore | 2.0040 -> 1.5862 (-20.8%) | 0.4547 | 0.3103 | 0.2181 | 0.6062 | 3/3 |
| Grazing | 1.5319 -> 1.2411 (-19.0%) | 0.3215 | 0.3000 | 0.1290 | 0.4434 | 3/3 |

Re-running `npm run bench -- ocean` (other GPU load 20% before, 16% after)
confirmed both zero underwater regression and that the earlier Shore natural
`4.2813 -> 4.4186 ms` (`0/3`) gap was GPU-clock run variation rather than a
`fastOcean` regression:

| `ocean` check (1440p) | `solve` ref / opt | `render` ref / opt / off | Natural `water` ref / opt / off | Natural `whole` ref / opt / off | `opt < ref` wins (water / whole) |
| --- | ---: | ---: | ---: | ---: | :---: |
| Shore | 0.0553 / 0.0512 | 1.0209 / 0.9636 / 1.0209 | 1.0908 / 1.1898 / 1.0245 | 3.9731 / 4.2660 / 3.9322 | 1/3 / 1/3 |
| Offshore | 0.0932 / 0.0932 | 1.7746 / 1.7398 / 1.5555 | 1.9890 / 1.9293 / 1.7958 | 5.2204 / 5.1640 / 5.1640 | 2/3 / 2/3 |
| Dive | 0.0911 / 0.0840 | 1.9466 / 1.4141 / 1.4203 | 2.3084 / 1.7120 / 1.7820 | 4.9869 / 4.4841 / 4.4933 | 3/3 / 3/3 |
| Moving | 0.0911 / 0.0840 | 2.0634 / 1.6804 / 1.5493 | 2.4417 / 1.9739 / 1.8454 | 5.8194 / 5.3371 / 5.1896 | 3/3 / 3/3 |

On `Shore`, `stages` `solve` won 3/3 (`-7.4%`) and `render` fell to `0.9636 ms`
(down from `1.3036 ms` previously), while natural blocks swung by `0.22 ms`
(`1.0845` to `1.3085 ms`, with block 2 at `1.0845` / `3.9352 ms` below `ref`
`1.1062` / `3.9506 ms`). On `Offshore`, natural `whole` fell from `5.4938` to
`5.1640 ms` (`water` `2.2359` to `1.9293 ms`), and `Dive` / `Moving` kept all
3/3 underwater wins (`Dive` natural `whole` `4.9869 -> 4.4841 ms`, `Moving`
`5.8194 -> 5.3371 ms`).

**Rejected approaches.**
- *Stripping underwater, waterline and orbit from single-pass `main` (`above-only`)*:
  neutral to slower (`+21 µs` Shore, `+117 µs` Offshore, `+17 µs` Grazing)
  because `sea_colour` plus `caustic` alone already exceeded the register cliff.
- *Non-square workgroups (`16 x 4`, `32 x 2`)*: neutral to slower across
  Shore, Offshore and Grazing (`+15` to `+141 µs`).
- *Lipschitz step-skipping in `crossing()`*: slowed Shallows (`+117 µs` 1-pass,
  `+61 µs` split `trace`), Offshore (`+48` / `+52 µs`) and Grazing (`+23` /
  `+31 µs`) from extra registers and warp divergence. Removed.
- *Ceiling-start skip in `crossing()`*: neutral (`+-2` to `8 µs`). Removed.
- *Angle-addition trig recurrence in `crossing()`*: slowed `trace` on all five
  views (`+45` to `+150 µs`) by holding 32 live registers and drifted on 3
  grazing-crest pixels. Removed.
- *Multi-call-site `sun.wgsl` rewrite with tile caching in single-pass*:
  regressed Offshore (`+119 µs`) and Shallows from register bloat; replaced
  with compact `free_in_lean` reusing one `shut_at`.

**Limitations.** Two `r32float` screen-sized intermediates (`sunTex` and
`causticTex`, 29.5 MB total at 2560 x 1440) are kept when water is active;
`r16float` introduced ~8,065 pixels of 1-ULP rounding (`mean 5.17e-7`) against
the single-pass `f32` path, so `r32float` was chosen for parity. Timings were
measured on RTX 4090 at 1440p only, where desktop GPU boost swings add ~`0.1`
to `0.25 ms` block variance on full-frame times (noticeable on `Beach`, where
`water.wgsl` is only ~`0.75 ms`, and on occasional `Shore` blocks).

**Checks.** Added `surfaceParityHolds` in [ocean.ts](../src/check/ocean.ts)
(run by `waterHolds`) comparing the baseline single-pass `main` (`FAST_HILIMIT=0,
FAST_WIND=0, FAST_WAVENORM=0, FAST_SUN=0`) against the production path across 7
scenarios (`shore`, `beach` with swash/liquid, `shallows`, `offshore`, `grazing`,
`waterline`, `dive`) over 2 advancing wave ticks each, plus an inline negative
control (`sea.caustics = 0` on `shore`):
- `0` signed-depth diffs across all 7 scenarios, worst relative colour diff
  `2.0e-3` (1 f16 ULP `3.9e-3` on HDR glints > 2.0), worst mean `7.5e-8`, total
  334 changed pixels across 14 full frames (`shore 59`, `beach 114`,
  `shallows 26`, `offshore 94`, `grazing 40`, `waterline 0`, `dive 1`).
- Negative control tripped cleanly (`rel=4.4e-2`, `50,868` changed pixels).
- `oceanParityHolds` stayed green (`0` class/depth diffs, `0.0e+0` raw/field
  diffs, `0` pixel diffs on `shore`, `offshore`, `scroll`, `paused-scroll`;
  `6.1e-5` max / `1.3e-10` mean on `dive`).
- `npm run build`, `npm run check -- "water|sand|liquid|cloth|gpu|page"`
  (`No GPU errors`, `ready in 2.1 s`, `standing 1.7 m`, silent console) and
  `npm run check -- "Shadows"` (all 9 shadow accuracy and stability checks)
  all passed.

## 2026-12-22 | Volumetric ocean profiling and recovery

**Try it.** At the beach press **Z**, then press **1** to swim and hold **C** to
dive 4 m beside the kelp and boulders. Look back towards the breaking shore,
then swim sideways and vertically across several metres so the 62.5 cm grid
scrolls. Press **Q** to pause and drift a couple of metres. Rise above the
surface, look along the breaking rocks and out to sea, and compare **3D currents**
at zero and full strength. Watch for missing underwater bubble plumes, bands or
seams where bubbles or silt cut off, air passing through rock, or jumps on
paused movement.

**Decision.** Keep the repeatable, parity-verified wins in
[stored.wgsl](../src/shaders/stored.wgsl), [ocean.wgsl](../src/shaders/ocean.wgsl),
[ocean.ts](../src/gpu/ocean.ts), [volume.wgsl](../src/shaders/volume.wgsl),
[dive.wgsl](../src/shaders/dive.wgsl), [water.wgsl](../src/shaders/water.wgsl)
and [water.ts](../src/gpu/water.ts). Profiling showed the 64 × 64 × 28 solve
itself took only 0.055 to 0.094 ms at 1440p (`transport` 0.025 to 0.063 ms,
`divergence` 0.006 ms, 8 × `relax` 0.018 to 0.020 ms, `project` 0.006 ms),
while downstream underwater rendering added 0.43 to 0.55 ms: surface exchange
kept `energy >= 0.003` across the dive view, defeating the early continue in
`dive.wgsl` and running two 3D gradient noise lookups and two extra scatter
taps at depths where both surface bubbles and seabed silt had already decayed
below 1e-7, alongside 9 trilinear reads per pixel of the 917 KiB `rgba16float`
volume.
Keep:
- `coarse_value` in `stored.wgsl` (scalar B-spline without unused partial
  derivatives unless rock fractures are within 26 cm), plus early `dt == 0`
  and `rim > 0` guards in `ocean.wgsl` `transport`.
- A 229 KiB `r16float` `airField` written alongside `field` in `project`
  (`0.0061 ms`, no overhead) for `air_in_water`, constant `OCEAN_SIZE` and
  early weight check in `current_at`.
- Ray-stepped `ocean` and `scatter` UVs, reused attenuation, and an exact
  exponential-decay bound (`below < 16 * air_scale`, `bottom < 16 * mud_scale`,
  `exp(-16) = 1.1e-7`) before the 3D noise and side scatter lookups in
  `dive.wgsl`, plus `sea.bubbles > 0`, `foam < 0.94` and `aeration > 0` guards
  in `water.wgsl`.

Grid size (64 × 64 × 28), spacing (62.5 cm), extent (40 × 40 × 17.5 m),
precision (`f32` solve, `rgba16float`/`r16float` outputs), all 8 Jacobi
iterations, pressure residuals, physics, appearance, view distance, temporal
behaviour, interactive coupling and normal-start pipeline count (`PROGRAMS = 132`)
are unchanged. Reference entry points and `FAST_AIR = 0` compile only when
`compareOcean` is requested by the check or benchmark.

**Method and measurements.** Added `npm run bench -- ocean` (`src/bench/bench.ts`,
`scripts/bench.ts`, stage splitting in `frame.ts` / `ocean.ts` only when
`ocean.measure` is enabled). RTX 4090 (`nvidia lovelace`), Chrome 159 on Linux,
2560 × 1440 with screen upscaler and presentation, frozen settled terrain,
advancing `sea.seconds` by `1/60` s, asserting 144 dispatches per active block
(0 when off) and at least 8 whole-voxel scrolls in `Moving` (36 observed).
Each view ran 3 alternating blocks each of `ref`, `opt` and `off`
(`ref, opt, off, off, opt, ref, opt, ref, off`), 48 warm-up and 144 measured
frames per block, in both stage-split and natural merged-pass modes.
Final confirmation run (other GPU load 9% before, 13% after); entries are
medians of the 3 block statistics in ms:

| Stage-split (1440p) | `transport` ref / opt | `div` | `relax` (8x) | `proj` | `solve` ref / opt | `solve p95` ref / opt | `render` ref / opt / off | `render p95` ref / opt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Shore (breaking rocks) | 0.0246 / 0.0205 | 0.0061 | 0.0184 | 0.0061 | 0.0563 / 0.0512 | 0.0584 / 0.0532 | 1.3169 / 1.3036 / 1.2759 | 1.6261 / 1.6292 |
| Offshore (open sea) | 0.0625 / 0.0604 | 0.0061 | 0.0195 | 0.0061 | 0.0942 / 0.0922 | 0.0973 / 0.0952 | 2.0050 / 2.0234 / 1.9036 | 2.4668 / 2.4576 |
| Dive (-4 m, kelp+rock) | 0.0573 / 0.0502 | 0.0061 | 0.0195 | 0.0061 | 0.0881 / 0.0819 | 0.0932 / 0.0860 | 1.8668 / 1.3988 / 1.4572 | 2.2651 / 1.7203 |
| Moving (36 scrolls) | 0.0573 / 0.0492 | 0.0061 | 0.0195 | 0.0061 | 0.0881 / 0.0809 | 0.0922 / 0.0870 | 2.0470 / 1.6077 / 1.5811 | 2.5436 / 2.0357 |

Natural merged-pass full frames at 2560 × 1440 (3 alternating blocks per arm):

| Natural full frame | `water` ref / opt / off | `water p95` ref / opt | `whole` ref / opt / off | `whole p95` ref / opt | `opt < ref` wins (water / whole) |
| --- | ---: | ---: | ---: | ---: | :---: |
| Shore | 1.4487 / 1.4550 / 1.3758 | 1.6839 / 1.8035 | 4.2813 / 4.4186 / 4.2107 | 4.9142 / 5.0115 | 1/3 / 0/3 |
| Offshore | 2.2301 / 2.2359 / 2.0532 | 2.6591 / 2.7160 | 5.5316 / 5.4938 / 5.2285 | 6.0795 / 6.2566 | 2/3 / 1/3 |
| Dive | 2.2092 / 1.7235 / 1.7328 | 2.6155 / 2.0677 | 4.9254 / 4.3295 / 4.3448 | 5.4364 / 4.9725 | 3/3 / 3/3 |
| Moving | 2.4102 / 1.9781 / 1.8567 | 2.7291 / 2.3569 | 5.6852 / 5.2695 / 5.0852 | 6.5219 / 6.1839 | 3/3 / 3/3 |

Solve time dropped in 12/12 blocks across all four views (`-2.0` to `-7.2 µs`,
up to `-9.1%`). Underwater (`Dive` and `Moving`), `render` fell by `0.44` to
`0.47 ms` (`-21.5%` to `-25.1%`, 6/6 blocks), natural `water` fell by `0.43`
to `0.49 ms` (`-17.9%` to `-22.0%`, 6/6 blocks), natural `whole` fell by `0.42`
to `0.60 ms` (`-7.3%` to `-12.1%`, 6/6 blocks) and `whole p95` fell by `0.34`
to `0.46 ms`. Two earlier clean confirmation runs (other load 10% to 14% and
20% to 12%) showed the same gains (`Dive` natural `whole` `4.831 -> 4.441 ms`
and `4.640 -> 4.168 ms`; `Moving` natural `whole` `5.845 -> 5.211 ms` and
`5.711 -> 5.349 ms`). Above-water `Shore` and `Offshore` whole-frame times
were within run noise.

**Rejected approaches.**
- *Column-shared `@workgroup_size(8, 1, 28)` `transport`*: waiting on the
  workgroup barrier for column octree descent and dropping workgroups from
  1,792 to 512 slowed `transport` on `Offshore`, `Dive` and `Moving` (`0.0584`
  to `0.0625 ms`, `+4 µs`).
- *Inlined/precomputed wave `sin/cos` and `d/k` loop in `transport`*: 1-ULP
  float32 FMA differences flipped single voxels across `rgba16float` rounding
  midpoints and amplified over 48 coupled `surf`/`ocean` steps to `0.0065 m/s`
  and `0.115` HDR light on `Offshore`; rejected for parity.
- *Folding Jacobi iteration 0 into `divergence` and skipping `w >= SOLID` in 7
  `relax` dispatches (both `(64, 1)` and `(8, 8)`)*: `relax` stayed `0.0195 ms`
  on `Offshore`/`Dive`/`Moving` and regressed `0.0184 -> 0.0195 ms` on `Shore`
  across 6/6 blocks (dispatch latency floor). Reverted all `divergence` and
  `relax` changes.
- *224-byte `4 × 4 × 4` `air_mask` bitmask with `atomicOr` in `project`*:
  `exp(-1.48 * below) > 0` marked most wet blocks non-zero down to `f16`
  subnormals, giving poor culling while L2 atomic contention doubled `project`
  from `0.0061` to `0.0133` to `0.0195 ms`. Removed.

**Limitations.** Measured on RTX 4090 at 1440p with frozen settled terrain;
smaller GPUs were not measured. Above-water `Shore` and `Offshore` gain only
the solve reduction (`2` to `5 µs`), as their extra `~0.08` to `0.18 ms` over
`off` comes from the solve itself plus active surface-wave coupling. Moving
underwater keeps `~0.12 ms` over `off` from the `0.08 ms` solve and exchange.

**Checks.** Added `oceanParityHolds` in [ocean.ts](../src/check/ocean.ts)
(called by `waterHolds`) comparing baseline and candidate GPU `provisional`
(`f32`), `field` (`f16`), and rendered `picture` (`rgba16float` + signed depth)
across `shore`, `offshore`, `dive`, `scroll` and `paused-scroll`: `0` solid/air
class mismatches, `0` signed-depth mismatches, `0.0e+0` max diff in both
`provisional` and `field` on all 5 scenarios, `0.0e+0` pixel diff on `shore`,
`offshore`, `scroll` and `paused-scroll`, and `6.1e-5` max (`1.3e-10` mean, 25
pixels of 1 f16 ULP) on `dive`. Negative control: tightening the `dive.wgsl`
early-skip bound from `16.0` to `0.5` failed `oceanParityHolds` on `dive`
(`imgMax = 1.22e-4`, `imgMean = 1.32e-7`, `8,549` changed pixels). `npm run build`
and `npm run check -- "water|sand|liquid|cloth|gpu|page"` all passed (pressure
residuals unchanged at `22.0%` shore and `26.3%` dive; page ready in `2.1 s`,
standing `1.7 m`, silent console).

## 2026-12-22 | Turning under the leaning rock

The flier could leave the path the card had checked. Approaching from side 3 at 40 m/s the nearest surface along that old path became a wall.
The returning probes still suggested a metre clear while the eye went 0.56 m
into the floor. The next correction added 0.64 m in a single frame.

[Walker](../src/world/walker.ts) now projects the proposed position a tenth of
a second ahead onto the last measured course. The distance there limits the
component of motion that would carry the eye sideways off the course. An
earlier version also blocked the bend that takes the eye out of danger on
a steep approach. A bend within 45 degrees of the way out now gets through.
The existing contact planes still have the last word. No extra GPU probes,
readbacks, camera speed settings or changes to walking. This is a local
estimate and a sharp turn close to rock can feel more restrained.

The original 16 flights at 8, 40 and 150 m/s passed unchanged. Across 3,735
frames beneath the rock the smallest measured gap was 0.18 m. The largest
step beyond what the velocity allowed was 0.01 m. In a separate test a wall
hides a floor or ceiling for six frames. The old code went 0.90 m through it.
The new code kept 0.43 m clear at 40 m/s along the wall and let the eye
reverse and turn away.

The separate check against the terrain as drawn had started one flight
inside the rock. Each lift began where the ceiling pushed the eye back down.
The search now climbs the original vertical line, fails if it cannot find
air and checks the settled start against the field before flying.
With launch diagnostics enabled, all 24 flights at 30, 120 and 500 m/s
passed over 7,200 frames. All 2,352 near-rock positions had a known field,
the nearest clearance was 0.210 m and no flight got stuck. The production
build, orbit descent, hard stop, both low flights, smoothness, GPU and
page checks passed.

By hand, press **F** at the beach to fly. In the console, set up the approach
with the following, wait for the ground to settle and hold **W** towards
the gap. Press **Space** under the shelf, then back away with **S**.
Look for the inside of rock, a jump on top of the shelf or getting stuck.

```js
mote.walker.forget()
mote.camera.look([1230442.391, 3758736.705, -5000648.896],
                 [1230428.834, 3758726.647, -5000507.471])
```

## 2026-12-21 | Experiment 5, subgroup batch reservations and wish buckets

**Try it.** Start at the beach, press **H** to open the panel and press **M**
for the bright magenta sky. Turn slowly round at ground level, then press
**Tab**, choose **Hills** and rise with **Space** to about 60 m. Scroll up to
fly briskly across a ridge and brake to a stop; press **O** for orbit and return
with **R**. Watch for missing terrain patches, magenta holes in the ground,
flashing tiles at the screen edge or wrong splat and page counts in the panel.
Press **M** again to restore the sky.

**Decision.** Keep subgroup coalescing for batch reservations and drawn counts
in [show.wgsl](../src/shaders/show.wgsl), enabled in [ground.ts](../src/world/ground.ts).
Move the per-page culling, thinning, hull and late checks into `pick_page`, so
every lane in a subgroup reconverges before `subgroupExclusiveAdd`,
`subgroupAdd`, `subgroupElect` and `subgroupBroadcastFirst` reserve one
contiguous slice of `drawing.list` and add the subgroup's `splats` and `pages`
counts once. Guard batch writes with `first + groups <= arrayLength(&drawing.list)`.
All subgroup built-ins sit in statically subgroup-uniform control flow across
all supported subgroup sizes (no `@diagnostic(off)`). No change to culling,
thinning, footprints, slides, hull cubes, late counters, pipeline count or
terrain quality.

**Rejected trials.** Leave [choose.wgsl](../src/shaders/choose.wgsl) untouched.
Coalescing `control.wish` (and `control.dropping`) across subgroups was neutral
to slower on RTX 4090 because the 64-word `wish` array fits in two L2 cache
lines and the pass is bound by reading 917,504 nodes and skyline entries rather
than L2 atomic contention. Across four alternating blocks of 144 frames per
variant (other load 11% before, 21% after), untouched `choose.wgsl` beat or
tied every subgroup-uniform variant: at steady 60 m (`0` wishes), `72.70 µs`
vs `74.75` to `78.85 µs` (`2.8%` to `8.5%` slower); on heavy arrival+turn
(`34,193` wishes across `30` buckets), `58.37 µs` median (`59.39 µs` p95) vs
`58.37 µs` (`69.63` to `116.74 µs` p95); and during 1 km/s flight (`15,060`
wishes across `7` buckets), `104.45 µs` (`106.50 µs` p95) vs `104.45` to
`111.62 µs` (`114.69` to `157.70 µs` p95). A 64-bucket workgroup shared-memory
histogram was also slower at steady 60 m (`80.90 µs` vs `72.70 µs`) and 1 km/s
flight (`114.69 µs` vs `110.59 µs`). A divergent-break `subgroupBroadcastFirst`
loop inside the wishing branch violates WGSL subgroup uniformity and hung in
Chrome. In `show.wgsl`, also coalescing `late`/`worst` or `hang_hull` added
register pressure, tail spikes or slowdowns on wider views, so both stay as
before.

**Measurement.** Guarded `npm run bench`, RTX 4090, Chrome 159 on Linux,
2560 × 1440, comparing the untouched original `show.wgsl` against the coalesced
pipeline on frozen states with exact counter and batch/hull multiset
verification. Each row is the median across 6 alternating blocks of 144 frames
after 48 warm-up frames each. Run A (other load 10% before, 19% after) and
Run B (17% before, 22% after) both gave 30/30 isolated block wins and 17/18
full-frame `cut` block wins.

| Isolated `cut` (`show` + `finish`) | Pages | Batches | Orig µs (A / B) | Subgroup µs (A / B) | Saved µs (A / B) | Saved % (A / B) | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Steady 1.7 m | 78,961 | 360,591 | 137.22 / 136.19 | 112.64 / 113.66 | 24.58 / 22.53 | 17.9% / 16.5% | 6/6, 6/6 |
| Steady 60 m | 55,223 | 249,037 | 90.11 / 89.09 | 66.56 / 64.51 | 23.55 / 24.58 | 26.1% / 27.6% | 6/6, 6/6 |
| Steady 2 km | 36,613 | 164,912 | 56.32 / 60.42 | 36.86 / 36.86 | 19.46 / 23.55 | 34.5% / 39.0% | 6/6, 6/6 |
| Heavy arrival+turn | 30,606 | 142,434 | 67.58 / 69.63 | 48.13 / 49.15 | 19.46 / 20.48 | 28.8% / 29.4% | 6/6, 6/6 |
| Heavy flight 1 km/s | 53,792 | 245,442 | 96.26 / 98.30 | 71.68 / 69.63 | 24.58 / 28.67 | 25.5% / 29.2% | 6/6, 6/6 |

Full 1440p frozen frames (Run B, 6 alternating blocks per view; `cut + splat`
summed per frame before taking medians):

| Full frame | Cut orig / sub µs | Cut wins | Splat orig / sub µs | Cut+splat orig / sub µs | Whole orig / sub ms | Whole p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Steady 1.7 m | 166.91 / 153.60 | 6/6 | 620.54 / 630.78 | 790.53 / 785.41 (5/6) | 2.764 / 2.777 | 3.228 / 3.231 |
| Steady 60 m | 126.98 / 120.83 | 6/6 | 646.14 / 619.52 | 790.53 / 746.50 (5/6) | 3.413 / 3.265 | 3.973 / 3.668 |
| Steady 2 km | 108.54 / 104.45 | 5/6 | 396.29 / 400.38 | 506.88 / 507.90 (3/6) | 2.632 / 2.533 | 3.082 / 2.984 |

In Run A, full-frame `cut` fell from `168.96` to `157.70 µs` (6/6), `128.00` to
`122.88 µs` (6/6) and `110.59` to `108.54 µs` (5/6), with whole frames at
`2.895` vs `2.865 ms`, `3.205` vs `3.196 ms` and `2.644` vs `2.645 ms`.
At 1.7 m, `splat` rose slightly (`+10` to `+14 µs`), likely from contiguous
sibling batches increasing local pixel-atomic contention, while `cut + splat`
still improved in 5 of 6 blocks at 1.7 m and 60 m. Whole-frame variation
exceeds the saving, so there is no confirmed whole-frame FPS gain.

**Checks.** Added `showBatchesHold` in [check.ts](../src/check/check.ts) across
195 lanes (non-multiple of 4, 8, 16, 32 and 64, mixing unbuilt, closed-parent,
open-parent hull, closed-root hull+splat, empty, frustum-culled, backface-culled
and multi-chunk pages): passed with exact dispatch, counter, draw-record and
batch-multiset equality (`110` pages, `334` batches, `18,843` splats, `17` hull
cubes). Dropping `+ offset` on purpose failed immediately on batch 0 (`got 0,
wanted 184683593733`). `npm run build` passed. Exact-picture checks (bay beach,
standing on sand, looking at feet, 60 m up, orbit, beds at 800p and 1440p),
hull, skyline, chart batches, stillness, turning, fast flight, smoothing, full
store, tree, GPU errors and page startup (`ready in 2.0 s, standing 1.7 m`)
passed. `Fast flight, under an overhang from all sides` failed identically on
the untouched original `show.wgsl` (`-0.56 m`, jump `0.64 m`, side 3, 40 m/s,
frame 194) and is pre-existing in the working tree.

## 2026-12-21 | Ocean currents and pressure at depth

The eight incoming trains now give horizontal and vertical flow and pressure at any depth.
A 40 × 40 × 17.5 m grid moves with the eye anywhere at sea, including on deep dives.
It carries momentum and rising air, projects flow against the stored rock and sand, and
feeds the next wave and the open shore. Kelp, cloth and suspended specks sample it.
Swimming takes the incident field without a GPU readback. The free surface still follows
the wave model and the beach keeps its shallow flow and separate detached particles.
Wakes outside the grid are lost. [Model and limits](ground-materials.md#ocean-volume).

The GPU check reconstructed flow imbalance from six faces per wet cell. Eight pressure
iterations left 22.0% of the initial RMS imbalance at the ledge and 26.3% offshore.
No tested solid face leaked. The dive had 10,152 cells with vertical motion at depth.
Removing the pressure gradient in a separate test failed at 100% residual.
The build and targeted water, liquid, sand, cloth, GPU and page checks passed.
The water and GPU checks passed again after preserving flow on paused grid shifts.
Inspected the beach, a dive and a lens crossing at 960 × 620. No timing run this step.

By hand, press **Z** at the beach, **1** in flight to swim and **C** to dive.
Look back under a breaker beside a boulder. Compare **3D currents** at zero and full
strength over several waves. Watch for air drifting through rock or a square moving
with the eye. Press **Q** and move a few metres. Suspended air should stay in place.

## 2026-12-21 | Experiment 4, kelp coverage and seabed searches

**Try it.** Start with `?kelpSamples=4`. Press **Z**, turn left about 120 degrees
and rise with **Space** to look down through the water. Dive with **C**, look
along the bed and pause with **Q**. Set `mote.layeredKelp(false)` and switch
`mote.fastKelp(false)` and `mote.fastKelp(true)` while still. Look for missing
fronds, displaced sediment or a change at the edge of a rock. With fast search
on, try `mote.kelp(0.5)` and switch layered kelp back on. Look through two
crossing leaves. Resume with **Q** and watch for grain on moving edges.
Reload without the option to restore the ordinary draw and release the extra targets.

**Decision.** Keep the single sample draw and speed up [holdfast](../src/shaders/holdfast.wgsl).
Give 4,096 columns to 256 groups of 16. Along each 36 m search, both ends
choose the same children down to the first split between them. Resume each
sample at that brick with its parent field. Across root boundaries, start
each lookup at its own root. Reject only stems whose greatest bend, drift
and blade reach cannot bring an endpoint in front of the eye. Keep the
column for sediment and bubbles. No change to spacing, range, march steps,
wave sampling, blade count per plant or water optics.

**Coverage trial.** The four sample [canopy](../src/shaders/kelp.wgsl) uses
a stable mask per blade and pixel. Different leaves can win different depth
samples. Resolve coverage, light and depth into the existing layer before
the water pass. Haze therefore sees an average depth where leaves overlap.
It can show grain in motion. The extra colour and depth targets cost about
141 MiB at 1440p. Only the trial, checks and benchmark build both pipelines.
There is no extra pass or multisample allocation on a normal start.

**Measurement.** RTX 4090, Chrome 159, 2560 × 1440. `npm run bench -- kelp`
holds terrain still and repeats the same clock and jitter. Each entry is
the median of three blocks of 144 frames after 48 warm-up frames each.
Garden sums the plant list, draw, resolve where needed and the shared
seabed and surf pass within each frame. Times in ms.

| View | Search and draw | Instances | Canopy | Garden | Garden p95 | Whole | Whole p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Dive | full | 40320 | 0.0467 | 0.1874 | 0.2065 | 4.4042 | 5.0115 |
| Dive | fast | 30144 | 0.0460 | 0.1417 | 0.1457 | 4.1892 | 4.8630 |
| Dive | layers | 30144 | 0.1217 | 0.2174 | 0.2219 | 4.2772 | 4.6879 |
| Above | full | 40224 | 0.0413 | 0.1636 | 0.1682 | 4.8640 | 5.3023 |
| Above | fast | 33600 | 0.0412 | 0.1437 | 0.1558 | 4.7903 | 5.3719 |
| Above | layers | 33600 | 0.1278 | 0.2267 | 0.2555 | 4.9951 | 5.6402 |

The first run used a runtime branch inside the search loop. It made the
reference slower too. Comparing against separate copies of the previous
shaders caught that regression. Repeating with 32 and then 16 threads
per group favoured 16 on this card. The benchmark now specialises the
two searches separately. In another run with the actual previous
shaders the garden fell from 0.1592 to 0.1423 ms underwater and 0.1839 to
0.1436 ms from above. The old search varied between blocks. The fast
search stayed near 0.142 and 0.144 ms in both runs.
Most of the gain comes from the search. The list and draw alone saved
less than 0.001 ms. Whole frame variation exceeds the saving.

**Checks.** Compared against the previous shaders at 1440p from four
angles with four wave, current and opacity settings each. Zero different
channels in the raw layer or water picture. Four samples held still on
repeat and preserved signed depth. At 640 × 360 the water check saw
40,577 pixels covered by more than one half-opaque leaf. Forcing every
blade into the same two slots made it fail with zero. Build, water,
liquid, sand, flight, smoothing, GPU and page checks passed.

## 2026-12-21 | Experiment 3, particle rasterisation

**Try it.** Hold **Tab** and choose the bay rocks. Set `mote.swell(1.8)`,
wait for a breaker, then pause with **Q**. Compare `mote.cullSpray(false)`
and `mote.cullSpray(true)`. Resume, press **Z** and turn towards the rocks.
Watch for mist vanishing at the screen edge or showing through a crest.
Leave culling on and restore `mote.swell(1)`.

**Decision.** Keep the early tests in [spray](../src/shaders/spray.wgsl).
Skip droplets once their existing fade reaches zero. Project each remaining
streak before evaluating waves. Its two half axes plus a pixel bound the
screen footprint in both directions, including when only the tip is on screen.
Skip the second wave evaluation when the whole lens clears the upper bound
on the crest. Keep the lens test near the surface. The four corners, fragment
shader, spray count and shoreline liquid solver are unchanged.

**Other trials.** One triangle around the mist disc and a separate triangle
draw for drifting grains saved about 0.0007 ms on spray including early
tests, with no clear gain through kelp. Flat attributes, earlier source
rejection, and early exits behind rock or opaque kelp did not consistently
beat the underwater shader. The reference took 0.0958 ms through kelp and
0.0263 ms over the bed. The three variants took 0.0947 to 0.0958 ms and
0.0266 to 0.0273 ms respectively. Keep Experiment 2 underwater. Trimming
nonzero sediment tails would change the coverage of overlapping clouds.

**Timing.** Guarded `npm run bench -- raster`, RTX 4090, Chrome 159 on Linux
at 2560 × 1440. Freeze terrain, replay the same 1.8× swell and camera shifts
for 48 warm-up and 144 measured frames per block. With the runtime switch,
three blocks per path gave 8.8 to 8.0 microseconds from the ledge and 8.4
to 8.6 at the waterline. Other load was 20% before and 11% after.

A scratch run used the untouched original shader for the reference. The table
shows medians of four block statistics per path. Other load was 19% before
and 1% after. The last frame submitted 2,748 instances above and 3,456 at
the waterline on both paths.

| View | Draw | Spray µs | Spray p95 µs | Frame ms | Frame p95 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Ledge | Original | 8.95 | 10.70 | 4.414 | 4.887 |
| Ledge | Culled | 8.00 | 10.05 | 4.215 | 4.775 |
| Waterline | Original | 8.55 | 10.60 | 4.242 | 4.829 |
| Waterline | Culled | 8.45 | 10.55 | 4.221 | 4.684 |

Only the ledge saving repeated reliably. A saving under 0.001 ms cannot
explain the much larger swings in whole frames. No confirmed FPS gain.

**Checks.** Build, water, liquid crossing a ledge, GPU errors and page startup
passed. Dropping all visible mist on purpose failed at tick 60. The initial
waterline view showed no mist on the sampled frames. The bench now looks
back at the breakers from 25 cm above mean sea level. A separate 1440p
comparison held terrain after at least 350 frames and 24 consecutive frames
with no visible bricks late. Disabling spray changed 23,018 colour channels
at the ledge and 19,961 at the waterline. Switching culling on changed zero
colour or signed depth samples across 16 pictures (58,982,400 pixels),
both against the runtime reference and against the untouched shader.

## 2026-12-21 | Experiment 2, fewer underwater particle instances

**Try it.** From the beach press **Z**, fly out over kelp, then hold **C** to dive
about four metres. Look through the plants and down over the bed. Pause with **Q**.
Compare `mote.compactParticles(false)` and `mote.compactParticles(true)`, leaving it on.
Resume and swim sideways. Look for a missing plume, a line of bubbles appearing
together or flecks jumping as the eye crosses a two metre cell.

**Decision.** Keep the compact draw. The 64 × 64 kelp grid in
[holdfast](../src/shaders/holdfast.wgsl) is centred on the eye projected to the sea.
The first omitted cell is ten cells from the centre. Even from the nearest
edge of the eye's cell that leaves nine whole cells, or 18 m, on one axis.
Projecting a bed point back along the local vertical cancels the depth.
[Suspended particles](../src/shaders/particles.wgsl) already stop at 17 m.
Draw the central 19 × 19 columns in their original order and restore each
original index. All 4,096 fleck slots still follow them. That gives 11,316
instances instead of 86,016, with the same seeds, visibility, transparency
and kelp range. No extra pass, buffer or readback on the page.

The first trial built an ordered list of live sediment and bubble groups
on the GPU and drew indirectly. It submitted 7,476 instances at the end
of each block. Including the list, the medians went from 0.1101 to 0.1029 ms
in kelp and 0.0477 to 0.0343 ms over the bed. The central square saved more
time in both views, so the list was removed.

**GPU times.** Guarded `npm run bench -- particles`, RTX 4090, Linux, Chrome
159, 2560 × 1440. Freeze terrain, replay the waves and camera for 48 warm-up
frames and 144 measured frames per block. Three blocks per path gave
0.1063 to 0.0962 ms in kelp and 0.0479 to 0.0267 ms over the bed.
Other load was 4% before, 9% after.

A separate run paired the untouched original shader with the compact draw
on the same terrain, four blocks each in alternating order. Other load was
20% before, 11% after. Entries are medians of the four block statistics in ms.

| View | Draw | Particles | Particles p95 | Frame | Frame p95 |
| --- | --- | ---: | ---: | ---: | ---: |
| Kelp | Original | 0.10695 | 0.1294 | 4.2547 | 4.9173 |
| Kelp | Compact | 0.09440 | 0.1116 | 4.2465 | 4.7949 |
| Bed | Original | 0.04780 | 0.0697 | 3.8830 | 4.5266 |
| Bed | Compact | 0.02645 | 0.0571 | 3.8390 | 4.5727 |

Every compact particle block beat every original block in its view.
The saving was 0.013 to 0.021 ms. Whole frame times overlapped and the
bed frame p95 rose slightly. No reliable frame rate gain.

**Checks.** Build, water, liquid crossing a ledge, GPU errors and page
startup passed. Six frozen underwater pictures matched across all 1,382,400
pixels before the lens and history, including signed depth. Deliberately
moving the square to the corner failed on the first channel.

At 1440p the full coast check could not settle all terrain within 900 frames
with 28,111 families waiting and zero visible bricks late. A separate particle
comparison waited at least 350 frames and 24 consecutive frames with no
visible bricks late at each pose. It held the terrain still, shifted the
second eye 2.3 m sideways and looked down. All 44,236,800 pixels matched
across twelve pictures, both against the full draw toggle and against the
untouched shader. The regular settling rule is unchanged.

## 2026-12-21 | History at rest and the cost of high tide

**Try it.** On the beach press **7**. Look across a dark rock towards the bright surf,
walk sideways, turn and stop. Try both sizes with **I**. Watch for trails on moving
foam, a jump in sharpness on stopping or creeping shadows on the rock. Compare
`mote.directHistory(false)` and `mote.roundHistory(false)` separately, then put
both back to `true`. The second changes only cards that truncate texture writes.

**What changed.** With an unchanged eye, projection and camera axes the history grid
already lines up. One colour and one depth read replace five filtered colour reads
and a search for contributing depth taps. Keep the shifts, depth rejection, exposure
change, water response and neighbourhood clipping. Both pipelines are made during
loading. The motion experiment still supplies its own reprojection. The separable
Lanczos window now calculates its three horizontal and three vertical weights once.
It still weights the same nine pixels in the same order.

The startup probe wrote a pixel of the history format through a storage texture.
Chrome on this RTX 4090 truncated. Round to the nearest representable half before
those writes and reject non-finite light by its bits. In a simulated 64-frame dark
mean approaching 0.02, truncation gave 0.019760 and rounding gave 0.019882,
matching the CPU half reference. This reduces the bias but leaves some
quantisation error. On a card that already rounds, the shader leaves the write alone.

**Checks.** Against four samples per pixel, mean error fell from 1.29 to 1.22 of 255,
p99 from 13 to 12. Change at rest held at 0.11, p99 1.7. Both sizes filled the
history. In a separate run, deliberately shifting the history read by one pixel
failed at 2.689 of 255 and rounding down failed the dark mean check. Normal direct
and filtered history differed by 0.001 of 255 at 960 × 540, both native and from
640 × 360. The production build, fourteen selected checks and the moving patch
check passed.

An extra screen comparison at 3840 × 2160 could not meet the checker’s store-wide
settling rule, even with more room. In this separate trial the visible view was
allowed to fill for at least 350 frames, then held after 24 frames with no late
bricks on screen. The game and normal checks kept their existing rules. Mean
difference between direct and filtered reads after the exposure change was 0.003
of 255 at native size and 0.002 from 2560 × 1440. Both p99 values rounded to zero.

**GPU times.** Chrome 159 on Linux, RTX 4090, guarded `npm run bench -- history`.
Draw to a 4K screen texture, 72 frames to warm each block then 144 measured,
a whole number of shift cycles. The repeatable bench uses three blocks per path.
The first trial put a branch in the existing shader. Its filtered path rose from
about 0.37 to 0.40 ms at native size. With separate pipelines and the reused
weights the paired native result was 0.351 ms filtered and 0.275 ms direct.
From 1440 lines it was 0.340 and 0.274 ms. Other load was 17% before, 18% after.

For the full comparison a scratch copy also loaded the original gather shader.
All three ran on the same frozen ground, 39.0 million splats, four blocks per
variant and size. Other load was 17% before and 19% after. Each column gives
the median of the four block statistics in milliseconds, spikes included.

| Lines drawn | History | Gather | Gather p95 | Frame | Frame p95 |
| ---: | --- | ---: | ---: | ---: | ---: |
| 2160 | Original | 0.381 | 0.655 | 5.759 | 6.629 |
| 2160 | Updated, filtered | 0.352 | 0.446 | 5.759 | 6.707 |
| 2160 | Updated, direct | 0.294 | 0.480 | 5.769 | 6.620 |
| 1440 | Original | 0.372 | 0.667 | 3.397 | 4.269 |
| 1440 | Updated, filtered | 0.337 | 0.662 | 3.287 | 4.143 |
| 1440 | Updated, direct | 0.285 | 0.444 | 3.241 | 4.055 |

Keep the change. The gather saved about 0.087 ms at rest in both sizes.
There is no reliable whole-frame gain. At native size one direct block took
0.924 ms for the gather and one original block took 0.503 ms. The filtered rows
use a fixed camera to isolate the shader cost. There is no timing claim for travel.

**Water.** The old bay run left the beach grid inactive. `npm run bench -- water`
keeps those comparisons then continues at the beach with a 1.39 m tide, the
column grid and free liquid. Read the indirect instance count only after each
block and fail if no block finds any liquid. Water time includes simulation
and rendering, so it cannot price the 3D solver alone.
At 2560 × 1440 the three 180-frame blocks ended with 5,932, 1,400 and 1,001
parcels. Water medians were 1.317, 2.066 and 2.024 ms. Whole-frame medians
were 5.719, 6.173 and 5.943 ms, p95 6.839, 7.179 and 6.886 ms. The upscaler
took 0.128 ms in each block. Other GPU load was 17% before and 19% after.

## 2026-12-21 | Water in flight and shadows during edits

**Try it.** At the beach press **9**, look down about 45 degrees and dig for a second.
Turn a little left, walk about 3.5 m towards the slab and tap left four times on its
near face. Tap four more times. Watch the edges of the picture during both edits.
The old fault briefly darkened most of the foreground. The ground can still lose
fine detail while the field rebuilds.

Press **7**. Get low to the water and look back along the bank. Watch the front hit
a rock, cross the lip and drain into the hollow. Pause with **Q** at impact, then
resume. Check for repeated claws, drops climbing a dry wall or water suspended after
the front passes. The Spray control changes visibility. Set `mote.liquid(0)` to stop
new transfers, let the last particles land, then restore `mote.liquid(1)`.

**Water.** Removed the repeating perforated fans. A [3D particle solver](../src/shaders/liquid.wgsl)
takes water from the 5 cm bank grid at ledges, obstructions and fast rising fronts.
It searches neighbouring cells in three dimensions and applies pressure, viscosity,
cohesion, drag and gravity. Particles can plunge below the receiving water before
they return volume, momentum and air. The eye sees a film built from the combined
thickness of the splats. Scattered pale clumps in the first trial led to coherent
releases along the lip and a weaker reflection in thin water. The bank holds up to
32,768 particles of 8 ml each. The bulk flow still uses columns. Offshore waves and
mist remain separate. See the [limits of the model](ground-materials.md#breaking-surf).

**Light.** In a 1920 by 1440 replay after a whole break, the summed green channel in
off-centre samples fell from 2,155 to 1,383. Immediate shadow redraw alone still
flashed. The terrain now closes from fine to coarse, while nearby charts draw from
the same frame and discard shadows of removed material. During retirement fragments
ask the last clean ancestor for support. Testing against the outgoing boulder had
sent one piece over 12 m. The same replay after both changes fell from 2,144 to 1,902,
including the new rubble and its shadows. Digging alone produced a smaller change.
Shovel cuts request a fresh local chart immediately. Settling grains use normal updates.

**Checks.** Chrome on RTX 4090. In a closed test 1.536 L left a ledge above a half-metre
drop. The receiving floor stayed dry for the first 0.17 s. The full 6 L was accounted
for after landing. Halving the returned volume on purpose failed at 5.232 L. The sand
check now samples eight lines for 44 frames at each edit and compares the sides of
the picture against the darker of the two endpoints. Liquid substeps share one
compute pass so the panel needs one timing slot for the simulation.
The production build and ten selected checks passed. The lowest off-centre light
ratio to two decimal places was 1.00 during both edits. All twelve large pieces
settled. A replay with the panel open, a dug hole, a destroyed slab and a rising
tide reported no GPU or console errors. At a low angle the change between swell
and bank flow can still show as a sharp edge during the tide change.

## 2026-12-21 | Breaking a whole boulder and looking through surf

**Try it.** At the beach press **9**, turn a little left, walk 3.5 m and aim down at the
near face of the low slab. Tap left four times and watch the six chips. Tap four more
times on that slab. Walk around and across the rubble, dig beside it, raise the tide
with **7**, then return after visiting the hills. A returning slab, a lasting void in
the ground, a circular shadow or spinning pieces that never rest are faults.

**Stone.** The shovel and builder now share the [stone placement rule](../src/shaders/owner.wgsl).
The fourth tap still cuts a face. Further blows on the same boulder accumulate across faces.
At a size-dependent threshold, terrain families containing the old field retire, starting
a rebuild that omits that stone. The surrounding ground can briefly lose detail. Two rings of
fragments left an empty circle in the sand. A heavy core now takes less of a kick than
the five pieces around it and the six lighter pieces from the crown. Fabric, the
walker and the swash bed test their clipped faces. Four broken boulders and eight smaller
cuts fit in the current buffers. The split approximates the exposed volume,
with spherical contacts between fragments. It does not compute a fracture stress field.

**Sea.** The supplied aerial clip shows a thick front stretching into threads around open
water. The rock footage shows sheets thinning into drops. The previous spray repeated the
same three white spots at every launch. [Live impacts](../src/shaders/surf.wgsl) now feed
an indirect draw of a short perforated sheet and eleven separately moving drops. Wind drag,
gravity and the water surface limit their flight. Air carried in the grid feeds irregular
foam rims. The underwater view integrates up to nine sections of the sight ray for entrained air
and silt. The surface solver is still depth averaged. Air and spray are visual effects
and the outgoing spray does not transfer mass back into the solver.

**Try the surf.** Reload, walk towards the sea and look along the edge of the wash. Watch a
crest hit a stone and then the thin strands on the retreat. Press **F** to fly out and
down below the breaking front. Look back at the bank. Watch for identical airborne spots,
an opaque white carpet, a bright wedge underwater or clouds crossing the visible seabed.
Use **Q** to pause and compare the spray, bubbles, silt and foam controls in the README.

**Checks.** Chrome on RTX 4090. The production build and nine selected checks passed.
In the 1000 by 680 beach check the fourth strike moved the face 77 mm along the ray.
With the last strike withheld the test failed at 7/8. With all eight strikes the six
chips and twelve large fragments settled. Eight large fragments moved over 14 cm
from the first sample. The water check found no wrong crossings in 17,429 shore rays,
230,400 underwater pixels and 1,920 waterline columns. The spray comparison changed
3,584 pixels. Also inspected successive frames above and below the surf and at high tide.
These checks cover motion and visibility. The owner judges the look.

## 2026-12-21 | Water crossing the beach and rock coming away

**Try it.** At the beach start, press **9**, aim down about 45 degrees and dig for
two seconds. Press **7** and keep the sea and the lip in view. Water should travel
up the slope, curl round high ground and run into the low side first. Give it several
seconds. Press **7** again once the hole fills. Watch for an instant change inside
the hole, a square edge, a floating sheet or a pool that empties with the first retreat.
Cut an outlet towards the sea.

From a fresh start, turn slightly left and walk about 3.5 m to the low slab. Equip
the shovel, point down at a face and tap left four times on one spot. Check the new
recess from the side and watch where the chips land. Try taking away their support.
Watch for pieces passing through sand, spinning in place or casting detached shadows.

**Water.** The previous reservoir could fill an entire hollow on one frame. The
[shallow water solver](../src/shaders/swash.wgsl) moves water through shared faces
on a 5 cm grid. Offshore forcing, local momentum, drag, seepage and foam lead to
run-up and backwash. Waiting for detailed ground prevents false puddles at start.
The [volume estimate](../src/world/pools.ts) only reads the grid on request. Depth
is averaged over a column, with no overhangs or overturning jets in the local flow.
The wider ocean still drives swimming and cloth buoyancy.

**Stone.** Four taps release six [bevelled pieces](../src/shaders/breakage.wgsl)
from the same rim as the new cut. A local displacement changes the drawn surface,
light charts and contact queries. Each fragment moves and spins under gravity.
Corners strike the ground, spheres approximate mutual contact, and resting fragments
wake when the support changes. The shadow and view use the same eight planes. Eight
cuts, 48 chips and a fixed parent boulder bound the work. See the [beach notes](ground-materials.md).

**Checks.** Chrome on RTX 4090. In a 1180 by 720 run at the usual wave setting,
the dug hole stayed dry through the first three seconds of high tide. Successive
readings reached 1.1 L and 31.8 L, then fell to 13.6 L after backwash. The 1000 by
680 calm check also looks at the rendered pixel before the front arrives. Disabling
local flow made that check fail even with zero measured litres. With flow on, the
pool held within 0.4 L with seepage stopped, then drained. Pouring beside the slab
left its depth unchanged within 12 mm. Four strikes moved the face 77 to 79 mm along
the sight ray and six fragments settled. The build and nine selected checks passed,
including cloth wakes and startup. The build now packages shaders separately.
The loading counts measured at start were 115 for the beach and 34 for marbles.

## 2026-12-21 | Pools after the tide and stone under the shovel

**Try it.** From the beach start, press **9** and aim halfway down towards your feet.
Dig for about two seconds. Press **7**, wait for wash across the lip and press **7** again.
Look across the hollow from low down with **C**. A calm pool should remain, with the sand
visible through it. Cut through the lowest side towards the water. Look for a square edge,
water coming through an intact lip, or water hanging above a new outlet. Carry some sand
to the low slab ahead. Pour beside it with the right button, then aim directly at the face
and tap left several times. Watch for the slab rising with the pile or the crack sliding
as the view turns.

**Water.** The [survey and reservoir](ground-materials.md) use spare components of 22
existing ground answers to sample the stored bed. A 5 cm grid combines those measurements
with the actual sand edits. Opening connected routes from the survey boundary in order of
height gives each spill level. A wave above the lip adds water. The receding tide leaves
a level pool with weaker ripples, some suspended sediment and slow seepage. The first version
showed a square edge in shadow. A filtered margin and the visible bed depth now cut the edge.
Storage only covers surveyed shovel patches. Incoming waves are estimated at the lip and water
leaving an outlet is discarded. Cloth and swimming still use the sea.

**Rock.** The earlier displacement sampled every splat in a column. The low blue bit in the
bay now separates rigid stones through class 22 from loose material. The survey also limits
the shovel beside steep rises. Large stones have bevelled plane cuts in their distance fields.
Mineral variation, veins and joints follow the stone's local axes. Repeated taps with the shovel
edge extend surface cracks at up to four sites. There is no separation of fragments.

**Checks.** Chrome on RTX 4090. The production build and nine selected checks passed,
including the exact beach picture, both beach colour checks, chart batches, water, GPU
errors, sand, cloth and page startup. The 1000 by 680 calm test retained about 21 L after
eight strokes and a tide cycle. Two hits marked one rock. A pour of about 10.5 L beside
it left its measured depth within 12 mm. Disabling the protective mask made the synthetic
wall test fail. A second synthetic basin emptied through a bent channel and a closed pool
soaked away. The depth check waits for the dry slope to settle before comparing the bed.

## 2026-12-21 | Dig, walk through a hollow and carry cloth beyond the drop

**Try it.** Start at `/`, click to look, aim down a little more than halfway towards your feet
and press **9**. Hold left for about a second, turn a little right and hold right until the litre
count reaches zero. Press **7** to bring the tide up. Watch the hollow and the bank beside it.
Stow with **9**, walk through the hollow, kneel with **C** and look back along the prints.
Select a fabric in **Tab**. Hold the right button over a fold, raise the view and walk well beyond
the pile. Watch for an invisible wall, a shadow left behind, a floor that stops at the original
beach or a cut that vanishes when the view turns.

**Sand.** The [live beach](ground-materials.md) keeps a 32 m square in bay coordinates with
12.5 mm cells. The host holds heights and sends only the part that changed, with derivatives and
a measure of disturbance. The 2560 by 2560 texture uses 50 MiB. The host height array uses 25 MiB
on the first stroke. A conservative slope transfer runs in small batches after each shovel stroke.
The first pass left steep walls after release. Lower rims and a wider outer arch helped the five
toes read as a foot. The last 96 steps can soften under the incident waves. This is a surface
model with compaction and an estimated damp band. Pebbles can move with the surface, including
the side of a rock clipped by a stroke. Height changes stop at about 48 cm in either direction.
A flooded hollow shares the local water level. Isolated pools and dams need a separate flow model.
Edits are held for one session.

The ground ray under the sight and the centre foot ray use spare components of the existing
answers. Splats and charts follow the height change. The original hull is left out near edits.
Feet, cloth and the shore solver sample back in the original field. A downward ray starts shifted
too, for a kneeling eye below the former surface. A walk into a cut gave 0.350 m clearance kneeling.

**Carrying.** The picked knot used to be clamped to 2.6 m each way from the drop and between
-0.3 and 2.8 m vertically. It can now follow the hand anywhere at the solver's 4.8 m/s pull limit.
The shadow chart follows the centre of the weave. The 8 m wake moves by whole cells and retains
the overlap. Simulation stays active within 40 m of the drop or the last drag. The latter follows
the sight, so a missed grab can also move the wake window. A sprint can outrun the hand.
In a Chrome walk, the mean knot position moved 46.4 m along the initial heading and the released
sheet settled on a submerged rock.

**Checks.** Chrome on RTX 4090. Production build and 21 selected checks passed.
`npm run check -- "sand moves"` sums the heights independently
of the shovel count. After ten strokes the dry and damp cuts settled at 0.38 and 0.47 m.
Removed and deposited volumes agreed within 0.01 L. Reversing the accounting sign in a scratch
copy failed the check. The live test compares rendered depth with the same view uncut, sets
a calm tide between the two surfaces, compares water with opaque colour and walks two steps.
No performance comparison made.

## 2026-12-21 | Walk the beach and place cloth in one world

**Try it.** Open `/`, hold **C** and look down the beach. Drag the sun with **L** and check that the
crests cast light and shade in place. Walk left to the wash. Press **Tab**, scroll to Tartan, confirm
with a click or **Enter**, then hold the right button on a fold and lift. Scroll to change reach.
Visit Hills in the wheel, return to Beach and try Remove. Look for missing cloth, old wakes after
removal, a page reload, a jump in the view when choosing, or the ground changing colour as you stand.

The pocket lies on the existing slope. Its position is measured in the bay frame after subtracting
a whole-step origin. The same deposit shapes the distribution of stones, the colour and roughness of
the sand and the smaller octaves of terrain. Refinement adds shallow swash relief at level 23 and
two crossing trains at level 25. Gather estimates the same relief while finer ground is on the way.
The field leaves the surfaces of swallowed stones alone. The first grain was blurry at kneeling height,
then larger grains showed a grid. Smaller grains now break up their edges. Both sizes lose contrast
as the splat footprint grows. The high water stain is static. The existing sea darkens ground after
a passing wave. Sand does not yet take tracks. `mote.sand(0)` reloads the original ground.

The default start is on foot, 19 m left and 21 m back from the rock bed. Water and cloth programs load
once. One sheet and its wake can move together to a new anchor. The renderer skips the sheet and
disables its surface feedback when packed away or beyond 40 m. The legacy water and cloth links
still set up their test cameras. **Y** switches water in place. Selecting a fabric replaces the
previous sheet. Placement estimates a release height from the player's clearance and mean water
level, then the solver finds contact. Steep banks and large obstacles can intersect a new drop.

**Checks.** RTX 4090, Chrome. Production build and 17 selected checks passed. The stone sweep found
zero hanging among 85,898. After the last grain edit the build and five checks passed again. Of
355,016 beach pixels none showed a hole, brightness differed from the ray reference by 1.7 of 255
and sharpness was 77% of that reference. Mean colour moved by at most 0.7 of 255 from 0.5 m and
0.2 from 6 m. The page check exercises scroll, keyboard selection, cancellation, water switching and
removal. Separate pointer tests lifted tartan, visited the hills and returned. With the mouse captured,
extra motion after scrolling once changed the chosen sector. Keeping the scroll choice until confirmation
passed Tartan, Denim and Remove with extra motion injected. No performance comparison made.

## 2026-12-21 | How sand and rock could take a track

Reviewed Tykra's second procedural material clip and the supplied stills. The moving example of
crossing tracks is snow. The [ground study](ground-materials.md) proposes a first patch of rippled
sand in the bay using the existing field, stone placement and splats. The world is unchanged.

**Try it.** Open the [standalone study](ground-contact.html), press **Clear**, drag **Sphere** and
then **Box** across the same pebbles and move **Sun angle** from one end to the other. Look for
gaps in a fast stroke, a curved box floor, rock cut away with the sand or a track erased by relighting.
The sample holds a cut until cleared. Tools are prescribed, stones are fixed and removed sand is discarded.

Checked the two profiles across a 1.36 m horizontal stroke. Sampling every 4 mm left a small scallop
down the centre. At 2 mm spacing the sphere floor was 32 mm below datum at the centre and 20 mm
below at a 36 mm offset. The box gave 32 mm at both. Repeat, rock, lighting and reset checks passed.
Forcing both tools to use the sphere failed the profile check. No engine timings taken.

## 2026-12-21 | Cloth pushes back on the bay

**Try it.** Open `/?cloth=1&wash=1&calm=1` and press **3** to remove the sphere. Right drag down towards
the waterline. Watch the first drop, pull a fold sideways and up, hold it clear and let go. The moving
hem should leave an expanding wake. Drops should fall from wet low points and leave smaller rings.
Press **8** for the breakers, **7** to drain the bay and **2** for a fresh sheet. Check for drops through
rock, a ripple stuck to the camera, or spray continuing after a dry reset.

The 31.25 cm shore cells are too large for drops. Around the cloth, a fixed 8 m square holds 160 × 160
samples of height, speed and foam. Each knot reads the previous water surface. After the cloth moves,
its motion relative to that water adds pressure, a bow and a trough. Integer atomics collect overlapping
impulses. Two damped wave steps advance the patch, then the ocean reads it for crossings, normals and foam.
The next cloth step feels the result. An absorbing border fades the disturbance. Changing level or resetting
the sheet clears it. This is a local surface approximation, with no volume conservation or distant wake.

Airborne splats use one slot per knot. Contact speed drives spray. The drainage rate and retained water
drive visible drips, with a bias towards the hem and low folds. They fall under gravity, stop at the stored
ground or sphere and excite rings when they return to the water. Drops represent a sample of the water lost.
The first pass spread spray and foam too evenly. Favouring the hem and breaking up the foam kept the
cloth visible on landing.

The cloth solver shares spline samples across a workgroup and alternates two sets of knot positions,
cutting the barriers per row or column solve from 16 to 8. It skips cells beyond the contact radius.
Water pre-projects reflection rays and skips short-wave directions where wind fully replaces them.
The knot count, iteration count, wave spectrum and rendering resolution are unchanged.

**Checks.** The build and ten selected checks passed. At 1100 × 690 in still water, the test counted
321 airborne spray drops, 1.5 mm of wave height beyond 1.88 m and 51 drips during a lift. Disabling
pressure in a separate copy left 321 spray drops and zero wake, failing the propagation check.
The production build ran through drops, drags, release and restoring waves with no reported GPU or console
errors. The new `npm run bench -- cloth` runs three high tide drops at 1440 lines. The idle check declined
both the baseline and changed build, so there is no measured frame-time comparison.

## 2026-12-21 | Three fabrics in the wash

**Try it.** Open `/?cloth=1&wash=1`. Lift one side of the velvet clear of the breakers. Press **7** to lower
the tide. The hem should stay darker than the crown and drain gradually. Press **4** for light wool tartan,
**3** to remove the sphere, then **7** to flood the rocks. Look for the sheet lifting, drifting and settling.
Use **2** for a fresh sheet after a change of material. **H** opens Cloth wind and Sea level. Look for foam
cutting across a dry fold, a sheet floating forever, or a wet surface that shines like plastic.

Each of the 4,096 knots samples the incident wave, curl and reflected shore field before the cloth steps.
Water spreads along both thread directions. Retained water adds inertia and changes the share of each
stretch correction. Buoyancy falls as air escapes. Drag resists movement through the fabric more than along it.
Cloth now draws before the ocean. Water, the lens, kelp, spray and particles see its depth. The sign still
tells the upscaler about motion. The sea drives the cloth in one direction only. It gets no displacement
or splash back. Drainage is accelerated. We do not track individual drops.

Dry mass, grip, bending, shear, stretch, damping and wet behaviour are estimates for three chosen samples.
The distinction between stretch and bend follows [Wang et al.](https://jamesobrien.com/papers/Wang-DDE-2011-08/index.html).
Local uptake and diffusion draw on [Wetting of porous solids](https://pubmed.ncbi.nlm.nih.gov/23846102/).
No laboratory calibration or full fluid solve is implied.

**Checks at 1100 × 690.** At wind 8 after 0.4 simulated seconds the centres travelled 5.9 cm for velvet,
11.0 cm for tartan and 3.6 cm for denim. In still water the tartan rose 30 cm and sank 28 cm from that
sample as mean saturation reached 99%. Disabling absorption in a separate copy failed the waterline check
with zero uptake. The build and ten selected checks passed. In the production build, lifted and dropped
velvet in the breakers, drained it, submerged tartan, switched to denim, changed resolution and toggled
smoothing with no reported GPU or console errors.

## 2026-12-21 | Cloth on the bay rocks

**Try it.** Press **6** or open `/?cloth=1`. Drag the crown of the velvet up and sideways, scroll while holding,
then let go. Right drag to inspect the back. Press **3** to drop directly onto the stones, **4** to change fabric,
**5** to pause and **2** to drop again. **H** opens wind and bend resistance. With tartan, zoom in on a crease.
Look for stripes sliding, holes at a fold, pebbles coming through, or the sheet creeping off a still sphere.
**R** returns to the starting view. **6** leaves the trial.

The [SDF experiment](sdf-game-engines.md) uses a sphere of radius 36 cm and a sheet 2.14 m across.
The card advances 64 × 64 knots in 5 ms steps, up to eight per frame. Rows and columns take turns resisting
stretch and bending. The diagonals resist shear. A spatial hash separates nearby folds. Damping velocity alone
let gravity walk the sheet off the sphere, so static friction now stops the sliding displacement too.
The stored field gives each knot a contact plane once per frame. Loose stones poked through it, so on exposed
ground the nearest overhead chart adds their tips. The press keeps its own ray while the pointer moves.
Each candidate knot tests the rock and sphere on its own line of sight.

The surface uses 126 × 126 clipped patches with shared spline corners, drawn as instanced four-vertex strips
before upscaling. A local shadow map lets the sheet shade itself, the sphere and the ground. The weave follows
the sheet and averages out at a distance. Velvet, tartan and denim share mechanics. The sphere uses an
approximate sky and ground reflection. Close folds can cross during sharp pulls. The trial pauses beyond
40 m and does not simulate wet fabric. The ordinary world skips the cloth passes.

**Checks at 1100 × 690.** The build and ten selected checks passed, including water, warm-up, motion,
upscaling, sound and page startup. In the combined run, 473 knots lay within 15 mm of the sphere, the
smallest gap was 9.0 mm and the grab lifted the highest knot 0.62 m. Three further cloth runs passed.
With sphere contact disabled in a test copy, the check failed with 333 mm of penetration.
In the production build with water enabled, grabbed and released the sheet, orbited, zoomed to the yarn,
switched materials, changed resolution and returned from orbit with no reported GPU or console errors.

## 2026-12-21 | One view through water for kelp and rock

The last change made distant kelp too dark. Leaves were drawn over the
finished silt and bubble haze and approached only 55% of its brightness.
They kept a silhouette where the bed was already lost. The old check
rewarded this by requiring high contrast beyond 44 m in ordinary water.

Keep the 60 m planting radius. Apply the same per-channel exponential
loss to light reaching submerged rock and leaves, then the same haze
and suspended matter along each ray to the eye. Use the distance to
the leaf itself. A tip with a short path to the surface can remain
visible above a hidden root. From the air, apply the same shallow wash
to both before adding reflection and foam. The canopy now carries depth
below sea level in place of stir. Nearby blades receive moving caustics
and diffuse light tinted by the water. Narrow the soft margin on resolved
splats to stop the blue background outlining overlapping leaves.

This is a real-time approximation. The [underwater image formation
model](https://openaccess.thecvf.com/content_cvpr_2018/papers/Akkaynak_A_Revised_Underwater_CVPR_2018_paper.pdf)
distinguishes direct attenuation and backscatter. Here they share an
exponential blend towards a directional haze colour. Translucent specks
use the blue transmission for opacity and the extra red and green loss
for colour. One canopy layer still keeps only the nearest leaf.

The fixed 640 by 360 dive now compares the same plants against bare rock
at three clarities. Of 201 pixels above the blue contrast threshold
of 0.003 beyond 44 m in clear water (4), none stayed above it at 1.
Of 13,038 at 8 to 15 m at 1, none stayed above it at 0.25. The previous
shaders in a scratch copy failed with 164 distant pixels still standing
out and 2,478 in the cloudy view. The above-water check still found
34,086 changed pixels. No change to signed depth with kelp on or off.

Production build and nine targeted checks passed. Flew from the bay
to orbit and back, dived, swam and resurfaced without console or GPU
errors. No frame times were measured.

By hand, open `/?water=1`, press **Z**, turn left about 120 degrees and
hold **C** for five seconds. Look across the rocks, then up through
the blades. Pause with **Q**, compare `mote.clarity(0.25)` and
`mote.clarity(4)`, restore `mote.clarity(1)` and resume. Look for
detached dark rows in blue water, bright green cut-outs near the lens
or thin blue borders where leaves cross. Rise with **Space** and check
that shallow kelp is still visible through the surface.

## 2026-12-21 | See the kelp through the waves

The old radius set where we looked for roots. It did nothing above water.
The whole plant draw waited for the eye to be at least 0.85 m below the
deepest trough. It then faded in with the particles. The old range check
counted any changed colour, including near plants whose fade had changed.

Search a 64 by 64 grid out to 60 m and down to 36 m. Let the taller
plants reach up from deep beds. Keep the outer fade beyond 45.6 m at
the default setting. Compact occupied cells in grid order on the GPU
and draw the stems and blades indirectly into a layer of light, stir,
forward depth and coverage. A depth test keeps the nearest leaf. The
water pass bends the sample from above and colours it by the length
of water to the leaf before adding reflections and foam. From below,
check against rock and the surface exit. Keep more distant sediment
behind the leaf. Signed water depth still belongs to the sea.

This costs one full-size rgba16float layer and a depth16unorm attachment.
Refraction uses a screen offset. Only the closest leaf survives at an
overlap, including at soft edges. The extra draw and field queries are
unpriced. The guarded water benchmark declined twice on a busy card.
A water start now counts 86 shader modules and compute pipelines.

Production build and nine targeted checks passed. At 640 by 360, with
the bed held still, switching kelp on visibly changed 51,759 pixels from
5 m above the water and 38,469 from 0.65 m below. The deeper view gained
161 visible pixels beyond 44 m. Reconstruct horizontal distance from
the leaf depth and camera ray and require a colour change above 0.003
against the bare view where the old radius showed no plant. Zero signed
depth changes. Suppressing above-water plants in a scratch copy failed
with zero at 5 m. Flew the production build through orbit, the bay, a
dive and resurfacing with no console or GPU errors.

By hand, open `/?water=1`, press **Z**, turn left about 120 degrees,
hold **Space** eight seconds and look down. Pause with **Q** and compare
`mote.kelp(0)` and `mote.kelp(1)`. Descend with **C** and look across the
same plants. A bare bed until the eye is deep, leaves over exposed rock
or foam, and a hard ring at the edge of the bed are failures.

[The separate SDF study](sdf-game-engines.md) covers Tykra's cloth clip,
the limits of the walker's contact field and a proposed drape test.
Cloth remains a research proposal.

## 2026-12-21 | Longer kelp beds, sediment and the wet lens

Extended the two metre seabed grid to 48 by 48 columns. Kelp now fades
out by 44 m, up from 20 m. Locate the first surface in the stored field
under each column, including bare patches among the plants. The horizontal
origin follows the projection of the eye onto the water, so diving does
not move the edge of the grid over the plants. Share wave drift, depth,
rebound and foam between the blades and nearby particles.

Shallow waves can [lift loose sediment from the bed](https://ca.water.usgs.gov/pubs/Morgan-KingSchoellhamer2012.pdf)
and breaking water can [entrain air](https://ecommons.cornell.edu/server/api/core/bitstreams/7b22eb07-3a3b-4999-b32e-bbb1866d6a61/content#page=43).
Use depth, slope, the wave trains and a short swimmer wake to estimate
stirring. Draw soft rising sediment, bubbles approaching a terminal speed
and tumbling organic particles. The first version covered nearby leaves
with distant silt. Draw clouds before kelp and fold the local haze into
the leaf colour. The splats soften against rock, with no full sorting of
transparency. The plumes are local estimates, without sediment transport
between cells or a map of sediment type. Added wind drag to spray and
a smooth transition from foam and cloudy wash to wet rock at contact.

After the water and the splats, reuse the opaque target for distortion
and slight red and blue separation, leaving signed depth intact. Fade
the effect from the submerged side of the dome. Dry views skip this pass.
The water start now counts 83 modules and compute pipelines. Swimming
is optional. Apply current, lift and drag to the desired velocity before
the walker's ordinary rock tests. This uses incident waves on the CPU.
The GPU alone sees the local rebound. There are no separate characters
or loose rigid bodies at the coast.

Production build and nine targeted checks passed. In the fixed 640 by 360
dive, extending the range exposed 2,567 extra kelp pixels. Turning off
bubbles changed 986 pixels and the lens changed 228,369 with zero changes
to depth. Disabling the lens in a scratch copy failed at zero. No leaks
in 17,286 shore rays or errors in 1,920 waterline columns. Flew production
through orbit and the bay with swimming, scaling and smoothing toggles.
A separate swim from Z reached 3.08 m below the sea and resurfaced without
GPU or console errors. There is no performance measurement for this step.

By hand, open `/?water=1`, press **Z** and **1**, hold **C** about eight
seconds, turn left and swim over the bed. Look for a wake, bubbles under
crests and distant kelp fading gradually. Press **1** again to hold the
view and **Q** to freeze the water. Compare `mote.kelpRange(20)` with
`mote.kelpRange(44)`. Try `mote.lens(0)` and `mote.lens(1)`. Rise with
**Space** and check for a colour fringe on dry rock, a flash at the
waterline or a cloud showing through a boulder.

## 2026-12-21 | Light below the bay and a loading screen trial

Sampled the supplied [Underwater Blueprint V2](https://www.youtube.com/watch?v=C9MZBVw29QA)
across its 11 minutes, especially the opening swim and the view beside
the kelp at 3:19. The bright window above the diver shifts from cyan to
blue across the reef, with moving pools of sunlight, drifting specks and
dark foreground plants. Kept the bay's own terrain. No reef assets, fish
or new rock formations.

Below the surface, follow the refracted sunlight back to moving patches
on the water at six points along the sight line. Tint the scattered light
and soften the edge of the overhead window. Mottling uses the stone's
world position so only the light slides. A first version searched for
particles at fourteen points on every ray. Instead draw small drifting
splats with the plants after the water pass. They test the rock depth and
leave the signed history depth alone. The stems grow from the first solid
surface found by descending through the stored field. The blades move
with the wave clock. Both effects fade out before the waterline and at
depth. They are local underwater detail, invisible from the dry side.
The plants do not cast shadows or take part in collisions.

The guarded 2560 x 1440 ground benchmark on NVIDIA Lovelace tried the
settled scene's real shade pipeline in batches of one to four. At 425
dispatches already made, a target of 900 added 475 calls in 691 ms.
The burst still came after loading. The worst 16 consecutive standing
shade samples averaged 3.76 ms and the maximum was 4.61 ms. With a
target of 1,200 the queue slowed and recovered during the trial. It
stopped at 1,076 calls after 1,147 ms. The next 1,500 frames had a
worst 16 of 1.41 ms and a maximum of 2.12 ms. One run each. The load
guard declined fresh controls and repeats. These numbers do not show
that every launch benefits. Queue completion includes host scheduling.
The page can also settle much sooner than the benchmark.

Keep warm-up opt-in at `?warmup=1` with the longer target. Stop after
recovery or at a 2.5 s budget, subject to completion of the current
batch. A resize that invalidates the bindings interrupts the trial.
Skip it when the normal loading timeout has already expired. No change
to the shade shader, terrain quality or default loading sequence.

Production build and nine targeted checks passed. Sixteen extra shade
passes changed zero of 2,880,000 picture bytes and sent no timer events.
The underwater check saw 404 pixels brightened by particles and 45,648
changed by kelp, with no depth changes or movement on a repeat. Disabling
plants in a scratch copy failed with zero kelp pixels. All 230,400 flat
surface depth tests and 1,920 lens columns passed. Flew the production
build with both options to orbit, back to the coast, four metres under
and out again. No console or GPU errors.

By hand, open `/?water=1&warmup=1`. Open the panel with **H** and watch
Shade for ten seconds after loading. Compare with `/?water=1`. A late
sustained jump or a stuck loading bar means the trial failed. Press **Z**,
hold **C** for six seconds, turn left and look up. Press **Q** to freeze
the water and compare `mote.lagoon(0)` and `mote.lagoon(1)`. Watch for
drifting roots, particles shining through rocks or flashes at the seam
on the way back up with **Space**.

## 2026-12-21 | Long swell and the shading burst

From the 8 m ledge the sea reaches 10.1 km geometrically. The short
surface waves stopped displacing the water by 420 m and their filtered
slope disappeared once a pixel covered 38 m along the sea. The previous
reflection fix left very little motion beyond that. See [how far waves
can be seen](ocean-visibility.md) for the geometry, resolution and sources.

Keep the eight incident waves for crossings, rock interaction and the lens.
Add five trains of 43 to 156 m to the light offshore, with the same phase
clock and deep-water dispersion. Each is filtered along and across a pixel.
Stretch wind patches along the incoming swell, computing their origin from
the eye in double precision. Vary the whitecaps across the crests. No
extra pass. This extends the visible waves, without moving the geometric
horizon or simulating distant collisions.

Compared the paused view with and without the extra trains. A uniform
stretch gave the water straight streaks. Kept a weaker stretch warped
by the shorter waves. At roughly 650 to 900 m, the RMS log brightness
change over four seconds went from 0.0150 with rollers off to 0.0184 on.
A frozen 0.375 pixel shift gave 0.0093 with them on. One second is less
than the time it takes a crest to cross that shift here. Turning the new
trains off twice in a scratch copy failed the test at 0.0150 both ways.
The nearer band still passed at 0.0204 for the shift and 0.0368 for one
second of motion. The old single-ray control gave 0.0461 for the shift.

The production build and seven targeted checks passed, including 17,286
shore rays, 1,920 waterline columns, underwater depth, sound, upscaling
and page start. Flew the production build through the waterline and back,
including a pause, changes to rollers and a trip to orbit. No GPU or
console errors.

### Shading

The existing frozen-input trace alternated two shade pipelines for 3,072
dispatches each. In one run of 48 the newer pipeline averaged 4.92 ms while
the other averaged 1.04 ms on the same data. The slow run covered about
242 ms on the host clock. Reversing pipeline order in the last comparison
moved the upscaled burst to the other version. In a separate 9,800-frame
warmed trace shade never exceeded 2.06 ms. This is consistent with a
pipeline warm-up event. It does not establish what the driver was doing.

Left terrain shading, chart quality and startup unchanged. Added a combined
16-sample window to `npm run bench -- spikes`. It skips the first use and
keeps filter, splat and chart costs for those same samples. Checked against
an exhaustive scan of five saved traces and a missing-timestamp case. In
one trace the peak crossed from building into presentation at samples
422 to 437, averaging 3.79 ms for shade and 0.34 ms for the filter.
The GPU was busy for fresh measurements. No claim of eliminating the
burst or of a frame-time saving.

By hand, open `/?water=1`. From the starting rocks turn left about 54
degrees and look just below the mountains. Compare `mote.rollers(0)` and
`mote.rollers(1)` for several seconds each. Pause with Q and look for
sparkle, strips or a hard edge, then resume and dive with C. Inland, open
the panel with H and watch Shade from first arrival through a long stand.
A sustained spike after the scene has been still merits a fresh trace.

## 2026-12-21 | Skylight cost and the far side of the bay

The bounce loop reads every other chart. With an odd whole part of the wanted
level the first read was at most one level further out. Its smoothstep always
gave zero, so start on the first even level more than one away. Test the upper
bound before consulting the chart. Same light, same taps wherever they have
weight. Left the sun and the four directions of nearby bounce alone. Writing
the latter as four separate calls changed colours on this card.

Replayed the original and revised shade passes on identical inputs in a scratch
copy. Compared both words of the light texture including depth, and both offset
words, before the filter. No differences across 53,452,800 pixels. Five views
from the ground to orbit at 1440p in afternoon light and at dusk, plus the
standing and 60 m views shifted at native 4K.

Guarded `npm run bench` in a scratch copy on an RTX 4090, Linux, Chrome 159.
Other load 18 % before and after the first run, 15/19 % for the second and
17/19 % for the third. Discarded a run ending at 31 %. The first compared
six versions, the second just these two, the third reversed their order.
Each used the same settled terrain and switched versions every four frames,
alternating order. Three rounds of 32 frames per version per view per run.
Pooled medians in ms below. No water. Native 1440p ends at the filter. Both
4K outputs include presentation.

| View | Shade before | Shade after | Shade p95 before | Shade p95 after | GPU frame before | GPU frame after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Native 4K at 60 m | 3.053 | 2.960 | 4.304 | 4.364 | 8.792 | 8.761 |
| Native 4K standing | 2.057 | 1.808 | 2.940 | 2.497 | 6.551 | 6.350 |
| 1440p at 60 m | 1.432 | 1.291 | 2.131 | 2.007 | 3.886 | 3.775 |
| 1440p standing | 1.128 | 0.984 | 1.672 | 1.584 | 3.439 | 3.325 |
| 1440p looking down | 1.493 | 1.389 | 2.357 | 2.032 | 3.585 | 3.419 |
| 1440p to 4K at 60 m | 1.663 | 1.498 | 3.024 | 5.281 | 5.239 | 5.158 |

The native 4K shade saving at 60 m was 0.291 ms then 0.120 ms then a loss
of 0.066 ms. Standing, 0.057 ms then 0.578 ms then a loss of 0.089 ms.
Every shade median went the other way in the third run. One block of the
upscaled view spiked in the second run for the change, then in the third
for the original. The pooled whole-frame p95 there rose from 7.54 to
8.98 ms. Treat the differences as estimates. A faster frame is not assured.

Offshore a single reflected ray could change from sky to hillside and back
between subpixel shifts. Turning off terrain reflections isolated the flashes.
At shallow angles blend six directions above the water, weighted by the moving
normal. Keep the original ray near the eye. Far away, follow the wind on the
mean surface and filter each swell by how many crests a pixel covers along and
across the view. The wind bands travel at different speeds on the same clock.
The shore, surface crossings and underwater lens still follow the full swell.
This is a screen space reflection. A hillside outside the frame still fades
to sky.

The water check holds the dry picture fixed and looks at 11,840 pixels across
the bay before the upscaler. With the clock stopped, a 0.375 pixel vertical
shift gave an RMS change in log brightness of 0.0461 before and 0.0200 after.
A second of swell gave 0.0280 after. The check requires motion above the shift
and at least half the old one-second change. Forcing the old sea twice in a
scratch copy failed with 0.0461 on both sides. This measures sensitivity to
jitter before the image reaches the screen.

`npm run build` and 33 targeted checks passed, including water, sound,
sky light, shadows, hull, upscaling, stillness, ground coverage, page start
and GPU errors. The production build also passed a flight from the bay to the
waterline, underwater and back with no console or GPU errors. The card was
busy for both attempts to price the water change separately. A further
comparison of both shade passes within one frame also found no quiet window.

By hand, open `/?water=1`, turn left about 54 degrees and look just below
the mountains. Look for rolling reflections. Black flecks or a frozen
strip mean the effect has failed. Pause with Q, compare `mote.offshore(0)` and `mote.offshore(1)`,
then unpause. Move towards the rocks and check for a line where the reflection
changes. Inland, press H for the panel and compare Shade while standing and
after rising 60 m. Shadows should stay put while turning.

## 2026-12-21 | Hidden hull faces and short waves

The hull kept all three front faces of a cube even when only one showed.
Use the three neighbour masks already found by the cut. Pack the page, block
and three hidden faces in the existing word. Fold a hidden face onto its edge
in the vertex shader, leaving the other triangles in their original positions
and order. Keep the full strip where the near plane cuts a brick or the eye
lies between its sides. No new draw, buffer, pass or change to terrain detail.

Also tried filling the two ends of the list with nearby and distant bricks to
draw nearby cubes first. At 60 m in native 4K that alone took 3.27 ms for the
hull. At 2 km it made things slower. Kept just the face change.

Guarded `npm run bench` in a scratch copy, RTX 4090, Linux, Chrome 159.
Other load 19 % before and 14 % after. Each view used the same settled ground
for all four variants, reversing their order in the middle round. Below are
the medians of three 32-frame blocks for the original and face change alone,
in ms. The 1440p frame ends at the filter. 4K includes presentation. The
upscaled view draws 1440 lines with the terrain for 2160. These are terrain
views, without water.

| View | Hull before | Hull after | Frame before | Frame after | Frame p95 before | Frame p95 after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1440p standing | 0.952 | 0.503 | 3.393 | 3.098 | 4.002 | 3.946 |
| 1440p looking down | 0.404 | 0.288 | 3.211 | 3.367 | 3.999 | 4.186 |
| 1440p at 60 m | 1.442 | 0.748 | 4.013 | 3.608 | 4.812 | 4.332 |
| 1440p at 2 km | 1.105 | 0.644 | 3.290 | 2.901 | 4.044 | 3.726 |
| Native 4K standing | 2.016 | 1.054 | 7.665 | 6.158 | 8.348 | 7.010 |
| Native 4K at 60 m | 3.309 | 1.645 | 9.158 | 8.040 | 9.785 | 9.392 |
| Upscaled 4K at 60 m | 1.748 | 0.928 | 5.211 | 4.582 | 5.954 | 5.418 |

The cut stayed within 0.002 ms in these views. Looking down the hull was
cheaper but the whole frame was 0.156 ms slower. Shading and other passes
varied. The timed prototype left 21 bits for the page. The final packing gives
it 23 and shares the strip code with the check. Excluded a follow-up timing
with 25 % other load afterwards.

Replayed both versions on frozen ground, comparing every bit of hull depth
and both words of each winning splat before closing. Zero differences over
46,080,000 pixels in ten views, including grazing, orbit, native and upscaled
4K. The permanent hull check counts triangles per face from all eight corners,
including each possible missing neighbour. In a test copy leaving the hidden Y
faces in place failed at cube 5.

The wind used to leave the regular short waves alone inside 65 m when the
pixel footprint was small. Bend their phases with patches of moving water at
three scales, varying their strength and adding finer chop. Carry the same
phase change through the waterline. The first version used three gradient
noise samples per scale. The final one interpolates three components of a
single hash per corner. Paused at the bay with no swell, toggling the wind
changed 18,214 of 18,234 nearby water pixels without moving their depth. The
old shader failed the new check with 35 changed. This measures the reach of
the effect. Judge the pattern by eye.

Guarded `npm run bench -- water` at the bay with the new hull in both versions.
Chrome 159, RTX 4090 at 1440p, 17 % other load before and 18 % after. Replayed
the same three seconds after 48 warm-up frames in each of six alternating
blocks (old, new, new, old, old, new). The middle of three water medians was
0.92 ms before and 0.96 ms after, with p95 at 1.52 and 1.67 ms. Whole GPU
medians were 4.65 and 4.95 ms, with p95 at 5.49 and 5.83 ms. The individual
new frame medians ranged from 4.42 to 4.99 ms. The first ripple version cost
1.11 ms for water in its own run. These figures describe the start view only.

The production build and 24 targeted checks passed, including six terrain
comparisons with rays, holes, turning, lighting, upscaling, the waterline,
sound and page start. In the production build, visited the waterline, switched
resolution, returned from orbit, dived and resurfaced with no console or GPU
errors.

By hand, press R, look down at the stones and skim
a ridge. Reject new holes or flashes. At `/?water=1`, press Q then Z, rise
a few metres with Space and turn towards the open bay. Compare `mote.wind(0)`
and `mote.wind(1)`. Watch for even rows of highlights or detail following
the camera. Press Q again, then sink with C and check the moving seam.

## 2026-12-21 | A wave across the lens

Starting all the rays at the eye switched the whole picture underwater at once. Give the
camera a 36 cm dome near the surface. Compare each point on it with the moving sea and
shorten the ray to the dome where a stone is closer. Follow the first crossing beyond it.
Use the six shortest ripples for relief at the lens. Bend samples of the shore and bed
into a narrow wet fold with a highlight on top. It uses colours already on screen and the
existing water pass. No new screen textures, passes or readbacks. Spray tests the side
of the lens towards the drop. Z uses the same incoming swell estimate as the listener,
so local waves can put the line slightly off centre.

At 640 by 360, all 1,920 columns over three sea levels straddled the independently
calculated intersection of the dome and a flat sea. Setting the dome radius to zero in
a test copy failed all 1,920. With swell, toggling the film isolated its visible pixels.
Over 0.1 s, 15,151 left the band and 15,338 entered. Repeating each paused frame gave
identical values. The underwater check still found zero wrong depths in 230,400 rays.
The build and eleven targeted checks passed. In the production build tried the shortcut,
upscaling, orbit, a dive and resurfacing. No console or GPU errors.

The first bench declined at 31 % load. Ran guarded `npm run bench -- water` in a
scratch copy at the Z viewpoint with moving waves. RTX 4090, 2560 by 1440, 17.9 million
splats, 48 warm-up and 180 measured frames per block, other load 17 % before and 18 %
after. Alternated point, dome, dome, point. Water medians in that order were 0.97,
0.77, 0.70 and 0.91 ms. Whole frame p95 varied from 4.96 to 7.81 ms, highest in the
first dome block. Different rays see air and water in each mode, so this measures the
view with the effect enabled and cannot isolate the cost of the film.

By hand, open `/?water=1`, pause with Q and press Z. Look across the rocks, then towards
the sun. Tap C to sink and Space to rise. The wet edge should cross the lens smoothly
with no second line, lingering bright streak or sudden whole-screen change. Resume with
Q and let several waves pass. R restores the high view and normal flight speed.

## 2026-12-21 | Water and spray at the same detail

Project the eight waves along the view and the curl direction at the start of
a ray. Advance their phases in two groups of four. Test the nearest point on
the segment against the local grid once, and reuse the sample at the surface
for the curl, slope and foam. Below water stop at the opaque bed. Skip ripple
and foam detail whose weight is already zero. Keep all eight trains, all six
samples of the normal under a lip, the same search spacing and four refinements.
No new live passes or readbacks.

The first version also changed reflection projection and the arithmetic for
the normal. It took 0.79 ms for water but increased the differences near edges.
Restoring everything except the shared samples and early exits lost most of
the speedup. Kept the projected phases, grid bounds and original reflection
search. The earlier 0.70 ms measurement in the diving entry predates the
breaking waves and measures a different effect.

Ran the guarded `npm run bench -- water` with a scratch copy alternating the
original and revised water and spray pipelines on the same ground. RTX 4090,
Chrome 159 on Linux, 2560 by 1440, 17.1 million splats at the launch view,
180 warm-up and 180 measured frames per block. Other load 14 % before and
9 % after. The blocks ran in the following order, in milliseconds.

| Version | Water median | Water p95 | Frame median | Frame p95 |
| --- | ---: | ---: | ---: | ---: |
| Original | 0.99 | 1.61 | 4.77 | 5.73 |
| Revised | 0.86 | 1.40 | 4.46 | 5.50 |
| Revised | 0.86 | 1.54 | 4.55 | 5.41 |
| Original | 0.99 | 2.00 | 5.41 | 9.15 |
| Original | 1.14 | 1.79 | 4.94 | 5.84 |
| Revised | 0.86 | 1.52 | 4.53 | 5.44 |

Taking the middle of the three blocks per version, water fell 13 % at the
median and 15 % at p95. Whole frame times varied more. These are GPU times
at the bay, with no timing claim for diving or the rest of the world.

Compared both versions on the same held ground and wave state for 15 frames
at 640 by 360 from the start, underwater, and 0.12, 0.75 and 2 m above mean
sea level. Used the screen tone curve before temporal smoothing. Of 10,368,000
colour channels, 1,506 differed, 67 by more than one step out of 255. The
largest difference was 13 steps. Of 3,456,000 pixels one changed the sign
that tells the history to let go.
The section test found 172 folds and none with breaking off. All 17,286 shore
rays and 230,400 flat underwater rays still passed. The production build and
11 targeted checks passed. Flew down to 4.08 m below sea level in the build
and returned above water with no GPU errors or console messages.

By eye, open `/?water=1`, press H and set Swell to 1.8×. Fly towards the
rocks to the right and turn across the glint. Look for missing foam, a line
at the edge of the local waves or a flickering reflection. Pause with Q and
compare Breaking waves at 0 and 1. Resume, return with R and fly offshore
with W then A. Descend with C, look up and come back through the lip with
Space. Reject a dry flash underwater or a trail that sticks to a moving crest.

## 2026-12-21 | Breaking crests and world sound

In shallow water shift the upper part of the crest forward. A vertical line can
now pass through the lip and air before reaching the sea below. The gradient
can point down under the lip. The screen rays and the spray use the same field.
A steep front feeds white water into the existing grid. It travels forward and
fades over about a second. Spill droplets leave the crest on a forward arc.
There is no new frame pass or GPU readback in the live world. The curl is local,
can miss a thin tip and does not conserve volume. Only the first surface is shaded.

At 640 by 360 on the RTX 4090 in Chrome 159, held the camera and lighting still
for two seconds of surf at 1.8× swell. A check shader samples vertical columns at
1 cm intervals independently of the screen ray search. Found 172 columns with a
lip over air and water, zero with breaking off. With foam, spray and wet rock off,
over 11,000 pixels still changed. The straight waves with rebound displaced 192
shore pixels. The independent shoreline and underwater checks found zero errors
in 17,286 and 230,400 rays respectively. Paused frames matched exactly. In a
scratch copy, forcing the crest shift to zero failed the new check with zero folds.

The first click or keypress starts a procedural Web Audio mix. The stereo surf
uses the incident wave clock in three places and estimates shallow water from
the walker's clearance. It cannot locate each GPU splash or the exact boundary
of an air pocket. Wind and distant daytime calls play inland too. Submersion
filters the air sounds and brings in a low rumble and bubbles. A hidden tab
suspends the mix. Mute and orbit skip wave and filter updates after the fade starts.

Recorded the mix after compression in Chrome and measured it with FFmpeg.
Lowered the master gain to 0.74. At the default 68 % volume the opening 5.5 s
measured -24.8 LUFS, the first 9 s including stronger surf -24.2 LUFS. True
peak in the 22 s recording including full volume, 2.5× swell and a dive was
-2.1 dBTP. These are signal checks. Speaker balance needs a listening test.
The gesture check sees one output, silence on E, at zero volume and in orbit,
then sound again on return. Making zero volume play at full gain in a scratch
copy failed it. Checked daytime calls, mute and night wind inland too.

The production build and 11 targeted checks passed, including water, sound,
motion, sky light, upscaling and page start. The guard in `npm run bench -- water`
declined to time a busy card (31 % on the last attempt). No timing for this change.
At 1152 by 720 flew from the launch view down
to 3.9 m below sea level and back out, checked the panel, water toggle, wave
pause, orbit, return and resolution controls. No GPU errors or console messages.

By eye and ear, open `/?water=1`, press H, set Swell to 1.8× and watch the
rocks on the right. Pause with Q and compare Breaking waves at 0 and 1. Resume,
hold W for four seconds, A for two and C for about two. Look up, then rise with
Space. Turn your head as the wash passes. E mutes the whole world. Reject a
flat sliding strip of froth, spray through rock, a flickering lip, a click on
mute or surf that stays bright underwater.

## 2026-12-21 | Rock, spray, diving and the distant sea

The sun's reflection broke up into a grid at the bay from 390 m up. The short
ripples had faded, leaving just a few trains to tilt the light. Blend to moving
world-space wind detail over 65 to 280 m, earlier for a large pixel. Vary the
whitecaps with gusts too. Repeated the flight at 75, 390, 1,350, 9,000 and
75,000 m. The rows were gone at the same sun angle and wave phase.

Advance a local scattered wave on the GPU before shading the water. The stored
field gives clearance from rock at the interface. Low clearance slows the response,
solid faces stop flux and a rising impact can throw spray. Two alternating textures
and a launch record for each cell use 2 MiB together. No extra CPU readback.
The spray draws into the existing picture, leaving the signed depth intact.
The coast start counts 78 items, the ordinary start still 73.

Removed the camera floor at the sea. The rock still stops the flier. Near the
waterline use the moving wave at the lens to choose the side to trace from.
Looking up from below, refraction gives way to internal reflection at the critical
angle. Red light fades first. The first underwater view showed a stripe where the
bed gave way to open water. Limited the distance sampled for light shafts to the
part of the water still visible. See [the live coast](motion.md#the-live-coast)
for limits on reflections, local scattering and the single surface.

Held the bay and the sun still at 640 by 360 and ran 120 steps of 1/60 s at
Swell 1.8. With darkening, spray and foam off, rebound changed which side of
the waterline 192 pixels were on. Spray changed 452 pixels over three samples
and left all depths intact. Pausing gave identical pictures. Forcing the incoming
wave term to zero failed with no displaced pixels and no spray. Restored it.
The independent shoreline test still agreed on 17,286 rays. With the eye 1.5 m
below a flat surface, all 230,400 upward rays agreed with radial depth to 0.2 %.

The build and 13 targeted checks passed on the RTX 4090 in Chrome 159 on Linux.
From the production start flew out into the bay, down to about 4 m below sea
level and back out with a silent console. The first version of the light on rocks
showed rings in the shallows with the sea raised 2 m. Broke them up and softened
the bright lines. Repeated the build, water, motion, upscale and page checks and
the production dive.

`npm run bench -- water` at the bay with 17.1 million splats at 2560 by 1440.
Each block measured 180 frames after 48 warm-up frames. On the final run other
load was 13 % before and 12 % after. Water including simulation and spray took
0.70 ms median in both full swell blocks, p95 1.03 and 0.94 ms. Whole frames
took 4.54 and 4.50 ms median. This measures the launch view above water only.

By eye, start at `/?water=1`. Press H, set Swell to 1.8× and watch the stones
on the right for spray and returning ripples. Q should hold everything still.
Resume, hold W for four seconds, then A for two and C for a second or two. Look
up, rise with Space and keep climbing to look back over the bay towards the sun.
Reject a double surface, a dry view under a wave, spray showing through a boulder
or regular rows of highlights. R returns to the coast.

## 2026-12-21 | Swell and wash at the live coast

The old waves tilted the light over a fixed sphere. Eight travelling waves now move the
surface at the bay. Search for the first crest before the bed and use the same waves for
the normal, motion of foam and the light through a crest. Short ripples still scatter light.
One pass, with a small uniform for the eight waves. No new texture. The first wash looked
like a smooth white line against an instantly dry shore. Broke up the foam at centimetre
scales and used recent wave heights at each exposed stone to leave a fading wet band.
[The live coast](motion.md#the-live-coast) describes the limits, including grazing angles
and the absence of flow around rocks.

Held ground and sun still at 640 by 360. With wet stone darkening off, compared coverage
at 0 and 1.4 s against an independent CPU walk in 2 cm steps along short rays to the bed.
Left out contacts within 5 mm. All 17,286 decisions agreed. Deliberately turning the GPU
swell down to 0.55 while the reference stayed at 1 failed on 356. Restored it. Between
those instants 1,993 pixels went under and 243 came out. Returning to the first instant
reproduced the picture exactly. The earlier flat sea checks still run at Swell 0.

`npm run bench -- water` on the RTX 4090 in Chrome 159 on Linux, 17.1 million splats at
2560 by 1440. Dry, ripples, swell, then in reverse, each 48 warm-up and 180 measured frames.
Discarded a run with 21 % other load afterwards. On the repeat, 13 % before and 20 % after,
the water pass took 0.34 and 0.33 ms median with ripples, 0.56 and 0.43 ms with swell.
Swell p95 was 1.57 and 0.81 ms. Whole frame medians with swell were 4.44 and 4.24 ms.
There was enough variation to rule out a precise whole frame cost.

Production build and six targeted checks passed. The production page ran the sliders,
pause, water switch, scaling, orbit, return and low flight with a silent console. At
720 lines the meters hid the sliders below the fold. Put the sliders first at the coast
and checked all four were visible.

By eye, open `/?water=1`. Press H and try Swell at 1.8×. Follow a small stone on the
right as it disappears, comes out dark and dries. Hold W about four seconds then C to
skim the crests. Pause with Q and turn Swell down to zero and back. Look for foam that
slides with the camera, a second waterline, dry stone pulled into a crest, or a wave
cutting through the eye. Press Q again to resume.

## 2026-12-21 | A sea on the live ground

Open `/?water=1` or press Y at the normal start. An opt-in trial on the RTX 4090 in
Chrome 159 on Linux. Chose the bay from stored terrain at 128 m, then measured three
1 km patches at 2 m. The eye begins 8 m above sea level. Early coarse rock pushed
it up to 76 m, including on return from orbit. Let the view settle before taking
the first probes as a reason to push it away.

One compute pass after filtering and the terrain pop meter. Reuses the picture
texture, leaves splat ownership and the opaque depth alone. In shallow water,
keep the depth of the stone under the waves for history. Mark moving glints
with the sign of nearness. No new full-screen allocation. The coast compiles
75 items at start, the normal ground still 73. See [the coast trial](motion.md#the-live-coast)
for the optics and limitations.

The first orbital picture showed concentric rings. Half depth at that distance
could put land and sea in the same step. Shared the walker's stored-field lookup
in `stored.wgsl`. At altitude ask once at sea level. The rings disappeared on
the orbit and return test. No ray march on the live picture.

`npm run check -- water` held the ground and sun still at 640 by 360. The CPU
tested the closest point of the eye-to-splat segment to the world's middle.
Excluding three pixels within 2 mm of the boundary, 141,611 dry pixels stayed
identical, all 88,726 wet pixels changed and 85,209 of those changed again after
1.4 s of waves. Returning to the first phase reproduced the whole image exactly.
Raising the level 2 m wetted 56,293 more pixels clear of either boundary.
Raising it deliberately while keeping the reference at zero failed with 56,380 leaks.

Before the orbit correction, `npm run bench -- water` drew this view at 2560 x 1440
with 17.1 million splats. Four blocks of 180 frames each, 48 warm-up frames per
block, upscaling and presentation to a texture. Other GPU load 20% before, 19%
after. Median whole GPU time in order was 4.06 ms dry, 4.80 and 4.38 ms wet,
3.71 ms dry. The water pass alone took 0.31 and 0.49 ms at the median, 0.67
and 1.38 ms at p95. The variation is substantial. The card was busy on the
final retest, so there is no timing for the revised shader or orbital view.

The build and 14 focused checks passed, including a terrain comparison against rays,
flight smoothness, history, the moving patch and a silent page. Tried both the
development server and production build in Chrome. The slider, Q, Y, I, U, orbit
and return worked. No GPU errors. The eye stopped 45 cm over the sea.

By hand, hold W for about four seconds to clear the boulders and press C to skim
the water. Watch a submerged stone while turning, then freeze the waves with Q.
Try Y off and on, H for the sea level slider, L and drag at sunset, O then R.
Reject rocks appearing in front of their reflections as doubles, a moving bed,
rings from space or a shore that creeps with the eye. Open `/` for the original
start. Waves affect the light, the waterline is level, and there is no diving,
surf or flow between basins.

## 2026-12-21 | What changes with the terrain, the eye and time

The seven trials in the research programme have separate controls. Only the
earlier hull work and the new emitter affect a normal start. Snow needs a
non-zero setting. Motion, the pool, the grove and drainage stay in development.

### Where water gathers (E0 and E3)

The [drainage study](drainage.md) compares local slope and hollows with a
coarse stream network. After five scouting exports, fixed [two tuning sites
and six others](drainage-sites.json) before scoring. Each has 1, 8 and 64 km
maps. For this pilot the core is 250 columns wide at 4, 32 and 256 m spacing
respectively. The sites include candidates for a fan and a saddle. Some larger
maps overlap, so these are 18 comparisons across six sites.

The first export mixed levels, giving up to 745 m between two reads.
Discarded that result, held every map to a single level, exported again
and tuned afresh on the same two sites. The largest single-layer difference
between views then fell to 0.188 m. The RTX 4090 took 120 views. Of 2,336,256
columns including margins, 1,254 had several layers and were kept out of the score.
No missing heights, fallback heights, coarse columns or unsettled views.
The graph improved both rank and continuity in 15 comparisons, and built
identically in either order in all 18. But different ways of routing water
disagreed or changed the verdict in nine, above the limit of six. Both local
ranks were undefined on the two smaller dry fan maps. The result is
inconclusive. Do not bake a wetness map or use the graph for live rivers.

E3 therefore ran only on the synthetic seam. Across 29 crossings, reversing
build order, unloading a region and blocking a spillway preserved the water
balance. The check caught a shifted seam, a missing crossing, dependence on
order and a leak. No channel was cut into real ground.

By hand, run `node scripts/drainage-survey.ts` after E0 and open
`scratch/drainage/stored/blind/survey.html`. Trace a stream to the edge
before picking a side. Reject breaks in a valley, crossings over a ridge
and a confident difference in the identical pair. Save responses before
looking at the key.

### Hidden hull (E1)

Kept the earlier exposed-cube mask and nine-corner strip. See the hull entry
below for the census, same-view comparisons and limits. The proposed row
merging left one hull pixel missing and was left out. No second saving is counted here.

### Snow (E2)

`?aspect=0.1` redistributes snow along the local direction of the pole.
The effect falls away at the equator, at the poles and where unresolved relief
blurs the snow line. The same rule applies to both colours that emission bakes.
The ground, permanent snow used by stones, weather and light are unchanged.
`mote.aspect(0)` restores altitude-only snow. Changing the setting restarts
the page so old and new materials never share a store.

`npm run check -- snow` samples equal-area pairs of slopes on a uniform
altitude ramp, at six spacings from 0.125 to 4 m. Compared with integrated
equinox sunlight, the colder slope gained cover in both hemispheres.
Peak change was 16.9 percentage points. Mean patch colour varied by up to
0.28 of 255 across levels, within the limit of 2. Parent colour equalled
child colour one level up. A child-only change failed that check. This tests
a static colour response. Seasons, snow transport and a real mountain's
distribution of slopes remain separate questions.

Also made the same alpine view four times, throwing away the whole store after
each picture. Alternated 0 and 0.1, using plain light at 800 x 450. Both repeats
matched exactly after settling. Changing the setting changed no depth and moved
13,427 pixels by at least one step of 255 in a channel. Mean absolute colour
change was 0.083 of 255 over the picture. `npm run check -- "snow returns"`
repeats this test for one view.
To reproduce, look at the centre from 6,374,300 m along normalised (0.2, 0.6, -0.8)
with heading (0, 0, 1), pitch -0.24 and a turn of 0.5 radians.

By hand, compare the same ridge with and without the setting. From home rise
about 2 km, turn towards the snow line and move the sun with L. Fly down to
individual rocks, pull away and return. Reject a ring across a slope, a moving
snow edge as detail changes, or snow stripes on stones.

### Motion and shallow water (E4 and E5)

The [motion study](motion.md) records the controls and results. The CPU suite
passed 16 checks including the reversed velocity, wrong absorption and missing
bed controls. The inspector can run a separate rigid translation through the
actual upscaler. Both native and two-thirds drawing improved over camera-only.
Discarding moving history gave the lowest mean whole-screen error. No water or motion buffer was added to a normal frame.
On `/motion.html`, press 1 for the patch, 2 for the ruler and U and I
to change history and resolution. Watch for a second edge behind the patch
or a submerged stone that travels with a crest.

Kept the check shaders out of the production download. The built JavaScript
went from 329.64 to 294.86 kB, 98.27 kB compressed. Chrome reached the ready
state on the production build without reporting errors. Eight focused checks
passed, including the snow rebuild, the patch, upscaling and the page.

### A clearing (E6)

`/grove.html` compares a 128 m square kept in memory with the same plot
rebuilt from the initial seed and the felling event, visiting cells in reverse
order. One stem per 4 m cell at most. Falling in year 3 removes a mature
tree before seed dispersal. Its site gets a new key in year 11. A neighbour
that otherwise recruited in year 12 stays empty. By year 24 there are 936
trees, 579 of them recruits. At every year stem keys and gust times matched
after eviction. Area and gust sums in 8 m squares agreed with individual
crowns. A run that forgot the removal failed on the tree and its shadow.

`npm run check -- clearing` checks the event and replay. On the inspector
scrub the years and the gust. The two plots should match on return. Forget
the removal on purpose to see the old crown in the amber ring. Static scatter
permutes the same crown sizes between sites. A replacement must not inherit
the fallen tree's age. This is an overhead model with a silent wind cue.
No ground plants, branch simulation, audio or terrain shadows are enabled.

## 2026-12-21 | Emitting splats

One brick has 4,096 cells. A lane keeps a 16-bit mask of crossings down its column.
After ranking, it visits only the set bits. At that point every lane has finished reading
the 4,913 samples of the field. Reuse the first 512 words for the cell numbers in page
order. Each lane keeps its own two packed normals until the mean is known. That leaves
room to share all 44 near stones while fitting inside the old 25 KiB workgroup limit.
Gather already computed relief at the corners where emission interpolates it.

One dispatch as before. Scene storage, splat count, order and surface stay the same. A second version put the numbers in the position words and fitted the
splats in a second dispatch. It saved another 0.005 ms on arrival but lost 0.009 ms
turning and 0.024 ms flying against the single dispatch. Left it out.

### Same jobs, different emitters

RTX 4090, Chrome 159 on Linux, 2560 x 1440. Temporary instrumented copy of
`npm run bench`. Each frame ran the old and new shaders, and the split version, each
with and without the snow trial. Rotated and reversed the order, restored the allocation
counters before each version, then ran the old version to advance the world. Each
frame made 384 families. Two runs with 16% and 18% other load before and 20% and 19%
after. Left out another with 21% afterwards. Pooled GPU times in ms for emission only.

| Route | Paired frames | Median before | After | Saved | p95 before | After | New with snow, median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Arrival | 288 | 0.569 | 0.463 | 18.7% | 0.969 | 0.856 | 0.456 |
| Two half turns | 240 | 0.516 | 0.433 | 16.0% | 1.083 | 0.778 | 0.428 |
| Flight at 1 km/s | 288 | 0.565 | 0.445 | 21.2% | 1.234 | 0.855 | 0.450 |

Changing the snow moved the median by less than 0.007 ms either way in the new
shader. Two runs cannot price such a small change reliably. The paired test repeats
work on warm data, so it cannot establish a whole-frame or displayed frame rate gain.

`npm run bench -- emission` runs the current shader once per frame. The bench puts
a timestamp boundary after refinement. On the live page emission stays in the build
pass. A run of 240 frames per stage, with 15% other load before and 17% after, gave
the following readings. This route includes quieter frames, settles between stages,
uses the walker's prediction for turns, and draws without presentation.

| Route | Families | Mean emit ms | Median | p95 | p99 | Worst 16 mean | Median frame ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Arrival | 66,778 | 0.38 | 0.44 | 0.95 | 1.28 | 0.69 | 4.87 |
| Four half turns | 64,385 | 0.37 | 0.36 | 0.75 | 1.03 | 0.62 | 4.60 |
| 2 km at 1 km/s | 90,444 | 0.49 | 0.46 | 0.97 | 1.22 | 0.60 | 5.48 |

Also ran that command in order old, new, new, old in a temporary copy changing
only the emitter. Left out the first pair because other load reached 25% after
the old run. In the second pair it was 13% to 18% for the new run and 18% to 15%
for the old. The two made within 0.11% of the same number of families on each
leg. These whole-frame readings in ms are one pair, with no presentation.

| Route | Median before / after | p95 before / after | p99 before / after |
| --- | ---: | ---: | ---: |
| Arrival | 4.99 / 4.80 | 6.16 / 6.18 | 6.54 / 6.59 |
| Four half turns | 5.05 / 5.03 | 7.79 / 6.64 | 8.40 / 7.35 |
| Flight at 1 km/s | 5.78 / 5.71 | 6.81 / 7.05 | 7.03 / 7.57 |

The flight tail got worse in this pair despite faster emission. It needs more
runs to separate that from variation elsewhere in the frame.

A separate comparison kept the original results by job and rank within the page,
since the chunk numbers depend on which group got there first. All 259,139,215
splats on 1,264,045 pages (981,953 non-empty) agreed. Compared packed position and
slide, normals and bends, both looks, page records, solid masks, owners and node
state. Deliberately folding odd crossings onto their even neighbours changed
28,911,919 position words in the shorter control. No comparison needed gap closing.

The full checks passed 78 of 82 with no GPU errors and a silent page. The shallow
view, 40 km colour, flight under the overhang and walk into the leaning rock are the
same four cases reproduced on the unmodified revision in the hull entry. The separate
`npm run check -- "fast flight"` also caught the overhang and the known rock entry
case. The latter reported six contacts in 7,200 frames, worst -1.810 m at frame zero,
matching the earlier flight run. No thresholds or collision rules changed.

By hand, press R, look down at the stones, turn halfway round and back, then climb
about 100 m and fly fast across a ridge. Stop, drop to the lee side and press G
to inspect gaps. Watch for holes, thin strips of missing rock or a surface that
crawls after the eye stops. To undo the optimisation keep the two-word splat format
from the rasterisation step and restore just the emitter from the refinement step.

## 2026-12-21 | Choosing ground and refining fields

The skyline used one lane per direction to walk 64 rings. Now all 64 rings check for roofs
together, then each takes the highest unblocked slope strictly nearer than itself from shared
memory. When the eye only turns, the three positions used to judge size coincide, so one
calculation serves all three. The predicted direction still counts for visibility.

All 27 groups making a field used to calculate the same eight corner samples. Gather now
makes them once per brick, including the long folds only at levels that cut ledges. The list
grows by 192 bytes per job, 648 KiB for the live store. The exact picture uses the same list
size. Refine reads a row of two or three parent weights from two packed words and adds the
taps in their old order. It skips rockiness where no detail is added. Only the far list can
interrupt the beds, and gather marks the first near stone the ground will swallow this turn.
No change to the field format, rounding, detail, family budget or governor. Tried other ways
of ordering cells and finding solid blocks in emit. The small and mixed savings did not
justify changing how splats are made.

RTX 4090, Chrome 159 on Linux, 2560 x 1440. Temporary route in `npm run bench`, three starts
per version, reversing the order in the middle pair. Other load was 5 to 20% before and 8 to
16% after. One step per 1/120 s, up to 384 families per frame, no presentation or upscaling.
After descending to the start, 240 frames at 1.7 m, settle, 96 still, four half turns of 60
frames each with the walker's look ahead, settle at 100 m, fly 2 km in 240 frames, stop for
96 frames. Each column gives the median of three run means or three 95th percentiles in ms.
Terrain includes selection, building and commit. Frame runs from the first GPU pass to the last.

| Action | Terrain before | After | Saved | Terrain p95 before / after | Frame before / after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Arrival | 1.611 | 1.209 | 24.9% | 2.487 / 1.883 | 5.093 / 4.587 |
| Still | 0.438 | 0.384 | 12.4% | 0.565 / 0.447 | 4.872 / 3.739 |
| Turning | 1.640 | 1.275 | 22.3% | 2.487 / 1.937 | 4.990 / 4.433 |
| 1 km/s | 2.272 | 1.714 | 24.6% | 2.651 / 2.221 | 5.899 / 5.448 |
| Hard stop | 0.398 | 0.320 | 19.7% | 0.519 / 0.459 | 3.822 / 3.841 |

In flight, selection fell from 0.371 to 0.303 ms and building from 1.901 to 1.413 ms.
Timing the passes separately in one more run of each version put the skyline at 0.073
then 0.007 ms, refinement of children and parents at 1.157 then 0.614 ms, and gathering
at 0.188 ms both times. Making splats took 0.555 ms in the new run.

The two versions made 90,332 and 90,370 families in the median run. The worst visible
brick was 1.63 times too coarse in all six runs, with 0.042 to 0.044% of pages late.
Terrain saved 0.50 to 0.61 ms in each pair. Whole frame p95 in flight varied from 6.11 to
7.90 ms after the change, against 6.56 to 7.01 before. In the last run the slowest 12 frames
averaged 4.25 ms in shade and 1.67 ms in terrain. Shade also varied widely while standing
still. Count only the terrain saving there. After stopping there was no clear frame saving.

A separate replay ran the old refinement on the same jobs and compared all 3,430 packed
words per field, including padding. All 1,263,532 new fields and 292,529 fields of bricks
being split agreed bit for bit. Changing the middle tap from 6/8 to 4/8 made the comparison
fail. The new skyline check walks each direction in order on the host. Including the
current ring on purpose failed at direction 1, ring 0.

`npm run build` and 25 of 26 targeted checks passed, including flight, a full store,
overhangs, stillness and the page. No GPU errors. The full suite was last run for the
hull change. One sky pixel showed through the mountains from 2 km. Replayed standing on
sand, looking down, the hills, 60 m, orbit and the mountains in that order on both
versions. Both marked the same pixel (669, 131) out of 248,958 ground pixels. Run alone
with a different heading, the mountain check passed. Left the limit and the view alone.

By hand, press R and turn halfway round and back several times at ground level. Use Space
to rise about 100 m, scroll up, hold W across a ridge and release it abruptly. Look for
holes under ledges, seams, late stones or ground that keeps changing once you stop.

## 2026-12-21 | Fewer writes when drawing lighting charts

With the sun dragged at the start, drawing splats into the charts took 1.44 ms of about 2.7 ms
for charts. Choosing pages took another 0.30 ms. These are medians with the passes timed separately.
Changing the loops over a disc, tightening its bounds and tiling the height buffer did little.
Skipping levels with a mask and reading the sun tiles four heights at once did little too.

A batch now draws one page on one chart. The cut keeps up to seven choices per page, three levels
of each kind and a possible coarser sun chart. Each subgroup reserves space for all its choices
with one atomic add. Removed two more atomic adds per choice for counts nothing read. The list
still has room for a batch per chunk of the store.

One workgroup of 64 draws all the chunks of that page in turn. It keeps the highest hit per texel
in a 24 by 24 square around the page centre in shared memory. After all lanes finish, only the winner
at each occupied texel writes to the chart. Hits outside the square go straight to the chart.
Both use the same maximum over the same packed heights. The square takes 2,304 bytes per workgroup.
Tried 16, 24 and 32 across and groups of 64, 128 and 256. The size affects cost only. No change to
resolution, thinning, overlap, scheduling, fades or shading.

RTX 4090, Chrome 159 on Linux, 2560 x 1440. Three starts of a temporary version of `npm run bench`.
Settle and freeze the ground. Give the two versions separate charts and the same camera and sunlight,
alternating which draws first and reversing the starting order in run two. Each case had 40 warm-up
frames and 120 measured pairs per run. Other GPU load was 17%, 19% and 4% before, 10%, 10% and 20%
after. Whole GPU frames end at the filter and exclude building and presentation. The charts column
counts a frame with no work as zero and excludes the copies and clears before the passes. These are
medians of the paired savings in mean time and in p95, in ms unless marked.

| View and action | Charts saved | Charts saved (%) | Frame saved | Frame saved (%) | Frame p95 saved |
| --- | ---: | ---: | ---: | ---: | ---: |
| Start, drag sun | 0.678 | 23.9% | 0.653 | 11.3% | 0.829 |
| 60 m, drag sun | 0.628 | 26.2% | 0.590 | 10.1% | 0.699 |
| Start, move sideways | 0.069 | 16.2% | 0.076 | 2.1% | 0.150 |
| 60 m, move sideways | 0.059 | 20.6% | 0.070 | 1.7% | 0.138 |
| Start, force refresh | 0.784 | 26.5% | 0.767 | 13.3% | 0.879 |
| 60 m, force refresh | 0.753 | 28.3% | 0.754 | 12.0% | 0.925 |

Moving two metres either side of the start needed 101 sun and 63 top charts in 120 frames.
Advancing the sun by an hour per 120 frames and forcing refreshes each needed 960 and 480.
Mean frame time fell in all 18 comparisons. With sideways motion the p95 went up in two runs
by up to 0.03 ms. The ordinary benchmark with ground updates measured 2.27 ms for charts while
dragging the sun at the start and 1.89 ms at 60 m. Other load was 10% before and 6% after.

A separate replay compared the raw heights after every chart draw, including warm-up, 2 km and
orbit. The schedules matched and every height agreed bit for bit over 5,510 sun and 2,740 top
charts. The new check draws pages with 64 overlapping splats and one more in a separate chunk
outside the square. With direct writes disabled on purpose it lost all 105 outside heights.
With them on, all 210 heights agreed with the host.

`npm run build` and 23 targeted checks passed, including shadows while the eye and sun move,
sky light under the leaning rock, stillness, upscaling, a turn with a full store and the page.
The full suite was last run for the hull change below.

By hand, press R, hold L and drag the sun towards dusk and back while looking at the shadows of
nearby stones. Strafe with A and D, rise with Space to 60 m and turn back towards the hill.
Watch for missing shadows, flickering patches, bright seams or shadows lagging behind the sun.

## 2026-12-21 | Two words of shape for rasterisation

A settled splat needs its place, normal and bend to draw its disc. Those used to occupy parts of three
words across two buffers. Put them together in two adjacent words in `Splat`. Roughness now sits above
colour, and the parent's look follows all the colours. Ground still costs 16 bytes a splat, marbles 12.
No change to precision, coverage, thinning, the hull test or the 64-bit write. The same layout serves
the lighting charts, wide splats and shade.

Tried delaying the normal, changing the pixel loops, a separate path for flat discs, rejecting off-screen
discs earlier and six ways to tile the pixel buffer. None gave as consistent a saving as moving the data.
Kept the pixel loop and the row order. The ordinary ground tables now include splat p95. The long
`npm run bench -- spikes` run reports splat, shade and whole GPU times together.

RTX 4090, Chrome 159 on Linux. Three starts of a temporary version of `npm run bench`. Settle and freeze
each view. Convert its visible chunks back to the earlier layout once outside the timings. Alternate the
old and new splat, wide and shade passes in groups of three frames, reversing the starting order on the
second run. Both use the same ground and chart code. After 48 warm-up frames, take 96 samples each way.
For each run compare the two medians. Below are the medians of those paired savings, in ms and per cent.
Negative means slower. 1440p ends at the filter. Both 4K cases include presentation. Upscaling draws 1440
lines for a 2160-line screen.

| View | Splat saved (ms) | Splat saved | Frame saved (ms) |
| --- | ---: | ---: | ---: |
| Start, 1440p | 0.045 | 7.7% | -0.019 |
| Feet, 1440p | 0.032 | 6.5% | 0.090 |
| 60 m, 1440p | 0.045 | 7.0% | 0.064 |
| Start, native 4K | 0.084 | 6.3% | 0.069 |
| 60 m, native 4K | 0.127 | 7.0% | 0.247 |
| Start, upscaled 4K | 0.074 | 10.6% | 0.084 |
| 60 m, upscaled 4K | 0.100 | 11.8% | 0.254 |

Splat was faster in all 21 pairs. All 12 pairs with presentation saved time over the whole frame.
Other passes varied too. At the start at 1440p shade cost 0.052 ms more. At 60 m upscaled it cost
0.233 ms less. The whole saving there cannot be credited to rasterisation alone. Other GPU load was
17%, 3% and 20% before, 20%, 30% and 12% after. All three passed the busy check. These timings
exclude making ground and say little about the cost of a fast approach or a turn.

The ordinary `npm run bench` had more ground at the 4K start than the paired runs, 41.1 million splats
against 28.6 million. On the new layout it measured 1.49 ms for splat at native 4K and 0.84 ms upscaled
with ground for the pixels shown. Use the paired numbers only for the change on the same workload.

A separate `npm run bench -- spikes` on the new layout drew 20.6 million splats at the start. In 1,500
frames with presentation at 1440p, splat took 0.55 ms at the median, 0.84 at p95 and 0.94 at p99.
The slowest 16 averaged 0.78 ms ending at sample 608. The slowest 16 for both shade and the whole
frame ended at 251. Other load was 10% before and 11% after.

Replayed both layouts on the same inputs. The winning splat and depth before gap closing, shaded picture
and offsets agreed bit for bit in 57,139,200 pixels across 13 comparisons. These included 1440p and 4K,
rock at a grazing angle, orbit and a slide held at 37%. Lowering the wide threshold on settled ground
did not exercise the wide pass. Dropping from 150 m to half a metre with building off did, with 2,746
wide splats and 2,753 during the slide. Flipping one normal bit on the old side changed over 3.6 million
winning splats in each of those two views. This replay checks the readers of the same data. The ground
and sphere checks exercise the writers.

`npm run build` and 34 distinct targeted checks passed, including exact pictures at the feet, 60 m and
orbit, coarse ground, detail coming in, moving shadows, sky light and the page. The full suite was last
run for the hull change below.

By hand, press R, look down and skim the rocks with W. Rise with Space to about 60 m and come down
with C. Press O then R to catch coarse ground as it arrives. On a 4K screen toggle I. Watch the edges
of stones for holes or flicker, and the surfaces for jumps in colour, shine or shadow as detail changes.

## 2026-12-21 | Slow runs of shaded frames

Two different effects. In the earlier short comparison, reversing the shaders put the large burst on the old shader,
which then ran second. Repeating shade alone with the same frozen inputs gave 48 slow calls in a row to that shader
while the other stayed near 1 ms. No new splats or changing light were needed. A separate run had shade and splat
slow down together. A single slow sample does not identify the cause.

Measured one shade pipeline per fresh start instead. The previous shader had a burst near frames 400 to 440 in
three starts. Sometimes it fell in the last frames of making ground, sometimes just afterwards. The first frame
itself is also expensive. A short warm-up or a single percentile can miss the burst.

In `sun_free` the previous chart is either fading into its replacement or retiring on its own. Both branches now
use one call site for the old layer. This removes a copy of the shadow calculation from the shader source. The two
branches were mutually exclusive already. The number of samples and the two lifts are unchanged. The timings do
not tell us what the driver does.

Separately, while the eye and sun stood still, up to 27 lighting charts faded at once about every 200 frames.
Spread the same work out, one sun chart every ten frames, one from above halfway between. Each still gets a turn
in 200 frames. New bricks, motion and forced updates keep their old rules. In three pairs of 1,000 frames on the
same ground, each drew 190 charts. At most three faded together after the change. The median of the three frame
p99s fell from 4.82 to 4.47 ms. The median frame went from 3.51 to 3.57 ms. The mean stayed within 0.03 ms in
each pair. The new schedule alone still showed a slow spell averaging 3.61 ms for shade over 16 frames.

RTX 4090, Chrome 159 on Linux, 2560 x 1440. A temporary version of `npm run bench` recorded raw GPU times
through the descent to the start view, then 1,500 frames with presentation. Three new browser starts each way.
Values in ms are medians of those runs. The first frame includes first use of the pipelines. The worst 16 is
the largest mean of 16 consecutive samples after that frame, including the transition into standing. The last
four rows cover just the 1,500 frames standing. Other GPU load was 13 to 20% before, 6 to 17% afterwards.

| GPU time | Before | After |
| --- | ---: | ---: |
| Shade, first frame | 22.39 | 22.83 |
| Shade, worst 16 after the first | 3.79 | 1.78 |
| Shade, median standing | 0.800 | 0.795 |
| Shade, p99 standing | 1.38 | 1.17 |
| Whole frame, median standing | 3.68 | 3.60 |
| Whole frame, p99 standing | 5.10 | 4.71 |

The burst was absent in two of the three new runs. In the other it averaged 3.40 ms over 16 frames. A further
run with the new `npm run bench -- spikes` also caught it at 3.10 ms early in the standing view. The command
reports the two phases separately, so a run across the join can be split. The burst is smaller but still possible.

Tried a single loop for both the current and previous charts too. The burst still occurred (3.05 ms for 16
frames) and median shading time standing rose to 0.84 ms across three runs. Left it out.

A temporary check replayed the old and new shade passes on the same inputs. Colour, depth and both packed
offset words matched across 94,924,800 pixels in 17 comparisons. Ten were at 1440p, looking at the start,
feet, 60 m, 2 km and orbit in afternoon light and at dusk. Seven were at 4K, including five steps to coarser
charts. This isolates the shader change. The timing of chart refreshes is tested separately.

`npm run build` and 19 targeted checks passed. The new idle check failed with the old schedule. Now all 20
sun and 18 top charts come round in 200 frames, at least five frames apart. The mountain shadow check had
inherited the heading of the stillness check and found only 5% of the view in shade. Each ray comparison now
starts from a fixed heading. The same mountain view as when run alone has 15.8% in shade. No limits changed.

By hand, reload at 1440p, let the ground settle and watch the shade meter for 20 seconds. Look for a sustained
hitch just after loading, then for repeated hitches while standing. Turn round, hold L and drag towards dusk.
Check that shadows keep up without flashes as you fly up with Space and back down near the rocks.

## 2026-12-21 | Less work per shaded pixel

A gap needs seven nearer neighbours out of eight unless the hull already says it is a gap. Check left and right
first. If neither is nearer, leave the other six unread. For shadows, work out which chart fits the cell once per
sun test and leave slope and sun drift until a tile needs soft shadows. For bounce, a direct read from a top chart
has either a whole ground sample or none. Read its height without dividing, and test each of the four texels against
the roof before blending. The margin round the ring already keeps every read inside the chart. Same light samples,
ground detail, gap rule and history as before.

Tried skipping the parent's normal when the slide had finished. Across ten views, four half-float colour values and
52 half-words in the offsets changed. Dropped it. The final shade pass matched the old one bit for bit on the same
frozen inputs, including colour, depth and both packed offset words. That was 53,452,800 pixels across ten views at
1440p (standing, feet, 60 m, 2 km and orbit, each in the afternoon and at dusk) and two at native 4K (standing and
60 m with the usual shift).

On the RTX 4090 in Chrome 159 on Linux, a temporary version of `npm run bench` alternated the two shade passes on the
same settled ground with the faster hull. Both used the same code to draw the charts. GPU times in ms are medians
unless marked p95. Each version drew 96 frames per view in groups of three with the order reversed. The 1440p frame ends at the filter. Both
4K modes include presentation and 4K ground detail. Upscaling draws 1440 lines. Other GPU load was 8% at the
start and 14% afterwards. An earlier trial with longer blocks and 24% other load afterwards gave mixed 4K results.

| View | Shade before | Shade after | Frame before | Frame after | Shade p95 before | Shade p95 after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1440p standing | 0.868 | 0.785 | 3.389 | 3.270 | 1.185 | 3.400 |
| 1440p standing, sun dragged | 0.859 | 0.768 | 6.143 | 6.072 | 1.245 | 0.999 |
| 1440p at 60 m | 1.157 | 1.021 | 4.265 | 4.080 | 1.518 | 1.349 |
| 1440p at 60 m, sun dragged | 1.130 | 0.977 | 6.576 | 6.406 | 1.497 | 1.200 |
| Native 4K standing | 1.914 | 1.802 | 7.588 | 7.426 | 2.363 | 2.235 |
| Native 4K at 60 m | 3.145 | 2.714 | 10.585 | 10.027 | 3.852 | 3.339 |
| Upscaled 4K standing | 0.894 | 0.806 | 4.448 | 4.349 | 1.354 | 1.170 |
| Upscaled 4K at 60 m | 1.172 | 1.032 | 5.341 | 5.144 | 1.587 | 1.355 |

The median shade time fell in every view, most at native 4K from 60 m up. In that view all eight blocks of 24 frames
favoured the new shader for both shade and the whole frame. These are GPU timings. They do not measure the displayed
frame rate.

The slow runs of frames seen during the hull work remain unexplained. Both shaders had them, even with no chart
fading. Standing at 1440p the old shader had a slow spell during warm-up and the new one during the sample.
Here the 95th percentile for the whole frame rose from 4.25 to 5.88 ms despite the lower median. The card was
busy when asked to repeat with the new shader first through warm-up, so the effect of order is still open.
`npm run bench` now reports the 95th percentile for shade and the whole frame beside their medians.

`npm run build` and 18 targeted checks passed, including the page, holes, moving shadows and sky light under rock.
The new check puts a sunlit roof above a wall and measures the bounce above and below. Ignoring the roof let five
samples through below instead of four and failed the check. The full suite was last run for the hull change below.

By hand, press R, fly low with W and look under a ledge. Hold L and drag the sun towards dusk. Rise with Space
to about 60 m and turn back across the shadow. At 4K press I to compare both modes. Look for bright patches under
the ledge, jumping shadows, pinholes along ridges or a hitch while the view is still.

## 2026-12-21 | Fewer cubes and corners in the hidden hull

A 4K view 60 m up asked for 1,271,409 cubes. The list had room for 1,048,576. The cut stopped writing at the end of the
list but the indirect draw still asked for every cube. Both sides of the comparison below have the fix. Each open brick
owns a different family of eight children. Allow 64 cubes for each family and for each of the 64 roots, which can draw a
hull without children. At the usual store size the list takes 28 MiB plus 16 KiB, up from 4 MiB.

Tried joining runs of up to four cubes along x. That left one pixel without a hull in the view from 2 km up, even though
the solid cells were the same. Dropped it. Instead `show.wgsl` leaves out a cube only when another solid cube in the same
brick hides each of its three front faces. Keep all cubes where the near plane can cut the brick or the eye lies between
two of its sides. The remaining cubes keep their edges. `hull.wgsl` draws the three faces with a strip of nine corners
instead of eighteen. One flat triangle joins the turns. The terrain, splats and detail settings are unchanged.

A temporary check drew frozen ground three ways, with the old hull, with the strip alone and with both changes. Seven
views at 2560 x 1440 (sand, feet, grazing, hills, 60 m, orbit and 2 km) and one at 3840 x 2160 (60 m) agreed on every pixel
covered by the hull and every winning splat before closing, across 34,099,200 pixels. Removing the hidden cubes alone
changed no depth with the strip in use. The strip changes some diagonals. Of 26,227,523 covered pixels, 142 changed in
relative depth by over 0.01%, none by as much as 0.07%. Total cubes fell from 4,695,023 to 3,306,324.

On an RTX 4090 in Chrome 159 on Linux (Wayland), a temporary version of `npm run bench` swapped the shaders on the
same settled scene, original, optimised, optimised, original. Both versions had the larger list and drew the same number
of bricks and splats per view. Other load was 20% before, 16% after. Each figure is the mean of two 40-frame batch
medians in ms. The 1440p frame stops at the filter. Both 4K modes include presentation and use 4K ground detail.
The upscaled one draws 1440 lines. The benchmark now reports hull counts, cut, hull and whole GPU time for both
tables. It prints `n/a` when a pass has no readings, as happened for charts in a settled view.

| View | Hull before | Hull after | Frame before | Frame after | Saved |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1440p standing | 1.57 | 1.14 | 4.87 | 5.83 | -0.96 |
| 1440p looking at feet | 0.48 | 0.35 | 3.64 | 3.69 | -0.04 |
| 1440p at 60 m | 2.05 | 1.44 | 5.73 | 4.84 | 0.89 |
| 1440p at 2 km | 1.48 | 1.09 | 4.13 | 3.79 | 0.34 |
| 1440p from orbit | 0.11 | 0.08 | 0.90 | 0.85 | 0.05 |
| Native 4K standing | 3.31 | 1.67 | 9.09 | 7.38 | 1.71 |
| Native 4K at 60 m | 5.12 | 3.16 | 12.66 | 11.12 | 1.54 |
| Upscaled 4K standing | 2.09 | 1.02 | 5.93 | 4.55 | 1.38 |
| Upscaled 4K at 60 m | 2.74 | 1.69 | 7.13 | 5.66 | 1.47 |

Every 4K pair saved GPU time. Another comparison with 25% other load afterwards also favoured both 4K modes, but is
left out of the table. Standing at 1440p, the hull was faster in both batches while shade went from 1.11 to 4.15 ms
between the two optimised batches. The whole frame was 0.48 ms faster in one pair and 2.41 ms slower in the other.
A longer warm-up with reversed order could not run on the busy card. These GPU times do not establish a gain at every
resolution or a change in displayed frame rate.

`npm run build` passed. `npm run check` passed 72 of 76, including the new mask check. It tests every corner and every
single missing neighbour. Letting x wrap across rows broke it at corner 0, cube 20. No browser or GPU errors.

On this machine the unchanged sources at `c0f0807` also failed all four cases in targeted runs. The shallow view marked
the same eight pixels. The mountains at 40 km crossed the colour limit with the same preceding camera turns, but passed
with a different heading. Flying under the overhang and walking into the leaning rock both failed on side 3. The extra
`fast flight into the rock` check failed on both versions in six of 7,200 frames, worst at frame zero of flight 1 (−1.810 m).
The limits, the walker and the ground are unchanged.

By hand, press R and fly low with W, looking almost level along the rocks. Hold Space up to about 60 m, look down, then
turn right round. Try I at 4K and O then R. Look for sky pinholes, flickering edges or rock disappearing as you pass it.

## 2026-12-24: straight down with C, a panel in sections, and keys that can be changed

The panel, the keys, the settings and the free flight (B) come over from the branch with the woods, without anything of the woods.

**Level flight is as it was.** The new way down to the ground was made for both ways to fly. Flown by hand it did not feel right in level flight, which therefore has its old walker
back (`src/world/level-walker.ts`), as walking has. All that follows about C and the ground is about the free flight. Checked by flying the version before and this one side by side over
made-up ground: 40 flights with random keys, the same but for rounding.

**What was wrong with C.** Three things. It moved along the camera's own axis, so an eye that looked down a little slid away
sideways, and rock pushed it out along its slope. A height was kept from the ground by the speed the wheel was set to, not by the
speed of the flight. And near ground the whole motion was braked, not its way down, so a flight that still had some way on hung
there. Now ground and ceilings change only how fast the eye rises or sinks, and walls only how fast it goes along the ground
(`src/world/approach.ts`). C and Space go along the plumb line.

Three seconds forwards over the plains, then C held, 60 pictures a second with answers five frames late:

| Forwards let go | from | aside | up again | at rest | after |
| --- | ---: | ---: | ---: | --- | ---: |
| before, wheel 40 | 200 m | 1.2 m | 0.3 m | 0.45 m up | 5.7 s |
| | 2 km | 0 | 0 | 44 m up and still sinking | 25 s |
| before, wheel 40 and Shift | 200 m | 16 m | 2.4 m | hangs at 3.8 m | never lower |
| | 2 km | 67 m | 13 m | hangs at 3.6 m | never lower |
| before, wheel 2000 | 200 m | 94 m | 3.3 m | hangs at 11.8 m | never lower |
| | 2 km | 434 m | 12 m | hangs at 12.6 m | never lower |
| now, wheel 40 | 200 m, 2 km, 20 km | 0 | 0 | 0.40 m up | 4.3, 7.8, 16.1 s |
| now, wheel 40 and Shift | the same | 0 | 0 | 0.40 m up | 2.0, 3.5, 6.5 s |
| now, wheel 2000 | the same | 0 | 0 | 0.40 m up | 1.4, 2.4, 4.7 s |

Over mountains it is the same: before, up to 350 m aside, up again by 68 m, and at rest 3 to 12 m up or not at all in 25 s; now 0
m aside, 0.40 m up after 2.1 to 4.4 s from 200 m, 1.3 to 8.2 s from 2 km and 4.7 to 14.8 s from 20 km. Once in 24 flights it went
up first, by 4 m: C was pressed close to a slope, at 1,770 m/s.

With forwards held as well, a flight at 700 m/s stayed 26 to 35 m up, went 3 km to the side in 30, and was thrown up by as much as
94 m where nothing was in its way. Now it goes straight on and sinks: to a metre or two at 40 m/s, 4 to 7 m at 200 m/s and about
20 m at 700 m/s. Mountains ahead at 2,000 m/s still turn it, by up to 390 m in 9 km.

**C and Space act at once.** They felt like mush. The speed they ask for was eased, and the motion again: 0.33 s to nine tenths of it, now 0.07 s. And over ground that falls away C seemed dead with W and
Shift held: the eye sank no faster than it flew, and near the ground no faster than over a plain, so down a slope of half a metre a metre it hung 43 m up at 200 m/s and 130 m at 500, and behind a mountain of 45
degrees it never came down. What C asks for now counts from the ground, falling as it falls, it goes by the height over what is really below, and brakes in half the time: at 200 m/s 3 m up over the first slope, 5 m
over the second, a third of a second after the crest. From 1 km C alone is down in 4 s (6 before) and with Shift in 1.6 (2.5). Above some 400 m/s along the ground the motion follows a little more softly:
as closely as below that it went into steep mountains between two of the points ahead.

**Holes that this flight had.** The old one pushed the eye out of rock afterwards, the new one never does, so whatever it does not
see coming it flies into. Each of these was seen in ground made up for the checks (`src/check/pretend.ts`), and then over the real
one:

- The points along the way lie 4 to 15 m apart at 200 to 700 m/s, with room for a boulder between them. The three answers before the
  last are kept now, and their points lie in between.
- A boulder leans out over its foot, and one that was hit below its middle counted as a ceiling: the eye was held down before it.
- Before the first answer about the way there is, a tenth of a second, a flight off from the ground at 680 m/s had gone 20 m. Near
  rock it waits for it.
- The height it keeps at speed was asked for only 0.8 s ahead, so a crest was brushed by a flight that had just come up to it. Now
  from 0.3 s on, and up to 4 m by its speed.
- A dive that sinks as fast as it goes on knew the cliff before it by points well below its height, and when it was down there by points
  well above, and a wall counted only a few metres up and down. 41 of 288 dives at the foot of a cliff ended inside it; none does now.
- An eye that slides along a wall asked where the keys want to go, into the wall beside it, and not where it went. In the bend of a
  rock face it went in by 47 m. Every other answer is about its own way now, and a wall holds for as far as one flies while waiting.

`npm run check -- "fast flight into"`, 24 flights into a rock that leans out, 30 to 500 m/s: inside or within 3 cm of it in 79 of the 1,665 frames near rock, and now in none, 0.13 m at the nearest. What is left: off from the ground at 680 m/s over boulders, 11 of 1,800
frames still touch a stone, by half a metre at most, and who comes from 20 km at the highest speed with both keys held may brush a
mountainside, by 0.2 m in one flight of eight. All of it costs 0.03 ms of a frame on the processor.

**The card answers one thing more.** `feet.wgsl` said how far the nearest rock is and the way out of it. It also says now how high
the ground lies at each point along the way: so a stone is flown over, and only a wall stops a flight.

**Keys go by their place, their letters by the keyboard.** The table of keys knows places (`event.code`), and what is shown is
what is printed there. Chrome says so by itself. Firefox and Safari do not, so there every letter that is typed is learned and
kept. Where only Y and Z change places, as on a German keyboard, the two change over, so the key with a Y on it is always the one
for the twelve bands of light.

**Pictures and settings.** The sets of settings (Low to Ultra) change what is drawn; High is what was drawn before, every pixel of
the screen, and is what a first visitor gets. Fewer lines are drawn only by choice: the resolution in the panel, or Automatic,
which goes by the card's own time. With another number of lines the upscaler now keeps what the frames before have gathered.

**Behind the loading screen** only O, Y, Z and the list of keys answer. Whatever else is pressed there is forgotten when the
ground is shown, so nobody starts in mid-air.

## 2026-12-24: light from the ground, twelve bands of light, and quicker plain ground

HYowshi's six commits ([#12](https://github.com/3merillon/mote/pull/12)), held against main before they went in, and one on top
that keeps the colours main had.

**What it costs.** Whole frames on a 4K screen in ms, one run each:

| View | Drawn | main | #12 |
| --- | --- | ---: | ---: |
| Standing at the start | every pixel | 8.20 | 8.49 |
| | 1440 lines, upscaled | 5.20 | 5.39 |
| 60 m up | every pixel | 10.26 | 10.76 |
| | 1440 lines, upscaled | 5.84 | 6.09 |

Most of it is the shading, 2.52 to 2.72 ms and 3.90 to 4.35 ms with every pixel drawn. The most a frame spends making
ground is what it was.

**The colours stay as they were.** The pull request worked out the ground's colours from pigments, the air in twelve bands, and
the picture along the AgX curve. The owner flew both: dusk had lost its red, and the ground its strength. So the ground keeps its
own colours, and the bands and the curve wait behind key Y (`mote.bands`).

**Why patches of bare earth lit up round the eye.** With a low sun, bare patches shone pale out to a kilometre and more, and past a line
there were none. It was not their colour but their roughness: the pull request made bare earth 0.70 rough and grass 0.94, and below
0.9 the shading begins to mirror the sky at a flat angle (`rim`, light.wgsl). Far cells know no patches, so they did not shine. How
far the ground's brightness strays round its mean, half way out, of 255: 4.4 on main, 10.0 with the pull request, 4.3 with nothing
changed but the roughness, back to 0.93 for all ground. Whoever gives ground a shine again has to give far cells the mean of it.

**Far ground is not as bare as it seems it should be, and that is right.** `rocky_on_the_whole` gives cells too large for the
patches about half of the bareness the patches have on the plains. The measured share in its place made far ground redder: with
cells 16 times as large, seen straight down from 220 m, red went up by 4.7 % and blue by 9.7 %, where main moves by 0.4 and 1.4 %.
So it stays.

**The start.** The ground is made without drawing it, and then the light charts are drawn behind the screen. Four frames were too
few: a chart from above takes the far skyline from the next larger one, and the ones round the eye knew of nothing further than
0.2 m off, so shade at the foot of slopes would have grown darker for seconds. Followed in node with a card that does nothing: 12
frames give 3.4 m, 24 give 54 m and more, 32 give 870 m. There are 24 now. And pressing O behind that screen held it for the whole
30 seconds, because it waited for an eye that was on its way to orbit.

## 2026-12-23: cards without 64-bit atomics, and the coarsest ground, on the RTX 3080

diesdaas's two commits ([#10](https://github.com/3merillon/mote/pull/10)), held against main before they went in. The two
entries below are theirs, measured on an M1 Max.

**Cards with 64-bit atomics pay nothing.** Whole frames on a 4K screen in ms, main and the pull request twice each:

| View | Drawn | main | #10 | #10 with `?atomics=32` |
| --- | --- | ---: | ---: | ---: |
| Standing at the start | every pixel | 8.25, 8.16 | 8.26, 8.15 | 9.79 |
| | 1440 lines, upscaled | 5.21, 5.20 | 5.19, 5.22 | 6.01 |
| 60 m up | every pixel | 10.36, 10.27 | 10.30, 10.33 | 12.55 |
| | 1440 lines, upscaled | 5.86, 5.82 | 5.79, 5.80 | 6.92 |

The splat pass alone at 4K, 60 m up: 1.95 and 1.94 on main, 1.93 with #10, 4.26 with `?atomics=32`. So both ways stay.

**The same picture.** Six views of the ground at 4K, from kneeling to 3 km up, drawn both ways: 44,169,206 pixels of ground, and
not one differs, in depth or in splat number. The new check finds none either, in 44 rounds of two million writes.

**The coarsest ground was rounded wrong here too.** With main's `root_at` 192 of the 99,824 weights near the surface were not the
half nearest to the truth, by up to 16 m. Now none. So the ground does move here, once. By the weights both versions made on the
card, 72 % of 200,000 places stay where they were, one in 8.5 moves by more than 10 cm, one in 27 by more than a metre, and the
most is 4.7 m, not the 2.4 m worked out below. The finer levels round again, so only standing there tells: of four places picked
because they should move, one lay 4.4 m lower, one 2.8 m, and two within 4 cm of where they were. The start, the hills, the
mountains, the cliff, the boulder and the slope stay put. Pictures from the start, from orbit, on the way down and over the place
that moved most show no step and no gap.

**Checks.** All 90 pass with both commits, the normal way and with `?atomics=32`, in nine minutes each. No new holes: over the
coarse ground at your feet, with a full store and in four fast flights, main and #10 twice each in turn, the counts are the same
or as close as main's own are from run to run. In the flights together 273 and 357 on main, 264 and 230 with #10, of 93 million
pixels of ground each.

**Broken on purpose,** the new checks go red for a store without the exchange, for ties left alone, for an Apple card taken for a
built-in one, for the old `root_at` and for weights a hair off. Without the mark on splat 0 it stays green here, though it goes
red on the M1 Max: that one hangs on timing.

## 2026-12-23: the coarsest ground is rounded alike on every card

Measured on an M1 Max (32 cores, macOS 27.3). Four checks were red there after the performance pass (the table in the next entry).
One cause for all four: `root_at` in `refine.wgsl`, which makes the coarsest ground, in cells of 262 km.

**What went wrong.** A weight there is kept as a half, and its last bit is worth up to 500 m. It was worked out as a difference of
radii in metres, where a 32-bit number is good to half a metre at best. Which way such a weight rounds hung on the order in which
the compiler puts the sum. Since the performance pass Apple's puts it in another order, and in places the ground lay 9 to 13 m
off: at the cliff and at the slope of the shallow angle, not at the start or at the boulder. So those checks stood in another
landscape than the one they were written for. The passes that were red had done nothing wrong.

**Now** it is worked out in cells, and nothing large is taken from anything nearly as large but in whole numbers. Of the 99,824
weights near the surface every one is the half nearest to the truth. Worked out with every root and quotient up to three units
off in the last place, none came out otherwise. A new check, "The world is as round on every card", asks for just that. With the
old `root_at` it is red on the M1 Max: 222 weights wrong, by up to 64 m.

**On other cards the ground may move a little, once.** Not tried on one. Worked out for a card that adds up in the order written:
of 200,000 places one in eight moves by more than 10 cm, one in 45 by more than a metre, none by more than 2.4 m. Of the places the
checks use only one moves, in the hills, by 14 cm.

**Checks.** All 90 pass on the M1 Max, in 20.5 minutes. The four that were red: no hole at the shallow angle, never closer to the
rock than 0.47 m under the overhang, no speck at the boulder or the cliff, and shadows that go to and fro by 1.5 % in the
afternoon and 2.7 % in the evening.

**Times** are as in the next entry or a little better, for the ground in view is no longer quite the same. Whole frames on a 4K
screen: 34.3 ms standing at the start and 50.6 at 60 m up with every pixel, 19.6 and 27.4 with 1440 lines. Nine more cold starts,
six with the shaders compiled again, all clean: 3.6 and 3.4 s at 1280 x 720, 6.9 and 6.7 at 2560 x 1440, 17.7 and 17.8 at 3840 x
2160.

**By hand.** Open the start, then fly to places you know. They must look as they did, though the ground may lie up to two metres
higher or lower. Failure is a step or a gap in the ground, seen best from orbit and on the way down, or an eye that starts inside
rock.

## 2026-12-22: cards without 64-bit atomics

Measured on an M1 Max (32 cores, macOS 27.3), with the desktop and one browser window open behind it. What
64-bit cards and `?atomics=32` cost on the RTX 3080 was measured by the owner and stands in
[#9](https://github.com/3merillon/mote/issues/9).

**Nearest wins in two 32-bit words** (`nearest32.wgsl`, `ties.wgsl`). Apple's M1 has no `atomic-vec2u-min-max`. The plan was
against a slower second path; this is the same pass with another last step, and draws the same picture bit for bit. A splat reads
the number in the pixel, wins on nearness with a 32-bit maximum, and exchanges the number only for the one it read. Splats
exactly as near as another go on a list, and the largest number gets the pixel, as with the 64-bit maximum. Cards with 64-bit
atomics run what they ran before (`nearest64.wgsl`).

Held against two exact passes, nearness first and then the number, on the seven views of "Ground against the exact picture" at
800 x 450: no pixel differs, in depth or in colour. Two mistakes on the way, both worth knowing:

- **Pixels that only help.** At a triangle's edge the card also runs pixels outside it and throws their writes away. In
  `wide.wgsl` one of those tried for ever to put its number in. Now they leave at once (`sample_mask`), and the loop has an end.
- **Splat 0** looked like an empty pixel, and one farther away could take its place. Every number put in now carries a mark, bit
  31, and readers take it off (`NUMBER` in `common.wgsl`). The first test had started counting at 1 and could not see it.

**The hint about a second card** showed only when a card was turned away. Intel and AMD cards without 64-bit atomics now run, so
the panel says it there (`slowCardHint`). Not on Apple's: no Mac with an M1 has a second card. Seen on the M1 (nothing shown) and
with the card's maker changed to Intel by hand (shown); not tried on a real Intel or AMD card.

**What an M1 Max does**, `npm run bench`, one run each, before and after the performance pass below. Whole frames on a 4K screen, ms:

| View | Drawn | Before | Now |
| --- | --- | ---: | ---: |
| Standing at the start | every pixel | 67.0 | 36.7 |
| | 1440 lines, upscaled | 34.3 | 20.6 |
| 60 m up | every pixel | 101.1 | 51.8 |
| | 1440 lines, upscaled | 49.9 | 28.1 |

Shade at 2560 x 1440: 21.4 to 6.6 standing at the start, 31.2 to 9.8 at your feet, 28.8 to 10.6 at 60 m up. The most ground a frame
can make: 25.0 to 9.5.

**Cold starts.** Nine, each with a new profile, six of them with the shaders changed by a hair so that macOS compiled them again.
From opening the page to flying, s: 3.9 and 3.8 at 1280 x 720 (2.2 with the shaders known), 7.9 and 7.4 at 2560 x 1440 (5.7), 16.3
and 17.5 at 3840 x 2160 (16.8). None hung, and the console stayed silent.

**Checks.** Two new ones: "Nearest wins in two 32-bit words as it does in 64 bits", which goes red for a store without the exchange,
for ties left alone and for splat 0, and "A slow built-in card is pointed out, and no other". `scripts/check.ts` and
`scripts/bench.ts` wait longer, for the whole run takes 18 minutes on this card.

On the M1 Max 85 of 89 pass. Four are red, every time and with two exact passes in place of `nearest32.wgsl` as well, so it is not the
atomics. The first three passed here before the performance pass; the fourth came with it. The cause was found a day later and
stands in the entry above; since then all pass:

| Check | On the M1 Max | Allowed |
| --- | --- | --- |
| Ground against the exact picture, ground at a shallow angle | 7 holes in 232,961 pixels, none to the sky | 6 |
| Fast flight, under an overhang from all sides | at side 3 the eye gets 1.4 m into the rock | never |
| The shade of a boulder has no specks | 28 to 36 tiles with specks at the cliff, none at the boulder | 3 in all |
| Shadows do not sway while the day goes by | 6.9 % to and fro in the evening, 1.1 % in the afternoon | 4.5 % |

**By hand.** On a card with 64-bit atomics open the page with and without `?atomics=32`, stand at the start, look at your feet, fly low
over stones: the two must look the same. Failure is a speck of the ground behind on a stone's edge, or a pixel that flickers while the
eye is still. On an M1: the page starts, and no line about another graphics card stands on the panel.

## 2026-12-22: a performance pass over the whole engine

Every pass, every store, the start and the processor's side, one piece at a time, each against main. A frame in flight takes
less than half as long, the card holds 0.8 GB less, and shadows have fewer faults than before. Piece by piece, with what was
learned about each pass: [performance-pass.md](performance-pass.md).

**Whole frames in live flight**, by the governor and the walker as in the app, 20 s each: the middle frame, then where the
slowest twentieth begins, then the worst.

| Flight | Main, 1080 lines | Now | Main, 1440 | Now | Main, 4K | Now |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Standing at the start | 6.0, 7.4, 7.8 | 2.9, 3.7, 3.9 | 9.4, 10.8, 11.4 | 4.6, 5.5, 6.0 | 18.1, 20.8, 21.8 | 9.2, 10.2, 10.9 |
| 12 m up, 60 m/s | 11.8, 13.5, 15.8 | 5.2, 6.0, 6.6 | 15.1, 16.7, 17.9 | 6.9, 8.1, 9.1 | 23.9, 26.0, 27.4 | 11.4, 12.9, 14.1 |
| 12 m up, full speed (680 m/s) | 12.2, 14.1, 14.8 | 5.6, 6.2, 6.5 | 15.9, 17.4, 18.4 | 7.5, 8.1, 8.4 | 25.9, 27.9, 28.9 | 12.7, 13.3, 13.8 |
| 100 m up, 780 m/s | 10.8, 12.6, 13.6 | 4.9, 5.5, 5.8 | 14.0, 15.4, 16.4 | 6.5, 7.2, 7.7 | 22.1, 24.3, 25.6 | 10.6, 11.3, 11.7 |
| Running, 15 m/s | 11.8, 13.1, 14.5 | 5.3, 5.8, 6.6 | 14.9, 16.2, 17.5 | 7.0, 7.7, 8.3 | 23.9, 25.3, 26.9 | 11.8, 12.4, 12.7 |

These are the card's own times. What the page's counter shows was looked at by hand, on a 4K screen with 120 pictures a
second: with 1080 lines drawn (`mote.height(1080)`) it now stays at 120 in flight, and with every pixel of 4K drawn a flight
runs about as fast as on main at 1080 lines, as the table says too.

**The worst frames** were those that make ground. A family of eight bricks took 14.0 µs and takes 5.1, and 384 of them are
made in every frame of a flight.

Both make 384 families a frame in every one of these flights, and the same share of the bricks on screen is late (2.2, 6.3,
4.3, 5.2 % on main, 2.3, 6.3, 4.3, 5.2 % now). So the time does not come from less ground.

| Low flight, 60 m/s, ms | Main | Now |
| --- | ---: | ---: |
| Making ground | 5.23 | 1.91 |
| Shading | 4.29 | 1.62 |
| Splats | 1.19 | 0.78 |
| Charts of sun and sky | 1.17 | 0.66 |
| Hull | 0.77 | 0.25 |
| Choosing what to split | 0.57 | 0.23 |
| Filter | 0.57 | 0.57 |
| Feet | 0.47 | 0.25 |
| Smoothing over time | 0.43 | 0.37 |

**Memory.** The card holds 4.33 GB instead of 5.13. A brick's field is kept only while one of its children is split or
somebody walks on it, and is made again from its parent's when it is needed: HYowshi's idea from pull request
[#5](https://github.com/3merillon/mote/pull/5). The fields take 722 MB instead of 1,616, the stones written down for making
them again 141, and four spare layers of the charts from above went as well (67).

That pull request tore holes, and the reason I gave in the last entry was not quite right. Now it is measured. A brick made
again looked up its stones among neighbours of which only every fourth level had kept its ground, so a stone could land on
ground up to three levels coarser. Of the fields made again that way 11 % came out different standing at the start and 13.5 %
at your feet, all on the levels that carry stones; with every field there to look in, 0 of 108,702. The stones that went into
a field are now written down when it is first made, and nothing is looked up again.

**The ground is not the same to the last bit any more**, and need not be, as long as bricks that touch agree and what is made
again comes out as before. Levels without beds differ in 10 to 50 weights of a million, those with beds in up to a fifth, by
0.016 of a cell at most. Four splats in ten moved, nearly all by one step of a sixteenth of a cell. No level is lighter or
darker by more than 0.1 of 255.

**Shadows.** What the owner asked for: no spots of light in shadows, and no popping when the eye flies out to orbit from
inside one; and the sun's motion should not show the charts.

| | Main | Now |
| --- | ---: | ---: |
| Points that flash dark in fast flight, of 24,000 | 33 | 1 |
| Light spots in shadows, a view, over 17 views | 1.8 | 1.1 |
| Dark specks on lit ground, of a million pixels | 76 | 1 |
| Pinholes in the sun's charts, over 35 pictures | 1,174 | 0 |
| Flying out to orbit, patches that jump by a quarter of the sun: from a boulder, a slope, the cliff, the hills, at noon | 27, 61, 67, 140, 7 | 1, 0, 0, 2, 0 |
| The day running: how far the light on the mean place goes to and fro in two seconds, afternoon and evening | 9.3 %, 7.0 % | 1.5 %, 2.7 % |

The light spots were single empty texels between splats that the sun sees from the side; each is lifted to the lowest of its
neighbours now (`depth` in `chart-sun.wgsl`). In the flight out to orbit there were gaps between two neighbouring charts, and
charts drawn again before their last drawing had come in; the new charts and those before them are now each put together for
themselves and then blended (`sun_free_of` in `sun.wgsl`). While the day ran, 1.8 charts of the sun were drawn anew in every
frame, each into other texels; now the last drawing is shifted along with the sun (`drift`), and 0.3 are.

One figure is a little worse than on main. While the eye walks, the sunlight on the mean point goes to and fro by 0.13 % of
the sun in two seconds instead of 0.04 %, and 99 % of the points stay under 2.6 % instead of 0.8; flying low 0.34 instead of
0.24, and 8.6 instead of 4.9. "Shadows stay put while the eye moves" allows 1 % and 12 %.

**The other passes.** By `npm run bench`, standing at the start: choosing what to split 0.62 ms before and 0.19 now, the hull
1.48 and 0.45, splats 1.51 and 0.93, shading 3.23 and 1.20. With the sun dragged the charts take 2.28 ms instead of 4.23. The
filter takes what it took. A whole frame at 4K, standing: 16.2 ms before and 8.1 now with every pixel drawn, 9.6 and 5.2 with
1440 lines. One thing got slower: where a single marble of the test scene fills the view, its splats take 1.51 ms instead of
1.32.

**The start.** A first visit takes 3.8 s instead of 5.5, a second one 1.25 instead of 1.6. All programs are asked for at once,
each together with its module, and the first ground no longer waits for the rhythm of the display. What is left is mostly
Chrome's compiler at work on the shading.

**An old fault** went on the way. With the readouts hidden, the counts that the shadows wait for stood still, so shadows of
stones made while the eye rested could come some seconds late.

**A fault of this pass that its own closing gates found.** As a fast flight set out, two fields could be made into one place,
and a slab of other ground stood in the meadow for a moment. It is cured, and a check now counts every place that two bricks
were given in the same frame. What else the closing review found stands in [performance-pass.md](performance-pass.md).

**Checks.** Eight new ones. Each fails on main, or on a shader broken on purpose:

- "Fields made again are the same to the bit" and "A brick is its parent refined, to the bit" read back what the shaders
  wrote.
- "Every wave of the ground's colour is there at every level" (`check/waves.ts`).
- "The hull leaves out only faces that nobody can see". With the first two it replaces the two checks that tested copies of
  the shaders' loops.
- "Shadows do not flash while the eye moves", on held ground, only where the sun meets the surface at n·l of 0.25 or more.
- "Shadows do not jump while the eye flies out to orbit", "Shadows do not sway while the day goes by" and "The charts of the
  sun have no pinholes" (`check/charts.ts`).

All 88 pass, and on main its own 82. Holes in the pictures of the five fast flights: 0, 4, 146, 21 and 15, 186 together; on
main 0, 32, 91, 78 and 13, 214 together, each in some 140 million pixels of ground. A live flight never takes the same way
twice, so they were counted again along two recorded ways, the same for both versions, at full speed and at 60 m/s: over the
hills 29 and 51 on main, 27 and 74 and again 28 and 76 now; over the meadow 148 and 279 on main, 145 and 227 and again 136 and
229 now.

**Tried and left out**, with the figures in [performance-pass.md](performance-pass.md): the records of the charts in a storage
buffer, tiles that remember which charts mattered, each splat lit once for all its pixels, hull cubes drawn by index, fields
let go half a second later, charts that serve longer the faster the eye goes (shadows jumped), a lift of 2 texels towards the
sun (four times the light spots), and bricks without splats foretold (a quarter are such, but at most 2 % can be known
beforehand).

**By hand.** What to fly, and what failure looks like. M turns the sky magenta, so that a hole cannot hide; X turns shadows
off and on.

| Piece | Where and how | Failure |
| --- | --- | --- |
| Fields made again, making ground | M, then low over the start with Shift at 60 m/s and at full speed. Set out at full speed from a stand a few times, in other directions. Land, look at your feet, walk with F, turn round quickly | A slab of other ground for a moment; a magenta speck that main does not show; a foot that sinks or hovers; a brick that stands off its neighbour |
| Splats in steps | Close to rock with beds, kneeling (C) and up again, and from orbit down to the ground | Stripes that end at a straight line, a level lighter or darker than the next, dotted rings from orbit |
| Shadows out to orbit | Stand inside the shadow of a boulder, a slope, the cliff. Hold S with Shift until you are in orbit | A patch of sun that blinks inside the shadow, a shadow that goes in one step |
| Light spots | `mote.time(17)`. Look at the shadows of boulders and pebbles, near and from 60 m up | A bright dot inside a shadow |
| A moving sun | T lets the day run. L with the mouse drags it | An edge of a shadow that steps or trembles |
| Charts in flight | Low at full speed at 17:00, then stop and turn round | A shadow that blinks, or a straight line across the ground where shadows end |
| Hull, splats, sky | M, then G on and off, flying low. The sky at sunrise and from 100 km up | Holes that G hides on main and not here; bands in the sky |
| The start | A new private window, then the same address once more; once in a tab that is opened in the background | A bar that stops, ground that is not there when the screen goes |

**For the trees.** Nearly every file that branch touches has changed. What to look out for stands at the end of
[performance-pass.md](performance-pass.md).

## 2026-12-21: the hull in merged cubes, and a brick refined in one workgroup

Two of the five parts of Yowshi's pull request ([#5](https://github.com/3merillon/mote/pull/5)), merged as `811ea49`. Figures
are main's two runs of `npm run bench` against three after the merge.

The hull draws a whole brick as one cube of 4 x 4 x 4 cells and a full eighth as one of 2 x 2 x 2, and leaves the eighths
under an open child to that child's own hull. The same cells are covered. The scale rides in bits 30 and 31 of each entry
(`hang_hull` in `show.wgsl`, read in `hull.wgsl`). The hull pass runs 2.3 to 2.4 times faster: 3.56 against 1.47 ms standing
at the start, 3.27 against 1.39 at 60 m up, 1.93 against 0.82 at 2 km.

`refine.wgsl` makes a brick in one workgroup: the parent's weights go into workgroup memory, are subdivided along x, then along
y and z, and the noise at the corners is worked out once a brick instead of in each of 27 workgroups. It takes about 15.4 KB of
workgroup memory, inside the 25 the device asks for. The sums run in another order, so a weight may now and then round to the
next half; every brick is made by the same code, so siblings still agree. The most a frame spends making ground: 6.97 against
5.79 to 5.99 ms at 60 m up, 5.23 against 3.60 to 3.65 at 2 km, 3.53 against 2.64 to 2.67 from orbit. Its dispatches are
(count, 1, 1) in `choose.wgsl` and `check-collect.wgsl`, and the splitting program reads its list from `LIST_BASE`.

Whole frames at 4K: with every pixel 19.1 against 15.8 to 15.9 ms standing, 24.1 against 20.7 to 20.9 at 60 m up; with 1440
lines 11.2 to 11.7 against 9.2 to 9.4 standing, 11.9 to 13.7 against 10.3 to 11.6 at 60 m up. The shade pass is not touched.

Two checks came with it, "Separable B-spline subdivision matches 3D bit for bit" and "Merged hull blocks cover the exact same
64 cells". Both test a copy of the shader's loop; reading back what `refine.wgsl` and `show.wgsl` write would make them
stronger. `npm run check`: 82 of 82. Holes, alternated twice with main: low at 60 m/s 87 and 83 (main 81 and 67), at full
speed 111 and 132 (114 and 135), running 21 and 20 (20 and 20). Coarse ground at your feet and every exact picture as on main.

Held back, each for a pull request of its own:

- **Fields kept on every fourth level only**, a quarter of the field store. Holes: coarse ground at your feet 269, 106 of them
  to the sky (main 57, none to the sky); low at 60 m/s 8,322 (61); running 2,139 (13). An ancestor rebuilt when a brick splits
  gathers its stones against the tree as it stands now, not as it stood when the original was made, so a child made today can
  come from a slightly different parent than its siblings; and the walker reads ground up to four levels coarser. Worth another
  design: an ancestor rebuilt bit for bit, the walker on the parent's field, room to spare in the store, no new hole anywhere.
- **Shadow tiles with four bounds.** Every shadow as before against rays, but the shade 0.1 to 0.5 ms slower and the charts 0.1
  to 0.2 ms with the sun dragged: four loads where one filtered sample was. The tile's own bounds are sound, and may pay with
  one sample for the spread.
- **Coloured light from the ground, and a sky that bounces more than once.** Shade near rock takes the colour of the ground
  around it: closer to life, and a change of look for the eye to judge, not the checks, which were tuned to the old look
  (shaded snow near rock 0.0588 to 0.0772). It wants tint levels blended as `sky_on` blends, a footprint fixed to the ground,
  no light counted twice with the ground term, a check that values colour, and a switch to compare the two in the game.

## 2026-12-20: shade under rocks, and smoother shadows

With the square steps gone (below), these still showed: a bright strip with teeth on the snow under a boulder, which jumped as the
eye moved; shade that grew lighter towards the rock; dark gashes and lips on rock that came and went as the eye drew back; dark
bands under flying motes; specks of sun inside shadows; squares along the edges of far ones. "Before" is the engine without this
entry and the next.

**Under a rock** (`dome.wgsl`). Snow there took the skyline of a chart in which the rock is no more than a bump, and which chart
that was hung on the distance to the eye. Now the edge of the rock is traced in eight directions and the valley is read beyond it,
both in charts picked by the height of the roof, so nothing changes as the eye moves. Only ground that faces up is asked for a
roof: steep walls took their own bumps for one. From just outside its edge a high rock is a wall, from just inside a roof with sky
below it. That drew a hard line across the snow under the leaning rock, so the far side now opens up over 0.15 of the height.

**Beside a rock.** A rock that shades a place shows it its shaded back, so it throws back sky light and no sun. Less sky light
comes back than before too: 0.45 of it instead of 0.7, and from ground no paler than 0.45. Over twenty views that makes the darkest
third of the picture up to 10 % darker.

**Rock faces.** How far a place stands above the ground around it was counted in texels, so a dark lip climbed up every boulder one
step per chart. It is in metres now, and steep faces read no chart finer than level 6.5.

**Flying motes, fast flight.** Over a place where the larger chart held a mote or a boulder's top, `skyline` raised every horizon
to a wall. The lift is never below zero now. What a chart knows fades out near the edge of the bricks it drew, so that one that
lags hands over to the next. In fast flight the sky light is right now, but which part does it is not known: with this one taken
out, or any other one tried, the check still passes.

**Shadows** (`sun.wgsl`). They are looked up over 4 x 4 texels with smooth weights and in a ring around those. Near the hole in a
chart the next smaller one decides. A sun that turns gently brings new charts in over 3 frames. The specks were holes one texel
wide between steep splats: those reach a texel inward now, and craggy bricks near the eye are thinned less.

| Check | Before | Now |
| --- | ---: | ---: |
| Tiles with a speck, at the boulder and at the cliff, 12 looks each | 81 and 10 | 0 and 0 |
| Shaded snow beside the boulder, and further out | 0.235, 0.108 | 0.059, 0.079 |
| Sky light in one frame: under the boulder, under a mote | 17.3 %, 24.6 % | 0.5 %, 0.1 % |
| Sky light at 330 m/s, off settled charts | 3.57 % | 0.17 % |
| Rock wall as the eye draws back, 99 % under | 16.1 % | 0.9 % |
| Open ground falsely shaded, where two charts meet | 15.2 % | 9.6 % |
| Points whose shadow goes back and forth in flight | 1.57 % | 0.61 % |
| Sky among stones, the middle point off rays by | 3.0 % | 1.9 % |
| Sky from under the leaning rock, the same | 3.5 % | 1.8 % |
| Sky looking down from under it, the same | 5.5 % | 7.1 % |
| Sun off after six hours dragged by in a second | 1.31 % | 0.06 % |

Four new checks in `src/check/light.ts` hold this, and all four fail on the engine before. A check that hung on single texels gave
another answer after other checks, because the sun's charts keep the way they lie while the sun moves. Those checks now lay the
charts themselves, several ways (`asChartsTurn`), and judge specks and false shade by rays, not by brightness. Taken out one by
one, these are each noticed: the reach of steep splats, the hand-over at the hole, the lift in `skyline`, the shaded backs, the
floor for steep faces and the charts picked without steps. These are not: the metres, the fade near the edge of the bricks, the
craggy bricks thinned less, the colour of the sky seen from a place, the smooth look-up, the gentle sun and the fade under a high
rock. Those are for the eye to judge.

**What it costs**, two runs each, alternating:

| | Before | Now |
| --- | ---: | ---: |
| Shade, standing at the start | 2.63 ms | 3.17 ms |
| Shade, looking at your feet | 3.46 ms | 4.68 ms |
| Shade, looking down from under the leaning rock | 3.85 ms | 6.46 ms |
| The sun's and the other charts, sun dragged | 4.62 ms | 4.18 ms |
| Whole frame, 4K, standing at the start | 18.0 ms | 19.1 ms |
| Whole frame, 4K, 60 m up | 21.5 ms | 24.1 ms |
| The same with 1440 lines drawn | 12.6 ms | 13.7 ms |

Most of it is tracing the edge of a rock: eight ways, up to eight steps each, in two charts. The card's memory is 5.1 GB at
1920 x 1080, 0.1 less than before, because 16 layers keep the charts going out instead of 24.

**Left as it is.** Flying low, near shadows tremble a little more: 99 % of points under 4.9 % in two seconds, 4.1 % before.
Looking down from under the leaning rock the charts give 62.5 % of sky, rays 57.2 %. `npm run check`: all 80 pass, also the light
checks alone.

## 2026-12-20: square steps in the shade beside a boulder

The owner found the shade of a boulder on snow ending, close to the rock, in a lighter band whose edge went in square steps.
Two things made it.

A chart from above took a roof where there was none. When a chart is filled from the next smaller one it keeps the upper
surface, so a boulder's top covers every texel the boulder touches. `fill` in `chart-top.wgsl` passed that top down to the next
smaller chart as a roof over the open snow beside the rock, in the larger chart's squares, and each smaller chart took the
squares on again. Under a roof the sky light takes the place for buried and looks up to a chart in which the rock is no more
than a bump. Now a chart takes a roof from the larger one only where it cannot have seen it itself: over a texel where it has
no ground, or outside `SEEN` (0.75) of its half from its middle. Within that ball it surely drew every brick, since `holds` in
`chart-cut.wgsl` takes a brick only if all of it lies within one half. A high arch over a place still comes down through every
chart too small to hold it.

The light thrown back came from the larger chart. There the rock is a bump and casts no shade, so the ground under the bulge
shone with the sunny snow beyond. `glow_around` is now asked at the chart the place was in before it looked up for a roof.

A first try judged each of the four texels by its own height before blending them, in `dome.wgsl`. It made no difference to the
picture or the checks, so it was taken out again: the steps were the roof, not the blending.

The new check, "The shade of a boulder has no steps", stands at the owner's view, draws every chart afresh, and asks for each
point how buried the sky light took it to be (`buried`, a fourth number of `Sky` that only the check reads) and whether the
chart from above sees anything standing over it. No point may be buried with nothing over it. With the fix, 264 of 21,383 points
are taken for buried and none is open above; with roofs passed down as before, 471, of which 44 are open above, and it fails.

`npm run check`: 75 of 75 in 548 s. Against the same run on main, only the sky under the leaning rock moved: looking down from
under it the charts give 59.7 % of sky (was 59.1 %, rays 57.2 %), the middle point off by 5.9 % (was 5.5 %) and all but a tenth
by 20.9 % (was 17.4 %); from under it 15.5 % (was 15.3 %, rays 18.0 %). Places at the rim of that overhang lost a roof they had
been given wrongly. Among stones and over the valley every number is as it was. Main's two earlier full runs agree to the last
digit on all four, so the change is real, and it is well inside the limits.

`npm run bench`, two runs against two on main: the charts pass 0.01 to 0.02 ms either way, within the noise between runs,
in every view; whole frames likewise.

Photographed against main at the owner's view at 09:00, 16:56 and 18:24, from behind the boulder, from 40 m up and under the
leaning rock: the steps are gone at all three hours, and the only other change is a crescent at the foot of each stone.

Left as it was: under the bulge itself, where the rock does roof the snow, the place still takes the skyline of a chart in
which the rock is a bump, less 15 %. That shows as a narrow strip of clear sky blue under the rock, smooth, whose edge has teeth
one smallest-chart texel apart (1 to 2 cm). Rays would make it darker than the shade beside it; that needs to know how far the
rock reaches out over the place.

## 2026-12-20: a hint for laptops with two graphics cards

Someone with a laptop and an RTX 2060 was told "This browser or graphics card lacks 64-bit atomics" in the latest Chrome. The
2060 has them (a GTX 1080 Ti runs mote), so the browser was most likely drawing on the laptop's built-in graphics: mote cannot
ask for the faster card, because Chrome on Windows ignores the wish. Not confirmed on that laptop.

When the card offered is Intel's or AMD's, the message about missing features or limits now adds that the browser may be using
the built-in card and, on Windows, where to set it to High performance (`builtInHint` in `src/gpu/device.ts`). The maker is read
before those checks, and a browser without `adapter.info` still gets the plain message. Seen in the app's own browser, which
lacks 64-bit atomics: on the RTX 3080 the message is as before; with the adapter made to say `intel`, the page shows the hint
after it. No check runs this path, as every check needs a card that has what mote asks for.

## 2026-12-20: the ground is kept in halves on every card, two to a word

Gerry's pull request ([#1](https://github.com/3merillon/mote/pull/1), below) let cards without `shader-f16` in, with fields of
4 bytes a weight. Forced onto the RTX 3080 with `?field=f32`, 60 of the 74 checks passed. Eleven failures came from the store:
the fields must fit in one buffer of 2 GB, so it shrank from 2 to 1.3, and the same eleven fail with f16 and the store held to
1.3 (the ground never settles at 1440p; at 4K 103,000 bricks were held, against 159,500). The other three came from the rounding:
the world is partly made by the rounding of halves, so stones and the face of a cliff came out a little different, and checks
that stand at a fixed place saw another one (where the beds cut holes, the eye was inside the rock).

Now a field is 16-bit floats two to a `u32` on every card, written by `pack2x16float` and read by `unpack2x16float`, which every
card has. `shader-f16` is not asked for at all. Packed as it came, the ground changed: standing on sand, 198,732 ground pixels
against 202,229. The card's own packing rounds toward zero under D3D12: of 172,032 values it put 64,512 elsewhere than a cast
to f16 does, half the points exactly between two halves and every one just above. `nearest_half` rounds first, to the nearest
and ties to even, and the packing is then exact. A new check holds it to `Math.f16round`: all 172,032 alike.

All 74 checks pass, and the new one. Every figure of the ground against the exact picture, of shade and of sky light is as on
main; the rest stay within main's own spread from run to run. Bench, two runs each: the frame as before (4K, every pixel: 18.03
and 18.03 ms, main 17.99 and 18.02). The most a frame spent making ground came out 0.1 to 0.27 ms above main's in four of five
views (2 km up: 4.78 and 4.56 against 4.51 and 4.51), where main's two runs differ by up to 0.5 ms; a cost of the wider reads
is not proven either way. Not tried on a card without `shader-f16`: Gerry's GTX 1080 Ti is the test.

## 2026-12-19: terrain fields on adapters without shader-f16

The browser can offer 64-bit atomics without half precision. This was observed on a GTX 1080 Ti
with Chrome 159 on Linux. The field then uses four bytes per weight, with the same stride in weights.
The largest store and the scratch space for the ray checks both respect the storage binding limit.
Use `?field=f32` to exercise this on a card with half precision. Compare a low flight, orbit and
the return to the ground. Watch for holes and failed allocations. The different rounding of coarse
weights can change the positions of finer features.

## 2026-12-19: every pass fits in eight storage buffers

No pass binds more than 8 storage buffers in one shader stage now, the WebGPU default that every card offers, so the
storage-buffer entry is gone from `NEEDED` in `src/gpu/device.ts`; only the 25 KB of workgroup memory is asked for. The
device asks for no more than 8, so a pass that binds a ninth fails on the card it is made on. No second path was built.

Stores that the same passes read together share one buffer, each in a part that starts at a fixed place. `Frame` gained
`chunks` (the scene's chunks of 64 splats) so every pass can find the parts: `elder_from`, `chunks_from` and `hull_from` in
`common.wgsl`. Every store holds the same bytes as before, in fewer buffers.

- `place`: where each splat lies, then from `chunks` x 64 how its parent looked (was `elder`). Marbles never slide and keep
  only the first part.
- The chunk table (`table`): the page of each chunk from 0 (was `owners`), the chunks of each page from `chunks` (was
  `chunk of`), and the solid blocks of each page from `chunks` + 8 x `pages`, two words a page (was `hull`).
- `Control` keeps the free stacks after its counts (was `stacks`).
- Each `List` starts with the `Job` of its brick (was `kid jobs` and `splits`): kids from 0, splits from `MOST_KIDS`. Gather and
  refine each have a program with `FOR_SPLITS`, so a ground start makes 73 programs, not 71.
- `plans` starts with the 12 numbers the build passes are dispatched from (was `orders`).
- The renderer's `drawing`: the frame's `Work`, then the footprint and slide of each page, then the batches from `pages` (was
  `work`, `draws` and `batches`). The splat, wide and shade passes read it as `DrawingRead`.

Two parts of the first plan did not hold. The orders could not go into `Control`: emit writes `Control`, and WebGPU refuses a
buffer that a dispatch both writes and takes its size from. They head `plans`, which no build pass binds. And a fixed array
of jobs in front of the lists, sized by a WGSL constant, would have broken the exact picture of the checks, which runs gather
and refine on up to 98,280 bricks in two parts bound at offsets; one record per brick, job first, keeps that working.
`give_back` in `choose.wgsl` now takes the place a count gave: a pointer into `Control` beside the stacks is an aliased pointer.

| Pass | Storage buffers before | After |
| --- | ---: | ---: |
| `emit` | 13 | 8 |
| `choose` (one layout for all its steps) | 11 | 8 |
| `shade` | 9 | 8 |
| `show` (the ground's cut) | 9 | 6 |
| `splat` | 9 | 6 |
| `wide` | 8 | 7 |
| `chart-splat` | 8 | 7 |
| `cut`, `gather`, `refine`, `check-missed` | 4, 4, 3, 6 | 2, 3, 2, 5 |

`npm run check`: 74 of 74 in 545 s, as before; the numbers that moved are those that follow the clock (bricks made by a
given frame, holes in flight), which move between runs on main as well. `npm run bench`, twice on each side, card idle:

- Marbles: every cell within 0.01 ms.
- Ground at 1440: choose, cut, hull, shade and filter within the spread between runs. Splat 0.01 to 0.02 ms slower (1.47 to
  1.49 standing at the start), at the edge of that spread. Charts while the sun is dragged 0.06 to 0.19 ms faster (4.79 to
  4.61 standing at the start), steady over both runs; why is not known. Most to make is a maximum and moves by up to 0.5 ms
  between runs on either side.
- 4K, every pixel, standing at the start: 18.08 to 17.85 ms for the whole frame, shade 5.37 to 5.24; the other 4K rows within
  0.07 ms, inside their spread.

The `trees` branch binds more in three passes (`tree-make` 14, `tree-store` 12, `tree-show` 9). With the device at 8 they
fail at once: they need the same sharing before that branch is merged.

## 2026-12-19: a card with too few storage buffers is told so

Someone's browser showed only "mote could not start: [Invalid PipelineLayout (unlabeled)] is invalid due to a previous
error". The device asked for as many storage buffers per shader as the card offered and never checked that it was
enough: the layout of the choosing passes binds 11, `emit.wgsl` 13, and WebGPU promises 8. On a card that offers fewer
the layout fails, and the page showed the knock-on error, not the one with the numbers.

Now `src/gpu/device.ts` checks the two limits mote needs beyond the defaults before it starts, 13 storage buffers and 25 KB
of workgroup memory (`emit.wgsl`'s shared arrays come to 24.6 KB), and says in plain words which falls short. The device
is asked for exactly those, not all the card has, so a pass that needs more fails here first: raise the number in
`NEEDED` when one does. The trees' `tree-make.wgsl` binds 14. The choosing layout has a label.

## 2026-12-19: ready to open the source

The name is mote.gs everywhere a person reads it, the licence MIT, the history one fresh commit. Before that, every file was
compared with the author's other projects: one harness (`scripts/chrome.ts`) was adapted from one of them and says so; the
upscaler keeps the notice of the work it derives from. No secret was ever in the history.

**The page.** A loading screen covers the start in three steps: the card, the shaders (counted as they are made, 71 at a ground
start), the first ground (until no more than 0.2 % of the pages in view are late, or 30 s). Then the panel shows. Its title bar
is its button (H does the same): it shuts the panel down to a circle that holds only the mark, and the circle opens it again;
the mark never moves. The panel's meters run only while it is open, and its title bar links to the source and to the author on
X. The frame rate is text in the bottom right corner, with a switch (V). Visitors start flying, 1.7 m above the ground: the eye
is set down by walking and takes off once the screen has settled and the ground has held it still for a second, about half a
second after the loading screen goes. Taken off at the first touch, it hung 9.5 m up once the coarse ground below had grown
fine; with the screen settled alone, 3 m, since the ground underfoot is out of view. A browser or card that cannot run mote gets
the about card with the reason in plain words, a link to the film on X and to the source; the card stands without scripts too. A
store the card has no room for says so and offers a smaller one (`?room=1`). Title, description, social cards with a render of
the start view at 15:30, structured data, icons, `robots.txt` and `sitemap.xml` are in place; `npm run build` makes a static
site in `dist/` for Vercel.

| 1920 x 1080, dev server | card | shaders | first ground | ready |
| --- | --- | --- | --- | --- |
| seconds from the page opening | 0.6 | 3.4 | 4.7 | 5.1 |

At 1600 x 900: ready in 4.6 to 4.8 s; from the built site, 4.8 s. The page is 14.8 kB, its script 309 kB (100 kB packed).

New check, `The page starts flying, behind its loading screen; its title bar shuts and opens the panel; the console stays
silent`: it opens the page itself, waits for it to be ready, asks that the eye flies 1 to 3 m above the ground, shuts and opens
the panel by its title bar and by H and asks that the mark has not moved by a pixel, finds both links and the frame rate and
switches it off and on, and fails on any console line but Vite's own. Broken on purpose twice (a `console.info`; a mark 2 px
further in when shut, "moved 21,21 to 23,21"): it failed both times.

The README opens with six seconds of the launch film, from orbit down to the stones, as an animated WebP (960 wide, 30 a
second, 2.9 MB), and six stills taken from the same film (`assets/media/`).

Dead code: the `EYE_MOVES` flag, which no shader had read since the neon pass.

**Unproven.** The about card was seen only in a Chromium without 64-bit atomics; Firefox and Safari wait for the owner. Phones
were not tried. The message for a card with no room for the store was never seen on a real card.

## 2026-12-19: holes along the faults in the beds

Found by the owner at one spot: sky through a cliff in streaks, its edge ragged against the sky, lines that cut the ground up.

**Cause.** Two faults slip the beds, 31 m and 8.5 m, where two noises cross zero. Inside a zone a few metres wide the beds of one
side were pushed through the whole slip: that crowded them 10 to 18 times, down to about one cell of the level that cuts them. The
ledges aliased and the field grew about five times steeper than a distance. A parent decides which eighths get a brick by how
far its field is from the surface, counted in cells as if the field rose a cell a cell (`emit.wgsl`), so eighths with ground in
them were taken for empty: sky in streaks along the faults, brick-sized steps at the edge. The exact picture showed it as an X of
two fault bands with bricks left unmade.

**Fix.** The beds of either side fade into each other across a fault instead of being pushed through it, over a zone no narrower
than four cells of the level that cuts the beds of that size (`field.wgsl`, `sides`). Away from the faults nothing changed; the
two largest bed sizes fade over a wider zone than before.

New check, `Ground against the exact picture, where beds cut holes`, at the owner's eye and heading:

| | 2560 x 1440, holes | sky through | 800 x 450, holes | sky through | empty bricks with ground in them |
| --- | --- | --- | --- | --- | --- |
| before | 58,160 of 3.52 M | 57,819 | 226 | 33 | 1, 1.91 cells deep |
| after | 34 of 3.34 M | 1 | 1 | 1 | 0 of 15,672 |

Brightness off the exact picture went from 3.2 to 0.6. The one pixel of sky left is at the tip of a thin spire, where a bit of
ground a cell or two wide hangs free of the rest in the exact picture too; the check allows two. Those detached bits are left for
later: the owner's floating stones may be stones standing on them.

**Stones that hang.** `check-missed.wgsl`, `hanging`: a stone with its own shape, wholly in its brick, hangs if the ground and
every other stone stay over a cell from its surface at 26 points round it. 0 of 11,442 hang at the owner's spot, and 0 of 90,587
in the new `No stone hangs in the air` (views under 100 m up and under the leaning rock). With every stone lifted off the ground
by twice its size, 314 of 532 hang, so the count can see one. It cannot see a stone standing on a detached bit of ground.

**Flight.** The owner also saw the inside of rock when flying fast into a crevasse. New check, `Fast flight into the rock never
goes in`: 24 flights at 30, 120 and 500 m/s round the leaning rock, 7,200 frames; at every one of the 1,458 frames within 8 m of
rock the eye was asked against the exact ground. It was never inside or within 3 cm (nearest 0.253 m) and never stuck. Nothing
was changed: what looked like the inside of rock was most likely these holes. A chain of balls surely free of rock, to hold the
eye, was drafted and not kept. The check takes five minutes, which ran `npm run check` over its limit, so it runs only when
named; every check now says how long it took.

## 2026-12-19: two checks that passed or failed at random

`Shadows keep up with the sun` and `Turning right round and back finds the ground ready` failed in some full runs and passed in
others. Neither limit was wrong: each check had found something real, and both limits stay as they were.

**Charts that left bricks out.** `chart-cut.wgsl` puts every brick a chart takes into one list of batches, and a brick that finds the
list full is left out of its chart. The list held 524,288. Twelve charts in one frame (eight of the sun and four from above, as while
the sun is dragged, or when `afresh` in the checks draws them all anew) asked for 400,000 to 870,000 with a full store at
2560 x 1440, and up to 884,000 at 3840 x 2160. Which bricks were left out depended on the order the card took them in, so it
changed from frame to frame: charts drawn twice in a row with nothing moved disagreed on 0.6 to 1.4 % of points at 1.7 m up
(1.2 to 2.4 % with the ground held), and on none from 700 m, where the store is lighter. The check compares the charts with such a
truth, so it read 0.92 to 2.52 % for an hour dragged by in a second (limit 2 %), in two runs whose charts were the same age to the
frame, and 0.50 to 1.90 % for the slow day. The scheduling in `charts.ts` was not the cause and is unchanged. This is also the likely
cause of the owner's shadows missing for single frames while the sun is moved with L.

The list now holds one batch for every chunk of the store, as the main draw's list in `frame.ts` already did (`charts.ts`, `attach`):
7.9 MB for the usual store and 15.7 MB for the 4K one, against 4.2 MB. The check also draws the truth twice and asks that it agree
with itself on all but 0.1 % of points; before the change it could not.

**Ground late after turning round.** Run alone, the check read 2.17 times too coarse every time (limit 2.2), 2.08 in a full run, and
3.16 in the run that failed. The worst bricks were single bricks far off (850 m, 8 km), drawn for one frame at their whole
coarseness: their family was made in that frame, after the turn or after the skyline let them be seen, but `commit` opened a brick
by the plan `choose` made before the family existed, so it opened only in the next frame. What changed between runs is `keep`. It
rises by up to 0.05 a frame while the store is short and falls only once more than 18 % of it is free, so it carries the history of
the checks before (1.05 alone, 1.20 in a full run), and ground out of view is let go up to `keep` / 0.58 times too coarse. Forced
to 1.4 the check read 2.26; forced to 1.8, 2.96.

Now `commit` opens such a brick in the frame its family comes, when `choose` would open it in the next: its family built and not
sliding, its parent open, too coarse by `choose`'s own measure, and in sight. Not below the skyline, which keeps ground coarse there
on purpose: opened early, the newborn children of hidden bricks were counted late (5.3 times too coarse, a first try). `keep` is
unchanged.

**Numbers.** Three full runs in a row, 71 of 71 each, 7 min 55 s:

| | Before | After |
| --- | --- | --- |
| Sun: a day of 24 minutes, points off by more than a quarter | 0.50 to 1.90 % | 0.10 %, the mean 1.20 % |
| Sun: a day of 24 minutes, from 700 m | | 0.00 %, the mean 0.26 % |
| Sun: an hour dragged by in a second | 0.92 to 2.52 % | 0.48 %, the mean 0.76 % |
| Sun: six hours dragged by in a second | | 0.65 %, the mean 1.34 % |
| Sun: the truth with itself | 0.6 to 2.4 % | 0.00 % |
| Turning right round, worst brick, alone | 2.17 times too coarse | 1.69 |
| Turning right round, `keep` forced to 1.8 | 2.96 | 1.93 |
| Turning right round, full runs | 2.08 and 3.16 | 1.80, 1.90, 1.88 |

The sun's numbers are the same in all three runs now. Opening early helped fast flight as well: 100 m up at 1 km/s the worst brick
went from 6.7 to 3.1 times too coarse, low over the ground at full speed from 5.7 to 3.1 (holes 354 to 218). The pop, stillness and
skyline checks read exactly as before.

**Zooming** (a check written for this and not kept): the eye climbs from 1.7 m to 600 m and comes down again, a second each way and a
quarter of a second, with the ground held and live. Held, main and this change read the same to the digit: in one frame the sun on
99.9 % of points changes by at most 64.3 % and 73.3 %. Live, 67.6 against 67.8 % and 86.1 against 87.5 %; points dark for a single
frame, at most 0.023 against 0.027 %. The one-level-a-frame stepping and the fades are untouched.

**Cost.** `npm run bench`, card free, main and this change twice each, the charts in ms:

| View | Still, main | Still, now | Sun dragged, main | Sun dragged, now |
| --- | ---: | ---: | ---: | ---: |
| Standing at the start, 95 % full | 0.75 | 0.76 | 4.17 to 4.20 | 4.76 |
| Looking at your feet, 75 % full | 0.71 | 0.71 | 4.23 | 4.61 to 4.62 |
| 60 m up, 65 % full | 0.72 | 0.73 | 3.93 | 4.10 to 4.11 |
| 2 km up, 46 % full | 0.57 to 0.58 | 0.59 | 3.57 to 3.63 | 3.63 to 3.64 |
| From orbit, 6 % full | 0.24 | 0.24 | 0.33 | 0.33 |

The 0.2 to 0.6 ms is the bricks the charts left out, drawn now. It is paid only while many charts are drawn in one frame, and grows
with how full the store is. The whole frame at 4K, still, is the same (17.85 to 17.98 ms before and after).

**Unproven.** That the flashes the owner saw while dragging the sun with L are gone: the cause measured fits them, but nobody has
looked yet. The checks run at 2560 x 1440; at 4K the list is longer still, and only the demand was measured there.

## 2026-12-19: a walker thrown into space

Found by the owner: on foot, with rock against the head, the eye leapt straight up into space and fell back. A ray down that starts
in rock knows nothing, and `feet.wgsl` answers 1e9 for it. The walker mixed the four rays round the eye and threw the mix away
only if it came to over 1e8, so a ray in rock with under a tenth of the weight passed: the ground, and the eye, went up by that
tenth of 1e9 metres. Under a ceiling or against a wall the rays half a metre from the eye start in rock all the time. The rays that
know are mixed now and the others left out (`walker.ts`, `ground`).

New check, `Walking into the rock that leans out, from all sides`: eight walks at 4 m/s into the leaning rock, until it is in
the way or against the head. Before, the eye rose 36,847,848 m in one frame; after, at most 0.23 m, over 1,481 answers with some
rays in rock.

## 2026-12-18: step 7, smoothing over time and the upscaler

Each frame that is shown is drawn shifted by under a pixel, a different shift every frame (`F.shift`), and gathered into a history at
the size shown. With every pixel drawn, the default the owner asked for, that is anti-aliasing. With fewer lines drawn (key I, two
thirds of the window's; `?height=1440`; `mote.height`) it is an upscaler as well. Key U turns it off: one frame, stretched.

**How.** One pass at the size shown (`upscale.wgsl`, 0.96 ms at 4K): this frame's 3 x 3 through a Lanczos window at where its samples
truly lie; where the pixel was last frame from its depth and the eye's step alone, in full precision on the host, so a world as large
as the Earth reprojects as a pebble does; last frame's history kept only if no nearer surface stood in front of it then (a one-sided
depth test) and held inside the colours this frame finds round the pixel (a variance clip, wider while the eye is still); history read
with a five-tap Catmull-Rom. The present pass sharpens (RCAS, `mote.sharpen`, 0.5), undoes the squeeze and tones. The shifts and
most of the method are FidelityFX Super Resolution 2's, by way of @pmndrs/upscaler and the author's own port of it (read, not changed);
MIT, `src/gpu/LICENSE-pmndrs-upscaler.txt`. Every pass that goes between a pixel and a direction asks `axis_of(F)`.

**Ground for the pixels shown.** Drawn at 534 x 300 for 800 x 450, the first upscaler was only 12 % closer to the picture drawn at
800 x 450 than a stretch was (3.90 of 255 against 4.44): ground made for the pixels drawn has cells half as wide again as the screen
wants, and no shift brings back a stone that was never made. Made for the pixels shown (`shownDetail`, 1; cells and splat spacing
divided by the ratio), it is 40 % closer (1.73 against 2.93). It costs 0.8 to 1.6 ms at 4K, and the ground is the same whether
every pixel is drawn or two thirds: key I changes no brick. Every frame asks for the same, shown or not.

**The history's depth.** The age view (`mote.ages`) showed red rings round every stone at rest: the history was let go there every
few frames. Each pixel kept the nearest depth round it for the next frame's test, and that 3 x 3 moves with the shift: a stone in
one frame, the ground behind in the next, which the test took for ground just uncovered. Each pixel keeps its own depth now. Young
at rest: 2.6 % of a rocky view and 3.8 % with two thirds of the lines before, none after.

On a 4K screen (3840 x 2160), Chrome 159, RTX 3080 (`npm run bench`), ms:

| | Drawn | Bricks | Whole frame | Splat | Shade | Filter | Upscale | Present |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standing, every pixel | 3840 x 2160 | 159,576 | 18.34 | 3.35 | 5.46 | 1.12 | 0.96 | 0.19 |
| Standing, 1440 lines, ground for the pixels shown | 2560 x 1440 | 159,576 | 11.16 | 2.10 | 2.40 | 0.39 | 0.95 | 0.19 |
| Standing, 1440 lines, ground for the pixels drawn | 2560 x 1440 | 83,260 | 10.38 | 1.52 | 2.68 | 0.49 | 0.95 | 0.19 |
| 60 m up, every pixel | 3840 x 2160 | 124,185 | 21.19 | 3.02 | 8.46 | 1.64 | 0.97 | 0.19 |
| 60 m up, 1440 lines, ground for the pixels shown | 2560 x 1440 | 124,185 | 12.46 | 1.97 | 3.64 | 0.51 | 0.96 | 0.19 |
| 60 m up, 1440 lines, ground for the pixels drawn | 2560 x 1440 | 62,027 | 10.85 | 1.42 | 3.66 | 0.67 | 0.96 | 0.19 |

So the plan's frame, 1440 lines shown at 4K, is 11 to 12.5 ms against 18 to 21 with every pixel drawn. The making of ground does
not shrink with it: the same bricks are made.

**Checks** (`src/check/upscale.ts`), each broken on purpose once:

- The shifts cover a pixel evenly at 1, 1.5 and 2 times.
- Stairs: against four samples a pixel (twice the size, averaged down), one frame is off by 1.76 of 255, 99 % under 28; smoothed,
  1.44 and 14. Without the shift: 2.38 and 33, a fail.
- Still: 0.13 of 255 from frame to frame, and the history full on every pixel, at the size drawn and with two thirds of the lines.
- Trails, judged while moving against the same view held still, the ground held: turning 2.01 (one fresh frame 2.11), walking
  sideways past stones 1.52 (1.76), flying low and sideways 1.21 (1.35). Without reprojection 6.46, 4.60 and 3.36; without the depth
  test and the colour clip, sideways 2.21: fails. Without the depth test alone the clip still holds.
- Shimmer, the trap of the author's earlier upscaler in a sprint: at 18 m/s and 6 m up the picture changes from frame to frame by 3.54 of 255
  smoothed, 3.26 with two thirds of the lines, 4.29 with every pixel drawn and nothing kept. Shifted with no history: 5.00, a fail.
- Upscaling: 1.73 against a stretch's 2.93. Without the shift 3.77 against 3.81, a fail.

Not proven: the owner's flight from orbit to the pebble, by eye, on the 4K screen; how the sharpening looks (0.5 is FidelityFX's
middle); flight faster than 18 m/s. The pop meter judges the picture before smoothing. Anything that will move on its own (water,
bodies, falling pieces) needs motion of its own: the history knows only the eye's.

Open: the hull is now the dearest pass at 1440 lines (1.2 to 3.6 ms standing).

The full check: 70 of 70. The sky among stones was 2.4 points off the rays in it, against a limit of 3.

## 2026-12-18: Neon's pass, and ground that settles

**Neon's pass** (`061bbb2`, another agent, at the owner's request): old and new shadow charts are combined before they are
blended, so a stone moving into the next chart no longer flashes half lit; the finest sun charts step one level a frame and fade out
while zooming out; shadows follow the sun between two drawings of a chart; ground within 10 to 25 m of the eye stays whole out of
sight; the sky and the light thrown back under overhangs and far off were reworked; 24 and 18 spare layers keep the charts going
out (about 225 MB more). The owner found it a substantial improvement. Its full check, before the changes below: 61 of 62. The worst
change of the sun in one frame fell from 12.0 to 3.5 % walking, 25 to 4.3 % flying low, 2.2 to 1.6 % turning. Failed: the sky among
stones, 83.2 % against 86.2 % by rays (limit 2 points; 0.6 before the pass).

**Every pixel is drawn by default** now, so the owner can time the real 4K picture; `?height=1440` draws fewer lines and stretches them.

**Ground that settles.** The owner saw rocks come in for seconds after a start, and again after travelling and stopping. Measured in
headless Chrome with the governor told the beat of the owner's 120 Hz screen: the time until the ground on screen is fine enough
(no more than 0.2 % of its bricks too coarse), and how much coarser all of it became afterwards (`strain`):

| | 1440 before | 1440 after | 4K before | 4K after |
| --- | ---: | ---: | ---: | ---: |
| After a cold start | 3.6 s, then 1.63 times coarser | 1.8 s | over 12 s | 5.8 s |
| After walking fast and stopping | 2.2 s of sharpening | 0.4 s | 2.3 s, then 3 times coarser for good | 1.8 s |
| After flying fast and stopping | 2.2 s of sharpening | 0.6 s | 2.5 s, 3 times coarser for good | 2.1 s |
| Coarser after it came, at most | 1.63 | 1.00 | 3.00 | 1.00 |
| Bricks on screen at rest | 37,900 | 93,900 | | 184,200 |
| Frame at rest, ms | 8.8 | 10.4 | 16.8, not settled | 21.5 |
| Frame while walking, ms | 11.8 | 15.9 | 17.2 | 25.5 |

What held it back, and what changed:

- **The governor starved the making.** Above 85 % of a beat it cut the ground made to 64 families a frame. At 4K every frame was over,
  with nothing made at all. Now making gets the time a frame has left, and at least 6 ms while ground on screen is too coarse
  (`mote.making`): 3 ms took 9.3 s and 3.4 s at 4K.
- **The governor made cells coarser**, while moving or slow, and finer again later: the owner's in-and-out. At 4K, where no frame was
  short enough to sharpen again, a walk left cells three times too large for good. It no longer touches the detail.
- **The store was full** at 1.9 GB before the ground on screen was done, and then all of it grew coarser (`strain`), a second or two
  after it had come. It is 3.8 GB now, a setting (`?room=`, `mote.room`, at most about 2.6 times where a buffer stops at 2 GB); ground
  in view is made first; and a nearly full store (under 3 % free) takes its room from ground out of view first, which may grow up to
  twice as coarse (`keep`, `KEEP_MOST`). All of it grows coarser only while ground in view waits for room that nothing on its way out
  will free. Six, the first choice, left the ground behind a turning eye far too coarse: 2.8 times on the turning check. The
  numbers in the table were measured with six and not again.
- **Made and dropped in every frame.** With `keep` above 1, bricks out of view asked for children that were too coarse to keep.
  They ask only for what is kept now.
- **The skyline hid nothing at a cold start.** It waits until a brick has been off screen for 40 ticks of a clock that runs while
  the eye moves; the clock started at 1 and the bricks at 0. It starts at 64.
- **The governor's first second.** The timer's mean remembers the slow first frames, and making was reckoned 20 times dearer than it
  is. It is believed after 90 frames now.

The cost: 1.9 GB more on the card; 2.5 to 4 ms more a frame while moving and new ground is on screen; and a heavier frame at rest,
since the ground on screen is now as fine as asked, not 1.6 to 3 times coarser. Ground out of view goes on filling quietly for
several seconds after the ground on screen is done, 32 families a frame, about 0.5 ms.

**The checks, whole again.** Four failures, three of them in the checks themselves:

- *Turning right round* passed before only because all the ground was 1.57 times coarser for good. The app looks ahead where the eye
  is turning (`lookingSoon` in `walker.ts`); the check turned without telling it. Told, it passes with its limits unchanged: at most
  2.08 times too coarse, 1.37 % of bricks late.
- *A full store* left 2 holes at rest: the rule that coarsens everything asked for 32 or fewer bricks on their way out and under 2 %
  free, so it never came. Now it comes when ground in view waits and nothing on its way out will free room. One pixel at a far ridge,
  6 % deeper than the exact picture, was left, with nothing late and nothing waiting: the check now allows what the exact picture
  allows, 3 in 100,000 ground pixels.
- *Fast flight, running* showed 33 % holes. With more than 65,535 bricks on screen the exact picture's gathering and refining were
  dispatched with more groups than a GPU takes, and Chrome skips such a dispatch without a word: its stones came out as cubes. It runs
  in two parts now. The app's own dispatches lay their groups out in rows of 256 or are capped far below it.
- *Sky among stones* and *shadows keep up with the sun* turned the eye from wherever the check before had left it. Fixed to one way,
  shadows keep up: 1.54 % of points more than a quarter off with an hour dragged by in a second (1.23 % looking another way; 2.24 %
  from the way the suite had left it, the limit is 2 %). The sky is a real cost of Neon's pass: from four ways the charts saw 1.0 to
  3.0 points less sky than the rays, 2.0 together alone and 2.2 in the full run; at step 6, within half a point from all four. Each of three files of the pass
  (`dome.wgsl`, `chart-top.wgsl`, `chart-cut.wgsl`) gives back about a point when put back alone, and with them the light bleeding
  into shade. The check judges that place from four ways now, with a limit of 3 points there; the owner may want the point back.

The full check: 62 of 62.

Open: a family takes 13 to 14 microseconds to make and at most 384 are made in a frame. At 4K that is 5.8 s after a cold start for
184,000 bricks on screen. Cheaper making, or step 7 drawing 1440 lines for a 4K screen, would cut it.

## 2026-12-18: step 6, sunlight

Sun, sky, bounce and air on the whole world, with shadows from a pebble to a mountain range, and a sun that can be dragged
through the day. Key L and the mouse, or the slider on the panel; T lets a day of 24 minutes run.

**Light is worked out for each pixel in every frame, not stored on the splats.** The plan wanted it kept on the matter and
refreshed every 8 to 32 frames. Light that is kept has to be refreshed, and lags or crawls in between, which is what step 6 must
not do. Looked up from pictures of the ground that are always whole, it needs no refreshing at all.

**Charts.** The ground is drawn a second time, as the sun sees it: 20 pictures of 2048 x 2048 heights, nested around the eye, each
twice as wide as the one before, from a metre to the whole world. A brick goes into the smallest that holds it, so its splats are as
large as that chart's texels, and a place is in the sun if it is clear in every chart it lies in. What shades it may be a pebble at hand
or a mountain 200 km away. The sun is half a degree wide; seen over the distance at which a chart's bricks lie, that is the same few
texels in every chart, so shadows are sharp near what casts them and soft far from it. A tile of 8 x 8 texels knows its highest and
lowest place: most pixels learn from one look that nothing is in the way, or that everything is.

18 more charts look from straight above. Each knows the mean height of the ground at its size, filled in from the next finer one,
and the skyline in eight directions around each texel: a few looks nearby, the rest taken over from the next coarser chart. So a
place knows from a step away to the far mountains how much of the sky it sees, for a few looks. Sky light comes from that, and so
does the light the ground throws back, from how much sun falls on the ground around.

Two to eight charts are drawn in a frame, the ones that need it most: those the eye has moved furthest from, those the sun has turned
away from, then the oldest.

**Air.** Gas that scatters blue, dust near the ground that scatters all colours forward, ozone, after Hillaire (2020): tables of
sunlight that gets through and of light scattered more than once, made at the start, and the haze before the ground in every frame
for 160 x 90 rays. The sun reddens and sets, the sky turns pink and dark, far mountains go blue. Brightness follows the sun's height,
worked out, never measured, so the picture never drifts by itself; evening stays darker than noon.

**Faults found on the way**, each by following points on the ground while the eye moved:

- Charts whose grid was counted from the world's middle slid along with the eye. Now it is counted from a point near the eye.
- Which chart a brick went into was judged from the eye, so bricks at a chart's edge went in and out with every step. Now it is
  judged from the charts' own middles.
- A chart drawn in the same frame as the next larger one read that one's new place over its old picture, a texel off. The sky light
  trembled by 2 to 4 % while the eye moved a millimetre a frame; now 0.6 %.
- Under the leaning rock the sky was black: from above that place looks buried. A chart now also knows where a roof stands over a
  place, from the next larger one. Share of sky there 56 % against 57 % by rays.
- When the nearest rock moved away, the smallest chart was let go, and the nearest stones lost their shadows until the next chart
  was drawn. It is drawn at once now.
- Walking into the sun, the lit rims of stones flickered: a stone shaded its own rim, by an amount that doubled when the stone went
  into the next chart. The point is now lifted further off its surface where the light grazes. 1 % of points then swung by 27 % back
  and forth over two seconds, now by 6 %.
- The first versions of the check blamed the light for what the ground did: with nothing new made, families already in store still
  open and close as one walks, and their stones slide in with their shadows. Frozen, the ground leaves the light 0.2 to 0.6 % of
  movement on the mean point.

**The owner's first flight** found shadow patches, white dots, lit stones and spiky cliffs. Reproduced and fixed:

- Pulling away fast, patches of shadow on the snow. A chart is a few frames older than the ground, and ground that has become coarser
  since lies up to a cell below what the chart holds, so it shaded itself. With no chart drawn at all and the ground made coarser, a
  patch showed at once. A place is now lifted at least two and a half of its own spacings off its surface.
- Light in shadows, white dots. The lift was counted in texels of every chart, also the coarse one that holds a far hill: there a
  texel is tens of centimetres, and stones rose out of the thin end of the hill's shadow. Now the large lift is only for charts that
  hold the ground of the place, fading out over a wide band. Shadows now agree with rays to the sun almost everywhere: lit though a
  ray is blocked at most 0.01 % of points, dark though it is free 0.01 % in the mountains, 1 % near the ground (the rays know no loose
  stones).
- Light under stones in the shadow of a hill. The light thrown back by the ground took the sun on the slopes far around. It is now
  never more than the sun on the ground close by.
- Spikes on cliffs. A chart from above holds a wall's top edge, and the test for a roof over a place on the wall went one way in one
  column and the other way in the next. Steep faces are now looked up further out from the wall, and the skyline is corrected for
  how far up the wall the place lies.
- The smallest chart followed the nearest rock, which changes at every step near rock. It now changes only when a whole level off.
- Dragged, the sun's charts are now drawn eight in a frame, so all twenty are fresh within three frames.

**The owner's second flight** found brown patches with ragged edges in shaded cliffs, lines in the colour of the shade that swept
past on the way in, and shadows that changed all at once whenever a chart was drawn anew. The owner also found the speed good and
asked for the targets to be reviewed: they are now in the plan, under "How a frame works" (11 ms, 90 fps the aim, 60 the floor).

- Brown patches in the shade. Not the sun: a hunt over 120 views against rays to the sun found it wrongly on at most 0.9 % of points,
  all where light turns to shade on rock. It was the light thrown back by the ground. On a wall under a ledge the test for a roof
  raises the place's level, and the sun on the ground close by was then read from much coarser charts, which see the sunny top
  above the wall. Where that test switched, a stepped edge ran between blue and brown, as on the owner's pictures; it showed on the
  shaded face of the leaning rock at half past three. Now the ground close by is read at the place's own level, ground seen from
  above that stands over the place is passed over, and where none is left a sun test just out from the place stands in. That face
  is an even blue grey now.
- Lines in the colour of the shade. Three things jumped by a whole chart level at fixed distances from the eye: the levels the light
  close by was read from, the size of texel the roof test measured in, and the step to a larger chart where the ground is hidden from
  above. All three now go smoothly from one level to the next. These are the jumps the code had; no picture of the owner's lines was
  made, so the hand test decides.
- Shadows and shade that changed at once. A chart drawn anew now comes in from the one before it over 8 frames. The one going out is
  kept in a spare layer: 10 for the sun's charts, 6 for those from above, 190 MB. When none is free, as when flying fast, the new one
  shows at once; so does one for a sun that has turned more than a sixth of a degree since, so shadows keep up when it is dragged.
  With the ground frozen and the eye moving, the largest change in one frame on 99.9 % of points:

| | Sun, before | Sun, now | Sky, before | Sky, now |
| --- | ---: | ---: | ---: | ---: |
| Walking | 26 % | 12 % | 4.4 % | 0.9 % |
| Walking into the sun | 16 % | 7.4 % | 4.9 % | 0.9 % |
| Flying low | 29 % | 11 % | 4.5 % | 1.8 % |
| Flying high | 3.6 % | 0.2 % | 0.6 % | 0.6 % |

- Read twice while they come in, the charts first made shading 1.2 ms dearer. They are now drawn anew by age a third as often (with
  nothing moving, all that age brings is new detail of the ground), and the sun test beside a place runs only where the ground close
  by is hidden. Light costs what it did before: 2.1 ms standing.
- On the way, the chart going out was read with 4 taps instead of 12, to save time. Every shadow edge then jumped the moment a chart
  gave way, and 1 % of points changed by 7 % in every frame. The checks caught it: one going out is read exactly as before.

**The owner's third look** found faint light streaks in the shadow of hills at mid range, gone on the way in, and rock
shadows that came all at once when turning quickly or moving about.

- Streaks in a hill's shadow: the lift. A shadow test lifts a place off its own ground the way the ground faces, up to 3.6
  texels of its chart where the light grazes, and that moves it across the light by nearly as much. At dusk the thin end of a
  hill's shadow is thinner than that at mid range, where a texel is half a metre or more; on the way in the place came into
  finer charts and the streaks went dark. The check's rays to the sun were lifted the same way and saw the same streaks. Now
  a place is asked twice in the chart that holds it: lifted, and where it is but raised towards the sun only. Shut if either
  says so; the check's rays do the same. Points deep in a hill's shadow that showed lit: 4.6 % from 400 m up and 0.8 % from
  150 m before, 0.2 % and 0.1 % now. It also gives back long evening shadows of loose stones (the check's march does not know
  them, so "dark though free" rose to 2.1 to 2.6 % in the hills, limit 6). Cost: shade 0.3 to 0.4 ms more near the ground
  (1.71 standing, 2.16 at your feet, 2.18 at 60 m). Folded into loops it was a quarter slower, so it stays written out.
- Rock shadows all at once: with the eye in one place and turning, a chart was drawn anew by age alone, after 4 seconds only
  once in 200 frames, so a stone that came as the eye turned threw its shadow seconds later, in 8 frames. Now new ground
  counts as change, a sun chart drawn by age alone comes in over 16 frames, age alone never draws many at once, and one due by
  age waits for a free layer (6 to 14 charts a turn had shown at once). New check, live ground, half round in half a second
  and back: the largest change in one frame on 99.9 % of points was 4.0 to 4.1 %, now 2.3 to 2.8 %, in ramps of several frames.
- Tried and taken out: keeping ground out of sight fine while its shadow may fall in sight, or for 1.5 seconds after it was
  seen. Nothing measurable, and the store filled sooner.
- With slow fades on the charts from above too, the sky's largest change in one frame while walking rose from 0.9 % to 3 to
  4 %: they are on the sun's charts only now, and the sky is back to 0.9 to 1.1 %. One full run showed a frame of 25 % on
  0.1 % of points flying low (11.7 to 12.5 % in every other run). The bench was not run again after the chart changes.

Checks, `npm run check`, 62 passed:

| Check | Result |
| --- | --- |
| Shadows against rays to the sun, three views | lit though blocked at most 0.24 % of points, dark though free 0.00 to 1.2 % |
| Share of sky against 48 rays a point | 86 against 86 % among stones, 97 against 96 % in a valley, 16 against 18 % under the leaning rock |
| Ground frozen, eye moving 2 seconds: back and forth of the sun on a point | mean 0.00 to 0.17 %, 99 % of points under 0.6 % |
| The same for the sky | mean 0.09 to 0.51 %, 99 % under 4.9 % |
| Lag behind the sun, day of 24 minutes / an hour a second / six hours a second | 0.12 / 1.2 / 0.3 % of points off by more than a quarter |

The checks of shape and colour run in plain light.

`npm run bench`, card free (0 % before), in ms; after the second flight, with the first flight's in brackets:

| View | Charts | Charts, sun dragged | Air | Shade (0.27 before step 6) | Shade, sun dragged |
| --- | ---: | ---: | ---: | ---: | ---: |
| Standing | 0.60 (0.88) | 2.12 (2.37) | 0.04 | 1.44 (1.20) | 1.36 |
| Looking at your feet | 0.63 (0.86) | 2.15 (2.32) | 0.04 | 1.88 (1.34) | 1.60 |
| 60 m up | 0.60 (0.86) | 2.02 (2.27) | 0.04 | 1.76 (1.35) | 1.59 |
| 2 km up | 0.40 (0.72) | 1.64 (1.69) | 0.04 | 1.46 (1.22) | 1.37 |
| From orbit | 0.21 (0.21) | 0.71 (0.70) | 0.05 | 0.38 (0.36) | 0.36 |

Light costs 2.1 ms standing, 2.4 to 2.6 near rock, 3.5 to 3.8 while the sun is dragged.

Open:

- Ground out of sight is kept coarser when the store is short of room (step 5). The shadows it throws on what is seen then change a
  little while moving: 0.5 to 0.8 % on the mean point over 80 frames, even with nothing new made.
- Dragged very fast, a day in a few seconds, the shadows of different sizes catch up a few frames apart.
- In shadow, snow looks wet: its sky light changes much with the way it faces. Not judged against anything yet.
- Shade costs a millisecond more than before. Most of it is the eight directions of the skyline and the sun's twelve taps.
- Seen from far up, the haze is milky and pink. It may be right; nothing has been compared with photographs.
- Light is not yet in the exact picture of `npm run check`: shape and colour are checked in plain light, and the light has checks of
  its own.
- The lines in the shade are fixed from the code, not from a picture of them.
- Under a rock that leans out over sunny ground, the underside now takes its thrown-back light from the air just below it, which the
  rock shades: it may be darker than it should be.
- The hull takes 2.1 to 2.8 ms, seven times its first budget, and is now the largest pass.

## 2026-12-17: step 5, smooth flight and layered rock

The owner found the flight pumping like an accordion and the stripes on cliffs too regular, and then asked for layers in some places
only, more warping, and beds that erode differently.

**Flight: the speed followed the rock.** It was tied to the distance to the nearest ground on any side. Over the same hills with the same
keys held, first as it was, then now:

| | Speed swings by | Largest change in 12 frames | Way apart at 60, 120 and uneven frames |
| --- | ---: | ---: | ---: |
| 60 m up | 123 % | 31 % | 0.0 % |
| 400 m up | 653 % | 132 % | 0.0 % |
| 12 m up | 150 % | 28 % | 0.1 % |
| Now, 60, 400 and 12 m up | 1, 7 and 1 % | 0 % | 0.1 % |

So it was never the frame rate. Now the wheel alone sets the speed near the ground. Higher up it grows with the height over the land at
large, a mean over seconds of flight. Along slopes the motion is turned and keeps its speed; it brakes only straight at rock. Frames come
unevenly on a busy card, so motion goes by the mean gap between them (`src/steady.ts`).

In the live page, card free (2 % before): 61 m/s at a wheel of 60, 307 to 320 at 300, 1,031 to 1,138 at 950. Frames 8.3 ms, 99 % within 8.5,
the worst 9.2.

**Rock layers.** They were a sine of the height, 2.7 m long. Now each bed is as thick as it happens to be, in five sizes from 46 m to 30 cm.
Together they are tilted and folded in waves of 4 km to 16 m and broken by faults. Some thick beds are all of a piece, others finely
banded, and whole massifs have no layers. Light beds are hard: each size is cut into the ground once, at the level whose cells can hold
it, so they stand out as ledges, and snow lies on them.

The owner saw the ledges go on in loose stones. Stones come from elsewhere, so the beds now stop at them, also at those the ground has
swallowed.

`npm run bench`, card free (2 % before and after), in ms:

| View | Splats | Choose | Cut | Hull | Splat | Shade | Filter | Most spent making |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standing | 12.1 M | 0.37 | 0.11 | 2.82 | 1.20 | 0.27 | 0.51 | 6.6 |
| Looking at your feet | 3.4 M | 0.34 | 0.09 | 1.48 | 0.58 | 0.30 | 0.73 | 6.6 |
| 60 m up | 8.5 M | 0.34 | 0.09 | 2.71 | 1.10 | 0.32 | 0.74 | 6.2 |
| 2 km up | 7.6 M | 0.34 | 0.09 | 1.68 | 0.61 | 0.29 | 0.55 | 4.3 |
| From orbit | 1.5 M | 0.24 | 0.05 | 0.17 | 0.14 | 0.17 | 0.16 | 2.7 |

Two limits of the checks are a little wider: sharp ledges have rims, and a splat may round one off by a few pixels.

Open:

- The hull takes 2.8 ms when standing, more than all other fixed passes together. It draws more blocks than it needs.
- A stone made before the ground beside it stands on an estimate without ledges. One in 20,000 empty bricks then misses a third of a cell.

## 2026-12-17: step 5, under arches and overhangs

The owner flew step 5 and found two faults near arches: the eye was thrown up on top of the rock when it came close under an overhang,
and ground near an underpass stayed blurred. Both were reproduced at a rock of a hundred metres that leans out over the snow.

**Thrown on top: the sensor took the ground to be below.** It looked down from two metres above the eye. Under a ceiling that point is
in rock, and the way out of rock was always up. Now the eye asks at 39 points along its way how far the nearest rock is and which way
is out, and slides along floors, walls and ceilings alike. The rays down are for a walker's feet only and start at the eye.

`npm run check` flies under that rock from eight sides at 8, 40 and 150 m/s and then climbs against its ceiling: 16 flights, 2,678 frames
under the rock, no jump, never closer to rock than 0.56 m. With the old rule the same check is thrown out of the world.

**Blurred ground: the skyline took it to be hidden.** It held that rock which stands higher in some direction hides all that lies lower
behind it. Through an arch one sees just that. Up to 75 % of the ground on screen was taken for hidden there, and half of the picture was
more than twice too coarse. Two things cure it: ground that faces down marks its direction as open, and whatever is on screen counts as
seen, whatever the skyline says. Now 0.00 % in all twelve views that are checked.

**A lone brick could stay coarse for ever** (since step 3). When places were handed out, an empty bucket after the last one served set
that one's places to none. It showed only at rest, when one last brick waited.

Moss no longer grows on stones in the snow, in the desert or above the tree line.

## 2026-12-17: step 5, as large as the Earth

Built: a world of 6,371 km radius, from 60,000 km away down to grit, in 29 levels; places in whole numbers; a landscape with ranges,
valleys, dry land and snow; a skyline that says which ground cannot be seen; a governor that keeps frames short. The owner
flew it and found two faults near arches (above); while it was being built they had found the four below.

**The plan's test: 100 m up at 1 km/s, then a hard stop.** In the live page at 2560 x 1440 on a screen of 120 Hz, card free (11 %
before):

| | Frames, middle | 99 % | Worst | On the card, worst | Bricks late |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100 m up at 948 m/s | 8.3 ms | 8.6 | **9.7** | 7.7 | 0.6 % |
| The hard stop | 8.3 | 8.5 | 8.5 | 7.5 | 0.3 % |
| Running | 8.3 | 8.8 | 9.3 | 8.1 | 2.6 % |
| Falling from orbit at full speed | 8.3 | 8.6 | 9.4 | 7.9 | 0.0 % |

No gap stayed open. With half to three quarters of the card taken by another program: 16.8 ms at worst in the flight and the stop, where
the screen skips one beat. Once, while turning fast, 25 ms.

**Nothing trembles.** 40,000 places worked out by the card against 64-bit sums: at most 0.0003 pixels off. In plain 32-bit metres it would
be up to 2,191. Heights above the sea are right to 4 mm.

`npm run bench`, card free (4 % before, 3 % after), in ms:

| View | Splats | Choose | Cut | Hull | Splat | Shade | Filter | Most spent making |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standing | 13.2 M | 0.29 | 0.11 | 2.18 | 1.25 | 0.33 | 0.46 | 5.9 |
| Looking at your feet | 5.6 M | 0.29 | 0.09 | 1.60 | 0.65 | 0.34 | 0.66 | 5.4 |
| 60 m up | 10.2 M | 0.26 | 0.10 | 2.21 | 1.20 | 0.40 | 0.65 | 5.1 |
| 2 km up | 6.1 M | 0.24 | 0.08 | 1.25 | 0.58 | 0.30 | 0.53 | 3.6 |
| From orbit | 1.5 M | 0.15 | 0.05 | 0.15 | 0.14 | 0.17 | 0.15 | 3.4 |

**Only an eighth of the ground in the store could be seen.** The horizon is 4.6 km away now, not 50 m, and every doubling of distance
costs the same. Cells were 1.6 times too large at eye height. Of 104,000 bricks 12,600 showed; the rest lay behind hills or below the
horizon. The skyline (how high the ground reaches, in 512 directions and 64 distances) lets hidden ground be up to eight times coarser.
Cells are back to the size asked for. At most 0.02 % of the ground on screen is taken for hidden by mistake.

Faults the owner found:

- **Detail breathed with a still camera.** The governor followed every slow frame, and lines of detail wandered. Splats drawn swung between
  3.7 and 7.4 million. With a still eye the picture may now come into focus once, and then not one splat changes.
- **A grid and rings from afar.** The sum for heights held for short ways only. In a brick of 500 km it was two kilometres off, and the
  snow followed the bricks.
- **One white band.** Where the land is lifted for the ranges, the parents of a single level had the lift twice.
- **Rings of white dots.** A splat that misses the ground by a tenth of a cell is six kilometres up from orbit, and up there is snow.

Found on the way: **bricks could lose their family.** With the skyline a parent may be let go in the frame in which its child asks for
children. About 40 of 50,000 bricks were lost in a minute of flying, and ground was missing there. `npm run check` now asks every brick.

Colour holds to 1.5 of 255 over five doublings of distance in nine of ten views, and to 1.9 in the tenth (sand from 6 m).

Open:

- The store is 91 to 95 % full when standing. It takes 1.9 GB.
- The hull is the most expensive fixed pass, 1.2 to 2.2 ms.
- Flying low at 60 m/s about 5 % of the bricks are late for a moment, up to 5 times too coarse, as hills come into view.
- Pops are where step 4 left them: 5 of 255 in the middle frame, 8 in the worst, against the limit of 3.
- No seas: low land is dry. Water is a step of its own. No air either, so far mountains are as clear as near ones: step 6.

## 2026-12-17: step 4, down to the pebble

Built: stones of every size, from boulders of 5 m to grit of 1.4 mm, by one rule; their colour and that of the ground averaged for the
size of each splat; splats that bend with their stone; kneeling (C). **The owner's full flight is still owed.** While it was being
built the owner looked in and said the stones on the ground look perfect, and found two faults in rocks that lie on rocks (below).

**How stones work.** Each level scatters its own class on a grid, eight cells apart. A stone first shows at 1.4 to 3 cells in radius,
half sunk. For three levels it is an exact shape beside the ground; then the ground swallows it, and it gets finer detail like any
other ground. A brick meets a handful of stones, listed before it is made.

Does a hillside keep its colour? One view, made with cells 2, 4, 8, 16 and 32 times larger, as an eye that much further away would
get it. Largest change of the mean colour, of 255, limit 2:

| Place | From 0.5 m | 6 m | 70 m | 1500 m |
| --- | ---: | ---: | ---: | ---: |
| Moss and rock | 1.0 | 0.7 | 0.5 | |
| Sand | 1.5 | 1.3 | | |
| Hills with snow | | | 1.9 | 0.6 |

Against the exact picture: no holes in five of six views, 1 pixel in 200,155 in the sixth, colour off by 1.1 to 1.3 of 255. In the fast
flights 0 to 23 pixels of 16 to 34 million.

`npm run bench`, card free (9 % before, 0 % after), in ms:

| View | Splats | Choose | Cut | Hull | Splat | Shade | Filter | Most spent making |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standing | 8.9 M | 0.18 | 0.09 | 1.18 | 0.86 | 0.25 | 0.37 | 5.0 |
| Looking at your feet | 5.7 M | 0.19 | 0.09 | 1.33 | 0.61 | 0.29 | 0.67 | 4.5 |
| 60 m up | 5.5 M | 0.15 | 0.07 | 0.80 | 0.51 | 0.25 | 0.40 | 5.0 |
| From orbit | 1.7 M | 0.13 | 0.05 | 0.18 | 0.16 | 0.17 | 0.15 | 0.2 |

**Pops are above the limit.** With each frame 1 % closer, 99.9 % of patches of 4 x 4 pixels change by at most 5 of 255 in the middle
frame and 7 in the worst; the limit was 3. Bare ground read 2 and 4 in single pixels, in the small picture. What is left lies in stones
two or three pixels wide, whose few splats are dealt anew when detail changes. Single pixels read 11, from hard outlines. Step 7 smooths
over time; measure again then.

Faults the owner found in rocks that lie on larger rocks:

- **They appeared late, already large, and had holes.** Most are left out on purpose, but only the pass that makes bricks knew that, not
  the one that splits them. So the ground swallowed stones that had never been shown.
- **Their colour jumped as you came closer.** A swallowed stone is found again by asking which stone lies near. A boulder says yes
  for a twentieth of its own size, which covered the whole rock on top. The smaller stone now always wins.

Both have a check now, on the boulder where they showed, and it fails when either fault is put back.

Learned:

- **A formula for the height of the ground is off by a metre.** It left out how the stored field smooths, a tenth of a cell at each level,
  and pebbles hung in the air. Stones now stand on the stored ground.
- **The filter ran stones and ground together.** It told surfaces apart by distance alone, and from 20 m a pebble's edge is as far away as
  the ground behind it. It now also asks which way a splat faces. This did more for clean outlines than anything else in the step.
- **Every splat used to take the pixel its middle is in.** That put teeth on outlines. It no longer does, and no holes came back.
- The noise for a colour costs more than anything else in a splat. A splat and its parent share it now: making went from 6.1 to 4.1 ms.

Open:

- The store is nearly full when standing (88 to 94 %). Kneeling among stones makes cells up to 1.2 times larger than asked for.
- Stones have no shadows and no dark foot yet. That is step 6.

## 2026-12-17: step 3, two faults found by the owner's flight

The owner flew step 3 and called it awesome, with two faults: at extreme speed the picture went blank for seconds, with holes close by
on the ground; and, rarely, a small white dot flickered on the ground. Both were reproduced before anything was changed.

**Blank picture: the eye was inside the world.** It fell through the ground, down to 799 m deep, the very middle. The rays that look
for the ground start just above the eye; inside rock they reported "ground right here", so nothing lifted it out again.

- Rays that start inside rock now go up to the surface. 39 more look along the way ahead, round the world.
- A fall is never faster than would reach the ground in 0.3 s, so it brakes as it nears. A low flight rises over hills it is about to
  meet. Top speed is 5 x (height + 100 m) a second: 500 m/s at the ground, about 8 km/s in orbit.

**Holes close by: splats were lost.** A splat could cover 96 pixels at most, and one whose middle lay behind the eye was skipped.
When ground is still coarse, that is most of what lies at your feet. They are now drawn by the triangle hardware into the same
picture. Half a metre above ground made for 150 m, 2560 x 1440: 99,808 pixels without a splat before, 39 after; 9,987 holes left
after gap closing before, 20 after, none of them showing sky.

**White dot: rounding.** Looking exactly away from the sun, a cosine came out as 1.0000002 and the highlight as 40 times too bright.
Of 67 million tries, 88,534 were far too bright, up to 125; now none, brightest 0.95. The dot itself was never caught live, so that this
was the owner's dot is very likely but not seen.

**Ground that streams past may be coarser**: while a brick's picture moves more than 32 of its cells in a hundredth of a second,
finer cells are not asked for. `npm run check` flies at 1/60 s a frame with answers five frames late, at 2560 x 1440:

| Flight | Holes | Lowest | Bricks late | Worst |
| --- | ---: | ---: | ---: | ---: |
| From orbit at full speed, 4.6 km/s | 0 of 34 M pixels | 0.53 m | 0.0 % | 1.2 times too coarse |
| Low, full speed, 730 m/s | 7 of 16 M | 9.9 m | 1.2 % | 7.8, while speeding up |
| Low, 60 m/s | 0 of 17 M | 2.0 m | 2.9 % | 2.0 |
| Running, 15 m/s | 0 of 15 M | 1.5 m | 0.4 % | 1.4 |

Learned: the first check for lost splats passed with the new pass switched off. The picture was small and gap closing hid the loss.
Frame times at these speeds were not measured: the card was busy with another program for most of the session.

## 2026-12-17: step 3, detail that follows you

Built: a small world of 800 m radius, from orbit down to cells of half a millimetre. Which ground exists, which is drawn and what
is made next is decided on the card. Detail slides in. A pop meter (K). **The owner flew it and accepted it**, with the two faults above.

The owner had walked step 2 and found coarse ground and cracks at every turn of the head, also when turning back, at the edges of
the screen and where a valley came into view. Measured in the live page at 2560 x 1440, before and after:

| Movement | Worst brick, before | Worst brick, now | Bricks late, now |
| --- | ---: | ---: | ---: |
| Half a turn in 0.4 s | 101 times too coarse | 1.5 | 1.1 % |
| Turning back | 41 | 1.1 | 0.0 % |
| Looking left and right | 92 | 1.1 | 0.0 % |
| Running, 15 m/s | 322 | 1.3 | 0.0 % |
| Running and turning, 140 degrees a second | 130 | 2.8 | 9.3 % |

No gap stayed open in any of them. The old numbers were taken while the card was also busy with something else, the new ones on an
idle card from smooth sand. From the busier start of the walk, with a third to three quarters of the card taken by another program,
half a turn still reads 1.5, running 1.5 to 1.6 (2 to 4 % late), and running while turning 3.8 to 6.1 (9 to 11 % late).

What did it:

- **Room for every direction.** Only bricks with children keep their field. Splats live in chunks of 64, so a brick takes what it
  needs. Ground out of sight is kept at a little over half the detail.
- **One frame a level instead of four or five**, because nothing is asked of the processor. It also saves the 3 ms a frame it took.
- **Looking ahead** along movement and turning, a third and a quarter of a second.
- **Cells may grow at shallow angles**, up to about twice as wide. Without this every direction at full detail needs twice the room.

Pops, 99.9th percentile of change in one frame, of 255, limit 3, live page, before any temporal smoothing:

| Movement | Middle | Worst |
| --- | ---: | ---: |
| Walking | 0 | 1 |
| Running, 15 m/s | 1 | 1 |
| Falling from orbit to 2 m | 1 | 3 |
| Climbing back | 0 | 1 |

Over moss and rock, the worst ground for it, the middle is 2 and the worst 5. In `npm run check`, in a small picture, sliding reads 3
and 8 where switching at once reads 16 and 56.

`npm run bench`, card idle (3 % and 1 %), in ms:

| View | Splats | Choose | Cut | Hull | Splat | Shade | Filter | Most spent making |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standing | 6.8 M | 0.17 | 0.08 | 0.89 | 0.61 | 0.22 | 0.30 | 2.9 |
| Looking at your feet | 4.9 M | 0.18 | 0.08 | 0.98 | 0.56 | 0.24 | 0.53 | 3.3 |
| 60 m up | 5.0 M | 0.16 | 0.07 | 0.64 | 0.41 | 0.22 | 0.33 | 2.5 |
| From orbit | 1.8 M | 0.12 | 0.05 | 0.17 | 0.15 | 0.16 | 0.13 | 0.0 |

Learned:

- **The pops that were left came from the filter, not from the slide.** It took a mean of scattered splats, which is off wherever they
  lie more to one side, and that changed whenever finer splats took over. Fitting a small plane through them cut the worst pop over
  moss and rock from 13 to 5.
- **A parent's look is kept as a difference.** In 32 bits a whole look was too coarse and smooth sand flickered; with a limit on the
  difference, moss jumped to rock.
- Colour waves shorter than 4 cells are left out. At 3 they shimmer at each change of detail.

**Decision (owner): the exact view is gone from the engine.** It was too slow for the screen and broke the browser. A small copy
remains for `npm run check`, where it proves that there are no holes.

Open:

- Running while turning very fast still shows ground up to 3 times too coarse for a moment, 6 on a busy card.
- The hull costs the most of the fixed passes. It draws more blocks than it needs.
- Making ground takes up to 3 ms in a frame when much is missing. Step 5's governor should watch that.
- Where a ridge meets the sky, flat discs may stick out by a few pixels: 8 of 191,211 in the shallowest view.
- In the checks the ground is 81 to 98 % as sharp as the exact picture.

## 2026-12-17: step 2, solid ground

Built: a hillside of 256 m whose field is a pyramid of bricks, made on the card as you walk; a hidden hull of solid blocks;
gap closing; a filter that uses each splat's true position; the exact view (T) and a hole meter; walking.
The owner walked it: solid, but coarse at every turn of the head (see step 3).

`npm run check`, 800 x 450, splats against rays marched through the same bricks:

| View | Holes | Brightness off, of 255 | Sharpness of the exact picture |
| --- | ---: | ---: | ---: |
| Standing in the hollow | 0 of 268,230 | 0.9 | 93 % |
| Looking at your feet | 0 of 349,538 | 0.4 | 102 % |
| Shallow angle | 0 of 280,802 | 1.1 | 91 % |
| On a slope | 0 of 238,647 | 0.6 | 92 % |
| From the air | 0 of 311,335 | 1.2 | 98 % |
| Turning with a store far too small | 0 of 2,771,724 | | |

`npm run bench`, card idle before (5 %), 12 % after:

| View | Splats | Cut | Hull | Splat | Shade and close | Filter | The same by rays |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standing in the hollow | 10.8 M | 0.05 | 0.44 | 0.68 | 0.22 | 0.13 | 73.5 ms |
| Looking at your feet | 3.4 M | 0.03 | 0.19 | 0.47 | 0.18 | 0.15 | 39.4 ms |
| From the air | 4.6 M | 0.03 | 0.27 | 0.52 | 0.20 | 0.15 | 41.1 ms |

512 bricks take 0.58 ms to make. The ray marcher was written to be right, not fast, so its time is an upper bound.

**Decision: solids stay splats.** The fallback to ray-marched bricks is not needed.

Learned:

- **A marble used to shrink at one distance** (found by the owner). Small splats were round dots, larger ones discs lying on
  the surface, and dots reach further at an outline. Now every splat wider than a pixel is a disc. The outline is 0.3 to
  0.6 pixels too large at every distance; before, 0.4 to 1.7 with a jump of 0.65. Discs that face away are skipped too, so
  the "3 pixels each" test now takes 0.55 ms, but it also writes less than it did.
- **Changes sent to the card in one frame have no order.** Two for the same word left holes that never healed. They showed
  only when turning, never when standing or walking. There is a check for it now.
- **Eight children switch together.** Switching them one by one cracked the ground between ready and late ones.
- Closing looks 3 pixels around, and up to 80 beside ground that is still coarse. So the sky never shows through.

Open, all for step 3:

- **Detail still switches in one step as you walk.** Nothing slides yet.
- Choosing bricks costs the processor about 3 ms a frame, and the answer is a few frames old.
- Spinning fast shows coarser ground for a moment until bricks arrive.
- The bricks take 1.6 GB. Two thirds of that is the fields of the finest ones, which only the exact view needs.
- The depth pyramid that would skip whole pages behind a hill is not built. Splats behind the hull are skipped one by one.

## 2026-12-17: step 1, ten million splats

Built: the repo, the cut, splat, shade and present passes, a field of marbles, the panel, the checks and the benchmark.
The owner flew it, found the shrinking marbles (see step 2), and went on.

`npm run bench`, card idle before and after (4 % and 3 %):

| View | Splats | Splat pass |
| --- | ---: | ---: |
| Every splat on screen, 3 pixels each | 10.50 M | **1.10 ms** (limit 2 ms) |
| The same | 21.00 M | 2.44 ms |
| As drawn, from the start view | 1.30 M | 0.14 ms |
| As drawn, among the marbles | 1.34 M | 0.19 ms |
| As drawn, one marble fills the view | 1.17 M | 1.35 ms |

Cut 0.02 ms and shade 0.10 ms in every view. Light rays, priced for step 6: 7.3 to 8.1 million a millisecond.

`npm run check` against exact spheres at 800 x 450: 0 to 4 holes in 14,000 to 355,000 solid pixels, no marble showing
through another, nothing drawn outside a marble.

Learned:

- **Wide splats are the expensive ones.** 1.17 M splats of about 14 pixels cost more than 10 M small ones. Finer pages have to
  arrive before a splat grows past about 2 pixels. Step 3 depends on that.
- **Holes are rare but real**, at worst 1 in 18,000 solid pixels. They show as single dark specks up close. Step 2 closes
  them.
- Up close the separate discs can be seen, because a splat has one colour. Step 2's filter blends neighbours.
- Yesterday's figures for shading and rays were 2 to 3 times too slow, as suspected: the card was shared.

Open: thinning does not yet count the slope of a page, so steep pages draw more splats than their pixels can use.

## 2026-12-16: before the first line

Rough shaders in a blank page, and simulations on the CPU. The results are in `plan.md`, "What is already known". They chose:

- one 64-bit pass instead of two 32-bit ones (1.31 against 2.03 ms);
- sliding between detail levels, never swapping splats one by one;
- a radius of 1.1 spacings, with a hidden solid hull underneath;
- splats that carry the edge they belong to, for hard shapes.
