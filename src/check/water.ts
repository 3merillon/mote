/** WHY: on the actual coast, compare the composite with the opaque picture while the splats and
 * shadows stand still. On the CPU ask how close the finite eye-to-bed segment gets to the world's
 * middle. This needs neither the shader's quadratic root nor a height from a terrain formula. */
import { Camera } from '../camera.ts';
import type { Gpu } from '../gpu/device.ts';
import { Renderer } from '../gpu/frame.ts';
import { structLayout } from '../gpu/layout.ts';
import { COMMON, computeProgram } from '../gpu/programs.ts';
import { Water } from '../gpu/water.ts';
import { swimming } from '../world/current.ts';
import { sandMap } from '../gpu/sand.ts';
import { boundaryHolds } from './ocean-cut.ts';
import { oceanHolds, oceanParityHolds, surfaceParityHolds } from './ocean.ts';
import { BAY, shore } from '../world/coast.ts';
import { Day } from '../world/day.ts';
import { RADIUS, buildGround, roomOf, type Ground } from '../world/ground.ts';
import { PEAK, POWER, SHAPE, swell } from '../world/swell.ts';

// Walk the finite ray in double precision. A point 5 mm under the surface settles the
// question. Leave out ambiguous contacts within 5 mm of the waterline.
function minimumGap(eye: number[], ray: number[], start: number, t: number, seconds: number): number {
    let gap = Infinity;
    const steps = Math.max(1, Math.ceil((t - start) * Math.hypot(...ray) / 0.02));
    for (let j = 0; j <= steps && gap > -0.005; j++) {
        const z = start + (t - start) * j / steps;
        const p = eye.map((x, k) => x + z * ray[k]!);
        let rise = 0;
        for (const w of swell) {
            const angle = w.vector.reduce((sum, x, k) => sum + x * p[k]!, 0);
            rise += w.amplitude * Math.sin(angle - seconds * w.omega);
        }
        const top = rise + SHAPE * (rise * rise - POWER);
        gap = Math.min(gap, Math.hypot(...p) - RADIUS - top);
    }
    return gap;
}

export async function waterHolds(gpu: Gpu,
    settle: (gpu: Gpu, renderer: Renderer, ground: Ground, camera: Camera) => Promise<void>,
    read: (gpu: Gpu, texture: GPUTexture) => Promise<{ light: Float32Array }>): Promise<string> {
    sandMap(gpu, true);
    const renderer = new Renderer(gpu, navigator.gpu.getPreferredCanvasFormat());
    const width = 640, height = 360;
    renderer.resize(width, height);
    const camera = new Camera();
    camera.round = renderer.round = true;
    shore(camera);
    const shoreEye = [...camera.eye] as [number, number, number];
    const shoreRight = [...camera.view().right] as [number, number, number];
    const shoreHeading = [...camera.heading] as [number, number, number];
    const shorePitch = camera.pitch;
    const shoreFov = camera.fov;
    renderer.deep = 6;
    renderer.look.sun = new Day(BAY, 16.65).sun;
    const sea = renderer.water = await Water.load(gpu, true, true, true, true);
    sea.swell = 0;
    const ground = await buildGround(gpu, roomOf(0.65));
    try {
        await renderer.setScene(ground);
        await settle(gpu, renderer, ground, camera);
        const input = renderer.smoothed!, output = renderer.picture!;
        const dry = (await read(gpu, input)).light;
        const original = (await read(gpu, output)).light;
        sea.interaction = 0;
        const render = (seconds: number, level: number, show = true, lens = false) => {
            sea.seconds = seconds;
            sea.level = level;
            const encoder = gpu.device.createCommandEncoder();
            const run = (label: string, program: GPUComputePipeline, group: GPUBindGroup, x: number, y: number) => {
                const pass = encoder.beginComputePass({ label });
                pass.setPipeline(program);
                pass.setBindGroup(0, group);
                pass.dispatchWorkgroups(x, y);
                pass.end();
            };
            const group = sea.prepare(camera.eye, renderer.uniform, input, output, renderer.charts, renderer.air, ground.ground!, run, renderer.pieces, true, renderer.offsets!);
            if (show) {
                if (sea.growing) sea.surf.vegetation(encoder, {}, run);
                sea.render(encoder, label => ({ label }), group, width, height, false);
                if (sea.splashing || sea.submerged) sea.surf.draw(encoder, {}, sea.submerged);
                if (lens && sea.refracting) sea.throughLens(run);
            }
            gpu.device.queue.submit([encoder.finish()]);
        };
        const draw = async (seconds: number, level: number) => {
            render(seconds, level);
            return (await read(gpu, output)).light;
        };
        const later = await draw(1.4, 0);
        const high = await draw(0, 2);
        const back = await draw(0, 0);
        if (!back.every((v, k) => Number.isFinite(v) && v === original[k])) throw new Error('the coast changed on return');
        // The short waves used to run in regular rows here. With no swell, gusts
        // must change their reflections without moving the bed or the sea.
        sea.wind = 0;
        const regular = await draw(0, 0);
        sea.wind = 1;
        // Disable wet rock darkening while colour changes tell us which rays hit water.
        sea.swell = 1;
        sea.damp = 0;
        const first = await draw(0, 0);
        const next = await draw(1.4, 0);
        const again = await draw(0, 0);
        if (!again.every((v, k) => Number.isFinite(v) && v === first[k])) throw new Error('swell changed on return');
        sea.foam = 0;
        const clear = await draw(0, 0);
        sea.foam = sea.damp = 1;
        const damp = await draw(0, 0);
        let covered = 0, exposed = 0, foam = 0, drying = 0, wrong = 0, tested = 0;
        const { eye, right, up, ahead, fov } = camera.view();
        const radius = Math.hypot(...eye);
        const focal = 0.5 * height / Math.tan(0.5 * fov);
        const differs = (a: Float32Array, b: Float32Array, i: number) =>
            a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2];
        let wet = 0, land = 0, moved = 0, leaked = 0, flooded = 0, missed = 0, marked = 0;
        let close = 0, gusts = 0;
        for (let i = 0; i < dry.length; i += 4) {
            const u = ((i / 4) % width + 0.5 - width / 2) / focal;
            const v = (height / 2 - Math.floor(i / 4 / width) - 0.5) / focal;
            const ray = ahead.map((a, k) => a + u * right[k]! + v * up[k]!);
            const towards = -ray.reduce((s, a, k) => s + a * eye[k]!, 0);
            const nearest = towards / (1 + u * u + v * v);
            const t = Math.max(0, Math.min(nearest, renderer.deep / dry[i + 3]!));
            const low = Math.hypot(...eye.map((p, k) => p + t * ray[k]!)) - RADIUS;
            const a = differs(first, dry, i), b = differs(next, dry, i);
            if (a && !b) exposed++;
            if (!a && b) covered++;
            if (differs(first, clear, i)) foam++;
            if (!a && differs(first, damp, i)) drying++;
            if (low > PEAK + 0.005 && (a || b || differs(damp, dry, i))) leaked++;
            // Check short rays at the waterline, inside the full displacement range.
            // Sample the actual spherical height every 2 cm, without the GPU root finder.
            const down = towards / radius;
            if (Math.abs(low) < PEAK && down > 0.18 && i % 12 === 0) {
                for (const seconds of [0, 1.4]) {
                    const gap = minimumGap(eye, ray, (radius - RADIUS - PEAK) / down, t, seconds);
                    if (Math.abs(gap) < 0.005) continue;
                    tested++;
                    if ((gap < 0) !== (seconds === 0 ? a : b)) wrong++;
                }
            }
            if (low > 0.002) {
                land++;
                if (differs(original, dry, i) || differs(later, dry, i) || dry[i + 3] !== original[i + 3]) leaked++;
                if (low < 1.99 && differs(high, dry, i)) flooded++;
            } else if (low < -0.002) {
                wet++;
                if (down > 0.54) {
                    close++;
                    if (differs(regular, original, i)) gusts++;
                    if (Math.abs(regular[i + 3]!) !== Math.abs(original[i + 3]!)) throw new Error('wind moved the surface');
                }
                if (!differs(original, dry, i)) missed++;
                if (differs(original, later, i)) moved++;
                if (original[i + 3]! < 0) marked++;
            }
        }
        const words = `${land} dry, ${wet} wet, ${leaked} leaks, ${missed} unchanged, ${moved} moving, ${marked} reactive, ${flooded} newly wet at +2 m`;
        if (leaked || wet < 10000 || land < 10000 || missed > 0.002 * wet || moved < wet / 3 || marked < 100 || flooded < 1000) throw new Error(words);
        const waves = `${covered} covered, ${exposed} exposed, ${foam} foam, ${drying} drying, ${wrong} wrong of ${tested} shore rays, gusts on ${gusts} of ${close} close pixels`;
        if (close < 1000 || gusts < close / 2) throw new Error(waves);
        if (wrong || tested < 500 || covered < 50 || exposed < 50 || foam < 100 || drying < 50) throw new Error(waves);
        // Hold the terrain still. Evolve two seconds of surf, then compare with the
        // same incident waves at the same instant, first without spray, then without rock.
        sea.swell = 1.8;
        sea.interaction = 1;
        const cutBank = await boundaryHolds(gpu,sea,render);
        let spray = 0;
        for (let j = 0; j < 120; j++) {
            render(j / 60, 0, false);
            if (j === 60 || j === 90 || j === 119) {
                const withDrops = await draw(j / 60, 0);
                // Hold the same impact list and wave field. Any difference,
                // even in a faint edge or the signed depth, is a lost sample.
                sea.surf.cullSpray = false;
                const allDrops = await draw(j / 60, 0);
                sea.surf.cullSpray = true;
                const changed = withDrops.findIndex((v, i) => v !== allDrops[i]);
                if (changed >= 0) throw new Error('Spray culling changed channel ' + changed + ' at tick ' + j);
                sea.spray = 0;
                const without = await draw(j / 60, 0);
                for (let i = 0; i < without.length; i += 4) {
                    if (differs(withDrops, without, i)) spray++;
                    if (withDrops[i + 3] !== without[i + 3]) throw new Error('spray overwrote depth');
                }
                sea.spray = 1;
            }
        }
        const surf = await draw(2, 0);
        const bank = await oceanHolds(gpu, sea, false);
        const frozen = await draw(2, 0);
        if (!surf.every((v, k) => Number.isFinite(v) && v === frozen[k])) throw new Error('paused surf changed');
        sea.spray = sea.foam = sea.damp = 0;
        const rebound = await draw(2, 0);
        const inspect = await computeProgram(gpu, 'check-breaker');
        const group = sea.surf.section(inspect, renderer.uniform, output.createView(), null, sea.uniform, sea.swellBuffer);
        const folds = async () => {
            const encoder = gpu.device.createCommandEncoder();
            const pass = encoder.beginComputePass();
            pass.setPipeline(inspect);
            pass.setBindGroup(0, group);
            pass.dispatchWorkgroups(width / 8, height / 8);
            pass.end();
            gpu.device.queue.submit([encoder.finish()]);
            const columns = (await read(gpu, output)).light;
            let count = 0;
            for (let i = 0; i < columns.length; i += 4) if (columns[i]! > 1) count++;
            return count;
        };
        const lips = await folds();
        sea.breakers = 0;
        const straight = await draw(2, 0);
        const falseLips = await folds();
        sea.interaction = 0;
        const incident = await draw(2, 0);
        let reflected = 0, displaced = 0, curled = 0;
        for (let i = 0; i < surf.length; i += 4) {
            if (Math.abs(rebound[i]! - straight[i]!) > 0.01) curled++;
            if (Math.abs(straight[i]! - incident[i]!) > 0.01) reflected++;
            if (differs(straight, dry, i) !== differs(incident, dry, i)) displaced++;
        }
        // Place the eye underwater off the shore. Looking up at a flat interface
        // gives a known depth from the radial component of each unnormalised ray.
        const place = eye.map((x, k) => x + 34 * camera.heading[k]! - 13 * right[k]!);
        const length = Math.hypot(...place);
        camera.eye = place.map(x => x * (RADIUS - 1.5) / length) as typeof camera.eye;
        camera.pitch = 1.2;
        sea.waves = 0;
        await settle(gpu, renderer, ground, camera);
        const dive = await draw(2, 0);
        const lens = camera.view();
        let hits = 0, bad = 0;
        for (let i = 0; i < dive.length; i += 4) {
            const u = ((i / 4) % width + 0.5 - width / 2) / focal;
            const v = (height / 2 - Math.floor(i / 4 / width) - 0.5) / focal;
            const lift = lens.eye.reduce((sum, x, k) => sum + x * (lens.ahead[k]! + u * lens.right[k]! + v * lens.up[k]!), 0) / (RADIUS - 1.5);
            if (lift < 0.6) continue;
            hits++;
            if (Math.abs(dive[i + 3]! * 1.5 / (renderer.deep * lift) - 1) > 0.002) bad++;
        }
        // Freeze one view and add the underwater layers separately. Their light
        // may change, but even the sign used for wave history must survive.
        camera.eye = place.map(x => x * (RADIUS - 4) / length) as typeof camera.eye;
        camera.pitch = 0.07;
        sea.breakers = 1;
        sea.waves = sea.swell = 1;
        await settle(gpu, renderer, ground, camera);
        // Repeat offshore. The ledge alone barely reaches the breakers.
        sea.interaction = 1;
        const cutDeep = await boundaryHolds(gpu,sea,render);
        for (let j = 0; j <= 48; j++) render(1.2 + j / 60, 0, false);
        const ocean = await oceanHolds(gpu, sea, true);
        const movingSea = await draw(2, 0);
        const pausedSea = await draw(2, 0);
        if (!movingSea.every((v,i) => Number.isFinite(v) && v === pausedSea[i])) throw new Error('Paused volume changed');
        sea.interaction = 0;
        sea.lagoon = 0;
        const coastLight = await draw(2, 0);
        sea.lagoon = 1;
        sea.flecks = sea.kelp = 0;
        const blue = await draw(2, 0);
        sea.flecks = 1;
        const grains = await draw(2, 0);
        sea.kelp = 1;
        const garden = await draw(2, 0);
        const canopy = (await read(gpu, sea.surf.canopy!)).light;
        const held = await draw(2, 0);
        // Compare with a fresh walk from the root at every step and all
        // stems submitted. Haze can hide errors, so check the raw layer too.
        const sameKelp = async (light: Float32Array, layer: Float32Array) => {
            sea.surf.fastKelp = false;
            const full = await draw(2, 0);
            const raw = (await read(gpu, sea.surf.canopy!)).light;
            sea.surf.fastKelp = true;
            if (!light.every((x, i) => x === full[i]) || !layer.every((x, i) => x === raw[i])) {
                throw new Error('Optimised kelp changed the canopy or water');
            }
        };
        await sameKelp(held, canopy);
        // At half opacity one blade can fill at most two of four slots.
        // Higher coverage needs a second blade showing through the first.
        sea.kelp = 0.5;
        sea.surf.layered = true;
        const layers = await draw(2, 0);
        const samples = (await read(gpu, sea.surf.canopy!)).light;
        const repeat = await draw(2, 0);
        sea.surf.layered = false;
        sea.kelp = 1;
        let overlaps = 0;
        for (let i = 3; i < samples.length; i += 4) {
            const alpha = samples[i]!;
            if (alpha < 0 || alpha > 1 || !Number.isInteger(4 * alpha)) throw new Error('Invalid canopy resolve');
            if (alpha > 0.5) overlaps++;
            if (layers[i] !== held[i]) throw new Error('Layered kelp changed depth');
        }
        if (overlaps < 100 || !layers.every((x, i) => Number.isFinite(x) && x === repeat[i])) {
            throw new Error(`Unstable or missing kelp layers, ${overlaps} overlaps`);
        }
        // The full vertex path is the reference. Compare the actual half
        // colours and signed depths before the lens or temporal averaging.
        let compared = 0;
        const sameParticles = async (label: string, compact: Float32Array) => {
            sea.surf.compactParticles = false;
            const full = await draw(2, 0);
            sea.surf.compactParticles = true;
            const wrong = compact.findIndex((x, i) => x !== full[i]);
            if (wrong >= 0) throw new Error(label + ' changed underwater channel ' + wrong);
            compared += compact.length / 4;
        };
        const submitted = sea.surf.particleCount;
        if (submitted >= 64 * 64 * 20 + 4096) throw new Error('Underwater draw submitted ' + submitted);
        await sameParticles('kelp', held);
        sea.kelp = 0;
        await sameParticles('bare bed', await draw(2, 0));
        sea.kelp = 1;
        sea.flecks = 0;
        await sameParticles('no flecks', await draw(2, 0));
        sea.flecks = 1;
        const swayed = await draw(3, 0);
        sea.kelp = 0;
        const bareBed = await draw(3, 0);
        sea.kelp = 1;
        let bluer = 0, flecks = 0, plants = 0, sway = 0, depthErrors = 0;
        for (let i = 0; i < held.length; i += 4) {
            if (blue[i + 2]! > coastLight[i + 2]! + 0.01) bluer++;
            if (grains[i + 1]! > blue[i + 1]! + 0.003) flecks++;
            if (differs(garden, grains, i)) {
                plants++;
                if (!differs(swayed, bareBed, i)) sway++;
            }
            if (garden[i + 3] !== coastLight[i + 3]) depthErrors++;
        }
        const lagoon = `${bluer} bluer pixels, ${flecks} suspended, ${plants} kelp, ${sway} uncovered, ${depthErrors} depth changes`;
        if (!held.every((x, k) => Number.isFinite(x) && x === garden[k]) || bluer < 10000 ||
            flecks < 5 || plants < 100 || sway < 10 || depthErrors) throw new Error(lagoon);
        // Move one control at a time against the frozen opaque input. The
        // lens reuses that input, so draw it last before the next settle.
        // Keep the bed in place. Count the same leaves against bare rock
        // in clear, ordinary and cloudy water, using the actual ray length.
        const range = sea.kelpRange;
        sea.clarity = 4;
        const clearBed = await draw(2, 0);
        sea.kelpRange = 44;
        const shortBed = await draw(2, 0);
        sea.kelpRange = range;
        sea.kelp = 0;
        const clearRock = await draw(2, 0);
        sea.clarity = 0.25;
        const cloudyRock = await draw(2, 0);
        sea.kelp = 1;
        const cloudyBed = await draw(2, 0);
        sea.clarity = 1;
        let beyond44 = 0, distantDark = 0, near = 0, murky = 0;
        for (let i = 0; i < garden.length; i += 4) {
            const coverage = canopy[i + 3]!;
            if (coverage <= 0.1) continue;
            const u = ((i / 4) % width + 0.5 - width / 2) / focal;
            const v = (height / 2 - Math.floor(i / 4 / width) - 0.5) / focal;
            const distance = canopy[i + 2]! * Math.hypot(1, u, v) / coverage;
            const contrast = Math.abs(garden[i + 2]! - grains[i + 2]!);
            if (distance > 44 && !differs(shortBed, clearRock, i) &&
                Math.abs(clearBed[i + 2]! - clearRock[i + 2]!) > 0.003) {
                beyond44++;
                if (contrast > 0.003) distantDark++;
            }
            if (distance > 8 && distance < 15 && contrast > 0.003) {
                near++;
                if (Math.abs(cloudyBed[i + 2]! - cloudyRock[i + 2]!) > 0.003) murky++;
            }
        }
        const visibility = `${beyond44} clear and ${distantDark} ordinary beyond 44 m, ${near} ordinary and ${murky} cloudy at 8 to 15 m`;
        if (beyond44 < 100 || distantDark > beyond44 * 0.1 || near < 500 || murky > near * 0.1) {
            throw new Error(visibility);
        }
        sea.silt = 0;
        const clean = await draw(2, 0);
        await sameParticles('no sediment', clean);
        sea.silt = 1;
        sea.bubbles = 0;
        const stillAir = await draw(2, 0);
        await sameParticles('no air', stillAir);
        sea.silt = 0;
        await sameParticles('flecks only', await draw(2, 0));
        sea.silt = 1;
        sea.bubbles = 1;
        sea.current = 0;
        const slack = await draw(2, 0);
        sea.current = 1;
        render(2, 0, true, true);
        const lensLight = (await read(gpu, input)).light;
        let clouds = 0, bubbles = 0, flow = 0, bent = 0;
        for (let i = 0; i < held.length; i += 4) {
            if (Math.abs(garden[i + 1]! - clean[i + 1]!) > 0.005) clouds++;
            if (differs(garden, stillAir, i)) bubbles++;
            if (differs(garden, slack, i)) flow++;
            if (differs(garden, lensLight, i)) bent++;
            if (garden[i + 3] !== lensLight[i + 3]) throw new Error('lens changed signed depth');
        }
        const waterMotion = `${submitted} particles, ${compared} pixels identical, ${visibility}, ${clouds} silt, ${bubbles} bubbles, ${flow} current, ${bent} lens`;
        if (!lensLight.every(Number.isFinite) || clouds < 500 || bubbles < 10 || flow < 100 || bent < 10000) {
            throw new Error(waterMotion);
        }
        // In flat water the only vertical force on a resting swimmer is
        // buoyancy. A horizontal drive must lose speed without reversing.
        sea.waves = 0;
        const resting = swimming(camera.eye, [0, 0, 0], sea);
        const drive = swimming(camera.eye, [2, 0, 0], sea);
        const lift = camera.eye.reduce((sum, x, k) => sum + x * resting[k]!, 0);
        if (lift <= 0 || drive[0] <= resting[0] || drive[0] - resting[0] >= 2) throw new Error('swim lift or drag');
        // Same bed from just below the surface and from the air. The
        // visible kelp must leave dry pixels and signed depths alone.
        const crossing = async (altitude: number, pitch: number) => {
            camera.eye = place.map(x => x * (RADIUS + altitude) / length) as typeof camera.eye;
            camera.pitch = pitch;
            await settle(gpu, renderer, ground, camera);
            const rock = (await read(gpu, input)).light;
            sea.kelp = 0;
            const empty = await draw(2, 0);
            sea.kelp = 1;
            const leaves = await draw(2, 0);
            await sameKelp(leaves, (await read(gpu, sea.surf.canopy!)).light);
            let visible = 0;
            for (let i = 0; i < leaves.length; i += 4) {
                if (leaves[i + 3] !== empty[i + 3]) throw new Error('kelp changed water depth');
                if (Math.abs(leaves[i + 1]! - empty[i + 1]!) < 0.003) continue;
                if (!differs(empty, rock, i)) throw new Error('kelp outside water');
                visible++;
            }
            if (!leaves.every(Number.isFinite) || visible < 500) throw new Error(`${visible} kelp pixels at ${altitude} m`);
            return visible;
        };
        const shallow = await crossing(-0.65, 0.03);
        const overhead = await crossing(5, -0.72);
        const visible = `${shallow} kelp pixels just below, ${overhead} from above, ${overlaps} overlaps at half opacity`;
        // A flat sea cuts a spherical port on a circle. Tilt the camera and move
        // the tide, then locate the rim from its near depth without tracing a wave.
        camera.eye = place.map(x => x * RADIUS / length) as typeof camera.eye;
        camera.pitch = 0.08;
        await settle(gpu, renderer, ground, camera);
        const split = camera.view();
        const plain = (await read(gpu, input)).light;
        let cuts = 0, wrongCuts = 0, air = 0, water = 0;
        for (const level of [-0.08, 0, 0.08]) {
            const half = await draw(2, level);
            if (!half.every(Number.isFinite)) throw new Error('non-finite waterline');
            for (let x = 0; x < width; x++) {
                let low = Infinity, high = -Infinity;
                for (let y = 0; y < height; y++) {
                    const i = 4 * (x + y * width);
                    const u = (x + 0.5 - width / 2) / focal, v = (height / 2 - y - 0.5) / focal;
                    const length = Math.hypot(u, v, 1);
                    const ray = split.ahead.map((f, k) => f + u * split.right[k]! + v * split.up[k]!);
                    const point = split.eye.map((a, k) => a + sea.port * ray[k]! / length);
                    const gap = Math.hypot(...point) - RADIUS - level;
                    if (half[i + 3]! < 0) {
                        low = Math.min(low, gap);
                        high = Math.max(high, gap);
                    }
                    if (level === 0 && gap > 0.04 && !differs(half, plain, i)) air++;
                    if (level === 0 && gap < -0.04 && differs(half, plain, i)) water++;
                }
                cuts++;
                if (low >= 0 || high <= 0 || low < -0.02 || high > 0.02) wrongCuts++;
            }
        }
        // Compare colour with and without the film on exactly the same swell.
        // The visible band must move with the wave and hold while paused.
        sea.waves = sea.swell = 1;
        sea.running = false;
        const rimAt = async (seconds: number) => {
            sea.rim = 0;
            const bare = await draw(seconds, 0);
            sea.rim = 1;
            const film = await draw(seconds, 0);
            const repeat = await draw(seconds, 0);
            if (!film.every((v, i) => Number.isFinite(v) && v === repeat[i])) throw new Error('paused rim changed');
            const mask = new Uint8Array(width * height);
            for (let i = 0; i < mask.length; i++) if (differs(bare, film, 4 * i)) mask[i] = 1;
            return mask;
        };
        const before = await rimAt(1), after = await rimAt(1.1);
        let departed = 0, arrived = 0;
        for (let i = 0; i < before.length; i++) {
            if (before[i] && !after[i]) departed++;
            if (!before[i] && after[i]) arrived++;
        }
        const seam = `${wrongCuts} wrong of ${cuts} waterline columns, ${air} dry above, ${water} wet below, ${departed} left the rim, ${arrived} joined`;
        if (wrongCuts || air < 60000 || water < 40000 || departed < 1000 || arrived < 1000) throw new Error(seam);
        const coast = `${lips} folded columns, ${falseLips} with breaking off, ${curled} curled, ${reflected} scatter, ${displaced} displaced, ${spray} spray, ${bad} wrong of ${hits} underwater`;
        if (!dive.every(Number.isFinite) || lips < 10 || falseLips || curled < 100 || reflected < 500 || displaced < 20 || spray < 5 || hits < 10000 || bad) throw new Error(coast);

        // The top of this tilted split view is in air. The optical effect
        // must leave it identical, even though the same image changes below.
        sea.waves = 0;
        const splitView = await draw(1, 0);
        render(1, 0, true, true);
        const through = (await read(gpu, input)).light;
        let wetLens = 0;
        for (let i = 0; i < through.length; i += 4) {
            if (!differs(through, splitView, i)) continue;
            if (i < width * height) throw new Error('underwater lens leaked into the sky');
            wetLens++;
        }
        if (wetLens < 100) throw new Error('dry lens on submerged rays');
        sea.waves = 1;

        // Hold the mountains still across the bay. A subpixel shift with time frozen
        // should change much less light than a second of wind with the eye still.
        shore(camera);
        camera.turn(-0.94);
        camera.pitch = -0.065;
        camera.fov = 0.38;
        sea.running = true;
        sea.foam = sea.damp = sea.breakers = sea.spray = 1;
        await settle(gpu, renderer, ground, camera);
        const offset = structLayout(COMMON, 'Frame').fields.shift!.offset;
        const shift = (dy: number) => gpu.device.queue.writeBuffer(renderer.uniform, offset, new Float32Array([0, dy]));
        const light = (a: Float32Array, k: number) => Math.log1p(a[k]! * 0.21 + a[k + 1]! * 0.72 + a[k + 2]! * 0.07);
        const offshore = async (amount: number, start = 134, end = 171, seconds = 1) => {
            sea.offshore = amount;
            const still = await draw(0.35, 0);
            shift(0.375);
            const shifted = await draw(0.35, 0);
            shift(0);
            const moved = await draw(0.35 + seconds, 0);
            let jitter = 0, motion = 0, count = 0;
            for (let y = start; y < end; y++) for (let x = width / 4; x < 3 * width / 4; x++) {
                const k = (y * width + x) * 4;
                const base = light(still, k);
                jitter += (light(shifted, k) - base) ** 2;
                motion += (light(moved, k) - base) ** 2;
                count++;
            }
            return { jitter: Math.sqrt(jitter / count), motion: Math.sqrt(motion / count) };
        };
        // 140 to 480 metres out, well clear of the silhouette and foreground.
        const old = await offshore(0), seaNow = await offshore(1);
        const distant = `offshore shift ${old.jitter.toFixed(4)} to ${seaNow.jitter.toFixed(4)}, one second ${seaNow.motion.toFixed(4)}`;
        if (!(seaNow.jitter < 0.75 * old.jitter && seaNow.motion > 1.2 * seaNow.jitter && seaNow.motion > 0.5 * old.motion)) throw new Error(distant);
        // From the 8 m ledge these four rows see water roughly 650 to 900 m away.
        // Long swell must bring motion here without reviving subpixel flashes.
        sea.rollers = 0;
        const short = await offshore(1, 127, 131, 4);
        sea.rollers = 1;
        const long = await offshore(1, 127, 131, 4);
        const beyond = `far swell motion ${short.motion.toFixed(4)} to ${long.motion.toFixed(4)}, shift ${long.jitter.toFixed(4)}`;
        if (!(long.motion > 1.1 * short.motion && long.motion > long.jitter)) throw new Error(beyond);
        shore(camera);
        camera.fov = shoreFov;
        const parity = await oceanParityHolds(gpu, renderer, sea, ground, camera, shoreEye, shoreRight, shoreHeading, shorePitch, settle, read);
        const surfParity = await surfaceParityHolds(gpu, renderer, sea, ground, camera, shoreEye, shoreRight, shoreHeading, shorePitch, settle, read);
        return words + ', cut shore ' + cutBank + ', cut dive ' + cutDeep + ', shore ' + bank + ', dive ' + ocean + ', ' + parity + ', ' + surfParity + ', ' + waves + ', ' + coast + ', ' + seam + ', ' + lagoon + ', ' + waterMotion + ', ' + visible + ', ' + distant + ', ' + beyond;
    } finally { ground.destroy(); }
}
