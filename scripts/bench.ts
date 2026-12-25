/**
 * WHY: `npm run bench`. Times the passes in real Chrome. A card that is busy with something else gives
 * wrong numbers and gets in the owner's way, so this looks first and leaves a busy card alone.
 */
import { execFileSync } from 'node:child_process';
import type { Report } from '../src/bench/bench.ts';
import { openPage, ready } from './chrome.ts';
import { serve } from './serve.ts';

/** Percent busy, the highest of a few looks, or null where the tool is missing. */
async function load(): Promise<number | null> {
    let most = 0;
    for (let i = 0; i < 5; i++) {
        try {
            const text = execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8' });
            most = Math.max(most, Number(text.trim().split('\n')[0]));
        } catch {
            return null;
        }
        await new Promise((done) => { setTimeout(done, 300); });
    }
    return most;
}

const before = await load();
if (before !== null && before > 20 && !process.argv.includes('--anyway')) {
    console.log(`The card is ${before} % busy with something else, so nothing was measured.`);
    process.exit(2);
}

// `npm run bench -- grounds sites=basalt,fen kinds=columns`: the grounds with a shape of their own, off and on.
const biomes = process.argv.includes('grounds');
const biomeQuery = '?grounds' + process.argv.filter((arg) => /^(sites|kinds|arms|room|hz)=/.test(arg)).map((arg) => '&' + arg).join('');
const spikes = process.argv.includes('spikes');
const warmupArg = process.argv.find((arg) => arg === 'warmup' || arg.startsWith('warmup='));
const warmupQuery = warmupArg ? `&${warmupArg === 'warmup' ? 'warmup=1' : warmupArg}` : '';
const emission = !spikes && process.argv.includes('emission');
const cloth = !spikes && !emission && process.argv.includes('cloth');
const meadow = process.argv.includes('meadow');
const coast = !spikes && !emission && process.argv.includes('water');
const ocean = !spikes && !emission && !cloth && !coast && process.argv.includes('ocean');
const surface = !spikes && !emission && !cloth && !coast && !ocean && process.argv.includes('surface');
const raster = !spikes && !emission && !cloth && !coast && !ocean && !surface && process.argv.includes('raster');
const kelp = !spikes && !emission && !cloth && !coast && !ocean && !surface && !raster && process.argv.includes('kelp');
const particles = kelp || raster || (!spikes && !emission && !cloth && !coast && !ocean && !surface && process.argv.includes('particles'));
const history = !spikes && !emission && !cloth && !coast && !ocean && !surface && !particles && process.argv.includes('history');
const server = await serve();
try {
    const page = await openPage(`${server.url}bench.html${biomes ? biomeQuery : spikes ? `?spikes${warmupQuery}` : emission ? '?emission' : cloth ? '?cloth' : meadow ? '?meadow' : coast ? '?water' : ocean ? '?ocean' : surface ? '?surface' : raster ? '?raster' : kelp ? '?kelp' : particles ? '?particles' : history ? '?history' : ''}`, { exactTimes: true });
    try {
        await ready(page, 900);      // an M1 Max takes some 4 minutes
        const report = await page.evaluate<Report>('window.report');
        console.log(`${report.card}, ${report.size}, ${new Date().toLocaleDateString('sv-SE')}\n`);
        if (biomes) console.log('Grounds at 1440p, GPU ms. Making a place from nothing is a sum; standing, turning and walking are medians of 120 frames.');
        else if (meadow) console.log('Coastal grass at 1440p. GPU ms for 144 frames per block, 48 warm-up, with waves running.');
        else if (coast || cloth) console.log('GPU times in ms at the bay. Each block has 180 frames after warm-up, including upscale and presentation to a texture.');
        else if (ocean) console.log('Volumetric ocean GPU times in ms at 1440p, 144 frames after 48 warm-up per block. Stages split ocean passes; natural merges sea.prepare.');
        else if (surface) console.log('Above-water natural and stage-split GPU times in ms at 1440p, 144 frames after warm-up per alternating block (4 natural, 3 stage-split per arm).');
        else if (kelp) console.log('1440p GPU ms, 144 frames after warm-up. Canopy includes the list, draw and resolve. Garden adds roots and surf.');
        else if (raster) console.log('Particle rasterisation at 1440p. GPU ms over 144 frames after warm-up. Instances in the last frame.');
        else if (particles) console.log('Underwater GPU ms at 1440p. Each block has 144 frames after warm-up. Particle times include any compaction.');
        else if (history) console.log('GPU ms for frozen terrain on a 4K screen, 144 frames per block. Only the history lookup changes.');
        else if (emission) console.log('GPU timings in ms. Emission includes finding cells and fitting splats. Whole frame excludes presentation.');
        else if (spikes) console.log('GPU timings in ms. Worst 16 is the highest mean of 16 consecutive samples. Ending at counts samples from 1 in that phase.');
        else console.log('| View | Splats | Cut ms | Splat ms | M splats / ms | Shade ms |\n| --- | ---: | ---: | ---: | ---: | ---: |');
        if (spikes) {
            if (report.warmup) {
                const w = report.warmup;
                console.log(`Warm-up: +${w.added} shade dispatches (total ${w.total}) in ${w.ms.toFixed(0)} ms across ${w.batches} batches, `
                    + `baseline ${w.baselineMs.toFixed(2)} ms, peak ${w.peakMs.toFixed(2)} ms, burst ${w.burstSeen ? 'seen' : 'not seen'}, stopped by ${w.reason}.`);
            }
            const b = report.burst;
            if (!b) throw new Error('No complete run of 16 shade timestamps after first use');
            console.log(`Across both phases after first use, slowest shade run at samples ${b.first} to ${b.last}. Mean GPU ms in those same samples:`);
            console.log(`shade ${b.shade.toFixed(3)}, filter ${b.filter.toFixed(3)}, splat ${b.splat.toFixed(3)}, charts ${b.charts.toFixed(3)}`);
        }
        for (const r of report.rows) {
            console.log(`| ${r.name} | ${(r.splats / 1e6).toFixed(2)} M | ${r.cut.toFixed(2)} | ${r.splat.toFixed(2)} | ${(r.splats / 1e6 / r.splat).toFixed(1)} | ${r.shade.toFixed(2)} |`);
        }
        const names = Object.keys(report.ground[0]?.ms ?? {});
        console.log(`\n| Ground | Splats | Bricks | Hull boxes | ${names.join(' | ')} |\n| --- | ---: | ---: | ---: | ${names.map(() => '---:').join(' | ')} |`);
        const digits = (name: string) => name.endsWith('samples') || name.endsWith('ending at') || name === 'parcels' || name === 'instances' || name === 'dispatches' || name === 'scrolls'
            ? 0 : particles || ocean || surface || meadow ? 4 : history || coast ? 3 : 2;
        for (const g of report.ground) console.log(`| ${g.name} | ${(g.splats / 1e6).toFixed(1)} M | ${g.bricks} | ${g.boxes} | ${names.map((n) => g.ms[n]?.toFixed(digits(n)) ?? 'n/a').join(' | ')} |`);
        const passes = Object.keys(report.upscale[0]?.ms ?? {});
        if (report.upscale.length) console.log(`\n| 4K screen | Drawn | Bricks | Hull boxes | Splats | Whole frame ms | ${passes.join(' | ')} |\n| --- | --- | ---: | ---: | ---: | ---: | ${passes.map(() => '---:').join(' | ')} |`);
        for (const u of report.upscale) console.log(`| ${u.name} | ${u.drawn} | ${u.bricks} | ${u.boxes} | ${(u.splats / 1e6).toFixed(1)} M | ${u.whole?.toFixed(2) ?? 'n/a'} | ${passes.map((n) => u.ms[n]?.toFixed(2) ?? 'n/a').join(' | ')} |`);
        if (report.rays.length) console.log('\n| Rays | Count | ms | M rays / ms |\n| --- | ---: | ---: | ---: |');
        for (const r of report.rays) console.log(`| ${r.name} | ${(r.rays / 1e6).toFixed(2)} M | ${r.ms.toFixed(2)} | ${(r.rays / 1e6 / r.ms).toFixed(1)} |`);
        const errors = [...report.errors, ...page.trouble];
        if (errors.length) throw new Error(errors.join('\n'));
    } finally {
        await page.close();
    }
} finally {
    await server.close();
}
await new Promise((done) => { setTimeout(done, 2500); });     // let this run's own load fade
const after = await load();
if (before === null) console.log('\nCould not see whether the card was idle.');
else console.log(`\nOther load on the card: ${before} % before, ${after} % after.`);
process.exit(0);
