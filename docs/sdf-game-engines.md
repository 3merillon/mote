# What Tykra's cloth demo means for mote.gs

21 December 2026. Research by NEON and the project assistant. This note records
what the supplied Matter Lab footage demonstrates and proposes a first experiment.
The [first cloth trial](log.md#2026-12-21--cloth-on-the-bay-rocks) is now playable at `/?cloth=1`.

**Try one draggable cloth patch over a sphere, then drop it onto the rocks at
the bay.** Keep the current renderer. The field tells us where an obstacle
is and which way to push. The cloth solver determines how a pull travels
through the fabric. The material determines whether a fold looks like velvet
or woven wool. We can test each part independently.

## What the clip shows

The supplied 77-second clip and screenshot credit Tykra, @ty_kra_lab.
The post describes SDF technology and custom procedural materials.

| Time | Observation | What to reproduce |
| --- | --- | --- |
| 0 to 22 s | Red fabric covers a box among angular coal fragments. The camera moves close to the edges and pulls back to show the bounded scene. | Broad folds bridge small gaps. Corners should stay covered as the view changes. |
| 29 to 42 s | A dropped sheet wrinkles on the coal. Pulling a point gathers the cloth around it. | A local grab moves neighbouring folds without stretching the whole sheet like rubber. |
| 43 to 54 s | Cloth drapes over a polished sphere, lifts clear and falls to one side. | A known sphere gives us an independent contact test. Watch where the cloth sticks and releases. |
| 57 to 76 s | Close views show fabric fibres and a tartan weave following the folds. | Mark a thread and follow it during a pull. The pattern should remain attached to the cloth. |

The footage does not identify the numerical solver, how self-contact is handled,
whether the fabric itself is stored as a field, or how the coal and threads are
rendered. The on-screen timing covers the whole demo on unidentified hardware.
It cannot tell us the cost of the cloth or predict performance here.

## What has changed in game engines

A signed distance field stores or computes the distance to a surface, with
opposite signs inside and outside. For an ideal SDF the gradient points outwards
with unit length wherever differentiable. An interpolated terrain field can
depart from that ideal. The useful advance for this project is sharing a
field across several systems while paying for fine detail only where needed.

- [Claybook's GDC 2018 talk](https://media.gdcvault.com/gdc2018/presentations/Aaltonen_Sebastian_GPU_Based_Clay.pdf)
  shows editable clay, fluid simulation and rendering in a bounded game world.
  Dynamic fields already have a history in shipped games.
- [Epic's mesh distance fields](https://dev.epicgames.com/documentation/unreal-engine/mesh-distance-fields-in-unreal-engine)
  support lighting and GPU particle collision. [AMD Brixelizer](https://gpuopen.com/fidelityfx-brixelizer/)
  builds sparse distance fields and uses them for indirect light. Both show how
  a field can serve a particular query while the visible surface has its own representation.
- [Sphere Carving](https://aparis69.github.io/SphereCarving/index.html) (2025)
  builds tight bounds around implicit shapes using empty space. This could help
  reject distant procedural obstacles. It does not solve a sheet's folds or contact.
- [XPBD](https://mmacklin.com/xpbd.pdf) (2016) gives control over compliance in
  a position-based solver. [Macklin et al. on SDF collision](https://mmacklin.com/sdfcontact.pdf)
  (2020) explain why testing only vertices can miss a sharp feature between them.
  These are candidate techniques for reproducing the behaviour we saw.

## How it fits here

The terrain already lives in GPU bricks. See [refine](../src/shaders/refine.wgsl)
and [emit](../src/shaders/emit.wgsl) for the field and the splats made from it.
[The walker](../src/shaders/feet.wgsl) and [kelp roots](../src/shaders/holdfast.wgsl)
both query [the stored field](../src/shaders/stored.wgsl). The root search follows
a vertical column. Cloth needs a query in all directions to slide under a ledge.

1. **Establish a reference.** Use a proposed 64 by 64 grid of material points
   with persistent rest coordinates. Keep positions local to a fixed `Spot`
   and form eye-relative positions only for queries and drawing. Run gravity,
   a pointer grab and XPBD stretch, shear and bend constraints at fixed time
   steps on the GPU. Use separate passes for conflicting writes or gather
   corrections from an earlier buffer. Start with one sphere and a rounded box.
2. **Test contact.** For a sphere with centre `c` and radius `r`, the signed
   gap is `length(p - c) - r`. When the gap is less than the cloth's half
   thickness, push out along the normal and limit tangential sliding with friction.
   Compare against the analytic sphere after every drop. Check edges and patch
   interiors as well as the points. A spike can pass through a quad whose
   corners all clear it. Fast grabs also need swept tests or smaller steps.
   Fold against fold needs a separate self-contact test.
3. **Move to real rock.** Start with `leaf_at` and `coarse`. Convert the value
   from cells to metres and account for gradient magnitude as `rock_at` does.
   The parent field misses loose stones. Compare a close drop on a protruding
   stone with the visible surface, then move the eye across a brick transition.
   If the cloth clips or jumps, test nearby stone shapes from the same rules as
   [stones](../src/shaders/stones.wgsl) and keep contact detail stable while
   the camera moves. Increasing solver iterations cannot recover missing rock.
4. **Draw deformed splats.** Sample the sheet in its rest coordinates, transform
   both local tangents with the folds and keep coverage as the camera approaches.
   Compare against opaque depth before the water composite. Use existing sun
   and sky charts for receiving light. Casting moving shadows needs separate
   updates. Keep the weave in fabric coordinates and average fine threads into
   colour and roughness following [skin](../src/shaders/skin.wgsl). For moving
   splats, test reduced history weight in [upscale](../src/shaders/upscale.wgsl)
   before adding previous-position motion for reliable reprojection.
5. **Reuse the contact query.** A small follow-up in the bay would push swaying
   kelp tips away from rock walls, then test the same contact normal on drifting
   debris. Keep roots pinned. Buoyancy, currents and drag still supply motion.
   Local digging would also require invalidating affected bricks, their neighbours
   and lighting. That is a separate step in [the plan](plan.md).

## How to judge the experiment

At the bay, drop the sheet, lift one corner over the sphere, release, then
drag it across rock. Inspect at a few centimetres, back away and return. Look
for exposed tips, hovering hems, jitter at rest, stretched checks, crawling
threads or trails behind moving folds. Repeat with the sun low and upscaling on.
A frozen sheet must hold still while the camera turns.

Keep the experiment opt-in. Check contact against an independent analytic
reference and record peak penetration, stretch and time to settle. Separate
GPU costs for constraints, terrain queries and splats in the guarded
`npm run bench` harness on an idle card. Compare the same scene with cloth off
and on. No frame-time saving or performance target is assumed.
