/**
 * WHY: a check must be able to fail (AGENTS.md). The self-test breaks the drainage code on purpose, one fault at a
 * time, and demands that some test notices. The faults live here, off unless the self-test switches one on.
 */
const on = new Set<string>();

/** The faults the self-test knows how to switch on, and what each breaks. */
export const FAULTS: Readonly<Record<string, string>> = {
    'fill-off': 'Priority-Flood leaves depressions unfilled',
    'leak': 'D8 accumulation drops the water of one column in 1024',
    'rank-ties': 'Spearman ranks ties by order instead of sharing the mean rank',
    'hollow-sign': 'hollows are measured upside down (domes count as hollows)',
    'seam-shift': 'a region exports its crossings one cell along the seam',
    'drop-export': 'a region forgets one of its exports',
    'order-leak': 'a region reads state left by the region built before it',
    'mass-leak': 'a reservoir loses one per cent of what spills from it',
};

export function fault(name: string): boolean { return on.size > 0 && on.has(name); }
export function breakOnPurpose(name: string | null): void {
    on.clear();
    if (name !== null) {
        if (!(name in FAULTS)) throw new Error(`no fault called ${name}`);
        on.add(name);
    }
}
