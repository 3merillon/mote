/**
 * WHY: says what each pass costs on the card. Timing every pass is not free, so that is done only while
 * somebody is looking. With the readouts hidden just the whole frame is timed, for the governor.
 *
 * Some browsers do not let a page time the card. The whole frame is reckoned there, from when the card says that it
 * is done: `reckon`. Without it the governor and "automatic" in the settings heard nothing and did nothing.
 */
import type { Gpu } from './device.ts';

const SLOTS = 6;        // results arrive several frames late
const PASSES = 96;      // in a frame, at most: some thirty of the picture, and a dozen for each piece that has come loose (loose.ts). One more would not be timed
const LAST = 'present';  // the name of a frame's last pass
const BLEND = 0.06;     // a running mean: the browser rounds each time to 0.1 ms

interface Slot { readonly buffer: GPUBuffer; names: string[]; busy: boolean }

export class PassTimer {
    /** Milliseconds for each pass, averaged over about the last second. One that does not run in every frame has what it costs a frame, and one that is off sinks to nothing. */
    readonly mean = new Map<string, number>();
    /** Called with the raw milliseconds of one frame. The bench listens here. */
    onFrame: ((passes: ReadonlyMap<string, number>) => void) | null = null;
    /** Called with the milliseconds from the first pass of a frame to the end of its last. */
    onWhole: ((ms: number) => void) | null = null;

    private readonly set: GPUQuerySet | null;
    private readonly resolve: GPUBuffer | null;
    private readonly slots: Slot[];
    private slot: Slot | null = null;
    private each = true;
    private readonly gpu: Gpu;
    private readonly passes: number;
    private doneAt = 0;     // when the card was last heard to be done

    constructor(gpu: Gpu, passes = PASSES) {
        this.gpu = gpu;
        this.passes = passes;
        const bytes = passes * 16;
        this.set = gpu.timed ? gpu.device.createQuerySet({ type: 'timestamp', count: passes * 2 }) : null;
        this.resolve = gpu.timed
            ? gpu.device.createBuffer({ label: 'times', size: bytes, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC })
            : null;
        this.slots = gpu.timed
            ? Array.from({ length: SLOTS }, () => ({
                buffer: gpu.device.createBuffer({ label: 'times back', size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
                names: [], busy: false,
            }))
            : [];
    }

    /** `each`: time every pass, not only the whole. */
    begin(each: boolean): void {
        this.slot = each || this.onWhole ? this.slots.find((s) => !s.busy) ?? null : null;
        this.each = each;
        if (this.slot) this.slot.names = [];
    }

    /** Spread into a pass descriptor: `{ label, ...timer.pass('splat') }`. */
    pass(name: string): { timestampWrites?: GPUComputePassTimestampWrites } {
        if (!this.slot || !this.set) return {};
        if (!this.each) {
            const first = this.slot.names.length === 0;
            if (first) this.slot.names.push('whole');
            if (name === LAST) return { timestampWrites: { querySet: this.set, endOfPassWriteIndex: 1 } };
            return first ? { timestampWrites: { querySet: this.set, beginningOfPassWriteIndex: 0 } } : {};
        }
        // The last place is that of the frame's last pass, or the whole would end too early.
        if (this.slot.names.length >= this.passes - (name === LAST || this.passes === 1 ? 0 : 1)) return {};
        const i = this.slot.names.push(name) - 1;
        return { timestampWrites: { querySet: this.set, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } };
    }

    end(encoder: GPUCommandEncoder): void {
        if (!this.slot || !this.set || !this.resolve || this.slot.names.length === 0) return;
        const bytes = this.slot.names.length * 16;
        encoder.resolveQuerySet(this.set, 0, this.slot.names.length * 2, this.resolve, 0);
        encoder.copyBufferToBuffer(this.resolve, 0, this.slot.buffer, 0, bytes);
    }

    /** Call after the frame was submitted. */
    collect(): void {
        if (!this.set) this.reckon();
        const slot = this.slot;
        this.slot = null;
        if (!slot || slot.names.length === 0) return;
        // Keep late results with the frame that requested them, even across a scene cut.
        const { onWhole, onFrame } = this;
        slot.busy = true;
        slot.buffer.mapAsync(GPUMapMode.READ, 0, slot.names.length * 16).then(() => {
            const t = new BigUint64Array(slot.buffer.getMappedRange(0, slot.names.length * 16));
            const frame = new Map<string, number>();
            slot.names.forEach((name, i) => {
                const ms = Number(t[i * 2 + 1]! - t[i * 2]!) / 1e6;
                // Chrome can hand back a wrapped or zero pair after the clock resets; leave those out.
                if (ms >= 0 && ms < 1000) frame.set(name, (frame.get(name) ?? 0) + ms);
            });
            const whole = Number(t[slot.names.length * 2 - 1]! - t[0]!) / 1e6;
            slot.buffer.unmap();
            slot.busy = false;
            if (whole > 0 && whole < 1000) onWhole?.(whole);
            if (slot.names[0] === 'whole') return;
            for (const [name, ms] of frame) if (!this.mean.has(name)) this.mean.set(name, ms);
            for (const [name, old] of this.mean) this.mean.set(name, old + ((frame.get(name) ?? 0) - old) * BLEND);
            onFrame?.(frame);
        }, () => { slot.busy = false; });
    }

    /**
     * How long the card was busy with this frame, without timing it: until it is done, from when it was given the frame or was done with the one before, whichever came later. The time from one frame's end to the
     * next would not do: at sixty pictures a second that is a sixtieth of a second on any card, however fast, and "automatic" would halve the lines everywhere. It reads a little high, for the news takes its time.
     */
    private reckon(): void {
        const { onWhole } = this;
        if (!onWhole) return;
        const given = performance.now();
        this.gpu.device.queue.onSubmittedWorkDone().then(() => {
            const now = performance.now(), ms = now - Math.max(given, this.doneAt);
            this.doneAt = now;
            if (ms > 0 && ms < 1000) onWhole(ms);
        }, () => undefined);
    }
}
