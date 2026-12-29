// WHY: the petrified tree in its own frame, in kilometres. Local Y points
// away from the planet. Each limb starts with a box for the brick and
// sample tests in fossil.wgsl.
import { bent, stump, cutAxis } from './tree-fall.ts';
import type { Rock, RockName } from './rocks.ts';
import { habit, type Vein, type VeinSpan } from './veins.ts';
type Node4 = [number, number, number, number];
export const CAPACITY = 512;
export function fossil(rocks: Record<RockName,Rock>) {
    const data = new Float32Array(8 * CAPACITY);
    // Branch-length material transitions are baked once, off the GPU.
    // Bare limbs leave no entry. Keep them independent of the rock palette.
    const growth: (VeinSpan | undefined)[] = [];
    let n = 0;
    const pair = (a: Node4, b: Node4) => {
        if (n >= CAPACITY) throw Error('World tree has too many segments');
        data.set(a,n*8); data.set(b,n*8+4); n++;
    };
    const smooth = (a:number,b:number,x:number) => {
        const t = Math.max(0,Math.min(1,(x-a)/(b-a)));
        return t*t*(3-2*t);
    };
    type Trail = readonly [Vein,Vein];
    function limb(kind: RockName, ...points: Node4[]) { grow(undefined,kind,...points); }
    function grow(trail: Trail | undefined, kind: RockName, ...points: Node4[]) {
        // Broad sapwood and blunt, broken ends. Include the new radius in the
        // bounds as well as the segments, so a whole branch can still be skipped.
        const [,,,,load,girth] = habit[kind];
        // One strain field bends the shared parent knots the same way on
        // every fork. The leader leans, then sweeps back over the long arm.
        points = points.map(([x,y,z,r],j) => {
            const crown=smooth(35,95,y), high=smooth(94,136,y);
            const sail=smooth(27,82,-x)*smooth(40,65,y);
            const sweep= -24*crown-12*high+5.2*Math.sin(0.104*(y-40))*crown;
            const side = x>0 ? x*(1-.23*crown) : x;
            const end = j===points.length-1 && points.length>1 && r<0.36;
            const sag = end ? 2.7*load : 0;
            const bow = 1.05*load*Math.sin(Math.PI*j/(points.length-1));
            const width = (1.23*r+0.38/(1+r*r))*girth;
            return [side+sweep-5*sail, y-20*sail-sag-bow+1.1*crown*Math.sin(.27*x), z+4*crown*Math.sin(.073*y),width];
        });
        emit(kind,points,trail);
        // Fluted tips lift out of the wind, while ironstone breaks under
        // its own weight and the soft marl droops in narrow pendants.
        if ((kind === 'organpipe' && points.length === 3) || kind === 'ironstone' || kind === 'marl') {
            const [x,y,z,r] = points.at(-2)!;
            const [u,v,w] = points.at(-1)!;
            const dx=u-x, dy=v-y, dz=w-z;
            const span=Math.max(0.001,Math.hypot(dx,dz));
            const pipes=kind==='organpipe';
            const count=pipes || kind==='marl' ? 2 : 1;
            for (let i=0;i<count;i++) {
                const t=i ? .66 : .29;
                const side=(i ? -.47 : .67)*r/span;
                const a: Node4 = [x+dx*t,y+dy*t,z+dz*t,r*.64];
                const tip = trail && [trail[1],trail[1]] as const;
                if (pipes) {
                    // Fan across the branch rather than following planetary up.
                    // The long western pair has a second course curling out
                    // of the first. Both courses participate in the same atlas.
                    const along=(i ? 2.68 : -1.05)/span;
                    const lateral=(i ? -1.72 : 2.03)/span;
                    const height=i ? 3.68 : 4.92;
                    const end: Node4=[a[0]+dx*along-dz*lateral,a[1]+height,
                        a[2]+dz*along+dx*lateral,r*.48];
                    const spur: Node4[]=[a];
                    if (x < -75) {
                        spur.push([a[0]+0.27*dx*along-0.46*dz*lateral,a[1]+0.65*height,
                            a[2]+0.27*dz*along+0.46*dx*lateral,r*.59]);
                    }
                    spur.push(end);
                    emit(kind,spur,tip);
                } else {
                    const lift = kind==='ironstone' ? -4.05 : (i ? -3.35 : -2.55);
                    emit(kind,[a,[a[0]+dx*.085-dz*side,a[1]+lift,a[2]+dz*.085+dx*side,
                        r*(kind==='ironstone' ? .35 : .21)]],tip);
                }
            }
        }
    }
    function emit(kind: RockName,points: Node4[],trail?: Trail) {
        const low: Node4 = [Infinity,Infinity,Infinity,-points.length];
        const high: Node4 = [-Infinity,-Infinity,-Infinity,rocks[kind].id];
        // A taper never extends beyond the convex hull of its end spheres.
        for (const p of points) for (let k=0;k<3;k++) {
            low[k] = Math.min(low[k]!,p[k]!-p[3]); high[k] = Math.max(high[k]!,p[k]!+p[3]);
        }
        pair(low,high);
        const lengths = points.map(([x,y,z],j) => {
            const p=points[j-1];
            return p ? Math.hypot(x-p[0],y-p[1],z-p[2]) : 0;
        });
        const length = lengths.reduce((a,b)=>a+b,0);
        let along = 0;
        for (let j=1;j<points.length;j++) {
            const span = lengths[j]!/length;
            if (trail) growth[n] = { from:trail[0], to:trail[1], along, span };
            pair(points[j-1]!,points[j]!);
            along += span;
        }
    }
    // The shorter fan on the left of the arrival view is the oldest
    // scaffold. Reach out rather than up, then lift at the weathered tips.
    function dead(kind:RockName,...points: Node4[]) {
        limb(kind,...points.map(([x,y,z,r]): Node4 => [
            3 + 0.82*(x-3), 36.6 + 0.52*(y-45) + 2.65*Math.sin(0.074*(x-3)),
            0.86*z, r*(0.86+0.13*Math.min(1,r/4)),
        ]));
    }
    // The damaged leader bends away from the fracture, well above the air.
    grow(['iron','iron'],'sandstone',[0,-9,0,21],[0,5,0,14],[-2,18,1,9.1],[-1,33,0,7.4],[3,47,-1,6.55],
        [2,60,-3,5.3],[-4,72,-3,4.5],[-6,82,-1,3.7],[-3,94,2,2.95],
        [3,104,4,2.35],[5,114,5,1.85],[3,122,6,1.25],[7,132,4,0.54],[7,136,4,0.16]);
    grow(['iron','serpentinite'],'serpentinite',[3,122,6,1.14],[-4,126,9,0.81],[-7,132,11,0.32],[-11,134,12,0.11]);
    limb('redbeds',[4,113,5,1.34],[13,117,5,1.05],[17,122,4,0.61],[23,124,3,0.18]);
    limb('redbeds',[17,122,4,0.58],[16,126,6,0.26],[18,128,6,0.09]);
    limb('gneiss',[-2,96,2,2.1],[-11,103,3,1.67],[-15,114,6,1.04],[-24,120,5,0.56],[-29,126,4,0.17]);
    limb('gneiss',[-15,114,6,0.9],[-14,120,10,0.48],[-17,125,13,0.13]);
    limb('slate',[-24,120,5,0.48],[-31,120,4,0.24],[-34,123,3,0.08]);
    // Opposing scaffold branches. Old limbs sag before turning skyward.
    grow(['iron','iron'],'basalt',[-1,34,0,6.3],[-9,43,2,5.6],[-15,48,4,4.5],[-27,49,6,3.8],
        [-36,53,8,3.15],[-44,64,8,2.4],[-53,68,5,1.9],[-62,68,3,1.29],[-71,74,0,0.65],[-76,81,2,0.17]);
    limb('limestone',[-35,53,8,2.5],[-40,54,16,1.9],[-52,53,23,1.45],[-60,56,29,0.82],[-63,63,34,0.22]);
    limb('travertine',[-52,53,23,1.03],[-57,50,24,0.73],[-65,50,27,0.18]);
    grow(['iron','iron'],'organpipe',[-44,64,8,1.98],[-43,73,9,1.49],[-46,84,6,0.88],[-44,90,8,0.37],[-46,94,10,0.12]);
    grow(['iron','serpentinite'],'andesite',[-45,81,7,0.83],[-52,85,6,0.54],[-55,89,8,0.15]);
    limb('slate',[-62,68,3,1.1],[-64,77,5,0.68],[-70,85,4,0.31],[-70,89,6,0.11]);
    limb('slate',[-64,77,5,0.52],[-59,81,7,0.22],[-58,85,9,0.08]);
    limb('ironstone',[-61,68,3,0.89],[-70,65,-1,0.54],[-76,67,-4,0.15]);
    grow(['iron','gneiss'],'gneiss',[-26,49,6,3.0],[-29,59,5,2.23],[-28,67,2,1.77],[-34,74,0,1.0],[-34,82,-3,0.26]);
    grow(['gneiss','gneiss'],'gneiss',[-28,67,2,1.16],[-23,74,6,0.85],[-25,82,10,0.28]);
    dead('granite',[3,45,-1,6.2],[11,56,-3,5.15],[21,62,-5,4.03],[31,62,-7,3.43],
        [42,65,-9,2.82],[47,75,-7,2.37],[56,82,-3,1.67],[64,83,0,1.13],[73,91,4,0.23]);
    dead('granite',[41,65,-9,2.38],[54,63,-11,1.69],[62,66,-15,1.17],[67,74,-18,0.71],[74,78,-20,0.18]);
    dead('granite',[62,66,-15,0.91],[73,66,-13,0.57],[78,71,-15,0.21]);
    dead('granite',[56,82,-3,1.32],[54,90,-5,0.98],[54,99,-7,0.56],[59,106,-6,0.16]);
    dead('granite',[54,90,-5,0.89],[62,93,-11,0.69],[65,101,-14,0.12]);
    dead('granite',[21,62,-5,3.19],[23,72,-8,2.31],[18,84,-12,1.68],[22,93,-14,1.1],[30,97,-13,0.58],[35,106,-12,0.23]);
    dead('granite',[21,92,-14,1.05],[21,102,-18,0.71],[18,109,-22,0.13]);
    dead('granite',[22,71,-8,1.83],[34,79,-12,1.24],[39,88,-13,0.81],[46,92,-13,0.2]);
    grow(['iron','serpentinite'],'dolomite',[-6,82,-1,3.26],[-18,88,1,2.51],[-26,88,1,2.1],[-32,94,-2,1.4],[-34,101,-5,0.91],[-42,109,-6,0.26]);
    grow(['serpentinite','serpentinite'],'shale',[-26,88,1,1.35],[-34,87,7,1.07],[-43,92,10,0.61],[-48,99,11,0.15]);
    grow(['serpentinite','serpentinite'],'dolomite',[-34,101,-5,0.79],[-31,108,-7,0.5],[-33,114,-9,0.12]);
    // Branches foreshortened in the first view. The crown occupies all three axes.
    for (let j=0;j<7;j++) {
        const angle = (j%2 ? -1:1)*(1.02+(j*13%7)*0.18);
        const y = [27,39,57,67,75,87,102][j]!, x = [-1,1,2,-1,-5,-5,2][j]!;
        const width = 3.6-j*0.35, length = [29,44,51,53,41,28,17][j]!;
        const at = (along: number, rise: number, side: number, radius: number): Node4 =>
            [x+along*length*Math.cos(angle)-side*Math.sin(angle), y+rise, along*length*Math.sin(angle)+side*Math.cos(angle), width*radius];
        const stone=(["limestone","serpentinite","syenite","organpipe","dolomite","basalt","gneiss"] as const)[j]!;
        const trail = ([
            undefined, ['iron','serpentinite'], undefined, ['gneiss','iron'],
            undefined, ['serpentinite','gneiss'], undefined,
        ] as const)[j];
        const tip = trail && [trail[1],trail[1]] as const;
        grow(trail,stone,j===6 ? [2,102,3.4,width] : at(0,0,0,1),at(.25,8,1,.83),at(.53,10,-3,.67),at(.75,14,-2,.45),at(.86,23,3,.28),at(1,29,1,.07));
        grow(tip,stone,at(.53,10,-3,.50),at(.59,19,-10,.32),at(.72,21,-16,.16),at(.81,27,-20,.06));
        grow(tip,j===0 ? 'travertine' : stone,at(.75,14,-2,.36),at(.92,14,-4,.24),at(1.1,19,-1,.09));
    }
    // The wind has taken the last growth. Short, uneven antlers, fractured
    // pendants and one-sided forks remain on the outside of the silhouette.
    grow(['iron','iron'],'organpipe',[-69,73,1,.75],[-78,71,4,.50],[-84,74,3,.07]);
    limb('slate',[-70,84,4,.49],[-75,86,4,.23],[-77,91,4,.045]);
    limb('andesite',[-44,90,8,.52],[-38,93,9,.32],[-37,97,6,.08]);
    limb('ironstone',[-51,67,6,1.52],[-55,62,7,1.0],[-62,60,7,.55],[-64,55,5,.12]);
    grow(['gneiss','gneiss'],'gneiss',[-29,59,5,1.64],[-34,65,5,1.09],[-39,67,4,.31],[-40,72,4,.06]);
    limb('limestone',[-57,55,27,.89],[-63,53,27,.44],[-69,56,26,.11]);
    grow(['serpentinite','serpentinite'],'shale',[-34,101,-5,.74],[-46,107,-8,.35],[-48,111,-7,.05]);
    limb('gneiss',[-24,120,5,.65],[-38,117,4,.22],[-40,121,4,.06]);
    limb('travertine',[-24,120,5,.6],[-26,128,5,.32],[-24,132,5,.045]);
    grow(['serpentinite','serpentinite'],'serpentinite',[-7,132,11,.43],[-6,135,10,.13]);
    limb('redbeds',[7,132,4,.56],[12,131,4,.36],[17,136,3,.065]);
    limb('redbeds',[11,117,5,.93],[20,115,5,.57],[26,117,6,.10]);
    dead('granite',[22,93,-14,.92],[26,103,-12,.47],[23,108,-13,.09]);
    dead('granite',[37,85,-14,.65],[35,92,-15,.41],[36,94,-15,.09]);
    dead('granite',[53,97,-7,.67],[49,103,-8,.41],[43,106,-9,.11]);
    dead('granite',[57,83,-3,.99],[68,80,-2,.75],[74,82,-1,.07]);
    dead('granite',[63,83,0,.98],[65,92,-2,.54],[63,97,-3,.19]);
    dead('granite',[41,65,-9,1.92],[50,61,-7,1.46],[59,62,-5,.83],[64,56,-5,.2]);
    dead('granite',[64,68,-16,.82],[73,72,-15,.37],[81,70,-13,.12]);
    dead('granite',[55,63,-11,1.02],[62,58,-13,.74],[69,58,-14,.4],[75,55,-12,.05]);
    dead('granite',[4,53,-2,3.3],[13,48,-1,2.35],[20,49,2,1.69],[24,45,2,.65],[24,41,2,.12]);
    // The crosscut and the piece below it share their end grain in field.wgsl.
    // The log is already in the tree frame, past the toes of the roots.
    const tip = stump.map((v,i)=>v+2.2*cutAxis[i]!) as [number,number,number];
    emit('granite',[[14.83,47.88,-4.47,3.83],[16.49,50.18,2.13,3.65],bent(tip,3.12)]);
    // A heavy descending spur, sheared through the middle. Only this
    // run receives the fracture plane. Its outer splinters survive.
    const snapped = n;
    limb('granite',[15,47,-4,3.5],[21,45,1,3.18],[28,40,7,2.92],[37,36,13,2.53],[44,34,18,2.23]);
    data[8*snapped+7] = 16;
    limb('granite',[33,40,12,1.38],[37,39,15,1.12],[42,38,19,.39],[44,37,21,.07]);
    limb('granite',[34,36,9,1.03],[40,34,13,.63],[43,34,16,.12]);
    limb('granite',[34,35,14,.84],[37,32,17,.42],[38,30,18,.08]);

    // Broad pads of dead twigs, with light between them. This sweep
    // counterbalances the weight of the low petrified fan.
    grow(['iron','gneiss'],'gneiss',[-4,72,-3,4.1],[3,81,-4,3.7],[10,88,-3,2.9],[24,91,-1,2.3],
        [32,98,2,1.92],[45,101,3,1.36],[55,101,1,.88],[65,106,1,.17]);
    grow(['gneiss','gneiss'],'gneiss',[10,88,-3,2.14],[18,98,-6,1.57],[30,105,-8,1.2],[36,114,-9,.67],[46,117,-11,.18]);
    grow(['gneiss','serpentinite'],'gneiss',[30,105,-8,1.01],[29,113,-5,.69],[33,121,-6,.22]);
    grow(['gneiss','serpentinite'],'organpipe',[36,114,-9,.63],[42,119,-9,.42],[50,121,-11,.08]);
    grow(['gneiss','gneiss'],'slate',[45,101,3,1.15],[50,110,6,.79],[60,115,6,.38],[64,120,5,.08]);
    grow(['gneiss','gneiss'],'slate',[50,110,6,.65],[49,116,10,.41],[54,121,10,.12]);
    grow(['gneiss','gneiss'],'marl',[55,101,1,.81],[61,99,-1,.55],[68,100,0,.14]);
    limb('redbeds',[23,91,-1,1.73],[31,86,1,1.42],[44,85,5,1.03],[51,87,6,.67],[58,94,10,.1]);
    limb('shale',[42,85,4,.95],[48,82,3,.53],[56,82,4,.17]);
    limb('redbeds',[31,86,1,1.15],[36,91,7,.82],[42,92,12,.15]);
    limb('dolomite',[-24,120,5,.85],[-36,121,6,.66],[-45,125,5,.43],[-56,126,6,.09]);
    limb('slate',[-36,121,6,.63],[-41,128,8,.42],[-47,131,9,.1]);
    limb('gneiss',[-15,114,6,.82],[-24,111,8,.63],[-34,114,10,.17]);
    grow(['serpentinite','serpentinite'],'serpentinite',[-7,132,11,.49],[-14,134,12,.34],[-23,132,11,.12]);
    limb('redbeds',[17,122,4,.56],[25,128,0,.41],[35,129,1,.1]);
    grow(['iron','serpentinite'],'shale',[-44,90,8,.41],[-57,103,10,.29],[-62,103,11,.08]);
    grow(['serpentinite','serpentinite'],'dolomite',[-34,101,-5,.92],[-48,98,-3,.49],[-57,98,-1,.12]);

    // The roots dive underground, spreading into spurs that act as footpaths.
    for (let i=0;i<11;i++) {
        const a=i*2*Math.PI/11 + 0.09*Math.sin(11.3*i);
        const run=24+(i*11%21), bend=0.18*Math.sin(i*32);
        const p=(t:number,h:number,w:number): Node4 => [run*t*Math.cos(a+t*bend),h,run*t*Math.sin(a+t*bend),w];
        limb('sandstone',p(.13,18,5.7),p(.35,7,4.5),p(.62,4.7+1.6*Math.cos(i*2),3.4),p(.88,1.1,2.1),p(1.2,-3,1.5),p(1.3,-11,.75));
        const split=(t:number,side:number,h:number,w:number): Node4 =>
            [run*t*Math.cos(a+t*bend+side),h,run*t*Math.sin(a+t*bend+side),w];
        limb('sandstone',p(.56,4.75,2.65),split(.75,.16,2.5,2.03),split(.95,.27,1.8,1.39),split(1.18,.34,-1.2,.83),split(1.3,.39,-9,.32));
    }
    return { skeleton:data, growth };
}
