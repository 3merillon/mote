//! uses sun-map
// WHY: keeps the table of the sun's view. `sort` goes through all of it once a frame: places whose tile lies out of reach by now get the one that is in reach, tiles that nobody needed for a while give their
// slot back, and those that are needed and not there, or not as they should be, go on a list. `give` finds a slot for each on that list. Once they are drawn `under` keeps those on it over which something hangs
// so high that it hides what else throws a shadow there, and gives them a second slot. `seal` writes down what the shading looks up (sun.wgsl).

@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var<uniform> levels : array<SunLevel, SUN_MAPS>;
@group(0) @binding(2) var<storage, read_write> tiles : array<SunTile>;
@group(0) @binding(3) var<storage, read_write> jobs : array<SunJob>;
@group(0) @binding(4) var<storage, read_write> work : SunWork;
@group(0) @binding(5) var<storage, read_write> spare : array<u32>;             // the slots nobody has: the first `work.free` of these
@group(0) @binding(6) var<storage, read_write> sizes : SunSizes;
@group(0) @binding(7) var table : texture_storage_2d_array<rg32uint, write>;
@group(0) @binding(8) var<uniform> stirred : SunStirred;

// Before all else, with one thread: what the frame before left, and how long a tile is kept that nobody asks for. In a full store not for long.
@compute @workgroup_size(1)
fn begin() {
    atomicStore(&work.jobs, 0u);
    atomicStore(&work.drawn, 0u);
    atomicStore(&work.batches, 0u);
    atomicStore(&work.lost, 0u);
    atomicStore(&work.under, 0u);
    let free = atomicLoad(&work.free);
    work.patience = select(select(4u, 30u, free > i32(SUN_SLOTS / 8u)), 240u, free > i32(SUN_SLOTS / 3u));
}

// Is anything of a ball on a tile, or on its rim?
fn touches(level: u32, tile: vec2i, ball: vec4f) -> bool {
    let m = levels[level];
    let middle = on_sun(m, ball.xyz).xy;
    let near = clamp(middle, vec2f(tile * SUN_TILE - SUN_RIM), vec2f((tile + 1) * SUN_TILE + SUN_RIM));
    return distance(near, middle) < ball.w / m.texel;
}
// Does a tile have anything of the world on it, or of what somebody may have put round it?
const WORLD_REACH = 8.4e6;              // metres
fn over_world(level: u32, tile: vec2i) -> bool { return touches(level, tile, vec4f(F.middle, WORLD_REACH)); }

// Texels: so much higher than it must a tile's roof is laid, for the eye moves on, and other places come into the picture. One that is too high by more is laid anew when there is time.
const ROOF_OVER = 256;
const ROOF_WASTE = 768;
const NOWHERE = 0x7fffffff;
const FRAMES = 0xffffffu;               // so many a tile counts, over and over
// How high something reached when it was drawn, in texels from the step of then: as its word has it.
fn top_of(word: u32) -> f32 { return (f32((word >> 21u) * 32u) - SUN_MIDDLE) / SUN_FINE; }
fn free_slot(word: u32) { if ((word & SUN_HAS) != 0u) { spare[atomicAdd(&work.free, 1)] = word & SUN_SLOT; } }

// Does something so high hide what else throws its shadow on the lowest places of a tile? What lies nearer than the level counts for in full has all the weight there is, and so what is under it makes no difference.
fn hangs(high: f32, low: i32) -> bool { return low < NOWHERE && high > f32(low) * SUN_ROW + sun_far(F.sun_wide); }

@compute @workgroup_size(64)
fn sort(@builtin(global_invocation_id) id: vec3u) {
    let e = id.x;
    let level = e / SUN_ENTRIES;
    if (level >= SUN_MAPS) { return; }
    // Most of the table is empty, and nobody asks for it.
    var asked = atomicLoad(&tiles[e].asked);
    let looked = (asked >> 8u) == (F.turn & FRAMES);
    if (!looked && tiles[e].word == 0u && tiles[e].job == NO_JOB && level % SUN_LEVELS != SUN_WHOLE) { return; }
    tiles[e].job = NO_JOB;
    if (levels[level].used == 0u) {
        // Its side is done with, all at once.
        free_slot(tiles[e].word);
        free_slot(tiles[e].under);
        tiles[e].word = 0u;
        tiles[e].under = 0u;
        return;
    }
    let here = vec2i(vec2u(e, e / u32(SUN_WINDOW)) & vec2u(u32(SUN_WINDOW) - 1u));
    let corner = levels[level].tile - vec2i(SUN_WINDOW / 2);
    let at = corner + ((here - corner) & vec2i(SUN_WINDOW - 1));
    var word = tiles[e].word;
    var stale = atomicLoad(&tiles[e].stale);
    let kept = level % SUN_LEVELS == SUN_WHOLE && F.great_count > 0u && over_world(level, at - levels[level].tile);
    if (kept && !looked) { asked = asks(F.turn, 0.0); atomicStore(&tiles[e].asked, asked); }
    let wanted = looked || kept;
    if (any(tiles[e].at != at) || levels[level].old != 0u) {
        tiles[e].at = at;
        word &= ~SUN_SHOWN;
        stale = PRESSES;
    }
    if (abs(steps_over(word, levels[level].step)) > 1.0) { stale = PRESSES; }
    if ((word & SUN_SHOWN) != 0u && stale != PRESSES) {
        for (var k = 0u; k < 6u; k++) { if (stirred.balls[k].w > 0.0 && touches(level, at - levels[level].tile, stirred.balls[k])) { stale = PRESSES; } }
    }
    // How high it has to reach, from the eye's step of depth. The level that has all of the world on it, and the one after it, reach as high as they can.
    var roof = i32(SUN_TOP);
    var low = NOWHERE;
    var high = 0;
    if (looked && level % SUN_LEVELS < SUN_WHOLE) {
        low = -row_of(atomicLoad(&tiles[e].low));
        high = row_of(asked);
        roof = min(roof, (row_of(asked) + 1) * i32(SUN_ROW) + i32(ceil(2.0 * sun_far(F.sun_wide))));
        let moved = steps_over(word, levels[level].step) * SUN_STEP;
        let reaches = tiles[e].roof + i32(moved);
        if (roof > reaches) { stale = PRESSES; } else if (roof + ROOF_WASTE < reaches) { stale = max(stale, WAITS); }
        // Lower or higher places are in the picture now than when it was drawn, and something hangs high over them.
        let below = tiles[e].under;
        let row = i32((below & SUN_LOWEST) >> 16u) - 128 + i32(moved / SUN_ROW);
        let upto = i32(below >> 24u) - 128 + i32(moved / SUN_ROW);
        if (((below & SUN_SOUGHT) == 0u || ((below & SUN_SHOWN) == 0u && low + 1 < row) || abs(high - upto) > 1) && hangs(top_of(word) + moved, low)) { stale = max(stale, WAITS); }
        roof = min(roof + ROOF_OVER, i32(SUN_TOP));
    }
    if (wanted) {
        let turn = (F.turn + u32(here.x + 2 * here.y) + level) % TURNS == 0u;
        if (stale == PRESSES || (stale == WAITS && turn) || (word & SUN_SHOWN) == 0u) {
            let n = atomicAdd(&work.jobs, 1u);
            if (n < SUN_JOBS) { jobs[n].entry = e; jobs[n].roof = roof; jobs[n].low = low; jobs[n].high = high; } else { atomicAdd(&work.lost, 1u); }
        }
    } else if ((word & SUN_HAS) != 0u && ((word & SUN_SHOWN) == 0u || ((F.turn - (asked >> 8u)) & FRAMES) > work.patience)) {
        free_slot(word);
        word = 0u;
    }
    // The layer under it goes with it, or where it was drawn and there was nothing.
    if ((tiles[e].under & SUN_HAS) != 0u && (word == 0u || (tiles[e].under & SUN_SHOWN) == 0u)) { free_slot(tiles[e].under); tiles[e].under &= SUN_SOUGHT | SUN_LOWEST | SUN_HIGHEST; }
    atomicStore(&tiles[e].stale, stale);
    tiles[e].word = word;
    if ((word & SUN_HAS) != 0u) { atomicOr(&work.kept, 1u << (level % SUN_LEVELS)); }
}

@compute @workgroup_size(64)
fn give(@builtin(global_invocation_id) id: vec3u) {
    let n = id.x;
    if (n >= min(atomicLoad(&work.jobs), SUN_JOBS)) { return; }
    let e = jobs[n].entry;
    let level = e / SUN_ENTRIES;
    var slot = tiles[e].word & SUN_SLOT;
    if ((tiles[e].word & SUN_HAS) == 0u) {
        let left = atomicSub(&work.free, 1);
        if (left <= 0) {
            atomicAdd(&work.free, 1);
            atomicAdd(&work.lost, 1u);
            jobs[n].level = NO_JOB;
            return;
        }
        slot = spare[left - 1];
    }
    jobs[n].at = tiles[e].at;
    jobs[n].level = level;
    jobs[n].step = levels[level].step;
    jobs[n].slot = slot;
    atomicStore(&jobs[n].top, 0u);
    tiles[e].word = slot | SUN_HAS | SUN_SHOWN | (levels[level].step << 13u);
    tiles[e].job = n;
    tiles[e].roof = jobs[n].roof;
    atomicStore(&tiles[e].stale, 0u);
    atomicOr(&work.drawn, 1u << (level % SUN_LEVELS));
    atomicOr(&work.kept, 1u << (level % SUN_LEVELS));
}

@compute @workgroup_size(1)
fn finish() {
    let n = min(atomicLoad(&work.jobs), SUN_JOBS);
    sizes.wipe = vec4u(64u, n, 1u, 0u);
    sizes.lay = vec4u(256u, n, 1u, 0u);
    sizes.cut = vec4u(select(0u, (F.pages + 63u) / 64u, n > 0u), 1u, 1u, 0u);
    atomicStore(&work.held, atomicLoad(&work.kept));
    atomicStore(&work.kept, 0u);
}

// Between the two drawings. The list stays as it is, and those that need no second layer are struck off it.
@compute @workgroup_size(64)
fn under(@builtin(global_invocation_id) id: vec3u) {
    let n = id.x;
    if (n >= min(atomicLoad(&work.jobs), SUN_JOBS) || jobs[n].level == NO_JOB) { return; }
    let e = jobs[n].entry;
    let top = atomicLoad(&jobs[n].top);
    tiles[e].word = (tiles[e].word & 0x1fffffu) | (min((top + 31u) / 32u, 2047u) << 21u);
    let sought = SUN_SOUGHT | (u32(clamp(jobs[n].low + 128, 0, 255)) << 16u) | (u32(clamp(jobs[n].high + 128, 0, 255)) << 24u);
    var below = tiles[e].under & (SUN_SLOT | SUN_HAS);
    var draws = hangs(top_of(tiles[e].word), jobs[n].low);
    if (draws) {
        below |= sought;
        if ((below & SUN_HAS) == 0u) {
            let left = atomicSub(&work.free, 1);
            if (left <= 0) { atomicAdd(&work.free, 1); draws = false; } else { below = spare[left - 1] | SUN_HAS | sought; }
        }
    }
    if (draws) {
        jobs[n].over = jobs[n].slot;
        jobs[n].slot = below & SUN_SLOT;
        atomicStore(&jobs[n].top, 0u);
        atomicAdd(&work.under, 1u);
    } else {
        jobs[n].level = NO_JOB;
        tiles[e].job = NO_JOB;
    }
    tiles[e].under = below;
}
@compute @workgroup_size(1)
fn again() {
    let n = select(0u, min(atomicLoad(&work.jobs), SUN_JOBS), atomicLoad(&work.under) > 0u);
    sizes.wipe = vec4u(64u, n, 1u, 0u);
    sizes.lay = vec4u(256u, n, 1u, 0u);
    sizes.cut = vec4u(select(0u, (F.pages + 63u) / 64u, n > 0u), 1u, 1u, 0u);
    atomicStore(&work.batches, 0u);
}

// Between one ground and the next: each has the list of batches for itself.
@compute @workgroup_size(1)
fn next() { atomicStore(&work.batches, 0u); }

// Does anything in the layer under a tile throw a shadow that is looked up there? As a rule it is only the ground itself, on which the shadow falls. On the levels after the first a thing counts from half of the stretch on. On
// the first all of it does, and a tile that lies no further from the eye than this is the first for somebody.
fn matters(level: u32, tile: vec2i, low: i32, top: f32) -> bool {
    if (top < -4095.0) { return false; }
    let m = levels[level];
    let away = vec3f((vec2f(tile - m.tile) + 0.5) * f32(SUN_TILE) - m.rest, f32(low) * SUN_ROW - m.depth);
    return top > f32(low) * SUN_ROW + 0.5 * sun_far(F.sun_wide) || length(away) < 2.0 * F.focal / m.grain + f32(SUN_TILE);
}

@compute @workgroup_size(8, 8)
fn seal(@builtin(global_invocation_id) id: vec3u) {
    let e = id.z * SUN_ENTRIES + id.y * u32(SUN_WINDOW) + id.x;
    let job = tiles[e].job;
    // Those that are still on the list have been drawn a second time. Was there anything?
    if (job != NO_JOB && matters(id.z, tiles[e].at, jobs[job].low, (f32(atomicLoad(&jobs[job].top)) - SUN_MIDDLE) / SUN_FINE)) { tiles[e].under |= SUN_SHOWN; }
    let word = select(0u, tiles[e].word, (tiles[e].word & SUN_SHOWN) != 0u);
    textureStore(table, id.xy, id.z, vec4u(word, select(0u, tiles[e].under, word != 0u && (tiles[e].under & SUN_SHOWN) != 0u), 0u, 0u));
}
