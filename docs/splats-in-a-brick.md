# Splats in a brick

A brick of terrain has 16 x 16 x 16 cells, and each cell that the surface crosses gives one splat. Until December 2026 there was
room for 512 of them. Bricks with more left the rest out, and a wall was open where one was missing. This page says how often
that happens, what is done about it, and what is still to be looked at. The [engine guide](engine.md) covers how bricks are made,
[changing ground](changing-ground.md) what digging asks of them.

## Where it stands

- A brick has room for **1,024** splats (`PER_PAGE`, common.wgsl: 16 chunks of 64).
- A brick with more than 512 cells first **does without slivers**, cells of which the surface only cuts a corner off
  (`is_sliver`, emit.wgsl). A brick with up to 512 is made exactly as before.
- The few that have more than 1,024 even so, up to one in 400 near the World Tree, **draw wider splats and get finer ones sooner**
  (`crowded`, forest.wgsl). See [the last ones](#the-last-ones).
- The gap that started this is closed at every size of cells that was tried, from 9 to 16 times too large.
- Slivers in all the other bricks stay in: leaving them out saves 0.3 ms a frame and opens pinholes.
  See [every brick without slivers](#every-brick-without-slivers).
- **Not looked at yet:** whether some of the flaws seen on ordinary stony ground came from full bricks. See
  [after publishing](#after-publishing).

## Why it matters

Level ground crosses 256 cells of a brick. One even surface that lies askew to the grid can cross 575, so nothing special has to be
there: of all even planes that meet a brick, thrown at random, 5 % cross more than 512 of its cells. Two walls, a ledge with its underside or the
rims that dug ground and wood need (`rims`, emit.wgsl) make it many more. Which cells went without was decided by `rank_of`, which
spreads them evenly over the brick. The splats that were kept were drawn wider by the square root of the ratio (`apart`, stones.wgsl).

That is enough where many cells are missing and nearly nothing where few are. With 520 cells the splats grew by less than a
hundredth, and the eight that were missing were eight openings: the neighbours of a cell lie a whole cell away. On a mountain
there is rock behind them. In a wall that somebody has cut there is nothing. The one that was found was in a bite out of the World
Tree, about a pixel wide at normal quality, with the far side of the hole behind it.

## How many bricks

Bricks in use around the eye, 1920 x 1080. "Before" is the share with more than 512 cells, all of which left some out.

| | Before | The fullest, of 512 | Over 512 without slivers | Leave some out now |
| --- | ---: | ---: | ---: | ---: |
| Pasture | 8.6 % | 2.0 times | 0.6 % | none of 138,664 |
| Granite | 13.3 % | 2.7 | 3.3 % | 2 of 183,835 |
| Keystone | 9.3 % | 2.4 | 2.1 % | 3 of 205,606 |
| Alps | 2.5 % | 1.5 | 0.04 % | none of 48,653 |
| World Tree, two views | 17.3 and 17.0 % | 3.3 | 10.3 and 9.4 % | 0.20 and 0.20 % |
| The same with large holes | 12.9 and 13.8 % | 3.2 | 6.2 and 6.3 % | 0.05 and 0.06 % |

- Most were only just over it. On pasture 73 of 100 full bricks were over by a tenth at most.
- Around the tree levels 11 to 13 are the fullest. Elsewhere it happens on all levels.
- Rims are about a quarter of it at the tree. Without them 13.5, 13.1, 9.0 and 9.4 % were full.

## Slivers

Ground does not keep to the grid. A plane that lies askew cuts many cells only at a corner, and the splats of the cells around
already cover that corner. `is_sliver` takes the surface in a cell for a plane and measures the piece of it that lies in the cell.
Below 0.15 of a cell's face (`SLIVER`) the cell goes without a splat.

What that comes to on an even plane, worked out and not measured on terrain:

| Slope against the grid | Cells that are slivers | What they hold of the surface |
| --- | ---: | ---: |
| 0 degrees | none | none |
| 15 | 12 % | 0.8 % |
| 30 | 19 % | 1.4 % |
| 45 | 22 % | 1.8 % |
| All directions alike | 19 % | 1.5 % |

Of the 5 % of planes with more than 512 cells none is left once their slivers are gone: the fullest has 446. That is why this step
alone empties most full bricks of open ground, and why the tree, with its many walls, needs the larger room as well.

Some cells are never taken for slivers: those of the rim, those that hold a small stone, and those in which no plane explains which
corners are in the ground.

## What it costs

| Splats drawn, millions | Before | Now | |
| --- | ---: | ---: | ---: |
| Pasture | 12.20 | 11.90 | -2.5 % |
| Granite | 13.52 | 13.03 | -3.6 % |
| Keystone | 9.48 | 9.50 | +0.2 % |
| Alps | 4.73 | 4.66 | -1.3 % |
| World Tree, three views | 11.62, 10.97, 13.86 | 12.18, 11.46, 14.20 | +4.8, +4.5, +2.5 % |
| The same with large holes | 10.04, 9.91, 12.63 | 10.19, 9.96, 12.76 | +1.5, +0.5, +1.0 % |

The longer list of chunks takes about 15 MB of the 3.1 GB store. Drawing splats takes 0.7 ms of a frame at 1920 x 1080, so the
difference in the table is a few hundredths.

## The last ones

A brick with more than 1,024 cells after that still leaves some out, up to a third of them where it was counted. More room would not
end it: a brick could have up to 4,096. Instead (`PACKED`, forest.wgsl):

1. Its splats are drawn 1.46 times as wide as `apart` would have them, so that each reaches over the cell next to its own.
2. Its finer bricks are asked for sooner by as much as its splats are wider, so that nothing looks softer.

For every full brick, as it was tried first, that was far too dear: 19 to 39 % more splats at the World Tree, and the store went from
65 to 94 % on granite. For one in 400 it is a hundredth. Two rules go with it:

- **Never more than twice as soon** (`MOST_APART`), which is one level. On average a finer brick has half the cells of the one it came
  from, so one step mostly ends it. Without that bound a place that is full on every level would split down to the last one.
- **Only for want of room in the brick, not in the store.** A full store also leaves splats out. If that asked for finer ground, it
  would fill the store further.

Whoever wants to know how large the cells of a brick are takes `Page.size / 16`, not `Page.spacing`. The sun charts chose their bricks
by the spacing. An overfull one then counted as a level coarser, was left out, and its finer ones were not drawn for it.

## Every brick without slivers

Tried on 31 December: no brick keeps slivers, however few cells it has (`FULL = 0u`, emit.wgsl). It is not in.

| | With slivers | Without |
| --- | ---: | ---: |
| Splats in the store | | 14 % fewer |
| Whole frame, 1920 x 1080, at rest | 3.86 ms | 3.61 |
| Running at 15 m/s | 16.13 | 15.80 |
| Flying at 60 m/s, 8 m up | 16.15 | 15.90 |
| "Strata ledges", holes in its two worst views | 4 and 22 | 5 and 27 |
| "Exact picture", bricks that hold surface and draw none | 1 of 21,155 | 12 to 355 |

Colours hold all the way to orbit and nothing flickers more than before. But some thin things are nothing but slivers: a tip of rock or
the rim of a ledge that only just comes into a brick. Those were gone, up to half a cell of them, with pinholes of two to six
pixels in their place. Whoever takes this up again has to keep slivers whose neighbours in the same brick have no splat, and that is a look
at 26 cells for each. Cells of the rim beside a brick of its own level lie in the ground where nobody sees them. They could go as well,
but what is beside a brick can change without the brick being made again.

## After publishing

**First question: do flaws on ordinary stony ground come from full bricks?** Up to one in eight was full there. Compare `main`
with this version at granite and keystone, eye at rest, exact picture beside it. The holes that "Strata ledges keep their
detail" still counts on sandstone and limestone are a good place to start.

Three ways are open from there. They can be combined:

| Way | What it gives | What to watch |
| --- | --- | --- |
| More room | Nearly every brick fits. 1,536 would have held the fullest one counted, by a hair | The list takes 1.8 MB for each further chunk. `pack_in_picture` has ten bits for the number of splats, so more than 1,024 needs another layout |
| Split full bricks until they fit | No brick leaves anything out, whatever stands in it | Needs a bound, or it never ends where walls lie closer than any cell. Eight bricks take the place of one, and neighbours may then differ by more levels, which needs rims |
| Accept the limit and choose better | Costs least. Slivers are the first step. Next would be cells whose neighbours cover them for certain | The choice has to come out alike on every card and in both atomic paths |

## How to count

`16 * Page.spacing / Page.size` is `apart`. Above 1 the brick has left cells out. Its
square is the ratio of cells to splats, times 2.13 where that is for want of room in the brick.
`Page.count` is the number of splats. Count only bricks that are built, not open themselves and below an open parent. No check in the
repository does this yet. One that fails when a brick of a cut wall leaves cells out would keep the gap from coming back.
