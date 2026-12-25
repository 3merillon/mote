/**
 * WHY: which light the picture is drawn in. The air of twelve bands, and the AgX curve that goes with it, change how every colour looks, and the colours of the ground
 * were chosen under what was there before: so the page begins with that, and whoever likes the other better turns it on, with a key or in the panel, where it stays.
 * Apart from the quality (quality.ts): none of it costs time.
 */
import { DEFAULT_LOOK, type Look } from './gpu/frame.ts';
import { group, type Kept } from './store.ts';

/** `bands`: the air for twelve bands of light, not for three colours, and the AgX curve. `colouredBounce`: light from the ground has its colour. */
export type Light = Pick<Look, 'bands' | 'colouredBounce'>;

/** Out of the store, whatever is there by now. */
export function readLight(read: unknown): Light {
    const from = group(read), on = (name: keyof Light): boolean => { const was = from[name]; return typeof was === 'boolean' ? was : DEFAULT_LOOK[name]; };
    return { bands: on('bands'), colouredBounce: on('colouredBounce') };
}

export class Lighting {
    private readonly look: Look;
    private readonly kept: Kept;

    /** `usual`: whatever was kept, it begins with the usual ones. */
    constructor(look: Look, kept: Kept, usual = false) { this.look = look; this.kept = kept; Object.assign(look, readLight(usual ? null : kept.get('light'))); }

    get now(): Light { const { bands, colouredBounce } = this.look; return { bands, colouredBounce }; }

    set(wanted: Partial<Light>): void {
        Object.assign(this.look, readLight({ ...this.now, ...wanted }));
        this.kept.set('light', this.now);
    }
}
