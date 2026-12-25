/** WHY: one repeatable seed for the field, geography and travel destinations.
 * Keep the seed in the URL so copying it or reloading returns to this planet. */
import type { Vec3 } from '../camera.ts';
import { placeOf, turned } from './earth.ts';

const query = new URLSearchParams(globalThis.location?.search);
export const classic = query.get('world') === 'classic';
/** The real Earth, from maps: earth.ts. */
export const mapped = query.get('world') === 'earth';
export const planet = classic ? 'Classic' : mapped ? 'Earth' : query.get('seed')?.trim() || 'Peregrine';

function numberOf(text: string) {
    let n = 2166136261;
    for (const c of new TextEncoder().encode(text)) n = Math.imul(n ^ c, 16777619);
    return n >>> 0;
}
export const worldSeed = classic ? 0 : numberOf(planet) || 1;

export function nextWorld(name?: string) {
    const next = new URL(location.href);
    for (const key of ['world', 'cloth', 'meadow', 'biome', 'scene', 'water']) next.searchParams.delete(key);
    next.searchParams.set('seed', name?.trim() || crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36));
    location.href = next.href;
}

/** Loads the page again, on the real Earth. */
export function visitEarth() {
    const next = new URL(location.href);
    for (const key of ['seed', 'cloth', 'meadow', 'biome', 'scene', 'water']) next.searchParams.delete(key);
    next.searchParams.set('world', 'earth');
    location.href = next.href;
}

// Keep the climatic belts plausible and the destinations on the sunlit
// side in the afternoon. Move their centres with the rest of the terrain.
function site(id: string, lat: number, lon: number, title: string, description: string) {
    if (mapped) { const { up, east } = placeOf(lat, lon); return { id, title, description, centre: up, east }; }
    const n = numberOf(planet + '/' + id);
    const a = ((lat + ((n % 997) / 997 - 0.5) * 6) * Math.PI) / 180;
    const b = ((lon + ((Math.floor(n / 997) % 991) / 991 - 0.5) * 9) * Math.PI) / 180;
    const centre: Vec3 = [Math.cos(a) * Math.cos(b), Math.sin(a), Math.cos(a) * Math.sin(b)];
    const east: Vec3 = [Math.sin(b), 0, -Math.cos(b)];
    return { id, title, description, centre, east };
}

// On the Earth the same grounds lie where they are found. The two shores must have the land to the east, the lakes a river from the west.
export const sites = mapped ? [
    site('lagoon', -22.70, 113.67, 'Ningaloo Reef', 'Western Australia: limestone and pale sand'),
    site('basalt', 57.28, -6.46, 'Talisker Bay', 'Isle of Skye: black sand and basalt columns'),
    site('lake', 60.86, 14.80, 'Siljan', 'Dalarna, Sweden: clear water and sedges'),
    site('fen', -28.55, -57.15, 'Iberá', 'Corrientes, Argentina: reeds and silty water'),
    site('savanna', -2.43, 34.82, 'Serengeti', 'Tanzania: golden bunchgrass'),
    site('dunes', 20.0, 52.0, 'Rub al Khali', 'Arabia: the largest sea of sand'),
    site('tundra', 65.5, -98.0, 'Barren Grounds', 'Nunavut, Canada: short grass and cold granite'),
    site('snow', 72.58, -38.46, 'Greenland', 'The top of the ice sheet, 3,200 m up'),
    site('amazon', -3.10, -60.60, 'Amazon', 'Brazil: forest to the horizon'),
    site('alps', 46.60, 8.05, 'Alps', 'Switzerland: the Bernese Oberland'),
    site('himalaya', 27.80, 86.72, 'Himalaya', 'Nepal: below Everest'),
    site('taiga', 61.5, 101.0, 'Taiga', 'Middle Siberia: pine and birch'),
    site('steppe', 46.0, 113.4, 'Steppe', 'Eastern Mongolia: open grass'),
] : [
    site('lagoon', -6, -64, 'Lagoon', 'Limestone and pale sand'),
    site('basalt', 48, -6, 'Lava coast', 'Black sand and fractured basalt'),
    site('lake', 44, -45, 'Highland lake', 'Clear water and sedges'),
    site('fen', -21, -38, 'Reed lake', 'Tall reeds and silty water'),
    site('savanna', 9, -85, 'Savanna', 'Golden bunchgrass'),
    site('dunes', 27, -55, 'Dunes', 'Windblown iron sand'),
    site('tundra', 60, -76, 'Tundra', 'Short grass and cold granite'),
    site('snow', 75, -52, 'Snowfield', 'Ridges of wind-packed snow'),
];
export type Site = (typeof sites)[number];
// Survey each inlet in metres west and north of its lake. The last
// stretch opens out on the lake floor, where its gradient becomes zero.
const radius = 6371000;
const dot = (a: Vec3, b: Vec3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const smooth = (a: number, b: number, x: number) => {
    const t = Math.max(0,Math.min(1,(x-a)/(b-a)));
    return t*t*(3-2*t);
};
function inlet(id: string, level: number, grade: number, width: number) {
    const { centre, east } = sites.find(s => s.id===id)!;
    const west = east.map(x => -x) as Vec3;
    const north = centre.map((_, i) => centre[(i+1)%3]! * east[(i+2)%3]! - centre[(i+2)%3]! * east[(i+1)%3]!) as Vec3;
    const phase = (numberOf(planet+'/river/'+id) % 6283) * 0.001;
    return { centre, west, north, level, grade, width, phase };
}
const highland = inlet('lake',mapped ? 161 : 168,0.0012,20);
const lowland = inlet('fen',mapped ? 65 : 32,0.00042,11);
/** How deep the lakes are and how high the land around them rises: Siljan and the Iberá marshes, metres. */
const basins = mapped ? [130, 190, 14, 16] : [160, 500, 160, 500];

// Keep the bank landing and swimmer in step with channel() in biome.wgsl.
function channel(r: typeof highland, x: number) {
    const a = x*0.0016+r.phase, b = x*0.0063-2*r.phase, c = x*0.019+r.phase;
    const bend = 169*Math.sin(a)+35*Math.sin(b)+5*Math.sin(c);
    const tangent = 0.2704*Math.cos(a)+0.2205*Math.cos(b)+0.095*Math.cos(c);
    const width = r.width*(1+0.19*Math.sin(b)+0.11*Math.cos(c));
    return { bend, tangent, width };
}

function bank(r: typeof highland, id: string, title: string, description: string) {
    const x = 26500;
    const { bend, width } = channel(r,x);
    const p = r.centre.map((v,i) => v*radius+x*r.west[i]!+(bend+width+(id==='creek' ? 22 : 9))*r.north[i]!);
    return { id, title, description, centre: p.map(v => v/Math.hypot(...p)) as Vec3, east: r.north };
}
sites.push(bank(highland,'river',mapped ? 'Österdalälven' : 'Highland river',mapped ? 'The river into Siljan, its bends made here' : 'Fast bends above the lake'),
           bank(lowland,'creek','Marsh creek','Slow water through reeds'));

function catchment(up: Vec3, tide: number) {
    const r = up[1]<0 ? lowland : highland;
    const delta = up.map((v,i) => (v-r.centre[i]!)*radius) as Vec3;
    const weight = classic ? 0 : 1-smooth(46000,102000,Math.hypot(...delta));
    const x = dot(delta,r.west), y = dot(delta,r.north);
    const fall = r.grade*Math.max(0,x-20000);
    const level = tide+weight*(r.level+fall-tide);
    const gradient = r.west.map(v => x>20000 ? weight*r.grade*v : 0) as Vec3;
    const stream = weight*smooth(14200,19000,x)*(1-smooth(34500,35900,x));
    const drift: Vec3 = [0,0,0];
    if (stream>0) {
        const {bend,width,tangent} = channel(r,x);
        const cross = (y-bend)/width;
        const speed = stream*(r===highland ? 1.32 : 0.49)*r.width/width*Math.max(0,1-cross*cross);
        for (let i=0;i<3;i++) drift[i] = -speed*(r.west[i]!+r.north[i]!*tangent);
    }
    return { level, grade:weight*r.grade, gradient, drift, x, y, west:r.west, north:r.north, stream: weight>0 && x>13500 && x<36800 && Math.abs(y)<1000, weight };
}

// East and north of a site in steps of 1/1024, so that a place's distance along them comes out
// in whole numbers (`flat_at` in grounds.wgsl), however far from the site it lies.
function axes({ centre, east }: Site) {
    const north = centre.map((_, i) => centre[(i+1)%3]! * east[(i+2)%3]! - centre[(i+2)%3]! * east[(i+1)%3]!) as Vec3;
    return [east, north].map((v) => 'vec3i(' + v.map((x) => Math.round(1024 * x)).join(',') + ')');
}

/** How far a site's own ground and climate reach, as squares of the way through the globe: 255 to 830 km in a made world, 60 to 160 on the Earth. */
const reach = mapped ? [0.0000887, 0.000631] : [0.0016, 0.017];

export const mapConstants = [
    'const HIGHLAND = vec4f('+[highland.level,highland.grade,highland.width,highland.phase].join(',')+');',
    'const LOWLAND = vec4f('+[lowland.level,lowland.grade,lowland.width,lowland.phase].join(',')+');',
    'const EARTHLIKE = ' + !classic + ';',
    'const MAPPED = ' + mapped + ';',
    'const EARTH_TURNED = ' + turned.toFixed(9) + ';',
    'const REGION = vec2f(' + reach.map((r) => r.toFixed(9)).join(',') + ');',
    'const BASINS = vec4f(' + basins.join(',') + ');',
    'const WORLD_SEED = ' + worldSeed + 'u;',
    ...sites.map(({ id, centre }) => 'const SITE_' + id.toUpperCase() + ' = vec3f(' + centre.join(',') + ');'),
    ...sites.map((s) => 'const AXES_' + s.id.toUpperCase() + ' = array<vec3i, 2>(' + axes(s).join(',') + ');'),
].join('\n');

// Same chord distances as region() in biome.wgsl. The water patch follows
// the eye. A change of destination never changes the world's settings.
export function regionAt(direction: Vec3, id: string) {
    if (classic) return 0;
    const centre = sites.find((s) => s.id === id)!.centre;
    const d = direction.reduce((sum, x, i) => sum + (x - centre[i]!) ** 2, 0);
    const t = Math.max(0, Math.min(1, (d - reach[0]!) / (reach[1]! - reach[0]!)));
    return 1 - t * t * (3 - 2 * t);
}

export function waterAt(up: Vec3, height = 0, tide = 0) {
    // The optical settings describe the water near the eye. Fade them
    // out on ascent before several coasts can share the same view.
    const t = Math.max(0, Math.min(1, (height - 1000) / 11000));
    const local = 1 - t * t * (3 - 2 * t);
    const lake = local * regionAt(up, 'lake');
    const reed = local * regionAt(up, 'fen');
    const coral = local * regionAt(up, 'lagoon');
    const fresh = Math.max(lake, reed);
    return {
        ...catchment(up,tide),
        fresh,
        reed,
        coral,
        fetch: 1 - 0.91 * lake - 0.96 * reed - 0.57 * coral,
        clarity: 1 + 0.36 * lake - 0.69 * reed + 1.18 * coral,
        tint: [1 + 7 * reed + 1.6 * lake, 1 + 0.68 * coral - 0.3 * reed, 1 + 0.28 * coral - 0.74 * reed - 0.29 * lake],
    };
}
