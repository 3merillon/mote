/**
 * WHY: some mistakes in a shader show from its text alone, long before a card has it: too much memory shared, a store that is used and that nobody hands over. This reads the text as far as that needs: which functions an entry point comes to, which of the bindings they touch, and how large each thing is, by WGSL's own rules.
 */
import { must } from './tools.ts';

const up = (value: number, align: number): number => Math.ceil(value / align) * align;
interface Size { readonly bytes: number; readonly align: number }
/** A thing at the top of the text: `space` is `uniform`, `storage`, `workgroup` or, for textures and samplers, nothing. */
export interface Thing { readonly name: string; readonly space: string; readonly access: string; readonly type: string; readonly binding: number | null }
interface Written { readonly entry: string | null; readonly calls: ReadonlySet<string>; readonly touches: ReadonlySet<string> }
export interface Entry {
    readonly name: string;
    /** `compute`, `vertex` or `fragment`. */
    readonly stage: string;
    /** What it or a function that it comes to touches, read or written, whether or not it is ever run: so WebGPU has it. */
    readonly touches: readonly Thing[];
}

/** Parts at commas that stand in no brackets. */
function parted(words: string): string[] {
    let deep = 0, last = '';
    const all: string[] = [];
    for (const c of words) {
        if (c === ',' && deep === 0) { all.push(last); last = ''; continue; }
        deep += c === '<' || c === '(' ? 1 : c === '>' || c === ')' ? -1 : 0;
        last += c;
    }
    return [...all, last].map((p) => p.trim()).filter(Boolean);
}

export class Wgsl {
    readonly things: readonly Thing[];
    private readonly file: string;
    private readonly code: string;
    private readonly consts: ReadonlyMap<string, string>;
    private readonly structs: ReadonlyMap<string, string>;
    private readonly aliases: ReadonlyMap<string, string>;
    private readonly functions = new Map<string, Written>();

    /** `file`: only for what it says when something is not understood. */
    constructor(file: string, text: string) {
        this.file = file;
        const code = this.code = text.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
        this.consts = new Map([...code.matchAll(/^\s*(?:const|override)\s+(\w+)\s*(?::\s*\w+\s*)?=\s*([^;]+);/gm)].map((m) => [m[1]!, m[2]!]));
        this.structs = new Map([...code.matchAll(/\bstruct\s+(\w+)\s*\{([^}]*)\}/g)].map((m) => [m[1]!, m[2]!]));
        this.aliases = new Map([...code.matchAll(/\balias\s+(\w+)\s*=\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]));
        this.things = [...code.matchAll(/((?:@\w+\s*\([^)]*\)\s*)*)\bvar\s*(?:<\s*(uniform|storage|workgroup)\s*(?:,\s*(\w+)\s*)?>)?\s*(\w+)\s*:\s*([^;=]+);/g)].filter((m) => m[2] !== undefined || m[1]!.includes('@binding')).map((m) => {
            const binding = /@binding\s*\(\s*(\d+)/.exec(m[1]!)?.[1];
            return { name: m[4]!, space: m[2] ?? '', access: m[3] ?? 'read', type: m[5]!.trim(), binding: binding === undefined ? null : Number(binding) };
        });
        for (const m of code.matchAll(/((?:@\w+(?:\s*\([^)]*\))?\s*)*)\bfn\s+(\w+)\s*\(/g)) this.functions.set(m[2]!, this.written(m[1]!, m.index + m[0].length));
    }

    /** What stands in the function whose brackets open just before `at`. A name of its own hides that of a thing at the top, from the end of the line that makes it to the end of its block. */
    private written(before: string, at: number): Written {
        const names = new Set(this.things.map((t) => t.name)), calls = new Set<string>(), touches = new Set<string>();
        const blocks: { own: Set<string>; loop: boolean }[] = [{ own: new Set(), loop: false }];
        const part = /\d[\w.]*|[A-Za-z_]\w*|[^\s\w]/g;
        part.lastIndex = at;
        let round = 1, deep = 0, last = '', making = false, made: string | null = null;
        for (let m = part.exec(this.code); m; m = part.exec(this.code)) {
            const w = m[0];
            if (round > 0) {        // what it is handed
                if (w === '(') round++; else if (w === ')') round--;
                else if (round === 1 && /^[A-Za-z_]/.test(w) && /^\s*:/.test(this.code.slice(part.lastIndex, part.lastIndex + 9)) && (last === '(' || last === ',' || last === ')' || last === '')) blocks[0]!.own.add(w);
                last = w;
                continue;
            }
            if (w === '{') { deep++; blocks.push({ own: new Set(), loop: false }); } else if (w === '}') {
                blocks.pop();
                if (blocks.at(-1)!.loop) blocks.pop();
                if (--deep === 0) break;
            } else if (deep === 0) { last = w; continue; }        // what it gives back
            else if (w === 'for') blocks.push({ own: new Set(), loop: true });
            else if (w === 'let' || w === 'var' || w === 'const') making = true;
            else if (w === ';') { if (made) blocks.at(-1)!.own.add(made); made = null; }
            else if (/^[A-Za-z_]/.test(w) && last !== '.') {
                if (making && last !== '<') { made = w; making = false; }
                else if (/^\s*\(/.test(this.code.slice(part.lastIndex, part.lastIndex + 4))) calls.add(w);
                else if (names.has(w) && !blocks.some((b) => b.own.has(w))) touches.add(w);
            }
            last = w;
        }
        return { entry: /@(compute|vertex|fragment)\b/.exec(before)?.[1] ?? null, calls, touches };
    }

    /** How much a sum of constants is. Whole numbers only: a division leaves nothing over. */
    number(sum: string): number {
        const plain = sum.replace(/\b[A-Za-z_]\w*\b/g, (name) => { const is = this.consts.get(name); must(is !== undefined, `${this.file}: how much is ${name}?`); return `(${this.number(is!)})`; }).replace(/(\d)u\b/g, '$1');
        must(/^[\d\s+\-*/().]+$/.test(plain), `${this.file}: not a sum that can be worked out: ${sum}`);
        return Math.floor((new Function(`return ${plain};`) as () => number)());
    }

    /** How large a thing of this type is; a list without an end counts as one of its kind. */
    size(type: string): Size {
        const t = type.trim(), of = /^(\w+)\s*<(.*)>$/s.exec(t), vec = /^vec([234])(?:[fui]|<\w+>)$/.exec(t), mat = /^mat([234])x([234])(?:f|<f32>)$/.exec(t);
        if (/^[fui]32$|^bool$/.test(t)) return { bytes: 4, align: 4 };
        if (vec) return { bytes: 4 * Number(vec[1]), align: vec[1] === '2' ? 8 : 16 };
        if (mat) { const align = mat[2] === '2' ? 8 : 16; return { bytes: Number(mat[1]) * align, align }; }
        if (of?.[1] === 'atomic') return /^vec2/.test(of[2]!.trim()) ? { bytes: 8, align: 8 } : this.size(of[2]!);
        if (of?.[1] === 'array') { const [each, count] = parted(of[2]!), one = this.size(each!); return { bytes: up(one.bytes, one.align) * (count === undefined ? 1 : this.number(count)), align: one.align }; }
        const alias = this.aliases.get(t), fields = this.structs.get(t);
        if (alias !== undefined) return this.size(alias);
        must(fields !== undefined, `${this.file}: how large is a ${t}?`);
        let end = 0, align = 4;
        for (const field of parted(fields!)) { const one = this.size(field.replace(/^(?:@\w+(?:\([^)]*\))?\s*)*\w+\s*:/, '')); end = up(end, one.align) + one.bytes; align = Math.max(align, one.align); }
        return { bytes: up(end, align), align };
    }

    entries(): Entry[] {
        return [...this.functions].filter(([, f]) => f.entry).map(([name, f]) => {
            const reached = new Set([name]);
            for (const one of reached) for (const called of this.functions.get(one)!.calls) if (this.functions.has(called)) reached.add(called);
            const touched = new Set([...reached].flatMap((one) => [...this.functions.get(one)!.touches]));
            return { name, stage: f.entry!, touches: this.things.filter((t) => touched.has(t.name)) };
        });
    }
}
