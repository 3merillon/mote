# mote.gs | Phase 1 research brief

**Mission** · Make the entire world more believable, from orbit to the ground underfoot, without sacrificing performance.

**Repository** · [3merillon/mote](https://github.com/3merillon/mote/tree/main)  
**Team** · Lead agent, Opus 5.5 and NEON. Use the highest reasoning effort available to each agent.  
**Scope** · Research, invention and experiment design. Leave the repository unchanged during this phase.

## The question everyone should answer

**What could mote.gs do that would be difficult in a conventional engine, precisely because it generates its world from a field on the GPU?**

Explore the entire world and the technology that makes it possible. No subsystem has priority by default. The existing roadmap is useful context. Go beyond it. Search for ways to improve several aspects of realism at once, including ways to remove enough work from the current renderer to make a new capability affordable.

Pursue two lines of work in parallel.

1. **Find the newest credible work.** Identify what has become possible recently, who has demonstrated it, what changed and whether it transfers to mote.gs.
2. **Develop original approaches.** Start from the physics, perception and computational constraints of this engine. Propose mechanisms that may have no public implementation. Give each idea a prediction that could prove it wrong.

Return a broad research report, a ranked set of opportunities and a programme of experiments. Choose the first experiment only after comparing the full range of opportunities.

## 1. Establish what Mote can already do

This brief was prepared against [revision c0f0807a](https://github.com/3merillon/mote/tree/c0f0807ae263a54abff1e5b329e09b172d4ab2b6). Record the current commit and research date. Read [AGENTS.md](https://github.com/3merillon/mote/blob/main/AGENTS.md), the [README](https://github.com/3merillon/mote/blob/main/README.md), [plan](https://github.com/3merillon/mote/blob/main/docs/plan.md) and [engineering log](https://github.com/3merillon/mote/blob/main/docs/log.md). Separate working features, future plans, failed experiments and assumptions that newer technology might have changed.

At the reviewed revision, mote.gs uses TypeScript, WebGPU and hand-written WGSL to generate Gaussian splats from a procedural field on the GPU. Trace one frame and the life of one terrain brick. Identify where the engine creates, preserves, approximates and discards information.

| Inspect | Questions to answer |
| --- | --- |
| [Frame passes](https://github.com/3merillon/mote/blob/main/src/gpu/frame.ts) and [shaders](https://github.com/3merillon/mote/tree/main/src/shaders) | Where does work repeat? Which intermediate results could serve more than one purpose? |
| [Ground storage](https://github.com/3merillon/mote/blob/main/src/world/ground.ts) and [field](https://github.com/3merillon/mote/blob/main/src/shaders/field.wgsl) | What survives refinement and eviction? What could be reconstructed deterministically instead of stored? |
| [Lighting](https://github.com/3merillon/mote/blob/main/src/gpu/charts.ts) and [atmosphere](https://github.com/3merillon/mote/blob/main/src/gpu/air.ts) | Which estimates of light, exposure, occlusion or shelter already exist? How stale can they become? |
| [Upscaler](https://github.com/3merillon/mote/blob/main/src/gpu/upscaler.ts) and [governor](https://github.com/3merillon/mote/blob/main/src/gpu/governor.ts) | What breaks when the world moves independently of the camera? Where does frame time vary? |
| [Checks](https://github.com/3merillon/mote/tree/main/src/check) and [benchmarks](https://github.com/3merillon/mote/tree/main/src/bench) | Which regressions are detectable today? What could get worse while every existing test still passes? |

Identify the most obvious signs of an artificial world at several distances, both still and moving. Use the [live demo](https://mote.gs), [author's footage](https://x.com/3merillon/status/2134029486584901721), project imagery and real-world references. Label observations, inferences and anything you could not inspect.

## 2. Search the whole world for opportunities

Use this table to check coverage **after each agent has independently formed ideas**. Add missing categories. For each area, identify the most convincing visible improvement, the leading recent approach, a less obvious alternative and the likely performance bottleneck. Record an evidence gap when a credible approach cannot be found.

| Area | Questions worth investigating |
| --- | --- |
| Planetary structure and geology | Can tectonics, erosion, drainage, sediment and rock strata produce coherent continents, cliffs, caves and individual stones? |
| Ecosystems and vegetation | Can soil, light, competition and disturbance explain where species grow, how forests age and why a clearing exists? How do leaves move and transmit light at different scales? |
| Wildlife and people | How can distant populations become believable individuals with locomotion, contact, group behaviour, anatomy, skin, fur and clothing as the viewer approaches? |
| Settlements and infrastructure | Can terrain, resources and travel generate plausible roads, farms, buildings, interiors, utilities and wear? How should crisp edges survive splat rendering? |
| Materials and surface detail | How can roughness, grain, fibres, translucency, weathering, dust and scratches respond to light, use and viewing distance? |
| Light and visibility | Investigate indirect light, contact shadows, reflections, transparency, caustics, emissive surfaces and light transport through vegetation and interiors. |
| Sky, climate and seasons | Connect celestial motion, atmosphere, clouds, wind, precipitation, temperature, snow and regional climate across space and time. |
| Water and other fluids | Connect groundwater, streams, rivers, lakes, oceans, foam and underwater visibility to terrain, weather, sediment and moving bodies. |
| Physics and persistent change | Investigate contact, deformation, fracture, digging, fire, smoke, cloth, footprints and recovery. What should remain when the viewer returns? |
| Motion, perception and sound | Study scale cues, parallax, exposure, temporal stability, spatial acoustics, occlusion and synchronisation between visible events and sound. |
| World representation | Explore new splat representations, sparse fields, multiscale statistics, procedural synthesis, compression and selective use of learned representations. |
| GPU execution and scalability | Investigate visibility, scheduling, memory traffic, shared computation, reconstruction and ways to spend less work where the difference is imperceptible. |

**Look for interactions.** A fallen tree could interrupt a path, open a gap in the canopy, redirect sunlight and change the plants growing below it. Ask what minimal state could make those consequences agree, even after a trip to orbit and back. Find your own examples across unrelated areas.

## 3. Find the latest technology

Use the actual research date. Search the **last 90 days first**, then the **last 12 months**. Check for new releases, follow-up papers, corrections and faster implementations immediately before finalising the report.

- Search recent papers, preprints and supplementary material from SIGGRAPH, SIGGRAPH Asia, HPG, EGSR, I3D, Eurographics, CVPR, ICCV, ECCV and relevant specialist venues. Follow authors to their project pages and source code.
- Inspect GitHub releases, commits, pull requests and issues. Check WebGPU and WGSL proposals, browser implementation status, GPU vendor research, engine development notes and working demonstrations.
- Search X, developer forums, technical talks, YouTube and Reddit. Follow promising footage back to the author, original method, repository and measurements. If access is limited, record the gap and continue elsewhere.
- Start X searches with `#WebGPU`, `#WGSL`, `#GaussianSplatting`, `#GraphicsProgramming`, `#RealTimeRendering`, `#ProceduralGeneration`, `#NeuralRendering`, `#GPUComputing`, `#SIGGRAPH` and `#GameDev`. Expand using author names, paper titles, specific problems and recently coined terms. Search beyond hashtags.
- Look outside graphics. Investigate remote sensing, ecology, optics, computational physics, signal processing, robotics, neuroscience and data compression. Explain which mechanism transfers and which assumptions fail.

For each finalist, record the **original method date**, **latest substantive advance**, source links, hardware, workload, maturity and closest competing result. A new post about an old technique does not make it new. Use older work for foundations, comparisons or an explicitly identified new adaptation. If an area has no recent advance, say so.

Distinguish shipping WebGPU features from experimental flags, proposals and native-only demonstrations. For techniques that rely on native APIs, specialist hardware, training or offline preprocessing, explain the cost and what could be reproduced in WGSL. Distinguish captured scenes from a world generated during play.

Check licences separately for code, assets, datasets and model weights. Recommend direct reuse, adaptation, independent implementation or rejection. Where source is unavailable, separate what you observed from what you inferred about the implementation.

## 4. Invent independently, then challenge each other

All three agents should search broadly and propose original mechanisms. Use these responsibilities to deepen coverage.

| Agent | Lead responsibility | Challenge to bring back |
| --- | --- | --- |
| Lead agent | Engine architecture, world representation and integration | Identify an assumption that could be removed to simplify several systems at once. |
| Opus 5.5 | Physical processes, perception, living worlds and research from other disciplines | Derive an approach from first principles that produces several believable consequences from one cause. |
| NEON | GPU algorithms, new hardware capabilities, memory and performance | Design a way to eliminate an existing cost, then show which new capability the savings might support. |

If an agent is unavailable, cover its assignment and disclose the gap. Do not attribute a review or agreement to an agent that did not participate.

### Run three rounds

1. **Independent invention.** Before sharing proposals, each agent should identify a visible failure, derive what information is actually needed to fix it and develop at least two distinct mechanisms. Include one idea that challenges a basic design assumption. Record a short proposal before searching for the closest prior art.
2. **Search for disproof.** Exchange proposals. The reviewer must find the nearest existing work, strongest simpler competitor, a pathological scene and the first likely bottleneck. Try to show why the idea would fail or why someone may have abandoned it. Revisit rejected techniques only when a specific constraint has changed.
3. **Recombine and refine.** Combine compatible discoveries from different areas. Remove a component at a time on paper and predict what would be lost. Develop the strongest unconventional candidate alongside the strongest practical one. Preserve a credible high-risk idea even if its payoff is uncertain.

### Questions to break familiar assumptions

- If you could add no new per-frame pass, what information already computed by Mote could create a visible new capability?
- If detailed simulation were affordable for only the nearest few metres, what state must distant regions retain so the world still evolves coherently?
- When a million small objects become a few pixels, which properties of their combined motion, colour, shadow and sound must survive? Can one representation preserve several of them?
- Could a physical process determine where detail is needed more reliably than distance alone? How would you prevent flicker or runaway work?
- Which expensive operation could disappear if the world were represented differently? What would that break elsewhere?

**Example of the expected depth, offered as an unverified hypothesis.** When a forest recedes, could each terrain brick retain a compact summary of how its canopy transmits light and moves in wind? Could the same summary drive distant shading, moving silhouettes and the distribution of nearby branches when detail returns? Compare it with separate representations. Challenge it with low sunlight, a fast camera turn and a tree removed before the brick is evicted. Reject it if the summary costs more than the work it replaces or reconstructs a different forest. Develop independent ideas beyond this example.

### What an original proposal must contain

- **Claim and prediction.** Describe the visible result, the mechanism and a measurable prediction. Name the closest prior work and isolate exactly what differs.
- **Technical design.** Supply a diagram, equations or concise pseudocode where useful. Identify data layout, units, update frequency, dependencies, integration points and behaviour across scale changes.
- **Cost model.** Estimate bytes per element, total memory, bandwidth, work per frame and worst-case growth. Show assumptions and uncertainty. Identify work removed, shared or deferred and when deferred work must be repaid.
- **Decisive test.** Compare against the strongest simple alternative. Specify the cheapest experiment, what success looks like and what observation would disprove the claim.

Classify each idea as established, recently advanced, a new combination, or a speculative mechanism. Report where and how you checked for prior work. Use “no close match found in the sources searched” when justified. Never claim a world first from an unsuccessful search.

## 5. Protect performance and visual quality

**A candidate qualifies for adoption only after matched tests show a visible improvement without a material performance regression.** During this research phase, report estimated costs and design the tests. Leave unmeasured candidates marked unverified.

Respect the current repository rules. At the reviewed revision these include 64-bit atomics, at most eight storage buffers per shader, packed field values, camera-relative precision and exact terrain ray marching confined to checks. Preserve the existing supported desktop path. Assess wider browser and mobile feasibility separately. Mark proposals requiring an architectural change or unavailable feature as research directions with explicit dependencies.

Design a comparison with four configurations whenever savings are claimed.

| Configuration | What it isolates |
| --- | --- |
| A. Current Mote | Baseline quality, timing variance and memory use |
| B. Optimisation alone | Savings and any quality loss introduced by the optimisation |
| C. New capability alone | Full cost and visible benefit before offsets |
| D. Both together | Net result, interactions and whether the savings survive |

- Match commit baseline, hardware, browser, route, world seed where applicable, time of day, detail, render resolution, display resolution and upscaling. Compare native and upscaled modes separately. Never conceal a cost by silently reducing quality.
- Use `npm run bench` with the repository's idle-GPU safeguard. Repeat baseline runs to establish noise and choose a meaningful tolerance before comparing candidates. If results cannot resolve a regression, report them as inconclusive.
- Compare median, 95th and 99th percentile frame times, CPU and GPU costs, per-pass timing, memory, bandwidth, loading, streaming delays and stutters. Include cold starts, warm runs, long sessions and rapid changes of view. Label every number as measured, source-reported, estimated or unknown.
- Test from orbit to close-up, at rest, during a fast turn, at a level-of-detail boundary and on a return visit after eviction. Add the worst case for each technique. Test promising techniques together before counting shared savings twice.
- Compare matched stills and motion against real references. Where possible, use blind A/B review. Check physical consistency, scale, contact, lost detail, shimmer, ghosting and popping. Describe what the owner should see, where to move and which failure to look for.
- Specify relevant `npm run build` and `npm run check` coverage and any new independent checks required. Identify the rollback point for each future prototype.

## 6. Deliver one report the team can act on

Start with a one-page recommendation. Name the biggest realism gap, most promising recent advance, strongest original hypothesis, best opportunity to recover GPU time and first experiment worth running. Explain why each earned its place.

Include the following supporting material.

1. **World coverage.** Show what you investigated in every area, discoveries outside the initial list, interactions between systems and unresolved gaps.
2. **Dated technology review.** Link primary sources, working demos, code, licences and competing results. Separate what works today from what still depends on a research result or platform change.
3. **Original proposals.** Present the strongest mechanisms, prior-art comparisons, predictions, costs, reviewer objections and revisions. Include promising failures and why you set them aside.
4. **Ranked comparison.** Compare visible benefit, number of systems helped, net frame time, peak memory, evidence quality, risk and effort. Retain separate rankings for practical improvements and high-risk experiments. Explain uncertainty without inventing precision.
5. **Experiment programme.** Propose a sequence of independent tests, dependencies, success and rejection criteria, manual checks and rollback plans. Include one experiment that could invalidate a major assumption cheaply.
6. **Roadmap.** Group opportunities by what can be tested now, what depends on another discovery and what needs future hardware or browser support. Explain how the most promising systems would work together within one frame budget.

**Stop after the report.** Leave implementation, commits and pushes for a separate task. A well-supported negative result is useful. A breakthrough is earned by demonstrating a better result under the same constraints.
