/**
 * WHY: a free camera to fly by hand. There are two ways to fly. Freely, as in space, where nothing is up: the mouse turns the
 * camera about its own axes, it rolls, and every key moves it along them. And level, where the horizon stays flat and up is
 * away from the ground, as on foot. From orbit the level one is awkward: the planet is then always straight down, where a
 * level gaze can only spin, and going sideways goes round the planet with the gaze tied to it.
 *
 * Whichever is in force has the say (`free`), and `heading`, `pitch` and `up` can be read and set in both. From one to the other the gaze does not
 * jump: what the new way does not allow, a rolled horizon above all, goes softly (`lean`).
 */
import { Keys, type ActionName } from './keys.ts';
import { group, within } from './store.ts';
import { about, after, axesOf, axisOf, between, turnTo, undo, type Axes, type Turn } from './turn.ts';
import { along, cross, dot, unit } from './vectors.ts';

export type Vec3 = [number, number, number];

/** `leaps`: how many times the eye was put somewhere else by now. Between two pictures with the same number it went there. */
export interface View { eye: Vec3; right: Vec3; up: Vec3; ahead: Vec3; fov: number; leaps: number }

/** Right, up, ahead. */
const MOVES: Partial<Record<ActionName, Vec3>> = {
    forward: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0],
};
/** What the camera does for as long as a key is held. The page hands it no other key, so whatever it learns to do has to stand here too. */
const STEERS: ReadonlySet<ActionName> = new Set<ActionName>([...Object.keys(MOVES) as ActionName[], 'up', 'down', 'fast', 'rollLeft', 'rollRight']);
const STEEPEST = 1.553;         // just short of straight up or down
const MOUSE = 0.0021;           // radians for each pixel of mouse travel
const FASTER = 5, FASTER_OUT = 2.5;     // with Shift: near the ground, and the least of it, where a free flight's speed has grown by itself
export const WALK_LIMIT = 6, SPRINT_LIMIT = 15;
const ROLL = 1.6;               // radians a second
/** Speeding up and slowing down, a second: near the ground, where a stop must be a stop, and out in space, where it glides. */
const START = [8, 2.6], STOP = [14, 1.7] as const;
/**
 * The same for the keys straight up and down, and how soon the motion follows them, a second, slow and at thousands of metres a second: those act at once. Eased twice, over a third
 * of a second, they felt like mush. At the highest speeds the points ahead lie far apart, and an eye that followed each of them so closely went into the ground between two.
 */
const LIFTS = [40, 2.6] as const, DROPS = [40, 1.7] as const, PROMPT = [60, 24] as const;
/**
 * How soon a level flight does what the keys say, a second: nine tenths of it in four pictures of sixty, and gone as soon. And what `glide` may take that back to, for a key pressed and
 * let go: half a second and a third, as it was once for everybody.
 */
const DIRECT = 36, SOFT = [4.4, 6.6] as const;
const BRAKE = 12;               // and whatever is too fast for where it is now, which must never glide into the ground
const BUFFER = 0.12;           // seconds a fresh press of Up can wait for a landing

// The unspent part of a mouse turn, in radians. Integrate two equal
// exponential stages exactly over a frame. Small reversals cancel and
// the entire requested turn comes through, even at uneven frame rates.
class Pan {
    pending = 0;
    private following = 0;

    clear(): void { this.pending = this.following = 0; }

    take(t: number, decay: number): number {
        const before = this.pending + this.following;
        this.following = (this.following + this.pending * t) * decay;
        this.pending *= decay;
        if (Math.abs(this.pending) + Math.abs(this.following) < 1e-9) this.clear();
        return before - this.pending - this.following;
    }
}

export class Camera {
    eye: Vec3 = [0, 0, 0];
    /** Away from the ground. On a round world it follows the eye. */
    up: Vec3 = [0, 1, 0];
    fov = Math.PI / 3;
    /** Each mode keeps its own wheel setting. Level and free flight share one. */
    private wheels = { foot: 3, air: 12 };
    get speeds(): { foot: number; air: number } { return { ...this.wheels }; }
    set speeds({ foot, air }: { foot: number; air: number }) {
        this.wheels.foot = within(foot, SLOWEST, WALK_LIMIT, 3);
        this.wheels.air = within(air, SLOWEST, FASTEST, FLIGHT_SPEED);
    }
    get speedLimit(): number { return this.walking ? WALK_LIMIT : FASTEST; }
    get speed(): number { return this.walking ? this.wheels.foot : this.wheels.air; }
    set speed(value: number) {
        if (!Number.isNaN(value)) this.wheels[this.walking ? 'foot' : 'air'] = Math.max(SLOWEST, Math.min(this.speedLimit, value));
    }
    /** Multiplies the speed. A scene raises it far from the ground. */
    pace = 1;
    /** Metres a second, the most there is at this height, whatever the wheel says: a scene says so. The keys ease towards that, or a wheel set fast would start with a blow. */
    most = Infinity;
    /** Minimum speeds for long climbs and descents in free flight at the usual wheel setting. */
    suits: [up: number, down: number] = [0, 0];
    /** How far out in space the eye is, 0 near the ground to 1: a scene says so. Out there a free flight glides and nothing follows the ground. */
    out = 0;
    /** And how far down inside the world, 0 near its surface to 1. There the gaze holds still as well: gone round with the eye, it would be thrown about at the middle, where every way is up. */
    deep = 0;
    /** Local precision flight around tall obstacles. Walking keeps its own response. */
    closeFlight = 0;
    /** The world is round and its middle is the origin. */
    round = false;
    /** How far the gaze turns for the same way of the mouse, times what is usual. */
    mouse = 1;
    /** Mouse forwards looks down, as with a stick. */
    inverted = false;
    /** How softly a level flight sets off and stops: 0 at once, 1 as softly as it ever did. */
    glide = 0;
    private readonly pan = new Pan();
    private readonly tilt = new Pan();
    private lag = 0;

    /** Session-only. Mean delay in seconds for a steady pan. Zero restores direct mouse input. */
    cinematic(value?: boolean | number): number {
        if (typeof value === 'boolean') value = value ? 0.16 : 0;
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
            this.lag = value === 0 ? 0 : Math.max(0.02, Math.min(0.5, value));
            if (!this.lag) this.clearPan();
        }
        return this.lag;
    }

    private clearPan(): void {
        this.pan.clear();
        this.tilt.clear();
    }

    /** May bend the wanted motion before each step: keeps the eye out of the ground. It has to put `lift` to it. */
    guide: ((camera: Camera, wish: Vec3, seconds: number) => Vec3) | null = null;
    /** The last word on the motion itself, for rock that is about to be hit. */
    halt: ((camera: Camera) => void) | null = null;

    /** Keys held down, by their place on the keyboard; what each stands for is in `keys`. */
    readonly held = new Set<string>();
    /** Seconds left to use a press of Up, even if released between pictures. */
    jump = 0;
    private upHeld = false;
    /** F cuts the drive. The foot integrates the radial part of the velocity
     * while the camera keeps the horizontal part until contact. */
    entryRise = 0;
    coasting = false;
    readonly keys: Keys;
    readonly motion: Vec3 = [0, 0, 0];
    /** What the keys ask for, eased in and out, before anything bends it. */
    private readonly drive: Vec3 = [0, 0, 0];
    /** The same with no easing yet. The ground is asked about that way first. */
    wants: Vec3 = [0, 0, 0];
    /** In free flight: how fast the drive goes over into that, a second. */
    private rate = 0;
    /** And what those for up and down ask for, metres a second away from the ground. */
    lift = 0;
    /** In free flight these two move the eye along the camera's own up, so fast. The part of that which leads away from the ground is `lift`, and this is the rest. */
    private heave = 0;
    private readonly aside: Vec3 = [0, 0, 0];
    /** What the last picture of a level flight had for its speed: the wheel, Shift, and the metres a second that these gave at its height. */
    private gear = { wheel: 0, fast: 1, top: 0 };
    /** Turning, as the change of the gaze in a second. */
    readonly swing: Vec3 = [0, 0, 0];
    private gaze: Vec3 | null = null;
    /** How many times it was put somewhere (`look`). */
    leaps = 0;
    /** Is there a tool in the hand? Then the mouse points with it: a click does not take the mouse, dragging with the left button does not turn the gaze, and `hold` does. */
    tool: (() => boolean) | null = null;
    /** Takes the mouse for the gaze for as long as something is held, and lets it go where it was. */
    hold: (on: boolean) => void = () => undefined;
    /** Is it taken for that? */
    lent = false;
    /** Lets the mouse go, if it was taken. */
    letGo: () => void = () => undefined;
    /** Takes the mouse away from the gaze, for as long as it says yes. */
    grab: ((x: number, y: number) => boolean) | null = null;
    /** Whoever wants the wheel for something else than the speed: notches, away from the hand. True: it was taken. */
    wheel: ((notches: number) => boolean) | null = null;

    private onFoot = false;
    private wings: 'free' | 'level' = 'free';
    /** The level gaze: its direction, square to `up`, and how far it looks up from there. */
    private way: Vec3 = [0, 0, 1];
    private rise = 0;
    /** The free one. */
    private turned: Turn = [0, 0, 0, 1];
    /** What is left of the gaze from before a change, in the camera's own axes: it goes from all to nothing. */
    private lean: { from: Turn; gone: number; takes: number } | null = null;
    /** Radians a second, eased. */
    private rolling = 0;

    constructor(keys: Keys = new Keys()) { this.keys = keys; }

    /** Free flight has the say: not on foot. */
    get free(): boolean { return !this.onFoot && this.wings === 'free'; }
    /** How it flies when it flies. */
    get flight(): 'free' | 'level' { return this.wings; }
    set flight(how: 'free' | 'level') { this.change(() => { this.wings = how; }); }
    /** The way to fly and the mouse, as they are kept from one visit to the next; whatever is read may be anything. Free unless somebody chose the level way. Not under `flies`, as it
     * once was: while the page started with level flight, that was written also when only the mouse was set, so it does not say that anybody chose it. */
    get habits(): object { return { level: this.wings === 'level', mouse: this.mouse, inverted: this.inverted, glide: this.glide }; }
    set habits(read: unknown) {
        const { level, mouse, inverted, glide } = group(read);
        this.flight = level === true ? 'level' : 'free';
        this.mouse = within(mouse, 0.25, 3, 1);
        this.glide = within(glide, 0, 1, 0);
        this.inverted = inverted === true;
    }
    /** On foot the keys move along the ground, and something else sets the height. */
    get walking(): boolean { return this.onFoot; }
    set walking(on: boolean) {
        if (on === this.onFoot) return;
        this.change(() => { this.onFoot = on; });
        this.jump = this.gear.top = 0;
        this.sink();
        this.upHeld = this.does('up');
        this.entryRise = 0;
        this.coasting = false;
        if (on) {
            this.coasting = Math.hypot(...this.motion) > 1e-4;
            this.entryRise = dot(this.motion, this.up);
            for (let k = 0; k < 3; k++) this.motion[k]! -= this.entryRise * this.up[k]!;
            this.drive.fill(0);
            this.wants.fill(0);
            this.pace = 1;
        }
    }

    landed(): void {
        this.entryRise = 0;
        this.coasting = false;
        this.limitRun();
    }

    private limitRun(): void {
        const speed = Math.hypot(...this.motion);
        if (speed > SPRINT_LIMIT) for (let k = 0; k < 3; k++) this.motion[k]! *= SPRINT_LIMIT / speed;
    }

    releaseKeys(): void {
        this.clearPan();
        this.held.clear();
        this.jump = 0;
        this.upHeld = false;
    }

    /** Horizontal heading perpendicular to `up`. Setting it levels the horizon. */
    get heading(): Vec3 { return this.free ? this.levelled(this.axes()).way : this.way; }
    set heading(way: Vec3) { this.levelTo(way, this.pitch); }
    /** Pitch above the horizon in radians. Setting it clears roll. */
    get pitch(): number { return this.free ? this.levelled(this.axes()).rise : this.rise; }
    set pitch(rise: number) { this.levelTo(this.heading, rise); }

    /** Something is held that stands for this. */
    does(name: ActionName): boolean {
        for (const code of this.held) if (this.keys.of(code) === name) return true;
        return false;
    }

    /** Placement and Unstick discard the old motion, including the part still easing out. */
    stop(): void {
        this.clearPan();
        this.motion.fill(0);
        this.drive.fill(0);
        this.wants.fill(0);
        this.sink();
        this.gear.top = 0;
        this.jump = this.entryRise = 0;
        this.coasting = false;
        this.upHeld = this.does('up');
    }

    /** The key for down is held, and leads down to the ground: in free flight only while the camera is nearly level. */
    get sinks(): boolean { return this.lift < -0.05 && (!this.free || -this.lift > 0.9 * Math.abs(this.heave)); }

    /** Nothing is left of what the keys for up and down asked for. */
    private sink(): void {
        this.lift = this.heave = 0;
        this.aside.fill(0);
    }

    look(from: Vec3, to: Vec3): void {
        this.stop();
        this.eye = [...from];
        this.leaps++;
        if (this.round && Math.hypot(...from) > 1e-6) this.up = unit(from);
        this.way = this.heading;
        this.settle();
        const d: Vec3 = unit([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
        const rise = dot(d, this.up);
        const level = along(d, 1, this.up, -rise);
        this.levelTo(Math.hypot(...level) > 1e-4 ? unit(level) : this.way, Math.asin(Math.max(-1, Math.min(1, rise))));
        this.swing.fill(0);
        this.gaze = null;
    }

    /** Puts the horizon level at once, for both ways to fly. */
    private levelTo(way: Vec3, rise: number): void {
        this.way = way;
        this.rise = rise;
        this.lean = null;
        this.rolling = 0;
        if (this.free) { this.settle(); this.turned = turnTo(this.level()); }
    }

    /** Takes the horizon level softly, and flies on as before. */
    straighten(): void {
        if (!this.free) return;
        const before = this.now(), { way, rise } = this.levelled(axesOf(before));
        this.way = way;
        this.rise = rise;
        this.turned = turnTo(this.level());
        this.ease(before);
    }

    /** Keeps `up` pointing away from the ground and the heading level. */
    private settle(): void {
        if (this.round) {
            // In the very middle no way is up, and light, air and land all ask which one is. So an eye passes it a metre aside.
            const away = Math.hypot(...this.eye);
            if (away > 1e-6) this.up = unit(this.eye);
            if (away < 1) this.eye = [...this.up];
        }
        const level = along(this.way, 1, this.up, -dot(this.way, this.up));
        this.way = Math.hypot(...level) > 1e-4 ? unit(level) : unit(cross(this.up, Math.abs(this.up[0]) > 0.8 ? [0, 1, 0] : [1, 0, 0]));
    }

    /** Another way to move, with the same gaze: what the new one does not allow goes softly. */
    private change(make: () => void): void {
        if (!this.free) this.settle();
        const before = this.now(), was = this.free;
        make();
        if (was === this.free) return;
        // The speed that the last picture of a level flight had is no measure any more: up in free flight from the ground to 10 km and level again with a key held, the eye went off at forty times its speed.
        this.gear.top = 0;
        this.rolling = 0;
        this.heave = this.lift;
        this.aside.fill(0);
        if (this.free) { this.turned = before; this.lean = null; return; }
        this.settle();
        const { way, rise } = this.levelled(axesOf(before));
        this.way = way;
        this.rise = Math.max(-STEEPEST, Math.min(STEEPEST, rise));
        this.ease(before);
    }
    /** From this gaze to the one in force. The further, the longer it takes. */
    private ease(before: Turn): void {
        const from = after(undo(this.free ? this.turned : turnTo(this.level())), before), { angle } = axisOf(from);
        this.lean = angle > 1e-6 ? { from, gone: 0, takes: 0.5 + 0.3 * angle } : null;
    }

    /** The level gaze nearest to these axes. Straight up or down, where it has no direction, the top of the picture gives one. */
    private levelled({ up, ahead }: Axes): { way: Vec3; rise: number } {
        const rise = Math.asin(Math.max(-1, Math.min(1, dot(ahead, this.up))));
        const flat = along(ahead, 1, this.up, -dot(ahead, this.up));
        if (Math.hypot(...flat) > 0.02) return { way: unit(flat), rise };
        const top = along(up, 1, this.up, -dot(up, this.up));
        return { way: unit(along(top, rise > 0 ? -1 : 1, top, 0)), rise };
    }

    /** Turns to the right, and up, radians. Freely, that is about the camera's own axes, and nothing ends it. */
    turn(right: number, up = 0): void {
        if (this.free) { this.turned = after(after(this.turned, about([0, -1, 0], right)), about([1, 0, 0], up)); return; }
        this.way = unit(along(this.way, Math.cos(right), cross(this.way, this.up), Math.sin(right)));
        if (up !== 0) this.rise = Math.max(-STEEPEST, Math.min(STEEPEST, this.rise + up));
    }

    /** Rolls to the right, radians. */
    roll(angle: number): void {
        if (!this.free) return;
        // Manual roll overrides automatic levelling.
        if (this.lean) { this.turned = this.now(); this.lean = null; }
        this.turned = after(this.turned, about([0, 0, -1], angle));
    }

    private level(): Axes {
        const c = Math.cos(this.rise), s = Math.sin(this.rise);
        const right = unit(cross(this.way, this.up));
        const flat = cross(this.up, right);
        return { ahead: along(flat, c, this.up, s), right, up: along(flat, -s, this.up, c) };
    }
    /** The gaze as one turn, with what is left of the one before it. */
    private now(): Turn {
        const own = this.free ? this.turned : turnTo(this.level());
        if (!this.lean) return own;
        const { from, gone, takes } = this.lean, t = Math.min(1, gone / takes), { axis, angle } = axisOf(from);
        // No jerk at either end: it begins and ends without speed.
        return after(own, about(axis, angle * (1 - t * t * t * (10 - 15 * t + 6 * t * t))));
    }
    private axes(): Axes { return this.free || this.lean ? axesOf(this.now()) : this.level(); }

    view(): View {
        if (!this.free) this.settle();
        return { eye: this.eye, fov: this.fov, leaps: this.leaps, ...this.axes() };
    }

    /**
     * Level flight and walking: up and down are keys like the others, and all of them together have one length. In flight that is the motion, at once: whatever eased it a second time, or
     * eased it for longer than nobody notices, was mush. Only what is about to be hit takes from it (src/world/contact.ts), and nothing smooths that.
     */
    private plainly(seconds: number): void {
        const { walking } = this, { right, ahead } = this.level(), forward = walking ? this.way : ahead;
        let want: Vec3 = [0, 0, 0], rise = 0, fast = 1;
        for (const code of this.held) {
            const name = this.keys.of(code), m = name && MOVES[name];
            if (name === 'fast') fast = FASTER;
            if (!walking && (name === 'up' || name === 'down')) rise += name === 'up' ? 1 : -1;
            if (!m) continue;
            want = along(want, 1, right, m[0]);
            want = along(want, 1, forward, m[2]);
        }
        // Apply altitude scaling immediately. Easing it delayed vertical acceleration by about one seventh.
        // Altitude only accelerates flight. Bound the request before either
        // easing stage, or a blocked runner keeps storing up flight speed.
        const top = (by: { wheel: number; fast: number }): number => walking ?
            Math.min(SPRINT_LIMIT, by.wheel * by.fast) : Math.min(this.most, by.wheel * this.pace * by.fast);
        const grown = walking || !(this.gear.top > 0) ? 1 : top(this.gear) / this.gear.top;
        this.gear = { wheel: this.speed, fast, top: 0 };
        this.gear.top = top(this.gear);
        const length = Math.hypot(...along(want, 1, this.up, rise)), pace = length > 0 ? this.gear.top / length : 0;
        this.wants = along(want, pace, want, 0);
        const glide = this.lag ? 1 : this.glide;
        const soft = SOFT[length > 0 ? 0 : 1], ease = 1 - Math.exp(-seconds * (walking ? 12 : 1 / ((1-glide)/(DIRECT + 66*this.closeFlight) + glide/soft)));
        if (!this.coasting) for (let k = 0; k < 3; k++) this.drive[k]! += (want[k]! * pace - this.drive[k]! * grown) * ease + this.drive[k]! * (grown - 1);
        this.lift = walking ? 0 : this.lift * grown + (rise * pace - this.lift * grown) * ease;
        const bent = this.guide?.(this, [...this.drive], seconds) ?? along(this.drive, 1, this.up, this.lift);
        // What bends a walk follows from measurements, and they tremble. So the feet go after it softly.
        const follow = this.guide && walking ? 1 - Math.exp(-seconds * 16) : 1;
        for (let k = 0; k < 3; k++) this.motion[k]! += (bent[k]! - this.motion[k]!) * follow;
        if (walking) {
            this.halt?.(this);
            // Contact can add a push. Cap the resulting horizontal travel,
            // leaving the separate jump and fall speeds to the foot.
            if (!this.coasting) this.limitRun();
        }
        const before: Vec3 = [this.eye[0], this.eye[1], this.eye[2]];
        for (let k = 0; k < 3; k++) this.eye[k]! += this.motion[k]! * seconds;
        if (!this.eye.every(Number.isFinite) || !this.motion.every(Number.isFinite)) {
            this.eye = before;
            this.motion.fill(0);
            this.drive.fill(0);
            this.lift = 0;
        }
        this.settle();
        this.swings(seconds);
    }

    /** How fast the gaze turns. */
    private swings(seconds: number): void {
        const gaze = this.view().ahead;
        if (this.gaze && seconds > 0) {
            for (let k = 0; k < 3; k++) this.swing[k]! += ((gaze[k]! - this.gaze[k]!) / seconds - this.swing[k]!) * Math.min(1, seconds * 20);
        }
        this.gaze = gaze;
    }

    /** What the drive of a free flight will be in so many seconds, with the same keys. */
    later(seconds: number): Vec3 { return along(this.wants, 1, along(along(this.drive, 1, this.aside, 1), 1, this.wants, -1), Math.exp(-seconds * this.rate)); }

    /** Moves by the held keys: here the free way, whose speed eases in over a fifth of a second, and out a little quicker. */
    step(seconds: number): void {
        if (this.lag && seconds > 0) {
            const t = 2 * seconds / this.lag, decay = Math.exp(-t);
            const right = this.pan.take(t, decay), up = this.tilt.take(t, decay);
            if (right || up) this.turn(right, up);
        }
        if (this.walking) {
            const up = this.does('up');
            if (up && !this.upHeld) this.jump = BUFFER;
            this.upHeld = up;
        }
        if (this.lean && (this.lean.gone += seconds) >= this.lean.takes) this.lean = null;
        if (!this.free) { this.plainly(seconds); return; }
        const { right, up: top, ahead } = this.axes();
        let want: Vec3 = [0, 0, 0], roll = 0, rise = 0, shift = false;
        for (const code of this.held) {
            const name = this.keys.of(code), m = name && MOVES[name];
            if (name === 'fast') shift = true;
            if (name === 'rollRight') roll += 1;
            if (name === 'rollLeft') roll -= 1;
            if (name === 'up') rise += 1;
            if (name === 'down') rise -= 1;
            if (!m) continue;
            want = along(want, 1, right, m[0]);
            want = along(want, 1, ahead, m[2]);
        }
        const length = Math.hypot(...want);
        const fast = shift ? FASTER_OUT + (FASTER - FASTER_OUT) / Math.sqrt(Math.max(1, this.pace)) : 1;
        const most = Math.min(this.most, this.speed * this.pace * fast);
        const pace = length > 0 ? most / length : 0;
        const by = (pair: readonly number[]): number => pair[0]! + (pair[1]! - pair[0]!) * this.out;
        let rate = by(length > 0 ? START : STOP);
        if (Math.hypot(...this.drive) > most) rate = Math.max(rate, BRAKE);
        // The normal free-flight drive and the follow stage used to add
        // their lag together even a metre off a limb. Keep inertia in space.
        const direct = this.closeFlight * (1-this.glide);
        // Ease the operator's input only. Keep braking, contact and the
        // final clearance check at their normal response.
        if (!this.lag) rate += direct * ((length>0 ? 48 : 78) - rate);
        const ease = 1 - Math.exp(-seconds * rate);
        this.rate = rate;
        for (let k = 0; k < 3; k++) this.drive[k]! += (want[k]! * pace - this.drive[k]!) * ease;
        // Up and down are the camera's own, as every other way is: whoever looks at the ground and presses Space goes along it.
        const steep = dot(top, this.up), level = along(top, 1, this.up, -steep);
        // Use this picture's wheel setting. At a quarter of the usual speed the height minimum
        // falls to 1/64 so a slow flight can position the eye just as finely up and down as forwards.
        const assist = Math.min(1, this.speed / FLIGHT_SPEED) ** 3;
        const lifts = Math.max(-1, Math.min(1, rise)) * (most + steep * steep * Math.max(0, assist * this.suits[rise * steep < 0 ? 1 : 0] * Math.min(2, fast) - most));
        this.wants = along(want, pace, level, lifts);
        const liftRate = this.lag ? by(lifts ? START : STOP) : Math.max(by(lifts ? LIFTS : DROPS), 70*direct);
        this.heave += (lifts - this.heave) * (1 - Math.exp(-seconds * Math.max(liftRate, Math.abs(this.heave) > Math.abs(lifts) ? BRAKE * (1 - this.out) : 0)));
        this.lift = this.heave * steep;
        for (let k = 0; k < 3; k++) this.aside[k] = level[k]! * this.heave;
        // What bends the motion follows from measurements, and they tremble. So the motion goes after it softly.
        const asked = along(this.drive, 1, this.aside, 1), bent = this.guide?.(this, asked, seconds) ?? along(asked, 1, this.up, this.lift);
        const follow = this.guide ? 1 - Math.exp(-seconds * (16+83*direct)) : 1;
        const off: Vec3 = [bent[0] - this.motion[0], bent[1] - this.motion[1], bent[2] - this.motion[2]];
        // Up and down at once while those keys are held, and for the moment after.
        const prompt = PROMPT[1] + (PROMPT[0] - PROMPT[1]) / (1 + (Math.hypot(...this.motion) / 400) ** 2);
        const more = dot(off, top) * (1-direct) * (Math.abs(this.heave) > 0.05 && follow < 1 ? 1 - Math.exp(-seconds * prompt) - follow : 0);
        for (let k = 0; k < 3; k++) this.motion[k]! += off[k]! * follow + top[k]! * more;
        this.halt?.(this);
        const before: Vec3 = [this.eye[0], this.eye[1], this.eye[2]];
        const round = (1 - this.out) * (1 - this.deep), under = this.round && round > 0 ? unit(this.eye) : null;
        for (let k = 0; k < 3; k++) this.eye[k]! += this.motion[k]! * seconds;
        if (!this.eye.every(Number.isFinite) || !this.motion.every(Number.isFinite)) {
            this.eye = before;
            this.motion.fill(0);
            this.drive.fill(0);
            this.sink();
        }
        this.settle();
        // Near the ground the gaze goes round the world with the eye, or a level flight would leave the ground behind. In space it holds.
        if (under) this.turned = after(between(under, this.up, round), this.turned);
        this.rolling += (roll * ROLL - this.rolling) * (1 - Math.exp(-seconds * 12));
        if (Math.abs(this.rolling) > 1e-4) this.roll(this.rolling * seconds);
        this.swings(seconds);
    }

    /** Listens on the picture: click to look around with the mouse, or drag; Escape lets the mouse go. With a tool in the hand the middle button does it, for as long as it is held. */
    attach(canvas: HTMLCanvasElement): void {
        let wasLocked = false;
        let lockMuteUntil = 0;
        let skipLockedMoves = 0;
        let lockedSpot: [number, number] | null = null;
        let lastLockedStep = 0;
        let lastDrag: [number, number] | null = null;
        type Lean = { from: Turn; gone: number; takes: number } | null;
        interface Snap { readonly t: number; readonly way: Vec3; readonly rise: number; readonly turned: Turn; readonly lean: Lean }
        const recentLocked: Snap[] = [];
        const snapshot = (t: number): Snap => {
            const l = this.lean;
            return {
                t,
                way: [this.way[0], this.way[1], this.way[2]],
                rise: this.rise,
                turned: [this.turned[0], this.turned[1], this.turned[2], this.turned[3]],
                lean: l !== null ? { from: l.from, gone: l.gone, takes: l.takes } : null,
            };
        };
        const restore = (s: Snap): void => {
            const l = s.lean;
            this.way = [s.way[0], s.way[1], s.way[2]];
            this.rise = s.rise;
            this.turned = [s.turned[0], s.turned[1], s.turned[2], s.turned[3]];
            this.lean = l !== null ? { from: l.from, gone: l.gone, takes: l.takes } : null;
            this.swing.fill(0);
            this.gaze = null;
        };
        const turnBy = (dx: number, dy: number): void => {
            if (dx === 0 && dy === 0) return;
            const by = MOUSE * this.mouse;
            const right = dx * by, up = dy * (this.inverted ? by : -by);
            if (!this.lag) { this.turn(right, up); return; }
            this.pan.pending += right;
            this.tilt.pending += up;
        };
        // Exiting pointer lock on Escape unwarps the OS cursor from window centre back to where it clicked, often emitting
        // a synthetic pointermove right before pointerlockchange clears pointerLockElement.
        window.addEventListener('keydown', (event) => {
            if (event.code === 'Escape' && document.pointerLockElement === canvas) {
                lockMuteUntil = performance.now() + 140;
                skipLockedMoves = 2;
            }
        }, { capture: true });
        document.addEventListener?.('pointerlockchange', () => {
            const now = performance.now();
            const nowLocked = document.pointerLockElement === canvas;
            if (wasLocked && !nowLocked) this.clearPan();
            if (!this.lag && wasLocked && !nowLocked && recentLocked.length > 0) {
                const cutoff = now - 65;
                const clean = recentLocked.find((s) => s.t >= cutoff);
                if (clean) restore(clean);
            }
            recentLocked.length = 0;
            wasLocked = nowLocked;
            // Let go of before the browser had handed it over.
            if (nowLocked && holds && !this.lent) this.letGo();
            if (!nowLocked) this.lent = holds = false;
            lockedSpot = null;
            lastDrag = null;
            lastLockedStep = 0;
            lockMuteUntil = now + 90;
            skipLockedMoves = 2;
        });
        // The end of a drag is also a click; only a still one takes the mouse.
        let pressed: [number, number] = [0, 0];
        canvas.addEventListener('pointerdown', (event) => {
            pressed = [event.clientX, event.clientY];
            if ((event.button === 0 || event.button === 1) && document.pointerLockElement !== canvas) lastDrag = [event.clientX, event.clientY];
        });
        window.addEventListener('pointerup', () => { lastDrag = null; });
        window.addEventListener('pointercancel', () => { lastDrag = null; });
        const take = (): void => {
            lockMuteUntil = performance.now() + 90;
            skipLockedMoves = 2;
            lockedSpot = null;
            lastLockedStep = 0;
            recentLocked.length = 0;
            // Raw mouse movement where the system offers it. Refusal is fine: dragging still works.
            void Promise.resolve(canvas.requestPointerLock({ unadjustedMovement: true }))
                .catch(() => Promise.resolve(canvas.requestPointerLock()).catch(() => { holds = false; }));
        };
        let holds = false;
        this.letGo = () => {
            // Nothing of the last moments is taken back, as it is after Escape.
            recentLocked.length = 0;
            if (document.pointerLockElement === canvas) document.exitPointerLock();
        };
        this.hold = (on) => {
            if (on === this.lent || (on && document.pointerLockElement === canvas)) return;
            this.lent = on;
            if (on) { holds = true; take(); } else this.letGo();
        };
        canvas.addEventListener('click', (event) => {
            if (document.pointerLockElement === canvas || Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) > 4 || this.tool?.()) return;
            take();
        });
        canvas.addEventListener('pointermove', (event) => {
            const now = performance.now();
            if (document.pointerLockElement === canvas) {
                wasLocked = true;
                if (now < lockMuteUntil && skipLockedMoves > 0) { skipLockedMoves--; return; }
                if (!lockedSpot) lockedSpot = [event.clientX, event.clientY];
                else if (event.clientX !== lockedSpot[0] || event.clientY !== lockedSpot[1]) return;
                const dx = event.movementX, dy = event.movementY;
                const step = Math.hypot(dx, dy);
                const coalesced = event.getCoalescedEvents?.().length ?? 1;
                if (coalesced <= 1 && step > 180 && step > Math.max(80, lastLockedStep * 5)) return;
                lastLockedStep = step;
                if (this.grab?.(dx, dy)) return;
                while (recentLocked.length > 0 && now - recentLocked[0]!.t > 90) recentLocked.shift();
                if (!this.lag) recentLocked.push(snapshot(now));
                turnBy(dx, dy);
                return;
            }
            if (now < lockMuteUntil || (event.buttons & 5) === 0) { lastDrag = null; return; }
            if (!lastDrag) { lastDrag = [event.clientX, event.clientY]; return; }
            const dx = event.clientX - lastDrag[0], dy = event.clientY - lastDrag[1];
            lastDrag = [event.clientX, event.clientY];
            if (this.grab?.(dx, dy)) return;
            if ((event.buttons & 4) !== 0 || !this.tool?.()) turnBy(dx, dy);
        });
        canvas.addEventListener('wheel', (event) => {
            event.preventDefault();
            // Two fingers drawn apart come as a wheel as well, with Ctrl that nobody holds.
            if (event.ctrlKey) return;
            if (this.wheel?.(notches(event))) return;
            this.speed *= Math.exp(-0.18 * notches(event));
        }, { passive: false });
        window.addEventListener('keydown', (event) => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || belongsTo(event)) return;
            const name = this.keys.of(event.code);
            if (!name || !STEERS.has(name)) return;
            event.preventDefault();
            if (this.walking && name === 'up') {
                if (event.repeat) return;
                if (!this.does('up')) this.jump = BUFFER;
            }
            this.held.add(event.code);
        });
        window.addEventListener('keyup', (event) => this.held.delete(event.code));
        window.addEventListener('blur', () => this.releaseKeys());
    }
}

/** How far the wheel went, a notch at most for each event. A touchpad sends dozens in one stroke, of a few pixels each: with a notch for each of them it knew only the least speed and the most. */
function notches({ deltaY, deltaMode }: WheelEvent): number {
    const pixels = deltaY * (deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : deltaMode === WheelEvent.DOM_DELTA_PAGE ? 800 : 1);
    return Math.max(-1, Math.min(1, pixels / 50));
}

/** What the wheel can be set to, metres a second. */
export const SLOWEST = 0.1, FASTEST = 2000, FLIGHT_SPEED = 40;

/** A slider that was just moved or a button that was just clicked keeps the focus, and some keys belong to it. The others still steer. Over the list of keys none does. */
export function belongsTo(event: KeyboardEvent): boolean {
    if (document.querySelector('dialog[open]')) return true;
    const { target, code } = event;
    if (target instanceof HTMLInputElement) return target.type !== 'checkbox' ? /^(Arrow|Page|Home|End)/.test(code) : code === 'Space';
    // A list that is shut keeps those that go through it. The letters steer: they went to its entries once, and W set somebody down among the willows on the other side of the world.
    if (target instanceof HTMLSelectElement) return /^(Arrow|Page|Home|End|Space|Enter|Escape)/.test(code) || (CSS.supports('selector(:open)') && target.matches(':open'));
    return target instanceof HTMLElement && target.matches('button, summary, a') && code === 'Space';
}
