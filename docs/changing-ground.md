# Changing ground

How the world of mote is dug, built on, blown up and broken to pieces. This describes what is built; dates and trials are in [log.md](log.md). Figures are from an RTX 3080 in headless Chrome at 1920 x 1080,
high quality, unless a line says otherwise.

## In short

1. **A change is a shape**, 48 bytes: a ball, or two balls and all between them, of air or of ground, from 15 cm to 4,000 km in radius. The list of them is the whole store. Nothing else is kept of a change, on
   the card or on the disk.
2. **The changed ground is made hidden, beside the old one**, down to the detail that is on the screen. Then they change places in one frame, and in that same
   frame the shadows of what is new are drawn. Until then every frame is the old picture, so nobody sees coarse ground or a flash of shadow.
3. **What a piece loses, a piece is.** A piece that breaks out is a small world of its own, cut from the same terrain by the same shape as its hole. It moves by its place and turn alone.
4. **The number of shapes does not matter.** A brick looks up its own place and those that hold it, and asks for nothing else. What later shapes have swallowed is thrown out or passed over, and a brick that
   hundreds still touch is shared out among many threads.

## The way of one change

| Step | Where | What happens |
| --- | --- | --- |
| 1 | `spade.ts`, `show.ts`, `mote.edits.add` | Up to 64 shapes at a time, called a dab. A press of the mouse is one stroke of many dabs, and is taken back as one |
| 2 | `edits.ts` | The shapes get the next numbers, go to the card, and one change is under way. What comes meanwhile waits, and goes in together |
| 3 | `edit-file.wgsl` | Each shape is written into a hash table on the card: its number at the level where it begins, and marks above it, so that bricks are split there although no ground was near |
| 4 | `choose.wgsl` | Each brick just above the change gets a second family of children. Children that no shape touches and that are made from the very same ground are shared by both versions. The others are made by the usual rule for detail |
| 5 | `edit-find.wgsl` | Each brick that is made gets a list of what touches it, up to 48 shapes |
| 5b | `edit-sift.wgsl` | Once the stones of the brick are listed too, those that lost their ground are taken off: see [Stones](#stones-in-holes-and-heaps) |
| 6 | `edit-few.wgsl`, `edit-crowd.wgsl` | Once `refine.wgsl` has made the brick's field, the shapes are worked into it, up to 12 by the first, more by the second. That one shares each brick out among 125 groups of threads |
| 7 | `emit.wgsl`, `cuts.wgsl` | Fresh faces get the look of a cut: turf, soil, rock, and far down the mantle and the core |
| 8 | `frame.ts` | Once the card says that nothing is lacking that is in view, the change is let go in the next frame |
| 9 | `condemn` to `kin_anew` in `choose.wgsl` | One frame changes the links and lets the old bricks go |
| 10 | `sun-map-stale.wgsl` | In that frame the bricks that are others now mark the tiles of the sun's view that they lie on, and those that the picture needs are drawn anew before it is lit |

**A shape begins at the first level where its radius is 2.5 cells or more** and is worked in there and on the four levels after. Finer levels inherit it exactly, as they inherit a mountain, and add their own waves.
All levels but the last of the five take a little too little, half a cell, since what one level has made air no finer one makes rock again. The last has it to the point, and so hole and piece meet in the same face.
The lumps of a shape come in one by one, each as soon as a cell is fine enough for it, so that no level finds the face far from where the one before had left it.

**Bricks are made ahead of the face.** Children are only made where a parent has a surface or is close to one. Where a bite goes deeper with the next level, the face comes to lie in ground that had none.
So each list of shapes also says how far the face can still move, into the ground and out of it (`moves_of`, `stones.wgsl`), and `emit.wgsl` makes the children that much further.

**And no face goes further than that.** Such a sum can be wrong, and it was: whoever then stood in the hole saw the sky through its wall. So each level asks the field it is made from what it said of a place (`opens.wgsl`). A place that lies
deeper in the rock there than bricks were made for stays rock, whatever the shape says. What the levels may take one after the other comes to just what the first of them looked for. This costs one look at the parent's field for weights that
a shape brings air to, and nothing anywhere else.

**Nor does heaped ground.** A heap comes further out from level to level, and bricks look that much further for it. But they look by the field, and that is no even measure. Where somebody has dug beside a heap, hard beds stand out and soft ones
are gone, and from one cell to the next the field climbs by four. There it says two and a half cells of air where the heap is half a cell away. So the same file holds heaps as it holds holes, the other way round: a place that the parent has
further in the air than bricks were made for stays air.

**In a hurry.** While somebody waits for their own cut, ground is chosen and made in up to three rounds a frame, and each round goes one level further down (`Edits.rounds`, `atOnce`). With the eye at rest a frame may also take the whole of
a sixtieth of a second for it (`rushing`, `governor.ts`). What a change waits for is made before all other ground, but for every fourth round, in which it stands in line with the rest.

**How long it insists.** For the first 20 frames the new ground must be as fine as all else before it is shown. A bite takes no longer than that. Then the demand eases, to cells twice as wide 40 frames later and
never wider, and out of view it is half as much again. So a hole of 6 m under somebody's feet, which is a third of all the ground there is at that moment, shows after 60 frames and not after 270. The rest slides in as
it does for whoever walks up to it. Whoever flies fast and close to a wall looks past the change at other ground in every frame, and some brick or other of it is always just too coarse. So that ground is asked for
a tenth of a second ahead, what crossed the line in the last twentieth of a second is not waited for, and neither is a sixty-fourth of what the rest of the picture lacks, measured as areas (`line`, `behind`,
`choose.wgsl`). With the eye at rest none of that applies, and the change waits for all it needs.

**Later goes over earlier.** Air raises the field to its own depth and ground lowers it to its own height, in the order of the numbers. A shape that begins at a coarser level than an earlier one trims it
again further down, or an old wall inside a new crater would hang in the air.

## Many shapes

| | What it does | What it costs |
| --- | --- | --- |
| The table | 24 numbers to a cell, one cell for each brick of the level where a shape begins. It grows when half full | 224 bytes a cell, 2 MB for the marks at the start |
| Swallowed by one (`edit-tidy.wgsl`) | As soon as a shape is filed, its number is written beside all older ones that lie wholly in it, and they count no more as long as it is there. So they leave nothing behind, to the last bit of a field: 200 shapes under 24 later ones change the picture by 0.2 of 255 in the worst block. They are thrown out, with all there is in a cell that lies wholly inside one, once nobody can take the later one back. So a great crater empties the table where it falls | one look at the table for each change |
| Swallowed by several (`edit-thin.wgsl`) | In crowded cells each shape is asked at some 500 places in it whether later ones hold them all. If so, the last that is needed for it is written beside its number, and it is passed over as long as that one is there | 1 to 2 ms on the card for a stroke of 64 in a crowded place, spread over some frames |
| Shared out (`edit-crowd.wgsl`) | A brick with more than 48 shapes, or one that needs more than 12, has its 6,859 weights worked by 125 groups of threads. Each group asks each shape once whether it reaches its 4 x 4 x 4 weights at all, and works the rest from the newest back, until nothing older can matter | a buffer that is made when the first such brick comes |
| Forgetting (`edits.ts`) | From 1,024 shapes on, those that no cell needs are dropped from the list, and the table is filled anew | one read back from the card |

**A hundred clicks in one spot, or a thousand.** Shapes of 2 m, dug and heaped up by turns within 60 cm of each other, so that hardly any is swallowed. The last columns are for one more click there:

| Shapes there | Still matter in the fullest cell | One more shows after | Card, for all of it | Longest frame |
| ---: | ---: | --- | ---: | ---: |
| 65 | 53 | 209 ms, 25 frames | 67 ms | 9 ms |
| 130 | 94 | 237 ms, 29 frames | 86 ms | 9 ms |
| 520 | 274 | 334 ms, 40 frames | 168 ms | 12 ms |
| 1,040 | 422 | 394 ms, 45 frames | 185 ms | 15 ms |

Making the same ground anew from what is left of the list changes the picture by 0.03 of 255 on average, and by 0.3 in the worst block of 16 x 16 pixels. A hundred clicks as fast as the page takes them, then 32 steps back
(0.4 s) and 32 forward again, give the same picture to within 0.03 on average and 0.9 at worst.

**More clicks than ground can be made for**, by a program or a worn button. Presses less than 80 ms apart count as a button that was never let go of: one stroke, and it bites as fast as a held one. A click that comes slower, but before the last bite there can be seen, waits for it, and only the last of such clicks does. At other places each click bites at once, up to 24 that wait. In the page, 8 s each, from 6 m up:

| | Shapes, before | Shapes, now | Goes on after the last click, before and now |
| --- | ---: | ---: | --- |
| Held | 58 | 57 | 0.04 s |
| 12 clicks a second at one spot | 95 | 27 | 0.9 s, 0.1 s |
| 100 clicks a second at one spot | 541 | 59 | 1.0 s, 0.01 s |
| 1,000 a second while looking round | not run | 69 | 0.8 s |

No frame was longer than 33 ms in any of them, nor with digging and taking back by turns, 50 times a second, nor with a piece broken out 20 times a second. A stroke that never ends is there for good but for its last 1,024 shapes, so that its first part can be tidied like all else, and what was dug is written down every 10 s while somebody digs on.

**Thousands over a wide place.** 6,134 bites of 0.5 to 6 m, scattered over 160 m, cost 0.1 ms a frame as long as nothing changes. The frame went from 3.7 to 4.4 ms, as there is more to see. One crater of 220 m over all
of them showed after 127 frames (1.8 s), none of them longer than 10 ms, and once it could no longer be taken back the table went from 31,644 entries to 183.

Taking back works on all of this without a second copy: a number that is taken back revives whatever it had covered. 32 strokes, or 1,024 shapes, can be taken back. What came before
is there for good.

## As hard as the ground is

A shape says how much of its radius the hardest ground keeps from it: `Edit.hold`, 0 to 1. `firm.wgsl` says how hard a place is, from soft (0) to hard (1), and the face of the shape lies that much further in.

| The spade takes | hold | What is left |
| --- | ---: | --- |
| What gives way | 0.35 | Light beds stand out as ledges, rock without beds comes out in knobs, soil goes to the last crumb. A boulder goes if its middle lies well inside |
| Soft ground only | 0.75 | Hard rock and every boulder stay. So a boulder can be dug free |
| Everything | 0 | A ball with lumps |

- **It goes by the place and by the size of the layers, never by the hole.** What one bite could not take the next one of its size finds again, two holes that meet agree, and so do two bricks.
- **A hole shows two sizes of layer**, about as thick as a third to all of its radius, and those three and a half times thinner. Thinner ones would be a sawtooth, and of thicker ones it holds a single one.
- **It costs no holes.** A layer that is still too thin for the cells of a level counts as hard there, so no level takes what a finer one wants to keep. `still_moves` reckons with what may still turn out soft, and
  the check of the finer bricks goes through all sizes. The lumps of the shape are asked for through all of the wall that hard ground keeps, and not only near the ball itself.
- **Bites in one place still cover each other**, since what the one could not take the other cannot either (`keeps_more`, `edits.wgsl`).

## Stones in holes and heaps

A stone is a form of its own until it is some cells across, and part of the ground from then on. Many bricks meet it, each with its own list of shapes, and if two of them say different things of it the stone stands open where they touch.
So whatever is said of a stone comes from the stone and the table of shapes alone, never from what happens to be on a brick's list (`spares.wgsl`):

- **Which came first.** A stone lies on the ground as it is one level before its own. So it is younger than any shape that begins further up, whenever that was made, and older than one that begins at its level or further down.
- **An older stone** is cut by whatever takes everything. The other two settings go round it.
- **A younger one** is touched by none of them. It lies on the floor they left.
- **Is it there at all?** Its middle is looked up in the table, the same for every brick (`edit-sift.wgsl`). The four levels after a shape's first still move the floor, by cells of these stones' own size, so of those classes there are none on it: they hung over
  the floor in the end. Finer ones find it as it stays. A bite that takes boulders takes those whole whose middle lies in it, up to three quarters of its own radius.
- **What may be forgotten.** A later shape stands for an earlier one that lies in it only if no stone could tell (`outdoes`, `edits.wgsl`): ground that was heaped over a cut boulder does not make it whole again.

## What lies below

`strata.wgsl` gives cut rock its colour. For the first 90 m the rock of the place shows through, and by 2.5 km all of it goes by the formation. It asks the place alone.

- **Layers of nine sizes**, from 46 m to 1,000 km, each three and a half times the one before (`layers.wgsl`). The same ones decide what is hard, so a ledge has a colour of its own.
- **In the crust they are folded and broken by faults**, along which one side has slipped, with veins in some of them. Below 30 km rock flows, and they are stirred into each other.
- **The crust is 34 km thick under land on average and 9 km under the sea**, by the waves that make land and sea. Beds lie on gneiss, gneiss on the dark lower crust, and bodies of granite have risen into both.
- **Below that nothing is a perfect shell.** The borders at 410, 520 and 660 km heave by 100 km and more. Cold sheets of old sea floor sink down to 1,000 km and further, and hot rock wells up from the iron in columns that
  spread under the crust.

## What the World Tree has inside

`wood.wgsl` tells of any place in the tree how deep under the bark it lies, along which limb and how old the wood there is. Everything a cut shows comes from that one age:

- **The years** (`rings.wgsl`) run round every limb, out into the smallest branch, and round each other where two limbs have grown together. They are 168 m apart, with finer lines in them down to a hand, and good and bad spells of
  some kilometres. The middle is dark, the heartwood gold and russet, the sapwood pale. The face of the fallen branch shows the same ones as before. No size of line changes the mean colour, so the wood looks the same from far and near.
- **How hard it is** goes by the years as well, where rock goes by its beds: a held spade leaves faint steps along them. Wood holds less than rock, and bark comes off with what was under it.
- **The outside is as it was.** All of this is only asked where a cut has bared the wood.

**Halls that the tree has grown round** (`ruins.ts`, `ruins.wgsl`): 29 of them, from 220 m to 4.6 km across, in the trunk and in the limbs. Two rows of columns with arches from one to the next, some broken, on a floor of slabs. The years run round them, so a cut
that passes near one shows that something is there. In the world as it grew there is only wood in these places. The first bite that comes near one brings its hollow along, as a shape right before its own and of the same stroke. So
they cost nothing until then, no coarse level has to know of them, and taking the bite back closes the hall again. A bite that takes all of it away leaves nothing of it.
A spade that takes only what gives way (any setting but "Everything") is told of the halls it touches and takes nothing of their stones (`hall_left`): so they come out of the wood whole, and are not cut to cones and splinters. A bite more than two and a half times
as wide as a hall takes the stones too, or they would hang in the air where the land round them has gone. How the stones are kept from the hollow is the same
for each level but the last: a coarse one leaves a little more standing than there is.

## Things as complex as the World Tree

A plain is easily dug. The World Tree was not: limbs of its own lattice, halls in the trunk, flutes in the bark, more faces in a brick than anywhere else, and a material that is none of the ground's. Whatever is added later, a
town, a wreck or a cave, is safe to cut open if it keeps to the following. All of it was a hole once.

- **From one level to the next a wall moves by a cell at most.** A thing that is not there at a coarse level comes in over several levels (`chambers`, fossil.wgsl: a hall opens by half a cell at each). All at once, its wall went ten cells back, and where two
  levels met one saw through between them.
- **A coarse level says that something is coming, and keeps the core solid all the same.** What a cell does not show yet lies shallow in the field, so that the eighths are looked into further down. Everything else has its true depth, for the solid blocks behind
  the splats are what stands behind a crack.
- **There may be more faces in a brick than it has splats.** 1,024 of its 4,096 cells give one each. The brick then draws those it keeps as much wider as they lie further apart (`apart`, stones.wgsl). A single cell left out can be a hole in a cut wall: see
  [splats in a brick](splats-in-a-brick.md).
- **Brick and brick need not agree to the point.** Where levels can differ by more than two splats overlap, a brick closes its own rim (`rims`, emit.wgsl). A new structure has to be named there, as the tree is.
- **Nothing may be known only where it is seen.** A brick that a change reaches writes down what lies below it when the change goes in, also if nobody wants its children just then.
- **What is hard, what colour it has and how it is grained come from one figure**, a depth or an age that goes on through all of it and asks the place alone (`wood_at`, wood.wgsl). Then a cut from any side shows the same thing, and what stands out of a wall
  has a colour of its own.
- **What nobody can see yet is not in the ground.** A cave that is there from the start costs every brick round it at every level. A hall in the wood is a shape like a bite instead, and is put before the bite that comes near it (`ruins.ts`): it costs nothing until
  then, it is the same in every visit, and it goes with the stroke that opened it when that is taken back.

`npm run check -- "cut in the World Tree|of a hall"` makes three great cuts in the tree and looks at them with cells that are six and eleven times too large, which puts level borders everywhere: no ray may go through what is a wall close by. Then it opens halls of all sizes and looks
out of each, and digs round some to see that every stone stays where it was. A new structure should have both.

## Light and air in a world with great holes

From a radius of 50 km on a hole counts as great (`great.ts`), and the card is told of the sixteen largest.

- **Sun.** Shadows come from one view of the world as the sun sees it, which knows nothing of up and down ([shadow-plan.md](shadow-plan.md)). A shell, a skeleton or a rock in the void casts the shadow it should, on
  whatever lies behind it and however far off.
- **Sky.** In a great hole the open sky is looked for in all directions and not over the level ground alone (`sky-cones.wgsl`), and far from the eye it goes by how wide and how deep the hole is.
- **Glow.** Deep rock gives light itself, from 200 km down in its hot parts and in the iron everywhere (`deep.wgsl`).
- **Air** is a round ball whatever there is of the land. The less there is, the taller and thinner the layer over the sea grows, and thin gas fills the hollow down to the middle, in levels. One looks right through a
  world that is all gone, and pieces hang in the haze and throw shade into it. [How and why](air-plan.md). `mote.wreck('bits')` shows it.
- **The picture** is as bright in a hole as beside it. Nothing about it hangs on whether the eye is in what was dug: a hole can lie in full sun, and one that gets no light is dark. Only daylight that comes through what is missing of the world counts,
  for that is asked of the light itself (`Greats.sunAt`, `great.ts`).
- **A lamp** beside the eye shines where no sky does, up to some 100 m, once somebody switches it on (`lamplight`, `shade.wgsl`).

## Stones from the sky

A crater, a rain of sixty and the one of 1,000 km (panel, or `mote.play('rain')`) are stones that fly in (`shower.ts`). Each is a line in the style of the spade's ball of glass (`lines.wgsl`), with a ring where it will hit.

- **They hit the ground that is there.** It exists only on the card, so the card follows each stone's way (`strike.wgsl`, `strikes.ts`) and says where it ends and how high the land stands round that place: eight times at the crest of the rim to be, and eight times past its foot. A stone that comes down where another has changed the ground since is asked
  about again, and waits for the few frames that takes. One that meets nothing flies by.
- **Nothing in the air stops them.** High up a brick is as large as a valley, and the field of its parent, all a ray had to go by, knows of that valley only by half: it has ground hundreds of metres over it. Each brick knows itself whether a surface comes into it, and if not whether it is air or ground (`FILLED`,
  forest.wgsl), and rays go by that (march.wgsl). A piece in the air smaller than its crater gets the hole and no rim.
- **The rim lies on the land** (`impacts.ts`). A plane is laid through the heights, and the dome whose flank is the rim stands on that. It is the cap of a ball some five times as large as the crater, so a small slope that is not there makes a hill beside it: a stone that fell into the side of an old hole did
  that. So the dome sinks until none of it stands out past its foot, and until it is no thicker anywhere than on level land. On a cliff there is nothing left of it.
- **Colours end softly.** A shape lends the ground outside it its colour for 4.4 percent of its radius and a cell (`lent_to`, edits.wgsl), and every brick there knows of it. Only those that the shape itself touches did before, and the colour of a heap or a cut ended at their edges, in teeth.
  A later shape that is nearer takes back what those before it lent (`takes_back`): otherwise the colour would hang on whether they have been forgotten yet (edit-thin.wgsl).
- **Old holes stay open** (`old-holes.ts`). The dome filled a hole beside it up to the brim, with a round top. What a stone throws out is a thin layer, so a hole of about the crater's own size that the dome reaches into is dug once more right after it, by the same shape: at most twelve of them. The table forgets the
  first of two that are the same. Smaller ones are buried under the rim. One that has been filled since stays filled. And a stone that comes down in a much larger hole takes its floor for the land, and throws out rock from as deep as that (`BROKEN`, cuts.wgsl), not soil.
- **Speed and angle count.** A crater's radius goes with the pace to the power of 0.44 and with the third root of the sine of the angle. The rim is about 0.11 of the radius high for a stone from straight above. At 40 degrees it is 0.06 behind and 0.16 ahead. Under 25 degrees the hole gets longer than
  wide. From 1.5 km on it gets flatter, with a mountain in the middle.

## Pieces that break loose

- **Cutting.** The land loses all inside a rough ball. The piece is a store of its own with a tenth of the usual room (0.3 GB), made from the same terrain with one more shape that takes away all outside the ball,
  and with everything that was dug there before. Both are ready before anything is seen, and at the swap only the crack round the piece appears.
- **Moving.** It is drawn where it was cut out, as seen by an eye that has moved the other way. So it has every detail that ground has, it streams finer as one walks up to it, and moving it costs nothing but drawing.
- **Falling.** The card says how far rock is at 48 x 48 x 48 points round the piece and round the land below it. The rest is on the processor (`tumble.ts`): weight, middle, how hard it is to turn, and touching.
- **Light.** A piece is drawn into the sun's view of the world like the land, with the sun's axes turned as the piece lies. So shadows fall both ways, and on the piece itself.
- **Digging in it** goes to the piece's own list of shapes, and so does taking that back.

There can be three at once: two bits of a splat's number say whose it is.

## The hand

| Key or mouse | |
| --- | --- |
| N | takes the spade in hand, or puts it away |
| Left button or comma, held | digs where the cursor is, from the first click on. Held still it goes deeper, moved it draws a trench |
| Right button or full stop, held | heaps up ground |
| Middle button or backquote, held | turns the view |
| Middle button, clicked, or M | breaks out a piece, or pushes one that lies there |
| Wheel | the size of a bite, as a part of how far off it is: a spade's at one's feet, a continent's from orbit |
| 1, 2, 3 | takes what gives way, soft ground only, or everything. Slash goes from one to the next |
| Z, P | takes back, does again |

A ball of glass shows where a bite would be and how large. A line runs where the glass meets the ground, and the ground inside is painted, fainter where it is too hard to go (`bite.wgsl`). The hole itself has lumps and ledges, so its edge lies a little inside or outside that line. It is drawn only while somebody holds the spade.

Until a change is in the picture, its place glows orange, then red the longer it takes, and the glow fades within 0.4 seconds once the ground is there (`works.ts`, `glow.wgsl`). What a show does has no glow.

Every visit begins with whole ground, unless **Save this world** is switched on. Then what was dug is written into the browser's store for large things 0.7 seconds after the last change, and is there again at the next visit, with the
pieces where they lay. What a show did is not kept. The start waits for it 1.5 seconds at most. With the switch off nothing is written, read or waited for.

A saved world is never lost to a page that does not know of it (`edit-store.ts`). Each writing leaves a mark of its own, and a page writes only over the world that its own goes on from. If another tab has written since, or what is there cannot be
read, that world stays and the panel says so. Switched on over ground that somebody has already dug, it asks before it replaces a saved world. A crater that a show made does not count as dug.

The world lies in the store in parts of 640 shapes, and only parts that changed are written: one more hole in a world of a million takes 18 ms. The parts are also what lets a page save while it goes. Of 1 MB in one value nothing was left after a
reload at that moment, 12 times out of 12. In parts all of it was there each time, at 48 MB too.

## Limits

| Limit | Where it stands |
| --- | --- |
| Room in the store | A change needs room for both versions until the swap. 5 % of the store is kept free for that once the spade is in hand. A larger change first takes ground that is out of view, then makes all cells a few per cent larger, and the old ground stays in the picture until it has its room. After 600 frames a change is shown with what is there |
| Time | From the click to the picture 0.07 to 0.14 seconds on an RTX 3080, whether the bite is 2 m off or 9 km, and 0.03 to 0.22 in a fast flight along a cliff. More on a slower card. The picture runs on meanwhile |
| Smallest | 15 cm in radius. A smaller one would need finer levels than there are |
| Longest stroke | six times its radius. A longer one is given in pieces |
| Shapes in one brick | 4,096 that all still matter and overlap. More than a cell of the table gives it |
| Shapes in one cell of the table | 3,072 of about one size in a place as large as a few of them. From some 2,700 on the spade takes nothing more there that leaves hard ground standing, and the panel says so. Heaping up and digging everything away go on, and make room again (`full.ts`) |
| Furthest out | 8,000 km from the middle of the world along any axis (`WORLD_ENDS`, edits.wgsl). A heap is as large as somebody wants it wherever it is put, and what would stand out is cut off there, flat and closed. Whoever goes on heaping up fills a cube |
| Boulders dug free | stay where they are, in the air if need be. They do not fall yet |
| Water | There is none in mote |
| Trees | The table can be asked by whoever plants them whether a foot has lost its ground, and a felled tree can fall as a piece does |

## What it costs

**At rest, nothing.** The whole frame on the card, milliseconds, the same places without and with all that digging needs, on 30 December:

| | 1920 x 1080, without | with | 3840 x 2160, without | with |
| --- | ---: | ---: | ---: | ---: |
| Standing in the valley | 3.30 | 3.30 | 14.2 | 14.0 |
| 60 m up | 3.40 | 3.19 | 14.3 | 14.4 |
| 5 km up | 3.31 | 3.11 | 12.4 | 12.3 |

Two runs of the same differ by 0.2. The spade in hand and a hole cost nothing that can be measured either. A piece that lies about costs 0.5 ms at 1080 lines and 1 ms at 2160, and all three of them 0.9 and 1.9.

A change is made at the same pace as the ground of a flight, by the governor's leave, so frames do not get longer than those of any flight:

| Change | Shows after | Every frame before it, against the first | The first with it, against the last |
| --- | ---: | --- | --- |
| A spade, 1 m, from 7 m off | 13 frames | 0.5 at most | 19 blocks by more than 3, the most 11 |
| A spade, 1.5 m, the sun low | 24 | 0.5 | 2, the most 5 |
| A heap of 3 m, the sun low | 20 | 0.6 | 17, the most 8 |
| A crater of 60 m from 60 m up | 26 | 0.6 | 105, the most 10 |
| A crater of 2 km from 5 km up | 24 | 0.4 | 22, the most 5 |
| A hole of 3 m that takes up half of the picture | 52 | 0.5 | 1,384, the most 21 |
| A hole of 6 m under one's feet | 65 | 0.6 | 297, the most 27 |

Figures of 255, in blocks of 16 x 16 pixels of 8,040. Two frames of a world at rest differ by 0.3 to 0.6. What is left after the swap is the smoothing over time, which has no past for ground that was not there: it is gone after 16 frames, and after 32 where the last level of detail still had to come.

## What holds it together

- **Every brick that a shape can reach is told of it.** `edit-file.wgsl` counts them from the brick that the shape lies in, in whole numbers. Counted in metres from the middle of the world, a float is half a metre off, and a brick that a small bite
  just reached never heard of it. It stayed solid in the middle of the hole, and whoever looked in from inside saw the sky through it. No shader may turn a place into metres before it has taken a near one from it.
- **No shape reaches further than that.** It changes weights up to two cells outside its face (`TAKES_TO`, `edits.wgsl`), which is all that its face wants, and none beyond. Each weight used to be brought up to what the hole said, as deep into the rock as the brick went.
  In a meadow nobody saw it. But the ribs of the World Tree are steep, three to ten cells deeper from one cell to the next, and there a hole of 14 m moved the bark by a metre, 19 m from its edge.
- **A brick that stays fits the one beside it.** How far off a change lies does not say what it changes: which way the ground faces at a brick's corner goes into how the rock breaks all over that brick, and the hole may lie at the corner. So each brick keeps a number for each of
  its eighths, worked out of everything that its child there is made from, weights and stones (`prints.wgsl`). A child is shared only if that number is the same, to the bit, with the change and without it. Whatever a later rule brings into the weights is in the number too, and nobody has to think of it.
  That costs 32 bytes a brick, and some two bricks more in a hundred that are made.
- **A boulder reaches no further than its brick's list.** It changes weights up to four cells off (`STONE_TO`, `refine.wgsl`): so far all bricks know of it. Beyond that one brick had it and the next one had not, and their rock broke otherwise.
- **No face runs out of its bricks.** What one level opens lies where the one above it has looked for a surface: `opens.wgsl`. What it heaps up does too. And by the World Tree, where each level works out anew where the wood is, no level brings rock back where the one above it
  had dug it away.
- **No place forgets what was done to it.** One that is dug in for very long fills its cell of the table. Forgetting the oldest shapes then left the hole in one brick and the rock in the next, and one looked out of the world through the cut between them. So there is room for
  twice as many, and where that is nearly used up the spade refuses before anything would have to be forgotten (`full.ts`).
- **What others are made from stays.** A brick inherits the field of the one above it. That one keeps its field as long as anything stands two levels below it, and those that still wait for the swap count too, as do the ones that take over a neighbour nothing has changed in. Let go too early (`choose.wgsl`), whatever is split there later is made from nothing, and pieces of other ground and of sky stand in the wall of a pit.
- **No crack between two bricks.** On its way from one level to the next a brick's splats slide from the coarser surface to their own. Where two bricks lie at different points of that way, their discs may miss each other by a tenth of their width along the
  border: a line one pixel wide and some pixels long, through which one looks on to whatever lies behind. Its neighbours cannot tell it from a slit between two rocks, and of those there are far more. So a pixel between two nearer ones asks the field whether its
  ray goes into the ground there, and gets the splat beside it if so (`mend.wgsl`). That runs in every world, also where nobody has dug: a limb of the World Tree some fifty kilometres off is a few cells thick, and through a crack in it one sees the sky. It costs about 0.1 ms at 1080 lines.
- **And it is there before anything is made from it.** In the air of a hole, where one more bite begins, a brick shows nothing and yet has a field of its own (`LONE`, `forest.wgsl`), for its parent's knows nothing of that bite. It asks for it when somebody
  comes near, and so does its parent, in the same pass over all bricks. Where the parent's thread came first, both fields were made at once, the child's from whatever had lain in its parent's place before: of 648 such fields 112, whenever somebody
  went on digging inside a hole. The brick said air while its field said rock, and whoever walked there, and every finer brick made from it later, went by the field. So it waits one round after it has first seen its parent's field (`PLAN_SAW`, `choose.wgsl`).
  That costs one bit in a word that is written anyway, and at most one frame, for these few bricks alone.
- **No brick is without a place.** Rock or air all through is never made: it has no face. But a shape can open such a brick from below, and from then on the blocks of solid rock behind the splats hang in it. So each brick is written down when it gets its place in the store, with where it lies and which of its blocks are rock, as its parent has it (`bare`, choose.wgsl). Without that it had what the brick before it had left there, and pieces of that stood in the air of a shaft.
- **Shadows change with the ground.** They are drawn from the bricks that are in the picture, in the frame that shows them. There is nothing that could be late.
- **No numbers that hang on the eye.** Whether a brick is split, how deep a shape reaches and which lumps it has come from the shape and the place alone. So flying off and coming back gives the same hole, and so does the next visit.
- **Nobody is walled in.** Heaps end short of the eye. Who takes a hole back while down in it is first taken up, within half a second, and the change waits for that (`rise.ts`). Whoever goes somewhere else on the way stays there.
- **Stones know which ground they stand on.** A stone looks for its place in the bricks beside its own. While a change is on its way it looks in those that are to come, never in what the change takes away.
- **A start that failed** may have failed over what was dug. The next one shows the world without it, and what was dug stays written down. `?whole` in the address does the same.

`npm run check -- dug` digs, heaps up, takes back and clicks a hundred times into one spot, and lays the pictures over each other. `npm run check -- "in a hole"` digs eight holes bite by bite, by all three settings, two of them in the wood of the World Tree, and looks out of each from inside: every ray has to end in rock. `npm run check -- "leaves no s"` digs in the bark of the tree and in hillsides, and holds all bricks that lie side by side against each other, along the face they share. `npm run check -- "finds the face|left out"` asks shapes of every size and hardness how far their face goes from level to level, then digs five holes that once had gaps in their walls, and one beside a heap that was cut off straight, and compares every brick that draws nothing with what those beside it say. `npm run check -- "shows bare"` looks round in such a crater and over the crest of a heap in it: wherever the hull shows a splat has to lie before it, for the picture paints over a brick that is missing. `npm run check -- "through a crack"` looks round in twelve holes from 40 m to 300 km and asks every pixel of every picture whether its ray went through rock. `npm run check -- "thousands have dug|place is full"` puts 4,000 soft bites into one pit, looks for any hole with all three of these tests, and then goes on digging where there is no more room. `npm run check -- "only being made"` bites on and on in the air of a pit and looks at every frame on the way: no field may come from one that is made in the same one. `npm run check -- "place in the store"` first writes rubbish into every free place of the store, each time before it digs or heaps up deep in the rock, and looks whether any of it can be seen. `npm run check -- "end of the world"` heaps up a hill to a side of that cube and one to a corner, and looks for a way into it. `npm run check -- "made for a change"` bites sixteen times ahead of the eye and asks each brick for the field that its grandchildren are made from. `node scripts/hands.ts` looks at the shapes as they are written down, at a spade that is clicked up to 1,000 times a second, at rock that falls and at what a foot feels of it, without a card.

## Later: a boulder that comes loose

"Soft ground only" digs around a boulder and leaves it where it was, in the air if need be. What is there for letting it fall, and what is missing:

- **Each boulder is known by the number of its grid cell**, which gives its place, its size and its shape.
- **Setting one free** is what `src/world/pieces.ts` does for a ball of rock, with the boulder's own shape in place of the ball. The world then has to remember that this one is gone: its grid cell, written down beside the shapes.
- **Knowing when it is free** is one question to the card after each bite: does anything still touch it?

## Later: more worlds in one sky

A piece that breaks out is already a small world of its own. It has its own tree of bricks and its own store, a tenth of the usual size (0.3 GB), it is made by the same programs from the same terrain function, and it is
drawn through a place and a turn. Moving it changes those and nothing else. The maintainer's question of 30 December was whether the same thing can carry other planets. What is there for it, and what is missing:

| | A piece today | Another planet |
| --- | --- | --- |
| Tree of bricks, store, making, choosing by what is seen | its own | the same, with a store as large as the planet is on screen |
| Place and turn | in double precision on the host, eye brought into the piece's own space each frame | the same. Steps of 1/256 m reach 8,388 km to every side of a middle, and each has its own middle |
| Terrain | that of the one world, cut with one shape | **missing:** radius, sea level, relief and rocks are constants of `field.wgsl`. They have to become figures of a body, as the rocks' already are |
| Look, light and shadow | shades with the world; drawn into the same view from the sun | the same: one view from one sun holds as many bodies as there are |
| Air | that of the one world | **missing:** the tables of the air are made for one radius and one density |
| Gravity and walking | falls towards the world, can be stood on | **missing:** which body pulls, and how the eye turns when it goes from one to another |
| How many | three: two bits of a splat's number say whose it is | the same three near the eye, far ones as a picture until they are near |

A good first step would be one moon: the same ground function with its own radius and figures, no air, and gravity that hands over half way. It needs no new way of drawing.
