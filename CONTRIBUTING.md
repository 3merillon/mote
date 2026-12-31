# Contributing to mote.gs

A useful bug report includes the place, keys, direction of travel and what changed on screen.
For a rendering issue, a screenshot and quality setting help. Check the image for private details.
For a performance report, close other GPU workloads and run the [flight benchmark](README.md#run-the-flight-benchmark).
Review the text first and share only the details you are comfortable making public.

## Find the right system

- [Terrain guide](docs/terrain.md) covers materials, the World Tree, snow and their links to movement and light.
- [Engine map](docs/engine.md) explains the frame, memory layout and rendering conventions.
- [Engineering log](docs/log.md) records measurements, experiments and known limitations.
- [Original design](docs/plan.md) gives the motivation for the first seven steps.

## Make a change

1. Install Node.js 24 or newer, run `npm ci` and start `npm run dev`. Open [localhost:5200](http://localhost:5200).
2. Keep the change focused. Explain why a new module exists, keep the code independent of other projects
   and retain licence notices beside derived work. Use British spelling in the interface and documentation.
3. Pick a [check](README.md#check-it) that exercises the change. For a fix, show that the previous code fails it.
   Use `node scripts/hands.ts` for CPU checks and `npm run check -- "part of a name"` for a focused browser run.
   Check both atomic paths when changing the renderer. Build with `npm run build`.
   Some older checks fail on `main` as well, mostly because the snow or the sand they look at is no longer there.
   They are listed at the end of the newest long run in the [log](docs/log.md). Compare with `main` before you
   blame your change.
4. Describe how to reproduce the change by hand. Include a place, the controls to use and what a regression
   would look like. Compare the same view and settings. For timings, report the resolution, GPU, browser and
   atomic path. `npm run bench` checks that the GPU is idle.
5. Include the relevant measurements and any remaining limitations. Keep screenshots and test output in
   `scratch/` unless the files are part of the documentation.
