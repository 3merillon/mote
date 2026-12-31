/**
 * WHY: what somebody dug is still there when they come back, if they ask for that. Usually nobody does, and then nothing is written, read or waited for: every visit begins with whole ground.
 * It can be a million shapes, 48 bytes each, so it lies in the browser's store for large things and not with the settings (store.ts).
 * That store may be shut, full or gone, and then the world is only changed for as long as the page is open. Nothing here ever keeps the page from starting.
 *
 * There is one world in there and any number of pages, so every writing leaves a mark of its own. A page writes only over the world that its own goes on from: the one it read, or wrote last. Without that a page that had been
 * open since yesterday, with whole ground, wiped out what had been dug in another one since.
 *
 * And it lies there in parts. A page that goes can still write, but the browser fetches a large value from it only afterwards, when it is gone: of 1 MB in one value nothing was left 12 times out of 12, in parts all of it was
 * there each time. A part that is the same as before is not written again, so one more hole in a world of a million costs no more than the first.
 */
import type { Kept } from './pieces.ts';
import { SHAPE_BYTES } from './shapes.ts';

const PLACE = 'mote', SHELF = 'ground', KEY = 'edits', MARK = 'mark', VERSION = 1;
const PART = 640 * SHAPE_BYTES;  // bytes at most in one value: Chrome 159 fetches those over 64 KB later, and the rocks that lie about go in the first one too
/** The marks of a store with nothing in it, and of a world that has none. */
const NOTHING = 'nothing', NO_MARK = 'no mark';
const PATIENCE = 1500;          // ms it is waited for once all else is there, at most
const REST = 700;               // ms without a change before it is written down,
const LONGEST = 10000;          // and so many after the first that is not, for somebody may dig without a rest

/** It stays open once somebody asked for it: a page that goes has no time to open it. */
let store: IDBDatabase | null = null, opening: Promise<IDBDatabase> | null = null;
function opened(): Promise<IDBDatabase> {
    if (store) return Promise.resolve(store);
    opening ??= new Promise<IDBDatabase>((done, fail) => {
        const asked = indexedDB.open(PLACE, 1);
        asked.onupgradeneeded = () => { asked.result.createObjectStore(SHELF); };
        asked.onsuccess = () => {
            const it = asked.result, gone = (): void => { if (store === it) store = null; };
            it.onclose = gone;
            it.onversionchange = () => { gone(); it.close(); };
            store = it;
            done(it);
        };
        asked.onerror = () => fail(asked.error ?? new Error('shut'));
        asked.onblocked = () => fail(new Error('blocked'));
    }).finally(() => { opening = null; });
    return opening;
}
/** Only then is it written: a full disk is told of at the end. */
const ended = (all: IDBTransaction): Promise<void> => new Promise((done, fail) => {
    all.oncomplete = () => done();
    all.onerror = all.onabort = () => fail(all.error ?? new Error('shut'));
});
/** Asks for the mark of what is there, and does something about it before anybody else can. */
function marked(shelf: IDBObjectStore, then: (mark: string) => void): void {
    const there = shelf.getKey(KEY), mark = shelf.get(MARK);
    mark.onsuccess = () => then(there.result === undefined ? NOTHING : typeof mark.result === 'string' ? mark.result : NO_MARK);
}
/** The parts after the first, from one on. */
const parts = (from: number): IDBKeyRange => IDBKeyRange.bound([KEY, from], [KEY, Infinity]);
function empty(shelf: IDBObjectStore): void { shelf.delete(KEY); shelf.delete(parts(1)); shelf.delete(MARK); }
/** Is this part the same in both? */
function same(a: ArrayBuffer, b: ArrayBuffer, from: number): boolean {
    const long = Math.min(PART, a.byteLength - from);
    if (long !== Math.min(PART, b.byteLength - from)) return false;
    const one = new Uint32Array(a, from, long / 4), two = new Uint32Array(b, from, long / 4);
    for (let k = 0; k < one.length; k++) if (one[k] !== two[k]) return false;
    return true;
}
/** `last`: what is in the store for certain. Null if nobody can say, and then all of it is written. */
function put(shelf: IDBObjectStore, { bytes, pieces }: Written, mark: string, last: ArrayBuffer | null): void {
    if (mark === NOTHING) { empty(shelf); return; }
    const more = Math.max(0, Math.ceil(bytes.byteLength / PART) - 1);
    for (let k = 1; k <= more; k++) if (!last || !same(bytes, last, k * PART)) shelf.put(bytes.slice(k * PART, (k + 1) * PART), [KEY, k]);
    if (!last || last.byteLength > bytes.byteLength) shelf.delete(parts(more + 1));
    shelf.put({ version: VERSION, bytes: bytes.slice(0, PART), more, pieces }, KEY);
    shelf.put(mark, MARK);
}
/** All parts one behind the other again, or null if one is missing or not what it should be. */
function joined(first: unknown, more: unknown, rest: readonly unknown[]): ArrayBuffer | null {
    const all = [first, ...rest];
    if ((more ?? 0) !== rest.length || !all.every((part): part is ArrayBuffer => part instanceof ArrayBuffer && part.byteLength % SHAPE_BYTES === 0)) return null;
    if (all.slice(0, -1).some((part) => part.byteLength !== PART)) return null;
    if (all.length === 1) return all[0]!;
    const bytes = new Uint8Array(all.reduce((n, part) => n + part.byteLength, 0));
    all.forEach((part, k) => bytes.set(new Uint8Array(part), k * PART));
    return bytes.buffer;
}
const markOf = (world: Written): string => (world.bytes.byteLength === 0 ? NOTHING : Array.from(crypto.getRandomValues(new Uint32Array(4)), (v) => v.toString(36)).join('-'));

/** What is written down: all shapes one behind the other, and the pieces that lie about. */
export interface Written { readonly bytes: ArrayBuffer; readonly pieces: readonly Kept[] }
/** What was kept, or null if there is nothing, and by what to know it again. */
export interface Found { readonly world: Written | null; readonly mark: string }

/**
 * What was kept; and `unknown` if nobody can say: the store did not answer, or what is in it is of another version. Then it must not be written over, and one bite would do that.
 * `after`: what the start waits for anyway. The pieces are not looked at here: `soundPiece`.
 */
export async function keptEdits(after: Promise<unknown> = Promise.resolve()): Promise<Found | 'unknown'> {
    const late = after.catch(() => undefined).then(() => new Promise<'late'>((done) => { setTimeout(done, PATIENCE, 'late'); }));
    const look = async (): Promise<{ record: unknown; rest: readonly unknown[]; mark: string }> => {
        const all = (await opened()).transaction(SHELF), shelf = all.objectStore(SHELF), record = shelf.get(KEY), rest = shelf.getAll(parts(1));
        let mark = NOTHING;
        marked(shelf, (it) => { mark = it; });
        await ended(all);
        return { record: record.result as unknown, rest: rest.result, mark };
    };
    try {
        const it = await Promise.race([look(), late]);
        if (it === 'late') return 'unknown';
        const { mark } = it, record = it.record as { version?: unknown; bytes?: unknown; more?: unknown; pieces?: unknown } | undefined;
        if (record === undefined) return { world: null, mark };
        const bytes = record.version === VERSION ? joined(record.bytes, record.more, it.rest) : null;
        if (!bytes) return 'unknown';
        return { world: bytes.byteLength === 0 ? null : { bytes, pieces: Array.isArray(record.pieces) ? record.pieces as Kept[] : [] }, mark };
    } catch { return 'unknown'; }
}

/** Why nothing is written down though somebody asked for it. What is there could not be read, or this visit does not show it, or another page has written since. */
export type Shut = '' | 'unread' | 'hidden' | 'other';

/** Writes it down a moment after the last change, one time for all, and now and then while there is no last one. */
export class EditKeeper {
    private timer: ReturnType<typeof setTimeout> | undefined;
    private since = 0;
    /** The mark of the world in the store that the one in the picture goes on from. Null while nothing is written down: what is there from another time stays as it is then. */
    private from: { mark: string } | null = null;
    /** The last one of these. */
    private was: { mark: string } | null = null;
    /** So many changes there were, and of these so many are in the store. */
    private changes = 0;
    private safe = 0;
    /** The shapes that are in the store, as this page wrote them. Null if it has not yet. */
    private last: ArrayBuffer | null = null;
    private readonly running = new Set<IDBTransaction>();
    /** By it all pages hear at once that one of them has written. */
    private others: BroadcastChannel | null = null;
    /** While it is on, what is written down stays as it is: the world is another for a moment (src/bench), and whoever leaves then finds their own again. */
    rests = false;
    /** It stays so until somebody makes the world whole. */
    shut: Shut = '';
    /** Did the last writing fail? The store may be shut, or full. */
    fails = false;
    private readonly written: () => Written;
    constructor(written: () => Written) { this.written = written; }

    get on(): boolean { return this.from !== null; }
    /** Is there a change that is not in the store yet, and will be? */
    get waiting(): boolean { return this.on && !this.rests && this.shut === '' && this.changes !== this.safe; }

    /** Does the world in the picture go on from the one with this mark, though it was not written down for a while? */
    knows(mark: string): boolean { return this.was?.mark === mark; }
    /** From now on the world is written down, over the one that has this mark. */
    join(mark: string, shut: Shut = ''): void {
        this.from = { mark };
        this.was = shut ? null : this.from;
        this.shut = shut;
        this.fails = false;
        this.safe = this.changes;
        this.last = null;
        if (this.others || typeof BroadcastChannel === 'undefined') return;
        this.others = new BroadcastChannel(`${PLACE} ${SHELF}`);
        this.others.onmessage = ({ data }) => { if (this.from && this.shut === '' && data !== this.from.mark) this.shut = 'other'; };
    }
    /** And from now on it is not. What was changed until then still is. */
    leave(): void {
        void this.now();
        this.from = this.last = null;
        this.shut = '';
    }

    changed(): void {
        if (!this.on || this.rests) return;
        this.changes++;
        if (this.shut) return;
        const now = performance.now();
        if (this.timer === undefined) this.since = now;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => { void this.now(); }, Math.min(REST, Math.max(0, this.since + LONGEST - now)));
    }
    private still(): void { clearTimeout(this.timer); this.timer = undefined; }

    /** Without waiting any longer, if there is anything new. */
    async now(): Promise<void> {
        this.still();
        const { from, changes } = this;
        if (!from || !this.waiting) return;
        const world = this.written(), mark = markOf(world);
        let theirs = false, all: IDBTransaction | null = null;
        try {
            all = (store ?? await opened()).transaction(SHELF, 'readwrite');
            this.running.add(all);
            const shelf = all.objectStore(SHELF);
            marked(shelf, (it) => { if (it === from.mark) put(shelf, world, mark, this.running.size === 1 ? this.last : null); else theirs = true; });
            await ended(all);
            if (!theirs) this.done(from, mark, changes, world.bytes); else if (this.from === from) this.shut = 'other';
        } catch { this.fails = true; }
        if (all) this.running.delete(all);
    }
    /**
     * The page is going, and none of its programs may run again: nothing can be asked any more, only one thing be said. Whether another page has written since is known without asking (`others`).
     * `more`: something has changed that nobody has told of, for it still rolls.
     */
    leaves(more: boolean): void {
        if (more && this.on && !this.rests) this.changes++;
        const { from, changes } = this;
        if (!from || !this.waiting || !store) return;
        this.still();
        this.safe = changes;
        const failed = (): void => { this.fails = true; this.changes++; };
        // One that waits for an answer will never hear it, and would only stand in the way. What has come of it nobody can say.
        const sure = this.running.size === 0 ? this.last : null;
        for (const all of this.running) { try { all.abort(); } catch { /* it is over already */ } }
        try {
            const world = this.written(), mark = markOf(world), all = store.transaction(SHELF, 'readwrite');
            put(all.objectStore(SHELF), world, mark, sure);
            // Without this it would end only once the page has heard that all of it went well, and be thrown away with the page.
            all.commit?.();
            ended(all).then(() => this.done(from, mark, changes, world.bytes), failed);
        } catch { failed(); }
    }
    private done(from: { mark: string }, mark: string, changes: number, bytes: ArrayBuffer | null): void {
        from.mark = mark;
        if (this.from === from) this.last = bytes;
        this.safe = Math.max(this.safe, changes);
        this.fails = false;
        this.others?.postMessage(mark);
    }

    /**
     * Somebody has confirmed that all of it goes, what is written down too, and whether or not anything is written down on this visit. False if it is still there: the store would not, or another page has written since and
     * nobody was told of that yet.
     */
    async whole(): Promise<boolean> {
        this.still();
        const { from, changes } = this, told = !from || this.shut !== '';
        let theirs = false;
        try {
            const all = (await opened()).transaction(SHELF, 'readwrite'), shelf = all.objectStore(SHELF);
            marked(shelf, (mark) => { if (told || mark === from!.mark) empty(shelf); else theirs = true; });
            await ended(all);
        } catch { this.fails = true; return false; }
        if (theirs) { this.shut = 'other'; return false; }
        this.shut = '';
        if (from) this.done(from, NOTHING, changes, null);
        else if (typeof BroadcastChannel !== 'undefined') { const others = new BroadcastChannel(`${PLACE} ${SHELF}`); others.postMessage(NOTHING); others.close(); }
        this.fails = false;
        return true;
    }
    /** Nothing is written down any more, and nothing will be: the page begins again as on the first visit. */
    async clear(): Promise<void> {
        this.rests = true;
        this.shut ||= 'hidden';
        await Promise.race([this.whole(), new Promise((done) => { setTimeout(done, PATIENCE); })]);
    }
}
