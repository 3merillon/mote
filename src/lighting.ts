/**
 * WHY: which light the picture is drawn in. The air of twelve bands and the AgX tone curve change how every colour looks, and the colours of leaves, rock and
 * snow were chosen under what was there before: so the page begins with that, and whoever likes the other better turns it on in the panel, where it stays.
 * Apart from the quality (quality.ts): none of it costs time.
 */
import { DEFAULT_LOOK, type Look } from './gpu/look.ts';
import { group, within, type Kept } from './store.ts';

/** `bands`: the air for twelve bands of light, not for three colours. `tone`: 1 along AgX, 0 along the curve before it. `colouredBounce`: light from the ground has its colour. `softness`: of shadows. `open`: how far the darkest tones are lifted. */
export type Light = Pick<Look, 'bands' | 'tone' | 'colouredBounce' | 'softness' | 'open'>;

/** Out of the store, whatever is there by now. */
export function readLight(read: unknown): Light {
    const from = group(read), on = (name: 'bands' | 'colouredBounce'): boolean => { const was = from[name]; return typeof was === 'boolean' ? was : DEFAULT_LOOK[name]; };
    return { bands: on('bands'), tone: within(from['tone'], 0, 1, DEFAULT_LOOK.tone), colouredBounce: on('colouredBounce'), softness: within(from['softness'], 0.3, 5, DEFAULT_LOOK.softness), open: within(from['open'], 0, 1.5, DEFAULT_LOOK.open) };
}

export class Lighting {
    private readonly look: Look;
    private readonly kept: Kept;

    /** `usual`: whatever was kept, it begins with the usual ones. */
    constructor(look: Look, kept: Kept, usual = false) { this.look = look; this.kept = kept; Object.assign(look, readLight(usual ? null : kept.get('light'))); }

    get now(): Light { const { bands, tone, colouredBounce, softness, open } = this.look; return { bands, tone, colouredBounce, softness, open }; }

    set(wanted: Partial<Light>): void {
        Object.assign(this.look, readLight({ ...this.now, ...wanted }));
        this.kept.set('light', this.now);
    }

    reset(): void {
        Object.assign(this.look, readLight(null));
        this.kept.set('light', undefined);
    }
}
