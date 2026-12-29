# mote.gs project instructions

Read [the original plan](docs/plan.md) and [the engineering log](docs/log.md) before changing the engine.
Follow [the contributor guide](CONTRIBUTING.md) and [the engine conventions](docs/engine.md).
Use the [terrain guide](docs/terrain.md) when changing the field or its consumers.

- Keep modules small. Give each file a header explaining why it exists. Use plain British English and avoid em dashes.
- Keep this project independent. Note adaptations in file headers and retain all third-party licence notices.
- Use one rendering path. Only pixel arbitration differs between 32-bit and 64-bit atomics. Preserve identical output.
- Never time a busy GPU or bypass the idle check in `npm run bench`.
- Finish each step with passing checks, a dated log entry and a short manual test for the maintainer.
  Give the starting view, controls and expected result. Report any outstanding failures.
- Leave commits and pushes to the maintainer. If explicitly asked to commit, describe the change without
  tool branding or a co-author line.
