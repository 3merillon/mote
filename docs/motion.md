# Independent motion and shallow water

These are two small experiments for mote.gs. The moving patch asks whether the renderer can
keep a moving surface sharp as it crosses a stationary one. The pool asks whose motion to
follow when the same pixel shows moving water and a stationary stone underneath.

Use `npm run dev`, open `/motion.html` and press **1** for the patch or **2** for the pool.
**Space** pauses, **.** steps, **U** toggles history and **I** draws at two thirds of the
displayed resolution. The interactive view runs on the CPU. Its reference and difference
views take nine samples per pixel. The separate GPU button runs only the patch.

`node src/check/motion/run.ts` runs the sixteen CPU checks. Append
`--json scratch/motion.json` for the measurements. The page also runs them in a worker.
Either route tests the same code under `src/check/motion/`. The live coast below has its own shader. The two inspector pages are served in development only.

## E4. A moving opaque patch

A marked patch moves across a picket fence and behind a foreground rock. Each point
has a known previous location. Subtract whole steps before converting the small
difference to metres. The check recovers a 4 mm movement at 6,371 km where subtracting
absolute 32-bit positions lost it entirely.

The CPU model follows the upscaler's sample shifts, five-tap history lookup, depth
test, variance clipping and sharpening. It uses a separate software splat rasteriser.
It does not reproduce GPU rounding, gap closing or the production filter. For each frame
the comparison draws the same scene at the same time with 16 samples per pixel.
Errors below are mean absolute RGB differences in steps of 255 on the patch itself.
The still camera samples frames 10, 14, 18, 36 and 38, the strafes 12, 16 and 20.

| Drawing for 216 x 120 | Camera only | Discard moving history | Reproject patch | Reverse the velocity |
| --- | ---: | ---: | ---: | ---: |
| Native, still eye | 33.54 | 15.40 | 14.94 | 28.06 |
| 144 x 80, still eye | 37.15 | 22.66 | 19.84 | 36.27 |
| Native, strafe right | 28.94 | 13.73 | 10.62 | 25.18 |
| Native, strafe left | 30.51 | 14.36 | 11.78 | 25.48 |

With the eye still at native size, error in the wake fell from 28.29 to 15.02. Discarding
history alone did slightly better there at 14.45. On the patch, reprojection also lowered
the 99th percentile from 83.4 with rejection to 70.8. Still-scene output agreed exactly
and stationary picket shimmer stayed at 0.110. An inverted velocity was worse than true
motion. Camera-only can look worse even than the inverted control because the still-eye
rule widens the clipping range while the patch moves.

### On the card

`npm run check -- "moving patch"` runs both sizes. The inspector's
`Compare E4 on GPU` runs the selected size. Each packs a rigid patch into the last pages of an ordinary scene and
updates their origins in whole steps. The test uses the actual renderer, filter, history
and sharpening. Its check-only version of `upscale.wgsl` looks up the winning splat
number at the nearest tap in the 3 by 3 neighbourhood. A single threshold identifies
the moving pages. A uniform gives the one translation and the discard switch. This
trick is specific to this scene. Overlapping independent objects would need separate
transforms. A gap filled after rasterisation may have no winning number.

The four versions replay 32 stationary and 40 moving frames each. Seventy-two covers
whole cycles of both shift sequences. At five positions, stop and rebuild history
for at least two cycles, ending on the same shift. This is a settled reference.
Compare over the **whole screen** after sharpening. Check that motion beats camera-only
and reversed motion, and that the last stationary frame matches exactly. No timing
claim follows from these readbacks.

RTX 4090, Chrome 159 on Linux. Each cell gives the mean absolute colour error in steps
of 255 and the largest of the five frame p99 values. The screen was 480 x 270.

| Drawn | Camera only | Discard moving history | Reproject patch | Reverse the velocity |
| --- | ---: | ---: | ---: | ---: |
| 480 x 270 | 0.528 / 14.7 | 0.321 / 7.0 | 0.339 / 7.3 | 0.460 / 11.7 |
| 320 x 180 | 0.590 / 27.0 | 0.330 / 11.0 | 0.357 / 10.0 | 0.547 / 22.0 |

The frozen maximum difference was zero at both sizes. Discarding history gave
the lowest whole-screen mean in both runs. Reprojection gave a slightly better
worst frame p99 when upscaling. Keep both controls for an eventual moving scene.
This test does not establish that a velocity buffer is worth its cost.

### Eye test

Stop the camera and alternate camera-only, rejection and reprojection. Look for two
edges as the patch crosses a picket and a flash as it clears the rock. Strafe left
and right and repeat with U and I. Watch the pickets well clear of the patch too.
Reverse the velocity to make an error easier to recognise.

## E5. A shallow pool

A separate nearest-water layer sits in front of the opaque picture. It retains the
bed depth for transmission and tests foreground objects before refracting a sample.
The test applies absorption in linear light, adds sky reflection and a sun glint,
then applies haze between the eye and the surface. It models one interface seen
from above. There is no fluid solver, interaction with the live terrain, underwater
camera, breaking surf or ocean horizon.

The sloping bed and ruler fall 26 cm per metre. The ruler sits 8 mm above the nominal
bed. The earlier open-sided fixture showed magenta even without a hole, and the ruler
had a different gradient. Three retaining walls and matching slopes closed the fixture.
An intact oblique view and an intact grazing view must each have zero missing bed pixels.
At 200 x 120 deliberately removing part of the bed exposed all 32 missing pixels.

* Independent intersections with the level surface and ruler planes agreed with the
  measured path to within 0.00000042 m over 840 ruler pixels. Maximum linear colour
  error was below 0.00000009. Applying haze before absorption or multiplying extinction
  by 1.6 raised mean error to 0.0071 or 0.0172 respectively.
* The foreground rock won wherever it was nearer. Rejecting foreground samples
  prevented 116 leaks. Turning off the guard produced all 116.
* Flat and normal-only water left the waterline fixed. Displacement moved it 3.20
  pixels and changed the mean ruler path by 6.84 cm across four wave phases.
  Unresolved wave slopes increased roughness from 0.041 at 5 cm spacing to 0.243
  at 45 cm.

### Which motion should a water pixel use?

Fixed oblique camera, displaced waves, frames 12, 16 and 20. Values are mean absolute
colour differences in steps of 255. The glint region includes highly reflective pixels
selected by the response mask. The dry control includes only ground that has stayed
clear of water throughout the preceding frames, excluding the sharpening footprint.

| History rule | Submerged stone | Glint region | All water |
| --- | ---: | ---: | ---: |
| Camera and bed depth | 4.10 | 21.04 | 2.82 |
| Follow the moving surface | 5.55 | 19.66 | 2.75 |
| Follow the bed, reduce history on reflections | 4.12 | 12.22 | 2.57 |
| Discard all water history | 7.83 | 13.68 | 3.09 |

Use bed motion as a starting point for a GPU trial. A changing reflection should keep
less history. Following the surface moved submerged stones with the waves. Discarding
all water history gave up stable detail. The dry control matched camera-only exactly
for both the suggested rule and full rejection. This excludes recently uncovered sand,
where prior wet frames still matter.

### Eye test and rollback

Use **2**, choose the bank and compare the three wave variants. The shoreline should
move only with displacement. Change to the ruler and watch the stones as the glint passes.
Turn off foreground rejection to see the red rock bleed. Inject a gap to see magenta.
Try `moteMotion.waves(0)`, `moteMotion.extinction(1.6)` and `moteMotion.reset()`.
A double waterline, sliding stone or missing rock rules the version out.

Closing the inspector discards the scene. Removing `motion.html`, `src/check/motion/`
and the optional gather inputs in `Upscaler.load` removes the experiment. The live coast is independent of the inspector.


## The live coast

Open `/?water=1`. The camera starts at a measured bay on the planet, with the sun at 16:39 local time.
Hold **L** and drag towards 17:40 to see evening light reach across the water. Use **N** to freeze
the waves without freezing the light. Press **J** to see the same splats without water.

The ordinary draw shades and filters the bed, including its shadows. After the terrain pop meter,
the GPU advances the local waves, shades the water into the earlier shade target and draws spray
over it. The coast needs no extra screen-sized texture or CPU readback. The fourth channel holds the bed depth in clear shallows and the surface depth
in deeper water. A negative sign reduces history on moving reflections, glints and foam. The upscaler uses the
magnitude for geometry. With smoothing off, presentation uses the very same composite.

The mean sea is a sphere. Eight trains of waves, 2.39 to 20.1 m long, move its surface. Each travels
at the deep water speed for its wavelength. A quadratic term raises and narrows the crests. Subtracting
its average keeps the level slider centred. The eye height and phases are reduced in double precision
before upload. At the default setting the incoming swell rises by at most 0.687 m.
The solver allows a further 0.26 m of reflected displacement.

Search from the near side of the possible wave heights towards the back, then refine the first sign
change four times. The first crest can hide the next. Very thin grazing tips can fall between samples.
The gradient of the same waves tilts the reflections. Twelve smaller slope contributions break up
the highlights. Displacement fades over 160 to 420 m and at grazing angles. Unresolved slopes widen
the glint. Close to the water, the short trains could line up in rows even when the swell was
off. Bend their phases through moving patches of wind at 4 m, 50 cm and 12.5 cm. Each scale
travels at its own speed and bends the next. Vary the strength and tilt as well as the spacing.
The lens uses the same phase shifts where the ripples meet it. All three scales fade with
pixel size. They leave the swell, shore crossings and motion of the breakers alone.

In the distance the last few visible sine waves used to leave a grid in the sun. Fade their slopes
into irregular patches of wind over 65 to 280 m, earlier if a pixel covers a large area. Blend adjacent
noise scales as the footprint grows. The pattern uses world coordinates.

### Where waves meet rock

The GPU carries a height correction, vertical speed, effective depth and foam in two alternating
256 by 256 half-float textures. They cover an 80 m square. At each point on the mean sea the stored
field gives clearance from rock, including beside a wall. Treat that as a shallow water depth up to
2.25 m. The smaller depth on either side of a cell face sets the flux across it. Solid faces pass
none. A change in depth across the incoming wave slope drives the reflected wave. Advance velocity
before height with a step capped at 36 ms. The outer band absorbs outgoing waves.

The grid scrolls in whole cells without resampling. Its influence fades near the edge and between
40 and 65 m above or below sea level. Changing sea level, flying beyond the patch or a long time
jump clears the simulation. Q holds the wave clock and the solver. Each cell owns a slot for spray
in a circular buffer. A strong rising impact can launch a soft splat on a ballistic arc. It fades
on descent, disappears below the moving surface and respects the opaque depth.

High, steep crests and shallow water catch foam. Its pattern follows the horizontal motion of the water.
At each exposed stone near the waterline, sample eight recent wave heights 0.35 s apart. Darken the stone
according to how recently a crest reached it. This works after a turn and while paused. The clock alone
reproduces the wet band. To isolate these effects, try `mote.foam(0)` and `mote.damp(0)`.

A reflected ray checks the visible splat depths, refining its first crossing five times. Missing parts fall back to the sky.
Transmitted light comes from the bed, with a small offset accepted only for a neighbour of similar depth
below the surface. Absorption differs by channel. The pass takes out the bed's haze in shallow water and
applies haze to the surface. Direct sunlight asks the same sun charts as the ground.

At orbital distances, one step of the half-precision depth can be taller than a mountain. Between 12 and
60 km up, coverage shifts to one sample of the stored parent field at the sea crossing. No march or
formula for the terrain height. This makes a coarse coastline from space. The field loses small stones
and arches at that scale.

### Breaking waves

In the shallows the top of a wave travels farther forward than the foot. To ask whether a point
is wet, shift it back along the direction of the dominant waves by an amount that grows with
height, then sample the displaced sea. A vertical line can now pass through a lip, through air and
back into the sea. The surface normal can point down beneath the lip. The shift fades with
clearance from rock and distance from the local grid centre.

A steep rising face feeds foam into the grid. Each cell draws some foam from its upstream neighbours
and loses it gradually. Droplets from a spill travel forward as they fall. For comparison, pause with
Q and set Breaking waves to zero. The reflected waves and foam already in the grid remain.

### Crossing the waterline

Press **N** then **,** (comma) for a still view just off the rocks. That key places the camera once using the
incoming swell. Local rebounds can shift the line a little. Tap **C** to sink or **Space** to rise.
Press **N** again to let the waves pass across the lens. **R** returns to the high view.

Near the surface, start each ray on a dome of radius 0.36 m, shortened where rock is closer.
Compare that point with the displaced sea, including the local rebound and breaking lip. The six
shortest ripple trains add a few millimetres of relief that fades over the next 12 cm of the ray.
Where the wave meets the dome, bend two samples of the opaque picture towards each other along
the projected wave normal. A bright upper edge and a darker tinted fold suggest a film of water.
The film uses the dome depth and takes less history so a passing crest leaves little trail.
This is a screen-space approximation. Only colours within the frame are available.
Compare with `mote.rim(0)` to remove the film or `mote.port(0)` to start every ray at the eye.

The eye follows the same terrain collision rules on either side.
Look for the first crossing in either direction. Underwater, the nearer of that crossing and the
opaque bed sets the optical path. Red light falls away first. Looking up, refraction concentrates
the sky in Snell's window. Beyond the critical angle the underside reflects the water and visible
terrain. The moving light on stones estimates focusing from ripple curvature along the refracted sun.

The sea fills low ground including enclosed basins. This is a local approximation to wave scattering.
The incoming waves keep their deep water speeds. The field misses some loose stones.
The curl approximates the shape of a breaker. It and the spray do not conserve water volume. Only the first interface is shaded. The sky seen
from below is approximate and reflections can lose terrain outside the screen. Return to `/` to
leave the trial.

### Listening

The first click or keypress starts a stereo Web Audio mix. Filtered noise supplies wind, rustling
and water. Short pitch sweeps make distant daytime calls and the bubbles on entry. Three patches
along the incoming wave front drive a low impact, rush and longer hiss. Turn to hear their positions
change. E mutes the world. Q pauses the surf while the wind and birds continue.

The mixer samples the incoming wave phases in double precision and estimates shallows from the
walker's clearance. It reads nothing back from the GPU, so individual rebounds, spray and the
exact instant of passing through a folded lip can differ from what is heard. High frequencies
fall away on submersion. Gain fades out towards orbit and the browser suspends the mix in a hidden tab.
