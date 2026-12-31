/** WHY: numbers of 16 bits, as WGSL packs two of them into a word and as the picture keeps them. Browsers have a type for them only since 2025. */
export function halfOf(v: number): number {
    const sign = v < 0 ? 0x8000 : 0, a = Math.min(65504, Math.abs(v));
    if (a < 2 ** -24) return sign;
    const e = Math.max(-14, Math.floor(Math.log2(a))), m = Math.round(a / 2 ** (e - 10));       // 1024 to 2048, or less for the smallest
    return sign | (m === 2048 ? (e + 16) << 10 : m < 1024 ? m : (e + 15) << 10 | (m & 1023));
}
export function fromHalf(half: number): number {
    const e = (half >> 10) & 31, m = half & 1023;
    return (half & 0x8000 ? -1 : 1) * (e === 0 ? m * 2 ** -24 : (1024 + m) * 2 ** (e - 25));
}
