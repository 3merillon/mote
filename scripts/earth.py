"""WHY: makes src/world/earth.bin, the heights and the climate of the real Earth (`?world=earth`), from measured maps. It is run by
hand and only when the maps or their use change: `python -I scripts/earth.py <folder with the three files> src/world/earth.bin`,
with numpy and h5py.

The files, all from NOAA:
  etopo60.nc  ETOPO 2022, 60 seconds of arc, ice surface (heights and sea floor), CC0. NOAA National Centers for Environmental
              Information, 2022, https://doi.org/10.25921/fd45-gt74
              https://www.ngdc.noaa.gov/thredds/fileServer/global/ETOPO2022/60s/60s_surface_elev_netcdf/ETOPO_2022_v1_60s_N90W180_surface.nc
  precip.nc   PREC/L, rain of the mean month, half a degree. Chen and others 2002, J. of Hydrometeorology 3, 249-266
              https://psl.noaa.gov/thredds/fileServer/Datasets/precl/0.5deg/precip.mon.ltm.0.5x0.5.nc
  air.nc      GHCN-CAMS, air temperature of every month since 1948, half a degree. Fan and van den Dool 2008
              https://psl.noaa.gov/thredds/fileServer/Datasets/ghcncams/air.mon.mean.nc
The last two: "Data provided by the NOAA PSL, Boulder, Colorado, USA, from their website at https://psl.noaa.gov". Works of the
United States government are in the public domain, says https://psl.noaa.gov/disclaimer/.

What is kept, row by row from the north pole, from 180 west (src/world/earth.ts reads it):
  heights     sign and root of the metres above the sea, in eighths. The root puts the coast between a deep sea and a low shore about
              where it lies: between 3,000 m deep and 100 m high, a straight line would cross the sea's height inside the land.
  roughness   half as many each way: the root of how far the land strays from those heights (standard deviation, metres), in sixths.
              It stands for the hills too small for the map.
  climate     how dry, 0 to 1; warmth of the year and of the warmest month, as they would be at the height of the sea.
"""
import gzip, sys
import h5py, numpy as np

FINER = 6                       # points of ETOPO along each side of one point kept: 0.1 degrees
folder, out = sys.argv[1:3]

def boxes(a, n):
    h, w = a.shape
    return a.reshape(h // n, n, w // n, n)

def smooth(v, n):               # back to the size it came from, in straight lines, as the card reads it
    h, w = v.shape
    y = np.clip((np.arange(h * n) + 0.5) / n - 0.5, 0, h - 1); x = (np.arange(w * n) + 0.5) / n - 0.5
    y0 = np.minimum(y.astype(int), h - 2); fy = (y - y0)[:, None]
    x0 = np.floor(x).astype(int); fx = x - x0
    a, b = v[:, x0 % w], v[:, (x0 + 1) % w]
    rows = a * (1 - fx) + b * fx
    return rows[y0] * (1 - fy) + rows[y0 + 1] * fy

with h5py.File(folder + '/etopo60.nc') as f:
    z = f['z'][:].astype('f4')
    if f['lat'][0] < 0: z = z[::-1]
root = np.sign(z) * np.sqrt(np.abs(z))
cells = boxes(z, FINER)
low, high = cells.min((1, 3)), cells.max((1, 3))
v = boxes(root, FINER).mean((1, 3))
whole = np.sqrt(np.abs(cells.mean((1, 3))))
v = np.where(low > 0, whole, np.where(high < 0, -whole, v))
# Dry land below the sea's height (the Dead Sea, Death Valley, the Qattara) would fill with sea here. What no way joins to the oceans is raised
# to a metre above it. The Caspian and, at this width, the Black Sea are such too, but seas.
wide = v < 0
sea = np.zeros_like(wide); sea[900, 0] = True; sea[480, 2310] = True; sea[470, 2140] = True        # the Pacific, the Caspian, the Black Sea
while True:
    before = sea.sum()
    for _ in range(8):
        for way, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)): sea |= np.roll(sea, way, axis) & wide
    for axis in (0, 1):                                                      # and in long strides along open water
        for way in (1, -1):
            for step in (2, 4, 8, 16):
                open_ = wide.copy()
                for k in range(1, step): open_ &= np.roll(wide, way * k, axis)
                sea |= np.roll(sea, way * step, axis) & open_
    if sea.sum() == before: break
print('raised', int((wide & ~sea).sum()), 'points')
v = np.where(wide & ~sea, 1.0, v)
heights = np.clip(np.round(v * 8), -900, 900).astype('i2')

s = smooth(heights / 8.0, FINER)
rough = (z - s * np.abs(s)) ** 2
del s, root
g = boxes(rough, FINER).mean((1, 3))
near = lambda a: (np.roll(a, 1, 1) + 2 * a + np.roll(a, -1, 1)) / 4
g = near(g); p = np.pad(g, ((1, 1), (0, 0)), 'edge'); g = np.sqrt(boxes((p[:-2] + 2 * p[1:-1] + p[2:]) / 4, 2).mean((1, 3)))
roughness = np.clip(np.round(np.sqrt(g) * 6), 0, 255).astype('u1')

# Climate. The maps know land only, so what they say of it is carried out over the sea, islands and new shores included.
days = np.array([31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])[:, None, None]
with h5py.File(folder + '/precip.nc') as f:
    r = f['precip'][:]; r[r < -1] = np.nan
    r = np.roll(r * days, 360, 2); rain = r.sum(0)
with h5py.File(folder + '/air.nc') as f:                    # from January 1948
    t = f['air'][(1991 - 1948) * 12:(2021 - 1948) * 12]
    t[(t < 150) | (t > 340)] = np.nan
    month = t.reshape(-1, 12, 360, 720).mean(0) - 273.15
month = np.roll(month, 360, 2)
year, summer = (month * days).sum(0) / 365.25, month.max(0)
tall = np.maximum(z, 0).reshape(360, 30, 720, 30).mean((1, 3))
year, summer = year + 0.0065 * tall, summer + 0.0065 * tall

def carried(a, start):
    known = np.isfinite(a); a = np.where(known, a, start)
    for step in (32, 16, 8, 4, 2, 1, 1, 1):
        for _ in range(60):
            p = np.pad(a, ((step, step), (0, 0)), 'edge')
            m = (p[2 * step:] + p[:-2 * step] + np.roll(a, step, 1) + np.roll(a, -step, 1)) / 4
            a = np.where(known, a, m)
    return a
lat = np.radians(90 - (np.arange(360) + 0.5) / 2)[:, None] * np.ones((1, 720))
# Neither map knows the Antarctic. Its heart has some 30 degrees less at the height of the sea than the formula for the rest.
formula = 27 - 36 * np.sin(lat) ** 2
frozen = np.degrees(lat) < -63
year = np.where(frozen & ~np.isfinite(year), formula - 9, year); summer = np.where(frozen & ~np.isfinite(summer), -1.0, summer)
rain = np.where(frozen & ~np.isfinite(rain), 200.0, rain)
rain, year, summer = carried(rain, 700.0), carried(year, formula), carried(summer, formula + 4)
# There is no weather station in the west of Tibet, and the map makes it up to ten degrees too cold there: a plain where herds graze lay
# under snow all year. On wide high land the air is never colder than the free air beside it (about 6 degrees less for each kilometre up, from
# what the sea has at that latitude), so nothing above 2,000 m may be. The poles, which are ice, are left alone.
high = np.clip((tall - 2000) / 1000, 0, 1) * np.clip((62 - np.abs(np.degrees(lat))) / 6, 0, 1)
at = lambda v: np.interp(np.abs(np.degrees(lat)), [0, 15, 35, 45, 60], v)
year += high * np.maximum(at([28, 30, 27, 17, 2]) - year, 0)
summer += high * np.maximum(at([30, 34, 36.5, 28, 17]) - summer, 0)

# Koeppen's measure: below `need` millimetres a year is steppe, below half of it desert. A savanna has two and three times as much, but not
# in every month: a month with less rain than twice its warmth is dry (Walter and Gaussen), and some of them ripen the grass.
real = year - 0.0065 * tall
need = np.maximum(20 * real + 140, 90)
# High plains have cold years, thin air and a strong sun: there the warmth of the summer counts. High Tibet is a steppe.
need += high * np.maximum(30 * np.maximum(summer - 0.0065 * tall, 0) + 250 - need, 0)
wet = rain / need
there = month - 0.0065 * tall
lacks = np.where(there > 5, np.clip((2 * there - r) / (there + 10), 0, 1), 0)
months = carried(np.where(np.isfinite(lacks).all(0), np.nan_to_num(lacks).sum(0), np.nan), 2.0)
cool = np.interp(wet, [0.12, 0.5, 1.0, 1.6, 2.2, 3.0], [1.0, 0.86, 0.60, 0.30, 0.14, 0.05])
hot = np.interp(rain, [80, 300, 700, 1200, 1700, 2200], [1.0, 0.88, 0.67, 0.50, 0.25, 0.05])      # the spans in docs/earth.md
dry = np.maximum(cool + (hot - cool) * np.clip((real - 16) / 5, 0, 1), np.minimum(0.05 + 0.07 * months, 0.9))
byte = lambda a, lo, hi: np.clip(np.round((a - lo) / (hi - lo) * 255), 0, 255).astype('u1')
climate = [byte(dry, 0, 1), byte(year, -40, 40), byte(summer, -40, 40)]

def packed(a):                  # each number against what its neighbours say, then the low and the high bytes apart
    a = a.astype('i4'); p = np.pad(a, ((1, 0), (1, 0)))
    d = a - (p[1:, :-1] + p[:-1, 1:] - p[:-1, :-1])
    u = np.where(d < 0, -2 * d - 1, 2 * d).astype('u2')
    return (u & 255).astype('u1').tobytes() + (u >> 8).astype('u1').tobytes()
parts = [packed(heights), packed(roughness)] + [packed(c) for c in climate]
data = gzip.compress(b''.join(parts), 9, mtime=0)
open(out, 'wb').write(data)
print(heights.shape, len(data), [len(gzip.compress(p, 9)) for p in parts])

for name, la, lo in [('Everest', 27.98, 86.92), ('Manaus', -3.1, -60.0), ('Sahara', 25, 10), ('London', 51.5, -0.1), ('Yakutsk', 62, 129.7),
        ('Serengeti', -2.4, 34.8), ('Greenland', 72.6, -38.5), ('Siljan', 60.9, 14.8), ('Ibera', -28.5, -57.2), ('Lhasa', 29.7, 91.1), ('Olowalu', 20.79, -156.6),
        ('Talisker', 57.28, -6.45), ('Ningaloo', -22.7, 113.68), ('South Pole', -89, 0), ('Phoenix', 33.4, -112), ('Congo', 0, 22), ('Sahel', 14, 5), ('Rome', 41.9, 12.5), ('Kansas', 38.5, -99), ('Mumbai', 19.1, 73.2), ('Rub al Khali', 20, 52), ('Paris', 48.8, 2.3)]:
    y, x = int((90 - la) * 2), int((lo + 180) * 2); i, j = int((90 - la) * 10), int((lo + 180) * 10)
    k = heights[i, j] / 8
    print(f'{name:11} {k * abs(k):7.0f} m, strays {(roughness[i // 2, j // 2] / 6) ** 2:5.0f} m, rain {rain[y, x]:5.0f} mm, dry {dry[y, x]:.2f} ({months[y, x]:.1f} months), year {year[y, x]:5.1f}, warmest {summer[y, x]:5.1f} (at the sea)')

# A picture to look at beside a real one.
if len(sys.argv) > 3:
    from PIL import Image
    k = heights / 8; h = k * np.abs(k); up = lambda a: a.repeat(5, 0).repeat(5, 1)
    d, s = up(dry), up(summer) - 0.0065 * np.maximum(h, 0)
    c = np.stack([np.interp(d, [0, .3, .6, 1], x) for x in ([30, 70, 160, 215], [80, 110, 140, 180], [35, 45, 80, 130])], 2)
    c = np.where((s < 2.5)[..., None], 240, c); c = np.where((h < 0)[..., None], np.stack([20 + h * 0, 60 + 60 * np.exp(h / 300), 110 + 60 * np.exp(h / 300)], 2), c)
    shade = 1 + np.clip((np.roll(h, 1, 1) - np.roll(h, -1, 1)) / 4000, -.4, .4)
    Image.fromarray(np.clip(c * shade[..., None], 0, 255).astype('u1')).resize((1800, 900)).save(sys.argv[3])
