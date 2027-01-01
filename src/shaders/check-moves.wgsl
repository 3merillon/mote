//! uses field edits forest stones layers ruins wood firm
// WHY: for `npm run check` only. A brick looks for the face of a hole as far from where its own level has it as the finer levels can still move that (`still_moves`, edits.wgsl), and where it finds none there no finer brick is
// made. So that number has to be true for every place of every shape, whatever hard ground, lumps and beds do together. Here places in and round a shape are asked at every level that works it in: where one level still has rock
// and a finer one has air, how far off did the first one have the face?

struct Tally { asked : atomic<u32>, moved : atomic<u32>, beyond : atomic<u32>, worst : atomic<u32>, by : atomic<u32>, level : atomic<u32> }   // `worst` and `level`: thousandths of a cell more than was allowed, and which shape
@group(0) @binding(0) var<storage, read> some : array<Edit>;
@group(0) @binding(1) var<storage, read_write> tally : Tally;
@group(0) @binding(3) var<storage, read> lists : array<List>;       // stones.wgsl and forest.wgsl name these two
@group(0) @binding(5) var<uniform> F : Frame;

override MORE : f32 = 1.35;     // cells: `BAND`, emit.wgsl. So much further a brick looks for whatever else comes
const PLACES = 4096u;           // round each shape
const LEVELS = 24u;
const FAR = 8.3e6;              // metres from the middle of the world: further out there are no places

var<private> seed_ : u32;
fn throw_() -> f32 { seed_ = hash(seed_); return unit(seed_); }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.y >= arrayLength(&some) || id.x >= PLACES) { return; }
    let s = some[id.y];
    seed_ = hash(id.x * 7919u + id.y * 104729u + 13u);
    // Evenly from as deep in it as hard ground can keep its face to as far out as its lumps go.
    let t = throw_();
    let up = 2.0 * throw_() - 1.0;
    let turn = 6.2831853 * throw_();
    let way = vec3f(sqrt(max(0.0, 1.0 - up * up)) * vec2f(cos(turn), sin(turn)), up);
    let aside = select(way, normalize(way - dot(way, s.to) / max(dot(s.to, s.to), 1e-9) * s.to + 1e-6), t > 0.02 && t < 0.98 && dot(s.to, s.to) > 0.0);
    let off = t * s.to + aside * mix(s.radius, s.end, t) * (1.05 + rough_of(s) - throw_() * (0.1 + 2.0 * rough_of(s) + hold_of(s)));
    if (any(abs(metres(Spot(s.at, off))) > vec3f(FAR))) { return; }
    let at = s.at + vec3i(round(off / STEP));
    let from_ = from_end(s, at);
    // From the finest level up: `air` is how deep in the air any finer one has it, metres.
    var last = done_at(s);
    if (grows_back(at, WOOD_TO)) { last = max(last, WOOD_TO); }
    // The face of the land may be nearer than that of the shape: loose soil goes far beyond the rest of a hole, and there finer bricks are made for the land.
    let deep = under_ground(s, from_);
    if (deep <= 0.0) { return; }
    var air = -1e9;
    for (var level = last; level >= first_of(s); level--) {
        let h = cell_size(level);
        let d = dug_from(s, at, from_, level);
        atomicAdd(&tally.asked, 1u);
        if (d >= 0.0 && air > 0.0) {
            atomicAdd(&tally.moved, 1u);
            let more = min(d, select(deep, 1e9, is_solid(s))) / h - still_moves(s, level) - MORE;
            if (more > 0.0) {
                atomicAdd(&tally.beyond, 1u);
                let much = u32(min(1000.0 * more, 1e9));
                if (atomicMax(&tally.worst, much) < much) { atomicStore(&tally.by, id.y); atomicStore(&tally.level, level); }
            }
        }
        air = max(air, -d);
        if (level == 0u) { break; }
    }
}
