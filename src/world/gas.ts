/**
 * WHY: what the air of a world is like by how much of its land is left. Weight presses air into a thin layer. When land goes, so does weight: the layer grows taller and thinner, and what it loses fills the
 * hollow world as a ball of thin gas, down to the middle. It is round in any case: gas knows nothing of the shape of a hole. The figures go to `stuff` in air.wgsl; docs/air-plan.md has the story.
 */
import { constant } from '../gpu/layout.ts';
import { shaderText } from '../gpu/programs.ts';

const SEA = constant(shaderText('air'), 'SEA');         // kilometres
/** Kilometres above the sea where the air of a whole world ends. */
export const AIR_TOP = 100;

/** What there is of a world, for its air: the share of its land, and how far the thick air at the sea has run out through the holes in it, both 0 to 1. */
export interface Hold { readonly land: number; readonly drained: number }
export const WHOLE: Hold = { land: 1, drained: 0 };
/** `gone`: the share of the land that is missing. A hole a hundred kilometres wide is a pit to the air. From the size of a sea on, the thick layer no longer follows its floor. */
export function holdOf(gone: number): Hold {
    const x = Math.min(1, Math.max(0, (Math.log10(Math.max(gone, 1e-12)) + 4.5) / 2.5));
    return { land: 1 - gone, drained: x * x * (3 - 2 * x) };
}

/** Of `Frame`, by the names it has there. */
export interface Gas { readonly air_land: number; readonly air_tall: number; readonly air_much: number; readonly air_sag: number; readonly air_ball: number; readonly air_out: number; readonly air_top: number }
export function gasOf({ land, drained }: Hold): Gas {
    const gone = 1 - land, tall = (1 + LEAST) / (land + LEAST);
    return {
        air_land: land,
        air_tall: tall,                                 // times as tall as the layer of a whole world,
        air_much: land ** 1.2 * (1 + HOLDS) * land / (land + HOLDS) / tall,      // and as dense at the sea
        air_sag: 14 - 13 * drained,                     // so many kilometres under the sea it is still as thick as there
        air_ball: 0.7 + 0.3 * gone,                     // of the thin gas inside
        air_out: SEA + 550 * gone,                      // where that ends, kilometres from the middle
        air_top: Math.max(AIR_TOP * tall, 550 * gone),
    };
}
const LEAST = 1 / 6;            // of the weight stays when all land is gone: that of the gas itself
const HOLDS = 0.2;              // with much less land than this hardly any of the layer is held: seen on edge, one of a thousandth still drew a ring round a few pieces, where the sea had been

const LASTS = 0.35;             // seconds, twice over: it sets off gently, is quickest after so long and is there after some six times that
const CLOSE = 0.0002;           // and this near it is there
const STEP = 0.0025;            // no change smaller than this is worth making the tables anew

/** Lets the air follow the land by and by: a bite that takes a continent must not change the sky from one frame to the next. */
export class Settling {
    private ahead: Hold | null = null;
    private now: Hold = WHOLE;
    private told: Hold = WHOLE;
    gas: Gas = gasOf(WHOLE);
    /** Counts how often the figures have changed. */
    version = 0;
    get drained(): number { return this.now.drained; }
    /** `seconds` since the last time. True while it is still on its way. */
    follow(to: Hold, seconds: number): boolean {
        const part = this.ahead ? 1 - Math.exp(-Math.min(0.1, seconds) / LASTS) : 1;
        const near = (a: number, b: number): number => { const v = a + (b - a) * part; return Math.abs(b - v) < CLOSE ? b : v; };
        const towards = (a: Hold, b: Hold): Hold => ({ land: near(a.land, b.land), drained: near(a.drained, b.drained) });
        const far = (a: Hold, b: Hold): number => Math.max(Math.abs(a.land - b.land), Math.abs(a.drained - b.drained));
        this.ahead = towards(this.ahead ?? to, to);
        this.now = towards(this.now, this.ahead);
        const done = far(this.now, to) === 0, more = far(this.now, this.told);
        if (more >= STEP || (done && more > 0)) {
            this.told = this.now;
            this.gas = gasOf(this.now);
            this.version++;
        }
        return !done;
    }
    /** Another world: its air is there at once. */
    forget(): void { this.ahead = null; }
}
