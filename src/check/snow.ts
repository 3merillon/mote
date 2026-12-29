/**
 * WHY: the seasons and weather change the colour of the rock. Compare the same climate near and far,
 * then hold the eye still to check the actual picture, its depth and the answers to the walker.
 */
import { constant, Records, structLayout } from '../gpu/layout.ts';
import { bind, COMMON, computeProgram, shaderText } from '../gpu/programs.ts';
import { times, unit } from '../vectors.ts';
import { VISITS } from '../world/places.ts';
import { SNOW, snowNow } from '../world/snow.ts';
import { Weather } from '../world/weather.ts';
import { picture } from './exact.ts';
import type { Tools } from './light.ts';

export async function snowChecks(t: Tools): Promise<void> {
    const { gpu, renderer, camera, check, must, read } = t, { device } = gpu;
    await check('Painted snow follows the seasons in small cells and large ones', async () => {
        const text = shaderText('check-snow'), spots = constant(text, 'SPOTS'), rows = constant(text, 'ROWS');
        const frame = new Records(structLayout(COMMON, 'Frame'));
        const program = await computeProgram(gpu, 'check-snow', { entry: 'shares' });
        const { STORAGE, COPY_SRC, COPY_DST, UNIFORM } = GPUBufferUsage;
        const figures = device.createBuffer({ size: frame.bytes.byteLength, usage: UNIFORM | COPY_DST });
        const answers = device.createBuffer({ size: 4 * rows * spots * 4, usage: STORAGE | COPY_SRC });
        const mountain = device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
        const means: number[] = [];
        let apart = 0, wall = 0, edge = 0;
        try {
            const group = bind(gpu, program, figures, answers, mountain);
            device.queue.writeBuffer(mountain, 0, new Float32Array([...VISITS.alps.at, 0]));
            // The current Alpine lookout is in the southern hemisphere.
            for (const date of [0.04, 0.42, 0.5, 0.604]) {
                const year = (date + (VISITS.alps.at[1] < 0 ? 0.5 : 0)) % 1;
                for (const [name, value] of Object.entries(snowNow({ ...SNOW, year }))) frame.set(name, value);
                frame.set('rock_breaks', 1);
                device.queue.writeBuffer(figures, 0, frame.bytes);
                const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
                pass.setPipeline(program);
                pass.setBindGroup(0, group);
                pass.dispatchWorkgroups(spots / 64, rows, 4);
                pass.end();
                device.queue.submit([encoder.finish()]);
                const out = new Float32Array(await read(answers));
                const mean = (row: number): number => out.subarray(row * spots, (row + 1) * spots).reduce((sum, v) => sum + v, 0) / spots;
                let sum = 0;
                for (let row = 0; row < rows; row++) {
                    const near = mean(row);
                    sum += near;
                    apart = Math.max(apart, Math.abs(near - mean(row + rows)));
                    wall = Math.max(wall, mean(row + 2 * rows));
                }
                for (const change of out.subarray(3 * rows * spots)) edge = Math.max(edge, change);
                means.push(sum / rows);
            }
        } finally { for (const buffer of [figures, answers, mountain]) buffer.destroy(); }
        const report = 'alpine cover in winter, thaw, summer and late summer ' + means.map(v => v.toFixed(3)).join(', ')
            + ', largest change from 5 cm to 60 m cells ' + apart.toFixed(3) + ', upright wall ' + wall.toFixed(3)
            + ', largest change over 2 m with 512 m cells ' + edge.toFixed(4);
        must(means[0]! > means[2]! + 0.15 && means[2]! > 0.05 && apart < 0.1 && wall === 0 && edge < 0.02, report);
        return report;
    });

    await check('Painted snow follows weather and sparkles without moving the rock or feet', async () => {
        const was = { ...renderer.snow }, { plain, sun } = renderer.look, { deep, feet, onFeet } = renderer;
        const sample = async () => {
            let foot = NaN, probe = NaN;
            renderer.feet = { at: camera.eye, down: times(unit(camera.eye), -1) };
            renderer.onFeet = (from, h, p) => { if (from === renderer.feet) { foot = h[12]!; probe = p[3]!; } };
            await t.settle();
            const { light, width, height } = await picture(gpu, renderer.picture!);
            const seen = new Uint32Array(await read(renderer.seen!));
            const stride = Math.ceil(width / 64) * 64;
            const back = device.createBuffer({ size: stride * height * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
            let white = 0, blue = 0;
            try {
                const encoder = device.createCommandEncoder();
                encoder.copyTextureToBuffer({ texture: renderer.snowed_! }, { buffer: back, bytesPerRow: 4 * stride }, [width, height]);
                device.queue.submit([encoder.finish()]);
                await back.mapAsync(GPUMapMode.READ);
                const words = new Uint32Array(back.getMappedRange());
                for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
                    white += words[y * stride + x]! & 65535;
                    blue += light[4 * (y * width + x) + 2]!;
                }
            } finally { back.destroy(); }
            return { white: white / (65535 * width * height), blue: blue / (width * height), light, seen, foot, probe };
        };
        try {
            renderer.look.plain = false;
            renderer.look.sun = unit(VISITS.start.at);
            Object.assign(renderer.snow, SNOW, { falls: 0 });
            camera.heading = [0, 0, 1];
            await t.stand(VISITS.start.at, 6, 0, 0);
            camera.look(camera.eye, [0, 0, 0]);
            const ground = await sample();
            const weather = new Weather();
            weather.set('blizzard');
            for (let second = 1; second <= 100; second++) weather.at(second, camera.eye);
            renderer.snow.fallen = weather.fallen;
            const storm = await sample();
            // The same amount from the slider. Only the glints should change.
            Object.assign(renderer.snow, { fallen: 0, more: weather.fallen, glints: 0 });
            const dull = await sample();
            renderer.snow.more = 0;
            const clear = await sample();
            let glints = 0, moved = 0;
            const changed = [storm, dull, clear];
            for (let i = 0; i < ground.light.length / 4; i++) {
                if (storm.light[4 * i + 2]! > dull.light[4 * i + 2]! + 0.1) glints++;
                for (const other of changed) {
                    if (other.seen[2 * i + 1] !== ground.seen[2 * i + 1] || other.light[4 * i + 3] !== ground.light[4 * i + 3]) moved++;
                }
            }
            const shots = [ground, ...changed];
            const report = shots.map(a => a.white.toFixed(3) + ' white, ' + a.blue.toFixed(3) + ' blue, foot ' + a.foot.toFixed(3) + ', probe ' + a.probe.toFixed(3)).join(' / ')
                + ', ' + glints + ' bright glints, ' + moved + ' depth changes';
            must(ground.white === 0 && storm.white > 0.5 && storm.blue > 1.2 * ground.blue && storm.white === dull.white && clear.white === 0 && glints > 0
                && moved === 0 && shots.every(a => a.foot === ground.foot && a.probe === ground.probe), report);
            return report;
        } finally {
            Object.assign(renderer.snow, was);
            Object.assign(renderer.look, { plain, sun });
            Object.assign(renderer, { deep, feet, onFeet });
        }
    });
}
