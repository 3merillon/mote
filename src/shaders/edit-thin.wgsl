//! uses field edits edit-table
// WHY: a place that was dug and filled a thousand times holds a thousand shapes, and of most of them nothing is left to see: later ones went over them, though none did alone (that is asked in edit-tidy.wgsl).
// Here each is asked whether the later ones together cover it. If they do that is written down beside its number, `UNTIL`, and nobody asks for it any more: the ground stays as it is. It is thrown out
// only once none of those that cover it can be taken back.
//
// That one is covered by others that are covered themselves does no harm: whatever covers those covers it too. So all can be asked at the same time. A run asks some of the shapes of some of the crowded
// cells, in time that no frame notices: `pick`, then `judge`.

@group(0) @binding(0) var<uniform> E : Edits;
@group(0) @binding(1) var<storage, read> shapes : array<Edit>;
@group(0) @binding(2) var<storage, read_write> filed : array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> crowded : array<atomic<u32>>;    // how many cells this run looks at, and which

fn word(i: u32) -> u32 { return atomicLoad(&filed[i]); }

const AT_ONCE = 16u;            // cells in a run
const SHARES = 32u;             // shapes asked in each of them
const ALL    = PARTS * IN_CELL;
const THREADS = 64u;            // each takes some parts of a cell

@compute @workgroup_size(THREADS)
fn pick(@builtin(global_invocation_id) id: vec3u) {
    if (id.x > E.cells) { return; }
    let cell = cell_from(id.x);
    if (word(cell) == 0u || (word(cell + 4u) >> 8u) != THIN_FROM || word(cell + 1u) == 0u) { return; }
    let sets = word(TOLD_CROWD) / AT_ONCE + 1u;
    if (((id.x * 0x9e3779b1u) >> 8u) % sets != E.turn % sets) { return; }
    let k = atomicAdd(&crowded[0], 1u);
    if (k < AT_ONCE) { atomicStore(&crowded[1u + k], id.x); }
}

var<workgroup> numbers : array<u32, ALL>;       // of the cell, by part and place, NONE where there is none that does anything
var<workgroup> parts : atomic<u32>;
var<workgroup> over : array<u32, ALL>;          // the later ones that touch the one that is asked about
var<workgroup> count : atomic<u32>;
var<workgroup> until : atomic<u32>;             // one more than the last that is needed to cover it. NONE: some of it is covered by none of them
var<workgroup> told : u32;

const T = 0.12;                 // of its radius: no place on its face lies further from the nearest that is asked about

@compute @workgroup_size(THREADS)
fn judge(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) l: u32) {
    let slot = group.x;
    if (l == 0u) { told = atomicLoad(&crowded[0]); }
    if (slot >= workgroupUniformLoad(&told)) { return; }
    let one = cell_from(atomicLoad(&crowded[1u + slot]));
    let level = word(one + 4u) & 255u;
    let at = vec3i(vec3u(word(one + 5u), word(one + 6u), word(one + 7u)));
    for (var part = l; part < PARTS; part += THREADS) {
        let cell = find_cell(at, level, part);
        var here = 0u;
        if (cell != NONE) { here = held_in(cell); }
        for (var i = 0u; i < IN_CELL; i++) { numbers[part * IN_CELL + i] = NONE; if (i < here) { numbers[part * IN_CELL + i] = live_in(cell, i, E.shown); } }
        if (here > 0u) { atomicMax(&parts, part + 1u); }
    }
    workgroupBarrier();
    let sets = word(TOLD_CROWD) / AT_ONCE + 1u;
    let mine = (group.y + SHARES * (E.turn / sets)) % (IN_CELL * max(atomicLoad(&parts), 1u));
    let n = numbers[mine];
    let there = n != NONE;
    var s : Edit;
    if (there) {
        s = shapes[n];
        for (var i = l; i < ALL; i += THREADS) {
            let k = numbers[i];
            if (k <= n || k == NONE) { continue; }
            // One that begins further down leaves the ground of the levels before that as it was: the bricks there would lose the hole.
            if (first_of(shapes[k]) > first_of(s) || !outdoes(shapes[k], s) || apart(s, shapes[k])) { continue; }
            over[atomicAdd(&count, 1u)] = k;
        }
    }
    workgroupBarrier();
    let asked = there && atomicLoad(&count) != 0u;
    if (asked) { ask(s, at, level, l); }
    workgroupBarrier();
    if (l != 0u || !asked || atomicLoad(&until) == NONE) { return; }
    atomicStore(&filed[find_cell(at, level, mine / IN_CELL) + UNTIL + mine % IN_CELL], atomicLoad(&until));
}

// Goes over the places in a shape that lie in this cell, and says so where one is not covered.
fn ask(s: Edit, at: vec3i, level: u32, l: u32) {
    let long = length(s.to);
    let broad = max(s.radius, s.end);
    let rounds = ENDS + select(0u, ENDS + u32(ceil(long / (0.15 * broad))), long > 0.0);
    let middle = corner_of(at, level) + (1 << (ROOT_BITS - 1u - level));
    // As far as a brick there hears of it, for its colour too: where none of its face was near, a cell let go of it at once.
    let reach = (FIELD_HALF + TAKES_TO) * cell_size(level) + (T + LENDS) * broad;
    let along = s.to / max(long, 1e-6);
    let aside = normalize(cross(along, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(along.z) < 0.7)));
    for (var round = 0u; round < rounds; round++) {
        if (atomicLoad(&until) == NONE) { return; }
        // A place in it: which way from its axis, how far out as a part of its radius, and where on the axis.
        var way : vec3f;
        var out = 1.0;
        var t = 0.0;
        if (round < 2u * ENDS) {
            // Round either end: 400 on the face, then some within, evenly spread by the golden angle.
            t = f32(round / ENDS);
            var i = (round % ENDS) * THREADS + l;
            var all_ = 400u;
            if (i >= 400u) { i -= 400u; all_ = 88u; out = 0.66; if (i >= 88u) { i -= 88u; all_ = 24u; out = 0.33; } }
            let up = 1.0 - (2.0 * f32(i) + 1.0) / f32(all_);
            let turn = 2.39996323 * f32(i);
            way = vec3f(sqrt(1.0 - up * up) * vec2f(cos(turn), sin(turn)), up);
        } else {
            // Then rings along it.
            t = (f32(round - 2u * ENDS) + 0.5) / f32(rounds - 2u * ENDS);
            var turn = (f32(l) + 0.5 * f32(round & 1u)) / 42.0;
            if (l >= 42u) { turn = (f32(l) - 42.0) / 15.0; out = 0.66; if (l >= 57u) { turn = (f32(l) - 57.0) / 7.0; out = 0.33; } }
            way = cos(6.2831853 * turn) * aside + sin(6.2831853 * turn) * cross(along, aside);
        }
        let thick = mix(s.radius, s.end, t);
        var off = t * s.to + way * thick * out;
        if (out == 1.0) { for (var k = 0u; k < 2u; k++) { off -= way * outside(s, off, broad, 0.0).x; } }     // where its lumps are
        let p = from_end(s, middle) - off;
        if (any(abs(p) > vec3f(reach))) { continue; }
        let under = select(-outside(s, off, thick, 0.0).x, 0.0, out == 1.0);
        atomicMax(&until, covered(s, off, way, out, thick, under, cell_size(level)));
    }
}
const ENDS = 8u;                // rounds of all threads for the places round one end

// Do the two not touch each other?
fn apart(a: Edit, b: Edit) -> bool {
    let gap = length(from_end(a, b.at) + 0.5 * (b.to - a.to));
    return gap > (max(a.radius, a.end) + max(b.radius, b.end)) * 1.5 + 0.5 * (length(a.to) + length(b.to));
}
// Does any of the others hold this place, and all that lies closer to it than to the next one that is asked about? One more than its number, or NONE.
// `under`: how deep in this one it lies, metres. Only ground softer than that part of what the hardest keeps was taken out so far in, and where both go by the same layers the other has to take no more.
// `h`: the largest cell it is seen in there. What it lends the ground outside it has to be taken back too.
fn covered(s: Edit, off: vec3f, way: vec3f, out: f32, thick: f32, under: f32, h: f32) -> u32 {
    let kept = hold_of(s) * thick;
    let mine = widens(s);
    let soft = select(clamp(under / max(kept, 1e-6), 0.0, 1.0), 1.0, kept <= 0.0);
    let all_ = atomicLoad(&count);
    for (var i = 0u; i < all_; i++) {
        let other = shapes[over[i]];
        let from_ = off + from_end(other, s.at);
        let axis = axis_from(other, from_);
        let far = length(axis.xyz);
        let more = takes_back(axis.w, h);
        // Where both faces look the same way the other one goes on as this one does, unless it is smaller and turns away sooner. The more they differ the deeper in it must lie.
        let face = axis.xyz / max(far, 1e-6);
        let tilt = mine + widens(other) + select(1.0, length(face - dot(face, way) * way), out == 1.0 && dot(face, way) > 0.0);
        if (outside(other, from_, thick, 0.0).x + hold_of(other) * axis.w * select(1.0, soft, layers_of(s) == layers_of(other)) + more < -T * (tilt + 0.5 * T * max(thick / axis.w - 1.0, 0.0)) * thick) { return over[i] + 1u; }
    }
    return NONE;
}
