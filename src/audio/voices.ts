/** WHY: generate air, rolling water and short calls locally. Each layer filters a
 * different stretch of noise at its own rate, so their combined rhythm never loops. */
export function noise(context: AudioContext): AudioBuffer {
    const buffer = context.createBuffer(1, 13 * context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    // A bank of one-pole filters spaced by octaves gives equal power per octave.
    let a = 0, b = 0, c = 0, d = 0, e = 0;
    for (let i = 0; i < data.length; i++) {
        const x = 2 * Math.random() - 1;
        a = a * 0.997 + x * 0.077;
        b = b * 0.988 + x * 0.154;
        c = c * 0.953 + x * 0.303;
        d = d * 0.812 + x * 0.584;
        e = e * 0.25 + x * 0.968;
        data[i] = 0.115 * (a + b + c + d + e + x) * Math.min(1, i / 256, (data.length - i) / 256);
    }
    return buffer;
}

export function layer(ctx: AudioContext, buffer: AudioBuffer, bus: AudioNode, low: number, high: number, pan: number) {
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: true, playbackRate: 0.8 + Math.random() * 0.4 });
    const bass = new BiquadFilterNode(ctx, { type: 'highpass', frequency: low, Q: -3 });
    const treble = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: high, Q: -3 });
    const volume = new GainNode(ctx, { gain: 0 });
    const stereo = new StereoPannerNode(ctx, { pan });
    source.connect(bass).connect(treble).connect(volume).connect(stereo).connect(bus);
    source.start(0, Math.random() * buffer.duration);
    return (gain: number, time: number, cutoff = high, angle = pan) => {
        const now = ctx.currentTime;
        volume.gain.setTargetAtTime(gain, now, time);
        treble.frequency.setTargetAtTime(cutoff, now, 0.11);
        stereo.pan.setTargetAtTime(angle, now, 0.12);
    };
}

// A new short sound uses its own envelope. Schedule against the audio clock so
// the attack and tail continue smoothly even while the GPU is busy.
function note(ctx: AudioContext, out: AudioNode, start: number, length: number, pitch: number[], gain: number, pan: number) {
    const voice = new OscillatorNode(ctx);
    const shape = new GainNode(ctx, { gain: 0 });
    voice.frequency.setValueCurveAtTime(pitch, start, length);
    shape.gain.setValueCurveAtTime([0, gain, gain * 0.57, gain * 0.31, gain * 0.1, 0], start, length);
    voice.connect(shape).connect(new StereoPannerNode(ctx, { pan })).connect(out);
    voice.start(start);
    voice.stop(start + length);
}

export function birds(ctx: AudioContext, out: AudioNode, volume: number): void {
    const pan = Math.random() * 1.6 - 0.8;
    const base = 1800 + Math.random() * 1200;
    let start = ctx.currentTime + 0.025;
    const count = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < count; i++) {
        const f = base * (0.85 + Math.random() * 0.35);
        const length = 0.085 + Math.random() * 0.13;
        const trill = Array.from({ length: 50 }, (_, j) => {
            const t = j / 49;
            return f * (0.86 + 0.41 * Math.sin(t * 4 + i * 0.65) + 0.035 * Math.sin(t * 32));
        });
        note(ctx, out, start, length, trill, volume * 0.029, pan);
        note(ctx, out, start, length, trill.map(x => x * 2), volume * 0.003, pan);
        start += length + 0.035 + Math.random() * 0.12;
    }
}

export function bubbles(ctx: AudioContext, out: AudioNode, volume: number): void {
    for (let i = 0; i < 19; i++) {
        const pitch = 120 + 1050 * Math.random() ** 2;
        const t = Math.random() ** 2;
        note(ctx, out, ctx.currentTime + 0.01 + t * 0.68, 0.018 + 15 / pitch,
            [pitch, pitch * 1.18, pitch * 1.25], volume * 0.042 * (1 - t), Math.random() - 0.5);
    }
}
