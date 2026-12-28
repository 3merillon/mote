/**
 * WHY: how much is drawn, in the few values a person can judge by eye, and five sets of them to begin with. Each is a share of what the
 * engine is made for, so 1 is always the usual, whatever figure stands behind it. Only what changes the time a frame takes on the card
 * is here. Other
 * figures are levers on `window.mote`.
 */
import { DEFAULT_LOOK, type Look } from './gpu/look.ts';
import { group, oneOf, within, type Kept } from './store.ts';

export interface Quality {
    /** Lines drawn, a share of those shown: the upscaler makes up the rest. 0: as many as the card keeps up with (pace.ts). */
    readonly inside: number;
    /** How fine the ground is. */
    readonly ground: number;
    readonly shadows: typeof SHADOWS[number];
    readonly smooth: boolean;
}
export const SHADOWS = ['none', 'all'] as const;
/** What can be set: the least and the most of each share. */
export const SPAN = { ground: [0.5, 1.5] } as const;
/** Shares of the lines, for the page to choose from. Two thirds is what the upscaler was tuned at. */
export const INSIDE = [1, 0.77, 2 / 3, 0.5] as const;

const USUAL: Quality = { inside: 1, ground: 1, shadows: 'all', smooth: true };
export const PRESETS = {
    automatic: { ...USUAL, inside: 0 },
    low: { inside: 0.5, ground: 0.6, shadows: 'all', smooth: true },
    medium: { inside: 2 / 3, ground: 0.8, shadows: 'all', smooth: true },
    high: USUAL,
    ultra: { ...USUAL, ground: 1.25 },
} as const satisfies Record<string, Quality>;
export type Preset = keyof typeof PRESETS;
const NAMES = Object.keys(PRESETS) as Preset[], PARTS = Object.keys(USUAL) as (keyof Quality)[];

/** Out of the store, whatever is there by now. A set that was only named follows what that name means today. */
export function readQuality(read: unknown): Quality {
    if (typeof read === 'string') return PRESETS[oneOf(read, NAMES, 'high')];
    const from = group(read), share = (name: keyof typeof SPAN): number => within(from[name], SPAN[name][0], SPAN[name][1], 1);
    const inside = within(from['inside'], 0, 1, 1);
    return {
        inside: inside === 0 ? 0 : Math.max(0.33, inside), ground: share('ground'),
        shadows: oneOf(from['shadows'], SHADOWS, 'all'), smooth: from['smooth'] !== false,
    };
}

export class Settings {
    now: Quality;
    /** Told after every change, to have it drawn. */
    onChange: (() => void) | null = null;

    private readonly kept: Kept;

    /** `usual`: whatever was kept, it begins with the usual ones. */
    constructor(kept: Kept, usual = false) { this.kept = kept; this.now = usual ? USUAL : readQuality(kept.get('quality')); }

    /** The set this is, if it is one. */
    get preset(): Preset | undefined { return NAMES.find((name) => PARTS.every((part) => PRESETS[name][part] === this.now[part])); }

    set(wanted: Preset | Partial<Quality>): void {
        this.now = typeof wanted === 'string' ? readQuality(wanted) : readQuality({ ...this.now, ...wanted });
        this.kept.set('quality', this.preset ?? this.now);
        this.onChange?.();
    }

    reset(): void {
        this.now = USUAL;
        this.kept.set('quality', undefined);
        this.onChange?.();
    }
}

/** What the renderer is told for the ground. */
export const lookOf = (q: Quality): Pick<Look, 'detail' | 'shadows' | 'upscale'> => ({ detail: DEFAULT_LOOK.detail / q.ground, shadows: q.shadows !== 'none', upscale: q.smooth });
