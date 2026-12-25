// WHY: the worlds made from a seed have no maps. Nothing calls these: each caller asks MAPPED first, which is a constant.
fn earth_height(up: vec3f, h: f32) -> f32 { return 0.0; }
fn earth_rough(up: vec3f) -> f32 { return 0.0; }
fn earth_climate(up: vec3f) -> vec3f { return vec3f(0.0); }
