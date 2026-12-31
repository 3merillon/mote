/**
 * WHY: a record that both the host and a shader use has one definition, the shader's. This reads the
 * struct from the WGSL text and works out where each field lies by WGSL's own rules, so a field can
 * be added or moved without anyone recounting bytes.
 */
const TYPES: Readonly<Record<string, { size: number; align: number; whole: boolean }>> = {
    f32: { size: 4, align: 4, whole: false },
    u32: { size: 4, align: 4, whole: true },
    i32: { size: 4, align: 4, whole: true },
    'atomic<u32>': { size: 4, align: 4, whole: true },
    'atomic<i32>': { size: 4, align: 4, whole: true },
    vec2f: { size: 8, align: 8, whole: false },
    vec2u: { size: 8, align: 8, whole: true },
    vec3f: { size: 12, align: 16, whole: false },
    vec3u: { size: 12, align: 16, whole: true },
    vec2i: { size: 8, align: 8, whole: true },
    vec3i: { size: 12, align: 16, whole: true },
    vec4f: { size: 16, align: 16, whole: false },
    vec4u: { size: 16, align: 16, whole: true },
};

export interface Field { readonly offset: number; readonly words: number; readonly whole: boolean }
export interface Layout { readonly name: string; readonly size: number; readonly fields: Readonly<Record<string, Field>> }

const up = (value: number, align: number): number => Math.ceil(value / align) * align;

export function structLayout(wgsl: string, name: string): Layout {
    const body = new RegExp(`struct\\s+${name}\\s*\\{([^}]*)\\}`).exec(wgsl)?.[1];
    if (body === undefined) throw new Error(`no struct ${name} in the shader text`);
    const fields: Record<string, Field> = {};
    let end = 0;
    let widest = 4;
    // A row of four numbers each is the only one whose parts lie the same in every kind of store.
    for (const [, field, row, many, one] of body.replace(/\/\/.*$/gm, '').matchAll(/(\w+)\s*:\s*(?:array<\s*(vec4[fu])\s*,\s*(\d+)u?\s*>|([\w<>]+))/g)) {
        const type = row ?? one, t = TYPES[type!], count = Number(many ?? 1);
        if (!t) throw new Error(`struct ${name}: field ${field} has the unknown type ${type}`);
        const offset = up(end, t.align);
        fields[field!] = { offset, words: count * t.size / 4, whole: t.whole };
        end = offset + count * t.size;
        widest = Math.max(widest, t.align);
    }
    return { name, size: up(end, widest), fields };
}

/** How many bytes a struct takes in a store, with rows of any kind in it. For a store that only shaders look into: nobody on this side has to know where its fields lie. */
export function bytesOf(wgsl: string, type: string): number { return laid(wgsl, type).size; }
function laid(wgsl: string, type: string): { size: number; align: number } {
    const t = TYPES[type] ?? (type === 'i32' ? TYPES['u32'] : undefined), row = /^array<(.+),([^,]+)>$/.exec(type);
    if (t) return t;
    if (row) {
        const one = laid(wgsl, row[1]!), many = /^\d+u?$/.test(row[2]!) ? parseInt(row[2]!, 10) : constant(wgsl, row[2]!);
        return { size: many * up(one.size, one.align), align: one.align };
    }
    const body = new RegExp(`struct\\s+${type}\\s*\\{([^}]*)\\}`).exec(wgsl)?.[1];
    if (body === undefined) throw new Error(`no type ${type} in the shader text`);
    let end = 0, align = 4;
    for (const [, field] of body.replace(/\/\/.*$/gm, '').matchAll(/\w+\s*:\s*((?:array<)*[\w<>]+(?:\s*,\s*\w+\s*>)*)/g)) {
        const f = laid(wgsl, field!.replace(/\s/g, ''));
        end = up(end, f.align) + f.size;
        align = Math.max(align, f.align);
    }
    return { size: up(end, align), align };
}

/** A number that a shader gives a name to, for a host that has to know it too: `const NAME = 12u;`. */
export function constant(wgsl: string, name: string): number {
    const found = new RegExp(`const ${name}\\s*(?::\\s*\\w+\\s*)?=\\s*(0x[\\da-fA-F]+|-?[\\d.]+)u?\\s*;`).exec(wgsl)?.[1];
    if (found === undefined) throw new Error(`no number ${name} in the shader text`);
    return Number(found);
}

/** Where the fields of a struct lie, in words from its start. */
export const wordsOf = (layout: Layout): Readonly<Record<string, number>> => Object.fromEntries(Object.entries(layout.fields).map(([name, f]) => [name, f.offset / 4]));

/** One or more records of the same struct, in memory, ready to upload. */
export class Records {
    readonly bytes: ArrayBuffer;
    readonly layout: Layout;
    /** The same memory as numbers, for those who write hundreds of fields a frame: by name each takes a look-up. */
    readonly f32: Float32Array;
    readonly u32: Uint32Array;
    /** From the start of one record to the next. */
    readonly words: number;

    constructor(layout: Layout, count = 1) {
        this.layout = layout;
        this.words = layout.size / 4;
        this.bytes = new ArrayBuffer(layout.size * count);
        this.f32 = new Float32Array(this.bytes);
        this.u32 = new Uint32Array(this.bytes);
    }

    set(field: string, value: number | ArrayLike<number>, index = 0): void {
        const f = this.layout.fields[field];
        if (!f) throw new Error(`struct ${this.layout.name} has no field ${field}`);
        const words = typeof value === 'number' ? 1 : value.length;
        if (words !== f.words) throw new Error(`${this.layout.name}.${field} takes ${f.words} numbers, got ${words}`);
        const at = (index * this.layout.size + f.offset) / 4;
        const view = f.whole ? this.u32 : this.f32;
        if (typeof value === 'number') view[at] = value;
        else for (let i = 0; i < words; i++) view[at + i] = value[i]!;
    }
}
