/**
 * WHY: how a picture is made of the ground that is there: which program runs in which pass, and in which order. Each pass is one or two dispatches whose size the card decides, so this stays short whatever the
 * world holds. What comes before and after it (ground, light, answers) is in frame.ts.
 */
import type { Scene } from '../scene/scene.ts';
import { WIDE_BYTES, WORK_BYTES } from './frame-answers.ts';
import type { Programs } from './frame-programs.ts';
import type { Loose } from './loose.ts';
import type { PassTimer } from './timing.ts';

/** Splats exactly as near as another, a frame. At 4K up to 33,000 were counted; beyond the list the first one keeps the pixel. */
export const MOST_TIES = 1 << 16;

export interface Groups {
    empty: GPUBindGroup; cut: GPUBindGroup | null; finish: GPUBindGroup; hull: GPUBindGroup; shrink: GPUBindGroup; pick: GPUBindGroup; picked: GPUBindGroup;
    splat: GPUBindGroup; wide: GPUBindGroup; shade: GPUBindGroup; snow: GPUBindGroup; filter: GPUBindGroup;
    ties: GPUBindGroup | null;
    /** The scene's own cut, if it has one. */
    show: { program: GPUComputePipeline; group: GPUBindGroup } | null;
    feet?: GPUBindGroup;
}

/** What a picture is made of: `drawing`, `inPicture` and `wide` hold how much of each there is to do. */
export interface Picture {
    readonly programs: Programs; readonly groups: Groups;
    /** The cut for scenes that have none of their own. */
    readonly spare: GPUComputePipeline | undefined;
    readonly scene: Scene; readonly paint: boolean;
    readonly width: number; readonly height: number;
    readonly hull: GPUTextureView;
    readonly drawing: GPUBuffer; readonly inPicture: GPUBuffer; readonly meter: GPUBuffer; readonly wide: GPUBuffer; readonly noneWide: GPUBuffer;
    readonly ties: GPUBuffer | null;
    /** Fills cracks between bricks in ground that somebody has dug in: mend.ts. */
    readonly mend: (says: (label: string) => GPUComputePassDescriptor) => void;
    /** Pieces that have come loose, and what shade binds then. */
    readonly loose: { readonly all: Loose; readonly shade: GPUBindGroup } | null;
    /** Draws what the sun sees, as far as this picture needs it (sun-map.ts), and the air, which asks that. */
    readonly shadows: ((says: (label: string) => GPUComputePassDescriptor) => void) | null;
}

/** A pass of one program. */
export function compute(encoder: GPUCommandEncoder, says: GPUComputePassDescriptor, program: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1): void {
    const pass = encoder.beginComputePass(says);
    pass.setPipeline(program);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(x, y);
    pass.end();
}

/** Everything from the cut to the filter. `timed`: this one is shown, and its passes are timed; the other is what the pop meter compares it with. */
export function drawPicture(encoder: GPUCommandEncoder, { programs: p, groups, spare, scene, paint, width, height, hull: solid, drawing, inPicture, meter, wide: widest, noneWide, ties, mend, loose, shadows }: Picture,
    timer: PassTimer, timed: boolean): void {
    const named = (label: string): GPUComputePassDescriptor => ({ label, ...timer.pass(label) });
    const across = Math.ceil(width / 16), rows = Math.ceil(height / 8);
    const says = timed ? named : (label: string): GPUComputePassDescriptor => ({ label: `${label}, before` });
    const one = (label: string, program: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1): void => compute(encoder, says(label), program, group, x, y);
    encoder.clearBuffer(meter);
    encoder.clearBuffer(drawing, 0, WORK_BYTES);
    encoder.copyBufferToBuffer(noneWide, 0, widest, 0, WIDE_BYTES);
    if (ties) encoder.clearBuffer(ties, 0, 4);
    const cut = encoder.beginComputePass(says('cut'));
    cut.setPipeline(p.empty);
    cut.setBindGroup(0, groups.empty);
    cut.dispatchWorkgroups(256, Math.ceil(width * height / (2 * 64 * 256)));
    cut.setPipeline(groups.show?.program ?? spare!);
    cut.setBindGroup(0, groups.show?.group ?? groups.cut);
    cut.dispatchWorkgroups(Math.ceil(scene.pageCount / 64));
    cut.setPipeline(p.finish);
    cut.setBindGroup(0, groups.finish);
    cut.dispatchWorkgroups(1);
    cut.end();

    const hull = encoder.beginRenderPass({
        label: 'hull', ...(timed ? timer.pass('hull') : {}), colorAttachments: [],
        depthStencilAttachment: { view: solid, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    hull.setPipeline(p.hull);
    hull.setBindGroup(0, groups.hull);
    hull.drawIndirect(drawing, 24);
    hull.end();

    const splat = encoder.beginComputePass(says('splat'));
    splat.setPipeline(p.shrink);
    splat.setBindGroup(0, groups.shrink);
    splat.dispatchWorkgroups(Math.ceil(width / 64), Math.ceil(height / 64));
    splat.setPipeline(p.pick);
    splat.setBindGroup(0, groups.pick);
    splat.dispatchWorkgroupsIndirect(inPicture, 0);
    splat.setPipeline(p.picked);
    splat.setBindGroup(0, groups.picked);
    splat.dispatchWorkgroups(1);
    splat.setPipeline(p.splat);
    splat.setBindGroup(0, groups.splat);
    splat.dispatchWorkgroupsIndirect(drawing, 0);
    splat.end();

    const wide = encoder.beginRenderPass({
        label: 'wide', ...(timed ? timer.pass('wide') : {}), colorAttachments: [],
        depthStencilAttachment: { view: solid, depthReadOnly: true },
    });
    wide.setPipeline(p.wide);
    wide.setBindGroup(0, groups.wide);
    wide.drawIndirect(widest, 0);
    wide.end();
    loose?.all.splats(encoder, says, (label) => (timed ? timer.pass(label) : {}));
    // Once all splats are written, and before anything asks who has a pixel.
    if (p.ties && groups.ties) one('ties', p.ties, groups.ties, MOST_TIES / 64);
    mend(says);
    shadows?.(says);
    if (paint) one('snow', p.snow, groups.snow, Math.ceil(width / 8), rows);
    loose?.all.paint(encoder, says, paint);
    if (loose) one('shade', loose.all.programs.shade, loose.shade, across, Math.ceil(height / 16));
    else one('shade', p.shade, groups.shade, across, Math.ceil(height / 16));
    one('filter', p.filter, groups.filter, across, rows);
}
