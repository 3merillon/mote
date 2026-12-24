/** WHY: build the shore distance field only around moving liquid. One
 * dispatch marks the blocks needed by every substep before sampling. */
import type { Scene } from '../scene/scene.ts';
import type { Gpu } from './device.ts';
import { bind, counted, shaderModule, shaderText } from './programs.ts';
import { sandBindings } from './sand.ts';
import type { Dispatch } from './surf.ts';

const [nx, ny, nz] = /const BLOCKS = vec3u\((\d+),(\d+),(\d+)\)/.exec(shaderText('solid-sdf'))!.slice(1).map(Number);

export class ShoreSolid {
    enabled = true;
    readonly texture: GPUTexture;
    private readonly gpu: Gpu;
    private readonly programs: GPUComputePipeline[];
    private readonly groups: GPUBindGroup[] = [];
    private readonly marks = new Map<GPUBuffer, GPUBindGroup>();
    private readonly mask: GPUBuffer;

    static async load(gpu: Gpu) {
        const module = await shaderModule(gpu, 'solid-sdf');
        const programs = await Promise.all(
            ['clear', 'mark', 'bake'].map((entryPoint) =>
                counted(
                    gpu.device.createComputePipelineAsync({
                        label: 'shore ' + entryPoint,
                        layout: 'auto',
                        compute: { module, entryPoint },
                    }),
                ),
            ),
        );
        return new ShoreSolid(gpu, programs);
    }

    private constructor(gpu: Gpu, programs: GPUComputePipeline[]) {
        this.gpu = gpu;
        this.programs = programs;
        this.texture = gpu.device.createTexture({
            label: 'shore normals and signed distance',
            dimension: '3d',
            size: [nx * 4, ny * 4, nz * 4],
            format: 'rgba16float',
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
        });
        this.mask = gpu.device.createBuffer({ label: 'shore blocks', size: nx * ny * nz * 4, usage: GPUBufferUsage.STORAGE });
    }

    update(
        run: Dispatch,
        frame: GPUBuffer,
        sea: GPUBuffer,
        ground: NonNullable<Scene['ground']>,
        pieces: GPUBuffer,
        stream: GPUBuffer,
        capacity: number,
    ) {
        const [clear, mark, bake] = this.programs;
        const { gpu, mask, groups } = this;
        if (!groups.length) {
            groups.push(
                bind(gpu, clear, null, null, null, null, null, null, mask),
                bind(
                    gpu,
                    bake,
                    frame,
                    ground.nodes,
                    ground.field,
                    null,
                    null,
                    null,
                    mask,
                    this.texture.createView(),
                    ...sandBindings(gpu, 8),
                    pieces,
                ),
            );
        }
        if (!this.marks.has(stream)) this.marks.set(stream, bind(gpu, mark, frame, null, null, sea, null, stream, mask));
        run('water', clear, groups[0], (nx * ny * nz) / 128, 1);
        run('water', mark, this.marks.get(stream)!, capacity / 128, 1);
        run('water', bake, groups[1], nx, ny * nz);
    }
}
