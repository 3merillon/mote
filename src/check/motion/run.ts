/**
 * WHY: CPU-only CLI runner for the E4 (independent motion) and E5 (shallow pool) experiments.
 * Runs directly under Node 24+ (`node src/check/motion/run.ts`) without launching Chrome, WebGPU, or
 * GPU timing. Prints quantitative tables, verifies every pass/fail gate and negative control, and exits
 * non-zero if any gate fails. Optional `--json <path>` writes the structured report for inspection.
 */
import { writeFileSync } from 'node:fs';
import { runE4Suite } from './e4.ts';
import { runE5Suite } from './e5.ts';

function pad(s: string, n: number): string {
    return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

function rpad(s: string, n: number): string {
    return s.length >= n ? s : ' '.repeat(n - s.length) + s;
}

const started = performance.now();
console.log('=== mote.gs | E4 (Independent Motion) & E5 (Shallow Pool) CPU Reference Suite ===\n');

const e4 = runE4Suite();
console.log('--- E4: Opaque Moving Splat Patch vs Stationary Picket & Occluder ---');
console.log(`Spot precision (4 mm at 6,371 km): Spot err = ${(e4.spotPrecision.earthSpotErr * 1000).toFixed(4)} mm | naive f32 err = ${(e4.spotPrecision.f32NaiveErr * 1000).toFixed(2)} mm`);
console.log(`Still bit-exactness (frozen patch): max diff = ${e4.stillBitExactMaxDiff.toFixed(4)} / 255`);
console.log(`Stationary picket shimmer (moving patch elsewhere): cam-only = ${e4.stationaryShimmer.cameraOnly.toFixed(3)}, true = ${e4.stationaryShimmer.trueMotion.toFixed(3)}, reject = ${e4.stationaryShimmer.reject.toFixed(3)}\n`);

for (const sc of e4.scenarios) {
    console.log(`Scenario: ${sc.name} (frames ${sc.evalFrames.join(', ')})`);
    console.log('  Mode              | Whole mean | Wake mean | Wake p99 | Patch mean | Patch p99 | Static picket');
    console.log('  ------------------+------------+-----------+----------+------------+-----------+--------------');
    for (const m of ['camera-only', 'reject', 'true-motion', 'inverted-motion', 'no-upscale'] as const) {
        const a = sc.arms[m];
        console.log(
            `  ${pad(m, 17)} | ${rpad(a.wholeMean.toFixed(2), 10)} | ${rpad(a.wakeMean.toFixed(2), 9)} | ${rpad(a.wakeP99.toFixed(1), 8)} `
            + `| ${rpad(a.patchMean.toFixed(2), 10)} | ${rpad(a.patchP99.toFixed(1), 9)} | ${rpad(a.staticPicketMean.toFixed(2), 13)}`,
        );
    }
    if (sc.disocclusion) {
        console.log('  Occluder disocclusion edge (mean / p99 / max of 255):');
        for (const m of ['camera-only', 'reject', 'true-motion', 'inverted-motion'] as const) {
            const d = sc.disocclusion[m];
            console.log(`    ${pad(m, 16)}: ${d.mean.toFixed(2)} / ${d.p99.toFixed(1)} / ${d.max.toFixed(1)} (${d.count} px)`);
        }
    }
    console.log('');
}

console.log('E4 Gates:');
for (const c of e4.checks) {
    console.log(`  [${c.pass ? 'PASS' : 'FAIL'}] ${c.name}`);
    console.log(`         ${c.detail}`);
}
console.log(`\nE4 Moving-Water Gate: ${e4.gatePassed ? 'CLEARED (proceeding to E5 moving water)' : 'BLOCKED (E4 failed)'}\n`);

const e5 = runE5Suite(e4.gatePassed);
console.log('--- E5: Shallow Pool (Variants, Ruler Optical Thickness, Foreground Rejection, Temporal) ---');
console.log('Wave variants (bank-graze waterline & ruler path length):');
console.log('  Variant      | Waterline travel | Min/Max row    | Mean ruler path | Crest-trough dL | Graze diff vs flat');
console.log('  -------------+------------------+----------------+-----------------+-----------------+-------------------');
for (const v of e5.variants) {
    console.log(
        `  ${pad(v.variant, 12)} | ${rpad(v.waterlineTravelPx.toFixed(2) + ' px', 16)} `
        + `| ${rpad(`${v.waterlineMinRow.toFixed(1)} / ${v.waterlineMaxRow.toFixed(1)}`, 14)} `
        + `| ${rpad(v.meanPathLenRuler.toFixed(3) + ' m', 15)} `
        + `| ${rpad((v.pathLenDeltaCrestTrough * 100).toFixed(2) + ' cm', 15)} `
        + `| ${rpad(v.grazingDiffVsFlat.toFixed(2), 18)}`,
    );
}

console.log('\nRuler Beer-Lambert optical calibration:');
console.log(`  Clean ruler (${e5.rulerOptical.pixelsTested} px): mean err = ${e5.rulerOptical.meanLinearErr.toExponential(2)}, max err = ${e5.rulerOptical.maxLinearErr.toExponential(2)}`);
console.log(`  R/B linear ratio on white bands: shallow = ${e5.rulerOptical.shallowRedBlueRatio.toFixed(3)} -> deep = ${e5.rulerOptical.deepRedBlueRatio.toFixed(3)}`);
console.log(`  Negative controls: wrong pre-water haze err = ${e5.rulerOptical.wrongPreHazeMeanErr.toFixed(4)}, 1.6x extinction err = ${e5.rulerOptical.wrongExtinctionMeanErr.toFixed(4)}`);

console.log('\nRefraction foreground rejection & terrain gap check:');
console.log(`  Foreground rock overwritten by water: ${e5.refractionCheck.rockOverwrittenPx} px`);
console.log(`  Guarded refraction: leaked = ${e5.refractionCheck.guardedLeaked} px, rejected = ${e5.refractionCheck.guardedRejected} px`);
console.log(`  Unguarded control:  leaked = ${e5.refractionCheck.unguardedLeaked} px, edge error = ${e5.refractionCheck.unguardedEdgeErr.toFixed(1)} / 255`);
console.log(`  Terrain gap under pool: ${e5.gapCheck.waterOverGapPx} missing-bed px, ${e5.gapCheck.exposedMagentaPx} exposed as magenta`);
console.log(`  Unresolved wave slope filter: spacing 0.05 m -> rough ${e5.slopeFilterCheck.nearRoughness.toFixed(3)}, spacing 0.45 m -> rough ${e5.slopeFilterCheck.farRoughness.toFixed(3)}`);

for (const [title, rows] of [
    ['Moving water temporal (displaced waves)', e5.temporalDisplaced],
    ['Moving water temporal (normal-only waves)', e5.temporalNormalOnly],
] as const) {
    console.log(`\n${title}:`);
    console.log('  Strategy                | Stone mean | Stone p99 | Glint mean | Water mean | Dry bank diff');
    console.log('  ------------------------+------------+-----------+------------+------------+--------------');
    for (const r of rows) {
        console.log(
            `  ${pad(r.label, 23)} | ${rpad(r.submergedStoneMean.toFixed(2), 10)} | ${rpad(r.submergedStoneP99.toFixed(1), 9)} `
            + `| ${rpad(r.glintMean.toFixed(2), 10)} | ${rpad(r.waterAllMean.toFixed(2), 10)} | ${rpad(r.dryBankDiffVsCameraOnly.toFixed(4), 13)}`,
        );
    }
}

console.log('\nE5 Gates:');
for (const c of e5.checks) {
    console.log(`  [${c.pass ? 'PASS' : 'FAIL'}] ${c.name}`);
    console.log(`         ${c.detail}`);
}

const jsonIdx = process.argv.indexOf('--json');
if (jsonIdx >= 0 && process.argv[jsonIdx + 1]) {
    writeFileSync(process.argv[jsonIdx + 1]!, JSON.stringify({ e4, e5 }, null, 2));
    console.log(`\nWrote JSON summary to ${process.argv[jsonIdx + 1]!}`);
}

const elapsed = ((performance.now() - started) / 1000).toFixed(2);
const totalChecks = e4.checks.length + e5.checks.length;
const passedChecks = e4.checks.filter((c) => c.pass).length + e5.checks.filter((c) => c.pass).length;
console.log(`\nSummary: ${passedChecks}/${totalChecks} checks passed in ${elapsed} s (CPU reference only, no GPU used).`);
process.exit(e4.gatePassed && e5.allPassed ? 0 : 1);
