/**
 * WHY: the checks of flying, keys and settings need neither a card nor a browser, so they run here in a few seconds: `node scripts/hands.ts`, or
 * `node scripts/hands.ts "a part of a name"`. Vite reads the engine's files, for some of its figures stand in the shaders. The full run (check.ts) has them as well.
 */
import { createServer } from 'vite';
import type { cockpitChecks } from '../src/check/cockpit.ts';
import type { diveChecks } from '../src/check/dives.ts';
import type { Check, handChecks } from '../src/check/hands.ts';
import type { landingChecks } from '../src/check/landings.ts';

const only = process.argv[2]?.toLowerCase();
const server = await createServer({ logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
let ran = 0, failed = 0;
const check: Check = async (name, run) => {
    if (only && !name.toLowerCase().includes(only)) return;
    ran++;
    const began = performance.now();
    const [pass, said] = await run().then((report) => [true, report], (error: unknown) => [false, error instanceof Error ? error.message : String(error)]);
    if (!pass) failed++;
    console.log(`${pass ? 'pass' : 'FAIL'}  ${name}: ${said} (${((performance.now() - began) / 1000).toFixed(1)} s)`);
};
try {
    await ((await server.ssrLoadModule('/src/check/hands.ts')) as { handChecks: typeof handChecks }).handChecks(check);
    await ((await server.ssrLoadModule('/src/check/dives.ts')) as { diveChecks: typeof diveChecks }).diveChecks(check);
    await ((await server.ssrLoadModule('/src/check/landings.ts')) as { landingChecks: typeof landingChecks }).landingChecks(check);
    await ((await server.ssrLoadModule('/src/check/cockpit.ts')) as { cockpitChecks: typeof cockpitChecks }).cockpitChecks(check);
} finally {
    await server.close();
}
console.log(ran === 0 ? 'No check has such a name.' : failed === 0 ? '\nAll checks passed.' : `\n${failed} failed.`);
process.exit(ran > 0 && failed === 0 ? 0 : 1);
