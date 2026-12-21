/**
 * WHY: an opt-in warm-up (`?warmup=1`) for the shading compute pipeline behind the loading screen.
 * Saved traces showed a one-time ~200 ms burst of slow shade passes after several hundred dispatches
 * of a fresh pipeline, then none over thousands of later frames. Running small, paced batches of the
 * real shade pipeline on the settled scene aims to absorb that event before the first frames are shown,
 * without slowing default start-up, changing quality, sleeping blindly or submitting huge bursts.
 */

export interface WarmupPlan {
    /** Total shade dispatches on the active pipeline (including settling frames) to reach at most. */
    readonly targetDispatches: number;
    /** Hard wall-clock cap for the warm-up step, ms, so a slow card never stalls at start-up. */
    readonly maxMs: number;
    /** Minimum total shade dispatches before an observed burst recovery may stop warm-up early. */
    readonly minDispatches: number;
    /** Target GPU time per submitted batch, ms. Keeps every submission short and responsive. */
    readonly batchBudgetMs: number;
    /** Upper bound on shade dispatches in a single submission. */
    readonly maxBatch: number;
}

export type WarmupStop = 'target' | 'burst' | 'budget' | 'interrupted' | 'already';

export interface WarmupReport {
    /** Extra shade dispatches run during warm-up. */
    readonly added: number;
    /** Total shade dispatches on the pipeline once warm-up ends. */
    readonly total: number;
    /** Wall-clock milliseconds spent in warm-up. */
    readonly ms: number;
    /** Submitted GPU batches during warm-up. */
    readonly batches: number;
    /** True if a sustained slow shading burst was observed and recovered during warm-up. */
    readonly burstSeen: boolean;
    /** Estimated normal ms per shade dispatch from early batches. */
    readonly baselineMs: number;
    /** Highest ms per shade dispatch seen in any batch during warm-up. */
    readonly peakMs: number;
    /** Why warm-up ended. */
    readonly reason: WarmupStop;
}

export interface WarmupHost {
    /** Total shade dispatches executed so far on the active shade pipeline. */
    readonly shadeDispatches: number;
    /** Submit `count` untimed shade dispatches on the settled scene. False if buffers are not ready. */
    warmShade(count: number): boolean;
    /** Resolves once the submitted batch finishes on the card. */
    waitDone(): Promise<void>;
    /** Yields to the browser event loop / paint cycle so the page stays responsive. */
    yieldTurn?: () => Promise<void>;
    /** Monotonic clock in milliseconds (defaults to `performance.now`). */
    now?: () => number;
}

export const DEFAULT_WARMUP: Readonly<WarmupPlan> = {
    targetDispatches: 1200,
    maxMs: 2500,
    minDispatches: 320,
    batchBudgetMs: 6,
    maxBatch: 4,
};

const MIN_CUSTOM_TARGET = 16;
const MAX_CUSTOM_TARGET = 1200;
const BASELINE_BATCHES = 12;
const MIN_BASELINE_BATCHES = 8;
const BURST_MIN_MS = 100;
const BURST_MIN_DISPATCHES = 12;
const RECOVER_DISPATCHES = 32;
const YIELD_EVERY_MS = 12;

/** Parses `?warmup=...` from a query string. Off by default; `?warmup=1` uses the default plan, and
 * an integer >= 16 sets a custom total dispatch target (clamped to 1200). */
export function parseWarmup(search: string): WarmupPlan | null {
    const raw = new URLSearchParams(search).get('warmup');
    if (raw === null) return null;
    const text = raw.trim().toLowerCase();
    if (text === '0' || text === 'false' || text === 'off') return null;
    if (text === '' || text === '1' || text === 'true' || text === 'on') return { ...DEFAULT_WARMUP };
    const value = Number(text);
    if (!Number.isInteger(value) || value < MIN_CUSTOM_TARGET) return null;
    const targetDispatches = Math.min(MAX_CUSTOM_TARGET, value);
    return {
        ...DEFAULT_WARMUP,
        targetDispatches,
        minDispatches: Math.min(DEFAULT_WARMUP.minDispatches, targetDispatches),
    };
}

function median(values: readonly number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[sorted.length >> 1]!;
}

/** Yields one paint turn in a visible tab, with a short timer fallback for throttled or headless tabs. */
export function browserYield(): Promise<void> {
    if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && document.visibilityState !== 'hidden') {
        return new Promise((done) => {
            let settled = false;
            const finish = (): void => {
                if (settled) return;
                settled = true;
                clearTimeout(fallback);
                done();
            };
            const fallback = setTimeout(finish, 32);
            requestAnimationFrame(finish);
        });
    }
    return new Promise((done) => { setTimeout(done, 0); });
}

/** Runs paced, GPU-synced batches of the real shading pipeline until the target dispatch count,
 * an observed burst recovery, the wall-clock safety cap or a resize interruption ends it. */
export async function warmShadePipeline(
    host: WarmupHost,
    plan: WarmupPlan = DEFAULT_WARMUP,
    onProgress?: (share: number) => void,
): Promise<WarmupReport> {
    const now = host.now ?? (() => performance.now());
    const yieldTurn = host.yieldTurn ?? browserYield;
    const startDispatches = host.shadeDispatches;
    const needed = plan.targetDispatches - startDispatches;
    if (needed <= 0) {
        onProgress?.(1);
        return {
            added: 0, total: startDispatches, ms: 0, batches: 0,
            burstSeen: false, baselineMs: 0, peakMs: 0, reason: 'already',
        };
    }

    const startMs = now();
    let lastYield = startMs;
    let added = 0;
    let batches = 0;
    // Start with a single-dispatch probe so slow cards never get a large first submission.
    let batch = 1;
    const early: number[] = [];
    let baselineMs = 0;
    let peakMs = 0;
    let burstMs = 0;
    let burstDispatches = 0;
    let burstActive = false;
    let recoveredDispatches = 0;
    let burstSeen = false;
    let reason: WarmupStop = 'target';

    while (host.shadeDispatches < plan.targetDispatches) {
        const remaining = plan.targetDispatches - host.shadeDispatches;
        const count = Math.max(1, Math.min(batch, plan.maxBatch, remaining));
        const before = now();
        const previous = host.shadeDispatches;
        if (!host.warmShade(count) || host.shadeDispatches <= previous) {
            reason = 'interrupted';
            break;
        }
        await host.waitDone();
        const after = now();
        const batchMs = Math.max(0, after - before);
        const perDispatch = batchMs / count;
        added += count;
        batches++;
        if (perDispatch > peakMs) peakMs = perDispatch;

        if (early.length < BASELINE_BATCHES) {
            early.push(perDispatch);
            baselineMs = median(early);
        } else if (perDispatch < baselineMs) {
            // If warm-up started during a slow spell, let a faster settled rate pull the baseline down.
            early.push(perDispatch);
            if (early.length > BASELINE_BATCHES * 2) early.shift();
            baselineMs = median(early);
        }

        if (batches >= MIN_BASELINE_BATCHES && baselineMs > 0) {
            const slowThreshold = Math.max(baselineMs * 2.2, baselineMs + 1.2);
            const calmThreshold = Math.max(baselineMs * 1.45, baselineMs + 0.5);
            if (perDispatch >= slowThreshold) {
                burstMs += batchMs;
                burstDispatches += count;
                recoveredDispatches = 0;
                if (burstMs >= BURST_MIN_MS && burstDispatches >= BURST_MIN_DISPATCHES) burstActive = true;
            } else if (burstActive) {
                if (perDispatch <= calmThreshold) {
                    recoveredDispatches += count;
                    if (recoveredDispatches >= RECOVER_DISPATCHES && host.shadeDispatches >= plan.minDispatches) {
                        burstSeen = true;
                        reason = 'burst';
                        break;
                    }
                }
            } else {
                burstMs = 0;
                burstDispatches = 0;
            }
        }

        // Adapt batch size to the last observed dispatch cost so bursts also stay short per submit.
        batch = Math.max(1, Math.min(plan.maxBatch, Math.floor(plan.batchBudgetMs / Math.max(0.5, perDispatch))));

        const elapsed = after - startMs;
        onProgress?.(Math.min(1, Math.max(added / needed, elapsed / plan.maxMs)));
        if (host.shadeDispatches >= plan.targetDispatches) {
            reason = 'target';
            break;
        }
        if (elapsed >= plan.maxMs) {
            reason = 'budget';
            break;
        }
        if (after - lastYield >= YIELD_EVERY_MS) {
            await yieldTurn();
            lastYield = now();
        }
    }

    onProgress?.(1);
    return {
        added,
        total: host.shadeDispatches,
        ms: Math.max(0, now() - startMs),
        batches,
        burstSeen,
        baselineMs,
        peakMs,
        reason,
    };
}
