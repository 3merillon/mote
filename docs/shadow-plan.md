# One view from the sun

31 December 2026. This is the plan for the sun's shadows in worlds of any shape, and why it is this one. What was built is in the engine now; [the log](log.md) says how it
went. Figures are from an RTX 3080 in headless Chrome at 1920 x 1080, high quality.

## What was wrong

There were three ways, and each knew a part of the truth:

1. **Twenty nested charts** held the land as heights over a plane. Under an arch, a floating rock or a roof they saw a solid column of rock down to the ground.
2. **A second look along the light** (`through`) opened that column again, but only for what stood inside one chart. That is why ground in the last minutes of the day was lit through a ridge 36 km off.
3. **Eight pictures from the sun's side** took over near shapes of more than 50 km. Between them and the charts there was a seam.

What came of it, in the pictures of the test worlds:

| World | What one saw |
| --- | --- |
| A shaft through the middle | sunlight on the wall of the shaft where none could come in; straight lines at the edge of the light in it |
| A shell with windows | streaks of light on the walls of a window that lie in the shade; hard edges to the spots of light, thousands of kilometres from the window that lets it in |
| Scattered bits | no bit threw a shadow on another; their own relief was smeared out |
| Any world from far off | a dark or blueish band: the widest chart, drawn long before from somewhere else |

And charts take turns. At most two were drawn anew in an ordinary frame, so what was shown was some frames old, and each needed a second layer to fade over.

## The ways that could carry everything

| Way | Any shape | What it costs | What it gets wrong |
| --- | --- | --- | --- |
| Rays through the tree of bricks | yes | 1,500 to 15,000 rays in a millisecond, measured on the light trial: a ray for each pixel takes 140 ms and more | It knows the ground to about a cell and no loose stones at all. A soft shadow takes many rays or noise, and noise needs a history: that is the flicker nobody wanted |
| Cones through nested grids of what is solid | yes | the grids are 149 MB and 0.5 to 1.2 ms a frame, with 8 cones or so to be sent on top | A cell is a ninth of its distance. Light leaks through all that is thinner, and shadows of stones are lost. Good for the sky, too coarse for the sun |
| Distance fields | yes | one field for each brick, and one over all of them made anew after each dig | The same, and small stones would each need a field |
| Heights over a plane (as before) | no | known | Only a land without roofs |
| **Depth as the sun sees it, in levels, only where it is needed** | **yes** | **a few tiles in a frame** | A texel is as wide as a pixel, so the last grain is not there. What the sun sees first is known, and what lies behind that is not: this only matters for the softness of a shadow under another |
| Contact shadows on the screen on top of any of these | near only | 0.2 to 0.4 ms | Knows only what is in the picture. Not needed where a texel is a pixel |

The fifth is what games have come to call a virtual shadow map [1, 2], and its levels are a clipmap [3]. It has one fault that games mend with noise and history: a soft edge takes many looks at the map. Here that is not
needed, for the reason in the next part, and so the picture of a still world is still.

Two things make it fit mote better than most: the ground is already there in every size, each level half as large as the one before, and it is made of splats, which are drawn into a tile by a compute shader without any
of what a triangle needs.

## How it works

**Levels.** 27 of them, texels from half a millimetre to 33 km, each twice as wide as the one before. All look the same way, along the sun's light. There is no up or down in them, so nothing depends on where the land is.

**Tiles.** A level is cut into tiles of 120 x 120 texels with a rim of 4. Every second pixel of the picture says which tiles it needs: on the level whose texel is as wide as that pixel, and on all coarser ones. Only those
are drawn, in the same frame, from the same bricks that the picture shows. They stay until something in them changes: a brick splits, somebody digs, a piece flies by, or the sun has moved on. At rest none is drawn.

A texel is between one and two pixels wide in a picture of 2560 x 1440, for which the store has room. A smaller picture gets finer ones, down to half as wide, so that it takes about as many tiles. At one to two pixels each
texel along an edge showed as a tooth. The edge is blurred as widely as before, counted in pixels.

A brick that slides in as the eye comes closer changes slowly, so its tiles wait for their turn, one frame in four. In very fast flight ground comes late and slides in within a few frames. Its tiles are drawn in each of
them, or shadows on slopes in a low sun jump after it: up from such a slope at 600 m/s and more, 0.07 % of all places did so in each frame, and now it is 0.03 %.

**Which bricks.** On a level those whose splats are half a texel to one texel apart, whether they have split since or not. So a tile stays right when the eye comes closer and the ground splits further, and a level looks the
same from wherever it is seen. Where the ground is not split so far, the finest there is stands in.

One thing goes against that rule. A rock is only in the world from the level on whose cells are a third of its radius or smaller; above that nobody knows of it. But seen from the sun it is still two or three texels wide
there, and from far off its shadow is looked up on those levels: half of the shadow of a rock of 5 km, 500 km away, was missing. So bricks in which a shape begins are drawn on three coarser levels as well.

**Softness.** The sun is a disc, and the way from a place to it a narrow cone. The cone is followed from level to level, always about three texels wide. The level with the finest texels answers for what stands close by, the
next for what stands twice as far, and so on, blended over so that all weights together are one. So a shadow is as sharp as the pixel where things touch, and 100 m off its edge is two metres wide, and a moon 10,000 km off
gives an edge of 90 km, and it takes the same looks on each level. Nothing is left to chance and nothing is kept from the frame before.

At first these were eight single looks, spread over the disc. It showed: a gap or a pebble one texel wide lay in the shadow eight times, and a soft edge had feathers. Now all six by six texels round the place are read, each
for less the further out it lies. That costs more where it is done, so it is done less often: beside each block of eight by eight texels stand the highest and the lowest of them, and where nothing is over a place, or
all of it is covered from edge to edge, one look says so. Places deep in the shade are answered faster than before.

**One thing over another.** A tile keeps one depth for a texel, the nearest to the sun. In the cut World Tree the crown flies high above the trunk, and under it the trunk was not in the map at all. Along the edge of the
crown's wide soft shadow a line of light lay in the middle of the trunk's sharp one. So a tile has a roof. The picture says how high the places lie that are looked up in it, and what stands more than twice as far over the
highest of them as the level counts for is left to the coarser levels. That alone mends little, for crown and trunk often stand within the stretch of one level. So where something hangs that high over a place, the tile is
drawn a second time without what was nearest to the sun, into a slot of its own. There what lies within the level's full reach goes before all that is higher: in the halls of the World Tree the next floor down may hang too high as well,
and the ceiling right over a place was lost under it. Only places that are neither quite light nor quite dark by then look there: few, so the others do not pay for it.

**A sun that moves.** Drawn for another sun, the grid of a level lies otherwise under the edges of small shadows, and a texel of them comes or goes. Three ways were built and measured by how far the light goes to and fro
in two seconds of a day of 24 minutes. In steps of 0.07 degrees it was 4.7 % of the sun. In longer steps, with the look-up leaning over to where the sun is by now, 3.4 to 4.7 %. The third is what is there now: each level has
two sides. One is looked up while the other is drawn for where the sun will be in a second, three levels in a frame, and then the picture goes over from the one to the other, evenly, just as the sun gets there. That is 0.8 to
1.0 %, about as before, and there is no step at all. When somebody turns the sun by hand all levels follow at once, and when it stands still there is one side only. The grid of a level is carried along so that it lies
still over the ground in the middle of the picture, where that level is looked at.

**Pieces that broke loose** are drawn into the same tiles, with the axes of the sun turned as the piece is. The tiles over them are drawn anew as long as they move.

## What it costs

Milliseconds on the card, of all shadow passes and of the whole frame, at 1920 x 1080, high quality, on whole ground. Before: the charts. The mean of two to four seconds, and the longest single one for the passes.

| | Shadow passes before | now | Whole frame before | now |
| --- | --- | --- | --- | --- |
| At rest, 3 m up | 0.79 (2.63) | 0.42 (0.74) | 4.77 | 4.52 |
| The sun going its day in 24 minutes | 0.20 (2.58) | 0.44 (1.10) | 4.25 | 4.66 |
| The sun turned by hand | 2.02 (5.21) | 2.58 (3.32) | 5.80 | 6.60 |
| Flying at 8 m/s, 3 m up | 0.86 (2.97) | 0.87 (1.25) | 11.12 | 11.21 |
| 60 m/s, 8 m up | 0.86 (2.73) | 0.98 (1.41) | 10.64 | 11.00 |
| 600 m/s, 300 m up | 0.71 (2.59) | 0.83 (1.69) | 9.22 | 9.39 |
| Digging twice a second | 0.68 (4.82) | 0.35 (1.22) | 5.04 | 4.80 |

The longest is about half of what it was, and that is what one sees as a hitch. With a sun on its way the old charts were cheap because they stood still most of the time and then jumped after it. These follow, on two
sides at once, and looking both of them up takes half a millisecond more in the light pass (1.41 for 0.88). Otherwise that pass takes about as long as before: up to 0.5 ms less
among the bits, and up to 0.5 ms more in the evening among stones, where long shadows cross each other.

The whole frame in the test worlds, at rest, before and now:

| | before | now | | before | now |
| --- | --- | --- | --- | --- | --- |
| Down the shaft from above | 5.13 | 5.16 | Standing on a bit | 5.31 | 4.30 |
| In the shaft | 4.89 | 5.10 | Among the bits | 5.47 | 5.08 |
| Over its rim | 5.82 | 5.75 | Five bits before the sun | 4.62 | 4.44 |
| In the shell | 3.80 | 4.06 | Below the floating stones | 3.21 | 3.79 |
| In the shell, by the lit wall | 4.80 | 5.08 | Over them | 4.23 | 4.40 |
| Over the craters | 4.85 | 4.47 | The whole world, on the ground | 3.03 | 3.33 |
| On a crater's floor | 4.56 | 4.54 | From 60 km up | 4.32 | 3.99 |

On the card the charts kept 847 MB in every world, and the pictures from the sun's side 150 MB more in broken ones. Now it is 178 MB in all worlds: 69 for the
tiles, 67 for those that are being drawn, 31 for the list of what goes into them.

## How it is checked

`npm run check` makes the broken worlds one after the other and asks places all over the picture how much of the sun they see:

- against 32 rays to the sun's disc through the stored ground, where the ground in the way is stored finely enough: the shaft, a bit under one's feet, the stones, the cut World Tree. Rays go straight through bricks that no
  surface comes into (`TRUSTS`), for those have no splats either. In the tree the stored field is still too coarse for them. So where they find too much light, the check goes to sixteen such places and looks at the sun;
- against the shapes alone, reckoned on paper: is another ball before the sun, does the light come through a window. This holds at any distance. Rays do not: a window a world's breadth away is stored so coarsely that they find it shut;
- the soft shadows of small bits far off, by how much shade there is in all of them together: a soft edge may lie differently, but none of it may get lost;
- for sixty frames, with the eye flying or the sun going round: how much light goes to and fro;
- while somebody digs, twelve times 0.4 m and twelve times 8 m: no place away from it may change, and what is heaped up must have its shadow in the very next frame.

## What it is not

- Not light thrown back from the ground. That is the light session's matter, and this map can feed it: every texel of it is a place in the sun.
- Not shadows of what is in the air. `sun-first.wgsl` tells the air where the first rock stands on the way to the sun; what it makes of that is its own.

## Literature

1. Epic Games, "Virtual Shadow Maps in Unreal Engine 5": https://dev.epicgames.com/documentation/en-us/unreal-engine/virtual-shadow-maps-in-unreal-engine
2. O. Olsson, E. Sintorn, V. Kämpe, M. Billeter, U. Assarsson, "Efficient Virtual Shadow Maps for Many Lights", I3D 2014
3. C. Tanner, C. Migdal, M. Jones, "The Clipmap: A Virtual Mipmap", SIGGRAPH 1998
4. R. Fernando, "Percentage-Closer Soft Shadows", SIGGRAPH 2005 sketches
5. C. Crassin and others, "Interactive Indirect Illumination Using Voxel Cone Tracing", Pacific Graphics 2011
6. D. Wright, "Dynamic Occlusion with Signed Distance Fields", SIGGRAPH 2015 course
