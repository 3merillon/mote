/** WHY: a pattern alone says little about weight. Give each sample a specific
 * construction. These are trial settings, not measurements of real swatches.
 * Mass is kg/m², capacity is retained water per dry kg, soak and drain are
 * rates per second. Stretch gives the warp and weft correction per iteration. */
export const textiles = [
    { name: 'Velvet', mass: 0.32, flex: 1, shear: 0.16, grip: 1, stretch: [0.46, 0.46],
        damping: 1, capacity: 1.7, soak: 1.4, drain: 0.085, drag: 12 },
    { name: 'Tartan', mass: 0.19, flex: 0.42, shear: 0.10, grip: 0.81, stretch: [0.39, 0.32],
        damping: 0.72, capacity: 1.25, soak: 0.68, drain: 0.15, drag: 8 },
    { name: 'Denim', mass: 0.48, flex: 2.85, shear: 0.22, grip: 0.92, stretch: [0.49, 0.43],
        damping: 1.27, capacity: 0.88, soak: 2.3, drain: 0.065, drag: 10 },
];

const limits = { mass: 1.5, flex: 4, shear: 0.24, grip: 3, damping: 1.3, capacity: 4, soak: 8, drain: 2, drag: 40 };
type Property = keyof typeof limits;
export type Adjustments = Partial<Omit<typeof textiles[number], 'name'>>;
export const properties = Object.keys(limits) as Property[];

export function adjustTextile(index: number, values?: Adjustments) {
    const sample = textiles[index]!;
    if (values) {
        for (const key of properties) {
            const v = values[key];
            if (v === undefined || !Number.isFinite(v)) continue;
            sample[key] = Math.min(limits[key], Math.max(key === 'mass' ? 0.1 : 0, v));
        }
        if (Array.isArray(values.stretch) && values.stretch.length === 2 && values.stretch.every(Number.isFinite)) {
            sample.stretch = values.stretch.map(v => Math.max(0.2, Math.min(0.49, v)));
        }
    }
    return { ...sample, stretch: [...sample.stretch] };
}
