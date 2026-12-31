/**
 * WHY: the hand that changes the world. It points at a place, and while it is pressed there it digs or heaps up. What it does looks the same from anywhere: its size is a part of the way to that
 * place, so the hole is a spade's from where one stands and a continent's from orbit. Holding on goes deeper, for the next bite is taken out of what the last one left; moving on draws a trench.
 *
 * Bites go on while others are on their way into the picture, and go in together (edits.ts). All of one press are one stroke, and are taken back together.
 *
 * Someone will click faster than ground can be made, or have a program do it. Where a bite is still on its way, a second one would lie in the same place and go no deeper: a hundred clicks a second dug less than
 * a button held down, and left ten times as many shapes. So such a click waits until the hand can see what it bites into, and only the last of them does. Clicks that no hand can make are a held button.
 */
import type { Vec3 } from '../camera.ts';
import type { Mark } from '../gpu/bite.ts';
import type { Aim, Spot } from '../gpu/look.ts';
import type { Edits } from './edits.ts';
import type { Pieces } from './pieces.ts';
import { sparing } from './ruins.ts';
import type { Work } from './works.ts';
import { LEAST_RADIUS, LONGEST, MOST_RADIUS, firstWord, holdOf, kindOf, type Edit } from './shapes.ts';

export type Doing = 'dig' | 'build';
/** What is heaped up: what the place is made of, or bare earth. The numbers are those of cuts.wgsl. */
export const STUFFS = { land: 0, earth: 1 } as const;
export type Stuff = keyof typeof STUFFS;
/**
 * How it digs, as `Edit.hold`. By the ground: hard beds and knobs stand out of the hole, and a boulder stays where most of it does. Soft ground alone: it leaves hard rock and every boulder, so whoever goes on frees them.
 * Or everything alike, which leaves a ball.
 */
export const TAKES = { ground: 0.35, soft: 0.75, all: 0 } as const;
export type Takes = keyof typeof TAKES;

export const LEAST_SHARE = 0.02, MOST_SHARE = 0.6;
const CLOSE = 1.4;                  // metres: so much air stays round the eye when something is heaped up before it
const STEP_ON = 0.35;               // of its radius: how far the hand must move before it bites again,
const TOGETHER = 1.6;               // and how far it may have, at most, for what lies between to be taken along
const OVER = 0.3;                   // of its radius: so far before the ground the middle of a bite lies
const LAID = 24;                    // bites that wait, at most
const HAND = 80;                    // milliseconds: presses that follow sooner are no hand's, and count as a button that was never let go of. As strokes, a second of them would push all that can be taken back out of the list
const STILL = 0.004;       // of the way: so much the card may say more or less from frame to frame, and the mark stays as it is
const EASES = 0.3, LEAPS = 0.15;    // how fast its mark follows the ground nearer or further, a frame, and from which part of the way on it jumps
const TURNED = 1e-3;                // radians in a frame: from here on the hand moves, and the mark is where the ground is, without easing
const SAME = 0.004;                 // of the picture: an answer about a place no further off than this is about the place where somebody pressed,
const LATE = 8;                     // and after so many answers any will do
const dice = (): number => Math.floor(Math.random() * 65536);
const roughOf = (radius: number): number => (radius > 1e5 ? 0.06 : 0.2);

const add = (a: Vec3, b: Vec3, by: number): Vec3 => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const between = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export class Spade {
    /** Does it do anything when the hand is pressed? */
    inHand = false;
    /** Its radius, as a part of the way to where it points. */
    share = 0.16;
    stuff: Stuff = 'land';
    takes: Takes = 'ground';
    /** Where it points, or null: into the sky, or nowhere yet. */
    aim: Aim | null = null;

    /** Which lumps the next bite has, so that they can be shown before it is taken. */
    private seed = dice();
    private shownAway = 0;
    private shownWay: Vec3 = [0, 0, 0];
    private readonly pieces: Pieces;
    /** A piece is to be broken out: so many answers more are waited for. */
    private loosens = 0;
    private doing: Doing | null = null;
    /** Of this stroke: its size, its last bite and which state of the world that one was aimed at. */
    private radius = 0;
    private last: { readonly on: Edits; readonly at: Vec3; readonly version: number } | null = null;
    /** Counts the presses: each is a stroke of its own, however quickly they come. */
    private presses = 0;
    private begun: { readonly on: Edits; readonly press: number; readonly stroke: number } | null = null;
    private waiting: { readonly on: Edits; readonly press: number; readonly edit: Edit }[] = [];
    /** A press that has not bitten yet, where in the picture it was, how many answers came since, and where it was aimed at. */
    private owed: { readonly doing: Doing; readonly on: Spot | null; heard: number; aimed: { readonly on: Edits; readonly at: Vec3 } | null } | null = null;
    /** Bites that nobody can have seen yet. `times`: so often was something handed in there since they came, themselves included. `shows`: the state of the world that has them. */
    private unseen: { readonly on: Edits; readonly at: Vec3; readonly radius: number; times: number; shows: number }[] = [];
    private pressedAt = -Infinity;
    private did: Doing | null = null;
    private readonly now: () => number;

    constructor(pieces: Pieces, now = (): number => performance.now()) {
        this.pieces = pieces;
        this.now = now;
        // What waits for a piece that is gone would wait for ever, and all behind it.
        pieces.onGone = (on) => { this.waiting = this.waiting.filter((bite) => bite.on !== on); this.unseen = this.unseen.filter((bite) => bite.on !== on); };
    }

    get pressed(): Doing | null { return this.doing; }
    /**
     * What a bite would take now, seen from there: src/gpu/bite.ts. The card says where the spade points some frames later, and a grain of sand further off or nearer each time. So the mark stays right where the
     * hand is, `ahead` of the eye, and only how far off it is comes from the card, eased. While the hand moves, the ground goes on as it lay at the last place that is known.
     */
    mark(eye: Vec3, ahead: Vec3): Mark | null {
        const { aim, doing } = this;
        if (!this.inHand || !aim) { this.shownAway = 0; return null; }
        const to = between(ahead, this.shownWay) > TURNED ? 1 : EASES, off_ = add(aim.at, eye, -1), straight = Math.max(1e-3, dot(ahead, off_)), faces = dot(aim.normal, ahead), along = dot(aim.normal, off_) / faces;
        this.shownWay = [...ahead];
        const now = Math.abs(faces) > 0.15 && Math.abs(along - straight) < 0.25 * straight ? along : straight, was = this.shownAway;
        const off = now - was;
        const away = this.shownAway = was > 0 && Math.abs(off) < LEAPS * was ? was + Math.sign(off) * Math.max(0, Math.abs(off) - STILL * was) * to : now;
        const wanted = doing && this.radius > 0 ? this.radius : this.sizeAt(away), radius = doing === 'build' ? this.heap(wanted, away) : wanted;
        if (radius < LEAST_RADIUS) return null;
        // A piece that lies about has turned, and its lumps with it: there the ball alone is shown.
        const at = add(eye, ahead, away - OVER * radius), on = add(eye, ahead, away), piece = aim.piece > 0;
        const { edits, deep } = this.pieces.worked(0), shape = { at, radius, rough: piece ? 0 : roughOf(radius), hold: piece || doing === 'build' ? 0 : holdOf(TAKES[this.takes], radius) };
        return { at, radius, seed: this.seed, doing, first: firstWord(radius, deep(on) - this.above(at, on)), kind: kindOf(sparing(edits.ruins, shape)) };
    }
    /** Bites that wait to be handed in, for whoever shows what is on its way. */
    get works(): { readonly on: Edits; readonly work: Work }[] {
        return this.waiting.map(({ on, edit: { at, to = [0, 0, 0], radius, ground, asked = 0 } }) => ({ on, work: { at, to, radius, end: radius, digs: !ground, since: asked, done: 0 } }));
    }
    /** Metres, where it points. */
    get size(): number { return this.doing ? this.radius : this.sizeAt(this.aim?.away ?? 0); }
    /** Nobody walls himself in. */
    private heap(radius: number, away: number): number { return Math.min(radius, (away - CLOSE) / 1.25); }
    private sizeAt(away: number): number { return Math.min(MOST_RADIUS, Math.max(LEAST_RADIUS, this.share * away)); }

    /** The next way to dig. */
    turn(): void {
        const all = Object.keys(TAKES) as Takes[];
        this.takes = all[(all.indexOf(this.takes) + 1) % all.length]!;
    }
    resize(by: number): void { this.share = Math.min(MOST_SHARE, Math.max(LEAST_SHARE, this.share * by)); }

    /** `on`: which place in the picture it is pressed at. What the card says of any other does not count, for the hand may still be moving. */
    press(doing: Doing, on: Spot | null = null): void {
        if (!this.inHand) return;
        this.doing = doing;
        const now = this.now(), goesOn = now - this.pressedAt < HAND;
        this.pressedAt = now;
        if (!goesOn) this.presses++;
        if (!goesOn || doing !== this.did) {
            this.did = doing;
            this.last = null;
            this.radius = 0;
            this.owed = { doing, on, heard: 0, aimed: null };
        }
        this.bite();
    }
    release(): void {
        this.doing = null;
        // Where the hand was is not known yet: a quick click bites as soon as it is.
        if (!this.owed?.aimed && !(this.owed?.on && this.owed.heard < LATE)) this.owed = null;
    }
    /** The world is to be another: what was still to come does not. */
    drop(): void {
        this.release();
        this.owed = null;
        this.loosens = 0;
        this.waiting = [];
    }
    /** Breaks out a piece as large as a bite would be, as soon as it is known where the hand points. One that lies about already gets a push. */
    loosen(): void { this.inHand = true; this.loosens = LATE; }

    /** What the card saw where the hand was, some frames ago. */
    hear(aim: Aim | null): void {
        this.aim = aim;
        if (this.owed && ++this.owed.heard >= LATE && !aim && !this.doing) this.owed = null;
        if (this.loosens > 0 && !aim) this.loosens--;
        else if (this.loosens > 0 && aim) {
            this.loosens = 0;
            const radius = this.sizeAt(aim.away), at = add(aim.at, aim.ahead, 0.35 * radius);
            if (aim.piece > 0) this.pieces.push(aim.piece, aim.ahead);
            else this.pieces.free({ at, radius, rough: radius > 1e5 ? 0.08 : 0.3, seed: dice(), deep: this.pieces.worked(0).deep(aim.at) - this.above(at, aim.at) });
        }
        this.bite();
    }

    private bite(): void {
        const { aim, owed } = this, doing = this.doing ?? owed?.doing;
        if (!doing || !aim || this.waiting.length >= LAID) return;
        if (owed?.on && !owed.aimed && owed.heard < LATE && Math.hypot(owed.on[0] - aim.on[0], owed.on[1] - aim.on[1]) > SAME) return;
        if (this.radius === 0) this.radius = this.sizeAt(aim.away);
        let { radius } = this;
        if (doing === 'build') radius = this.heap(radius, aim.away);
        if (radius < LEAST_RADIUS) return;
        // A rock that lies about is dug in as it was in the ground. What is heaped up on one is ground, and stays where it is when the rock moves.
        const on = this.pieces.worked(doing === 'dig' ? aim.piece : 0), here = on.into(aim.at);
        const at = add(here, on.way(aim.ahead), -OVER * radius), last = this.last?.on === on.edits ? this.last : null;
        if (owed) {
            owed.aimed ??= { on: on.edits, at };
            // Let go of by now, and the hand has moved on: it was meant for the place where it was.
            if (!this.doing && (owed.aimed.on !== on.edits || between(owed.aimed.at, at) > STEP_ON * radius)) { this.owed = null; return; }
            if (this.unseen.some((bite) => bite.on === on.edits && aim.version < bite.shows && between(bite.at, at) < STEP_ON * Math.max(radius, bite.radius))) return;
            this.owed = null;
        // Held still it waits until the last bite is out, and what is behind it can be seen.
        } else if (last && between(last.at, at) < STEP_ON * radius && (last.version === aim.version || on.edits.busy)) return;
        const way = last ? between(last.at, at) : 0;
        const along = last !== null && way > STEP_ON * radius && way < Math.min(LONGEST * radius, TOGETHER * radius * 3);
        this.waiting.push({ on: on.edits, press: this.presses, edit: {
            at: along ? last.at : at, ...(along ? { to: add(at, last.at, -1) } : {}), radius, ground: doing === 'build',
            rough: roughOf(radius), seed: this.seed, stuff: STUFFS[this.stuff], hold: TAKES[this.takes],
            deep: on.deep(here) - this.above(along ? last.at : at, here), asked: performance.now(),
        } });
        this.last = { on: on.edits, at, version: aim.version };
        this.unseen.push({ on: on.edits, at, radius, times: 0, shows: Infinity });
        this.seed = dice();
    }
    /** How much further up one place lies than another. */
    private above(a: Vec3, b: Vec3): number { return Math.hypot(...a) - Math.hypot(...b); }

    /** Once a frame. */
    step(): void {
        // Where it pointed when it was put away says nothing of where it points when it is taken up again.
        if (!this.inHand) { this.aim = null; this.loosens = 0; }
        const { aim } = this;
        // Nothing is handed in before the last of it has begun, and that not before the one ahead of it is in the picture. So what came two times earlier is there; and all is once nothing is on its way.
        for (const bite of this.unseen) if (bite.shows === Infinity && (bite.times > 2 || (bite.times > 0 && !bite.on.busy))) bite.shows = this.pieces.state;
        if (aim) this.unseen = this.unseen.filter((bite) => bite.shows > aim.version);
        const on = this.waiting[0]?.on;
        if (!on || on.queued > 0) return;
        for (const bite of this.unseen) if (bite.on === on) bite.times++;
        const now = this.waiting.filter((bite) => bite.on === on);
        for (const press of new Set(now.map((bite) => bite.press))) {
            const stroke = this.begun?.on === on && this.begun.press === press ? this.begun.stroke : 0;
            this.begun = { on, press, stroke: on.add(now.filter((bite) => bite.press === press).map((bite) => bite.edit), stroke) || stroke };
        }
        this.waiting = this.waiting.filter((bite) => bite.on !== on);
    }
}
