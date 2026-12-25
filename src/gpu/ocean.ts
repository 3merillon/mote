/** WHY: keep a three-dimensional current and entrained air around the
 * observer anywhere at sea. Only the origin and clock live on the host. */
import type { Gpu } from './device.ts';
import type { Scene } from '../scene/scene.ts';
import type { Records } from './layout.ts';
import { bind, counted, shaderModule } from './programs.ts';
import { sandBindings } from './sand.ts';
import type { Dispatch } from './surf.ts';

const side = 64, layers = 28;
const stages = ['transport', 'divergence', 'relax', 'project'] as const;
type Stage = typeof stages[number];
type Programs = Record<Stage, GPUComputePipeline>;
type CutPrograms = Pick<Programs, 'divergence' | 'relax'> & { corners: GPUComputePipeline };

export class Ocean {
    private readonly gpu: Gpu;
    private readonly programs: Programs;
    private readonly reference?: Programs;
    private readonly cut?: CutPrograms;
    private cutGroups: GPUBindGroup[] = [];
    readonly distances?: GPUBuffer;
    readonly apertures?: GPUBuffer;
    fractional = false;
    readonly field: GPUTexture;
    readonly airField: GPUTexture;
    private readonly rhs: GPUBuffer;
    private readonly pressure: GPUBuffer[];
    readonly provisional: GPUBuffer;  // only read back by the water check
    readonly view: GPUTextureView;
    readonly airView: GPUTextureView;
    private groups: GPUBindGroup[] = [];
    private refGroups: GPUBindGroup[] = [];
    private origin?: number[];
    strength = 1;
    fast = true;
    measure = false;
    dispatches = 0;
    scrolls = 0;

    static async load(gpu: Gpu, compare = false, boundaries = false) {
        const module = await shaderModule(gpu, 'ocean');
        const compile = (entryPoint: string) => counted(gpu.device.createComputePipelineAsync({
            label: 'ocean.' + entryPoint, layout: 'auto', compute: { module, entryPoint },
        }));
        const [transport, divergence, relax, project, transportRef, projectRef, corners, cutDivergence, cutRelax] = await Promise.all([
            compile('transport'), compile('divergence'), compile('relax'), compile('project'),
            compare ? compile('transport_ref') : undefined,
            compare ? compile('project_ref') : undefined,
            boundaries ? compile('corners') : undefined,
            boundaries ? compile('cut_divergence') : undefined,
            boundaries ? compile('cut_relax') : undefined,
        ]);
        const programs: Programs = { transport, divergence, relax, project };
        const reference = transportRef && projectRef ? { transport: transportRef, divergence, relax, project: projectRef } : undefined;
        const cut = corners && cutDivergence && cutRelax ? { corners, divergence: cutDivergence, relax: cutRelax } : undefined;
        return new Ocean(gpu, programs, reference, cut);
    }

    private constructor(gpu: Gpu, programs: Programs, reference?: Programs, cut?: CutPrograms) {
        this.gpu = gpu;
        this.programs = programs;
        this.reference = reference;
        this.cut = cut;
        if (cut) {
            const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC;
            this.distances = gpu.device.createBuffer({ label: 'ocean corner distances', size: (side+1)**2*(layers+1)*4, usage });
            this.apertures = gpu.device.createBuffer({ label: 'ocean face areas', size: side*side*layers*8, usage });
        }
        this.field = gpu.device.createTexture({
            label: 'ocean velocity and air', dimension: '3d', size: [side, side, layers], format: 'rgba16float',
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
        });
        this.view = this.field.createView();
        this.airField = gpu.device.createTexture({
            label: 'ocean air', dimension: '3d', size: [side, side, layers], format: 'r16float',
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
        });
        this.airView = this.airField.createView();
        const storage = (label: string, words: number) => gpu.device.createBuffer({
            label, size: side * side * layers * words * 4, usage: GPUBufferUsage.STORAGE,
        });
        this.provisional = gpu.device.createBuffer({ label: 'provisional flow',
            size: side * side * layers * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        this.rhs = storage('divergence and walls', 2);
        this.pressure = [storage('pressure A', 1), storage('pressure B', 1)];
    }

    attach(frame: GPUBuffer, ground: NonNullable<Scene['ground']>, sea: GPUBuffer, waves: GPUBuffer,
        smooth: GPUSampler, surf: GPUTextureView[], wake: GPUTextureView, pieces: GPUBuffer) {
        const gpu = this.gpu, p = this.programs;
        const { provisional, rhs, pressure: [a, b] } = this;
        const shared = [
            bind(gpu, p.divergence, ...Array(8).fill(null), provisional, null, rhs, a),
            bind(gpu, p.relax, ...Array(10).fill(null), rhs, a, b),
            bind(gpu, p.relax, ...Array(10).fill(null), rhs, b, a),
        ];
        this.groups = [
            ...surf.map(view => bind(gpu, p.transport, frame, ground.nodes, ground.field, sea, null, smooth,
                null, this.view, provisional, ...Array(8).fill(null), waves, view, null, wake, ...sandBindings(gpu, 21), pieces)),
            ...shared,
            bind(gpu, p.project, null, null, null, sea, null, null, null, null,
                provisional, null, rhs, a, null, this.view, this.airView),
        ];
        if (this.cut && this.distances && this.apertures) {
            const { corners, divergence, relax } = this.cut;
            const area = this.apertures;
            this.cutGroups = [
                bind(gpu, corners, frame, ground.nodes, ground.field, sea, ...Array(5).fill(null), this.distances,
                    ...sandBindings(gpu, 10), pieces),
                bind(gpu, divergence, ...Array(8).fill(null), provisional, this.distances, rhs, a, null, null, null, area),
                bind(gpu, relax, ...Array(10).fill(null), rhs, a, b, null, null, area),
                bind(gpu, relax, ...Array(10).fill(null), rhs, b, a, null, null, area),
            ];
        }
        if (this.reference) {
            const r = this.reference;
            this.refGroups = [
                ...surf.map(view => bind(gpu, r.transport, frame, ground.nodes, ground.field, sea, null, smooth,
                    null, this.view, provisional, ...Array(8).fill(null), waves, view, null, wake, ...sandBindings(gpu, 21), pieces)),
                ...shared,
                bind(gpu, r.project, null, null, null, sea, null, null, null, null,
                    provisional, null, rhs, a, null, this.view),
            ];
        }
        this.origin = undefined;
    }

    // Horizontal coordinates are in surf cells. One voxel spans two of
    // them. A deeper dive moves the top down in whole layers as well.
    step(r: Records, slot: number, x: number, y: number, height: number, cell: number,
        dt: number, reset: boolean, strength: number, run: Dispatch) {
        const h = 2 * cell;
        const start = [Math.round(x / 2), Math.round(y / 2), Math.min(4, Math.floor(height / h + layers / 2))];
        const scroll = start.map((v, i) => v - (this.origin?.[i] ?? v));
        const fresh = reset || !this.origin || Math.abs(scroll[2]!) >= layers ||
            Math.max(Math.abs(scroll[0]!), Math.abs(scroll[1]!)) >= side;
        r.set('volume', [x / 2 - start[0]!, y / 2 - start[1]!, start[2]!, strength * this.strength]);
        r.set('transport_step', [...scroll, Number(fresh)]);
        this.origin = this.strength * strength > 0 ? start : undefined;
        if (!this.origin || (!fresh && !dt && !scroll.some(Boolean))) return;
        this.dispatches++;
        if (scroll.some(Boolean)) this.scrolls++;
        const progs = !this.fast && this.reference ? this.reference : this.programs;
        const groups = !this.fast && this.reference ? this.refGroups : this.groups;
        const dispatch = (stage: Stage, group: number) =>
            run(this.measure ? 'ocean ' + stage : 'water', progs[stage], groups[group]!, side / 8, side * layers / 8);
        dispatch('transport', slot);
        if (this.cut && this.fractional) {
            // The extra row, column and layer close the far faces of the last cells.
            run('water', this.cut.corners, this.cutGroups[0]!, Math.ceil((side+1)/8), Math.ceil((side+1)*(layers+1)/8));
            run('water', this.cut.divergence, this.cutGroups[1]!, side/8, side*layers/8);
            for (let i = 0; i < 8; i++) run('water', this.cut.relax, this.cutGroups[2+i%2]!, side/8, side*layers/8);
        } else {
            dispatch('divergence', 2);
            for (let i = 0; i < 8; i++) dispatch('relax', 3 + i % 2);
        }
        dispatch('project', 5);
    }
}
