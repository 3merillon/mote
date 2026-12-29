# Working on terrain

Start in [world/rocks.ts](../src/world/rocks.ts) to change a rock. In the browser console,
`mote.go('sandstone')` takes you to a representative outcrop. `mote.rock('sandstone')` reads its
settings and `mote.rocks()` reads the rules shared by the catalogue. Passing changes rebuilds the ground.

Open **Place, time and season** in the panel. The world starts above Boulder pasture with twelve
sky bands enabled. The first sixteen entries of `mote.relocate()` are the rock catalogue, ordered by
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
using the same sixteen stops and seven historical regions. For each material, `erosion` sets how
strongly the minerals in its streaks stand out from the surface.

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
| Seasonal snow, wetness and glints | `world/snow.ts`, `world/weather.ts`, `snow-find.wgsl`, `snow-waves.wgsl`, `snow-far.wgsl`, `snow-look.wgsl`, `wet.wgsl` | Cover and freshness share a 32-bit texel. A filled gap borrows the winning neighbour's paint. The overhead charts use the same cover for bounce. Weather leaves geometry and footing unchanged. |
| Sunlight and reflected colour | `gpu/charts.ts`, `chart-cut.wgsl`, `chart-splat.wgsl`, `chart-land.wgsl`, `chart-top.wgsl`, `sun.wgsl`, `dome.wgsl`, `shade.wgsl` | Check an overhang on arrival and after settling. A moving sun, a moving camera and a change of season invalidate different parts of the charts. Both generations must agree on the filter during a fade. |
| Walking and flight | `camera.ts`, `world/walker.ts`, `world/foot.ts`, `world/footing.ts`, `feet.wgsl`, `march.wgsl` | Support under the foot, clearance around the eye and the smoothed view are separate. Check crouching under a ledge, jumping, falling and switching mode near a wall. |

## Measuring a change

Use `npm run dev` and try `?at=granite`, `?at=sandstone`, `?at=cliff` and `?at=alps`.
Make a fast pass, turn back and let detail settle. Hold L and drag through late afternoon.
With `mote.snow(0.35)` and then `mote.snow(0)`, check the silhouette, contact shadows and camera height.

Pick a check that covers the change. For example, `node scripts/hands.ts "Every group"` checks bindings
on both atomic paths. `node scripts/check.ts "Fields made again"` checks field reconstruction, and
`node scripts/check.ts "Painted snow"` checks the seasonal mask and depth. Run `npm run build` for the production build.

For timings, close other GPU workloads and run `npm run bench`. Compare the same browser, atomic mode,
resolution, ground budget and viewpoint. Report how much geometry was drawn alongside the time.
The panel benchmark includes a moving view and can be run directly in the app.
