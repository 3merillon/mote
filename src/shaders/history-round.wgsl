// WHY: the driver's store to a half texture can differ from its half packing.
// One pixel at startup decides whether the temporal mean needs rounding.
@group(0) @binding(0) var<uniform> probe: vec4f;
@group(0) @binding(1) var output: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(1)
fn main() {
    textureStore(output, vec2u(0), probe);
}
