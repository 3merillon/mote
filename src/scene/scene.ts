/** WHY: what the renderer needs to know of anything made of splats, and nothing more. */

/** The renderer's own buffers, for scenes that decide themselves what to draw. */
export interface Desk {
    readonly uniform: GPUBuffer;
    /** The Work of the frame, then the pages drawn, then the batches of chunks: `Drawing`, common.wgsl. */
    readonly drawing: GPUBuffer;
    readonly blocks: GPUBuffer;
    readonly hullDraws: GPUBuffer;
    /** When each page was last on screen. */
    readonly sight: GPUBuffer;
}

export interface Scene {
    readonly pageCount: number;
    /** Places are whole numbers of this many metres. */
    readonly unit: number;
    /** Splats held, or room for them. */
    readonly splatCount: number;
    readonly chunkCount: number;
    readonly pages: GPUBuffer;
    /** Two words of shape per splat (`Splat` in common.wgsl). */
    readonly place: GPUBuffer;
    /** Colour and roughness, then the parent's look from `chunkCount` x 64 for scenes that slide. */
    readonly look: GPUBuffer;
    /** The page of each chunk. A scene that makes its own pages keeps more behind it: `table`, common.wgsl. */
    readonly table: GPUBuffer;
    /** Called when the renderer has (new) buffers. A scene with its own cut returns it. */
    attach?(desk: Desk): { program: GPUComputePipeline; group: GPUBindGroup };
    /** Scenes that change record their work here, before anything is drawn. */
    prepare?(encoder: GPUCommandEncoder, pass: (name: string) => GPUComputePassDescriptor, watch: boolean): void;
    /** Called once the frame was submitted. */
    submitted?(): void;
    /** What a ray marches through to find the ground under the eye, and what the charts are drawn from. */
    readonly ground?: { readonly nodes: GPUBuffer; readonly field: GPUBuffer };
    destroy(): void;
}
