/**
 * WHY: what a person set stays set when the page is opened again: keys, settings, which sections of the panel are open. It lies in the
 * browser's own store, as one piece of text with a version. That store may be shut (a private window, a page in a frame), full, or hold
 * something else by now: then the page starts as if new. Nothing read here is believed: each reader looks at what it gets.
 */

/** What is used of the browser's store, so that a check can hand in its own, a broken one too. */
export interface Shelf { getItem(name: string): string | null; setItem(name: string, text: string): void; removeItem?(name: string): void }

const PLACE = 'mote', VERSION = 1;
/** What is kept, each under its own name. `letters`: what is printed on the keys, where the browser does not say (keys.ts). `starting`: a start has begun and not come to its end; `fell`: the one with these settings before it did not either (main.ts). `saves`: what is dug is to be there again at the next visit (world/edit-store.ts). */
export type Drawer = 'saves' | 'keys' | 'letters' | 'quality' | 'light' | 'room' | 'flight' | 'page' | 'open' | 'starting' | 'fell';

export class Kept {
    private readonly shelf: Shelf | null;

    /** Without a shelf: the browser's own, if it lets us. */
    constructor(shelf?: Shelf) {
        try { this.shelf = shelf ?? globalThis.localStorage ?? null; } catch { this.shelf = null; }
    }

    get(name: Drawer): unknown { return this.all()[name]; }

    /** What lies there from before is read again first: the page may be open twice. */
    set(name: Drawer, value: unknown): void {
        try { this.shelf?.setItem(PLACE, JSON.stringify({ ...this.all(), version: VERSION, [name]: value })); } catch { /* full or shut: it holds for as long as the page is open */ }
    }

    /** Wipes everything kept so the next visit starts with the usual settings and keys. */
    clear(): void {
        try {
            if (this.shelf?.removeItem) this.shelf.removeItem(PLACE);
            else this.shelf?.setItem(PLACE, '{}');
        } catch { /* shut */ }
    }

    /** Whatever a later version wrote is left alone until something is set here. */
    private all(): Partial<Record<Drawer, unknown>> {
        try {
            const read: unknown = JSON.parse(this.shelf?.getItem(PLACE) ?? 'null');
            return read && typeof read === 'object' && (read as { version?: unknown }).version === VERSION ? read : {};
        } catch { return {}; }
    }
}

/** A group of values out of the store, or whatever else is there by now: an object, at least. */
export const group = (read: unknown): Readonly<Record<string, unknown>> => (read && typeof read === 'object' && !Array.isArray(read) ? read as Record<string, unknown> : {});
/** A number between two others, or the usual one. */
export const within = (read: unknown, least: number, most: number, usual: number): number => (typeof read === 'number' && Number.isFinite(read) ? Math.min(most, Math.max(least, read)) : usual);
/** One of those there are, or the usual one. */
export const oneOf = <T extends string>(read: unknown, all: readonly T[], usual: T): T => (all.includes(read as T) ? read as T : usual);
