# Better ground and more materials: a review

22 December 2026. Research only: no engine file was changed and nothing was run on the graphics card. Two reference
clips by Tykra were watched in full and compared with how mote makes its ground. Every speed figure is marked with where it
comes from. **No proposal here has been timed**, so none is claimed to be free.

## In short

1. **What makes the clips' ground good is relief that agrees with its colour**: joints with worn rims, flat broken faces, a
   wide mix of sizes, dirt and moss where it would gather. mote's sand, dunes and shores are mostly smooth, with a few loose pebbles.
2. **Do not copy how the clips run.** Their own display reads 17 to 33 frames a second at 1881 x 1116, and a new material stays
   blurred for about seven seconds. They are a target for the look, and no evidence about speed.
3. **mote already has the right place for this.** A splat's material is worked out when it is made, not in every pixel. New
   ground should be a rule in the making passes, with no new store, no material number and no ray marching.
4. **Relief must be shared between levels.** A joint added at one fine level breaks the limits that keep the hull hidden. Each
   level should add only what its parent could not hold.
5. **First:** measure the room left, then change colour and roughness only, then try one jointed rock at one place. Everything
   is off by default and is dropped if a paired run shows it slower.

## What was watched, and how

Both files were read frame by frame on the processor with ffmpeg (`-fps_mode passthrough`, no frame rate or select filter).
Every decoded frame went, in order and with its number drawn on it, into sheets of 10 x 10. All 47 sheets were looked at.

| Clip | Frames counted | Length | Sheets | Larger stills (1507 px wide) |
| --- | ---: | ---: | ---: | ---: |
| Materials, part 2 | 2,352 | 67.7 s | 24 | 15 |
| Cloth | 2,275 | 77.1 s | 23 | 13 |

`ffprobe -count_frames`, the timestamp lists and the numbers on the last sheets agree. No decoded frame was skipped.

**Limits.** Most frames were seen only as thumbnails 144 x 86 pixels in size. Flicker or shimmer a few pixels wide, between
the larger stills, would have been missed. Neither file has a sound track. The words of the posts were not available. The
recordings have pauses of their own, the longest 0.29 s (materials, about 0:31) and 0.18 s (cloth, about 0:42).

### Materials clip, all of it

| Time | Frames | What is seen |
| --- | --- | --- |
| 0:00 to 0:03 | 0 to 95 | Rippled snow under a low sun, a steel cube at rest, eye 26 cm up |
| 0:03 to 0:07 | 96 to 284 | The cube is dragged in a loop: a flat trench with steep walls and an island left standing. No clear heap of pushed snow |
| 0:07 to 0:10 | 285 to 360 | In to 3.6 cm and back: pitted, grainy relief with its own light and shade; trench walls smoother, streaked downwards |
| 0:10 to 0:14 | 361 to 479 | Still, then the cube becomes a ball. The tracks stay |
| 0:14 to 0:22 | 480 to 770 | The ball cuts round channels that cross each other and the old trench. Crumbly rims |
| 0:22 to 0:26 | 771 to 916 | Still, choosing a material |
| 0:26 to 0:31 | 917 to 1137 | Granite setts: they arrive as a blur and sharpen over seconds |
| 0:31 to 0:37 | 1138 to 1304 | Closer: stones laid in fans, each its own grey, pink or charcoal, moss in the joints |
| 0:37 to 0:39 | 1305 to 1356 | One stone at 3.6 cm: worn uneven rim, mineral specks, pits, sandy joints |
| 0:39 to 0:49 | 1357 to 1750 | The cube is dragged over the stones. It tilts and rides, and leaves no trench. Pale patches near its path: wear, or light off the steel; it cannot be told which |
| 0:49 to 0:55 | 1751 to 1955 | Back to about 1 m, still, choosing a material |
| 0:55 to 1:03 | 1956 to 2229 | Dry clay: a blur first, then cracks appear bit by bit |
| 1:03 to 1:08 | 2230 to 2351 | In to 3.6 cm: large plates, finer cracks inside them, dark gaps. **Faults:** torn, saw-toothed plate edges and stretched side walls |

### Cloth clip, all of it

| Time | Frames | What is seen |
| --- | --- | --- |
| 0:00 to 0:04 | 0 to 115 | Red cloth over a cube, on coal, eye 89 cm up |
| 0:04 to 0:12 | 116 to 295 | In to 3.6 cm: flat broken faces, a wide range of sizes, no bare floor, shiny bands, a few gold flecks |
| 0:12 to 0:29 | 296 to 750 | To the hem and back, then out to 90 cm and in to about 50 cm. The cloth bridges the peaks of the coal |
| 0:29 to 0:33 | 751 to 885 | A new sheet falls and wrinkles over the lumps |
| 0:33 to 0:42 | 886 to 1198 | A corner is folded over twice. The coal is not seen to move |
| 0:42 to 0:50 | 1199 to 1450 | The sheet over a steel ball, lifted, hung, dropped |
| 0:50 to 1:02 | 1451 to 1804 | In to about 7.5 cm; velvet; choosing cloths |
| 1:02 to 1:13 | 1805 to 2159 | Denim, then tartan; back to 66 cm; mostly still |
| 1:13 to 1:17 | 2160 to 2274 | Overcast: the sun's shadow and most glints go, and the coal's shape still reads |

### Seen, and only guessed

| Seen on screen | Not known |
| --- | --- |
| Materials clip: 19 to 33 frames a second, slowest twentieth 34 to 87 ms, 461 MiB | Which machine, or how much of the time is the ground |
| Cloth clip: 17 to 25 a second, slowest twentieth 46 to 74 ms, 574 MiB | How much of that is the cloth |
| "filling" counts from about 9,700 to 1,500 over seven seconds after setts are chosen; clay the same; moving starts it again | It looks like a store of tiles filled by need. That is a guess |
| Clay walls stretch and edges tear | It looks like a height map pushed outwards. Not proven |
| Tracks stay and cross | How they are kept, whether snow is conserved, whether any grain is an object |
| The panel lists 37 materials, plus age, damage, soaking and tools | Only snow, setts, dry clay and coal are shown as ground. The rest are names on a list |

This corrects one thing in `docs/ground-materials.md`: that review covered parts of the materials clip and left out the fill
time and the frame rates.

## What this means for mote

Saved pictures from earlier sessions (22 December: basalt, dunes, fen, lagoon, tundra, home bay) were looked at too.

- **Tundra is the strongest.** Grass, bare soil and stones of many sizes break each other up.
- **Basalt is the weakest and has most to gain.** The black shore is almost one flat dark tone with a few brown pebbles.
- **Dunes and lagoon** are smooth, with stones that look placed on top. The home bay already gains a lot from ripples.
- **Rocks** are smooth, with thin dark or pale lines. The lines are colour more than shape.

### What the engine already gives

- `shade.wgsl` says it: one look-up a pixel, "so this costs the same whatever the world is made of". A richer material can
  still cost making time, more splats, hull blocks, chart work and room in the store. Those are what must be measured.
- Places already know what they are: `rock`, `alluvium`, `sand`, `snow`, `beach` and `minerals` (iron, volcanic, limestone, cold
  granite), and rock has folds and beds. **`alluvium` changes only the soil's colour and the moss**, not stones or shape.
- The bay keeps footprints, packed sand, lips and slumping. Ground elsewhere takes no marks.

### Limits any new ground must respect

| Limit | Where | Consequence |
| --- | --- | --- |
| Finer octaves move the surface 0.75 of a cell in at most; the hull lies 1.3 cells down | `emit.wgsl` (`BAND`, `SINK`) | Deep, narrow cracks cannot be added at one level |
| No octave moves the surface more than 1.6 cells | `field.wgsl` (`DETAIL_REACH`) | Rays and chosen bricks rely on this |
| The look word is full: colour and two 4-bit roughnesses | splat record | No material number. Bake the result |
| `emit` and `choose` bind 8 stores already | WebGPU default | New rules are pure functions of place, with no new store |
| A list holds 80 stones, 44 near and 36 far | `stones.wgsl` | Denser stones can overflow it, and stones then go missing |
| At most three quarters of a class's places can be taken, before patches | `owner.wgsl` | Raising `stone_share` alone cannot give full cover |
| Light treats everything as non-metal | `light.wgsl` (`lit_by`) | Wet stone and glassy faces, yes. Steel and gold, no |

## Ground families

In order of gain for the risk. Each uses places that exist and starts at one site.

| | Family | Where | Shape | Colour and roughness | From the clips |
| --- | --- | --- | --- | --- | --- |
| 1 | **Jointed rock** | Basalt first, then limestone and tundra granite | A few sets of crossing joints, worn rims, plates at slightly different heights | Dark joints, iron stain beside them, each plate a slightly different tone | Setts: rims, joints, a tone for each stone |
| 2 | **Broken shingle** | Basalt shore | Angular stones with flat faces, many sizes, near full cover at the foot of rock | Some faces smoother than others, a few banded | Coal |
| 3 | **River pebbles** | Where `alluvium` is high | Rounded and flattened, sorted by size towards the water | Mixed rock, dark when wet, silt between | Setts: grit in the gaps |
| 4 | **Cracked clay** | Drying margins of fen and lake | Large plates with finer cracks inside, edges slightly raised | Pale plates, dark gaps, damp towards the water | Dry clay, without its torn edges |
| 5 | **Wind crust** | Snow and dunes | Ripples and low ridges along the wind, fading on steep ground | Packed crests, loose hollows | Snow |
| 6 | **Damp soil, litter and moss** | Fen, meadow, joints of 1 | None at first | Averaged tint, gathered in hollows | Moss in joints |

**Leave for later:** setts, tiles and other built floors. They need exact edges and clipped splats, which is "Crisp solids"
in `docs/plan.md`. Metal, glass and coins need other light. A long list of materials is not a goal: four that belong to
their places are worth more than thirty in a menu.

## How to add relief without cracks or pops

**Each level adds only what its parent could not hold.** For a joint or crack profile `P`, softened to the size of a cell `h`:

```text
add(level) = clamp(P softened to h  -  P softened to 2h, -limit, +limit)        limit: 0.5 of a cell to start with
```

Without the clamp the sum over the levels is the full profile. Where the clamp bites, the crack comes out shallower, which is
right: it must not break the hull. This is a proposal and has not been tried.

- It goes in `refine.wgsl`, beside `ledge` and `sand_detail`, as a pure function of place. The new parts and the existing
  octaves at a level must fit in the limits **together**.
- A joint needs about two to three cells of width to survive the smoothing. Narrower than that, it is colour only.
- Seeming depth beyond the limit comes from darkening the gap in `skin.wgsl`, as rock clefts do now. That is not real depth.
- What is too small to show is averaged in: the share of ground that is joint, times the joint's colour and roughness. Both the
  splat's look and its parent's must be worked out, or it pops.
- The rule reads whole-number places (`Spot`), never metres from the middle of the world.

**What to design for.** By my estimate, at 1440 lines the finest ground is near 2 mm at standing height and half a millimetre
kneeling. So design for eyes 0.35 to 1.7 m up. The clips' 3.6 cm view is closer than mote needs to go.

| Eye | Must read as |
| --- | --- |
| Kneeling, 0.35 m | Worn rims, plate tilt, grit in gaps |
| Standing, 1.7 m | Joints, single stones, sorting by size |
| 10 m | Pattern and tone, no single joints |
| 100 m and up | Averaged colour and roughness only |

**Stones.** Keep `stone_share` as the one rule for how many, because the averaged colour (`bare_of`) reads it too. A new stone
shape must be worked out from its grid cell alone. `stone_at` runs for thousands of points in a brick, so each extra cut face
costs making time.

**Noise.** The log records that noise for colour cost more than anything else in a splat, and that sharing it took
making from 6.1 to 4.1 ms (step 4). Reuse values that `Place` already holds before adding any.

## Interaction

Start with the bay's own map. Give each ground a row of numbers instead of its own code:

| Ground | Sinks | Packs | Edge | Afterwards |
| --- | --- | --- | --- | --- |
| Dry sand | Some | A little | Slumps | As now |
| Wet sand | Little | Yes | Holds | Water softens it, as now |
| Snow | Deep | Strongly | Steep, crumbly | Stays; smoother inside |
| Damp clay | Shallow | Yes | Sharp | Stays; darker inside |
| Rock, joints, shingle | None | None | None | Things ride over it |

- No brick is remade for a footstep, and rock stays rigid.
- Marks outside the bay are a separate project. Either a small map that follows the walker or edits kept in the field would do;
  the first forgets, the second needs room and saving. Decide after the bay's table has proved itself.
- Tracks in the clips look right because the inside of a track differs in roughness as well as height. That part is cheap to
  try in the bay.

## Experiments, in order

Each is one change, with a switch in the address, off by default, and easy to take out. Look constants also need a lever on
`window.mote` and a line in the README. Stop at the first one that fails and settle it before going on.

**E0. Room left, no change to the look.** Add bench views at basalt, lake shore, fen and dunes: the present ones do not cover
them. Record the fullest near and far stone lists, families made, splats, bricks, hull blocks and how full the store is.
*Go on if* two runs of the same build agree closely enough to see a small change.

**E1. Colour and roughness only, at the basalt shore.** In `skin.wgsl`, from values already in `Place`: iron stain, tone by bed,
damp and smooth near the water, matt above. No new noise and no change to shape, so splat, brick and hull counts must be the
same. If they are not, something is wrong.

**E2. Jointed rock at the basalt site.** The shared relief above, one family, in `refine.wgsl`, with its averaged colour in
`skin.wgsl`. Leave cracked clay until this holds, since it uses the same method with harder edges.

**E3. Shingle at the foot of the same rock.** First more stones of the present shape, watching the lists. Only then a new shape.
Pebbles on `alluvium` follow if this holds.

**E4. The table of answers in the bay.** Wet and dry sand first. Snow and clay need somewhere to be used.

Wind crust and litter come after these. They are lower risk, but they fix less.

## Measuring it

Rules for every run: `npm run bench` as it stands, which looks at the card first; never while other work is on it. Same seed, camera
path and size. Old, new, new, old, at least three times. Report the median and the slowest twentieth.

| Record | Because |
| --- | --- |
| Gather, refine, emit | Where a new rule costs directly |
| Splats, bricks, hull blocks; hull, splat, wide | Rough ground may leave less to the hull |
| Charts, shade, filter | Rough ground is drawn into the light's charts too |
| Store full, `keep`, `control.strain`, late bricks | Costs that show as blur, not as time |
| Whole frame, standing, turning, walking, 1 km/s | What the owner feels |

Run at 1440 lines and upscaled to 4K. The plan's budget is 11 ms on an RTX 3080, and the recent figures come from an RTX 4090,
so a pass on the 4090 alone is not enough.

**For scale, from `docs/log.md`, RTX 4090, 1440 lines:** emission alone averaged 0.38 ms a frame on arrival, slowest twentieth
0.95 ms. In the separable refinement trial, refining took 59 to 157 ms in total over 240 frames, and that rewrite was
dropped for being 17 to 31 % slower there. A tidy idea can lose, and only a paired run shows it.

## When to say no

These are proposals for the owner to agree before E1. Any one is enough.

**Speed and room**
- The whole frame's median or slowest twentieth is worse, in every pair, by more than two runs of the old build differ.
- More late bricks, or `keep` or `control.strain` rises where it did not before.
- Ground is blurred after a walk, a turn or a flight for longer than now. The clips' seven seconds would fail.
- It needs a ninth store, a ray march on screen, or a slower second path.

**Picture**
- Any list of stones runs over (`missed.lost` above 0).
- A hole, the hull showing through, or a surface more than half a cell from the exact picture.
- Averaged colour more than 2 of 255 out.
- A bigger pop than now, or any change while the eye is still.
- Torn edges, stretched walls, a pattern that visibly repeats, or sparkle under a low sun.

**Each new check must be seen to fail once.** Leave out the parent's part of E2's relief on purpose: the shape check should object.

## The test by hand

For E1 to E3. Compare with the switch off, at the same place.

1. F2, **Basalt**. Stand, then kneel with C. *Good:* plates and stones differ, and dirt lies where it would gather. *Bad:* painted
   lines on a smooth surface, or a grid.
2. Hold L and drag with the mouse until the sun is low. *Good:* rims catch the light. *Bad:* sparkle, or bright slits in the joints.
3. Walk back 20 m and return slowly. *Bad:* joints that appear at once, slide sideways or change tone.
4. Press F to fly, then climb with Space until the shore is small. *Bad:* the ground changes brightness on the way.
5. Fly fast along the shore and stop. *Bad:* blur that lasts longer than with the switch off.
6. Stand still for ten seconds. *Bad:* anything on the ground moves.
7. Press G to stop gaps being closed, and look for holes; press it again after. Press K for the pop meter. *Bad:* more holes or
   pops than with the switch off.

Repeat at the lake shore, fen and dunes: ground that was not meant to change must look the same.

## Not done

No check, build, bench or browser was run. The frames' small detail between stills, the clips' hardware and their methods are
not known. The cell sizes for each eye height are arithmetic, not measured. The oceans, water edge and solid field trial were being worked
on at the same time and are left out on purpose.
