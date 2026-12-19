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

const LIMITS = [
    'maxBufferSize', 'maxStorageBufferBindingSize', 'maxStorageBuffersPerShaderStage',
    'maxComputeWorkgroupStorageSize', 'maxComputeInvocationsPerWorkgroup', 'maxComputeWorkgroupSizeX',
] as const satisfies readonly (keyof GPUSupportedLimits)[];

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

    const timed = adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({
        requiredFeatures: [...Object.keys(REQUIRED), ...(timed ? ['timestamp-query'] : [])] as GPUFeatureName[],
        requiredLimits: Object.fromEntries(LIMITS.map((name) => [name, adapter.limits[name]])),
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
