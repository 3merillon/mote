/**
 * WHY: one place that asks the browser for the graphics card, says in plain words what is missing, and
 * makes sure no GPU error stays hidden. WebGPU reports most mistakes only as events nobody sees.
 */

/** No slower path is built for browsers without these: see docs/plan.md, "Language and tools". */
const REQUIRED: Readonly<Record<string, string>> = {
    'atomic-vec2u-min-max': '64-bit atomics',
    'subgroups': 'subgroups',
    'shader-f16': '16-bit floats in shaders',
    'texture-formats-tier1': 'the wider set of texture formats',
    'float32-filterable': 'smooth look-ups of 32-bit textures',
};

/** As large as the card allows: the ground store is sized to fit them (`?room=`). */
const AS_LARGE = ['maxBufferSize', 'maxStorageBufferBindingSize'] as const satisfies readonly (keyof GPUSupportedLimits)[];

/**
 * What mote needs beyond the WebGPU defaults, which every card offers; everything else it uses is within them.
 * The device is asked for exactly these, never more, so a pass that needs more fails on the card it is made on
 * and not only on someone else's: raise the number here when one does. Asking for all the card had hid this, and
 * a card with too few storage buffers showed only "Invalid PipelineLayout".
 */
const NEEDED: readonly { limit: 'maxStorageBuffersPerShaderStage' | 'maxComputeWorkgroupStorageSize'; least: number; words: (n: number) => string }[] = [
    // emit.wgsl binds 13: a brick's jobs, field and stones, the stores of its splats, and the page tables. The default is 8.
    { limit: 'maxStorageBuffersPerShaderStage', least: 13, words: (n) => `${n} storage buffers in one shader` },
    // emit.wgsl's shared arrays come to 24.6 KB; the 17 x 17 x 17 points of a brick's field alone are 19.2. The default is 16.
    { limit: 'maxComputeWorkgroupStorageSize', least: 25 * 1024, words: (n) => `${Math.floor(n / 1024)} KB shared by one workgroup` },
];

/** This browser or card cannot run mote: the page says why, and what mote needs. `roomy`: a smaller store might do. */
export class NoGpu extends Error {
    readonly roomy: boolean;
    constructor(message: string, roomy = false) {
        super(message);
        this.roomy = roomy;
    }
}

export interface Gpu {
    readonly device: GPUDevice;
    readonly card: string;
    /** Whether passes can be timed on the card. */
    readonly timed: boolean;
    /** Every error the card or browser has reported, oldest first. */
    readonly errors: string[];
}

export async function openGpu(onError: (message: string) => void): Promise<Gpu> {
    if (!navigator.gpu) {
        throw new NoGpu('This browser has no WebGPU.');
    }
    // No wish for the fast card here: Chrome on Windows ignores it and says so in the console.
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new NoGpu('The browser did not offer a graphics card. Check that hardware acceleration is on in its settings.');

    const missing = Object.entries(REQUIRED).filter(([name]) => !adapter.features.has(name));
    if (missing.length > 0) {
        throw new NoGpu(`This browser or graphics card lacks ${missing.map(([name, words]) => `${words} (${name})`).join(', ')}.`);
    }

    const short = NEEDED.filter(({ limit, least }) => adapter.limits[limit] < least);
    if (short.length > 0) {
        const offered = short.map(({ limit, words }) => words(adapter.limits[limit])).join(' and ');
        throw new NoGpu(`This browser lets the graphics card use ${offered}; mote needs ${short.map(({ least, words }) => words(least)).join(' and ')}.`);
    }

    const timed = adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({
        requiredFeatures: [...Object.keys(REQUIRED), ...(timed ? ['timestamp-query'] : [])] as GPUFeatureName[],
        requiredLimits: {
            ...Object.fromEntries(AS_LARGE.map((name) => [name, adapter.limits[name]])),
            ...Object.fromEntries(NEEDED.map(({ limit, least }) => [limit, least])),
        },
    }).catch((error: unknown) => {
        throw new NoGpu(`The graphics card would not start for mote: ${error instanceof Error ? error.message : String(error)}`);
    });

    const errors: string[] = [];
    const report = (message: string): void => {
        errors.push(message);
        onError(message);
    };
    device.addEventListener('uncapturederror', (event) => report(event.error.message));
    void device.lost.then((info) => {
        if (info.reason !== 'destroyed') report(`The graphics card stopped drawing (${info.message || 'no reason given'}). Reload the page to start again.`);
    });
    const { vendor, architecture } = adapter.info;
    return { device, card: [vendor, architecture].filter(Boolean).join(' ') || 'unknown', timed, errors };
}
