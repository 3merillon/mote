/**
 * WHY: what this visit goes by: the address, and what was kept from the last one, if a start with it came to its end. Whoever builds a part of the page asks here.
 */
import type { Camera } from './camera.ts';
import { Settings } from './quality.ts';
import { Kept } from './store.ts';

export const options = new URLSearchParams(location.search);
export const number = (name: string, fallback: number): number => {
    const value = Number(options.get(name) ?? fallback);
    return Number.isFinite(value) && value > 0 ? value : fallback;
};

/** What was kept from the last visit; and what of it this one goes by: if a start with it did not come to its end, not the settings,
 * nor the room on the card: one of them may have been too much. */
export const kept = new Kept();
export const failed = kept.get('starting') === true;
export const settings = new Settings(kept, failed);
// The second time in a row they are let go: whichever was too much would be too much for ever, and every other start failed. Not the first time, for a second page
// that opens while the first one still starts looks the same.
if (failed && kept.get('fell') === true) for (const name of ['quality', 'light', 'room', 'fell'] as const) kept.set(name, undefined);
else if (failed) kept.set('fell', true);
export const keepFlight = (camera: Camera): void => kept.set('flight', camera.habits);
