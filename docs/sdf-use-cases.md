# Where signed distance fields fit best in mote.gs

22 December 2026. Research study for the owner. This note evaluates where signed
distance fields (SDFs) add the most visual and gameplay value to `mote.gs` as it
stands today, separates geometric representations from physical solvers, states
what should stay as-is, and specifies one concrete first experiment.

## Executive summary

`mote.gs` already runs on a planet-scale approximate signed field for natural
terrain ([field.wgsl](../src/shaders/field.wgsl),
[refine.wgsl](../src/shaders/refine.wgsl)) and analytic implicit shapes for
loose stones ([stones.wgsl](../src/shaders/stones.wgsl)) and rock shards
([shard.wgsl](../src/shaders/shard.wgsl)). The biggest remaining gaps are not in
planet terrain or open-ocean waves. They sit where multiple dynamic systems need
accurate 3D geometry at close range, where flat architectural surfaces meet
organic hills, and where digging or carving needs to work in true 3D beyond one
2.5D beach patch.

- **Ground and floors.** Keep the 16-cubed cubic B-spline brick pyramid for
  organic Earth-scale ground, and keep the 2.5D sand displacement map for
  shallow footprints and shovel ripples. Add SDFs in two focused places: (1)
  analytic CSG primitive lists plus edge-clipped splats for **crisp built floors,
  steps, walls and ruins** (item 1 of "After the proof" in [plan.md](plan.md)),
  and (2) sparse `Spot`-anchored 3D CSG brush edits consumed in `refine.wgsl`
  for **planet-wide caves, tunnels and undercut digging**.
- **Rocks.** Keep analytic superellipsoids plus bevelled planes in `stones.wgsl`
  and 8-plane convex `Shard` fragments for light debris. High-value SDF gains
  are: baking unswallowed loose stones into local collision queries so cloth,
  water and feet agree with visible rock; richer cleavage/joint SDFs in
  `stones.wgsl` and `refine.wgsl`; and later CSG plane/Voronoi splits for
  interlocking fractured boulders.
- **Ocean water.** Do **not** replace the open ocean or offshore waves with a
  volumetric SDF or pure Eulerian level set. Spectral waves and height-sheared
  breakers ([swell.wgsl](../src/shaders/swell.wgsl),
  [breaker.wgsl](../src/shaders/breaker.wgsl)) are planet-scale and far cheaper.
  Where SDFs deliver a major ocean win is **solid-fluid coupling**: feeding a
  local 3D terrain+rock SDF into [ocean.wgsl](../src/shaders/ocean.wgsl) for
  sub-voxel fractional solid faces (Batty et al., 2007) and into
  [liquid.wgsl](../src/shaders/liquid.wgsl) so 32,768 breaking SPH droplets
  bounce off true 3D boulders, overhangs and rubble instead of a 2D height column.
- **Recommended first experiment.** Test a local 3D field of solid surfaces
  against one breaking wave and an overhanging boulder. Use it in
  [liquid.wgsl](../src/shaders/liquid.wgsl) first. Check that droplets hit
  the exposed face, pass through the opening below and return to the surf
  without appearing on the rock top. Keep the present waves and pressure
  solver unchanged for that comparison. If this works, test fractional
  boundaries for the local ocean volume separately. Cloth is a later use.

The proposal below describes the original design. The [first trial](log.md#2026-12-22--local-3d-shore-contact)
uses a shallower, finer grid and updates the blocks around free liquid. The [pressure trial](log.md#2026-12-22--fractional-rock-boundaries-for-ocean-pressure)
evaluates the same distance function on the corners of the moving ocean grid. Cloth remains prospective.
Memory figures describe texture payloads. GPU time and visual gains are unmeasured.

---

## 1. Representations vs physical solvers

A signed distance field is a **spatial geometry representation**, not a physical
solver. Given a point $\mathbf{x}$, an SDF returns a scalar $\phi(\mathbf{x})$
whose sign classifies interior ($\phi < 0$) vs exterior ($\phi > 0$), whose zero
set $\phi = 0$ defines the surface, and whose normalised gradient
$\nabla\phi / \|\nabla\phi\|$ gives the outward normal. An *exact* Euclidean SDF
additionally obeys the Eikonal property $\|\nabla\phi\| = 1$ almost everywhere,
which lets rays sphere-trace empty space safely and lets solvers read metric
penetration depth directly.

Conflating representation with solver leads to poor choices, especially for
water, sand and cloth. The table below separates the two across `mote.gs` today:

| System | Current geometry representation | Current physical solver | Real SDF opportunity |
| --- | --- | --- | --- |
| Planet ground (`field.wgsl`, `refine.wgsl`, `emit.wgsl`) | 16³ cubic B-spline signed *density* bricks (16-bit half-floats, packed 2/word) -> cached splat pages + 4³ hull cubes | None (static procedural world) | Keep B-spline bricks; add analytic CSG lists for crisp floors/solids and sparse 3D CSG edit brushes for caves/digging |
| Loose stones & boulders (`stones.wgsl`, `owner.wgsl`) | Analytic superellipsoids + 2 bevelled skew planes, swallowed into B-spline at `SWALLOWED = 3` levels | Static until broken; whole-boulder retirement in `choose.wgsl` | Include unswallowed stones in local collision SDF; add cleavage/joint SDFs; later CSG boulder splitting |
| Beach sand & tracks (`sand.ts`, `sand.wgsl`) | 2.5D `2560 x 2560` `rgba16float` height/slope texture over one 32 m bay (`SCALE = 80`) | CPU volume transfer, angle-of-repose slumping, compaction, wave diffusion | Keep 2.5D for shallow footprints/ripples; use 3D SDF brush edits only for deep/overhanging 3D cuts |
| Rock chips & rubble (`shard.wgsl`, `breakage.wgsl`, `rubble.wgsl`, `shard-splat.wgsl`) | 96 convex 8-plane polyhedra (`Shard`), analytic ray-plane intersection in `shard-splat.wgsl` | GPU rigid-body impulses (bevelled corners vs ground, sphere-sphere mutual contact) | Bake large rubble into local 3D solid SDF for fluids; optionally replace sphere-sphere contact with polyhedron/SDF local optimisation |
| Walker (`walker.ts`, `feet.wgsl`) | Queries `stored.wgsl` + `sand_at` + `chipped_field` + `rubble_gap` | Kinematic steering, look-ahead clearance rays (25 down + 39 forward) | Keep existing trunk sweeps and check loose-stone coverage |
| Cloth (`cloth.ts`, `drape.wgsl`, `fabric.wgsl`) | 64 x 64 knot grid -> bicubic spline clipped splats | GPU XPBD-style stretch/shear/bend + spatial-hash self-contact + wetness/drag | Replace 25-tap overhead-chart `pebble()` workaround with true 3D local solid SDF (fixes steep faces and overhangs) + tree trunks |
| Open sea & breakers (`swell.wgsl`, `breaker.wgsl`, `water.wgsl`) | 8 local + 5 distant spectral wave trains + height-sheared curling lip implicit surface | Linear/Stokes dispersive wave propagation (analytic) | **Keep as-is.** Volumetric SDFs cannot span 10 km horizons at cm detail |
| Nearshore wave scatter (`surf.wgsl`) | 2D height/velocity/depth/foam perturbation texture | 2D linearised shallow-water wave equation with solid-wall reflection | Already reads terrain field depth; improved accuracy if fed unified local solid SDF |
| Shore pools & swash (`swash.wgsl`) | 2D `640 x 640` single-height water column grid (5 cm cells, 32 m bay) | 2D staggered finite-volume shallow-water flux (conservative, dry-rim safe) | **Keep 2D solver.** Better bed sampling from unified SDF; hand off overhangs to 3D SPH |
| Local 3D ocean volume (`ocean.wgsl`) | Scrolling `64 x 64 x 28` Eulerian grid (62.5 cm voxels) | Semi-Lagrangian advection + 8-step Jacobi pressure projection | Replace binary `SOLID` voxels with fractional SDF face apertures (Batty et al., 2007) and cached solid distance |
| Breaking surf (`liquid.wgsl`) | Up to 32,768 Lagrangian 8 ml parcels -> screen-space thickness splats | 3D weakly compressible SPH (4.6 cm kernel, 180 Hz substeps) | **Major gap:** replace 2D `columns.x` bed collision with 3D local solid SDF so jets bounce off overhangs, curved rock and rubble |
| Trees & grass (`sow.wgsl`, `grass.wgsl`, `woodland.wgsl`, `plant.wgsl`) | Instanced curved blades + tapered branch splats + leaf sprays | Wind, elastic boughs, trunk sweeps and grass trails | Reuse nearby trunk tapers for cloth and debris |
| Lighting (`charts.ts`, `sun.wgsl`, `dome.wgsl`) | Nested orthographic sun depth charts + overhead height/skyline charts | Direct shadow lookup + 8-direction skyline hemisphere + local bounce | Keep charts for primary sun/sky; optionally add short-range SDF contact AO under arches, caves and crevices |

---

## 2. Audit of existing SDFs and hard constraints in `mote.gs`

Any SDF design in `mote.gs` must respect six hard engineering facts verified in
the current shaders and host code:

1. **The terrain field is an approximate signed density, not an exact Euclidean
   SDF.** In [refine.wgsl](../src/shaders/refine.wgsl), each child brick refines
   its parent's 19³ cubic B-spline weights (`3430` `u32` words = 13,720 bytes per
   brick, packed as two 16-bit floats per word without requiring `shader-f16`),
   then adds procedural detail (`detail()`, `sand_detail()`, `ledge()`,
   `continents()`, `landmarks()`, `shelf_at()`) and swallows mature stones via
   `min(value, stone_at)`. Values are clamped to `[-60, 60]` cells and never
   Eikonal-redistanced. Because $|\nabla\phi|$ drifts away from 1 on steep ledges
   and folds, every contact consumer (`rock_at` in
   [feet.wgsl](../src/shaders/feet.wgsl), `contact` in
   [drape.wgsl](../src/shaders/drape.wgsl), `ground_gap` in
   [breakage.wgsl](../src/shaders/breakage.wgsl)) divides by
   `max(length(grad), 0.4)`, and [emit.wgsl](../src/shaders/emit.wgsl) runs three
   Newton pulls to place each splat on $\phi = 0$.
2. **Finest leaf bricks keep no field; `stored.wgsl` misses unswallowed loose
   stones.** As [forest.wgsl](../src/shaders/forest.wgsl) documents, only parent
   bricks with children retain a `field` allocation (saving two-thirds of the
   ~1.57 GB field buffer inside the 3.8 GB ground store at `ROOM_SHARE = 2`).
   Consequently, `coarse()` in [stored.wgsl](../src/shaders/stored.wgsl) always
   samples the *parent's* field, and it never evaluates the unswallowed analytic
   stones (`SWALLOWED = 3` levels in [stones.wgsl](../src/shaders/stones.wgsl)).
   That is why [drape.wgsl](../src/shaders/drape.wgsl) currently adds a 25-tap
   `pebble()` loop over overhead `tops` lighting charts (valid only where
   `plane.y > 0.45`, breaking on steep faces and overhangs and coupling physics
   to chart update cadence).
3. **Eight storage buffers per compute pass is a hard WebGPU ceiling.** Per
   [AGENTS.md](../AGENTS.md), the device requests no more than the WebGPU default
   of 8 storage buffers per stage. Several passes are already at or near that
   limit:
   - `emit.wgsl`: **8 / 8** storage buffers (`lists`, `field`, `pages`, `place`,
     `look`, `table`, `nodes`, `control`).
   - `choose.wgsl`: **8 / 8** storage buffers (`nodes`, `plans`, `control`,
     `pages`, `table`, `lists`, `skyline`, `sight`).
   - `liquid.wgsl` (`advance`, [src/gpu/liquid.ts](../src/gpu/liquid.ts)): **7 /
     8** storage buffers (`src`, `dst`, `columns`, `hits`, `bins`, `links`,
     `densities`). Binding both `nodes` and `field` directly in `liquid.advance`
     would require 9 storage buffers and fail on default-limit cards.
   - `drape.wgsl` (`contact`, [src/gpu/cloth.ts](../src/gpu/cloth.ts)): **6 / 8**
     storage buffers in its shared layout.
   - `refine.wgsl`: only **2 / 8** storage buffers (`lists`, `field`), leaving
     headroom for sparse edit or CSG buffers during brick building.
   - Crucially, **`texture_3d<f32>` + `sampler` uses zero storage buffer slots**,
     and provides hardware trilinear interpolation in one fetch.
4. **Precision is Earth-scale via `Spot` whole-number coordinates.** Nothing may
   store world positions as plain `f32` metres from the planet centre
   (`STEP = 1/256 m`, `from_eye` in [common.wgsl](../src/shaders/common.wgsl)).
   Any persistent SDF edit, architectural primitive or local 3D SDF cache must
   anchor its origin in whole-step `Spot` coordinates and work in eye-relative
   or anchor-relative metres.
5. **No pops, no cracks, no browser console warnings.** Brick families open and
   close together; every splat slides from its parent's surface and look
   ([emit.wgsl](../src/shaders/emit.wgsl)). Any edit that modifies stored bricks
   must invalidate and retire families cleanly from the leaves up, just as
   whole-boulder destruction already does in
   [choose.wgsl](../src/shaders/choose.wgsl) (`node.spare0` epoch) and
   [charts.ts](../src/gpu/charts.ts) (`charts.disturb`).
6. **Current edits and fluids are bay-anchored and partly 2.5D.**
   - [sand.ts](../src/world/sand.ts) / [sand.wgsl](../src/shaders/sand.wgsl)
     keeps a `2560 x 2560` `rgba16float` map (~50 MiB GPU, ~25 MiB CPU) over one
     32 m square (`LEFT = -36, BACK = -37`). It bends splats at draw time and
     cannot carve overhangs, tunnels or off-bay sites.
   - [fracture.wgsl](../src/shaders/fracture.wgsl) and `spall()` in
     [sand.wgsl](../src/shaders/sand.wgsl) pack at most 4 scar decals and 8
     shallow cap cuts into `Frame` uniforms; `rubble` packs at most 4 broken
     boulders.
   - [ocean.wgsl](../src/shaders/ocean.wgsl) checks ground in the submerged
     cells of a 64 x 64 x 28 grid. Air exits early. Active cuts and rubble
     can modify the solid test. Each 62.5 cm voxel is air, solid or fluid.
   - [liquid.wgsl](../src/shaders/liquid.wgsl) checks 32,768 SPH parcels only
     against 2D `columns[index].x` bed height and a horizontal grid-step normal
     `normalize(vec2f(old - cell))`.
   - [trees.ts](../src/world/trees.ts) / [woodland.wgsl](../src/shaders/woodland.wgsl)
     now supply tapered stems to [trunks.ts](../src/world/trunks.ts) through
     [branches.wgsl](../src/shaders/branches.wgsl). Cloth still lacks this contact.

---

## 3. Domain-by-domain assessment

### 3.1 Ground and built floors

`mote.gs` handles **natural organic ground** well because hills, beaches, cliffs
and river valleys are smooth or fractal and fit cubic B-spline refinement plus
normal-mapped splats. Two distinct ground problems genuinely benefit from SDFs:

1. **Crisp architectural floors, steps, walls, arches and doorways** (Step 1 of
   "After the proof" in [plan.md](plan.md)). A cubic B-spline grid blurs sharp
   90-degree edges, bevels and thin slabs unless refined to sub-millimetre
   bricks, and round/spherical splats (`meet_splat` in
   [common.wgsl](../src/shaders/common.wgsl)) puff out silhouettes of crisp bars
   and stair treads.
   - *Best SDF approach:* Follow the exact architecture `stones.wgsl` already
     proved, combined with Dreams' CSG-primitive lists (Evans, 2015) and
     `shard-splat.wgsl`'s exact ray-plane clipping. Store a compact world-anchored
     list of analytic CSG primitives (oriented boxes, flat floor slabs, cylinders,
     bevelled arches, staircase repeaters, Boolean subtractors for doorways and
     windows), cull them per brick in `gather.wgsl` (or a sibling pass), and keep
     them analytic instead of swallowing them into the fuzzy B-spline. Emit
     edge-clipped splats (1 or 2 clip planes packed per splat, or exact per-pixel
     CSG ray intersection for splats wider than ~2 pixels as proposed in
     `plan.md`).
   - *Why it shines:* Gives razor-sharp dressed stone floors, interior rooms,
     docks, bridges and ruins at negligible VRAM cost (tens of bytes per
     primitive), with exact collision shared automatically by walker, cloth and
     water.
2. **True 3D volumetric digging, tunnels and undercuts.** The 2.5D `sand.wgsl`
   displacement map works well for shallow beach prints and ripples, but it
   cannot cut horizontally into a cliff face, hollow out a cave, dig under a
   boulder or work at other Atlas destinations.
   - *Best SDF approach:* Store structural 3D edits as a sparse GPU list of
     `Spot`-anchored CSG brush operations (capsules, ellipsoids, smooth-min
     mounds, smooth-max cuts; cf. Aaltonen's Claybook, GDC 2018). Cull active
     brushes per brick in `gather.wgsl` (or a dedicated brush-cull step) and apply
     them inside `refine.wgsl` (which binds only 2 of 8 storage buffers). Retire
     affected bricks from the leaves up in `choose.wgsl` using the same `epoch`
     mechanism (`node.spare0`) already proven for whole-boulder destruction, and
     trigger `charts.disturb`.
   - *Why keep 2.5D sand beside it:* Rebuilding level-25/26 bricks on every
     footstep would churn the build budget and lighting charts. Use 2.5D
     heightfields for fine superficial footprints/ripples on open beaches, and 3D
     SDF brick edits for deeper excavation, quarrying and caves.

### 3.2 Rocks and fracture

`stones.wgsl` already uses analytic SDFs (`stone_at`: superellipsoid plus two
bevelled skew planes). Three targeted SDF improvements stand out:

1. **Closing the loose-stone contact gap.** Today, stones at classes 17 to 28
   remain analytic for 3 levels before `refine.wgsl` swallows them. Because
   `stored.wgsl` reads only the parent B-spline field, walker feet, cloth knots,
   rubble and fluid grids miss small protruding stones. Baking active near stones
   into a local 3D solid SDF cache (and optionally running an analytic
   `stone_at` check within 1 voxel for millimetre-accurate cloth contact) fixes
   clipping without touching the terrain brick budget.
2. **Richer geological rock SDFs (joints, basalt columns, cleavage slabs).**
   Replacing or augmenting the two fixed skew planes in `stones.wgsl` with a
   small Voronoi/plane-intersection rock SDF (using the existing `OUTCROPS` and
   biome geological tags) can produce sharp fractured granite, layered shale and
   hexagonal basalt columns directly in `refine.wgsl` and `emit.wgsl`, with zero
   extra GPU buffers and minimal shader risk.
3. **True CSG boulder fracture vs convex shards.** Today, whole-boulder breakup
   in [breakage.wgsl](../src/shaders/breakage.wgsl) retires the parent boulder
   and spawns 12 approximate sheared 8-plane convex `Shard` blocks, colliding
   them via 4 bevelled corners against the ground and sphere-sphere impulses
   against each other.
   - *Where SDFs help:* Splitting a parent boulder's analytic SDF
     $\phi_{\text{rock}}$ by curved or noisy fracture planes $\psi_k(\mathbf{x})$
     produces exact complementary pieces $\phi_i = \max(\phi_{\text{rock}},
     \pm\psi_k)$ that interlock seamlessly before separation. For mutual contact
     between angular rock chunks, Macklin et al. (2020) local optimisation
     against per-piece SDFs eliminates sphere-overlap jitter and sharp-edge
     tunnelling.
   - *Pragmatic boundary:* Exact multi-piece dynamic splat re-emission (moving
     splat pages with per-body rigid transforms, `plan.md` rule 6) is a larger
     milestone. For small chips, the current 8-plane analytic `Shard` +
     `shard-splat.wgsl` ray-plane rasteriser is already crisp and fast; upgrade
     to full CSG-split moving pages only when interactive destruction becomes a
     primary feature.

### 3.3 Ocean water and coastal fluids

Water is where separating **representation** from **physical solver** matters
most. An ocean spans 10 km to the horizon ([ocean-visibility.md](ocean-visibility.md))
and mixes five distinct physical regimes, all of which `mote.gs` already models
separately:

1. **Open ocean and offshore swell (`swell.wgsl`, `water.wgsl`): NOT an SDF.**
   Spectral/Gerstner waves (Tessendorf, 2001; Horvath, 2015) represent wave
   elevation, orbital velocity, pressure head and filtered glint slope variance
   analytically across the whole planet in a few hundred bytes of uniforms. A
   volumetric SDF grid cannot span kilometres at centimetre detail.
2. **Curling breakers (`breaker.wgsl`): keep the sheared implicit surface.**
   `breaker.wgsl` already bends wave evaluation coordinates along `front.tilt`
   so a ray can cross an overhanging lip, an air pocket and the water below. That
   gives overturning geometry without a 3D fluid level set.
3. **3D local ocean volume (`ocean.wgsl`): HIGH-VALUE SDF solid-boundary win.**
   Currently `ocean.wgsl` skips air and tests for solid ground in the remaining
   cells of a 114,688-voxel grid. Using
   a **solid SDF** directly in the pressure projection to compute fractional open
   face areas $\alpha \in [0, 1]$ (Batty, Bertails & Bridson, 2007) turns
   stair-stepped 62.5 cm walls into smooth sub-cell solid boundaries, improving
   wave reflection, undertow and flow through arches while cutting redundant
   octree walks when the eye is still.
   - *Avoid pure Eulerian level-set water surfaces here:* Advecting a free
     water-air SDF on a 62.5 cm grid suffers rapid volume loss on thin crests and
     sheets unless coupled with Particle Level Set or FLIP/APIC + redistancing
     (Bridson, 2015), which adds heavy complexity for little gain over the
     existing hybrid.
4. **Breaking surf SPH (`liquid.wgsl`): HIGH-VALUE SDF solid-boundary win.**
   Today, `liquid.advance` collides 32,768 3D SPH parcels only against the 2D
   heightfield `columns[index].x` and a grid-step horizontal normal
   (`normalize(vec2f(old - cell))`). Water thrown at an overhang, arch, curved
   boulder or fractured rubble pile cannot deflect in 3D. Sampling a local 3D
   solid SDF texture gives continuous 3D surface normals and penetration depths
   in one hardware trilinear fetch, at zero extra storage buffers (essential
   because `liquid.advance` already uses 7 of 8 storage buffers).
5. **SPH liquid surface skinning (optional, lower priority).** `liquid.wgsl`
   currently renders flying parcels via additive screen-space thickness splats
   (`thickness` pass). Anisotropic metaball / narrow-band SDF surface extraction
   (Koschier et al., 2022) can make dense jets look smoother close up, but screen-
   space bilateral smoothing is cheaper and avoids adding a 3D fluid grid; treat
   volumetric liquid skinning as low priority.

### 3.4 Collision, cloth, kelp and tree trunks

- **Cloth (`drape.wgsl`)**: Sampling a unified local 3D solid SDF (backed by
  analytic `stone_at` / `rubble_gap` refinement within one voxel for exact
  millimetre hems, following Macklin et al., 2020) eliminates the 25-tap overhead
  `tops` chart `pebble()` workaround, fixes cloth draping on vertical rock faces
  and under overhangs, and decouples contact stability from lighting chart fades.
- **Tree trunk collision.** Walking and flight already use
  [tapered stem sweeps](../src/world/trunks.ts). Nearby boughs bend on
  contact. Reuse the same geometry for cloth and loose debris. Keep narrow
  stems analytic where they would vanish between grid samples.
- **Kelp rock-wall avoidance (`holdfast.wgsl`, `kelp.wgsl`)**: Pushing swaying
  kelp blade tips out along the local solid SDF gradient stops blades clipping
  into adjacent bay boulders (already flagged as a clean follow-up in
  [sdf-game-engines.md](sdf-game-engines.md)).

### 3.5 SDF-assisted local lighting and contact occlusion

`mote.gs` deliberately replaced 3D shadow volumes with nested sun and overhead
skyline charts in Step 6 ([log.md](log.md), [charts.ts](../src/gpu/charts.ts)),
achieving crisp planet-scale shadows and fast shading (~2.1 to 2.5 ms at 1440p).
Primary sun shadows and far skylight should stay chart-based.

However, overhead height charts store only one ground height plus one `roof`
value (`NO_ROOF` in [dome.wgsl](../src/shaders/dome.wgsl)), which loses accuracy
inside deep caves, multi-level arches, tight boulder crevices and future
architectural interiors. Once a local 3D solid SDF texture exists for physics,
**short-range SDF cone-traced ambient occlusion** (3 to 5 sphere-traced steps
along the hemisphere, following Wright, SIGGRAPH 2015 / Unreal DFAO and AMD
FidelityFX Brixelizer) can be added in [shade.wgsl](../src/shaders/shade.wgsl)
within ~12 to 20 m of the eye using the shared field, giving
leak-free crevice darkening, overhang shading and interior occlusion without
changing the chart pipeline.

---

## 4. Ranked candidate SDF applications

Candidates are ranked by overall value-to-risk ratio for `mote.gs` right now,
considering visual/gameplay impact, implementation risk, GPU/memory cost and
compatibility with the 8-storage-buffer and no-pop rules.

| Rank | Candidate application | Visual / gameplay impact | Implementation risk | Estimated GPU / memory cost | Storage-buffer impact | Role (Representation vs Solver) |
| --- | --- | --- | --- | --- | --- | --- |
| **1** | **Unified Local 3D Solid SDF Cache + Fluid/Contact Coupling** (`ocean.wgsl` cut-cell faces, `liquid.wgsl` 3D bounce, `drape.wgsl` loose-stone/overhang contact) | **High** (eliminates stair-step ocean walls, fixes 2D-only SPH boulder/arch splashes, removes `drape` chart hack, unlocks cave/overhang physics) | **Medium** (cache validity, sub-cell features and solver stability) | **Low:** 3.4 to 8.0 MiB VRAM (`rgba16float` normal+distance, or 2.0 MiB distance-only); measure both updates and queries | **0** new storage slots in readers (`texture_3d` + `sampler`); fits `liquid.advance` (7/8) | Representation cache feeding existing Eulerian, SPH & XPBD solvers |
| **2** | **Crisp Architectural Solids & Built Floors** (`plan.md` "After the proof #1": analytic CSG primitive lists + edge-clipped / exact splats) | **Very High** (unlocks flat floors, stairs, doorways, stone docks, ruins, crisp man-made shapes impossible cleanly in B-splines) | **Medium** (needs edge-clipped splats or hybrid exact pass, clean sliding/LOD and chart sync) | **Low-Medium:** < 1 MiB for primitive lists; small per-pixel clip cost on crisp pages | Must pack into `lists` or uniform/existing buffers (`emit.wgsl` is at 8/8) | Analytic CSG representation + clipped/exact splat emission |
| **3** | **Tree Trunk Capsule SDFs & Kelp Rock Avoidance** (cloth, rubble and splash collision with trunks, kelp blades vs rock SDF) | **Medium-High** (extends existing player contact to cloth and rubble, cleaner underwater kelp) | **Low** (analytic tapered capsules + existing local SDF query) | **Negligible:** < 64 KiB for nearby trunk segments | **0** if baked into local 3D SDF or read via uniform/existing buffer | Analytic capsule representation feeding cloth, rubble & kelp |
| **4** | **Planet-Wide Sparse 3D Volumetric Edits** (`Spot`-anchored CSG brush list in `refine.wgsl` + leaf-up brick retirement in `choose.wgsl`) | **Very High** (true 3D tunnels, caves, undercut cliffs and rock carving anywhere on the planet, not just one 32 m bay) | **Medium-High** (spline margins, multi-level ancestor consistency, `lists` pressure, rebuild latency without pops) | **Low VRAM** (kilobytes for brush list; reuses brick store); burst build cost during active digging | Fits `refine.wgsl` (2/8); brush cull shares `gather.wgsl` (4/8) | Sparse CSG edit representation; rebuilds stored B-spline field |
| **5** | **Short-Range SDF Contact AO / Cave & Crevice Occlusion** (3 to 5 sphere-traced steps in `shade.wgsl` reusing the Rank 1 3D SDF texture) | **Medium-High** (rich crevice shading under boulders, arches, dug holes and future interiors where 2.5D overhead charts fail) | **Low-Medium** (must blend smoothly with `dome.wgsl` skylight so nothing darkens twice or pops on scroll) | **0 MiB extra VRAM** (reuses Rank 1 texture) | **0** (`texture_3d` + `sampler`) | Local occlusion query over solid SDF representation |
| **6** | **Richer Procedural Rock SDFs (Joints, Cleavage, Basalt Columns)** in `stones.wgsl` and `refine.wgsl` | **Medium** (sharper geological character across biomes: basalt, layered limestone, fractured granite) | **Low** (contained in `stones.wgsl` / `refine.wgsl`; must hold colour-across-distance check <= 2/255) | **0 MiB extra VRAM**; slight build-time ALU increase only when bricks are made | **0** | Procedural implicit rock representation |
| **7** | **Exact CSG Boulder Fracture & Rigid-Body SDF Contact** (splitting rock SDFs by fracture planes + moving splat pages + Macklin local contact optimisation) | **Medium-High** (interlocking broken boulders, accurate angular rubble stacking) | **High** (requires moving splat pages with per-body transforms, shadow chart updates and non-convex rigid contact) | **Medium:** per-piece local SDFs or plane sets + moving page transforms | Needs careful binding layout in `breakage` / `splat` | Analytic/grid fragment SDFs + impulse/XPBD rigid solver |
| **8** | **Volumetric 3D Level-Set / Metaball Water Skinning** (reconstructing breaking SPH drops as a 3D SDF isosurface) | **Low-Medium** (smoother close-up splashes; screen-space thickness/bilateral filter gives most of this cheaper) | **High** (narrow-band grid build + ray-march/meshing + refraction/depth integration with `water.wgsl`) | **High:** 8 to 32 MiB | High binding pressure in water pipeline | Fluid surface reconstruction (not a fluid solver) |

---

## 5. What should stay as-is

Equally important is where SDFs are the **wrong** tool for `mote.gs`:

1. **Primary splat rendering and 64-bit nearest-wins visibility (`splat.wgsl`,
   `wide.wgsl`, `hull.wgsl`, `shade.wgsl`, `upscaler.ts`).** Do not replace
   splats with full-screen ray marching of the brick field.
   [check-exact.wgsl](../src/shaders/check-exact.wgsl) proved that direct ray
   marching is far too slow for real-time 1440p/4K frames and froze browsers on
   screen. Keep splats as the primary surface representation, reserving exact
   SDF ray intersection for targeted crisp-edge primitives (`shard-splat.wgsl`
   or oversized crisp-solid splats).
2. **Global planet-scale B-spline brick fields without global redistancing
   (`field.wgsl`, `refine.wgsl`, `choose.wgsl`).** The 16³ half-float B-spline
   pyramid scales seamlessly from 6,371 km orbit to 0.5 mm pebbles inside a
   single < 2 GB buffer. Running global Eikonal redistancing across all built
   bricks would burn the build budget for zero visual benefit (3 Newton steps in
   `emit.wgsl` already land splats cleanly on $\phi = 0$). Only local interaction
   volumes need metric Euclidean distances.
3. **Open-ocean and offshore wave trains (`swell.wgsl`, `water.wgsl`,
   `breaker.wgsl`).** Analytic directional wave spectra plus sheared breaking
   lips handle 10 km horizons, orbital coastlines, reflections and sub-pixel glint
   filtering analytically. Never replace the sea surface with a 3D SDF grid or
   pure Eulerian level set.
4. **2D shallow-water shoreline wash (`swash.wgsl`).** A `640 x 640` staggered
   finite-volume shallow-water solver conserves mass cleanly over thin 2 mm to
   50 cm beach films in 16 MiB. Keep it for open beach wash, and rely on `liquid.wgsl`
   plus the local 3D solid SDF where flow detaches into 3D or hits overhangs.
5. **2.5D high-resolution superficial sand tracks (`sand.ts`, `sand.wgsl`).**
   Footprints, shoe treads and fine shovel ripples at 1.25 cm spacing belong in
   a local 2.5D displacement layer where footsteps cost microseconds and never
   churn terrain bricks. Reserve 3D SDF brick edits for deeper structural cuts
   and caves.
6. **Primary sun shadow and far skyline charts (`charts.ts`, `sun.wgsl`,
   `dome.wgsl`).** Step 6 already tested and rejected global 3D distance volumes
   for primary sunlight in favour of nested orthographic charts. Keep charts for
   direct shadows and far sky; use local SDFs only as a short-range complement
   inside caves, under arches and in crevices.
7. **Grass blades and leafy tree canopies (`sow.wgsl`, `grass.wgsl`,
   `branches.wgsl`).** Thin, wind-animated blades and foliage sprays alias
   severely in volumetric SDF grids. Keep instanced/splatted foliage and limit
   SDFs to solid tree trunks and major boughs.

---

## 6. Concrete first experiment: Unified Local 3D Solid SDF Cache

### Why this experiment first

Among all ranked candidates, a **Unified Local 3D Solid SDF Cache** wired into
`ocean.wgsl` and `liquid.wgsl` (with an optional Phase 1b hook for `drape.wgsl`)
offers the strongest engineering return with the lowest architectural risk:

- It targets three contact limitations visible in the codebase today: (1)
  `liquid.advance` collides 32,768 SPH droplets only against a 2D height column
  and cannot bounce off overhangs, curved boulders or rubble; (2) `ocean.wgsl`
  uses binary 62.5 cm `SOLID` voxels (stair-stepped flow walls) and queries
  terrain for non-air cells; (3) `drape.contact` relies on a
  25-tap overhead-chart `pebble()` hack that breaks on steep faces and couples
  cloth physics to lighting chart fades.
- It sidesteps the 8-storage-buffer ceiling cleanly (`liquid.advance` is at 7/8
  storage buffers; a `texture_3d<f32>` + `sampler` uses **0** storage buffers).
- It leaves the core terrain store, `Frame`/`Page`/`Splat` layouts, `refine.wgsl`,
  `emit.wgsl`, `splat.wgsl` and `charts.ts` completely untouched.
- Once proven, the field could help with Rank 3 (cloth and kelp contact) and Rank 5 (short-range cave/crevice contact AO in
  `shade.wgsl`).

### Representation and memory layout

- **Volume texture:** `128 x 128 x 64` `r16float` (`texture_3d<f32>` with
  `STORAGE_BINDING` via a companion `r32float` or `rgba16float` storage ping-pong
  if WebGPU lacks `r16float` storage writes, or `r32float` 4.0 MiB directly; note
  WebGPU core supports `r32float` `storage_write` universally, or `rgba16float`
  packing `(distance, nx, ny, nz)` in 8.0 MiB so consumers read **both metric
  signed distance and unit outward normal in 1 hardware trilinear fetch** instead
  of 6 finite-difference taps!).
  - *Recommended format:* **`128 x 128 x 64` `rgba16float` = 8.0 MiB VRAM**
    (or `96 x 96 x 48` `rgba16float` = 3.4 MiB VRAM for an even tighter budget),
    storing `(nx, ny, nz, signed_distance_metres)` in anchor-tangent coordinates.
    That works with standard WebGPU `rgba16float` storage writes without extra
    extensions, and cuts every consumer query to **one trilinear fetch**.
- **Domain and anchoring:** World-anchored in whole-step `Spot` coordinates
  covering `32 m x 32 m x 16 m` at `0.25 m` voxel spacing (matching the 32 m
  home bay and overlapping `ocean.wgsl`'s 40 m x 40 m x 17.5 m volume at 2.5x
  finer resolution per axis). Outside the bay it scrolls in whole-voxel steps
  around the eye, just like `ocean.ts`.
- **Bake kernel (`solid-sdf.wgsl`):**
  1. Evaluates `stored.wgsl` (`leaf_at` + `coarse`) + `sand_at()` +
     `chipped_field()` + `rubble_gap()`.
  2. Evaluates nearby unswallowed loose stones from `owner.wgsl` / `stones.wgsl`
     (only for voxels within `[-2.5, +2.5]` m of the coarse surface, skipping
     deep air and deep rock early).
  3. Estimates distance near the surface from the local gradient (`d = cell * bed.w / max(len, 0.4)`),
     takes `min()` with analytic stone and rubble distances, and stores
     `(unit_normal, signed_distance_metres)`.
  4. **Incremental updates:** Only rebake scrolled slabs when the anchor moves,
     dirty bounding boxes when `sandMap.changed` / `F.breaks` / `F.destroyed`
     changes, old and new bounds of moving rubble even when counts stay fixed,
     or a small rolling slice (e.g. 4 Z-layers/frame) while new terrain
     bricks refine (`ground.stats.made` changing). Skip the bake when all inputs are unchanged.
     Exclude stale or uncovered samples from collision queries.

### Staging and accuracy

1. Start with static rock and terrain in a fixed patch. A 25 cm grid is coarse
   beside the 2 cm parcel spacing in `liquid.wgsl`. Test thin lips and narrow
   openings against analytic contacts before trusting interpolated distances.
   Use the column for water exchange, but check the bed clamp, immersion and
   deposit paths as well as the bounce. Otherwise a parcel below a ledge can
   still get lifted or collected by the column above it.
2. Add scrolling and moving or edited solids. Keep the current queries outside
   the patch and in invalid cells. Measure the rebuild cost while digging and
   breaking rock, including worst frames.
3. Only then change pressure projection. Estimate open area from multiple
   samples on each shared face. Give both neighbours the same weight and
   account for it in divergence, pressure and velocity updates. Check
   conservation, zero-area faces and isolated fluid cells independently.
   A single distance at the cell centre cannot determine three face areas.

### Integration points

| File | Change (gated by opt-in flag `?sdfCache=1` / `mote.sdfCache`) |
| --- | --- |
| `src/shaders/solid-sdf.wgsl` (new) | Compute shader baking `(normal.xyz, distance_m)` into the `rgba16float` 3D texture from `stored.wgsl`, `sand.wgsl`, `owner.wgsl`/`stones.wgsl` and `rubble.wgsl`. Storage bindings: `nodes`, `field` (2 of 8) + uniform `Frame`, `pieces`, `tracks` texture + `out` 3D storage texture. |
| `src/gpu/solid-sdf.ts` (new) | Owns the 3D texture, `Spot` scroll origin, dirty-region tracking (scroll delta, `sandMap.changed`, `cuts`/`rubble` count, `ground.stats.made`), and uniform block (`origin`, `cell`, `size`, `enabled`). |
| `src/gpu/frame.ts` | Creates `SolidSdf` only when enabled; runs `solidSdf.update(encoder, ...)` right after `scene.prepare` and before `sea.prepare` / `sheet.draw`. |
| `src/gpu/ocean.ts` & `src/shaders/ocean.wgsl` | Binds `solid_sdf` (`texture_3d<f32>`) + sampler (0 new storage buffers). In `transport`, replaces the per-voxel `leaf_at` + `coarse_value` + `rubble_gap` walk inside the cache bounds with 1 texture fetch, and stores fractional face apertures $\alpha_x, \alpha_y, \alpha_z \in [0, 1]$ (estimated from face samples) in `Cell` (or derives them in `divergence`/`relax`/`project`) to reduce stair-stepping at curved rock walls. |
| `src/gpu/liquid.ts` & `src/shaders/liquid.wgsl` | Binds `solid_sdf` (`texture_3d<f32>`) + sampler in `advance` (**0 new storage buffers**, staying at 7/8). Replaces the 2D `columns[index].x` wall bounce with true 3D SDF push-out and normal reflection (`d < radius -> p += (radius - d) * n`, damp normal velocity, preserve tangential slip) whenever inside the cache volume; falls back to `columns.x` outside. |
| `src/gpu/cloth.ts` & `src/shaders/drape.wgsl` (Phase 1b) | Optional follow-up inside the same flag: bind `solid_sdf` in `contact` to cover unswallowed loose stones and overhangs without the 25-tap `tops` chart `pebble()` loop (keeping exact `coarse()` + `stone_at` within 0.25 m of zero for millimetre-sharp hems). |
| `src/loading.ts` & `src/main.ts` | Add conditional pipeline count to `PROGRAMS` when `?sdfCache=1`, and expose `mote.sdfCache` toggle on `window.mote` plus README line. |

### Verification plan

1. **Independent analytic and conservation checks (automated in `npm run check`):**
   - *Solid SDF accuracy check:* Compare baked `(normal, distance)` against an
     independent CPU/exact-ray check (`march` + analytic `stone_at` + `rubble_gap`)
     at 256 sample points around bay boulders, an overhang and a freshly dug sand
     hollow. Assert sign agreement >= 99% away from `|d| < 0.05 m`, unit normal
     agreement, and zero penetration error on an analytic test sphere/ledge.
   - *Falsifiability control:* Deliberately flip the sign or zero out the stone
     term in a control run and confirm the check fails immediately.
   - *Ocean fractional-boundary check (extending [src/check/ocean.ts](../src/check/ocean.ts)):*
     Verify zero flux leaks into wholly solid cells, divergence residual ratio
     matches or improves on the current `< 0.8` threshold, and flow along a
     diagonal/curved boulder face exhibits strictly lower stair-step velocity
     oscillation than binary `SOLID` voxels.
   - *SPH 3D overhang/boulder bounce check (extending [src/check/liquid.ts](../src/check/liquid.ts)):*
     Launch a controlled parcel stream horizontally into a steep overhanging
     boulder face and assert parcels deflect along the 3D outward normal rather
     than teleporting onto the boulder top (`columns.x`). Also confirm existing
     `npm run check -- 'water|liquid|ocean|cloth|sand|page'` stays green with
     zero console warnings.
2. **Guarded GPU timing (`npm run bench` on an idle card only):**
   - Measure `solid-sdf` bake cost (settled vs walking vs digging/breaking),
     `ocean transport`/`relax` delta, and `liquid` pass delta at 1440p and 4K
     with `sdfCache=0` vs `sdfCache=1` in alternating blocks. Make no speed claim
     until measured on an idle card.
3. **Owner hand test (eyes decide):**
   - Open `/?sdfCache=1` at the beach, walk to the bay boulders, press **9** to
     dig a trench beside a boulder and break a rock cap (4 taps), then watch
     breaking waves hit the boulder faces, overhanging ledges and fallen rubble.
   - Dive with **1** + **C** beside a curved rock wall and pause with **N** to
     inspect currents and entrained bubbles around the rock.
   - *Failure looks like:* spray droplets climbing vertically onto boulder tops,
     water passing through fallen rubble or undercut ledges, jagged stepped
     current bands beside curved rocks, visible hitching while walking across a
     scroll step, or stale solid boundaries left behind after digging or breaking
     a boulder.

### Rollback plan

Because the experiment is strictly additive and gated behind `?sdfCache=1`
(default off during validation):
- **Immediate runtime rollback:** Leave `?sdfCache=1` off (or toggle
  `mote.sdfCache(false)`), which bypasses the bake pass and executes the exact
  existing `ocean.wgsl`, `liquid.wgsl` and `drape.wgsl` code paths.
- **Full source rollback:** Delete `src/shaders/solid-sdf.wgsl` and
  `src/gpu/solid-sdf.ts`, and revert the small guarded branches in `frame.ts`,
  `ocean.ts`/`ocean.wgsl`, `liquid.ts`/`liquid.wgsl`, `loading.ts` and `main.ts`.
  No buffer schemas, brick formats, saved seeds or existing tests change.

### Path to Experiments 2 and 3

Once the local 3D solid SDF cache is proven:
- **Experiment 2 (Crisp Solids & Built Floors):** Add one small analytic CSG
  stone platform with steps and a doorway arch at the bay (`plan.md` "After the
  proof #1"), emitting edge-clipped splats (or exact per-pixel intersection like
  `shard-splat.wgsl`) and writing the exact same CSG shapes into `solid-sdf.wgsl`
  so water, cloth, walker and shadows work on the stairs and doorway on day one.
- **Experiment 3 (Planet-Wide 3D Volumetric Edits):** Add a sparse GPU list of
  `Spot`-anchored CSG digging/carving brushes consumed in `refine.wgsl` with
  leaf-up family retirement in `choose.wgsl`, letting the player tunnel into any
  cliff or dig a shelter at any Atlas destination while keeping 2.5D `sand.wgsl`
  for fine footprints.

---

## 7. Primary sources

- **Alex Evans (2015)**, *Learning from Failure: A Survey of Promising,
  Unconventional and Mostly Abandoned Renderers for "Dreams PS4"*, SIGGRAPH
  Advances in Real-Time Rendering in Games.
  [PDF slides](https://advances.realtimerendering.com/s2015/mmalex_siggraph2015_hires_final.pdf) ·
  [Media Molecule summary](https://www.mediamolecule.com/blog/article/alex_at_siggraph_2015_learning_from_failure)
- **Sebastian Aaltonen (2018)**, *GPU-Based Clay Simulation and Ray-Tracing Tech
  in Claybook*, GDC 2018.
  [PDF slides](https://media.gdcvault.com/gdc2018/presentations/Aaltonen_Sebastian_GPU_Based_Clay.pdf)
- **Daniel Wright (2015)**, *Dynamic Occlusion with Signed Distance Fields*,
  SIGGRAPH Advances in Real-Time Rendering in Games (basis for Unreal Engine
  DFAO and Lumen software ray tracing).
  [PDF slides](https://advances.realtimerendering.com/s2015/DynamicOcclusionWithSignedDistanceFields.pdf) ·
  [Epic Mesh Distance Fields documentation](https://dev.epicgames.com/documentation/unreal-engine/mesh-distance-fields-in-unreal-engine)
- **AMD GPUOpen**, *FidelityFX Brixelizer* (sparse distance field cascades for
  real-time indirect lighting and queries).
  [Documentation](https://gpuopen.com/fidelityfx-brixelizer/)
- **Ken Museth (2021)**, *NanoVDB: A GPU-Friendly and Portable VDB Data
  Structure for Real-Time Rendering and Simulation*, SIGGRAPH 2021 Talks.
  [DOI 10.1145/3450623.3464653](https://doi.org/10.1145/3450623.3464653) ·
  [ASWF / OpenVDB](https://www.openvdb.org/)
- **Miles Macklin, Kenny Erleben, Matthias Müller, Nuttapong Chentanez, Stefan
  Jeschke & Zach Corse (2020)**, *Local Optimization for Robust Signed Distance
  Field Collision*, Proc. ACM Comput. Graph. Interact. Tech. (SCA 2020), 3(1).
  [DOI 10.1145/3384538](https://doi.org/10.1145/3384538) ·
  [Author PDF](https://mmacklin.com/sdfcontact.pdf)
- **Miles Macklin, Matthias Müller & Nuttapong Chentanez (2016)**, *XPBD:
  Position-Based Simulation of Compliant Constrained Dynamics*, MIG 2016.
  [Author PDF](https://mmacklin.com/xpbd.pdf)
- **Christopher Batty, Florence Bertails & Robert Bridson (2007)**, *A Fast
  Variational Framework for Accurate Solid-Fluid Coupling*, ACM Trans. Graph.
  (SIGGRAPH 2007), 26(3).
  [DOI 10.1145/1276377.1276502](https://doi.org/10.1145/1276377.1276502) ·
  [Author PDF (Waterloo)](https://cs.uwaterloo.ca/~c2batty/papers/Batty07.pdf)
- **Yongning Zhu & Robert Bridson (2005)**, *Animating Sand as a Fluid*, ACM
  Trans. Graph. (SIGGRAPH 2005), 24(3), 965-972, and **Robert Bridson (2015)**,
  *Fluid Simulation for Computer Graphics* (2nd ed., CRC Press).
  [Bridson fluid notes & book](https://www.cs.ubc.ca/~rbridson/fluidsimulation/)
- **Jerry Tessendorf (2001 / 2004)**, *Simulating Ocean Water*, SIGGRAPH Course
  Notes.
  [PDF (Clemson)](https://people.cs.clemson.edu/~jtessen/reports/papers_files/coursenotes2004.pdf)
- **Christopher J. Horvath (2015)**, *Empirical Directional Wave Spectra for
  Computer Graphics*, DigiPro 2015.
  [DOI 10.1145/2791261.2791267](https://doi.org/10.1145/2791261.2791267)
- **Dan Koschier, Jan Bender, Barbara Solenthaler & Matthias Teschner (2022)**,
  *A Survey on SPH Methods in Computer Graphics*, Computer Graphics Forum
  (Eurographics STAR), 41(2).
  [DOI 10.1111/cgf.14508](https://doi.org/10.1111/cgf.14508)
- **Adrien Peytavie, Eric Galin, Jérôme Grosjean & Stéphane Merillou (2009)**,
  *Arches: A Framework for Modeling Complex Terrains*, Computer Graphics Forum,
  28(2).
  [Author PDF](https://perso.liris.cnrs.fr/egalin/Articles/2009-arches.pdf)
- **Axel Paris et al. (2025)**, *Sphere Carving* (tight bounding volumes around
  implicit shapes using empty space).
  [Project page](https://aparis69.github.io/SphereCarving/index.html)
