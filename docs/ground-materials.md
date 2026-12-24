# Sand, rock and persistent tracks in mote.gs

21 December 2026. Feasibility study of Tykra's *SDF procedural materials pt 2*.
The [interactive contact study](ground-contact.html) runs locally. The [live bay](http://localhost:5200/) now has loose sand, tracks and a shovel.

## Live beach

Use **9** to equip the shovel. The [contact controls](../src/world/spade.ts) use the centre pixel's
ground depth, material bit, tint and stored slope. The walker's centre ray gives the positions of successive
steps. Sand cover is checked on the card. Height and location further limit the editable part of the bay.
The [sand layer](../src/world/sand.ts) keeps 80 samples per metre. One cut lifts up to about 11 litres.
Pouring debits only the volume deposited. Opposite sweeps transfer excess slope between neighbouring
columns. Moisture is estimated from the tide line. Feet compact a share of the depression, move the rest
to a raised lip and leave a different profile for each foot. Incident waves smooth the last 96 prints
while they are submerged. The smoothing is local diffusion and can also soften a cut crossing a print.

A [shared texture](../src/gpu/sand.ts) holds displacement, slope and surface disturbance. The original
field stays in the terrain store. Each [displaced splat](../src/shaders/sand.wgsl) takes its height and
normal from the same world address in the main, wide and chart passes. The hull is omitted where the
old solid could hide an edit. The walker, cloth and shallow surf query the original field at a point
shifted back by the displacement. The sea crosses the resulting visible depth.

### Shore flow and water left by the tide

The [GPU solver](../src/shaders/swash.wgsl) covers a fixed 32 m square with 640 by 640 water
columns. It surveys the stored field, keeps finer bed measurements as bricks come and go,
and adds the current sand displacement. A cut lowers the bed under the existing water.
A mound lifts the water that is already there. Only offshore cells and the boundary strip
take their level from the incident waves. Edited cells receive no direct supply.

Each shared face carries the flow from one cell to the next. Gravity accelerates water
down a surface slope, drag slows it, and the higher bed limits the depth that can cross
a step. A face can take at most a quarter of its donor in a substep. Fluxes cancel in
pairs, even on the first step into a dry hole. Open boundaries, seepage and corrections
when a coarse bed is refined can change the total volume. The [clock](../src/gpu/swash.ts)
takes steps of at most 1/120 second, up to 50 ms per frame. **Q** pauses the water.

Foam travels with the flow and a wet trace fades behind it. The [sea pass](../src/shaders/water.wgsl)
uses the simulated surface and slope for nearby shallows. A dry cell can hide the underlying
ocean. The offshore swell, the waterline at the lens, swimming and cloth buoyancy still
use the larger sea. The grid pauses beyond 90 m from the bay anchor. This depth-averaged
model has one surface per column. Water that separates from it has a 3D position
and velocity. The bed still has only one height, so flow under an arch is outside this model.

The [volume probe](../src/world/pools.ts) runs only on request. It follows connected routes
through the surveyed neighbourhood of each stroke to find the lowest outlet and integrates
the simulated water below that height. This estimate does not set the height of the pool.

### Stone

The [stone field](../src/shaders/stones.wgsl) intersects the large rounded cores with two
bevelled planes. Pebbles keep their smoother shapes. Each stone's own axes and seed also
place bands, pale seams and joints in its [material](../src/shaders/skin.wgsl). These follow
the same stone when a finer brick absorbs it into the ground. In the bay a low blue bit
marks rigid stone through class 22. The main, wide, shadow and lighting passes skip loose
sand displacement on those splats. The survey tapers edits against steep rises. Small grit
can still travel with the sand. The survey can miss obstacles narrower than its spacing.

A fresh left press on a marked face records the contact and normal. Repeated hits within
7.5 cm extend the same tapered [surface fissures](../src/shaders/fracture.wgsl) up to four
blows. The four most recent crack patterns remain visible. The fourth tap removes a
polygonal cap using a [local displacement](../src/shaders/sand.wgsl). The depth, normal,
shadow and contact passes all use that cut. Eight separated cuts can remain until reload.

The [breakage pass](../src/shaders/breakage.wgsl) releases six pieces from the rim. Gravity,
rotation, contact impulses, friction and rebound act on the fragments. Each piece tests
its bevelled corners against the stored ground and wakes when its support moves. Pieces
use spheres for mutual contact. The [chip splats](../src/shaders/shard-splat.wgsl) clip
against eight planes for the visible faces. Contact shadows are approximate. Cuts are
local to the surface until the accumulated blows split the boulder.

### Whole boulders

The shovel asks the [placement rule](../src/shaders/owner.wgsl) for the same six stone
classes as the ground. It checks the nearest eight owner cells in each class against the
visible point and the slope of the stored field. Spare lanes in the foot probe carry the
owner cell, buried centre and axes. Repeated hits on different sides now damage the
same boulder. A size-based threshold of 5 to 16 hits is a gameplay approximation.

Each of four whole breaks records the owner cell and class. The [terrain selector](../src/shaders/choose.wgsl)
retires affected families back to the level just before that stone first appeared.
New families record how many breaks they already incorporate. The builder skips removed
owners even after travelling away and returning. Ground may briefly go coarse around a
break. The water grid surveys the exposed bed again.

The terrain closes from the leaves upwards. During that short interval loose pieces
take contact from the last stored ancestor without the parent stone. Local sun and sky
charts follow the terrain rebuild in the same frame. Fresh cuts and shovel strokes also
request new nearby charts immediately, without fading through a shadow from the old face.
Slumping and footprints use the usual gradual updates.

The original axes set the size of a heavy core, five pieces around it and six lighter
pieces from the crown. Their launch speeds vary with size. Mutual impulses use mass
proportional to the cube of the collision radius. The [rubble contact queries](../src/shaders/rubble.wgsl) use the same clipping
planes as the renderer for fabric, walking and the bed under shallow water. Small chips
still have no effect on these three. The fragments approximate the source volume. This
does not solve internal stresses or conserve the exact volume of the original field.

### Ocean volume

The eight wave trains extend through the ocean as a velocity and pressure field.
For each train let `a` be its amplitude, `k` the length of its wave vector projected
onto the local tangent plane, `d` the depth below mean sea level, and `φ` the phase
on that plane. For the undisturbed sea, `A = a exp(−k d)`. Horizontal speed along
the train is `A ω sin φ`, upward speed is `−A ω cos φ`, and the pressure head
above hydrostatic is `A sin φ`. The spectrum keeps its original frequencies.
The [swimmer](../src/world/current.ts) samples this field anywhere without a GPU
readback. The estimate ignores land and local rebound. At 3D current strength zero,
swimming uses the earlier bulk vertical decay.

The [local solve](../src/shaders/ocean.wgsl) follows the observer anywhere at sea.
It advances 64 × 64 × 28 cells at 62.5 cm spacing. Four layers above the mean
surface leave room for crests. Each cell checks the same folded wave surface as
the lens, and the stored field with sand edits, rock cuts and large loose fragments.
Air has zero gauge pressure. Solid faces pass no water. The field scrolls by whole
voxels, preserving overlapping water and seeding new cells from the incident wave.
Tide jumps, long clock gaps, rewinds and teleports reinitialise the local solution.

A backward trace carries velocity and a separate buoyant air concentration.
The incident velocity change, reflected waves, breakers, swimmer and cloth wakes
drive the next step. Each wet cell measures the imbalance across its six faces.
Eight Jacobi iterations estimate a pressure impulse and the gradient corrects face
velocities. The new top velocity influences the next wave step. The open part of
the beach takes horizontal momentum from the volume. Water still has to flow over
a rim to enter a dug hole. Kelp, suspended splats and fabric sample the local flow.
Underwater light accumulates air only along the visible portion of each ray.

With `?sdfCache=1`, [fractional boundaries](../src/shaders/ocean-cut.wgsl)
use a 65 × 65 × 29 lattice around the same pressure cells. Rebuild the corners
each time the volume advances or scrolls. The shore cache covers only moving
parcels, so the volume calls the [same distance function](../src/shaders/solid-distance.wgsl)
on its own grid. For a face cut by rock, intersect the zero contour with the
edges of two triangles and average both choices of diagonal. Both neighbours
see the same open fraction rounded to 1/255. A solid centre closes all its faces.
The pressure step sums area times speed on each face. Project the speed on the
open part using the pressure difference. Multiplying by area again in the
velocity texture would damp the wave twice. An isolated cell has no pressure
correction. Small openings relax more slowly. The faces are stationary during
each step, so moving rubble changes the boundary without a piston impulse.

This is a hybrid solver. The moving volume stores local disturbances, while the
rest of the planet uses the travelling solution. A wake left outside the grid
is forgotten. The free boundary follows the wave model with feedback, so the
pressure solve cannot detach a whole crest or guarantee exact conservation.
Fast narrow jets and cavities smaller than a cell need the separate bank solver.
The 3D step is capped at 36 ms, and the pressure solve leaves a residual.
The surface interaction control and swell gate the local solve.

### Breaking surf

The [free liquid solver](../src/shaders/liquid.wgsl) uses smoothed particle hydrodynamics
over the same 32 m square. Flow over a ledge, a wave hitting rock and a rapidly rising
front can release water. Each 8 ml parcel comes from a donor column. A full store leaves
the excess in place. Up to 32,768 parcels can move independently, including several at
different heights over the same patch of sand.

At each substep a spatial hash links neighbours in three dimensions. A 4.6 cm kernel
estimates density. Pressure, cohesion and viscosity act between neighbours. Gravity and
drag act on each parcel. A particle can rebound from a bank or penetrate the receiving
water before it mixes. The solver returns volume, an estimate of horizontal momentum and
entrained air to the landing cell. The interface approximates momentum transfer. Flight
uses steps of at most 1/180 second. The pressure response is compressible.

A render pass adds thickness and slope across overlapping splats. The sea shader lights
the combined film and preserves the underlying depth. Distant [mist](../src/shaders/spray.wgsl)
remains a visual effect over offshore breakers. Neither the distant ocean nor the entire
water column in the bay is discretised into particles. The pool probe counts settled
water only. The closed ledge check isolates transfers from waves, seepage and tides.

Foam follows the liquid transport and breaks into filtered threads at the edges.
Below the surface, nine samples of the visible path accumulate air near breaking waves
and sediment near the bed. These are optical approximations of a turbulent mixture.

### Original study

**Start with one pocket of sand among the rocks in the bay.** Look along the
ground in low light. A ripple should cast a shadow, a pebble should interrupt it,
and a wet band should move over both without moving the sand itself. Then drag
a ball and a block through the same pocket. This tests how shape, lighting and
contact work together before introducing loose bodies or a whole coastline.

## What the reference establishes

- **0:02 to 0:12.** The selected material is snow. A cube cuts a flat floor with
  steep walls. Its track remains when the sphere is selected.
- **0:14 to 0:24.** The sphere leaves a round channel through and beyond the
  earlier one. Crossing tracks are a better test than an isolated footprint.
- **0:30 to 0:54.** Close to the granite paving, blocks have worn rims, granular
  faces and shaded joints. The cube passes over them without the deep trench in snow.
- **0:59 to 1:07.** Dry clay resolves into plates with smaller fractures. The
  low view reveals side walls and occlusion inside the cracks.
- **Supplied stills.** Rippled sand, packed river pebbles and loose soil extend
  the examples. A still cannot establish whether individual pebbles roll.

The creator describes material-specific responses to force. The footage does
not establish the solver, how tracks are stored, the geometry representation
of individual grains, or whether displaced material is conserved.

## What to keep

[Refinement](../src/shaders/refine.wgsl) builds a signed field. Its zero surface
defines the ground. The value is an approximate distance, so for contact follow
[rock_at](../src/shaders/feet.wgsl) and scale by cell size and local gradient.
[Emission](../src/shaders/emit.wgsl) makes splats for that surface, including the
parent's appearance. We can change the shape and material where ground is made
while keeping the renderer. The exact ray view stays in the checks.

[Stones](../src/shaders/stones.wgsl) already use oriented implicit shapes.
They begin as separate shapes and join the ground after three finer levels.
[Stored ground queries](../src/shaders/stored.wgsl) sample the parent's field
and can miss the small loose stones. A tracked tool needs a stable local set of
stone shapes from the same placement rules. Otherwise it can dig through a
visible pebble or jump when the camera moves.

## First engine trial, static relief

1. **Locate the deposit.** [place_at](../src/shaders/field.wgsl) derives sand
   from aridity and relief. That misses sheltered pockets on a green coast.
   Try a bounded area fixed to a `Spot` at the bay. Use the stored supporting
   surface, slope and height relative to a fixed reference shoreline. Reject
   steep faces, undersides and bare outcrops. Keep the live wave height out of
   terrain generation. Let the same deposit weight guide shape, colour and stone cover.
2. **Sand.** Start with a 12 cm wavelength and 4 mm amplitude as art controls.
   At level 25 the 7.8125 mm cell gives about 15 samples per crest interval.
   Introduce the relief once at that level, replacing part of the existing
   detail within its displacement allowance. Bend the phase with longer
   world-fixed waves, vary amplitude and occasionally let a crest die out.
   Keep buried and loose stones free of ripples. Check the matching finer
   detail estimate in [ground_at](../src/shaders/gather.wgsl), or stones may
   sit on the old surface. Check the emission band, hull clearance and ray
   bounds before increasing displacement.
3. **Rock and gravel.** Give exposed bedrock sparse intersecting joints in
   the existing folded bedding frame. Distance to a joint controls the bevel,
   depth and darker mineral stain. Follow the separation around stones in
   `refine`. For loose stones tune the existing axis ratios, lean and exponent
   towards flattened rounded beach pebbles or blockier fresh fragments. Give
   each stone a stable mineral tint and veins in its own coordinates. Start
   with the current density. There are only 44 near and 36 far slots per list.
   Increasing coverage also needs matching changes to `stone_share`, the early
   rejection in `consider` and the distant average in `bare_of`.
4. **Fine detail.** Use [skin](../src/shaders/skin.wgsl) to carry unresolved
   grains into mean colour and roughness for both child and parent. Test low
   sunlight for sparkle that crawls. [Wetness](../src/shaders/swell.wgsl)
   already estimates recent wave reach. [Water](../src/shaders/water.wgsl)
   darkens exposed ground after lighting. A wet sheen needs the view, surface
   normal and roughness at lighting time. Apply the wet response once and keep
   this changing state out of the cached dry splats.

## Second engine trial, tracks

Use a local surface layer only on a single upward-facing bed. Leave caves,
arches and full rock cuts in the 3D field. A 2 m square at 512 × 512 gives
3.91 mm spacing. Two RG16F textures holding displacement and compaction take
2 MiB total, excluding the supporting surface, stone data, splats and charts.
This is a storage estimate. GPU cost is unmeasured.

- Find the tool's supported pose against rock first. Sweep its underside over
  the sand between poses. With height increasing upwards, set
  `new = max(hardFloor, min(old, toolBottom))` where contact occurs.
  Keep stone positions independent of the changing sand. In the study the
  tool is a prescribed cutter and can pass over fixed stones without lifting.
- Sum removed thickness times cell area. Let some loss represent compaction.
  Move the remaining volume into adjacent free cells and relax oversteep
  slopes in separate passes. Test dry slumping, sharper damp edges and wash
  filling the hollow as different responses. A sphere and box provide geometry.
  The material rules determine the response to load.
- Keep edits anchored independently of transient brick IDs. Rebuild affected
  bricks from the unedited support plus the edit once, including spline margins,
  ancestors needed for coarse views and dependent descendants. Switch complete
  families together. Refresh hull, splat pages and affected light charts. Check
  feet, cloth and shore sampling against the same surface. A streak painted
  over the old depth would leave the tool, shadows and water floating.
- Initially keep one patch for the session. Test flight away and back before
  expanding to sparse saved tiles. Keep all compute passes within eight storage
  buffers. Emission already binds eight, so consume edits during refinement.

## Decide by eye and by measurement

**Today.** Open the [study](ground-contact.html). Clear it, drag each tool
across the same stones, cross a previous cut, reverse the sun and clear it again.
The top example is round, the bottom one flat. A second identical pass should
hold depth. The study uses a CPU height field, fixed stones and analytical lower
surfaces. It omits bulk transport, hard contact forces, water and the splat renderer.

**In the bay.** Kneel with **C** while walking, hold **L** and
drag the sun low, then back away and return. Reject suspended gravel, repeating
ridges, light leaking across a cut, a floating hem, a groove disappearing
after a rebuild or pebbles changing colour. Include the existing sand views
at 0.5 m and 6 m plus a new bay view. Check gaps before closing, stone list
overflow, colour across levels, motion and the exact surface. Compare analytic
track sections independently, including a fast sweep and an unchanged hard rock.
Measure rebuild bursts and settled frames with the guarded `npm run bench`
on an idle card.

## Relevant work

[Peytavie et al., Arches](https://perso.liris.cnrs.fr/egalin/Articles/2009-arches.pdf)
combine material layers with implicit terrain and describe sediment sliding and
rock piles. [Claybook's GPU simulation](https://media.gdcvault.com/gdc2018/presentations/Aaltonen_Sebastian_GPU_Based_Clay.pdf)
is a precedent for local editable material.
[Pixar's Piper](https://renderman.pixar.com/stories/piper) describes building
a beach from several grain types and colours. It is a visual reference for the
palette. None of these sources establishes Pocket Factory's implementation.

## Grounds of the wider world

22 December 2026. Until here all ground had one recipe: waves of noise with round stones on it. The visitor's world now
has seven kinds of ground with a shape of their own. They are switched by name in [grounds.ts](../src/world/grounds.ts)
(`?grounds=0`, `?grounds=columns,clay`, `?grounds=-wind`), and a kind left out is not in the shader at all.
The surveyed classic world, which the older checks stand on, has none of them.

| Kind | Where | What it is |
| --- | --- | --- |
| `columns` | Lava coast | Basalt columns half a metre across, in steps, with open joints, worn rims and rust on some |
| `shingle` | Around the foot of the columns | Broken stones with flat faces and sharp edges |
| `blocks` | Bare high ground | Slabs of bedrock with three sets of cracks, some open, some healed |
| `pebbles` | Rivers and lakes | Round stones of many rocks, dark and shining where the water wets them |
| `clay` | The drying margin of a lake | Plates that shrank, parted and curled at the rim |
| `wind` | Dunes and packed snow | Ridges and ripples across the wind, steep on the lee side |
| `soil` | Meadows and wetlands | Moss, litter and damp patches in the colour alone |

### Shape

[grounds.wgsl](../src/shaders/grounds.wgsl) gives each kind as a height over the smooth ground, worked out from the place
alone. A level of bricks adds only what its parent could not hold: the height softened to its own cell less the height
softened to the parent's, and never more than half a cell. Over the levels that adds up to the whole, and the slide
between two levels stays a slide. A joint too narrow to show still darkens the ground by as much as it did.

Tiles (columns and plates) are the nearest of nine jittered points, and all kinds that are laid in tiles share one search.
Places are kept in whole steps along two axes of the site, so the pattern is exact however far from the middle it lies.

### What made it slow, and what did not

A small array inside a function that a loop walks through lies in slow memory on this card. Seven such arrays, of two to
nine entries, cost more than all the new ground. Written out without them, the same work took half the time. Sharing
code to need fewer registers, the first two guesses, changed nothing.

Ground whose faces point all ways is given finer cells at shallow angles (`slope_allows`). Columns, shards and ripples
all do that, so the lava asked for a tenth more bricks. A tenth more bricks is not a tenth more late ground: the queue
spills over sooner, and twice as much came late on a walk at 60 frames a second. `relief_told` tells less of their
unevenness: the lava now asks for 2 % more than the plain ground, the packed snow for 6 %, the dunes for none.

### How each ground gives way

[soils.ts](../src/world/soils.ts) is a table with one line for each material: how far a foot sinks, how much of what it presses
down comes up at the rim, how deep feet can pack it, how steep a cut stands, each dry and soaked, and how high above
the water it dries. The card names the material under the foot and under the shovel (`soil_at`). The amounts are
chosen by eye and by common sense, not measured in the field.

The square that holds prints and cuts is still one of 32 m. On the beach it lies still, in the frame of the tide pools. Away
from it, it goes with the walker ([tread.ts](../src/world/tread.ts)) by whole columns, so a print stays where it is on the ground
until it is more than 16 m behind. The beach keeps its own prints and gets them back. Tide pools, broken rocks
and running water in a cut stay on the beach: a hole dug by a lake stays dry.
