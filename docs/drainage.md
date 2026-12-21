# Drainage: E0 and E3

WHY: the phase 1 report (sections 6 and 7) asks two questions before any water is built into mote. E0: can the place
where water gathers be told from the local shape of the stored ground alone, or does it need a coarse graph of trunks
above it? E3: if a graph is needed, can it be built a region at a time, in any order, with regions let go and made again,
and still agree with itself at every seam? This file says what was built to answer them, how to run it, and what it
measured. Nothing here is part of the game.

## What there is

| File | What it does |
| --- | --- |
| `src/check/drainage/grid.ts` | The raster: heights along local up, a kind for each column (`ONE` one exposed layer, `ROOF` more than one, `COARSE` stored cells coarser than asked, `FORMULA` no stored field, `NO_DATA`), a core and a halo. |
| `src/check/drainage/route.ts` | The independent reference: Priority-Flood (plain and with a small rise, Barnes 2014), D8 with two flat rules (towards lower and away from higher, Garbrecht and Martz), multiple flow (Freeman), accumulation in topological order, unknown inflow from the edge, closed basins, Strahler order, outlets. |
| `src/check/drainage/trunk.ts` | The regional graph of E3: whole centimetres, one flood per region from its rim, spill edges, levels solved over all regions, crossing records with owner, levels, water, sediment and a version hash. Roofed crossings are held, never passed. |
| `src/check/drainage/predict.ts` | The predictors: slope and dryness, hollows at several sizes, hollows plus the coarse graph; and the controls: shuffled, slid. |
| `src/check/drainage/score.ts` | Window Spearman at physical sizes, trunk continuity to an outlet, false divide crossings beyond the reference's own, junctions, widening downstream, coarse reaches that run uphill, agreement of the references. |
| `src/check/drainage/e0.ts` | The protocol: equal damp area (10 %), tuning on tuning sites only, frozen parameters, gates, decision. |
| `src/check/drainage/e3.ts` | The designed seam (two tiles, a bowl that spills over a notch on the seam, a stream under an arch), and the E3 checks. |
| `src/check/drainage/synthetic.ts` | Adversarial terrain: a planted network, hummocks, pockmarks, a saddle, a bowl, a flat, an arch. |
| `src/check/drainage/selftest.ts`, `faults.ts` | Known answers, then every fault switched on in turn: each must be caught. |
| `src/check/drainage/io.ts` | Site files and PNGs, no packages. |
| `src/check/drainage.html`, `src/check/drainage/export-page.ts`, `src/shaders/check-drainage.wgsl` | The check-only page that reads the stored ground out of the card. |
| `scripts/drainage-export.ts` | Opens that page in Chrome and writes the sites to `scratch/drainage/stored`. |
| `scripts/drainage.ts` | Everything on the processor: `selftest`, `synthetic`, `files`, `scout`, `e0`, `e3`. |

### No formula

The export never asks a formula for a height. Each column is marched straight down through the stored field
(`coarse()` in `stored.wgsl`: the parent's weights, as the walker's feet read them; no stones and no detail are added),
and the height comes from `altitude()` of the place found, a corner in whole steps and a small rest. A whole site is
read from one level of the field, the one whose cells are the spacing: `leaf_at` in `check-drainage.wgsl` is the one in
`stored.wgsl` with its descent stopped at that level (`MOST`). Without the stop each column kept the finest level any view
had reached, and neighbouring tiles of one raster stood apart by a median of up to 13 m and at worst 745 m on the
64 km sites; the steps made pits, and filled pits made flats on which the two D8 rules part. Where the leaf has
no stored field the march would fall back on the ball of the world: such a column is flagged `FORMULA` and is never
routed. Each column also says the cell of the field it read; one coarser than the spacing asked is `COARSE`, routed as
halo but never scored. Dryness is the engine's own `arid_at` at the place found: an input of the climate, not a height.

The page first looks at the whole site from high up, for coarse heights, then flies tiles looking straight down, north
up, low enough that the field read should have cells no larger than the spacing. Where a tile still read coarser cells,
it halves and goes lower, up to three times. Every tile also measures a margin of 4 columns round itself, so that
neighbouring views can be compared (see "measured twice" below).

## How to run it

Node 24 or later runs the TypeScript as it is. Where there is no Node, Deno does the same: `deno run -A scripts/drainage.ts ...`.

On the processor only, no card:

    node scripts/drainage.ts selftest       # known answers, then every fault on purpose (about 10 s)
    node scripts/drainage.ts synthetic      # E0 end to end on synthetic sites: the harness, not the engine (about 20 s)
    node scripts/drainage.ts files          # the export's file format written and read back, on synthetic sites
    node scripts/drainage.ts e0 scratch/drainage/files    # E0 run on those files, as it runs on exported ground
    node scripts/drainage.ts e3             # the designed seam as a control; stored ground only once E0 asks for a graph

The export waits for you to rerun it if it detects more than 20% GPU load.

    node scripts/drainage-export.ts scout                  # 64 km at 128 m round each known place, role "scout"
    node scripts/drainage.ts scout                         # candidate junction, basin, ridge, dry fan, roofs, each with its place
    # write the sites file: name, kind, role (tuning or held-out), place (any vector towards it)
    node scripts/drainage-export.ts sites docs/drainage-sites.json --coarser 4
    node scripts/drainage.ts e0 [--retune]                 # tunes on tuning sites, freezes, scores held-out sites, decides
    node scripts/drainage.ts e3                            # runs on stored ground if E0 decided to advance the graph

Each site is exported at three nested extents: 1 km at 1 m, 8 km at 8 m and 64 km at 64 m, each about 1,250 columns
square with its halo (an eighth on every side). `--coarser 4` makes every spacing four times larger, for a quick run.

When replacing a previous set of maps, run `e0 --retune`: `_frozen.json` from the old
rasters would otherwise be used. Tuning reads tuning sites only, over a fixed grid, so tuning again does not see the
held-out sites.

The split is fixed before anything is scored. `scratch/drainage/stored/_roles.json` holds each site's role from its
first export, and a later export with another role refuses. `e0` writes `_frozen.json` once, from tuning sites only, and
refuses to score a held-out site that was tuned on; `--retune` tunes again.

Run `npm run build` for the TypeScript check and production build.

## The protocol, frozen

From the report, with what had to be decided written down before any stored ground was scored (`PROTOCOL` in `e0.ts`):

- Damp area 10 % of the scored columns for every map, so no map wins by being wetter. Trunks: the wettest 1 % of the reference.
- The reference is D8 log area on the surface filled with a small rise. It is computed twice more, with the other flat rule
  and with multiple flow. If the two D8 rules agree below 0.8, or the verdict flips between routings on more than a third
  of the sites, the decision is "inconclusive": the question is then about the references, not the predictors.
- Primary score: Spearman, over windows of a physical size, of the predictor's highest value against the largest log
  area in each window. Gates: 0.6 at 100 m; falling below 0.4 at 10 km; trunk continuity 0.6; and a predictor must beat
  both controls by 0.3.
- Tuning grids: slope weight {0.1, 0.3, 1} by power {1, 2}; hollow sizes in columns {2,4,8}, {2,4,8,16,32}, {8,32,128}, tilt
  {0, 1}; graph coarser by {4, 8}, weight {0.3, 0.6}, trunk cells {16, 64}, regions of 32.
- Decision: local shape is enough if it passes on every held-out site (the graph is then dropped); advance the graph,
  pending observers, if it is better on two thirds of them, is built the same in either order and runs uphill on no more
  than 5 % of coarse reaches; else both weak, or mixed.
- An oracle map (D8 area with the other flat rule) is scored beside them, only to show the scoring can pass.

## Measured here, on the processor

The initial CPU run used Deno 2.9.9 on 21 December 2026. Node 26.15.0 also passed 29 self-tests, 23 synthetic checks and 13 seam checks.

`selftest`: every check passes, every fault is caught.

| Check | Measured |
| --- | --- |
| Priority-Flood against a brute-force fill | 15,552 cells on 12 surfaces, 2,595 raised, identical |
| A plane: each column gathers the columns above it, unknown inflow from the edge | exact on 38 rows of 39 |
| Water conserved by D8 and multiple flow, no cycle | six surfaces |
| Flats drain towards lower and away from higher | the exit gathers 900 of 900 |
| A closed bowl as deep as the brute-force fill says | 13.87 m over 1,982 columns |
| The planted network is recovered | 1,027 of 1,027 trunk columns on it |
| An arch is kept out of the score | 3,072 roof columns, none scored |
| Regions built apart equal one region, either order; and a brute-force fill | identical in every cell |
| Faults: fill off, leak, rank ties, hollow sign, seam shift, dropped export, order leak, mass leak | caught by 4, 2, 1, 1, 10, 7, 2, 4 checks |

E3 on the designed seam (a control for the record protocol; it says nothing about the engine): 29 crossings with one owner
each, all downhill, 3 held under the arch; the bowl spills over the notch at 550 cm into 540 cm; 632 units a tick held
under the roof and said so; whole units balance every tick; a region let go at tick 20 and made again carries on
identical for 50 ticks, and forgetting one store changes them; more rain reaches the neighbour by record only (29 of 29
crossings take a new version); a blocked outlet drops from 2,660 units a tick to 4 and returns to 2,660 once the pond is
full, its record rising from 550 to 800 cm. A seam shifted by one cell is caught by 8 checks, a deleted export by 5.

`synthetic` (frozen on four tuning sites: slope 0.3 power 1; hollows 2 to 32 columns, no tilt; graph coarser 4, weight
0.3, trunk cells 16; digest 20b920c2). Primary rho at 100 m and trunk continuity on the held-out sites:

| Site | slope and dryness | hollows | hollows and graph | shuffled | slid | oracle |
| --- | --- | --- | --- | --- | --- | --- |
| planted network | 0.47, 1.00 | 0.35, 1.00 | 0.02, 0.81 | -0.19, 0.06 | 0.29, 0.01 | 1.00, 1.00 |
| hummocks | 0.25, 0.19 | -0.20, 0.11 | 0.06, 0.11 | -0.03, 0.02 | 0.24, 0.05 | 0.47, 1.00 |
| pockmarked | 0.05, 0.02 | -0.15, 0.01 | -0.12, 0.02 | 0.20, 0.01 | 0.06, 0.01 | 0.25, 0.53 |
| saddle | 0.13, 1.00 | 0.90, 1.00 | 0.90, 1.00 | -0.08, 0.00 | 0.27, 0.00 | 0.98, 1.00 |
| arch (2,688 roof columns unscored) | 0.70, 1.00 | 0.26, 0.77 | -0.02, 0.85 | 0.02, 0.03 | 0.07, 0.05 | 1.00, 1.00 |

Decision on these: "inconclusive: the routings disagree" (hummocks and pockmarks: the two D8 rules agree at 0.47 and
0.25 once pits are filled). The harness meets its own expectations: the controls never follow the trunks (continuity at
most 0.06), the oracle passes every gate (so the scoring can pass), the divide measure fires over the saddle's pass and
not for the planted routes, the flat reaches "inconclusive" (rules agree at 0.35), and the graph is built the same in
either order on every site with no record refused. These numbers test the harness. They say nothing about mote's ground.

`files` then `e0 scratch/drainage/files`: every synthetic site reads back within 2e-6 m, no kind changed, and E0 runs
end to end from files, writing `_frozen.json`, `_result.json` and 7 blind pairs.

Cost at the real size (1,250 by 1,250 columns): tuning one site 41 s, scoring one 9 s.

## Results on stored terrain

An initial export mixed levels, and one column on the 64 km bowl map differed by 744.684 m between views.
A second export tracked the differences by level. The largest discrepancy between readings at the same level
was 75.553 m, where the march could still pass through a mixture of levels. Both runs returned an inconclusive
decision on 11 of 18 comparisons. Discarded those maps and their fitted parameters.

For the third export the march stopped at one fixed level for each map. The [sites](drainage-sites.json) stayed
fixed from the first run. Two sites set the parameters, with a fresh fit before scoring the other six. The digest
was `eac1c37f`. A site name records what it was picked to test. The dry fan and saddle are candidates, and
some of the broader maps overlap. These are repeated scales at six places.

On the RTX 4090, 120 views covered 24 maps at 4, 32 and 256 m spacing. Each has a 250 by 250 core plus a
31-column margin on each side. All views settled. Of 2,336,256 columns, 1,254 had more than one layer,
including 1,225 on the 1 km arch map. Kept these out of the score. No missing heights, formula fallback or
cells coarser than the requested spacing. In each map, the median difference between repeated single-layer
readings was at most 0.003 m. The largest was 0.188 m on the 8 km ridge.

The graph improved rank and continuity in 15 of 18 comparisons. The graph built identically in either order
on every map. Even its best continuity was only 39.7%. The local maps never passed all the gates, and both
local ranks were undefined on the 1 and 8 km dry fan. On the 64 km valley, rank at 10 km rose from 0.31 to
0.88 with the graph, but only 31% of the trunk length stayed connected.

**Inconclusive.** The reference methods disagreed or changed the verdict in nine comparisons. The limit
was six. E3 therefore ran only on the designed seam. The stored-ground trial needs a trustworthy reference
on flats before it can justify any change to the live terrain. This pilot used a quarter of the planned linear
resolution. A 256 m cell cannot resolve the smallest 100 m window.

## The owner's test, by hand

After `e0` on stored ground, run `node scripts/drainage-survey.ts` and open `scratch/drainage/stored/blind/survey.html`. Save responses before reading the key. Each pair is the same site at the same damp area: the
better local map on one side and the graph map on the other, sides drawn at random. One pair shows the same map twice.
For each pair, trace on the shaded relief where a stream would run from the highest damp ground to the edge, then say
which picture follows it better, or neither. Only then open `_key.json`.

Failure looks like this: blue that stops halfway down a valley and starts again lower down, blue on ridges or across a
divide, a valley floor with no blue where your traced stream runs, or a clear preference in the identical pair (that
observer's other answers then count for nothing). The decision "advance the graph" stands only if the observers prefer
the graph map on most held-out pairs and see no difference in the identical one.

## Gaps and blockers

- Roofs are only found and kept out of the score; nothing traces water through an arch in three dimensions.
- E3 cannot compare final field profiles: nothing carves channels into the engine's bricks yet. Its seam, mass, eviction
  and outlet checks run on the designed seam as a control, and on stored ground (two regions over each site, coarsened
  to at most 128 columns) only once E0 asks for the graph.
- The export marches the parent's field without stones or detail, as the walker's feet do: a stone a few cells wide that
  turns a rill is not in the raster.
- The first look at each site starts its columns 15 km above the sea; ground higher than that would read as "started in rock".
- The offline survey saves preferences locally. No observer result has been collected yet.
