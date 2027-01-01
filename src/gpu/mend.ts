/**
 * WHY: cracks one pixel wide between bricks that are on their way from one level to the next: src/shaders/mend.wgsl. Only ground that somebody has dug in shows any that nothing else fills, so the programs are asked for once
 * somebody has, and until they are there the picture is as it would be without them.
 */
import type { Scene } from '../scene/scene.ts';
import type { Gpu } from './device.ts';
import { constant } from './layout.ts';
import { bind, computeProgram, shaderText } from './programs.ts';

const GROUP = 64;

export class Mend {
    private readonly gpu: Gpu;
    private readonly most = constant(shaderText('mend'), 'MOST_MENDS');
    private programs: readonly [GPUComputePipeline, GPUComputePipeline] | null = null;
    private asked = false;
    private groups: readonly [GPUBindGroup, GPUBindGroup] | null = null;
    private of_: readonly unknown[] = [];
    private mends: GPUBuffer | null = null;
    constructor(gpu: Gpu) { this.gpu = gpu; }

    /** After every splat is written, and before anybody asks who has a pixel. */
    draw(encoder: GPUCommandEncoder, says: (label: string) => GPUComputePassDescriptor, scene: Scene, uniform: GPUBuffer, seen: GPUBuffer, hull: GPUTextureView, width: number, height: number): void {
        if (!scene.ground || !scene.dug) return;
        const { gpu } = this;
        if (!this.asked) {
            this.asked = true;
            void Promise.all([computeProgram(gpu, 'mend', { entry: 'find' }), computeProgram(gpu, 'mend', { entry: 'lay' })]).then((both) => { this.programs = both; });
        }
        if (!this.programs) return;
        const [find, lay] = this.programs, { nodes, field } = scene.ground;
        this.mends ??= gpu.device.createBuffer({ label: 'mends', size: 4 + 12 * this.most, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
        // Another size or another scene brings other buffers.
        const of_ = [uniform, nodes, field, seen, hull];
        if (!this.groups || of_.some((one, k) => one !== this.of_[k])) {
            this.groups = [bind(gpu, find, uniform, nodes, field, seen, this.mends, hull), bind(gpu, lay, null, null, null, seen, this.mends)];
            this.of_ = of_;
        }
        encoder.clearBuffer(this.mends, 0, 4);
        const pass = encoder.beginComputePass(says('mend'));
        pass.setPipeline(find);
        pass.setBindGroup(0, this.groups[0]);
        pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
        pass.setPipeline(lay);
        pass.setBindGroup(0, this.groups[1]);
        pass.dispatchWorkgroups(Math.ceil(this.most / GROUP));
        pass.end();
    }
}
