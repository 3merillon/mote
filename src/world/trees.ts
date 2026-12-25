/** WHY: grow each crown once. The three distances share the same forks, branch
 * tips and gaps in the crown. Only the size of a spray of leaves changes. */
import type { Vec3 } from '../camera.ts';

function dice(seed: number) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

const turn = 2.39996323;
const move = (p: Vec3, angle: number, reach: number, lift: number): Vec3 => [
    p[0] + Math.cos(angle) * reach,
    p[1] + lift,
    p[2] + Math.sin(angle) * reach,
];
const along = (a: Vec3, b: Vec3, t: number): Vec3 => a.map((x, i) => x + (b[i]! - x) * t) as Vec3;

function grow(kind: number, seed: number) {
    const random = dice(seed);
    const pine = kind === 1,
        thorn = kind === 2;
    const levels: number[][][] = [[], [], []];
    // Zero is rigid wood. Each bough and all its sprays share a spring.
    const joints: number[][] = [];
    let jointId = 0;
    function hinge(base: Vec3, tip: Vec3, radius: number) {
        jointId = joints.push([...base, radius, ...tip, 1]);
    }
    // Store one grain direction for every bend of a limb. Two coordinates
    // suffice, with (0,0) pointing up along the trunk.
    function grain(a: Vec3, b: Vec3) {
        const x = b[0] - a[0],
            y = b[1] - a[1],
            z = b[2] - a[2];
        const k = 1 / Math.max(1e-6, Math.hypot(x, y, z) + y);
        return [x * k, z * k];
    }
    function limb(a: Vec3, b: Vec3, r: number, end: number, last = 2, axis = jointId ? grain(a, b) : [0, 0]) {
        const shade = 0.93 + 0.14 * random();
        for (let k = 0; k <= last; k++) levels[k]!.push([...a, r, ...b, end, shade, ...axis, jointId]);
    }

    // Bend the strongest limbs as they reach out for light. A low branch
    // dips under its own weight before the tips turn upwards again.
    function bough(a: Vec3, b: Vec3, r: number, end: number, last = 2) {
        let start = a;
        const axis = grain(a, b);
        const extent = Math.hypot(a[0] - b[0], a[2] - b[2]);
        const angle = Math.atan2(b[2] - a[2], b[0] - a[0]);
        const curl = (random() - 0.5) * 0.39;
        const sag = 0.12 * random() + 0.01;
        const count = r > 0.08 ? 4 : 2;
        for (let i = 1; i <= count; i++) {
            const t = i / count;
            const wave = extent * Math.sin(t * Math.PI);
            const joint = move(along(a, b, t), angle + Math.PI / 2, wave * curl, -wave * sag);
            limb(start, joint, r + ((end - r) * (i - 1)) / count, r + (end - r) * t, Math.min(1, last), axis);
            start = joint;
        }
        if (last === 2) levels[2]!.push([...a, r, ...b, end, 1, ...axis, jointId]);
    }

    // A spray is an oriented splat. Its first point stays on the branch in the wind.
    function spray(lod: number, a: Vec3, b: Vec3, width: number, light: number) {
        levels[lod]!.push([...a, width, ...b, -1, light, random(), random(), jointId]);
        random(); // Keep the following forks on the same seed sequence.
    }

    // The far crown keeps one splat per bough. On approach it resolves into
    // lateral twigs, and then into individual sprays along those twigs.
    function foliage(a: Vec3, b: Vec3, angle: number, size: number) {
        const light = 0.75 + 0.41 * random();
        const end = move(b, angle, size * 0.42, pine ? 0.08 : size * 0.35);
        spray(2, a, end, size * (pine ? 0.86 : 0.93), light);
        const branches = pine ? 5 : 7;
        for (let j = 0; j < branches; j++) {
            const t = (j + 0.6) / branches;
            const root = along(a, b, t);
            const theta = angle + (j % 2 ? -1 : 1) * (0.36 + random() * 1.26);
            const span = size * (pine ? 0.72 - 0.38 * t : 0.53 + 0.3 * random());
            const tip = move(root, theta, span, span * (pine ? -0.34 + 0.56 * t : thorn ? 0.12 + random() * 0.48 : 0.27 + random() * 0.91));
            const lit = light * (0.77 + random() * 0.44);
            limb(root, tip, 0.021, 0.007, 0);
            spray(1, root, move(tip, theta, 0.28 * size, 0.13 * size), size * (pine ? 0.43 : 0.46), lit);
            for (let k = 0; k < 5; k++) {
                const s = (k + 0.48) / 5;
                const joint = along(root, tip, s);
                const direction = theta + (k === 4 ? 0 : (k % 2 ? 1 : -1) * (0.45 + random() * 1.28));
                const reach = (0.31 + 0.34 * random()) * size;
                const y = reach * (pine ? random() * 0.68 - 0.4 : random() * 1.37 - 0.47);
                spray(0, joint, move(joint, direction, reach, y), reach * (pine ? 0.46 : 0.42), lit * (0.78 + 0.35 * random()));
            }
        }
    }

    const foot: Vec3 = [0, -0.72, 0];
    const radius = pine ? 0.32 : 0.43;
    for (let i = 0; i < 7; i++) {
        const a = turn * i;
        const knee = move([0, 0, 0], a, radius * 1.4, 0.12);
        limb([0, 0.78, 0], knee, 0.19, 0.15, 0);
        limb(knee, move(knee, a, 0.56 + random() * 0.46, -0.46), 0.15, 0.042, 0);
    }
    let stem = foot;
    const lean = random() * 6.28;
    if (pine) {
        for (let i = 0; i < 17; i++) {
            const t = i / 17;
            const next = move(stem, lean, 0.015 + 0.025 * random(), 0.92);
            jointId = 0;
            limb(stem, next, radius * (1 - t), radius * (1 - (i + 1) / 17) + 0.016);
            if (i >= 2) {
                for (let j = 0; j < 5; j++) {
                    const a = i * turn + j * 1.256 + 0.63 * random();
                    const r = (0.24 + 3.6 * (1 - t)) * (0.69 + 0.45 * random());
                    const base = along(stem, next, random());
                    const elbow = move(base, a, 0.57 * r, r * (0.34 * t - 0.3));
                    const tip = move(elbow, a + 0.24 * random(), 0.43 * r, 0.28 * t);
                    hinge(base, tip, 0.018 * r);
                    limb(base, elbow, 0.018 * r, 0.011 * r, 1);
                    limb(elbow, tip, 0.011 * r, 0.004, 1);
                    foliage(along(base, elbow, 0.34), tip, a, 0.46 + 0.25 * r);
                }
            }
            stem = next;
        }
        jointId = 0;
        foliage(move(stem, 0, 0, -0.95), move(stem, 0, 0, 0.29), lean, 0.62);
    } else {
        const forks: Vec3[] = [];
        const spread = thorn ? 1.13 : 0.85 + random() * 0.53;
        const reachUp = thorn ? 0.92 : 0.76 + random() * 0.36;
        for (let i = 0; i < 9; i++) {
            const theta = lean + 1.48 * Math.sin(i * 1.36) + 0.54 * random();
            const next = move(stem, theta, i < 2 ? 0.05 : 0.18 + 0.26 * random(), 0.69 * reachUp);
            limb(stem, next, radius * (1.21 - i * 0.11), radius * (1.1 - i * 0.11));
            forks.push(next);
            stem = next;
        }
        for (let i = 0; i < 9; i++) {
            const a = turn * i + random() * 0.83;
            const start = forks[3 + Math.floor((5 * i) / 8)]!;
            const reach = spread * (4.54 - i * 0.36) * (0.64 + 0.63 * random());
            const rise = thorn ? 5.3 - start[1] + random() * 0.93 : (0.9 + 1.6 * random()) * reachUp;
            const elbow = move(start, a, reach * 0.49, rise * (thorn ? 0.63 : 0.43));
            const fork = move(elbow, a + random() - 0.5, reach * 0.35, rise * (thorn ? 0.37 : 0.57));
            const r = 0.194 - 0.013 * i;
            hinge(start, move(fork, a, 1.4, 1.3), r);
            bough(start, elbow, r, r * 0.68);
            bough(elbow, fork, r * 0.68, r * 0.43);
            for (let j = 0; j < 3; j++) {
                const heading = a + (j - 1) * 1.24 + random() * 0.73;
                const base = j === 0 ? elbow : fork;
                const joint = move(base, heading, 0.69 + random() * 0.86, thorn ? 0.72 : 0.41 + random() * 1.28);
                bough(base, joint, r * 0.45, 0.033, 1);
                for (const side of [-1, 1]) {
                    const direction = heading + side * (0.25 + random() * 0.8);
                    const tip = move(joint, direction, 0.88 + random() * 0.85, thorn ? 0.16 + random() * 0.65 : 0.34 + random() * 1.22);
                    limb(joint, tip, 0.038, 0.009, 1);
                    foliage(joint, tip, direction, thorn ? 1.08 : 1.06 + random() * 0.46);
                }
            }
        }
        // Leaves breaking away from the crown travel on the same wind.
        if (!thorn)
            for (let i = 0; i < 24; i++) {
                const start = move([0, 5.4 + random() * 2.6, 0], random() * 6.28, random() * 3.8, 0);
                levels[0]!.push([...start, 0.044, ...start, -2, 1, random(), random(), random()]);
            }
    }
    // The collision pass needs only the centre stem, in bottom-up order.
    const stemParts = levels[2]!.filter((part) => part[7] > 0 && part[11] === 0);
    return { levels, joints, stemParts };
}

export function treeModels() {
    const parts: number[][] = [],
        offsets: number[] = [],
        splitOffsets: number[] = [],
        counts = [0, 0, 0],
        woodCounts = [0, 0, 0],
        leafCounts = [0, 0, 0];
    const probes: number[][] = [];
    for (let i = 0; i < 12; i++) {
        const { levels, joints, stemParts } = grow(Math.floor(i / 4), 1813 + i * 19173);
        const first = probes.length;
        probes.push(...stemParts.map((part) => part.slice(0, 8)), ...joints);
        // The middle drawing keeps the curved limbs but omits fine twigs.
        // Use those same tapers for contact. Each lever points to its run,
        // with one sentinel after the last lever to close the final run.
        const end = [...Array(8).fill(0)];
        probes.push(end);
        const limbs = levels[1]!.filter((part) => part[7]! > 0);
        joints.forEach((joint, j) => {
            joint[7] = probes.length;
            for (const limb of limbs) if (limb[11] === j + 1) probes.push(limb.slice(0, 8));
        });
        end[7] = probes.length;
        levels.forEach((level, k) => {
            const wood = level.filter((part) => part[7]! >= 0);
            const leaves = level.filter((part) => part[7]! < 0);
            const ordered = [...wood, ...leaves];
            const start = parts.length;
            offsets.push(start, ordered.length, first, stemParts.length);
            splitOffsets.push(start, wood.length, start + wood.length, leaves.length);
            parts.push(...ordered);
            counts[k] = Math.max(counts[k]!, ordered.length);
            woodCounts[k] = Math.max(woodCounts[k]!, wood.length);
            leafCounts[k] = Math.max(leafCounts[k]!, leaves.length);
        });
    }
    return {
        probes: new Float32Array(probes.flat()),
        parts: new Float32Array(parts.flat()),
        offsets: new Uint32Array([...offsets, ...splitOffsets]),
        counts,
        woodCounts,
        leafCounts,
    };
}

// Draw the branching vein, individual leaf outlines and highlights into a
// small atlas once. The branch shader supplies sunlight, occlusion and motion.
export function sprays() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    const random = dice(619);
    const maple: [number, number][] = [
        [-1.15, 0.33],
        [-0.7, 0.34],
        [-1.22, 0.74],
        [-0.39, 0.55],
        [0, 1],
        [0.39, 0.55],
        [1.22, 0.74],
        [0.7, 0.34],
        [1.15, 0.33],
        [0, 0],
    ];
    const layers: ImageData[] = [];
    for (let kind = 0; kind < 3; kind++)
        for (let level = 0; level < 3; level++) {
            c.clearRect(0, 0, 256, 256);
            function shoot(x: number, y: number, angle: number, length: number, depth: number) {
                c.save();
                c.translate(x, y);
                c.rotate(angle);
                c.strokeStyle = 'rgb(83,58,39)';
                c.lineWidth = length * 0.013 + 0.5;
                c.beginPath();
                c.moveTo(0, 0);
                c.lineTo(0, -length);
                c.stroke();
                const pine = kind === 1;
                const n = depth > 0 ? (level === 0 ? 6 : 8) : pine ? 21 : 5;
                for (let j = 0; j < n; j++)
                    for (const side of [-1, 1]) {
                        const t = (j + random() * 0.6) / n;
                        const a = side * (0.36 + 0.75 * random()) * (1.15 - 0.42 * t);
                        const span = length * (0.58 - 0.31 * t) * (0.58 + random() * 0.49);
                        if (depth > 0) {
                            shoot(0, -t * length, a, span, depth - 1);
                            continue;
                        }
                        c.save();
                        c.translate(0, -t * length);
                        c.rotate(a);
                        const l = span * (pine ? 0.73 : 0.95);
                        const w = l * (pine ? 0.045 : 0.14 + random() * 0.14);
                        const tint = 82 + random() * 162;
                        c.fillStyle = 'rgb(' + tint + ',168,92)';
                        c.beginPath();
                        c.moveTo(0, 0);
                        if (kind === 0) {
                            // Five points and a fine stem give the exposed outer leaves
                            // a recognisable silhouette against the sky.
                            for (const [x, y] of maple) c.lineTo(x * w, -y * l);
                        } else {
                            c.bezierCurveTo(-w, -0.2 * l, -w, -0.76 * l, 0, -l);
                            c.bezierCurveTo(w, -0.78 * l, w, -0.33 * l, 0, 0);
                        }
                        c.fill();
                        if (!pine && level === 0) {
                            c.fillStyle = 'rgba(255,240,146,0.32)';
                            c.beginPath();
                            c.moveTo(0, 0);
                            c.lineTo(0, -l);
                            c.bezierCurveTo(w, -0.78 * l, w, -0.33 * l, 0, 0);
                            c.fill();
                        }
                        c.restore();
                    }
                c.restore();
            }
            shoot(128, 255, 0, 211, Math.min(2, level + 1));
            layers.push(c.getImageData(0, 0, 256, 256));
        }
    return layers;
}
