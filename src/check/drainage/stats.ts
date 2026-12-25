/**
 * WHY: E0 compares maps by rank (Spearman), over windows of a stated physical size, one catchment at a time. Pooling
 * correlated pixels into one confidence claim is what the report forbids, so there is no p-value here: only the
 * coefficient, the number of windows it rests on, and whether that is enough to say anything.
 */
import { fault } from './faults.ts';

/** Ranks from 1, ties sharing their mean rank. */
export function ranks(values: ArrayLike<number>): Float64Array {
    const n = values.length;
    const ids = Array.from({ length: n }, (_, i) => i).sort((a, b) => values[a]! - values[b]! || a - b);
    const r = new Float64Array(n);
    for (let i = 0; i < n;) {
        let j = i;
        while (j + 1 < n && values[ids[j + 1]!] === values[ids[i]!]) j++;
        for (let k = i; k <= j; k++) r[ids[k]!] = fault('rank-ties') ? k + 1 : (i + j) / 2 + 1;
        i = j + 1;
    }
    return r;
}

export function pearson(a: ArrayLike<number>, b: ArrayLike<number>): number {
    const n = a.length;
    if (n < 3) return NaN;
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += a[i]!; mb += b[i]!; }
    ma /= n; mb /= n;
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) { const x = a[i]! - ma, y = b[i]! - mb; ab += x * y; aa += x * x; bb += y * y; }
    return aa === 0 || bb === 0 ? NaN : ab / Math.sqrt(aa * bb);
}

/** Spearman's rho: Pearson's coefficient of the ranks. NaN when either side is constant or too short. */
export function spearman(a: ArrayLike<number>, b: ArrayLike<number>): number { return pearson(ranks(a), ranks(b)); }

/** The median of finite values, NaN if there are none. */
export function median(values: readonly number[]): number {
    const v = values.filter(Number.isFinite).sort((x, y) => x - y);
    if (v.length === 0) return NaN;
    return v.length % 2 ? v[v.length >> 1]! : 0.5 * (v[v.length / 2 - 1]! + v[v.length / 2]!);
}

export function fixed(v: number, digits = 2): string { return Number.isFinite(v) ? v.toFixed(digits) : 'n/a'; }
