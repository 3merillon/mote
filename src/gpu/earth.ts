/**
 * WHY: hands the maps of the real Earth to every shader that asks for them. Some forty programs know the shape and the climate of the
 * ground (biome.wgsl), and each would need another place in its group and in the call that fills it, for a world most visits never
 * see. So the maps are a second group, which nothing else uses, and it is set with the program, here. In other worlds none of this runs.
 */
import { HIGH, HIGH_AIR, WIDE, WIDE_AIR, loadMaps } from '../world/earth.ts';
import type { Gpu } from './device.ts';

const LEVELS = 4;           // of heights, each half as fine

const scratch = new DataView(new ArrayBuffer(4));
/** A 16-bit float, for numbers of ordinary size. */
function half(x: number): number {
    scratch.setFloat32(0, x);
    const bits = scratch.getInt32(0), sign = bits >>> 16 & 0x8000, exponent = (bits >>> 23 & 255) - 112;
    if (exponent <= 0) return sign;
    return sign | Math.min(0x7bff, (exponent << 10) + ((bits & 0x7fffff) + 0x1000 >>> 13));
}

/** Before any program is made. */
export async function earthly(gpu: Gpu): Promise<void> {
    const { device } = gpu;
    const { heights, roughness, climate } = await loadMaps();
    const land = device.createTexture({ label: 'heights of the Earth', size: [WIDE, HIGH], format: 'rg16float', mipLevelCount: LEVELS, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    let level = new Float32Array(WIDE * HIGH * 2);
    for (let y = 0, i = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++, i++) {
        level[2 * i] = heights[i]!;
        level[2 * i + 1] = roughness[(y >> 1) * (WIDE / 2) + (x >> 1)]!;
    }
    for (let mip = 0; mip < LEVELS; mip++) {
        const wide = WIDE >> mip, high = HIGH >> mip;
        if (mip > 0) {
            const finer = level, row = wide * 4;
            level = new Float32Array(wide * high * 2);
            for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) for (let k = 0; k < 2; k++) {
                const i = 2 * y * row + 4 * x + k;
                level[2 * (y * wide + x) + k] = (finer[i]! + finer[i + 2]! + finer[i + row]! + finer[i + row + 2]!) / 4;
            }
        }
        device.queue.writeTexture({ texture: land, mipLevel: mip }, Uint16Array.from(level, half), { bytesPerRow: wide * 4 }, [wide, high]);
    }
    const air = device.createTexture({ label: 'climate of the Earth', size: [WIDE_AIR, HIGH_AIR], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    const mixed = new Uint8Array(WIDE_AIR * HIGH_AIR * 4);
    climate.forEach((one, k) => one.forEach((v, i) => { mixed[4 * i + k] = v; }));
    device.queue.writeTexture({ texture: air }, mixed, { bytesPerRow: WIDE_AIR * 4 }, [WIDE_AIR, HIGH_AIR]);
    const sampler = device.createSampler({ label: 'the Earth', addressModeU: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });

    // A program's own layout holds only what it reads: heights, climate, both or neither.
    const all: GPUBindGroupEntry[] = [{ binding: 0, resource: land.createView() }, { binding: 1, resource: air.createView() }, { binding: 2, resource: sampler }];
    const choices = [[0, 1, 2], [0, 2], [1, 2]].map((which) => which.map((k) => all[k]!));
    const groups = new WeakMap<GPUPipelineBase, GPUBindGroup>();
    const learn = async <T extends GPUPipelineBase>(making: Promise<T>): Promise<T> => {
        const program = await making;
        // Asked and answered without a pause between, or another's error would fall into this scope.
        const tries = choices.map((entries) => {
            device.pushErrorScope('validation');
            const group = device.createBindGroup({ label: 'the Earth', layout: program.getBindGroupLayout(1), entries });
            return { group, error: device.popErrorScope() };
        });
        for (const { group, error } of tries) if (await error === null) { groups.set(program, group); break; }
        return program;
    };
    const compute = device.createComputePipelineAsync.bind(device), render = device.createRenderPipelineAsync.bind(device);
    device.createComputePipelineAsync = (d) => learn(compute(d));
    device.createRenderPipelineAsync = (d) => learn(render(d));
    for (const pass of [GPUComputePassEncoder.prototype, GPURenderPassEncoder.prototype] as { setPipeline(p: GPUPipelineBase): undefined; setBindGroup(i: number, g: GPUBindGroup): undefined }[]) {
        const set = pass.setPipeline;
        pass.setPipeline = function (program) {
            set.call(this, program);
            const group = groups.get(program);
            if (group) this.setBindGroup(1, group);
        };
    }
}
