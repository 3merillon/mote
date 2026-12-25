# mote: notes for agents working here

An experimental engine whose world is a distance field and whose only primitive is the splat.
**Plan of record: `docs/plan.md`** (seven steps, one session each). **What was measured and decided: `docs/log.md`**, newest
first. Read both before changing anything, and add to the log when a step ends.

## Rules

- **Its own project.** Nothing is imported from the author's other projects. A file adapted from one says so at its top, and
  a file derived from someone else's work keeps their licence notice beside it (`src/gpu/LICENSE-pmndrs-upscaler.txt`).
- **The owner commits** and pushes. Leave the tree ready: checks green, log written, and say what changed. A commit made
  for the owner carries no co-author line and no tool's name or branding: the message says what changed, nothing else.
- **Each step ends with a test the owner does by hand.** Their eyes decide, not a number. Say where to fly, what to press, and
  what failure looks like.
- **One path.** Cards without 64-bit atomics run the same passes. Only how a splat wins its pixel differs, `nearest64.wgsl` or
  `nearest32.wgsl`, and the picture is the same bit for bit. Browsers without the other features get a plain message.
- **Never time anything while the card is busy.** `npm run bench` looks first. Do not go round it.

## How it fits together

- `src/shaders/*.wgsl` is the engine. `common.wgsl` is put in front of every other file, and a first line
  `//! uses field light` adds more.
- `src/gpu/frame.ts` is the order of passes: charts and air (from the ground as it was drawn last), choose and build (the scene's
  own), cut, hull, splat, wide (splats too large for a loop, such as coarse ground close by), shade (which also closes gaps and lights
  each pixel), filter, upscale, feet, present. Cut first empties the picture store (`empty.wgsl`); over ground it is `show.wgsl`, which
  also raises the skyline that the next frame's choice goes by. Splat first leaves out the pages behind the hull (`behind.wgsl`).
- **Smoothing over time and the upscaler** (step 7, `src/gpu/upscaler.ts`, `upscale.wgsl`, `sharpen.wgsl`): each shown frame is
  drawn shifted by under a pixel (`F.shift`) and gathered into a history at the size shown, which `sharpen.wgsl` puts on the page.
  At the size drawn that is anti-aliasing; with fewer lines (`?height=`, key I) it upscales as well. Every pass that goes between a
  pixel and a direction asks `axis_of(F)`: one that counts from `0.5 * F.width` draws a frame at two places. Where a pixel was last
  frame comes from its depth and the eye's step alone, so anything that moves on its own will need motion of its own. Only frames
  with a target are shifted and kept; the checks' frames are drawn as they are. While upscaling, ground and splats are made for the
  pixels shown (`shownDetail`), and every frame asks for the same, shown or not, or the ground would change between them.
- **Near things first** (from the round of 2026-12-24 that made the frame faster). Trees draw wood first and leaves after it (`src/gpu/trees.ts`), into a picture of their
  own, so `renderer.smoothed` is whichever picture comes last: whoever keeps a binding to it must bind again when it changes. Their depth counts from far to near (cleared to 0, `greater`): the other way round it told far trees apart only in steps of 7 m and left the rest to chance. An indirect dispatch or one more pass has a price
  of its own, some hundredths of a millisecond of waiting: three ideas that saved work lost more than they saved. They are named in the log.
- **A chart's picture does not lie at the chart's own number.** A record says which layer it is in: ask `level_of` for the chart and
  `layer_of` for the picture (`chart.wgsl`), never `lies` itself. The rows that turn a place into the sun's charts are a small texture
  (`sun-row.wgsl`), put in wherever `sun` is used. The water reads them from a uniform buffer instead (`rowBuffer` in `charts.ts`),
  for with one texture more it has 17, and a shader may read 16.
- **Light** (step 6) is worked out for each pixel in every frame, from pictures of the ground that are drawn a few at a time:
  `src/gpu/charts.ts` and `chart.wgsl`. The sun's charts give shadows (`sun.wgsl`), the charts from straight above give the skyline, and so
  sky light and bounce (`dome.wgsl`). Charts are nested around the eye, each twice as wide as the one before; a brick goes into the
  smallest that holds it. The air (`air.wgsl`, `sky.wgsl`, `src/gpu/air.ts`) gives the sky, the sun's colour and the haze. The marbles
  and the checks of shape and colour use plain light (`lit` in `light.wgsl`, `Look.plain`): a sun nothing hides and no air.
- **Clouds** (`src/gpu/clouds.ts`, seeded worlds only). `cloud.wgsl` says where cloud is, and both that draw it ask there: `cloud-cast.wgsl`
  makes the shadows, `cloud-draw.wgsl` the picture. The shadows know no "far", so nothing in the shape may fade with distance from the
  eye except below a pixel: a fray that did left shadows with no cloud. The shadow map lies in the lower rows of the air's sunlight texture
  (`SUN_SHEET`, `cloud_free` in `sky.wgsl`), so whatever already reads the sun gets it with no texture of its own. From above the layer
  the clouds are laid over the finished picture (`cloud-over.wgsl`): put in by `shade`, the sea was drawn over them.
  From space (`from_space`, `whole_at`) the small noise repeats every few pixels: larger ones take over, turned by whole-number matrices, for any other turn breaks the
  phase the host counts. The cover must stay the same at every height; the check asks that from 40 to 1,200 km up.
  The layer rises with the land as a whole: `cloud-floor.wgsl` keeps a map of it, 240 km wide, read from the charts from above, and writes the heights over the eye into the settings on the card, so nothing comes back. Whoever needs the layer's height asks that map, never `F.clouds.yz` alone.
  Clear air has a distance too when the last picture is read again: that of the layer it is a gap in. Taken as far away, the last clouds smeared over the empty sky as the eye flew; past the globe's rim no last picture is read at all.
- **A closed layer** (`mote.clouds` above 1, up to 2) is overcast: `closed` in `clouds.ts` goes to the card, `cloud_shut(F)` in `common.wgsl` reads it, `under_shut(F)` is how far that counts at the eye. All light then comes from the sky and none from
  the sun, so whatever lights a thing must hand over by it: plants take `sky_upon` (the mean of the sky, for under cloud the horizon is its dimmest part), haze and open sky `light_under`, shadows of trees fade in `dark`. Leave one out and it stands blue, black or with a sun's shadow
  in grey light. From 40 to 400 km up the layer opens again, or the whole planet is white. The check "closed sky" holds all of it.
- **The far forest** (`src/gpu/far-trees.ts`, seeded worlds only). `stand.wgsl` alone says where trees stand, what kind they are and where grass
  ripens; whoever draws them asks there. Three things draw a wood: models to `mote.treeCrowns` (`plant.wgsl`), a picture of each
  tree on one splat out to `mote.farTrees` (`far-plant.wgsl`, `far-draw.wgsl`, pictures made once by `far-bake.wgsl`), and the colour of the
  ground (`wooded` in `hills.wgsl`). Both plantings must draw the same numbers for a tree, or it changes place at the hand-over. The
  ground's colour has come in whole before the last pictures go, and these go one by one: a shorter end is a line across the land. A far
  tree's depth is `F.deep * p.w`: the builtin's `w` is one over the distance already.
- **Flowers, ferns and bushes** (`src/gpu/flora.ts`, seeded worlds only). `src/world/flora.ts` alone says which kind may grow where: spans of
  yearly warmth, rain, shade, and wet feet or not. A new plant is a row there and a count in `flora.wgsl`; a new climate goes into `climate_at`
  (`flora-sow.wgsl`), never into a plant. They use the meadow's settings and are drawn in its pass after the blades, so its depth sorts them, and
  trees stay behind them as behind grass. A place passes one of its four on to the next ring (`heir`), so a bush far off is the bush one walks up to. A
  full list drops others in every frame, which flickers: the check fails at 95 % of its room. Leaves have their real size (`blade`) down to three
  pixels, and a flower smaller than a pixel is drawn at a pixel with less of its colour, so a field keeps its tint. Look at photographs first.
- **Bushes** (`sprig.wgsl`) are boughs from one root with side shoots, twigs and leaves, said once for the plant (`flora-draw.wgsl`) and for its shadow (`flora-cast.wgsl`), which goes into the trees' own shadow maps, so grass, ground and trees go dark by what they read already. With trees off (`?trees=0`) bushes
  throw none. A bush's own shade is worked out in it (`within_bush`), so its caster is pushed a little down the sun's rays, or it would be dark twice. Rings go out to `mote.bushReach`; what has thinned out by then is in the ground's colour (`scrub_at` in `stand.wgsl`, `hills.wgsl`).
- **Ground that stands for grass must be as bright as the grass on it** (`shade.wgsl` against `sow.wgsl` and `grass.wgsl`), at noon and against a low sun alike. It once took its light from the soil below: up to twice as bright, and far grass was dark dots on orange. The plant check holds it at noon.
- **The open sea** (`src/gpu/open-sea.ts`, `open*.wgsl`, `src/world/spectrum.ts`) takes over from the shore's eight waves where the water is 2.5 to 9 m deep (`open_share` in `open-draw.wgsl`, from maps of the depth read from the charts from above). The shore's waves carry the breakers, the wash and the waterline, so they stay; where one comes in the other goes out, by the roots of
  their shares. Four squares that repeat, each for its own span of wavelengths: a wave belongs to one square only, or it is counted twice. Each wave turns a whole number of times in 4,096 s, so its phase is exact in 32 bits. The squares travel with the eye by steps (`at`), never from a fixed point. What a pixel cannot show of the waves goes into the roughness, from the mean squares in
  the second half of the layers: take that away and the far sea shines like glass. How much is white is set by the wind (`whiteShare`), not by a fixed fold; measure it again after any change to `open-foam.wgsl`. Within 2 m of the water the open sea eases out (`settled` in `water.ts`), for the waterline and the view from below know only the shore's waves. Rivers have none.
- **The sea's mirror is rough** (`faces`, `mirrors` in `water.wgsl`): the waves too small to draw tilt it by what Cox and Munk measured, so it
  throws back sky from higher up and less of it. As flat glass it was three times as bright as the sky after sunset. `cloud_mirrored` gives the
  mean cloud near the horizon, where one tap of the map drew bright outlines. `NIGHT` (`air.wgsl`) is the light of a sky without sun: sky, haze, ground
  and water must all have it, or the sea shines at night against whichever has not.
- **Rays between clouds** (`rays` in `haze.wgsl`) are told against the mean of the shadow map, or the haze would only grow whiter. Air cannot lose more
  than all its light, so the bright side wins: towards a low sun the sky gains some 20 %, away from it nothing. `added.a` holds them for the open sky, which is worked out elsewhere (`rays_before`).
- **Leaf light** (`leaf_colour` in `leaves.wgsl`) is one function for the models (`timber.wgsl`) and the pictures of far trees (`far-draw.wgsl`): change one alone and a wood jumps at the hand-over. Light
  through a leaf has the leaf's own colour, squared: that is why a crown against the sun glows yellow-green and is not merely brighter.
- **Fog** (`src/gpu/mist.ts`, seeded worlds only). `mist-map.wgsl` says where it lies: the softly lowest ground or water within 900 m, plus a depth by how far the land rises around it, read from the charts from above, all of
  it in every frame, each answer coming in slowly. `mist-draw.wgsl` lays it over the finished picture at each pixel's own distance. Put into the haze's solid picture instead, its steps of hundreds of metres would show on the ground. It
  gives back another picture than it was handed, so whatever comes after must take what it returns. `fogAt` alone says at what hour there is any; with none, nothing runs.
- **Stars** (`src/gpu/stars.ts`, seeded worlds only) are drawn after the filter and before grass and trees, only where the ground's depth is empty. The sky's place follows from the sun's: `sunAmongStars`. `src/world/stars.bin` is
  made by `scripts/stars.ts` from Wikidata (CC0). Do not take the Bright Star Catalogue: its owner never gave leave to pass it on.
- **The real Earth** (`?world=earth`, `mapped` in `atlas.ts`, `MAPPED` in the shaders; plan in `docs/earth.md`). `src/world/earth.bin` is made by `scripts/earth.py` from NOAA's maps: heights at 0.1 degrees as sign and root, how far the
  land strays from them, and climate at half a degree. The card reads them through group 1, which nothing else uses: `src/gpu/earth.ts` sets it with each program that asks, so no pass lists it. In other worlds that file is never loaded and
  `earth-none.wgsl` stands in. Cells of 65 to 2 km are set to the map outright (`earth_ground`), finer ones take their hills from the noise, as strong as the map says (`steepness`). Coarse sea floors are held lower and shores higher (`shore_push`), or shallow seas
  show their floor from orbit. Climate has one source, `earth_climate`: ask `poleward`, `arid_at` or `snow_on`, never the latitude. World longitudes run west and are turned so that the home beach is a real one that looks south-west: go through `placeOf`. A site's own
  ground reaches 60 to 160 km there (`REGION`), not 255 to 830. What grows and lies where is `src/world/rules.ts` (trees, grass, soils) and `flora.ts`, asked with one `Climate` (`climate_of` in `biome.wgsl`): add a row there, never a condition in a shader. The warmth map is mended over high plains when `earth.bin` is made: it had Tibet ten degrees too cold.
- A plant's reach counts true distance, height as well: by distance along the ground alone, flowers below the eye shone from three kilometres up.
- `src/gpu/governor.ts` paces the making of ground and nothing else: what a frame has left within a beat of the screen, and at
  least `seenMs` (6 ms, `mote.making`) while ground on screen is too coarse. It never changes how fine the ground is: it once did,
  and the owner saw ground sharpen, blur while walking and sharpen again; at 4K it stayed three times too coarse after a walk.
- **A brick's field is 16-bit floats, two to a 32-bit word, on every card** (`array<u32>`; `half_at`, `three_at` and `four_at`
  in `field.wgsl` read them). Only `refine` writes them, in pairs, each rounded first by `nearest_half`: packed without it the
  ground came out different from the one f16 made. Never declare `array<f16>` or ask for `shader-f16`: cards without it (a GTX
  1080 Ti) run mote, and 4 bytes a weight halved the store, since the fields must fit in one 2 GB buffer.
- **The coarsest bricks must be rounded alike on every card** (`root_at` in `refine.wgsl`): the last bit of a weight there is worth up
  to 500 m. Never write it as a difference of radii in metres. A compiler may put a sum in another order, and the world is another.
- Only bricks with grandchildren keep their field; the others let it go and have it made again. Whoever asks the kept fields (`leaf_at`, `stored_to`) so gets ground a level coarser than what is drawn, except under the walker and, from 8 km up, where the waterline
  runs through (`at_the_coast` in `choose.wgsl`), for from there the sea takes its coast from them. Not lower down: at a beach most bricks touch the waterline, and keeping all their fields took 95 % of the store.
- The store is `ROOM_SHARE` (2) times `ROOM`, 3 GB, a setting (`?room=`, `mote.room`); `largestRoom` caps it at 4.2, where
  the splats fill 2 GB buffers and `init` a whole dispatch. When it is nearly full (under 3 % free), ground out of view
  gives way first (`keep` up to `KEEP_MOST`, 2, choose.wgsl) and ground in view only below `KEEP_SEEN`; `control.strain`,
  which makes all of it coarser, comes last, and only while ground in view waits for room that nothing on its way out will
  free. In view is served first (`SEEN_FIRST`). A brick asks for children only if they would be kept (`need > max(1,
  keep)`), or they are made and dropped in every frame. A `KEEP_MOST` of 6 left ground behind a turning eye far too
  coarse.
- `keep` carries the history of what came before: it rises while the store is short and falls only once more than 18 % of it is
  free. A check of late ground must hold at a high `keep` too, or it passes or fails by the checks run before it (forced to 1.8,
  "Turning right round" reads 1.93). `commit` opens a brick in the frame its family comes if `choose` would open it in the next and
  it is in sight: waiting that frame drew far bricks once at their whole coarseness after a turn.
- Where a turning head will look is `lookingSoon` (walker.ts), a quarter of a second ahead; ground there counts as in view.
  A check that turns the eye must ask the same, or it tests a game that does not exist.
- `src/world/walker.ts` is the only thing that keeps the eye out of the ground. Each frame it asks (`feet.wgsl`) for 25 heights under
  the eye, and at 39 points along the way the keys want to go for the distance to the nearest rock, the way out and how high the ground lies
  there. The answers are a few frames old. Motion is bent before it is made; being pushed out afterwards is the last resort. **The ground is
  not always below:** there are arches, and nothing here or in the skyline may assume it. Speed must not follow the ground or the nearest
  rock: near the ground the wheel alone sets it, and along slopes motion is turned, not slowed (`npm run check -- smooth`).
- **Level flight and walking have a walker of their own** (`src/world/level-walker.ts`, and `plainly` in camera.ts): the one they have had from the start. `walker.ts` hands over to it
  whenever the flight is not a free one, and passes it every answer. The rules below are the free flight's. They were tried for level flight too, and did not feel right there yet.
- **What bends a free flight never moves it by itself** (`src/world/approach.ts`): ground and ceilings change only how fast it rises or sinks, walls only how
  fast it goes along the ground, never sideways out of a slope. Pushed along the way out of the rock, C slid down every hillside and boulders threw the
  eye up. Space and C are `camera.lift`, straight up and down however the camera is turned, and no part of the wish that is bent. The points of the
  last few answers count together (`older`), for at speed a boulder has room between two points of one, near rock nobody goes faster than the first
  answer about the way allows (`blind`), and an eye that slides along a wall asks about its own way and the keys' way in turns. Nothing pushes an eye out of
  rock that went in: whoever changes this runs `npm run check -- "fast flight into"`.
- **Space and C act at once** (`LIFTS`, `PROMPT` in camera.ts: nine tenths of the speed within 0.07 s), and what C asks for counts from the ground: it falls as that falls (`falls` in
  approach.ts), goes by the height over what is really below (`suits`), and brakes late (`HARD`). Eased twice and measured from the sea it felt like mush, and behind a mountain it never came down.
- **Coming down is held back by the sinking alone** (`sinking` in approach.ts), never by the speed as a whole: so a dive bends into a glide, and 680 m/s
  at 40 m stays 680. Only steeply at the ground, more than 37 degrees and wholly from 64, it comes to rest where it was going. Ground that rises against
  a flight that keeps its height is no sinking: held back as gently, every mountain lifted a flight further, and it flew 3 km over their tops. Only who comes down is
  slowed by the ground that is really there (`low`); by the mean of the land it arrived among mountains at 2000 m/s. `src/check/dives.ts` has dives,
  mountainsides and arrivals from orbit, `landings.ts` boulders, cliffs and the key for down, without a card; `approach.ts` the same over real ground.
- **The camera** (`src/camera.ts`) flies in two ways. Level, as the page opens: `heading` and `pitch`, up is away from the ground, as on foot. Free
  (`flight`, key B): one turn about its own axes, kept as a quaternion (`turn.ts`), with no up and no end to it. The planet lies straight down from orbit,
  where a level gaze can only spin: that was why the way there and back was so awkward. A new `Camera` flies level, and setting `heading` or `pitch` or
  calling `look` always gives a level horizon, so checks and tools need not know of the other. From one way to the other the gaze never jumps (`lean`).
  In space a free flight's speed goes by the height (`freePace` in walker.ts) and slowing down must follow at once: eased over 0.4 s it fell past its place.
- `camera.held` holds places on the keyboard (`KeyW`), and `camera.keys` says what each stands for (`src/keys.ts`, the one table of all keys). Never
  compare an `event.code` with a letter anywhere else: ask `keys.of(code)` or `camera.does(name)`, or the key cannot be changed. What is printed on a key
  comes from `called(code)`: from the browser, or learned from the presses where it does not say (`learn`). Y and Z go by their letter (`swapped`),
  for people are told to press them.
- What the hands do is checked without a card, in a minute: `node scripts/hands.ts` (`src/check/hands.ts` flying, `dives.ts` and `landings.ts` coming
  down, `cockpit.ts` keys, store and settings).
- `src/shaders/field.wgsl` is what the ground is: shape, detail and colour. `stones.wgsl` is the rule for stones, `skin.wgsl` the
  colour of a splat with everything too small to show averaged in.
- `src/shaders/grounds.wgsl` gives special grounds their shape and coat (columns, bedrock blocks, broken stone, pebbles, clay plates,
  wind ridges, damp soil), only in the visitor's world; the classic world of the checks has none. Each kind is a constant set when
  the shaders are made (`WITH_COLUMNS` and so on, from `src/world/grounds.ts`), so one that is off costs nothing: `?grounds=0` or a list
  of names. `npm run bench -- kinds=clay sites=fen` prices one. Two things made them dear. A small array inside a function, walked
  through by a loop, lies in slow memory: write it out. And ground whose faces point all ways asks for finer cells at shallow
  angles, a few more bricks spill the making queue, and much more comes late: `relief_told` tells `choose` less of it.
- `src/world/soils.ts` is how each ground gives way under a foot or the shovel; `soil_at` names the material on the card. The one 32 m
  square of prints and cuts goes with the walker (`src/world/tread.ts`). Whatever applies it asks `F.tread_*`, never `BANK_*`: the
  bank's frame is right on the home beach only.
- Making a brick: `gather.wgsl` lists the stones that touch it, for all eight children of a brick at once. `refine.wgsl` makes its
  field from its parent's, two rows of weights a thread, and swallows the stones that have grown large. `emit.wgsl` makes the splats
  in three steps: `cells` finds where the surface passes, `splats` makes them, 64 at a time, and `page` adds the brick up.
- **A field is kept only while one of the brick's children is split, or a walker needs it** (`under_foot`): a third of those with
  children. The others let it go, and it is made again from its parent's when a child splits: one step, never a chain. It must come
  back the same to the bit, or a child made later does not fit its siblings. So the stones that went into it are written down when it
  is first made (`Stock` in `stones.wgsl`, `keep` and `recall` in `gather.wgsl`), and are never looked up again: looked up in ground
  most of whose fields had gone, they made one field in nine come out different, and the ground had holes.
  Any shape of the ground that keeps off swallowed stones (beds, ridges, clay, columns, sand) needs them written down at its levels (`keep`), or
  it runs over the boulders of remade fields only. The special grounds have a check for it.
- **In one frame a brick drops its family, lets its field go or gets it back, never two of these** (`choose.wgsl`). What it gives away
  goes to the next brick in the same frame: once two fields were made into one place, and a slab of other ground stood in the meadow.
- `src/shaders/forest.wgsl` and `choose.wgsl` are which bricks exist and which are drawn. All of it runs on the card; the
  processor only starts the passes. `src/world/ground.ts` owns the stores.
- `src/shaders/check-exact.wgsl` draws the ground by rays, for `npm run check` only. The owner had it taken off the screen: it
  is far too slow and froze the browser. Do not bring it back there.
- `src/gpu/layout.ts` reads record layouts out of the WGSL text. Never count a byte offset by hand.
- `src/scene/` and `src/world/` make things out of splats. `src/check/` proves the passes, `src/bench/` prices them.
- **The page** (`index.html`, `src/main.ts`, `src/loading.ts`, `src/panel.ts`). A loading screen covers the start in three steps: the card, the
  shaders (counted as they are made, `compiling` in `programs.ts`, out of `PROGRAMS`, 157 at a start of the classic world and 46 more in a seeded one: change it when a
  start makes more), and the first ground, done once no more than 0.2 % of the pages in view are late (`Stage.settled`) or after
  `LONGEST_START`. Only then is the panel shown and `dataset.ready` set, which the checks wait for. A browser or card that
  cannot run mote throws `NoGpu`, and the page shows the about card with its words instead of the canvas; that card also stands
  without scripts. The hints on the loading screen name actions of the table of keys (`data-keys`), and `Loading.name` writes what is printed
  on those keys. Behind it only what it hints at works already (`EARLY` in `panel.ts`), and no key moves the eye: `npm run check -- behind`.
- **What stands in the panel is in `src/sections.ts`**, as plain lists of switches, buttons, sliders, choices and readouts: a control more is
  a line there, with its key, if it has one, in the table of `src/keys.ts`. Switches for looking at the engine itself do not belong there: they are
  `mote.show({...})`. What a person sets is kept by `src/store.ts` in one versioned piece of text; every reader takes anything it finds there and
  never throws. Settings for quality are shares of the usual (`src/quality.ts`), so 1 is always what the engine is made for.
  The panel's title bar is its button: a click (or H) shuts it down to a circle holding only the mark,
  and the circle opens it again. Every part keeps the open width (`#panel > *`), so shutting only covers it; the mark sits
  20 px from the corner either way and never moves, which the page check holds to the pixel. The title bar links to the
  source on GitHub and the author on X (`#links`, inert while shut). The meters run only while the numbers are shown (`panel.measuring`), somebody
  listens to `timer.onFrame`, or `mote.watch(true)` asks for it: a tool that reads `timer.mean` has to. The frame rate is plain text in the bottom
  right corner, with its own switch (V).
- **Visitors fly.** `home()` sets the eye down by walking and takes off once the screen has settled and the ground has held
  the eye still for a second, or after `STAND` seconds (`landing` in `main.ts`), so the start view stays 1.7 m above the
  ground, as on the social card. Taken off at the first touch, it hung 9.5 m up once the coarse ground below grew fine; with
  the screen settled alone, 3 m: the ground underfoot is out of view and counts for nothing in `settled`.
- **The name is mote.gs**, everywhere a person reads it: page title, social cards, README, about card. The mark (orbit, tilted
  arc, core, upper-right dot) is drawn once as an SVG symbol in `index.html`; `assets/logo/` and `public/` hold its pictures.
  `public/og.jpg` is a real render of the start view. The site builds with `npm run build` into `dist/` (`vercel.json`).

## Conventions

- Small files, each with a header that says WHY it exists. British spelling, plain words, no em dashes.
- A splat's number is `chunk * 64 + index`; the start of the chunk table (`table`) says which page a chunk belongs to. Nearness (1 / depth) sits in the high word, the number in the low word, and the
  buffer is cleared to zero, so a missing splat is infinitely far away.
- The 64-bit atomics have no load and return nothing, so a splat can never react to another splat in the same pass. The 32-bit
  ones can (`nearest32.wgsl`), but only to settle who has the pixel. There a number in `seen` carries a mark: read it with `NUMBER`.
- No shader binds more than 8 storage buffers, the WebGPU default, and the device asks for no more, so a ninth fails on the
  owner's card first. Stores read together share one buffer in parts, found from `F.chunks` and `F.pages` (`elder_from`,
  `chunks_from`, `hull_from` in `common.wgsl`). A dispatch or draw is never sized from a store the same pass writes: WebGPU
  refuses a buffer that is both, so the build passes take their sizes from the head of `plans`, which none of them binds.
- In one pass nothing has an order. A node may only write what nobody else writes, and reads others as the last pass left
  them. Taking from a stack and giving back to it never share a pass. Nor do two threads write two parts of one vector: not every
  card keeps those apart (`touching` in `stones.wgsl` is an array for it).
- The eight children of a brick are made together and switch on together. Half a family cracks along the middle.
- A family opens only when its parent has finished sliding, and closes before its parent does. So where fine ground meets
  coarse ground both show the same surface.
- Everything is ranked by one number: how many times too large a brick's cells look, from here or from where the eye will be
  in a moment. Speed is part of that number: ground that streams past may be coarser. Do not add a second reason to load something.
- The first part of a page, of any length, must cover the whole page. Thinning and detail both rest on this.
- Rock layers have a colour (`beds_at`) and a shape (`ledge`), from the same numbers, so light beds stand out. They belong to the hill:
  stones lie on it and are of another rock, so neither may touch them, not even the stones the ground has swallowed.
- A stone must come out the same in every brick and at every level that meets it: its place, and whether it is there at all. So both
  are worked out from its grid cell's number and the ground in the store, never from the brick that asks. `gather.wgsl` runs for
  bricks that are made and for bricks that are split, and must judge alike in both.
- **No place is ever kept as metres from the world's middle.** There 32 bits are good to half a metre. A place is a whole number of
  steps of 1/256 m (`corner_of`) and a small rest: `Spot`. The eye is taken off while both are whole: `from_eye`. Rays, the walker's
  feet and `F.soon` are metres as seen from the eye. `metres()` is for directions and for noise of kilometres only.
- Heights above the sea come from `altitude()`, which squares whole numbers. From orbit a cell is 65 km wide: take the height from the
  ground (`place_at`, `above`), not from where the splat happens to lie.
- While the eye is still the picture must be too. Whatever adapts (the governor, `control.strain`) may make it finer once, and never
  goes back and forth. There is a check for it; the owner sees it at once.
- What is on screen is never hidden: `shade.wgsl` marks the bricks it shows (`sight`), and the skyline, which is an estimate, has no say
  over those. The sight clock starts at `SIGHT_START` (64), past the 40 ticks the skyline waits: started at 1 it hid nothing until
  the eye first moved.
- A brick and its parent may want opposite things: the skyline judges each alone. Anything that gives a brick back must ask its children
  first.
- Never work out the height of the ground from a formula. Small errors at every level add up to a metre. Ask the stored field.
- Whatever differs between a splat and its parent must slide: place, way it faces, bend, colour, roughness. What does not, pops.
- What is too small to show is averaged into the colour, not left out. `npm run check -- colour` holds that to 2 of 255.
- A check compares with an answer worked out another way, and must be able to fail. Break the code on purpose once to see it.
  Gap closing hides lost splats, so a check for those looks at the picture before closing too, and at the real size.
  The exact picture is drawn by code of its own (`check-exact.wgsl`), which has been wrong as often as the splats: look at the saved
  pictures before believing either. A dispatch of more than 65,535 groups is left out without a word: the exact picture makes
  its bricks in two parts (`PART`) since full detail put 85,000 on screen at 1440 lines, and its stones came out as cubes.
  The checks share one camera, and `stand()` turns from wherever the eye looks: a check sets `camera.heading` first, or it
  measures another view in the full run than alone (two light checks failed only in the full run). The sun's charts too keep the way they
  lie from one check to the next: a check that hangs on single texels lays them itself, several ways (`asChartsTurn` in `light.ts`).
- `npm run check -- special` holds the special grounds to the exact picture, `"every soft ground"` holds the prints. Nothing else does:
  all other ground checks stand on the classic world. Never edit `src/` while a check or a bench runs: the page loads again.
- `npm run bench` draws no trees, no water, no clouds and asks for no feet, a third of a visitor's frame at the start. Price a change to those in the
  live page. An optimisation that reads well can cost: time each alone, and beside one that cannot touch the pass in question.
  Read whole frames only some five seconds after arriving: before that the ground is still being made, and the difference once
  passed for 0.9 ms of water in no timed pass. There is none.
- The feet have two programs in `feet.wgsl`: `walk`, a group for each question, and `main`, one group for all, only while the shovel digs.
- A check that compares two pictures of the visitor's world sets `r.look.upscale = false` first: shifted frames differ by part of a pixel.
- `renderer.smoothed` is one shifted frame BEFORE it is gathered: it differs in every frame at rest. To ask whether the picture
  is still, read the upscaler's history.
- Clamp a cosine before taking a power of it. Rounding makes it a hair more than 1, and the card turns the rest into a white dot.
- Every constant that shapes the look has a lever on `window.mote`, in `src/main.ts`, and a line in the README.
- With the numbers hidden, as they are at the start, only the whole frame is timed, for the governor, and no meters run. Only the rays that look for the ground and the
  ground's own counts are read back, in one buffer. Keep it so. The counts (`counts` in `ground.ts`) are not for show: the governor and
  the charts go by them, and once stood still with the numbers hidden, so that shadows of new stones came late.
- The browser console stays silent. `npm run check` fails on any warning, and the page check fails on any console line at all
  (Vite's own debug lines aside).
- A chart's texels lie on a grid fixed to the world, counted from a point near the eye (`ANCHORED`), never from the world's middle. Which
  chart a brick goes into is judged from the charts' own middles, not from the eye. Either way round, light trembled while the eye moved.
- In one frame a chart may be drawn after another that reads it. Whatever reads a chart that is drawn later in the frame must read it as it
  stood before (`before` in `chart-top.wgsl`): the new place over the old picture was a texel off, and the sky light trembled.
- Light checks (`src/check/light.ts`) follow points on the ground while the eye or the sun moves, and compare shadows and sky with rays
  marched through the bricks. The march knows the parents' field and no loose stones: near the ground it misses their shadows. To judge
  the light alone the ground is frozen (no `prepare`): while it changes, stones slide in and throw new shadows, which is the pop meter's
  business. Look at a map of which points change before blaming either.
- A shadow test lifts the point off its own surface (`shut_in` in `sun.wgsl`): by `SUN_BIAS` texels in the charts that hold the ground
  there, by at least `OWN_CELLS` of its own cells, and further the more the light grazes. Too little: a stone shades its own lit rim, and
  ground that has become finer or coarser since a chart was drawn shades itself in patches. Too much: spots of light stand in shadows
  (four times as many with 2 texels as with 1.6), and in a coarse chart stones rise out of the thin end of a hill's shadow and shine.
  Whatever switches between charts must fade, or shadows jump as the eye moves.
- The lift goes straight towards the sun. Lifted the way the ground faces, the point also moves across the light, by nearly all of the
  lift where the light grazes: at dusk the thin end of a hill's shadow showed bright streaks. (Every place was once asked both ways. The
  second look took as long again and brought shadows no nearer to those of charts twice as fine.) The check's own rays to the sun
  (`march_there`) are lifted both ways: the march knows the ground to a cell or two only.
- **Most charts have nothing in the way of the sun for any of 64 neighbouring pixels.** So a group of pixels asks each chart once, for a
  box round all they show (`asked.wgsl`), and a pixel only those that said yes. That answer, `may_shade`, may say no only where `shut_in`
  would say 0 for every place in the box: change the two together, or whole squares of shade go missing.
- **The charts as they are, and as they were before the new ones came in, are each put together for themselves and then blended**
  (`sun_free_of`). Blended chart by chart, two neighbours each held half of a shadow and half the sun came through: zooming out to orbit,
  shadows flickered. How sure a chart is of what stands close to a place (`sure_of`) hangs on where it lies itself, never on where its
  neighbour lies now, or it changes its mind in the frame in which that one is drawn anew.
- A shadow is looked up smoothly (`cubic_shut` in `sun.wgsl`): two texels alone leave a kink at each texel's edge, and far shadows
  show the squares. Near the hole in a sun chart the next smaller one holds every brick at twice the detail, while bricks that split
  across the edge of the hole tear the surface the larger one has, and open ground shades itself. So there only what stands beyond
  `HELD_BY_NEXT` shuts the light out, and what stands close fades in from `LEFT_TO_NEXT`. At its rim a chart holds only the bricks that
  fit in it whole: a place there can miss its own ground while the bricks beside it stand over it, and shadows flashed in fast flight. So
  from `RIM_FROM` to `RIM_TO` what stands close is handed on to the next chart, and beyond that this one answers only for what stands in
  that one's hole (`not_its_own`). Keep one call to `shut_in`, so that the shading program stays small.
- On a chart a splat on a steep side is narrower than a texel and slips between texel centres: a pinhole, and a speck of sun inside a
  shadow. On the sun's charts of less than a kilometre it reaches a texel inward (`chart-splat.wgsl`), and craggy bricks are thinned
  less (`chart-cut.wgsl`). Charts of whole mountains do neither: it would cost time and widen their ridges. What is left on any of them,
  one texel far under all eight round it, is closed up to the lowest of the eight (`depth` in `chart-sun.wgsl`): up to 600 on one chart,
  and each a spot of light in a hill's shadow.
- Light thrown back by the ground (`glow_around` in `dome.wgsl`) is never more than the sun on the ground close by. The ground that hides
  the sky from a place lies close to it, and is in the same shadow. "Close by" is read at the place's own level, never one raised for a
  roof; ground seen from above that stands over the place is passed over (its sunny top faces away); where none is left, a sun test just
  out from the place stands in. Read from coarser charts, shaded walls under a ledge took the light of the sunny top and showed brown
  patches with straight edges. The far part too is read from the chart the place was in before it looked up for a roof: in the raised
  one the rock is a bump that casts no shade, and the ground under a boulder's bulge shone with the sunny snow beyond. What rises
  towards the sun shows its shaded back to the place it shades, so it throws back sky light and no sun (`gather_dome`), in the colour of
  the sky that place sees (`local_sky` in `shade.wgsl`). Without that, snow grew lighter towards the boulder that shaded it.
- A chart from above takes a roof from the next larger one only where it cannot have seen it itself (`SEEN` in `chart-top.wgsl`): over
  a texel where it has no ground, or outside the ball within which it surely drew every brick. The larger chart keeps a boulder's top
  across every texel the boulder touches. Taken as a roof over the snow beside the rock, each smaller chart took the larger one's squares
  on, the sky light took the snow for buried, and a boulder's shade had a band that ended in steps. For the same reason the lift in
  `skyline` is never below zero: where the larger chart holds a flying mote over lower ground, it turned every distant hill into a wall.
  Near the edge of that ball what a chart knows fades out (`known` in `look_in`), so that one that lags in fast flight hands over to the
  next, and does not show an empty skyline.
- The light under a rock follows the height of the roof, never the distance to the eye: the chart that traces the rock's edge and the one
  for the valley beyond are both chosen from `around.over` and blended over two levels (`horizon_of` in `dome.wgsl`). Chosen by distance, the
  light under a boulder jumped as the eye came closer. Only ground that faces up is asked for a roof: a steep wall has cut off that sky
  already, and took its own small bumps for one. From just outside its edge a high rock is a wall, from just inside a roof with sky
  below it: the far side opens up over `RIM_FADE` of the height, or a hard line crosses the snow.
- What decides about light is measured in metres, not in texels of the chart that happens to be read (`rise_m` in `look_in`): in texels
  a dark lip climbed up every boulder in steps as the eye drew back. Steep faces read no chart finer than level 6.5, some 35 cm out
  from the wall, or their own crags stand over them as black gashes.
- Whatever picks a chart for a place by its distance must be smooth in that distance: blend two levels, and measure in texels of the level
  in between (`FIRST_HALF * exp2(want + 1) / TOP_SIZE`), never of the whole level below. A jump of a whole level is a line that sweeps
  through the shade as the eye comes closer.
- A chart drawn anew comes in from the one before it over `FADE` frames. It is drawn into a free layer and nothing is copied: there are a
  few more layers than charts (`SUN_KEPT`, `TOP_KEPT`; with none free, the new one shows at once), and a record says which its pictures
  lie in (`lies`). The records of the ones before are at `ALL_CHARTS + i`, and each chart says how far it has come in (`shown`). The one
  going out must be read exactly as it was read while it was the new one, same taps and all: read more cheaply, every edge jumped the
  moment it gave way. A chart that is coming in is not drawn again until the eye has gone too far for it (`TOO_FAR`); if it must be while
  little of it shows, the one going out stays and the new one takes its place (`goesOn` in `charts.ts`). Dropped with most of its share
  still showing, it made shadows jump by up to nine tenths. By age alone a chart is drawn anew only once in `AGED` rounds: each new one
  is read twice while it comes in.
- **Every drawing cuts the edges of shadows into other texels.** So while the sun moves its charts are not drawn anew all the time, or
  shadows sway to and fro six times as far as they go. They are drawn for where the sun will stand a little later (`AHEAD`), the shadows
  on them are moved along with it (`drift`, and `caster` while it is dragged), and they serve until it is `PAST` that. A sun turned
  further than `SNAP` since a chart was drawn shows the new one at once, so shadows keep up with a dragged sun.
- Flying, a chart is laid ahead of the eye (`EARLY`, `SOON`), so it serves longer. The smallest one is done with when the next larger has
  come in (`RIPE`, or at `OUTGROWN` in any case), and goes out with the drawing that still shows (`KEPT_BEFORE`).
- All charts from above share one set of axes (`F.tops_right`, `tops_up`, `tops_towards`), so `dome.wgsl` turns a place into them once.
  They change when the eye has flown `ANCHORED` metres. A chart drawn before that leans a little against them, and its record says by how
  much (`lookedDown` in `charts.ts`, `on_top` in `dome.wgsl`).
- New ground is a reason to draw charts anew, like a moving eye: while the ground has made something in the last `ARRIVING` frames, the
  charts are not "still" (with the eye in one place they were drawn anew once in 200 frames, and a stone that came as the eye turned threw
  its shadow seconds later, all at once). One drawn by age alone comes in over `SLOW` frames, while more than `SPARE` layers are free;
  once the eye or the sun needs it, the rest comes in over `FADE` frames, cut short only once (cut short every frame, it never finished).
  Age alone is capped below the "draw many at once" mark, and waits for a free layer: after a long stand every chart was old at once,
  all were drawn in a few frames and showed at once. Measured by "Shadows hold while the eye turns".
- Every brick a chart takes needs a place in the list of batches (`chart-cut.wgsl`). One that finds none is left out of its chart, and
  which ones changes from frame to frame: shadows flash, and charts drawn twice with nothing moved disagree. The list holds a batch for
  every chunk of the store (`charts.ts`, `attach`), as the main draw's does; twelve charts in a frame asked for up to 0.45 a chunk.
  "Shadows keep up with the sun" asks that the truth agree with itself.
