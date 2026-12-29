/**
 * WHY: a foot stops on the first surface it crosses. The eye can take a little longer over a step,
 * but that must never move the foot, grant another jump or keep somebody on the side of a cliff.
 * Heights are distances from the centre of the planet, speeds are positive upwards.
 */
import { RADIUS } from './ground.ts';

export const EYE = 1.7, KNEELING = 0.35, STEP_UP = 0.45;
/** Blend from following individual steps to following the grade at 3–10 m/s. */
export const running = (speed: number): number => Math.max(0, Math.min(1, (speed - 3) / 7));
const GRAVITY = 9.80665, TERMINAL = 55;
// Keep the familiar 1.15 m jump and shorter tap under Earth gravity.
const TAKE_OFF = 4.755;
const GRACE = 0.1;  // seconds after stepping off, spent at take-off
const FOLLOW = 24;  // damping rate over small changes of level

/** Still air relative to sea level. Standard lapse rate up to the
 * tropopause, then an isothermal layer and a thin upper atmosphere. */
function density(h: number): number {
    if (h < 11000) return (1 - 0.0065 * h / 288.15) ** 4.25588;
    if (h < 20000) return 0.29708 * Math.exp((11000 - h) / 6342);
    return 0.07187 * Math.exp((20000 - h) / 6700);
}

/** Quadratic drag opposes the whole velocity. Split gravity into two
 * half kicks around an exact drag step. For dv/dt = -k |v| v, the mean
 * velocity during the step differs from the velocity left at its end. */
export function fall(height: number, rise: number, level: number, dt: number) {
    const half = 0.5 * dt * GRAVITY / (1 + height / RADIUS) ** 2;
    const up = rise - half;
    const drag = GRAVITY / (TERMINAL * TERMINAL) * density(height);
    const loss = dt * drag * Math.hypot(level, up);
    const mean = loss > 0 ? Math.log1p(loss) / loss : 1;
    const left = 1 / (1 + loss);
    return { lift: dt * up * mean, rise: up * left - half, mean, left };
}

export interface Support {
    floor: number;    // solid height under the foot
    rest: number;     // local grade for the eye
    climb: number;    // change along that grade this step
    clear?: number;   // lowest eye above the measured stones beside the boot
}

export class Foot {
    height = NaN;
    speed = 0;
    grounded = false;
    private grace = 0;
    private jumping = false;
    private takeoff = 0;
    private uphill = 0;
    private stance = EYE;
    private rising = 0;
    private level = 0;
    private rest = NaN;
    private grade = 0;
    private trend = 0;
    get slope(): number { return this.trend; }
    // Take off along the ground already traversed. A step or a wall has no
    // continuous grade and cannot turn horizontal speed into a launch.
    get incline(): number { return Math.max(0, Math.min(1, this.grade, this.trend)); }
    private drift = 0;
    private cushion = 0;

    /** On arrival behind the loading screen the ground sets the height. A pilot keeps the height already reached. */
    start(eye: number, floor: number, place: boolean, rise: number): void {
        this.height = place ? floor : eye - EYE;
        this.grounded = place || (this.height <= floor + 0.02 && rise <= 0);
        if (this.height < floor || this.grounded) this.height = floor;
        this.speed = this.grounded ? 0 : rise;
        this.takeoff = this.height;
        this.stance = place ? EYE : Math.max(KNEELING, Math.min(EYE, eye - this.height));
        this.level = this.height;
        this.grade = this.trend = this.uphill = 0;
        this.rest = NaN;
        this.drift = this.rising = this.grace = this.cushion = 0;
        this.jumping = false;
    }

    /** Returns whether this step spent the press. The caller divides a long picture so even its middle meets the ground. */
    step(dt: number, support: Support | null, ceiling: number, press: boolean, held: boolean, kneel: boolean, lastFloor: number, headroom: number, tread: number, distance: number): boolean {
        const speed = dt > 0 ? distance / dt : 0;
        const jump = press && (this.grounded || this.grace > 0);
        if (jump) {
            this.takeoff = this.height;
            this.uphill = speed * this.incline;
            this.speed = TAKE_OFF + this.uphill;
            this.jumping = true;
            this.grounded = false;
            this.grace = 0;
        }
        const floor = support?.floor ?? -Infinity;
        const gap = this.height - floor;
        // A descent along a continuous slope is still a walk. No speed can turn a drop into a step.
        if (this.grounded && support && gap > Math.min(0.22, 0.11 + Math.max(0, -support.climb))) {
            this.grounded = false;
            this.grace = GRACE;
        }
        this.grace = Math.max(0, this.grace - dt);
        const target = kneel ? KNEELING : EYE;
        const run = running(speed);
        if (distance > 1e-5 || !this.grounded || Math.abs(this.stance - target) > 0.001) this.rest = NaN;
        if (this.grounded) {
            if (support) {
                this.height = floor;
                // At walking speed follow the local grade directly. At a run the
                // boot can cross a different facet every frame. Follow the trend
                // of the grade instead, keeping immediate contact under the boot.
                const grade = distance > 1e-5 ? support.climb / distance : 0;
                const weight = 1 - run * Math.exp(-dt * 16);
                this.grade += (grade - this.grade) * weight;
                this.trend += (this.grade - this.trend) * weight;
                this.level += run ? this.trend * distance : support.climb;
                const over = Math.max(tread, (support.clear ?? -Infinity) + 0.06 - this.stance);
                // A change of eye height can change the detail of the next answer,
                // which used to put a stationary eye back at the other height.
                // Hold only the view's target. Contact and clearance remain live.
                const rest = Math.max(support.rest, Math.min(over, headroom - this.stance));
                if (!(Math.abs(this.rest - rest) < 0.08)) this.rest = rest;
                this.follow(this.rest, dt, FOLLOW - 12 * run);
            }
        } else {
            // Releasing Up cuts only the ascent. Once cut it cannot be lengthened by a second press.
            if (this.jumping && !held) {
                this.speed = Math.min(this.speed, 2.85 + this.uphill);
                this.jumping = false;
            }
            const before = this.height;
            const air = fall(this.height - RADIUS, this.speed, speed, dt);
            this.height += air.lift;
            this.speed = air.rise;
            // A missing answer is neither a drop nor a landing. Do not fall through the last
            // surface we knew while waiting for the new one, or grant a jump on it.
            if (!support && Number.isFinite(lastFloor)) this.height = Math.max(this.height, Math.min(before, lastFloor));
            if (this.speed > 0 && this.height + this.stance >= ceiling) {
                this.height = Math.max(before, ceiling - this.stance);
                this.speed = 0;
            }
            // Carry the eye with the body in the air. Round off the last few centimetres of a landing from above.
            // Crossing a shallow hollow at speed may put the foot in the air
            // for a few frames. Keep the view going along the grade in that
            // interval. The foot still falls, and a real drop carries both.
            const hollow = this.grace > 0 && Math.abs(gap) < STEP_UP ? run : 0;
            this.level += (this.height - before) * (1 - hollow) + distance * this.trend * hollow;
            this.follow(this.height, dt, FOLLOW * (1 - hollow));
            const range = Math.min(0.64, -this.speed * 0.06);
            this.cushion = range > 0 ? Math.max(0, range - Math.max(0, this.height - floor)) ** 2 / (4 * range) : 0;
            // A ramp can catch a rising boot. Land when closing on the slope,
            // even if the jump has not yet reached its absolute high point.
            if (this.height <= floor && this.speed * dt <= Math.max(0, support?.climb ?? 0)) {
                // Land from above with a cushion. If a late answer found a step
                // above the boot, ease up from here as for a grounded step.
                const room = Math.max(0, this.stance - KNEELING);
                this.level = Math.max(floor - room, this.level + Math.min(before, floor) - this.height) + this.cushion;
                this.drift = -FOLLOW * this.cushion;
                this.height = floor;
                this.speed = this.cushion = this.grace = 0;
                this.grounded = true;
                this.jumping = false;
            }
        }
        // Ease from the stance actually reached. Do not build up a hidden rise behind
        // a low ceiling and spend it all in the first picture with room again.
        const off = this.stance - target, change = (this.rising + FOLLOW * off) * dt, left = Math.exp(-FOLLOW * dt);
        this.rising = (this.rising - FOLLOW * change) * left;
        const next = target + (off + change) * left;
        this.stance = Math.max(0.25, Math.min(next, ceiling - this.height, Math.max(this.stance, headroom - this.level)));
        if (this.stance < next) this.rising = 0;
        this.level = Math.max(this.height - 0.32, Math.min(this.height + STEP_UP + run * 0.2, this.level));
        return jump;
    }

    /** A contact can lift the eye before the boot arrives. Ease down from the
     * height actually reached if the next answer no longer sees that stone. */
    clear(bottom: number): void {
        const by = bottom - (this.level + this.stance + this.cushion);
        if (by <= 0) return;
        this.level += by;
        this.drift = Math.max(0, this.drift);
    }

    /** Neither a stand nor a jump may continue behind a blocked eye. */
    constrain(eye: number, coasting = false): void {
        if (coasting && !this.grounded && this.speed < 0 && this.eye < eye) {
            const stopped = eye - this.eye;
            this.height += stopped;
            this.level += stopped;
            this.speed = 0;
        }
        // A blocked ascent has hit its ceiling. Undo only the untravelled
        // rise, then let gravity take over from the point of contact.
        if (!this.grounded && this.speed > 0 && this.eye > eye) {
            const rise = Math.min(this.eye - eye, Math.max(0, this.height - this.takeoff));
            this.height -= rise;
            this.level -= rise;
            this.speed = 0;
        }
        this.stance = Math.max(0.25, Math.min(EYE, eye - this.level - this.cushion));
        this.rising = 0;
    }

    /** Exact critically damped response to the difference left after following the grade. */
    private follow(target: number, dt: number, rate = FOLLOW): void {
        const off = this.level - target, change = (this.drift + rate * off) * dt, left = Math.exp(-rate * dt);
        this.drift = (this.drift - rate * change) * left;
        this.level = target + (off + change) * left;
    }

    get eye(): number { return Math.max(this.level + this.stance + this.cushion, this.height + 0.25); }
}
