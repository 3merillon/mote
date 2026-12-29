/**
 * WHY: the checks of flying, keys and settings need neither a card nor a browser, so they run here in under a minute: `node scripts/hands.ts`, or
 * `node scripts/hands.ts "a part of a name"`. Vite reads the engine's files, for some of its figures stand in the shaders. The full run (check.ts) has them as well.
 * One after the other they take three minutes, and nobody who changes a line waits that long. So several processes go through the list, and each does what no other has taken yet.
 */
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { createServer } from 'vite';
import type { freeChecks } from '../src/check/free.ts';
import type { Check } from '../src/check/hands.ts';

const HELPS = '--helps';        // one of the several
const only = process.argv[2] === HELPS ? undefined : process.argv[2]?.toLowerCase();

/** Goes through the list and does those that are its own. */
async function go(isMine: (name: string) => boolean | Promise<boolean>): Promise<{ ran: number; failed: number }> {
    const server = await createServer({ logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
    let ran = 0, failed = 0;
    const check: Check = async (name, run) => {
        if (!(await isMine(name))) return;
        ran++;
        const began = performance.now();
        const [pass, said] = await run().then((report) => [true, report], (error: unknown) => [false, error instanceof Error ? error.message : String(error)]);
        if (!pass) failed++;
        console.log(`${pass ? 'pass' : 'FAIL'}  ${name}: ${said} (${((performance.now() - began) / 1000).toFixed(1)} s)`);
    };
    try {
        await ((await server.ssrLoadModule('/src/check/free.ts')) as { freeChecks: typeof freeChecks }).freeChecks(check);
    } finally {
        await server.close();
    }
    return { ran, failed };
}

async function shareOut(): Promise<{ ran: number; failed: number }> {
    const taken = new Set<string>(), all = { ran: 0, failed: 0 };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(6, availableParallelism() >> 1)) }, () => new Promise<void>((done) => {
        const one = fork(import.meta.filename, [HELPS]);
        let ended = false;
        one.on('message', (told: string | { ran: number; failed: number }) => {
            if (typeof told === 'string') { one.send(!taken.has(told)); taken.add(told); } else { ended = true; all.ran += told.ran; all.failed += told.failed; }
        });
        one.on('exit', () => { if (!ended) { all.failed++; console.log('FAIL  one of the processes ended before its checks were done'); } done(); });
    })));
    return all;
}

if (process.argv[2] === HELPS) {
    const told = await go((name) => new Promise((answer) => { process.once('message', answer); process.send!(name); }));
    process.send!(told, () => process.exit(0));
} else {
    const { ran, failed } = only ? await go((name) => name.toLowerCase().includes(only)) : await shareOut();
    console.log(failed > 0 ? `\n${failed} failed.` : ran === 0 ? 'No check has such a name.' : '\nAll checks passed.');
    process.exit(ran > 0 && failed === 0 ? 0 : 1);
}
