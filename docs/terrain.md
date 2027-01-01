# Working on terrain

The World Tree is part of the same field as the mountains. A new carving can disappear
if its parent brick looks entirely solid. Check both sides of an opening, and compare
the rebuilt field, shadows and footing when you change its shape.

## Change a rock

Start in [world/rocks.ts](../src/world/rocks.ts). In the console, try these lines one at a time.

```js
mote.relocate('sandstone')
const rock = mote.rock('sandstone')
mote.rock('sandstone', { light: [0.62, 0.25, 0.12], erosion: 1 })
mote.rock('sandstone', rock)
```

Colour triples are in linear light. The pattern determines the mineral bands. `erosion` sets
how strongly those bands stand out, from 0 to 1. A change rebuilds terrain, so allow a moment
for details to settle. `mote.rocks()` returns the shared rules and the three regional palettes.
The console edits last for this page load.

## Add a rock

The GPU table has 32 slots. IDs 0 through 15 are in use. The six entries in each palette
describe geological roles. A slot in the table gives a rock an identity. A palette gives it
a place on the planet.

1. In `EXTRA` in [rocks.ts](../src/world/rocks.ts), copy a related rock. For example, add this
   entry for a green sandstone with more exposed bands.

   ```ts
   greensand: {
       ...ORIGINAL.sandstone, id: 16, erosion: 0.95,
       light: [0.32, 0.46, 0.26], dark: [0.08, 0.16, 0.10],
   },
   ```

2. Replace `'sandstone'` in `CLASSIC` with `'greensand'` to use the same geological role.
   Keep existing IDs stable. A name shared by palettes must occupy the same position in each.
   Reusing a pattern and form needs no new shader or GPU binding.
3. Add a `greensand` entry to `habit` in [veins.ts](../src/world/veins.ts). Start with the
   sandstone values. This defines how a branch made of that rock would split, bend and weather.
   To use it on a branch, choose it by name in [fossil.ts](../src/world/fossil.ts).
4. Give the name a surveyed stop in `VISITS` in [places.ts](../src/world/places.ts). For this
   example, copy the sandstone stop and verify the radius and camera clearance after rebuilding.
   The tour number is one-based, so ID 16 follows the original sixteen surveys.
5. Run `npm run build` and `node scripts/check.ts "Rock stops"`. The check samples a 128 m square
   at each active material’s stop and expects the rock to cover more than half of it. Inspect
   the visit on foot and from above. Check the cliff face and loose stones in the same light.

## Visit the terrain

The default tree is centred at +X. [tree-site.ts](../src/world/tree-site.ts) chooses a basin
for other seeds. The five tree stops rely on the original site. The highland and desert stops
remain available when the tree moves or is switched off.

Open **Place, time and season** in the panel. First light opens at standing height with twelve
sky bands enabled. The public views in `world/outlooks.ts` share their eye position across walking,
level flight and free flight. After a field edit resurvey the floor at each affected stop. The first sixteen entries of `mote.relocate()` are the rock catalogue, ordered by
stable ID. `mote.relocate(2)` visits gneiss and `mote.relocate('gneiss', 'foot')` lands on the outcrop.
Use `'air'` or `'ridge'` for other heights over surveyed ground. A stop with only a sea-level altitude
keeps its overlook for those options. R returns to the selected place. The picker lives in the panel.

For a short flight, start at `?at=pasture`, turn back over the boulders and check that the slope stays
continuous. Try `?at=span` and fly under the roof. Watch the far wall for light leaks, then look up
for large discs as the ceiling comes closer. At `?at=snowline` drag the season through the thaw and
check for a hard moving outline. At `?at=rings` look for stray bark on ordinary soil. Use `?at=strand`
to zoom across the coast and `?at=trench` to follow the dry ocean floor. There is no water pass.

`VISITS` in `world/places.ts` supplies the interactive cameras. Keep the reference directions in
`PLACES` for comparisons across versions. After a change to relief, survey the ground again.
The rock-stop check samples a 128 m square at each outcrop. The colour check samples farther afield,
using the same sixteen stops and seven historical regions.

## From a field to a picture

Paths below start in `src/`. Shaders live in `shaders/`. The `//! uses` line at the head of a shader
names its dependencies. [gpu/programs.ts](../src/gpu/programs.ts) combines those with `common.wgsl`.

| Change | Start here | What must keep working |
| --- | --- | --- |
| Extent and spacing of terrain | `world/ground.ts`, `forest.wgsl`, `choose.wgsl`, `show.wgsl` | The spatial tree groups eight child bricks. Keep siblings together and leave the parent visible until its replacement is ready. Movement prediction comes from `world/looking.ts` and `world/walker.ts`. |
| Ranges and drainage | `field.wgsl`, `refine.wgsl` | Keep the broad uplift radial. Reuse the regional waves for the ridge, tributary and trench terms. The channels approximate erosion without simulating flow. |
| Natural arches | `refine.wgsl`, `bands.wgsl` | Check both banks against parent heights, then follow a strong bed out from the higher bank. Carry the footing through refinement so the span survives a change of level. |
| Shape of a cliff | `world/rocks.ts`, `field.wgsl`, `blocks.wgsl`, `bands.wgsl` | Neighbours must agree on their shared samples. A shape change also affects the collision field, the shadow caster and where stones can stand. |
| Refinement | `refine-core.wgsl`, `refine.wgsl`, `refine-plain.wgsl`, `refine-more.wgsl` | Shared formulas belong in the core. A brick with simple ground can take the shorter path only if its field and saved material data agree with the full path. A discarded field must rebuild exactly. |
| Stones and rubble | `gather.wgsl`, `stones.wgsl`, `stone-form.wgsl`, `scree.wgsl`, `gravel.wgsl` | Gather reads supporting ground once per distinct support. Check both sides of a brick boundary, including where an older stone has joined the field. |
| Surface colour and roughness | `emit.wgsl`, `skin.wgsl`, `rocks.wgsl`, `lichen.wgsl`, `cover.wgsl` | Splats inherit a parent appearance during refinement. Compare close and distant views at the same time of day. |
| Seasonal snow, wetness and glints | `world/snow.ts`, `world/weather.ts`, `snow-find.wgsl`, `snow-waves.wgsl`, `snow-far.wgsl`, `snow-look.wgsl`, `wet.wgsl` | Cover and freshness share a 32-bit texel. A filled gap borrows the winning neighbour's paint. Weather leaves geometry and footing unchanged. |
| Holes, heaps and loose pieces | `world/edits.ts`, `edits.wgsl`, `world/pieces.ts` | Nothing may show before all of it is there, its shadow too. See [Changing ground](changing-ground.md). |
| Direct sun | `gpu/sun-map.ts`, `sun-map*.wgsl`, `sun.wgsl` | Check an overhang on arrival and after settling, including at low sun. |
| Sky visibility | `sky-grid.wgsl`, `sky-density.wgsl`, `sky-cones.wgsl`, `sky-access.wgsl` | Track the same surface points through motion under the canopy and on the snow ledges. |
| Mineral ivy | `world/fossil.ts`, `world/veins.ts`, `field.wgsl`, `fossil.wgsl`, `cover.wgsl` | The third atlas slab follows the skeleton. The fourth controls where iron, gneiss and serpentinite grow. Geometry and colour share the same weights and grain. Inspect the spine edge-on at `?at=airway`, then walk on `?at=bloodline`. |
| Walking and flight | `camera.ts`, `world/walker.ts`, `world/foot.ts`, `world/footing.ts`, `feet.wgsl`, `march.wgsl` | Support under the foot, clearance around the eye and the smoothed view are separate. Check crouching under a ledge, jumping, falling and switching mode near a wall. |

## Choosing mineral ivy

Use `limb` in `world/fossil.ts` for a bare branch and `grow(['iron','gneiss'], ...)`
for a branch that starts in iron and ends in folded gneiss. The next argument names the host
rock. The transition follows cumulative length through the bends. Give a child the parent's
end mineral when extending a vein across a fork. All granite in this skeleton is dead.
The atlas excludes it and protects nearby texels against bleeding through the linear filter.

The overlay uses four channels in the last slab of the existing 3D texture. RGB holds
the three weights and alpha guards the granite. Bare limbs skip the finer flow lookup.
Test the transition at `?at=crown`, the pale fan at `?at=deadwood`, and the splayed columns
at `?at=curl`. The two extra bends fill the 512-record skeleton. Before adding another
segment, reclaim room or change the packing and verify the uniform limit.

## Filtering branches

At levels 2 to 13, each refinement workgroup builds a list of branch runs that
could reach its brick. In `fossil.wgsl`, `find_limbs` marks headers in sixteen
32-bit words and uses a seventeenth to skip empty words. The next barrier
in `refine_brick` makes the list visible to the rows. The samples still test
individual boxes and join segments in the original order. A split brick
has two workgroups, each using the same bounds.

Include the full nine-cell halo on every axis when changing the box test.
The search must cover the starting distance, extra room for chambers, domain
warping and the per-sample margin. Update the bound alongside those terms.
Run `node scripts/check.ts "World tree branch filtering"` to compare the
stored field against a second run with every branch eligible.

## Bricks ahead of the limbs

A finer brick is made only where the one above it has the surface near enough. All finer
levels together move land by less than a cell in and 1.75 out (`BAND`, `STANDS`, `emit.wgsl`).
The wood is worked out anew at each level, and its ribs and ledges come in while cells shrink
from 600 to 60 m, so it moves by up to 3.7.
`WOOD_MOVES` in `wood.wgsl` holds that distance for each level, in and out. After a change to
the shape of the wood run `npm run check -- "no limb of"`, which asks a million places near
the limbs, and raise a level's pair if it says so. Where it is too small a rib ends straight
at the edge of a brick.

## Boulders and the ground they stand on

A boulder stands on the ground one level coarser than its own, in the brick it stands in. That
brick is often not the one that shows it. So before a brick is split, `choose.wgsl` looks
whether all bricks are split on which the boulders of its field stand: of each coarser level
the seven beside, towards it (`footings.wgsl`). Whatever lacks is asked for with the same
urgency and made first, and the brick waits a round or two for it.

Without that, such a boulder was put where the ground was reckoned to be. In five of a hundred
bricks it stood elsewhere once that ground was made, and as the rock keeps off boulders the
next brick then broke otherwise too. Each kept what it had been made with.

Two places still reckon. The smallest stones of a brick, those of its own level, stand on
ground that a neighbour may not have yet: waited for, every ring of finer bricks would
ask for one more around it. They are put right when that brick is split itself. And a brick
that cannot be split says so, and then nobody waits for it.

## The crosscut and fallen limb

`world/tree-fall.ts` generates 36 candidate rests relative to the cut and planting basis.
`tree-floor.wgsl` runs once and reads the planet's existing height estimate at seven
support points per candidate. The 4032-byte result selects the least strained fit.
The two loaded toes follow their respective samples. The belly can bridge a hollow.
This is an estimate of the undisturbed ground, so the depth of burial varies by seed.
The survey does not move with the camera.

The 36 detached taper records share a 1216-byte uniform with the two section frames.
They do not consume standing skeleton slots. Both pieces feed the same granite atlas.
Radii with a negative sign mark broken ends. Preserve early coarse coverage of the
fallen piece, beginning at level 6, or the upper branches disappear under refinement.
The sawn faces share eccentric growth coordinates, reflected and rotated on the log.
Within a broad growth period of 168 m, seven factors of four reach about 10 mm.
Keep the cuts clean in both refinement paths and when predicting support in gather.
`seepage` follows the limb frame under the bark. Its contribution to terrain height
and iron colour must die away across the saw plane.

With `?worldTree=0`, the host skips the site search, survey, skeleton and atlas, and
disables the additional shadow views and flight bounds. `gpu/programs.ts` omits
the fossil module and marked sections before WebGPU infers the bindings. Use
`//! tree-begin` and `//! tree-end` around tree-only resources and calls. Do not nest
these sections. Both modes ship in one app bundle. The production loader must keep
all `//!` directives, including the ones marking the start and end of these blocks.
After changing the loader or a shared pass, test the production build by launching
`?at=fallen`, switching **World tree** off, then switching it on again. The middle
launch should land at Boulder meadow with no tree buffer or atlas bindings. A
development-server check alone cannot exercise the comment filter.

## Measuring a change

Use `npm run dev` and try `?at=granite`, `?at=sandstone`, `?at=cliff` and `?at=alps`.
Make a fast pass, turn back and let detail settle. Hold L and drag through late afternoon.
With `mote.snow(0.35)` and then `mote.snow(0)`, check the silhouette, contact shadows and camera height.

Pick a check that covers the change. For example, `node scripts/hands.ts "Every group"` checks bindings
on both atomic paths. `node scripts/check.ts "Fields made again"` checks field reconstruction, and
`node scripts/check.ts "Painted snow"` checks the seasonal mask and depth. Run `npm run build` for the production build.

For timings, close other GPU workloads and run `npm run bench`. Compare the same browser, atomic mode,
resolution, ground budget and viewpoint. Report how much geometry was drawn alongside the time.
The [in-app flight](../README.md#run-the-flight-benchmark) measures four moving views, one of which digs. Its GPU estimates and the offline replay use different routes.
