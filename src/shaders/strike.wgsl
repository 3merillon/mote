//! uses field curve forest march
// WHY: where a stone from the sky will meet the ground, and how the land lies round there. The ground exists only on the card, so the host asks for it, once as a stone comes into sight and once more shortly before it
// is down: src/gpu/strikes.ts. Eight threads follow the same stone, and then each looks down on the land from its own side of the place.

struct Strike {
    from_ : vec3f, wide : f32,      // where it comes from, as seen from the eye, and how far from the place the land is looked at, metres
    way   : vec3f, last : f32,      // where it flies, one long, and how far at most
    up    : vec3f,                  // off the ground there
    side  : vec3f, far : f32,       // the first of the eight lies this way, and the others go on towards cross(up, side). And how far off the land is looked at once more, metres
}
@group(0) @binding(3) var<storage, read> strikes : array<Strike>;
// Of each thread: how far off the stone meets the ground, below zero if it never does, and how much higher the land is on that side, `wide` away and `far` away, metres.
@group(0) @binding(4) var<storage, read_write> lands : array<vec4f>;

const SIDES = 8u;
const OVER = 1.5;           // so many times as far as it is away the land is looked down on from, and as deep
// The parent's field is near enough, as it is for a foot.
const TRUSTS = true;
const TALLEST = 0.0;
const PATIENCE = 700u;
fn exact(leaf: Leaf, p: vec3f) -> vec4f { return coarse(leaf, p); }

@compute @workgroup_size(8)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let s = strikes[group.x];
    var at = s.from_;
    var way = s.way;
    var last = s.last;
    var land = vec4f(-1.0, 0.0, 0.0, 0.0);
    let angle = 6.2831853 * f32(i) / f32(SIDES);
    let aside = cos(angle) * s.side + sin(angle) * cross(s.up, s.side);
    var place = at;
    var down = 0.0;
    // One place where the ray is followed, for it is long.
    for (var turn = 0u; turn < 3u; turn++) {
        let hit = march(at, way, 0.0, last, 1.0);
        if (turn == 0u) {
            if (hit.t < 0.0) { break; }
            land.x = hit.t;
            place += way * hit.t;
            way = -s.up;
        } else { land[turn] = down - select(2.0 * down, hit.t, hit.t >= 0.0); }
        let out = select(s.far, s.wide, turn == 0u);
        down = OVER * out;
        at = place + down * s.up + out * aside;
        last = 2.0 * down;
    }
    lands[group.x * SIDES + i] = land;
}
