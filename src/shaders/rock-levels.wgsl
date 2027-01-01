// WHY: at which levels rock is broken, and into what. The shape of it is made in blocks.wgsl and bands.wgsl; but who only has to know whether a level does it at all should not carry those along (footings.wgsl).
const BLOCKS_FROM = 14u;       // so far that all sizes are counted alike; but the largest, of 80 m, is no size of block any more: one level makes the walls and benches of a mountainside in its place (bands.wgsl)
const GREAT_AT = 13u;           // three levels, each for beds a quarter as thick as those before it: the cliffs of a range, which are seen from 8 km off; the bands of a mountainside; and the low walls of hills
const BANDS_AT = 15u;
const LOW_AT = 17u;
fn makes_bands(level: u32) -> bool { return level == GREAT_AT || level == BANDS_AT || level == LOW_AT; }
const BLOCKS_TO = 28u;
fn block_level(level: u32) -> i32 { return select(-1, i32((max(level, BLOCKS_FROM) - BLOCKS_FROM) / 2u), level == GREAT_AT || (level >= BANDS_AT && level <= BLOCKS_TO)); }
