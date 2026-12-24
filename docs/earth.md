# The real Earth: a proposal

Written 2026-12-24, after the owner asked for the real Earth with its biomes, a Grand Canyon, an Amazon, and rules for what may grow where. The owner gave the word the same day.
**Steps 1 and 2 are built** and wait for their eyes: `?world=earth`. The rules of step 2 are `src/world/rules.ts` (trees, grass, soils) and `src/world/flora.ts` (flowers, ferns, bushes), both asked by the same three numbers. See the log.

## Why it fits

The planet of a seeded world already has the Earth's radius, a day of 24 hours and a climate that follows latitude, height and dryness. Its
continents, its relief and its rain are noise. The real Earth means reading those three from maps, and leaving everything finer to
the code there is: no map in the world shows a boulder, a sandbar or a flower.

## What is read and what is made

| Scale | Where it comes from |
|---|---|
| Continents, sea floor, mountains, down to some 10 km | A map of heights that comes with the page |
| 10 km to 30 m, at chosen places | Tiles of finer heights, fetched when the eye comes near |
| Below 30 m | Made, as now: rock layers, stones, sand, special grounds |
| Which biome | Yearly warmth and rain from a map, corrected for height |
| What grows and lies there | The rules: `src/world/rules.ts` for trees, grass and soils, `src/world/flora.ts` for flowers, ferns and bushes |

## The rules

Ecologists sort biomes by two numbers, the warmth of the year and its rain (Whittaker's diagram). So nothing would ever say "this is the Amazon": a place has
27 degrees and 2,300 mm, and what bears that grows there. Ten biomes of the owner's map, as spans of those numbers:

| Biome | Warmth of the year | Rain a year | Trees | Below them | Ground |
|---|---|---|---|---|---|
| Tropical rain forest | above 20 | above 2,000 mm | Closed canopy to 30 to 45 m, giants above it | Little grass, ferns, broad leaves, lianas | Red clay, brown rivers |
| Savanna | above 18 | 500 to 1,300 | Umbrella acacias, far apart | Tall gold grass, dry scrub | Red earth, dust |
| Desert | any | below 250 | None | Cushions and scrub far apart | Dunes, gravel, bare rock |
| Grassland | 0 to 18 | 250 to 750 | Along rivers only | Grass, meadow flowers | Dark soil |
| Temperate forest | 3 to 19 | 750 to 2,500 | Oak, beech, maple | Bluebells, bracken, hawthorn | Brown soil, moss on stones |
| Taiga | -6 to 3 | 300 to 900 | Spruce, pine, birch | Moss, heather, dwarf birch | Thin soil, granite |
| Tundra | below -5 | below 500 | None | Cotton grass, moss campion | Frost-split stones |
| Ice | below -10 | any | None | None | Snow, blue ice |
| Fresh water, sea | | | Reeds and flags at the bank, kelp and coral below | | Silt, sand |

The spans are close to those in textbooks. What is built keeps no list of biomes: each kind of tree, plant and soil has spans of its own, and a biome is what comes of them.
Tall rain-forest trees, moss as the floor of the taiga, and lianas are not there yet (step 4 and 5).

## The maps

| Map | What it gives | Terms |
|---|---|---|
| ETOPO 2022, NOAA | Heights and sea floor of the whole Earth, 60, 30 and 15 seconds of arc (1.9 km to 460 m) | CC0 |
| Copernicus GLO-30 | Land at 30 m. It is a surface model: over forest it is the height of the tree tops, some 30 m too high | Free, with a credit; to be read before use |
| Climate: Köppen-Geiger, Beck and others 2023 | Climate classes at 1 km | Their page says CC BY 4.0 and links to CC BY-NC: to be cleared up, or another map taken |

The whole Earth at 0.1 degree (11 km) is 3,600 x 1,800 heights, 13 MB raw. At 1 minute of arc (1.9 km) it is 467 MB raw, too much for a visit, so
that would come in tiles like the 30 m places. A place of 60 x 60 km at 30 m is 2,000 x 2,000 heights, 8 MB raw.

## Two places to prove it

- **Grand Canyon.** In the photographs the walls are a stair: hard beds stand as cliffs, soft ones lie as slopes, and each bed keeps its height and
  colour for tens of kilometres, pale at the rim, red halfway, dark at the river. mote has beds with colour and ledges (`beds_at`, `ledge`), but they
  belong to each hill. Here they must belong to the height above the sea. That is the main new work, and it would serve any canyon.
- **Amazon.** From the air it is one closed carpet of crowns of all heights and greens, brown rivers in wide loops, and haze within a few
  kilometres. The far forest can draw that as it is. New are tall trees with crowns at 30 m, buttress roots, and a dark floor almost without grass.

## Steps, each to be judged by eye

1. The height map in place of noise: real coasts and mountains from orbit. All else stays. The seeded worlds stay too, beside it.
2. Warmth and rain from maps; one table for trees, grass, flowers and soils.
3. The Grand Canyon from 30 m tiles, with beds that keep their height.
4. The Amazon: rain-forest trees, brown rivers, thick air.
5. One place for every other biome.

## What could go wrong

- Every brick asks the shape of the ground, so a map read there must not cost more than the noise it replaces. To be measured in step 1 before anything is built on it.
- Between 11 km from the map and the first noise lies a gap of scales. Filled badly, coasts look melted.
- Real rivers do not lie in the maps well enough to flow. At first only the rivers of the chosen places would be right.
- The page would fetch data for the first time. Where it is hosted and who pays is the owner's to say.
