/**
 * WHY: the shade has its light from the sky, and which colour that is hangs on how the sky is remembered (open-sky.wgsl). It is held against the sky itself, summed over a thousand ways.
 */
import type { Gpu } from '../gpu/device.ts';
import type { Renderer } from '../gpu/frame.ts';
import { constant } from '../gpu/layout.ts';
import { bind, computeProgram, shaderText } from '../gpu/programs.ts';
import { must, read } from './tools.ts';

const PLACES = constant(shaderText('check-sky'), 'PLACES'), SUNS = 8;            // as many as that has heights for

export async function skyIsWhole(gpu: Gpu, renderer: Renderer): Promise<string> {
    const program = await computeProgram(gpu, 'check-sky');
    const [through, many, whole] = renderer.air.looks as [GPUTextureView, GPUTextureView, GPUTextureView];
    const told = gpu.device.createBuffer({ size: 32 * PLACES * SUNS, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const encoder = gpu.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(program);
    pass.setBindGroup(0, bind(gpu, program, renderer.uniform, told, through, many, whole, gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear' })));
    pass.dispatchWorkgroups(PLACES, SUNS);
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
    const all = new Float32Array(await read(gpu, told));
    told.destroy();
    const said: string[] = [];
    let good = true;
    for (let sun = 0; sun < SUNS; sun++) {
        const parts: number[][] = [[], [], []], hues: number[] = [];
        for (let k = 0; k < PLACES; k++) {
            const o = 8 * (sun * PLACES + k), share = [0, 1, 2].map((c) => all[o + c]! / all[o + 4 + c]!);
            if (!(all[o + 6]! > 0)) continue;           // a place that sees no sky at all
            share.forEach((s, c) => parts[c]!.push(s));
            hues.push(share[0]! / share[2]!);
        }
        for (const list of [...parts, hues]) list.sort((a, b) => a - b);
        const at = (list: number[], share: number): number => list[Math.floor(share * (list.length - 1))]!;
        // Worst in red with the sun low: all of it is then in a narrow piece beside the sun, and a cleft that looks past that gets a third too little. As a straight line it was a middle of 0.23 to 0.54.
        good &&= hues.length > 50 && parts.every((p) => Math.abs(at(p, 0.5) - 1) < 0.1 && at(p, 0.05) > 0.6 && at(p, 0.95) < 1.3) && at(hues, 0.05) > 0.6 && at(hues, 0.95) < 1.3;
        said.push(parts.map((p) => `${at(p, 0.05).toFixed(2)} ${at(p, 0.5).toFixed(2)} ${at(p, 0.95).toFixed(2)}`).join(' / '));
    }
    const report = `share of the sky's own light, for all but a twentieth and for the middle, red / green / blue, from noon to after sunset: ${said.join('; ')}`;
    must(good, report);
    return report;
}
