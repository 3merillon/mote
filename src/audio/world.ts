/** WHY: listen to the same wind and advancing wave groups from the shore or below
 * the surface. Use the walker's clearance and incident wave clock, with no GPU readback. */
import type { Camera, Vec3 } from '../camera.ts';
import type { Water } from '../gpu/water.ts';
import { RADIUS } from '../world/ground.ts';
import { incoming, swell } from '../world/swell.ts';
import { birds, bubbles, layer, noise } from './voices.ts';

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const wind = swell.slice(0, 3).reduce<Vec3>((d, w) => d.map((x, i) => x + w.vector[i]!) as Vec3, [0, 0, 0]);

function mix(ctx: AudioContext) {
    const buffer = noise(ctx);
    const master = new GainNode(ctx, { gain: 0 });
    const limit = new DynamicsCompressorNode(ctx, { threshold: -9, ratio: 10, knee: 6, attack: 0.003, release: 0.22 });
    master.connect(limit).connect(ctx.destination);
    const air = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 16000, Q: -3 });
    air.connect(master);
    const wash = new GainNode(ctx, { gain: 0 });
    wash.connect(air);
    const breeze = [-0.82, 0.82].map(pan => layer(ctx, buffer, air, 85, 850, pan));
    const leaves = layer(ctx, buffer, air, 1400, 5300, -0.25);
    const deep = layer(ctx, buffer, master, 39, 270, 0);
    const shore = [-1, 0, 1].map(side => ({
        side, boom: layer(ctx, buffer, wash, 43, 390, 0),
        rush: layer(ctx, buffer, wash, 320, 2900, 0),
        hiss: layer(ctx, buffer, wash, 1500, 7600, 0), tail: 0,
    }));
    let next = 0, nextBird = 5 + 7 * Math.random(), lastDive = -1;
    let under = false, lastGain = 0;
    return (camera: Camera, clearance: number, sun: Vec3, volume: number, sea?: Water) => {
        const now = ctx.currentTime;
        if (now < next) return;
        const dt = Math.min(0.2, now - next + 1 / 30);
        next = now + 1 / 30;
        const { eye, up } = camera;
        const radius = Math.hypot(...eye);
        const high = radius - RADIUS - (sea?.medium.level ?? 0);
        const atmosphere = clamp(1 - Math.max(0, high - 3000) / 12000);
        const gain = 0.74 * volume ** 2 * atmosphere;
        if (gain !== lastGain) {
            master.gain.setTargetAtTime(gain, now, 0.055);
            lastGain = gain;
        }
        // Let the output fade on the audio clock. Leave the wave samples and filters alone in orbit or on mute.
        if (!gain) return;
        const running = sea?.enabled && sea.running && sea.waves > 0;
        const scale = sea ? sea.swell * sea.medium.fetch * Math.min(1, sea.waves) : 0;
        const level = sea?.enabled ? incoming(eye, sea.seconds).height * scale - high : -1;
        const immersed = clamp((level + 0.10) * 5);
        if (level > 0.06 && !under && now - lastDive > 0.7 && running) {
            bubbles(ctx, master, 1);
            lastDive = now;
        }
        if (Math.abs(level) > 0.06) under = level > 0;
        air.frequency.setTargetAtTime(310 + 15600 * (1 - immersed) ** 3, now, 0.045);
        wash.gain.setTargetAtTime(running ? sea.medium.fetch / (1 + Math.abs(high) / 27) : 0, now, 0.11);
        deep(immersed * 0.60 / (1 + Math.max(0, level) / 32), 0.095);
        const gust = 0.52 + 0.21 * Math.sin(now * 0.55) + 0.16 * Math.sin(now * 1.17) + 0.09 * Math.sin(now * 2.51);
        const near = clamp(1 - clearance / 65);
        const dry = 1 - immersed;
        breeze.forEach((voice, i) => {
            const strength = gust + 0.13 * Math.sin(now * 0.89 + i * 3);
            voice(dry * (0.11 + 0.24 * strength), 0.24, 380 + 1350 * strength);
        });
        leaves(0.10 * near * dry * gust, 0.22);
        if (now >= nextBird) {
            const day = clamp(dot(sun, up) * 5);
            if (day * near * dry > 0.25) birds(ctx, air, day * near * dry);
            nextBird = now + 9 + 22 * Math.random();
        }
        if (!running || Math.abs(high) > 1000) return;
        // Sample three patches along the wave front. Panning follows the head.
        const { right } = camera.view();
        const vertical = dot(wind, up);
        const tangent = wind.map((x, k) => x - up[k]! * vertical) as Vec3;
        const length = Math.hypot(...tangent) || 1;
        const d = tangent.map(x => x / length) as Vec3;
        const side: Vec3 = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]];
        const shallows = clamp(1 - Math.abs(clearance - high) / 12);
        for (const patch of shore) {
            const offset = d.map((x, k) => -3 * x + 6 * patch.side * side[k]!) as Vec3;
            const p = eye.map((x, k) => x - high * up[k]! + offset[k]!) as Vec3;
            const wave = incoming(p, sea.seconds);
            const pan = 0.84 * dot(offset, right) / Math.hypot(...offset);
            const face = clamp((wave.height + 0.16 * wave.speed - 0.05) * 3.8);
            const crash = face ** 2 * Math.min(1.6, scale) * (0.19 + 0.81 * shallows * sea.breakers * sea.interaction);
            patch.tail = Math.max(crash, patch.tail * Math.exp(-dt / 1.14));
            const bed = Math.min(1, sea.waves) * (0.39 + 0.61 * shallows);
            patch.boom(0.15 * bed + 0.85 * crash, 0.095, 300 + crash * 340, pan);
            patch.rush(0.10 * bed + 0.35 * patch.tail + 0.22 * crash, 0.18, 1800 + crash * 2400, pan);
            patch.hiss(0.048 * bed + 0.30 * patch.tail, 0.29, 4600 + 3400 * crash, pan);
        }
    };
}

export class WorldSound {
    private context?: AudioContext;
    private update?: ReturnType<typeof mix>;
    private volume = 0.68;
    private enabled = true;

    constructor() {
        // Browsers need a user gesture. Do not allocate a mixer until the listener arrives.
        const unlock = (event: Event) => {
            if (event.isTrusted && this.enabled && !document.hidden) this.start();
        };
        window.addEventListener('pointerdown', unlock);
        window.addEventListener('keydown', unlock);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) void this.context?.suspend();
            else if (this.enabled && this.context) this.start();
        });
    }

    private start(): void {
        if (!window.AudioContext) return;
        if (!this.context) {
            this.context = new AudioContext();
            this.update = mix(this.context);
        }
        if (this.context.state === 'suspended') void this.context.resume();
    }

    sound = (on?: boolean): boolean => {
        if (on !== undefined) {
            this.enabled = on;
            if (on && navigator.userActivation.isActive) this.start();
        }
        return this.enabled;
    };

    gain = (value?: number): number => {
        if (value !== undefined && Number.isFinite(value)) this.volume = clamp(value);
        return this.volume;
    };

    listen(camera: Camera, clearance: number, sun: Vec3, sea?: Water): void {
        this.update?.(camera, clearance, sun, this.enabled ? this.volume : 0, sea);
    }
}
