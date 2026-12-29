/**
 * WHY: starting positions for different climates and rock types. Use ?at=granite or mote.go("granite").
 */
import type { Vec3 } from '../camera.ts';

/** `at`: as a direction from the middle of the world. `look`: the compass bearing one faces there, degrees. */
export interface Place { readonly at: Vec3; readonly look?: number; readonly hours?: number; readonly survey?: { ground?: number; above: number; pitch: number } }

export const PLACES = {
    start: { at: [0.2, 0.6, -0.8] },
    valley: { at: [0.20238846, 0.58954248, -0.78197095], look: -74 },
    cliff: { at: [-0.60213249, -0.27416419, -0.74984696], look: 200 },
    lowland: { at: [0.03669054, -0.5839467, -0.81096242], look: 170 },
    dry: { at: [-0.13512302, 0.59875745, 0.78944999], look: -52 },
    rainforest: { at: [-0.84649404, 0.03150679, -0.53146511], look: 5 },
    desert: { at: [-0.76021058, 0.32751266, -0.56108406], look: 100 },
    alps: { at: [0.01790111, 0.70770679, -0.70627945], look: 135 },
    // Surveyed around 64 nearby spots, ordered by stable ID. See mote.relocate().
    granite: { survey: { ground: 6372197.496998787, above: 0, pitch: -0.15 }, at: [0.9928522706031799, 0.0992809534072876, -0.06623847037553787], look: 134, hours: 16.2 },
    gneiss: { survey: { ground: 6372596.869480132, above: 26, pitch: -0.45 }, at: [0.3150303363800049, 0.186448335647583, 0.9305872917175293], look: 86, hours: 16.2 },
    slate: { survey: { ground: 6371524.963665009, above: 0, pitch: -0.15 }, at: [0.33828598260879517, 0.3272618055343628, -0.8823050260543823], look: 54, hours: 15.8 },
    limestone: { survey: { ground: 6372264.796367644, above: 0, pitch: -0.15 }, at: [0.9456245303153992, -0.28511786460876465, 0.1565311700105667], look: 104, hours: 15.8 },
    sandstone: { survey: { ground: 6371000.018743515, above: 0, pitch: -0.15 }, at: [-0.21522393822669983, -0.35234880447387695, -0.9107847809791565], look: 179, hours: 15.8 },
    basalt: { survey: { ground: 6372585.151029587, above: 0, pitch: -0.15 }, at: [0.6203383207321167, 0.607410192489624, -0.49621886014938354], look: -176, hours: 8.6 },
    syenite: { survey: { ground: 6372153.2612810135, above: 0, pitch: -0.15 }, at: [0.8809196352958679, 0.3220090866088867, -0.3468293845653534], look: 91, hours: 16.2 },
    serpentinite: { survey: { ground: 6371499.441438674, above: 0, pitch: -0.15 }, at: [-0.9334561228752136, 0.2891641855239868, -0.21223518252372742], look: -169, hours: 8.3 },
    shale: { survey: { ground: 6371608.800008773, above: 0, pitch: -0.15 }, at: [0.47417739033699036, 0.3146566152572632, 0.8222814798355103], look: -116, hours: 8.3 },
    dolomite: { survey: { ground: 6372109.75373459, above: 0, pitch: -0.15 }, at: [-0.9075577259063721, -0.41287827491760254, 0.07661948353052139], look: -122, hours: 8.3 },
    redbeds: { survey: { ground: 6372848.143606186, above: 225, pitch: -0.32 }, at: [0.8997342586517334, 0.43004870414733887, 0.0744071826338768], look: -26, hours: 8.6 },
    andesite: { survey: { ground: 6372353.448732375, above: 0, pitch: -0.15 }, at: [-0.8596793413162231, 0.5000678300857544, 0.10432443767786026], look: 24, hours: 15.8 },
    organpipe: { survey: { ground: 6372040.967739105, above: 26, pitch: -0.162 }, at: [-0.7572317123413086, -0.17748524248600006, 0.6285690069198608], look: 131, hours: 16 },
    marl: { survey: { ground: 6373190.703992845, above: 27, pitch: -0.13 }, at: [-0.7033020853996277, -0.42928609251976013, -0.5666387677192688], look: 162, hours: 16 },
    ironstone: { survey: { ground: 6371141.270216942, above: 48, pitch: -0.29 }, at: [0.9769731063276232, 0.052381822848218317, 0.20683252681252162], look: 67, hours: 16 },
    travertine: { survey: { ground: 6373151.110332489, above: 36, pitch: -0.19 }, at: [-0.20222825980505352, 0.28798844196852735, 0.9360375997943459], look: 223, hours: 8.5 },
    oldiron: { at: [0.9691723585128784, 0.0015445947647094727, 0.2463785856962204], look: 233, hours: 8.2 },
    hatch: { at: [0.992869192974565, 0.0972693481519082, -0.06891617772438495], look: 90.33931746133203, hours: 16.200000000000003 },
    contact: { at: [-0.8983997702598572, -0.37955331802368164, -0.2209457904100418], look: 34, hours: 13 },
    folds: { at: [0.8994103670120239, -0.40999770164489746, 0.15153492987155914], look: 34, hours: 13 },
    /** Granite boulders with caps of snow, 3,360 m up. */
    snowfield: { at: [-0.54391, -0.68065, 0.49078], look: 60 },
} satisfies Record<string, Place>;

// Preserve the reference directions above for the renderer checks and benchmark.
// The picker and terrain checks below share the new overlooks. Without a ground radius, above is measured from sea level.
export const LANDMARKS = {
    rim: ['Alpine wall', 'Mountain ranges'],
    scarps: ['Broken ridges', 'Mountain ranges'],
    icefall: ['High pass', 'Mountain ranges'],
    rift: ['Rift', 'Mountain ranges'],
    horseshoe: ['Twisted ridge', 'Mountain ranges'],
    drain8: ['Side valleys', 'Mountain ranges'],
    drain4: ['Headwaters', 'Mountain ranges'],
    drain1: ['River plain', 'Mountain ranges'],
    arch: ['Syenite arch', 'Stone arches'],
    span: ['Red rock span', 'Stone arches'],
    gate: ['Basalt gate', 'Stone arches'],
    bridge: ['High bridge', 'Stone arches'],
    ledge: ['Basalt · upper bank', 'Stone arches'],
    deeps: ['Deep basin', 'Ocean beds'],
    tors: ['Rocky hills', 'Landscapes'],
    bank: ['Outer shelf', 'Coasts and dunes'],
    green: ['Rolling plain', 'Landscapes'],
    snowledge: ['Snow ledges', 'Mountain ranges'],
    alps: ['Alps', 'Mountain ranges'],
    buttress: ['Syenite · lower bank', 'Stone arches'],
    trench: ['Trench bend', 'Ocean beds'],
    canyon: ['Long trench', 'Ocean beds'],
    scarp: ['Trench wall', 'Ocean beds'],
    scree: ['Broken beds', 'Ocean beds'],
    boulders: ['Boulder field', 'Ocean beds'],
    rubble: ['Deep gravel', 'Ocean beds'],
    strand: ['Shoreline', 'Coasts and dunes'],
    headland: ['Exposed headland', 'Coasts and dunes'],
    dunes: ['Dune crests', 'Coasts and dunes'],
    drift: ['Windward sands', 'Coasts and dunes'],
    pasture: ['Boulder pasture', 'Mountain ranges'],
    meadows: ['Alpine meadows', 'Mountain ranges'],
    highlands: ['Rolling highlands', 'Mountain ranges'],
    treeline: ['Upper valley', 'Mountain ranges'],
    divide: ['Snow basin', 'Mountain ranges'],
    causeway: ['Column valley', 'Landscapes'],
    alcove: ['Cliff dwellings', 'Stone arches'],
    collapse: ['Valley rockfall', 'Caves and cliffs'],
    vault: ['Organ pipe vault', 'Caves and cliffs'],
    window: ['Red rock window', 'Caves and cliffs'],
    shelter: ['Basalt shelter', 'Caves and cliffs'],
    ribs: ['Folded ribs', 'Caves and cliffs'],
    fissure: ['Glacial cleft', 'Caves and cliffs'],
} as const;

export const VISITS = {
    ...PLACES,
    granite: { survey: { ground: 6371707.74, above: 28.91056, pitch: -0.22 }, at: [-0.5151982811155078,0.4375091920892349,0.7369914775443819], look: 322, hours: 8.7 },
    gneiss: { survey: { ground: 6372753.31, above: 32.5726, pitch: -0.17 }, at: [-0.509182870388031,0.05013924837112427,0.859196662902832], look: 299, hours: 9.85 },
    slate: { survey: { ground: 6373434.11, above: 20.92775, pitch: -0.15 }, at: [0.9948604702949524,0.0665765330195427,-0.07628905773162842], look: 196, hours: 14.6 },
    limestone: { survey: { ground: 6372638.98, above: 21, pitch: -0.22 }, at: [-0.9827431440353394,0.17547643184661865,0.05851272866129875], look: 11, hours: 15.65 },
    sandstone: { survey: { ground: 6373609.95, above: 37.85483, pitch: -0.17 }, at: [-0.9481198787689209,0.010494392365217209,-0.31773969531059265], look: 22, hours: 14.45 },
    basalt: { survey: { ground: 6374041.47, above: 465.86876, pitch: 0.01 }, at: [-0.9143523074964788,0.1457435869565217,-0.3777812391277674], look: 270, hours: 9.9 },
    syenite: { survey: { ground: 6372550.01, above: 53.18696, pitch: -0.27 }, at: [-0.7043688725173931,0.4304463230798119,0.5644293174310197], look: 106, hours: 15.3 },
    serpentinite: { survey: { ground: 6373142.2, above: 151.05953, pitch: -0.24 }, at: [0.194878950715065,-0.23174715042114258,-0.9530558586120605], look: 305, hours: 9.45 },
    shale: { survey: { ground: 6371176.24, above: 37.42602, pitch: -0.2 }, at: [-0.31608062982559204,-0.501104474067688,0.8055974245071411], look: 291, hours: 9 },
    dolomite: { survey: { ground: 6372361.53, above: 25.06584, pitch: -0.18 }, at: [-0.7089846730232239,0.34158700704574585,-0.6169756650924683], look: 68, hours: 15.6 },
    redbeds: { survey: { ground: 6373712.47, above: 61.22869, pitch: -0.17 }, at: [0.3971063494682312,0.302962064743042,0.866325855255127], look: 92, hours: 14.45 },
    andesite: { survey: { ground: 6372602.32, above: 159.82712, pitch: -0.17 }, at: [-0.45822247862815857,0.15553289651870728,0.8751237392425537], look: 112, hours: 14.45 },
    organpipe: { survey: { ground: 6373367.96, above: 44.7659, pitch: -0.22 }, at: [-0.699068546295166,0.054237913340330124,0.7129945755004883], look: 68, hours: 15.3 },
    marl: { survey: { ground: 6373188.24, above: 55, pitch: -0.19 }, at: [-0.13572511076927185,-0.5379164218902588,-0.8320003151893616], look: 73, hours: 16 },
    ironstone: { survey: { ground: 6371755.2, above: 69.20984, pitch: -0.32 }, at: [0.8459523212007461,-0.4923063586956522,-0.20493686696857982], look: 124, hours: 15.4 },
    travertine: { survey: { ground: 6373687.92, above: 40.42829, pitch: -0.19 }, at: [0.8422170087408092,0.22813815217391303,0.48849103749235384], look: 270, hours: 9.9 },
    rim: { survey: { above: 7782.808029514737, pitch: -0.05317864335336802 }, at: [-0.8494693007154945,-0.08001302392085174,-0.5215360228641639], look: -15.076322493801367, hours: 8.5 },
    scarps: { survey: { above: 9601.98129716143, pitch: -0.21009832359162064 }, at: [-0.9074452816755634,0.2572957118214502,0.3321776293537099], look: 142.40175923175374, hours: 16 },
    icefall: { survey: { above: 9746.370768135414, pitch: -0.21009826684714275 }, at: [0.9233540858861652,-0.38307890340840506,0.02584155259921685], look: -127.62230986839536, hours: 8.5 },
    rift: { survey: { above: 38690, pitch: -0.4908209577979376 }, at: [0.892098181706709,-0.2277143291687323,-0.39026531806812903], look: 28.07805210594966, hours: 16.35 },
    horseshoe: { survey: { above: 25550.00000000068, pitch: -0.3126105654516927 }, at: [-0.31294083355433283,0.13420698029141748,0.9402427990340465], look: 108.92045205602507, hours: 16.75 },
    drain8: { survey: { above: 14700, pitch: -0.98 }, at: [-0.9774500398861694,0.20478057861328125,-0.05153963668222387], look: 157, hours: 8.8 },
    drain4: { survey: { above: 8820, pitch: -0.55 }, at: [-0.246583446203731,0.07735443115234375,-0.9660294488468708], look: 89, hours: 8.8 },
    drain1: { survey: { above: 8820, pitch: -0.55 }, at: [0.8215628160814943,0.04589080810546875,0.5682680467558173], look: 38, hours: 15.85 },
    arch: { survey: { above: 2224.1303697591648, pitch: -0.01806170342693294 }, at: [0.4761234065585823,-0.1733956805794318,-0.8621139366020285], look: 48.98088870774768, hours: 15.4 },
    span: { survey: { above: 2779.5775348907337, pitch: -0.017965154062543624 }, at: [0.1031269507752522,-0.36581516417157056,0.9249562679856415], look: 89.14733214704843, hours: 15.4 },
    gate: { survey: { above: 2217.111688445322, pitch: -0.018065276973099082 }, at: [-0.6682363513356595,0.49854177197172417,-0.5521922494502242], look: -122.26711020545464, hours: 8.75 },
    bridge: { survey: { above: 2463.562563332729, pitch: -0.01805368050229081 }, at: [0.903392083410336,0.3806776769533643,-0.19740124087989605], look: 57.573756762450294, hours: 15.4 },
    ledge: { survey: { above: 2217.285617882386, pitch: -0.018151595513786378 }, at: [-0.668215215534998,0.4981255266497375,-0.5525933273461033], look: 10.063398335042018, hours: 15.4 },
    deeps: { survey: { ground: 6367419.07, above: 1370.50428, pitch: -0.34 }, at: [-0.5932745854329999,-0.46005555555555555,-0.6605862185072977], look: 89, hours: 15.85 },
    tors: { survey: { ground: 6371424.27, above: 196.0304, pitch: -0.52 }, at: [-0.839305920795823,-0.44072222222222224,-0.31832294004137035], look: 41, hours: 15.85 },
    bank: { survey: { ground: 6370624.13, above: 395.03918, pitch: -0.49 }, at: [-0.9370651481663477,-0.31477777777777777,0.15107567212911785], look: 114, hours: 15.85 },
    green: { survey: { ground: 6371262.86, above: 235.97061, pitch: -0.3 }, at: [0.9879679267347237,-0.14941517190470466,-0.0399309672832904], look: 70, hours: 15.85 },
    snowledge: { survey: { ground: 6377013.77, above: 713.72756, pitch: -0.17 }, at: [0.595451507730103,-0.5592133547387133,-0.5768170644353557], look: 27, hours: 15.85 },
    alps: { survey: { above: 9858.916674328968, pitch: -0.2100982226188275 }, at: [-0.8495664346671854,-0.08135506932401265,-0.5211700545716073], look: -15.078004783363623, hours: 8.5 },
    buttress: { survey: { above: 2224.2696390608326, pitch: -0.018130820654142912 }, at: [0.47595201915564245,-0.172880004091257,-0.8623121126640132], look: -178.6805108609874, hours: 8.75 },
    trench: { survey: { above: 1202.6568526504561, pitch: -0.5419447163997614 }, at: [-0.9144553231377245,-0.40345894820157746,0.03150141427233255], look: -61.98604709972117, hours: 8.3 },
    canyon: { survey: { above: 1202.6568526523188, pitch: -0.5419447163998127 }, at: [0.7677422692543417,-0.2997559933899933,-0.5663198322741065], look: 113.24182838615897, hours: 15.9 },
    scarp: { survey: { ground: 6366873.94, above: 218.63772, pitch: -0.16 }, at: [-0.9146958780437401,-0.4029733502868557,0.030723438095026357], look: -84.68611905353129, hours: 8.6 },
    scree: { survey: { ground: 6366873.86, above: 4.3017, pitch: -0.21 }, at: [-0.91469587804374,-0.40297335028685566,0.030723438095026357], look: -84.68611905353129, hours: 8.6 },
    boulders: { survey: { ground: 6367770.3, above: 5.18183, pitch: -0.28 }, at: [0.5860609737372364,-0.3622666666666666,0.7247726521360919], look: 42, hours: 15.65 },
    rubble: { survey: { ground: 6368004.73, above: 5.20233, pitch: -0.28 }, at: [-0.06709113727997294,-0.36373333333333335,-0.9290838721669331], look: 160, hours: 15.65 },
    strand: { survey: { above: 14643.097554445267, pitch: -0.4630938813514815 }, at: [-0.6042904517417993,0.7510767670578995,-0.2659261926165709], look: -12.977749872537537, hours: 15.8 },
    headland: { survey: { ground: 6370923.48, above: 224.21952, pitch: -0.38 }, at: [-0.606689744775517,-0.4822916666666667,-0.631919537479343], look: 283, hours: 7.95 },
    dunes: { survey: { ground: 6371037.22, above: 45.00289, pitch: -0.33 }, at: [0.7249452870452973,-0.43929166666666664,0.5305442134148987], look: 130, hours: 16.55 },
    drift: { survey: { ground: 6371075.76, above: 44.99609, pitch: -0.33 }, at: [0.7419293972344595,-0.43780833333333335,0.507803734510884], look: 290, hours: 7.95 },
    pasture: { survey: { ground: 6372241.44, above: 29.5422, pitch: 0.036 }, at: [0.5583555024543592,-0.18559310801976886,-0.8085754950123721], look: -12.753435980647977, hours: 8.7 },
    meadows: { survey: { ground: 6372020.13, above: 12.72865, pitch: 0.036 }, at: [0.4262082947874388,-0.22255922368036696,0.8768203244731363], look: -162.75561791091437, hours: 8.7 },
    highlands: { survey: { ground: 6372804.18, above: 174.63601, pitch: -0.109 }, at: [0.8192690733120019,0.25716336019536024,0.5125087235233418], look: -12.745127924100302, hours: 8.7 },
    treeline: { survey: { ground: 6371956.1, above: 9.43896, pitch: 0.036 }, at: [0.677111277827646,0.4789638945512394,0.5586715539160031], look: 47.2168205237187, hours: 15.6 },
    divide: { survey: { ground: 6372432.27, above: 26.53745, pitch: 0.036 }, at: [0.49733290569702493,-0.3506582702369344,0.7935356062744728], look: -57.77617344810321, hours: 8.7 },
    causeway: { survey: { ground: 6371942.65, above: 70.35666, pitch: -0.32 }, at: [-0.7376218487022523,-0.4032167934782609,0.5415996914457957], look: 124, hours: 15.4 },
    alcove: { survey: { ground: 6373280.46, above: 412.15553, pitch: -0.12 }, at: [0.14694635687304047,0.15561893885710185,0.9768262455886056], look: 225, hours: 9.9 },
    collapse: { survey: { above: 1718.1793684214354, pitch: 0.29748936241776314 }, at: [0.4259679089935778,-0.22292176791978305,0.8768450409822466], look: -150.02436414819817, hours: 7.8 },
    vault: { survey: { above: 2172.926933599636, pitch: -0.4606595277750853 }, at: [-0.699041959269471,0.0542974201858896,0.7130162195503382], look: 33.429525342947535, hours: 16.3 },
    window: { survey: { above: 3216.6062986431643, pitch: 0.07982832926936083 }, at: [0.5186923848630528,0.26701526669152315,0.812195208825276], look: 64.78256365904289, hours: 7.9 },
    shelter: { survey: { above: 3550.5852309279144, pitch: 0.17809375518413004 }, at: [-0.9143450545605544,0.1457185368612368,-0.3778084557228397], look: -132.20097068565846, hours: 7.9 },
    ribs: { survey: { above: 3513.2088005438745, pitch: -0.034 }, at: [-0.6172241436309218,0.4910274999999999,-0.614757147793196], look: 0, hours: 14.2 },
    rings: { survey: { above: 1754.698936461471, pitch: -0.27121003530854565 }, at: [0.7206045814706793,0.5137988579807773,0.46555318783262195], look: -41.62431711243973, hours: 7.8 },
    snowline: { survey: { above: 34570.62691529468, pitch: -0.8210120728479399 }, at: [0.6760887880621123,0.47615868518103055,0.562296058303254], look: 47.10957918334353, hours: 12 },
    fissure: { survey: { above: 4098.737965345383, pitch: -0.4356685495024125 }, at: [0.5543022088722086,0.4043409519709639,0.7275008287270917], look: -4.14448988699462, hours: 7.9 },
} satisfies Record<string, Place>;

/** By name; or any direction, as three numbers. */
export function placeOf(name: string): Place | undefined {
    const named = (VISITS as Record<string, Place>)[name];
    if (Object.hasOwn(VISITS, name)) return named;
    const at = name.split(',').map(Number);
    return at.length === 3 && at.every(Number.isFinite) && Math.hypot(...at) > 0 ? { at: at as unknown as Vec3 } : undefined;
}

/**
 * Where one looks first at a place: to its bearing, or as at the start. There it is along one line, a little below the horizon; anywhere else that same line points up into the sky or
 * down at the feet, so it is laid down on the ground and lowered by as much as there.
 */
export function gaze({ at, look }: Place): Vec3 {
    if (look !== undefined) return bearing(at, look);
    const flat = (line: Vec3, place: Vec3): { along: Vec3; up: Vec3; level: number; rise: number } => {
        const l = Math.hypot(...place), up = place.map((v) => v / l) as Vec3, rise = line[0] * up[0] + line[1] * up[1] + line[2] * up[2], way = line.map((v, k) => v - up[k]! * rise) as Vec3;
        return { along: way, up, level: Math.hypot(...way), rise };
    };
    const start = flat([30, 8, 20], PLACES.start.at as unknown as Vec3), here = flat([30, 8, 20], at), { along, up, level } = here.level > 5 ? here : flat([20, 8, -30], at);
    return along.map((v, k) => v / level * start.level + up[k]! * start.rise) as Vec3;
}

/** 100 m level over the ground there, towards a compass bearing. North is the axis of the world, y. */
export function bearing(at: Vec3, degrees: number): Vec3 {
    const long = Math.hypot(...at), [x, y, z] = at.map((v) => v / long) as [number, number, number], side = Math.hypot(x, z) || 1, a = degrees * Math.PI / 180;
    const east: Vec3 = [z / side, 0, -x / side], north: Vec3 = [-y * x / side, side, -y * z / side];
    return east.map((v, k) => 100 * (v * Math.sin(a) + north[k]! * Math.cos(a))) as Vec3;
}
