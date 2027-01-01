# Inside mote.gs

[Working on terrain](terrain.md) maps the main systems to their files. This guide covers the constraints that keep them working together. Paths start at the repository root.

## From a field to a frame

1. Start in `src/gpu/frame.ts`. It prepares the lighting and atmosphere, then asks the scene
   to select and build terrain. Shader sources live in `src/shaders/`. Each starts with
   `common.wgsl` and can request other modules with a first line such as `//! uses field light`.
2. The cut pass selects visible pages. `empty.wgsl` clears the pixel store. For terrain,
   `show.wgsl` also updates the skyline that guides selection on the next frame.
   `behind.wgsl` rejects pages hidden by the hull. Large splats have a separate wide pass.
   `mend.wgsl` then closes cracks one pixel wide.
3. The snow mask, shading, gap closing and filtering resolve surface colour. The
   [lighting passes](#light-and-shadow) combine direct sunlight, sky visibility and reflected light.
   The atmosphere in `air.wgsl`, `sky.wgsl` and `src/gpu/air.ts` supplies the sky, sun and haze
   ([air for a planet in any state](air-plan.md)).
   The marble scene and shape checks use `Look.plain` to isolate geometry from terrain lighting.
4. `src/gpu/upscaler.ts`, `upscale.wgsl` and `sharpen.wgsl` accumulate and present the image.
   Foot probes run before presentation. Each displayed frame uses a subpixel shift (`F.shift`).
   Use `axis_of(F)` in every conversion between pixels and directions. Omitting the shift in a
   single pass draws the scene at two different positions.

At full resolution, accumulating samples reduces aliasing. At lower resolution the same history
reconstructs the display size. Depth and camera movement locate a sample in the previous frame.
A piece of ground that has broken loose has its own motion, found by two bits of the splat's
number (`bodies.wgsl`). Only frames with a target update
the history. Keep `shownDetail` consistent between displayed and diagnostic frames.

## Scheduling and memory

- The governor in `src/gpu/governor.ts` budgets terrain generation against frame time.
  It reserves at least `seenMs` for late ground in view. Keep the requested detail stable.
  Changing detail to chase frame rate made the picture blur in motion.
- Store the field as two half-precision values per `u32`. The accessors in `field.wgsl` unpack
  them. Refinement uses `nearest_half` before packing to keep both atomic paths identical.
  Requiring `shader-f16` would exclude older cards. Storing full floats would halve capacity.
- Match rounding at the coarsest levels. At the root, a change in the last bit can shift the
  terrain by hundreds of metres. Preserve the order of operations in `root_at`.
- `src/world/ground.ts` sizes the store. `ROOM_SHARE` defaults to two units of about 1.5 GB each.
  `largestRoom` limits the requested share by the storage buffer, binding and dispatch limits.
  `?room=` and `mote.room()` use these units.
- Under memory pressure, `choose.wgsl` first releases detail outside the view. Keep
  `SEEN_FIRST` priority and use `control.strain` only when pending releases cannot satisfy
  visible demand. Request children only if they will survive the keep threshold.
- `keep` has hysteresis. Test a fast turn both from a fresh start and with a nearly full store.
  A visible family that meets the split criterion should open as soon as `commit` receives it.
  Waiting another frame can expose the coarse parent during a turn.

## Motion and clearance

- `src/camera.ts` stores a heading and pitch for walking and level flight. Free flight uses a
  quaternion in `turn.ts` so the pilot can look straight down from orbit and roll through any angle.
  `lean` eases mode changes. Setting `heading`, `pitch` or calling `look` levels the horizon.
- `lookingSoon` in `src/world/looking.ts` predicts the view through a turn. Include it in checks
  that turn the camera so the renderer prepares the same ground as it does during play.
- `src/world/walker.ts` shares clearance checks across all three modes. `feet.wgsl` samples 25
  heights around the eye and 39 points along the predicted path. The GPU replies a few frames
  later. Use recent replies together (`older`) and limit travel into unsampled ground (`blind`).
  Near a wall, alternate probes along the requested and actual paths. When descending straight
  down beside a steep face, look for ledges below. A probe's nearest rock can sit beside its
  downward ray. In flight, sweep against that contact as well as the ray hit when moving
  towards the face. Preserve movement along the wall and away from it.
- `foot.ts` and `footing.ts` handle walking. Keep the final clearance sweep after crouch,
  gravity, steps and sliding. Test both sides of an overhang. [Working on terrain](terrain.md)
  lists the other systems that need to agree on the surface.
- In free flight, `src/world/approach.ts` limits vertical movement against ground and ceilings,
  and horizontal movement against walls. A contact normal can otherwise slide a stationary
  player downhill. Space and C move the eye along the camera's own up (`camera.heave`). The part of that which leads away
  from the ground or towards it is `camera.lift`, and only that part meets the brakes.
  `LIFTS` and `PROMPT` give 90% response within 0.07 seconds.
- `freePace` responds to altitude. On approach, `sinking` limits the downward component of a dive
  so a shallow approach can glide. Use the ground directly below to set the braking distance.
  With C held, allow extra clearance over boulders while travelling forward.

Use `node scripts/hands.ts` for the camera, input, landing and dive checks. Run
`npm run check -- "fast flight into"` after changes to free flight to compare camera
clearance with the actual terrain. Start each approach in verified open air. The red stone
span has more than one vertical crossing, so a fixed upward offset can place the eye inside it.

## Terrain generation

- `src/shaders/field.wgsl` defines the terrain. `stones.wgsl` describes loose rock and
  `skin.wgsl` averages surface detail too small to resolve. `forest.wgsl` and `choose.wgsl`
  manage the hierarchy of terrain bricks. `src/world/ground.ts` owns their GPU storage.
- `gather.wgsl` lists the stones that touch a family of eight children. `refine.wgsl` builds
  their fields from the parent and incorporates large stones into the field.
  In `emit.wgsl`, `cells` finds surface crossings, `splats` emits groups of 64 and `page`
  summarises the brick.
- A brick keeps its field while a child is split or the walker needs it (`under_foot`).
  Otherwise the field can be reconstructed in one step from its parent. The reconstruction
  must match bit for bit so new children join their siblings. Save the original stone list in
  `Stock` and use `keep` and `recall` in `gather.wgsl` to recover it.
- Releasing a family, dropping its field and reacquiring that field are mutually exclusive
  for each brick in a frame. Reusing the same slot twice can put distant terrain in the foreground.
- Keep `check-exact.wgsl` on the test path. It traces rays through the field independently
  so the renderer can be checked against a second solution.

## Coarse and fine ground

- A coarse splat stands for what the finer ones under it show together. What a cell is too large to show goes in as a
  spread and is never left out: beds, bands of lime, the slopes in it, peaks over the snow line, blocks and benches.
  `hides` in `field.wgsl` says how much that is, `eased` takes a step over it, and `light_lost` in `skin.wgsl` pays for
  the light that unseen tilt costs.
- Ask how far a cell cuts through a thing and not only how wide the cell is. On a level sea floor one bed reaches for
  kilometres, so by the width of a cell alone it was gone long before a pixel could no longer show it.
- The height of a place is that of its own brick's ground, and what comes in with waves that its cells are too wide for is
  added (`high_in` in `field.wgsl`). `land_height`, which knows the waves alone, is 50 to 400 m off, and on flat land that
  moves a coast by kilometres. Use it only where no brick's own ground can be asked.
- A place belongs to the land it lies in, however far off one is. Whether somebody has dug there is a matter of its own
  brick (`remade_of`), never of the whole world.
- `worth_of` in `forest.wgsl` lets a brick be finer or coarser than others at the same distance: by how much another
  picture it gave than its parent. `crest_off` in `choose.wgsl` judges hidden ground by how near the crest is that
  hides it.
- `check-collapse.wgsl` compares every brick with its parent and draws nothing for it. Run
  `npm run check -- "coarse splat|white from beyond|snowy range|Coasts and forests|wide as a country|no day lies"`
  after a change to anything that colours ground.

## Ground that changes

- [Changing ground](changing-ground.md) covers digging, building, craters and falling pieces. A change
  is a list of round shapes. The host keeps the list, the card finds what touches a brick in a hash table.
- New ground is made as a second family of children beside the one in the picture. `take` in
  `choose.wgsl` switches links, and the sun's view of the world is drawn from what is shown, in the same frame.
- Whoever walks the tree for ground that is to come goes by the marks in `Node.spare`, as `below` in
  `gather.wgsl` does. Below a brick marked `AWAITS` stands what the change takes away.
- Work a shape into a field with `worked_from` only. A brick with few shapes goes through `refine.wgsl`,
  one with many through `edit-crowd.wgsl`, and both must give the same numbers at a shared border.
- Whatever a change does to a brick it may do only within two cells of a shape's face. What goes into a brick
  besides its weights and its stones has to go into its prints too (`prints.wgsl`), or bricks are kept that
  no longer fit those beside them.
- Take one whole-number place from another before you turn it into metres. From the middle of the world a float is
  half a metre off, and a brick that was counted that way was never told that it had been dug.
- Never let one group of threads do all the work of a brick whose cost has no limit. The card
  waits for the slowest group of each step. Sharing such a brick out took an eighth of the time.
- An atomic load of workgroup memory is a locked exchange. Copy what many threads read into plain memory.

## Application and controls

- `src/main.ts` waits for the adapter, shaders and starting terrain. Shader progress comes
  from the requests and completions counted in `src/gpu/programs.ts`. `Stage.settled` allows up to
  0.2% late pages, with a timeout at `LONGEST_START`. Checks wait for `dataset.ready`.
  A `NoGpu` error opens the information card. The same card is available without JavaScript.
- Define panel controls in `src/sections.ts` and keyboard actions in `src/keys.ts`.
  `camera.held` stores physical codes. Use `keys.of(code)` or `camera.does(name)` to resolve
  bindings, and `called(code)` for labels. The layout can change after the first key press.
  Keep loading hints in sync with `EARLY` and run `npm run check -- behind` after changes.
- The panel collapses around its fixed mark. Keep the hidden links inert, retain the user's
  bindings and validate saved settings in `src/store.ts`. Quality factors are relative to
  the High preset. Debug visualisations belong on `mote.show()`.
- `src/world/outlooks.ts` holds the surveyed standing views. `src/stage-ground.ts` preserves
  camera mode across visits and holds the last frame during a long jump. Check both first
  load and changes of stop after editing the field.
- The public name is **mote.gs**. The mark is an SVG symbol in `index.html`. `assets/logo/`
  and `public/` contain the exports. Use a real render of the starting view for `public/og.jpg`.
  The static site builds into `dist/`.

## Flight benchmark

- `src/bench/route.ts` follows two surveyed views, digs its way through a third, then backs out along
  the World Tree's local east axis. A shot that digs lists its `cuts`: when, and which shapes. The last shot interpolates height and eastward distance on a logarithmic scale.
  Check the doorways, the lip of the trunk and the crown after changes to the field. With
  `?worldTree=0` the same pullback looks down over Trench bend.
- `src/bench/measure.ts` builds each view offscreen and waits for terrain detail, shadows and
  temporal history to settle. It holds the previous picture across a cut. The preparation budget
  is 3.5 seconds per scene. Only the moving shots count towards the report.
- The terrain is whole for all shots (`untouched`, `src/stage-ground.ts`): what the visitor has dug is
  put aside and comes back afterwards with its undo steps, and nothing is written to the browser's
  store meanwhile.
- All shots use native 1920 × 1080 with temporal smoothing. Keep the draw and output sizes
  equal, including during preparation. All shots use one timing source. The timer keeps each
  readback with the submitted frame so the figure above 1,000 km/s measures just that part of
  the pullback. Each display samples the route at its own refresh rate. Use `npm run bench`
  for offline pass timings.
- `src/bench/report.ts` formats the result from known device labels and measurements. Keep raw
  adapter and browser strings out of shared text. `src/bench/profile.ts` displays the exact
  text, resets optional details on every run and copies only when requested. Check the format
  with `node scripts/hands.ts "flight summary"`. A change to the route or timing method needs
  a new report version.

## Renderer conventions

- A splat ID is `chunk * 64 + index`. The chunk table identifies its page. In the pixel buffer,
  the high word holds inverse depth and the low word holds the ID. Zero denotes an empty pixel.
  A 64-bit atomic minimum or maximum returns no previous value. Keep the 32-bit path equivalent
  and mask its arbitration bit with `NUMBER` before using the ID.
- Use `src/gpu/layout.ts` for record sizes and offsets. Limit each shader to eight storage buffers.
  Pack related data into shared buffers and compute offsets from `F.chunks` and `F.pages`.
  Keep indirect dispatch arguments separate from writable bindings of the same pass.
- A dispatch has no global thread order. Give each output one writer. Avoid concurrent writes to
  different components of a vector. Allocate from a free list and release into it in separate passes.
- Build and switch all eight children together. Open a family after the parent has finished sliding.
  Close it before the parent begins to close. Blend position, normal, bend, colour and roughness.
  Every prefix of a page must cover its surface so thinning preserves coverage.
- A brick has room for 1,024 splats, one for each cell that the surface crosses. Past 512 it leaves out the
  cells that show next to nothing. [Splats in a brick](splats-in-a-brick.md) covers the limit, what is still open and how to count.
- Rank refinement by projected cell size in the current and predicted views. Incorporate speed
  into that rank. After a fast arrival, refinement should converge without oscillation.
- Compute bed colour and ledge shape from matching layers. Keep loose stones independent of the
  host bed, including stones already incorporated into a field. Base each stone on the grid cell
  and stored ground so its position and presence agree between bricks and detail levels.
- Use `Spot` for planetary positions. Subtract the eye in whole 1/256 m steps before converting
  the small remainder to floats. Use `metres()` for directions or kilometre-scale noise.
  Use `altitude()` and `place_at` for heights. Ask the stored field for actual footing.
- Trust a brick marked visible by `shade.wgsl` over the approximate skyline. Check visibility
  for the parent and its children before releasing either.
- Clamp a cosine before raising it to a power. Slightly out-of-range values can become white pixels.

## Checks and readbacks

- Keep the independent reference sensitive to failure. Inspect both images and compare at native
  resolution before gap closing. Split oversized dispatches to respect the device limit. The exact
  renderer uses `PART` because the view can contain over 65,535 bricks.
- Set `camera.heading` before `stand()` in checks that share a camera.
- With readouts hidden, time the whole frame for the governor. Keep foot probes and terrain counts
  together in the readback buffer. New terrain needs those counts for shadow updates.
  Use `mote.watch(true)` or `timer.onFrame` to measure individual passes.
- Keep the browser console quiet. The page check reports unexpected console messages.
  Document public controls in the README and include a reproducible manual test in the log.

## Light and shadow

- All of the sun's shadows come from one virtual shadow map, `sun-map.wgsl` ([why and how](shadow-plan.md)). `src/gpu/sun-map.ts` binds and orders its passes. Each frame, once the splats have won their pixels:
  `ask` marks the tiles that pixels need, `stale` those whose bricks have changed, `sort` and `give` make the list and find places in the store, `cut` and `splat` draw, `lay` stores. Then `under` keeps the tiles over which something hangs high, `splat_under` draws what that hides, `lay` stores it in a second slot, and `seal` writes the table.
- What a tile shows must hang on its level and on nothing else, or it would be right only from where it was drawn: `own_level` in `sun-map-bricks.wgsl` picks the bricks by their size alone.
- Texels stay where they are over the ground. `sun-stand.ts` carries the grid along when the sun moves. Each level has two sides (`levels[27 + level]`), and `sun-pace.ts` draws one while the other is looked up and
  goes over from one to the other: a level drawn anew at a stroke jumps at the edges of small shadows. Whoever reads `levels` must ask for `used`, or take what `share` says.
- `sun_free` in `sun.wgsl` follows the cone from a place to the sun through the levels. The weights of all levels add up to one at every distance; whoever changes one hat must change its neighbour. The highest and the lowest of each 8 x 8 texels (`sun_roofs`, laid by `sun-map-lay.wgsl`) spare most places the cone; both must hold for the 16 x 16 round the block, for the cone reaches three texels.
- Do not hide a fault there with noise or with a history. The same place gets the same answer in every frame, and that is why shadows neither flicker nor crawl.
- Keep room for every chunk in the batch list. A lost batch is a hole in a shadow that comes and goes. `mote.world('bits')` and the others in `src/world/broken.ts` are worlds to try shadows on.
- `sky-grid.wgsl` defines 21 scales of planet-aligned samples. `sky-density.wgsl` reads the stored terrain,
  falling back to available ancestors. `sky-cones.wgsl` projects openings into three groups of four channels.
  `sky-access.wgsl` blends levels and estimates the visible sky for the surface normal. Check ledges from
  above and below, both on arrival and after the finer terrain has loaded.
- `shade.wgsl` estimates the colour of reflected light from the receiving surface and a reference ground
  colour. Snow and wetness change this tint without moving shadow casters or changing collision.
- `src/check/light.ts` follows fixed surface points through a change of camera or sun. Its reference rays
  traverse the stored field and can miss loose stones. Freeze terrain refinement when isolating light changes.
  Use the pop meter separately to measure detail transitions.
