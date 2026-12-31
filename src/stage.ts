/**
 * WHY: what stands in the picture is one thing, and the page around it another. The page (main.ts) knows a scene by this alone: stage-ground.ts, stage-marbles.ts.
 */
import type { Panel, Section } from './panel.ts';
import type { Ground } from './world/ground.ts';

/** What a scene adds to the page. */
export interface Stage {
    readonly sections: readonly Section[];
    readonly levers: Readonly<Record<string, unknown>>;
    /** How much of the first ground is in, 0 to 1, a few frames late. 1: the start-up screen may go. */
    settled(): number;
    /** Behind the start-up screen only the ground is made at first (`Renderer.buildStep`), until the eye has come down to it. */
    readonly buildOnly?: boolean;
    /** What a whole frame needs besides, and goes on being made while the first ground already is. */
    readonly rest?: Promise<unknown>;
    landed?(): boolean;
    /** Hold the last view during a deliberate jump while the new ground catches up. */
    arriving?(): boolean;
    /** Before each frame. */
    step(seconds: number, gap: number): void;
    rows(panel: Panel): void;
    /** Something about this visit that whoever is here has to know, or nothing. */
    hint?(): string;
    /** What it keeps between visits, besides the settings, goes. */
    clear?(): Promise<void>;
    /** Room for the ground: what it has, and how to begin with another. */
    readonly room?: { readonly bytes: number; readonly now: number; readonly most: number; begin(times: number): void };
    /** The ground as nobody ever touched it, for whoever measures: src/bench. `back` gives the visitor's own again. */
    untouched?(): Promise<{ readonly ground: Ground; back(): void }>;
    /** Ms the card had to do in the last frame, without what can wait. */
    load?(): number;
    /** The passes have to be timed for a while, though nobody reads the numbers. */
    learning?(): boolean;
}
