/** WHY: sweep the body against the actual segments returned by the forward
 * probes. A trunk may hide a floor, so keep these answers apart from rock. */
import type { Camera, Vec3 } from '../camera.ts';
import type { Feet } from '../gpu/frame.ts';

type Segment = { a: Vec3; axis: Vec3; length: number; radius: number; taper: number };
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const clearance = 0.26;

export class Trunks {
    private segments: Segment[] = [];

    hear(from: Feet, hits: Float32Array) {
        this.segments.length = 0;
        const way = from.way;
        if (!way) return;
        const origin = way.up.map((n) => n * way.r) as Vec3;
        for (let i = 0; i < hits.length; i += 8) {
            if (!(hits[i + 3]! > 0)) continue;
            const a = origin.map((v, k) => v + hits[i + k]!) as Vec3;
            if (this.segments.some((s) => s.a[0] === a[0] && s.a[1] === a[1] && s.a[2] === a[2])) continue;
            const d = a.map((_, k) => hits[i + 4 + k]! - hits[i + k]!) as Vec3;
            const length = Math.hypot(...d);
            if (length < 1e-5) continue;
            this.segments.push({
                a,
                axis: d.map((v) => v / length) as Vec3,
                length,
                radius: hits[i + 3]!,
                taper: (hits[i + 7]! - hits[i + 3]!) / length,
            });
        }
    }

    // The closest sphere of a taper is slightly towards the thick end.
    // Advance by the gap along the closing direction. A grazing hit keeps
    // the tangential part of the velocity, even on a long frame.
    halt(camera: Camera, seconds: number, body: number) {
        if (!this.segments.length || seconds <= 0) return;
        const { eye, motion, up } = camera;
        const samples = Math.ceil(body / 0.32);
        for (let round = 0; round < 3; round++) {
            let changed = false;
            for (const s of this.segments) {
                const rel = add(eye, s.a, -1);
                if (Math.hypot(...rel) > body + s.length + s.radius + clearance + seconds * Math.hypot(...motion)) continue;
                for (let j = 0; j <= samples; j++) {
                    const start = add(rel, up, (-body * j) / Math.max(samples, 1));
                    let t = 0;
                    for (let step = 0; step < 12 && t <= seconds; step++) {
                        const p = add(start, motion, t);
                        const h = dot(p, s.axis);
                        const radial = Math.sqrt(Math.max(0, dot(p, p) - h * h));
                        const u = Math.min(
                            s.length,
                            Math.max(0, h + (radial * s.taper) / Math.sqrt(Math.max(0.01, 1 - s.taper * s.taper))),
                        );
                        const out = add(p, s.axis, -u);
                        const length = Math.hypot(...out);
                        const gap = length - s.radius - s.taper * u - clearance;
                        const closing = -dot(out, motion) / Math.max(length, 1e-7);
                        if (gap > 0.0001 && closing > 0.0001) {
                            t += gap / closing;
                            continue;
                        }
                        if (gap > 0.0001 || (closing <= 0 && gap >= -0.0001)) break;
                        // A walker steps around a leaning tree. Never use a
                        // sloping part of the stem to climb above the soil.
                        const n = camera.walking ? add(out, up, -dot(out, up)) : out;
                        const size = Math.hypot(...n);
                        if (size < 1e-6) break;
                        const speed = dot(motion, n) / size;
                        const push = Math.max(0, Math.min(2, -gap / seconds) - speed * (1 - t / seconds));
                        if (push > 1e-6) {
                            for (let k = 0; k < 3; k++) motion[k]! += (n[k]! * push) / size;
                            changed = true;
                        }
                        break;
                    }
                }
            }
            if (!changed) break;
        }
    }
}
