/**
 * WHY: proves the passes against answers worked out another way. This file runs them, one after the other, and says what came of each; what they ask
 * stands in the others of this folder, one for each subject.
 */
import { openGpu } from '../gpu/device.ts';
import { Renderer } from '../gpu/frame.ts';
import { pictures } from './exact.ts';
import { freeChecks } from './free.ts';
import { groundChecks } from './ground.ts';
import { marbleChecks } from './marbles.ts';
import { governorHolds, halvesRound, nearestInTwoWords, placesHold, recordArrives, refinesExactly, slowCardIsNamed, worldIsRound } from './passes.ts';
import { must } from './tools.ts';

interface Outcome { name: string; pass: boolean; detail: string }
const outcomes: Outcome[] = [];

/** `npm run check -- flight` runs only the checks with that word in their name. */
const only = new URLSearchParams(location.search).get('only')?.toLowerCase();

async function check(name: string, run: () => Promise<string>): Promise<void> {
    if (only && !only.split('|').some((w) => name.toLowerCase().includes(w))) return;
    let outcome: Outcome;
    const began = performance.now();
    try {
        outcome = { name, pass: true, detail: await run() };
    } catch (error) {
        outcome = { name, pass: false, detail: error instanceof Error ? error.message : String(error) };
    }
    outcome.detail += ` (${((performance.now() - began) / 1000).toFixed(0)} s)`;
    outcomes.push(outcome);
    const line = document.createElement('li');
    line.textContent = `${outcome.pass ? 'pass' : 'FAIL'}  ${name}: ${outcome.detail}`;
    document.getElementById('list')?.append(line);
}

async function main(): Promise<void> {
    const gpu = await openGpu(() => undefined);
    const renderer = new Renderer(gpu, navigator.gpu.getPreferredCanvasFormat());
    renderer.resize(800, 450);
    // Shape and colour are checked in plain light. What real light does has checks of its own: light.ts.
    renderer.look.plain = true;

    await check('Frame record reaches the shader', () => recordArrives(gpu, 'Frame'));
    await check('Page record reaches the shader', () => recordArrives(gpu, 'Page'));
    await check('The ground is kept in halves that round as f16 does', () => halvesRound(gpu));
    await check('The world is as round on every card', () => worldIsRound(gpu));
    await check('A brick is its parent refined, to the bit', () => refinesExactly(gpu));
    await check('Nearest wins in two 32-bit words as it does in 64 bits', () => nearestInTwoWords(gpu));
    await check('A slow built-in card is pointed out, and no other', async () => slowCardIsNamed());

    await freeChecks(check);

    await check('Places hold on a world as large as the Earth', () => placesHold(gpu));
    await check('The governor keeps frames short on every card', governorHolds);
    await marbleChecks(gpu, renderer, check);
    await groundChecks(gpu, renderer, check, only);
    await check('No GPU errors', async () => {
        await gpu.device.queue.onSubmittedWorkDone();
        must(gpu.errors.length === 0, gpu.errors.slice(0, 3).join(' | '));
        return 'none reported';
    });
}

main().then(() => {
    Object.assign(window, { outcomes, pictures });
    document.documentElement.dataset.ready = 'true';
}, (error: unknown) => {
    document.getElementById('trouble')!.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
    document.documentElement.dataset.ready = 'failed';
});
