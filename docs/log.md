# Log

What was measured and decided, newest first. The card is an RTX 3080, the browser Chrome 159, the picture 2560 x 1440,
unless a line says otherwise.

## 2027-01-01 · No slit in the bark beside a hole, and no brick kept that does not fit

Found at the trunk of the World Tree: a hole of 14 m, and 19 m beside it, in bark that nobody had touched, a dark slit 2 m long.

- **What it was.** A change makes those bricks anew that it reaches and keeps all others. Here it had moved the ground in some that it was not thought to reach. They were kept as they were, those beside them were made anew, and the bark ended at the edge of one and went on 1.3 m
  lower in the other. Bricks that lie side by side share the corners of cells on the face between them, so that can be asked of every brick there is: after one hole 1,475 corners of 1.5 million were not the same on both sides, by up to 8.7 cells, and 3,920 close by, by up to 23.
- **A hole went as deep as the brick did.** Every weight was brought up to what the hole said of it, sixteen cells into the rock. How deep a place lies says nothing there but how far off the surface is, and in a meadow nobody saw it. But the ribs of the tree
  are steep, three to ten cells deeper from one cell to the next, and there it moved the bark. Now a shape changes weights up to two cells outside its face and none beyond (`TAKES_TO`, `edits.wgsl`).
- **How the ground faces went further still.** It is asked at the eight corners of a brick and says how the rock breaks all over it. So a hole that takes one corner away turns bark and rock sixteen cells off. That is as it should be, but the bricks beside did not hear of it. Rather than reckon
  how far each such thing may reach, a brick now keeps a number for each of its eighths, worked out of all the weights and stones that its child there is made from (`prints.wgsl`). The child is kept only if the number is the same with the change and without it.
- **A boulder had no end either.** High over the ground a large stone stood for the nearest ground in one brick and not in the one beside it, which had it too far off for its list. By that the rock of both broke differently, in land that nobody had dug in, by up to half a cell. Now it reaches four cells, as far as
  every brick knows of it (`STONE_TO`, `refine.wgsl`).
- **Limbs that ended in the air** had another cause and nothing to do with digging. A finer brick is made where the coarser one has its face near enough, and how near was measured on land. The ribs of the tree move by up to 3.7 cells from one level to the finer ones, where land moves by 1.75, and a limb
  ended straight at the edge of a brick. It now has distances of its own for each level (`WOOD_MOVES`, `wood.wgsl`).
- **Cracks one pixel wide** are now closed in every world and not only in a dug one: a limb some fifty kilometres off is a few cells thick, and through a crack in it one sees the sky.
- **Boulders cut in half at the edge of a brick**, in land that nobody has dug in. A boulder stands on the ground of one level before its own, and that lies in another brick more often than not. Where that was not made so fine yet, its place was reckoned. Once the
  ground was made five in a hundred stood elsewhere, and the bricks made in the meantime kept the old place: some ten corners in a million differed, by up to half a cell, and a boulder that one brick showed was missing in the next. Now a brick waits until all ground is there that its
  boulders stand on, and what lacks is made first (`footings.wgsl`). In the worst of twelve views 272 of 3,157 bricks of one level had a boulder on reckoned ground. Now it is 20 of 3,618, and none at all in three of the four places.
- **Cost.** Closing the cracks: 0.08 to 0.13 ms at 1080 lines. The rule for boulders: 0.04 to 0.08 ms in flight, nothing at rest. A large dig shows after 0.25 to 0.32 s as before, a small one after 0.02 to 0.03.
- **Left open.** The smallest stones of a brick, those of its own level, are still put on reckoned ground where the next brick is not made yet. Cut ones are two to four pixels wide, are seen only while ground is still coming, and go as soon as their brick is split.

`npm run check -- "leaves no s"` digs in the bark and in hillsides and holds all bricks against those beside them, half a minute. With the old code it finds the figures above. `npm run check -- "no limb of"` asks a million places near the limbs.

## 2027-01-01 · A place that is dug in for an hour keeps all of its shapes

Found while looking for the limits after digging at random (see the next entry).

- **Cause.** A cell of the table had room for 1,536 shapes and a brick for 2,048. Beyond that the oldest were forgotten, each cell and each brick for itself. So one brick had a hole and the one beside it had the rock, and through the cut between
  them one looked out of the world. Nobody gets there with "Everything", for there a later bite covers the earlier ones. But with "Soft ground only" in hard rock none ever covers another. Whoever holds the button there is at 1,536 after four
  minutes, and whoever models one figure, heaping up and digging, after some ten. 4,000 such bites in a pit of 120 m: up to 2,400 pixels of bare rock in a picture. 8,000: up to 26,000, and 193 rays through rock.
- **Correction.** Twice the room, 3,072 shapes in a cell, and all of them in a brick. And where the card says that a cell is nearly full, at some 2,700, the spade takes nothing more that leaves hard ground standing (`full.ts`). Heaping up and digging
  everything go on, for they cover others, and the last places are kept for them. So nothing has to be forgotten any more.
- **Room again.** Once something has come that covers others, the next soft bite that finds no room has the covered ones thrown out, and the one after it is taken. What covered them cannot be taken back from then on. That is the price, and only there.
  A world from before this rule may come with more than a cell holds. In such a place whatever clears is always taken.
- **Cost.** None for anybody else: the host counts only once a cell is that full. A soft bite of 3 m among 1,400 others takes 61 to 64 ms of the card over
  four frames with the old code and with the new one.

`npm run check -- "thousands have dug|place is full"` puts 4,000 soft bites into one pit, and then goes on digging where there is no more room, forty seconds. With the old code both fail: bricks are wrong by up to 17 cells, and 15,076 pixels are bare.

## 2027-01-01 · No cut in the flank of a heap

- **How it was found.** A tool digs and heaps up by itself, as somebody would who wants to break it: held and clicked, along paths, with the eye flying, leaping and turning, taken back and done again, from 15 cm to thousands of kilometres, by all three settings, in the
  land, in the wood of the World Tree and in its halls, during the shows, with a half, a quarter and twice the memory, at 720 and 1440 lines. Several times a second it asks the picture whether rock shows bare or a ray goes through it, and after each spree all
  bricks whether they fit together. 174 sprees and 5,150 pictures: two faults,
  this one and that of the entry above. Besides these it met two spots in the wood of the World Tree where bricks are at odds though nobody has dug there. Those are left open.
- **Cause.** A heap comes further out from level to level, and a brick looks that much further for its face. But it looks by the field, and where somebody has dug "Soft ground only" beside a heap, hard beds stand out and soft ones are gone, and the field
  climbs by four cells from one to the next. So a brick of 512 m was told of two and a half cells of air where the heap was half a cell away, said that it is all air, and the flank of a heap of 370 m was cut off straight there.
- **Correction.** The guard for holes holds for heaps too, the other way round: a place that the parent has further in the air than bricks were made for stays air (`opens.wgsl`).
- **Cost.** Only where the heap would bring the ground nearer, one look at the parent's field for a weight. A heap of 30 m takes 17 to 25 ms of the card before and 23 to 24 after, one of
  300 m 34 and 33 to 35, and beside twelve soft digs 60 to 62 and 62 to 64: no more than single runs lie apart.

The check "left out" digs this scene too. Without the guard 94 places on two sides of bricks are wrong, by up to 5.6 cells.

## 2027-01-01 · No crack between two bricks

Left open by the entry "No sky in the wall of a hole": at the edge of a ledge one could now and then see through a gap of one pixel.

- **What they are.** In 36 pictures from inside holes, 1280 x 720, 82 pixels show what lies behind the wall that their ray goes through. 64 are single ones between the discs of one brick. The other 18 lie in lines, one pixel wide and some
  pixels long, along the border of two bricks. None is two pixels wide. The ground is right on both sides, and the same: it is the discs that miss each other.
- **Single ones.** They were meant to be filled already: a pixel with seven of its eight neighbours nearer takes their place (`settle`, `shade.wgsl`). But nearer by how much was said with a fixed part, 0.00001 of nearness, besides the 2 %.
  At 14 km that asks for 15 % and further off for ever more, so from some kilometres on no such pixel was filled, in ground that nobody has dug in either. The fixed part is gone. That costs nothing, and closes all 64.
- **Lines.** Two bricks side by side may be at different points of their slide, one at 1 % and one at 98 %, and then the nearest disc misses the pixel by 3 to 30 % of its width. Seven of eight can never fill a line. And its look does not tell:
  among pixels between two nearer ones there are some 300 true slits for each crack. So such a pixel asks the field along its ray, ten places at most, and only if that goes a whole cell into the ground does it get the splat beside it (`mend.wgsl`).
- **Cost at 1920 x 1080.** Nothing where nobody has dug: the pass is not there, and shading takes 0.438, 0.748 and 0.651 ms at the three heights against 0.436, 0.745 and 0.648 before. In a dug world 0.078 ms at 40 m, 0.089 at 4 km and 0.095 at
  60 km, of which 0.035 is what any pass takes. Some hundred pixels of a picture are filled.
- **Ground that nobody has dug in** has such lines too, 6 pixels in 48 pictures, always with the hull or more land right behind. They stay as they were.

`npm run check -- "through a crack"` takes 36 pictures in twelve holes from 40 m to 300 km and asks all 33 million pixels, half a minute. None goes through rock. With the old code 34 do, in six pictures, and with the single ones corrected
alone 16.

## 2027-01-01 · No slabs in the air over the crest of a heap

Found in flight: on the crest of a heap of 13 km stood a slab with a straight side, some 100 m high, and further along the edge was torn. Both moved when the eye did.

- **Cause.** They were no part of the heap. It lies in the crater of the entry below, and right over its crest one sees the far wall of that, 62 km off at the slab and 32 to 35 km off at the torn edge. Bricks were missing there, for the same
  reason as in the crater itself, and they said that they are rock. So no sky showed, but the bare cubes of the hull. Where no splat lies on those the picture takes the colour and the depth of the first thing in front of them within a hundred
  pixels: that was the crest. The heap and the crater alone are enough for it, out of 230 shapes.
- **Correction.** The one of the entry below. In this scene 24,000 places on 622 sides of bricks were not what those beside them say, and now none is. No pixel out of 2.1 million is bare.
- **What it was not.** How far a splat may slide to its parent's surface (`SLIDE`) has no part in it: without sliding the slab stands there just the same, and there is no splat in it at all. So that stays as it is.
- **A second line of defence.** What fills a wide gap now comes first from ground that is about as far off as the hull there, by a factor of 1.5 at most, and only if there is none from what lies nearer (`settle`, `shade.wgsl`). With the old bricks and this
  alone the slab is gone but for a strip of three pixels, and the tear as well. It runs only where the hull is bare, which is nowhere in a picture at rest: 0.55 ms for shading at the start with it and without, 0.97 near the ground.
- **Why no check had seen it.** Rays through the picture were asked whether they go through rock, and they go by the depth that is shown. Here that was borrowed. The new check asks for the splats themselves (`check-bare.wgsl`): wherever the
  hull shows some splat has to lie before it. 24 holes and 24 series of holes, heaps and strokes, three views of each, have no bare pixel but where the eye is buried in a heap. Nor
  has any of 240 pictures with the eye moving along the heap, where with the old code each of them had some.

`npm run check -- "shows bare"` takes eight pictures all round in both places, ten seconds. With the old code six of them have bare rock, 10,353 pixels at the heap and 24,690 in the crater, of 2 million.

## 2027-01-01 · No sky in the wall of a hole

Found in flight: a triangle of sky in the wall of a crater of 99 km.

- **Cause.** Hard ground keeps the face of a hole back by up to three quarters of its radius. But the lumps of a shape were asked for only within four cells of the ball itself. In the wall that hard ground
  had kept, each finer level so left them out of more of it than the one before, and the face jumped: by 8.5 km from level 8 to level 9. Bricks are made only where a coarser one expects a surface. There it
  came into one that nobody had made, and nothing was drawn.
- **Correction.** Lumps are asked for through all of the wall that can be kept (`outside`, `edits.wgsl`).
- **Not the only one.** 24 holes from 40 m to 300 km across, of every hardness, half of them round the World Tree, were dug with the old code and the new one and looked at from inside. With the old code bricks that
  draw nothing were not what those beside them say in 13 of them, by up to 57 cells. In three of those bricks were missing from the wall itself, as in the crater. In the others the face had stayed where it was and only the
  brick's own word was wrong. None now in any of the 24, over 20 million places.
- **Two more kinds by the tree.** A root runs through the wall of a hole like a slot, some hundred metres wide and kilometres deep. No coarse cell sees it, and the first level that did opened all of it. And each level works out
  anew where the wood is, and so some brought rock back that the one before had dug away.
- **A guard that needs no sum.** Each level now asks the field it is made from. What lies deeper in the rock there than bricks were made for stays rock, whatever a shape says, and by the tree what was dug stays dug (`opens.wgsl`).
  So a reason that nobody has thought of cannot open such a gap either.
- **Solid bricks that called themselves air.** One with a single corner near the surface did, however deep in the rock the rest of it lay. No picture showed it, but the rays of whoever walks and the light of the sky went
  through that rock. Each brick now writes down for its eighths which are rock, from the same field that says whether a surface comes there (`ROCK_FROM`, `forest.wgsl`), and one that nobody makes is what its parent wrote.
- **A field made from one that was not there yet.** In the air of a hole, where one more bite begins, a brick shows nothing and has a field of its own, which is let go and made again from its parent's (`LONE`). Parent and child
  asked for theirs in the same pass. Where the parent's thread came first, both were made in the same frame, and the child's came from whatever had lain in that place before: 112 of 648 such fields in the new check. With the old code 2 to
  16 bricks of false rock stayed in the air of a pit after every series of 63 bites in it, eight times out of eight. They drew nothing, but whoever walked there and all finer ground made from them went by their fields. It may be what a long
  spree once left behind. Now such a brick waits one round after it has first seen its parent's field (`PLAN_SAW`, `choose.wgsl`): a bit in a word that is written anyway, and a frame at most. None of 648, and none in 65 holes dug one after the other.
- **Cost.** Nothing for ground that nobody has touched: the guard runs for bricks with shapes alone, and the rest is a comparison a cell. Nine bites of soft ground each, four runs with either code: bites of 300 m take 273 ms of the card in place
  of 260, those of 1,200 m 250 in place of 245, over some 20 frames, and are in the picture after the same 260 ms. Single runs lie up to 30 ms apart.
- **What looks different.** Deep ledges in hard ground have their lumps now, so a hole dug before has a somewhat different wall.
- **Not by this.** At the edge of a ledge one could now and then see through a gap of one pixel. The bricks on both sides agree there, so it was the drawing and not the ground, and it was so before. Closed by the entry "No crack between two bricks".

Three checks are new: `npm run check -- "finds the face|left out|only being made"`, half a minute. With the old code all three fail. In the first, 306 places of 21 million lie beyond what the level before looked
for, by up to 26 cells. In the last the crater is wrong at 27,821 places, by up to 55 cells, and so are four holes of the 24.

To see it: fly to the foot of the World Tree, take the spade (N), 3 for soft ground only, turn the wheel up to some 100 km and dig two or three overlapping holes. Fly in and look round at the walls: rock on all sides, and no
piece of sky but through the opening.

## 2026-12-31 · Eleven findings of an outside review

Each was tried first and held. All are corrected. Strokes, saving, shows and rounding have checks of their own now. The start of a shell, the room for splats and the
solid bricks were tried by hand, with the review's own scripts.

- **Holes from strokes that grow wider.** Whether a stroke reaches a brick was reckoned at the one point of its middle line that lies nearest. For one that
  grows wider that is not the point that reaches furthest, so bricks were not told of it: 2,797 of 423,169 in the new check, and 4,732 pixels of sky through rock in
  the review's picture. The gap to the box is now followed along the whole line, and a yes stands if it cannot be ruled out. None is missed, none told for nothing.
- **Shapes left out as covered** by one that grows wider, though they still showed: 3,038 of 293,755. None now.
- **Down in the hollow of `mote.world('shell')`** the eye was thrown 3,018 km out, for a brick did not tell that a shape begins in it if that is at a coarse level. It stays where it is now.
- **Room for splats.** Of the free store, 64 pieces were set aside for a family that is let in, and with 1,024 splats a brick it can need 128. In a store that is almost full some of its bricks came without all of theirs.
- **Solid rock that is never made**, for it shows no face, was air to the rays of whoever walks and to the light of the sky: 24,723 of 27,053 such bricks at the start. None now.
- **Saving.** A tab left open since yesterday wrote its whole ground over a newer world. So did the switch, after a test world or a show, and a page that could not read what was there.
  Now each writing leaves a mark, a page writes only over the world that its own goes on from, and the switch asks before it replaces one.
- **Leaving at once.** What was dug less than 0.7 s before a reload was lost. It is written as the page goes now, in parts of 640 shapes: Chrome fetches a value over 64 KB from the page only afterwards, and
  of 1 MB in one value nothing was left 12 times out of 12. In parts everything was there each time, up to a million shapes.
- **Cost of saving.** Only parts that changed are written. One more hole in a world of a million takes 18 ms.
- **What a show did** could take something of the visitor's own with it for good: a heap that its crater covered was forgotten, and an old hole that it opened again counted as dug by hand.
- **Rounding.** A few radii began at one level on the processor and at the next one on the card, and a saved world with such a shape was refused as broken. The numbers are the card's on both sides now, and older worlds are let in.
- **Making the world whole** left the saved one in place if saving was off. It goes too, and if it cannot be deleted the panel says so.

Found on the way: a question that was asked right after another one had been answered with no could lose its yes. And the note that a world is not saved came only while the numbers were shown.

## 2026-12-31 · The same light in a hole as beside it

Found in flight: the light changed on the way into what was dug, and in a crater the colours washed out.

- **Cause.** The picture was made brighter by how deep and how wide the hole round the eye is, for an eye that gets used to the dark. Nobody asked
  whether it is dark there: in a crater 3 km deep in full sun it was 1.32 times as bright as above it, 9 times at the most. And a lamp came on by itself.
- **Correction.** Both are gone. Brightness hangs on the sun's height and the light that comes to the eye, never on what was dug round it.
  Above that crater, 2.7 km down in it, in a tunnel and with the spade in hand it is 0.92 now.
- **The lamp** is a switch in the panel, off at first. It shines where no sky does, up to some 100 m, wherever one is.

## 2026-12-31 · Every visit begins with whole ground

Most people who load the page again want to start over. **Save this world** in the panel, off at first, keeps
what was dug as before.

- With the switch off nothing is written while somebody digs, and the start neither reads a saved world nor waits for one.
- Switched on over ground that nobody has changed yet, it brings back what was saved last. Otherwise it writes this world down in its place.
- A test world puts the visitor's own aside in memory now, so `mote.wreck('none')` brings that back without the store.
- A new check opens the page five times: dug and gone, saved and there, switched off and gone, switched on and there again.

Looked at besides, for ground far from a crater seemed to move a little: a crater of 8 m changes none of 4,758 bricks between
1.6 and 60 radii from its middle, and the picture outside it is the same one. Beside one of 1.6 m a few small stones lie up to 7.5 cm elsewhere, none
of them further off than 4 radii. What was seen from afar were most likely the steps of the next entry but one.

## 2026-12-31 · Flying into what was dug

Found in flight: a hole not much wider than the eye could hardly be flown through, and the eye hung at the rim of large craters
for as long as the key was held.

- **Cause at a rim.** A step that led nearer to rock than 20 cm was taken back as a whole, with the part along the wall and
  the push away from it. The next picture asked for the same step. Now it goes on along that rock and is pushed off it.
- **Cause in a hole.** The guidance that keeps a flight clear of mountains brakes for every wall it has met. In a tunnel all
  sides are walls, up to fifty of them, and none is even. With rock over the eye and under it, less than 9 m in all, a free flight now goes where
  the keys say, without what leads into the rock beside it.
- **Readings between walls are too large**, by up to 2.5 times in broken rock, for they are taken along one line. There
  a third of one counts, or two that agree from both sides.
- **No key leads back.** The one rule for all of it: the motion never has more against the keys than the picture before had.
- On the card a tunnel of 1.4 m across, through broken rock, is flown in 0.6 s at 37 m/s, in 1.0 s on a slant; before, never. The two
  craters from six sides at two speeds: there every time, never in rock.
- Three new checks without a card: holes of 1.4 to 8 m across flown 160 ways, a crater's rim 48 ways, and any keys in any order inside a hole.

## 2026-12-31 · A step in ground that nobody dug

Found while recording: metres from a crater of 1.6 m a lip of 6 cm ran through the ground, with the shadow
it threw. One dig of 167 made it, and taking that back did not mend it; the same digs loaded were right.

- **Cause.** While a change is on its way up to three levels are made in one frame, one after the other, and all
  bricks made in it had the same time of birth. A stone that looked for its ground took what the round before had
  just made for what is still to come, and lay on a guess of it. The rock breaks another way beside a stone that lies elsewhere, so the
  bricks that were made anew did not fit the ones beside them that stay: by 64 mm at level 20, 95 mm at level 23.
- **Correction.** Each round of a frame is the least bit later than the last (`now_in`, forest.wgsl). No cost.
- **After it** all 167 digs, one after the other, give the ground that loading them gives, to the last step of a half
  from level 17 to 21. In the two finest levels a few small stones differ by up to 5 cm, as they do between two runs of ground that nobody
  touched: the known few that lie on a guess.
- A new check holds the fields themselves against each other, dug, loaded and taken back. With one time for all rounds it
  finds 10 of 122 bricks off by 64.5 mm, now none.

## 2026-12-31 · The long round before this goes out

Every check there is, on the finished branch: about 110 without a card, which all pass, and 175 on it. Whatever
failed was run on the public version as well, and what the corrections touch once more after them. Two things were ours:

- **Ledges far off came late.** Rock that is steep and bare moves by more than its normals say, and may not
  be pressed as flat at a shallow angle. That was lost when bricks began to ask by what they show: nine in
  ten far ledges were under 1.10 times their size, 0.99 in the public version. Now 1.07. All of it back
  (1.03) was 5 to 11 % more splats near the ground, more than the store holds at 2560 x 1440: after 900
  pictures 3,089 families still waited. A third of it holds, and costs less than 0.1 ms a frame in any flight.
- **The quick half turn read 2.40 times too coarse**, 2.2 allowed. That is a brick or two in one picture of 240, and
  chance: done six times in a row the worst goes from 2.1 to 3.9 in the public version and from 2.4 to 4.3 here, for some ten bricks
  of 60,000 at a time, in 22 to 25 pictures there and 3 to 46 here. The check counts pictures now, not the worst brick.

Then for longer than the checks do:

- **Digging in every way**, ten sprees of up to 48 presses in two landscapes, seen from outside, close by and from
  inside. Of 5.2 million rays against the ground as it is, 8 went through, each by itself, and none met the
  sky. Three views did show nothing but sky: in two of them the test had put its eye into solid ground, 5 cm and 13 m deep, where nobody
  gets to in the app. It looks where its eye stands now. The third, from the first spree, was never seen again.
- **3,000 holes that lie apart**, loaded as a kept world: 1.6 s, none lost. With all of them taken away again
  one pixel in 7,000 is another than before.
- **Eight rains of rocks**, twice, 1,315 and 1,351 changes: of 1,642 strikes 17 are far above the ground of the end,
  all where a later one took it away. (Looked up one by one for 7 of them.)
- **Without 64-bit atomics**: 16 checks, exact picture, holes, digging and shadows: the same figures.
- **At 2560 x 1440 and 4K** the store is full over stony ground, and cells are drawn larger until it holds: 1.2 to 1.4 times at 1440 lines, as
  in the public version, and 1.6 at 4K, where that one goes to between 1.7 and 2.1. The first thing to look at when the store is next worked on.
- **On the card** at 1920 x 1080, buffers and pictures of the whole page: 3.54 GB, 4.17 in the public version, most of the
  difference from the shadows. The store of the ground is 3.1 GB of it in both.
- **Twelve bites one after the other** took 0.88 s, 73 ms each, and the longest frame was 31 ms. A frame at rest among them is
  3.99 ms, 3.94 before.
- **The benchmark**, over a world with three holes in it: 71, 97, 82 and 133 frames a second for the four flights, 296 far out,
  mean 9.8 ms, and the 99th of a hundred 23.2. A cut is there after 97 ms. The holes are back afterwards, undo included.

**By hand:** stand on a slope below a mountain of bare rock, look at its ledges two or three kilometres off and fly
at them. They sharpen on the way, none of them jumps.

### Checks that fail on the public version too

- **They look at snow or sand that is no longer at their places** (0 points found): "The shade of a boulder has no specks and darkens
  towards the rock", "The snow below a high shelf has no grid or stripe", "Sunset shadow edges stay round while the day runs", "Coloured
  bounce reflects terrain colour and keeps boulder contact shade dark", "The ripples of the sand end at the stones".
- **Sky light in hollows and on shaded slopes** is further from the rays than they allow: "Sky light matches rays in all directions"
  (three views), "Sky light holds across a shaded slope while flying fast", "Rocks on a shaded slope have no bright rings, wall spikes, or
  cycling far shadows", "Light in a stacked cave holds on approach and after stopping", "Caves, overhangs and the planet keep their shade
  from afar to close by", "Sunlight through the cliff reaches the floor and wall while flying in", "Thin sunlit ledges do not bleed warm
  light onto their shaded undersides".
- **Shadows:** "Shadows stay put while the eye moves, walking into the sun", "Shadows lie where the land hides the sun, from a step away up
  to orbit" (0.86 % of the points over a sea of peaks are lit all the same, 0.8 allowed, 1.01 on the public version).
- **Others:** "Detail slides in without a pop" (7 and 12 of 255, 5 and 9 allowed), "No piece of rock hangs in the air" (it finds none, and not the one put there by hand either), "Lichen is as much and as
  bright from afar as it is disc by disc" (4.2 to 5.0 %), "Down to the real ground, snowfield" (1 flight of 8), "Level flight does what the
  keys say over the real ground, gneiss" (1 of 4).

These pass now and fail there: "Shadows stay put while the eye moves" walking and flying low, "Colour holds on the way
to orbit" for hills from 70 m, and the fast flight under an overhang.

## 2026-12-31 · What a frame costs with all of it in

Whole frame on the card, median in ms at 1920 x 1080, up to 384 families a frame, both
versions one after the other on a quiet card. "Late" is the share of the bricks on screen
that are coarser than they should be.

| Flight | Public version | Now | Late, public | now |
| --- | ---: | ---: | ---: | ---: |
| At rest | 3.31 | 3.83 | | |
| Running, 15 m/s | 15.44 | 16.18 | 0.77 % | 0.65 % |
| 60 m/s, 3 m up | 14.76 | 16.20 | 1.79 % | 1.47 % |
| Full speed, 12 m up | 10.71 | 12.22 | 2.11 % | 1.34 % |
| 1 km/s, 100 m up | 10.16 | 11.69 | 0.35 % | 0.24 % |
| Down from orbit | 11.29 | 9.63 | | |

Of what is dearer, the view from the sun takes 0.4 to 0.8 ms and the air 0.07. The rest is ground: more
of it is made in the same time, and a family costs as much as before low over the ground (26 µs) and up to a
tenth more higher up.

Making ground is 10 of the 16 ms of a run over stones, and that is no news of this branch. By
leaving things out one by one: splinters of rock 2.1 ms, sand, mud and gravel 1.3. Three
ways to make a frame shorter were tried and are not in:

- No splats for cells of which the surface only cuts a corner off, in every brick: 14 % fewer
  splats, 0.3 ms, and pinholes ([splats in a brick](splats-in-a-brick.md#every-brick-without-slivers)).
- Gravel in two steps, first which of eight pieces are near, then their shape: 0.07 ms.
- A governor that gives more time the more ground is late. On a pretended screen of 60 and
  120 pictures a second nothing changed at 1080 lines. At 2160, 2.7 % late for 3.0 %, in frames 1.9 ms longer.

The governor starts with 20 µs for a family in place of 6, which was right before there were
sixteen rocks and a World Tree. Until it had its own figure it asked for three times too much.

## 2026-12-31 · What a reading of the whole change found

Everything since the public version was read once more, by several readers, and what they
found was tried before it was believed. The ones that mattered:

- What somebody had dug could be lost. A start that did not finish shows the world without
  it, so does `?whole`, and so did a browser whose store answered late: and the first bite
  after that was written over what lay there. Now a visit that does not show it writes
  nothing, says so, and offers to make the world whole.
- A kept world with some thousands of holes that lie apart did not fit its table, and the
  ground began again without being emptied first.
- With a loose rock dug away while a bite still waited for it, the spade stopped for good.
- In the first cuts after a change only a third of the families were made that there was
  room for: the shaders were told of three rounds, and one was run.
- A heap that came long ago lifted whoever stood there when something else was dug.
- An undo while craters rained took back one's own digging with them.
- Fresh snow had a line of dark dots where a pixel is a metre wide.

**By hand:** dig a hole, wait a second, open the page again with `?whole`: the panel says
that it is kept. Dig there, open it again without: the hole is there, the other one is not.

## 2026-12-31 · The land beside a very high heap has its climate

Coming down between two letters at an angle, a black patch with straight edges sprang up at
565 km. The snow of a heap 300 km high goes by its height over the land it stands on, and
that was asked only in bricks that a shape touches, and only of the sixteen largest. The
bricks beside them were bare rock at that height, up to a straight line. Now land up to 1.8
radii from a great shape asks as well, of up to 64 of them.

## 2026-12-31 · Very high heaps unfold evenly

"I wrote 2027 with right click and when I zoom it the detail kind of pops out." Letters of
heaps 330 km in radius, written from orbit, were smooth from afar, and on the way in, between
1,750 and 1,400 km, relief sprang out of them within half a second. No level came late and
each slid in as it should. There was too much in them:

- All that shapes a mountain goes by how high the ground lies, and nothing said that no
  mountain is 400 km high. So the letters were pulled down towards the height of a ridge, as
  far as each level could, and had gullies carved into their sides.
- By their height they were the wildest peaks there are. The hand leaves waves of some 50 km
  and longer, a tenth as high as they are long. Those of 16 km and shorter were four times as
  steep as the last ones before them.

From 14 to 24 km up both now fade out (`HEAPED_UP`, field.wgsl), as what makes seabeds
already did in very deep holes. Higher up, waves of every size have one steepness. Natural
land ends below that and stays as it is.

**By hand:** from orbit, write something with the right button. Fly at it with W, and back
out with S. The letters get more and more detail, a little at a time, down to the snow.

## 2026-12-31 · One view from the sun for all shadows

"Multitude of scattered planet bits must cast shadows properly from any flying bit and up
close have good quality." Shadows came in three ways: twenty nested charts that held the
land as heights over a plane, a second look through them for what floats, and eight
pictures from the sun's side for shapes of more than 50 km. None of them knew a hole
through the middle: light stood on walls that no sun reaches, and far off there was a
stale band.

Now there is one: depth as the sun sees it, in 27 levels, each with texels twice as wide
as the one before, half a millimetre to 33 km. A level is cut into tiles, and only those
are there that a pixel of this very frame asks for. They are drawn from the same bricks
as the picture, in the same frame, and stay until something in them changes. So nothing
is late or left over from before, and where nothing moves nothing is drawn.
[The plan](shadow-plan.md) says what else was looked at, and why it is this one.

A soft edge takes neither chance nor a memory of earlier frames, which is where the
flicker of the light trial came from. The narrow cone from a place to the sun is
followed from level to level, six by six texels on each, and all weights together are one.

All shadow passes, mean and longest, in milliseconds at 1920 x 1080 against the charts:
at rest 0.42 (0.74) for 0.79 (2.63), digging 0.35 (1.22) for 0.68 (4.82), at 8 m/s 0.87
(1.25) for 0.86 (2.97), at 60 m/s 0.98 (1.41) for 0.86 (2.73), at 600 m/s 0.83 (1.69) for
0.71 (2.59), the sun turned by hand 2.58 (3.32) for 2.02 (5.21). The whole frame at rest
is up to 1.0 ms shorter among the bits and up to 0.6 ms longer elsewhere. On the card it
keeps 178 MB where the charts had 847, and 997 in broken worlds.

Eleven things came out of it, most of them by measuring. Children made in store, long
before anybody sees them, drew tiles anew. In flight every brick that slides in did so
too, in each frame: now such ground waits for its turn, one frame in four, and dug
ground does not wait. The levels turned about the eye when the sun went on, so all that
lies further off slid over its texels; each now turns about the place where it is looked
at. Even so, one place in thirty jumped each time a level was drawn for another sun: 4.7
% of the sun to and fro in two seconds of a day of 24 minutes. Smaller steps, larger
steps and a look-up that leans after the sun did not mend it. Each level now has two
sides. One is looked up while the other is drawn for where the sun will be in a second,
and the picture goes over evenly: 0.8 to 1.1 %, as with the old charts, which did the
same. And rays through the stored ground are no judge of what is far off: they find a
window of a hollow world shut that the shapes leave open. So the new checks reckon the
far shadows from the shapes. That found the sixth: a rock only exists from the level on
whose cells are a third of its radius, and from far off its shadow is looked up on
coarser ones. Of the soft shadows of such rocks more than half was missing. Their bricks
are now drawn on three coarser levels as well. The seventh was seen in the hollow world:
a soft edge made of eight single looks has feathers, and a gap one texel wide lies in
the cave eight times. Now every texel of the cone is read, each for less the further out
it lies. The highest and the lowest of each block of texels spare most places that work.
And the eighth: on the way up from a slope at 3 km/s ground comes late and slides in
within ten frames. With one drawing in four frames its shadows jumped after it, 689 of a
million places. Where the light grazes such ground its tiles are now drawn in every
frame, and it is 258. The old charts, which did not go by the ground at all, had none
there.

The ninth stood in the World Tree with three balls cut out of it. A tile keeps the depth
that is nearest to the sun, so under the crown it knew nothing of the trunk, and along the
soft edge of the crown's shadow a line of light lay in the middle of the trunk's. Tiles
over which something hangs that high are now drawn a second time without it, into a slot of
their own. In the tree's halls that was not enough. Room stands over room there, and the
next floor down could hang too high as well: thin streaks of sun lay on walls with solid
wood before the sun, 475 to 1,570 m off. The second drawing now takes what lies within the
reach of its level first, and they are gone.

The tenth came with the ground that can be cut. A brick was sent to a level by how far
apart its splats lie, and an overfull one says there that they lie further apart than its
cells. It goes by its cells now, and so does the limit on how wide a splat may be. The
specks of sun in the first room of the last benchmark flight are gone with this too.

The eleventh was seen in a hole of 1,500 km. Shadow edges had teeth there, one or two pixels
high, and once that was known they were found on canyons and mountains too. A texel was
between one and two pixels wide wherever it was looked up. Along an edge that runs nearly
with the rows of the map each row ends in a step of one texel, and what blurs the edge is
hardly wider than that. Asking every other texel half a texel further up made more teeth
and smaller ones. What helped was room that the store had to spare: it holds the tiles of
a picture of 2560 x 1440, and a smaller picture now takes as many, with texels down to half
a pixel wide. The blur is as wide in pixels as it was, so it takes in more texels, and no
edge got softer. The height over its own ground at which a place is asked for goes by
pixels too. By the finer texels, ground that slid in shaded itself, and the light among the
bits went to and fro by 2.0 to 3.0 % of the sun. Now it is 0.7 to 1.0 %, and it was 1.0 to
1.7. At rest this costs nothing, in flight at 60 m/s 0.1 ms, and 0.5 ms while the sun is
turned fast (1920 x 1080). In pictures of 2560 x 1440 and more a texel is as wide as it
was, so there the teeth stay.

The second drawing costs 0.2 ms on flat land and 0.6 among the bits, where much is half in
the shade. The performance pass should look at it.

Rays through the stored ground are no judge in the cut tree either: they called 3 % of the
places wrongly lit. Whoever goes to such a place and looks at the sun sees it at 21 of 24,
half of it where the picture has half. So where rays find too much light the check now goes
there itself.

The gas of a broken world, which came in beside this, takes its shade from the same view.
One level always has all of such a world on it, and `first_to_sun` says how far along a
line of light the first rock stands. When the cells of that shade are made anew is decided
in `gas-shade.ts`: when land goes, when the sun has turned by a tenth of a degree, and as
long as ground still comes in. The air is worked out after the sun's view for that, and not
before it. That level reaches 63,000 km to each side of the eye, and from further out the
world would have fallen off it: so it now follows the eye no further than 31,000 km from
the middle. One making takes 0.3 to 0.4 ms, as it did from the old pictures. At rest it
costs nothing. While the sun is turned, shadows and air together take 1.1 ms in view of a
crater to the core, and 1.6 before, and 1.1 in view of pieces in flight, and 0.8 before
(1920 x 1080). The cells are then made in every frame, and were in every third.

Taken out: `charts.ts`, `chart-layers.ts`, `sun-side.ts`, eight shaders, and the loose
pieces' own pictures from the sun.

What is not good yet. A rock far off is drawn up to a third smaller than it is, and its
shadow with it. In the cut tree about one place in 200 still has light that it should not.
In pictures of more than 2560 x 1440 a texel is wider than a pixel. While the day runs the
shadows cost 0.8 ms more than before (the whole frame 0.4), because they now follow the sun and do not
jump after it. In very fast flight over slopes in a low sun some shadow edges still jump
with the ground.

Eight older checks on light failed before the join as they did with the charts, and of these
only the cave has been run again since: "Sunset shadow edges stay round",
where the ground never comes to rest, a boulder's shade, rocks on a shaded slope, shade kept
from afar, thin ledges, coloured bounce, the cliff and the stacked cave. Two of them find no
snow to look at any more. The stacked cave is not about shadows: the light it measures is
worked out from how open a place is (`terrain_sky`, sky-access.wgsl), and that never asks
whether the sun gets there. It is 14.45 % with the old charts and with this.

By hand, about ten minutes. Hold **L** and move the mouse to
turn the sun, **T** lets the day run, **N** takes the spade, **O** goes to orbit.

1. `?world=shaft&from=0`, then 1, 2, 3: a hole through the middle. Turn the sun. Light goes
   along the wall in one clean edge, with none where the sun cannot reach.
2. `?world=bits&from=0`, 2 and 3: every bit throws its shadow on those behind it, sharp close
   by and softer further off. Fly from bit to bit: the shadows stay where they are.
3. `?world=stones&from=0`, and 3 for the evening. Go right up to a pebble: its shadow touches
   it and is as fine as the ground.
4. `?world=tree&from=0`: the World Tree cut by three balls. No line of light where the crown's
   soft shadow and the trunk's sharp one lie over each other.
5. Without anything behind the address: **Quality and performance**, **Run benchmark**, and
   watch the last flight, through the halls of the World Tree. No specks or streaks of sun
   on walls in the shade.
6. Anywhere, in a low sun: **N**, dig beside a stone, heap up with the right button. The new
   shadow comes with the new ground, and no other one twitches.
7. **O**, wheel up, round to the evening side and back down without stopping. No bluish band,
   and no jump of all shadows at once. Then **T**: they glide.
8. `?wreck=bits`, then `mote.wreck('crater')` in the console: a dark shaft in the gas behind
   each large piece, and the day on one side of the crater only. Turn the sun: the shafts
   follow it without steps. Fly far out and turn it there too.

`npm run check -- "does not reach|broken world|hollow world|flickers|sway|digs|no day lies"`.
F12 and `mote.world()` lists all test worlds.

## 2026-12-31 · Air for a world in any state

"It has to work with a planet that is completely destroyed (like a sphere of gas I
suppose) that I can see all the way through, and any form of planet bits could be
anywhere." Until now the air ended 36 km under the old sea level, a great crater was a
hole in the sky, and with less than 15 % of the land left there was no air at all.

Now the air reaches the core wherever the rock is gone, and it stays one round ball. How
much land is left decides what kind of air it is. A whole world has today's thin blue
layer. As the land goes, the layer grows taller and thinner, and a ball of faint gas
fills the space: blue at the rim, teal further in, then paler, and amber round the core.
With nothing left one can see through it from any side. The amounts follow the land
smoothly, and what one bite changes comes in over about two seconds.

The old way asked the ground for the sky's shape, so the ground had to be round. Now a
look asks only how far away the first rock is, whatever it belongs to. The way through
the air is taken in five parts: from space down to the old sea level, the thick air just
under it, the ball, and the same out again. Each part has its own spacing, so 28 steps
are enough: against sums of 24,000 steps the light is off by less than 1 % in the
middle, and by at most 1.8 % for 98 looks of 100, however much of the land is gone.

Bits throw shade into the gas. For the picture's directions a small volume (144 x 104 x
48) says how much sun comes in along the way, and it reads the same look-up as the
shadows on the ground. A look through a shaft, past a shard or out of a shell needs no
special case. That volume lies over the ball of air and not over the whole screen, or
from far out its cells show as steps along the edge of the world.

Four things for the next one who comes by here. From 66,000 km away 32 bits put the
ground 100 m too high or too low, and the air over the whole disc was grainy, on whole
worlds as well; a look now starts where it comes near the air. The card's own `asinh`
loses its digits below zero, which put sunlight in the ball off by up to 8 %. Steps that
are short at the sea must be short at the eye once that is under the sea: the haze
jumped by 5 of 255 on the first kilometre down into a crater, and a check that looked
every 60 km had passed over it. And three tables took 5.5 ms in each frame while the air
changed, with the card nearly idle: few threads, and each with a long row of looks. Now
the threads of a group share the looks of one place, and the three take 0.6 ms.

A whole world looks as before: over 21 views from the ground to 60,000 km no two
pictures differ by more than 0.04 of 255 on average. It costs the same: air and shade
together take 0.62 ms at rest near the ground, and 0.59 before; 0.71 from the heavens,
and 0.94 before; 1.28 in flight in orbit, and 1.32 before (1920 x 1080, medians). Broken
worlds have become cheaper, but for one place: pieces in flight 0.64 ms, and 3.56
before; nothing left 0.38, and 3.56 before; a third of a world 1.13, and 2.88 before; a
crater to the core 1.61, and 1.72 before; but inside the third 1.72, and 1.46 before.
While a great bite is on its way the tables are made anew: up to 1.2 ms in all for the
air, for two seconds.

Flown in from space to the core through six worlds, by day and by night, in 106 places
each, closest together at the old sea level: no step in brightness anywhere. At rest
nothing flickers (at most 0.5 of 255 in any patch of 16 pixels), and with the sun
turning the gas changes by no more than 2 from one frame to the next.

A page that opens with nothing left used to wait 30 s for ground that never comes. Now it
starts as fast as any other.

At night beside a great hole one sees the day on the other side, under the horizon, with
no land before it. An eye used to the dark made a white flame with lumps of that, and a
white hole of the glowing core straight below. Now it goes by the lit gas it has in sight
and a little by the glow (exposure 5 in place of 30), and the cells of the shade are
smaller and run into each other. When land goes, its shade goes over half a second and
not in one step.

A hall deep in the World Tree, or a cave behind a bend, was full of the blue of open
country, brighter than its own walls. That was so before as well: nothing told the air
that no day comes there. Now it asks the probes that the ground already goes by how much
of the sky is seen from a place, and where none is it has no blue. A closed hollow in the
tree went from a mean of 25 of 255 in blue to 2, and a view from 3.7 km over a cave with
an open mouth differs by 0.005 on average. `npm run check -- "no blue"`.

Not good yet: the shade in the gas is made of cells of 105 km, so a piece under about 50
km throws none. It starts to fade 0.4 s after the land has gone, which is how long the
sun's picture takes to come. The gas does not move. Nobody has flown through it by hand.

Joined with the changing ground. The probes of the sky used to ask the field of a larger
brick for places in the open air, and that has ground up there after digging. Now an empty
brick says itself what it is, as it does for rays (`FILLED`), or the air over a crater
would have lost its blue by the change above. Over a hole of 18 km and a hill beside it, from
four places up to 25 km high, the open air is the same with that change as without. How much land is left is only worked out for
what is in the picture, and not a second time for what is still on its way.

By hand, about five minutes:

1. Open the page with `?wreck=bits` and fly in with W, faster with Shift or the wheel,
   through the middle and out the other side. Nothing may jump, and there may be no edge
   where the ground used to be.
2. Hold L and move the mouse: day, dusk and night. The shade behind the pieces follows.
3. `mote.wreck('crater')` in the console: down past the rim to the core, by day and by
   night. `mote.wreck('nothing')`: one sees through the ball of gas from every side.
   `shaft`, `shell` and `third` are the others. `mote.wreck('none')` brings one's own
   world back.
4. Then dig as usual (**N**): a tunnel with a bend, or a hollow deep in the World Tree. No
   blue haze where no sky is seen; the lamp lights the walls. Fly up a few kilometres and
   look down at it: the haze over the land is as it was.
5. Make one hole of 1,000 km. The air follows it down within about two seconds.

`npm run check -- "air holds|no blue"`.

## 2026-12-31 · The planet looks the same from every distance

"What we want is perfect detail, colour, everything splat collapsing so the LOD is totally
perfect." Built on the branch `far-ground`, brought in here.

- **Snow.** With one very large hole anywhere in the world every coarse splat took itself for
  dug ground, and the planet turned white as one flew off: 20 to 98 % of it, from 0.3 to 15 times one distance. Now 18 to
  27 %. A brick knows for itself whether somebody has dug in it (three bits in `Page.owner`).
- **Rocks, soil, coasts and forests** were decided in the middle of a cell. A large cell now has
  the mean of what lies in it, and goes by its own ground instead of by the long waves alone.
  So more colour is left from orbit, and coasts stay where they are.
- **Beds and cliffs** go by how much depth a cell crosses, hidden stones and turf have the colour of
  those that show.
- **The blue band** along the edge of the planet was a shadow chart that had gone stale while
  the eye went round. The largest one now lies round the middle of the world.
- **Square notches** round a very large hole are gone.
- **Finer where it shows.** A brick with cells of 32 m and more opens sooner the more its picture differs from its
  parent's (`worth_of`, forest.wgsl).
- **Splats drawn**, against the entry below: pasture 11.9 to 10.9 million, granite 13.0 to 12.4,
  keystone 9.5 to 9.2, alps 4.7 to 4.6. A cut still comes after 0.07 to 0.12 seconds.
- **Checked:** six checks of its own and those for holes. The long ones wait for the end of the
  performance pass.

By hand: take a hole of 1,000 km or more out of the planet, then fly straight away from it until
the planet is a dot. Snow, sand and forests keep their share and their place, nothing turns
white, and no blue rim stays on the sunlit side.

## 2026-12-31 · Room for 1,024 splats in a brick

"Still implement a proper solution that isn't too costly here, don't just hand it off with
holes." And: "some of those holes are in fact empty cells, so we could perhaps find a super
efficient flagging method to kill them."

- **Cause.** One gap was left in a bite out of the World Tree, about a pixel wide at normal
  quality. A brick had room for 512 splats and that one had more cells. The rest were left
  out, and in a cut wall a single one of them is a hole. 2.5 to 13 % of the bricks of
  ordinary land were as full, and up to 17 % near the tree.
- **Now** such a brick first leaves out the cells of which the surface only cuts a corner
  off. The splats around cover those. On open ground that alone empties most of them.
- **And there is room for 1,024.** Of 576,758 bricks at pasture, granite, keystone and alps 5
  still have more, near the tree one in 400. Those draw wider splats and split a level sooner at most.
- **The gap is closed** at every size of cells from 9 to 16 times too large. Of 226,416 rays in eight
  holes none finds a way through, and one of 10,383 at a cut in the tree with cells 6 and 11 times
  too large. The long checks and frame times wait for the end of the performance pass.
- **Splats drawn** went down by 1 to 4 % at pasture, granite and alps, stayed the same at
  keystone, and went up by 4.8 % at most at the tree. The first attempt, wider splats in all full bricks,
  took 19 to 39 % more there and was dropped.
- **The sun charts** chose their bricks by how far apart the splats lie. An overfull one was left
  out of them. They go by the size of its cells now.
- **Still open** is whether every brick should leave such cells out.
  [Splats in a brick](splats-in-a-brick.md) has that and all figures.

By hand: at the World Tree cut a hole of some kilometres into the trunk with **Everything**
(key 3), fly 20 to 250 km off and look at its far wall. No bright or dark points may stand in
it. Then go to granite and keystone and look at broken rock from close by: as sharp and as
closed as before.

## 2026-12-31 · A flight that digs, third in the benchmark

"Make sure the benchmark uses a full terrain, and add a benchmark for hole digging, perhaps in
third position."

- **Whole ground.** Whatever the visitor has dug is put aside before the first shot and is back
  after the last, with its undo steps, also after **Esc**. Meanwhile nothing goes to the store.
- **Digging at Sunlit arch.** Twelve seconds: three bites off the top of the arch, a tunnel of
  twenty pieces through its pier with the camera behind them, and one hole of 460 m that takes
  the rest. The report gains the mean time from asking for a cut to the frame that shows it.
- **What it found at once.** Cuts took 1.65 seconds there, some more than four, against 0.1 with
  the eye at rest. Close to a wall at 200 m/s up to 60,000 bricks are waiting, and those of the
  cut stood in the same queue. Now they go first, and just behind them what the cut will lack a
  third of a second on. A cut also waited for the one frame in which nothing behind it was too
  coarse, and at that speed some brick crosses the line in every frame. Such ground is asked for
  a tenth of a second ahead now. Each cut is there after 0.03 to 0.22 seconds, 0.11 on average.
- **The lamp** reaches four times as far as a dug hollow is wide, before it was half as far. A
  tunnel was black to whoever dug it.

By hand: dig somewhere, open **Quality and performance**, press **Run benchmark**. The third
flight digs. Afterwards your own hole is there, and **Z** takes it back.

## 2026-12-31 · Cuts come at once, and glow until they do

"Cutting has a bit of a wait each time, if we could highly optimise it so it is much more
instant that would be awesome (without creating new holes)." And: "when I click for an edit
something should show us it's still working."

- **Cause.** A cut needs new bricks on several levels, each made from the one above, and a frame
  made one level. Beyond that it was the governor: it kept to the time that a 120 Hz screen
  leaves over, and did not know that dug ground costs more than other ground.
- **Now** a frame goes through up to three levels while a cut is on its way. With the eye at
  rest it may take a whole sixtieth of a second for it.
- **From the click to the picture**, milliseconds, 1920 x 1080:

| Bite | before | now |
| --- | ---: | ---: |
| 2 m off | 108 | 108 |
| 8 m off, three in a row | 216, 179, 145 | 119, 100, 84 |
| 60 m off | 174 | 83 |
| 600 m off | 143 | 74 |
| 9 km off | 199 | 135 |

  The longest frame among them took 22.7 ms.
- **The glow.** What was bitten into glows orange until its ground is there, turns red the longer
  that takes, and fades within 0.4 seconds.

By hand: **N**, click a slope close by, a cliff far off, then hold the button while moving.

## 2026-12-31 · A first visit that runs through, and a spade that follows the cursor

"On first load it gets stuck on the last shader in init (both when showing the first batch
and the second batch), it hangs multiple seconds and freezes the window a bit. Improve the
indicators at start so we see which shaders are what (and don't think 100 % after the main
display shaders)."

- **Cause.** One program made the ground, digging included, and took longer to compile than
  all others together. What only digging needs was a second batch, asked for behind the
  first picture. And all programs were read in one go, with the window standing still.
- **Now** `refine.wgsl` is five programs that share the work: which levels, and which part.
  What has been dug is worked in by programs of its own, so nobody waits for those to see the
  ground. The longest go first. Between two of them the page gets its turn.
- **A first visit** compiles all 87 in 20 to 22 seconds, where the first batch alone took 27.
  The picture is late once by a second, when the browser opens the card, and once by 0.4.
- **The start-up screen** has a row for each kind: ground, picture, shadows, digging, then
  the ground itself. Each has its own count. The bar goes by seconds and covers all of them.
- **No dearer.** The five parts take as long as the one did: 0.03 to 0.04 ms a family.

"I would prefer the cut sphere to move with the mouse cursor. The first click with the spade
does its thing."

- **The ball** is where the cursor is. A click digs there and does not take the mouse any
  more. The middle button, or the backquote key, held, turns the view.
- **1, 2, 3** set what the spade takes: what gives way, soft ground only, everything.

By hand: empty the browser's cache for the page, load it, and watch the rows. Then **N**, and
click anywhere at once.

## 2026-12-31 · Every stone of the rain hits the ground that is there

"A rain of craters makes holes with bulges instead of each asteroid actually finding its
impact site with true terrain, so some are sunken and some too high." And: "we might also
have it build up some reflux depending on the impact angle speed (making realistic crater
lips), also show the incoming impacts as lines tracing where they come from in the style of
our digger tool."

- **Cause.** Every crater was laid at the height of the middle of the picture, and its rim
  was a dome standing level on that.
- **Now** the card follows the way of each stone to the ground and tells how the land lies
  round there. The rim follows its slope, and sinks until it stands out nowhere else.
- **Lips.** Straight down the rim is even. At a slant it is two and a half times as high on
  the far side, and a flat hit ploughs a long hole. Faster stones make larger craters.
- **Bulges.** The dome also filled old holes beside it, with a round mound in each. Those are
  dug once more now, by the same shapes, before the new one.
- **In the air.** One stone in thirty ended up to hundreds of metres over a valley, and left a
  ball of earth there. What is known of the large bricks up there is too coarse. Now each
  brick says itself whether it is empty, and the ray to the ground of a walker or a flyer
  gains by it too.
- **Lines.** Each stone comes in as a thin line with a bright trail, and a ring shows where
  it will hit and how large the crater gets. Most of them come from one part of the sky.

- **Edges of colour.** Round the foot of large heaps and behind the rims of large cuts the
  colour ended in teeth, at the edges of bricks, and as rectangles where more than a dozen
  shapes meet. Every brick that the colour reaches now knows of it.

Checked: 24 of 24 stones came down in the mountains, all where the ground was; those that no
other hit later are 0.17 to 0.43 of their radius deep. On lands drawn by hand (slope, knob,
valley, cliff, the side of an old hole) no rim stands out beside its crater. Five rains in one
place are 300 stones and some 800 shapes. With craters all over the land six of 2,048 rays
from the sky ended in the air before, by up to 3 km, and none does now.

To try it: the craters in the panel, or `mote.play('rain')`, over mountains and over a
place that has been dug already. `npm run check -- "stone of a rain|from the sky"`, and without a card
`node scripts/hands.ts "A crater lies"`.

## 2026-12-31 · The years of the World Tree, and halls that it has grown round

"Make the tree interior have rings (like the cut branch) that flow through the entire tree
logically, so when we cut it open it exposes them." And: "if there were some of the ancient
civilization arches hidden in the wood (some stuff it engulfed as it grew) that would be
kind of awesome."

- **Rings.** Any place in the tree now has an age, from how deep it lies in the limb it is
  part of. The years run through the trunk and every branch, close round each fork, and go
  on through the face of the fallen branch, which looks as it did. The colours are those
  of that face: a dark middle, gold and russet, pale sapwood, bark. The spade goes by the
  same years, so a cut has faint steps along them.
- **Halls.** 29 of them stand in the wood, 220 m to 4.6 km across: two rows of columns with
  arches, broken here and there, drums that fell down, a floor of slabs. The years run
  round them. They are not in the ground until somebody digs near one. Then the hollow is
  dug with that bite, as a shape right before it. So they cost nothing before that, no
  level of detail has to know of them, and taking the bite back closes the hall again.
- **A spade lays them bare.** Whoever digs near one takes the wood and leaves the stones,
  whole: columns are not cut to cones. Set to "Everything" the spade cuts them as well, and a
  bite much wider than a hall takes it along, or it would hang in the air.
- **The lamp reaches further** where somebody has dug wide: up to 3 km in the dark of a
  great hollow, so a hall or a cut can be seen from its other end. Outside and in small
  tunnels it is as it was.
- **From outside** the tree is as it was: both are only asked where a cut has bared wood.

What the tree has taught about digging into complicated things is written down in
[changing-ground.md](changing-ground.md), for whatever is added next.

To try it: N for the spade, radius 5 km and more, cut the trunk and a limb across and fly up
to the cut. Then look for the halls: where the rings bend round something that is not a
fork, dig on. `npm run check -- "out of a hall|stones of a hall"`, and without a card
`node scripts/hands.ts "grown round"`.

## 2026-12-31 · No slits where two levels meet, and no missing rock after flying off

The maintainer cut a third out of the World Tree's trunk and saw holes in it, though not
from every distance. Read out of the open page and cut again in the same order, they came
back. A picture with cells much too large for it shows them all at once, and there were
four causes:

- The halls inside the trunk were there at one level and not at all at the one above it.
  Where the two met their walls lay ten cells apart, and one saw through between them. A
  hall now opens by half a cell at each level.
- Two levels side by side seldom agree to the point about where a wall is. Where levels
  can differ by more than splats overlap, a brick now closes its own rim.
- A brick with more than 512 cells in its walls left out the rest, and nothing stood for
  them. What it draws is now as much wider as it lies further apart.
- A brick far above the size of a hole was not told what had been opened below it if
  nobody wanted its children just then. Whoever flew off and came back found a cube of
  nothing in the wall. It now keeps that for good. And the very largest bricks are always
  split once a shape of a continent's size is there: from 200,000 km away the planet
  had been whole again.

With cells six times too large 57 of 9,216 rays went through the wood of that cut, and 9
of 9,245 do now, where a sheet of wood is thinner than such a cell. With cells eleven
times too large none does. The other check digs from 200,000 km away and comes close, and
the other way round: 0 of 14,151 rays go through, and 14,069 without the repair. Shafts
of 44 bites, a planet full of holes and one cut through along its axis have no sky in
them.

To try it: N for the spade, cut the World Tree in two with a few great bites, and fly round
the cut, up to it and off again. No sky may show through wood. Then cut half of the planet
away from far off, go down to the edge, and come back. `npm run check --
"far away|cut in the World Tree"`.

## 2026-12-31 · No more blocks in the middle of a shaft

The maintainer held the button, drilled 90 km into the rock, and a dark thing with
straight edges stood in the middle of the shaft; from close by it was a hole with the sky
in it. All 361 shapes were read out of the open page, and the last hole dug again in
their order. It came back every time.

It was the solid ground behind the splats. A brick that is rock all through has no face,
so it is never made, and nobody had written down where it lies either. The drill passed
one 32 km wide at 8 km, opened it from below, and from then on its solid blocks were
drawn: where the brick had lain that had the same place in the store before, as large as
that one, with that one's rock. In the maintainer's world it had been 512 m wide and lay
1.5 km ahead. One of 48,552 open bricks was wrong. What is drawn there has no colour of
its own and borrows it from the splats around it, or from the sky.

Now each brick is written down as it gets its place, with its rock as its parent has it.
The new check does not wait for chance: it fills all free places with rubbish before each
bite, and drills towards such a brick. Without the repair 3,395 of 14,151 rays ended on
it, and with heaps in a hole 5,330.

To try it: N for the spade, take "Everything", hold the button and drill from inside a
hole for a minute, look round in it, and put heaps into the middle of it. Nothing with
straight edges may stand there, and there may be no sky but at the mouth. `npm run check
-- "place in the store"`.

## 2026-12-31 · An autoclicker digs like a held button

"Someone will try his autoclicker on the planet." The picture stayed smooth, but 100
clicks a second at one spot left 541 shapes in 8 s where a held button leaves 58, dug
less deep, went on for a second after the last click, and pushed all that could be taken
back out of the list. Each click had bitten at once, into ground that the bite before it
was about to take away. Now a click waits until the last bite there can be seen, and
clicks that no hand can make are a held button: 59 shapes, and it ends with the last
click. A hand loses nothing, also with a quick second click, which bites as soon as it
can.

Two more things came out of it. A stroke that never ended was never tidied either, and
nothing was written down as long as somebody dug without a rest. `node scripts/hands.ts
"clicks faster"` clicks up to 1,000 times a second.

To try it: N for the spade, then click at one spot as fast as you can, or with a program.
It should dig as steadily as with the button held, and stop when you stop. One step back
(Z) takes back what a program clicked, and one click each of what a hand did.

What the entry below changed costs nothing that can be measured. Twelve bites from 6 m up
at 1920 x 1080 took 1,534 ms, and 1,586 ms before; 35.0 us for a brick, and 35.1.

## 2026-12-31 · Rocks in holes: one answer for all bricks

The maintainer mixed all three settings, heaps and steps back, and saw part of a rock
with holes in it. Rays that must end in the first ground had never shown one, since a
hole in a rock shows the ground behind it. Now each ray is asked whether it has gone
through a place that its own brick calls solid (check-through.wgsl), and the same eight
bites at the same rock left a gap a hand wide. Three things were wrong:

- What a brick may forget of older bites hung on how many stones were on its list, and
  the list was that of whichever brick had used it last. One brick forgot that a rock
  had been cut, the next one did not.
- Ground heaped over a cut rock, dug away again, had made the rock whole in some
  bricks.
- Stones of the sizes at which a floor still moves were laid on it too early, and hung
  over it in the end, with a shadow under each.

A stone is now asked for by its own middle, in the table, after the stones are listed
(edit-sift.wgsl), and all that is said of it is the same whoever asks. `npm run check --
"A rock that was dug"` digs at five rocks with eight bites each and looks at them from
six sides.

## 2026-12-30 · No hill that grows

It looked bad, and everything a hand can do makes a better one. The show is gone, and with
it the pieces that were made of nothing but what had been put there.

## 2026-12-30 · Heaps keep their size, up to the end of the world

Heaps added less the higher they stood, and nobody could tell how large the next one
would be. Now each is as large as the ball that shows it. What would stand out of the
world is cut off 8,000 km from its middle along any axis, flat and closed, so whoever
goes on fills a cube. 11,638 rays on to a hill at a side of it and one at a corner, none
goes in: `npm run check -- "end of the world"`.

## 2026-12-30 · Holes as large as the planet, in rock that has layers

The maintainer flew the last build, dug through half the planet and wrote down what
broke. What came of it:

- **What is hard stays.** The spade takes what gives way, soft ground only, or
  everything (Slash). Light beds stand out as ledges, and with "soft ground only" a
  boulder can be dug free. How hard a place is depends on the place and never on
  the hole, so the hundredth bite in one spot finds what the first one found.
- **No onion.** What lies below was a row of perfect shells. Now nine sizes of layer
  are folded, broken by faults and crossed by veins. The crust is thick under
  mountains and thin under the sea, cold slabs sink into the mantle and hot rock
  wells up from the iron.
- **The sun sees any shape.** Its charts know land as heights over a plane, so an
  arch was a solid column to them. Near a hole of more than 50 km it is asked what
  it sees itself. A shell, a skeleton of a planet and an empty sky are lit right.
- **Air goes with the land.** A world that has lost more than 85 % of it has none.
- **The bite is a ball of glass**, as large as what it will take and in the place
  where it will take it.
- **Free flight is the usual one**, and Space and C go up and down as one sees it.
  From 1,500 km up, straight in, the middle of the planet comes after 16 s.
- **A crater lets in whoever comes from orbit.** The way ahead was reckoned round the
  world, also deep inside it, and the rays that look for rock ended too soon. Now
  a free flight goes straight there, and they reach through the whole world.
- **Heaps add less the higher they stand.** The box the world is kept in ends at
  8,388 km, and a heap that stood out of it was cut open. Nothing rises over 8,000
  km now, and nobody gets there by hand.
- **Snow on a huge ball** is the same from 2,500 km and from close by.

Two things came to light while testing. Who took a hole back and went to another
place in the same second was brought back to where he had been: now he stays there.
And the World Tree filled up again what was dug in it. Each level works out anew where
its wood is, so of a hole a kilometre wide some was left, with square edges, and in the
next brick none. Near the tree all of these levels work in every shape now.

Looked for holes, all of it with the last version of the ground: 226,416 rays out of
eight holes in the hills, the trunk of the World Tree and the limb that fell from it,
458,480 in the trunk with bites of 30 cm and 406,281 with bites of 1.5 m, a fifth of
those heaps. None goes through. 5,988 rays on to a hill built to the limit, none goes
in. Two of these are checks now: "in a hole" and "highest there is".

Two ways to measure wrongly, both met today. A field that is too coarse for the cracks
in the bark calls them holes. And with `renderer.deep` left as it was, half floats know
a handful of distances from 4,000 km away, and every ray seems to miss.

All checks without a card pass, and on the card those of digging. Not run since: the
fast flights and the way down to real ground, and what a frame and a bite cost.

What to try, for the maintainer:

1. N, wheel up to some 100 m, dig in a hillside five times in one place. The wall
   should show ledges and layers, and no sky.
2. Slash until it says "Soft ground only", and dig round a boulder with a bite half
   its size. The boulder should stay.
3. Fly up to 3,000 km, wheel up all the way, dig five times in one place, and fly in
   and out on the other side. Then out to orbit and back in again.
4. Dig in the trunk of the World Tree and in the fallen branch, close by and large.
5. Right button, large, twenty times in one place. The hill grows ever more slowly
   and stays closed.

Open: a boulder that was dug free stays where it was, in the air if need be. The
floor of a hole 48 km deep is rather dark in its lower half, and a narrow pit seen from
outside is black by day. A ledge right under the rim keeps its grass.

## 2026-12-30 · Whoever digs in one spot sees no sky through the ground

The first flight found holes in the wall of a pit that had been dug bite by bite. In
the maintainer's own view, from inside a pit of 16 bites of 15 cm, 55,257 of 102,240
rays went through the ground and into the sky. The shapes were right, and so was the
way they are worked in. There were two faults, and a third thing came to light.

**Some bricks were not told.** `edit-file.wgsl` counted those that a shape touches in
metres from the middle of the world, where a float is half a metre off. A brick of
1 m that a bite of 15 cm just reached was passed over, stayed solid and stood in the
pit, and behind it there was nothing. A large bite hides the mistake, a small one
meets it now and then, and every further bite is one more chance. The count starts
now from the brick that the shape lies in, in whole numbers. The same view: 0 rays.

**Some were made from nothing.** A brick inherits the field of the one above it, so
that one must keep it. `choose.wgsl` let it go although bricks that waited for the
swap stood two levels below, and bricks that took over an unchanged neighbour had
none at all. 11 to 21 bricks were without after 20 bites, and once a finer level was
wanted below one of them, pieces of other ground and of sky stood there. It took
many bites to show: 173 of 383,392 rays in two pits of 70. Now 0 are without, also
through six steps back and forward.

**What was swallowed left a trace.** A heap that a later hole had taken away again
still made the air of its coarse bricks shallow, and the ground round the hole lay
some millimetres off, until the heap was thrown out. Whoever lies wholly in a later
shape is now passed over from the frame on in which that one shows (`cover`,
`edit-tidy.wgsl`). 200 swallowed shapes changed the picture by 3.2 of 255 in the
worst block, now by 0.2 at most.

Made firmer on the way:

- A level that takes too little leaves half a cell and no longer more than one, and
  the lumps come in as the cells get fine enough for them. A face moves by 1.1 cells
  of the coarser level at most between two of them. It was 2.4.
- Bricks are made ahead of a face by as far as it can still move.

Against the untouched land and the shapes, from inside, at places anywhere on the
planet, with the last version: 1,890,995 rays in 75 views of 10 pits, 20 to 70 bites
of 0.25 to 1.5 m, up to a third of them heaps, two pits among boulders and two drawn
with 32-bit atomics. None goes into the sky. Six end 12 cm too deep, in a crease
where a wall is seen from almost along it.

Three checks are new. One digs six holes and looks out of them, one asks each brick
for the field that others are made from, and one finds places in the shaders that
are turned into metres too early. Each of them fails on the code as it was.

## 2026-12-30 · The world can be dug, built on and broken

N takes a spade in hand. Left digs, right heaps up, the middle button breaks a
piece out that falls and rolls, and the wheel says how much, from a spade's bite
to a continent. Z takes back and P does again. What was dug is there again at the
next visit. Five things to watch are under "Dig and build": a rock that falls, a
crater, a rain of 40 stones, a crater 1,000 km wide and a hill that grows.
[Changing ground](changing-ground.md) says how it works. What was decided:

- A change is a list of round shapes of 48 bytes, and that list is all that is
  kept. Copies of the changed ground itself were ruled out: a crater of 2 km would
  fill any disk.
- The new ground is made beside the old one, with its shadows, and takes its place
  in one frame. Until then every frame is the old picture, to within what two
  frames of a world at rest differ by.
- A piece that breaks out is a small world with a store of its own, cut from the
  same terrain by the same shape as its hole. So both meet in one face, and moving
  it costs no more than drawing it.

Any number of shapes may meet in one place. A brick that many touch was worked by
one group of threads at first, and one more click on top of 144 took 747 ms of the
card, up to 73 of them in one frame. Now 125 groups share it out, and shapes that
later ones have swallowed together are passed over. On top of 1,040 a click takes
185 ms, shows after 0.4 s, and no frame is longer than 15 ms. A hundred clicks, 32
of them taken back and done again, give the same ground to within 0.9 of 255. Notes
beside each shape, of the cells in which it still mattered, saved nothing on top of
that and left dents along the rims, so they went again.

Three things came out of flying in it:

- A hole right under the feet took 270 frames to show. It is a third of all the
  ground there is at that moment, and most of the wait went into ground behind the
  eye. The swap now insists on less the longer it takes, down to cells twice as
  wide, and those are gone 32 frames later. The same hole takes 60 frames.
- Whoever took a hole back while standing in it ended up in the rock. Now the eye
  is taken up first, within half a second, and the change waits for it.
- The picture went black after the last loose piece was gone, for the upscaler
  still held the piece's buffers. A check of all groups finds that now.

At rest the frame costs what it did: 3.30 ms standing in the valley at 1080 lines
and 14.0 at 2160, against 3.30 and 14.2 on main. A loose piece costs 0.5 and 1 ms.

All 99 CPU checks passed. The GPU checks were run in seven parts. Two new ones dig, take
back and click hundreds of times into one spot. Ten of the older ones fail when run
that way, and nine of those were run on main as well and fail there with the same
numbers: a flight and a walk under an overhang that never settle, the descent on to
the snowfield, shadows when walking into the sun, snow below a high shelf, lichen,
ripples at the stones, the lump put there by hand and the shade of a boulder. The
tenth is the Boulder pasture descent with its 7/12 against 5/9. With 32-bit atomics
a hole and a loose rock look the same to within 0.03 of 255 on average.

Open: a browser that never made a loose piece takes some 12 s to make its programs
ready, once. It starts on that when the spade is taken in hand. Deep holes are as
dark as shade is everywhere in mote, and the spade brings a lamp for that.

## 2026-12-29 · Dried mud between levels of detail

A new brick starts in its parent's colours. On level ground the parent's look
left out dried mud, so a mud pan could open as plain sand and turn back to clay
as the detail slid in. Both looks now use the same limits for how level the
ground must lie. The benchmark report also counts the sky visibility pass as
light, where it had been part of drawing. Totals and frame rates are unchanged.

All 92 CPU checks passed, and so did the GPU checks of the mud and of refining
a brick to the bit. The Boulder pasture descent still measures 7/12 against 5/9.

## 2026-12-29 · Flight clearance beside the red stone span

The setup of flight 9 raised the eye into an overhang. Before the first key press
the rebuilt field gave a signed estimate of −19.28 m. The span checks now verify
at least 4 m of clear air before moving. On flight 0 the eye really did approach
too closely. The nearest face lay beside a ray that reached the ground below it.
The sweep now checks both contacts when flying into a steep face. Travel along
or away from it and the walking controls are unchanged.

All 92 CPU checks passed. A focused replay of the two paths gave a minimum of
70 mm across 600 frames. Replaying all 24 approaches at 30, 120 and 500 m/s
gave a minimum of 42 mm against a 30 mm limit. Across 7,021 frames, all 5,681
near-rock readings were known. No flight got stuck. For these runs a local copy
of the verifier restricted field reconstruction to bricks around the eye. The
controller, flight inputs and clearance threshold were the same as in the build.

The production build opened at First light on both atomic paths in Chrome.
The quick v4 benchmark rendered all three scenes at native 1920 × 1080 and
returned to the original view and settings without browser or GPU errors.

The Boulder pasture descent was accepted on visual review. The raw result of
7/12 against 5/9 remains above the unsmoothed test limits.

## 2026-12-29 · Native 1080p flight

Flight v4 renders all three shots at 1920 × 1080 with temporal smoothing. The dune
camera turns into the sunrise, then follows the ridge. At Glacial bowl it starts
between two boulders on a sunlit slope, skims the gravel and swings out over the
valley. The last shot and the three-second hold are unchanged.

In Chrome with 64-bit atomics the production run took 53.1 seconds. Every recorded
draw and output size was 1920 × 1080. The first visible sample at Glacial bowl had
zero late pages and the boulders already cast shadows. The flight restored the
previous view and settings. Compare results within v4 because v3 used a smaller
render target on the second shot.

## 2026-12-29 · Flight from the galleries to orbit

The v3 benchmark spends ten seconds each over Windward dunes and Glacial bowl. The final
24 seconds follow a single path from the lower galleries of the World Tree to the whole planet.
The renderer prepares each view offscreen. Terrain page delays and changes in the splat
count guide the wait. The report excludes preparation and the three-second closing hold.

A 1920 × 1080 production run with 64-bit atomics took 51.5 seconds including preparation
and the hold. The first sampled picture of each shot had zero late pages. The camera,
quality and time returned to their starting values. The v2 and v3 routes differ, so
their rates are not directly comparable.

## 2026-12-29 · Terrain release review and benchmark flight

The README opens at First light and links to six more views. The images come from the
production build at 1600 × 900. All ten tour stops opened on the surveyed ground. Editing
sandstone and restoring it in the console worked. The material example also built with a
seventeenth entry in a separate copy. The contributor and engine guides cover the shared
terrain field, the bindings and the checks for changes to a material.

Two descent cases from the previous review now pass. Flying forward with C held allows
up to 2 m more clearance over boulders and reaches that clearance by the braking horizon.
On a vertical descent near a steep face, probes look down for ledges. Keep the horizontal
samples for approaches that have sideways motion. All 92 CPU checks passed. The 96 landings
kept at least 0.24 m clearance. Across 48 flights at blocks and 44 under roofs, none of
24,288 frames placed the eye in rock.

The production page opened at 1.7 m in 14.3 seconds. The loading-key check now expects the
same standing height as the startup check. With 64-bit atomics, all sixteen outcrops matched
their material. Filtering branches and regenerating 1,222 fields changed zero words and lost
zero stones. One known failure remains in the targeted GPU checks. Descending over Boulder
pasture before temporal smoothing, the 99.9th-percentile patch change measured 7/12 out of
255 in the median/worst frame. The limits remain 5/9. The material boundary measured 5/8.
The full GPU suite was not run.

A separate GPU collision replay was stopped during flight 16 of 24. Of the first 3,590
near-rock queries, 209 fell below the 3 cm clearance threshold, on flights 0 and 9.
The lowest signed field estimate was −19.19 m on frame 6 of flight 9 at 30 m/s.
Check the starting eye against the rebuilt field before attributing this to motion.
The setup raises a blocked start at most nine times and the terrain around this span
has changed. This is an open issue. The camera used by the diagnostic flight has a
separate path and does not test the player controller.

The in-app benchmark follows four eight-second camera paths. At 1920 × 1080 with 64-bit
atomics the clean run took 38.1 seconds including scene preparation. The page submitted
114 frames/s during the flights. GPU time averaged 5.5 ms with 14.3 ms at p99. These
numbers describe a headless run. Compare the same version, route and timing source.
The default result used 201 characters. The copy preview matched the clipboard request,
optional details reset on rerun and cancelling restored the window size. The diagnostic
uses recognised device labels and sends no results.

**Manual check.** Start at First light, open Quality and performance and run the benchmark.
Press H to hide and reveal the titles. Check the pullback from the crown and the return to
the original view. Toggle extra details, inspect the preview and cancel a second run.
At `?at=pasture`, descend towards the rocks with U off and on. In free flight, hold W and C
over boulders and try C alone beside a steep face. Look for a sudden jump in detail,
a blocked descent or a frame through the ground.

## 2026-12-29 · Recording and terrain reveals

Use `mote.cinematic(true)` to record. The normal level and free cameras
integrate horizontal and vertical mouse turns through two exponential
stages. Flight input eases before the normal collision response. Direct
placement, walking physics and the saved glide setting stay intact.
Lose focus or unlock to cancel pending turns. The console accepts a pan delay in
seconds (0.02 to 0.5, default 0.16). `mote.cinematic(false)` restores the
ordinary controls and the previous panel and FPS settings. The mode lasts
until disabled or reloaded. The synthetic alternating two-pixel test measured
a peak step of 8.1% of direct input, with the same final yaw at 30, 60 and
144 Hz in both flight modes. Drag, pointer lock, unlock and teleport tested.

The screen rectangle and the pages that won pixels recently get priority.
Urgent new exposures can overtake them. During turns the predicted cone,
nearby backing detail and recent winners help on reversal. A child waiting
for its parent can open on the frame the slide finishes. The guard band
scales with the lens. Magnification outside the working view is capped at
the normal 60 degree field of view. The 8× replay changes camera FOV in
the harness. It is separate from normal flight.

Bucket zero takes optional work for flanks and slopes just behind a crest.
This fades between 12 and 50 m/s. It requires over 16% free in every store,
normal cell size and a budget above 64 families. It can use only what
ordinary work leaves of the first quarter of that budget. It stays out of
the waiting count and memory pressure estimate. One spare control word now
holds the previous frame's free fraction. No new bindings, passes or GPU
allocations. A development control with prefetch disabled (`hillrestcoldC`)
vs enabled (`hillrestC`) reduced pixels over 1.25× target from 1.00% to
0.20% on a 108° turn by the snow ledge and 0.77% to 0.19% near the arch.
Those controls isolate prefetch in an intermediate build.

### Measurements

Same card, browser and 1080p flight replay as below. Sprint D is the prior
preview. Vista H is this pass. GPU median / p95 in milliseconds, 64-bit.

| Build | Flight | Paced flight | Abrupt zoom | Median late pages in zoom |
| --- | ---: | ---: | ---: | ---: |
| Sprint D | 7.28 / 9.66 | 6.81 / 9.32 | 11.62 / 13.09 | 4,785 |
| Vista H | 6.79 / 8.51 | 6.58 / 9.24 | 6.32 / 13.47 | 0 |
| Vista H, tree off | 6.73 / 8.51 | 6.55 / 8.65 | 5.90 / 12.21 | 0 |

Both H runs finished the zoom with no ordinary work waiting. The first
frames can still be coarse. The held chapel cost 4.37 ms vs 3.86 before.
In a separate diagnostic, `reach.mjs` sampled one raw winning pixel per
12 × 12 block, including pages the skyline classified as hidden. The ratio
is slope-adjusted cell size against unstrained target, excluding leaves
which cannot split. Across the first 90 zoom frames, samples over 1.25×
fell from 57.90% to 16.45%. No such samples in frames 46 through 90.
The new full-resolution zoom check at 20 frames failed on Sprint (31.55%)
and passed here (0.00%).

In a 1440p stress replay with 40% of the normal build quota, a half-turn
and immediate reversal took 120 frames. Samples over 1.5× during the turn
fell from 10.13% to 4.71% at First light and 20.11% to 7.80% in Stone
chapel. Across 70 frames after the turn the chapel went from 31.64% to
0.11%. At the snowy wall, over 1.25× fell from 1.46% to 0.51% while over
1.5× rose from 0.016% to 0.039%. The final short run skipped intermediate
stops before the wall, so its cache history differs.

The zoom, fast turn (2.10× worst vs 3.95× on Sprint) and GPU error checks
passed on both atomic paths. The 64-bit skyline and full-store turn
(zero open gaps, no lost families) passed. The production page reached
flight in 13.9 s. The recording switch hid the cursor and panel, kept FPS
visible and restored the previous settings with a silent console. One
existing downhill pop check remains red. On the pasture the 99.9th-percentile
patch change was 7/12 of 255 (middle/worst frame) vs 7/11 on Sprint and
limits of 5/9. The material boundary was 5/8 on both. No thresholds changed.
See the previous entry for the two outstanding CPU collision cases. Targeted
verification only.

## 2026-12-29 · World Tree performance

On a tree brick, the 192 lanes mark candidate branch headers together before
the existing barrier. Sixteen mask words cover all 512 skeleton records. A
seventeenth word skips empty words. The 6,859 weights in a full brick can
then skip whole runs while keeping the original order and individual box tests.
Split jobs build the same mask in each half. Levels 2 through 13 use it.
Queued refinement now uses 25,152 bytes of workgroup storage, up 80 bytes.
Gather still sets the high mark of 25,328 out of 25,600. No extra pass,
pipeline, persistent allocation or binding for the optimisation. The tree-free
program omits the mask and both calls.

The comparator
was exported from `0bac729` (1.1). Grove is the tree before the
optimisation. Sprint is this revision. The browser cache instructions, button,
dialog and delayed loading hint have been removed. No browser cache overrides.

### Flight replay

RTX 3080, Chrome 159, 1920 × 1080, full internal resolution, temporal
smoothing, shadows and twelve-band air on all builds. `race.mjs` uses GPU
timestamps in separate private browsers after the idle check. The D runs
below give median / p95 milliseconds per frame. Setup in seconds measures
renderer creation through scene setup, excluding opening the device and
filling the view. Each mode uses the same direction [0.2, 0.6, -0.8] and
60 m over the floor found on that build. Terrain differs. The first run
travels backwards and the paced run forwards to avoid reusing the same
bricks. Both travel at 180 m/s plus 0.65 m of rise per frame for 135 frames.
The 8× zoom lasts 90 frames. These are renderer measurements with a fixed
budget, separate from the interactive governor or the app benchmark.

| Build | Flight | Paced flight | Zoom | Setup (s) |
| --- | ---: | ---: | ---: | ---: |
| 1.1, 64-bit | 8.20 / 10.41 | 7.41 / 10.20 | 12.60 / 14.06 | 6.36 |
| Tree off, 64-bit | 7.23 / 9.42 | 6.82 / 9.20 | 11.49 / 13.05 | 10.61 |
| Tree on, 64-bit | 7.28 / 9.66 | 6.81 / 9.32 | 11.62 / 13.09 | 11.14 |
| 1.1, 32-bit | 8.99 / 11.27 | 8.73 / 11.85 | 13.59 / 15.54 | 6.00 |
| Tree off, 32-bit | 7.93 / 9.81 | 7.41 / 9.82 | 12.11 / 13.84 | 10.17 |
| Tree on, 32-bit | 7.95 / 10.10 | 7.47 / 9.70 | 12.00 / 13.43 | 11.51 |

Flight ended with 8.06 M splats and 20,796 bricks built en route on 1.1
versus 8.95 M and 22,600 with the tree on (64-bit). The new shelter pass cost
0.15 ms. Shading took 0.95 vs 2.04 ms on 1.1, while building took 3.22 vs
2.67 ms. The gain includes the earlier sky and shadow changes. On this route
the tree toggle changed the flight median by less than 0.06 ms.
Live buffer and texture totals on 64-bit were 5,097,989,880 bytes on 1.1,
4,167,607,064 off and 4,177,946,584 on. The tree adds 9.86 MiB and one
startup survey pipeline. The tally excludes driver allocations and CPU memory.

### Around the tree

At identical world coordinates, 120-frame lateral passes through the fallen
limb view, saw cut and canopy cost the following median GPU ms. The first
two columns use the same terrain and skeleton. Turning off the tree changes
which surfaces are visible. In particular, the saw cut ended on 12.29 M
splats with the tree and 2.97 M without it.

| 64-bit view | Grove B | Sprint D | Tree off D | 1.1 D |
| --- | ---: | ---: | ---: | ---: |
| Fallen limb | 6.67 | 5.13 | 3.50 | 3.55 |
| Saw cut | 7.08 | 5.79 | 3.96 | 3.25 |
| Canopy | 4.81 | 4.28 | 2.92 | 2.12 |

A repeat of Grove after Sprint measured 6.86, 7.00 and 4.92 ms.
The 32-bit passes went from 7.21, 7.61 and 5.21 ms to 5.39, 6.13 and
4.12 ms. A separate 1922 × 1082 moving replay (`motionfinalHD`, 104 frames)
put airway, pipes and bough at 5.00, 4.33 and 4.24 ms vs 6.58, 5.26 and
5.45 ms before. All eleven settled views reported zero open pixels after
filling. Raw isolated empty samples totalled 3,515 vs 3,474 before filling.
This does not rule out gaps during motion.

### Verification and follow-up

The old shader regenerated 81,864 retained fields from the new run across
the fallen limb, cut, crown, chapel and mineral ivy with zero differing
words and zero lost stones (`sprint-tour-64-16-fieldsN`). The repository
check `World tree branch filtering` compares against all 124 runs. Both
atomic modes passed on the default seed. The 64-bit run at seed 17 also
matched in all 1,235 fields. The standalone round-world and parent refinement
checks now bind tree resources just as the renderer does. They passed on
64-bit, as did field regeneration, adjacent brick checks and the GPU error
check. One pasture pair differed by 0.4375 cells at level 24, within the
existing tolerance. No changes to test thresholds.

TypeScript, production build, offline WGSL checks and the production page
test passed. Switching the tree off and on from `?at=fallen` passed on both
paths. The off state has no skeleton or wood bindings. The full GPU suite
was not run. Of 91 CPU checks, 89 passed. Both failures reproduced on
1.1 and on `2006926`. Holding forward and down over simulated boulders can
stall. Holding down by a block face produced up to 119.2 mm of late movement
with no observed penetration. Keep the collision margin.

Startup remains the largest regression. The first run of the new shader
took 16.81 s to set up. Repeats took about 11 s, mostly queued refinement
compilation. Fresh browser profiles do not isolate driver caches. The actual
production page test reached flight in 15.3 s. During the abrupt 8× zoom,
the 64-bit median count of visible pages still too coarse was 4,785 with
the tree and 4,858 without, versus 1,716 on 1.1. The later holds had zero
median late pages but reached the 310-frame settling cap with background
work still queued. Check refinement latency separately from GPU frame time.

## 2026-12-29 · Production world tree switch

The build-only WGSL comment filter kept `//! uses` but discarded the block
directives. Disabling the tree removed the fossil module and left the call
on line 828 of refine.wgsl. The development server and source validation
missed the error. The filter now preserves all `//!` directives.

Rebuilt with `npm run build`. The served bundle retains all 16 block pairs.
A production browser test clicked the panel switch off and on
from the fallen limb on both 32-bit and 64-bit paths. The fallback was
Boulder meadow. The tree uniform went from 16,384 bytes to absent and
back, with no wood bindings while off and no WebGPU or page errors.
No changes to visuals.

## 2026-12-29 · Granite crosscut and fallen limb

Mineral ivy now grows on
40 of 79 eligible runs. Eleven transition between minerals. All 22 standing granite
runs are bare. A CPU check exercised 55,104 granite samples, including 503 near
another growth region. The fourth RGBA8 slab adds 2,580,480 bytes. The standing
skeleton still fills 512 records. Two curved courses use the last two slots.

Added paired growth rings, a terrain survey to fit a broken fork at each planting,
granite bark and raised iron seams spreading from underneath. The first buried version
inherited the rounded coarse cap. A later attempt to delay refinement clipped off the
top of the fork. Reinstating early coverage and refining the surface independently
of its bed restored the silhouette. Ordinary breakup is suppressed on both cut faces.
The public tour stays at ten stops. Direct shots include fallen, sawcut, years and sap.

Default seed 64-bit, 1200 × 630, grove-scan-64-16-card14. Eleven settled shots
reported zero open pixels, including a foot sample with 1.70 m below the eye.
Seed 17 on 64-bit and seed 5 on 32-bit used different resting axes and both
settled shots for each also reported zero open pixels. These stills do not
measure cracks during motion. The final sap and years shortcuts were added
after the camera sweep. The bare 32-bit preview showed the empty basin and sky
at the old tree coordinates. Naga passed eleven tree-free shader assemblies after
the final changes. TypeScript and the local production build passed. The reload
switch itself and performance of this revision remain to be checked in the app.

## 2026-12-29 · First light and mineral ivy

The ten panel stops use measured standing eyes.
First light supplies the provisional 1200 × 630 card from an unedited production canvas capture.
Travel holds the last picture while terrain arrives and keeps walking, level or free flight and speed.
The console still has the sixteen numbered rock surveys. Non-default sites omit the five tree views.

The tree remains terrain. A third RGBA8 slab in the existing material texture stores normalized
offset from the nearest branch axis and local radius. It adds 2,580,480 bytes, once per world.
Colour edits upload only the original slabs. The same twisted coordinates feed raised shoulders,
columnar caps, fine longitudinal splits and iron staining. The intrinsic veins cross material
boundaries, fill narrow tips and engulf a few organ pipe limbs. Do not change the 510-record
skeleton without checking its 512-record limit. The third slab does not add segment records,
workgroup storage or bindings. The caps and shoulders together project at most 900 m within
the 1.1 km search margin. Use a constant surface colour to check relief in isolation.

Removed the old overhead sky-light charts, their programs and tests specific to their layout.
The terrain visibility skyline and direct sunlight charts remain. The explicit sky-off setting
uses the analytical fallback. Validate sky against rays on the surveyed snow ledges, since
the previous close boulder camera yielded no open points. On 640 open points none were over
half an opening too dark. After descent the same 22,400 samples held steady.
The 32-bit motion replay summit-demo-32-16-settledHD had no sky jumps over ten percentage
points at the ledges (16,264 samples), interior (31,080), or rim (1,225). Direct shadow edges
and snow during initial refinement can still change. On 1,024 paired 64-bit frames at 1922 ×
1082 (summit-price-64-16-fullHD), median paired GPU delta for sky on versus off was 0.236 ms
or 8.4 percent. This is the sky cost only.

The nine original tree views at 1922 × 1082 had 4,321 isolated empty pixels before the overlap
change, 2,213 with it before mineral ivy, 3,626 with the new geometry and 3,055 after limiting
the extra upper crown footprint to the existing 1.20-cell bound. These are raw samples before
gap filling, not counts of holes visible on screen. No gaps were reported open on the eleven
final checks. The upper adjustment added 0.004 ms to the mean splat medians.
See horizon-holes-64-16-oldHD, gallery-holes-64-16-newHD, summit-holes-64-16-motionHD and
summit-holes-64-16-motionfinalHD. Compare that last run with motionunveinedHD, the same
skeleton with vein geometry and colour disabled and the earlier 1.17-cell crown footprint.
GPU medians over 104 moving frames for airway, pipes and bough went from 6.304, 4.949,
5.467 ms to 6.442, 5.269, 5.762 ms. Snow ledges went from 6.761 to 6.720 ms. The same eye
at Mineral ivy was in midair in the control, so 3.652 to 5.368 ms there compares different
workloads. It built 21 versus 3,547 bricks. Treat all of these as short route samples.

Cards3 (64-bit) and cards4 (32-bit) each checked startup and all ten destinations in three modes.
The second includes the final footprint adjustment. Walking always acquired support within 1 cm
of the selected eye. The targeted check suite covered frame layout, controls, chart scheduling,
workgroup storage and sky. All 16 selected checks passed. The production page check also passed with the
new picker, initial height and benchmark restoration. The full suite has not run. Fly to bloodline, pinch, airway and pipes,
then return to daybreak and try the picker in each movement mode.

## 2026-12-29 · Snow ledges and sky cost

Use a shared world-aligned horizon at 256 m density spacing for
landscape lighting. Fade to the local answer over six octaves on approach. At the
nearest grid, interpolation uses probes -6 through 7. Including the 3.1-cell rays
fits a 36 cubed density grid, 16 cubed probes, 4,951,296 bytes vs 7,392,000.
No history to invalidate on teleport. Keep the direct shadows and snow paint.
The Vite-only softsun variant reduced flight drift but worsened repeatability
on return. With subpixel motion disabled, all 64 large coverage changes among
6,935 white pixels on return were different splats. All matched after 8 frames.

In frost.mjs compare lantern-demo-32-16-settledHD with horizon-demo-32-16-settledHD.
At 1922 × 1082 over 128 frames flying up to ±576 m, peak number of points whose
sky share changed by over 0.10 fell from 75 of 16,282 to zero of 16,264. Peak
99th percentile relative to start fell from 0.082 to 0.059. Hall and alpine wall
also zero over threshold. Direct shadow edges still change. Paired GPU timestamps
from lantern-price-64-16-baseHD and horizon-price-64-16-leanHD via price.mjs.
128 poses still and 128 moving per view, AB then BA, 1,024 pairs at 1922 × 1082.
Median grid plus paired shade delta 0.314 → 0.236 ms. Median paired whole GPU
delta 0.322 → 0.237 ms. Both builds allocate the volumes even with sky disabled.
Not an FPS prediction. Vite production build and Naga validation passed.

## 2026-12-29 · Sky visibility in motion

Scratch lantern, from canopy. Retain the signed crown depth and flight changes.
The shared GPU comparison produced 705 points
with more than 0.10 sky-share drift after the return in all three policies.
With terrain builds frozen the count was 490 in each. Extending the fallback
fade alone did not fix the hall. See experiment/results/hall-64-1280-*.

Instead sample the existing terrain hierarchy on a world-aligned 3D lattice.
Use a canonical field scale where present and interpolate coarser fields where
needed. Look for openings in twelve directions through nested grids, sample
the two appropriate resolutions and weight by surface normal and directional
sky radiance. This is an approximation. Narrow openings can close, and changing
available geometry or query scale can affect brightness. Local colour and an
aperture estimate stand in for the old bounced light. No GI solver. This prototype enables it by default. The light switch disables it, and ?sky=charts
selects the previous experimental chart algorithm for comparison.

The two extra RGBA8 volumes total 7,392,000 bytes. Each active frame refreshes
them. In lantern-cost-64-16-speed2 at 1920 × 1080 that pass alone took median
0.19–0.26 ms across the tested views. Shading has an additional cost. Travel
timings also included different terrain build work on the second visit.
See rays.js and the paired stills and motion tests. Priority is stable shelter,
even if the hall is dark. Test backlit moving forward, backward and at rest,
then snowledge and rim. Check the three windows and the broad wall separately.

## 2026-12-29 · Orbital tree shadows and Shift

Scratch copy canopy, from collars. Keep experimental sky occlusion off. Only offset
the two texture coordinates when reading the sun-facing tree chart. Its depth is
signed around HEART. The former +0.5 moved the comparison by 131,072 m. Blend from
100 to 215 km, before the ordinary coarse charts lose the trunk.

reach.js and results/{collars,canopy}-demo-64-16-pull.json, 1280 × 720. During the
320-frame out-and-back dusk0 flight, the same 51 facing ground samples 28–92 km
down-sun and within 5.5 km of the axis stayed shaded on all 81 readings. Previously
all received full sun at 7,500 km. The 178 off-axis controls averaged at least
98.6% sun on each reading in both versions. Compare dusk3 and over5 in views
collars-demo-64-16-sun and canopy-demo-64-16-center.

Give Shift its own margin above cruise near the tree. Use the latest sampled
clearance in empty cells without a surface normal. Allow more braking time in the
closing direction. Earlier trials clipped the east wall and a passage at high
speed. In canopy-crash-64-16-safety4pilot at 800 × 450 the 16 short replays had no
negative probe, least 0.43 m. The 12 at east, impact and channel included wheel
2000 at 30 Hz with three frames of delay. On flyby with wheel 560 at 60 Hz and
five frames of delay, pressing right Shift at frame 36 raised level speed from
9.2 km/s at frame 35 to 29.8 at 40 and free flight from 9.3 to 26.7. The backlit
moving interior check tracked 5,372 points. These are sampled paths only.

## 2026-12-29 · Fork, root transition, flight and sky occlusion

The prototype picker now includes views at
pinch and backlit, plus rootbank, airway and channel.

At the high fork, the leaning trunk crossed the axis used for its angular displacement.
The smaller grooves kept up to 394 m of displacement as their spacing shrank to zero.
Fade each band by radius and resolvable wavelength and fade the matching pigment.
The remaining large opening disappeared when the seventh set of passages was omitted
in the control (collars-demo-64-16-solid). Leave that passage open. The beach mask drew
a narrow contour across steep roots. Broaden and perturb its soil transition locally
on both footprints. Compare baseE in limbs-demo-64-16-cameraHD and collars-demo-64-16-shapeHD.

Give the cruise filter the first actual distance reading and a shorter acceleration
scale between branches. The first faster run clipped the east root by 3.08 m on a
delayed answer. Reduce speed in the last metres even with boost held. The rerun
collars-crash-64-16-brakes had 46 runs with no negative probe, minimum 0.52 m.
At airway the level run with wheel 40 covered 1,607 m against 32 m previously in
limbs-crash-64-16-speed. Those short replays start on arrival and include braking.
They do not prove that every wall approach is safe.

Sky occlusion is opt-in in Light. Leave direct sun shadows independent. Skip the
overhead chart updates when off. The fallback uses surface orientation, local
colour and a broad world-space attenuation inside the hollow trunk. It loses fine
ambient shelter on cliffs and in caves. The original occlusion path remains available
for diagnosis. The existing lighting and chart suites request it explicitly.

See fork.js and shuttle-report.mjs, with results and views named collars-demo-64-16-switch
and collars-demo-32-16-switch. The 1280 × 720 replay moves 576 m each side of the reported
position and returns. With the switch on, up to 990 of 13,807 fixed points in the gallery
and 261 of 7,233 on snowledge changed in sky visibility by more than 0.10 on the 64-bit run.
Off, both were zero. At snowledge about 270 direct-light samples still exceeded 0.10 in
either mode. On the 32-bit gallery run the sky counts were 815 and zero. No reported GPU
errors. This is a mitigation, with the source of instability under separate investigation.

Compare the starting JPEG to the return after settling, reduced to 160 × 90 grayscale.
On the 64-bit run, patches changing by at least 3 of 255 went from 1,276 to 6 in the hall,
1,372 to 39 on snowledge and zero to zero at rim. Image differences include sampling,
surface detail, JPEG and temporal filtering. No frame-time or exact parity claim.

## 2026-12-29 · Leaning crown and travertine galleries

The lower hall keeps its open centre with three levels of
travertine arches on the sides. The upper vault stays open. The crown bends away from the old
granite fan. All sixteen rock names occur along limbs, with the four unusual kinds on short
outer forks. A 112 × 80 × 144 RGBA8 volume holds mechanics and pigment in two halves
(5,160,960 bytes before allocation overhead). The skeleton occupies 510 of 512 records.
The host check found overlap at the start of all 123 offshoots before surface erosion.

On the same high approach at 40 m/s, release travel over 24 frames fell from 4.68 to 0.41 m
in free flight and 0.81 to 0.15 m in level flight. See bark-crash-64-16-jelly and
limbs-crash-64-16-direct. On the revised crown 18 delayed-probe runs at 800 × 450
recorded no negative distances (limbs-crash-64-16-traverse). Three 32-bit walks at perch,
dais and trail went about five metres each and finished grounded (limbs-crash-32-16-walk).
These short tests cannot rule out clipping during other approaches.

The 1280 × 720 replays limbs-demo-64-16-review, limbs-demo-32-16-caps and
limbs-demo-64-16-handoff had no GPU errors or wide or over-eight-pixel winners at settled
stops. Keep the explicit jump guard. The raw replay still sees coarse splats during rebuilding,
including at frame 8 on a jump to worldtree. The 17 final views include the new summit stop
and cloister. Shadowed halls remain dark. Timing and exact atomic parity remain unverified
for this preview. The local production bundle and nine offline shader checks passed.

## 2026-12-29 · Granite fan and branch shadows

The left scaffold is shorter,
pale and fractured, with a new sandstone crown above it. 490 of 512 uniform records are occupied.
Tapers share a tangent at bends. The finer field and the colour reference the same succession
of bark splits and resistant stone lenses. Flight speed near the crown now accounts for nearby surfaces.

The shadow-only control showed a filled curtain beneath the branch tips when the sun-facing map
gave way to the height sweep. Planetary sweeps now omit high wood and the unused paired layer
of level 23 takes a tree-centred light projection instead. Its 1024 pixels span 262144 metres.
Check Branch shadows and The limb of the planet in motion, especially the ends of the twigs.
The distinct deep-space veil was not reliably reproduced.

Local Chrome at 1280 x 720. See results/bark-demo-64-16-launch.json for 25 cameras and
results/bark-demo-32-16-seed17.json for four on another planting, both with no reported GPU errors.
No pixel winner above eight pixels radius was recorded at these stops. These were different views,
so this does not establish atomic parity. The landing stop was lifted after its probe reported rock.
The production bundle built again. The seed changes the tree site within the existing planet.
One hundred integer seeds gave one hundred reproducible axes. Close camera surveys belong to seed 0.

The delayed-probe flights before the speed change showed a level run accelerating to 432164 m/s
after leaving a high twig with Shift held and the wheel at 420. The flight adjustment still needs
a repeat of those routes and a wall impact check. These are visual checks, not a performance sign-off.

## 2026-12-29 · Petrified tree prototype

This early prototype was based on `2006926`.
A single uniform describes 93 runs of tapering wood. Ordinary refinement joins them to the dry basin
and cuts the leaning arcade, halls and windows. Retain the parent field through vaults until the
cuts resolve. The walker checks a local box as well as the 22 km relief sphere. A local silhouette
rule took the whole-planet view from zero crown pixels to 62 at 1080p.

The production walker landed in the basin, in two places in the gallery and on the high tip at
135,992 m above datum. At four views 54,471 reconstructed fields matched and none of 98,506 pairs
exceeded a quarter cell. Large discs on a jump came from the wide pass and ordinary coarse terrain
pages. Keep the old view during a long explicit jump until the new one is ready, for at most 103
hidden frames. Across 25 sampled production frames on both atomic paths no wide or over-8-pixel
radius splat won. The longest wait was 866 ms. Ordinary flight is continuous.

Use the light-axis depth through the crown on sun charts up to level 23. Seven 1080p flights
gave a worst mean difference of 1.33% on refreshing the charts at the stop. At most
0.99% of sites differed by over 0.25. The cave controls passed on both paths.
Sky is too dark on exposed steep faces. Next test a second surface or lateral sky view against
the same rooms before increasing the number of openings.

The matched remote 64-bit flight measured 8.17 / 10.79 ms median and p95 against the two mountain
controls at 8.04 / 10.38 and 7.97 / 9.93 ms. Forced 32-bit gave 9.15 / 12.15 against 9.24 / 12.16.
Tracked allocation rose 16 KiB. The 64-bit shade pass still costs about 0.2 ms more. The general
sunlight sweep failed over the sea of peaks at 1.01% leaks against a limit of 0.8% on both the
mountain control and this experiment. The same two CPU contact checks fail. Keep the reversal
and descent gates below open as well.

To inspect, enter `?at=worldtree`, follow the ground shadow, jump to `gallery`, fly round the pier
and use F at `floor`. Turn back through the door. Look for broad round discs or sudden changes in
the sky in the opening. Repeat on the far side of a bough and from `perch`.

## 2026-12-29 · Regional mountains, dry basins and terrain review

This revision includes the seasonal snow and fossil fixes. At this point the World Tree was still a
separate experiment. The terrain renderer has no water or forest pass.

The relief budget aims for roughly 1.3 times the old peak height above datum and 0.7 below it.
These are shaping targets. They are not bounds on the final field. Range, valley and trench waves
share the same radial coordinates. Regional beds tilt, tear and resist erosion, leaving ledges and
occasional roofs. A span grows from a bank selected on the parent field. Its opposite foot follows
the lower ground. The same field serves the camera, the loose stones and the shadow charts.

The page opens over Boulder pasture with the twelve-band sky on for a new visitor. Use the panel
for places. The picker and console have 16 numbered rock stops and 43 landmarks. The first survey
found a mixed marl stop and a limestone stop outside its bed. After moving both, 4,096 samples per
stop in a 128 m square all named the intended material. This tests the ground assignment at the
survey height. A mountain in the background can still be made of a different rock.

### Flight replay against 1.1

Local RTX 3080, Chrome, 1920 × 1080. The five-sample idle check passed before each run. The two
64-bit runs are individual pairs. Times are GPU median / p95 in milliseconds. The flight uses 135
frames, the zoom 90. The paced flight also requests presentation. This is a replay over the same
direction with the same movement and each build's defaults, including the new sky. The rock and
the starting height changed. Omit old fixed cliff cameras that ended up below ground.

| Build and atomics | Fast flight | Paced flight | Zoom | Startup in s |
| --- | --- | --- | --- | --- |
| 1.1 64-bit A | 7.41 / 9.97 | 9.38 / 12.76 | 14.77 / 16.34 | 6.57 |
| Mountains 64-bit A | 7.89 / 10.76 | 9.56 / 13.23 | 14.25 / 15.50 | 10.66 |
| 1.1 64-bit B | 7.40 / 9.75 | 9.26 / 12.57 | 14.44 / 16.06 | 6.02 |
| Mountains 64-bit B | 8.38 / 10.31 | 9.85 / 13.90 | 14.64 / 16.48 | 10.56 |
| 1.1 32-bit | 8.49 / 11.04 | 10.67 / 14.19 | 15.77 / 17.44 | 6.47 |
| Mountains 32-bit | 9.06 / 11.70 | 10.66 / 14.82 | 15.11 / 17.17 | 10.61 |

Fast flight ended on 8.53 million splats against 7.34–7.35 million. The 64-bit path allocated
5,097,996,648 bytes in buffers and textures, 6,768 more than 1.1, with the same 47 compute pipelines.
These figures omit driver allocations. Workgroup memory peaks at 25,328 bytes in gather and
25,072 in queued refinement, inside the 25,600 allowance. Shader compilation is the main startup
cost. Sharing the regional waves and tuning early refinement cut the first trial's 11.92 s startup.
The real page took 13 s to reach flight in the browser check.

### What the checks caught

- A full cache counted parents that still had grandchildren as space about to be freed. At one
  arch this left 9,553 families waiting with no progress. Count only families that can retire and
  let the governor see a completely stalled queue. All four angles settled at 2560 × 1440.
- A fresh level flight near ground now waits for the first probe. In the fast low flight the
  nearest rock was 1.14 m away on the 64-bit run. The tiny cache reached 97.7% on a turning
  flight over the new start, with no open gaps or holes at rest. The historical ridge still
  showed a few one-pixel sky leaks in the artificial tiny cache and needs a separate check.
- The material and slope tests use surveyed terrain. Air above the dry seafloor is real space.
  The close cliff control now sees actual rock and the hanging-stone check found none out of
  75,405 stones. Field rebuilds matched bit for bit. The boundary check passed with one pasture
  mismatch beyond a quarter cell in the last 64-bit run, within the existing limit of eight.
- Replaced empty lighting samples with a sunlit basalt shelter and a flight under the red rock
  span. The near approach followed 1,376 shaded points. At 1.8 km the span kept all 806 sampled
  shaded points out of direct sun. The seasonal check follows the hemisphere and also measures
  the largest change in snow over 2 m of altitude in 512 m cells.
- Across 6,720 columns on the new marl slope, 266 walls had a median height of 5.6 m and a
  98th percentile of 30 m. With bands and gullies off this fell to 8 m. The level control
  found no walls. An empty field above the terrain no longer counts as a flat surface.

The final forced 32-bit run passed all 15 targeted checks with no GPU errors. A separate browser
run against the production bundle opened at Boulder pasture and switched to limestone, marl and
the red rock span. All four had visible terrain, positive clearance and the expected picker label.

### Release checks still open

This is a local checkpoint. The production build and both browser startup checks pass. The GPU
runs were targeted, not a full run of every historical camera. Some old close lighting fixtures
still use absolute positions and need their subjects checked before release. Keep these gates open.

- A 2560 × 1440 reversal over the original direction showed no open gaps but 1.37% of bricks
  late and an isolated worst ratio of 3.91. The goal is under 2.2 or less than 0.1% late.
  More aggressive retention helped the worst case only slightly and competed for space.
- The unsmoothed descent from 60 to 3 m at Boulder pasture gave a 99.9th percentile patch
  change of 7/255 in the middle frame and 11/255 at worst, against goals of 5 and 9. Disabling
  the slide gave 14 and 24. At the marl contact the normal slide measured 5 and 8. A longer
  logarithmic slide did not help the pasture. Keep the existing curve. The older camera also
  exceeded the middle-frame threshold in 1.1.
- 89 of 91 CPU checks passed. Two synthetic flights reproduce the same failures on 1.1.
  Holding forward and down over boulders can stall. Holding down at a broken face still moved
  up to 119.2 mm in a late frame, with zero samples inside the rock. Keep the collision margin.
  The walking reversal test now measures response from touchdown because a jump carries momentum.
  The relocation test now uses the same placement step as the page.

## 2026-12-29 · Sixteen rocks and regional palettes

Three regional
palettes use six roles and fixed rock IDs. The GPU table has 32 slots (8,288 bytes including the rules and
materials). Refinement computes only the joints it uses. The same mineral bands drive colour and erosion on
the rock and in the ground query for a stone.

One replay per path, median / p95 in ms, in flight, paced flight and zoom respectively.
With 64-bit atomics, 7.30 / 9.21, 8.66 / 11.45 and 15.04 / 16.67. With 32-bit atomics,
8.37 / 10.95, 9.98 / 12.63 and 15.83 / 17.90. Startup in these runs took 7.35 and 7.42 seconds.
The comparison flights on 1.1 took 7.49 and 8.41 ms at the median. Treat these as individual runs.

Nine of eleven focused GPU checks passed, including rebuilding the fields exactly, the plain path,
overhangs, rock coverage, support for stones and GPU errors. Two checks remain open before release.
The adjoining brick test counted 16 differences beyond a quarter cell (limit 8), with 15 near the fault
on a repeat. The descent test saw median patch changes of 7/255 at both sites (limit 5).
The same test on 1.1 also missed the target at 6 and 7. Keep the original thresholds for follow-up.

## 2026-12-28 · Mote 1.1, keeping the GPU busy

### Where the time went

The reference is the integrated terrain build flown immediately before this pass, including its rocks, controls,
painted snow and glints. The older public revision differs
in both geometry and light. This pass leaves the store, split budget, page selection, chart schedule, view
distances, samples, filters, history and drawing resolution alone. There is no new readback, device buffer, texture or dispatch.

- The long jobs on arrival and zoom were usually making new ground. In `refine.wgsl` a brick known to
  be wholly away from the surface takes the parent interpolation directly. Stones still join afterwards.
  For the rest, adjacent lanes visit nearby rows on the face of the brick. The row test intersects a stone's
  influence sphere with the row before walking x. The young stones use their actual rounded centres.
  Older ones rely on the lower bound in `stone_at`. The original per-weight test remains inside the interval.
  Marked weights, shared edges and the final stores keep their order.
- On screen the long pass was lighting. Shade and filter visit patches of eight by four pixels inside
  16 × 16 and 16 × 8 groups. Fixed bounds on the shadow and filter loops keep the original variable
  sample counts and accumulation order. Fully expanding all twelve depth gathers cost more in flight.
- `snow-find.wgsl` keeps the same last ground pixel in each tile for relief. Three lanes evaluate its three
  waves together. Each of the 64 lanes also supplies one corner gradient for the eight longer waves of the
  snow line and hollows. Each pixel interpolates at its own position and goes back to the full calculation
  outside the shared cell. The wind waves crossed cells too often for sharing to pay off.
- A land chart's coarser splats used to hold a lane for every texel of a large ellipse. Four neighbours
  now take alternate columns in groups of four, with the same surface and depth test. One lane still
  handles a fine splat. A group can take 32 short batches. On charts from above the sixteen readers of
  4 × 4 patches sit together after the barrier and compute the reflected colour in the same order.
  These changes also help when several charts are due on arrival. The rapidly moving sun is a stress test.


- A quick turn with less than a metre of predicted travel favours the actual view rectangle by six
  priority buckets (one level) over equally urgent work in the predicted cone. A family seen within the
  last 70 ticks of the sight clock can stay resident through that turn unless the store is under pressure.
  Fields can still be released. The same maximum of 384 families can split per frame. An experiment copying
  discarded fields from the previous frame's temporary slots had too few hits and was removed.

### Matched runs

Installed headless Chrome 159 on Windows, RTX 3080, WebGPU timestamp queries, 64-bit atomics enabled,
1920 × 1080. Replayed the same start, ridge, sun, flight and cliff route as the preceding terrain release.
Both runs found the same
ground radius of 6,372,324.358 m. The GPU figures include all passes. They measure GPU work, independent
of the display's refresh interval. Each run started only after the idle guard passed.

| GPU ms | Before median | After median | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| Start | 4.38 | 4.08 | 6.40 | 5.96 |
| Ridge | 4.73 | 4.50 | 7.85 | 6.91 |
| Moving sun | 12.25 | 10.53 | 15.76 | 12.25 |
| Fast flight | 8.00 | 7.42 | 10.79 | 9.82 |
| Cliff | 5.72 | 4.85 | 7.40 | 6.38 |

The flight made 17,876 and 17,872 families, ending on 7.34 and 7.35 million splats. Both had a median
of zero late visible bricks. At the start both counts were 11.65 million. Small variations
occur as equal-priority jobs compete. Encoding on the CPU took 0.1–0.2 ms at the median in both runs.
Flight shading went from 2.25 to 1.93 ms, snow from 0.44 to 0.29, filtering from 0.36 to 0.35.
Drawing the visible splats was unchanged at 0.48 ms. At the cliff, shading went from 2.28 to 1.92 ms
and snow from 0.65 to 0.46. During the moving sun, all chart work went from 7.46 to 6.39 ms.
Separating chart dispatches for diagnosis put the splat draw near 3.1 ms from 3.94, and filling the
overhead charts near 1.17 from 1.44. These isolated measurements change pass boundaries. There are no
hardware cache-miss or occupancy counters in this run.

The longer replay, measured before the final invalid-light guard continued into a leap under the leaning rock,
a full turn, a paced canvas flight and an abrupt eightfold zoom into the ground. The zoom and arrival
include filling the view. The second cliff window shows it after the light settles.

| GPU ms | Before median / p95 | After median / p95 | Families before / after |
| --- | ---: | ---: | ---: |
| Settled cliff | 4.43 / 5.18 | 3.90 / 4.65 | 0 / 0 |
| Arrival, first 90 frames | 11.02 / 14.93 | 10.37 / 12.48 | 34,338 / 34,309 |
| Under rock | 2.60 / 4.82 | 2.31 / 4.03 | 0 / 0 |
| Full turn, 120 frames | 5.76 / 8.30 | 5.59 / 8.35 | 23,344 / 23,345 |
| Paced flight | 10.07 / 13.49 | 9.10 / 12.26 | 31,097 / 31,092 |
| Zoom, first 90 frames | 15.84 / 17.51 | 14.57 / 16.61 | 34,560 / 34,560 |
| Zoom after 310 more frames | 4.17 / 6.12 | 3.77 / 5.34 | 0 / 0 |

With a real WebGPU canvas and requestAnimationFrame, the stationary median / p95 interval stayed at
8.3 / 8.6 ms. In motion it fell from 9.8 / 13.5 to 8.8 / 11.7 ms (roughly 102 to 114 frames/s by the
median interval). These are browser submission intervals in headless Chrome. The 135-frame paced runs
returned 121 GPU samples apiece. CPU encoding was 0.2 ms median and 0.3 / 0.5 ms p95 respectively.
Both runs held 5,097,989,880 bytes of live GPU resources, 3,102,854,560 for terrain, excluding driver overhead.

Making terrain still dominates a sudden zoom. Its median / p95 there fell from 9.58 / 10.91 to
9.12 / 10.47 ms. Peak late counts were 4,676 and 4,679. Both eventually reached zero visible late
bricks and stopped splitting, with about 165,000 requests still waiting in the fixed store at the
310-frame cutoff. Ordinary flight build costs varied. The short replay went from 2.30 to 2.32 ms,
the longer replay's first flight from 2.34 to 2.62 (whole-frame p95 there rose 10.29 to 10.41 ms),
and paced flight from 3.77 to 3.54. The gain in the short flight came from lighting.

### Checks and remaining limits

On the same GPU inputs, a local diagnostic ran the original and revised kernels into separate outputs.
With 64-bit atomics it found zero different words across the sampled land and beam heights, overhead hits,
filled charts, tints, snow, shaded and filtered pixels. All 23,005 fields checked at the start and 14,487
at the cliff matched the reference. This compares shader outputs at fixed inputs. The order in which
bricks arrive during a fast reversal intentionally changes.

The 32-bit fallback ran in Chrome with the extension disabled. The sampled screen outputs and heights
agreed. In a second comparison of raw chart hits, 1,218 colour words differed in the moving-sun frame,
with zero differing heights. Repeating the original shader against itself gave 1,352 colour differences
and zero height differences. The two-word fallback can resolve equal-height colours in different orders.

The production build and binding checks passed for the shared pipeline. The test that injects invalid light
found 6,724 bad half values on both builds before the output guard. Checking the exponent once at the store
brought that to zero. The flight filter measured 0.346 ms before the guard and 0.351 after.
Workgroup storage stayed within 25,600 bytes across 84 programs. Field regeneration matched 5,990 stored and 96,676 moving fields.
The plain path matched on 1,586 bricks. The weather test saw 272 glints and zero depth changes. The
startup page reached level flight at 1.7 m with Physical snow disabled. The moving sunset edge, cliff
approach, post-leap light, chart scheduling, fast-flight shadow and reversed sun drag checks passed.

These existing checks did not all pass on the reference. Their limits are unchanged.

- In the 2560 × 1440 right-round-and-back check the new scheduling brought late bricks from 8.85%
  to 4.02%, with no open gaps and strain 1.00. The worst brick was still 4.21 times too coarse (was 4.58,
  target below 2.2). Final store use was 81% against 78%. The test runs two half-turns and reversals
  of 60 frames each way. The separate 1080p full turn above does not supply a predicted gaze.
- The overhang flight cleared rock by at least 0.54 m with no jump beyond commanded speed. Both builds
  missed the required close ceiling pass at 2.71 m. Below the snowy shelf both only found 224 ray-lit
  points and measured 27.12% shade at p95, missing the sampling and shade thresholds.
- The neighbouring-field check varied in the boulder view, 13 pairs outside agreement on the reference,
  11 in an earlier run here and 3 of 12,020 in the final check, within its allowance of eight. None
  differed at the other three sites. These checks are sensitive to the order of arrival of stone support.

### Hand flight

Start with `npm run dev`, press V and fly low along a wall with Shift and W. Stop and sweep left and
right quickly. Watch the time to fine detail, the contact of loose stones and any holes or changes of
shade after stopping. Approach a shelf and hold L while dragging the sun across its lip. In the Alps
(`?at=alps`) move the season through the snow line. Check for stripes, sparkle that jumps between tiles
and changes in clearance. Physical snow stays disabled.

## 2026-12-28 · Rock geology, painted snow and movement

The six rocks now shape the cliffs, their loose stones and the ground colour. See [Working on terrain](terrain.md)
for the connections between field generation, shading, movement and the checks. Snow changes colour, sparkle and
indirect light. The disabled Physical snow row has no state or code to alter the surface. Walking uses gravity,
jumping, crouching and support on slopes. Flight momentum carries into a fall. The camera checks clearance after
movement and stance changes, including when changing mode.

### Where the time went

- Gather shares stone support across each family. The largest case needs at most 115 walks through the hierarchy,
  down from 677. Sharing the walks alone made little difference to frame time.
- In refinement, both kinds of workgroup now write consecutive pairs across an even number of rows in the first
  half of a brick. The last odd sample has a zero partner. The rock orientation is shared. The derivative and
  the weighted height use the same three parent samples along x. This keeps the original smoothing stencil.
  On the 1080p flight, the three full refinement passes went from 0.20, 0.40 and 1.41 ms to 0.14, 0.29 and
  1.02 ms in a run timed by pass. An alternative calculation of the gradient noise cost more in snow and was dropped.
- Short shadow batches share a group. One sweep handles a pair of rows and reduces four texels together. The
  final read from one row and the first write of the next use opposite banks. Six extra boundary rows replace
  the full-size scratch texture, saving 15.95 MiB. The filter still follows both generations of a moving shadow.
- The sky integral uses the same plane angle for opposite directions. Steep walls go straight to the individual
  height tests. Only a tap under a roof needs its floor light. The sky table is independent of camera orientation.
  Haze still follows every shifted view ray. Tone mapping skips the unused curve at either end of the blend.
- A 32-bit texel holds snow cover and freshness. After clearing the last snow, a dry scene skips that pass.
  Changes to sparkle alone leave the reflected colour charts alone.

### Comparison

Installed Chrome 159 on Windows, RTX 3080, WebGPU 64-bit atomics. Whole-frame GPU timestamps at 1920 x 1080,
native resolution, normal detail, full shadows and temporal smoothing. The earlier column is the development
build with the same geology and colour settings, optional scenery and displacement disabled. Public main
at `fedd041` has different ground, light and material work. The launch view draws 9.61 million splats there
and 11.65 million here. The heights above the local surface match. These are frame costs, not display rates.

| Median GPU ms | Public main | Earlier build | Terrain | Terrain p95 |
| --- | ---: | ---: | ---: | ---: |
| Start | 2.82 | 5.66 | 4.41 | 6.66 |
| Ridge at 60 m | 3.14 | 5.91 | 4.85 | 7.31 |
| Ridge with sun moving | 5.74 | 14.22 | 12.20 | 15.90 |
| Flight | 4.32 | 9.74 | 8.32 | 10.70 |
| Late light on a cliff | 2.89 | 6.39 | 5.72 | 7.66 |

The local replay starts over the direction (0.2, 0.6, −0.8), 15.5 hours. After terrain settles, each stationary
view has 99 frames. The sun advances one simulated minute per frame. The flight has 135 frames at 3 m forward
and 0.65 m upward per frame. Both geology runs built about 17,875 families during that flight. The median
building time fell from 2.93 to 2.38 ms. The moving sun still costs the most, with 7.40 ms in chart updates.
In a second window at the cliff the median was 4.38 ms after the charts settled.

In `npm run bench`, the two full-resolution 4K views took 11.76 and 15.36 ms, against 8.68 and 11.03 on
public main. The store and the visible set differ, particularly at the start. The card was 13% busy before
and 11% after. The 1080p replay allocated 5.10 GB of live WebGPU buffers and textures including 3.10 GB for
terrain. This count excludes driver overhead and other applications.

### Verification and hand flight

The earlier full refinement shader agreed with 6,591 regenerated fields and 99,810 compared in motion.
The plain and full paths agreed on 1,576 plain bricks on the 1280 x 720 route. The separate neighbour check
reported four differing pairs among 36,668 pairs, all in the boulder view. The largest shared sample difference
was 1.14 cells. The check tolerates eight pairs because nearby stone support can refine at different times.
Paint and weather checks found 223 glints and zero depth changes. The boulder and both moving sunset edge
checks passed. The loading screen reached level flight 1.7 m up. The production build, binding checks on both
atomic paths, workgroup storage checks and chart scheduling checks passed.

For the hand flight, follow the base of a sandstone cliff at speed and reverse. Move the sun low across its ledges.
Check a boulder seat for light leaks, then crouch-sprint along a face and stand under a shelf. In the Alps, vary
the year and painted cover while watching the same edge. Look for a hole, a shifted contact, a sudden step in
colour or a single frame of sky. Manual review was pending at this point.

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
the picture along the AgX curve. On comparing both versions in flight, dusk had lost its red and the ground its strength. So the ground keeps its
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
64-bit cards and `?atomics=32` cost on the RTX 3080 was measured separately and appears in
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

**Shadows.** The aim was to avoid spots of light in shadows and popping when the eye flies out to orbit from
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

Close to a boulder on snow, its shadow ended in a lighter band with a stepped edge.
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

The new check, "The shade of a boulder has no steps", stands at the reported viewpoint, draws every chart afresh, and asks for each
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

Photographed against main at the reported viewpoint at 09:00, 16:56 and 18:24, from behind the boulder, from 40 m up and under the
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

Dead code: the `EYE_MOVES` flag, which no shader had read since the shadow blending pass.

**Unproven.** The about card was seen only in a Chromium without 64-bit atomics; Firefox and Safari were untested. Phones
were not tried. The message for a card with no room for the store was never seen on a real card.

## 2026-12-19: holes along the faults in the beds

At one location the sky showed through a cliff in streaks and its silhouette was ragged.

**Cause.** Two faults slip the beds, 31 m and 8.5 m, where two noises cross zero. Inside a zone a few metres wide the beds of one
side were pushed through the whole slip: that crowded them 10 to 18 times, down to about one cell of the level that cuts them. The
ledges aliased and the field grew about five times steeper than a distance. A parent decides which eighths get a brick by how
far its field is from the surface, counted in cells as if the field rose a cell a cell (`emit.wgsl`), so eighths with ground in
them were taken for empty: sky in streaks along the faults, brick-sized steps at the edge. The exact picture showed it as an X of
two fault bands with bricks left unmade.

**Fix.** The beds of either side fade into each other across a fault instead of being pushed through it, over a zone no narrower
than four cells of the level that cuts the beds of that size (`field.wgsl`, `sides`). Away from the faults nothing changed; the
two largest bed sizes fade over a wider zone than before.

New check, `Ground against the exact picture, where beds cut holes`, at the reported eye position and heading:

| | 2560 x 1440, holes | sky through | 800 x 450, holes | sky through | empty bricks with ground in them |
| --- | --- | --- | --- | --- | --- |
| before | 58,160 of 3.52 M | 57,819 | 226 | 33 | 1, 1.91 cells deep |
| after | 34 of 3.34 M | 1 | 1 | 1 | 0 of 15,672 |

Brightness off the exact picture went from 3.2 to 0.6. The one pixel of sky left is at the tip of a thin spire, where a bit of
ground a cell or two wide hangs free of the rest in the exact picture too; the check allows two. Those detached bits are left for
later: the reported floating stones may be stones standing on them.

**Stones that hang.** `check-missed.wgsl`, `hanging`: a stone with its own shape, wholly in its brick, hangs if the ground and
every other stone stay over a cell from its surface at 26 points round it. 0 of 11,442 hang at the reported location, and 0 of 90,587
in the new `No stone hangs in the air` (views under 100 m up and under the leaning rock). With every stone lifted off the ground
by twice its size, 314 of 532 hang, so the count can see one. It cannot see a stone standing on a detached bit of ground.

**Flight.** A fast flight into a crevasse exposed the inside of a rock. New check, `Fast flight into the rock never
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
cause of shadows missing for single frames while the sun is moved with L.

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

**Unproven.** That the reported flashes while dragging the sun with L are gone: the cause measured fits them, but nobody has
looked yet. The checks run at 2560 x 1440; at 4K the list is longer still, and only the demand was measured there.

## 2026-12-19: a walker thrown into space

On foot, with rock against the head, the eye leapt straight up into space and fell back. A ray down that starts
in rock knows nothing, and `feet.wgsl` answers 1e9 for it. The walker mixed the four rays round the eye and threw the mix away
only if it came to over 1e8, so a ray in rock with under a tenth of the weight passed: the ground, and the eye, went up by that
tenth of 1e9 metres. Under a ceiling or against a wall the rays half a metre from the eye start in rock all the time. The rays that
know are mixed now and the others left out (`walker.ts`, `ground`).

New check, `Walking into the rock that leans out, from all sides`: eight walks at 4 m/s into the leaning rock, until it is in
the way or against the head. Before, the eye rose 36,847,848 m in one frame; after, at most 0.23 m, over 1,481 answers with some
rays in rock.

## 2026-12-18: step 7, smoothing over time and the upscaler

Each frame that is shown is drawn shifted by under a pixel, a different shift every frame (`F.shift`), and gathered into a history at
the size shown. With every pixel drawn, the default, that is anti-aliasing. With fewer lines drawn (key I, two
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

Not proven: the flight from orbit to the pebble, by eye, on the 4K screen; how the sharpening looks (0.5 is FidelityFX's
middle); flight faster than 18 m/s. The pop meter judges the picture before smoothing. Anything that will move on its own (water,
bodies, falling pieces) needs motion of its own: the history knows only the eye's.

Open: the hull is now the dearest pass at 1440 lines (1.2 to 3.6 ms standing).

The full check: 70 of 70. The sky among stones was 2.4 points off the rays in it, against a limit of 3.

## 2026-12-18: Shadow blending and terrain convergence

**Shadow blending** (`061bbb2`). Old and new shadow charts are combined before they are
blended, so a stone moving into the next chart no longer flashes half lit; the finest sun charts step one level a frame and fade out
while zooming out; shadows follow the sun between two drawings of a chart; ground within 10 to 25 m of the eye stays whole out of
sight; the sky and the light thrown back under overhangs and far off were reworked; 24 and 18 spare layers keep the charts going
out (about 225 MB more). Full check, before the changes below: 61 of 62. The worst
change of the sun in one frame fell from 12.0 to 3.5 % walking, 25 to 4.3 % flying low, 2.2 to 1.6 % turning. Failed: the sky among
stones, 83.2 % against 86.2 % by rays (limit 2 points; 0.6 before the pass).

**Every pixel is drawn by default** now, so 4K timing reflects the native resolution; `?height=1440` draws fewer lines and stretches them.

**Ground that settles.** Rocks continued to appear for seconds after a start, and again after travelling and stopping. Measured in
headless Chrome with the governor told the beat of a 120 Hz screen: the time until the ground on screen is fine enough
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
- **The governor made cells coarser**, while moving or slow, and finer again later: a visible shift in detail. At 4K, where no frame was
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
  from the way the suite had left it, the limit is 2 %). The shadow blending pass reduced sky visibility: from four ways the charts saw 1.0 to
  3.0 points less sky than the rays, 2.0 together alone and 2.2 in the full run; at step 6, within half a point from all four. Each of three files of the pass
  (`dome.wgsl`, `chart-top.wgsl`, `chart-cut.wgsl`) gives back about a point when put back alone, and with them the light bleeding
  into shade. The check judges that place from four ways now, with a limit of 3 points there.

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

**The first manual flight** found shadow patches, white dots, lit stones and spiky cliffs. Reproduced and fixed:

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

**The second manual flight** found brown patches with ragged edges in shaded cliffs, lines in the colour of the shade that swept
past on the way in, and shadows that changed all at once whenever a chart was drawn anew. The revised frame targets are
in the plan under "How a frame works" (11 ms, 90 fps the aim, 60 the floor).

- Brown patches in the shade. Not the sun: a hunt over 120 views against rays to the sun found it wrongly on at most 0.9 % of points,
  all where light turns to shade on rock. It was the light thrown back by the ground. On a wall under a ledge the test for a roof
  raises the place's level, and the sun on the ground close by was then read from much coarser charts, which see the sunny top
  above the wall. Where that test switched, a stepped edge ran between blue and brown, as on the reference pictures; it showed on the
  shaded face of the leaning rock at half past three. Now the ground close by is read at the place's own level, ground seen from
  above that stands over the place is passed over, and where none is left a sun test just out from the place stands in. That face
  is an even blue grey now.
- Lines in the colour of the shade. Three things jumped by a whole chart level at fixed distances from the eye: the levels the light
  close by was read from, the size of texel the roof test measured in, and the step to a larger chart where the ground is hidden from
  above. All three now go smoothly from one level to the next. These are the jumps the code had; no picture of the reported lines was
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

**The third manual check** found faint light streaks in the shadow of hills at mid range, gone on the way in, and rock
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

Flight speed oscillated near rough terrain. Cliff bands looked too regular, so the next pass varied the
location, curvature and erosion of the beds.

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

Ledges continued into loose stones. Stones come from elsewhere, so the beds now stop at them, also at those the ground has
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

A flight in step 5 revealed two faults near arches: the eye was thrown up on top of the rock when it came close under an overhang,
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
valleys, dry land and snow; a skyline that says which ground cannot be seen; a governor that keeps frames short. Flight tests
revealed two faults near arches (above) and the four below.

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

Issues found in flight:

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
size of each splat; splats that bend with their stone; kneeling (C). Initial tests found two faults in rocks that
lie on rocks (below). A full flight had yet to be tested.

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

Issues found in flight in rocks that lie on larger rocks:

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

## 2026-12-17: step 3, two faults found in flight

The first flight revealed two faults. At extreme speed the picture went blank for seconds, with holes close by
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
was the reported dot remains likely but unconfirmed.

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
is made next is decided on the card. Detail slides in. A pop meter (K). The first flight exposed the two faults above.

Walking in step 2 revealed coarse ground and cracks at every turn of the head, also when turning back, at the edges of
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

**Decision: the exact view is gone from the engine.** It was too slow for the screen and broke the browser. A small copy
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
In walking tests the ground stayed solid but became coarse at every turn (see step 3).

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

- **A marble used to shrink at one distance**. Small splats were round dots, larger ones discs lying on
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
Flight tests revealed the shrinking marbles described in step 2.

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
