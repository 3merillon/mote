/**
 * WHY: at night beside a great hole the sun may still shine into the gas in it, or it is day on the other side and no land hides that. An eye that was used to the dark saw that thirty times too bright: a white flame with lumps in it. So the eye gets used to how much
 * lit gas it has in sight, and how much of the glow of the deep, which was as white from above on the night side. That is worked out from the shapes and not measured in the picture, so it is the same whichever way one looks, and nothing drifts while one stands still.
 */
import type { Vec3 } from '../camera.ts';
import { cross, dot, plus, times, unit } from '../vectors.ts';
import { WORLD, groundAt, type Greats } from './great.ts';

const LOOKS = 384;              // ways round the eye
const EACH = 16;                // of them in a frame: all in 24
const STEPS = 24;               // places along a look, and along the sun's light
const ASKED = 3;                // the light is asked at one of so many
const DENSE = 2.5e6;            // metres of lit gas that are as bright as two thirds of a clear sky at noon
const SKIN = 2e6;               // and what the thick air counts where a look comes out of the world through it
const SHORT = 3e5;              // metres. A look that comes out nearer than this has the sky over the eye before it, and the night or the day in that is known
const LOW = 5000;               // metres under the sea: there it is asked for
const GLOWS = [6e5, 2.7e6] as const;        // metres under the sea from where rock begins to glow, near enough, and where it does so all over: `glows` and `warmth`, deep.wgsl. Gas down there glows as well
const FIRE = 0.07;              // what the glow counts of what as much lit gas would: by a fire at night one still sees the walls round it. All of it, and they were black; none, and the core was a white hole

/** The way from `p` through the ball that the land once filled: from where to where. Nothing: it passes by. */
function through(p: Vec3, ray: Vec3): [number, number] | null {
    const b = dot(p, ray), d = b * b - dot(p, p) + WORLD * WORLD;
    return d <= 0 || Math.sqrt(d) <= b ? null : [Math.max(0, -b - Math.sqrt(d)), Math.sqrt(d) - b];
}

export class LitGas {
    private readonly seen = new Float32Array(LOOKS);
    private turn = 0;
    private sum = 0;

    /** How bright that is to the eye, 0 to 1: it goes by the brightest it sees more than by the mean of it all, so a little counts for more than its share. `needed`: whether anybody asks; by day it is not seen for the light of the day. */
    share(greats: Greats, eye: Vec3, sun: Vec3, needed: boolean): number {
        if (greats.count === 0) { if (this.sum > 0) { this.seen.fill(0); this.sum = 0; } return 0; }
        if (needed) {
            const away = Math.hypot(...eye), up = unit(eye), right = unit(cross(Math.abs(up[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0], up)), ahead = cross(up, right);
            // Far lit gas is a thin strip at the edge of the world, so there the looks lie closest together. Inside the world every second one goes up from there.
            const edge = away > WORLD ? -Math.sqrt(1 - (WORLD / away) ** 2) : 0, both = away <= WORLD, counts = both ? 2 : 1 + edge;      // by the part of all ways they stand for: or at the sea the picture grew brighter from one metre to the next
            for (let i = 0; i < EACH; i++, this.turn = (this.turn + 1) % LOOKS) {
                const part = (this.turn + 0.5) / LOOKS, rises = both && this.turn % 2 === 1, sine = rises ? part * part : edge - (1 + edge) * part * part;
                const flat = Math.sqrt(Math.max(0, 1 - sine * sine)), turn = 2.39996323 * this.turn;
                const ray = plus(plus(times(up, sine), flat * Math.cos(turn), right), flat * Math.sin(turn), ahead);
                this.seen[this.turn] = this.look(greats, eye, ray, sun) * part * counts;
            }
            this.sum = this.seen.reduce((sum, v) => sum + v, 0);
        }
        return Math.sqrt(Math.min(1, this.sum / LOOKS));
    }
    /** All at once: for the checks. */
    whole(greats: Greats, eye: Vec3, sun: Vec3): number {
        for (let i = 1; i < LOOKS / EACH; i++) this.share(greats, eye, sun, true);
        return this.share(greats, eye, sun, true);
    }
    private look(greats: Greats, eye: Vec3, ray: Vec3, sun: Vec3): number {
        const part = through(eye, ray);
        if (!part) return 0;
        const [near, far] = part, step = (far - near) / STEPS;
        const warm = Math.sqrt(greats.hold.land);
        let lit = 0, rock = 0, k = 0;
        for (; k < STEPS; k++) {
            const p = plus(eye, near + (k + 0.5) * step, ray);
            // The face of the rock lies between this place and the last.
            if (groundAt(greats.shapes, p)) { rock = glow(plus(eye, near + k * step, ray)); break; }
            if (k % ASKED === 1 && reached(greats, p, sun)) lit += ASKED * step;
            lit += warm * glow(p) * step;
        }
        if (k === STEPS && far > SHORT && reached(greats, times(plus(eye, far, ray), 1 - LOW / WORLD), sun)) lit += SKIN * greats.hold.land;
        return 1 - (1 - rock) * Math.exp(-lit / DENSE);
    }
}
/** What the glow of the deep counts at a place. */
function glow(p: Vec3): number {
    const x = Math.min(1, Math.max(0, (WORLD - Math.hypot(...p) - GLOWS[0]) / (GLOWS[1] - GLOWS[0])));
    return FIRE * x * x * (3 - 2 * x);
}
function reached(greats: Greats, p: Vec3, sun: Vec3): boolean {
    const far = through(p, sun)?.[1] ?? 0;
    for (let k = 0; k < STEPS; k++) if (groundAt(greats.shapes, plus(p, (k + 0.5) / STEPS * far, sun))) return false;
    return true;
}
