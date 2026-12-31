# Air for a planet in any state

Written on 31 December 2026. What was wrong with the air when the world became something to dig in, what the air is made of now, how it is worked out, and what else was looked at.

## What was wrong

The air until then was made for a whole world. For holes it had three exceptions, and each could be seen:

- Below 14 km under the sea the air grew thin and at 36 km it ended. A hole was empty, and from inside one the sky was a blue ring round a black one.
- Where a hole was wider than 300 km the air over it was taken away, ball by ball. That cut dark discs with soft rims out of the blue.
- With less than 15 % of the land left there was no air at all. Pieces of a world hung in black.

All three asked where rock is missing. The new air never asks that. It is a round ball everywhere, and only its make-up follows from how much land is left.

## The story

- **Weight presses air into a thin layer.** All of the air of a whole world, 8 km of it at the weight of sea level, lies in a skin that the eye hardly sees from far off.
- **When land goes, weight goes.** The layer grows taller and thinner: over what is left of half a world it is 1.75 times as tall and a fifth as dense at the sea. A few pieces hold a ten-thousandth of it, and with nothing left it is gone.
- **What the layer loses fills the hollow world.** The same gas spread evenly through a ball as large as the planet weighs 0.4 % of sea-level air. Looked at right through the middle that lets 25 % of blue light pass, 57 % of green and 75 % of red. So a ball one can see through is no trick. It is what the gas that is there comes to.
- **Some of the layer runs down the holes.** Three hundredths of it, and that is gone after some 400 km. Without this whoever went down a shaft left a blue ceiling behind within 30 km, and then there was no air to be seen.
- **It lies in levels.** Rim: thin blue gas. From about 5,600 km out to 3,700 km a level rich in ozone, which swallows orange and leaves teal. Inside that, paler gas. Round the middle, vapour of rock and iron that boiled off the core: amber, and it scatters red as well as blue. The levels are broad and run into each other. With narrow ones the ball looked like an eye.
- **It is always a sphere.** Gas has no rims to hold on to. Wind, waves and clouds can come later: everything below asks one function, `stuff(high)`, what there is at a height.

Semi plausible: a real gas ball of this weight would fly off within days.

## What is seen

| From | What |
| --- | --- |
| Any whole world | what it showed before |
| A great hole, from above | the blue of the day over it as over land, then the far wall through the haze of the hollow |
| Inside a hole | gas lit where the sun comes in, dark where rock stands before it, and amber further down, where glowing rock lights it |
| A few pieces | each in the haze of its distance, with a shaft of shade behind it |
| Nothing left, day side | a blue-green ball with a pale heart, and what lies behind it dimmer through the middle than through the rim |
| Nothing left, night side | light that came through: red round the middle, blue at the rim |

There are no stars in mote. The background is one dark colour, so nothing but the sun can be seen through the ball so far.

## How it is worked out

**One medium.** `stuff(high)` in `air.wgsl` gives gas, dust, ozone and ember for a height above or below the sea. Its figures come from the host (`src/world/gas.ts`), which works them out from the share of land that is left and lets them change over about two seconds. With all land there they are those of before.

**The sun's light in two parts.** A place in the air sees the sun past the edge of the world, or through where there was land.
- *Past the edge*: as before, with the same table. Nothing about whole worlds changes, since there the second part is nil.
- *Through the world*: a second table holds what gas leaves of the sun for every line through the ball. What rock leaves of it is another question, and that is asked separately.

At each place the two shares add up to one, and they go over into each other by the height of the sun's disc over the edge. So there is no line at the old sea level.

**What rock leaves.** The sun's own view of the world (`sun-map.wgsl`, the level that always has all of a broken world on it) becomes a solid of 160 x 160 x 160 cells of 105 km, each with how much of the sun comes there, taken softly over its neighbours: with hard cells a low sun drew lumps. It is made again when the sun has turned by a tenth of a degree or land has changed, and as long as new ground still comes in (`gas-shade.ts`). It goes over from the old one to the new: in half a second when land has gone, in an eighth when the sun has moved on. The shade of a continent must not go out like a lamp.

**Along a look.** A pixel that shows rock adds up 28 steps: five from space down to the sea, five in the thick air just under it, eight through the ball, and the same out again. The check `The air holds along flights through worlds in any state` holds this against sums of 24,000 steps, for worlds with 0 to 98 % of the land gone. For 98 looks of 100 the light is off by at most 1.8 %, by less than 1 % in the middle, and the worst of more than 40,000 by 4.5 %; what is left of the light from behind is off by at most 0.4 %, and sunlight by 0.2 %. From one place of a flight to the next, no more than 0.1 % comes or goes. Sky comes from the table of directions, also where it had to be marched before.
In the thick air the steps are short at whichever end lies closest to the sea: at the eye, if that is in there. They were counted from the sea in any case at first. Then the first step was 6 km long for an eye at the sea and 14 km for one a kilometre under it, in air 7 km thick, and the haze jumped by 5 of 255 where one went down into a crater. Flights in steps of 60 km had passed over that. The check now looks every 160 m on both sides of the sea.
Two things about 32 bits came out of that check. A look from far out squares how far away the eye is, and from 60,000 km that put the ground 100 m too high or too low, from 400,000 km up to 3 km: the air over the whole disc was grainy, on whole worlds as well. Now each look begins where it comes near the air, and the ground is right to 3 m and 30 m. And cards work out `asinh` in a way that loses its digits below zero, which put sunlight in the ball off by up to 8 %.
Shade in the gas needs finer steps than that, but not finer pixels: it has cells of 105 km. So it is worked out for 144 x 104 looks in 144 steps, as a share: how much of the light that came through the world is left when rock stands in its way. The pixel multiplies. The looks are spread over that part of the screen that the ball of air takes up. Over the whole screen a cell was 150 km wide from 17,000 km away, wider than the cells of shade, and the edge of the world had steps. One share for the air over the sea and one for that under it was tried as well: it costs more and mends nothing. That keeps edges of rock and the thin line of the air sharp, and the shade smooth. The steps lie in the same five parts as those of a pixel. Even ones had two or three in all of the thick air under the eye, and where they fell showed as rings in the shade.

**Light scattered more than once** has two tables as well, one over land as before and one inside the ball without any land.

**While the air changes** its tables are made anew in every frame, some two seconds long. That is 0.6 ms on the card. It was 5.5 at first, and nobody had seen that, since those passes were not timed. The three dear tables add up looks all round a place, for few places: with a thread for each place the card stood nearly idle while each went through its row of looks. A quarter of the places took as long as all of them. Now the 64 threads of a group share the looks of one place.

**The light of the rock.** Deep rock glows (`warmth`, deep.wgsl), and that light is scattered by the gas between the walls. It needs no shade: it comes from all sides.

**Where no sky is seen there is no blue.** Air is blue because the day shines into it. Nothing told it when it does not: a hall deep in the World Tree or a cave behind a bend was full of the haze of open country, and that was brighter than its walls. The probes round the eye (`sky-cones.wgsl`) know how much of the sky is seen from each place. The ground goes by them, and now the air in front of it does (`air-shelter.wgsl`). A part of the sky is as good as all of it, so on open land and in valleys nothing changes. It counts for the first 30 km from the eye; further off the probes stand too far apart to tell a valley from a cave. In a great hole the gas has its own shade and does not ask them. The haze near the ground asks for each of its cells, and an eye above 7 km at four places along each look.

**The eye.** On the night side of a world that is mostly gone it is not dark. The host asks whether the sun reaches the eye through what is missing, and the exposure goes by that. Sun that passes over land at the edge of the world does not count, or one hole on the far side spoils every evening.
And beside a great hole one can see the day at night: under the horizon, on the other side, with no land before it. An eye used to the dark saw that as a white flame. So the host sends 384 looks round the eye, sixteen in a frame, closest together at the edge of the world, and asks of each how much gas in the sun it meets (`src/world/lit-gas.ts`). The glow of deep rock and of the gas round the core counts as well, for a fourteenth of what as much lit gas would: straight down from the height of the sea at night the core was a white hole. With all of the glow counted the walls were black, and by a fire at night one still sees the walls round it. From the rim of the crater that makes the exposure 5 in place of 30. With no hole in sight it is what it was. Looks that go up from inside a hole count as their part of all ways, or the picture would grow brighter by an eighth on the first kilometres under the sea.

## Other ways that were looked at

| Way | Why not |
| --- | --- |
| S. Hillaire (2020) as it stands: tables by height, sky as seen from the eye, haze as a solid picture | it is what mote has, and it is kept. It takes the planet for solid: no table has a row for a look or a ray of sun through it |
| E. Bruneton (2008, 2017): all light in a table of four dimensions | the same limit, and a large table that must be made anew for every bite of a spade |
| Every pixel marches the ball and asks the sun's picture at each step | 28 steps show each shaft as bands. The 100 or more that smooth shafts need cost four times as much, at full resolution |
| The whole of the air as a solid picture of 160 x 90 looks | the skin of the air is a hundredth of a cell thick from orbit: rings and a grey rim. That is why pixels already march for themselves above 7 km |
| Air as a field in cells of the world, moved by winds | what clouds may want one day. For a ball that is the same all round it is waste |
| Gas giants as in games: a ball of one colour with a soft rim | nothing can hang in it, and nobody can fly in |
| Taking air away over holes, but better | gas does not do that, and every shape brings rims of its own |

## What it does not do

- Pieces throw shade into the gas in cells of 105 km. A piece smaller than about 50 km throws none.
- When land goes, the shade it threw into the gas starts to fade some 0.4 s later: so long the sun's picture takes to come. The sun's view knows of it sooner ([one view from the sun](shadow-plan.md)), and could tell the air.
- The ball is still. Holes make no wind, and the gas does not know on which side the land went missing.
- A heap piled up beyond the air has none of its own.

## Sources

- S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique", 2020: https://blog.selfshadow.com/publications/s2020-shading-course/hillaire/s2020_pbs_hillaire_slides.pdf
- E. Bruneton, "Precomputed Atmospheric Scattering: a New Implementation", 2017
- "VIRUP", a universe viewer, and how it draws the air of planets: https://arxiv.org/pdf/2110.04308
- Gas giants by marching through layers: https://gamedev.net/blogs/entry/1388471-glsl-gas-giants-atmospheric-scattering/
- How another engine took over Hillaire's way for views from space: https://github.com/bevyengine/bevy/pull/20766
