// The public tour. Each radius is a surveyed standing eye, including on
// the upper branches. Keep airborne test cameras and their old URLs in places.
import { placeOf, type Place } from './places.ts';
import { site, worldTree } from './tree-site.ts';

interface Outlook extends Place {
    key: string;
    name: string;
    group: string;
    radius: number;
    pitch: number;
    look: number;
    hours: number;
}

const tour: readonly Outlook[] = [
    { key: 'daybreak', name: 'First light', group: 'World tree',
      at: [0.9994255517438, -0.0119027543882, -0.031731545182], radius: 6375421.74153, look: -63.447299, pitch: 0.24, hours: 7.18 },
    { key: 'buttresses', name: 'Among the roots', group: 'World tree',
      at: [0.9999848355134, 0.0034955267578, 0.0042555887959], radius: 6374224.48921, look: 108.025308, pitch: 0.9, hours: 16.4 },
    { key: 'chapel', name: 'Stone chapel', group: 'World tree',
      at: [0.9999968217396, -0.0001820361829, 0.002514631883], radius: 6379397.74898, look: 99.977544, pitch: 0.53, hours: 17.35 },
    { key: 'bloodline', name: 'Mineral ivy', group: 'World tree',
      at: [0.999999735358, 0.0005536428986, 0.0004719781733], radius: 6425700.88359, look: 133.7636, pitch: 0.57, hours: 15.6 },
    { key: 'heavens', name: 'Edge of space', group: 'World tree',
      at: [0.999986816751, -0.0051246712865, 0.0003225962141], radius: 6508577.63744, look: -36, pitch: -0.31, hours: 10.8 },
    { key: 'upland', name: 'Boulder meadow', group: 'Highlands',
      at: [0.5583555024544, -0.1855931080198, -0.8085754950124], radius: 6372243.06405, look: -2.753436, pitch: 0.191, hours: 8.2 },
    { key: 'cirque', name: 'Glacial bowl', group: 'Highlands',
      at: [-0.849605992465, -0.0792595058702, -0.5214284114784], radius: 6376964.68737, look: -42.076322, pitch: 0.102, hours: 7.75 },
    { key: 'keystone', name: 'Sunlit arch', group: 'Stone and sand',
      at: [0.47602793599, -0.1733861455392, -0.8621685732455], radius: 6372888.92112, look: 33.980889, pitch: 0.36, hours: 17.3 },
    { key: 'relic', name: 'Petrified giant', group: 'Stone and sand',
      at: [0.8459466790218, -0.4923143850113, -0.2049408757737], radius: 6371767.58057, look: 132, pitch: 0.13, hours: 16.65 },
    { key: 'windward', name: 'Windward dunes', group: 'Stone and sand',
      at: [0.7249483997447, -0.4392935694422, 0.5305383846192], radius: 6371038.00786, look: 150, pitch: -0.13, hours: 6.55 },
];

// Off-world seeds move the tree. The mountains beneath it do not rotate,
// so only offer tours whose footing is still valid on that planet.
export const OUTLOOKS = worldTree && site.up[0] === 1 ? tour : tour.filter(view => view.group !== 'World tree');
export const opening = OUTLOOKS[0]!;
export const isOutlook = (place: Place): place is Outlook => 'radius' in place;
export const destination = (key: string): Place | undefined => OUTLOOKS.find(view => view.key === key) ?? placeOf(key);
