// WHY: a single map on the sphere. A place has the same climate and
// geology whether reached on foot, from orbit or by the travel wheel.
// atlas.ts supplies the seed and the directions above.

fn region(up: vec3f, centre: vec3f) -> f32 {
    if (!EARTHLIKE) { return 0.0; }
    let d = up-centre;
    return 1.0-smoothstep(REGION.x,REGION.y,dot(d,d));
}
fn basin(up: vec3f) -> f32 {
    return max(region(up,SITE_LAKE),region(up,SITE_FEN));
}
fn lowland(up: vec3f) -> f32 {
    let flat = max(max(region(up,SITE_SAVANNA),region(up,SITE_DUNES)),max(region(up,SITE_LAGOON),basin(up)));
    return max(flat,0.70*max(region(up,SITE_TUNDRA),region(up,SITE_SNOW)));
}

// The Earth's own ground. Cells of 65 to 2 km are set to the map outright, a cell at a time at most, or a hull could miss them. Finer ones take
// their hills from the noise, as strong as the map says (`steepness`).
// A splat misses the ground by up to a tenth of its cell. While cells are kilometres wide that is deeper than the North Sea, so floors are held
// lower and shores higher than they are (`held`); the first level that is not set takes that back.
const LAST_SET = 7u;
fn shore_push(there: f32, h: f32) -> f32 { return max(0.12*h*clamp(there/40.0,-1.0,0.0),-3000.0)+min(0.12*h,260.0)*clamp(there/40.0,0.0,1.0); }
fn earth_ground(s: Spot, value: f32, level: u32, h: f32) -> f32 {
    if (level<2u || level>LAST_SET+1u) { return value; }
    let there = earth_height(normalize(metres(s)),h);
    if (level>LAST_SET) { return value+shore_push(there,2.0*h)/h; }
    let target_ = (altitude(s)-h*h/(3.0*RADIUS)-there-shore_push(there,h))/h;
    return value+clamp(target_-value,-0.95,0.95);
}

// How far towards the poles a place is, 0 to 1, by its climate: the Gulf Stream moves Skye south, Siberia lies farther north than its latitude.
fn poleward(up: vec3f) -> f32 {
    if (!MAPPED) { return abs(up.y); }
    return sqrt(max(0.0,27.0-earth_climate(up).y)/36.0);
}

// The numbers every rule of src/world/rules.ts and flora.ts asks for: warmth of the year and of the warmest month at this height, and rain as
// far as plants feel it. `dry` comes from `arid_at` or `moisture`, `y` is metres above the sea.
struct Climate { warm: f32, summer: f32, rain: f32 }
fn climate_of(up: vec3f, y: f32, dry: f32) -> Climate {
    let cooler = 0.0065*max(0.0,y);
    let rain = mix(1500.0,60.0,dry);
    if (MAPPED) {
        let c = earth_climate(up);
        return Climate(c.y-cooler,c.z-cooler,rain);
    }
    // Mean of the year at the sea for a latitude. The special places have weather of their own.
    let north = abs(up.y);
    var warm = 27.0-36.0*north*north-cooler;
    warm = mix(warm,min(warm,-5.0),max(region(up,SITE_TUNDRA),region(up,SITE_SNOW)));
    return Climate(warm,warm+3.0+14.0*north,rain);
}
// Closed forest of the wet tropics, 0 to 1. Not round the home beach, which is a clearing.
fn closed_by(c: Climate, up: vec3f) -> f32 {
    if (!MAPPED) { return 0.0; }
    return smoothstep(RULE_CLOSED_WARM.x,RULE_CLOSED_WARM.y,c.warm)*smoothstep(RULE_CLOSED_RAIN.x,RULE_CLOSED_RAIN.y,c.rain)*(1.0-region(up,BANK_UP));
}
// How much of the ground trees may take.
fn trees_by(c: Climate) -> f32 {
    let hot = smoothstep(RULE_TREES_HOT.x,RULE_TREES_HOT.y,c.rain);
    if (!MAPPED) { return hot; }
    let cool = smoothstep(RULE_TREES_COOL.x,RULE_TREES_COOL.y,c.rain);
    return mix(cool,hot,smoothstep(RULE_COOL.x,RULE_COOL.y,c.warm))*smoothstep(RULE_TREES_SUMMER.x,RULE_TREES_SUMMER.y,c.summer);
}
// And grass: on the blades and in the colour of the hills beyond them.
fn grass_by(c: Climate, up: vec3f) -> f32 {
    let wet = smoothstep(RULE_GRASS_RAIN.x,RULE_GRASS_RAIN.y,c.rain);
    if (!MAPPED) { return wet; }
    return wet*smoothstep(RULE_GRASS_SUMMER.x,RULE_GRASS_SUMMER.y,c.summer)*mix(1.0,RULE_CLOSED_GRASS,closed_by(c,up));
}

// Continents must already be in the field when an orbital view stops
// refining. Shorter waves roughen the margins of the large plates.
fn continents(s: Spot) -> f32 {
    let plate = noise_in(s,30u,477u)+0.40*noise_in(s,28u,478u)+0.21*noise_in(s,26u,479u)
        +0.10*noise_in(s,25u,480u)+0.05*noise_in(s,24u,481u);
    return mix(-3650.0,590.0,smoothstep(-0.18,0.20,plate));
}

// x is the distance upstream, y the distance north. Keep the centre,
// tangent and half width together so the current follows every bend.
fn channel(r: vec4f, x: f32) -> vec3f {
    let phase = x*vec3f(0.0016,0.0063,0.019)+r.w*vec3f(1,-2,1);
    let s = sin(phase);
    let c = cos(phase);
    return vec3f(dot(s,vec3f(169,35,5)),dot(c,vec3f(0.2704,0.2205,0.095)),r.z*(1.0+0.19*s.y+0.11*c.z));
}

fn lake_level(up: vec3f) -> f32 {
    if (!EARTHLIKE) { return 0.0; }
    let lake = select(SITE_LAKE,SITE_FEN,up.y<0.0);
    let d = (up-lake)*RADIUS;
    if (dot(d,d)>102000.0*102000.0) { return 0.0; }
    let r = select(HIGHLAND,LOWLAND,up.y<0.0);
    let west = normalize(cross(lake,vec3f(0,1,0)));
    return (r.x+r.y*max(0.0,dot(d,west)-20000.0))*(1.0-smoothstep(46000.0,102000.0,length(d)));
}

// Cut the valley while the hills are still coarse. Narrow it to the
// wetted cross section only as the grid can resolve the channel. At
// the mouth only remove land, leaving the deeper lake floor intact.
fn river_bed(s: Spot, lake: vec3f, value: f32, h: f32) -> f32 {
    let root = vec3i(lake*(RADIUS/STEP));
    let delta = vec3f(s.at-root)*STEP+s.rest;
    let west = normalize(cross(lake,vec3f(0,1,0)));
    let north = cross(west,lake);
    let flat = delta-lake*dot(delta,lake);
    let x = dot(flat,west);
    let y = dot(flat,north);
    let span = max(2100.0,h*5.5);
    if (x<8800.0 || x>38200.0 || abs(y)>span+220.0) { return value; }
    let r = select(HIGHLAND,LOWLAND,lake.y<0.0);
    let course = channel(r,x);
    let across = y-course.x;
    let width = course.z*(1.0+0.87*(1.0-smoothstep(13500.0,18600.0,x)));
    let bank = abs(across)-width;
    let depth = select(3.1,1.85,lake.y<0.0)*(1.0+0.19*sin(0.028*x+r.w));
    let gravel = noise_in(Spot(root,flat),15u,619u);
    let cross_ = across/width;
    let bed = depth*min(0.0,cross_*cross_-1.0)*(1.0+0.58*cross_*course.y);
    // The short variations in slope belong to the banks. Extending
    // them all the way up the valley makes parallel rows of cones.
    let rise = clamp(bank,0.0,960.0);
    let hills = noise_in(Spot(root,flat),18u,620u);
    let local = 1.0-smoothstep(45.0,320.0,rise);
    let floodplain = rise*(0.137+mix(0.116*hills,0.07*gravel+0.055*course.y*sign(across),local));
    let high = r.x+r.y*max(0.0,x-20000.0)+bed+floodplain;
    let carved = (altitude(s)-h*h/(3.0*RADIUS)-high)/h;
    let target_ = mix(max(value,carved),carved,smoothstep(17000.0,21300.0,x));
    let t = smoothstep(8800.0,12800.0,x)*(1.0-smoothstep(35500.0,38200.0,x))
        *(1.0-smoothstep(0.28*span,span,abs(across)));
    return value+t*clamp(target_-value,-0.95,0.95);
}

// Regional landmark blend weight and band-limited elevation for seeded worlds (`!MAPPED`) across levels 2..6,
// keeping coarse octaves damped inside regional plateaus and matching sphere-curvature bias at every level so
// coastlines never jump or cut square brick steps when level 6 opens.
fn landmark_weight(up: vec3f) -> f32 {
    if (!EARTHLIKE || MAPPED) { return 0.0; }
    let plain = max(region(up,SITE_SAVANNA),region(up,SITE_DUNES));
    let rim = basin(up);
    let beach = max(region(up,BANK_UP),max(region(up,SITE_LAGOON),region(up,SITE_BASALT)));
    let cold = max(region(up,SITE_TUNDRA),region(up,SITE_SNOW));
    return max(max(plain,rim),max(beach,cold));
}

fn landmark_height(s: Spot, up: vec3f, level: u32) -> f32 {
    let r = select(select(relief_2(s), relief_4(s), level >= 3u), relief_at(s), level >= 5u);
    let warp = noise_in(s, 24u, 539u) * smoothstep(2.0, 4.0, f32(level));
    let rim = basin(up);
    let beach = max(region(up,BANK_UP),max(region(up,SITE_LAGOON),region(up,SITE_BASALT)));
    let cold = max(region(up,SITE_TUNDRA),region(up,SITE_SNOW));
    var height = 440.0 + 180.0 * warp;
    if (cold > 0.0) { height = 190.0 + 155.0 * warp + 0.072 * lift(r); }
    if (rim > 0.0) {
        let centre = select(SITE_LAKE,SITE_FEN,up.y<0.0);
        let d = (up-centre)*RADIUS;
        let east = normalize(cross(vec3f(0,1,0),centre));
        let radius = length(vec2f(dot(d,east),1.54*dot(d,cross(centre,east))));
        let bowl = select(smoothstep(0.0, 52000.0, radius), smoothstep(8500.0, 39000.0, radius + 4200.0 * warp), level >= 4u);
        height = select(HIGHLAND.x,LOWLAND.x,up.y<0.0) - 160.0 + 660.0 * bowl + 55.0 * warp;
    }
    if (beach > 0.0) {
        let centre = select(select(SITE_LAGOON,SITE_BASALT,up.y>0.0),BANK_UP,region(up,BANK_UP)>0.0);
        let east = normalize(cross(vec3f(0,1,0),centre));
        let inland = dot(up-centre,east)*RADIUS;
        let span = max(35000.0, 1.3 * cell_size(level));
        height = 800.0 * tanh(inland / span) + 108.0 * warp + lift(r);
    }
    return height;
}

// Blend in basins and banks across levels 2..6 (and mapped lake floors at level 6).
fn landmarks(s: Spot, ground: f32, level: u32, h: f32) -> f32 {
    if (!EARTHLIKE) { return ground; }
    let up = normalize(metres(s));
    if (MAPPED) {
        if (level != LIFTED) { return ground; }
        // The map does not hold the floor of a lake. Everything else is as it says.
        let centre = select(SITE_LAKE,SITE_FEN,up.y<0.0);
        let d = (up-centre)*RADIUS;
        let weight = 1.0-smoothstep(42000.0,86000.0,length(d));
        if (weight<=0.0) { return ground; }
        let deep = select(BASINS.xy,BASINS.zw,up.y<0.0);
        let warp = noise_in(s,24u,539u);
        let east = normalize(cross(vec3f(0,1,0),centre));
        let radius = length(vec2f(dot(d,east),1.54*dot(d,cross(centre,east))));
        let height = select(HIGHLAND.x,LOWLAND.x,up.y<0.0)-deep.x+(deep.x+deep.y)*(smoothstep(8500.0,39000.0,radius+4200.0*warp)+0.08*warp);
        return mix(ground,(altitude(s)-height)/h,weight);
    }
    let w = landmark_weight(up);
    if (level == 2u) {
        let base_2 = ground - (continents(s) + lift(relief_2(s))) / h;
        if (w <= 0.0) { return base_2; }
        let target_2 = (altitude(s) - h * h / (3.0 * RADIUS) - landmark_height(s, up, 2u)) / h;
        return mix(base_2, target_2, w);
    }
    var v = ground;
    if (level == 4u) { v -= (1.0 - w) * (lift(relief_4(s)) - lift(relief_2(s))) / h; }
    if (w <= 0.0) { return v; }
    let now_h = landmark_height(s, up, level);
    if (level == LIFTED && w >= 0.9999) { return (altitude(s) - now_h) / h; }
    let prev_h = landmark_height(s, up, level - 1u);
    let bias_fix = select(0.0, h * h / (3.0 * RADIUS), level == LIFTED);
    return v - w * (now_h - prev_h - bias_fix) / h;
}

// Heat and available moisture change continuously across latitude, rain
// belts, high ground and the windward and dry provinces.
fn moisture(up: vec3f, rain: f32) -> f32 {
    if (MAPPED) {
        let real = mix(mix(earth_climate(up).x,1.0,region(up,SITE_DUNES)),0.16,region(up,BANK_UP));
        return real*(1.0-max(basin(up),max(region(up,SITE_BASALT),region(up,SITE_LAGOON))));
    }
    let a = abs(up.y);
    let belt = smoothstep(0.08,0.41,a)*(1.0-smoothstep(0.52,0.76,a));
    var dry = mix(rain,clamp(0.18+0.43*belt+0.63*(rain-0.5),0.0,1.0),f32(EARTHLIKE));
    dry = mix(dry,0.55,region(up,SITE_SAVANNA));
    dry = mix(dry,1.0,region(up,SITE_DUNES));
    dry = mix(dry,0.16,region(up,BANK_UP));
    return dry*(1.0-max(max(basin(up),region(up,SITE_TUNDRA)),max(region(up,SITE_BASALT),region(up,SITE_LAGOON))));
}

// x iron sand, y volcanic rock, z warm limestone, w cold granite
fn minerals(up: vec3f, dry: f32, high: f32) -> vec4f {
    let extent = f32(EARTHLIKE)*(1.0-region(up,BANK_UP));
    if (MAPPED) {
        // No map of rocks yet: tan where it is dry, red in the sea of sand, pale on the reef, dark on Skye, grey in the cold.
        let rust = max(region(up,SITE_DUNES),0.36*extent*smoothstep(0.45,0.95,dry));
        let dark = region(up,SITE_BASALT)*(1.0-rust);
        return vec4f(rust,dark,region(up,SITE_LAGOON)*(1.0-dark),extent*smoothstep(0.69,0.95,poleward(up)+high*0.000065)*(1.0-dark));
    }
    let cold = max(region(up,SITE_TUNDRA),extent*smoothstep(0.69,0.88,abs(up.y)+high*0.000065));
    let dark = max(region(up,SITE_BASALT),extent*(1.0-region(up,SITE_LAGOON))*smoothstep(0.72,0.98,sin(18.0*up.x+7.0*up.y)*cos(14.0*up.z-6.0*up.y)));
    let reef = max(region(up,SITE_LAGOON),extent*(1.0-smoothstep(0.07,0.34,abs(up.y)))*(1.0-dry));
    let rust = max(region(up,SITE_DUNES),extent*smoothstep(0.24,0.82,dry));
    return vec4f(rust,dark*(1.0-rust),reef*(1.0-dark),cold*(1.0-dark));
}
fn stone_colour(m: vec4f) -> vec3f {
    var colour = mix(vec3f(1),vec3f(1.34,0.64,0.38),m.x);
    colour = mix(colour,vec3f(0.18,0.206,0.245),m.y);
    colour = mix(colour,vec3f(1.49,1.52,1.43),m.z);
    return mix(colour,vec3f(0.79,0.89,1.02),m.w);
}
fn dune_wave(s: Spot) -> f32 {
    let p = vec3f(s.at & vec3i(65535))*STEP+s.rest;
    let phase = dot(p,vec3f(2,1,0))*(6.2831853/256.0)+3.4*noise_in(s,16u,882u)+0.68*noise_in(s,14u,738u);
    return sin(phase)+0.26*sin(2.0*phase+0.65);
}

// Loose grains cover the flats. Rock is exposed again at steep angles.
fn sediment(up: vec3f, high: f32) -> f32 {
    let strand = 1.0-smoothstep(2.5,9.0,abs(high));
    return max(region(up,SITE_DUNES),strand*max(region(up,SITE_LAGOON),region(up,SITE_BASALT)));
}

// A shallow shelf where each travel route meets water. Pin only the long
// waves at the landing. The smaller octaves still shape each seeded shore.
// Move a weight by at most a cell so the parent hull remains conservative.
fn shelf_at(s: Spot, value: f32, h: f32) -> f32 {
    let up = normalize(metres(s));
    var site = BANK_UP;
    let home = select((up.x<0.0),(dot(up,BANK_UP)>0.99),MAPPED);
    if (!home) {
        site = select(SITE_LAGOON,SITE_BASALT,up.y>0.0);
        if (basin(up)>0.0) {
            let lake = select(SITE_LAKE,SITE_FEN,up.y<0.0);
            if (dot(up-lake,cross(lake,vec3f(0,1,0)))>0.0) {
                return river_bed(s,lake,value,h);
            }
            site = normalize(lake+normalize(cross(vec3f(0,1,0),lake))*(17000.0/RADIUS));
        }
    }
    let radius = max(mix(480.0,1680.0,basin(up)),6.0*h);
    if (length(up-site)*RADIUS > radius+8.0) { return value; }
    // The origin can be rounded once. The separation between adjacent
    // lattice points must stay exact, even on a coast facing a pole.
    let root = select(vec3i(site*(RADIUS/STEP)),BANK_ROOT,home);
    let delta = vec3f(s.at-root)*STEP+s.rest;
    let d = delta-site*dot(delta,site);
    let away = length(d);
    let east = normalize(cross(vec3f(0,1,0),site));
    let lava = region(up,SITE_BASALT);
    let lake = basin(up);
    let tropical = region(up,SITE_LAGOON);
    let slope = 0.091+0.104*lava-0.034*tropical+0.024*lake;
    let dir = select(east*slope,BANK_X*0.09-BANK_Z*0.153,home);
    let bight = smoothstep(18.0,106.0,away);
    let shore = dot(d,dir)+select(1.55,0.0,home);
    // Let the coast turn and break up on the way out to sea. Sheltered
    // lagoons have low banks, exposed volcanic ridges rise sharply.
    // Sample one profile along each vertical. Sampling through the
    // column instead can create a second shelf hanging above the bay.
    let coast = Spot(root,d);
    let crags = noise_in(coast,18u,851u)+0.29*noise_in(coast,16u,852u)+0.08*noise_in(coast,14u,881u);
    let across = dot(d,cross(site,normalize(dir)));
    let spit = (1.0-lake)*(1.0-tropical)*smoothstep(42.0,240.0,away);
    let promontory = 0.13*spit*smoothstep(-0.15,0.45,crags);
    let bend = (0.125+0.052*lava-0.055*tropical)*(crags+0.26*sin(across*0.012));
    var high = lake_level(up)+shore+bight*min(away,255.0)*(bend+promontory);
    if (lake>0.0) {
        // A broken ridge rising out of the lake beyond the shallows.
        // Low islands in the marsh, higher rocky outcrops in the north.
        let marsh = up.y<0.0;
        let along = dot(d,east);
        let a = vec2f(along+255.0,across-205.0)/vec2f(86,146);
        let b = vec2f(along+484.0,across+16.0)/vec2f(131,92);
        let c = vec2f(along+382.0,across-499.0)/vec2f(115,227);
        let ridge = min(min(length(a),length(b)),length(c));
        let relief = 1.0-ridge+0.51*crags+0.12*sin(0.036*across);
        let islets = lake_level(up)+select(18.0,5.2,marsh)*relief;
        high = mix(high,max(high,islets),smoothstep(65.0,156.0,away));
    }

    let t = 1.0-smoothstep(radius*0.4,radius,away);
    let target_ = (altitude(s)-h*h/(3.0*RADIUS)-high)/h;
    return value+t*clamp(target_-value,-0.95,0.95);
}
