/**
 * WHY: which key does what, in one table that a person can change. A key is its place on the keyboard (`event.code`), not its
 * letter, so the same fingers work on every layout; what is shown is the letter that is printed there: the browser says so, or else
 * the letters are learned as they are pressed. A place belongs to one action at most: a key given to another action is taken from the
 * one that had it, and that one gets the key that came free. Nothing here needs a page: the camera of the checks uses the table as it comes.
 */
import { group } from './store.ts';

/** `hold`: does something for as long as it is down. `press`: once. */
interface Action { readonly label: string; readonly kind: 'hold' | 'press'; readonly group: Group; readonly keys: readonly [string?, string?] }
export const GROUPS = ['Moving', 'Flying', 'Digging', 'World', 'Picture', 'Page'] as const;
type Group = typeof GROUPS[number];

export const ACTIONS = {
    forward: { label: 'Forwards', kind: 'hold', group: 'Moving', keys: ['KeyW', 'ArrowUp'] },
    back: { label: 'Backwards', kind: 'hold', group: 'Moving', keys: ['KeyS', 'ArrowDown'] },
    left: { label: 'To the left', kind: 'hold', group: 'Moving', keys: ['KeyA', 'ArrowLeft'] },
    right: { label: 'To the right', kind: 'hold', group: 'Moving', keys: ['KeyD', 'ArrowRight'] },
    fast: { label: 'Faster', kind: 'hold', group: 'Moving', keys: ['ShiftLeft', 'ShiftRight'] },
    walk: { label: 'Walk or fly', kind: 'press', group: 'Moving', keys: ['KeyF'] },
    up: { label: 'Up in flight, jump on foot', kind: 'hold', group: 'Flying', keys: ['Space'] },
    down: { label: 'Down in flight, kneel on foot', kind: 'hold', group: 'Flying', keys: ['KeyC'] },
    rollLeft: { label: 'Roll to the left', kind: 'hold', group: 'Flying', keys: ['KeyQ'] },
    rollRight: { label: 'Roll to the right', kind: 'hold', group: 'Flying', keys: ['KeyE'] },
    horizon: { label: 'Level the horizon', kind: 'press', group: 'Flying', keys: ['KeyG'] },
    flight: { label: 'Fly freely, or with a level horizon', kind: 'press', group: 'Flying', keys: ['KeyB'] },
    orbit: { label: 'Go to orbit', kind: 'press', group: 'Flying', keys: ['KeyO'] },
    home: { label: 'Back to the start', kind: 'press', group: 'Flying', keys: ['KeyR'] },
    unstick: { label: 'Free a stuck eye', kind: 'press', group: 'Flying', keys: ['KeyJ'] },
    spade: { label: 'Take the spade in hand, or put it away', kind: 'press', group: 'Digging', keys: ['KeyN'] },
    look: { label: 'Hold and move the mouse: looks round with the spade in hand, as the middle button does', kind: 'hold', group: 'Digging', keys: ['Backquote'] },
    dig: { label: 'Dig where the cursor is, as the left mouse button does', kind: 'hold', group: 'Digging', keys: ['Comma'] },
    build: { label: 'Heap up where the cursor is, as the right one does', kind: 'hold', group: 'Digging', keys: ['Period'] },
    takes: { label: 'Dig as hard as the ground is, soft ground alone, or everything', kind: 'press', group: 'Digging', keys: ['Slash'] },
    takeGround: { label: 'Dig what gives way', kind: 'press', group: 'Digging', keys: ['Digit1'] },
    takeSoft: { label: 'Dig soft ground only', kind: 'press', group: 'Digging', keys: ['Digit2'] },
    takeAll: { label: 'Dig everything', kind: 'press', group: 'Digging', keys: ['Digit3'] },
    loosen: { label: 'Break out a piece there, as a click with the middle one does', kind: 'press', group: 'Digging', keys: ['KeyM'] },
    undo: { label: 'Take the last of it back', kind: 'press', group: 'Digging', keys: ['KeyZ'] },
    redo: { label: 'And do it again', kind: 'press', group: 'Digging', keys: ['KeyP'] },
    sun: { label: 'Hold and move the mouse: drags the sun', kind: 'hold', group: 'World', keys: ['KeyL'] },
    day: { label: 'Let the day run', kind: 'press', group: 'World', keys: ['KeyT'] },
    year: { label: 'Let the year run', kind: 'press', group: 'World', keys: ['KeyY'] },
    shadows: { label: 'Shadows', kind: 'press', group: 'Picture', keys: ['KeyX'] },
    smooth: { label: 'Smooth over time', kind: 'press', group: 'Picture', keys: ['KeyU'] },
    lines: { label: 'Every pixel, or two thirds of the lines', kind: 'press', group: 'Picture', keys: ['KeyI'] },
    rate: { label: 'Frame rate in the corner', kind: 'press', group: 'Picture', keys: ['KeyV'] },
    panel: { label: 'Shut or open the panel', kind: 'press', group: 'Page', keys: ['KeyH'] },
    keys: { label: 'This list of keys', kind: 'press', group: 'Page', keys: ['KeyK'] },
} as const satisfies Record<string, Action>;
export type ActionName = keyof typeof ACTIONS;
export const NAMES = Object.keys(ACTIONS) as ActionName[];
export const actionOf = (name: ActionName): Action => ACTIONS[name];

/** The browser or the page needs these itself; and with Ctrl, Alt or the system's key held, a letter is the browser's (Ctrl + W shuts the page). */
const TAKEN = /^(Escape|Tab|Enter|NumpadEnter|ContextMenu|CapsLock|NumLock|ScrollLock|PrintScreen|Pause|F5|F11|F12|Control.*|Alt.*|Meta.*|OS.*|Fn.*|Browser.*|Media.*|Audio.*|Launch.*|Unidentified|)$/;
export const mayBeKey = (code: unknown): code is string => typeof code === 'string' && /^[A-Z][A-Za-z0-9]{0,23}$/.test(code) && !TAKEN.test(code);

type Pair = [string | null, string | null];
/** Whoever says "press Y" means the letter. A German keyboard has Y and Z the other way round, and there these two places change what they usually do. */
const swapped = (): boolean => called('KeyY') === 'Z' && called('KeyZ') === 'Y';
const usual = (name: ActionName): Pair => {
    const { keys } = actionOf(name), here = (code?: string): string | null => (!code ? null : !swapped() ? code : code === 'KeyY' ? 'KeyZ' : code === 'KeyZ' ? 'KeyY' : code);
    return [here(keys[0]), here(keys[1])];
};
/** What a table that was changed looks like when it is kept: only the actions whose keys are not the usual ones. */
export type KeptKeys = Partial<Record<ActionName, Pair>>;

export class Keys {
    private table = {} as Record<ActionName, Pair>;
    private does = new Map<string, ActionName>();
    /** What was chosen, as it was kept; and the usual keys it goes with (`swapped`). */
    private chosen: unknown;
    private swapped = swapped();
    /** Told after every change. */
    onChange: (() => void) | null = null;

    constructor(kept: unknown = null) { this.chosen = kept; this.take(kept); }

    /** Which action a key stands for. */
    of(code: string): ActionName | undefined { return this.does.get(code); }
    /** The keys of an action, or null in a place that has none. */
    keys(name: ActionName): readonly [string | null, string | null] { return this.table[name]; }
    /** The one to name on the page: whoever has given the first away may still have the second. */
    first(name: ActionName): string | null { const [a, b] = this.table[name]; return a ?? b; }

    /**
     * Gives a key to an action, in its first or second place. Had it another action, that one gets the key that comes free here, and is named in
     * the answer. A key that cannot be given is refused: then the table is as it was.
     */
    give(name: ActionName, place: 0 | 1, code: string): { given: boolean; from?: ActionName; swapped?: string | null } {
        if (!mayBeKey(code)) return { given: false };
        const owner = this.of(code), free = this.table[name][place];
        this.put(name, place, code);
        this.changes();
        return owner && owner !== name ? { given: true, from: owner, swapped: free } : { given: true };
    }

    /** The usual keys again: of one action, which takes them back from whoever has them, or of all. */
    reset(name?: ActionName): void {
        if (name) {
            usual(name).forEach((code, place) => { if (code) this.put(name, place as 0 | 1, code); else this.table[name][place] = null; });
            this.settle();
            // Whoever took a key from this one and has none now gets a usual one back, if nobody has it.
            for (const other of NAMES) if (!this.table[other].some(Boolean)) { this.table[other] = usual(other).map((c) => (c && !this.does.has(c) ? c : null)) as Pair; this.settle(); }
        } else this.take(null);
        this.changes();
    }
    private changes(): void { this.chosen = this.kept(); this.onChange?.(); }

    /** What is printed on the keys is known now, or is another: the usual keys go by it, and what was chosen stays. */
    follow(): void {
        if (this.swapped === swapped()) return;
        this.swapped = swapped();
        this.take(this.chosen);
    }

    get changed(): boolean { return Object.keys(this.kept()).length > 0; }
    isUsual(name: ActionName): boolean { const u = usual(name), t = this.table[name]; return u[0] === t[0] && u[1] === t[1]; }

    kept(): KeptKeys { return Object.fromEntries(NAMES.filter((n) => !this.isUsual(n)).map((n) => [n, [...this.table[n]]])); }

    /** From what was kept, whatever that is by now: what cannot be read is left out, and no key is held twice. */
    private take(kept: unknown): void {
        const from = kept && typeof kept === 'object' ? kept as Record<string, unknown> : {}, used = new Set<string>();
        const free = (code: unknown): string | null => { if (!mayBeKey(code) || used.has(code)) return null; used.add(code); return code; };
        // What a person chose goes first. An action that came later, with a usual key they have given away, has to do without.
        for (const name of NAMES) if (Array.isArray(from[name])) { const [a, b] = from[name] as unknown[]; this.table[name] = [free(a), free(b)]; }
        for (const name of NAMES) if (!Array.isArray(from[name])) { const [a, b] = usual(name); this.table[name] = [free(a), free(b)]; }
        this.settle();
        // Two actions with one key, or keys that are none: whoever is left without gets a usual one, if nobody has it.
        for (const name of NAMES) if (!this.table[name].some(Boolean) && (from[name] as unknown[] | undefined)?.some?.(Boolean)) {
            this.table[name] = usual(name).map((c) => (c && !this.does.has(c) ? c : null)) as Pair;
            this.settle();
        }
    }
    private put(name: ActionName, place: 0 | 1, code: string): void {
        const owner = this.of(code), free = this.table[name][place];
        // An action's own other key: the two change places. Another action's: that one gets what comes free here.
        if (owner) this.table[owner][this.table[owner][0] === code ? 0 : 1] = free;
        this.table[name][place] = code;
        this.settle();
    }
    private settle(): void {
        this.does = new Map(NAMES.flatMap((n) => this.table[n].flatMap((c) => (c ? [[c, n] as const] : []))));
    }
}

const WORDS: Readonly<Record<string, string>> = {
    ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192', Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Right shift',
    Backspace: 'Backspace', Delete: 'Del', Insert: 'Ins', Home: 'Home', End: 'End', PageUp: 'Page up', PageDown: 'Page down',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: '\'', Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', IntlBackslash: '\\',
    NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .',
};
/** What is printed on the keys: from the browser, and from the keys that were pressed. Until either has told, the names are those of an American keyboard. */
let layout: ReadonlyMap<string, string> = new Map();
/** The browser said what is printed on its keyboard. */
let told = false;
export function called(code: string | null): string {
    if (!code) return '';
    const own = layout.get(code);
    if (own?.trim()) return own.length === 1 ? own.toUpperCase() : own;
    return WORDS[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
}
/** Asks the browser. Chrome and Edge know; Firefox and Safari do not say. */
export async function hearLayout(): Promise<void> {
    const keyboard = (globalThis.navigator as { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } } | undefined)?.keyboard;
    try {
        const heard = await keyboard?.getLayoutMap?.();
        if (heard?.size) { layout = heard; told = true; }
    } catch { /* a page in a frame may not ask: the letters are learned */ }
}

/** Where a letter may be printed. */
const LETTERED = [...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`),
    'Semicolon', 'Quote', 'BracketLeft', 'BracketRight', 'Comma', 'Period', 'Slash', 'Backslash', 'IntlBackslash', 'Backquote', 'Minus', 'Equal'];

/**
 * A key was pressed, and this came of it: a single letter without Ctrl, Alt or Shift is what is printed there. Then it is printed nowhere else, so the place it was
 * thought to be at gets what was thought to be here: one key pressed on a German keyboard tells both Y and Z. True: something is called otherwise now.
 */
export function learn({ code, key, ctrlKey, metaKey, altKey, shiftKey }: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
    if (ctrlKey || metaKey || altKey || shiftKey || !LETTERED.includes(code) || !/^\p{Script=Latin}$/u.test(key)) return false;
    const letter = key.toUpperCase(), before = called(code), other = LETTERED.find((place) => called(place) === letter);
    if (before === letter) return false;
    layout = new Map([...layout, ...(other ? [[other, before] as const] : []), [code, letter]]);
    return true;
}
/** What was learned, to be kept: nothing where the browser says it by itself. */
export const learned = (): Readonly<Record<string, string>> | undefined => (told ? undefined : Object.fromEntries(layout));
/** And what was kept, whatever that is by now. */
export function recall(kept: unknown): void {
    if (!told) layout = new Map(Object.entries(group(kept)).filter((pair): pair is [string, string] => LETTERED.includes(pair[0]) && typeof pair[1] === 'string' && /^\S$/u.test(pair[1])));
}
