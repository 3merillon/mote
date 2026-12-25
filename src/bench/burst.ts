/** WHY: a run of slow shade passes can straddle the first presented frame.
 * Keep the other passes from those same frames, before the percentiles sort
 * each pass separately. A missing timestamp breaks a run. */
export function shadeBurst(frames: readonly ReadonlyMap<string, number>[]) {
    const size = 16;
    let sum = 0, count = 0, best = -1, start = 0;
    // The first use of the pipeline is often much slower. The phase table
    // still includes it, but it cannot determine this sustained peak.
    for (let i = 1; i < frames.length; i++) {
        const frame = frames[i]!;
        const shade = frame.get('shade');
        if (shade === undefined || !frame.has('filter') || !frame.has('splat')) {
            count = sum = 0;
            continue;
        }
        sum += shade;
        if (++count > size) sum -= frames[i - size]!.get('shade')!;
        if (count >= size && sum > best) {
            best = sum;
            start = i + 1 - size;
        }
    }
    if (best < 0) return undefined;
    const run = frames.slice(start, start + size);
    // Idle frames need no chart pass.
    const mean = (pass: string) => run.reduce((total, frame) => total + (frame.get(pass) ?? 0), 0) / size;
    return { first: start + 1, last: start + size, shade: mean('shade'), filter: mean('filter'), splat: mean('splat'), charts: mean('charts') };
}
