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
import { about, after, along, axesOf, axisOf, between, cross, dot, turnTo, undo, unit, type Axes, type Turn } from './turn.ts';

export type Vec3 = [number, number, number];

export interface View { eye: Vec3; right: Vec3; up: Vec3; ahead: Vec3; fov: number }

/** Right, up, ahead. */
const MOVES: Partial<Record<ActionName, Vec3>> = {
    forward: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0],
};
/** What the camera does for as long as a key is held. The page hands it no other key, so whatever it learns to do has to stand here too. */
const STEERS: ReadonlySet<ActionName> = new Set<ActionName>([...Object.keys(MOVES) as ActionName[], 'up', 'down', 'fast', 'rollLeft', 'rollRight']);
const STEEPEST = 1.553;         // just short of straight up or down
const MOUSE = 0.0021;           // radians for each pixel of mouse travel
const FASTER = 5, FASTER_OUT = 2.5;     // with Shift: near the ground, and the least of it, where a free flight's speed has grown by itself
const ROLL = 1.6;               // radians a second
/** Speeding up and slowing down, a second: near the ground, where a stop must be a stop, and out in space, where it glides. */
const START = [8, 2.6], STOP = [14, 1.7] as const;
/**
 * The same for the keys straight up and down, and how soon the motion follows them, a second, slow and at thousands of metres a second: those act at once. Eased twice, over a third
 * of a second, they felt like mush. At the highest speeds the points ahead lie far apart, and an eye that followed each of them so closely went into the ground between two.
 */
const LIFTS = [40, 2.6] as const, DROPS = [40, 1.7] as const, PROMPT = [60, 24] as const;
const BRAKE = 12;               // and whatever is too fast for where it is now, which must never glide into the ground

export class Camera {
    eye: Vec3 = [0, 0, 0];
    /** Away from the ground. On a round world it follows the eye. */
    up: Vec3 = [0, 1, 0];
    fov = Math.PI / 3;
    /** Metres a second, set with the wheel. */
    speed = 12;
    /** Multiplies the speed. A scene raises it far from the ground. */
    pace = 1;
    /** Metres a second, the most there is at this height, whatever the wheel says: a scene says so. The keys ease towards that, or a wheel set fast would start with a blow. */
    most = Infinity;
    /** Metres a second that suit the height, straight up and straight down: a scene says so. Those keys go so fast at least, whatever the wheel says. */
    suits: [up: number, down: number] = [0, 0];
    /** How far out in space the eye is, 0 near the ground to 1: a scene says so. Out there a free flight glides and nothing follows the ground. */
    out = 0;
    /** The world is round and its middle is the origin. */
    round = false;
    /** How far the gaze turns for the same way of the mouse, times what is usual. */
    mouse = 1;
    /** Mouse forwards looks down, as with a stick. */
    inverted = false;

    /** May bend the wanted motion before each step: keeps the eye out of the ground. It has to put `lift` to it. */
    guide: ((camera: Camera, wish: Vec3) => Vec3) | null = null;
    /** The last word on the motion itself, for rock that is about to be hit. */
    halt: ((camera: Camera, seconds: number) => void) | null = null;

    /** Keys held down, by their place on the keyboard; what each stands for is in `keys`. */
    readonly held = new Set<string>();
    readonly keys: Keys;
    readonly motion: Vec3 = [0, 0, 0];
    /** What the keys ask for, eased in and out, before anything bends it. */
    private readonly drive: Vec3 = [0, 0, 0];
    /** And what those for up and down ask for, metres a second away from the ground: straight up or down and nothing else, wherever the camera looks and however it is rolled. */
    lift = 0;
    /** Turning, as the change of the gaze in a second. */
    readonly swing: Vec3 = [0, 0, 0];
    private gaze: Vec3 | null = null;
    /** Takes the mouse away from the gaze, for as long as it says yes. */
    grab: ((x: number, y: number) => boolean) | null = null;

    private onFoot = false;
    private wings: 'free' | 'level' = 'level';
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
    /** The way to fly and the mouse, as they are kept from one visit to the next; whatever is read may be anything. Level unless somebody chose otherwise. Not under `way`, as it
     * once was: while the page started with free flight, that was written also when only the mouse was set, so it does not say that anybody chose it. */
    get habits(): object { return { flies: this.wings, mouse: this.mouse, inverted: this.inverted }; }
    set habits(read: unknown) {
        const { flies, mouse, inverted } = group(read);
        this.flight = flies === 'free' ? 'free' : 'level';
        this.mouse = within(mouse, 0.25, 3, 1);
        this.inverted = inverted === true;
    }
    /** On foot the keys move along the ground, and something else sets the height. */
    get walking(): boolean { return this.onFoot; }
    set walking(on: boolean) { this.change(() => { this.onFoot = on; }); }

    /** Level direction of the gaze, always square to `up`. Whoever sets it gets a level horizon. */
    get heading(): Vec3 { return this.free ? this.levelled(this.axes()).way : this.way; }
    set heading(way: Vec3) { this.levelTo(way, this.pitch); }
    /** How far the gaze looks up, radians. Whoever sets it gets a level horizon. */
    get pitch(): number { return this.free ? this.levelled(this.axes()).rise : this.rise; }
    set pitch(rise: number) { this.levelTo(this.heading, rise); }

    /** Something is held that stands for this. */
    does(name: ActionName): boolean {
        for (const code of this.held) if (this.keys.of(code) === name) return true;
        return false;
    }

    look(from: Vec3, to: Vec3): void {
        this.eye = [...from];
        this.way = this.heading;
        this.settle();
        const d: Vec3 = unit([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
        const rise = dot(d, this.up);
        const level = along(d, 1, this.up, -rise);
        this.levelTo(Math.hypot(...level) > 1e-4 ? unit(level) : this.way, Math.asin(Math.max(-1, Math.min(1, rise))));
        this.motion.fill(0);
        this.drive.fill(0);
        this.lift = 0;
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
        if (this.round) this.up = unit(this.eye);
        const level = along(this.way, 1, this.up, -dot(this.way, this.up));
        this.way = Math.hypot(...level) > 1e-4 ? unit(level) : unit(cross(this.up, Math.abs(this.up[0]) > 0.8 ? [0, 1, 0] : [1, 0, 0]));
    }

    /** Another way to move, with the same gaze: what the new one does not allow goes softly. */
    private change(make: () => void): void {
        const before = this.now(), was = this.free;
        make();
        if (was === this.free) return;
        this.rolling = 0;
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

    /** Opening the wheel should let the hand choose without drifting past a target. */
    haltInput(): void {
        this.held.clear();
        this.motion.fill(0);
        this.drive.fill(0);
        this.lift = 0;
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
        // Whoever rolls has the last word on the horizon.
        if (this.lean) { this.turned = this.now(); this.lean = null; }
        this.turned = after(this.turned, about([0, 0, -1], angle));
    }

    private level(): Axes {
        const c = Math.cos(this.rise), s = Math.sin(this.rise);
        return { ahead: along(this.way, c, this.up, s), right: cross(this.way, this.up), up: along(this.way, -s, this.up, c) };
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

    view(): View { return { eye: this.eye, fov: this.fov, ...this.axes() }; }

    /** Level flight and walking, as they have been from the start (level-walker.ts): up and down are keys like the others, and the whole motion is eased and bent. */
    private plainly(seconds: number): void {
        const { right, ahead } = this.level(), forward = this.walking ? this.way : ahead;
        let want: Vec3 = [0, 0, 0], fast = 1;
        for (const code of this.held) {
            const name = this.keys.of(code), m = name && MOVES[name];
            if (name === 'fast') fast = FASTER;
            if (!this.walking && (name === 'up' || name === 'down')) want = along(want, 1, this.up, name === 'up' ? 1 : -1);
            if (!m) continue;
            want = along(want, 1, right, m[0]);
            want = along(want, 1, forward, m[2]);
        }
        const length = Math.hypot(...want), pace = length > 0 ? this.speed * this.pace * fast / length : 0;
        const ease = 1 - Math.exp(-seconds * (this.walking ? 12 : length > 0 ? 5.5 : 9));
        for (let k = 0; k < 3; k++) this.drive[k]! += (want[k]! * pace - this.drive[k]!) * ease;
        this.lift = 0;
        // What bends the motion follows from measurements, and they tremble. So the motion goes after it softly.
        const bent = this.guide?.(this, [...this.drive]) ?? this.drive;
        const follow = this.guide ? 1 - Math.exp(-seconds * 16) : 1;
        for (let k = 0; k < 3; k++) this.motion[k]! += (bent[k]! - this.motion[k]!) * follow;
        this.halt?.(this, seconds);
        for (let k = 0; k < 3; k++) this.eye[k]! += this.motion[k]! * seconds;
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

    /** Moves by the held keys. Speed eases in over a fifth of a second, and out a little quicker. */
    step(seconds: number): void {
        if (this.lean && (this.lean.gone += seconds) >= this.lean.takes) this.lean = null;
        if (!this.free) { this.plainly(seconds); return; }
        const { right, ahead } = this.axes();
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
        const ease = 1 - Math.exp(-seconds * rate);
        for (let k = 0; k < 3; k++) this.drive[k]! += (want[k]! * pace - this.drive[k]!) * ease;
        const lifts = Math.max(-1, Math.min(1, rise)) * Math.max(most, this.suits[rise < 0 ? 1 : 0] * Math.min(2, fast));
        this.lift += (lifts - this.lift) * (1 - Math.exp(-seconds * Math.max(by(lifts ? LIFTS : DROPS), Math.abs(this.lift) > Math.abs(lifts) ? BRAKE * (1 - this.out) : 0)));
        // What bends the motion follows from measurements, and they tremble. So the motion goes after it softly.
        const bent = this.guide?.(this, [...this.drive]) ?? along(this.drive, 1, this.up, this.lift);
        const follow = this.guide ? 1 - Math.exp(-seconds * 16) : 1;
        const off: Vec3 = [bent[0] - this.motion[0], bent[1] - this.motion[1], bent[2] - this.motion[2]];
        // Up and down at once while those keys are held, and for the moment after.
        const prompt = PROMPT[1] + (PROMPT[0] - PROMPT[1]) / (1 + (Math.hypot(...this.motion) / 400) ** 2);
        const more = dot(off, this.up) * (Math.abs(this.lift) > 0.05 && follow < 1 ? 1 - Math.exp(-seconds * prompt) - follow : 0);
        for (let k = 0; k < 3; k++) this.motion[k]! += off[k]! * follow + this.up[k]! * more;
        this.halt?.(this, seconds);
        const under = this.round && this.out < 1 ? unit(this.eye) : null;
        for (let k = 0; k < 3; k++) this.eye[k]! += this.motion[k]! * seconds;
        this.settle();
        // Near the ground the gaze goes round the world with the eye, or a level flight would leave the ground behind. In space it holds.
        if (under) this.turned = after(between(under, this.up, 1 - this.out), this.turned);
        this.rolling += (roll * ROLL - this.rolling) * (1 - Math.exp(-seconds * 12));
        if (Math.abs(this.rolling) > 1e-4) this.roll(this.rolling * seconds);
        this.swings(seconds);
    }

    /** Listens on the picture: click to look around with the mouse, or drag; Escape lets the mouse go. */
    attach(canvas: HTMLCanvasElement): void {
        const turn = (event: PointerEvent): void => {
            const by = MOUSE * this.mouse;
            this.turn(event.movementX * by, event.movementY * (this.inverted ? by : -by));
        };
        // The end of a drag is also a click; only a still one takes the mouse.
        let pressed: [number, number] = [0, 0];
        canvas.addEventListener('pointerdown', (event) => { pressed = [event.clientX, event.clientY]; });
        canvas.addEventListener('click', (event) => {
            if (document.pointerLockElement === canvas || Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) > 4) return;
            // Raw mouse movement where the system offers it. Refusal is fine: dragging still works.
            void Promise.resolve(canvas.requestPointerLock({ unadjustedMovement: true }))
                .catch(() => Promise.resolve(canvas.requestPointerLock()).catch(() => undefined));
        });
        canvas.addEventListener('pointermove', (event) => {
            if (this.grab?.(event.movementX, event.movementY)) return;
            if (document.pointerLockElement === canvas || (event.buttons & 1) !== 0) turn(event);
        });
        canvas.addEventListener('wheel', (event) => {
            event.preventDefault();
            this.speed = Math.max(SLOWEST, Math.min(FASTEST, this.speed * Math.exp(-Math.sign(event.deltaY) * 0.18)));
        }, { passive: false });
        window.addEventListener('keydown', (event) => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || belongsTo(event)) return;
            const name = this.keys.of(event.code);
            if (!name || !STEERS.has(name)) return;
            this.held.add(event.code);
            event.preventDefault();
        });
        window.addEventListener('keyup', (event) => this.held.delete(event.code));
        window.addEventListener('blur', () => this.held.clear());
    }
}

/** What the wheel can be set to, metres a second. */
export const SLOWEST = 0.1, FASTEST = 2000;

/** A slider that was just moved or a button that was just clicked keeps the focus, and some keys belong to it. The others still steer. Over the list of keys none does. */
export function belongsTo(event: KeyboardEvent): boolean {
    if (document.querySelector('dialog[open]')) return true;
    const { target, code } = event;
    if (target instanceof HTMLInputElement) return target.type !== 'checkbox' ? /^(Arrow|Page|Home|End)/.test(code) : code === 'Space';
    if (target instanceof HTMLSelectElement) return true;
    return target instanceof HTMLElement && target.matches('button, summary, a') && code === 'Space';
}
