# How far can you see waves from the rocks?

The bay opens 8 m above sea level. On a clear day, the geometric horizon
there is **10.1 km** away. A person with their eyes 1.7 m above the water
would have a **4.65 km** horizon. Use eye height above the sea, including
the height of the rock.

## What the planet hides

The sight line to the horizon is tangent to a sphere. With radius `R` and
eye height `h`, the right triangle gives a straight-line distance
`sqrt(h × (2R + h))`. The world radius here is 6,371,000 m. A tall crest
or a mountain can still show beyond this limit. A crest of height `c`
has its own tangent distance, roughly another `sqrt(2Rc)`, provided the
water in front does not hide it.

Refraction can lengthen the view. A common approximation uses an effective
radius of 7R/6, giving about 10.9 km from this ledge. Air temperature gradients
over water vary, so there is no single maximum. The renderer keeps straight
rays and a common radius for sea and land. [San Diego State University,
Distance to the Horizon](https://aty.sdsu.edu/explain/atmos_refr/horizon.html)

## What the eye and the screen can separate

One arcminute is a conventional detail threshold for 20/20 vision in a
high-contrast test. A one-metre feature seen face-on spans that angle at
about 3.4 km. Haze, contrast and intervening crests matter. Detecting a
glint is different from resolving the shape of a crest.
[National Academies, visual acuity](https://www.ncbi.nlm.nih.gov/books/NBK545523/)

Looking almost horizontally, two crests one wavelength apart appear much
closer together vertically than their distance on the water suggests.
For a flat patch seen head-on, the angular spacing is approximately
`atan(h/d) - atan(h/(d + L))` at distance `d` for wavelength `L`. Multiply
radians by the focal length in pixels near the centre of the view. At 2160
lines and a 60 degree vertical field of view that is 1,871 pixels per radian.
From 8 m up at 800 m range, a 20 m wave spans only 0.46 pixels between
crests. A 156 m wave spans about 3.05 pixels. Closer to the horizon the
curvature of the sea squeezes that spacing further.

## Which waves to draw

Deep-water gravity waves obey `L = gT²/(2π)`. A ten-second swell has
a wavelength of roughly 156 m. Different wavelengths travel at different
speeds and form moving groups. [American Meteorological Society,
Deep-Water Waves](https://geo.libretexts.org/Courses/American_Meteorological_Society/Introduction_to_Ocean_Sciences_6e_%28Segar%29/09%3A_Waves/9.07%3A_Deep-Water_Waves)

The eight local waves keep driving shore impact, spray and waterline crossings.
The distant surface adds five longer trains to the reflected light. It uses
the same clock and world positions. Each pixel covers a long, narrow patch
of sea. Project the wave vector onto both axes of that patch and reduce the
contrast of the train as its phase varies across the pixel. The last visible
waves depend on eye height, viewing direction, zoom and render resolution.

This is a shading approximation. The distant trains do not change collisions
or raise the silhouette above the geometric horizon. A crest too small to
resolve contributes to the appearance of rough water.
