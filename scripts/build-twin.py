"""Run with QGIS Python, Shapely 2 and pyproj. See TWIN.md for input preparation."""
import json
from collections import Counter
from pathlib import Path
import numpy as np
from osgeo import gdal
import shapely as sh
from shapely.geometry import shape, mapping
from pyproj import Transformer

root = Path(__file__).resolve().parents[1]
src = root / 'scripts/downloads'
out = root / 'public/data'
gdal.UseExceptions()
grid = gdal.Open(str(src / 'Building_height_2021.tif'))
pixels = grid.ReadAsArray()
x0, dx, _, y0, _, dy = grid.GetGeoTransform()
assert dx == 10 and dy == -10
project = Transformer.from_crs(4326, grid.GetProjection(), always_xy=True)

def read(path):
    return json.loads(path.read_text(encoding='utf8'))['features']

def write(name, features):
    (out / f'kifisia-twin-{name}.geojson').write_text(json.dumps(
        dict(type='FeatureCollection', features=features), separators=(',', ':')), encoding='utf8')

def metric(geoms):
    return sh.transform(np.array(geoms), lambda a: np.column_stack(project.transform(*a.T)))

def estimate(poly):
    # Median weighted by the actual area of each 10 m cell inside the footprint.
    west, south, east, north = poly.bounds
    r, c = np.mgrid[max(0,int((north-y0)/dy)):min(pixels.shape[0],int((south-y0)/dy)+1),
                    max(0,int((west-x0)/dx)):min(pixels.shape[1],int((east-x0)/dx)+1)]
    values = pixels[r,c]
    good = (values >= 2) & (values <= 60)
    if not good.any():
        return None
    x, y = x0+c[good]*dx, y0+r[good]*dy
    weights = sh.area(sh.intersection(poly, sh.box(x,y+dy,x+dx,y)))
    if weights.sum() < poly.area * .5:
        return None
    heights = values[good]
    order = np.argsort(heights)
    return int(heights[order[np.searchsorted(weights[order].cumsum(), weights.sum()/2)]])

osm = [f for f in read(src/'kifisia-tagged-clipped.geojson') if f['properties'].get('building')
       and f['geometry']['type'] in ('Polygon','MultiPolygon')]
original = metric([shape(f['geometry']) for f in osm])
original = sh.make_valid(original)
index = sh.STRtree(original)
boundary = shape(read(out/'kifisia-boundary.geojson')[0]['geometry'])
sh.prepare(boundary)
paths = read(src/'twin-paths.geojson')
roads = read(out/'kifisia-traffic-roads.geojson')
street_index = sh.STRtree(metric([shape(f['geometry']) for f in roads + paths]))
extras = []
with (src/'kifisia-overture.ndjson').open(encoding='utf8') as stream:
    for line in stream:
        row = json.loads(line)
        s = row['sources'][0]
        if s['dataset'] != 'Microsoft ML Buildings' or (s['confidence'] or 0) < .9:
            continue
        geom = sh.from_wkt(row['wkt'])
        if geom.is_valid and boundary.contains(geom):
            extras.append((geom, s['confidence']))
extra_polys = metric([p for p,_ in extras])
extra_index = sh.STRtree(extra_polys)
features = []
polys = []
def add(geometry, poly, kind, tags, confidence=None):
    if poly.area < 8 or kind in ('ruins','construction'):
        return
    levels = int(tags.get('building:levels',0))
    if tags.get('height'):
        height, basis = float(tags['height']), 'osm'
    elif levels:
        height, basis = levels*3.2, 'levels'
    elif kind in ('carport','garage','hut','greenhouse','kiosk'):
        height, basis = 3, 'assumed'
    elif (h := estimate(poly)) is not None:
        height, basis = h, 'grid'
    else:
        height, basis = 8, 'assumed'
    props = dict(height_m=round(height,1), basis=basis, kind=kind)
    if levels:
        props['levels'] = levels
    if confidence:
        props['ml'] = round(confidence,3)
        if basis == 'assumed':
            props.pop('height_m')
            props['basis'] = 'unknown'
    features.append(dict(type='Feature', geometry=geometry, properties=props))
    if props['basis'] != 'unknown':
        polys.append(poly)

for f, poly in zip(osm,original):
    p = f['properties']
    add(f['geometry'],poly,p['building'],p.get('other_tags') or {})
print('OSM retained:',len(features))
for i, ((geom,confidence), poly) in enumerate(zip(extras,extra_polys)):
    if poly.area < 20 or index.query(poly, predicate='dwithin',distance=1).size:
        continue
    if street_index.query(poly,predicate='intersects').size:
        continue
    if any((extras[j][1],j) > (confidence,i) for j in extra_index.query(poly,predicate='intersects')):
        continue
    add(mapping(geom),poly,'unknown',{},confidence)
print('Combined:',len(features),Counter(f['properties']['basis'] for f in features))
trees = read(src/'twin-canopy.geojson')
inside = sh.contains_xy(boundary,*np.array([t['geometry']['coordinates'] for t in trees]).T)
trees = [t for t,keep in zip(trees,inside) if keep]
points = metric([shape(t['geometry']) for t in trees])
blocked = set(sh.STRtree(polys).query(points, predicate='intersects')[0].tolist())
blocked.update(street_index.query(points,predicate='dwithin',distance=1.2)[0].tolist())
print('Excluded canopy centres:',len(blocked))
assert len(features)>15000 and all(0<f['properties']['height_m']<=60 for f in features if 'height_m' in f['properties'])
print('3D footprints:',len(polys),'Canopy forms:',len(trees)-len(blocked))
write('buildings',features)
write('paths',paths)
write('trees',[t for i,t in enumerate(trees) if i not in blocked])
